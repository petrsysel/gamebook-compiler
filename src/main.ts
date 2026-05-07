import { FileSystemAdapter, MarkdownView, Notice, Plugin, TFile, TFolder, normalizePath } from "obsidian";
import { assignNumbers } from "./compiler/assignNumbers";
import { collectGraph } from "./compiler/collectGraph";
import { replaceLinks } from "./compiler/replaceLinks";
import { applyCzechNonBreakingSpaces } from "./compiler/typography";
import { renderHtmlDocument } from "./renderer/renderHtml";
import { renderMarkdown } from "./renderer/renderMarkdown";
import { renderPdfDocumentWithFrontMatter } from "./renderer/renderPdf";
import { DEFAULT_SETTINGS, GamebookSettingTab, GamebookSettings } from "./settings";
import { DEFAULT_GAMEBOOK_THEME } from "./styles/defaultTheme";
import { MissingLink } from "./compiler/types";
import { renderDocxDocumentWithFrontMatter } from "./renderer/renderDocx";

const BOOK_CONTENT_FOLDER = "gamebook";
const METADATA_PATH = `${BOOK_CONTENT_FOLDER}/metadata.md`;
const RULES_PATH = `${BOOK_CONTENT_FOLDER}/rules.md`;
const BACK_COVER_PATH = `${BOOK_CONTENT_FOLDER}/back-cover.md`;

export default class GamebookCompilerPlugin extends Plugin {
	settings: GamebookSettings;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.addSettingTab(new GamebookSettingTab(this.app, this));

