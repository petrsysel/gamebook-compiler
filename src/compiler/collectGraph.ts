import { App, TFile } from "obsidian";
import { MissingLink, SceneGraph } from "./types";

export function collectGraph(app: App, startFile: TFile): SceneGraph {
	const visited = new Set<string>();
	const orderedScenes: TFile[] = [];
	const missingLinks: MissingLink[] = [];

	const visit = (file: TFile): void => {
		if (visited.has(file.path)) {
			return;
		}
		visited.add(file.path);
		orderedScenes.push(file);

		const cache = app.metadataCache.getFileCache(file);
		const links = cache?.links ?? [];

		for (const link of links) {
			const destination = app.metadataCache.getFirstLinkpathDest(link.link, file.path);
			if (!destination || destination.extension !== "md") {
				missingLinks.push({
					sourcePath: file.path,
					linkText: link.original,
				});
				continue;
			}
			visit(destination);
		}
	};

	visit(startFile);
	return { scenes: orderedScenes, missingLinks };
}
