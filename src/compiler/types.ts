import { TFile } from "obsidian";

export type MissingLink = {
	sourcePath: string;
	linkText: string;
};

export type SceneGraph = {
	scenes: TFile[];
	missingLinks: MissingLink[];
};