		this.addCommand({
			id: "compile-to-docx",
			name: "Compile to DOCX",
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
		this.addCommand({
			id: "create-gamebook-support-files",
			name: "Create support files",
			callback: () => {
				void this.createSupportFiles();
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

			const support = await this.loadSupportContent();
			const outputDocx = await renderDocxDocumentWithFrontMatter(support.metadata, support.rulesMarkdown, support.backCoverMarkdown, scenes, async (sourcePath, linkPath, widthHint) => {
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
			const preferredPath = normalizePath(`${this.settings.outputFolder}/gamebook.docx`);
			const outputPath = this.getAvailableFilePath(preferredPath);
			await this.app.vault.createBinary(outputPath, outputDocx);
			await this.updateDocxIndex();
			const uniqueWarnings = this.deduplicateMissingLinks(graph.missingLinks);
			await this.writeWarningsReport(uniqueWarnings);

			const warningCount = uniqueWarnings.length;
			const detail = warningCount > 0 ? ` (${warningCount} warning links)` : "";
			new Notice(`Gamebook DOCX compiled: ${outputPath}${detail}`);
			const outputFileName = this.getFileName(outputPath);

			if (this.settings.openAfterCompile && this.settings.openTarget === "file") {
				this.openFileInSystemViewer(this.settings.outputFolder, outputFileName);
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
			const support = await this.loadSupportContent();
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
				title: support.metadata.title,
				subtitle: support.metadata.subtitle,
				author: support.metadata.author,
				css: DEFAULT_GAMEBOOK_THEME,
				rulesHtml: support.rulesHtml,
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
					const pdfData = await renderPdfDocumentWithFrontMatter(support.metadata, support.rulesMarkdown, scenePdfData);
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

	private async createSupportFiles(): Promise<void> {
		await this.ensureFolder(BOOK_CONTENT_FOLDER);
		await this.createVaultFileIfMissing(
			METADATA_PATH,
			["title: Gamebook", "subtitle: ", "author: ", "", "<!-- Fill values for title page -->", ""].join("\n"),
		);
		await this.createVaultFileIfMissing(
			RULES_PATH,
			["# Pravidla", "", "Sem napiš pravidla hry. Tento obsah se vloží za titulní stránku.", ""].join("\n"),
		);
		await this.createVaultFileIfMissing(
			BACK_COVER_PATH,
			["# Zadní strana", "", "Krátký popis knihy pro budoucí použití (např. zadní strana zinu).", ""].join("\n"),
		);
		new Notice(`Created: ${METADATA_PATH}, ${RULES_PATH}, ${BACK_COVER_PATH}`);
	}

	private async loadSupportContent(): Promise<{
		metadata: { title: string; author: string; subtitle?: string };
		rulesMarkdown: string;
		rulesHtml: string;
		backCoverMarkdown: string;
	}> {
		const metadataMarkdown = await this.readOptionalFile(METADATA_PATH);
		const rulesMarkdown = await this.readOptionalFile(RULES_PATH);
		const backCoverMarkdown = await this.readOptionalFile(BACK_COVER_PATH);
		const metadata = this.parseMetadata(metadataMarkdown);
		const rulesHtml = rulesMarkdown.trim().length > 0 ? await renderMarkdown(applyCzechNonBreakingSpaces(rulesMarkdown)) : "";
		return { metadata, rulesMarkdown: applyCzechNonBreakingSpaces(rulesMarkdown), rulesHtml, backCoverMarkdown };
	}

	private parseMetadata(markdown: string): { title: string; author: string; subtitle?: string } {
		const fallback = { title: this.settings.title, author: "", subtitle: undefined as string | undefined };
		if (!markdown.trim()) {
			return fallback;
		}
		const values: Record<string, string> = {};
		for (const line of markdown.split(/\r?\n/)) {
			const m = line.match(/^\s*([a-zA-Z]+)\s*:\s*(.*?)\s*$/);
			if (!m) {
				continue;
			}
			const key = m[1];
			if (!key) {
				continue;
			}
			values[key.toLowerCase()] = m[2] ?? "";
		}
		return {
			title: values.title?.trim() || fallback.title,
			author: values.author?.trim() || "",
			subtitle: values.subtitle?.trim() || undefined,
		};
	}

	private async readOptionalFile(path: string): Promise<string> {
		const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
		if (!(file instanceof TFile)) {
			return "";
		}
		return await this.app.vault.cachedRead(file);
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

	private async createVaultFileIfMissing(path: string, content: string): Promise<TFile> {
		const normalized = normalizePath(path);
		const existing = this.app.vault.getAbstractFileByPath(normalized);
		if (existing instanceof TFile) {
			return existing;
		}
		if (existing instanceof TFolder) {
			throw new Error(`Expected file path but found folder: ${normalized}`);
		}
		return await this.app.vault.create(normalized, content);
	}

	private getAvailableFilePath(preferredPath: string): string {
		const normalized = normalizePath(preferredPath);
		if (!this.app.vault.getAbstractFileByPath(normalized)) {
			return normalized;
		}

		const slash = normalized.lastIndexOf("/");
		const folder = slash >= 0 ? normalized.slice(0, slash + 1) : "";
		const fileName = slash >= 0 ? normalized.slice(slash + 1) : normalized;
		const dot = fileName.lastIndexOf(".");
		const base = dot > 0 ? fileName.slice(0, dot) : fileName;
		const ext = dot > 0 ? fileName.slice(dot) : "";

		let index = 2;
		while (true) {
			const candidate = `${folder}${base} (${index})${ext}`;
			if (!this.app.vault.getAbstractFileByPath(candidate)) {
				return candidate;
			}
			index += 1;
		}
	}

	private getFileName(vaultPath: string): string {
		const normalized = normalizePath(vaultPath);
		const slash = normalized.lastIndexOf("/");
		return slash >= 0 ? normalized.slice(slash + 1) : normalized;
	}

	private async updateDocxIndex(): Promise<void> {
		const outputPrefix = `${normalizePath(this.settings.outputFolder)}/`;
		const docxFiles = this.app.vault
			.getFiles()
			.filter((f) => f.path.startsWith(outputPrefix) && f.extension.toLowerCase() === "docx")
			.sort((a, b) => b.stat.mtime - a.stat.mtime);
		const folderUri = this.getOutputFolderFileUri();

		const lines: string[] = [
			"# DOCX exports",
			"",
			`Count: **${docxFiles.length}**`,
			folderUri ? `Folder: [Open output folder](${folderUri})` : "Folder: (desktop file link unavailable)",
			"",
		];

		if (docxFiles.length === 0) {
			lines.push("No DOCX exports yet.", "");
		} else {
			for (const file of docxFiles) {
				const modified = new Date(file.stat.mtime).toLocaleString();
				const sizeKb = (file.stat.size / 1024).toFixed(1);
				lines.push(`- \`${this.getFileName(file.path)}\` — ${sizeKb} KB — ${modified}`);
			}
			lines.push("");
		}

		const indexPath = normalizePath(`${this.settings.outputFolder}/index.md`);
		await this.upsertVaultFile(indexPath, lines.join("\n"));
	}

	private getOutputFolderFileUri(): string | null {
		const adapter = this.app.vault.adapter;
		if (!(adapter instanceof FileSystemAdapter)) {
			return null;
		}
		const basePath = adapter.getBasePath().replace(/\\/g, "/");
		const folder = normalizePath(this.settings.outputFolder);
		const absolute = `${basePath}/${folder}`;
		const encoded = absolute
			.split("/")
			.map((segment) => encodeURIComponent(segment))
			.join("/");
		return `file:///${encoded}`;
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
