import { describe, expect, test } from "bun:test";
import { parsePage, VOICE_REMOVE } from "../src/pages.ts";
import { checkEmDashes, checkLinks, checkText, checkVoice, findPhrases } from "../src/voice.ts";

const page = (body: string, route = "x/index.html", chrome = "") =>
  parsePage(route, `<html><body><header>${chrome}</header><main>${body}</main></body></html>`, {
    remove: VOICE_REMOVE,
  })!;

describe("phrases", () => {
  test("match at a word start as stems, case-insensitively, hyphen or space", () => {
    const hits = findPhrases("A Seamless, real world, best-in-class plan to organise", [
      "seamless",
      "real-world",
      "best-in-class",
      "organis",
    ]);
    expect(hits.map((h) => h.phrase)).toEqual([
      "seamless",
      "real-world",
      "best-in-class",
      "organis",
    ]);
    expect(findPhrases("unseamly", ["seam"])).toEqual([]);
  });

  test("each list carries its name and its reason into the finding", () => {
    const v = checkText(
      "/x/",
      "a world-class plan",
      [{ rule: "self-grading", phrases: ["world-class"], why: "a rank the site awards itself" }]
        .length
        ? {
            phrases: [
              {
                rule: "self-grading",
                phrases: ["world-class"],
                why: "a rank the site awards itself",
              },
            ],
          }
        : {}
    );
    expect(v).toEqual([
      {
        route: "/x/",
        rule: "self-grading",
        detail: '"world-class" — a rank the site awards itself',
        excerpt: "a world-class plan",
      },
    ]);
  });

  test("substitutions name the plain words, and exempt routes skip them", () => {
    const options = {
      substitutions: [{ pattern: /\breliance\b/i, say: "using it" }],
      substitutionsExempt: (route: string) => route.startsWith("/writing/"),
    };
    expect(checkText("/x/", "its reliance on", options)[0]).toMatchObject({
      rule: "term-of-art",
      detail: '"reliance" needs a glossary — say "using it"',
    });
    expect(checkText("/writing/essay/", "its reliance on", options)).toEqual([]);
  });
});

describe("em dashes", () => {
  test("spaced mode fails an unspaced dash, per leaf block", () => {
    const v = checkEmDashes(
      page(
        "<p>right — here</p><p>wrong—here</p><table><tr><td>years.</td><td>— opens a cell</td></tr></table>"
      ),
      {}
    );
    expect(v).toHaveLength(1);
    expect(v[0]!.excerpt).toContain("wrong—here");
  });

  test("closed mode fails a spaced dash; false skips the rule", () => {
    expect(checkEmDashes(page("<p>right — here</p>"), { emDash: "closed" })).toHaveLength(1);
    expect(checkEmDashes(page("<p>wrong—here</p>"), { emDash: false })).toEqual([]);
  });
});

describe("destination names", () => {
  const links = { destinations: { "/work/": ["case stud"], "/writing/": ["writing", "essay"] } };

  test("short link text has to contain the destination's name", () => {
    const v = checkLinks(page('<a href="/work/">See all →</a>'), links);
    expect(v).toEqual([
      {
        route: "/x/",
        rule: "destination-name",
        detail: '"See all" → /work/, which the site calls "case stud"',
        excerpt: "See all",
      },
    ]);
    expect(checkLinks(page('<a href="/work/">All case studies →</a>'), links)).toEqual([]);
    expect(checkLinks(page('<a href="/writing/">The essays</a>'), links)).toEqual([]);
  });

  test("a sentence is prose, not a name, and is exempt", () => {
    expect(
      checkLinks(
        page('<a href="/work/">Read about how each of these projects actually went</a>'),
        links
      )
    ).toEqual([]);
  });

  test("a small enclosing block that names the destination is context; a whole section is not", () => {
    const card =
      '<div class="card"><h3>Case studies</h3><p>Four of them.</p><a href="/work/">How it went →</a></div>';
    expect(checkLinks(page(card), links)).toEqual([]);
    const section = `<section><h2>Case studies</h2><p>${"word ".repeat(300)}</p><a href="/work/">See all →</a></section>`;
    expect(checkLinks(page(section), links)).toHaveLength(1);
  });

  test("links to other destinations are not graded", () => {
    expect(checkLinks(page('<a href="/contact/">Say hello</a>'), links)).toEqual([]);
  });
});

describe("the whole page", () => {
  const options = { phrases: [{ rule: "filler", phrases: ["seamless"], why: "stock filler" }] };

  test("the chrome is scanned on one route only", () => {
    const home = page("<p>fine</p>", "index.html", "<p>a seamless header</p>");
    const other = page("<p>fine</p>", "about/index.html", "<p>a seamless header</p>");
    expect(checkVoice(home, options).map((v) => v.rule)).toEqual(["filler"]);
    expect(checkVoice(other, options)).toEqual([]);
    expect(checkVoice(other, { ...options, chromeRoute: null })).toEqual([]);
  });

  test("verbatim records and scripts are not graded as the site's voice", () => {
    const p = page(
      '<p>fine</p><ul data-verbatim><li>a seamless commit subject</li></ul><script>"seamless"</script><svg><title>seamless</title></svg>'
    );
    expect(checkVoice(p, options)).toEqual([]);
  });
});
