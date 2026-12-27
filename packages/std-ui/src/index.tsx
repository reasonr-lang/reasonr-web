// @reasonr/std-ui is the standard primitive catalog (RFC §22.8) on Ant
// Design. The runtime does not depend on the library: another library is
// plugged in by replacing implementations one by one.
import {
  Button as AButton, Card as ACard, Checkbox as ACheckbox, Descriptions, Dropdown, Flex, Form as AForm, Input, InputNumber,
  Drawer, List as AList, Modal, Pagination, Select as ASelect, Space, Steps, Table as ATable, Tabs as ATabs, Tag as ATag, theme as antTheme, Typography,
} from "antd";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { receipt, useLabel, useScreen, useT, type Item, type Page, type Paging, type Registry, type RowItem, type RR, type SectionFrame, type Sorting } from "@reasonr/runtime";

import { analytics } from "./analytics";
import { Filters } from "./filters";
import { inputs } from "./inputs";
import { Menu, MenuGroup } from "./navmenu";
import { more, stateTone } from "./more";
import { usePhone } from "./theme";
import { when } from "./when";
import { tours } from "./tours";

export { Shell } from "./shell";
export { UiProvider, useMedia, usePhone, useTheme, type Brand, type Mode, type ThemeState } from "./theme";

type Any = Record<string, any>;

const items = (list?: Item[]) => (list ?? []).map((it) => <span key={it.key}>{it.node}</span>);

// boxed is a layout container's elements: a form's inputs among them by
// their labels (a form's sections, a wizard's steps).
const boxed = (list?: Item[]) => (list ?? []).some((it) => it.inputId) ? <Fieldset>{list}</Fieldset> : items(list);

// ---------------------------------------------------------------------------
// Navigation and layout

/** Tabs: each tab is a link to its screen, and the open screen's tab is active. */
function Tabs({ children }: { children?: Item[] }) {
  const { view } = useScreen();
  const list = children ?? [];
  const active = list.find((it) => it.screen === view.screen)?.key;
  return <ATabs className="rr-tabs" activeKey={active} items={list.map((it) => ({ key: it.key, label: it.node }))} />;
}

function Link({ href, go, caption, rr }: { href: string; go(): void; caption?: string; rr: RR }) {
  return (
    <AButton type="link" href={href} {...rr.root} onClick={(e) => { e.preventDefault(); go(); }}>
      {caption}
    </AButton>
  );
}

function Toolbar({ children }: { children?: Item[] }) {
  return <Space wrap style={{ marginBottom: 12 }}>{items(children)}</Space>;
}

/**
 * More: the secondary actions behind a "⋯" button (compiler plan 0067).
 * The menu stays in the page once opened, so a dialog an action opens is
 * not lost when it closes; the button holds the actions' labels.
 */
function More({ children, rr }: { children?: Item[]; rr: RR }) {
  const t = useT();
  const list = children ?? [];
  if (!list.length) return null;
  return (
    <Dropdown trigger={["click"]} destroyOnHidden={false}
      popupRender={() => (
        <Flex vertical gap={4} data-rr="more:menu" style={{ background: "var(--ant-color-bg-elevated, #fff)", padding: 8, borderRadius: 8,
          boxShadow: "0 6px 16px rgba(0,0,0,.12)" }}>
          {list.map((it) => <span key={it.key}>{it.node}</span>)}
        </Flex>
      )}>
      <AButton {...(rr.holds?.(list) ?? {})} aria-label={t("moreActions")} title={t("moreActions")}>⋯</AButton>
    </Dropdown>
  );
}

/**
 * SectionTabs: a section's frame (compiler plan 0066) — its title, its
 * members as tabs (each a link, the open one active), then the member.
 */
