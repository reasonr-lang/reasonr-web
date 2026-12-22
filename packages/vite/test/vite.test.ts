// The @reasonr/vite plugin: primitive implementations are the
// <Primitive>.tsx files of the implementation directory; tests next to them
// are not in the build and the manifest.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import reasonr, { type BuildManifest } from "../src/index";

type Hooks = {
  configResolved(cfg: { root: string }): void;
  generateBundle(this: { emitFile(f: { source: string }): void }): void;
  load(id: string): string | undefined;
};

function project() {
  const root = mkdtempSync(join(tmpdir(), "reasonr-vite-"));
  mkdirSync(join(root, "primitives"));
  for (const f of ["Tag.tsx", "Tag.test.tsx", "RouteMap.tsx", "helpers.tsx", "Tag.css"]) writeFileSync(join(root, "primitives", f), "");
  return root;
}

describe("@reasonr/vite", () => {
  it("the build manifest: implementations without tests and stray files", () => {
    const root = project();
    const p = reasonr({ dir: "primitives" }) as unknown as Hooks;
    p.configResolved({ root });
    let source = "";
    p.generateBundle.call({ emitFile: (f) => (source = f.source) });
    expect((JSON.parse(source) as BuildManifest).primitives).toEqual(["RouteMap", "Tag"]);
  });

  it("the virtual module imports implementations by absolute paths, without tests", () => {
    const root = project();
    const p = reasonr({ dir: join(root, "primitives") }) as unknown as Hooks;
    const code = p.load("\0virtual:reasonr/primitives")!;
    expect(code).toContain(JSON.stringify(join(root, "primitives", "Tag.tsx")));
    expect(code).toContain(`"RouteMap": p0, "Tag": p1`);
    expect(code).not.toContain("test");
  });

  it("an app's own catalog: a loader per app, its implementations and shell, the manifest", () => {
    const root = project();
    mkdirSync(join(root, "catalogs", "theya", "Booking"), { recursive: true });
    for (const f of ["Card.tsx", "Form.tsx", "Form.test.tsx", "shell.tsx", "signin.tsx", "cn.ts", "Booking/RideMap.tsx", "Booking/RideMap.test.tsx"]) {
      writeFileSync(join(root, "catalogs", "theya", f), "");
    }
    const p = reasonr({ dir: "primitives", apps: { Rider: "catalogs/theya", Business: "catalogs/theya" } }) as unknown as Hooks;
    p.configResolved({ root });
    const loaders = p.load("\0virtual:reasonr/catalogs")!;
    expect(loaders).toContain(`"Business": () => import("virtual:reasonr/catalog/0")`);
    expect(loaders).toContain(`"Rider": () => import("virtual:reasonr/catalog/0")`);
    const cat = p.load("\0virtual:reasonr/catalog/0")!;
    expect(cat).toContain(JSON.stringify(join(root, "catalogs", "theya", "Card.tsx")));
    expect(cat).toContain(`import Shell from ${JSON.stringify(join(root, "catalogs", "theya", "shell.tsx"))}`);
    expect(cat).toContain(`import SignIn from ${JSON.stringify(join(root, "catalogs", "theya", "signin.tsx"))}`);
    expect(cat).toContain(`import p0 from ${JSON.stringify(join(root, "catalogs", "theya", "Booking", "RideMap.tsx"))}`);
    expect(cat).toContain(`primitives: { "Booking.RideMap": p0, "Card": p1, "Form": p2 }, Shell, SignIn`);
    expect(cat).not.toContain("test");
    let source = "";
    p.generateBundle.call({ emitFile: (f) => (source = f.source) });
    const own = ["Booking.RideMap", "Card", "Form"];
    expect((JSON.parse(source) as BuildManifest).apps).toEqual({ Business: { primitives: own }, Rider: { primitives: own } });
  });

  it("without own catalogs the manifest has no apps and every app loads the standard one", () => {
    const root = project();
    const p = reasonr({ dir: "primitives" }) as unknown as Hooks;
    p.configResolved({ root });
    expect(p.load("\0virtual:reasonr/catalogs")).toBe("export default {  };\n");
    let source = "";
    p.generateBundle.call({ emitFile: (f) => (source = f.source) });
    expect((JSON.parse(source) as BuildManifest).apps).toBeUndefined();
  });

  it("the interface program without a model is null", () => {
    const p = reasonr({}) as unknown as Hooks;
    expect(p.load("\0virtual:reasonr/ui-program")).toBe("export default null;\n");
  });
});
