// @vitest-environment node
// A rolling update (compiler plan 0046): while a process stops or the
// balancer switches, a request fails or gets 502–504; the core repeats it,
// a command with the same idempotency key, so the user sees no error.
import { describe, expect, it } from "vitest";
import { Api, withRetry } from "@tycheg/reasonr-core";

const ok = (body: string) => new Response(body, { status: 200 });

describe("retries", () => {
  it("repeats a request the engine did not take, then gives its answer", async () => {
    let n = 0;
    const resp = await withRetry(async () => {
      n++;
      if (n === 1) throw new TypeError("connection reset");
      if (n === 2) return new Response("", { status: 503 });
      return ok("done");
    }, [1, 1, 1]);
    expect(n).toBe(3);
    expect(await resp.text()).toBe("done");
  });

  it("gives up after its waits, and never repeats an answer that is not 502–504", async () => {
    let n = 0;
    const resp = await withRetry(async () => (n++, new Response("", { status: 502 })), [1, 1]);
    expect([n, resp.status]).toEqual([3, 502]);
    n = 0;
    const bad = await withRetry(async () => (n++, new Response("", { status: 400 })), [1, 1]);
    expect([n, bad.status]).toEqual([1, 400]);
  });

  it("sends a command's repeats with one idempotency key", async () => {
    const keys: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      keys.push((init.headers as Record<string, string>)["Idempotency-Key"]);
      return keys.length < 2 ? new Response("", { status: 503 }) : ok('{"status":"accepted"}');
    }) as typeof fetch;
    try {
      const api = new Api("http://engine", null);
      const res = await api.command("Rider", "Home", 1, null, {});
      expect(res).toEqual({ status: "accepted" });
    } finally {
      globalThis.fetch = real;
    }
    expect(keys.length).toBe(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });
});

describe("live connection", () => {
  it("opens again after the engine closes it, and has live screens reread", async () => {
    const sockets: FakeSocket[] = [];
    class FakeSocket {
      onopen?: () => void;
      onmessage?: (e: { data: string }) => void;
      onclose?: () => void;
      closed = false;
      constructor() {
        sockets.push(this);
      }
      close() {
        this.closed = true;
      }
    }
    const real = (globalThis as { WebSocket?: unknown }).WebSocket;
    (globalThis as { WebSocket?: unknown }).WebSocket = FakeSocket;
    const changes: (number | string)[] = [];
    try {
      const api = new Api("http://engine", { authorization: "Test actor=Rider:r1" } as never);
      const stop = api.subscribe(() => {}, (pos, types) => changes.push(types ? `${pos}:${types.join(",")}` : pos));
      sockets[0].onopen?.();
      sockets[0].onmessage?.({ data: JSON.stringify({ change: 7, types: ["Order"] }) });
      sockets[0].onclose?.(); // the process stops
      await new Promise((r) => setTimeout(r, 250));
      expect(sockets.length).toBe(2);
      sockets[1].onopen?.();
      expect(changes).toEqual(["7:Order", 7]); // back: every live screen rereads
      stop();
      sockets[1].onclose?.();
      await new Promise((r) => setTimeout(r, 250));
      expect(sockets.length).toBe(2); // stopped: not opened again
      expect(sockets[1].closed).toBe(true);
    } finally {
      (globalThis as { WebSocket?: unknown }).WebSocket = real;
    }
  });
});

describe("the model of the answers", () => {
  it("notes when the engine answers from another model", async () => {
    let model = "m1";
    const real = globalThis.fetch;
    globalThis.fetch = (async () => new Response("{}", { status: 200, headers: { "Reasonr-Model": model } })) as typeof fetch;
    try {
      const api = new Api("http://engine", null);
      await api.login();
      await api.login();
      expect([api.model, api.modelChanged]).toEqual(["m1", false]);
      model = "m2"; // the rollout reached this process
      await api.login();
      expect([api.model, api.modelChanged]).toEqual(["m1", true]);
    } finally {
      globalThis.fetch = real;
    }
  });
});
