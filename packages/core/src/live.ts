import type { NodeState, ScreenData, Value } from "./types";

/**
 * Live queries with row diffs (compiler plan 0049): the engine streams a
 * query's result and, with diffs=rows, then patches of its rows — the new
 * and changed rows by their identifier field, the ids that left, their
 * order when it moved — instead of the result again.
 */

/** A patch of a live list or page. */
export interface RowPatch {
  key: string;
  upsert: Record<string, unknown>[];
  remove: unknown[];
  order?: unknown[];
  next?: unknown;
}

type Rows = Record<string, unknown>[];

const idText = (v: unknown) => JSON.stringify(v);

/** applyRowPatch applies a patch to a list's rows or a page ({items, next}). */
export function applyRowPatch<T>(prev: T, patch: RowPatch): T {
  const page = !Array.isArray(prev) && prev !== null && typeof prev === "object";
  const items = (page ? ((prev as { items?: Rows }).items ?? []) : (prev as unknown as Rows)) ?? [];
  const byId = new Map<string, Record<string, unknown>>();
  for (const row of items) byId.set(idText(row[patch.key]), row);
  const gone = new Set(patch.remove.map(idText));
  const order = items.map((r) => idText(r[patch.key])).filter((id) => !gone.has(id));
  for (const row of patch.upsert) {
    const id = idText(row[patch.key]);
    if (!byId.has(id)) order.push(id);
    byId.set(id, row);
  }
  const ids = patch.order ? patch.order.map(idText) : order;
  const next = ids.map((id) => byId.get(id)).filter((r): r is Record<string, unknown> => r !== undefined);
  if (!page) return next as unknown as T;
  const out: Record<string, unknown> = { ...(prev as object), items: next };
  if ("next" in patch) out.next = patch.next;
  return out as T;
}

/** An event of a server-sent event stream. */
export interface SSEvent {
  event: string;
  data: string;
}

/** parseSSE splits a chunk of a stream into its complete events; the rest stays for the next chunk. */
export function parseSSE(buffer: string): { events: SSEvent[]; rest: string } {
  const events: SSEvent[] = [];
  let rest = buffer;
  for (let i = rest.indexOf("\n\n"); i >= 0; i = rest.indexOf("\n\n")) {
    const block = rest.slice(0, i);
    rest = rest.slice(i + 2);
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith(":")) continue; // a keep-alive comment
      if (line.startsWith("event: ")) event = line.slice(7);
      else if (line.startsWith("data: ")) data.push(line.slice(6));
    }
    if (data.length > 0) events.push({ event, data: data.join("\n") });
  }
  return { events, rest };
}

/**
 * A patch of a live screen (GET /app/{app}/{screen} as an event stream):
 * the nodes that changed — their rows as a row patch with the rows'
 * visibility of their nodes whole, or their state whole (null — gone).
 */
export interface ScreenPatch {
  position?: string;
  nodes: Record<string, { rows?: RowPatch; visible?: Record<string, boolean[]>; state?: NodeState | null }>;
}

/** applyScreenPatch applies a live screen's patch to its data. */
export function applyScreenPatch(prev: ScreenData, patch: ScreenPatch): ScreenData {
  const nodes = { ...prev.nodes };
  for (const [k, p] of Object.entries(patch.nodes)) {
    if (p.rows) {
      const node = nodes[k];
      if (!node) continue;
      nodes[k] = { ...node, data: applyRowPatch(node.data, p.rows) as Value, rows: p.visible ?? node.rows };
    } else if (p.state === null) delete nodes[k];
    else if (p.state) nodes[k] = p.state;
  }
  return { ...prev, position: patch.position ?? prev.position, nodes };
}
