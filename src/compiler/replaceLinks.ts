import { App } from "obsidian";
import { MissingLink } from "./types";

type ReplaceResult = {
	markdown: string;
};

const WIKILINK_RE = /(!)?\[\[([^\]]+)\]\]/g;

export function replaceLinks(
	markdown: string,
	sourcePath: string,
	sceneNumberByPath: Map<string, number>,
	app: App,
	missingLinks: MissingLink[],
): ReplaceResult {
	const replaced = markdown.replace(WIKILINK_RE, (fullMatch, embedPrefix: string | undefined, inner: string) => {
		const [rawLink = ""] = inner.split("|");
		const linkPath = rawLink.trim();
		const destination = app.metadataCache.getFirstLinkpathDest(linkPath, sourcePath);
		if (!destination || destination.extension !== "md") {
			missingLinks.push({ sourcePath, linkText: fullMatch });
			return fullMatch;
		}

		const sceneNumber = sceneNumberByPath.get(destination.path);
		if (!sceneNumber) {
			missingLinks.push({ sourcePath, linkText: fullMatch });
			return fullMatch;
		}

		if (embedPrefix) {
			return fullMatch;
		}
		return `**${sceneNumber}**`;
	});

	return { markdown: replaced };
}
