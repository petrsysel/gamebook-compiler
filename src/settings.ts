import { App, PluginSettingTab, Setting } from "obsidian";
import GamebookCompilerPlugin from "./main";

export type GamebookSettings = {
	seed: string;
	outputFolder: string;
	title: string;
	includeTitlePage: boolean;
	includeRules: boolean;
	includeBackCover: boolean;
	openAfterCompile: boolean;
	openTarget: "file" | "folder";
};

export const DEFAULT_SETTINGS: GamebookSettings = {
	seed: "default",
	outputFolder: "gamebook-output",
	title: "Gamebook",
	includeTitlePage: true,
	includeRules: true,
	includeBackCover: true,
	openAfterCompile: true,
	openTarget: "file",
};

export class GamebookSettingTab extends PluginSettingTab {
	plugin: GamebookCompilerPlugin;

	constructor(app: App, plugin: GamebookCompilerPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Scene order seed")
			.setDesc("Deterministic ordering seed for scene numbers after scene 1.")
			.addText((text) =>
				text
					.setPlaceholder("Default")
					.setValue(this.plugin.settings.seed)
					.onChange(async (value) => {
						this.plugin.settings.seed = value.trim() || "default";
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Output folder")
			.setDesc("Vault-relative folder where compiled docx is stored.")
			.addText((text) =>
				text
					.setPlaceholder("Gamebook-output")
					.setValue(this.plugin.settings.outputFolder)
					.onChange(async (value) => {
						this.plugin.settings.outputFolder = value.trim() || "gamebook-output";
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Gamebook title")
			.setDesc("Default title used in generated documents when metadata file has no title.")
			.addText((text) =>
				text
					.setPlaceholder("Gamebook")
					.setValue(this.plugin.settings.title)
					.onChange(async (value) => {
						this.plugin.settings.title = value.trim() || "Gamebook";
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Open output after compile")
			.setDesc("Open output after a successful compile.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.openAfterCompile).onChange(async (value) => {
					this.plugin.settings.openAfterCompile = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Open target")
			.setDesc("Choose whether to open the output file or output folder after compile.")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("file", "File")
					.addOption("folder", "Folder")
					.setValue(this.plugin.settings.openTarget)
					.onChange(async (value: string) => {
						if (value !== "file" && value !== "folder") {
							return;
						}
						this.plugin.settings.openTarget = value;
						await this.plugin.saveSettings();
					}),
			);


		new Setting(containerEl)
			.setName("Front and back matter")
			.setDesc("Choose which support sections are included in the compiled document.")
			.setHeading();

		new Setting(containerEl)
			.setName("Include title page")
			.setDesc("Compile a title page from metadata.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.includeTitlePage).onChange(async (value) => {
					this.plugin.settings.includeTitlePage = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Include rules")
			.setDesc("Compile content from gamebook/rules.md.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.includeRules).onChange(async (value) => {
					this.plugin.settings.includeRules = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Include back cover")
			.setDesc("Compile content from gamebook/back-cover.md.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.includeBackCover).onChange(async (value) => {
					this.plugin.settings.includeBackCover = value;
					await this.plugin.saveSettings();
				}),
			);

	}
}
