// The tours' player and the help mode (compiler plan 0059): a tour starts
// on a person's first visit of the app or when its flag turns on for them,
// or from the help menu; each step shows its text beside the node it
// points at, a step that acts waits for the person's command. The help
// mode marks every node with a hint; a click shows it. The progress is the
// browser's, and the model's too when the app has TourProgress beside the
// menu (compiler plan 0059, R4): the player merges both.
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  commandEvent, mergeMarks, onTourKeeper, receipt, tourEvent, tourKeeper, toursStartThemselves,
  type CommandDone, type Manifest, type Tour, type TourKeeper, type TourMarks,
} from "@reasonr/core";

/** The tours a person finished or skipped, by app: kept in the browser. */
type Progress = TourMarks;

function progressKey(app: string, user: string): string {
  return "reasonr.tours." + app + "." + user;
}

function loadProgress(app: string, user: string): Progress {
  try {
    const raw = localStorage.getItem(progressKey(app, user));
    if (raw) return JSON.parse(raw) as Progress;
  } catch {
    // no storage: every tour is new
  }
  return { done: [], skipped: [] };
}

function saveProgress(app: string, user: string, p: Progress): void {
  try {
    localStorage.setItem(progressKey(app, user), JSON.stringify(p));
  } catch {
    // no storage
  }
}

/** shortName is a screen's name without its bounded context. */
function shortName(s: string): string {
  return s.slice(s.lastIndexOf(".") + 1);
}

/** sameScreen reports whether two screen names, full or short, are one screen. */
function sameScreen(a: string, b: string): boolean {
  return a === b || shortName(a) === shortName(b);
}

/** anchorOf finds the element a step points at: its place, else its field's input. */
export function anchorOf(step: { place?: string; field?: string }): Element | null {
  if (step.place) {
    const el = document.querySelector(`[data-rr="place:${CSS.escape(step.place)}"]`);
    if (el) return el;
  }
  if (step.field) {
    return document.querySelector(`[data-rr$=".${CSS.escape(step.field)}"]`);
  }
  return null;
}

/** startable are the tours that start by themselves now: first visits, flags turned on. */
export function startable(tours: Tour[], features: string[], p: Progress): Tour[] {
  return tours.filter((t) => !p.done.includes(t.name) && !p.skipped.includes(t.name) &&
    (t.first || (t.feature !== undefined && features.includes(t.feature))));
}

export interface ToursProps {
  manifest: Manifest;
  /** Who the progress is kept for: the signed-in person. */
  user: string;
  /** The screen open now. */
  screen: string;
  navigate(screen: string): void;
  /** Moves the person to a training tenant for a tour whose steps act (compiler plan 0059, R3); none — it plays where they are. */
  train?(tour: Tour): Promise<void>;
  /** The tour playing in the training tenant now: it goes on there. */
  training?: string;
  /** Brings the person back from the training tenant. */
  untrain?(): void;
}

