// The shell keeps the screen mounted: a new render or a turned phone does not
// reload it (the screen's filters, sorting and open dialogs live in it).
import { act, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Shell } from "@reasonr/std-ui";

let wide = true;
const listeners = new Set<() => void>();
globalThis.matchMedia = ((query: string) => ({
  get matches() {
    return /min-width/.test(query) ? wide : false;
  },
  media: query,
  addEventListener: (_: string, on: () => void) => listeners.add(on),
  removeEventListener: (_: string, on: () => void) => listeners.delete(on),
})) as unknown as typeof matchMedia;

let mounts = 0;
function Screen() {
  useEffect(() => {
    mounts++;
  }, []);
  return <p data-rr="screen">screen</p>;
}

function shell(messages: string) {
  return <Shell title="Office" user="admin" menu={<nav />} messages={<span>{messages}</span>} content={<Screen />} onLogout={() => {}} />;
}

afterEach(() => {
  mounts = 0;
  wide = true;
});

describe("shell", () => {
  it("keeps the screen across renders", () => {
    const { rerender } = render(shell("a"));
    rerender(shell("b"));
    rerender(shell("c"));
    expect(mounts).toBe(1);
  });

  it("keeps the screen when the window turns narrow", () => {
    const { container } = render(shell("a"));
    expect(container.querySelector('[data-rr="tabbar"]')).toBeNull();
    act(() => {
      wide = false;
      for (const on of listeners) on();
    });
    expect(container.querySelector('[data-rr="tabbar"]')).not.toBeNull();
    expect(mounts).toBe(1);
  });
});
