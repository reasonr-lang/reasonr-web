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

/** A row's id as the runtime labels it: its first field named id or ending in Id. */
function rowKey(row) {
  if (row && typeof row === "object") {
    for (const [k, v] of Object.entries(row)) if (k === "id" || k.endsWith("Id")) return v !== null && typeof v === "object" ? JSON.stringify(v) : String(v);
    return "";
  }
  return String(row);
}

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
    // A holder of elements (compiler plan 0067): the labels they show.
    holds: (items) => {
      const labels = items.flatMap((it) => it.labels ?? []);
      return labels.length ? { "data-rr-holds": labels.join(" ") } : {};
    },
    // The control that chooses the order by a field (a column header): the order it shows.
    sort: (field, shown) => ({ "data-rr": `sort:${field}`, "data-rr-value": JSON.stringify(shown ?? null) }),
    // The control that calls a command parameter: call:<param>[:<row's id>], the values it passes.
    calls: (param, row, values) => ({
      "data-rr": `call:${param}${row === undefined ? "" : ":" + rowKey(row)}`,
      ...(values && Object.keys(values).length ? { "data-rr-values": JSON.stringify(values) } : {}),
    }),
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

/** The labels of the places a UI test presses or reads (compiler plan 0067). */
const reached = /^(place|open|submit|input|link|call|item|more)(:|$)/;

/** hidden reports whether an element or one it stands in is not shown: display none, visibility hidden, the hidden attribute. */
function hidden(el) {
  for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
    if (e.hidden) return true;
    const s = getComputedStyle(e);
    if (s.display === "none" || s.visibility === "hidden") return true;
  }
  return false;
}

/**
 * expectReachable checks that a UI test reaches every place a primitive
 * renders (compiler plan 0067): each labelled element is shown, or a shown
 * control holds its label (rr.holds) — a control shown on hover is hidden
 * by its opacity, never by display or visibility; and no submit is
 * disabled while the primitive is not busy (the server checks the values
 * and says why). It throws with what it found.
 */
export function expectReachable(container) {
  const problems = [];
  const holders = [...container.ownerDocument.querySelectorAll("[data-rr-holds]")].filter((h) => !hidden(h));
  const held = new Set(holders.flatMap((h) => h.getAttribute("data-rr-holds").split(" ")));
  for (const el of container.querySelectorAll("[data-rr]")) {
    const label = el.getAttribute("data-rr");
    if (!reached.test(label)) continue;
    if (hidden(el) && !held.has(label)) problems.push(`${label} is hidden and no shown control holds it (rr.holds)`);
    if (/^submit(:|$)/.test(label) && (el.disabled || el.getAttribute("aria-disabled") === "true") && !el.closest('[aria-busy="true"]')) {
      problems.push(`${label} is disabled while the primitive is not busy: submit, and the server says why`);
    }
  }
  if (problems.length) throw new Error("not reachable by a UI test:\n  " + problems.join("\n  "));
}