function SectionTabs({ section, children }: { section: SectionFrame; children?: Item[] }) {
  const current = section.members.find((m) => m.current)?.screen;
  return (
    <div data-rr={"section:" + section.name}>
      {section.title && <Typography.Title level={4} style={{ marginTop: 0 }}>{section.title}</Typography.Title>}
      {section.members.length > 1 && (
        <ATabs className="rr-tabs" activeKey={current} items={section.members.map((m) => ({
          key: m.screen,
          label: <a href={m.href} {...m.rr} onClick={(e) => { e.preventDefault(); m.go(); }}>{m.title}</a>,
        }))} />
      )}
      {items(children)}
    </div>
  );
}

function Row({ children }: { children?: Item[] }) {
  return <Flex gap={12} wrap>{boxed(children)}</Flex>;
}

function Stack({ children }: { children?: Item[] }) {
  return <Flex vertical gap={12}>{boxed(children)}</Flex>;
}

function Section({ caption, children }: { caption?: string; children?: Item[] }) {
  return <ACard size="small" title={caption}>{boxed(children)}</ACard>;
}

// ---------------------------------------------------------------------------
// Data

function rowsOf(data: unknown): Any[] {
  const rows = (Array.isArray(data) ? data : ((data as Page<Any> | undefined)?.items ?? [])) as Any[];
  return rows.map((r, i) => ({ ...r, $key: i }));
}

function Actions({ list, row, i }: { list?: RowItem<Any>[]; row: Any; i: number }) {
  if (!list?.length) return null;
  return (
    <Space onClick={(e) => e.stopPropagation()}>
      {list.map((a) => <span key={a.key}>{a.render(row, i)}</span>)}
    </Space>
  );
}

/** The filter of a query node by an enumeration (the runtime's QueryNode). */
interface EnumFilter {
  has(type: string): boolean;
  get(type: string): unknown;
  set(type: string, value: unknown): boolean;
}

/**
 * Totals shows the counts of a page by an enumeration's values (plan 0026),
 * in the enumeration's order. When the query has a filter of that
 * enumeration, the totals are tabs: a click filters by the value, and
 * another click on it clears the filter.
 */
function Totals({ totals, filter }: { totals?: Record<string, number>; filter?: EnumFilter }) {
  const env = useScreen();
  if (!totals || Object.keys(totals).length === 0) return null;
  const keys = Object.keys(totals);
  const [name, t] = Object.entries(env.view.types ?? {}).find(([, v]) => v.values && keys.every((k) => v.values!.includes(k))) ?? ["", undefined];
  const order = t?.values ?? keys;
  const current = name && filter ? filter.get(name) : undefined;
  const tabs = !!name && !!filter?.has(name);
  return (
    <Space wrap style={{ marginBottom: 8 }} data-rr="totals">
      {order.filter((k) => k in totals).map((k) => {
        const caption = <>{t?.labels?.[k] ?? k} <b>{totals[k]}</b></>;
        if (!tabs) return <ATag key={k}>{caption}</ATag>;
        return (
          <ATag.CheckableTag key={k} checked={current === k} data-rr-total={k}
            onChange={() => filter!.set(name, current === k ? undefined : k)}>{caption}</ATag.CheckableTag>
        );
      })}
    </Space>
  );
}

/**
 * useRowTone colors a row by a value (plan 0033): an enumeration's value by
 * its place, as StateBadge does, as a bar on the row's left edge.
 */
function useRowTone(tone?: (row: Any) => unknown): (row: Any) => string | undefined {
  const env = useScreen();
  const { token } = antTheme.useToken();
  if (!tone) return () => undefined;
  const colors: Record<string, string> = { default: token.colorBorder, processing: token.colorPrimary, warning: token.colorWarning, success: token.colorSuccess };
  return (row) => {
    const v = tone(row);
    if (v === null || v === undefined || v === "") return undefined;
    const t = Object.values(env.view.types ?? {}).find((x) => x.values?.includes(String(v)));
    const i = t?.values?.indexOf(String(v)) ?? 0;
    return `inset 3px 0 0 ${colors[stateTone(i, t?.values?.length ?? 1)]}`;
  };
}

