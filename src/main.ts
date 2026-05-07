import { FileSystemAdapter, MarkdownView, Notice, Plugin, TFile, TFolder, normalizePath } from "obsidian";
import { assignNumbers } from "./compiler/assignNumbers";
import { collectGraph } from "./compiler/collectGraph";
import { replaceLinks } from "./compiler/replaceLinks";
import { applyCzechNonBreakingSpaces } from "./compiler/typography";
import { renderDocxDocument } from "./renderer/renderDocx";
import { renderHtmlDocument } from "./renderer/renderHtml";
import { renderMarkdown } from "./renderer/renderMarkdown";
import { renderPdfDocument } from "./renderer/renderPdf";
import { DEFAULT_SETTINGS, GamebookSettingTab, GamebookSettings } from "./settings";
import { DEFAULT_GAMEBOOK_THEME } from "./styles/defaultTheme";
import { MissingLink } from "./compiler/types";

export default class GamebookCompilerPlugin extends Plugin {
	settings: GamebookSettings;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.addSettingTab(new GamebookSettingTab(this.app, this));

		this.addCommand({
			id: "compile-to-pdf",
			name: "Gamebook Compiler: Compile to PDF",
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
		this.addCommand({
			id: "compile-to-docx",
			name: "Gamebook Compiler: Compile to DOCX",
			checkCallback: (checking: boolean) => {
				const activeFile = this.app.workspace.getActiveFile();
				const isMarkdown = activeFile?.extension === "md";
				if (!isMarkdown) {
					return false;
				}
				if (!checking) {
					void this.compileCurrentNoteToDocx();
				}
				return true;
			},
		});

		this.addCommand({
			id: "open-gamebook-compiler-settings",
			name: "Open settings",
			callback: () => {
				(this.app as unknown as { setting: { open: () => void; openTabById: (id: string) => void } }).setting.open();
				(this.app as unknown as { setting: { open: () => void; openTabById: (id: string) => void } }).setting.openTabById(this.manifest.id);
			},
		});
	}

	private async compileCurrentNoteToDocx(): Promise<void> {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const startFile = view?.file;
		if (!startFile) {
			new Notice("Open a markdown note first.");
			return;
		}

		try {
			const graph = collectGraph(this.app, startFile);
			const numbering = assignNumbers(graph.scenes, startFile.path, this.settings.seed);
			const scenes: { number: number; sourcePath: string; contentMarkdown: string }[] = [];

			for (const sceneFile of numbering.orderedScenes) {
				const rawMarkdown = await this.app.vault.cachedRead(sceneFile);
				const replaced = replaceLinks(rawMarkdown, sceneFile.path, numbering.sceneNumberByPath, this.app, graph.missingLinks);
				const sceneNumber = numbering.sceneNumberByPath.get(sceneFile.path);
				if (sceneNumber !== undefined) {
					scenes.push({
						number: sceneNumber,
						sourcePath: sceneFile.path,
						contentMarkdown: applyCzechNonBreakingSpaces(replaced.markdown),
					});
				}
			}

			const outputDocx = await renderDocxDocument(this.settings.title, scenes, async (sourcePath, linkPath, widthHint) => {
				const dest = this.app.metadataCache.getFirstLinkpathDest(linkPath, sourcePath);
				if (!(dest instanceof TFile)) {
					return null;
				}
				const ext = dest.extension.toLowerCase();
				const typeByExt: Record<string, "png" | "jpg" | "gif" | "bmp"> = {
					png: "png",
					jpg: "jpg",
					jpeg: "jpg",
					gif: "gif",
					bmp: "bmp",
				};
				const imageType = typeByExt[ext];
				if (!imageType) {
					return null;
				}
				const data = await this.app.vault.adapter.readBinary(dest.path);
				return { data: new Uint8Array(data), widthHint, type: imageType };
			});
			await this.ensureFolder(this.settings.outputFolder);
			const outputPath = normalizePath(`${this.settings.outputFolder}/gamebook.docx`);
			await this.upsertBinaryVaultFile(outputPath, outputDocx);
			const uniqueWarnings = this.deduplicateMissingLinks(graph.missingLinks);
			await this.writeWarningsReport(uniqueWarnings);

			const warningCount = uniqueWarnings.length;
			const detail = warningCount > 0 ? ` (${warningCount} warning links)` : "";
			new Notice(`Gamebook DOCX compiled: ${outputPath}${detail}`);

			if (this.settings.openAfterCompile && this.settings.openTarget === "file") {
				this.openFileInSystemViewer(this.settings.outputFolder, "gamebook.docx");
			} else if (this.settings.openAfterCompile && this.settings.openTarget === "folder") {
				this.revealFolderInSystemExplorer(this.settings.outputFolder);
			}
		} catch (error) {
			console.error("Gamebook DOCX compilation failed", error);
			new Notice("Gamebook DOCX compilation failed. See console for details.");
		}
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
				const typographicMarkdown = applyCzechNonBreakingSpaces(replaced.markdown);
				const rendered = await renderMarkdown(typographicMarkdown);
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
			await this.upsertVaultFile(outputPath, outputHtml);
			let pdfGenerated = false;
			let pdfWarning = "";
			const scenePdfData: { number: number; contentMarkdown: string }[] = [];
			if (this.settings.generatePdf) {
				try {
					for (const sceneFile of numbering.orderedScenes) {
						const rawMarkdown = await this.app.vault.cachedRead(sceneFile);
						const replaced = replaceLinks(rawMarkdown, sceneFile.path, numbering.sceneNumberByPath, this.app, graph.missingLinks);
						const sceneNumber = numbering.sceneNumberByPath.get(sceneFile.path);
						if (sceneNumber !== undefined) {
							scenePdfData.push({
								number: sceneNumber,
								contentMarkdown: applyCzechNonBreakingSpaces(replaced.markdown),
							});
						}
					}
					const pdfPath = normalizePath(`${this.settings.outputFolder}/gamebook.pdf`);
					const pdfData = await renderPdfDocument(this.settings.title, scenePdfData);
					await this.upsertBinaryVaultFile(pdfPath, pdfData);
					pdfGenerated = true;
				} catch (pdfError) {
					console.warn("Gamebook PDF generation skipped", pdfError);
					pdfWarning = " (PDF unavailable in this environment)";
				}
			}
			const uniqueWarnings = this.deduplicateMissingLinks(graph.missingLinks);
			await this.writeWarningsReport(uniqueWarnings);

			const warningCount = uniqueWarnings.length;
			const detail = warningCount > 0 ? ` (${warningCount} warning links)` : "";
			const pdfDetail = pdfGenerated ? " + PDF" : "";
			new Notice(`Gamebook compiled: ${outputPath}${pdfDetail}${detail}${pdfWarning}`);
			if (this.settings.openAfterCompile) {
				if (this.settings.openTarget === "folder") {
					this.revealFolderInSystemExplorer(this.settings.outputFolder);
				} else {
					this.openFileInSystemViewer(this.settings.outputFolder, "gamebook.pdf");
				}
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

	private async upsertBinaryVaultFile(path: string, content: Uint8Array): Promise<void> {
		const existing = this.app.vault.getAbstractFileByPath(path);
		if (existing instanceof TFile) {
			await this.app.vault.adapter.writeBinary(path, content);
			return;
		}
		if (existing instanceof TFolder) {
			await this.app.vault.delete(existing, true);
		}
		await this.app.vault.createBinary(path, content);
	}

	private deduplicateMissingLinks(links: MissingLink[]): MissingLink[] {
		const seen = new Set<string>();
		const unique: MissingLink[] = [];
		for (const link of links) {
			const key = `${link.sourcePath}::${link.linkText}`;
			if (seen.has(key)) {
				continue;
			}
			seen.add(key);
			unique.push(link);
		}
		return unique;
	}

	private async writeWarningsReport(warnings: MissingLink[]): Promise<void> {
		const reportPath = normalizePath(`${this.settings.outputFolder}/warnings.md`);
		if (warnings.length === 0) {
			await this.upsertVaultFile(reportPath, "# Gamebook Compiler warnings\n\nNo warning links.\n");
			return;
		}
		const lines = [
			"# Gamebook Compiler warnings",
			`Count: **${warnings.length}**`,
			"",
			...warnings.map((w, index) => `## ${index + 1}. ${w.sourcePath}\n- Link: \`${w.linkText}\``),
			"",
		];
		await this.upsertVaultFile(reportPath, lines.join("\n"));
	}

	private revealFolderInSystemExplorer(vaultRelativeFolder: string): void {
		const adapter = this.app.vault.adapter;
		if (!(adapter instanceof FileSystemAdapter)) {
			return;
		}
		const electronRequire = (window as unknown as { require?: (name: string) => unknown }).require;
		const electron = electronRequire?.("electron") as { shell?: { showItemInFolder: (fullPath: string) => void } } | undefined;
		if (!electron?.shell) {
			return;
		}
		const basePath = adapter.getBasePath();
		const folder = normalizePath(vaultRelativeFolder);
		const folderPath = `${basePath}/${folder}/gamebook.html`;
		electron.shell.showItemInFolder(folderPath);
	}

	private openFileInSystemViewer(vaultRelativeFolder: string, filename: string): void {
		const adapter = this.app.vault.adapter;
		if (!(adapter instanceof FileSystemAdapter)) {
			return;
		}
		const electronRequire = (window as unknown as { require?: (name: string) => unknown }).require;
		const electron = electronRequire?.("electron") as { shell?: { openPath: (fullPath: string) => Promise<string> } } | undefined;
		if (!electron?.shell) {
			return;
		}
		const basePath = adapter.getBasePath();
		const folder = normalizePath(vaultRelativeFolder);
		const filePath = `${basePath}/${folder}/${filename}`;
		void electron.shell.openPath(filePath);
	}
}
