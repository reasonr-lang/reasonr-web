// The app API client: what a command sends.
import { describe, expect, it, vi } from "vitest";
import { Api, tokens } from "../../core/src/api";

describe("command arguments", () => {
  it("a file a query gave goes back as its token, in lists and values too", () => {
    const f = { id: "f1", name: "a.png", media: "image/png", size: 7 };
    expect(tokens({ photo: f, photos: [f, "f2|image/png|1|b.png"], doc: { kind: "passport", photo: f }, note: "x" })).toEqual({
      photo: "f1|image/png|7|a.png",
      photos: ["f1|image/png|7|a.png", "f2|image/png|1|b.png"],
      doc: { kind: "passport", photo: "f1|image/png|7|a.png" },
      note: "x",
    });
    expect(tokens({ point: { lat: 1, lon: 2 } })).toEqual({ point: { lat: 1, lon: 2 } });
  });

  it("a shown file goes back with its link's signature", () => {
    const f = { id: "f1", name: "a.png", media: "image/png", size: 7, url: "/api/files/f1?tenant=default&t=abc.def" };
    expect(tokens({ photo: f })).toEqual({ photo: "f1~abc.def|image/png|7|a.png" });
  });

  it("a file is read by its link", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["x"]) });
    vi.stubGlobal("fetch", fetch);
    try {
      await new Api("http://h", null).download({ id: "f1", name: "a.png", media: "image/png", size: 1, url: "/api/files/f1?tenant=default&t=s" });
      expect(fetch.mock.calls[0][0]).toBe("http://h/api/files/f1?tenant=default&t=s");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("the client posts the tokens", async () => {
    const fetch = vi.fn().mockResolvedValue({ status: 200, text: async () => '{"status":"accepted"}' });
    vi.stubGlobal("fetch", fetch);
    try {
      await new Api("", null).command("Office", "Vehicles", 3, null, { photos: [{ id: "f1", name: "a.png", media: "image/png", size: 7 }] });
      expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ target: null, args: { photos: ["f1|image/png|7|a.png"] } });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the training tenant (compiler plan 0059, R3)", () => {
  it("asks for the person's tenant of a tour, then names it with every call, the credentials their own", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => '{"tenant":"training-office-0123456789ab-20261222"}' })
      .mockResolvedValue({ ok: true, status: 200, headers: { get: () => null }, text: async () => '{"status":"accepted"}' });
    vi.stubGlobal("fetch", fetch);
    try {
      const session = { authorization: "Bearer t0k", label: "Ann" };
      const tenant = await new Api("http://h", session).training("Office", "FirstNote");
      expect(fetch.mock.calls[0][0]).toBe("http://h/app/Office/_training");
      expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ tour: "FirstNote" });
      await new Api("http://h", { ...session, tenant }).command("Office", "Notes", 2, null, {});
      expect(fetch.mock.calls[1][1].headers).toMatchObject({ Authorization: "Bearer t0k", "X-Reasonr-Tenant": tenant });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
