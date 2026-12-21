// Shapes on a map (plan 0033, W3): routes, zones, H3 cells and a polygon
// editor, on MapLibre GL with the tiles of the app manifest. The rows become
// GeoJSON, so the shapes are pure functions of the data.
import { maplibregl } from "./maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { cellToBoundary, isValidCell } from "h3-js";
import { useEffect, useRef, useState } from "react";
import { useScreen, useT, type Page } from "@reasonr/runtime";
import { Button as AButton, Space, theme as antTheme } from "antd";
import { defaultTiles, mapStyle } from "./map";
import { useTheme } from "./theme";

type Any = Record<string, any>;
type Ring = [number, number][]; // [lon, lat], as GeoJSON

/** Shapes are GeoJSON features of rows: properties.row is the row's number. */
export interface Shapes {
  type: "FeatureCollection";
  features: { type: "Feature"; id: number; properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }[];
}

function rowsOf(data: unknown): Any[] {
  return (Array.isArray(data) ? data : ((data as Page<Any> | undefined)?.items ?? [])) as Any[];
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? NaN : Number(v));

/** line is the points of two lists of latitudes and longitudes, [lon, lat], dropping invalid ones. */
export function line(lats: unknown, lons: unknown): Ring {
  const a = (Array.isArray(lats) ? lats : []) as unknown[];
  const b = (Array.isArray(lons) ? lons : []) as unknown[];
  const out: Ring = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const lat = num(a[i]);
    const lon = num(b[i]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) out.push([lon, lat]);
  }
  return out;
}

/** closed closes a ring: its last point is its first. */
function closed(r: Ring): Ring {
  if (r.length === 0) return r;
  const [f, l] = [r[0], r[r.length - 1]];
  return f[0] === l[0] && f[1] === l[1] ? r : [...r, f];
}

/** routes are the rows' lines: a LineString per row with at least two points. */
export function routes(data: unknown, lats: (r: Any) => unknown, lons: (r: Any) => unknown, label?: (r: Any) => unknown): Shapes {
  const features = rowsOf(data).flatMap((row, i) => {
    const pts = line(lats(row), lons(row));
    if (pts.length < 2) return [];
    return [{ type: "Feature" as const, id: i, properties: { row: i, label: label ? String(label(row) ?? "") : "" },
      geometry: { type: "LineString" as const, coordinates: pts } }];
  });
  return { type: "FeatureCollection" as const, features };
}

/** zones are the rows' polygons: a Polygon per row with at least three points. */
export function zones(data: unknown, lats: (r: Any) => unknown, lons: (r: Any) => unknown, label?: (r: Any) => unknown): Shapes {
  const features = rowsOf(data).flatMap((row, i) => {
    const pts = line(lats(row), lons(row));
    if (pts.length < 3) return [];
    return [{ type: "Feature" as const, id: i, properties: { row: i, label: label ? String(label(row) ?? "") : "" },
      geometry: { type: "Polygon" as const, coordinates: [closed(pts)] } }];
  });
  return { type: "FeatureCollection" as const, features };
}

/** cells are the rows' H3 cells as polygons, with the amount scaled to 0–1 by the largest. */
export function cells(data: unknown, cell: (r: Any) => unknown, amount?: (r: Any) => unknown): Shapes {
  const rows = rowsOf(data).map((row, i) => ({ i, c: String(cell(row) ?? ""), a: amount ? num(amount(row)) : 1 }))
    .filter((x) => isValidCell(x.c));
  const max = Math.max(1e-9, ...rows.map((x) => (Number.isFinite(x.a) ? x.a : 0)));
  const features = rows.map((x) => ({
    type: "Feature" as const, id: x.i,
    properties: { row: x.i, cell: x.c, level: Number.isFinite(x.a) ? Math.max(0, x.a) / max : 0 },
    geometry: { type: "Polygon" as const, coordinates: [closed(cellToBoundary(x.c, true) as Ring)] },
  }));
  return { type: "FeatureCollection" as const, features };
}

/** bounds are the bounds of every point of the features, or null. */
export function bounds(fc: Shapes): [[number, number], [number, number]] | null {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c: unknown) => {
    if (Array.isArray(c) && typeof c[0] === "number") {
      w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1] as number); n = Math.max(n, c[1] as number);
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  fc.features.forEach((f) => walk(f.geometry.coordinates));
  return Number.isFinite(w) ? [[w, s], [e, n]] : null;
}

/** useMap creates a map in a box once the tiles are known; ready turns true when its style loads. */
function useMap(box: React.RefObject<HTMLDivElement | null>) {
  const { manifest } = useScreen();
  const tiles = manifest?.map ?? defaultTiles;
  const { dark } = useTheme();
  const map = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const m = new maplibregl.Map({ container: box.current, style: mapStyle(tiles, dark), center: [0, 0], zoom: 1 });
    map.current = m;
    m.on("load", () => setReady(true));
    return () => {
      m.remove();
      map.current = null;
      setReady(false);
    };
  }, [tiles.tiles, tiles.attribution, tiles.style, tiles.styleDark, dark]);
  return { map, ready };
}

/** show puts a feature collection on the map as source id, adding its layers once, and fits the bounds. */
function show(m: maplibregl.Map, id: string, data: Shapes, layers: maplibregl.LayerSpecification[]) {
  const src = m.getSource(id) as maplibregl.GeoJSONSource | undefined;
  if (src) src.setData(data as never);
  else {
    m.addSource(id, { type: "geojson", data: data as never });
    for (const l of layers) m.addLayer(l);
  }
  const b = bounds(data);
  if (b) m.fitBounds(b, { padding: 48, maxZoom: 15, duration: 0 });
}

