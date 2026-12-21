// The Vite and Vitest configuration of the reasonr-ui command: each platform
// UI build has only its own implementation directory (RFC §33). The page and
// the runtime entry point are in app/ of this package.
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join, relative } from "node:path";
import react from "@vitejs/plugin-react";
import { appCatalogs, defaultCatalog, typesDir } from "./apps.js";
import reasonr from "./index.js";

export { appCatalogs, defaultCatalog, typesDir };

/**
 * Tailwind CSS v4 for the build when the UI build depends on
 * @tailwindcss/vite (a catalog on a Tailwind design system); none otherwise.
 */
async function tailwind(ui) {
  let path;
  try {
    path = createRequire(join(ui, "package.json")).resolve("@tailwindcss/vite");
  } catch {
    return [];
  }
  const mod = await import(pathToFileURL(path).href);
  return [mod.default()];
}

/** The directory of the page and the runtime entry point (index.html, main.tsx). */
export const app = fileURLToPath(new URL("../app", import.meta.url));

/**
 * The Vite configuration: ui is the platform UI build directory (the result
 * goes to ui/dist), primitives is the implementation directory, model is the
 * model module for the primitives page, engine is the engine address dev proxies the
 * API.
 */
export async function viteConfig({ ui, primitives, model, engine = "http://localhost:8080", reasonr: compiler }) {
  const apps = appCatalogs(ui);
  return {
    configFile: false,
    root: app,
    base: "/ui/",
    plugins: [react(), ...(await tailwind(ui)), reasonr({ dir: primitives, model, reasonr: compiler, apps })],
    // One React for the runtime, the catalogs and the sign-in portal, wherever each resolves from.
    resolve: { dedupe: ["react", "react-dom"] },
    server: {
      fs: { allow: [app, ui, primitives, ...Object.values(apps)] },
      proxy: {
        "/app": engine,
        "/api": { target: engine, ws: true },
        "/_test": engine,
        "/.well-known": engine,
      },
    },
    build: { outDir: `${ui}/dist`, emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  };
}

/** The Vitest configuration: the implementation tests of the catalogs (**\/*.test.tsx) in jsdom. */
export function vitestConfig({ ui, primitives }) {
  const apps = appCatalogs(ui);
  const dirs = [primitives, ...new Set(Object.values(apps))];
  return {
    configFile: false,
    root: ui,
    plugins: [react(), reasonr({ dir: primitives, apps })],
    test: {
      environment: "jsdom",
      include: dirs.map((d) => `${relative(ui, d) || "."}/**/*.test.tsx`),
      setupFiles: [`${app}/setup.ts`],
      // The test helpers (@reasonr/vite/testing) import the runtime's
      // TypeScript sources: Vite transforms them, Node would not.
      server: { deps: { inline: [/@tycheg\/reasonr-/] } },
    },
  };
}
