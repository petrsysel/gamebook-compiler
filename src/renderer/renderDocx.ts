import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } from "docx";

type DocxScene = {
	number: number;
	contentMarkdown: string;
};
const BODY_LINE_SPACING_TWIPS = 240;
const SECTION_HEADER_BEFORE_TWIPS = 240;
const SECTION_HEADER_AFTER_TWIPS = 60;

export async function renderDocxDocument(title: string, scenes: DocxScene[]): Promise<Uint8Array> {
	const paragraphs: Paragraph[] = [];

	paragraphs.push(
		new Paragraph({
			text: title,
			heading: HeadingLevel.TITLE,
			alignment: AlignmentType.CENTER,
			spacing: { after: 240 },
		}),
	);

	for (const scene of scenes) {
		paragraphs.push(
			new Paragraph({
				style: "SectionHeader",
				text: String(scene.number),
			}),
		);

		const lines = normalizeMarkdown(scene.contentMarkdown);
		for (const line of lines) {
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
