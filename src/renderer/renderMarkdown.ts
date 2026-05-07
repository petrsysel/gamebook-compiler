import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkHtml from "remark-html";

export async function renderMarkdown(markdown: string): Promise<string> {
	const file = await unified().use(remarkParse).use(remarkGfm).use(remarkHtml).process(markdown);
	return String(file);
}
