// UI receipts (pilot plan F16): what reached the user — an error or a
// notification shown, a screen opened with its time to the first data, a
// screen's data or a command that failed to arrive, a crash of the app
// (compiler plan 0048, O4). The UI test runner reads them in the
// page (globalThis.__reasonr.receipts) to check that the user got what the
// engine sent; an app whose manifest asks for them also sends them to the
// engine in batches (POST /app/{App}/_receipts), for metrics now and
// product analytics later.

/**
 * A receipt: its kind, the name of what was shown and when; a screen's
 * receipt has its time from opening to the first data (ms). failed names
 * the screen whose data or command did not arrive; crash — the screen the
 * app broke on ("app" outside a screen). Never a value the user entered.
 */
export interface Receipt {
  /** tour: a tour's step reached (Tour#3), or the tour done or skipped (Tour#done). */
  kind: "error" | "notification" | "screen" | "failed" | "crash" | "tour";
  name: string;
  at: number;
  ms?: number;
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
export function receipt(kind: Receipt["kind"], name: string, ms?: number): void {
  const r: Receipt = ms === undefined ? { kind, name, at: Date.now() } : { kind, name, at: Date.now(), ms };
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

/**
 * toursStartThemselves reports whether a first visit's or a flag's tour
 * starts by itself (compiler plan 0059): not in an app a UI test drives,
 * whose steps it would cover and whose tenant a training would leave, but
 * when the driver plays the tours (globalThis.__reasonr.tours).
 */
export function toursStartThemselves(): boolean {
  const r = (globalThis as unknown as { __reasonr?: { driven?: boolean; tours?: boolean } }).__reasonr;
  return r?.driven !== true || r.tours === true;
}
