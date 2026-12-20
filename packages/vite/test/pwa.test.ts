// A platform UI build installs as the built-in bundle does (compiler plan
// 0053, U4): the same service worker, icon and manifest, the page linking
// them.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("the platform build's PWA", () => {
  it("has the bundle's service worker, icon and manifest", () => {
    for (const f of ["sw.js", "icon.svg", "manifest.webmanifest"]) {
      expect(read(`../app/public/${f}`)).toBe(read(`../../../app/public/${f}`));
    }
    expect(read("../app/public/sw.js")).toContain(`addEventListener("push"`);
    expect(read("../app/index.html")).toContain(`<link rel="manifest" href="/ui/manifest.webmanifest" />`);
  });
});
