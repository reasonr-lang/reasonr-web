// The primitives of reports (compiler plan 0047): line and bar charts, a
// funnel, a pivot table, a period of dates and a download of a stream.
import { Button as AButton, DatePicker, Flex, Typography } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { useEffect, useRef } from "react";
import { useT, type Page } from "@tycheg/reasonr-runtime";
import { Filters } from "./filters";

type Any = Record<string, any>;
type Get = ((row: Any) => unknown) & { field?: string };

/** pageLimit bounds the pages a chart reads: a year by day is four. */
const pageLimit = 40;

const palette = ["#1677ff", "#52c41a", "#fa8c16", "#eb2f96"];

function rowsOf(data: unknown): Any[] {
  return (Array.isArray(data) ? data : ((data as Page<Any> | undefined)?.items ?? [])) as Any[];
}

/** num reads an amount: decimals come as strings. */
export function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function text(v: unknown): string {
  return v === null || v === undefined ? "—" : String(v);
}

/** useAllPages reads the rest of a page<Row> query: a chart shows the whole period. */
function useAllPages(p: Any) {
  const pages = useRef(0);
  useEffect(() => {
    if (!p.hasMore) pages.current = 0;
    else if (!p.loading && pages.current < pageLimit) {
      pages.current++;
      p.loadMore();
    }
  }, [p.hasMore, p.loading, p.data]);
}

/** A series of a chart: its name, the field's last step, and its accessor. */
interface Series {
  name: string;
  get: Get;
}

function seriesOf(p: Any, keys: string[]): Series[] {
  return keys
    .map((k) => p[k] as Get | undefined)
    .filter((g): g is Get => typeof g === "function")
    .map((g, i) => ({ name: (g.field ?? keys[i]).split(".").pop()!, get: g }));
}

/**
 * pivot sums the series by x in the order x first comes: a page by day and
 * class has a row per class of a day, a chart by day sums them.
 */
export function pivot(rows: Any[], x: Get, series: Series[]): { xs: string[]; values: number[][] } {
  const xs: string[] = [];
  const at = new Map<string, number>();
  const values: number[][] = series.map(() => []);
  for (const r of rows) {
    const k = text(x(r));
    let i = at.get(k);
    if (i === undefined) {
      i = xs.length;
      at.set(k, i);
      xs.push(k);
      values.forEach((v) => v.push(0));
    }
    series.forEach((s, j) => (values[j][i] += num(s.get(r))));
  }
  return { xs, values };
}

function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <Flex gap={12} wrap style={{ fontSize: 12 }}>
      {series.map((s, i) => (
        <Flex key={s.name} gap={4} align="center" data-rr-series={s.name}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: palette[i % palette.length] }} />
          {s.name}
        </Flex>
      ))}
    </Flex>
  );
}

const W = 640;
const H = 220;
const pad = { left: 44, right: 8, top: 8, bottom: 28 };

/** ticks are the x labels shown: at most eight, evenly spread. */
function ticks(n: number): number[] {
  const step = Math.max(1, Math.ceil(n / 8));
  const out: number[] = [];
  for (let i = 0; i < n; i += step) out.push(i);
  return out;
}

function Axes({ xs, max, x }: { xs: string[]; max: number; x(i: number): number }) {
  return (
    <g fontSize={10} fill="currentColor">
      <line x1={pad.left} x2={W - pad.right} y1={H - pad.bottom} y2={H - pad.bottom} stroke="currentColor" opacity={0.3} />
      <text x={pad.left - 4} y={pad.top + 8} textAnchor="end">{max}</text>
      <text x={pad.left - 4} y={H - pad.bottom} textAnchor="end">0</text>
      {ticks(xs.length).map((i) => (
        <text key={i} x={x(i)} y={H - pad.bottom + 14} textAnchor="middle">{xs[i]}</text>
      ))}
    </g>
  );
}

function Frame({ p, series, children }: { p: Any; series: Series[]; children: React.ReactNode }) {
  return (
    <div {...p.rr.root} style={{ minWidth: 280 }}>
      <Filters filters={p.filters} />
      {p.caption && <Typography.Text strong>{p.caption}</Typography.Text>}
      {children}
      <Legend series={series} />
    </div>
  );
}

