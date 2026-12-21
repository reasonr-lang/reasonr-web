// The app menu: groups, a search over the items, pins in the user's order.
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ScreenContext, type Item, type ScreenEnv } from "@reasonr/runtime";
import { primitives } from "@reasonr/std-ui";
import { matches } from "../src/navmenu";

const env = { manifest: { app: "Office" }, me: "u1", registry: primitives, view: {}, params: {}, states: {} } as unknown as ScreenEnv;

const link = (screen: string, label: string): Item => ({
  key: screen, label, screen, node: <a href={"/ui/Office/" + screen} data-rr={"link:" + screen}>{label}</a>,
});

const menu: Item[] = [
  link("BookRide", "Book a ride"),
  link("Board", "Dispatch board"),
  { key: "g1", label: "Reference data", primitive: "MenuGroup", params: { collapsed: true }, node: null,
    items: [link("Regions", "Regions"), link("Cities", "Cities"), link("VehicleClasses", "Vehicle classes")] },
];

function show() {
  const { Menu } = primitives;
  return render(<ScreenContext.Provider value={env}><Menu children={menu} /></ScreenContext.Provider>);
}

const q = (c: HTMLElement, rr: string) => c.querySelector(`[data-rr="${rr}"]`) as HTMLElement | null;
const shown = (c: HTMLElement) => [...c.querySelectorAll<HTMLAnchorElement>("a")].filter((a) => a.closest("[style*='display: none']") === null).map((a) => a.textContent);

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("menu", () => {
  it("a search matches every word as a word's start", () => {
    expect(matches("Vehicle classes", "veh cl")).toBe(true);
    expect(matches("Vehicle classes", "lass")).toBe(false);
    expect(matches("Dispatch board", "")).toBe(true);
  });

  it("a rarely used group starts collapsed and opens on a click", () => {
    const { container } = show();
    expect(shown(container)).toEqual(["Book a ride", "Dispatch board"]);
    fireEvent.click(q(container, "group:Reference data")!.querySelector("button")!);
    expect(shown(container)).toContain("Cities");
  });

  it("the search finds items in collapsed groups", () => {
    const { container } = show();
    fireEvent.change(q(container, "menu:search")!.querySelector("input") ?? q(container, "menu:search")!, { target: { value: "cit" } });
    expect([...q(container, "menu:found")!.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Cities"]);
  });

  it("pinned items come first, are kept for the user and reorder by dragging", () => {
    const { container, unmount } = show();
    fireEvent.click(q(container, "pin:Cities")!);
    fireEvent.click(q(container, "pin:Board")!);
    const pinned = () => [...q(container, "menu:pinned")!.querySelectorAll("a")].map((a) => a.textContent);
    expect(pinned()).toEqual(["Cities", "Dispatch board"]);
    const rows = q(container, "menu:pinned")!.querySelectorAll("[draggable]");
    fireEvent.dragStart(rows[1], { dataTransfer: { effectAllowed: "" } });
    fireEvent.drop(rows[0]);
    expect(pinned()).toEqual(["Dispatch board", "Cities"]);
    unmount();
    const again = show();
    expect([...q(again.container, "menu:pinned")!.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Dispatch board", "Cities"]);
  });
});