/**
 * sortable is how a column sorts by the query's @sorts (plan 0026): the
 * order named as its field ascends, <field>Desc descends.
 */
function sortable(c: RowItem<Any>, rr: RR, sorting?: Sorting): Any {
  const orders = sorting?.orders ?? [];
  if (!c.field) return {};
  const up = orders.includes(c.field), down = orders.includes(c.field + "Desc");
  if (!up && !down) return {};
  // No order chosen is the first one.
  const current = sorting!.current ?? orders[0];
  const order = current === c.field ? "ascend" : current === c.field + "Desc" ? "descend" : null;
  const shown = order === "ascend" ? c.field : order === "descend" ? c.field + "Desc" : undefined;
  return {
    sorter: true, sortOrder: order, sortDirections: [...(up ? ["ascend"] : []), ...(down ? ["descend"] : [])],
    onHeaderCell: () => rr.sort?.(c.field!, shown) ?? {},
  };
}

function Table(p: Any) {
  const rows = rowsOf(p.data);
  const t = useT();
  const sorting = p.sorting as Sorting | undefined;
  const paging = p.paging as Paging | undefined;
  const list = (p.columns ?? []) as RowItem<Any>[];
  const columns: Any[] = list.map((c) => ({
    key: c.key, title: c.label, render: (_: unknown, row: Any, i: number) => c.render(row, i), ...sortable(c, p.rr, sorting),
  }));
  // The order's input is the column headers, not a filter, when they choose
  // every order: one named as no column stays a filter.
  const byHeaders = !!sorting && sorting.orders.every((o) => list.some((c) => c.field && (o === c.field || o === c.field + "Desc")));
  const filters = (p.filters as Item[] | undefined)?.filter((f) => !byHeaders || f.field !== sorting!.param);
  const onSort = (_: unknown, __: unknown, sorter: Any) => {
    const s = Array.isArray(sorter) ? sorter[0] : sorter;
    if (!sorting) return;
    // A cleared sort names no column: the query's first order.
    const c = list.find((x) => x.key === s?.columnKey);
    if (!s?.order || !c?.field) return sorting.set(undefined);
    sorting.set(s.order === "ascend" ? c.field : c.field + "Desc");
  };
  const total = (p.data as Page<Any> | undefined)?.total;
  const size = (p.size as number | undefined) ?? 20;
  if (p.rowActions?.length) {
    columns.push({ key: "$actions", title: "", render: (_: unknown, row: Any, i: number) => <Actions list={p.rowActions} row={row} i={i} /> });
  }
  const tone = useRowTone(p.tone);
  return (
    <div {...p.rr.root}>
      <Filters filters={filters} />
      <Totals totals={(p.data as Page<Any> | undefined)?.totals} filter={p.filter} />
      <QueryErrors errors={p.errors} />
      <ATable
        size="small"
        rowKey="$key"
        loading={p.loading}
        columns={columns}
        dataSource={rows}
        pagination={false}
        scroll={{ x: "max-content" }}
        onChange={onSort}
        onRow={(row) => ({ ...p.rr.item(row), onClick: () => p.onOpen?.(row),
          style: { cursor: p.onOpen ? "pointer" : undefined, boxShadow: tone(row) } })}
      />
      {paging && total !== undefined && total > 0 && (
        <Pagination style={{ marginTop: 8 }} size="small" align="end" current={paging.number} pageSize={size}
          total={total} showSizeChanger={false} onChange={paging.goTo}
          showTotal={(n) => `${t("total")}: ${n >= 1000 ? "1000+" : n}`}
          // The next page, while there is one, is the list's "more" for UI tests.
          itemRender={(_, type, el) => (type === "next" && paging.number * size < total ? <span {...p.rr.more}>{el}</span> : el)} />
      )}
      {!paging && p.hasMore && <AButton style={{ marginTop: 8 }} {...p.rr.more} onClick={p.loadMore}>{t("more")}</AButton>}
    </div>
  );
}

