// Map is a map of a query's rows on MapLibre GL (plan 0033, W3): a marker per
// row at its position, captioned; the tiles come from the app manifest.
import { maplibregl } from "./maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useScreen, useT, type MapTiles, type Page } from "@reasonr/runtime";
import { Button as AButton, theme as antTheme } from "antd";
import { useTheme } from "./theme";

type Any = Record<string, any>;

/** The tiles when the manifest names none: OpenStreetMap's. */
export const defaultTiles: MapTiles = {
  tiles: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution: "© OpenStreetMap contributors",
};

/** rasterStyle is a MapLibre style of one raster tile source. */
export function rasterStyle(t: MapTiles): maplibregl.StyleSpecification {
  return {
    version: 8,
    sources: { tiles: { type: "raster", tiles: [t.tiles ?? defaultTiles.tiles!], tileSize: 256, attribution: t.attribution } },
    layers: [{ id: "tiles", type: "raster", source: "tiles" }],
  };
}

/**
 * mapStyle is the map's style from the manifest: the MapLibre style it
 * names (the dark one in the dark theme), else its raster tiles.
 */
export function mapStyle(t: MapTiles, dark: boolean): string | maplibregl.StyleSpecification {
  if (t.style) return dark && t.styleDark ? t.styleDark : t.style;
  return rasterStyle(t);
}

export interface Point {
  row: Any;
  lat: number;
  lon: number;
  label: string;
}

/** points are the rows with a position on the earth, in order. */
export function points(data: unknown, lat: (r: Any) => unknown, lon: (r: Any) => unknown, label?: (r: Any) => unknown): Point[] {
  const rows = (Array.isArray(data) ? data : ((data as Page<Any> | undefined)?.items ?? [])) as Any[];
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? NaN : Number(v));
  return rows
    .map((row) => ({ row, lat: num(lat(row)), lon: num(lon(row)), label: label ? String(label(row) ?? "") : "" }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180);
}

/**
 * cluster groups the points that lie within cell pixels of each other on
 * the screen (project gives a point's pixel), in the points' order.
 */
export function cluster(pts: Point[], project: (p: Point) => { x: number; y: number }, cell = 48): Point[][] {
  const byCell = new globalThis.Map<string, Point[]>();
  for (const pt of pts) {
    const at = project(pt);
    const k = Math.floor(at.x / cell) + ":" + Math.floor(at.y / cell);
    const g = byCell.get(k);
    if (g) g.push(pt);
    else byCell.set(k, [pt]);
  }
  return [...byCell.values()];
}

export function Map(p: Any) {
  const { manifest } = useScreen();
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const height = useFill(box, !!p.fill);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const tiles = manifest?.map ?? defaultTiles;
  const { dark } = useTheme();
  const pts = points(p.data, p.lat, p.lon, p.label);
  const key = JSON.stringify(pts.map((x) => [x.lat, x.lon, x.label]));

  useEffect(() => {
    if (!box.current) return;
    const m = new maplibregl.Map({ container: box.current, style: mapStyle(tiles, dark), center: [0, 0], zoom: 1 });
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      markers.current = [];
    };
  }, [tiles.tiles, tiles.attribution, tiles.style, tiles.styleDark, dark]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const place = () => {
      for (const mk of markers.current) mk.remove();
      const groups = p.cluster ? cluster(pts, (pt) => m.project([pt.lon, pt.lat])) : pts.map((pt) => [pt]);
      markers.current = groups.map((g) => {
        if (g.length > 1) {
          // A cluster: its count, and a click zooms into it.
          const el = document.createElement("div");
          el.textContent = String(g.length);
          el.dataset.rrCluster = String(g.length);
          Object.assign(el.style, { width: "32px", height: "32px", borderRadius: "16px", background: "#1677ff", color: "#fff",
            display: "flex", alignItems: "center", justifyContent: "center", font: "600 13px system-ui", cursor: "pointer" });
          const b = new maplibregl.LngLatBounds();
          for (const pt of g) b.extend([pt.lon, pt.lat]);
          el.addEventListener("click", () => m.fitBounds(b, { padding: 64, maxZoom: 18 }));
          return new maplibregl.Marker({ element: el }).setLngLat(b.getCenter()).addTo(m);
        }
        const pt = g[0];
        const mk = new maplibregl.Marker().setLngLat([pt.lon, pt.lat]);
        if (pt.label) mk.setPopup(new maplibregl.Popup({ offset: 24 }).setText(pt.label));
        const el = mk.getElement();
        el.title = pt.label;
        if (p.onOpen) el.addEventListener("dblclick", () => p.onOpen(pt.row));
        return mk.addTo(m);
      });
    };
    if (pts.length > 0) {
      const b = new maplibregl.LngLatBounds();
      for (const pt of pts) b.extend([pt.lon, pt.lat]);
      m.fitBounds(b, { padding: 48, maxZoom: 15, duration: 0 });
    }
    place();
    if (!p.cluster) return;
    m.on("moveend", place);
    return () => void m.off("moveend", place);
  }, [key, p.cluster]);

  // MapLibre measures its container: it redraws at a new height.
  useEffect(() => void (p.fill && map.current?.resize()), [height, p.fill]);

  return (
    <div {...p.rr.root}>
      <PopupTheme />
      <div ref={box} style={{ height, width: "100%", borderRadius: 8, overflow: "hidden" }} role="region" aria-label={p.caption ?? "map"} />
      {p.hasMore && <AButton style={{ marginTop: 8 }} {...p.rr.more} onClick={p.loadMore}>{t("more")}</AButton>}
    </div>
  );
}

/**
 * useFill is the map's height: 360 px, or with fill the rest of the window
 * below the map's top, at least 360 px; the map follows the window's size.
 */
function useFill(box: RefObject<HTMLDivElement | null>, fill: boolean): number {
  const [h, setH] = useState(360);
  useEffect(() => {
    if (!fill || !box.current) return;
    const fit = () => {
      const el = box.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      // The shell's padding below the content, and a phone's tab bar.
      const below = window.innerWidth < 768 ? 84 : 24;
      setH(Math.max(360, Math.round(window.innerHeight - top - below)));
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, [box, fill]);
  return h;
}

/** PopupTheme colors the markers' popups by the theme: text on a light popup stays readable in dark mode. */
function PopupTheme() {
  const { token } = antTheme.useToken();
  return (
    <style>{`.maplibregl-popup-content { background: ${token.colorBgElevated}; color: ${token.colorText};
      box-shadow: ${token.boxShadowSecondary}; border-radius: ${token.borderRadius}px; font: 13px/18px ${token.fontFamily}; }
      .maplibregl-popup-close-button { color: ${token.colorTextSecondary}; }
      .maplibregl-popup-anchor-bottom .maplibregl-popup-tip { border-top-color: ${token.colorBgElevated}; }
      .maplibregl-popup-anchor-top .maplibregl-popup-tip { border-bottom-color: ${token.colorBgElevated}; }
      .maplibregl-popup-anchor-left .maplibregl-popup-tip { border-right-color: ${token.colorBgElevated}; }
      .maplibregl-popup-anchor-right .maplibregl-popup-tip { border-left-color: ${token.colorBgElevated}; }`}</style>
  );
}
