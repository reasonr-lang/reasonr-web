// A target the layout computes from a row's fields ([Profile.Id(Key(kind:
// kind))].Configure in a row) is the server's: the command carries the
// fields the expression reads.
import { describe, expect, it } from "vitest";
import { rowFields } from "../src/screen";

describe("rowFields", () => {
  it("are the row's fields the expression reads, nested ones too", () => {
    const rows = new Map([[4, { value: { kind: "briefing", other: 1, nested: "x" }, index: 0 }]]);
    const e = {
      func: "Agents.SystemProfile.Id",
      args: [{ name: "id", type: "Agents.SystemKey", from: "expr" as const, expr: { func: "Agents.SystemKey", args: [
        { name: "kind", type: "Agents.SystemRole", from: "row" as const, node: 4, field: "kind" },
        { name: "seller", type: "string", from: "param" as const, field: "seller" },
      ] } }],
    };
    expect(rowFields(e, { rows })).toEqual({ kind: "briefing" });
  });
  it("are none when the expression reads no row", () => {
    expect(rowFields({ func: "X.Id", args: [{ name: "a", type: "string", from: "param" as const, field: "a" }] }, { rows: new Map() })).toBeUndefined();
  });
});
