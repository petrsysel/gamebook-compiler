import { AlignmentType, Document, ImageRun, Packer, Paragraph, TextRun } from "docx";

type DocxScene = {
	number: number;
	sourcePath: string;
	contentMarkdown: string;
};
type BookMetadata = {
	title: string;
	author: string;
	subtitle?: string;
};
const SECTION_HEADER_BEFORE_TWIPS = 240;
const SECTION_HEADER_AFTER_TWIPS = 60;
const FRONT_TITLE_SIZE = 52;
const FRONT_SUBTITLE_SIZE = 32;
const FRONT_AUTHOR_SIZE = 22;
const USER_HEADING_SIZES: Record<number, number> = {
	1: 32,
	2: 28,
	3: 24,
	4: 22,
	5: 20,
	6: 18,
};

type ResolvedImage = {
	data: Uint8Array;
	widthHint: number | null;
	type: "png" | "jpg" | "gif" | "bmp";
};

type ResolveImageFn = (sourcePath: string, linkPath: string, widthHint: number | null) => Promise<ResolvedImage | null>;
type FrontMatterOptions = {
	includeTitlePage: boolean;
	includeRules: boolean;
	includeBackCover: boolean;
};

export async function renderDocxDocument(title: string, scenes: DocxScene[], resolveImage: ResolveImageFn): Promise<Uint8Array> {
	return renderDocxDocumentWithFrontMatter(
		{ title, author: "" },
		"",
		"",
		scenes,
		{ includeTitlePage: true, includeRules: true, includeBackCover: true },
		resolveImage,
	);
}

