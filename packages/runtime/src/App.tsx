// The app shell: login, the manifest, the routes /ui/{App}/{Screen}?parameters,
// a screen with data, messages and notifications (RFC §22).
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { AssistantChat } from "./assistant";
import { Tours } from "./tours";
import { Api, ApiError, BrandContext, LangContext, formatMessage, ScreenView, detectLang, dir, humanize, pickLang, savedLang, setServedTexts, translate, useLang, randomUUID, receipt, renderRoot, saveLang, sendReceipts, type Lang, type Login, type Manifest, type Msg, type Node, type Registry, type Screen, type ScreenData, type ScreenEnv, type Tour, type Value } from "@reasonr/core";
import {
  engineSession, engineSignIn, engineSignOut, loadActAs, loadSession, oidcCallback, oidcLogin, openActingAs, openSignedIn, recentActAs,
  saveActAs, saveSession, takeActAs, takeSession, testSession, type ActAs, type Session,
} from "./session";
import { PhoneForm, phonePending, usePhoneStep, type PhoneStep } from "./phone";
import { desktopNotify } from "./desktop";

export interface AppProps {
  /** Primitive implementations: the module's own over the catalog. */
  primitives: Registry;
  /** The engine address; the same origin by default. */
  base?: string;
  /** The shell: the header, the menu, the content; a simple one by default. */
  shell?: ComponentType<ShellProps>;
  /** The sign-in screen by the IdP; a button by default. */
  signIn?: ComponentType<SignInProps>;
  /**
   * The sign-in portal (the authentication module's @reasonr/auth-web):
   * choosing an app, an actor type, a role and a person, where the engine
   * offers it; a bare "sign in as" form without it.
   */
  portal?: ComponentType<PortalProps>;
}

/**
 * PortalChoice is whom the sign-in portal chose: the runtime signs in with
 * the test scheme as them (mode test) or acts as them (mode actAs).
 */
export interface PortalChoice {
  app: string;
  tenant: string;
  mode: "test" | "actAs";
  /** The app's actor type, the session's one (the identity actor), the id, who it is; none — a role alone. */
  actor?: { type: string; signInAs: string; id: string; label: string };
  roles: string[];
  newTab: boolean;
}

/** PortalProps are what the sign-in portal gets. */
export interface PortalProps {
  base?: string;
  app?: string;
  authorization?: string;
  tenant?: string;
  onSignIn(choice: PortalChoice): void;
  /** Sign in to the app with one's own account at the identity provider; none — not offered. */
  onAccount?(app: string): void;
}

/**
 * signInAs signs in as the portal's choice: a test session, or acting as
 * the person in the caller's own; in this tab (the app opens) or a new one.
 */
export function signInAs(base: string, c: PortalChoice) {
  const app = `${base}/ui/${encodeURIComponent(c.app)}/`;
  if (c.mode === "actAs") {
    if (!c.actor) return;
    if (c.newTab) return openActingAs(base, c.app, c.actor.id, c.actor.label);
    saveActAs(c.app, { id: c.actor.id, label: c.actor.label });
    return location.assign(app);
  }
  const s = testSession({
    actor: c.actor?.signInAs, id: c.actor?.id, roles: c.roles, tenant: c.tenant === "default" ? undefined : c.tenant,
    label: c.actor ? c.actor.label + (c.roles.length ? ", " + c.roles.join(", ") : "") : c.roles.join(", "),
  });
  if (c.newTab) return openSignedIn(base, c.app, s);
  saveSession(s);
  saveActAs(c.app, null);
  location.assign(app);
}

/**
 * SignInProps are what an app's own sign-in screen gets: the app and the
 * sign-in by the IdP, with a hint of who signs in (a phone number).
 */
export interface SignInProps {
  app: string;
  signIn(loginHint?: string): void;
  /**
   * The phone sign-in under way: the identity provider brought the person
   * back to give the code the engine texted (reasonr-auth plan 0035).
   */
  phone?: PhoneStep;
}

export interface ShellProps {
  title: string;
  user: string;
  menu: ReactNode;
  messages: ReactNode;
  content: ReactNode;
  onLogout(): void;
}

export interface Route {
  app: string;
  screen: string;
  params: Record<string, Value>;
  /** The unit of work position for the first data read (_after in the address). */
  after?: string;
}

