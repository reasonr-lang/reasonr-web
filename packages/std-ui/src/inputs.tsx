// Typed inputs and media of plan 0033: money, a week's opening hours, a
// role's permissions as a tree, an audio player; a color as a hex code, a
// time zone and a country chosen by name.
import { Button as AButton, Checkbox, ColorPicker, InputNumber, Select as ASelect, Space, TimePicker, Tree, Typography } from "antd";
import dayjs from "dayjs";
import { useEffect, useMemo, useState } from "react";
import { humanize, useLang, useScreen, useT, type FileValue } from "@tycheg/reasonr-runtime";

type Any = Record<string, any>;

/** MoneyInput is an amount with its currency's sign and decimals; the value is a decimal string. */
function MoneyInput({ value, onChange, currency, rr }: Any) {
  const { manifest } = useScreen();
  const cur = String(currency || "USD");
  const fmt = new Intl.NumberFormat(manifest?.lang || undefined, { style: "currency", currency: cur });
  const digits = fmt.resolvedOptions().maximumFractionDigits ?? 2;
  const sign = fmt.formatToParts(0).find((x) => x.type === "currency")?.value ?? cur;
  return (
    <InputNumber {...rr.root} stringMode precision={digits} addonAfter={sign} style={{ minWidth: 180 }}
      value={value as string | undefined} onChange={(v) => onChange(v === null || v === "" ? undefined : String(v))} />
  );
}

/** A slot of a week: the day 1 (Monday) to 7 (Sunday), and hours "HH:MM:SS". */
export interface Slot {
  day: number;
  from: string;
  to: string;
}

/** days are the weekdays' short names in a language, Monday first. */
export function days(lang?: string): string[] {
  const monday = new Date(Date.UTC(2024, 0, 1)); // a Monday
  return [...Array(7)].map((_, i) =>
    new Intl.DateTimeFormat(lang || undefined, { weekday: "short", timeZone: "UTC" }).format(new Date(monday.getTime() + i * 864e5)));
}

/** WeekScheduleInput edits rows of day, from and to: a week's opening hours. */
function WeekScheduleInput({ value, onChange, rr }: Any) {
  const { manifest } = useScreen();
  const t = useT();
  const slots = ((value ?? []) as Slot[]).map((s) => ({ ...s }));
  const names = days(manifest?.lang);
  const set = (i: number, patch: Partial<Slot>) => onChange(slots.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const time = (v: string) => (v ? dayjs("2000-01-01T" + v) : null);
  return (
    <Space {...rr.root} direction="vertical" size={4}>
      {slots.map((s, i) => (
        <Space key={i} data-rr-slot={i}>
          <ASelect style={{ width: 96 }} value={s.day} onChange={(d) => set(i, { day: d })}
            options={names.map((n, d) => ({ value: d + 1, label: n }))} />
          <TimePicker format="HH:mm" value={time(s.from)} onChange={(v) => set(i, { from: v ? v.format("HH:mm:00") : "" })} />
          <TimePicker format="HH:mm" value={time(s.to)} onChange={(v) => set(i, { to: v ? v.format("HH:mm:00") : "" })} />
          <AButton onClick={() => onChange(slots.filter((_, j) => j !== i))} aria-label="remove">×</AButton>
        </Space>
      ))}
      <AButton data-rr-add onClick={() => onChange([...slots, { day: slots.length ? Math.min(7, slots[slots.length - 1].day + 1) : 1, from: "09:00:00", to: "18:00:00" }])}>
        + {t("add")}
      </AButton>
    </Space>
  );
}

interface TreeNode {
  key: string;
  title: string;
  children?: TreeNode[];
}

/**
 * permissionTree groups the model's permissions by bounded context and type
 * (Context.Type.Method, or Type.Method in a flat model), with the groups
 * first under groupsTitle, each named like a scope ("Drivers: driver desk").
 */
export function permissionTree(perms: string[], groups: { name: string; title?: string }[], groupsTitle = "Permission groups"): TreeNode[] {
  const out: TreeNode[] = [];
  // A group says what it gives (its documentation comment), else its name.
  if (groups.length) out.push({ key: "$groups", title: groupsTitle, children: groups.map((g) => ({ key: g.name, title: g.title || scopeLabel(g.name) })) });
  const byType = new Map<string, TreeNode>();
  const byCtx = new Map<string, TreeNode>();
  for (const p of perms) {
    const parts = p.split(".");
    const method = parts.pop()!;
    const type = parts.join(".");
    let tn = byType.get(type);
    if (!tn) {
      tn = { key: "$" + type, title: humanize(parts[parts.length - 1] ?? type), children: [] };
      byType.set(type, tn);
      if (parts.length > 1) {
        const ctx = parts.slice(0, -1).join(".");
        let cn = byCtx.get(ctx);
        if (!cn) {
          cn = { key: "$" + ctx, title: ctx, children: [] };
          byCtx.set(ctx, cn);
          out.push(cn);
        }
        cn.children!.push(tn);
      } else {
        out.push(tn);
      }
    }
    tn.children!.push({ key: p, title: humanize(method) });
  }
  return out;
}

/** PermissionTree edits a set of permissions: the model's, from the manifest. */
function PermissionTree({ value, onChange, rr }: Any) {
  const { manifest } = useScreen();
  const t = useT();
  const perms = manifest?.permissions ?? [];
  const groups = manifest?.permissionGroups ?? [];
  const known = new Set([...perms, ...groups.map((g) => g.name)]);
  if (!known.size) return <Typography.Text type="secondary" {...rr.root}>—</Typography.Text>;
  const checked = ((value ?? []) as string[]).filter((k) => known.has(k));
  return (
    <div {...rr.root}>
      <Tree checkable selectable={false} defaultExpandAll treeData={permissionTree(perms, groups, t("permissionGroups"))} checkedKeys={checked}
        onCheck={(keys) => onChange((Array.isArray(keys) ? keys : keys.checked).map(String).filter((k) => known.has(k)))} />
    </div>
  );
}

/** scopeLabel is a scope by its name: "Drivers.BaseDrivers" is "Drivers: base drivers". */
export function scopeLabel(scope: string): string {
  const i = scope.lastIndexOf(".");
  const name = humanize(scope.slice(i + 1));
  return i < 0 ? name : `${scope.slice(0, i)}: ${name.toLowerCase()}`;
}

/** ScopeInput chooses the scopes a role grants from the model's. */
function ScopeInput({ value, onChange, rr }: Any) {
  const { manifest } = useScreen();
  const scopes = manifest?.scopes ?? [];
  const chosen = ((value ?? []) as string[]);
  if (!scopes.length) return <Typography.Text type="secondary" {...rr.root}>—</Typography.Text>;
  return (
    <Checkbox.Group {...rr.root} style={{ display: "flex", flexDirection: "column", gap: 4 }} value={chosen}
      options={scopes.map((s) => ({ value: s, label: scopeLabel(s) }))}
      onChange={(v) => onChange(scopes.filter((s) => (v as string[]).includes(s)))} />
  );
}

/** AudioPlayer plays an audio file: its content loads through the app API on the first play. */
function AudioPlayer({ value, rr }: Any) {
  const { api } = useScreen();
  const [url, setURL] = useState<string>();
  const [gone, setGone] = useState(false); // the engine has no content for it
  const f = value as FileValue | null | undefined;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (!f) return null;
  if (!url) {
    return (
      <AButton {...rr.root} onClick={() => api.download(f).then((b) => setURL(URL.createObjectURL(b)), () => setGone(true))}
        danger={gone} title={f.name}>
        ▶ {f.name}
      </AButton>
    );
  }
  return <audio {...rr.root} controls autoPlay src={url} title={f.name} />;
}

/** hexColor is a color written as #RRGGBB, or undefined for any other text. */
export function hexColor(v: unknown): string | undefined {
  const s = typeof v === "string" ? v.trim() : "";
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : undefined;
}

/** Color shows a hex code with its swatch; other text as it is. */
function Color({ value, rr }: Any) {
  if (value === null || value === undefined || value === "") return null;
  const hex = hexColor(value);
  return (
    <Space {...rr.root} size={6}>
      {hex && <span data-rr-swatch style={{ display: "inline-block", width: 14, height: 14, borderRadius: 3, background: hex, border: "1px solid rgba(128,128,128,.4)", verticalAlign: "middle" }} />}
      <span>{String(value)}</span>
    </Space>
  );
}

/** ColorInput chooses a color from a palette; the value is its hex code, #RRGGBB. */
function ColorInput({ value, onChange, rr }: Any) {
  return (
    <ColorPicker {...rr.root} showText={() => hexColor(value) ?? "—"} format="hex" disabledAlpha value={hexColor(value) ?? null}
      onChangeComplete={(c) => onChange(c.toHexString().slice(0, 7).toUpperCase())} />
  );
}

/** zones are the IANA time zones the browser knows, UTC first. */
export function zones(): string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return ["UTC", ...all.filter((z) => z !== "UTC")];
}

