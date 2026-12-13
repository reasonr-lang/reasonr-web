// Sign-in (RFC §22): in the engine's test mode — "sign in as" an actor or a
// role, in production — OIDC, the authorization code and PKCE.
import { randomUUID, type ActAs, type Login, type Session } from "@tycheg/reasonr-core";

export type { ActAs, Session } from "@tycheg/reasonr-core";

const key = "reasonr.session";

export function loadSession(): Session | null {
  try {
    const s = sessionStorage.getItem(key);
    return s ? (JSON.parse(s) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(s: Session | null) {
  try {
    if (s) sessionStorage.setItem(key, JSON.stringify(s));
    else sessionStorage.removeItem(key);
  } catch {
    /* storage is unavailable — the session lives until a reload */
  }
}


const actAsKey = (app: string) => "reasonr.actAs." + app;
const recentKey = "reasonr.actAs.recent";

export function loadActAs(app: string): ActAs | null {
  try {
    const s = sessionStorage.getItem(actAsKey(app));
    return s ? (JSON.parse(s) as ActAs) : null;
  } catch {
    return null;
  }
}

export function saveActAs(app: string, a: ActAs | null) {
  try {
    if (a) sessionStorage.setItem(actAsKey(app), JSON.stringify(a));
    else sessionStorage.removeItem(actAsKey(app));
  } catch {
    /* storage is unavailable — acting lasts until a reload */
  }
  if (a) remember(app, a);
}

/** dropActAs forgets whom this tab acts as, in every app. */
function dropActAs() {
  for (let i = sessionStorage.length - 1; i >= 0; i--) {
    const k = sessionStorage.key(i);
    if (k?.startsWith("reasonr.actAs.") && k !== recentKey) sessionStorage.removeItem(k);
  }
}

/** The users acted as lately in an app, newest first: every tab sees them. */
export function recentActAs(app: string): ActAs[] {
  try {
    const all = JSON.parse(localStorage.getItem(recentKey) ?? "{}") as Record<string, ActAs[]>;
    return all[app] ?? [];
  } catch {
    return [];
  }
}

function remember(app: string, a: ActAs) {
  try {
    const all = JSON.parse(localStorage.getItem(recentKey) ?? "{}") as Record<string, ActAs[]>;
    all[app] = [{ id: a.id, label: a.label }, ...(all[app] ?? []).filter((x) => x.id !== a.id)].slice(0, 10);
    localStorage.setItem(recentKey, JSON.stringify(all));
  } catch {
    /* no storage — no recent users */
  }
}

/**
 * The address that opens an app acting as a user: #as=<id>&label=<who>,
 * and from=<key> when the tab opening it hands its session over. The page
 * takes it once and forgets the hash.
 */
export function actAsURL(base: string, app: string, id: string, label: string, from?: string): string {
  const q = new URLSearchParams({ as: id, label });
  if (from) q.set("from", from);
  return `${base}/ui/${encodeURIComponent(app)}/#` + q.toString();
}

/** takeActAs takes #as=… from the address for the app and clears the hash. */
export function takeActAs(app: string) {
  if (!app || !location.hash.startsWith("#")) return;
  const q = new URLSearchParams(location.hash.slice(1));
  const id = q.get("as");
  if (!id) return;
  saveActAs(app, { id, label: q.get("label") || id.slice(0, 8) });
  history.replaceState(history.state, "", location.pathname + location.search);
}

/**
 * A session handed to a tab this one opens: browsers differ on whether a
 * new tab gets a copy of sessionStorage, so the session goes through
 * localStorage under a one-off key the address names. The new tab takes it
 * and removes it; one not taken in a minute is dropped.
 */
const handoffPrefix = "reasonr.handoff.";
const handoffTTL = 60_000;

interface Handoff {
  session: Session;
  at: number;
}

function handOff(s: Session): string | undefined {
  const key = randomUUID();
  try {
    localStorage.setItem(handoffPrefix + key, JSON.stringify({ session: s, at: Date.now() } satisfies Handoff));
    return key;
  } catch {
    return undefined;
  }
}

/**
 * takeSession takes the session a tab handed over (#…from=<key>), or a
 * test session (#test=…), into this tab's own; stale hand-offs go. A browser may give the new tab a copy of
 * the opener's sessionStorage: the session handed over wins, and without
 * #as=… the copy's acting as someone goes too.
 */
export function takeSession() {
  try {
    const hash = location.hash.startsWith("#") ? new URLSearchParams(location.hash.slice(1)) : null;
    // A test session the manual test driver's checklist opens the app with
    // (plan 0036): #test=<Test authorization>&label=<who>. Only a test mode
    // server accepts it.
    const test = hash?.get("test") ?? "";
    if (test.startsWith("Test ")) {
      const me = /actor=[^:\s]+:([^\s,]+)/.exec(test)?.[1];
      saveSession({ authorization: test, me, label: hash?.get("label") || "test" });
      dropActAs();
      history.replaceState(history.state, "", location.pathname + location.search);
      return;
    }
    const from = hash?.get("from") ?? null;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k?.startsWith(handoffPrefix)) continue;
      const h = JSON.parse(localStorage.getItem(k) ?? "null") as Handoff | null;
      const fresh = !!h && Date.now() - h.at < handoffTTL;
      if (k === handoffPrefix + from) {
        localStorage.removeItem(k);
        if (fresh) {
          saveSession(h!.session);
          if (!hash?.get("as")) dropActAs();
        }
      } else if (!fresh) localStorage.removeItem(k);
    }
    if (from && !hash?.get("as")) history.replaceState(history.state, "", location.pathname + location.search);
  } catch {
    /* no storage — the new tab signs in itself */
  }
}

/**
 * openSignedIn opens an app in a new tab signed in with the session s
 * (the sign-in portal's "in a new tab"), keeping this tab's own.
 */
export function openSignedIn(base: string, app: string, s: Session) {
  const key = handOff(s);
  window.open(`${base}/ui/${encodeURIComponent(app)}/` + (key ? "#" + new URLSearchParams({ from: key }) : ""), "_blank");
}

/**
 * openActingAs opens an app acting as a user in a new tab, handing it this
 * tab's session so the person stays signed in there.
 */
export function openActingAs(base: string, app: string, id: string, label: string) {
  const s = loadSession();
  window.open(actAsURL(base, app, id, label, s ? handOff(s) : undefined), "_blank");
}

/** The test mode sign-in: an actor with an identifier, roles, the data tenant. */
export function testSession(opts: { actor?: string; id?: string; roles?: string[]; tenant?: string; label?: string }): Session {
  const parts: string[] = [];
  if (opts.actor && opts.id) parts.push(`actor=${opts.actor}:${opts.id}`);
  for (const r of opts.roles ?? []) parts.push(`role=${r}`);
  let auth = "Test " + parts.join(", ");
  if (opts.tenant) auth += ` tenant=${opts.tenant}`;
  const label = opts.label ?? [opts.actor && opts.id ? `${opts.actor} ${opts.id.slice(0, 8)}` : "", ...(opts.roles ?? [])]
    .filter(Boolean)
    .join(", ");
  return { authorization: auth, me: opts.actor ? opts.id : undefined, label };
}

// ---------------------------------------------------------------------------
// OIDC: the authorization code and PKCE.

interface Discovery {
  authorization_endpoint: string;
  token_endpoint: string;
}

async function discover(issuer: string): Promise<Discovery> {
  const resp = await fetch(issuer.replace(/\/$/, "") + "/.well-known/openid-configuration");
  if (!resp.ok) throw new Error(`OIDC: discovery ${resp.status}`);
  return (await resp.json()) as Discovery;
}

function randomString(n: number) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(bytes, (b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"[b % 66]).join("");
}

async function challenge(verifier: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  let bin = "";
  new Uint8Array(digest).forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Go to the IdP sign-in page. */
export async function oidcLogin(cfg: NonNullable<Login["oidc"]>, opts: { loginHint?: string } = {}) {
  const d = await discover(cfg.issuer);
  const verifier = randomString(64);
  const state = randomString(24);
  sessionStorage.setItem("reasonr.oidc", JSON.stringify({ verifier, state, back: location.pathname + location.search }));
  const q = new URLSearchParams({
    response_type: "code",
    client_id: cfg.clientId,
    redirect_uri: redirectURI(),
    scope: (cfg.scopes ?? ["openid"]).join(" "),
    code_challenge: await challenge(verifier),
    code_challenge_method: "S256",
    state,
  });
  // Who signs in, as the app asked them (a phone number): the IdP starts there.
  if (opts.loginHint) q.set("login_hint", opts.loginHint);
  location.assign(`${d.authorization_endpoint}?${q}`);
}

function redirectURI() {
  return location.origin + "/ui/";
}

/** The return from the IdP: exchanging the code for a token. null — not a return from the IdP. */
export async function oidcCallback(cfg: NonNullable<Login["oidc"]>): Promise<Session | null> {
  const q = new URLSearchParams(location.search);
  const code = q.get("code");
  const saved = sessionStorage.getItem("reasonr.oidc");
  if (!code || !saved) return null;
  const { verifier, state, back } = JSON.parse(saved) as { verifier: string; state: string; back: string };
  sessionStorage.removeItem("reasonr.oidc");
  if (q.get("state") !== state) throw new Error("OIDC: state does not match");
  const d = await discover(cfg.issuer);
  const resp = await fetch(d.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectURI(),
      client_id: cfg.clientId,
      code_verifier: verifier,
    }),
  });
  if (!resp.ok) throw new Error(`OIDC: token ${resp.status}`);
  const tok = (await resp.json()) as { access_token: string; id_token?: string };
  const claims = jwtClaims(tok.access_token);
  history.replaceState(null, "", back || "/ui/");
  return { authorization: "Bearer " + tok.access_token, me: claims.sub as string | undefined, label: String(claims.name ?? claims.sub ?? "") };
}

