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

type PdfScene = {
	number: number;
	contentMarkdown: string;
};

export async function renderPdfDocument(title: string, scenes: PdfScene[]): Promise<Uint8Array> {
	const pdfDoc = await PDFDocument.create();
	const { regular, bold: boldFont } = await embedUnicodeSerifFonts(pdfDoc);

	let page = pdfDoc.addPage([A5_WIDTH, A5_HEIGHT]);
	let cursorY = A5_HEIGHT - MARGIN_TOP;
	const maxWidth = A5_WIDTH - MARGIN_LEFT - MARGIN_RIGHT;

	const drawLine = (text: string, bold = false): void => {
		if (cursorY < MARGIN_BOTTOM + LINE_HEIGHT) {
			page = pdfDoc.addPage([A5_WIDTH, A5_HEIGHT]);
			cursorY = A5_HEIGHT - MARGIN_TOP;
		}
		page.drawText(text, {
			x: MARGIN_LEFT,
			y: cursorY,
			size: FONT_SIZE,
			font: bold ? boldFont : regular,
			maxWidth,
			lineHeight: LINE_HEIGHT,
		});
		cursorY -= LINE_HEIGHT;
	};

	const drawCentered = (text: string, size = 16): void => {
		if (cursorY < MARGIN_BOTTOM + LINE_HEIGHT * 2) {
			page = pdfDoc.addPage([A5_WIDTH, A5_HEIGHT]);
			cursorY = A5_HEIGHT - MARGIN_TOP;
		}
		const width = boldFont.widthOfTextAtSize(text, size);
		const x = Math.max(MARGIN_LEFT, (A5_WIDTH - width) / 2);
		page.drawText(text, { x, y: cursorY, size, font: boldFont });
		cursorY -= LINE_HEIGHT * 2;
	};

	drawCentered(title, 18);
	drawLine("");

	for (const scene of scenes) {
		drawCentered(String(scene.number), 16);
		const normalized = normalizeMarkdown(scene.contentMarkdown);
		for (const paragraph of normalized) {
			if (paragraph.length === 0) {
				drawLine("");
				continue;
			}
			const lines = wrapText(paragraph, regular, FONT_SIZE, maxWidth);
			for (const line of lines) {
				drawLine(line);
			}
		}
		drawLine("");
	}

	return await pdfDoc.save();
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

function normalizeMarkdown(markdown: string): string[] {
	return markdown
		.replace(/\r/g, "")
		.replace(/^#{1,6}\s*/gm, "")
		.replace(/^>\s?/gm, "")
		.replace(/[*_~`]/g, "")
		.split("\n")
		.map((line) => line.trimEnd());
}

function wrapText(text: string, font: { widthOfTextAtSize: (input: string, size: number) => number }, size: number, maxWidth: number): string[] {
	if (text.length === 0) {
		return [""];
	}

	const words = text.split(/\s+/).filter((w) => w.length > 0);
	const lines: string[] = [];
	let line = "";

	for (const word of words) {
		const candidate = line.length > 0 ? `${line} ${word}` : word;
		const width = font.widthOfTextAtSize(candidate, size);
		if (width <= maxWidth) {
			line = candidate;
			continue;
		}

		if (line.length > 0) {
			lines.push(line);
		}
		line = word;
	}

	if (line.length > 0) {
		lines.push(line);
	}

	return lines.length > 0 ? lines : [text];
}
