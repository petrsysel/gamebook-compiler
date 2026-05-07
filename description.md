# Obsidian plugin: Gamebook Compiler

Vytvoř Obsidian plugin s názvem **Gamebook Compiler**.

Plugin má sloužit k převodu propojených markdown poznámek v Obsidianu na jeden očíslovaný gamebook dokument.

## Hlavní cíl

Uživatel píše jednotlivé scény jako samostatné markdown poznámky.

Plugin má:

1. vzít aktuálně otevřenou poznámku jako startovní scénu,
2. rekurzivně projít všechny propojené poznámky,
3. očíslovat scény,
4. startovní scéně vždy přiřadit číslo `1`,
5. ostatní scény deterministicky zamíchat podle seedu,
6. nahradit interní odkazy čísly scén,
7. vygenerovat jeden výsledný HTML soubor,
8. později umožnit export do PDF.

Plugin zatím nemá používat Pandoc ani LaTeX.

## Technologie

Použij:

* TypeScript
* Obsidian Plugin API
* `unified`
* `remark`
* `remark-parse`
* `remark-gfm`
* `remark-html`
* vlastní HTML šablonu
* vlastní CSS

PDF export zatím neimplementuj.

## Umístění výstupu

Vygenerované soubory ukládej do:

```text
.gamebook-output/
```

uvnitř aktuálního Obsidian vaultu.

## Entry point

První verze pluginu má používat aktuálně otevřenou markdown poznámku jako startovní scénu.

Později se může přidat podpora frontmatteru, například:

```yaml
gamebook-start: true
```

## Průchod grafem

Použij Obsidian `MetadataCache`.

Plugin má podporovat Obsidian wikilinky:

```md
[[Název scény]]
[[Název scény|Text odkazu]]
```

Pravidla:

* procházej pouze markdown soubory,
* odkazy řeš relativně ke zdrojové poznámce,
* zabraň cyklům pomocí `visited` setu,
* pokud odkaz nevede na existující markdown soubor, zaznamenej ho jako neplatný odkaz,
* výsledkem má být seznam všech dosažitelných scén.

## Číslování scén

Startovní scéna má vždy číslo:

```text
1
```

Všechny ostatní scény:

* deterministicky zamíchej podle seedu,
* očísluj od `2` dál,
* stejný seed musí vždy vytvořit stejné číslování.

## Nahrazování odkazů

Příklad:

```md
[[Les]]
```

se změní na:

```md
42
```

Popisek se ignoruje. Například:

```md
[[Les|Jdi do lesa]]
```

se změní taky na:

```md
42
```

Pokud odkaz vede na neznámou scénu, ponech původní text odkazu a přidej varování do reportu.

## HTML výstup

Každá scéna má být vyrenderovaná jako:

```html
<section class="scene">
  <h2>42</h2>
  <div class="scene-content">
    ...
  </div>
</section>
```

Celý dokument má mít základní HTML šablonu s vloženým CSS.

## Výchozí CSS

Vytvoř jednoduchý knižní styl:

```css
@page {
  size: A5;
  margin: 18mm 16mm 20mm 16mm;
}

body {
  font-family: serif;
  font-size: 11pt;
  line-height: 1.45;
  hyphens: auto;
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
```

## Příkazy pluginu

Přidej příkaz do Command Palette:

```text
Gamebook Compiler: Compile current note to HTML
```

Příkaz má:

1. vzít aktuálně otevřený soubor,
2. projít graf scén,
3. očíslovat scény,
4. nahradit odkazy,
5. vygenerovat HTML,
6. uložit výstup do `.gamebook-output/gamebook.html`,
7. zobrazit Obsidian notice s výsledkem.

## Doporučená struktura

```text
src/
  main.ts
  settings.ts
  compiler/
    collectGraph.ts
    assignNumbers.ts
    replaceLinks.ts
  renderer/
    renderMarkdown.ts
    renderHtml.ts
  styles/
    defaultTheme.ts
```

## Nastavení pluginu

Přidej jednoduché nastavení:

```ts
type GamebookSettings = {
  seed: string;
  outputFolder: string;
  title: string;
};
```

Výchozí hodnoty:

```ts
{
  seed: "default",
  outputFolder: ".gamebook-output",
  title: "Gamebook"
}
```

## Důležité požadavky

* Piš čistý TypeScript.
* Zapni strict mode.
* Nedělej jeden obří soubor.
* Odděl logiku kompilace od Obsidian UI.
* Neimplementuj PDF export v první verzi.
* Neinstaluj zbytečné dependency.
* Neřeš zatím preview panel.
* Neřeš zatím mobilní podporu.
* Cílem je malé, funkční MVP.
