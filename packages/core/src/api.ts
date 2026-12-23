// The client of the app API (adapters/http/appapi; RFC §22).
import { applyRowPatch, applyScreenPatch, parseSSE, type RowPatch, type ScreenPatch, type SSEvent } from "./live";
import type { ActAs, CommandResult, Login, Manifest, Notification, Screen, ScreenData, Session, Value } from "./types";

/** A message of a watched screen over the WebSocket (liveScreen). */
interface WatchMessage {
  watch: string;
  event?: string;
  data?: unknown;
  status?: number;
}

export class ApiError extends Error {
  constructor(public status: number, public body: string) {
    super(`HTTP ${status}: ${body}`);
  }
}

/** A stored file: the token a command argument takes, and its fields. */
export interface UploadedFile {
  file: string;
  id: string;
  name: string;
  media: string;
  size: number;
}

/**
 * A file value as queries return it (plan 0028): url is the link to its
 * content the engine signed for the caller; the id alone reads nothing.
 */
export interface FileValue {
  id: string;
  name: string;
  media: string;
  size: number;
  url?: string;
}

/**
 * fileToken is a file as a command argument takes it: id|media|size|name.
 * A query shows a file as an object; a form that shows a file it read
 * passes it back as its token, the id with its link's signature
 * (id~signature): the engine takes another's file only that way.
 */
export function fileToken(f: FileValue): string {
  let id = f.id;
  const sig = f.url ? new URL(f.url, "http://link").searchParams.get("t") : null;
  if (sig) id += "~" + sig;
  return `${id}|${f.media}|${f.size}|${f.name}`;
}

function isFile(v: unknown): v is FileValue {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const keys = Object.keys(v).filter((k) => k !== "url").sort().join(",");
  return keys === "id,media,name,size" && typeof (v as FileValue).id === "string";
}

/** tokens is the arguments with their files, in lists and values too, as tokens. */
export function tokens<T>(v: T): T {
  if (isFile(v)) return fileToken(v) as T;
  if (Array.isArray(v)) return v.map(tokens) as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = tokens(x);
    return out as T;
  }
  return v;
}

/** The header with the user a caller acts as (the engine's X-Reasonr-Act-As). */
export const actAsHeader = "X-Reasonr-Act-As";

/** The header of a request that rides the engine's session cookie (CSRF). */
export const sessionHeader = "X-Reasonr-Session";

/**
 * The waits between attempts when the engine is out of reach or answers
 * 502–504: a process stopping in a rolling update, a balancer switching
 * (compiler plan 0046). About 6 s in all.
 */
export const retryWaits = [200, 400, 800, 1600, 3200];

const retryable = (status: number) => status === 502 || status === 503 || status === 504;

/**
 * withRetry repeats a request while the engine is out of reach or answers
 * 502–504; a command repeats with its idempotency key, so the engine
 * answers a repeat of a command it already ran with that command's answer.
 */
export async function withRetry(send: () => Promise<Response>, waits = retryWaits): Promise<Response> {
  for (let i = 0; ; i++) {
    let resp: Response | undefined;
    try {
      resp = await send();
    } catch (e) {
      if (i >= waits.length) throw e;
    }
    if (resp && (!retryable(resp.status) || i >= waits.length)) return resp;
    await new Promise((r) => setTimeout(r, waits[i]));
  }
}

/** idempotencyKey is a fresh key for one command, kept across its repeats. */
export function idempotencyKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  let out = "";
  for (let i = 0; i < 32; i++) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

/** zoneHeader carries the zone of the user's browser or phone: callerZone in
 * the model, the default zone of its reports (compiler plan 0047). */
export const zoneHeader = "Reasonr-Zone";

/** userZone is the IANA zone of the device; "" when it cannot tell. A test
 * driver sets the zone of the user it plays (__reasonr.zone). */
export function userZone(): string {
  const test = (globalThis as { __reasonr?: { zone?: string } }).__reasonr?.zone;
  if (test) return test;
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {
    return "";
  }
}

/** tenantHeader names the person's training tenant a call goes to (compiler plan 0059, R3). */
export const tenantHeader = "X-Reasonr-Tenant";

/** withTenant is a test sign-in in another data tenant: its tenant= part replaced or added. */
export function withTenant(authorization: string, tenant: string): string {
  // Its parts go by commas or spaces, as the engine reads them.
  const parts = authorization.slice("Test ".length).split(/[\s,]+/).filter((p) => p && !p.startsWith("tenant="));
  return "Test " + ["tenant=" + tenant, ...parts].join(", ");
}

