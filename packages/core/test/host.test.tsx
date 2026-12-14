// @vitest-environment node
// The core knows no platform: in Node, with no DOM, a screen renders through
// a host of its own — here one whose labels are a phone's testID, as the
// mobile runtime's are — and its labels and boxes are the host's.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type ReactNode } from "react";
import { Api, ScreenView, type Attrs, type Host, type ScreenEnv } from "@tycheg/reasonr-core";
import manifest from "../../runtime/test/fixtures/admin.manifest.json";
import ordersView from "../../runtime/test/fixtures/admin.orders.json";

const phone: Host = {
  label: (rr): Attrs => ({ testID: rr, accessibilityLabel: rr }),
  inputLabel: (rr): Attrs => ({ testID: rr }),
  Box: ({ attrs, children }: { attrs?: Attrs; children?: ReactNode }) => createElement("phone-box", { "data-testid": attrs?.testID }, children),
  Link: ({ attrs, children }: { href: string; attrs: Attrs; go(): void; children?: ReactNode }) => createElement("phone-link", { "data-testid": attrs.testID }, children),
  Auto: (props: Record<string, unknown>) => createElement("phone-auto", { "data-testid": (props.rr as { root?: Attrs } | undefined)?.root?.testID ?? "" }),
};

describe("the core without a platform", () => {
  it("renders a screen through the host it is given", () => {
    expect(typeof (globalThis as { document?: unknown }).document).toBe("undefined");
    const view = ordersView as unknown as ScreenEnv["view"];
    const env: ScreenEnv = {
      api: new Api("http://engine.test", null),
      manifest: manifest as unknown as ScreenEnv["manifest"],
      view,
      params: {},
      states: {},
      registry: {},
      navigate: () => {},
      back: () => {},
      reload: () => {},
      say: () => {},
      href: () => "",
      host: phone,
    };
    const html = renderToStaticMarkup(createElement(ScreenView, { env }));
    expect(html).toContain(`<phone-box data-testid="screen:${manifest.app}.${view.screen}">`);
    expect(html).toContain("phone-auto");
    expect(html).not.toContain("data-rr");
  });
});

describe("the core on a phone", () => {
  it("detects the language without navigator.language and makes identifiers without Web Crypto", async () => {
    const { detectLang, randomUUID } = await import("@tycheg/reasonr-core");
    const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const crypto = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
    Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
    try {
      expect(["en", "de"]).toContain(detectLang());
      expect(randomUUID()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally {
      if (nav) Object.defineProperty(globalThis, "navigator", nav);
      if (crypto) Object.defineProperty(globalThis, "crypto", crypto);
    }
  });
});
