import {
  ItemView,
  Notice,
  Platform,
  TFile,
  type ViewStateResult,
  type WorkspaceLeaf,
  setIcon,
} from "obsidian";
import {
  cloneDocument,
  cloneNode,
  containsNode,
  createNode,
  deleteNode,
  deleteSingleNode,
  findNode,
  flattenAll,
  flattenVisible,
  insertChild,
  insertParent,
  insertSibling,
  moveAsChild,
  moveSibling,
  parentOf,
  type MindDocument,
  type MindNode,
} from "../core/model";
import { DocumentHistory } from "../core/history";
import { tokenizeWikiLinks } from "../links/wiki-link";
import {
  findWikiLinkQuery,
  rankWikiLinkCandidates,
  type WikiLinkQuery,
} from "../links/wiki-link-suggestions";
import {
  OMindParseError,
  parseOMindMarkdown,
  serializeOMindMarkdown,
} from "../persistence/markdown";
import type { OMindSettings } from "../settings";
import { findDirectionalNode, layoutMindMap, type PositionedNode } from "./layout";

export const OMIND_VIEW_TYPE = "omind-view";

type ViewMode = "outline" | "mind-map";

interface OMindViewState {
  file?: string;
  mode?: ViewMode;
}

interface Point {
  x: number;
  y: number;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function isPrimaryModifier(event: KeyboardEvent | MouseEvent): boolean {
  return Platform.isMacOS ? event.metaKey : event.ctrlKey;
}

function isViewMode(value: unknown): value is ViewMode {
  return value === "outline" || value === "mind-map";
}

function regenerateIds(node: MindNode): MindNode {
  const copy = createNode(node.text);
  copy.collapsed = node.collapsed;
  copy.children = node.children.map(regenerateIds);
  return copy;
}

export class OMindView extends ItemView {
  private file: TFile | null = null;
  private document: MindDocument | null = null;
  private sourceText = "";
  private mode: ViewMode = "mind-map";
  private selectedIds = new Set<string>();
  private primarySelection: string | null = null;
  private editingId: string | null = null;
  private editingDraft = "";
  private history = new DocumentHistory();
  private saveTimer: number | null = null;
  private shellEl: HTMLDivElement | null = null;
  private bodyEl: HTMLDivElement | null = null;
  private statusEl: HTMLDivElement | null = null;
  private searchInputEl: HTMLInputElement | null = null;
  private searchTerm = "";
  private searchIndex = -1;
  private internalClipboard: MindNode | null = null;
  private mapPositions: PositionedNode[] = [];
  private mapMenuOpen = false;
  private pan: Point = { x: 0, y: 0 };
  private zoom = 1;
  private draggingCanvas = false;
  private dragOrigin: Point = { x: 0, y: 0 };
  private panOrigin: Point = { x: 0, y: 0 };
  private draggedNodeId: string | null = null;
  private saving = false;
  private loadError: string | null = null;
  private linkSuggestionEl: HTMLElement | null = null;
  private linkSuggestionEditor: HTMLTextAreaElement | null = null;
  private linkSuggestionSearchEl: HTMLInputElement | null = null;
  private linkSuggestionListEl: HTMLElement | null = null;
  private linkSuggestionCountEl: HTMLElement | null = null;
  private linkSuggestionAllFiles: TFile[] = [];
  private linkSuggestionFiles: TFile[] = [];
  private linkSuggestionIndex = 0;
  private linkSuggestionContext: WikiLinkQuery | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly getSettings: () => OMindSettings,
  ) {
    super(leaf);
    this.zoom = getSettings().defaultZoom;
  }

  getViewType(): string {
    return OMIND_VIEW_TYPE;
  }

  getDisplayText(): string {
    return this.file?.basename ?? "OMind";
  }

  getIcon(): string {
    return "network";
  }

  async onOpen(): Promise<void> {
    this.renderShell();
  }

