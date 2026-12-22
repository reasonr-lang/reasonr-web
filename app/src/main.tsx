// The built-in bundle (RFC §22): the runtime and the standard catalog on
// Ant Design, with the authentication module's sign-in portal. reasonrd
// serves it at /ui/ without ingress.ui.dir.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@reasonr/runtime";
import { primitives, Shell } from "@reasonr/std-ui";
import { Portal } from "@reasonr/auth-web";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App primitives={primitives} shell={Shell} portal={Portal} />
  </StrictMode>,
);

// An installable app (plan 0033, §2): the service worker caches the shell.
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  void navigator.serviceWorker.register("/ui/sw.js", { scope: "/ui/" }).catch(() => {});
}
