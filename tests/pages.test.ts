import { describe, expect, test } from "bun:test";
import { parsePage, routeFor } from "../src/pages.ts";

describe("pages", () => {
  test("routes come from the file path", () => {
    expect(routeFor("index.html")).toBe("/");
    expect(routeFor("about/index.html")).toBe("/about/");
    expect(routeFor("404.html")).toBe("/404/");
    expect(routeFor("work/case-studies/x/index.html")).toBe("/work/case-studies/x/");
  });

  test("redirect stubs are skipped and the root falls back to the body", () => {
    expect(
      parsePage(
        "old/index.html",
        '<html><head><meta http-equiv="refresh" content="0;url=/new/"></head><body><p>moved</p></body></html>'
      )
    ).toBeNull();
    const p = parsePage("x/index.html", "<html><body><p>no main</p></body></html>")!;
    expect(p.main.tagName).toBe("BODY");
    const custom = parsePage(
      "x/index.html",
      '<html><body><article id="a"><p>x</p></article></body></html>',
      { root: "#a" }
    )!;
    expect(custom.main.id).toBe("a");
  });
});
