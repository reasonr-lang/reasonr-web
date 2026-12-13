// The phone sign-in on the app's own screens (reasonr-auth plan 0035,
// §4.9): the identity provider brokers a customer app's sign-in to the
// engine, which returns the person here (?_phone=1) to give the code it
// texted. The app's own SignIn screen draws it when it takes phone; else
// this plain form does.
import { useEffect, useState } from "react";
import { sessionHeader } from "@tycheg/reasonr-core";

/** PhoneStep is the phone sign-in under way: what the app's screen needs. */
export interface PhoneStep {
  /** The phone the code went to; none — ask it. */
  phone?: string;
  sent: boolean;
  /** Text a code to the phone. */
  start(phone: string): Promise<void>;
  /** Check the code: a right one signs in (the page goes on). */
  verify(code: string): Promise<void>;
  /** What went wrong last: phone, code, unsent. */
  error?: string;
}

/** phonePending reports whether the address is the return of a phone sign-in. */
export function phonePending(): boolean {
  return new URLSearchParams(location.search).has("_phone");
}

async function post(base: string, path: string, body: unknown): Promise<Record<string, string>> {
  const resp = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", [sessionHeader]: "1" },
    body: JSON.stringify(body),
  });
  const out = (await resp.json().catch(() => ({}))) as Record<string, string>;
  if (!resp.ok) throw new Error(out.error || String(resp.status));
  return out;
}

/** usePhoneStep keeps the phone sign-in's state against the engine; off — none. */
export function usePhoneStep(base: string, on = true): PhoneStep | null {
  const [state, setState] = useState<{ phone?: string; sent: boolean; error?: string } | null>(null);
  useEffect(() => {
    if (!on) return;
    fetch(base + "/auth/phone/state").then(
      (r) => (r.ok ? r.json() : { sent: false, error: "expired" }),
      () => ({ sent: false, error: "expired" }),
    ).then((s: { phone?: string; sent: boolean; error?: string }) => setState({ phone: s.phone || undefined, sent: !!s.sent, error: s.error }));
  }, [base, on]);
  if (!on || !state) return null;
  return {
    ...state,
    start: async (phone) => {
      try {
        const out = await post(base, "/auth/phone/start", { phone });
        setState({ phone: out.phone, sent: true });
      } catch (e) {
        setState((s) => ({ ...(s ?? { sent: false }), error: (e as Error).message }));
      }
    },
    verify: async (code) => {
      try {
        const out = await post(base, "/auth/phone/verify", { code });
        location.assign(out.redirect);
      } catch (e) {
        setState((s) => ({ ...(s ?? { sent: true }), error: (e as Error).message }));
      }
    },
  };
}

/** PhoneForm is the plain phone and code form. */
export function PhoneForm({ step }: { step: PhoneStep }) {
  const [phone, setPhone] = useState(step.phone ?? "");
  const [code, setCode] = useState("");
  if (step.error === "expired") return <p data-rr="phone:expired">The sign-in has expired: start again.</p>;
  return step.sent ? (
    <form data-rr="phone:code" onSubmit={(e) => (e.preventDefault(), void step.verify(code))}>
      <p>We texted a code to {step.phone}.</p>
      <input data-rr="phone:code:input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
      {step.error === "code" && <p data-rr="phone:error">The code is wrong.</p>}
      <button type="submit" data-rr="phone:verify">Sign in</button>
      <button type="button" data-rr="phone:resend" onClick={() => step.phone && void step.start(step.phone)}>Send again</button>
    </form>
  ) : (
    <form data-rr="phone:number" onSubmit={(e) => (e.preventDefault(), void step.start(phone))}>
      <input data-rr="phone:input" type="tel" autoComplete="tel" placeholder="+1 512 555 0101" value={phone} onChange={(e) => setPhone(e.target.value)} autoFocus />
      {step.error === "phone" && <p data-rr="phone:error">Check the number.</p>}
      <button type="submit" data-rr="phone:start">Send a code</button>
    </form>
  );
}
