// WhenInput: now or a later time on a 15-minute step, the past left out.
// OpenAs: a button opening an app acting as the user of its row.
import { fireEvent, render, screen } from "@testing-library/react";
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
