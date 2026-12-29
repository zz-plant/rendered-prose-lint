# rendered-prose-lint

Prose gates that run on the built HTML of a static site.

Style linters (Vale, textlint, alex) read source Markdown. On a generated site the prose a
reader meets is assembled from frontmatter, data files and templates, and the only place all
three are visible at once is the output directory. That is also the only place a link's text
sits next to its `href`, and the only place "a heading every 150 words" can be measured.

Two commands, one config:

- **`density`** measures the shape of the prose: paragraphs past a word limit, unbroken
  runs of paragraphs with no figure, heading, list or rule to land on, headings so long
  they are prose, and pages so sparse in headings the reader has no wayfinding. It draws
  a texture map so the shape of a page is visible before anyone argues about thresholds.
- **`voice`** measures the words: named phrase lists with a reason each, terms of art
  with the plain words that replace them, em-dash spacing checked per leaf block, link
  text that has to name where it goes, and straight apostrophes in source where the
  pipeline curls them.

<p align="center">
  <img src="docs/readme/checks.svg" alt="A looping terminal clip of rendered-prose-lint on a sample page. 1: the density check fails on a paragraph of 118 words, over the limit of 90. 2: the map marks that paragraph as a slab. 3: the voice check fails on a Read more link that points at the case studies" width="664">
</p>

A run on a small sample page: one paragraph too long to read comfortably, and one link that doesn't say where it goes.

Both exit 1 when they scanned nothing. A gate that reports green because it checked no
files is the failure mode these exist to catch.

## Install

```sh
bun add -d github:zz-plant/rendered-prose-lint#main
```

Runs under [Bun](https://bun.sh); parses HTML with jsdom.

## Configure

`prose-lint.config.ts` at the root of the project:

```ts
import { defineConfig, phrases } from "rendered-prose-lint";

export default defineConfig({
  dir: "dist", // the output directory
  root: "main", // the element the rules read; falls back to <body>

  density: {
    maxParagraphWords: 90, // past this a paragraph is a slab
    maxRunWords: 400, // consecutive paragraphs with no landing between them
    minProseWords: 12, // below this a block is a label, not prose
    maxHeadingWords: 12, // h2–h6; browsers stop balancing wraps past ~4 lines
    maxTitleWords: 16, // the h1 is a display headline
    maxWordsPerHeading: 150, // past this the page lacks wayfinding
    wayfindingMinProse: 400, // short pages need no heading ladder
    // Landings of your own, added to figures, images, tables, headings,
    // blockquotes, details, rules, asides and lists.
    breakSelectors: [".pullquote", ".section-label"],
  },

  voice: {
    phrases: [
      phrases("self-grading", "a rank the site awards itself", [
        "flagship",
        "world-class",
        "best-in-class",
      ]),
      phrases("filler", "stock filler", ["seamless", "robust", "in order to", "real-world"]),
      phrases("spelling", "the site is US English", ["behaviour", "organis", "whilst"]),
    ],
    substitutions: [{ pattern: /\breliance\b/gi, say: "using it, relying on it" }],
    substitutionsExempt: (route) => route.startsWith("/essays/"),
    emDash: "spaced", // or "closed", or false
    links: {
      destinations: {
        "/work/": ["case stud"],
        "/writing/": ["writing", "essay"],
      },
    },
    chromeRoute: "/", // scan header and footer once, here, not on every page
  },

  // Non-HTML surfaces that carry the same copy, checked for phrases and terms.
  machineText: ["dist/llms.txt", "dist/api/*.json"],
  // Source files checked for a straight apostrophe between two letters.
  sourceApostrophes: ["src/**/*.{ts,astro,md}"],

  hints: { "destination-name": "a link's text names where it goes (see navigation.ts)." },
});
```

The density defaults are tuned for a 64ch measure with ordinary body leading: 90 words is
where a single paragraph stops having a landing inside it, and 400 words is about one
screenful at 900px tall. If the gate fires on prose you consider healthy, loosen the number
rather than mute the rule.

## Run

```sh
rendered-prose-lint density            # fail on any violation
rendered-prose-lint density --map      # the texture map: one bar per block, a rule per landing
rendered-prose-lint density --report   # rank the offenders, exit 0
rendered-prose-lint density --dashes   # em-dash density, reported, never gated
rendered-prose-lint voice              # fail on any violation
rendered-prose-lint voice --report     # list every hit, exit 0
```

A texture map:

```
/essays/an-example-post/  (1037w)
  ├─────────────────────────────
  │ ███ 23w
  │ ████████ 61w
  ├─────────────────────────────
  │ ██████████████ 112w  ← slab
  │ ████ 29w
```

### The rules in detail

**Paragraph, run, heading, wayfinding.** A `<p>` past the limit is a slab. Consecutive
`<p>`s in the same container with no landing between them accumulate into a run; `li` and
`dd` are checked for slab length but do not accumulate, since a bullet or a term already
breaks the texture. Two paragraphs in different containers (two cards in a grid) are not
one wall.

A `<dt>` is a landing for wayfinding, because a definition list signposts a record as well
as an `h3` would. Prose inside `figure`, `blockquote`, `details`, `table` and `aside` is a
different reading mode and is not counted.

**Phrases** match at a word start, case-insensitively, as stems: `organis` matches
_organise_ and _organisation_; a hyphen matches a hyphen or a space. Each list has a name
and a reason, printed with every hit, so a finding explains itself.

**Substitutions** are terms of art with the ordinary words that replace them. Routes can be
exempted (an essay that defines the term is its own glossary).

**Em dashes** are checked per leaf block, because `textContent` joins sibling blocks with
nothing between them and a table cell that opens on a dash would read as unspaced against
the cell before it.

**Destination names.** Link text short enough to read as a name (six words or fewer) that
points at a listed destination has to contain one of the destination's stems. A sentence
with a link inside it is prose, and exempt. An enclosing block of 600 characters or fewer
that already names the destination counts as context, so "How it went →" under a card
titled "Case studies" passes; a whole page section does not.

**Apostrophes.** A straight apostrophe between two letters is the shape of `don't` and a
shape a string delimiter can never take, so it can be found in source with no parser. For
sites whose Markdown pipeline curls apostrophes and whose templates then have to match.

**Verbatim records.** Anything marked `[data-verbatim]` (quoted commit subjects, third-party
text) is removed before the voice rules run; it is not the site's voice.

## As a library

```ts
import {
  loadPages,
  checkDensity,
  checkVoice,
  collectBlocks,
  textureMap,
} from "rendered-prose-lint";

const pages = await loadPages({ dir: "dist" });
for (const page of pages) {
  const violations = [...checkDensity(page), ...checkVoice(page, { emDash: "spaced" })];
  console.log(textureMap(page.route, collectBlocks(page.main)).join("\n"));
}
```

Every rule is a pure function over a parsed page, so they run inside any test runner
against a fixture string too.

## License

MIT
