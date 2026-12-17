// The primitives of reports (plan 0047): charts, the funnel, the pivot
// table, the period and the download.
import { fireEvent, render, waitFor } from "@testing-library/react";
import dayjs from "dayjs";
import { describe, expect, it, vi } from "vitest";
import { ScreenContext, type ScreenEnv } from "@tycheg/reasonr-runtime";
import { primitives } from "@tycheg/reasonr-std-ui";
import { cross, num, pivot, presets } from "../src/analytics";

const rr = (name: string) => ({ root: { "data-rr": name }, item: () => ({}), more: { "data-rr": name + ".more" } });

function env(): ScreenEnv {
  return { api: {}, view: { types: {} }, registry: primitives, manifest: {}, params: {}, states: {} } as unknown as ScreenEnv;
}

function show(node: React.ReactNode) {
  return render(<ScreenContext.Provider value={env()}>{node}</ScreenContext.Provider>);
}

/** field is an accessor as the runtime passes it: with its path. */
const field = (path: string) => Object.assign((r: any) => r[path], { field: path });

const days = [
  { day: "2026-12-01", classCode: "economy", rides: 4, fares: "40.50" },
  { day: "2026-12-01", classCode: "comfort", rides: 1, fares: "20.00" },
  { day: "2026-12-02", classCode: "economy", rides: 2, fares: "18.00" },
];

describe("report helpers", () => {
  it("sums the series by x in the order x first comes", () => {
    const series = [{ name: "rides", get: field("rides") }, { name: "fares", get: field("fares") }];
    expect(pivot(days, field("day"), series)).toEqual({ xs: ["2026-12-01", "2026-12-02"], values: [[5, 2], [60.5, 18]] });
    expect([num("1.5"), num(null), num("x")]).toEqual([1.5, 0, 0]);
  });

  it("crosses rows and columns with the totals", () => {
    const x = cross(days, field("day"), field("classCode"), field("rides"));
    expect(x.lines).toEqual(["2026-12-01", "2026-12-02"]);
    expect(x.cols).toEqual(["economy", "comfort"]);
    expect([x.cell("2026-12-02", "comfort"), x.cell("2026-12-01", "comfort")]).toEqual([undefined, 1]);
    expect([x.lineTotals.get("2026-12-01"), x.colTotals.get("economy"), x.total]).toEqual([5, 6, 7]);
  });

  it("presets start the week on Monday and the quarter on its first month", () => {
    const p = Object.fromEntries(presets(dayjs("2026-12-17")).map((x) => [x.key, [x.from.format("YYYY-MM-DD"), x.to.format("YYYY-MM-DD")]]));
    expect(p.thisWeek).toEqual(["2026-12-14", "2026-12-20"]);
    expect(p.lastWeek).toEqual(["2026-12-07", "2026-12-13"]);
    expect(p.lastMonth).toEqual(["2026-11-01", "2026-11-30"]);
    expect(p.thisQuarter).toEqual(["2026-10-01", "2026-12-31"]);
    expect(p.lastQuarter).toEqual(["2026-07-01", "2026-09-30"]);
    expect(p.thisYear).toEqual(["2026-01-01", "2026-12-31"]);
  });
});

