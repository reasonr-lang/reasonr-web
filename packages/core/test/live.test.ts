import { describe, expect, it } from "vitest";
import { applyRowPatch, applyScreenPatch, parseSSE } from "../src/live";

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

  it("a live screen's patch: a node's rows and visibility, a node whole, a node gone", () => {
    const prev = {
      position: "1",
      nodes: {
        "1": { data: [{ jobId: "a", n: 1 }, { jobId: "b", n: 1 }], rows: { "4": [true, true] } },
        "2": { data: { total: 1 } },
        "3": { data: "x" },
      },
    };
    const next = applyScreenPatch(prev, {
      position: "2",
      nodes: {
        "1": { rows: { key: "jobId", upsert: [{ jobId: "b", n: 2 }], remove: ["a"] }, visible: { "4": [false] } },
        "2": { state: { data: { total: 2 } } },
        "3": { state: null },
      },
    });
    expect(next).toEqual({
      position: "2",
      nodes: { "1": { data: [{ jobId: "b", n: 2 }], rows: { "4": [false] } }, "2": { data: { total: 2 } } },
    });
    expect(prev.nodes["3"]).toEqual({ data: "x" }); // the data before stays as it was
  });
});