export async function renderDocxDocumentWithFrontMatter(
	metadata: BookMetadata,
	rulesMarkdown: string,
	backCoverMarkdown: string,
	scenes: DocxScene[],
	options: FrontMatterOptions,
	resolveImage: ResolveImageFn,
): Promise<Uint8Array> {
	const paragraphs: Paragraph[] = [];
	let hasFrontMatterContent = false;

	if (options.includeTitlePage) {
		paragraphs.push(
			new Paragraph({
				children: [new TextRun({ text: metadata.title, size: FRONT_TITLE_SIZE, bold: true })],
				alignment: AlignmentType.RIGHT,
				spacing: { before: 2400, after: 200 },
			}),
		);
		if (metadata.subtitle) {
			paragraphs.push(
				new Paragraph({
					children: [new TextRun({ text: metadata.subtitle, size: FRONT_SUBTITLE_SIZE })],
					alignment: AlignmentType.RIGHT,
					spacing: { after: 140 },
				}),
			);
		}
		if (metadata.author) {
			paragraphs.push(
				new Paragraph({
					children: [new TextRun({ text: metadata.author, size: FRONT_AUTHOR_SIZE })],
					alignment: AlignmentType.RIGHT,
					spacing: { after: 200 },
				}),
			);
		}
		paragraphs.push(new Paragraph({ pageBreakBefore: true }));
		hasFrontMatterContent = true;
	}

	const rulesLines = options.includeRules ? normalizeMarkdown(rulesMarkdown, { preserveHeadings: true }) : [];
	const hasRules = options.includeRules && rulesLines.some((line) => line.trim().length > 0);
	if (hasRules) {
		for (const line of rulesLines) {
			const heading = parseMarkdownHeading(line);
			if (heading) {
				paragraphs.push(new Paragraph({ text: heading.text, style: getUserHeadingStyleId(heading.level) }));
				continue;
			}
			if (!line.trim()) {
				paragraphs.push(new Paragraph({ spacing: { after: 120 } }));
				continue;
			}
			paragraphs.push(
				new Paragraph({
					children: parseInlineBold(line),
					alignment: AlignmentType.JUSTIFIED,
					spacing: { after: 100 },
				}),
			);
		}
		hasFrontMatterContent = true;
	}

	for (const [sceneIndex, scene] of scenes.entries()) {
		paragraphs.push(
			new Paragraph({
				style: "SectionHeader",
				text: String(scene.number),
				pageBreakBefore: sceneIndex === 0 && hasFrontMatterContent,
			}),
		);

		const lines = normalizeMarkdown(scene.contentMarkdown, { preserveHeadings: true });
		for (const line of lines) {
			const heading = parseMarkdownHeading(line);
			if (heading) {
				paragraphs.push(new Paragraph({ text: heading.text, style: getUserHeadingStyleId(heading.level) }));
				continue;
			}
			const embed = parseSingleEmbed(line);
			if (embed) {
				const resolved = await resolveImage(scene.sourcePath, embed.linkPath, embed.widthHint);
				if (resolved) {
					const dimensions = await getImageDimensions(resolved.data);
					const width = Math.max(60, resolved.widthHint ?? dimensions.width);
					const ratio = dimensions.width > 0 ? dimensions.height / dimensions.width : 1;
					const height = Math.max(40, Math.round(width * ratio));
					paragraphs.push(
						new Paragraph({
							alignment: AlignmentType.CENTER,
							children: [
								new ImageRun({
									data: resolved.data,
									type: resolved.type,
									transformation: { width, height },
								}),
							],
							spacing: { after: 120 },
						}),
					);
					continue;
				}
			}

			if (!line.trim()) {
				paragraphs.push(new Paragraph({ spacing: { after: 120 } }));
				continue;
			}

			paragraphs.push(
				new Paragraph({
					children: parseInlineBold(line),
					alignment: AlignmentType.JUSTIFIED,
					spacing: { after: 100 },
				}),
			);
		}
	}

	const backCoverLines = options.includeBackCover ? normalizeMarkdown(backCoverMarkdown, { preserveHeadings: true }) : [];
	const hasBackCover = options.includeBackCover && backCoverLines.some((line) => line.trim().length > 0);
	if (hasBackCover) {
		paragraphs.push(new Paragraph({ pageBreakBefore: true }));
		paragraphs.push(new Paragraph({ spacing: { before: 3200 } }));
		for (const line of backCoverLines) {
			const heading = parseMarkdownHeading(line);
			if (heading) {
				paragraphs.push(
					new Paragraph({
						text: heading.text,
						style: getUserHeadingStyleId(heading.level),
						alignment: AlignmentType.CENTER,
					}),
				);
				continue;
			}
			if (!line.trim()) {
				paragraphs.push(new Paragraph({ spacing: { after: 120 } }));
				continue;
			}
			paragraphs.push(
				new Paragraph({
					children: parseInlineBold(line),
					alignment: AlignmentType.CENTER,
					spacing: { after: 100 },
				}),
			);
		}
	}

	const doc = new Document({
		styles: {
			default: {
				document: {
					run: {
						size: 22,
					},
				},
			},
			paragraphStyles: [
				{
					id: "SectionHeader",
					name: "Section header",
					next: "Normal",
					quickFormat: true,
					run: {
						bold: true,
						size: 22,
					},
					paragraph: {
						alignment: AlignmentType.CENTER,
						spacing: { before: SECTION_HEADER_BEFORE_TWIPS, after: SECTION_HEADER_AFTER_TWIPS },
					},
				},
				{
					id: "FrontHeading",
					name: "Front heading",
					next: "Normal",
					quickFormat: true,
					run: {
						bold: true,
						size: 24,
						color: "000000",
					},
					paragraph: {
						alignment: AlignmentType.LEFT,
						spacing: { before: 160, after: 100 },
					},
				},
				...buildUserHeadingStyles(),
			],
		},
		sections: [
			{
				properties: {
					page: {
						size: {
							width: 8391,
							height: 11906,
						},
						margin: {
							top: 567,
							right: 567,
							bottom: 567,
							left: 567,
						},
					},
				},
				children: paragraphs,
			},
		],
	});

	return await Packer.toBuffer(doc);
}