describe("charts", () => {
  it("a line chart draws a point per x and series, named by the fields", () => {
    const { LineChart } = primitives;
    const { container } = show(<LineChart data={{ items: days, next: null }} x={field("day")} y={field("rides")} y2={field("fares")}
      hasMore={false} loading={false} loadMore={() => {}} rr={rr("line")} />);
    const points = [...container.querySelectorAll('[data-rr="line"] g[data-rr-series="rides"] circle')];
    expect(points.map((c) => [c.getAttribute("data-x"), c.getAttribute("data-value")])).toEqual([["2026-12-01", "5"], ["2026-12-02", "2"]]);
    expect([...container.querySelectorAll('[data-rr="line"] div[data-rr-series]')].map((e) => e.textContent)).toEqual(["rides", "fares"]);
  });

  it("a chart reads every page of its period", async () => {
    const { BarChart } = primitives;
    const loadMore = vi.fn();
    const props = { x: field("day"), y: field("rides"), loading: false, loadMore, rr: rr("bars") };
    const { rerender } = show(<BarChart {...props} data={{ items: days.slice(0, 2), next: "c1" }} hasMore />);
    await waitFor(() => expect(loadMore).toHaveBeenCalledTimes(1));
    rerender(<ScreenContext.Provider value={env()}><BarChart {...props} data={{ items: days, next: null }} hasMore={false} /></ScreenContext.Provider>);
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it("stacked bars put the series of an x in one column", () => {
    const { BarChart } = primitives;
    const { container } = show(<BarChart data={days} x={field("day")} y={field("rides")} y2={field("fares")} stacked
      hasMore={false} loading={false} loadMore={() => {}} rr={rr("bars")} />);
    const rects = [...container.querySelectorAll('[data-rr="bars"] rect[data-x="2026-12-01"]')];
    expect(rects.map((r) => r.getAttribute("x"))).toEqual([rects[0].getAttribute("x"), rects[0].getAttribute("x")]);
    expect(rects.map((r) => r.getAttribute("data-value"))).toEqual(["5", "60.5"]);
  });

  it("a funnel shows each stage's share of the first", () => {
    const { Funnel } = primitives;
    const stages = [{ stage: "booked", n: 10 }, { stage: "assigned", n: 8 }, { stage: "completed", n: 5 }];
    const { container } = show(<Funnel data={stages} stage={field("stage")} amount={field("n")}
      hasMore={false} loading={false} loadMore={() => {}} rr={rr("funnel")} />);
    const meters = [...container.querySelectorAll('[data-rr="funnel"] [role="meter"]')];
    expect(meters.map((m) => m.getAttribute("aria-valuenow"))).toEqual(["10", "8", "5"]);
    expect(container.textContent).toContain("5 · 50%");
  });
});

describe("pivot table", () => {
  it("shows the crossings and the totals, and more rows on demand", () => {
    const { PivotTable } = primitives;
    const loadMore = vi.fn();
    const { container } = show(<PivotTable data={{ items: days, next: "c1" }} rows={field("day")} columns={field("classCode")} amount={field("rides")}
      hasMore loading={false} loadMore={loadMore} rr={rr("pivot")} />);
    const line = (k: string) => [...container.querySelectorAll(`[data-rr-line="${k}"] td`)].map((c) => c.textContent);
    expect(line("2026-12-01")).toEqual(["4", "1", "5"]);
    expect(line("2026-12-02")).toEqual(["2", "", "2"]);
    expect(line("total")).toEqual(["6", "1", "7"]);
    fireEvent.click(container.querySelector('[data-rr="pivot.more"]')!);
    expect(loadMore).toHaveBeenCalled();
  });
});

describe("period and download", () => {
  it("a period shows its dates", () => {
    const { PeriodInput } = primitives;
    const { container } = show(<PeriodInput value={{ from: "2026-12-01", to: "2026-12-31" }} onChange={() => {}} rr={rr("period")} />);
    const inputs = [...container.querySelectorAll("input")].map((i) => i.value);
    expect(inputs).toEqual(["2026-12-01", "2026-12-31"]);
  });

  it("a period's preset sets from and to", async () => {
    const { PeriodInput } = primitives;
    const onChange = vi.fn();
    const { container } = show(<PeriodInput onChange={onChange} rr={rr("period")} />);
    fireEvent.mouseDown(container.querySelector("input")!);
    fireEvent.click(container.querySelector("input")!);
    const preset = await waitFor(() => {
      const li = [...document.querySelectorAll(".ant-picker-presets li")].find((e) => e.textContent === "Last month");
      expect(li).toBeTruthy();
      return li!;
    });
    fireEvent.click(preset);
    const now = dayjs().startOf("month");
    expect(onChange).toHaveBeenCalledWith({ from: now.subtract(1, "month").format("YYYY-MM-DD"), to: now.subtract(1, "day").format("YYYY-MM-DD") });
  });

  it("the download asks for its format and shows a rejection", () => {
    const { ExportButton } = primitives;
    const download = vi.fn(async () => {});
    const { container } = show(<ExportButton download={download} format="csv" loading={false}
      errors={[{ name: "tooHeavy", text: "The report is too heavy" }]} rr={rr("export")} />);
    fireEvent.click(container.querySelector('[data-rr="export"] button')!);
    expect(download).toHaveBeenCalledWith("csv");
    expect(container.textContent).toContain("Download (CSV)");
    expect(container.textContent).toContain("The report is too heavy");
  });
});
