// WhenInput and the acting primitives: a pickup now or at a later time,
// a query's data for the nodes inside (With), and a link that opens an app
// acting as a user (OpenAs).
import { Button as AButton, Flex, Segmented, Select as ASelect } from "antd";
import { useState } from "react";
import { locale, openActingAs, useLang, useScreen, useT, type Item } from "@tycheg/reasonr-runtime";

type Any = Record<string, any>;

/** How far ahead a time is picked: today and the next six days. */
const daysAhead = 7;
/** The step of the times offered, in minutes. */
const step = 15;

/** The start of a local day, days after today. */
function dayStart(days: number): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d;
}

/** The first slot at least lead minutes from now, on the step. */
export function firstSlot(now: Date, lead = step): Date {
  const t = new Date(now.getTime() + lead * 60_000);
  t.setSeconds(0, 0);
  const m = t.getMinutes();
  if (m % step) t.setMinutes(m + step - (m % step));
  return t;
}

/** The slots of a day on the step, the past ones left out. */
export function slots(day: Date, now: Date): Date[] {
  const out: Date[] = [];
  const first = firstSlot(now);
  for (let m = 0; m < 24 * 60; m += step) {
    const t = new Date(day.getTime() + m * 60_000);
    if (t >= first) out.push(t);
  }
  return out;
}

/** A timestamp as the engine takes it: UTC, to the second. */
function iso(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * WhenInput is now or a later time: empty is now. Later picks a day (today
 * and the next six) and a time on a 15-minute step, the past left out.
 */
function WhenInput({ value, onChange, rr }: Any) {
  const t = useT();
  const { lang } = useLang();
  const [later, setLater] = useState(!!value);
  const at = value ? new Date(String(value)) : null;
  const now = new Date();
  const days = Array.from({ length: daysAhead }, (_, i) => dayStart(i));
  // A time given beyond the days offered stays offered too.
  if (at && !days.some((d) => sameDay(d, at))) days.push(startOf(at));
  const day = at ? days.find((d) => sameDay(d, at)) ?? days[0] : days[0];
  const dayFmt = new Intl.DateTimeFormat(locale(lang), { weekday: "short", day: "numeric", month: "short" });
  const timeFmt = new Intl.DateTimeFormat(locale(lang), { hour: "numeric", minute: "2-digit" });
  const dayLabel = (d: Date, i: number) => (i === 0 ? t("today") : i === 1 ? t("tomorrow") : dayFmt.format(d));
  const times = slots(day, now);
  if (at && !times.some((x) => x.getTime() === at.getTime())) times.unshift(at);
  const pick = (d: Date) => onChange(iso(d));
  const pickDay = (i: number) => {
    const d = days[i];
    const keep = at ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), at.getHours(), at.getMinutes()) : null;
    const options = slots(d, now);
    pick(keep && keep >= firstSlot(now) ? keep : options[0] ?? firstSlot(now));
  };
  return (
    <Flex {...rr.root} gap={8} wrap align="center">
      <Segmented data-rr="when:mode" value={later ? "later" : "now"}
        options={[{ value: "now", label: t("now") }, { value: "later", label: t("later") }]}
        onChange={(v) => {
          const l = v === "later";
          setLater(l);
          onChange(l ? iso(firstSlot(now, 30)) : undefined);
        }} />
      {later && (
        <>
          <ASelect data-rr="when:day" style={{ minWidth: 130 }} value={days.indexOf(day)}
            options={days.map((d, i) => ({ value: i, label: dayLabel(d, i) }))} onChange={pickDay} />
          <ASelect data-rr="when:time" style={{ minWidth: 100 }} value={at ? at.getTime() : undefined}
            options={times.map((x) => ({ value: x.getTime(), label: timeFmt.format(x) }))} onChange={(v: number) => pick(new Date(v))} />
        </>
      )}
    </Flex>
  );
}

function startOf(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** With gives its query's data to the nodes inside and shows only them. */
function With({ children }: { children?: Item[] }) {
  return <>{(children ?? []).map((c) => <div key={c.key}>{c.node}</div>)}</>;
}

/**
 * OpenAs opens an app in a new tab acting as the user its query gives: an
 * administrator works there as that person, this tab staying theirs.
 */
function OpenAs(p: Any) {
  const t = useT();
  const { api } = useScreen();
  // user and label are fields of the row: the renderer passes them as
  // getters.
  const row = (p.data ?? {}) as Any;
  const id = p.user?.(row);
  if (!id) return null;
  const who = String(p.label?.(row) || id);
  const app = String(p.inApp);
  return (
    <AButton {...p.rr.root} onClick={() => openActingAs(api.base, app, String(id), who)}>
      {t("openAs").replace("{appName}", app).replace("{who}", who)} ↗
    </AButton>
  );
}

export const when = { WhenInput, With, OpenAs };
