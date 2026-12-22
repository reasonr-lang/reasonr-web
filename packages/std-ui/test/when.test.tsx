// WhenInput: now or a later time on a 15-minute step, the past left out.
// OpenAs: a button opening an app acting as the user of its row.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScreenContext, type ScreenEnv } from "@reasonr/runtime";
import { primitives } from "@reasonr/std-ui";
import { firstSlot, slots } from "../src/when";

describe("WhenInput", () => {
  it("the first time offered is at least 15 minutes ahead, on the step", () => {
    expect(firstSlot(new Date(2026, 11, 5, 14, 7, 30)).toString()).toBe(new Date(2026, 11, 5, 14, 30).toString());
    expect(firstSlot(new Date(2026, 11, 5, 14, 0)).toString()).toBe(new Date(2026, 11, 5, 14, 15).toString());
    expect(firstSlot(new Date(2026, 11, 5, 14, 7), 30).toString()).toBe(new Date(2026, 11, 5, 14, 45).toString());
  });

  it("today offers the times left; another day all of them", () => {
    const now = new Date(2026, 11, 5, 23, 10);
    expect(slots(new Date(2026, 11, 5), now).map((d) => d.getHours() + ":" + d.getMinutes())).toEqual(["23:30", "23:45"]);
    expect(slots(new Date(2026, 11, 6), now)).toHaveLength(96);
  });
});

describe("OpenAs", () => {
  const rr = { root: {} } as never;
  const env = { api: { base: "" }, manifest: { lang: "en" }, view: { screen: "S" }, registry: primitives, params: {}, states: {} } as unknown as ScreenEnv;
  const row = { riderId: "r1", riderName: "Sophia Reed" };
  const field = (f: string) => (r: Record<string, unknown>) => r[f];

  it("opens the app in a new tab acting as the user of the row", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const P = primitives.OpenAs as (p: Record<string, unknown>) => React.ReactNode;
    render(<ScreenContext.Provider value={env}><P data={row} inApp="Rider" user={field("riderId")} label={field("riderName")} rr={rr} /></ScreenContext.Provider>);
    fireEvent.click(screen.getByRole("button", { name: /Open in Rider as Sophia Reed/ }));
    expect(open).toHaveBeenCalledWith("/ui/Rider/#as=r1&label=Sophia+Reed", "_blank");
    open.mockRestore();
  });

  it("shows nothing before the row is there", () => {
    const P = primitives.OpenAs as (p: Record<string, unknown>) => React.ReactNode;
    const { container } = render(<ScreenContext.Provider value={env}><P inApp="Rider" user={field("riderId")} rr={rr} /></ScreenContext.Provider>);
    expect(container.textContent).toBe("");
  });
});

describe("WhenInput's form", () => {
  const rr = { root: {} } as never;
  const env = { api: { base: "" }, manifest: { lang: "en" }, view: { screen: "S" }, registry: primitives, params: {}, states: {} } as unknown as ScreenEnv;
  const P = primitives.WhenInput as (p: Record<string, unknown>) => React.ReactNode;
  const at = (days: number, h: number, m: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(h, m, 0, 0);
    return d;
  };
  const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");

  it("is now when empty; later picks the first time half an hour ahead", () => {
    const onChange = vi.fn();
    render(<ScreenContext.Provider value={env}><P onChange={onChange} rr={rr} /></ScreenContext.Provider>);
    expect(screen.queryByText("Tomorrow")).toBeNull();
    fireEvent.click(screen.getByText("Later"));
    const v = new Date(onChange.mock.calls[0][0]);
    expect(v.getTime() - Date.now()).toBeGreaterThanOrEqual(29 * 60_000);
    expect(v.getMinutes() % 15).toBe(0);
    fireEvent.click(screen.getByText("Now"));
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  it("a time given shows its day and its time; another day keeps the time", async () => {
    const onChange = vi.fn();
    const tomorrow = at(1, 10, 30);
    const { container } = render(<ScreenContext.Provider value={env}><P value={iso(tomorrow)} onChange={onChange} rr={rr} /></ScreenContext.Provider>);
    expect(screen.getByText("Tomorrow")).toBeTruthy();
    expect(container.textContent).toMatch(/10:30/);
    // the day's select: the third day, the same time
    fireEvent.mouseDown(container.querySelectorAll(".ant-select")[0]);
    await waitFor(() => expect(document.querySelectorAll(".ant-select-item-option").length).toBeGreaterThan(2));
    fireEvent.click(document.querySelectorAll(".ant-select-item-option")[2]);
    const picked = new Date(onChange.mock.calls.at(-1)![0]);
    expect(picked.getDate()).toBe(at(2, 10, 30).getDate());
    expect(picked.getHours()).toBe(10);
    expect(picked.getMinutes()).toBe(30);
  });

  it("a time beyond the days offered stays offered", () => {
    const far = at(30, 9, 0);
    const { container } = render(<ScreenContext.Provider value={env}><P value={iso(far)} onChange={vi.fn()} rr={rr} /></ScreenContext.Provider>);
    expect(container.textContent).toMatch(/9:00/);
  });
});

describe("With", () => {
  it("shows the nodes inside", () => {
    const P = primitives.With as (p: Record<string, unknown>) => React.ReactNode;
    const { container } = render(<P children={[{ key: "a", node: <span>one</span> }, { key: "b", node: <span>two</span> }]} />);
    expect(container.textContent).toBe("onetwo");
    expect(render(<P />).container.textContent).toBe("");
  });
});
