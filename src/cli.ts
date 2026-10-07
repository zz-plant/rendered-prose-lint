#!/usr/bin/env bun
/**
 *   rendered-prose-lint density            fail on any violation
 *   rendered-prose-lint density --map      texture map: the shape of every page
 *   rendered-prose-lint density --report   rank the offenders, exit 0
 *   rendered-prose-lint density --dashes   em-dash density, reported not gated
 *   rendered-prose-lint voice              fail on any violation
 *   rendered-prose-lint voice --report     list every hit, exit 0
 *
 * Both take --config <file>; the default is prose-lint.config.* in the
 * working directory. Both exit 1 when no page was scanned: a gate that
 * reports green because it checked nothing is the failure mode these
 * exist to catch.
 */
import { readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { glob } from "tinyglobby";
import { loadConfig } from "./config.ts";
import {
  collectBlocks,
  DENSITY_HINTS,
  describeDensity,
  findDensityViolations,
  textureMap,
  type DensityViolation,
} from "./density.ts";
import { excerpt, flatten, loadPages, VOICE_REMOVE } from "./pages.ts";
import {
  checkSourceApostrophes,
  checkText,
  checkVoice,
  VOICE_HINTS,
  type VoiceViolation,
} from "./voice.ts";

const flag = (args: string[], name: string) => args.includes(name);
const option = (args: string[], name: string) => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};

async function density(args: string[]): Promise<number> {
  const { config, file } = await loadConfig(process.cwd(), option(args, "--config"));
  const cwd = dirname(file);
  const pages = await loadPages({ ...config, cwd });
  const opts = config.density ?? {};

  const violations: DensityViolation[] = [];
  const allProse: { route: string; text: string; words: number }[] = [];
  let pagesChecked = 0;
  for (const page of pages) {
    const blocks = collectBlocks(page.main, opts);
    if (!blocks.some((block) => block.kind === "text")) continue;
    pagesChecked += 1;
    if (flag(args, "--map")) console.log(`\n${textureMap(page.route, blocks, opts).join("\n")}`);
    if (flag(args, "--dashes")) {
      for (const block of blocks)
        if (block.kind === "text")
          allProse.push({ route: page.route, text: block.text, words: block.words });
    }
    violations.push(...findDensityViolations(page.route, blocks, opts));
  }

  if (pagesChecked === 0) {
    console.error(
      `\n❌ rendered-prose-lint density found no pages with prose under ${config.dir ?? "dist"} — has the build run?\n`
    );
    return 1;
  }

  const ranked = [...violations].sort((a, b) => b.words - a.words);

  if (flag(args, "--dashes")) {
    const count = (t: string) => (t.match(/\u2014/g) ?? []).length;
    const dense = allProse
      .map((block) => ({ ...block, dashes: count(block.text) }))
      .filter((block) => block.dashes >= 2)
      .sort((a, b) => b.dashes / b.words - a.dashes / a.words);
    const dashes = allProse.reduce((n, b) => n + count(b.text), 0);
    const words = allProse.reduce((n, b) => n + b.words, 0);
    console.log(
      `\nEm dashes: ${dashes} across ${words} words — one every ${Math.round(words / Math.max(dashes, 1))} words.\n` +
        `Densest paragraphs (a build gate would be wrong here; this is for reading, not failing):\n`
    );
    for (const block of dense.slice(0, 12)) {
      console.log(`  ${block.dashes} in ${block.words}w  ${block.route}`);
      console.log(`    ${excerpt(block.text, 108)}`);
    }
    return 0;
  }

  if (flag(args, "--report") || flag(args, "--map")) {
    console.log(`\nChecked ${pagesChecked} pages. ${ranked.length} blocks over threshold.\n`);
    for (const v of ranked)
      console.log(`  ${v.words}w / ${v.limit}w  ${v.route}  [${v.kind}]  ${v.excerpt}`);
    return 0;
  }

  if (ranked.length > 0) {
    console.error(`\n❌ Prose density check failed (${ranked.length} over threshold):\n`);
    for (const v of ranked) {
      console.error(`- ${v.route}: ${describeDensity(v)}`);
      console.error(`    ${v.excerpt}`);
    }
    const hints = { ...DENSITY_HINTS, ...config.hints };
    const kinds = [...new Set(ranked.map((v) => v.kind))];
    console.error(`\n${kinds.map((kind) => `${kind}: ${hints[kind]}`).join("\n")}`);
    console.error(`See the shape of a page with: rendered-prose-lint density --map\n`);
    return 1;
  }

  console.log(`✅ Prose density check passed (${pagesChecked} pages).`);
  return 0;
}

async function voice(args: string[]): Promise<number> {
  const { config, file } = await loadConfig(process.cwd(), option(args, "--config"));
  const cwd = dirname(file);
  const pages = await loadPages({ remove: VOICE_REMOVE, ...config, cwd });
  const opts = config.voice ?? {};

  const violations: VoiceViolation[] = [];
  for (const page of pages) violations.push(...checkVoice(page, opts));

  if (pages.length === 0) {
    console.error(
      `\n❌ rendered-prose-lint voice found no pages under ${config.dir ?? "dist"} — has the build run?\n`
    );
    return 1;
  }

  if (config.machineText?.length) {
    const files = (await glob(config.machineText, { cwd, onlyFiles: true })).sort();
    if (files.length === 0) {
      console.error(
        `\n❌ rendered-prose-lint voice found no machine surfaces matching ${config.machineText.join(", ")} — has the build run?\n`
      );
      return 1;
    }
    for (const f of files) {
      const text = flatten(await readFile(`${cwd}/${f}`, "utf8"));
      const route = `/${f.replace(new RegExp(`^${(config.dir ?? "dist").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`), "")}`;
      violations.push(...checkText(route, text, { ...opts, substitutionsExempt: undefined }));
    }
  }

  if (config.sourceApostrophes?.length) {
    violations.push(...(await checkSourceApostrophes(config.sourceApostrophes, cwd)));
  }

  if (flag(args, "--report")) {
    console.log(`\nChecked ${pages.length} pages. ${violations.length} hits.\n`);
    for (const v of violations) {
      console.log(`  ${v.route}  [${v.rule}]  ${v.detail}`);
      console.log(`    ${v.excerpt}`);
    }
    return 0;
  }

  if (violations.length > 0) {
    console.error(`\n❌ Prose voice check failed (${violations.length}):\n`);
    for (const v of violations) {
      console.error(`- ${v.route} [${v.rule}]: ${v.detail}`);
      console.error(`    ${v.excerpt}`);
    }
    const hints: Record<string, string> = { ...VOICE_HINTS, ...config.hints };
    const rules = [...new Set(violations.map((v) => v.rule))].filter((rule) => hints[rule]);
    if (rules.length)
      console.error(`\n${rules.map((rule) => `${rule}: ${hints[rule]}`).join("\n")}\n`);
    return 1;
  }

  console.log(`✅ Prose voice check passed (${pages.length} pages).`);
  return 0;
}

const [command, ...rest] = process.argv.slice(2);
let code: number;
if (command === "density") code = await density(rest);
else if (command === "voice") code = await voice(rest);
else {
  console.error(
    "Usage: rendered-prose-lint density [--map|--report|--dashes] [--config <file>]\n       rendered-prose-lint voice [--report] [--config <file>]"
  );
  code = 2;
}
process.exit(code);
