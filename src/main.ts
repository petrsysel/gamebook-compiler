import { MarkdownView, Notice, Plugin, TFile, TFolder, normalizePath } from "obsidian";
import { assignNumbers } from "./compiler/assignNumbers";
import { collectGraph } from "./compiler/collectGraph";
import { replaceLinks } from "./compiler/replaceLinks";
import { renderHtmlDocument } from "./renderer/renderHtml";
import { renderMarkdown } from "./renderer/renderMarkdown";
import { DEFAULT_SETTINGS, GamebookSettingTab, GamebookSettings } from "./settings";
import { DEFAULT_GAMEBOOK_THEME } from "./styles/defaultTheme";

export default class GamebookCompilerPlugin extends Plugin {
	settings: GamebookSettings;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.addSettingTab(new GamebookSettingTab(this.app, this));

		this.addCommand({
			id: "compile-current-note-to-html",
			name: "Gamebook Compiler: Compile current note to HTML",
			checkCallback: (checking: boolean) => {
				const activeFile = this.app.workspace.getActiveFile();
				const isMarkdown = activeFile?.extension === "md";
				if (!isMarkdown) {
					return false;
				}
				if (!checking) {
					void this.compileCurrentNote();
				}
				return true;
			},
		});
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<GamebookSettings>);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	private async compileCurrentNote(): Promise<void> {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const startFile = view?.file;
		if (!startFile) {
			new Notice("Open a markdown note first.");
			return;
		}

		try {
			const graph = collectGraph(this.app, startFile);
			const numbering = assignNumbers(graph.scenes, startFile.path, this.settings.seed);
			const sections: string[] = [];

			for (const sceneFile of numbering.orderedScenes) {
				const rawMarkdown = await this.app.vault.cachedRead(sceneFile);
				const replaced = replaceLinks(rawMarkdown, sceneFile.path, numbering.sceneNumberByPath, this.app, graph.missingLinks);
				const rendered = await renderMarkdown(replaced.markdown);
				sections.push(
					`<section class="scene"><h2>${numbering.sceneNumberByPath.get(sceneFile.path)}</h2><div class="scene-content">${rendered}</div></section>`,
				);
			}

			const outputHtml = renderHtmlDocument({
				title: this.settings.title,
				css: DEFAULT_GAMEBOOK_THEME,
				scenesHtml: sections.join("\n"),
			});

			const outputPath = normalizePath(`${this.settings.outputFolder}/gamebook.html`);
			await this.ensureFolder(this.settings.outputFolder);
			const outputFile = await this.upsertVaultFile(outputPath, outputHtml);

			const warningCount = graph.missingLinks.length;
			const detail = warningCount > 0 ? ` (${warningCount} warning links)` : "";
			new Notice(`Gamebook compiled: ${outputPath}${detail}`);
			if (this.settings.openAfterCompile) {
				await this.app.workspace.getLeaf(true).openFile(outputFile);
			}
		} catch (error) {
			console.error("Gamebook compilation failed", error);
			new Notice("Gamebook compilation failed. See console for details.");
		}
	}

	private async ensureFolder(folderPath: string): Promise<void> {
		const normalized = normalizePath(folderPath);
		if (normalized === ".") {
			return;
		}

		const parts = normalized.split("/").filter((part) => part.length > 0);
		let cursor = "";
		for (const part of parts) {
			cursor = cursor ? `${cursor}/${part}` : part;
			const existing = this.app.vault.getAbstractFileByPath(cursor);
			if (existing instanceof TFolder) {
				continue;
			}
			if (existing instanceof TFile) {
				await this.app.vault.delete(existing, true);
			}
			try {
				await this.app.vault.createFolder(cursor);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				if (!message.includes("Folder already exists")) {
					throw error;
				}
			}
		}
	}

	private async upsertVaultFile(path: string, content: string): Promise<TFile> {
		const existing = this.app.vault.getAbstractFileByPath(path);
		if (existing instanceof TFile) {
			await this.app.vault.modify(existing, content);
			return existing;
		}
		if (existing instanceof TFolder) {
			await this.app.vault.delete(existing, true);
		}
		return await this.app.vault.create(path, content);
	}
}
