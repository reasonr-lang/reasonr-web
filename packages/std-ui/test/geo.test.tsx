// Shapes on maps, clusters, and the typed inputs of plan 0033. jsdom has no
// WebGL, so the tests check the pure functions and the inputs.
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("maplibre-gl", () => ({ setWorkerUrl: () => {} }));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

import { ScreenContext, type ScreenEnv } from "@tycheg/reasonr-runtime";
import { primitives } from "@tycheg/reasonr-std-ui";
import { bounds, cells, edit, line, routes, zones } from "../src/geo";
import { days, hexColor, permissionTree, scopeLabel } from "../src/inputs";
import { cluster, type Point } from "../src/map";

const rr = (name: string) => ({ root: { "data-rr": name }, item: () => ({}), more: {} });

function env(manifest: Record<string, unknown> = {}): ScreenEnv {
  return {
    api: {}, manifest: { lang: "en", ...manifest },
    view: { types: { TripStatus: { values: ["booked", "riding", "done"] } } },
    registry: primitives, params: {}, states: {},
  } as unknown as ScreenEnv;
}

const show = (node: React.ReactNode, e = env()) => render(<ScreenContext.Provider value={e}>{node}</ScreenContext.Provider>);

describe("shapes", () => {
  const rows = [
    { name: "a", lats: [1, 2, 3], lons: [10, 20, 30] },
    { name: "b", lats: [1, null], lons: [10, 20] },
    { name: "c", lats: [95, 1], lons: [10, 20] },
  ];
  it("a line drops invalid points", () => {
    expect(line([1, "x", 95, 2], [10, 20, 30, 40])).toEqual([[10, 1], [40, 2]]);
  });
  it("routes need two points and keep the row's number", () => {
    const fc = routes(rows, (r) => r.lats, (r) => r.lons, (r) => r.name);
    expect(fc.features.map((f) => f.properties.row)).toEqual([0]);
    expect(fc.features[0].geometry.coordinates).toEqual([[10, 1], [20, 2], [30, 3]]);
  });
  it("zones are closed polygons of three points or more", () => {
    const fc = zones(rows, (r) => r.lats, (r) => r.lons);
    expect(fc.features).toHaveLength(1);
    const ring = (fc.features[0].geometry.coordinates as number[][][])[0];
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(bounds(fc)).toEqual([[10, 1], [30, 3]]);
  });
  it("cells are H3 hexagons shaded by their amount", () => {
    const fc = cells([{ c: "8928308280fffff", n: 4 }, { c: "nope", n: 1 }, { c: "8928308280bffff", n: 2 }], (r) => r.c, (r) => r.n);
    expect(fc.features.map((f) => f.properties.level)).toEqual([1, 0.5]);
    expect((fc.features[0].geometry.coordinates as number[][][])[0]).toHaveLength(7);
  });
  it("a polygon is drawn point by point, moved and cleared", () => {
    let p = edit(undefined, { add: [1, 2] });
    p = edit(p, { add: [3, 4] });
    p = edit(p, { move: 0, to: [5, 6] });
    expect(p).toEqual({ lats: [5, 3], lons: [6, 4] });
    expect(edit(p, { clear: true })).toEqual({ lats: [], lons: [] });
  });
});

describe("clusters", () => {
  it("points within a cell of the screen group", () => {
    const pts = [0, 10, 100].map((x) => ({ row: {}, lat: 0, lon: x, label: "" })) as Point[];
    const groups = cluster(pts, (p) => ({ x: p.lon, y: 0 }), 48);
    expect(groups.map((g) => g.length)).toEqual([2, 1]);
  });
});

