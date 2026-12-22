// The shapes on a map and the polygon editor on a stand-in of MapLibre: jsdom
// has no WebGL, so the map records its sources, layers, bounds and handlers.
import { act, fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// The stand-ins are made before the mocks (vi.mock is hoisted).
const { FakeMap, FakeMarker, maps, markers } = vi.hoisted(() => {
  const maps: any[] = [];
  const markers: any[] = [];
  class FakeMap {
    sources = new Map<string, { data: unknown; setData: (d: unknown) => void }>();
    layers: { id: string; type: string }[] = [];
    bounds: unknown[] = [];
    handlers = new Map<string, ((e: unknown) => void)[]>();
    removed = false;
    constructor(public opts: unknown) {
      maps.push(this);
    }
    on(event: string, a: unknown, b?: unknown) {
      const key = typeof a === "string" ? event + ":" + a : event;
      const fn = (typeof a === "string" ? b : a) as (e: unknown) => void;
      this.handlers.set(key, [...(this.handlers.get(key) ?? []), fn]);
    }
    off(event: string, a: unknown, b?: unknown) {
      const key = typeof a === "string" ? event + ":" + a : event;
      const fn = typeof a === "string" ? b : a;
      this.handlers.set(key, (this.handlers.get(key) ?? []).filter((h) => h !== fn));
    }
    fire(key: string, e: unknown = {}) {
      for (const h of this.handlers.get(key) ?? []) h(e);
    }
    getSource(id: string) {
      return this.sources.get(id);
    }
    addSource(id: string, spec: { data: unknown }) {
      const src = { data: spec.data, setData: (d: unknown) => { src.data = d; } };
      this.sources.set(id, src);
    }
    addLayer(l: { id: string; type: string }) {
      this.layers.push(l);
    }
    fitBounds(b: unknown) {
      this.bounds.push(b);
    }
    remove() {
      this.removed = true;
    }
  }

  class FakeMarker {
    at: [number, number] = [0, 0];
    handlers = new Map<string, () => void>();
    removed = false;
    constructor() {
      markers.push(this);
    }
    setLngLat(at: [number, number]) {
      this.at = at;
      return this;
    }
    addTo() {
      return this;
    }
    on(event: string, fn: () => void) {
      this.handlers.set(event, fn);
    }
    getLngLat() {
      return { lng: this.at[0], lat: this.at[1] };
    }
    remove() {
      this.removed = true;
    }
  }
  return { FakeMap, FakeMarker, maps: maps as InstanceType<typeof FakeMap>[], markers: markers as InstanceType<typeof FakeMarker>[] };
});

vi.mock("../src/maplibre", () => ({ maplibregl: { Map: FakeMap, Marker: FakeMarker } }));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

import { ScreenContext, type ScreenEnv } from "@reasonr/runtime";
import { primitives } from "@reasonr/std-ui";
import { CellMap, PolygonEditor, RouteMap, ZoneMap } from "../src/geo";

const rr = { root: { "data-rr": "map" }, item: () => ({}), more: {} };
const env = { api: {}, manifest: { lang: "en" }, view: {}, registry: primitives, params: {}, states: {} } as unknown as ScreenEnv;
const show = (node: React.ReactNode) => render(<ScreenContext.Provider value={env}>{node}</ScreenContext.Provider>);
const last = () => maps[maps.length - 1];

describe("shape maps", () => {
  const rows = [{ name: "a", lats: [1, 2, 3], lons: [10, 20, 30] }, { name: "b", lats: [4, 5, 6], lons: [40, 50, 60] }];
  const lats = (r: Record<string, unknown>) => r.lats;
  const lons = (r: Record<string, unknown>) => r.lons;

  it("a route map draws the rows' lines once loaded, fits them and opens a row on a double click", () => {
    const onOpen = vi.fn();
    const { container, rerender, unmount } = show(<RouteMap data={rows} lats={lats} lons={lons} onOpen={onOpen} rr={rr} />);
    const m = last();
    expect(m.layers).toHaveLength(0); // not before the map loads
    act(() => m.fire("load"));
    expect(m.layers.map((l) => l.id)).toEqual(["line"]);
    expect(m.bounds).toEqual([[[10, 1], [60, 6]]]);
    expect(container.querySelector('[data-shapes="2"]')).not.toBeNull();
    m.fire("dblclick:line", { features: [{ properties: { row: 1 } }] });
    expect(onOpen).toHaveBeenCalledWith(rows[1]);
    m.fire("dblclick:line", { features: [] });
    expect(onOpen).toHaveBeenCalledTimes(1);
    // new rows: the same source, its data replaced
    rerender(<ScreenContext.Provider value={env}><RouteMap data={rows.slice(0, 1)} lats={lats} lons={lons} onOpen={onOpen} rr={rr} /></ScreenContext.Provider>);
    expect(m.layers).toHaveLength(1);
    expect((m.sources.get("rows")!.data as { features: unknown[] }).features).toHaveLength(1);
    unmount();
    expect(m.removed).toBe(true);
  });

  it("a zone map fills the polygons; a cell map shades the hexagons by their amount", () => {
    show(<ZoneMap data={rows} lats={lats} lons={lons} rr={rr} />);
    act(() => last().fire("load"));
    expect(last().layers.map((l) => l.id)).toEqual(["fill", "outline"]);
    show(<CellMap data={[{ c: "8928308280fffff", n: 4 }]} cell={(r: Record<string, unknown>) => r.c} amount={(r: Record<string, unknown>) => r.n} rr={rr} />);
    act(() => last().fire("load"));
    expect(last().layers.map((l) => l.id)).toEqual(["fill", "outline"]);
    expect(last().bounds).toHaveLength(1);
  });

  it("more rows load on More", () => {
    const loadMore = vi.fn();
    const { getByText } = show(<RouteMap data={rows} lats={lats} lons={lons} hasMore loadMore={loadMore} rr={rr} />);
    fireEvent.click(getByText("More"));
    expect(loadMore).toHaveBeenCalled();
  });
});

describe("PolygonEditor", () => {
  it("a click adds a point, a point drags, Clear starts over", () => {
    const onChange = vi.fn();
    const value = { lats: [1, 2, 3], lons: [10, 20, 30] };
    const { getByText } = show(<PolygonEditor value={value} onChange={onChange} rr={rr} />);
    const m = last();
    act(() => m.fire("load"));
    expect(m.layers.map((l) => l.id)).toEqual(["polygon"]);
    const mine = markers.slice(-3);
    expect(mine.map((k) => k.at)).toEqual([[10, 1], [20, 2], [30, 3]]);
    m.fire("click", { lngLat: { lat: 4, lng: 40 } });
    expect(onChange).toHaveBeenLastCalledWith({ lats: [1, 2, 3, 4], lons: [10, 20, 30, 40] });
    mine[1].at = [25, 2.5];
    mine[1].handlers.get("dragend")!();
    expect(onChange).toHaveBeenLastCalledWith({ lats: [1, 2.5, 3], lons: [10, 25, 30] });
    fireEvent.click(getByText("Clear"));
    expect(onChange).toHaveBeenLastCalledWith({ lats: [], lons: [] });
  });

  it("a new polygon replaces the markers and the source's data", () => {
    const { rerender } = show(<PolygonEditor value={{ lats: [1, 2, 3], lons: [10, 20, 30] }} onChange={vi.fn()} rr={rr} />);
    const m = last();
    act(() => m.fire("load"));
    const before = markers.slice(-3);
    rerender(<ScreenContext.Provider value={env}><PolygonEditor value={{ lats: [5, 6, 7, 8], lons: [50, 60, 70, 80] }} onChange={vi.fn()} rr={rr} /></ScreenContext.Provider>);
    expect(before.every((k) => k.removed)).toBe(true);
    expect(markers.slice(-4).map((k) => k.at[1])).toEqual([5, 6, 7, 8]);
    expect(m.layers).toHaveLength(1);
  });
});
