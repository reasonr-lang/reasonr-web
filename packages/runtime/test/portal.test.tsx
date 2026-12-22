// The sign-in portal in the runtime (reasonr-auth plan 0035): where the
// engine offers it, the app shell shows the portal component at /ui/ and
// for an app without a session; the portal's choice signs in.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, signInAs, type PortalProps } from "@reasonr/runtime";
import { loadActAs, loadSession, saveActAs, saveSession, takeSession } from "../src/session";

let login: Record<string, unknown> = {};
let seen: PortalProps | null = null;

function FakePortal(p: PortalProps) {
  seen = p;
  return <p data-rr="fake-portal">portal {p.app ?? "-"} {p.tenant ?? "-"} {p.authorization ?? "-"}</p>;
}

beforeEach(() => {
  seen = null;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url === "/app/_login") return { ok: true, status: 200, text: async () => JSON.stringify(login) };
    return { ok: false, status: 404, text: async () => "not found" };
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  history.replaceState(null, "", "/");
});

describe("the sign-in portal", () => {
  it("opens at /ui/ in test mode", async () => {
    login = { test: true, portal: true };
    history.replaceState(null, "", "/ui/");
    render(<App primitives={{}} portal={FakePortal} />);
    expect((await screen.findByText(/^portal/)).textContent).toBe("portal - - -");
  });

  it("opens for an app without a session, with the app chosen", async () => {
    login = { test: true, portal: true };
    history.replaceState(null, "", "/ui/Rider/");
    render(<App primitives={{}} portal={FakePortal} />);
    expect((await screen.findByText(/^portal/)).textContent).toBe("portal Rider - -");
  });

  it("starts in a demo tenant on a production server", async () => {
    login = { portal: true, demo: ["demo"] };
    history.replaceState(null, "", "/ui/");
    render(<App primitives={{}} portal={FakePortal} />);
    expect((await screen.findByText(/^portal/)).textContent).toBe("portal - demo -");
  });

  it("lists people with the caller's own credentials when they act as others", async () => {
    login = { portal: true, oidc: { issuer: "https://idp", clientId: "web" } };
    saveSession({ authorization: "Bearer t", label: "Support" });
    history.replaceState(null, "", "/ui/");
    render(<App primitives={{}} portal={FakePortal} />);
    expect((await screen.findByText(/^portal/)).textContent).toBe("portal - - Bearer t");
  });

  it("keeps the bare form without the portal component", async () => {
    login = { test: true, portal: true };
    history.replaceState(null, "", "/ui/Rider/");
    render(<App primitives={{}} />);
    await waitFor(() => expect(document.querySelector('[data-rr="login"]')).not.toBeNull());
    expect(seen).toBeNull();
  });
});

describe("signing in as the portal's choice", () => {
  const emma = { type: "Riders.Rider", signInAs: "Auth.User", id: "e1", label: "Emma Moore" };

  it("a new tab gets a test session as the identity actor, and the opener keeps its own", () => {
    const own = { authorization: "Test actor=Auth.User:z1", me: "z1", label: "Zoe" };
    saveSession(own);
    saveActAs("Rider", { id: "x1", label: "Someone" });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    signInAs("", { app: "Rider", tenant: "demo", mode: "test", actor: emma, roles: [], newTab: true });
    const url = open.mock.calls[0][0] as string;
    open.mockRestore();
    expect(url).toMatch(/^\/ui\/Rider\/#from=/);
    expect(loadSession()).toEqual(own);
    // The new tab: a browser may copy the opener's sessionStorage; the session handed over wins.
    history.replaceState(null, "", url);
    takeSession();
    expect(loadSession()).toEqual({ authorization: "Test actor=Auth.User:e1 tenant=demo", me: "e1", label: "Emma Moore" });
    expect(loadActAs("Rider")).toBeNull();
    expect(location.hash).toBe("");
  });

  it("a role alone is a session with the role", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    signInAs("", { app: "Office", tenant: "default", mode: "test", roles: ["admin"], newTab: true });
    history.replaceState(null, "", open.mock.calls[0][0] as string);
    open.mockRestore();
    sessionStorage.clear();
    takeSession();
    expect(loadSession()).toEqual({ authorization: "Test role=admin", me: undefined, label: "admin" });
  });

  it("acting as someone opens the app as them in the caller's own session", () => {
    saveSession({ authorization: "Bearer t", label: "Support" });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    signInAs("", { app: "Rider", tenant: "default", mode: "actAs", actor: emma, roles: [], newTab: true });
    expect(open.mock.calls[0][0]).toMatch(/^\/ui\/Rider\/#as=e1&label=Emma\+Moore&from=/);
    open.mockRestore();
  });
});