function List(p: Any) {
  const rows = rowsOf(p.data);
  const t = useT();
  return (
    <div {...p.rr.root}>
      <Filters filters={p.filters} />
      <QueryErrors errors={p.errors} />
      <AList
        loading={p.loading}
        dataSource={rows}
        renderItem={(row: Any, i: number) => (
          <AList.Item {...p.rr.item(row)} onClick={() => p.onOpen?.(row)} style={p.onOpen ? { cursor: "pointer" } : undefined}
            actions={p.rowActions?.length ? [<Actions key="a" list={p.rowActions} row={row} i={i} />] : undefined}>
            <Space wrap>{((p.children ?? []) as RowItem<Any>[]).map((c) => <span key={c.key}>{c.render(row, i)}</span>)}</Space>
          </AList.Item>
        )}
      />
      {p.hasMore && <AButton style={{ marginTop: 8 }} {...p.rr.more} onClick={p.loadMore}>{t("more")}</AButton>}
    </div>
  );
}

function Card(p: Any) {
  const fields = (p.children ?? []) as Item[];
  return (
    <ACard {...p.rr.root} size="small" title={p.caption} loading={p.loading} style={{ marginBottom: 12 }}
      actions={p.actions?.length ? [<Space key="a" wrap>{items(p.actions)}</Space>] : undefined}>
      {p.errors?.length ? <QueryErrors errors={p.errors} /> : (
        <Descriptions size="small" column={1} items={fields.map((f) => ({ key: f.key, label: f.label, children: f.node }))} />
      )}
    </ACard>
  );
}

// ---------------------------------------------------------------------------
// Displaying fields

function Text({ value, type, rr }: Any) {
  const label = useLabel();
  return <span {...rr.root}>{label(type, value)}</span>;
}

function Tag({ value, type, rr }: Any) {
  const label = useLabel();
  if (value === null || value === undefined) return null;
  return <ATag {...rr.root}>{label(type, value)}</ATag>;
}

function DateTime({ value, zone, rr }: Any) {
  const label = useLabel();
  const { manifest } = useScreen();
  if (zone && value) {
    // A time zone of the record, such as the city's: the zone's name follows the time.
    const fmt = new Intl.DateTimeFormat(manifest?.lang || undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: String(zone), timeZoneName: "short" });
    return <span {...rr.root}>{fmt.format(new Date(String(value)))}</span>;
  }
  return <span {...rr.root}>{label("timestamp", value)}</span>;
}

function Fields({ children, rr }: Any) {
  return (
    <span {...rr.root}>
      <Descriptions size="small" column={1} items={((children ?? []) as Item[]).map((f) => ({ key: f.key, label: f.label, children: f.node }))} />
    </span>
  );
}

function Items({ value, type, rr }: Any) {
  const label = useLabel();
  const elem = String(type ?? "").replace(/^(list|set)<(.*)>\??$/, "$2");
  return <Space {...rr.root} wrap>{((value ?? []) as unknown[]).map((v, i) => <ATag key={i}>{label(elem, v)}</ATag>)}</Space>;
}

// ---------------------------------------------------------------------------
// Commands

function Fieldset({ children }: { children?: Item[] }) {
  return (
    <AForm layout="vertical" component="div">
      {(children ?? []).map((f) => f.field || f.inputId
        ? <AForm.Item key={f.key} label={f.label} htmlFor={f.inputId}>{f.node}</AForm.Item>
        : <div key={f.key} style={{ marginBottom: 16 }}>{f.node}</div>)}
    </AForm>
  );
}

/** QueryErrors are why a query gave no data: each by its text, labeled by its name. */
function QueryErrors({ errors }: { errors?: { name: string; text?: string }[] }) {
  const names = (errors ?? []).map((e) => e.name).join(",");
  useEffect(() => {
    for (const n of names ? names.split(",") : []) receipt("error", n);
  }, [names]);
  if (!errors?.length) return null;
  return (
    <Typography.Paragraph type="danger">
      {errors.map((e, i) => <span key={i} data-rr={"error:" + e.name} style={{ display: "block" }}>{e.text ?? e.name}</span>)}
    </Typography.Paragraph>
  );
}