/** modelHeader names the model an app API answer comes from. */
export const modelHeader = "Reasonr-Model";

export class Api {
  /** model is the model of the first answer; modelChanged — a later answer came from another (a rollout). */
  model?: string;
  modelChanged = false;

  /** seen notes the model of an answer. */
  private seen(resp: Response) {
    const m = resp.headers?.get?.(modelHeader);
    if (!m) return;
    if (this.model === undefined) this.model = m;
    else if (m !== this.model) this.modelChanged = true;
  }

  constructor(public base: string, public session: Session | null, public lang?: string, public actAs?: ActAs | null) {}

  /** The credentials headers: the session and the user acted as. */
  private auth(headers: Record<string, string>) {
    // Each call starts a trace the engine continues when tracing is on for
    // it (compiler plan 0048, §4): the flags 00 leave the decision to the engine.
    headers["traceparent"] = traceparent();
    const zone = userZone();
    if (zone) headers[zoneHeader] = zone;
    if (!this.session) return;
    if (this.session.cookie) headers[sessionHeader] = "1";
    else headers["Authorization"] = this.session.authorization;
    if (this.session.tenant) headers[tenantHeader] = this.session.tenant;
    if (this.actAs) headers[actAsHeader] = this.actAs.actor ? `${this.actAs.actor}:${this.actAs.id}` : this.actAs.id;
  }

  private async get<T>(path: string, auth = true): Promise<T> {
    const headers: Record<string, string> = {};
    if (auth) this.auth(headers);
    if (this.lang) headers["Accept-Language"] = this.lang;
    const resp = await withRetry(() => fetch(this.base + path, { headers }));
    this.seen(resp);
    const text = await resp.text();
    if (!resp.ok) throw new ApiError(resp.status, text);
    return JSON.parse(text) as T;
  }

  login(): Promise<Login> {
    return this.get<Login>("/app/_login", false);
  }

  manifest(app: string): Promise<Manifest> {
    return this.get<Manifest>(`/app/${enc(app)}`);
  }

  screen(app: string, name: string, hash: string): Promise<Screen> {
    return this.get<Screen>(`/app/${enc(app)}/screens/${enc(name)}.${hash}.json`);
  }

