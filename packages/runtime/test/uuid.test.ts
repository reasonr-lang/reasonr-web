// A random identifier: crypto.randomUUID where the context is secure, a
// UUID v4 from crypto.getRandomValues on a plain HTTP page.
import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "../../core/src/uuid";

const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("randomUUID", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses crypto.randomUUID in a secure context", () => {
    expect(randomUUID()).toMatch(v4);
  });

  it("builds a UUID v4 without crypto.randomUUID (HTTP by a LAN address)", () => {
    const getRandomValues = crypto.getRandomValues.bind(crypto);
    vi.stubGlobal("crypto", { getRandomValues });
    const a = randomUUID();
    const b = randomUUID();
    expect(a).toMatch(v4);
    expect(b).toMatch(v4);
    expect(a).not.toBe(b);
  });
});
