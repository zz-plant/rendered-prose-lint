/**
 * The built pages, as a reader meets them.
 *
 * Everything here runs post-build against the output directory, because
 * prose on a generated site is assembled from frontmatter, data files and
 * templates, and the rendered HTML is the only place all three are visible
 * at once — and the only place a link's text sits next to its href.
 */
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { glob } from "tinyglobby";

export interface Page {
  /** "/about/" for about/index.html; "/404/" for 404.html. */
  route: string;
  /** Path relative to the output directory. */
  file: string;
  document: Document;
  /** The element the rules read: `root` when present, else `<body>`. */
  main: HTMLElement;
}

export interface LoadOptions {
  /** The output directory. Default: `dist`. */
  dir?: string;
  cwd?: string;
  /** Selector for the element the rules read. Default: `main`. */
  root?: string;
  /**
   * Elements removed before anything is read. Default: script, style,
   * noscript, template, and anything marked `[data-verbatim]` — quoted
   * records a site did not write as copy and should not be graded as its
   * voice. The voice command also removes `svg`, whose labels are not prose;
   * the density command keeps it, because an inline figure is a landing.
   */
  remove?: string[];
  /** Skip pages that are client-side redirect stubs. Default: true. */
  skipRedirects?: boolean;
}

export const DEFAULT_REMOVE = ["script", "style", "noscript", "template", "[data-verbatim]"];
/** What the voice command removes: the defaults plus inline SVG. */
export const VOICE_REMOVE = [...DEFAULT_REMOVE, "svg"];

/** "/about/" for "about/index.html"; "/404/" for "404.html". */
export function routeFor(file: string): string {
  const path = `/${file.replace(/\\/g, "/")}`;
  if (path.endsWith("/index.html")) return path.slice(0, -"index.html".length);
  if (path.endsWith(".html")) return `${path.slice(0, -".html".length)}/`;
  return path;
}

export function parsePage(file: string, html: string, options: LoadOptions = {}): Page | null {
  const { document } = new JSDOM(html).window;
  if ((options.skipRedirects ?? true) && document.querySelector('meta[http-equiv="refresh"]'))
    return null;
  for (const selector of options.remove ?? DEFAULT_REMOVE) {
    document.querySelectorAll(selector).forEach((n) => n.remove());
  }
  const main = document.querySelector<HTMLElement>(options.root ?? "main") ?? document.body;
  if (!main) return null;
  return { route: routeFor(file), file, document, main };
}

/** Every HTML page under the output directory, in path order. */
export async function loadPages(options: LoadOptions = {}): Promise<Page[]> {
  const cwd = options.cwd ?? process.cwd();
  const dir = `${cwd}/${options.dir ?? "dist"}`;
  const files = (await glob("**/*.html", { cwd: dir, onlyFiles: true })).sort();
  const pages: Page[] = [];
  for (const file of files) {
    const page = parsePage(file, await readFile(`${dir}/${file}`, "utf8"), options);
    if (page) pages.push(page);
  }
  return pages;
}

export function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function flatten(text: string): string {
  return text.replace(/\s+/g, " ");
}

/** The first `length` characters of a block, on one line. */
export function excerpt(text: string, length = 72): string {
  const flat = flatten(text).trim();
  return flat.length > length ? `${flat.slice(0, length)}…` : flat;
}

/** `length` characters of context around an offset. */
export function excerptAround(text: string, around: number, length = 90): string {
  const flat = flatten(text);
  const start = Math.max(0, around - length / 2);
  const slice = flat.slice(start, start + length).trim();
  return `${start > 0 ? "…" : ""}${slice}${start + length < flat.length ? "…" : ""}`;
}
