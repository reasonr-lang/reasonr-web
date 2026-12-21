// The phone sign-in on the app's own screens (reasonr-auth plan 0035): the
// identity provider brings the person back (?_phone=1) to give the code
// the engine texted; a right code goes on to the identity provider.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type SignInProps } from "@reasonr/runtime";

let calls: { url: string; body?: string; session?: string }[] = [];
let state: Record<string, unknown> = {};
const assign = vi.fn();

beforeEach(() => {
  calls = [];
  state = { app: "Rider", phone: "+15125550101", sent: true };
  assign.mockReset();
  vi.stubGlobal("location", {
    pathname: "/ui/Rider/", search: "?_phone=1", hash: "", origin: "http://engine", href: "http://engine/ui/Rider/?_phone=1", assign,
  });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body as string | undefined, session: (init?.headers as Record<string, string> | undefined)?.["X-Reasonr-Session"] });
    const json = (status: number, v: unknown) => ({ ok: status < 300, status, json: async () => v, text: async () => JSON.stringify(v) });
    switch (url) {
      case "/app/_login":
        return json(200, { session: true });
      case "/auth/me":
        return json(401, {});
      case "/auth/phone/state":
        return json(200, state);
      case "/auth/phone/start":
        return json(200, { phone: "+15125550199", sent: true });
      case "/auth/phone/verify":
        return JSON.parse(init!.body as string).code === "000000"
          ? json(200, { redirect: "http://sso/realms/acme/broker/phone/endpoint?code=c1&state=s1" })
          : json(400, { error: "code" });
    }
    return json(404, {});
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the phone sign-in", () => {
  it("asks the code, refuses a wrong one and goes on with a right one", async () => {
    render(<App primitives={{}} />);
    const input = await waitFor(() => {
      const e = document.querySelector('[data-rr="phone:code:input"]');
      if (!e) throw new Error("no code input");
      return e as HTMLInputElement;
    });
    expect(screen.getByText(/\+15125550101/)).toBeTruthy();
    fireEvent.change(input, { target: { value: "123456" } });
    fireEvent.click(screen.getByText("Sign in"));
    await screen.findByText("The code is wrong.");
    fireEvent.change(input, { target: { value: "000000" } });
    fireEvent.click(screen.getByText("Sign in"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("http://sso/realms/acme/broker/phone/endpoint?code=c1&state=s1"));
    expect(calls.filter((c) => c.url === "/auth/phone/verify").every((c) => c.session === "1")).toBe(true);
  });

  it("asks the phone first when the app gave none", async () => {
    state = { app: "Rider", sent: false };
    render(<App primitives={{}} />);
    const input = await waitFor(() => {
      const e = document.querySelector('[data-rr="phone:input"]');
      if (!e) throw new Error("no phone input");
      return e as HTMLInputElement;
    });
    fireEvent.change(input, { target: { value: "+1 512 555 0199" } });
    fireEvent.click(screen.getByText("Send a code"));
    await screen.findByText(/We texted a code to \+15125550199/);
    expect(calls.find((c) => c.url === "/auth/phone/start")?.body).toBe(JSON.stringify({ phone: "+1 512 555 0199" }));
  });

  it("gives the step to the app's own sign-in screen", async () => {
    let seen: SignInProps | undefined;
    const SignIn = (p: SignInProps) => {
      seen = p;
      return <p>own screen {p.phone?.phone}</p>;
    };
    render(<App primitives={{}} signIn={SignIn} />);
    await screen.findByText("own screen +15125550101");
    expect(seen?.phone?.sent).toBe(true);
  });
});
