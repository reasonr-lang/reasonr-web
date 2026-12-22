// Helpers for the tests of primitive implementations (reasonr-ui test): the
// props the runtime would pass — labels for UI tests, elements of children
// and parts — and a screen for implementations that use useScreen (the
// screens of the app, navigation, the captions of values). An
// implementation is tested on its own, with its generated props, before a
// product engineer puts it in a layout.
import { createElement } from "react";
import { render } from "@testing-library/react";
import { vi } from "vitest";
import { ScreenContext } from "@reasonr/runtime";

/** Labels for UI tests whose values say what they mark: submit, input:<field>, item:<key>. */
export function testRR(root = "root") {
  return {
    root: { "data-rr": root },
    submit: { "data-rr": "submit" },
    open: { "data-rr": "open" },
    more: { "data-rr": "more" },
    input: (field) => ({ "data-rr": `input:${field}`, id: `input-${field}` }),
    result: (value) => ({ "data-rr": `result:${String(value)}` }),
    item: (row) => ({ "data-rr": `item:${typeof row === "object" && row !== null ? JSON.stringify(row) : String(row)}` }),
  };
}

/**
 * The props of a command primitive (binds(command)): submit answers ok
 * (a mock), no errors, the form's values; setValue and onDone are mocks.
 */
export function testCommand(values = {}) {
  return {
    submit: vi.fn(() => Promise.resolve(true)),
    busy: false,
    errors: [],
    errorNames: [],
    values,
    setValue: vi.fn(),
    children: [],
    onDone: vi.fn(),
    rr: testRR(),
  };
}

/** Elements of children or a part: a caption and a node each. */
export function testItems(entries) {
  return Object.entries(entries).map(([label, node], i) => ({ key: String(i), label, node, field: label }));
}

/**
 * A screen environment: app Test, its screens (name → title), the captions
 * of enumeration values by type; navigation and reloads are recorded in
 * navigated and reloads.
 */
export function testScreen({ screens = {}, types = {}, me, api } = {}) {
  const env = {
    navigated: [],
    reloads: 0,
    said: [],
    api: api ?? new Proxy({}, { get: (_, name) => () => Promise.reject(new Error(`testScreen: no api.${String(name)}`)) }),
    manifest: { version: 1, app: "Test", lang: "en", title: "Test", platforms: ["web"], screens, types, me },
    view: { version: 1, app: "Test", screen: "Test", lang: "en", platform: "web", title: "Test", nodes: [], types },
    params: {},
    states: {},
    me,
    registry: {},
    navigate(screen, params) {
      env.navigated.push({ screen, params });
    },
    back() {
      env.navigated.push({ back: true });
    },
    reload() {
      env.reloads++;
    },
    say(m) {
      env.said.push(m);
    },
    href(screen, params) {
      const q = new URLSearchParams(Object.entries(params ?? {}).map(([k, v]) => [k, String(v)])).toString();
      return `/ui/Test/${screen}${q ? "?" + q : ""}`;
    },
  };
  return env;
}

/** Renders an element on a test screen (testScreen); the result has env. */
export function renderOnScreen(ui, env = testScreen()) {
  const r = render(createElement(ScreenContext.Provider, { value: env }, ui));
  return { ...r, env };
}
