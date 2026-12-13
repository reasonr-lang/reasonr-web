// Without vitest's globals, Testing Library does not unmount by itself: a
// tree left mounted may run React's pending work after jsdom is gone
// ("window is not defined" once the file ends).
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

// jsdom: what it lacks and Ant Design needs (a test in Node, the core's,
// has no window).
if (typeof window !== "undefined") {
  // jsdom: what it lacks and Ant Design needs.
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false, media: query, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    }),
  });
  class RO {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (window as unknown as { ResizeObserver: typeof RO }).ResizeObserver = RO;

  // jsdom cannot do getComputedStyle with a pseudo-element: Ant Design
  // measures the scrollbar with it.
  const computed = window.getComputedStyle.bind(window);
  window.getComputedStyle = (elt: Element) => computed(elt);
}
