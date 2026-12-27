// Running a screen description (RFC §22.4–22.10): binding the values of
// scopes, node data, command forms, parts, events and navigation, labels
// for UI tests. Primitive implementations get ready properties — there is
// no model in them. Nothing here knows the platform: the elements of its
// own (a labelled box, a link, the automatic UI) and the form of a label
// come from the host, the web's or the phone's (compiler plan 0044).
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { ApiError, type Api } from "./api";
import type { Arg, BusinessError, Expr, Manifest, Node, NodeState, Notification, Screen, ScreenData, TypeView, Value } from "./types";
import { formatMessage, formatValue, humanize, useLang, useT } from "./i18n";
import { randomUUID } from "./uuid";
import { receipt } from "./receipts";

/** An element of a part or of a primitive's children: a caption and a node. */
export interface Item {
  key: string;
  label?: string;
  node: ReactNode;
  /** The screen of a navigation item: a child of Menu or Tabs. */
  screen?: string;
  /** The field or parameter the element shows or enters. */
  field?: string;
  /** The element id of an input, for its label (htmlFor). */
  inputId?: string;
  /**
   * A child primitive with screens of its own (a MenuGroup in a Menu): its
   * name, its items and its literal parameters.
   */
  primitive?: string;
  items?: Item[];
  params?: Record<string, Value>;
  /**
   * The test labels of what the element shows (compiler plan 0067): a
   * catalog that hides it behind a control (a "⋯" menu) passes the
   * elements to rr.holds, and a UI test presses the control to reach them.
   */
  labels?: string[];
}

/** An element of a row part: a caption and the row rendering. */
export interface RowItem<Row> {
  key: string;
  label?: string;
  /** The row field the element shows: a column's. */
  field?: string;
  render(row: Row, index: number): ReactNode;
  /** The test labels of what the element shows in a row (rr.holds). */
  labels?: string[];
}

/** A member of a section as its frame shows it (compiler plan 0066). */
export interface SectionMember {
  screen: string;
  title: string;
  icon?: string;
  href: string;
  go(): void;
  /** The member open now. */
  current: boolean;
  /** The test label of the member's link: put it on the tab. */
  rr: Attrs;
}

/** A section's frame: its title (the record's fields filled in) and the members the user sees. */
export interface SectionFrame {
  name: string;
  title: string;
  icon?: string;
  members: SectionMember[];
}

/** Pages by number (Table pages): the page shown, going to another. */
export interface Paging {
  number: number;
  goTo(number: number): void;
}

/**
 * The query's order among its @sorts (plan 0026): the names of the orders,
 * the chosen one (undefined — the first) and choosing one.
 */
export interface Sorting {
  /** The query parameter that chooses the order. */
  param: string;
  orders: string[];
  current?: string;
  set(order: string | undefined): void;
}

/** Why a query gave no data: a business error by its name, with its text. */
export interface QueryError extends BusinessError {
  text: string;
}

/**
 * The query's filter by an enumeration (plan 0026): totals shown as tabs
 * filter by the input argument of that type, if the query has one.
 */
export interface EnumFilter {
  has(type: string): boolean;
  get(type: string): Value | undefined;
  set(type: string, value: Value | undefined): boolean;
}

/** The attributes of an element label (data-rr). */
export type Attrs = Record<string, string>;

/** Labels for UI tests (RFC §22.10): an implementation puts them on elements. */
export interface RR {
  root: Attrs;
  submit: Attrs;
  /** The button that opens a dialog with a form (Edit, Confirm). */
  open: Attrs;
  /** The next page (Table, List). */
  more: Attrs;
  input(field: string): Attrs;
  result(value: Value): Attrs;
  item(row: Value): Attrs;
  /**
   * The attributes of a control that hides elements and shows them when
   * pressed (compiler plan 0067): a "⋯" menu's button, a collapsed group's
   * header, a wizard's Next. A UI test presses it to reach a label it holds.
   */
  holds(items: ReadonlyArray<{ labels?: string[] }>): Attrs;
  /**
   * The attributes of the control that calls a command parameter of the
   * primitive (compiler plan 0067) for a row of its data with the values
   * it passes: a thumb, a card's "Move to" item.
   */
  calls(param: string, row?: Value, values?: Record<string, Value>): Attrs;
  /**
   * The attributes of a control choosing the query's order by a field (a
   * table's column header): its value is the order it shows now, null — none
   * of the field's. A UI test presses it until the order is the step's.
   * Optional: an older implementation of the labels has none.
   */
  sort?(field: string, shown?: string): Attrs;
}

/** Primitive implementations by name. */
export type Registry = Record<string, ComponentType<any>>;

/**
 * The platform's side of a screen: the web runtime's and the mobile
 * runtime's. A label is data-rr on the web, testID and the accessibility
 * id on a phone; the test runner's hooks live on globalThis.__reasonr on
 * both.
 */
