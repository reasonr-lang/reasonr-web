// DevicePushToken (compiler plan 0053, U4): the browser's Web Push subscription
// with the manifest's key; in test mode without one, the device's token.
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScreenContext, type ScreenEnv } from "@tycheg/reasonr-runtime";
import { primitives } from "@tycheg/reasonr-std-ui";

const P = primitives.DevicePushToken as (p: Record<string, unknown>) => React.ReactElement;
const rr = { root: {} } as never;
const envWith = (manifest: Record<string, unknown>) =>
  ({ api: { base: "" }, manifest: { lang: "en", ...manifest }, view: { screen: "S", lang: "en" }, registry: primitives, params: {}, states: {} }) as unknown as ScreenEnv;

describe("DevicePushToken", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  it("subscribes the browser with the engine's key", async () => {
    const subscribe = vi.fn(async () => ({ endpoint: "https://push.example/abc", keys: { p256dh: "k", auth: "a" } }));
    vi.stubGlobal("PushManager", class {});
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => null, subscribe } }) } });
    const onChange = vi.fn();
    render(<ScreenContext.Provider value={envWith({ pushKey: "BPy1aGVsbG8" })}><P onChange={onChange} rr={rr} /></ScreenContext.Provider>);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(JSON.parse(onChange.mock.calls[0][0] as string).endpoint).toBe("https://push.example/abc");
    const opts = (subscribe.mock.calls[0] as unknown as [{ userVisibleOnly: boolean; applicationServerKey: Uint8Array }])[0];
    expect(opts.userVisibleOnly).toBe(true);
    expect(opts.applicationServerKey[0]).toBe(0x04);
  });

  it("is the device's token in test mode without Web Push", async () => {
    const onChange = vi.fn();
    render(<ScreenContext.Provider value={envWith({ test: true })}><P onChange={onChange} rr={rr} /></ScreenContext.Provider>);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls[0][0]).toMatch(/^device-[0-9a-f]{24}$/);
  });

  it("says why there is none", async () => {
    const onChange = vi.fn();
    render(<ScreenContext.Provider value={envWith({})}><P onChange={onChange} rr={rr} /></ScreenContext.Provider>);
    await waitFor(() => expect(screen.getByText(/gives no notifications/)).toBeTruthy());
    expect(onChange).not.toHaveBeenCalled();
  });
});
