import { describe, expect, test } from "bun:test";
import { checkDensity, collectBlocks, textureMap } from "../src/density.ts";
import { parsePage } from "../src/pages.ts";

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
const page = (body: string) =>
  parsePage("x/index.html", `<html><body><main>${body}</main></body></html>`)!;

describe("density", () => {
  test("a paragraph past the limit is a slab", () => {
    const v = checkDensity(page(`<p>${words(91)}</p>`));
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ route: "/x/", kind: "paragraph", words: 91, limit: 90 });
    expect(checkDensity(page(`<p>${words(90)}</p>`))).toEqual([]);
  });

  test("consecutive paragraphs with no landing are a run; a figure or heading resets it", () => {
    const five = Array.from({ length: 5 }, () => `<p>${words(85)}</p>`).join("");
    // Long enough to trip wayfinding too; that rule is tested on its own below.
    const noWayfinding = { maxWordsPerHeading: 10_000 };
    const v = checkDensity(page(`<section>${five}</section>`), noWayfinding);
    expect(v.map((x) => x.kind)).toEqual(["run"]);
    expect(v[0]!.words).toBe(425);
    expect(v[0]!.excerpt).toContain("5 paragraphs");

    const broken = `<section><p>${words(85)}</p><p>${words(85)}</p><figure><img></figure><p>${words(85)}</p><p>${words(85)}</p><p>${words(85)}</p></section>`;
    expect(checkDensity(page(broken), noWayfinding)).toEqual([]);
  });

  test("paragraphs in different containers are not one wall", () => {
    const cards = Array.from(
      { length: 5 },
      () => `<div class="card"><p>${words(85)}</p></div>`
    ).join("");
    expect(checkDensity(page(cards)).filter((x) => x.kind === "run")).toEqual([]);
  });

  test("short blocks are labels: they neither count toward a run nor break one", () => {
    const v = checkDensity(
      page(`<section><p>${words(200)}</p><p>${words(5)}</p><p>${words(201)}</p></section>`),
      {
        maxWordsPerHeading: 10_000,
      }
    );
    expect(v.map((x) => x.kind).sort()).toEqual(["paragraph", "paragraph", "run"]);
  });

  test("captions and asides are a different reading mode", () => {
    expect(
      checkDensity(page(`<figure><figcaption><p>${words(120)}</p></figcaption></figure>`))
    ).toEqual([]);
    expect(checkDensity(page(`<aside><p>${words(120)}</p></aside>`))).toEqual([]);
  });

  test("a wrapper holding paragraphs counts its children, not itself", () => {
    const blocks = collectBlocks(
      page(`<ul><li><p>${words(20)}</p><p>${words(20)}</p></li></ul>`).main
    );
    expect(blocks.map((b) => [b.kind, b.words])).toEqual([
      ["break", 0], // ul
      ["break", 0], // li wrapper
      ["text", 20],
      ["text", 20],
    ]);
  });

  test("headings are checked in both directions", () => {
    const long = checkDensity(page(`<h2>${words(13)}</h2><p>${words(20)}</p>`));
    expect(long).toHaveLength(1);
    expect(long[0]).toMatchObject({ kind: "heading", words: 13, limit: 12 });
    expect(long[0]!.excerpt).toStartWith('h2 "');

    // The h1 is a display headline with its own looser limit.
    expect(checkDensity(page(`<h1>${words(16)}</h1>`))).toEqual([]);
    expect(checkDensity(page(`<h1>${words(17)}</h1>`))[0]).toMatchObject({
      kind: "heading",
      limit: 16,
    });

    const sparse = checkDensity(
      page(`<h2>One</h2>${Array.from({ length: 6 }, () => `<p>${words(80)}</p><hr>`).join("")}`)
    );
    expect(sparse).toHaveLength(1);
    expect(sparse[0]).toMatchObject({ kind: "wayfinding", words: 480, limit: 150 });
    expect(sparse[0]!.excerpt).toBe("480 words across 1 section heading");
  });

  test("a <dt> is a landing for wayfinding but not a heading for length", () => {
    const dl = `<dl>${Array.from({ length: 4 }, () => `<dt>${words(14)}</dt><dd>${words(80)}</dd>`).join("")}</dl>`;
    expect(checkDensity(page(dl))).toEqual([]);
  });

  test("short pages need no heading ladder", () => {
    expect(
      checkDensity(page(`<p>${words(80)}</p><hr><p>${words(80)}</p><hr><p>${words(80)}</p>`))
    ).toEqual([]);
  });

  test("every threshold and the break selectors are configurable", () => {
    const html = `<div class="pull">${words(20)}</div><p>${words(30)}</p><p>${words(30)}</p>`;
    expect(checkDensity(page(html), { maxParagraphWords: 25 })).toHaveLength(2);
    const blocks = collectBlocks(page(html).main, { breakSelectors: [".pull"] });
    expect(blocks[0]!.kind).toBe("break");
  });

  test("the texture map draws one bar per block", () => {
    const lines = textureMap(
      "/x/",
      collectBlocks(page(`<p>${words(16)}</p><hr><p>${words(100)}</p>`).main)
    );
    expect(lines[0]).toBe("/x/  (116w)");
    expect(lines[1]).toBe("  │ ██ 16w");
    expect(lines[2]).toContain("├");
    expect(lines[3]).toEndWith("100w  ← slab");
  });
});