function jwtClaims(token: string): Record<string, unknown> {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// The engine's session (BFF): the engine signs in through the identity
// provider and keeps the tokens; the browser has an httpOnly cookie.

/** engineSession asks the engine whose session the cookie is; null — none. */
export async function engineSession(base: string): Promise<Session | null> {
  const resp = await fetch(base + "/auth/me", { headers: { "X-Reasonr-Session": "1" } });
  if (!resp.ok) return null;
  const me = (await resp.json()) as { me?: string; name?: string; tenant?: string };
  return { authorization: "", cookie: true, me: me.me, label: me.name || me.me?.slice(0, 8) || "" };
}

/** engineSignIn goes to the engine's sign-in for the app: the identity provider, then back here. */
export function engineSignIn(base: string, app: string, opts: { hint?: string; tenant?: string } = {}) {
  const q = new URLSearchParams({ app, back: location.pathname + location.search });
  if (opts.hint) q.set("hint", opts.hint);
  if (opts.tenant) q.set("tenant", opts.tenant);
  location.assign(`${base}/auth/login?${q}`);
}

/** engineSignOut ends the engine's session and the provider's, then comes back to the app. */
export function engineSignOut(base: string, app: string) {
  location.assign(`${base}/auth/logout?` + new URLSearchParams({ back: `/ui/${encodeURIComponent(app)}/` }));
}
