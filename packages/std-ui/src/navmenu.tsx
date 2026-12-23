// The app menu (RFC §22.8): screens and groups of them as the model lays
// them out, a search over the items and the items the user pins, reordered
// by dragging. The pins and the open groups are the user's own, kept in the
// browser per app and user.
import { Input, Menu as AMenu, Typography, theme as antTheme } from "antd";
import { useContext, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { useScreen, useT, type Item, type RR } from "@reasonr/runtime";
import { MenuMode } from "./menu";

/** The user's menu: pinned screens in order, and the groups they opened or closed. */
interface Prefs {
  pins: string[];
  open: Record<string, boolean>;
}

function load(key: string): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<Prefs>;
    return { pins: Array.isArray(p.pins) ? p.pins : [], open: p.open && typeof p.open === "object" ? p.open : {} };
  } catch {
    return { pins: [], open: {} };
  }
}

function save(key: string, p: Prefs) {
  try {
    localStorage.setItem(key, JSON.stringify(p));
  } catch {
    // storage is unavailable: the menu works without it
  }
}

/** flat lists the screen items of the menu, groups' ones included. */
function flat(list: Item[]): Item[] {
  return list.flatMap((it) => (it.items ? flat(it.items) : it.screen ? [it] : []));
}

/** matches: every word of the query starts a word of the label. */
export function matches(label: string, query: string): boolean {
  const words = label.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((q) => words.some((w) => w.startsWith(q)));
}

const text = (it: Item) => it.label ?? it.screen ?? "";

