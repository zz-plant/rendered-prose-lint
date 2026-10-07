/**
 * The words: the rules of a house style that a script can settle.
 *
 * Each is a decision made once, in copy, that would otherwise be re-made by
 * whoever writes the next page. Keep them few: a gate that fires on healthy
 * prose gets muted rather than heeded, so anything needing judgement
 * (sentence length, a word that is fine in one register and filler in
 * another) belongs in a style doc as a thing to watch, not here as a thing
 * to fail.
 *
 *   phrases           lists of words to ban, each list named and with a reason
 *   substitutions     terms of art, each with the plain words that replace it
 *   em dashes         spaced or closed, checked per leaf block
 *   destination-name  short link text has to name where it goes
 *   apostrophes       straight apostrophes in source, where the pipeline curls them
 */
import { readFile } from "node:fs/promises";
import { glob } from "tinyglobby";
import type { Page } from "./pages.ts";
import { excerptAround, flatten } from "./pages.ts";

export interface PhraseRule {
  /** Short name, printed with each hit: "self-grading", "filler", "spelling". */
  rule: string;
  /**
   * Matched at a word start, case-insensitively, as a stem: "organis" matches
   * organise and organisation. A hyphen matches a hyphen or a space.
   */
  phrases: string[];
  /** Printed after the phrase: "a rank the site awards itself". */
  why: string;
}

export interface Substitution {
  pattern: RegExp;
  /** The plain words to use instead. */
  say: string;
}

export interface LinkRule {
  /**
   * Destinations where one name has to hold, and the stems a link to each has
   * to contain: `{ "/work/": ["case stud"], "/writing/": ["writing", "essay"] }`.
   */
  destinations: Record<string, string[]>;
  /** Link text longer than this is a sentence, not a name, and exempt. Default 6. */
  nameLikeWords?: number;
  /**
   * An enclosing block up to this many characters that already names the
   * destination counts as context (a card title two lines above the button).
   * A whole page section does not. Default 600.
   */
  contextChars?: number;
}

export interface VoiceOptions {
  phrases?: PhraseRule[];
  substitutions?: Substitution[];
  /** Routes where the substitutions do not apply (republished essays that define the terms). */
  substitutionsExempt?: (route: string) => boolean;
  /** "spaced" fails an unspaced em dash; "closed" fails a spaced one; false skips the rule. Default "spaced". */
  emDash?: "spaced" | "closed" | false;
  /** Leaf blocks whose own text is one continuous piece of prose, for the em-dash rule. */
  emDashBlocks?: string;
  links?: LinkRule;
  /**
   * The route on which the whole body — header, footer, nav — is scanned for
   * phrases, so a bad word in the chrome produces one failure rather than one
   * per page. Elsewhere only the root element is read. Default "/"; null
   * scans the root everywhere.
   */
  chromeRoute?: string | null;
}

export interface VoiceViolation {
  route: string;
  rule: string;
  detail: string;
  excerpt: string;
}

export const DEFAULT_EM_DASH_BLOCKS =
  "p,li,dd,dt,td,th,caption,figcaption,blockquote,h1,h2,h3,h4,h5,h6";

/** Every phrase hit in a body of text, with its offset. */
export function findPhrases(text: string, phrases: string[]): { phrase: string; at: number }[] {
  const hits: { phrase: string; at: number }[] = [];
  for (const phrase of phrases) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/-/g, "[-\\s]");
    const pattern = new RegExp(`\\b${escaped}`, "gi");
    for (const match of text.matchAll(pattern)) hits.push({ phrase, at: match.index ?? 0 });
  }
  return hits;
}

export function findSubstitutions(
  text: string,
  substitutions: Substitution[]
): { term: string; say: string; at: number }[] {
  const hits: { term: string; say: string; at: number }[] = [];
  for (const { pattern, say } of substitutions) {
    const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
    for (const match of text.matchAll(new RegExp(pattern.source, flags))) {
      hits.push({ term: match[0], say, at: match.index ?? 0 });
    }
  }
  return hits;
}

/** Phrase and substitution hits in a plain text (a page's text, or a JSON or llms.txt surface). */
export function checkText(route: string, text: string, options: VoiceOptions): VoiceViolation[] {
  const violations: VoiceViolation[] = [];
  for (const { rule, phrases, why } of options.phrases ?? []) {
    for (const { phrase, at } of findPhrases(text, phrases)) {
      violations.push({
        route,
        rule,
        detail: `"${phrase}" — ${why}`,
        excerpt: excerptAround(text, at),
      });
    }
  }
  if (!(options.substitutionsExempt?.(route) ?? false)) {
    for (const { term, say, at } of findSubstitutions(text, options.substitutions ?? [])) {
      violations.push({
        route,
        rule: "term-of-art",
        detail: `"${term}" needs a glossary — say "${say}"`,
        excerpt: excerptAround(text, at),
      });
    }
  }
  return violations;
}