export interface Host {
  /** The attributes of a label rr, with the value a check reads. */
  label(rr: string, value?: Value): Attrs;
  /** The attributes of an input's label: on the web also its element id. */
  inputLabel(rr: string): Attrs;
  /** A box that carries a label: a query's result, a screen. */
  Box: ComponentType<{ attrs?: Attrs; children?: ReactNode }>;
  /** A navigation item: a link to a screen with its caption. */
  Link: ComponentType<{ href: string; attrs: Attrs; go(): void; children?: ReactNode }>;
  /** The automatic UI: a primitive without an implementation (RFC §22.1). */
  Auto: ComponentType<Record<string, any>>;
  /** The attributes of a control holding labels (rr.holds); data-rr-holds by default. */
  holds?(labels: string[]): Attrs;
  /** The attributes of a control calling a primitive's command (rr.calls); data-rr and data-rr-values by default. */
  calls?(label: string, values?: Record<string, Value>): Attrs;
  /** save gives the user a downloaded file (a report's export, plan 0047): the browser's download, the phone's share sheet. */
  save?(file: Blob, name: string): Promise<void>;
  /**
   * Hint holds a node with a @hint (compiler plan 0059): the phone's marks
   * it in the help mode; none — the node's root carries the hint alone
   * (data-rr-hint), which the web's help mode finds.
   */
  Hint?: ComponentType<{ hint: string; children?: ReactNode }>;
  /**
   * ReadOnly holds a read-only input (an extension's readonly, compiler
   * plan 0068): the web's disables the controls inside, the phone's takes
   * no touches; none — the input only ignores its changes.
   */
  ReadOnly?: ComponentType<{ children?: ReactNode }>;
}

let defaultHost: Host | undefined;

/** setHost sets the host of the screens whose environment names none. */
export function setHost(h: Host) {
  defaultHost = h;
}

function hostOf(env: ScreenEnv): Host {
  const h = env.host ?? defaultHost;
  if (!h) throw new Error("no host: a runtime sets one (setHost)");
  return h;
}

/** A screen message: an error or a notification. */
export interface Msg {
  kind: "error" | "notification";
  name: string;
  text: string;
}

/** The screen environment. */
export interface ScreenEnv {
  api: Api;
  manifest: Manifest;
  view: Screen;
  params: Record<string, Value>;
  states: Record<string, NodeState>;
  me?: string;
  registry: Registry;
  navigate(screen: string, params: Record<string, Value>): void;
  back(): void;
  reload(after?: string): void;
  /** The unit of work position the screen's data was read at: list and search rereads see at least it. */
  after?(): string | undefined;
  say(m: Msg): void;
  href(screen: string, params: Record<string, Value>): string;
  /** The platform's side; the runtime's default when absent. */
  host?: Host;
}

const EnvContext = createContext<ScreenEnv | null>(null);

/** The screen environment for pages outside an app: the reasonr-ui dev primitives page. */
export const ScreenContext = EnvContext;

/** The screen environment for implementations: the types and captions of values. */
export function useScreen(): ScreenEnv {
  const env = useContext(EnvContext);
  if (!env) throw new Error("useScreen outside a ReasonR screen");
  return env;
}

/** The caption of an enumeration value, or the value itself. */
export function useLabel(): (type: string | undefined, value: Value) => string {
  const env = useContext(EnvContext);
  const { lang } = useLang();
  return (type, value) => {
    const t: TypeView | undefined = type ? env?.view.types?.[baseType(type)] : undefined;
    if (typeof value === "string" && t?.labels?.[value]) return t.labels[value];
    return formatValue(type, value, lang);
  };
}

function baseType(t: string) {
  return t.replace(/\?$/, "");
}

// ---------------------------------------------------------------------------
// Scopes

/** A command form or query filters: input values by path. */
export interface Form {
  place: string;
  /** The command a form calls, Type.Method: a file input uploads for its parameter (plan 0049). */
  method?: string;
  values: Record<string, Value>;
  set(path: string[], v: Value): void;
  error(path: string[]): string | undefined;
}

interface Scope {
  value?: Value; // an object whose fields are lowercase strings
  data: Map<number, Value>;
  rows: Map<number, { value: Value; index: number }>;
  form?: Form;
  path: string[];
  event?: Record<string, Value>;
  provided?: Record<string, Value>;
  place?: string; // the place of the nearest bound node — for input labels
}

const rootScope = (): Scope => ({ data: new Map(), rows: new Map(), path: [] });

function get(v: Value, field: string | undefined): Value {
  if (!field || v === null || typeof v !== "object") return undefined;
  return (v as Record<string, Value>)[field];
}

function getPath(v: Value, path: string[]): Value {
  return path.reduce<Value>((acc, f) => get(acc, f), v);
}

function setPath(v: Record<string, Value>, path: string[], x: Value): Record<string, Value> {
  if (path.length === 0) return v;
  const [head, ...rest] = path;
  const inner = (v[head] && typeof v[head] === "object" ? v[head] : {}) as Record<string, Value>;
  return { ...v, [head]: rest.length ? setPath(inner, rest, x) : x };
}

