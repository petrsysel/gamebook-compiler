type RenderHtmlOptions = {
	title: string;
	subtitle?: string;
	author?: string;
	css: string;
	rulesHtml?: string;
	scenesHtml: string;
};

export function renderHtmlDocument(options: RenderHtmlOptions): string {
	return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(options.title)}</title>
  <style>
${options.css}
  </style>
</head>
<body>
  <main class="gamebook">
    <h1>${escapeHtml(options.title)}</h1>
    ${options.subtitle ? `<p class="subtitle">${escapeHtml(options.subtitle)}</p>` : ""}
    ${options.author ? `<p class="author">${escapeHtml(options.author)}</p>` : ""}
    ${options.rulesHtml ? `<section class="rules"><h2>Pravidla</h2><div class="rules-content">${options.rulesHtml}</div></section>` : ""}
${options.scenesHtml}
  </main>
</body>
</html>`;
}

function escapeHtml(input: string): string {
	return input
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}