  data(app: string, screen: string, params: Record<string, Value>, after?: string): Promise<ScreenData> {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) q.set(k, typeof v === "string" ? v : JSON.stringify(v));
    }
    if (after) q.set("after", after);
    return this.get<ScreenData>(`/app/${enc(app)}/${enc(screen)}?${q}`);
  }

  /** A place's query or a primitive's query parameter (param). */
  query(app: string, screen: string, node: number, args: Record<string, Value>, opts: { param?: string; after?: string } = {}) {
    const q = new URLSearchParams({ args: JSON.stringify(args) });
    if (opts.param) q.set("param", opts.param);
    if (opts.after) q.set("after", opts.after);
    return this.get<{ data?: Value; errors?: unknown[]; rows?: Record<string, boolean[]> }>(
      `/app/${enc(app)}/${enc(screen)}/${node}?${q}`,
    );
  }

  /**
   * export downloads a place's stream query (compiler plan 0047) as a file
   * of the format, csv or xlsx: its content and the name the engine gave.
   */
  async export(app: string, screen: string, node: number, args: Record<string, Value>, format: string, opts: { after?: string } = {}) {
    const q = new URLSearchParams({ args: JSON.stringify(args), format });
    if (opts.after) q.set("after", opts.after);
    const headers: Record<string, string> = {};
    this.auth(headers);
    const resp = await withRetry(() => fetch(`${this.base}/app/${enc(app)}/${enc(screen)}/${node}?${q}`, { headers }));
    this.seen(resp);
    if (!resp.ok) throw new ApiError(resp.status, await resp.text());
    const name = /filename="([^"]+)"/.exec(resp.headers.get("Content-Disposition") ?? "")?.[1] ?? `${screen}.${format}`;
    return { blob: await resp.blob(), name };
  }

  /** A place's command, or a primitive's command parameter (param). */
  async command(
    app: string,
    screen: string,
    node: number,
    target: Value,
    args: Record<string, Value>,
    opts: { param?: string; params?: Record<string, Value>; row?: Record<string, Value> } = {},
  ): Promise<CommandResult> {
    const headers: Record<string, string> = { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey() };
    this.auth(headers);
    // The screen's parameters and the row's fields go along when the server
    // computes the target from them.
    const body = JSON.stringify({
      target,
      args: tokens(args),
      ...(opts.params ? { params: opts.params } : {}),
      ...(opts.row ? { row: opts.row } : {}),
    });
    const q = opts.param ? "?" + new URLSearchParams({ param: opts.param }) : "";
    const resp = await withRetry(() => fetch(`${this.base}/app/${enc(app)}/${enc(screen)}/${node}${q}`, { method: "POST", headers, body }));
    this.seen(resp);
    const text = await resp.text();
    let result: CommandResult;
    try {
      result = JSON.parse(text) as CommandResult;
    } catch {
      throw new ApiError(resp.status, text);
    }
    if (result.status === "accepted") {
      // A tour's step that waits for the person hears of it (compiler plan
      // 0059): a window event on the web, the listeners on the phone too.
      commandDone({ app, screen, node });
    }
    return result;
  }

  /**
   * assistant asks the apps' assistant (compiler plan 0045, T4): the
   * conversation, or a proposed command to confirm or to cancel.
   */
  async assistant(body: AssistantRequest): Promise<AssistantReply> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    this.auth(headers);
    const resp = await fetch(`${this.base}/assistant`, { method: "POST", headers, body: JSON.stringify(body) });
    const text = await resp.text();
    if (!resp.ok) throw new ApiError(resp.status, text);
    return JSON.parse(text) as AssistantReply;
  }

  /**
   * training is the person's training tenant for the app's tour whose steps
   * act (compiler plan 0059, R3), filled by its demo.
   */
  async training(app: string, tour: string): Promise<string> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    this.auth(headers);
    const resp = await fetch(`${this.base}/app/${enc(app)}/_training`, { method: "POST", headers, body: JSON.stringify({ tour }) });
    const text = await resp.text();
    if (!resp.ok) throw new ApiError(resp.status, text);
    return (JSON.parse(text) as { tenant: string }).tenant;
  }

  /** receipts sends a batch of UI receipts (F16); a lost batch costs a metric only. */
  receipts(app: string, batch: unknown[]): void {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    this.auth(headers);
    void fetch(`${this.base}/app/${enc(app)}/_receipts`, { method: "POST", headers, body: JSON.stringify({ receipts: batch }), keepalive: true })
      .catch(() => {});
  }

  /**
   * upload stores a file for a command argument of type file (plan 0028) and
   * returns its token, which the argument takes, with what the engine stored.
   * target, Type.Method.param, is the parameter it is for: the engine checks
   * its @file limits on upload (plan 0049).
   */
  async upload(file: Blob, name: string, target?: string): Promise<UploadedFile> {
    const headers: Record<string, string> = { "Content-Type": file.type || "application/octet-stream" };
    this.auth(headers);
    const forParam = target ? `&for=${enc(target)}` : "";
    const resp = await fetch(`${this.base}/api/files?name=${enc(name)}${forParam}`, { method: "POST", headers, body: file });
    const text = await resp.text();
    if (!resp.ok) throw new ApiError(resp.status, text);
    return JSON.parse(text) as UploadedFile;
  }

  /**
   * download reads a file's content by the link its query gave (plan 0028);
   * a file without one (an upload not yet sent) is read by its id.
   */
  async download(f: FileValue | string): Promise<Blob> {
    const url = typeof f === "string" ? `/api/files/${enc(f)}` : f.url ?? `/api/files/${enc(f.id)}`;
    const headers: Record<string, string> = {};
    this.auth(headers);
    const resp = await fetch(this.base + url, { headers });
    if (!resp.ok) throw new ApiError(resp.status, await resp.text());
    return resp.blob();
  }

  /**
   * live streams a query (GET /api/{Type}/{Query}, compiler plans 0027,
   * 0049): onResult gets its result, then each change; a list or a page
   * comes as row patches the stream applies. It returns the stop function.
   */
  live<T = unknown>(type: string, query: string, args: Record<string, Value>, onResult: (result: T) => void, onError?: (e: unknown) => void): () => void {
    const q = new URLSearchParams({ diffs: "rows" });
    for (const [k, v] of Object.entries(args)) {
      if (v !== undefined && v !== null) q.set(k, typeof v === "string" ? v : JSON.stringify(v));
    }
    let last: T | undefined;
    return this.stream(`/api/${enc(type)}/${enc(query)}?${q}`, (e) => {
      if (e.event === "result") last = JSON.parse(e.data) as T;
      else if (e.event === "patch" && last !== undefined) last = applyRowPatch(last, JSON.parse(e.data) as RowPatch);
      else if (e.event === "error") throw new ApiError(422, e.data);
      else return;
      onResult(last as T);
    }, onError);
  }

  /**
   * liveScreen watches a live screen (compiler plan 0049) over the
   * notifications' WebSocket — a browser's six connections to a host would
   * not hold a stream per screen: onData gets the data, then the data each
   * change makes, the engine sending only the nodes that changed. A screen
   * the engine does not stream, or a client without the WebSocket, calls
   * onError. It returns the stop function.
   */
  liveScreen(app: string, screen: string, params: Record<string, Value>, onData: (data: ScreenData) => void, onError?: (e: unknown) => void): () => void {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) q.set(k, typeof v === "string" ? v : JSON.stringify(v));
    }
    if (!this.session || (this.actAs && !this.actAs.actor)) {
      queueMicrotask(() => onError?.(new Error("no WebSocket")));
      return () => {};
    }
    const id = "w" + ++this.watchSeq;
    let last: ScreenData | undefined;
    this.watchers.set(id, {
      path: `/app/${enc(app)}/${enc(screen)}?${q}`,
      on: (m) => {
        if (m.event === "data") last = m.data as ScreenData;
        else if (m.event === "patch" && last !== undefined) last = applyScreenPatch(last, m.data as ScreenPatch);
        else {
          if (m.status !== undefined) {
            this.watchers.delete(id);
            onError?.(new ApiError(m.status, "the screen does not stream"));
          }
          return;
        }
        onData(last);
      },
    });
    this.watch(id);
    return () => {
      if (this.watchers.delete(id)) this.send({ unwatch: id });
    };
  }

  private watchSeq = 0;
  private watchers = new Map<string, { path: string; on: (m: WatchMessage) => void }>();
  private socket?: WebSocket;

  /** watch asks the engine for a watched screen's stream, once the WebSocket is open. */
  private watch(id: string) {
    const w = this.watchers.get(id);
    if (w) this.send({ watch: id, path: w.path });
  }

  private send(m: object) {
    if (this.socket?.readyState === 1) this.socket.send(JSON.stringify(m));
  }

  /** stream reads an event stream, each event to on, until it is stopped; ended — onError when closing says so. */
  private stream(path: string, on: (e: SSEvent) => void, onError?: (e: unknown) => void, endIsError = false): () => void {
    const headers: Record<string, string> = { Accept: "text/event-stream" };
    this.auth(headers);
    if (this.lang) headers["Accept-Language"] = this.lang;
    const stop = new AbortController();
    void (async () => {
      try {
        const resp = await fetch(this.base + path, { headers, signal: stop.signal });
        this.seen(resp);
        if (!resp.ok || !resp.body) throw new ApiError(resp.status, await resp.text());
        const reader = resp.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) {
            if (endIsError) throw new Error("the stream ended");
            return;
          }
          const { events, rest } = parseSSE(buffer + value);
          buffer = rest;
          for (const e of events) on(e);
        }
      } catch (e) {
        if (!stop.signal.aborted) onError?.(e);
      }
    })();
    return () => stop.abort();
  }

  /**
   * streamText subscribes to an external system's stream for a record (plan
   * 0065): the text as the system sends it, from now on; the returned
   * function stops it. Nothing is kept: the system's answer is the field.
   */
  streamText(app: string, system: string, stream: string, key: Value, onText: (text: string) => void): () => void {
    const path =
      `/app/${encodeURIComponent(app)}/_streams/${encodeURIComponent(system)}/${encodeURIComponent(stream)}` +
      `?key=${encodeURIComponent(JSON.stringify(key))}`;
    return this.stream(path, (e) => {
      if (e.event !== "text") return;
      try {
        const t = (JSON.parse(e.data) as { text?: unknown }).text;
        if (typeof t === "string") onText(t);
      } catch {
        // a malformed chunk is dropped: the answer brings the whole text
      }
    });
  }

  /** An actor's notifications over WebSocket: the credentials are in the subprotocol. */
  /**
   * subscribe listens to the caller's notifications and, with onChange, to
   * the tenant's change signals that live screens reread on (plan 0027).
   */
  subscribe(on: (n: Notification) => void, onChange?: (position: number, types?: string[]) => void): () => void {
    // Acting as a user, the WebSocket waits for the actor type the manifest names.
    if (!this.session || (this.actAs && !this.actAs.actor)) return () => {};
    const url = new URL(this.base + "/api/ws" + (onChange ? "?changes=1" : ""), globalThis.location?.href ?? this.base);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    // The engine's session rides its cookie: the subprotocol carries no credentials.
    const protocols = this.session.cookie ? ["reasonr"] : ["reasonr", wsCredentials(this.session.authorization)];
    if (this.actAs) protocols.push("actas." + base64url(`${this.actAs.actor}:${this.actAs.id}`));
    if (this.session.tenant) protocols.push("tenant." + base64url(this.session.tenant));
    // A connection the engine closes (a process stopping in a rolling
    // update, compiler plan 0046) is opened again; once it is back, live
    // screens reread, so nothing changed in between is missed.
    let ws: WebSocket | undefined;
    let stopped = false;
    let attempt = 0;
    let last = 0;
    const connect = () => {
      try {
        ws = new WebSocket(url, protocols);
      } catch {
        return;
      }
      ws.onopen = () => {
        this.socket = ws;
        // The watched screens' streams: again after a reconnect, each from its data.
        for (const id of this.watchers.keys()) this.watch(id);
        if (attempt > 0) onChange?.(last);
        attempt = 0;
      };
      ws.onmessage = (e) => {
        try {
          const m = JSON.parse(String(e.data)) as Notification & { change?: number; types?: string[] } & Partial<WatchMessage>;
          if (typeof m.watch === "string") {
            this.watchers.get(m.watch)?.on(m as WatchMessage);
          } else if (typeof m.change === "number") {
            last = m.change;
            onChange?.(m.change, m.types);
          } else on(m);
        } catch {
          /* the frame is not JSON — skip it */
        }
      };
      ws.onclose = () => {
        if (stopped) return;
        const wait = retryWaits[Math.min(attempt, retryWaits.length - 1)];
        attempt++;
        setTimeout(() => !stopped && connect(), wait);
      };
    };
    connect();
    return () => {
      stopped = true;
      if (this.socket === ws) this.socket = undefined;
      ws?.close();
    };
  }
}