export function parseRoute(): Route {
  const parts = location.pathname.replace(/^\/ui\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const params: Record<string, Value> = {};
  let after: string | undefined;
  new URLSearchParams(location.search).forEach((v, k) => {
    if (k === "code" || k === "state" || k === "_phone") return;
    if (k === "_after") {
      after = v;
      return;
    }
    try {
      params[k] = JSON.parse(v);
    } catch {
      params[k] = v;
    }
  });
  return { app: parts[0] ?? "", screen: parts[1] ?? "", params, after };
}

/** A string that the address would read back as another value (2019, true): it goes quoted. */
function readsAsJSON(s: string): boolean {
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
}

export function routeURL(r: Route): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(r.params)) {
    if (v !== undefined && v !== null) q.set(k, typeof v === "string" && !readsAsJSON(v) ? v : JSON.stringify(v));
  }
  const qs = q.toString();
  return `/ui/${encodeURIComponent(r.app)}/${encodeURIComponent(r.screen)}${qs ? "?" + qs : ""}`;
}

export function App({ primitives, base = "", shell, signIn: SignIn, portal: Portal }: AppProps) {
  const [session, setSession] = useState<Session | null>(() => {
    takeSession();
    return loadSession();
  });
  const [login, setLogin] = useState<Login | null>(null);
  const [route, setRoute] = useState<Route>(parseRoute);
  // The user this tab acts as in the app: from #as=… once, then the tab's own.
  const [actAs, setActAsState] = useState<ActAs | null>(() => {
    const app = parseRoute().app;
    takeActAs(app);
    return loadActAs(app);
  });
  const setActAs = useCallback((a: ActAs | null) => {
    saveActAs(route.app, a);
    setActAsState(a);
  }, [route.app]);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [problem, setProblem] = useState<string>("");
  const [msgs, setMsgs] = useState<(Msg & { id: number })[]>([]);
  const msgSeq = useRef(0);
  const [lang, setLangState] = useState<Lang>(detectLang);
  const [langs, setLangs] = useState<readonly string[] | undefined>();
  const langState = useMemo(() => ({ lang, languages: langs, setLang: (l: Lang) => (saveLang(l), setLangState(l)) }), [lang, langs]);
  const api = useMemo(() => new Api(base, session, lang, actAs), [base, session, lang, actAs]);
  // A tour whose steps act plays in the person's training tenant (compiler
  // plan 0059, R3): their own sign-in in a tenant filled by the tour's
  // demo, under a banner; the tour's end brings them back. In test mode a
  // new one each time, its test sign-in naming it; elsewhere the person's
  // of the day, which every call names.
  const [training, setTraining] = useState<{ tour: string; tenant: string; real: Session } | null>(null);
  // One move at a time: a manifest read again meanwhile mounts the player
  // anew, which would start the tour, and move it, once more.
  const moving = useRef(false);
  const train = useMemo(() => {
    if (!login?.training || !session || actAs || !route.app) return undefined;
    const test = !session.cookie && session.authorization.startsWith("Test ");
    if (login.test && !test) return undefined;
    return async (t: Tour) => {
      if (moving.current) return;
      moving.current = true;
      try {
        const tenant = await api.training(route.app, t.name);
        setTraining({ tour: t.name, tenant, real: session });
        setSession(test && login.test ? { ...session, authorization: withTenant(session.authorization, tenant) } : { ...session, tenant });
      } finally {
        moving.current = false;
      }
    };
  }, [api, login, session, actAs, route.app]);
  const untrain = useCallback(() => {
    if (!training) return;
    setSession(training.real);
    setTraining(null);
    // A test mode's training tenant goes; the person's of the day stays till its reset.
    if (login?.test) void fetch(base + "/_test/tenants/" + encodeURIComponent(training.tenant), { method: "DELETE" }).catch(() => {});
  }, [base, training, login]);

  // The engine's session (BFF): whose its cookie is, once the engine says it keeps sessions.
  const [engineChecked, setEngineChecked] = useState(false);
  const phone = usePhoneOnReturn(base);
  useEffect(() => {
    new Api(base, null).login().then(setLogin, (e) => setProblem(String(e)));
  }, [base]);
  useEffect(() => {
    if (!login?.session || session) return setEngineChecked(true);
    engineSession(base).then((s) => {
      if (s) (saveSession(s), setSession(s));
      setEngineChecked(true);
    }, () => setEngineChecked(true));
  }, [base, login, session]);
  useEffect(() => {
    if (login?.oidc && !session) {
      oidcCallback(login.oidc).then((s) => s && (saveSession(s), setSession(s)), (e) => setProblem(String(e)));
    }
  }, [login, session]);
  // The app's languages (plan 0053, U1): the person's choice or the
  // browser's among them, else the app's base language (a Russian app for
  // an English browser), its runtime's texts from the manifest, the page's
  // direction by the language.
  useEffect(() => {
    if (!manifest) return;
    setServedTexts(manifest.lang, manifest.texts);
    const available = manifest.languages ?? [manifest.lang];
    setLangs(available);
    const l = available.includes(lang) ? lang : pickLang(available, manifest.lang);
    if (l !== lang && (!savedLang() || !available.includes(savedLang()!))) setLangState(l);
  }, [manifest, lang]);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir(lang);
  }, [lang]);
  useEffect(() => {
    const pop = () => setRoute(parseRoute());
    addEventListener("popstate", pop);
    return () => removeEventListener("popstate", pop);
  }, []);
  useEffect(() => {
    if (!session || !route.app) return;
    setManifest(null);
    setProblem("");
    api.manifest(route.app).then(setManifest, (e) =>
      setProblem(
        e instanceof ApiError && e.status === 403
          ? api.actAs
            ? translate(lang, "noActAs", { who: api.actAs.label, appName: route.app, why: e.body.trim() })
            : translate(lang, "noAccess", { appName: route.app })
          : String(e),
      ),
    );
  }, [api, session, route.app]);
  // The manifest names the actor type acted as: the WebSocket needs it.
  useEffect(() => {
    if (actAs && manifest?.actor && actAs.actor !== manifest.actor) setActAs({ ...actAs, actor: manifest.actor });
  }, [actAs, manifest, setActAs]);
  // The receipts go to the engine when the app asks for them (F16).
  useEffect(() => {
    sendReceipts(manifest?.receipts ? (batch) => api.receipts(manifest.app, batch) : null);
    return () => sendReceipts(null);
  }, [api, manifest]);
  // A crash of the app is a receipt too (compiler plan 0048, O4): the
  // screen it broke on, never the error's text.
  const screenNow = useRef("app");
  screenNow.current = route.screen || "app";
  useEffect(() => {
    const crash = () => receipt("crash", screenNow.current);
    addEventListener("error", crash);
    addEventListener("unhandledrejection", crash);
    return () => {
      removeEventListener("error", crash);
      removeEventListener("unhandledrejection", crash);
    };
  }, []);
  // An open page outlives a new model: a screen description by an old hash
  // is gone (404), and the page rereads the manifest.
  const stale = useCallback(() => {
    if (route.app) api.manifest(route.app).then(setManifest, (e) => setProblem(String(e)));
  }, [api, route.app]);
  // A message stays a while (an error longer) or until it is closed.
  const unsay = useCallback((id: number) => setMsgs((old) => old.filter((m) => m.id !== id)), []);
  const say = useCallback((m: Msg) => {
    const id = ++msgSeq.current;
    setMsgs((old) => [...old.slice(-4), { ...m, id }]);
    setTimeout(() => unsay(id), m.kind === "error" ? errorShown : notificationShown);
  }, [unsay]);
  const texts = useRef<Manifest["messages"]>(undefined);
  texts.current = manifest?.messages;
  const title = useRef("");
  title.current = manifest?.title ?? "";
  useEffect(() => api.subscribe(
    (n) => {
      // The model's text with its arguments, its plurals (plan 0053, U1).
      const text = formatMessage(texts.current?.[(n.type ? n.type + "." : "") + n.name]?.text ?? humanize(n.name), lang, n.args ?? {});
      say({ kind: "notification", name: n.name, text });
      // In the desktop app, the system's notification while the window is away (U5).
      desktopNotify(title.current, text, location.pathname + location.search);
    },
    (pos, types) => dispatchEvent(new CustomEvent<Change>(changeEvent, { detail: { position: pos, types } })),
  ), [api, say, lang]);

  const navigate = useCallback((screen: string, params: Record<string, Value>) => {
    const r = { app: route.app, screen, params };
    // The engine answers from another model (a rollout, compiler plan
    // 0046): the next screen loads the page again, with the new model and
    // the runtime that serves it.
    if (api.modelChanged) {
      location.assign(routeURL(r));
      return;
    }
    history.pushState(null, "", routeURL(r));
    setRoute(r);
  }, [route.app, api]);
  const logout = () => {
    setActAs(null);
    saveSession(null);
    if (session?.cookie) return engineSignOut(base, route.app);
    setSession(null);
    setManifest(null);
  };

  // The sign-in portal: at /ui/ to choose an app and a person; for an app
  // without a session where the test sign-in works.
  const demoTenant = login && !login.test ? login.demo?.[0] : undefined;
  const portal = (app?: string) =>
    Portal && login?.portal && (login.test || demoTenant || session) ? (
      <Portal base={base} app={app} tenant={demoTenant} authorization={login.test || demoTenant || session?.cookie ? undefined : session?.authorization}
        onSignIn={(c) => signInAs(base, c)} onAccount={login.session ? (a) => engineSignIn(base, a) : undefined} />
    ) : null;
  if (!route.app) return (login ? portal() : <p>…</p>) ?? <p>Set the app in the address: /ui/&lt;App&gt;</p>;
  const acting = actAs && session && <ActingBar app={route.app} actAs={actAs} onSwitch={setActAs} />;
  if (problem) return <>{acting}<p data-rr="problem">{problem}</p></>;
  if (!session && phone) return SignIn ? <SignIn app={route.app} signIn={() => {}} phone={phone} /> : <PhoneForm step={phone} />;
  if (!session) {
    if (!login || !engineChecked) return <p>…</p>;
    if (login.test || (demoTenant && !login.oidc && !login.session)) return portal(route.app) ?? <TestLogin onLogin={(s) => (saveSession(s), setSession(s))} />;
    if (login.session && SignIn) return <SignIn app={route.app} signIn={(hint) => engineSignIn(base, route.app, { hint })} />;
    if (login.session) return <button data-rr="signin" onClick={() => engineSignIn(base, route.app)}>Sign in</button>;
    if (login.oidc && SignIn) return <SignIn app={route.app} signIn={(hint) => void oidcLogin(login.oidc!, { loginHint: hint })} />;
    if (login.oidc) return <button onClick={() => void oidcLogin(login.oidc!)}>Sign in</button>;
    return <p>Sign-in is not configured: ingress.ui.auth.oidc</p>;
  }
  if (!manifest) return <p>…</p>;
  const screen = route.screen || startScreen(manifest);
  const messages = (
    <div data-rr="messages">
      {msgs.map((m) => <Toast key={m.id} m={m} close={() => unsay(m.id)} />)}
    </div>
  );
  const env0: ScreenEnv = {
    api, manifest, params: {}, states: manifest.states ?? {}, me: actAs ? actAs.id : session.me, registry: primitives,
    view: { version: 1, app: manifest.app, screen: "", lang: manifest.lang, platform: "web", title: manifest.title, nodes: [], types: manifest.types, messages: manifest.messages },
    navigate, back: () => history.back(), reload: () => {}, say,
    href: (s, p) => routeURL({ app: route.app, screen: s, params: p }),
  };
  const Shell = shell ?? DefaultShell;
  return (
    <LangContext.Provider value={langState}>
      <BrandContext.Provider value={manifest.theme}>
      {acting}
      <Shell
        title={manifest.title}
        user={actAs ? actAs.label : session.label}
        menu={renderRoot(env0)}
        messages={messages}
        onLogout={logout}
        content={screen && <ScreenPage key={screen + JSON.stringify(route.params)} env0={env0} name={screen} params={route.params} after={route.after} stale={stale} />}
      />
      {login?.assistant && <AssistantChat api={api} tours={manifest.tours} />}
      <Tours manifest={manifest} user={actAs ? actAs.id : (session.me ?? session.label ?? "")} screen={screen ?? ""} navigate={(s) => navigate(s, {})}
        train={training ? undefined : train} training={training?.tour} untrain={untrain} />
      {training && <div data-rr="training" role="status" style={{ position: "fixed", top: 0, left: "50%", transform: "translateX(-50%)", zIndex: 2700,
        padding: "4px 14px", borderRadius: "0 0 8px 8px", background: "#fa8c16", color: "#fff", font: "600 13px/20px system-ui, sans-serif" }}>
        {translate(lang, "training")}</div>}
      </BrandContext.Provider>
    </LangContext.Provider>
  );
}