describe("typed inputs", () => {
  it("permissions are a tree by context and type, with the groups first", () => {
    const tree = permissionTree(["Drivers.Driver.Suspend", "Drivers.Driver.Count", "Job.Close"], [{ name: "Drivers.DriverAdmin" }]);
    expect(tree.map((n) => n.title)).toEqual(["Permission groups", "Drivers", "Job"]);
    expect(tree[0].children![0]).toEqual({ key: "Drivers.DriverAdmin", title: "Drivers: driver admin" });
    expect(tree[1].children![0].children!.map((n) => n.key)).toEqual(["Drivers.Driver.Suspend", "Drivers.Driver.Count"]);
  });

  it("a group with a title shows what it gives", () => {
    const tree = permissionTree([], [{ name: "Drivers.DriverAdmin", title: "Manage drivers" }]);
    expect(tree[0].children![0]).toEqual({ key: "Drivers.DriverAdmin", title: "Manage drivers" });
  });

  it("a permission tree names types and methods in words", () => {
    const tree = permissionTree(["Fleet.VehicleMake.UpdateContacts"], []);
    expect(tree[0].children![0].title).toBe("Vehicle make");
    expect(tree[0].children![0].children![0].title).toBe("Update contacts");
  });

  it("a role's permissions show the type and the method", () => {
    const { Items } = primitives;
    const { container } = show(<Items value={["Organization.Employee.UpdateContacts", "Organization.*"]} type="set<Permission>" rr={rr("perms")} />, env({}));
    expect(container.textContent).toBe("Employee: Update contactsOrganization.*");
  });

  it("a permission tree checks the role's permissions", () => {
    const { PermissionTree } = primitives;
    const onChange = vi.fn();
    const { container } = show(<PermissionTree value={["Job.Close"]} onChange={onChange} rr={rr("perms")} />,
      env({ permissions: ["Job.Close", "Job.Open"], permissionGroups: [] }));
    const checked = container.querySelectorAll(".ant-tree-checkbox-checked");
    expect(checked.length).toBeGreaterThan(0);
    fireEvent.click(container.querySelectorAll(".ant-tree-checkbox")[2]);
    expect(onChange).toHaveBeenCalled();
  });

  it("a scope input offers the model's scopes by name", () => {
    const { ScopeInput } = primitives;
    const onChange = vi.fn();
    const { container } = show(<ScopeInput value={["Drivers.AllDrivers"]} onChange={onChange} rr={rr("scopes")} />,
      env({ scopes: ["Drivers.AllDrivers", "Drivers.BaseDrivers"] }));
    expect(container.querySelector('[data-rr="scopes"]')!.textContent).toContain("Drivers: base drivers");
    fireEvent.click(container.querySelectorAll('[data-rr="scopes"] input[type="checkbox"]')[1]);
    expect(onChange).toHaveBeenLastCalledWith(["Drivers.AllDrivers", "Drivers.BaseDrivers"]);
    expect(scopeLabel("Fleet.BaseVehicles")).toBe("Fleet: base vehicles");
  });

  it("weekdays start on Monday", () => {
    expect(days("en")[0]).toBe("Mon");
    expect(days("en")[6]).toBe("Sun");
  });

  it("a week schedule adds a slot after the last day", () => {
    const { WeekScheduleInput } = primitives;
    const onChange = vi.fn();
    const { container } = show(<WeekScheduleInput value={[{ day: 1, from: "09:00:00", to: "18:00:00" }]} onChange={onChange} rr={rr("week")} />);
    fireEvent.click(container.querySelector("[data-rr-add]")!);
    expect(onChange).toHaveBeenLastCalledWith([{ day: 1, from: "09:00:00", to: "18:00:00" }, { day: 2, from: "09:00:00", to: "18:00:00" }]);
  });

  it("money shows its currency and gives a decimal string", () => {
    const { MoneyInput } = primitives;
    const onChange = vi.fn();
    const { container } = show(<MoneyInput value="12.5" currency="EUR" onChange={onChange} rr={rr("money")} />);
    expect(container.textContent).toContain("€");
    fireEvent.change(container.querySelector("input")!, { target: { value: "20" } });
    expect(onChange).toHaveBeenLastCalledWith("20");
  });

  it("a timestamp shows in a zone", () => {
    const { DateTime } = primitives;
    const { container } = show(<DateTime value="2026-06-01T10:00:00Z" zone="Asia/Tokyo" rr={rr("t")} />);
    expect(container.textContent).toContain("7:00");
  });

  it("a table row has a tone by its state", () => {
    const { Table } = primitives;
    const page = { items: [{ s: "booked" }, { s: "done" }], next: null };
    const { container } = show(<Table data={page} columns={[]} tone={(r: { s: string }) => r.s} rr={{ ...rr("tbl"), item: () => ({ "data-row": 1 }) }} />);
    const shadows = [...container.querySelectorAll("tr[data-row]")].map((r) => (r as HTMLElement).style.boxShadow);
    expect(shadows).toHaveLength(2);
    expect(shadows[0]).not.toBe(shadows[1]);
  });
});

describe("colors", () => {
  it("a hex code is #RRGGBB, upper case", () => {
    expect(hexColor(" #1677ff ")).toBe("#1677FF");
    expect(hexColor("#fff")).toBeUndefined();
    expect(hexColor("blue")).toBeUndefined();
  });

  it("Color shows the code with its swatch; other text without one", () => {
    const { Color } = primitives;
    const a = show(<Color value="#1677FF" rr={rr("Color")} />);
    expect(a.container.textContent).toBe("#1677FF");
    expect((a.container.querySelector("[data-rr-swatch]") as HTMLElement).style.background).toBe("rgb(22, 119, 255)");
    const b = show(<Color value="silver" rr={rr("Color")} />);
    expect(b.container.textContent).toBe("silver");
    expect(b.container.querySelector("[data-rr-swatch]")).toBeNull();
  });

  it("ColorInput shows the chosen code", () => {
    const { ColorInput } = primitives;
    const { container } = show(<ColorInput value="#52C41A" onChange={() => {}} rr={rr("ColorInput")} />);
    expect(container.textContent?.toUpperCase()).toContain("52C41A");
  });
});