/** ZoneInput chooses a time zone from the IANA database by its name: America/Chicago. */
function ZoneInput({ value, onChange, error, rr }: Any) {
  const [options] = useState(() => zones().map((z) => ({ value: z, label: z.replace(/_/g, " ") })));
  return (
    <ASelect {...rr.root} showSearch allowClear style={{ minWidth: 260 }} status={error ? "error" : undefined}
      value={(value as string | undefined) || undefined} options={options} optionFilterProp="label"
      onChange={(v) => onChange(v ?? undefined)} />
  );
}

// Codes of ISO 3166-1 alpha-2 with a name that are not countries: unions,
// groups of regions, private use.
const notCountries = new Set(["EU", "EZ", "UN", "QO", "XA", "XB", "ZZ"]);

/** countries are the ISO 3166-1 alpha-2 codes with their names in a language, by name. */
export function countries(lang: string): { value: string; label: string }[] {
  if (typeof Intl.DisplayNames !== "function") return [];
  const names = new Intl.DisplayNames([lang], { type: "region", fallback: "none" });
  const out: { value: string; label: string }[] = [];
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      const name = notCountries.has(code) ? undefined : names.of(code);
      if (name) out.push({ value: code, label: `${name} (${code})` });
    }
  }
  return out.sort((x, y) => x.label.localeCompare(y.label, lang));
}

/** CountryInput chooses a country by its name; the value is its ISO 3166-1 alpha-2 code: US. */
function CountryInput({ value, onChange, error, rr }: Any) {
  const { lang } = useLang();
  const options = useMemo(() => countries(lang), [lang]);
  return (
    <ASelect {...rr.root} showSearch allowClear style={{ minWidth: 260 }} status={error ? "error" : undefined}
      value={(value as string | undefined) || undefined} options={options} optionFilterProp="label"
      onChange={(v) => onChange(v ?? undefined)} />
  );
}

export const inputs = { MoneyInput, WeekScheduleInput, PermissionTree, ScopeInput, AudioPlayer, Color, ColorInput, ZoneInput, CountryInput };
