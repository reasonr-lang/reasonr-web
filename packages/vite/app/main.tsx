// The web runtime of a platform UI build (reasonr-ui dev and build): the
// primitive registry is the standard catalog with the platform's own
// implementations over it, or, for an app with a catalog of its own, that
// catalog alone. The catalog is loaded for the app of the address, so an
// app gets only its catalog's styles. The automatic UI draws a primitive
// without an implementation. In reasonr-ui dev /ui/_primitives is the
// primitives page on values of the model types. The sign-in portal is the
// authentication module's (@tycheg/reasonr-auth-web).
import { StrictMode, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { App, type Registry, type ShellProps, type SignInProps } from "@tycheg/reasonr-runtime";
import { Portal } from "@tycheg/reasonr-auth-web";
import catalogs from "virtual:reasonr/catalogs";

interface Catalog {
  primitives: Registry;
  Shell?: ComponentType<ShellProps>;
  SignIn?: ComponentType<SignInProps>;
}

/** The standard catalog with the platform's own implementations over it. */
const standard = (): Promise<Catalog> =>
  Promise.all([import("@tycheg/reasonr-std-ui"), import("virtual:reasonr/primitives")]).then(([std, own]) => ({
    primitives: { ...std.primitives, ...own.default },
    Shell: std.Shell,
  }));

const root = createRoot(document.getElementById("root")!);
if (import.meta.env.DEV && location.pathname.startsWith("/ui/_primitives")) {
  void Promise.all([standard(), import("virtual:reasonr/primitives"), import("./Primitives"), import("virtual:reasonr/ui-program")]).then(
    ([cat, own, { Primitives }, program]) => root.render(<Primitives program={program.default} registry={cat.primitives} own={own.default} />),
  );
} else {
  const app = decodeURIComponent(location.pathname.replace(/^\/ui\/?/, "").split("/")[0] ?? "");
  const load = catalogs[app] ? () => catalogs[app]().then((m) => m.default) : standard;
  void load().then((cat) =>
    root.render(
      <StrictMode>
        <App primitives={cat.primitives} shell={cat.Shell} signIn={cat.SignIn} portal={Portal} />
      </StrictMode>,
    ),
  );
}

// An installable app (compiler plan 0053, U4): the service worker caches
// the shell and shows the push notifications; the engine gives each app
// its own web manifest (/ui/{App}/manifest.webmanifest).
if (!import.meta.env.DEV && "serviceWorker" in navigator && location.protocol !== "file:") {
  void navigator.serviceWorker.register("/ui/sw.js", { scope: "/ui/" }).catch(() => {});
}