/**
 * ActingBar says whom the tab acts as: the user, a switch to another one
 * acted as lately, and a way back to oneself.
 */
function ActingBar({ app, actAs, onSwitch }: { app: string; actAs: ActAs; onSwitch(a: ActAs | null): void }) {
  const recent = recentActAs(app).filter((a) => a.id !== actAs.id);
  return (
    <div data-rr="acting" role="status" style={{
      position: "fixed", top: 8, left: "50%", transform: "translateX(-50%)", zIndex: 2000, display: "flex", alignItems: "center", gap: 8,
      maxWidth: "calc(100vw - 32px)", padding: "4px 6px 4px 12px", borderRadius: 999, background: "#d46b08", color: "#fff",
      font: "13px/20px system-ui, sans-serif", boxShadow: "0 2px 8px rgba(0,0,0,.25)",
    }}>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        Acting as <strong data-rr="acting:label">{actAs.label}</strong>
      </span>
      {recent.length > 0 && (
        <select data-rr="acting:switch" aria-label="Act as another user" value=""
          style={{ maxWidth: 140, border: 0, borderRadius: 999, padding: "1px 4px", font: "inherit" }}
          onChange={(e) => {
            const a = recent.find((x) => x.id === e.target.value);
            if (a) onSwitch(a);
          }}>
          <option value="" disabled>Switch…</option>
          {recent.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
      )}
      <button type="button" data-rr="acting:stop" onClick={() => onSwitch(null)}
        style={{ border: 0, borderRadius: 999, padding: "1px 10px", background: "rgba(255,255,255,.25)", color: "inherit", font: "inherit", cursor: "pointer" }}>
        Stop
      </button>
    </div>
  );
}

/** A toast: a message or a notification, with its receipt when it shows. */
function Toast({ m, close }: { m: Msg & { id: number }; close(): void }) {
  useEffect(() => receipt(m.kind === "error" ? "error" : "notification", m.name), [m]);
  return (
    <div data-rr={`${m.kind}:${m.name}`} className={`rr-${m.kind}`}>
      <span>{m.text}</span>
      <button type="button" data-rr="close" aria-label="×" onClick={close}>×</button>
    </div>
  );
}

/** A screen: the description by hash from the manifest and the data in one request. */
function ScreenPage({ env0, name, params, after: first, stale }: {
  env0: ScreenEnv; name: string; params: Record<string, Value>; after?: string; stale: () => void;
}) {
  const { lang } = useLang();
  const [view, setView] = useState<Screen | null>(null);
  const [data, setData] = useState<ScreenData | null>(null);
  const reads = useRef<string[] | undefined>(undefined);
  reads.current = data?.reads;
  const [problem, setProblem] = useState("");
  const after = useRef<string | undefined>(first);
  const reread = useRef(""); // the hash the manifest was reread for
  const { api, manifest } = env0;
  const load = useCallback(() => {
    api.data(manifest.app, name, params, after.current).then(setData, (e) => {
      receipt("failed", name);
      setProblem(String(e));
    });
  }, [api, manifest.app, name, params]);
  // The time from opening the screen to its first data (compiler plan 0048, O4).
  const openedAt = useRef(0);
  useEffect(() => {
    openedAt.current = performance.now();
  }, [name]);
  const live = view ? hasLive(view.nodes) : false;
  useEffect(() => {
    if (!live) return;
    // A live screen is watched over the WebSocket: the engine sends the
    // nodes that changed (compiler plan 0049). A screen the engine does not
    // stream rereads its data when records change, at most once a second
    // (plan 0027).
    let streaming = false;
    const stopStream = api.liveScreen(manifest.app, name, params, (d) => {
      streaming = true;
      setData(d);
    }, () => {
      streaming = false;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latest = 0;
    const on = (e: Event) => {
      const c = (e as CustomEvent<Change>).detail;
      if (streaming || !touches(c, reads.current)) return;
      latest = Math.max(latest, c.position);
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        after.current = String(latest); // read at least what changed
        load();
      }, liveDelay);
    };
    addEventListener(changeEvent, on);
    return () => {
      removeEventListener(changeEvent, on);
      if (timer) clearTimeout(timer);
      stopStream();
    };
  }, [live, load, api, manifest.app, name, params]);
  useEffect(() => {
    const hash = manifest.screens[name];
    if (!hash) {
      setProblem(translate(lang, "noScreen", { screenName: name }));
      return;
    }
    api.screen(manifest.app, name, hash).then(setView, (e) => {
      if (e instanceof ApiError && e.status === 404 && reread.current !== hash) {
        reread.current = hash;
        stale();
        return;
      }
      receipt("failed", name);
      setProblem(String(e));
    });
    load();
  }, [api, manifest, name, load, stale]);
  const opened = !!view && !!data;
  useEffect(() => {
    if (opened) receipt("screen", name, Math.round(performance.now() - openedAt.current));
  }, [opened, name]);
  if (problem) return <p data-rr="problem">{problem}</p>;
  if (!view || !data) return <p>…</p>;
  const env: ScreenEnv = {
    // The engine's reading of the parameters wins: the address does not know their types.
    ...env0, view, params: { ...params, ...data.params }, states: data.nodes,
    reload: (pos) => {
      after.current = pos;
      load();
    },
    after: () => after.current,
  };
  return (
    <section>
      <h1>{view.title}</h1>
      <ScreenView env={env} />
    </section>
  );
}

function DefaultShell({ title, user, menu, messages, content, onLogout }: ShellProps) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", minHeight: "100vh", fontFamily: "system-ui" }}>
      <nav style={{ borderRight: "1px solid #ddd", padding: 16 }}>
        <strong>{title}</strong>
        <div>{menu}</div>
      </nav>
      <main style={{ padding: 16 }}>
        <header style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <span data-rr="user">{user}</span>
          <button onClick={onLogout}>Sign out</button>
        </header>
        {messages}
        {content}
      </main>
    </div>
  );
}

