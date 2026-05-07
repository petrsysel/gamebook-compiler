import { TFile } from "obsidian";

type NumberingResult = {
	orderedScenes: TFile[];
	sceneNumberByPath: Map<string, number>;
};

export function assignNumbers(scenes: TFile[], startPath: string, seed: string): NumberingResult {
	const start = scenes.find((file) => file.path === startPath);
	if (!start) {
		throw new Error(`Start scene not present in graph: ${startPath}`);
	}

	const others = scenes.filter((file) => file.path !== startPath);
	const shuffled = seededShuffle(others, seed);
	const orderedScenes = [start, ...shuffled];

	const sceneNumberByPath = new Map<string, number>();
	orderedScenes.forEach((scene, index) => {
		sceneNumberByPath.set(scene.path, index + 1);
	});

	return { orderedScenes, sceneNumberByPath };
}

function seededShuffle<T>(input: T[], seed: string): T[] {
	const arr = [...input];
	const random = createSeededRandom(seed);
	for (let i = arr.length - 1; i > 0; i -= 1) {
		const j = Math.floor(random() * (i + 1));
		const a = arr[i];
		const b = arr[j];
		if (a === undefined || b === undefined) {
			continue;
		}
		arr[i] = b;
		arr[j] = a;
	}
	return arr;
}

function createSeededRandom(seed: string): () => number {
	let h = 2166136261;
	for (let i = 0; i < seed.length; i += 1) {
		h ^= seed.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	let state = h >>> 0;
	return () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return state / 4294967296;
	};
}
