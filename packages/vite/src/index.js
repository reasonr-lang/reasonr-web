// @reasonr/vite holds a platform's own primitive implementations
// (RFC §22, §33). The files <Primitive>.tsx of the implementation directory
// export the primitive implementation by default; the plugin gathers them
// into the virtual module virtual:reasonr/primitives — primitive name →
// component. The implementations override the standard catalog (the
// registry: own → catalog → the automatic UI). tsc checks them against the
// interfaces (reasonr build --ui-types).
//
// virtual:reasonr/ui-program is the model's interface program (reasonr build
// --dump-ui) for the reasonr-ui dev primitives page; null without a model.
//
// An app may have a catalog of its own (opts.apps: app → directory, from
// "reasonr": { "apps": … } of the UI build's package.json): the directory's
// <Primitive>.tsx files are all the app draws, and its shell.tsx and
// signin.tsx, if any, export the shell and the sign-in screen by default. virtual:reasonr/catalogs gives each such app
// a loader of its catalog, so the entry point loads only the app's catalog:
// an app on another design system does not get the standard catalog's
// styles, and the others do not get its.
//
// The plugin is JavaScript: the reasonr-ui command loads it under Node
// without a build; the types are in index.d.ts.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

const primitivesId = "virtual:reasonr/primitives";
const programId = "virtual:reasonr/ui-program";
const catalogsId = "virtual:reasonr/catalogs";
const catalogId = "virtual:reasonr/catalog/"; // + the catalog's number

// An implementation file is <Primitive>.tsx: the primitive name with a
// capital letter. Tests next to it (<Primitive>.test.tsx) are not in the build.
// A bounded context's own primitives are in its folder: <Context>/<Primitive>.tsx
// implements <Context>.<Primitive> (Booking/RideMap.tsx is Booking.RideMap).
const file = /^[A-Z][A-Za-z0-9]*\.tsx$/;
const context = /^[A-Z][A-Za-z0-9]*$/;

/**
 * The implementation names of the directory dir by the primitives' full
 * names (RideMap.tsx is RideMap, Booking/RideMap.tsx is Booking.RideMap), in
 * alphabetical order.
 */
export function implementations(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return []; // no own implementations
  }
  const out = [];
  for (const e of entries) {
    if (e.isFile() && file.test(e.name)) out.push(e.name.slice(0, -4));
    if (e.isDirectory() && context.test(e.name)) {
      for (const f of readdirSync(join(dir, e.name))) {
        if (file.test(f)) out.push(`${e.name}.${f.slice(0, -4)}`);
      }
    }
  }
  return out.sort();
}

/** The file of the implementation name in dir: Booking.RideMap is Booking/RideMap.tsx. */
export function implementationFile(dir, name) {
  return join(dir, ...name.split(".")) + ".tsx";
}

/** The module source of a registry of the implementations in dir: name → component. */
function registry(dir) {
  const names = implementations(dir);
  const imports = names.map((n, i) => `import p${i} from ${JSON.stringify(implementationFile(dir, n))};`);
  return { imports, entries: `{ ${names.map((n, i) => `${JSON.stringify(n)}: p${i}`).join(", ")} }` };
}

/** The interface program of the model model: reasonr build --dump-ui. */
export function uiProgram(model, reasonr = "reasonr") {
  return JSON.parse(execFileSync(reasonr, ["build", "--dump-ui", model], { encoding: "utf8", maxBuffer: 64 << 20 }));
}

export default function reasonr(opts = {}) {
  let root = process.cwd();
  const dir = () => {
    const d = (opts.dir ?? "ui/web").replace(/\/$/, "");
    return isAbsolute(d) ? d : resolve(root, d);
  };
  // The apps' own catalogs: app → directory, and the distinct directories.
  const apps = () => Object.fromEntries(Object.entries(opts.apps ?? {}).map(([a, d]) => [a, isAbsolute(d) ? d : resolve(root, d)]));
  const catalogDirs = () => [...new Set(Object.values(apps()))].sort();
  return {
    name: "reasonr-primitives",
    configResolved(cfg) {
      root = cfg.root;
    },
    configureServer(server) {
      // A new or deleted implementation, a changed model — a reload.
      server.watcher.add([dir(), ...(opts.model ? [resolve(opts.model)] : [])]);
      const reload = (path, id) => {
        const m = server.moduleGraph.getModuleById("\0" + id);
        if (m) server.moduleGraph.invalidateModule(m);
        server.ws.send({ type: "full-reload", path });
      };
      const dirs = catalogDirs();
      server.watcher.add(dirs);
      const changed = (p) => {
        if (p.startsWith(dir())) reload(p, primitivesId);
        dirs.forEach((d, i) => p.startsWith(d) && reload(p, catalogId + i));
      };
      server.watcher.on("add", changed);
      server.watcher.on("unlink", changed);
      if (opts.model) server.watcher.on("change", (p) => p.endsWith(".rr") && reload(p, programId));
    },
    generateBundle() {
      const m = { std: opts.std ?? true, primitives: implementations(dir()) };
      const own = apps();
      if (Object.keys(own).length > 0) {
        m.apps = Object.fromEntries(Object.keys(own).sort().map((a) => [a, { primitives: implementations(own[a]) }]));
      }
      this.emitFile({ type: "asset", fileName: "reasonr-ui.json", source: JSON.stringify(m, null, 2) + "\n" });
    },
    resolveId(source) {
      return source === primitivesId || source === programId || source === catalogsId || source.startsWith(catalogId)
        ? "\0" + source
        : undefined;
    },
    load(source) {
      if (source === "\0" + primitivesId) {
        const r = registry(dir());
        return `${r.imports.join("\n")}\nexport default ${r.entries};\n`;
      }
      if (source === "\0" + catalogsId) {
        const dirs = catalogDirs();
        const own = apps();
        const loaders = Object.keys(own).sort().map((a) => `${JSON.stringify(a)}: () => import(${JSON.stringify(catalogId + dirs.indexOf(own[a]))})`);
        return `export default { ${loaders.join(", ")} };\n`;
      }
      if (source.startsWith("\0" + catalogId)) {
        const d = catalogDirs()[Number(source.slice(catalogId.length + 1))];
        if (d === undefined) return undefined;
        const r = registry(d);
        const shell = existsSync(join(d, "shell.tsx"));
        const signIn = existsSync(join(d, "signin.tsx"));
        return `${r.imports.join("\n")}\n${shell ? `import Shell from ${JSON.stringify(join(d, "shell.tsx"))};\n` : ""}` +
          `${signIn ? `import SignIn from ${JSON.stringify(join(d, "signin.tsx"))};\n` : ""}` +
          `export default { primitives: ${r.entries}${shell ? ", Shell" : ""}${signIn ? ", SignIn" : ""} };\n`;
      }
      if (source === "\0" + programId) {
        if (!opts.model) return "export default null;\n";
        try {
          return `export default ${JSON.stringify(uiProgram(opts.model, opts.reasonr))};\n`;
        } catch (e) {
          this.warn(`reasonr build --dump-ui ${opts.model}: ${e.message}`);
          return "export default null;\n";
        }
      }
      return undefined;
    },
  };
}