function enc(s: string) {
  return encodeURIComponent(s);
}

/** The subprotocol with the credentials. */
export function wsCredentials(authorization: string): string {
  if (authorization.startsWith("Bearer ")) return "bearer." + authorization.slice(7);
  if (authorization.startsWith("Test ")) return "test." + base64url(authorization.slice(5));
  return "reasonr";
}

function base64url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A message of the conversation with the assistant. */
export interface AssistantMessage {
  role: "user" | "assistant";
  text: string;
}

/** What the assistant is asked: the conversation, or a proposal's answer. */
export interface AssistantRequest {
  messages?: AssistantMessage[];
  confirm?: string;
  cancel?: string;
  /** The app's tours the runtime plays: one the question names is offered (compiler plan 0059, R4). */
  tours?: { name: string; title: string; text?: string }[];
}

/** A command the assistant proposes: it runs once the user confirms it. */
export interface AssistantProposal {
  id: string;
  tool: string;
  title: string;
  args: Record<string, unknown>;
}

/** The assistant's answer: its text, the instructions it links, a proposal. */
export interface AssistantReply {
  reply: string;
  links?: { title: string; url: string }[];
  proposal?: AssistantProposal;
  done?: unknown;
  /** The tours offered to start. */
  tours?: { name: string; title: string }[];
}