/** The engine's test mode login (§5.5): an actor with an identifier, or roles. */
function TestLogin({ onLogin }: { onLogin(s: Session): void }) {
  const [actor, setActor] = useState("");
  const [id, setID] = useState<string>(() => randomUUID());
  const [roles, setRoles] = useState("");
  const [tenant, setTenant] = useState("");
  return (
    <form
      data-rr="login"
      style={{ display: "grid", gap: 8, maxWidth: 360, margin: "10vh auto", fontFamily: "system-ui" }}
      onSubmit={(e) => {
        e.preventDefault();
        onLogin(testSession({ actor: actor || undefined, id, roles: roles.split(/[\s,]+/).filter(Boolean), tenant: tenant || undefined }));
      }}
    >
      <strong>Sign in as (test mode)</strong>
      <input data-rr="login:actor" placeholder="Actor: Customer" value={actor} onChange={(e) => setActor(e.target.value)} />
      <input data-rr="login:id" placeholder="Identifier" value={id} onChange={(e) => setID(e.target.value)} />
      <input data-rr="login:roles" placeholder="Roles: admin, support" value={roles} onChange={(e) => setRoles(e.target.value)} />
      <input data-rr="login:tenant" placeholder="Tenant" value={tenant} onChange={(e) => setTenant(e.target.value)} />
      <button data-rr="login:submit" type="submit">Sign in</button>
    </form>
  );
}

