// The theme (plan 0033, §1): Ant Design's tokens over a light or a dark
// scheme, chosen by the user or the system, a compact density on wide
// screens and a comfortable one on phones, the catalog's language.
import { ConfigProvider, theme as antTheme } from "antd";
import arEG from "antd/locale/ar_EG";
import deDE from "antd/locale/de_DE";
import enUS from "antd/locale/en_US";
import esES from "antd/locale/es_ES";
import frFR from "antd/locale/fr_FR";
import heIL from "antd/locale/he_IL";
import ruRU from "antd/locale/ru_RU";
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { dir, useBrand, useLang } from "@tycheg/reasonr-runtime";

/** The catalog's own words by language: its date pickers, its empty states. */
const antLocales: Record<string, typeof enUS> = { ar: arEG, de: deDE, en: enUS, es: esES, fr: frFR, he: heIL, ru: ruRU };

export type Mode = "light" | "dark" | "system";

const storeKey = "reasonr.theme";

function savedMode(): Mode {
  try {
    const m = localStorage.getItem(storeKey);
    if (m === "light" || m === "dark" || m === "system") return m;
  } catch {
    // storage is unavailable
  }
  return "system";
}

function systemDark(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
}

export interface ThemeState {
  mode: Mode;
  dark: boolean;
  setMode(m: Mode): void;
}

const ThemeContext = createContext<ThemeState>({ mode: "system", dark: false, setMode: () => {} });

/** useTheme is the theme mode, whether it is dark now, and its setter. */
export function useTheme(): ThemeState {
  return useContext(ThemeContext);
}

/**
 * useMedia is whether a media query matches now. Ant Design's breakpoints
 * pass through every width when the theme's tokens change, and a layout that
 * follows them remounts the screen; a media query changes only with the window.
 */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (on) => {
      if (typeof matchMedia !== "function") return () => {};
      const q = matchMedia(query);
      q.addEventListener?.("change", on);
      return () => q.removeEventListener?.("change", on);
    },
    () => typeof matchMedia === "function" && matchMedia(query).matches,
    () => false,
  );
}

/** usePhone is whether the window is narrower than a tablet (Ant Design's md). */
export function usePhone(): boolean {
  return !useMedia("(min-width: 768px)");
}

/** Brand colors: the primary color of the tokens; a tenant may override it. */
export interface Brand {
  primary?: string;
}

/** UiProvider applies the theme, the density and the language to the catalog. */
export function UiProvider({ brand, children }: { brand?: Brand; children: ReactNode }) {
  const [mode, setModeState] = useState<Mode>(savedMode);
  const [sysDark, setSysDark] = useState(systemDark);
  const wide = useMedia("(min-width: 992px)");
  // Who asked the system for less motion gets none: dialogs open at once
  // (the web test driver asks so, and clicks land where the button is).
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const { lang } = useLang();
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const q = matchMedia("(prefers-color-scheme: dark)");
    const on = () => setSysDark(q.matches);
    q.addEventListener?.("change", on);
    return () => q.removeEventListener?.("change", on);
  }, []);
  const dark = mode === "dark" || (mode === "system" && sysDark);
  const state = useMemo<ThemeState>(() => ({
    mode, dark, setMode: (m) => {
      try {
        localStorage.setItem(storeKey, m);
      } catch {
        // storage is unavailable
      }
      setModeState(m);
    },
  }), [mode, dark]);
  // The tenant's brand (compiler plan 0053, U3): the manifest's tokens as
  // Ant Design's, its dark colours in the dark theme.
  const served = useBrand();
  const theme = useMemo(() => {
    const tokens = { ...served?.tokens, ...(dark ? served?.dark : {}) };
    const compact = tokens.density ? tokens.density === "compact" : wide;
    return {
      algorithm: [dark ? antTheme.darkAlgorithm : antTheme.defaultAlgorithm, ...(compact ? [antTheme.compactAlgorithm] : [])],
      cssVar: {},
      token: {
        colorPrimary: brand?.primary ?? tokens.primary ?? "#2f6fed",
        borderRadius: tokens.radius !== undefined ? Number(tokens.radius) : 8,
        fontFamily: tokens.font ? `${tokens.font}, system-ui, sans-serif` : "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
        motion: !still,
        ...(tokens.background && { colorBgLayout: tokens.background }),
        ...(tokens.surface && { colorBgContainer: tokens.surface, colorBgElevated: tokens.surface }),
        ...(tokens.text && { colorText: tokens.text }),
        ...(tokens.muted && { colorTextSecondary: tokens.muted }),
        ...(tokens.danger && { colorError: tokens.danger }),
        ...(tokens.success && { colorSuccess: tokens.success }),
        ...(tokens.warning && { colorWarning: tokens.warning }),
        ...(tokens.line && { colorBorder: tokens.line }),
      },
    };
  }, [dark, wide, brand?.primary, still, served]);
  return (
    <ThemeContext.Provider value={state}>
      <ConfigProvider
        locale={antLocales[lang.split("-")[0]] ?? enUS}
        direction={dir(lang)}
        theme={theme}
      >
        {children}
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}