/** Errors are a command's errors, all of them, each labeled by its name for UI tests. */
function Errors({ errors, names }: { errors?: string[]; names?: string[] }) {
  // The form shows its errors: a receipt for each (F16), once per answer.
  useEffect(() => {
    for (const n of names ?? []) receipt("error", n);
  }, [errors, names]);
  if (!errors?.length) return null;
  return (
    <Typography.Paragraph type="danger">
      {errors.map((e, i) => <span key={i} data-rr={names?.[i] ? "error:" + names[i] : undefined} style={{ display: "block" }}>{e}</span>)}
    </Typography.Paragraph>
  );
}

function Form(p: Any) {
  if (p.steps) return <StepForm {...p} />;
  return (
    <div {...p.rr.root} style={{ maxWidth: 560 }}>
      <Fieldset>{p.children}</Fieldset>
      <Errors errors={p.errors} names={p.errorNames} />
      <AButton type="primary" loading={p.busy} {...p.rr.submit} onClick={() => void p.submit()}>{p.caption || "Submit"}</AButton>
    </div>
  );
}

/** A wizard (Form with steps): each element a step, Back and Next, the last one submits; the values stay the form's. */
function StepForm(p: Any) {
  const t = useT();
  const list = (p.children ?? []) as Item[];
  const [current, setCurrent] = useState(0);
  const at = Math.min(current, Math.max(list.length - 1, 0));
  const last = at >= list.length - 1;
  const step = list[at];
  return (
    <div {...p.rr.root} style={{ maxWidth: 560 }}>
      <Steps size="small" current={at} items={list.map((it, i) => ({ title: it.label ?? String(i + 1) }))}
        onChange={(i) => { if (i < at) setCurrent(i); }} style={{ marginBottom: 16 }} />
      {step && (step.inputId ? <Fieldset>{[step]}</Fieldset> : <div key={step.key} data-rr={"step:" + (at + 1)}>{step.node}</div>)}
      <Errors errors={p.errors} names={p.errorNames} />
      <Space>
        {at > 0 && <AButton data-rr="back" onClick={() => setCurrent(at - 1)}>{t("back")}</AButton>}
        {last
          ? <AButton type="primary" loading={p.busy} {...p.rr.submit} onClick={() => void p.submit()}>{p.caption || "Submit"}</AButton>
          : <AButton type="primary" data-rr="next" {...(p.rr.holds?.([...list.slice(at + 1), { labels: [p.rr.submit?.["data-rr"]].filter(Boolean) }]) ?? {})}
            onClick={() => setCurrent(at + 1)}>{t("next")}</AButton>}
      </Space>
    </div>
  );
}

/** A button with a form in a dialog: Edit and Confirm. On a phone the dialog is a bottom sheet. */
function Dialog(p: Any & { danger?: boolean }) {
  const [open, setOpen] = useState(false);
  const phone = usePhone();
  const fields = (p.children ?? []) as Item[];
  const footer = <AButton type="primary" danger={p.danger} loading={p.busy} {...p.rr.submit}
    onClick={async () => { if (await p.submit()) setOpen(false); }}>{p.danger ? "Confirm" : "Save"}</AButton>;
  const body = <>
    {fields.length > 0 && <Fieldset>{fields}</Fieldset>}
    <Errors errors={p.errors} names={p.errorNames} />
  </>;
  return (
    <span {...p.rr.root}>
      <AButton danger={p.danger} {...p.rr.open} onClick={() => setOpen(true)}>{p.caption}</AButton>
      {phone ? (
        <Drawer open={open} title={p.caption} placement="bottom" height="auto" onClose={() => setOpen(false)} destroyOnHidden
          footer={footer} data-rr="sheet" styles={{ body: { paddingBottom: 8 } }}>{body}</Drawer>
      ) : (
        <Modal open={open} title={p.caption} onCancel={() => setOpen(false)} destroyOnHidden footer={footer}>{body}</Modal>
      )}
    </span>
  );
}

