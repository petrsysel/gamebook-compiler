import fontkit from "@pdf-lib/fontkit";
import { PDFFont, PDFDocument } from "pdf-lib";

const A5_WIDTH = 420;
const A5_HEIGHT = 595;
const MM_TO_PT = 2.8346456693;
const MARGIN_TOP = 18 * MM_TO_PT;
const MARGIN_BOTTOM = 20 * MM_TO_PT;
const MARGIN_LEFT = 16 * MM_TO_PT;
const MARGIN_RIGHT = 16 * MM_TO_PT;
const FONT_SIZE = 11;
const LINE_HEIGHT = 16;
const SCENE_NUMBER_SIZE = 12;

type PdfScene = {
	number: number;
	contentMarkdown: string;
};
type BookMetadata = {
	title: string;
	author: string;
	subtitle?: string;
};

type TextSegment = {
	text: string;
	bold: boolean;
};

type LaidOutLine = {
	segments: TextSegment[];
	isLast: boolean;
};

export async function renderPdfDocument(title: string, scenes: PdfScene[]): Promise<Uint8Array> {
	return renderPdfDocumentWithFrontMatter({ title, author: "" }, "", scenes);
}

export async function renderPdfDocumentWithFrontMatter(
	metadata: BookMetadata,
	rulesMarkdown: string,
	scenes: PdfScene[],
): Promise<Uint8Array> {
	const pdfDoc = await PDFDocument.create();
	const { regular, bold } = await embedUnicodeSerifFonts(pdfDoc);

	let page = pdfDoc.addPage([A5_WIDTH, A5_HEIGHT]);
	let cursorY = A5_HEIGHT - MARGIN_TOP;
	const maxWidth = A5_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;

	const ensureLineSpace = (): void => {
		if (cursorY < MARGIN_BOTTOM + LINE_HEIGHT) {
			page = pdfDoc.addPage([A5_WIDTH, A5_HEIGHT]);
			cursorY = A5_HEIGHT - MARGIN_TOP;
		}
	};

	const drawCentered = (text: string, size: number): void => {
		ensureLineSpace();
		const width = bold.widthOfTextAtSize(text, size);
		const x = Math.max(MARGIN_LEFT, (A5_WIDTH - width) / 2);
		page.drawText(text, { x, y: cursorY, size, font: bold });
		cursorY -= LINE_HEIGHT;
	};

	const drawRichLine = (line: LaidOutLine, justify: boolean): void => {
		ensureLineSpace();
		const baseWidth = measureSegments(line.segments, regular, bold, FONT_SIZE);
		const gapCount = justify ? countLineGaps(line.segments) : 0;
		const extraPerGap = justify && gapCount > 0 ? Math.max(0, (maxWidth - baseWidth) / gapCount) : 0;

		let x = MARGIN_LEFT;
		for (const segment of line.segments) {
			if (!segment.text) {
				continue;
			}
			const parts = segment.text.split(/(\s+)/);
			for (const part of parts) {
				if (!part) {
					continue;
				}
				const font = segment.bold ? bold : regular;
				page.drawText(part, {
					x,
					y: cursorY,
					size: FONT_SIZE,
					font,
				});
				x += font.widthOfTextAtSize(part, FONT_SIZE);
				if (extraPerGap > 0 && /^\s+$/.test(part)) {
					x += extraPerGap;
				}
			}
		}
		cursorY -= LINE_HEIGHT;
	};

	drawCentered(metadata.title, 16);
	if (metadata.subtitle) {
		drawCentered(metadata.subtitle, 12);
	}
	if (metadata.author) {
		drawCentered(metadata.author, 11);
	}
	cursorY -= 4;
	const ruleParagraphs = normalizeMarkdown(rulesMarkdown);
	const hasRules = ruleParagraphs.some((p) => p.trim().length > 0);
	if (hasRules) {
		drawCentered("Pravidla", 12);
		for (const paragraph of ruleParagraphs) {
			if (paragraph.trim().length === 0) {
				cursorY -= LINE_HEIGHT * 0.4;
				continue;
			}
			const segments = parseInlineMarkdown(paragraph);
			const lines = layoutParagraph(segments, maxWidth, regular, bold, FONT_SIZE);
			for (const line of lines) {
				drawRichLine(line, !line.isLast);
			}
		}
		page = pdfDoc.addPage([A5_WIDTH, A5_HEIGHT]);
		cursorY = A5_HEIGHT - MARGIN_TOP;
	}

	for (const scene of scenes) {
		drawCentered(String(scene.number), SCENE_NUMBER_SIZE);
		cursorY -= 2;

		const paragraphs = normalizeMarkdown(scene.contentMarkdown);
		for (const paragraph of paragraphs) {
			if (paragraph.trim().length === 0) {
				cursorY -= LINE_HEIGHT * 0.4;
				continue;
			}
			const segments = parseInlineMarkdown(paragraph);
			const lines = layoutParagraph(segments, maxWidth, regular, bold, FONT_SIZE);
			for (const line of lines) {
				drawRichLine(line, !line.isLast);
			}
		}
		cursorY -= LINE_HEIGHT * 0.5;
	}

	return await pdfDoc.save();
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

function parseInlineMarkdown(line: string): TextSegment[] {
	const segments: TextSegment[] = [];
	let i = 0;
	let bold = false;
	let acc = "";

	const flush = (): void => {
		if (acc.length > 0) {
			segments.push({ text: acc, bold });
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
	return segments;
}

function layoutParagraph(
	segments: TextSegment[],
	maxWidth: number,
	regular: PDFFont,
	bold: PDFFont,
	size: number,
): LaidOutLine[] {
	const words = splitSegmentsIntoWords(segments);
	const lines: TextSegment[][] = [];
	let current: TextSegment[] = [];
	let width = 0;

	for (const word of words) {
		const wordWidth = measureSegments([word], regular, bold, size);
		if (current.length > 0 && width + wordWidth > maxWidth) {
			lines.push(current);
			current = [];
			width = 0;
		}
		current.push(word);
		width += wordWidth;
	}

	if (current.length > 0) {
		lines.push(current);
	}

	return lines.map((lineSegments, index) => ({
		segments: compactSegments(lineSegments),
		isLast: index === lines.length - 1,
	}));
}

function splitSegmentsIntoWords(segments: TextSegment[]): TextSegment[] {
	const words: TextSegment[] = [];
	for (const segment of segments) {
		const parts = segment.text.split(/(\s+)/);
		for (const part of parts) {
			if (!part) {
				continue;
			}
			words.push({ text: part, bold: segment.bold });
		}
	}
	return words;
}

function countLineGaps(segments: TextSegment[]): number {
	let gaps = 0;
	for (const segment of segments) {
		const parts = segment.text.split(/(\s+)/);
		for (const part of parts) {
			if (part && /^\s+$/.test(part)) {
				gaps += 1;
			}
		}
	}
	return gaps;
}

function compactSegments(segments: TextSegment[]): TextSegment[] {
	const out: TextSegment[] = [];
	for (const seg of segments) {
		const last = out[out.length - 1];
		if (last && last.bold === seg.bold) {
			last.text += seg.text;
		} else {
			out.push({ ...seg });
		}
	}
	return out;
}

function measureSegments(segments: TextSegment[], regular: PDFFont, bold: PDFFont, size: number): number {
	let total = 0;
	for (const segment of segments) {
		const font = segment.bold ? bold : regular;
		total += font.widthOfTextAtSize(segment.text, size);
	}
	return total;
}

type FontPair = {
	regular: PDFFont;
	bold: PDFFont;
};

async function embedUnicodeSerifFonts(pdfDoc: PDFDocument): Promise<FontPair> {
	pdfDoc.registerFontkit(fontkit as Parameters<PDFDocument["registerFontkit"]>[0]);

	const regularBytes = readFirstExistingFontFile([
		"C:/Windows/Fonts/times.ttf",
		"/System/Library/Fonts/Supplemental/Times New Roman.ttf",
		"/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
	]);
	const boldBytes = readFirstExistingFontFile([
		"C:/Windows/Fonts/timesbd.ttf",
		"/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf",
		"/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
	]);

	const regular = await pdfDoc.embedFont(regularBytes, { subset: true });
	const bold = await pdfDoc.embedFont(boldBytes ?? regularBytes, { subset: true });
	return { regular, bold };
}

function readFirstExistingFontFile(candidates: string[]): Uint8Array {
	const req = getNodeRequire();
	const fs = req("fs") as {
		existsSync: (path: string) => boolean;
		readFileSync: (path: string) => Uint8Array;
	};

	for (const candidate of candidates) {
		if (fs.existsSync(candidate)) {
			return fs.readFileSync(candidate);
		}
	}

	throw new Error(`No supported serif Unicode font file found. Tried: ${candidates.join(", ")}`);
}

function getNodeRequire(): (name: string) => unknown {
	const maybeRequire = (window as unknown as { require?: (name: string) => unknown }).require;
	if (!maybeRequire) {
		throw new Error("Node require is unavailable in this Obsidian environment.");
	}
	return maybeRequire;
}