/** The window event of a change signal; its detail is the position. */
export const changeEvent = "reasonr:change";

/** A change signal: the position and the changed types, when the engine names them. */
export interface Change {
  position: number;
  types?: string[];
}

/**
 * touches reports whether a change concerns a screen that reads the types
 * reads (plan 0027): without either list, every change does.
 */
export function touches(c: Change, reads: string[] | undefined): boolean {
  if (!c.types || !reads?.length) return true;
  return c.types.some((t) => reads.includes(t));
}

/**
 * startScreen is the screen an app opens on: the first one of its layout
 * (the menu) the user may see. Screens in the manifest are by name, and the
 * first by name may be a card that needs its record.
 */
function startScreen(m: Manifest): string {
  const states = m.states ?? {};
  const first = (nodes: Node[] | undefined): string | undefined => {
    for (const n of nodes ?? []) {
      if (states[String(n.id)]?.hidden) continue;
      const s = n.to?.screen ?? first(n.children);
      if (s) return s;
    }
    return undefined;
  };
  return first(m.nodes) ?? Object.keys(m.screens)[0] ?? "";
}

/** How long a notification and an error stay on the screen (ms). */
const notificationShown = 5000;
const errorShown = 8000;

/** How long a live screen waits to reread after a change signal (ms). */
export const liveDelay = 1000;


/** hasLive reports whether a screen has a node bound with live: true. */
function hasLive(nodes: Screen["nodes"] | undefined): boolean {
  for (const n of nodes ?? []) {
    if (n.params?.some((p) => p.name === "live" && p.value?.value === true)) return true;
    if (hasLive(n.children)) return true;
  }
  return false;
}

/** usePhoneOnReturn is the phone sign-in's step when the address is its return. */
function usePhoneOnReturn(base: string): PhoneStep | null {
  const [pending] = useState(phonePending);
  return usePhoneStep(base, pending);
}

// withTenant is a test sign-in in another data tenant: its tenant= part
// replaced or added.
export function withTenant(authorization: string, tenant: string): string {
  // Its parts go by commas or spaces, as the engine reads them.
  const parts = authorization.slice("Test ".length).split(/[\s,]+/).filter((p) => p && !p.startsWith("tenant="));
  return "Test " + ["tenant=" + tenant, ...parts].join(", ");
}

