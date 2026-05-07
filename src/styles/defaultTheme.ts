export const DEFAULT_GAMEBOOK_THEME = `@page {
  size: A5;
  margin: 18mm 16mm 20mm 16mm;
}

body {
  font-family: "Times New Roman", Times, serif;
  font-size: 11pt;
  line-height: 1.45;
  hyphens: auto;
}

.gamebook {
  max-width: 62ch;
  margin: 0 auto;
}

.scene {
  break-before: page;
  widows: 3;
  orphans: 3;
}

.scene h2 {
  text-align: center;
  break-after: avoid;
}
`;
