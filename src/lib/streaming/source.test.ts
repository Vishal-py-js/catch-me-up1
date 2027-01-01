import { describe, expect, it } from "vitest";
import { getSavedSource, saveSource } from "./source";

const fake = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("saved video source", () => {
  it("remembers the last choice", () => {
    const s = fake();
    expect(getSavedSource(s)).toBeNull();
    saveSource("bingeapi", s);
    expect(getSavedSource(s)).toBe("bingeapi");
    saveSource("vidy", s);
    expect(getSavedSource(s)).toBe("vidy");
  });
  it("ignores anything that is not a plain id, and works without storage", () => {
    const s = fake();
    s.setItem("lumen:source:v1", "<script>alert(1)</script>");
    expect(getSavedSource(s)).toBeNull();
    expect(getSavedSource(null)).toBeNull();
    expect(() => saveSource("vidy", null)).not.toThrow();
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(getSavedSource(broken)).toBeNull();
    expect(() => saveSource("vidy", broken)).not.toThrow();
  });
});
