// rowID: a row's item label is its first identifier; a composite key goes
// as its JSON, as the engine writes it and UI tests name it.
import { describe, expect, it } from "vitest";
import { rowID } from "../src";

describe("rowID", () => {
  it("a plain identifier as itself, a composite one as its JSON", () => {
    expect(rowID({ title: "Ромашка", dealId: "5001" })).toBe("5001");
    expect(rowID({ rateId: { jobRole: "Аналитик", validFrom: "2026-01-01" }, perHour: "1500" })).toBe(
      '{"jobRole":"Аналитик","validFrom":"2026-01-01"}',
    );
    expect(rowID({ title: "без ключа" })).toBe("");
  });
});