export function Menu({ children, rr }: { children?: Item[]; rr?: RR }) {
  const mode = useContext(MenuMode);
  const { manifest, me } = useScreen();
  const t = useT();
  const { token } = antTheme.useToken();
  const list = children ?? [];
  const all = useMemo(() => flat(list), [list]);
  const key = `reasonr.menu.${manifest.app}.${me ?? ""}`;
  const [prefs, setPrefs] = useState<Prefs>(() => load(key));
  const [query, setQuery] = useState("");
  const [drag, setDrag] = useState<number | null>(null);
  const search = useRef<{ focus(): void } | null>(null);
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => setPrefs(load(key)), [key]);
  const update = (p: Prefs) => {
    setPrefs(p);
    save(key, p);
  };
  // Ctrl+K (⌘K) goes to the search.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
      }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);
  const byScreen = new Map(all.map((it) => [it.screen!, it]));
  const pinned = prefs.pins.map((s) => byScreen.get(s)).filter((it): it is Item => !!it);
  const isPinned = (s?: string) => !!s && prefs.pins.includes(s);
  const toggle = (s: string) => update({ ...prefs, pins: isPinned(s) ? prefs.pins.filter((x) => x !== s) : [...prefs.pins, s] });
  const move = (from: number, to: number) => {
    const pins = pinned.map((it) => it.screen!);
    const [x] = pins.splice(from, 1);
    pins.splice(to, 0, x);
    update({ ...prefs, pins });
  };

  if (mode === "horizontal") {
    // A phone's tab bar: the pinned items, the items outside groups, and
    // each group as a submenu.
    const rest = list.filter((it) => it.items || !isPinned(it.screen));
    const entry = (it: Item): Record<string, unknown> =>
      it.items
        ? { key: it.key, label: <span {...(rr?.holds?.(it.items) ?? {})}>{text(it)}</span>, children: it.items.map(entry) }
        : { key: it.key, label: it.node };
    return <AMenu mode="horizontal" selectable={false} items={[...pinned, ...rest].filter((it) => !it.items || it.items.length).map(entry) as never}
      style={{ justifyContent: "center", borderBottom: 0 }} />;
  }

  const row = (it: Item, extra?: ReactNode) => (
    // The whole row opens its screen, not only the text: a click beside the
    // link clicks it (the pin keeps its own click).
    <div key={it.key} className="rr-menu-item" style={{ display: "flex", alignItems: "center", gap: 4, padding: "6px 12px 6px 24px", borderRadius: 6 }}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest("a, button")) return;
        e.currentTarget.querySelector<HTMLAnchorElement>("a[href]")?.click();
      }}>
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.node}</span>
      {extra}
      <button type="button" data-rr={"pin:" + it.screen} aria-label={isPinned(it.screen) ? t("unpin") : t("pin")} title={isPinned(it.screen) ? t("unpin") : t("pin")}
        className={isPinned(it.screen) ? "rr-pin rr-pinned" : "rr-pin"} onClick={() => toggle(it.screen!)}>
        {isPinned(it.screen) ? "★" : "☆"}
      </button>
    </div>
  );
  const heading = (label: string, rr?: string) => (
    <Typography.Text type="secondary" data-rr={rr} style={{ display: "block", padding: "12px 24px 4px", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4 }}>
      {label}
    </Typography.Text>
  );
  const found = query.trim() ? all.filter((it) => matches(text(it), query)) : null;
  // Enter opens the first item found.
  const open = () => results.current?.querySelector<HTMLAnchorElement>("a[href]")?.click();

  return (
    <nav data-rr="menu" style={{ paddingBottom: 16 }}>
      <style>{`.rr-menu-item a { color: ${token.colorText}; text-decoration: none; }
        .rr-menu-item { cursor: pointer; }
        .rr-menu-item:hover { background: ${token.colorFillTertiary}; }
        .rr-pin { border: 0; background: none; cursor: pointer; color: ${token.colorTextQuaternary}; font-size: 14px; padding: 0 2px; opacity: 0; }
        .rr-menu-item:hover .rr-pin, .rr-pin:focus-visible, .rr-pin.rr-pinned { opacity: 1; }
        .rr-pin.rr-pinned { color: ${token.colorWarning}; }
        .rr-menu-group { border: 0; background: none; cursor: pointer; width: 100%; text-align: left; color: ${token.colorTextSecondary};
          padding: 12px 24px 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px; display: flex; gap: 6px; }`}</style>
      <div style={{ padding: "8px 16px" }}>
        <Input ref={search as never} data-rr="menu:search" allowClear size="small" placeholder={t("searchMenu")} value={query}
          onChange={(e) => setQuery(e.target.value)} onPressEnter={open} />
      </div>
      {found ? (
        <div ref={results} data-rr="menu:found">
          {found.length ? found.map((it) => row(it)) : <Typography.Text type="secondary" style={{ padding: "6px 24px", display: "block" }}>{t("nothingFound")}</Typography.Text>}
        </div>
      ) : (
        <>
          {pinned.length > 0 && (
            <div data-rr="menu:pinned">
              {heading(t("pinned"))}
              {pinned.map((it, i) => (
                <div key={it.key} draggable onDragStart={(e: DragEvent) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; }}
                  onDragOver={(e: DragEvent) => e.preventDefault()} onDrop={() => { if (drag !== null && drag !== i) move(drag, i); setDrag(null); }}
                  onDragEnd={() => setDrag(null)} style={{ cursor: "grab", opacity: drag === i ? 0.5 : 1 }}>
                  {row(it, <span aria-hidden style={{ color: token.colorTextQuaternary, cursor: "grab" }}>⋮⋮</span>)}
                </div>
              ))}
            </div>
          )}
          {list.map((it) => {
            if (!it.items) return it.screen ? row(it) : <div key={it.key}>{it.node}</div>;
            if (!it.items.length) return null;
            const label = text(it);
            const isOpen = prefs.open[label] ?? !it.params?.collapsed;
            return (
              <div key={it.key} data-rr={"group:" + label}>
                <button type="button" className="rr-menu-group" aria-expanded={isOpen} {...(isOpen ? {} : rr?.holds?.(it.items) ?? {})}
                  onClick={() => update({ ...prefs, open: { ...prefs.open, [label]: !isOpen } })}>
                  <span aria-hidden>{isOpen ? "▾" : "▸"}</span>{label}
                </button>
                {/* A closed group keeps its links in the page for UI tests, out of sight. */}
                <div style={isOpen ? undefined : { display: "none" }}>{it.items.map((x) => row(x))}</div>
              </div>
            );
          })}
        </>
      )}
    </nav>
  );
}

/** MenuGroup outside a Menu: its items under its label. */
export function MenuGroup({ caption, children }: { caption?: string; children?: Item[] }) {
  return (
    <div>
      {caption && <Typography.Text type="secondary">{caption}</Typography.Text>}
      {(children ?? []).map((it) => <div key={it.key}>{it.node}</div>)}
    </div>
  );
}
