import {
  addIcon,
  Menu,
  MarkdownView,
  Notice,
  Plugin,
  TAbstractFile,
  TFile,
  TFolder,
  normalizePath,
  type WorkspaceLeaf,
} from "obsidian";
import {
  createInitialOMindMarkdown,
  isOMindMarkdown,
} from "./persistence/markdown";
import {
  DEFAULT_OMIND_SETTINGS,
  normalizeOMindSettings,
  OMindSettingTab,
  type OMindSettings,
} from "./settings";
import { OMIND_VIEW_TYPE, OMindView } from "./views/omind-view";

export default class OMindPlugin extends Plugin {
  private pendingAutomaticOpens = new Set<string>();
  private fileExplorerObserver: MutationObserver | null = null;
  private fileBadgeRefreshFrame: number | null = null;
  settings: OMindSettings = DEFAULT_OMIND_SETTINGS;

  async onload(): Promise<void> {
    await this.loadSettings();
    addIcon(
      "omind-logo",
      [
        '<path d="M8.25 12a3.75 3.75 0 1 0 7.5 0 3.75 3.75 0 1 0-7.5 0" />',
        '<path d="M8.4 10.95 5.2 7.75" />',
        '<path d="M15.6 10.95 18.8 7.75" />',
        '<path d="M12 15.75v3.05" />',
        '<path d="M2.75 5.3a2.45 2.45 0 1 0 4.9 0 2.45 2.45 0 1 0-4.9 0" />',
        '<path d="M16.35 5.3a2.45 2.45 0 1 0 4.9 0 2.45 2.45 0 1 0-4.9 0" />',
        '<path d="M9.55 21.25a2.45 2.45 0 1 0 4.9 0 2.45 2.45 0 1 0-4.9 0" />',
      ].join(""),
    );
    this.registerView(
      OMIND_VIEW_TYPE,
      (leaf) => new OMindView(leaf, () => this.settings),
    );
    this.addSettingTab(new OMindSettingTab(this.app, this));
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        if (!file || !this.isOMindFile(file)) return;
        this.queueAutomaticOpen(file);
      }),
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (
          !(leaf?.view instanceof MarkdownView) ||
          !leaf.view.file ||
          !this.isOMindFile(leaf.view.file)
        ) {
          return;
        }
        this.queueAutomaticOpen(leaf.view.file, leaf);
      }),
    );

    const ribbonAction = this.addRibbonIcon("omind-logo", "Open OMind", () => {
      void this.openOMindFromRibbon();
    });
    ribbonAction.addClass("omind-ribbon-action");

    this.addCommand({
      id: "create-map",
      name: "Create new map",
      callback: () => {
        void this.createMap();
      },
    });

    this.addCommand({
      id: "open-current-file",
      name: "Open current file as a map",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;
        const eligible = this.isOMindFile(file);
        if (eligible && !checking) void this.openMap(file);
        return eligible;
      },
    });

    this.addCommand({
      id: "toggle-view",
      name: "Switch between outline and mind map",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(OMindView);
        if (!view) return false;
        if (!checking) view.toggleMode();
        return true;
      },
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile) => {
        if (!(file instanceof TFile) || !this.isOMindFile(file)) return;
        menu.addItem((item) =>
          item
            .setTitle("Open in OMind")
            .setIcon("network")
            .onClick(() => this.openMap(file)),
        );
      }),
    );

    this.app.workspace.onLayoutReady(() => {
      this.observeFileExplorer();
      for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
        if (leaf.view instanceof MarkdownView && leaf.view.file && this.isOMindFile(leaf.view.file)) {
          this.queueAutomaticOpen(leaf.view.file, leaf);
        }
      }
      this.registerEvent(
        this.app.vault.on("modify", (file) => {
          if (!(file instanceof TFile)) return;
          this.scheduleFileBadgeRefresh();
          for (const leaf of this.app.workspace.getLeavesOfType(OMIND_VIEW_TYPE)) {
            if (leaf.view instanceof OMindView) {
              void leaf.view.handleExternalModify(file);
            }
          }
        }),
      );
      this.registerEvent(
        this.app.vault.on("rename", (file, oldPath) => {
          if (!(file instanceof TFile)) return;
          this.scheduleFileBadgeRefresh();
          for (const leaf of this.app.workspace.getLeavesOfType(OMIND_VIEW_TYPE)) {
            if (leaf.view instanceof OMindView) {
              leaf.view.handleRename(file, oldPath);
            }
          }
        }),
      );
      this.registerEvent(
        this.app.vault.on("create", () => this.scheduleFileBadgeRefresh()),
      );
      this.registerEvent(
        this.app.vault.on("delete", () => this.scheduleFileBadgeRefresh()),
      );
      this.registerEvent(
        this.app.metadataCache.on("changed", () =>
          this.scheduleFileBadgeRefresh(),
        ),
      );
    });
  }

  async onunload(): Promise<void> {
    this.teardownFileExplorerBadges();
    for (const leaf of this.app.workspace.getLeavesOfType(OMIND_VIEW_TYPE)) {
      leaf.detach();
    }
  }

  private isOMindFile(file: TFile): boolean {
    if (file.extension !== "md") return false;
    const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
    return frontmatter?.omind === true;
  }

  private async openOMindFromRibbon(): Promise<void> {
    const activeFile = this.app.workspace.getActiveFile();
    if (activeFile && this.isOMindFile(activeFile)) {
      await this.openMap(activeFile);
      return;
    }

    const openLeaf = this.app.workspace.getLeavesOfType(OMIND_VIEW_TYPE)[0];
    if (openLeaf) {
      await this.app.workspace.revealLeaf(openLeaf);
      return;
    }

    await this.createMap();
  }

  private async createMap(): Promise<void> {
    const baseName = "Untitled OMind";
    const folder = this.settings.newMapFolder;
    if (
      folder &&
      !(this.app.vault.getAbstractFileByPath(folder) instanceof TFolder)
    ) {
      new Notice(`OMind folder not found: ${folder}`);
      return;
    }
    let suffix = 0;
    let path: string;
    let fileName: string;
    do {
      fileName = `${baseName}${suffix === 0 ? "" : ` ${suffix + 1}`}.md`;
      path = normalizePath(folder ? `${folder}/${fileName}` : fileName);
      suffix += 1;
    } while (this.app.vault.getAbstractFileByPath(path));

    const title = fileName.replace(/\.md$/i, "");
    const file = await this.app.vault.create(path, createInitialOMindMarkdown(title));
    await this.openMap(file);
    new Notice("OMind map created. Press Space to edit the central topic.");
  }

  private async openMap(file: TFile, targetLeaf?: WorkspaceLeaf): Promise<void> {
    const source = await this.app.vault.cachedRead(file);
    if (!isOMindMarkdown(source)) {
      new Notice("Add “omind: true” to this file's frontmatter before opening it in OMind.");
      return;
    }

    if (targetLeaf) {
      await this.openMapInLeaf(file, targetLeaf);
      return;
    }

    const existing = this.findOpenLeaf(file.path);
    if (existing) {
      await this.app.workspace.revealLeaf(existing);
      return;
    }
    const leaf = this.app.workspace.getLeaf("tab");
    await this.openMapInLeaf(file, leaf);
  }

  private queueAutomaticOpen(file: TFile, preferredLeaf?: WorkspaceLeaf): void {
    if (!this.settings.openOMindFilesAutomatically) return;
    if (this.pendingAutomaticOpens.has(file.path)) return;
    this.pendingAutomaticOpens.add(file.path);
    window.setTimeout(() => {
      void this.openMarkdownLeafAsMap(file, preferredLeaf).finally(() => {
        this.pendingAutomaticOpens.delete(file.path);
      });
    });
  }

  private async openMarkdownLeafAsMap(
    file: TFile,
    preferredLeaf?: WorkspaceLeaf,
  ): Promise<void> {
    if (
      preferredLeaf?.view instanceof MarkdownView &&
      preferredLeaf.view.file?.path === file.path
    ) {
      await this.openMap(file, preferredLeaf);
      return;
    }

    const activeLeaf = this.app.workspace.activeLeaf;
    if (
      activeLeaf?.view instanceof MarkdownView &&
      activeLeaf.view.file?.path === file.path
    ) {
      await this.openMap(file, activeLeaf);
      return;
    }

    const matchingLeaf = this.app.workspace
      .getLeavesOfType("markdown")
      .find(
        (leaf) =>
          leaf.view instanceof MarkdownView &&
          leaf.view.file?.path === file.path,
      );
    if (matchingLeaf) {
      await this.openMap(file, matchingLeaf);
    }
  }

  private async openMapInLeaf(file: TFile, leaf: WorkspaceLeaf): Promise<void> {
    await leaf.setViewState({
      type: OMIND_VIEW_TYPE,
      active: true,
      state: { file: file.path, mode: this.settings.defaultView },
    });
    await this.app.workspace.revealLeaf(leaf);
  }

  private async loadSettings(): Promise<void> {
    this.settings = normalizeOMindSettings(
      (await this.loadData()) as Partial<OMindSettings> | null,
    );
  }

  async updateSettings(patch: Partial<OMindSettings>): Promise<void> {
    const previousZoom = this.settings.defaultZoom;
    this.settings = normalizeOMindSettings({
      ...this.settings,
      ...patch,
    });
    await this.saveData(this.settings);

    const resetZoom = previousZoom !== this.settings.defaultZoom;
    for (const leaf of this.app.workspace.getLeavesOfType(OMIND_VIEW_TYPE)) {
      if (leaf.view instanceof OMindView) {
        leaf.view.handleSettingsChanged(resetZoom);
      }
    }

    if (this.settings.openOMindFilesAutomatically) {
      for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
        if (
          leaf.view instanceof MarkdownView &&
          leaf.view.file &&
          this.isOMindFile(leaf.view.file)
        ) {
          this.queueAutomaticOpen(leaf.view.file, leaf);
        }
      }
    }
    this.scheduleFileBadgeRefresh();
  }

  private observeFileExplorer(): void {
    this.fileExplorerObserver?.disconnect();
    this.fileExplorerObserver = new MutationObserver((mutations) => {
      const fileExplorerChanged = mutations.some((mutation) => {
        const target =
          mutation.target instanceof Element ? mutation.target : null;
        if (
          target?.closest(
            ".nav-files-container, .workspace-leaf-content[data-type='file-explorer']",
          )
        ) {
          return true;
        }
        return Array.from(mutation.addedNodes).some(
          (node) =>
            node instanceof Element &&
            (node.matches(
              ".nav-files-container, .nav-file-title[data-path], .workspace-leaf-content[data-type='file-explorer']",
            ) ||
              Boolean(node.querySelector(".nav-file-title[data-path]"))),
        );
      });
      if (fileExplorerChanged) this.scheduleFileBadgeRefresh();
    });
    this.fileExplorerObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
    this.scheduleFileBadgeRefresh();
  }

  private scheduleFileBadgeRefresh(): void {
    if (this.fileBadgeRefreshFrame !== null) return;
    this.fileBadgeRefreshFrame = window.requestAnimationFrame(() => {
      this.fileBadgeRefreshFrame = null;
      this.refreshFileExplorerBadges();
    });
  }

  private refreshFileExplorerBadges(): void {
    const titles = document.querySelectorAll<HTMLElement>(
      ".nav-file-title[data-path]",
    );
    for (const title of Array.from(titles)) {
      const path = title.dataset.path;
      const file = path
        ? this.app.vault.getAbstractFileByPath(path)
        : null;
      const isOMind =
        this.settings.showFileExplorerBadges &&
        file instanceof TFile &&
        this.isOMindFile(file);
      title.toggleClass("is-omind-file", isOMind);

      const existingBadge = title.querySelector(
        ":scope > .omind-file-badge",
      ) as HTMLElement | null;
      if (!isOMind) {
        existingBadge?.remove();
        continue;
      }
      if (!existingBadge) {
        title.createSpan({
          cls: "omind-file-badge",
          text: "OMIND",
          attr: {
            "aria-hidden": "true",
            title: "OMind mind map",
          },
        });
      }
    }
  }

  private teardownFileExplorerBadges(): void {
    this.fileExplorerObserver?.disconnect();
    this.fileExplorerObserver = null;
    if (this.fileBadgeRefreshFrame !== null) {
      window.cancelAnimationFrame(this.fileBadgeRefreshFrame);
      this.fileBadgeRefreshFrame = null;
    }
    document
      .querySelectorAll<HTMLElement>(".omind-file-badge")
      .forEach((badge) => badge.remove());
    document
      .querySelectorAll<HTMLElement>(".nav-file-title.is-omind-file")
      .forEach((title) => title.removeClass("is-omind-file"));
  }

  private findOpenLeaf(path: string): WorkspaceLeaf | null {
    for (const leaf of this.app.workspace.getLeavesOfType(OMIND_VIEW_TYPE)) {
      if (leaf.view instanceof OMindView && leaf.view.getFilePath() === path) {
        return leaf;
      }
    }
    return null;
  }
}
