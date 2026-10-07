/**
 * The shape of the prose: paragraph granularity, not line length.
 *
 * Measure caps are declared once in CSS and hold forever. Paragraph length
 * is re-decided by whoever writes the next page, so it needs a gate rather
 * than a convention. Four rules, checked on the rendered page:
 *
 *   paragraph   a single block past the limit is a slab: the eye has no
 *               landing inside it.
 *   run         consecutive paragraphs in one container with no figure,
 *               heading, list or rule between them: a full screen with
 *               nowhere to land.
 *   heading     a heading past the limit is a paragraph wearing heading
 *               styling, and browsers stop balancing its wrap.
 *   wayfinding  the opposite failure: so few headings that the reader is
 *               scrolling a column with no name on it.
 *
 * The defaults are tuned for a 64ch measure and ordinary body leading. A
 * gate that fires on healthy prose gets muted rather than heeded, so if
 * yours does, loosen the number rather than the rule.
 */
import type { Page } from "./pages.ts";
import { excerpt, wordCount } from "./pages.ts";

export interface DensityOptions {
  /** Words in one paragraph. Default 90. */
  maxParagraphWords?: number;
  /** Words in a run of consecutive paragraphs with no break. Default 400. */
  maxRunWords?: number;
  /** Below this a block is a label or a dateline, not prose; it neither counts toward a run nor breaks one. Default 12. */
  minProseWords?: number;
  /** Words in an h2–h6. Default 12. */
  maxHeadingWords?: number;
  /** Words in the h1, which is set as a display headline. Default 16. */
  maxTitleWords?: number;
  /** Prose words per section heading before the page lacks wayfinding. Default 150. */
  maxWordsPerHeading?: number;
  /** Pages with less prose than this need no heading ladder. Default 400. */
  wayfindingMinProse?: number;
  /**
   * Selectors that give the eye a landing and reset the run counter, added
   * to the defaults (figures, images, tables, headings, blockquotes, details,
   * rules, asides, lists). Add your pull quotes and section labels here.
   */
  breakSelectors?: string[];
  /** Blocks that carry prose. Default `p,li,dd`. Only `p` accumulates into runs. */
  textSelector?: string;
  /** Containers whose prose is caption or aside texture, not body. Default `figure,blockquote,details,table,aside`. */
  asideContainers?: string;
}

export type DensityKind = "paragraph" | "run" | "heading" | "wayfinding";

export interface DensityViolation {
  route: string;
  kind: DensityKind;
  words: number;
  limit: number;
  excerpt: string;
}

export interface Block {
  kind: "text" | "break";
  words: number;
  text: string;
  /** Whether the block accumulates into a run (only `p` does). */
  runs: boolean;
  /** Set when the block is a heading or a `<dt>` (level 0), so the heading rules can see it. */
  heading?: { level: number; text: string };
  /** The element the block sits in. Two paragraphs in different containers are not one wall. */
  container: Element | null;
}

export const DEFAULT_BREAK_SELECTORS = [
  "figure",
  "svg",
  "img",
  "table",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "details",
  "hr",
  "aside",
  "dl",
  "dt",
  "ul",
  "ol",
];

const DEFAULTS = {
  maxParagraphWords: 90,
  maxRunWords: 400,
  minProseWords: 12,
  maxHeadingWords: 12,
  maxTitleWords: 16,
  maxWordsPerHeading: 150,
  wayfindingMinProse: 400,
  textSelector: "p,li,dd",
  asideContainers: "figure,blockquote,details,table,aside",
};

type Resolved = typeof DEFAULTS & { breakSelector: string };

function resolve(options: DensityOptions): Resolved {
  const { breakSelectors = [], ...rest } = options;
  return {
    ...DEFAULTS,
    ...rest,
    breakSelector: [...DEFAULT_BREAK_SELECTORS, ...breakSelectors].join(","),
  };
}

/**
 * Flatten the page into the sequence of blocks a reader actually meets.
 * Document order matters more than nesting: a paragraph inside a card and
 * one inside a bare section are the same wall to someone scrolling.
 */
export function collectBlocks(main: Element, options: DensityOptions = {}): Block[] {
  const opts = resolve(options);
  const nodes = [
    ...main.querySelectorAll<HTMLElement>(`${opts.textSelector},${opts.breakSelector}`),
  ];
  const blocks: Block[] = [];

  for (const node of nodes) {
    if (node.matches(opts.breakSelector)) {
      const level = /^h([1-6])$/i.exec(node.tagName)?.[1];
      const isTerm = node.tagName.toLowerCase() === "dt";
      blocks.push({
        kind: "break",
        words: 0,
        text: "",
        runs: false,
        container: null,
        heading:
          level || isTerm
            ? { level: level ? Number(level) : 0, text: (node.textContent ?? "").trim() }
            : undefined,
      });
      continue;
    }

    // Caption and aside prose is a different reading mode; counting it would
    // flag every figure caption as a slab.
    if (node.closest(opts.asideContainers)) continue;

    // A wrapper whose prose lives in nested blocks — an `li` holding
    // paragraphs. Count the children, not the wrapper, or the words land
    // twice; the wrapper itself is still a boundary the eye can land on.
    if (node.querySelector(opts.textSelector)) {
      blocks.push({ kind: "break", words: 0, text: "", runs: false, container: null });
      continue;
    }

    const text = node.textContent ?? "";
    const words = wordCount(text);
    if (words < opts.minProseWords) continue;

    blocks.push({
      kind: "text",
      words,
      text,
      runs: node.tagName.toLowerCase() === "p",
      container: node.parentElement,
    });
  }
  return blocks;
}

