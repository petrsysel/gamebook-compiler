const NBSP = "\u00A0";
const SHORT_WORDS = [
	"a",
	"i",
	"k",
	"s",
	"v",
	"z",
	"o",
	"u",
	"A",
	"I",
	"K",
	"S",
	"V",
	"Z",
	"O",
	"U",
];

const SHORT_WORD_PATTERN = new RegExp(`(^|[\\s([{"'„“])(${SHORT_WORDS.join("|")})(\\s+)`, "g");

export function applyCzechNonBreakingSpaces(input: string): string {
	return input.replace(SHORT_WORD_PATTERN, (_m, prefix: string, word: string) => `${prefix}${word}${NBSP}`);
}