/** traceparent is a W3C trace context of a new trace, not sampled: the engine decides. */
export function traceparent(): string {
  const hex = (n: number) => {
    const b = new Uint8Array(n);
    crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  };
  return `00-${hex(16)}-${hex(8)}-00`;
}

/** commandEvent is the window event of a place's command accepted (compiler plan 0059). */
export const commandEvent = "reasonr:command";

const commandListeners = new Set<(d: CommandDone) => void>();

/**
 * commandDone tells the tours a place's command was accepted: a window
 * event on the web, the listeners on the phone too. A UI test's driver
 * calls it for a tour's step whose inputs a person fills.
 */
export function commandDone(done: CommandDone): void {
  if (typeof dispatchEvent === "function") dispatchEvent(new CustomEvent<CommandDone>(commandEvent, { detail: done }));
  for (const f of commandListeners) f(done);
}

/** onCommandDone calls fn with each place's command accepted, where there are no window events (React Native); it returns the unsubscribe. */
export function onCommandDone(fn: (d: CommandDone) => void): () => void {
  commandListeners.add(fn);
  return () => {
    commandListeners.delete(fn);
  };
}

/** tourEvent starts a tour of the app by its name (detail: { name }): the assistant's offer. */
export const tourEvent = "reasonr:tour";

/** CommandDone is a place's command accepted: its screen and node. */
export interface CommandDone {
  app: string;
  screen: string;
  node: number;
}
