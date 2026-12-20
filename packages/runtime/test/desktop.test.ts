// The desktop shell (compiler plan 0053, U5): a notification while the
// window is away is the system's, counted on the badge until it is back.
import { afterEach, describe, expect, it, vi } from "vitest";
import { desktopNotify } from "../src/desktop";

describe("desktopNotify", () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "reasonrDesktop");
    vi.restoreAllMocks();
  });

  it("is nothing in a browser or with the window in front", () => {
    desktopNotify("Office", "A ride is waiting", "/ui/Office/");
    const notify = vi.fn(async () => {});
    (globalThis as Record<string, unknown>).reasonrDesktop = { notify, badge: vi.fn(async () => {}) };
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    desktopNotify("Office", "A ride is waiting", "/ui/Office/");
    expect(notify).not.toHaveBeenCalled();
  });

  it("notifies and counts while the window is away, clears the count on its return", () => {
    const notify = vi.fn(async () => {});
    const badge = vi.fn(async () => {});
    (globalThis as Record<string, unknown>).reasonrDesktop = { notify, badge };
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    desktopNotify("Office", "A ride is waiting", "/ui/Office/Dispatch.Jobs");
    desktopNotify("Office", "Another", "/ui/Office/Dispatch.Jobs");
    expect(notify).toHaveBeenCalledWith({ title: "Office", body: "A ride is waiting", link: "/ui/Office/Dispatch.Jobs" });
    expect(badge).toHaveBeenLastCalledWith(2);
    focus.mockReturnValue(true);
    window.dispatchEvent(new Event("focus"));
    expect(badge).toHaveBeenLastCalledWith(0);
  });
});
