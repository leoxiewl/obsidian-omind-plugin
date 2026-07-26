import {
  App,
  PluginSettingTab,
  Setting,
  TFolder,
  normalizePath,
} from "obsidian";
import type OMindPlugin from "./main";

export type OMindDefaultView = "mind-map" | "outline";

export interface OMindSettings {
  newMapFolder: string;
  defaultView: OMindDefaultView;
  openOMindFilesAutomatically: boolean;
  showFileExplorerBadges: boolean;
  showEditingTooltip: boolean;
  defaultZoom: number;
}

export const DEFAULT_OMIND_SETTINGS: OMindSettings = {
  newMapFolder: "",
  defaultView: "mind-map",
  openOMindFilesAutomatically: true,
  showFileExplorerBadges: true,
  showEditingTooltip: true,
  defaultZoom: 1,
};

export function normalizeOMindSettings(
  stored: Partial<OMindSettings> | null | undefined,
): OMindSettings {
  const defaultView =
    stored?.defaultView === "outline" ? "outline" : "mind-map";
  const defaultZoom =
    typeof stored?.defaultZoom === "number" && Number.isFinite(stored.defaultZoom)
      ? Math.min(1.4, Math.max(0.6, stored.defaultZoom))
      : DEFAULT_OMIND_SETTINGS.defaultZoom;

  return {
    newMapFolder:
      typeof stored?.newMapFolder === "string"
        ? normalizePath(stored.newMapFolder).replace(/^\/|\/$/g, "")
        : DEFAULT_OMIND_SETTINGS.newMapFolder,
    defaultView,
    openOMindFilesAutomatically:
      stored?.openOMindFilesAutomatically ??
      DEFAULT_OMIND_SETTINGS.openOMindFilesAutomatically,
    showFileExplorerBadges:
      stored?.showFileExplorerBadges ??
      DEFAULT_OMIND_SETTINGS.showFileExplorerBadges,
    showEditingTooltip:
      stored?.showEditingTooltip ?? DEFAULT_OMIND_SETTINGS.showEditingTooltip,
    defaultZoom,
  };
}

export class OMindSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly omindPlugin: OMindPlugin,
  ) {
    super(app, omindPlugin);
    this.icon = "network";
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("omind-settings");

    const intro = containerEl.createDiv({ cls: "omind-settings-intro" });
    const introMark = intro.createDiv({ cls: "omind-settings-intro-mark" });
    introMark.createSpan();
    const introCopy = intro.createDiv();
    introCopy.createEl("h2", { text: "OMind" });
    introCopy.createEl("p", {
      text: "Shape linked notes into an XMind-inspired thinking canvas.",
    });

    new Setting(containerEl).setName("Files and opening").setHeading();

    const folders = this.app.vault
      .getAllLoadedFiles()
      .filter((file): file is TFolder => file instanceof TFolder)
      .sort((left, right) => left.path.localeCompare(right.path));

    new Setting(containerEl)
      .setName("New map folder")
      .setDesc("Choose where newly created OMind files are saved.")
      .addDropdown((dropdown) => {
        dropdown.addOption("", "Vault root");
        for (const folder of folders) {
          if (folder.path) dropdown.addOption(folder.path, folder.path);
        }
        dropdown
          .setValue(this.omindPlugin.settings.newMapFolder)
          .onChange((value) => {
            void this.omindPlugin.updateSettings({
              newMapFolder: value,
            });
          });
      });

    new Setting(containerEl)
      .setName("Default view")
      .setDesc("The view used when opening a new OMind tab.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("mind-map", "Mind map")
          .addOption("outline", "Outline")
          .setValue(this.omindPlugin.settings.defaultView)
          .onChange((value) => {
            void this.omindPlugin.updateSettings({
              defaultView:
                value === "outline" ? "outline" : "mind-map",
            });
          }),
      );

    new Setting(containerEl)
      .setName("Open OMind files automatically")
      .setDesc(
        "Single-clicking a file marked with “omind: true” opens it directly in OMind.",
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.omindPlugin.settings.openOMindFilesAutomatically)
          .onChange((value) => {
            void this.omindPlugin.updateSettings({
              openOMindFilesAutomatically: value,
            });
          }),
      );

    new Setting(containerEl)
      .setName("Show OMind badges")
      .setDesc("Mark OMind files with a compact badge in the file explorer.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.omindPlugin.settings.showFileExplorerBadges)
          .onChange((value) => {
            void this.omindPlugin.updateSettings({
              showFileExplorerBadges: value,
            });
          }),
      );

    new Setting(containerEl).setName("Canvas").setHeading();

    new Setting(containerEl)
      .setName("Default zoom")
      .setDesc("Initial scale for newly opened mind maps.")
      .addSlider((slider) =>
        slider
          .setLimits(0.6, 1.4, 0.05)
          .setValue(this.omindPlugin.settings.defaultZoom)
          .setDynamicTooltip()
          .onChange((value) => {
            void this.omindPlugin.updateSettings({
              defaultZoom: value,
            });
          }),
      );

    new Setting(containerEl)
      .setName("Show editing hint")
      .setDesc("Show the “Edit topic” label below a node while editing.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.omindPlugin.settings.showEditingTooltip)
          .onChange((value) => {
            void this.omindPlugin.updateSettings({
              showEditingTooltip: value,
            });
          }),
      );

    new Setting(containerEl).setName("Node operations").setHeading();
    this.addShortcutSetting("Add child node", "Tab");
    this.addShortcutSetting("Add sibling node", "Enter");
    this.addShortcutSetting("Edit selected node", "Space / F2");
    this.addShortcutSetting("Delete selected node", "Delete / Backspace");
  }

  private addShortcutSetting(name: string, shortcut: string): void {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc("XMind-compatible shortcut")
      .then((setting) => {
        setting.controlEl.createEl("kbd", {
          cls: "omind-settings-shortcut",
          text: shortcut,
        });
      });
  }
}
