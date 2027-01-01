import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Tailwind generates CSS only for class names it can read literally in the source. A class built by joining strings, such as
 * `${prefix}:opacity-100`, is never generated, so the style silently does nothing (this once hid every poster hover effect).
 */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx|css)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

const files = sourceFiles("src");

describe("tailwind class names", () => {
  it("are never assembled from a variant plus an interpolated string", () => {
    const offenders: string[] = [];
    for (const file of files.filter((f) => f.endsWith(".tsx"))) {
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        // `${anything}:some-utility` or `some-variant:${anything}` inside a class string
        if (/\$\{[^}]+\}:[a-z[-]/.test(line) || /[a-z]:\$\{[^}]+\}/.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim().slice(0, 90)}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it("only use custom variants that are defined", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const defined = new Set([...css.matchAll(/@custom-variant\s+([\w-]+)/g)].map((m) => m[1]));
    expect(defined.has("card-on")).toBe(true);
    const used = new Set<string>();
    for (const file of files.filter((f) => f.endsWith(".tsx"))) {
      for (const m of readFileSync(file, "utf8").matchAll(/(?<![\w-])(card-on):/g)) used.add(m[1]);
    }
    for (const variant of used) expect(defined.has(variant)).toBe(true);
    expect(used.size).toBeGreaterThan(0);
  });
});
