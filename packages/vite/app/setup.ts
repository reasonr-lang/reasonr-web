// Implementation tests (reasonr-ui test) run in jsdom: matchMedia and
// ResizeObserver are missing there, and design systems need them (Ant
// Design, lists that measure their text).
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  }),
});

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

// What a primitive renders, a UI test reaches (compiler plan 0067): after
// each test the page's labelled places are shown or held by a shown control
// (rr.holds), and no submit is disabled while the primitive is not busy.
import { afterEach } from "vitest";
import { expectReachable } from "../src/testing.js";

afterEach(() => {
  if (typeof document !== "undefined" && document.body?.childElementCount) expectReachable(document.body);
});
