import { describe, expect, it } from "vitest";
import { applyRowPatch, parseSSE } from "../src/live";

describe("live row patches (plan 0049)", () => {
  it("a list: changed and new rows, rows that left, a moved order", () => {
    const rows = [{ id: "a", n: 1 }, { id: "b", n: 1 }];
    expect(applyRowPatch(rows, { key: "id", upsert: [{ id: "a", n: 2 }, { id: "c", n: 1 }], remove: ["b"] })).toEqual([
      { id: "a", n: 2 },
      { id: "c", n: 1 },
    ]);
    expect(applyRowPatch(rows, { key: "id", upsert: [], remove: [], order: ["b", "a"] })).toEqual([{ id: "b", n: 1 }, { id: "a", n: 1 }]);
  });

  it("a page keeps its other fields and takes its next cursor", () => {
    const page = { items: [{ id: "a" }], next: "c1" };
    expect(applyRowPatch(page, { key: "id", upsert: [{ id: "b" }], remove: [], next: null })).toEqual({ items: [{ id: "a" }, { id: "b" }], next: null });
  });

  it("server-sent events across chunks, keep-alives skipped", () => {
    const one = parseSSE('event: result\ndata: [1]\n\n: keep\n\nevent: patch\ndata: {"key"');
    expect(one.events).toEqual([{ event: "result", data: "[1]" }]);
    const two = parseSSE(one.rest + ':"id"}\n\n');
    expect(two.events).toEqual([{ event: "patch", data: '{"key":"id"}' }]);
    expect(two.rest).toBe("");
  });
});