function useColor() {
  const { token } = antTheme.useToken();
  return token.colorPrimary;
}

/** ShapeMap draws a feature collection as lines or fills, and opens a row on a double click. */
function ShapeMap(p: Any & { fc: Shapes; kind: "line" | "fill" | "heat" }) {
  const box = useRef<HTMLDivElement>(null);
  const t = useT();
  const { map, ready } = useMap(box);
  const color = useColor();
  const key = JSON.stringify(p.fc);
  const id = "rows";
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const layers: maplibregl.LayerSpecification[] = p.kind === "line"
      ? [{ id: "line", type: "line", source: id, paint: { "line-color": color, "line-width": 4 } }]
      : [
        { id: "fill", type: "fill", source: id, paint: { "fill-color": color,
          "fill-opacity": p.kind === "heat" ? ["interpolate", ["linear"], ["get", "level"], 0, 0.05, 1, 0.7] : 0.2 } as never },
        { id: "outline", type: "line", source: id, paint: { "line-color": color, "line-width": 1 } },
      ];
    show(m, id, p.fc, layers);
    if (p.onOpen) {
      const layer = p.kind === "line" ? "line" : "fill";
      const open = (e: maplibregl.MapLayerMouseEvent) => {
        const i = e.features?.[0]?.properties?.row;
        if (i !== undefined) p.onOpen(rowsOf(p.data)[Number(i)]);
      };
      m.on("dblclick", layer, open);
      return () => void m.off("dblclick", layer, open);
    }
  }, [key, ready]);
  return (
    <div {...p.rr.root}>
      <div ref={box} style={{ height: 360, width: "100%", borderRadius: 8, overflow: "hidden" }} role="region" aria-label={p.caption ?? "map"}
        data-shapes={p.fc.features.length} />
      {p.hasMore && <AButton style={{ marginTop: 8 }} {...p.rr.more} onClick={p.loadMore}>{t("more")}</AButton>}
    </div>
  );
}

export function RouteMap(p: Any) {
  return <ShapeMap {...p} kind="line" fc={routes(p.data, p.lats, p.lons, p.label)} />;
}

export function ZoneMap(p: Any) {
  return <ShapeMap {...p} kind="fill" fc={zones(p.data, p.lats, p.lons, p.label)} />;
}

export function CellMap(p: Any) {
  return <ShapeMap {...p} kind="heat" fc={cells(p.data, p.cell, p.amount)} />;
}

/** A polygon being drawn: the latitudes and longitudes of its points. */
export interface Polygon {
  lats: number[];
  lons: number[];
}

/** edit changes a polygon: add a point, move point i, or clear. */
export function edit(p: Polygon | undefined, op: { add: [number, number] } | { move: number; to: [number, number] } | { clear: true }): Polygon {
  const cur = { lats: [...(p?.lats ?? [])], lons: [...(p?.lons ?? [])] };
  if ("clear" in op) return { lats: [], lons: [] };
  if ("add" in op) return { lats: [...cur.lats, op.add[0]], lons: [...cur.lons, op.add[1]] };
  cur.lats[op.move] = op.to[0];
  cur.lons[op.move] = op.to[1];
  return cur;
}

/** PolygonEditor draws a polygon: a click adds a point, a point drags, Clear starts over. */
export function PolygonEditor({ value, onChange, rr }: Any) {
  const box = useRef<HTMLDivElement>(null);
  const t = useT();
  const { map, ready } = useMap(box);
  const color = useColor();
  const markers = useRef<maplibregl.Marker[]>([]);
  const val = useRef<Polygon | undefined>(value);
  val.current = value as Polygon | undefined;
  const fc = zones([value ?? {}], (r) => r.lats, (r) => r.lons);
  const key = JSON.stringify(value ?? null);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const add = (e: maplibregl.MapMouseEvent) => onChange(edit(val.current, { add: [e.lngLat.lat, e.lngLat.lng] }));
    m.on("click", add);
    return () => void m.off("click", add);
  }, [ready]);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const src = m.getSource("polygon") as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(fc as never);
    else {
      m.addSource("polygon", { type: "geojson", data: fc as never });
      m.addLayer({ id: "polygon", type: "fill", source: "polygon", paint: { "fill-color": color, "fill-opacity": 0.2 } });
    }
    for (const mk of markers.current) mk.remove();
    const p = (value ?? { lats: [], lons: [] }) as Polygon;
    markers.current = p.lats.map((lat, i) => {
      const mk = new maplibregl.Marker({ draggable: true }).setLngLat([p.lons[i], lat]).addTo(m);
      mk.on("dragend", () => {
        const at = mk.getLngLat();
        onChange(edit(val.current, { move: i, to: [at.lat, at.lng] }));
      });
      return mk;
    });
  }, [key, ready]);
  return (
    <Space {...rr.root} direction="vertical" style={{ width: "100%" }}>
      <div ref={box} style={{ height: 320, width: "100%", borderRadius: 8, overflow: "hidden" }} role="region" aria-label="polygon" />
      <AButton data-rr-clear onClick={() => onChange(edit(value, { clear: true }))}>{t("clear")}</AButton>
    </Space>
  );
}