/** An argument value from the scopes (RFC §22.4); undefined — there is none. */
function resolve(env: ScreenEnv, a: Arg, s: Scope): Value {
  switch (a.from) {
    case "param":
      return env.params[a.field ?? a.name];
    case "me":
      return env.me;
    case "new":
      return newID();
    case "data":
      return get(s.data.get(a.node ?? 0), a.field);
    case "row":
      return get(s.rows.get(a.node ?? 0)?.value, a.field);
    case "form":
      return s.form?.values[a.field ?? a.name];
    case "event":
      return s.event?.[a.field ?? a.name];
    case "provided":
      return s.provided?.[a.field ?? a.name];
    case "expr":
      return a.expr?.value;
    case "input":
      return a.value;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Labels

function attrs(env: ScreenEnv, rr: string, value?: Value): Attrs {
  return hostOf(env).label(rr, value);
}

/**
 * The row identifier for the item label: the first identifier field; a
 * composite one (a key of several fields) in its JSON, as the engine writes
 * it and UI tests name it.
 */
export function rowID(row: Value, view?: Screen, place?: string): string {
  if (row && typeof row === "object") {
    for (const [k, v] of Object.entries(row as Record<string, Value>)) {
      if (k.endsWith("Id") || k === "id") return v !== null && typeof v === "object" ? JSON.stringify(v) : String(v);
    }
  }
  void view;
  void place;
  return "";
}

/** inputId is the element id of an input by its test label: its form label points to it. */
export function inputId(label: string): string {
  return "rr-" + label.replace(/[^A-Za-z0-9_-]/g, "-");
}

function makeRR(env: ScreenEnv, n: Node, s: Scope): RR {
  const place = n.place ?? s.place ?? "";
  // A link to a screen (Link) carries link:<screen>: a UI test presses it on its way (plan 0067).
  const link = !n.place && n.to && n.kind === "primitive" && n.primitive !== "EmbedScreen" ? attrs(env, "link:" + n.to.screen) : {};
  return {
    // A node's @hint goes on its root for the help mode (compiler plan 0059).
    root: { ...link, ...(place && n.place ? attrs(env, "place:" + place) : {}), ...(n.hint ? { "data-rr-hint": n.hint } : {}) },
    submit: attrs(env, "submit:" + place),
    open: attrs(env, "open:" + place),
    more: attrs(env, "more:" + place),
    input: (field) => hostOf(env).inputLabel("input:" + place + "." + [...s.path, field].join(".")),
    result: (value) => attrs(env, "result:" + place, value),
    item: (row) => attrs(env, "item:" + place + ":" + rowID(row, env.view, place)),
    holds: (items) => holdsAttrs(env, items.flatMap((it) => it.labels ?? [])),
    calls: (param, row, values) => {
      const p = paramPlace(env, n, param);
      const label = "call:" + p + (row === undefined ? "" : ":" + rowID(row, env.view, p));
      const passed = values && Object.keys(values).length > 0 ? values : undefined;
      const own = hostOf(env).calls?.(label, passed);
      if (own) return own;
      const a = attrs(env, label);
      if (passed) a["data-rr-values"] = JSON.stringify(passed);
      return a;
    },
    sort: (field, shown) => attrs(env, "sort:" + place + "." + field, shown ?? null),
  };
}

/** holdsAttrs are a holder's attributes: the host's, else data-rr-holds. */
function holdsAttrs(env: ScreenEnv, labels: string[]): Attrs {
  const uniq = [...new Set(labels)];
  if (uniq.length === 0) return {};
  return hostOf(env).holds?.(uniq) ?? { "data-rr-holds": uniq.join(" ") };
}

/**
 * rowFields are the row fields an expression reads (a target computed from
 * a row: [Profile.Id(Key(kind: kind))]): the server computes it with them.
 */
export function rowFields(e: Expr | undefined, s: Pick<Scope, "rows">): Record<string, Value> | undefined {
  const out: Record<string, Value> = {};
  const walk = (x: Expr | undefined) => {
    for (const a of x?.args ?? []) {
      if (a.from === "row" && a.field) out[a.field] = get(s.rows.get(a.node ?? 0)?.value, a.field);
      if (a.from === "expr") walk(a.expr);
    }
  };
  walk(e);
  return Object.keys(out).length ? out : undefined;
}

/** paramPlace is the place of a node's command parameter: Node.param (compiler plan 0067). */
function paramPlace(env: ScreenEnv, n: Node, param: string): string {
  const screen = env.view.screen || undefined;
  const p = (env.manifest.places ?? []).find((x) => x.param === param && x.node === n.id && (x.screen || undefined) === screen);
  return p?.name ?? (n.place ?? "") + "." + param;
}

/**
 * labelsOf are the test labels a node and the nodes inside it show: its
 * place's, its inputs', its links', its primitive's calls (compiler plan
 * 0067). A holder of the node holds them.
 */
function labelsOf(env: ScreenEnv, n: Node, place = ""): string[] {
  const out: string[] = [];
  const p = n.place ?? place;
  if (n.place) out.push("place:" + n.place, "open:" + n.place, "submit:" + n.place);
  if (n.kind === "field" && n.input && p) out.push("input:" + p + "." + (n.field ?? ""));
  if (n.to && n.kind !== "on" && n.primitive !== "EmbedScreen") out.push("link:" + n.to.screen);
  for (const m of n.section?.members ?? []) out.push("link:" + m.screen);
  for (const pv of n.params ?? []) if (pv.command) out.push("call:" + paramPlace(env, n, pv.name));
  for (const c of n.children ?? []) out.push(...labelsOf(env, c, p));
  return out;
}

/** labelOf is the rr label of a label's attributes, whatever the host. */
function labelOf(a: Attrs): string {
  return a["data-rr"] ?? a.testID ?? "";
}

// ---------------------------------------------------------------------------
// Layout rows

/** A node is visible: not hidden by the server or by a condition in its row. */
function visible(env: ScreenEnv, n: Node, s: Scope): boolean {
  if (env.states[String(n.id)]?.hidden) return false;
  for (const [node, r] of s.rows) {
    const vis = env.states[String(node)]?.rows?.[String(n.id)];
    if (vis && vis[r.index] === false) return false;
  }
  return true;
}

export function renderNodes(env: ScreenEnv, nodes: Node[] | undefined, s: Scope): ReactNode[] {
  return (nodes ?? []).filter((n) => n.kind !== "on" && n.kind !== "part").map((n) => renderNode(env, n, s));
}

export function renderNode(env: ScreenEnv, n: Node, s: Scope): ReactNode {
  if (!visible(env, n, s)) return null;
  const Hint = n.hint ? hostOf(env).Hint : undefined;
  if (Hint) return <Hint key={n.id} hint={n.hint!}>{nodeOf(env, n, s)}</Hint>;
  return nodeOf(env, n, s);
}

function nodeOf(env: ScreenEnv, n: Node, s: Scope): ReactNode {
  switch (n.kind) {
    case "screen":
      return <EmbeddedScreen key={n.id} env={env} n={n} s={s} />;
    case "field":
      return n.input ? <InputNode key={n.id} env={env} n={n} s={s} /> : <FieldNode key={n.id} env={env} n={n} s={s} />;
    case "primitive":
      if (n.primitive === "EmbedScreen" && n.to) return <EmbedNode key={n.id} env={env} n={n} s={s} />;
      if (n.bind && !n.bind.command) return <QueryNode key={n.id} env={env} n={n} s={s} />;
      if (n.bind?.command) return <CommandNode key={n.id} env={env} n={n} s={s} />;
      return <Primitive key={n.id} env={env} n={n} s={s} extra={{}} />;
  }
  return null;
}

/** A primitive implementation: the module's own, the catalog's or the automatic UI. */
function impl(env: ScreenEnv, name?: string): ComponentType<any> {
  return (name && env.registry[name]) || hostOf(env).Auto;
}

/** The properties of a primitive's parts, children, parameters and events. */
/** propName is a parameter's prop: React keeps key and ref, so they pass as keyOf and refOf. */
export function propName(param: string): string {
  return param === "key" || param === "ref" ? param + "Of" : param;
}

function structure(env: ScreenEnv, n: Node, s: Scope, t: (key: string) => string = (k) => k): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  const kids: Node[] = [];
  for (const c of n.children ?? []) {
    if (c.kind === "part") props[lowerCamel(c.part ?? "")] = items(env, c, c.children, s, c.rows ? n.id : 0);
    else if (c.kind !== "on") kids.push(c);
  }
  props.children = items(env, n, kids, s, n.rows ? n.id : 0);
  for (const pv of n.params ?? []) {
    const name = propName(pv.name);
    if (pv.value) props[name] = pv.value.value;
    // A field's accessor carries its path: a chart names its series by it.
    else if (pv.field) props[name] = Object.assign((row: Value) => get(row, pv.field), { field: pv.field });
    else if (pv.screen) props[name] = () => env.navigate(pv.screen!, {});
    else if (pv.stream) {
      // An external system's stream (plan 0065): the key from the scopes,
      // the text to the primitive until it stops the subscription.
      const b = pv.stream;
      props[name] = (onText: (text: string) => void): (() => void) => {
        const a = b.args?.[0];
        const key = a ? resolve(env, a, s) : undefined;
        if (key === undefined || key === null) return () => {};
        return env.api.streamText(env.manifest.app, b.type, b.method, key, onText);
      };
    }
    else if (pv.query) {
      props[name] = async (...values: Value[]) => {
        const q = pv.query!;
        const provided: Record<string, Value> = {};
        (q.args ?? []).forEach((a, i) => {
          if (a.from === "provided") provided[a.field ?? a.name] = values[i];
        });
        const first = values[0];
        const args: Record<string, Value> = {};
        for (const a of q.args ?? []) {
          const v = a.from === "provided" ? (provided[a.field ?? a.name] ?? first) : resolve(env, a, { ...s, provided });
          if (v !== undefined) args[a.name] = v;
        }
        const r = await env.api.query(env.manifest.app, placeScreen(env), n.id, args, { param: pv.name, after: env.after?.() });
        return r.data;
      };
    } else if (pv.command) {
      // A command the primitive calls (a board moving a card): for a row of
      // the node's list or page, the row first, then the values it passes.
      const rowed = /^(list|page)</.test(n.bind?.result ?? "");
      props[name] = async (...values: Value[]): Promise<boolean> => {
        const b = pv.command!;
        const passed = rowed ? values.slice(1) : values;
        const provided: Record<string, Value> = {};
        (pv.provided ?? []).forEach((p, i) => (provided[p] = passed[i]));
        const rs: Scope = rowed
          ? { ...s, provided, value: values[0], rows: new Map(s.rows).set(n.id, { value: values[0], index: -1 }) }
          : { ...s, provided };
        const target = b.target ? resolve(env, b.target, rs) : testTarget();
        const args: Record<string, Value> = {};
        for (const a of b.args ?? []) {
          const v = resolve(env, a, rs);
          if (v !== undefined) args[a.name] = v;
        }
        const r = await env.api.command(env.manifest.app, placeScreen(env), n.id, target, args, { param: pv.name });
        if (r.status !== "accepted") {
          for (const e of r.errors ?? []) env.say({ kind: "error", name: e.name, text: message(env, e, t) });
          return false;
        }
        for (const nt of r.notifications ?? []) env.say({ kind: "notification", name: nt.name, text: message(env, nt, t) });
        env.reload(r.position);
        return true;
      };
    }
  }
  for (const c of n.children ?? []) {
    if (c.kind === "on" && c.event) {
      props["on" + upperFirst(c.event)] = (...data: Value[]) => fire(env, c, s, eventData(data));
    }
  }
  return props;
}

/** The screen of a node's place: the app's root layout (beside the menu) is _app. */
function placeScreen(env: ScreenEnv): string {
  return env.view.screen || "_app";
}

function eventData(data: Value[]): Record<string, Value> {
  const out: Record<string, Value> = {};
  for (const d of data) if (d && typeof d === "object") Object.assign(out, d as object);
  return out;
}

/** Navigation on an event: a screen with parameters from the event data and the scopes. */
function fire(env: ScreenEnv, on: Node, s: Scope, event: Record<string, Value>) {
  if (on.back || !on.to) {
    env.back();
    return;
  }
  const es: Scope = { ...s, event };
  const params: Record<string, Value> = {};
  for (const a of on.to.args ?? []) params[a.name] = resolve(env, a, es);
  env.navigate(on.to.screen, params);
}

function items(env: ScreenEnv, owner: Node, nodes: Node[] | undefined, s: Scope, rowNode: number): Item[] | RowItem<Value>[] {
  void owner;
  const list = (nodes ?? []).filter((c) => c.kind !== "on" && c.kind !== "part");
  if (rowNode) {
    return list.map((c) => ({
      key: String(c.id),
      label: c.label,
      field: c.field,
      labels: labelsOf(env, c, s.place),
      render: (row: Value, index: number) => {
        const rs: Scope = { ...s, value: row, rows: new Map(s.rows).set(rowNode, { value: row, index }) };
        return renderNode(env, c, rs);
      },
    }));
  }
  return list.filter((c) => visible(env, c, s)).map((c) => {
    const it: Item = {
      key: String(c.id), label: c.label, node: renderNode(env, c, s), screen: c.to?.screen, field: c.field,
      inputId: c.kind === "field" && c.input ? makeRR(env, c, s).input(c.field ?? "").id : undefined,
      labels: labelsOf(env, c, s.place),
    };
    if (c.kind === "primitive" && c.primitive && c.children?.some((x) => x.to)) {
      it.primitive = c.primitive;
      it.items = items(env, c, c.children, s, 0) as Item[];
      it.params = Object.fromEntries((c.params ?? []).filter((p) => p.value?.value !== undefined).map((p) => [p.name, p.value!.value!]));
    }
    return it;
  });
}

function Primitive({ env, n, s, extra }: { env: ScreenEnv; n: Node; s: Scope; extra: Record<string, unknown> }) {
  const Impl = impl(env, n.primitive);
  const t = useT();
  const props: Record<string, unknown> = { ...structure(env, n, s, t), caption: n.label, rr: makeRR(env, n, s), node: n, ...extra };
  if (n.frame && n.section) props.section = sectionFrame(env, n, s, extra.data);
  if (n.to) {
    const params: Record<string, Value> = {};
    for (const a of n.to.args ?? []) params[a.name] = resolve(env, a, s);
    props.href = env.href(n.to.screen, params);
    props.go = () => env.navigate(n.to!.screen, params);
  }
  return <Impl {...props} />;
}

// ---------------------------------------------------------------------------
// Fields

function FieldNode({ env, n, s }: { env: ScreenEnv; n: Node; s: Scope }) {
  const value = get(s.value, n.field);
  const Impl = impl(env, n.primitive);
  const inner: Scope = { ...s, value };
  return <Impl {...structure(env, n, inner)} value={value} type={n.fieldType} caption={n.label} rr={makeRR(env, n, s)} node={n} />;
}

function InputNode({ env, n, s }: { env: ScreenEnv; n: Node; s: Scope }) {
  const path = [...s.path, n.field ?? ""];
  const form = s.form;
  const value = form ? getPath(form.values, path) : undefined;
  const Impl = impl(env, n.primitive);
  const inner: Scope = { ...s, path, value };
  const rr = makeRR(env, n, s);
  const label = labelOf(rr.input(n.field ?? ""));
  useEffect(() => testHook(label, (v) => form?.set(path, v)), [label, form]);
  const input = (
    <Impl
      {...structure(env, n, inner)}
      value={value}
      onChange={(v: Value) => {
        if (!n.readOnly) form?.set(path, v);
      }}
      readOnly={n.readOnly}
      error={form?.error(path)}
      uploadFor={form?.method && path.length === 1 ? `${form.method}.${path[0]}` : undefined}
      type={n.fieldType}
      caption={n.label}
      rr={{ ...rr, root: rr.input(n.field ?? "") }}
      node={n}
    />
  );
  // A read-only input keeps its value: the host's holder disables the
  // controls inside, a catalog's own reads readOnly.
  const ReadOnly = hostOf(env).ReadOnly;
  return n.readOnly && ReadOnly ? <ReadOnly>{input}</ReadOnly> : input;
}

/**
 * A new identifier (new). The UI test runner puts the step's identifiers
 * (orderId: o1) into the queue globalThis.__reasonr.ids, so that a place with
 * new matches the step argument (RFC §27.3, item 1).
 */
function newID(): string {
  const w = globalThis as unknown as { __reasonr?: { ids?: string[] } };
  return w.__reasonr?.ids?.shift() ?? randomUUID();
}

/**
 * The identifier a test chose for a create command: the engine issues one,
 * and in test mode it takes the target the request names. The UI test
 * runner puts it into globalThis.__reasonr.target before the submit.
 */
function testTarget(): string | undefined {
  const w = globalThis as unknown as { __reasonr?: { target?: string } };
  const t = w.__reasonr?.target;
  if (w.__reasonr) delete w.__reasonr.target;
  return t;
}

/**
 * An input by label for the UI test runner (--driver web): a value in
 * canonical JSON is written into the form as if the user had entered it.
 * Widgets can be complex (a select with search), while the runner needs to
 * check the place, the form and the submit.
 */
function testHook(label: string, set: (v: Value) => void): () => void {
  const w = globalThis as unknown as { __reasonr?: { inputs: Record<string, (v: Value) => void> } };
  w.__reasonr ??= { inputs: {} };
  w.__reasonr.inputs[label] = set;
  return () => {
    if (w.__reasonr?.inputs[label] === set) delete w.__reasonr.inputs[label];
  };
}

// ---------------------------------------------------------------------------
// Queries

function QueryNode({ env, n, s }: { env: ScreenEnv; n: Node; s: Scope }) {
  const st = env.states[String(n.id)];
  const [data, setData] = useState<Value>(st?.data);
  const [rows, setRows] = useState(st?.rows);
  const [errors, setErrors] = useState(st?.errors);
  const [loading, setLoading] = useState(false);
  const filters = useForm(n, s, true);
  const t = useT();
  const page = n.bind?.result?.startsWith("page<");
  // A stream (plan 0047) is not read with the screen: it is downloaded.
  const stream = n.bind?.result?.startsWith("stream<");
  // Pages by number (Table pages): the server's data is the first page.
  const pages = page && (n.params ?? []).find((p) => p.name === "pages")?.value?.value === true;
  const [number, setNumber] = useState(1);
  useEffect(() => {
    setData(st?.data);
    setRows(st?.rows);
    setErrors(st?.errors);
    setNumber(1);
  }, [st]);
  const args = (cursor: string | null, values = filters.values, num?: number): Record<string, Value> => {
    const out: Record<string, Value> = {};
    for (const a of n.bind?.args ?? []) {
      let v: Value;
      if (a.from === "primitive") {
        const size = (n.params ?? []).find((p) => p.name === "size")?.value?.value ?? 20;
        v = num ? { size, cursor, number: num } : { size, cursor };
      } else if (a.input) v = values[a.name] ?? a.value;
      else v = resolve(env, a, s);
      if (v !== undefined) out[a.name] = v;
    }
    return out;
  };
  // An argument the scope does not have yet, of a type that takes no none
  // (a card beside a list, no row opened): the node waits, as the server's
  // data left it.
  const waits = () => (n.bind?.args ?? []).some((a) => a.from !== "primitive" && !a.input && !a.type.endsWith("?") && resolve(env, a, s) === undefined);
  const refetch = async (cursor: string | null, append: boolean, values?: Record<string, Value>, num?: number) => {
    if (waits()) return;
    setLoading(true);
    try {
      const r = await env.api.query(env.manifest.app, env.view.screen, n.id, args(cursor, values, num), { after: env.after?.() });
      if (append && page && data && r.data) {
        const prev = data as { items: Value[] };
        const next = r.data as { items: Value[]; next: string | null };
        setData({ items: [...prev.items, ...next.items], next: next.next });
        setRows((old) => mergeRows(old, r.rows));
      } else {
        setData(r.data);
        setRows(r.rows);
      }
      setErrors(r.errors as BusinessError[] | undefined);
    } catch (e) {
      setErrors(rejection(e, env.view.screen));
    } finally {
      setLoading(false);
    }
  };
  // New filter values come as an argument: the form state updates only at
  // the next render.
  filters.onChange = (values) => {
    if (stream) return;
    setNumber(1);
    void refetch(null, false, values, pages ? 1 : undefined);
  };
  const paging: Paging | undefined = pages
    ? { number, goTo: (k) => { setNumber(k); void refetch(null, false, undefined, k); } }
    : undefined;
  // The input of the query's @sorts enumeration: a table's column headers.
  const sortArg = (n.bind?.args ?? []).find((a) => a.input && a.sort);
  const sorting: Sorting | undefined = sortArg
    ? {
        param: sortArg.name,
        orders: env.view.types?.[sortArg.type.replace(/\?$/, "")]?.values ?? [],
        current: (filters.values[sortArg.name] ?? sortArg.value) as string | undefined,
        set: (order) => filters.set([sortArg.name], order as Value),
      }
    : undefined;
  // The filter by an enumeration, for totals shown as tabs (plan 0026): the
  // input argument of that type.
  const inputOf = (type: string) => (n.bind?.args ?? []).find((a) => a.input && (a.type === type || a.type === type + "?"));
  const filter: EnumFilter = {
    has: (type: string) => !!inputOf(type),
    get: (type: string) => {
      const a = inputOf(type);
      return a ? (filters.values[a.name] ?? a.value) : undefined;
    },
    set: (type: string, v: Value | undefined) => {
      const a = inputOf(type);
      if (!a) return false;
      filters.set([a.name], v as Value);
      return true;
    },
  };
  const inner: Scope = { ...s, data: new Map(s.data).set(n.id, data), value: page ? undefined : data, place: n.place, form: filters, path: [] };
  const local: ScreenEnv = { ...env, states: { ...env.states, [String(n.id)]: { ...st, rows } } };
  const next = page ? (data as { next?: string | null } | undefined)?.next : null;
  const rr = makeRR(env, n, s);
  const host = hostOf(env);
  const Box = host.Box;
  const download = async (format: string) => {
    setLoading(true);
    try {
      const f = await env.api.export(env.manifest.app, env.view.screen, n.id, args(null), format, { after: env.after?.() });
      if (!host.save) throw new Error("no download on this platform");
      await host.save(f.blob, f.name);
      setErrors(undefined);
    } catch (e) {
      setErrors(rejection(e, env.view.screen));
    } finally {
      setLoading(false);
    }
  };
  return (
    <EnvContext.Provider value={local}>
      <Box attrs={rr.result(data)}>
        <Primitive
          env={local}
          n={n}
          s={inner}
          extra={{ data, loading, hasMore: !!next, loadMore: () => next && void refetch(next, true), filter, paging, sorting, download: stream ? download : undefined,
            errors: errors?.map((e): QueryError => ({ ...e, text: message(env, e, t) })) }}
        />
      </Box>
    </EnvContext.Provider>
  );
}

function mergeRows(a?: Record<string, boolean[]>, b?: Record<string, boolean[]>) {
  const out: Record<string, boolean[]> = { ...(a ?? {}) };
  for (const [k, v] of Object.entries(b ?? {})) out[k] = [...(out[k] ?? []), ...v];
  return out;
}

// ---------------------------------------------------------------------------
// Commands

interface FormState extends Form {
  onChange?: (values: Record<string, Value>) => void;
  errors: Record<string, string>;
  setErrors(e: Record<string, string>): void;
  reset(): void;
}

/** The input form of a node: the initial values come from the scopes (RFC §22.4, item 3). */
function useForm(n: Node, s: Scope, filters: boolean): FormState {
  const env = useContext(EnvContext);
  const initial = () => {
    const v: Record<string, Value> = {};
    const all = [...(n.bind?.args ?? []), ...(n.bind?.target ? [n.bind.target] : [])];
    for (const a of all) {
      if (!a.input) continue;
      const x = a.from === "input" ? a.value : env ? resolve(env, a, s) : undefined;
      if (x !== undefined) v[a.name] = x;
    }
    return v;
  };
  const [values, setValues] = useState<Record<string, Value>>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const ref = useRef<FormState>(null as unknown as FormState);
  const form: FormState = {
    place: n.place ?? "",
    method: n.bind?.command ? `${n.bind.type}.${n.bind.method}` : undefined,
    values,
    errors,
    setErrors,
    set(path, v) {
      setValues((old) => {
        const next = setPath(old, path, v);
        if (filters) queueMicrotask(() => ref.current.onChange?.(next));
        return next;
      });
    },
    error: (path) => errors[path.join(".")],
    reset: () => {
      setValues(initial());
      setErrors({});
    },
    onChange: ref.current?.onChange,
  };
  ref.current = form;
  return form;
}

// rejection is the errors of a refused request: those its body names, or
// one with the failure's text.
function rejection(e: unknown, screen: string): BusinessError[] {
  if (e instanceof ApiError) {
    try {
      const body = JSON.parse(e.body) as { errors?: BusinessError[] };
      if (body.errors?.length) return body.errors;
    } catch {
      // not a JSON body
    }
  }
  receipt("failed", screen); // the data did not arrive (compiler plan 0048, O4)
  return [{ name: "failed", args: { reason: String(e) } }];
}

// message is the text of an error or a notification: the model's texts, then
// the runtime's text of a built-in error, then the name in words (§22.11).
function message(env: ScreenEnv, e: BusinessError | Notification, t: (key: string) => string): string {
  const key = (e.type ? e.type + "." : "") + e.name;
  const model = env.view.messages?.[key]?.text ?? env.manifest.messages?.[key]?.text;
  const builtin = t("error." + e.name);
  const text = model ?? (builtin !== "error." + e.name ? builtin : humanize(e.name));
  const args: Record<string, Value> = { ...(e.args ?? {}) };
  // A built-in error's arguments are names: a rule (its text is why), a
  // machine, a state.
  if (model === undefined && args.rule !== undefined) args.why = t("rule." + String(args.rule));
  return formatMessage(text, env.view.lang ?? env.manifest.lang, args, (p, v) =>
    model === undefined && ["machine", "current", "from", "next"].includes(p) ? humanize(String(v)).toLowerCase() : String(v));
}

// inputNode is a form's input of a parameter, in a section of it too.
function inputNode(list: Node[] | undefined, field: string): Node | undefined {
  for (const c of list ?? []) {
    if (c.kind === "field" && c.field === field) return c;
    const inner = c.kind === "primitive" && !c.bind ? inputNode(c.children, field) : undefined;
    if (inner) return inner;
  }
  return undefined;
}

function CommandNode({ env, n, s }: { env: ScreenEnv; n: Node; s: Scope }) {
  const form = useForm(n, s, false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [errorNames, setErrorNames] = useState<string[]>([]);
  const t = useT();
  // An argument the engine refuses reads as its field and the rule: "Region
  // name: required".
  const text = (e: BusinessError) => {
    const path = e.args?.path;
    if (e.name !== "invalidArgument" || typeof path !== "string" || !path) return message(env, e, t);
    const head = path.split(/[.[]/)[0];
    const f = inputNode(n.children, head);
    return `${f?.label ?? humanize(head)}: ${t("rule." + String(e.args?.rule ?? ""))}`;
  };
  const submit = async (): Promise<boolean> => {
    const b = n.bind!;
    const value = (a: Arg) => (a.input ? (form.values[a.name] ?? (a.from === "input" ? a.value : resolve(env, a, s))) : resolve(env, a, s));
    const target = b.target ? value(b.target) : testTarget();
    const args: Record<string, Value> = {};
    for (const a of b.args ?? []) {
      const v = value(a);
      if (v !== undefined) args[a.name] = v;
    }
    setBusy(true);
    try {
      // A target the layout computes from the screen's parameters and me is the server's.
      const computed = b.target?.from === "expr" && !!b.target.expr?.func;
      let r: Awaited<ReturnType<typeof env.api.command>>;
      try {
        r = await env.api.command(env.manifest.app, placeScreen(env), n.id, target, args, computed ? { params: env.params, row: rowFields(b.target!.expr, s) } : {});
      } catch (e) {
        receipt("failed", env.view.screen); // the command did not arrive (compiler plan 0048, O4)
        throw e;
      }
      if (r.status === "failed") receipt("failed", env.view.screen);
      if (r.status !== "accepted") {
        const fieldErrs: Record<string, string> = {};
        for (const e of r.errors ?? []) {
          env.say({ kind: "error", name: e.name, text: text(e) });
          if (e.name === "invalidArgument" && typeof e.args?.path === "string") fieldErrs[e.args.path] = String(e.args.rule ?? "");
        }
        form.setErrors(fieldErrs);
        setErrors((r.errors ?? []).map(text));
        setErrorNames((r.errors ?? []).map((e) => e.name));
        return false;
      }
      for (const nt of r.notifications ?? []) env.say({ kind: "notification", name: nt.name, text: message(env, nt, t) });
      setErrors([]);
      setErrorNames([]);
      env.reload(r.position);
      const done = (n.children ?? []).find((c) => c.kind === "on" && c.event === "done");
      if (done) {
        const data: Record<string, Value> = { ...args };
        if (b.target) data[b.target.name] = target;
        fire(env, done, s, data);
      }
      form.reset();
      return true;
    } finally {
      setBusy(false);
    }
  };
  const inner: Scope = { ...s, form, path: [], place: n.place, value: form.values };
  // The form's values and setting one: a form laid out in steps (a ride
  // request on a map) shows what is chosen and fills a field from the map.
  const setValue = (field: string, v: Value) => form.set([field], v);
  return <Primitive env={env} n={n} s={inner} extra={{ submit, busy, errors, errorNames, values: form.values, setValue }} />;
}

// ---------------------------------------------------------------------------
// A nested screen

function EmbeddedScreen({ env, n, s }: { env: ScreenEnv; n: Node; s: Scope }) {
  const to = firstMember(env, n) ?? n.to;
  const params = useMemo(() => {
    const p: Record<string, Value> = {};
    for (const a of to?.args ?? []) p[a.name] = resolve(env, a, s);
    return p;
  }, [env, to, s]);
  if (n.section && !to) return null;
  // A navigation item: a link with a caption.
  const Link = hostOf(env).Link;
  return (
    <Link href={env.href(to?.screen ?? "", params)} attrs={attrs(env, "link:" + (n.to?.screen ?? ""))} go={() => env.navigate(to?.screen ?? "", params)}>
      {n.label}
    </Link>
  );
}

/**
 * firstMember is where a node that opens a section goes: its first member
 * the user sees (compiler plan 0066); undefined — the node opens no section.
 */
function firstMember(env: ScreenEnv, n: Node): { screen: string; args?: Arg[] } | undefined {
  if (!n.section) return undefined;
  const seen = env.states[String(n.id)]?.members;
  return n.section.members.find((_, i) => !seen || seen[i] !== false);
}

/** sectionFrame is a frame's section: its title from the record it reads, the members the user sees. */
function sectionFrame(env: ScreenEnv, n: Node, s: Scope, data: Value): SectionFrame {
  const sec = n.section!;
  const seen = env.states[String(n.id)]?.members;
  const record = data && typeof data === "object" ? (data as Record<string, Value>) : {};
  const members: SectionMember[] = [];
  sec.members.forEach((m, i) => {
    if (seen && seen[i] === false) return;
    const params: Record<string, Value> = {};
    for (const a of m.args ?? []) params[a.name] = resolve(env, a, s);
    members.push({
      screen: m.screen, title: m.title ?? humanize(m.screen.slice(m.screen.lastIndexOf(".") + 1)), icon: m.icon,
      href: env.href(m.screen, params), go: () => env.navigate(m.screen, params),
      current: m.screen === env.view.screen, rr: attrs(env, "link:" + m.screen),
    });
  });
  const title = sec.title ? formatMessage(sec.title, env.view.lang ?? env.manifest.lang, record) : "";
  return { name: sec.name, title, icon: sec.icon, members };
}

// ---------------------------------------------------------------------------
// An embedded screen

/**
 * EmbedNode shows another screen in place (compiler plan 0066): its own
 * description and data, its own places; no title. It reads again when the
 * screen around it does.
 */
function EmbedNode({ env, n, s }: { env: ScreenEnv; n: Node; s: Scope }) {
  const screen = n.to!.screen;
  const params = useMemo(() => {
    const p: Record<string, Value> = {};
    for (const a of n.to?.args ?? []) p[a.name] = resolve(env, a, s);
    return p;
  }, [env, n, s]);
  const key = JSON.stringify(params);
  const [view, setView] = useState<Screen | null>(null);
  const [data, setData] = useState<ScreenData | null>(null);
  const [failed, setFailed] = useState("");
  const [reads, setReads] = useState(0);
  const { api, manifest } = env;
  useEffect(() => {
    const hash = manifest.screens[screen];
    if (!hash) return;
    api.screen(manifest.app, screen, hash).then(setView, (e) => setFailed(String(e)));
  }, [api, manifest, screen]);
  useEffect(() => {
    api.data(manifest.app, screen, JSON.parse(key) as Record<string, Value>, env.after?.()).then(setData, (e) => setFailed(String(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, manifest.app, screen, key, env.states, reads]);
  const Box = hostOf(env).Box;
  if (failed) return <Box attrs={attrs(env, "problem:" + screen)}>{failed}</Box>;
  if (!view || !data) return null;
  const inner: ScreenEnv = {
    ...env, view, params: { ...params, ...data.params }, states: data.nodes,
    reload: (pos) => {
      setReads((k) => k + 1);
      env.reload(pos);
    },
  };
  return (
    <EnvContext.Provider value={inner}>
      <Box attrs={attrs(env, "screen:" + manifest.app + "." + screen)}>{renderNodes(inner, view.nodes, rootScope())}</Box>
    </EnvContext.Provider>
  );
}

// ---------------------------------------------------------------------------

export function ScreenView({ env }: { env: ScreenEnv }) {
  const s = rootScope();
  const Box = hostOf(env).Box;
  return (
    <EnvContext.Provider value={env}>
      <Box attrs={attrs(env, "screen:" + env.manifest.app + "." + env.view.screen)}>{renderNodes(env, env.view.nodes, s)}</Box>
    </EnvContext.Provider>
  );
}

/** The app root: the menu and the other manifest nodes. */
export function renderRoot(env: ScreenEnv): ReactNode {
  return <EnvContext.Provider value={env}>{renderNodes(env, env.manifest.nodes, rootScope())}</EnvContext.Provider>;
}

function lowerCamel(s: string) {
  return s ? s[0].toLowerCase() + s.slice(1) : s;
}

function upperFirst(s: string) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