function Edit(p: Any) {
  return <Dialog {...p} />;
}

function Confirm(p: Any) {
  return <Dialog {...p} danger />;
}

function Button(p: Any) {
  return (
    <span {...p.rr.root}>
      <AButton loading={p.busy} {...p.rr.submit} onClick={() => void p.submit()}>{p.caption}</AButton>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Input

/** optional reports whether an input's type is T?: an empty one gives none. */
const optional = (type: unknown) => /\?$/.test(String(type ?? ""));

function TextInput({ value, onChange, error, type, rr }: Any) {
  return <Input {...rr.root} status={error ? "error" : undefined} value={(value as string) ?? ""}
    onChange={(e) => onChange(e.target.value === "" && optional(type) ? undefined : e.target.value)} />;
}

function NumberInput({ value, onChange, type, rr }: Any) {
  const asString = /^(decimal|bigint)\??$/.test(String(type));
  return (
    <InputNumber {...rr.root} stringMode={asString} value={value as number | string | undefined}
      onChange={(v) => onChange(v === null ? undefined : asString ? String(v) : Number(v))} />
  );
}

function Checkbox({ value, onChange, type, rr }: Any) {
  const t = useT();
  if (optional(type)) {
    // bool?: yes, no or either, as a filter is
    return <ASelect {...rr.root} style={{ minWidth: 120 }} value={value as boolean | undefined} allowClear onChange={onChange}
      options={[{ value: true, label: t("yes") }, { value: false, label: t("no") }]} />;
  }
  return <ACheckbox {...rr.root} checked={!!value} onChange={(e) => onChange(e.target.checked)} />;
}

function useOptions(type: unknown) {
  const env = useScreen();
  const name = String(type ?? "").replace(/^set<(.*)>$/, "$1").replace(/\?$/, "");
  const t = env.view.types?.[name];
  return (t?.values ?? []).map((v) => ({ value: v, label: t?.labels?.[v] ?? v }));
}

function Select({ value, onChange, type, rr }: Any) {
  return <ASelect {...rr.root} style={{ minWidth: 200 }} value={value} options={useOptions(type)} onChange={onChange} allowClear />;
}

function MultiSelect({ value, onChange, type, rr }: Any) {
  return <ASelect {...rr.root} mode="multiple" style={{ minWidth: 240 }} value={value ?? []} options={useOptions(type)} onChange={onChange} />;
}

function NativeInput(kind: string, toValue: (s: string) => unknown, fromValue: (v: unknown) => string) {
  return function N({ value, onChange, rr }: Any) {
    return <Input {...rr.root} type={kind} value={value ? fromValue(value) : ""} onChange={(e) => onChange(e.target.value ? toValue(e.target.value) : undefined)} />;
  };
}

const DateInput = NativeInput("date", (s) => s, (v) => String(v));
const TimeInput = NativeInput("time", (s) => (s.length === 5 ? s + ":00" : s), (v) => String(v).slice(0, 8));
const DateTimeInput = NativeInput("datetime-local", (s) => new Date(s).toISOString().replace(/\.\d{3}Z$/, "Z"),
  (v) => new Date(String(v)).toISOString().slice(0, 16));

function DurationInput({ value, onChange, rr }: Any) {
  return <Input {...rr.root} placeholder="90s, 15m, 2h" value={(value as string) ?? ""} onChange={(e) => onChange(e.target.value)} />;
}

// EntityPicker offers the records of its search: all of them when it opens,
// the matching ones as the user types. A chosen record shows by its label,
// which the picker learns from a search with no text.
function EntityPicker(p: Any) {
  type Option = { value: string; label: string };
  const [options, setOptions] = useState<Option[]>([]);
  const labels = useRef<Record<string, string>>({});
  const asked = useRef(0);
  const multiple = Array.isArray(p.value) || /^(set|list)</.test(String(p.type));
  const load = async (text: string) => {
    const n = ++asked.current;
    let rows: Any[];
    try {
      rows = ((await p.search(text)) ?? []) as Any[];
    } catch {
      rows = []; // a search the caller may not run offers nothing
    }
    const found = rows.map((r) => ({ value: String(p.keyOf(r)), label: String(p.label(r)) }));
    for (const o of found) labels.current[o.value] = o.label;
    if (n === asked.current) setOptions(found);
  };
  const chosen = (multiple ? (p.value ?? []) : p.value === undefined || p.value === null ? [] : [p.value]).map(String);
  useEffect(() => {
    if (chosen.some((v: string) => !(v in labels.current))) void load("");
  }, [chosen.join(",")]); // the labels are learned once per new value
  // A chosen record outside the found ones keeps its label.
  const shown = [...options, ...chosen.filter((v: string) => !options.some((o) => o.value === v)).map((v: string) => ({ value: v, label: labels.current[v] ?? v }))];
  return (
    <ASelect
      {...p.rr.root}
      showSearch
      allowClear
      filterOption={false}
      mode={multiple ? "multiple" : undefined}
      style={{ minWidth: 240 }}
      value={multiple ? chosen : chosen[0]}
      options={shown}
      notFoundContent={null}
      onOpenChange={(open: boolean) => open && void load("")}
      onSearch={(text: string) => void load(text)}
      onChange={(v: unknown) => p.onChange(v ?? undefined)}
    />
  );
}

function Group({ children, rr }: Any) {
  return (
    <fieldset {...rr.root} style={{ border: "1px solid #eee", padding: 8 }}>
      <Fieldset>{children}</Fieldset>
    </fieldset>
  );
}

function ListInput({ value, onChange, type, rr }: Any) {
  if (/^(list|set)<string>/.test(String(type))) {
    return <ASelect {...rr.root} mode="tags" style={{ minWidth: 240 }} value={value ?? []} onChange={onChange} />;
  }
  return (
    <Input.TextArea {...rr.root} value={value === undefined ? "" : JSON.stringify(value)}
      onChange={(e) => { try { onChange(JSON.parse(e.target.value)); } catch { /* the input is not finished */ } }} />
  );
}

// The maps load MapLibre only on a screen that shows one.
function lazyMap(name: "Map" | "RouteMap" | "ZoneMap" | "CellMap" | "PolygonEditor") {
  const L = lazy(() => (name === "Map" ? import("./map") : import("./geo")).then((m) => ({ default: (m as Any)[name] })));
  return function M(p: Any) {
    return (
      <Suspense fallback={<div style={{ height: 360 }} />}>
        <L {...p} />
      </Suspense>
    );
  };
}

const Map = lazyMap("Map");
const RouteMap = lazyMap("RouteMap");
const ZoneMap = lazyMap("ZoneMap");
const CellMap = lazyMap("CellMap");
const PolygonEditor = lazyMap("PolygonEditor");

/** The standard catalog implementations by the primitive names of std/ui.rr. */
export const primitives: Registry = {
  Menu, MenuGroup, Tabs, Link, Toolbar, More, SectionTabs, Row, Stack, Section,
  Table, List, Card,
  Text, Tag, DateTime, Fields, Items,
  Form, Edit, Confirm, Button,
  TextInput, NumberInput, Checkbox, Select, MultiSelect, DateInput, TimeInput, DateTimeInput, DurationInput,
  EntityPicker, Group, ListInput,
  ...more,
  ...analytics,
  ...inputs,
  ...when,
  ...tours,
  Map, RouteMap, ZoneMap, CellMap, PolygonEditor,
};
