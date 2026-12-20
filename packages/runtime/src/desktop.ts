// The desktop app's shell (compiler plan 0053, U5): when the web runtime
// runs in it, a notification that comes while the window is away is the
// system's too, and the count of those is the tray's and the dock's badge
// until the window is back.

/** ReasonrDesktop is what the desktop shell gives the page (window.reasonrDesktop). */
export interface ReasonrDesktop {
  notify(n: { title: string; body?: string; link?: string; actions?: { id: string; label: string }[] }): Promise<void>;
  badge(count: number): Promise<void>;
}

/** desktop is the shell the page runs in; undefined — a browser. */
export function desktop(): ReasonrDesktop | undefined {
  return (globalThis as { reasonrDesktop?: ReasonrDesktop }).reasonrDesktop;
}

let unread = 0;
let watching = false;

function away(): boolean {
  return typeof document !== "undefined" && (document.visibilityState !== "visible" || !document.hasFocus());
}

/**
 * desktopNotify shows a notification as the system's when the window is
 * away, and counts it on the badge; link is the place it opens.
 */
export function desktopNotify(title: string, body: string, link: string) {
  const d = desktop();
  if (!d || !away()) return;
  if (!watching && typeof window !== "undefined") {
    watching = true;
    const back = () => {
      if (unread > 0 && !away()) {
        unread = 0;
        void d.badge(0).catch(() => {});
      }
    };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
  }
  unread++;
  void d.notify({ title, body, link }).catch(() => {});
  void d.badge(unread).catch(() => {});
}
