import { AlignmentType, Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from "docx";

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
const BODY_LINE_SPACING_TWIPS = 240;
const SECTION_HEADER_BEFORE_TWIPS = 240;
const SECTION_HEADER_AFTER_TWIPS = 60;

type ResolvedImage = {
	data: Uint8Array;
	widthHint: number | null;
	type: "png" | "jpg" | "gif" | "bmp";
};

type ResolveImageFn = (sourcePath: string, linkPath: string, widthHint: number | null) => Promise<ResolvedImage | null>;

export async function renderDocxDocument(title: string, scenes: DocxScene[], resolveImage: ResolveImageFn): Promise<Uint8Array> {
	return renderDocxDocumentWithFrontMatter(
		{ title, author: "" },
		"",
		"",
		scenes,
		resolveImage,
	);
}

export async function renderDocxDocumentWithFrontMatter(
	metadata: BookMetadata,
	rulesMarkdown: string,
	_backCoverMarkdown: string,
	scenes: DocxScene[],
	resolveImage: ResolveImageFn,
): Promise<Uint8Array> {
	const paragraphs: Paragraph[] = [];

	paragraphs.push(
		new Paragraph({
			text: metadata.title,
			heading: HeadingLevel.TITLE,
			alignment: AlignmentType.CENTER,
			spacing: { after: 240 },
		}),
	);
	if (metadata.subtitle) {
		paragraphs.push(
			new Paragraph({
				text: metadata.subtitle,
				alignment: AlignmentType.CENTER,
				spacing: { after: 180 },
			}),
		);
	}
	if (metadata.author) {
		paragraphs.push(
			new Paragraph({
				text: metadata.author,
				alignment: AlignmentType.CENTER,
				spacing: { after: 260 },
			}),
		);
	}

	const rulesLines = normalizeMarkdown(rulesMarkdown);
	const hasRules = rulesLines.some((line) => line.trim().length > 0);
	if (hasRules) {
		paragraphs.push(
			new Paragraph({
				text: "Pravidla",
				heading: HeadingLevel.HEADING_2,
				alignment: AlignmentType.CENTER,
				spacing: { before: 200, after: 140 },
			}),
		);
		for (const line of rulesLines) {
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

	for (const [sceneIndex, scene] of scenes.entries()) {
		paragraphs.push(
			new Paragraph({
				style: "SectionHeader",
				text: String(scene.number),
				pageBreakBefore: hasRules && sceneIndex === 0,
			}),
		);

		const lines = normalizeMarkdown(scene.contentMarkdown);
		for (const line of lines) {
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

async function getImageDimensions(data: Uint8Array): Promise<{ width: number; height: number }> {
	const blob = new Blob([data]);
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

function normalizeMarkdown(markdown: string): string[] {
	return markdown
		.replace(/\r/g, "")
		.replace(/^#{1,6}\s*/gm, "")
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
	let acc = "";

	const flush = (): void => {
		if (acc.length > 0) {
			runs.push(new TextRun({ text: acc, bold }));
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
		acc += c;
		i += 1;
	}
	flush();

	return runs.length > 0 ? runs : [new TextRun(line)];
}
