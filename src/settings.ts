import { App, PluginSettingTab, Setting } from "obsidian";
import GamebookCompilerPlugin from "./main";

export type GamebookSettings = {
	seed: string;
	outputFolder: string;
	title: string;
	openAfterCompile: boolean;
	openTarget: "file" | "folder";
	generatePdf: boolean;
};

export const DEFAULT_SETTINGS: GamebookSettings = {
	seed: "default",
	outputFolder: "gamebook-output",
	title: "Gamebook",
	openAfterCompile: false,
	openTarget: "folder",
	generatePdf: true,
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
			.setName("Seed")
			.setDesc("Deterministic ordering seed for scene numbers after scene 1.")
			.addText((text) =>
				text
					.setPlaceholder("default")
					.setValue(this.plugin.settings.seed)
					.onChange(async (value) => {
						this.plugin.settings.seed = value.trim() || "default";
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Output folder")
			.setDesc("Vault-relative folder where compiled HTML is stored.")
			.addText((text) =>
				text
					.setPlaceholder("gamebook-output")
					.setValue(this.plugin.settings.outputFolder)
					.onChange(async (value) => {
						this.plugin.settings.outputFolder = value.trim() || "gamebook-output";
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Gamebook title")
			.setDesc("Title used in the generated HTML document.")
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
					.onChange(async (value: "file" | "folder") => {
						this.plugin.settings.openTarget = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Generate PDF")
			.setDesc("Generate gamebook.pdf together with gamebook.html.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.generatePdf).onChange(async (value) => {
					this.plugin.settings.generatePdf = value;
					await this.plugin.saveSettings();
				}),
			);
	}
}
