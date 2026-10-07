import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { DensityOptions } from "./density.ts";
import type { LoadOptions } from "./pages.ts";
import type { PhraseRule, VoiceOptions } from "./voice.ts";

export interface ProseLintConfig extends Omit<LoadOptions, "cwd"> {
  density?: DensityOptions;
  voice?: VoiceOptions;
  /**
   * Globs (relative to the config) of non-HTML surfaces that carry the same
   * copy — `dist/llms.txt`, `dist/api/*.json` — checked for phrases and
   * substitutions. If the globs match nothing the run fails: a gate that
   * checked no files is not green.
   */
  machineText?: string[];
  /** Globs of source files to check for straight apostrophes. */
  sourceApostrophes?: string[];
  /** Hint lines printed after failures, by rule name; merged over the defaults. */
  hints?: Record<string, string>;
}

export function defineConfig(config: ProseLintConfig): ProseLintConfig {
  return config;
}

/** A phrase list, for configs that read better as `phrases("filler", "...", [...])`. */
export function phrases(rule: string, why: string, words: string[]): PhraseRule {
  return { rule, why, phrases: words };
}

export const CONFIG_NAMES = [
  "prose-lint.config.ts",
  "prose-lint.config.mts",
  "prose-lint.config.js",
  "prose-lint.config.mjs",
];

export async function loadConfig(
  cwd: string,
  path?: string
): Promise<{ config: ProseLintConfig; file: string }> {
  const candidates = path ? [resolve(cwd, path)] : CONFIG_NAMES.map((name) => resolve(cwd, name));
  const file = candidates.find((candidate) => existsSync(candidate));
  if (!file) {
    throw new Error(
      path
        ? `No config at ${path}`
        : `No prose-lint config found in ${cwd} (looked for ${CONFIG_NAMES.join(", ")})`
    );
  }
  const loaded = (await import(pathToFileURL(file).href)) as {
    default?: ProseLintConfig;
  } & ProseLintConfig;
  return { config: loaded.default ?? loaded, file };
}