/** Em dashes, per leaf block: `textContent` joins sibling blocks with nothing between them, so a cell opening on a dash would read as unspaced against the cell before it. */
export function checkEmDashes(page: Page, options: VoiceOptions): VoiceViolation[] {
  const mode = options.emDash ?? "spaced";
  if (!mode) return [];
  const selector = options.emDashBlocks ?? DEFAULT_EM_DASH_BLOCKS;
  const pattern = mode === "spaced" ? /\S\u2014|\u2014\S/g : /\s\u2014|\u2014\s/g;
  const violations: VoiceViolation[] = [];
  for (const block of page.main.querySelectorAll(selector)) {
    if (block.querySelector(selector)) continue;
    const text = flatten(block.textContent ?? "");
    for (const match of text.matchAll(pattern)) {
      violations.push({
        route: page.route,
        rule: "em-dash",
        detail:
          mode === "spaced"
            ? "unspaced em dash; em dashes are spaced"
            : "spaced em dash; em dashes are closed",
        excerpt: excerptAround(text, match.index ?? 0),
      });
    }
  }
  return violations;
}

/**
 * Link text short enough to be read as a name has to contain the
 * destination's name. A whole card, or a sentence with a link inside it, is
 * prose and exempt: this is about the button, the inline route, the "→"
 * link, where the words are standing in for the destination.
 */
export function checkLinks(page: Page, rule: LinkRule): VoiceViolation[] {
  const nameLikeWords = rule.nameLikeWords ?? 6;
  const contextChars = rule.contextChars ?? 600;
  const violations: VoiceViolation[] = [];
  for (const anchor of page.main.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = anchor.getAttribute("href") ?? "";
    const stems = rule.destinations[href];
    if (!stems) continue;

    const label = flatten(anchor.textContent ?? "")
      .replace(/[→↗]/g, "")
      .trim();
    if (!label) continue;
    if (label.split(/\s+/).length > nameLikeWords) continue;

    const lower = label.toLowerCase();
    if (stems.some((stem) => lower.includes(stem))) continue;

    let named = false;
    for (let node = anchor.parentElement; node && node !== page.main; node = node.parentElement) {
      const context = flatten(node.textContent ?? "");
      if (context.length > contextChars) break;
      if (stems.some((stem) => context.toLowerCase().includes(stem))) {
        named = true;
        break;
      }
    }
    if (named) continue;

    violations.push({
      route: page.route,
      rule: "destination-name",
      detail: `"${label}" → ${href}, which the site calls "${stems[0]}"`,
      excerpt: label,
    });
  }
  return violations;
}

/** Every voice rule on one rendered page. */
export function checkVoice(page: Page, options: VoiceOptions = {}): VoiceViolation[] {
  const chromeRoute = options.chromeRoute === undefined ? "/" : options.chromeRoute;
  const scope = page.route === chromeRoute ? page.document.body : page.main;
  const text = flatten(scope.textContent ?? "");
  return [
    ...checkText(page.route, text, options),
    ...checkEmDashes(page, options),
    ...(options.links ? checkLinks(page, options.links) : []),
  ];
}

/**
 * A straight apostrophe between two letters — the shape of `don't`, and a
 * shape a string delimiter can never take, since a delimiter is never both
 * preceded and followed by a letter. For sites whose markdown pipeline curls
 * apostrophes, so the strings in templates and data have to match.
 */
export const STRAIGHT_APOSTROPHE = /[A-Za-z0-9]'[A-Za-z]/;

export async function checkSourceApostrophes(
  patterns: string[],
  cwd = process.cwd()
): Promise<VoiceViolation[]> {
  const violations: VoiceViolation[] = [];
  for (const file of (await glob(patterns, { cwd, onlyFiles: true })).sort()) {
    const source = await readFile(`${cwd}/${file}`, "utf8");
    const match = STRAIGHT_APOSTROPHE.exec(source);
    if (!match) continue;
    violations.push({
      route: file,
      rule: "apostrophe",
      detail: "straight apostrophe; the rendered site uses ’ everywhere",
      excerpt: excerptAround(source, match.index),
    });
  }
  return violations;
}

export const VOICE_HINTS: Record<string, string> = {
  "em-dash": "put a space on each side of it (or none, if the site closes them).",
  "destination-name": "a link's text names where it goes.",
  "term-of-art": "say it in the plain words the rule suggests; no page should need a glossary.",
  apostrophe: "use ’ — the markdown pipeline curls them, so source has to match.",
};