function LineChart(p: Any) {
  useAllPages(p);
  const series = seriesOf(p, ["y", "y2", "y3"]);
  const { xs, values } = pivot(rowsOf(p.data), p.x, series);
  const max = Math.max(1, ...values.flat());
  const x = (i: number) => pad.left + (xs.length < 2 ? (W - pad.left - pad.right) / 2 : (i * (W - pad.left - pad.right)) / (xs.length - 1));
  const y = (v: number) => H - pad.bottom - (v / max) * (H - pad.top - pad.bottom);
  return (
    <Frame p={p} series={series}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={p.caption ?? series.map((s) => s.name).join(", ")}>
        <Axes xs={xs} max={max} x={x} />
        {values.map((vs, j) => (
          <g key={j} data-rr-series={series[j].name}>
            <polyline fill="none" stroke={palette[j % palette.length]} strokeWidth={2} points={vs.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
            {vs.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r={2.5} fill={palette[j % palette.length]} data-x={xs[i]} data-value={v}>
                <title>{`${xs[i]}: ${v}`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
    </Frame>
  );
}

function BarChart(p: Any) {
  useAllPages(p);
  const series = seriesOf(p, ["y", "y2", "y3"]);
  const { xs, values } = pivot(rowsOf(p.data), p.x, series);
  const stacked = !!p.stacked;
  const max = Math.max(1, ...(stacked ? xs.map((_, i) => values.reduce((a, vs) => a + vs[i], 0)) : values.flat()));
  const slot = (W - pad.left - pad.right) / Math.max(1, xs.length);
  const bar = Math.max(1, (slot * 0.8) / (stacked ? 1 : series.length));
  const x = (i: number) => pad.left + slot * i + slot / 2;
  const h = (v: number) => (v / max) * (H - pad.top - pad.bottom);
  return (
    <Frame p={p} series={series}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={p.caption ?? series.map((s) => s.name).join(", ")}>
        <Axes xs={xs} max={max} x={x} />
        {xs.map((label, i) => {
          let base = H - pad.bottom;
          return (
            <g key={i}>
              {values.map((vs, j) => {
                const height = h(vs[i]);
                const left = stacked ? x(i) - bar / 2 : x(i) - (bar * series.length) / 2 + bar * j;
                const top = stacked ? base - height : H - pad.bottom - height;
                if (stacked) base -= height;
                return (
                  <rect key={j} x={left} y={top} width={bar} height={height} fill={palette[j % palette.length]}
                    data-x={label} data-series={series[j].name} data-value={vs[i]}>
                    <title>{`${label} ${series[j].name}: ${vs[i]}`}</title>
                  </rect>
                );
              })}
            </g>
          );
        })}
      </svg>
    </Frame>
  );
}

function Funnel(p: Any) {
  useAllPages(p);
  const stages = pivot(rowsOf(p.data), p.stage, seriesOf(p, ["amount"]));
  const amounts = stages.values[0] ?? [];
  const first = amounts[0] || 0;
  const max = Math.max(1, ...amounts);
  return (
    <div {...p.rr.root} style={{ minWidth: 240 }}>
      <Filters filters={p.filters} />
      {p.caption && <Typography.Text strong>{p.caption}</Typography.Text>}
      <Flex vertical gap={4} style={{ marginTop: 8 }}>
        {stages.xs.map((s, i) => (
          <Flex key={s} gap={8} align="center">
            <span style={{ width: 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={s}>{s}</span>
            <div style={{ flex: 1, display: "flex", justifyContent: "center" }}>
              <div role="meter" aria-label={s} aria-valuenow={amounts[i]} aria-valuemin={0} aria-valuemax={max}
                style={{ height: 22, width: `${(amounts[i] / max) * 100}%`, minWidth: 2, background: palette[0], opacity: 1 - (0.5 * i) / Math.max(1, stages.xs.length), borderRadius: 3 }} />
            </div>
            <span style={{ width: 110, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
              {amounts[i]}{first > 0 && i > 0 ? ` · ${Math.round((amounts[i] / first) * 100)}%` : ""}
            </span>
          </Flex>
        ))}
      </Flex>
    </div>
  );
}

/** cross sums amounts at rows × columns, with the totals of both. */
export function cross(rows: Any[], r: Get, c: Get, amount: Get) {
  const lines: string[] = [];
  const cols: string[] = [];
  const cells = new Map<string, number>();
  const lineTotals = new Map<string, number>();
  const colTotals = new Map<string, number>();
  let total = 0;
  for (const row of rows) {
    const l = text(r(row));
    const k = text(c(row));
    const v = num(amount(row));
    if (!lineTotals.has(l)) lines.push(l);
    if (!colTotals.has(k)) cols.push(k);
    cells.set(l + "\u0000" + k, (cells.get(l + "\u0000" + k) ?? 0) + v);
    lineTotals.set(l, (lineTotals.get(l) ?? 0) + v);
    colTotals.set(k, (colTotals.get(k) ?? 0) + v);
    total += v;
  }
  return { lines, cols, cell: (l: string, k: string) => cells.get(l + "\u0000" + k), lineTotals, colTotals, total };
}

function PivotTable(p: Any) {
  const t = useT();
  const x = cross(rowsOf(p.data), p.rows, p.columns, p.amount);
  const cell: React.CSSProperties = { padding: "4px 8px", borderBottom: "1px solid var(--ant-color-border-secondary, #f0f0f0)", textAlign: "right", fontVariantNumeric: "tabular-nums" };
  const head: React.CSSProperties = { ...cell, textAlign: "left", fontWeight: 600 };
  return (
    <div {...p.rr.root} style={{ overflowX: "auto" }}>
      <Filters filters={p.filters} />
      {p.caption && <Typography.Text strong>{p.caption}</Typography.Text>}
      <table style={{ borderCollapse: "collapse", marginTop: 8 }}>
        <thead>
          <tr>
            <th style={head} />
            {x.cols.map((k) => <th key={k} style={{ ...head, textAlign: "right" }}>{k}</th>)}
            <th style={{ ...head, textAlign: "right" }}>{t("total")}</th>
          </tr>
        </thead>
        <tbody>
          {x.lines.map((l) => (
            <tr key={l} data-rr-line={l}>
              <th style={head}>{l}</th>
              {x.cols.map((k) => <td key={k} style={cell}>{x.cell(l, k) ?? ""}</td>)}
              <td style={{ ...cell, fontWeight: 600 }}>{x.lineTotals.get(l)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr data-rr-line="total">
            <th style={head}>{t("total")}</th>
            {x.cols.map((k) => <td key={k} style={{ ...cell, fontWeight: 600 }}>{x.colTotals.get(k)}</td>)}
            <td style={{ ...cell, fontWeight: 600 }}>{x.total}</td>
          </tr>
        </tfoot>
      </table>
      {p.hasMore && <AButton {...p.rr.more} onClick={p.loadMore} style={{ marginTop: 8 }}>{t("more")}</AButton>}
    </div>
  );
}

/** A period's presets: this week (from Monday), last week, the months, the quarters and the year, in the user's zone. */
export function presets(now: Dayjs): { key: string; from: Dayjs; to: Dayjs }[] {
  const day = now.startOf("day");
  const monday = day.subtract((day.day() + 6) % 7, "day");
  const month = day.startOf("month");
  const quarter = month.subtract(month.month() % 3, "month");
  return [
    { key: "thisWeek", from: monday, to: monday.add(6, "day") },
    { key: "lastWeek", from: monday.subtract(7, "day"), to: monday.subtract(1, "day") },
    { key: "thisMonth", from: month, to: month.endOf("month").startOf("day") },
    { key: "lastMonth", from: month.subtract(1, "month"), to: month.subtract(1, "day") },
    { key: "thisQuarter", from: quarter, to: quarter.add(3, "month").subtract(1, "day") },
    { key: "lastQuarter", from: quarter.subtract(3, "month"), to: quarter.subtract(1, "day") },
    { key: "thisYear", from: day.startOf("year"), to: day.endOf("year").startOf("day") },
  ];
}

const dateFormat = "YYYY-MM-DD";

function PeriodInput({ value, onChange, rr }: Any) {
  const t = useT();
  const v = value as { from?: string; to?: string } | undefined;
  const range: [Dayjs, Dayjs] | null = v?.from && v?.to ? [dayjs(v.from), dayjs(v.to)] : null;
  return (
    <DatePicker.RangePicker {...rr.root} value={range}
      presets={presets(dayjs()).map((p) => ({ label: t(p.key), value: [p.from, p.to] as [Dayjs, Dayjs] }))}
      onChange={(r) => onChange(r?.[0] && r?.[1] ? { from: r[0].format(dateFormat), to: r[1].format(dateFormat) } : undefined)} />
  );
}

function ExportButton(p: Any) {
  const t = useT();
  const format = String(p.format || "xlsx");
  return (
    <Flex {...p.rr.root} vertical gap={4} align="flex-start">
      <Filters filters={p.filters} />
      <AButton loading={p.loading} onClick={() => void p.download(format)} data-rr-format={format}>
        {p.caption ?? t("export")} ({format.toUpperCase()})
      </AButton>
      {p.errors?.map((e: Any, i: number) => <Typography.Text key={i} type="danger">{e.text ?? e.name}</Typography.Text>)}
    </Flex>
  );
}

export const analytics = { LineChart, BarChart, Funnel, PivotTable, PeriodInput, ExportButton };