/** Tours plays the app's tours and keeps the help menu and mode. */
export function Tours({ manifest, user, screen, navigate, train, training, untrain }: ToursProps) {
  const tours = useMemo(() => manifest.tours ?? [], [manifest]);
  const [progress, setProgress] = useState<Progress>(() => loadProgress(manifest.app, user));
  const [tour, setTourState] = useState<Tour | null>(() => (manifest.tours ?? []).find((t) => t.name === training) ?? null);
  // A tour that acts moves to its training tenant first; the player comes
  // back with the app's new manifest and goes on with it there.
  const setTour = useCallback((t: Tour | null) => {
    if (t && train && t.steps.some((s) => s.do)) {
      train(t).catch((e) => (console.warn("the training tenant:", e), setTourState(t)));
      return;
    }
    setTourState(t);
  }, [train]);
  const [step, setStep] = useState(0);
  const [acted, setActed] = useState(false);
  const [menu, setMenu] = useState(false);
  const [help, setHelp] = useState(false);
  const [, redraw] = useState(0);

  // The model's progress (TourProgress beside the menu): not the training
  // tenant's, whose tours are recorded at home when the person is back. A
  // tour does not start by itself before the keeper answered.
  const [keeper, setKeeper] = useState<TourKeeper | null>(() => tourKeeper());
  useEffect(() => {
    setKeeper(tourKeeper());
    return onTourKeeper(() => setKeeper(tourKeeper()));
  }, []);
  const kept = training ? null : keeper;
  const [syncedWith, setSyncedWith] = useState<TourKeeper | null | undefined>(undefined);
  useEffect(() => {
    if (!kept) {
      setSyncedWith(null);
      return;
    }
    let gone = false;
    kept.load()
      .then((remote) => {
        if (gone) return;
        const { marks, missing } = mergeMarks(loadProgress(manifest.app, user), { done: remote.done ?? [], skipped: remote.skipped ?? [] });
        setProgress(marks);
        saveProgress(manifest.app, user, marks);
        for (const m of missing) kept.save(m.tour, m.skipped).catch(() => {});
      })
      .catch((e) => console.warn("the tours' progress:", e))
      .finally(() => !gone && setSyncedWith(kept));
    return () => {
      gone = true;
    };
  }, [kept, manifest.app, user]);
  const synced = syncedWith === kept;

  // A tour starts by itself once: on the first visit, or its flag turned on.
  useEffect(() => {
    if (tour || !synced || !toursStartThemselves()) return;
    const next = startable(tours, manifest.features ?? [], progress)[0];
    if (next) {
      setTour(next);
      setStep(0);
      setActed(false);
    }
  }, [tours, manifest.features, progress, tour, synced]);

  const finish = useCallback((how: "done" | "skipped") => {
    if (!tour) return;
    const p = { ...progress, [how]: [...progress[how].filter((n) => n !== tour.name), tour.name] };
    receipt("tour", `${tour.name}#${how}`); // where people leave a tour (compiler plan 0059, R4)
    setProgress(p);
    saveProgress(manifest.app, user, p);
    kept?.save(tour.name, how === "skipped").catch(() => {});
    setTourState(null);
    if (training) untrain?.();
  }, [tour, progress, manifest.app, user, training, untrain, kept]);

  // The assistant offers a tour: it starts at once.
  useEffect(() => {
    const on = (e: Event) => {
      const t = tours.find((x) => x.name === (e as CustomEvent<{ name: string }>).detail?.name);
      if (t) {
        setTour(t);
        setStep(0);
        setActed(false);
      }
    };
    addEventListener(tourEvent, on);
    return () => removeEventListener(tourEvent, on);
  }, [tours, setTour]);

  const cur = tour?.steps[step];
  useEffect(() => {
    if (tour && cur) receipt("tour", `${tour.name}#${step + 1}`);
  }, [tour, cur, step]);
  // A step on another screen: the player opens it when it needs no parameters.
  useEffect(() => {
    if (cur && !sameScreen(cur.screen, screen) && manifest.screens[cur.screen] !== undefined) navigate(cur.screen);
  }, [cur, screen, manifest.screens, navigate]);
  // A step that acts waits for the person's command at its place.
  useEffect(() => {
    if (!cur?.do) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent<CommandDone>).detail;
      if (sameScreen(d.screen, cur.screen) && (cur.node === undefined || d.node === cur.node)) setActed(true);
    };
    addEventListener(commandEvent, on);
    return () => removeEventListener(commandEvent, on);
  }, [cur]);
  // The highlight follows the page: it lays out after the data comes.
  useEffect(() => {
    if (!cur && !help) return;
    const t = setInterval(() => redraw((n) => n + 1), 400);
    return () => clearInterval(t);
  }, [cur, help]);

  const next = () => {
    if (!tour) return;
    if (step + 1 >= tour.steps.length) finish("done");
    else {
      setStep(step + 1);
      setActed(false);
    }
  };

  let overlay = null;
  if (tour && cur) {
    const here = sameScreen(cur.screen, screen);
    const el = here ? anchorOf(cur) : null;
    const r = el?.getBoundingClientRect();
    const waiting = cur.do && !acted;
    const text = cur.do && acted && cur.then ? cur.then : cur.text;
    overlay = (
      <>
        {r && <div data-rr="tour:highlight" style={{ position: "fixed", left: r.left - 4, top: r.top - 4, width: r.width + 8, height: r.height + 8,
          border: "2px solid #1677ff", borderRadius: 6, boxShadow: "0 0 0 9999px rgba(0,0,0,.25)", pointerEvents: "none", zIndex: 2500 }} />}
        <div data-rr="tour:step" role="dialog" aria-label={tour.title ?? tour.name} style={{
          position: "fixed", zIndex: 2600, maxWidth: 320, padding: "12px 14px", borderRadius: 8, background: "#fff", color: "#222",
          boxShadow: "0 4px 16px rgba(0,0,0,.25)", font: "14px/20px system-ui, sans-serif",
          ...(r ? { left: Math.min(r.left, innerWidth - 340), top: r.bottom + 12 < innerHeight - 140 ? r.bottom + 12 : Math.max(8, r.top - 150) }
            : { left: "50%", top: "40%", transform: "translate(-50%, -50%)" }),
        }}>
          {tour.title && <div style={{ fontWeight: 600, marginBottom: 4 }}>{tour.title}</div>}
          <div data-rr="tour:text">{here ? text : `Open ${shortName(cur.screen)}`}</div>
          <div style={{ display: "flex", gap: 8, marginTop: 10, justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ color: "#888", fontSize: 12 }}>{step + 1} / {tour.steps.length}</span>
            <span style={{ display: "flex", gap: 8 }}>
              <button type="button" data-rr="tour:skip" onClick={() => finish("skipped")}>Skip</button>
              <button type="button" data-rr="tour:next" disabled={waiting || !here} onClick={next}>
                {step + 1 >= tour.steps.length ? "Done" : "Next"}
              </button>
            </span>
          </div>
        </div>
      </>
    );
  }

  const hints = help ? Array.from(document.querySelectorAll("[data-rr-hint]")) : [];
  return (
    <>
      {overlay}
      {hints.map((el, i) => {
        const r = el.getBoundingClientRect();
        return <button key={i} type="button" data-rr="hint" title={el.getAttribute("data-rr-hint") ?? ""}
          onClick={() => alert(el.getAttribute("data-rr-hint"))}
          style={{ position: "fixed", left: r.right - 10, top: r.top - 10, width: 20, height: 20, borderRadius: 10, border: 0,
            background: "#1677ff", color: "#fff", font: "bold 12px/20px system-ui", zIndex: 2400, cursor: "help" }}>?</button>;
      })}
      {(tours.length > 0 || help || document.querySelector("[data-rr-hint]")) && (
        <div style={{ position: "fixed", left: 12, bottom: 12, zIndex: 2300, font: "14px/20px system-ui, sans-serif" }}>
          {menu && (
            <div data-rr="help:menu" style={{ marginBottom: 8, padding: 8, borderRadius: 8, background: "#fff", boxShadow: "0 4px 16px rgba(0,0,0,.2)" }}>
              {tours.map((t) => (
                <div key={t.name}>
                  <button type="button" data-rr={"help:tour:" + t.name} onClick={() => { setTour(t); setStep(0); setActed(false); setMenu(false); }}>
                    {t.title ?? t.name}{progress.done.includes(t.name) ? " ✓" : ""}
                  </button>
                </div>
              ))}
              <label style={{ display: "block", marginTop: 6 }}>
                <input type="checkbox" data-rr="help:hints" checked={help} onChange={(e) => setHelp(e.target.checked)} /> Show hints
              </label>
            </div>
          )}
          <button type="button" data-rr="help" aria-label="Help" onClick={() => setMenu(!menu)}
            style={{ width: 36, height: 36, borderRadius: 18, border: 0, background: "#1677ff", color: "#fff", font: "bold 18px/36px system-ui", cursor: "pointer" }}>?</button>
        </div>
      )}
    </>
  );
}