export function findDensityViolations(
  route: string,
  blocks: Block[],
  options: DensityOptions = {}
): DensityViolation[] {
  const opts = resolve(options);
  const violations: DensityViolation[] = [];
  let run: Block[] = [];

  const closeRun = () => {
    const words = run.reduce((total, block) => total + block.words, 0);
    if (words > opts.maxRunWords) {
      violations.push({
        route,
        kind: "run",
        words,
        limit: opts.maxRunWords,
        excerpt: `${run.length} paragraphs, starting "${excerpt(run[0]!.text, 56)}"`,
      });
    }
    run = [];
  };

  for (const block of blocks) {
    if (block.kind === "break") {
      closeRun();
      continue;
    }
    if (run.length > 0 && run[0]!.container !== block.container) closeRun();
    if (block.words > opts.maxParagraphWords) {
      violations.push({
        route,
        kind: "paragraph",
        words: block.words,
        limit: opts.maxParagraphWords,
        excerpt: excerpt(block.text),
      });
    }
    if (block.runs) run.push(block);
    else closeRun();
  }
  closeRun();

  // The heading layer, in both directions: headings so long they are prose,
  // and so sparse the page has no wayfinding. Checking only one produces the
  // other.
  const headings = blocks
    .map((block) => block.heading)
    .filter((heading): heading is NonNullable<Block["heading"]> => Boolean(heading));

  for (const heading of headings) {
    if (heading.level === 0) continue; // a <dt> landing, not a heading
    const words = wordCount(heading.text);
    const limit = heading.level === 1 ? opts.maxTitleWords : opts.maxHeadingWords;
    if (words > limit) {
      violations.push({
        route,
        kind: "heading",
        words,
        limit,
        excerpt: `h${heading.level} "${excerpt(heading.text, 60)}"`,
      });
    }
  }

  // A `<dt>` counts as a landing: a definition list signposts a record as
  // well as an h3 would, and is the correct markup for one.
  const prose = blocks.reduce((total, block) => total + block.words, 0);
  const sections = headings.filter((heading) => heading.level !== 1).length;
  if (prose >= opts.wayfindingMinProse) {
    const perHeading = Math.round(prose / Math.max(sections, 1));
    if (perHeading > opts.maxWordsPerHeading) {
      violations.push({
        route,
        kind: "wayfinding",
        words: perHeading,
        limit: opts.maxWordsPerHeading,
        excerpt: `${prose} words across ${sections} section heading${sections === 1 ? "" : "s"}`,
      });
    }
  }
  return violations;
}

/** Density violations for a page. */
export function checkDensity(page: Page, options: DensityOptions = {}): DensityViolation[] {
  return findDensityViolations(page.route, collectBlocks(page.main, options), options);
}

/** The texture map: each block as a bar, so the shape of a page is visible before anyone argues about thresholds. */
export function textureMap(route: string, blocks: Block[], options: DensityOptions = {}): string[] {
  const opts = resolve(options);
  const prose = blocks.reduce((total, block) => total + block.words, 0);
  if (!prose) return [];
  const lines = [`${route}  (${prose}w)`];
  for (const block of blocks) {
    if (block.kind === "break") {
      lines.push("  ├─────────────────────────────");
      continue;
    }
    const over = block.words > opts.maxParagraphWords;
    const bar = "█".repeat(Math.max(1, Math.round(block.words / 8)));
    lines.push(`  │ ${bar} ${block.words}w${over ? "  ← slab" : ""}`);
  }
  return lines;
}

export function describeDensity(v: DensityViolation): string {
  switch (v.kind) {
    case "paragraph":
      return `paragraph of ${v.words} words (max ${v.limit})`;
    case "run":
      return `unbroken run of ${v.words} words (max ${v.limit})`;
    case "heading":
      return `heading of ${v.words} words (max ${v.limit})`;
    case "wayfinding":
      return `${v.words} words per section heading (max ${v.limit})`;
  }
}

export const DENSITY_HINTS: Record<DensityKind, string> = {
  paragraph: "split it, or put a figure, heading, list, or rule inside.",
  run: "split it, or put a figure, heading, list, or rule inside.",
  heading: "keep the short name as the heading and move the claim to a deck below it.",
  wayfinding: "the page needs more section headings, not shorter ones.",
};