function parseSingleEmbed(line: string): { linkPath: string; widthHint: number | null } | null {
	const match = line.trim().match(/^!\[\[([^\]]+)\]\]$/);
	if (!match) {
		return null;
	}
	const inner = match[1];
	if (!inner) {
		return null;
	}
	const [pathPart = "", widthPart = ""] = inner.split("|");
	const linkPath = pathPart.trim();
	if (!linkPath) {
		return null;
	}
	const numericWidth = Number.parseInt(widthPart.trim(), 10);
	return {
		linkPath,
		widthHint: Number.isFinite(numericWidth) ? numericWidth : null,
	};
}

function parseMarkdownHeading(line: string): { level: number; text: string } | null {
	const m = line.match(/^(#{1,6})\s+(.+?)\s*$/);
	if (!m) {
		return null;
	}
	const hashes = m[1] ?? "";
	const text = m[2] ?? "";
	return { level: hashes.length, text };
}

function buildUserHeadingStyles(): Array<{
	id: string;
	name: string;
	next: string;
	quickFormat: boolean;
	run: { bold: boolean; size: number; color: string };
	paragraph: { alignment: (typeof AlignmentType)[keyof typeof AlignmentType]; spacing: { before: number; after: number } };
}> {
	const styles = [];
	for (let level = 1; level <= 6; level += 1) {
		styles.push({
			id: getUserHeadingStyleId(level),
			name: `User heading ${level}`,
			next: "Normal",
			quickFormat: true,
			run: {
				bold: true,
				size: USER_HEADING_SIZES[level] ?? 18,
				color: "000000",
			},
			paragraph: {
				alignment: AlignmentType.LEFT,
				spacing: {
					before: Math.max(100, 220 - level * 20),
					after: Math.max(60, 120 - level * 10),
				},
			},
		});
	}
	return styles;
}

function getUserHeadingStyleId(level: number): string {
	const safe = Math.min(6, Math.max(1, level));
	return `UserHeading${safe}`;
}

async function getImageDimensions(data: Uint8Array): Promise<{ width: number; height: number }> {
	const copy = new Uint8Array(data.byteLength);
	copy.set(data);
	const blob = new Blob([copy.buffer]);
	const imageUrl = URL.createObjectURL(blob);
	try {
		const image = await loadImage(imageUrl);
		return { width: image.naturalWidth || image.width, height: image.naturalHeight || image.height };
	} finally {
		URL.revokeObjectURL(imageUrl);
	}
}

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error(`Unable to decode image: ${src}`));
		image.src = src;
	});
}

function normalizeMarkdown(markdown: string, options?: { preserveHeadings?: boolean }): string[] {
	const preserveHeadings = options?.preserveHeadings ?? false;
	return markdown
		.replace(/\r/g, "")
		.replace(/^#{1,6}\s*/gm, preserveHeadings ? "$&" : "")
		.replace(/^>\s?/gm, "")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/~~([^~]+)~~/g, "$1")
		.split("\n")
		.map((line) => line.trimEnd());
}

function parseInlineBold(line: string): TextRun[] {
	const runs: TextRun[] = [];
	let i = 0;
	let bold = false;
	let italics = false;
	let acc = "";

	const flush = (): void => {
		if (acc.length > 0) {
			runs.push(new TextRun({ text: acc, bold, italics }));
			acc = "";
		}
	};

	while (i < line.length) {
		const c = line[i];
		const next = line[i + 1];
		if ((c === "*" && next === "*") || (c === "_" && next === "_")) {
			flush();
			bold = !bold;
			i += 2;
			continue;
		}
		if (c === "*" || c === "_") {
			flush();
			italics = !italics;
			i += 1;
			continue;
		}
		acc += c;
		i += 1;
	}
	flush();

	return runs.length > 0 ? runs : [new TextRun(line)];
}