  async onClose(): Promise<void> {
    this.closeWikiLinkSuggestions();
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
      await this.flushSave();
    }
  }

  getState(): Record<string, unknown> {
    return {
      file: this.file?.path,
      mode: this.mode,
    };
  }

  async setState(state: OMindViewState, result: ViewStateResult): Promise<void> {
    if (isViewMode(state.mode)) {
      this.mode = state.mode;
    }
    if (state.file) {
      await this.loadFile(state.file);
    }
    await super.setState(state, result);
  }

  getFilePath(): string | null {
    return this.file?.path ?? null;
  }

  setMode(mode: ViewMode): void {
    if (this.mode === mode) {
      return;
    }
    this.mode = mode;
    this.mapMenuOpen = false;
    this.render();
    void this.leaf.setViewState({
      type: OMIND_VIEW_TYPE,
      active: true,
      state: this.getState(),
    });
  }

  toggleMode(): void {
    this.setMode(this.mode === "outline" ? "mind-map" : "outline");
  }

  handleSettingsChanged(resetZoom: boolean): void {
    if (resetZoom) {
      this.zoom = this.getSettings().defaultZoom;
    }
    this.render();
  }

  async handleExternalModify(file: TFile): Promise<void> {
    if (file.path !== this.file?.path || this.saving) {
      return;
    }
    const latest = await this.app.vault.cachedRead(file);
    if (latest === this.sourceText) {
      return;
    }
    if (this.saveTimer !== null) {
      new Notice("OMind detected an external edit while local changes are pending. Local save was paused.");
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
      return;
    }
    this.applySource(latest);
  }

  handleRename(file: TFile, oldPath: string): void {
    if (this.file?.path === oldPath) {
      this.file = file;
      this.render();
    }
  }

  private async loadFile(path: string): Promise<void> {
    const abstractFile = this.app.vault.getAbstractFileByPath(path);
    if (!(abstractFile instanceof TFile)) {
      this.file = null;
      this.document = null;
      this.loadError = `File not found: ${path}`;
      this.render();
      return;
    }
    this.file = abstractFile;
    this.applySource(await this.app.vault.cachedRead(abstractFile));
  }

  private applySource(source: string): void {
    try {
      this.document = parseOMindMarkdown(source);
      this.sourceText = source;
      this.loadError = null;
      this.history.clear();
      this.selectedIds = new Set([this.document.root.id]);
      this.primarySelection = this.document.root.id;
      this.editingId = null;
      this.render();
    } catch (error) {
      this.document = null;
      this.loadError =
        error instanceof OMindParseError || error instanceof Error
          ? error.message
          : "Unable to parse this OMind file.";
      this.render();
    }
  }

  private renderShell(): void {
    this.contentEl.empty();
    this.contentEl.addClass("omind-view-content");
    this.shellEl = this.contentEl.createDiv({ cls: "omind-shell" });
    this.shellEl.tabIndex = 0;
    this.shellEl.addEventListener("keydown", (event) => this.handleKeydown(event));

    this.render();
  }

  private render(): void {
    this.closeWikiLinkSuggestions();
    if (!this.shellEl) {
      this.renderShell();
      return;
    }
    this.shellEl.empty();
    this.searchInputEl = null;
    this.shellEl.toggleClass("is-map-mode", this.mode === "mind-map");
    this.shellEl.toggleClass("is-outline-mode", this.mode === "outline");
    if (this.mode === "outline") {
      this.renderToolbar();
    }
    this.bodyEl = this.shellEl.createDiv({ cls: "omind-body" });

    if (this.loadError) {
      this.renderError(this.loadError);
    } else if (!this.document || !this.file) {
      this.renderEmptyState();
    } else if (this.mode === "outline") {
      this.renderOutline();
    } else {
      this.renderMindMap();
    }
    if (this.mode === "outline") {
      this.renderStatus();
    }
  }

  private renderToolbar(): void {
    if (!this.shellEl) return;
    const toolbar = this.shellEl.createDiv({ cls: "omind-toolbar" });
    const identity = toolbar.createDiv({ cls: "omind-identity" });
    const mark = identity.createSpan({ cls: "omind-mark" });
    setIcon(mark, "orbit");
    const titleGroup = identity.createDiv({ cls: "omind-title-group" });
    titleGroup.createDiv({
      cls: "omind-document-title",
      text: this.file?.basename ?? "OMind",
    });
    titleGroup.createDiv({
      cls: "omind-document-kicker",
      text: this.file ? "Linked thinking canvas" : "Mind maps for your vault",
    });

    const center = toolbar.createDiv({ cls: "omind-toolbar-center" });
    const switcher = center.createDiv({
      cls: "omind-view-switcher",
      attr: { "aria-label": "OMind view" },
    });
    this.createToolbarButton(switcher, "list-tree", "Outline", () => this.setMode("outline"), {
      active: this.mode === "outline",
      text: "Outline",
    });
    this.createToolbarButton(switcher, "network", "Mind map", () => this.setMode("mind-map"), {
      active: this.mode === "mind-map",
      text: "Map",
    });

    const actions = toolbar.createDiv({ cls: "omind-toolbar-actions" });
    this.searchInputEl = actions.createEl("input", {
      cls: "omind-search-input",
      attr: {
        type: "search",
        placeholder: "Find topics",
        "aria-label": "Find topics",
      },
    });
    this.searchInputEl.value = this.searchTerm;
    this.searchInputEl.addEventListener("input", () => {
      this.searchTerm = this.searchInputEl?.value ?? "";
      this.searchIndex = -1;
      this.render();
      window.setTimeout(() => this.searchInputEl?.focus(), 0);
    });
    this.searchInputEl.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        this.selectNextSearchResult(event.shiftKey ? -1 : 1);
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.searchTerm = "";
        this.searchIndex = -1;
        this.render();
        this.shellEl?.focus();
      }
    });

    this.createToolbarButton(actions, "undo-2", "Undo", () => this.undo(), {
      disabled: !this.history.canUndo,
    });
    this.createToolbarButton(actions, "redo-2", "Redo", () => this.redo(), {
      disabled: !this.history.canRedo,
    });
    this.createToolbarButton(actions, "plus", "Add subtopic (Tab)", () => this.addSubtopic());
    if (this.mode === "mind-map") {
      this.createToolbarButton(actions, "scan", "Fit map", () => this.fitMap());
    }
  }

  private createToolbarButton(
    parent: HTMLElement,
    icon: string,
    label: string,
    callback: () => void,
    options: { active?: boolean; disabled?: boolean; text?: string } = {},
  ): HTMLButtonElement {
    const button = parent.createEl("button", {
      cls: `omind-icon-button${options.active ? " is-active" : ""}`,
      attr: {
        type: "button",
        "aria-label": label,
        title: label,
      },
    });
    button.disabled = options.disabled ?? false;
    const iconEl = button.createSpan({ cls: "omind-button-icon" });
    setIcon(iconEl, icon);
    if (options.text) {
      button.createSpan({ cls: "omind-button-label", text: options.text });
    }
    button.addEventListener("click", (event) => {
      event.preventDefault();
      callback();
      this.shellEl?.focus();
    });
    return button;
  }

  private renderEmptyState(): void {
    if (!this.bodyEl) return;
    const empty = this.bodyEl.createDiv({ cls: "omind-empty-state" });
    const illustration = empty.createDiv({ cls: "omind-empty-orbit" });
    illustration.createSpan({ cls: "omind-empty-core" });
    illustration.createSpan({ cls: "omind-empty-node is-one" });
    illustration.createSpan({ cls: "omind-empty-node is-two" });
    illustration.createSpan({ cls: "omind-empty-node is-three" });
    empty.createEl("h2", { text: "Ideas need a shape." });
    empty.createEl("p", {
      text: "Create an OMind map from the ribbon or open an OMind Markdown file.",
    });
  }

  private renderError(message: string): void {
    if (!this.bodyEl) return;
    const error = this.bodyEl.createDiv({ cls: "omind-error-state" });
    const icon = error.createSpan({ cls: "omind-error-icon" });
    setIcon(icon, "file-warning");
    error.createEl("h3", { text: "This file cannot be opened as an OMind map" });
    error.createEl("p", { text: message });
  }

  private renderOutline(): void {
    if (!this.bodyEl || !this.document) return;
    const viewport = this.bodyEl.createDiv({ cls: "omind-outline-viewport" });
    viewport.addEventListener("click", () => this.shellEl?.focus());
    const list = viewport.createDiv({
      cls: "omind-outline-list",
      attr: { role: "tree", "aria-label": "OMind outline" },
    });

    const visit = (node: MindNode, depth: number): void => {
      const row = list.createDiv({
        cls: `omind-outline-row${this.isSelected(node.id) ? " is-selected" : ""}${
          this.matchesSearch(node) ? " is-search-match" : ""
        }`,
        attr: {
          role: "treeitem",
          "aria-selected": this.isSelected(node.id).toString(),
          draggable: node.id === this.document?.root.id ? "false" : "true",
        },
      });
      row.style.setProperty("--omind-depth", depth.toString());
      row.dataset.nodeId = node.id;
      this.bindNodeDrag(row, node.id);

      const rail = row.createDiv({ cls: "omind-outline-rail" });
      if (node.children.length > 0) {
        const toggle = rail.createEl("button", {
          cls: "omind-collapse-toggle",
          attr: {
            type: "button",
            "aria-label": node.collapsed ? "Expand branch" : "Collapse branch",
          },
        });
        setIcon(toggle, node.collapsed ? "chevron-right" : "chevron-down");
        toggle.addEventListener("click", (event) => {
          event.stopPropagation();
          this.toggleCollapsed(node.id);
        });
      } else {
        rail.createSpan({ cls: "omind-leaf-dot" });
      }

      const topic = row.createDiv({ cls: "omind-outline-topic" });
      topic.addEventListener("click", (event) => {
        event.stopPropagation();
        this.selectNode(node.id, event.shiftKey);
      });
      topic.addEventListener("dblclick", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.startEditing(node.id);
      });
      this.renderEditableNode(topic, node);

      row.createSpan({
        cls: "omind-outline-count",
        text: node.children.length > 0 ? node.children.length.toString() : "",
      });

      if (!node.collapsed) {
        node.children.forEach((child) => visit(child, depth + 1));
      }
    };
    visit(this.document.root, 0);
  }

  private renderMindMap(): void {
    if (!this.bodyEl || !this.document) return;
    this.mapPositions = layoutMindMap(this.document.root);
    const viewport = this.bodyEl.createDiv({
      cls: "omind-map-viewport",
      attr: { "aria-label": "OMind mind map" },
    });
    viewport.tabIndex = 0;
    viewport.addEventListener("pointerdown", (event) => this.startCanvasDrag(event, viewport));
    viewport.addEventListener("pointermove", (event) => this.moveCanvasDrag(event));
    viewport.addEventListener("pointerup", (event) => this.endCanvasDrag(event, viewport));
    viewport.addEventListener("pointercancel", (event) => this.endCanvasDrag(event, viewport));
    viewport.addEventListener("wheel", (event) => this.handleWheel(event), { passive: false });
    this.renderMapChrome(viewport);

    const scene = viewport.createDiv({ cls: "omind-map-scene" });
    scene.style.setProperty("--omind-transform", this.getMapTransform());

    const svg = viewport.doc.createElementNS(SVG_NS, "svg");
    svg.classList.add("omind-edges");
    svg.setAttribute("viewBox", "-5000 -5000 10000 10000");
    svg.setAttribute("aria-hidden", "true");
    scene.appendChild(svg);
    this.renderEdges(svg);

    for (const entry of this.mapPositions) {
      const topic = scene.createDiv({
        cls: `omind-map-node${entry.side === 0 ? " is-root" : ""}${
          this.isSelected(entry.node.id) ? " is-selected" : ""
        }${this.editingId === entry.node.id ? " is-editing" : ""}${
          entry.node.collapsed ? " is-collapsed" : ""
        }${this.matchesSearch(entry.node) ? " is-search-match" : ""}`,
        attr: {
          role: "treeitem",
          "aria-selected": this.isSelected(entry.node.id).toString(),
          draggable: entry.node.id === this.document.root.id ? "false" : "true",
        },
      });
      topic.dataset.nodeId = entry.node.id;
      topic.style.setProperty("--omind-x", `${entry.x - entry.width / 2}px`);
      topic.style.setProperty("--omind-y", `${entry.y - entry.height / 2}px`);
      topic.style.setProperty("--omind-node-width", `${entry.width}px`);
      this.bindNodeDrag(topic, entry.node.id);
      topic.addEventListener("pointerdown", (event) => event.stopPropagation());
      topic.addEventListener("click", (event) => {
        event.stopPropagation();
        this.selectNode(entry.node.id, event.shiftKey);
      });
      topic.addEventListener("dblclick", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.startEditing(entry.node.id);
      });

      const nodeContent = topic.createDiv({ cls: "omind-map-node-content" });
      this.renderEditableNode(nodeContent, entry.node);
      if (
        this.editingId === entry.node.id &&
        this.getSettings().showEditingTooltip
      ) {
        topic.createDiv({
          cls: "omind-editing-tooltip",
          text: "Edit topic",
          attr: { role: "status" },
        });
      }
      if (entry.node.children.length > 0) {
        const toggle = topic.createEl("button", {
          cls: "omind-map-collapse",
          attr: {
            type: "button",
            "aria-label": entry.node.collapsed ? "Expand branch" : "Collapse branch",
          },
        });
        toggle.createSpan({
          text: entry.node.collapsed ? entry.node.children.length.toString() : "−",
        });
        toggle.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.toggleCollapsed(entry.node.id);
        });
      }
    }

  }

  private renderMapChrome(viewport: HTMLElement): void {
    const chrome = viewport.createDiv({ cls: "omind-map-chrome" });
    chrome.addEventListener("pointerdown", (event) => event.stopPropagation());
    const menuButton = chrome.createEl("button", {
      cls: `omind-floating-menu-button${this.mapMenuOpen ? " is-open" : ""}`,
      attr: {
        type: "button",
        "aria-label": this.mapMenuOpen ? "Close OMind menu" : "Open OMind menu",
        title: this.mapMenuOpen ? "Close menu" : "Open menu",
      },
    });
    setIcon(menuButton, this.mapMenuOpen ? "x" : "menu");
    menuButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.mapMenuOpen = !this.mapMenuOpen;
      this.render();
    });

    if (!this.mapMenuOpen) return;
    const panel = chrome.createDiv({ cls: "omind-floating-panel" });
    const heading = panel.createDiv({ cls: "omind-floating-panel-heading" });
    const headingText = heading.createDiv();
    headingText.createDiv({ cls: "omind-floating-panel-title", text: this.file?.basename ?? "OMind" });
    headingText.createDiv({ cls: "omind-floating-panel-kicker", text: "Mind map controls" });

    const viewSwitcher = panel.createDiv({ cls: "omind-floating-view-switcher" });
    this.createToolbarButton(viewSwitcher, "network", "Mind map", () => this.setMode("mind-map"), {
      active: true,
      text: "Map",
    });
    this.createToolbarButton(viewSwitcher, "list-tree", "Outline", () => this.setMode("outline"), {
      text: "Outline",
    });

    this.searchInputEl = panel.createEl("input", {
      cls: "omind-floating-search",
      attr: {
        type: "search",
        placeholder: "Find topics",
        "aria-label": "Find topics",
      },
    });
    this.searchInputEl.value = this.searchTerm;
    this.searchInputEl.addEventListener("input", () => {
      this.searchTerm = this.searchInputEl?.value ?? "";
      this.searchIndex = -1;
      this.render();
      window.setTimeout(() => this.searchInputEl?.focus(), 0);
    });
    this.searchInputEl.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") {
        event.preventDefault();
        this.selectNextSearchResult(event.shiftKey ? -1 : 1);
      }
      if (event.key === "Escape") {
        event.preventDefault();
        this.mapMenuOpen = false;
        this.render();
      }
    });

    const actions = panel.createDiv({ cls: "omind-floating-actions" });
    this.createToolbarButton(actions, "plus", "Add subtopic (Tab)", () => this.addSubtopic(), {
      text: "Subtopic",
    });
    this.createToolbarButton(actions, "undo-2", "Undo", () => this.undo(), {
      disabled: !this.history.canUndo,
    });
    this.createToolbarButton(actions, "redo-2", "Redo", () => this.redo(), {
      disabled: !this.history.canRedo,
    });
    this.createToolbarButton(actions, "scan", "Fit map", () => this.fitMap());

    const zoomRow = panel.createDiv({ cls: "omind-floating-zoom" });
    this.createToolbarButton(zoomRow, "minus", "Zoom out", () => this.setZoom(this.zoom - 0.1));
    zoomRow.createSpan({ text: `${Math.round(this.zoom * 100)}%` });
    this.createToolbarButton(zoomRow, "plus", "Zoom in", () => this.setZoom(this.zoom + 0.1));
  }

  private renderEdges(svg: SVGSVGElement): void {
    const positions = new Map(this.mapPositions.map((entry) => [entry.node.id, entry]));
    for (const entry of this.mapPositions) {
      if (!entry.parentId) continue;
      const parent = positions.get(entry.parentId);
      if (!parent) continue;
      const direction = entry.x >= parent.x ? 1 : -1;
      const startX = parent.x + direction * parent.width * 0.48;
      const endX = entry.x - direction * entry.width * 0.48;
      const bend = Math.max(54, Math.abs(endX - startX) * 0.54);
      const path = this.containerEl.doc.createElementNS(SVG_NS, "path");
      path.setAttribute(
        "d",
        `M ${startX} ${parent.y} C ${startX + direction * bend} ${parent.y}, ${
          endX - direction * bend
        } ${entry.y}, ${endX} ${entry.y}`,
      );
      path.classList.add("omind-edge");
      if (entry.side > 0) path.classList.add("is-right");
      if (entry.side < 0) path.classList.add("is-left");
      svg.appendChild(path);
    }
  }

  private renderEditableNode(container: HTMLElement, node: MindNode): void {
    if (this.editingId === node.id) {
      const editor = container.createEl("textarea", {
        cls: "omind-node-editor",
        attr: {
          rows: "1",
          "aria-label": "Edit topic",
          spellcheck: "true",
        },
      });
      editor.value = this.editingDraft;
      editor.addEventListener("input", () => {
        this.editingDraft = editor.value;
        editor.style.setProperty("--omind-editor-height", `${Math.max(30, editor.scrollHeight)}px`);
        this.updateWikiLinkSuggestions(editor);
      });
      editor.addEventListener("click", (event) => event.stopPropagation());
      editor.addEventListener("dblclick", (event) => event.stopPropagation());
      editor.addEventListener("keyup", (event) => {
        if (
          event.key === "ArrowLeft" ||
          event.key === "ArrowRight" ||
          event.key === "Home" ||
          event.key === "End"
        ) {
          this.updateWikiLinkSuggestions(editor);
        }
      });
      editor.addEventListener("keydown", (event) =>
        this.handleEditorKeydown(event, node.id, editor),
      );
      editor.addEventListener("blur", () => {
        window.setTimeout(() => {
          const activeElement = editor.ownerDocument.activeElement;
          if (
            activeElement &&
            this.linkSuggestionEl?.contains(activeElement)
          ) {
            return;
          }
          this.closeWikiLinkSuggestions();
          if (this.editingId === node.id) this.commitEditing();
        }, 0);
      });
      window.setTimeout(() => {
        editor.focus();
        editor.setSelectionRange(editor.value.length, editor.value.length);
        editor.style.setProperty("--omind-editor-height", `${Math.max(30, editor.scrollHeight)}px`);
        this.updateWikiLinkSuggestions(editor);
      }, 0);
      return;
    }

    const display = container.createDiv({ cls: "omind-node-text" });
    if (!node.text) {
      display.createSpan({ cls: "omind-node-placeholder", text: "Empty topic" });
      return;
    }
    for (const token of tokenizeWikiLinks(node.text)) {
      if (token.type === "text") {
        display.appendText(token.value);
        continue;
      }
      const link = display.createEl("a", {
        cls: "omind-wiki-link internal-link",
        text: token.label,
        attr: {
          href: token.target,
          "data-href": token.target,
          title: token.raw,
        },
      });
      const path = token.target.split("#")[0] ?? token.target;
      if (!this.app.metadataCache.getFirstLinkpathDest(path, this.file?.path ?? "")) {
        link.addClass("is-unresolved");
      }
      link.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!this.file) return;
        void this.app.workspace.openLinkText(
          token.target,
          this.file.path,
          isPrimaryModifier(event),
        );
      });
    }
  }

  private renderStatus(): void {
    if (!this.shellEl) return;
    this.statusEl = this.shellEl.createDiv({ cls: "omind-statusbar" });
    const topicCount = this.document ? flattenAll(this.document.root).length : 0;
    this.statusEl.createSpan({
      text: this.file ? `${topicCount} topic${topicCount === 1 ? "" : "s"}` : "No map open",
    });
    if (this.document && this.primarySelection) {
      const location = findNode(this.document.root, this.primarySelection);
      if (location) {
        this.statusEl.createSpan({
          cls: "omind-status-hint",
          text: location.node === this.document.root ? "Central topic" : "Space to edit · Tab for subtopic",
        });
      }
    }
    this.statusEl.createSpan({
      cls: "omind-status-mode",
      text: this.mode === "mind-map" ? "Mind map" : "Outline",
    });
  }

  private handleEditorKeydown(
    event: KeyboardEvent,
    nodeId: string,
    editor: HTMLTextAreaElement,
  ): void {
    event.stopPropagation();
    if (this.handleWikiLinkSuggestionKeydown(event, editor)) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      this.cancelEditing();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      this.commitEditing();
      this.selectOnly(nodeId);
      this.addSubtopic();
      return;
    }
    if (event.key === "Enter" && (event.shiftKey || event.metaKey || event.ctrlKey)) {
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      this.commitEditing();
      this.selectOnly(nodeId);
      this.addSibling("after");
    }
  }

  private updateWikiLinkSuggestions(editor: HTMLTextAreaElement): void {
    const context = findWikiLinkQuery(editor.value, editor.selectionStart);
    if (!context) {
      this.closeWikiLinkSuggestions();
      return;
    }

    if (
      this.linkSuggestionEl &&
      this.linkSuggestionEditor === editor &&
      this.linkSuggestionSearchEl
    ) {
      this.linkSuggestionContext = context;
      this.linkSuggestionSearchEl.value = context.query;
      this.refreshWikiLinkSuggestionResults(context.query);
      this.positionWikiLinkSuggestions(editor, this.linkSuggestionEl);
      return;
    }

    const allFiles = this.app.vault.getMarkdownFiles();
    this.closeWikiLinkSuggestions();
    this.linkSuggestionEditor = editor;
    this.linkSuggestionContext = context;
    this.linkSuggestionAllFiles = allFiles;
    this.linkSuggestionIndex = 0;

    const popover = this.containerEl.doc.body.createDiv({
      cls: "omind-link-suggestions",
      attr: {
        role: "listbox",
        "aria-label": "Obsidian notes",
      },
    });
    this.linkSuggestionEl = popover;

    const header = popover.createDiv({ cls: "omind-link-suggestions-header" });
    header.createSpan({ text: "Link a note" });
    header.createSpan({
      text: `${allFiles.length} Markdown file${allFiles.length === 1 ? "" : "s"}`,
    });

    const search = popover.createDiv({
      cls: "omind-link-suggestions-search",
    });
    const searchIcon = search.createSpan({
      cls: "omind-link-suggestions-search-icon",
    });
    setIcon(searchIcon, "search");
    const searchInput = search.createEl("input", {
      cls: "omind-link-suggestions-search-input",
      attr: {
        type: "search",
        placeholder: "Search all notes…",
        "aria-label": "Search all Markdown files",
        autocomplete: "off",
        spellcheck: "false",
      },
    });
    searchInput.value = context.query;
    this.linkSuggestionSearchEl = searchInput;
    const count = search.createSpan({
      cls: "omind-link-suggestions-match-count",
    });
    this.linkSuggestionCountEl = count;

    searchInput.addEventListener("input", () => {
      this.refreshWikiLinkSuggestionResults(searchInput.value);
    });
    searchInput.addEventListener("click", (event) => event.stopPropagation());
    searchInput.addEventListener("keydown", (event) => {
      event.stopPropagation();
      const handled = this.handleWikiLinkSuggestionKeydown(event, editor);
      if (handled && event.key === "Escape") {
        editor.focus();
      }
    });
    searchInput.addEventListener("blur", () => {
      window.setTimeout(() => {
        const activeElement = editor.ownerDocument.activeElement;
        if (
          activeElement === editor ||
          (activeElement && this.linkSuggestionEl?.contains(activeElement))
        ) {
          return;
        }
        this.closeWikiLinkSuggestions();
        if (this.editingId) this.commitEditing();
      }, 0);
    });

    this.linkSuggestionListEl = popover.createDiv({
      cls: "omind-link-suggestions-list",
    });
    this.refreshWikiLinkSuggestionResults(context.query);

    editor.setAttribute("aria-expanded", "true");
    this.positionWikiLinkSuggestions(editor, popover);
    searchInput.focus({ preventScroll: true });
    searchInput.setSelectionRange(
      searchInput.value.length,
      searchInput.value.length,
    );
  }

  private refreshWikiLinkSuggestionResults(query: string): void {
    const list = this.linkSuggestionListEl;
    if (!list) return;

    this.linkSuggestionFiles = rankWikiLinkCandidates(
      this.linkSuggestionAllFiles,
      query,
      12,
    );
    this.linkSuggestionIndex = 0;
    list.empty();
    if (this.linkSuggestionCountEl) {
      this.linkSuggestionCountEl.setText(
        this.linkSuggestionFiles.length.toString(),
      );
    }

    if (this.linkSuggestionFiles.length === 0) {
      list.createDiv({
        cls: "omind-link-suggestions-empty",
        text: "No matching notes",
      });
      return;
    }

    this.linkSuggestionFiles.forEach((file, index) => {
      const item = list.createDiv({
        cls: `omind-link-suggestion${index === 0 ? " is-selected" : ""}`,
        attr: {
          role: "option",
          "aria-selected": (index === 0).toString(),
        },
      });
      item.dataset.index = index.toString();
      const icon = item.createSpan({ cls: "omind-link-suggestion-icon" });
      setIcon(icon, "file-text");
      const copy = item.createDiv({ cls: "omind-link-suggestion-copy" });
      copy.createDiv({
        cls: "omind-link-suggestion-name",
        text: file.basename,
      });
      copy.createDiv({
        cls: "omind-link-suggestion-path",
        text: file.parent?.path || "Vault root",
      });
      item.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      item.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.linkSuggestionIndex = index;
        const editor = this.linkSuggestionEditor;
        if (editor) this.insertWikiLinkSuggestion(editor);
      });
    });
  }

  private positionWikiLinkSuggestions(
    editor: HTMLTextAreaElement,
    popover: HTMLElement,
  ): void {
    const rect = editor.getBoundingClientRect();
    const view = editor.ownerDocument.defaultView ?? window;
    const width = Math.min(420, Math.max(290, rect.width));
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, view.innerWidth - width - 8),
    );
    popover.style.width = `${width}px`;
    popover.style.left = `${left}px`;
    popover.style.top = `${rect.bottom + 8}px`;

    const popupRect = popover.getBoundingClientRect();
    if (popupRect.bottom > view.innerHeight - 8) {
      popover.style.top = `${Math.max(8, rect.top - popupRect.height - 8)}px`;
    }
  }

  private handleWikiLinkSuggestionKeydown(
    event: KeyboardEvent,
    editor: HTMLTextAreaElement,
  ): boolean {
    if (!this.linkSuggestionEl || this.linkSuggestionEditor !== editor) {
      return false;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      this.closeWikiLinkSuggestions();
      return true;
    }
    if (this.linkSuggestionFiles.length === 0) {
      return false;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      this.linkSuggestionIndex =
        (this.linkSuggestionIndex + direction + this.linkSuggestionFiles.length) %
        this.linkSuggestionFiles.length;
      this.updateWikiLinkSuggestionSelection();
      return true;
    }
    if (
      event.key === "Tab" ||
      (event.key === "Enter" &&
        !event.shiftKey &&
        !event.metaKey &&
        !event.ctrlKey)
    ) {
      event.preventDefault();
      this.insertWikiLinkSuggestion(editor);
      return true;
    }
    return false;
  }

  private updateWikiLinkSuggestionSelection(): void {
    const items =
      this.linkSuggestionEl?.querySelectorAll<HTMLElement>(
        ".omind-link-suggestion",
      ) ?? [];
    Array.from(items).forEach((item, index) => {
      const selected = index === this.linkSuggestionIndex;
      item.toggleClass("is-selected", selected);
      item.setAttribute("aria-selected", selected.toString());
      if (selected) item.scrollIntoView({ block: "nearest" });
    });
  }

  private insertWikiLinkSuggestion(editor: HTMLTextAreaElement): void {
    const file = this.linkSuggestionFiles[this.linkSuggestionIndex];
    const context = this.linkSuggestionContext;
    if (!file || !context) return;

    const linkText = this.app.metadataCache.fileToLinktext(
      file,
      this.file?.path ?? "",
      true,
    );
    const insertion = `[[${linkText}]]`;
    editor.value =
      editor.value.slice(0, context.start) +
      insertion +
      editor.value.slice(context.end);
    const caret = context.start + insertion.length;
    editor.setSelectionRange(caret, caret);
    this.editingDraft = editor.value;
    editor.style.setProperty(
      "--omind-editor-height",
      `${Math.max(30, editor.scrollHeight)}px`,
    );
    this.closeWikiLinkSuggestions();
    editor.focus();
  }

  private closeWikiLinkSuggestions(): void {
    this.linkSuggestionEditor?.setAttribute("aria-expanded", "false");
    this.linkSuggestionEl?.remove();
    this.linkSuggestionEl = null;
    this.linkSuggestionEditor = null;
    this.linkSuggestionSearchEl = null;
    this.linkSuggestionListEl = null;
    this.linkSuggestionCountEl = null;
    this.linkSuggestionAllFiles = [];
    this.linkSuggestionFiles = [];
    this.linkSuggestionIndex = 0;
    this.linkSuggestionContext = null;
  }

  private handleKeydown(event: KeyboardEvent): void {
    if (!this.document || this.editingId || event.defaultPrevented) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, textarea, [contenteditable='true']")) {
      return;
    }

    const primary = isPrimaryModifier(event);
    const key = event.key.toLowerCase();
    if (primary) {
      if (key === "a" && event.shiftKey) {
        event.preventDefault();
        this.selectSiblings();
        return;
      }
      if (key === "a" && event.altKey) {
        event.preventDefault();
        this.selectChildren();
        return;
      }
      if (key === "z") {
        event.preventDefault();
        event.shiftKey ? this.redo() : this.undo();
        return;
      }
      if (key === "y") {
        event.preventDefault();
        this.redo();
        return;
      }
      if (key === "a") {
        event.preventDefault();
        this.selectedIds = new Set(flattenAll(this.document.root).map((node) => node.id));
        this.primarySelection = this.document.root.id;
        this.updateSelectionUi();
        return;
      }
      if (key === "c" || key === "x") {
        event.preventDefault();
        this.copySelection(key === "x");
        return;
      }
      if (key === "v") {
        event.preventDefault();
        this.pasteSelection();
        return;
      }
      if (key === "f") {
        event.preventDefault();
        this.focusSearch();
        return;
      }
      if (key === "0") {
        event.preventDefault();
        this.zoom = 1;
        this.pan = { x: 0, y: 0 };
        this.render();
        return;
      }
      if (key === "+" || key === "=") {
        event.preventDefault();
        this.setZoom(this.zoom + 0.1);
        return;
      }
      if (key === "-") {
        event.preventDefault();
        this.setZoom(this.zoom - 0.1);
        return;
      }
      if (key === "enter") {
        event.preventDefault();
        this.addParent();
        return;
      }
      if (key === "home") {
        event.preventDefault();
        this.selectOnly(this.document.root.id);
        this.updateSelectionUi();
        return;
      }
    }

    if (event.altKey && (key === "arrowup" || key === "arrowdown")) {
      event.preventDefault();
      this.moveSelectedSibling(key === "arrowup" ? -1 : 1);
      return;
    }

    if (event.key === " " || event.key === "F2") {
      event.preventDefault();
      if (this.primarySelection) this.startEditing(this.primarySelection);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      this.addSubtopic();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      this.addSibling(event.shiftKey ? "before" : "after");
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      this.removeSelection(primary);
      return;
    }
    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      this.navigate(event.key, event.shiftKey);
      return;
    }
    if (event.key === "+") {
      event.preventDefault();
      this.setSelectedCollapsed(false);
      return;
    }
    if (event.key === "-") {
      event.preventDefault();
      this.setSelectedCollapsed(true);
      return;
    }
    if (event.key === "*") {
      event.preventDefault();
      this.setAllCollapsed(false);
      return;
    }
    if (event.key === "/") {
      event.preventDefault();
      this.setAllCollapsed(true);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      this.selectedIds.clear();
      this.primarySelection = null;
      this.updateSelectionUi();
      return;
    }
    if (
      event.key.length === 1 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      this.primarySelection
    ) {
      event.preventDefault();
      this.startEditing(this.primarySelection, event.key);
    }
  }

  private startEditing(nodeId: string, replacement?: string): void {
    if (!this.document) return;
    const location = findNode(this.document.root, nodeId);
    if (!location) return;
    this.selectOnly(nodeId);
    this.editingId = nodeId;
    this.editingDraft = replacement ?? location.node.text;
    this.render();
  }

  private commitEditing(): void {
    if (!this.document || !this.editingId) return;
    const location = findNode(this.document.root, this.editingId);
    const next = this.editingDraft.trimEnd();
    if (location && location.node.text !== next) {
      const before = cloneDocument(this.document);
      location.node.text = next;
      this.history.checkpoint(before);
      this.scheduleSave();
    }
    this.editingId = null;
    this.editingDraft = "";
    this.render();
  }

  private cancelEditing(): void {
    this.editingId = null;
    this.editingDraft = "";
    this.render();
    this.shellEl?.focus();
  }

  private isSelected(id: string): boolean {
    return this.selectedIds.has(id);
  }

  private selectOnly(id: string): void {
    this.selectedIds = new Set([id]);
    this.primarySelection = id;
  }

  private selectNode(id: string, extend: boolean): void {
    if (extend) {
      if (this.selectedIds.has(id)) {
        this.selectedIds.delete(id);
      } else {
        this.selectedIds.add(id);
      }
      this.primarySelection = id;
    } else {
      this.selectOnly(id);
    }
    this.updateSelectionUi();
    this.shellEl?.focus();
  }

  private addSibling(position: "before" | "after"): void {
    if (!this.document || !this.primarySelection) return;
    const before = cloneDocument(this.document);
    let node = insertSibling(this.document.root, this.primarySelection, position);
    if (!node && this.primarySelection === this.document.root.id) {
      node = insertChild(this.document.root, this.primarySelection);
    }
    if (!node) return;
    this.history.checkpoint(before);
    this.selectOnly(node.id);
    this.scheduleSave();
    this.startEditing(node.id);
  }

  private addSubtopic(): void {
    if (!this.document || !this.primarySelection) return;
    const before = cloneDocument(this.document);
    const node = insertChild(this.document.root, this.primarySelection);
    if (!node) return;
    this.history.checkpoint(before);
    this.selectOnly(node.id);
    this.scheduleSave();
    this.startEditing(node.id);
  }

  private addParent(): void {
    if (!this.document || !this.primarySelection) return;
    const before = cloneDocument(this.document);
    const node = insertParent(this.document.root, this.primarySelection);
    if (!node) {
      new Notice("The central topic cannot be wrapped in a new parent.");
      return;
    }
    this.history.checkpoint(before);
    this.selectOnly(node.id);
    this.scheduleSave();
    this.startEditing(node.id);
  }

  private removeSelection(deleteSingle: boolean): void {
    if (!this.document || this.selectedIds.size === 0) return;
    const root = this.document.root;
    const removable = [...this.selectedIds].filter((id) => id !== root.id);
    if (removable.length === 0) {
      new Notice("The central topic cannot be deleted.");
      return;
    }
    const fallback = parentOf(root, this.primarySelection ?? removable[0] ?? "")?.id ?? root.id;
    const before = cloneDocument(this.document);
    let changed = false;
    for (const id of removable) {
      if (!containsNode(root, id)) continue;
      changed = deleteSingle ? deleteSingleNode(root, id) || changed : Boolean(deleteNode(root, id)) || changed;
    }
    if (!changed) return;
    this.history.checkpoint(before);
    this.selectOnly(fallback);
    this.scheduleSave();
    this.render();
  }

  private moveSelectedSibling(delta: -1 | 1): void {
    if (!this.document || !this.primarySelection) return;
    const before = cloneDocument(this.document);
    if (!moveSibling(this.document.root, this.primarySelection, delta)) return;
    this.history.checkpoint(before);
    this.scheduleSave();
    this.render();
  }

  private selectSiblings(): void {
    if (!this.document || !this.primarySelection) return;
    const location = findNode(this.document.root, this.primarySelection);
    if (!location) return;
    const siblings = location.parent?.children ?? [this.document.root];
    this.selectedIds = new Set(siblings.map((node) => node.id));
    this.updateSelectionUi();
  }

  private selectChildren(): void {
    if (!this.document || !this.primarySelection) return;
    const node = findNode(this.document.root, this.primarySelection)?.node;
    if (!node || node.children.length === 0) return;
    this.selectedIds = new Set(node.children.map((child) => child.id));
    this.primarySelection = node.children[0]?.id ?? this.primarySelection;
    this.updateSelectionUi();
  }

  private toggleCollapsed(id: string): void {
    if (!this.document) return;
    const location = findNode(this.document.root, id);
    if (!location || location.node.children.length === 0) return;
    const before = cloneDocument(this.document);
    location.node.collapsed = !location.node.collapsed;
    this.history.checkpoint(before);
    this.render();
  }

  private setSelectedCollapsed(collapsed: boolean): void {
    if (!this.document) return;
    const before = cloneDocument(this.document);
    let changed = false;
    for (const id of this.selectedIds) {
      const node = findNode(this.document.root, id)?.node;
      if (node && node.children.length > 0 && node.collapsed !== collapsed) {
        node.collapsed = collapsed;
        changed = true;
      }
    }
    if (!changed) return;
    this.history.checkpoint(before);
    this.render();
  }

  private setAllCollapsed(collapsed: boolean): void {
    if (!this.document) return;
    const before = cloneDocument(this.document);
    flattenAll(this.document.root).forEach((node) => {
      if (node.children.length > 0) node.collapsed = collapsed;
    });
    if (collapsed) this.document.root.collapsed = false;
    this.history.checkpoint(before);
    this.render();
  }

  private navigate(key: string, extend: boolean): void {
    if (!this.document) return;
    const current = this.primarySelection ?? this.document.root.id;
    let target: MindNode | null = null;
    if (this.mode === "outline") {
      const visible = flattenVisible(this.document.root);
      const index = visible.findIndex((node) => node.id === current);
      const location = findNode(this.document.root, current);
      if (key === "ArrowUp") target = visible[Math.max(0, index - 1)] ?? null;
      if (key === "ArrowDown") target = visible[Math.min(visible.length - 1, index + 1)] ?? null;
      if (key === "ArrowLeft") {
        if (location?.node.children.length && !location.node.collapsed) {
          this.toggleCollapsed(current);
          return;
        }
        target = location?.parent ?? null;
      }
      if (key === "ArrowRight") {
        if (location?.node.collapsed && location.node.children.length) {
          this.toggleCollapsed(current);
          return;
        }
        target = location?.node.children[0] ?? null;
      }
    } else {
      const direction = key.replace("Arrow", "").toLowerCase() as
        | "up"
        | "down"
        | "left"
        | "right";
      target = findDirectionalNode(this.mapPositions, current, direction)?.node ?? null;
    }
    if (!target) return;
    if (extend) {
      this.selectedIds.add(target.id);
      this.primarySelection = target.id;
    } else {
      this.selectOnly(target.id);
    }
    this.updateSelectionUi();
  }

  private copySelection(cut: boolean): void {
    if (!this.document || !this.primarySelection) return;
    const location = findNode(this.document.root, this.primarySelection);
    if (!location) return;
    this.internalClipboard = cloneNode(location.node);
    const markdown = this.serializeSubtree(location.node);
    void navigator.clipboard?.writeText(markdown);
    if (cut && location.parent) {
      this.removeSelection(false);
    }
  }

  private pasteSelection(): void {
    if (!this.document || !this.primarySelection || !this.internalClipboard) return;
    const before = cloneDocument(this.document);
    const copy = regenerateIds(this.internalClipboard);
    const inserted =
      insertSibling(this.document.root, this.primarySelection, "after", copy) ??
      insertChild(this.document.root, this.primarySelection, copy);
    if (!inserted) return;
    this.history.checkpoint(before);
    this.selectOnly(inserted.id);
    this.scheduleSave();
    this.render();
  }

  private serializeSubtree(node: MindNode, depth = 0): string {
    const lines = [`${"  ".repeat(depth)}- ${node.text}`];
    node.children.forEach((child) => lines.push(this.serializeSubtree(child, depth + 1)));
    return lines.join("\n");
  }

  private undo(): void {
    if (!this.document) return;
    const previous = this.history.undo(this.document);
    if (!previous) return;
    this.document = previous;
    this.ensureSelection();
    this.scheduleSave();
    this.render();
  }

  private redo(): void {
    if (!this.document) return;
    const next = this.history.redo(this.document);
    if (!next) return;
    this.document = next;
    this.ensureSelection();
    this.scheduleSave();
    this.render();
  }

  private ensureSelection(): void {
    if (!this.document) return;
    const surviving = [...this.selectedIds].filter((id) => containsNode(this.document!.root, id));
    if (surviving.length === 0) {
      this.selectOnly(this.document.root.id);
    } else {
      this.selectedIds = new Set(surviving);
      if (!this.primarySelection || !this.selectedIds.has(this.primarySelection)) {
        this.primarySelection = surviving[0] ?? this.document.root.id;
      }
    }
  }

  private updateSelectionUi(): void {
    this.shellEl?.querySelectorAll<HTMLElement>("[data-node-id]").forEach((element) => {
      const selected = this.selectedIds.has(element.dataset.nodeId ?? "");
      element.toggleClass("is-selected", selected);
      element.setAttribute("aria-selected", selected.toString());
    });
    this.statusEl?.remove();
    this.statusEl = null;
    if (this.mode === "outline") {
      this.renderStatus();
    }
  }

  private bindNodeDrag(element: HTMLElement, nodeId: string): void {
    element.addEventListener("dragstart", (event) => {
      this.draggedNodeId = nodeId;
      element.addClass("is-dragging");
      event.dataTransfer?.setData("text/x-omind-node", nodeId);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    });
    element.addEventListener("dragover", (event) => {
      if (!this.draggedNodeId || this.draggedNodeId === nodeId) return;
      event.preventDefault();
      element.addClass("is-drop-target");
    });
    element.addEventListener("dragleave", () => element.removeClass("is-drop-target"));
    element.addEventListener("drop", (event) => {
      event.preventDefault();
      event.stopPropagation();
      element.removeClass("is-drop-target");
      const sourceId =
        this.draggedNodeId ?? event.dataTransfer?.getData("text/x-omind-node") ?? null;
      this.draggedNodeId = null;
      if (!sourceId || !this.document) return;
      const before = cloneDocument(this.document);
      if (!moveAsChild(this.document.root, sourceId, nodeId)) return;
      this.history.checkpoint(before);
      this.selectOnly(sourceId);
      this.scheduleSave();
      this.render();
    });
    element.addEventListener("dragend", () => {
      this.draggedNodeId = null;
      element.removeClass("is-dragging");
      this.shellEl?.querySelectorAll(".is-drop-target").forEach((item) =>
        item.removeClass("is-drop-target"),
      );
    });
  }

  private startCanvasDrag(event: PointerEvent, viewport: HTMLElement): void {
    if (event.button !== 0) return;
    this.draggingCanvas = true;
    this.dragOrigin = { x: event.clientX, y: event.clientY };
    this.panOrigin = { ...this.pan };
    viewport.setPointerCapture(event.pointerId);
    viewport.addClass("is-panning");
    if ((event.target as HTMLElement).closest(".omind-map-node") === null) {
      this.selectedIds.clear();
      this.primarySelection = null;
      this.updateSelectionUi();
    }
  }

  private moveCanvasDrag(event: PointerEvent): void {
    if (!this.draggingCanvas) return;
    this.pan = {
      x: this.panOrigin.x + event.clientX - this.dragOrigin.x,
      y: this.panOrigin.y + event.clientY - this.dragOrigin.y,
    };
    const scene = this.bodyEl?.querySelector<HTMLElement>(".omind-map-scene");
    scene?.style.setProperty("--omind-transform", this.getMapTransform());
  }

  private endCanvasDrag(event: PointerEvent, viewport: HTMLElement): void {
    if (!this.draggingCanvas) return;
    this.draggingCanvas = false;
    if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
    viewport.removeClass("is-panning");
  }

  private handleWheel(event: WheelEvent): void {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      this.setZoom(this.zoom + (event.deltaY > 0 ? -0.08 : 0.08), false);
      return;
    }
    this.pan.x -= event.deltaX;
    this.pan.y -= event.deltaY;
    const scene = this.bodyEl?.querySelector<HTMLElement>(".omind-map-scene");
    scene?.style.setProperty("--omind-transform", this.getMapTransform());
  }

  private setZoom(value: number, rerender = true): void {
    this.zoom = Math.min(2.25, Math.max(0.35, Math.round(value * 100) / 100));
    if (rerender) this.render();
  }

  private fitMap(): void {
    if (!this.bodyEl || this.mapPositions.length === 0) return;
    const viewport = this.bodyEl.querySelector<HTMLElement>(".omind-map-viewport");
    if (!viewport) return;
    const minX = Math.min(...this.mapPositions.map((entry) => entry.x - entry.width / 2));
    const maxX = Math.max(...this.mapPositions.map((entry) => entry.x + entry.width / 2));
    const minY = Math.min(...this.mapPositions.map((entry) => entry.y - entry.height / 2));
    const maxY = Math.max(...this.mapPositions.map((entry) => entry.y + entry.height / 2));
    const width = Math.max(1, maxX - minX + 140);
    const height = Math.max(1, maxY - minY + 140);
    this.zoom = Math.min(1.35, Math.max(0.35, Math.min(viewport.clientWidth / width, viewport.clientHeight / height)));
    const anchorX = viewport.clientWidth * 0.16;
    const anchorY = viewport.clientHeight * 0.5;
    this.pan = {
      x: viewport.clientWidth / 2 - anchorX - ((minX + maxX) / 2) * this.zoom,
      y: viewport.clientHeight / 2 - anchorY - ((minY + maxY) / 2) * this.zoom,
    };
    this.render();
  }

  private getMapTransform(): string {
    return `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.zoom})`;
  }

  private focusSearch(): void {
    if (this.mode === "mind-map" && !this.mapMenuOpen) {
      this.mapMenuOpen = true;
      this.render();
      window.setTimeout(() => {
        this.searchInputEl?.focus();
        this.searchInputEl?.select();
      }, 0);
      return;
    }
    this.searchInputEl?.focus();
    this.searchInputEl?.select();
  }

  private matchesSearch(node: MindNode): boolean {
    return this.searchTerm.trim() !== "" && node.text.toLowerCase().includes(this.searchTerm.toLowerCase());
  }

  private selectNextSearchResult(direction: -1 | 1): void {
    if (!this.document || !this.searchTerm.trim()) return;
    const matches = flattenAll(this.document.root).filter((node) => this.matchesSearch(node));
    if (matches.length === 0) return;
    this.searchIndex = (this.searchIndex + direction + matches.length) % matches.length;
    const target = matches[this.searchIndex];
    if (!target) return;
    this.selectOnly(target.id);
    this.render();
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.flushSave();
    }, 250);
  }

  private async flushSave(): Promise<void> {
    if (!this.file || !this.document) return;
    const next = serializeOMindMarkdown(this.document);
    if (next === this.sourceText) return;
    let conflict = false;
    this.saving = true;
    try {
      await this.app.vault.process(this.file, (current) => {
        if (current !== this.sourceText) {
          conflict = true;
          return current;
        }
        this.sourceText = next;
        return next;
      });
      if (conflict) {
        new Notice("OMind did not overwrite the file because it changed outside this view.");
      }
    } finally {
      this.saving = false;
    }
  }
}
