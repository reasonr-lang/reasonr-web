// Map: a marker per row with a position, the tiles from the manifest. jsdom
// has no WebGL, so MapLibre is replaced by a recorder.
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const made = vi.hoisted(() => ({ maps: [] as any[], markers: [] as any[] }));

vi.mock("maplibre-gl", () => {
  class Map {
    opts: any;
    bounds: any;
    constructor(opts: any) {
      this.opts = opts;
      made.maps.push(this);
    }
    fitBounds(b: any) {
      this.bounds = b;
    }
    remove() {}
  }
  class Marker {
    at: any;
    popup: any;
    el = document.createElement("div");
    setLngLat(at: any) {
      this.at = at;
      return this;
    }
    setPopup(p: any) {
      this.popup = p;
      return this;
    }
    getElement() {
      return this.el;
    }
    addTo() {
      made.markers.push(this);
      return this;
    }
    remove() {}
  }
  class Popup {
    text = "";
    setText(t: string) {
      this.text = t;
      return this;
    }
  }
  class LngLatBounds {
    pts: any[] = [];
    extend(p: any) {
      this.pts.push(p);
    }
  }
  return { Map, Marker, Popup, LngLatBounds, setWorkerUrl: () => {} };
});
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

import { ScreenContext, type ScreenEnv } from "@reasonr/runtime";
import { Map, points, rasterStyle } from "../src/map";

describe("map", () => {
  it("keeps the rows with a position", () => {
    const rows = [{ n: "a", la: "30.27", lo: "-97.74" }, { n: "b", la: null, lo: 1 }, { n: "c", la: 95, lo: 0 }];
    const got = points({ items: rows }, (r) => r.la, (r) => r.lo, (r) => r.n);
    expect(got.map((p) => [p.label, p.lat, p.lon])).toEqual([["a", 30.27, -97.74]]);
  });

  it("shows a marker per row on the manifest's tiles", () => {
    const env = { manifest: { map: { tiles: "https://t.example/{z}/{x}/{y}.png", attribution: "Example" } }, view: {} } as unknown as ScreenEnv;
    const rows = [{ driver: "Ann", lat: 30.27, lon: -97.74 }, { driver: "Bob", lat: 30.3, lon: -97.7 }];
    render(
      <ScreenContext.Provider value={env}>
        <Map data={rows} lat={(r: any) => r.lat} lon={(r: any) => r.lon} label={(r: any) => r.driver} rr={{ root: {}, more: {} }} />
      </ScreenContext.Provider>,
    );
    expect(made.maps).toHaveLength(1);
    expect(made.maps[0].opts.style).toEqual(rasterStyle({ tiles: "https://t.example/{z}/{x}/{y}.png", attribution: "Example" }));
    expect(made.markers.map((m) => [m.at, m.popup.text, m.el.title])).toEqual([
      [[-97.74, 30.27], "Ann", "Ann"],
      [[-97.7, 30.3], "Bob", "Bob"],
    ]);
    expect(made.maps[0].bounds.pts).toHaveLength(2);
  });
});
