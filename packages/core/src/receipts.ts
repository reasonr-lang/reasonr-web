// UI receipts (pilot plan F16): what reached the user — an error or a
// notification shown, a screen opened. The UI test runner reads them in the
// page (globalThis.__reasonr.receipts) to check that the user got what the
// engine sent; an app whose manifest asks for them also sends them to the
// engine in batches (POST /app/{App}/_receipts), for metrics now and
// product analytics later.

/** A receipt: its kind, the name of what was shown and when. */
export interface Receipt {
  kind: "error" | "notification" | "screen";
  name: string;
  at: number;
}

type Hooks = { inputs: Record<string, unknown>; receipts?: Receipt[] };

function hooks(): Hooks {
  const w = globalThis as unknown as { __reasonr?: Hooks };
  return (w.__reasonr ??= { inputs: {} });
}

let sink: ((batch: Receipt[]) => void) | null = null;
let queue: Receipt[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

/** receipt records that something reached the user. */
export function receipt(kind: Receipt["kind"], name: string): void {
  const r: Receipt = { kind, name, at: Date.now() };
  (hooks().receipts ??= []).push(r);
  if (!sink) return;
  queue.push(r);
  // A batch a second at most: a screen's receipts go in one request.
  timer ??= setTimeout(flush, 1000);
}

function flush() {
  timer = undefined;
  const batch = queue;
  queue = [];
  if (batch.length && sink) sink(batch);
}

/**
 * sendReceipts sets where the batches go; null — they stay in the page. The
 * app calls it at the start, which puts an empty list in the page: a page
 * without one has a runtime that keeps no receipts, and the UI test runner
 * does not wait for them.
 */
export function sendReceipts(to: ((batch: Receipt[]) => void) | null): void {
  hooks().receipts ??= [];
  sink = to;
  if (!to) queue = [];
}

/**
 * drivenByTest reports whether a UI test driver drives the app (it sets
 * globalThis.__reasonr.driven): what the device would do on its own, such
 * as reporting its position, waits, or it would race the test's steps.
 */
export function drivenByTest(): boolean {
  return (globalThis as unknown as { __reasonr?: { driven?: boolean } }).__reasonr?.driven === true;
}
