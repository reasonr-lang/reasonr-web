// Languages and formats (plan 0033, §3): English by default, German as a
// translation. The user's choice is kept in the browser; the app API answers
// in the language it is asked for (Accept-Language). Dates, numbers and money
// follow the language through Intl.
import { createContext, useContext } from "react";
import type { Value } from "./types";

/** The languages the runtime and the standard catalog have texts for. */
export const languages = ["en", "de"] as const;
export type Lang = (typeof languages)[number];

const storeKey = "reasonr.lang";

/** The runtime's and the catalog's own texts. */
const texts: Record<Lang, Record<string, string>> = {
  en: {
    signIn: "Sign in",
    signOut: "Sign out",
    more: "More",
    loading: "Loading…",
    language: "Language",
    theme: "Theme",
    light: "Light",
    dark: "Dark",
    system: "System",
    menu: "Menu",
    save: "Save",
    cancel: "Cancel",
    yes: "Yes",
    no: "No",
    upload: "Upload",
    permissionGroups: "Permission groups",
    overdue: "Overdue",
    add: "Add",
    clear: "Clear",
    total: "Total",
    fileUnavailable: "the file is unavailable",
    searchMenu: "Search the menu (Ctrl+K)",
    nothingFound: "Nothing found",
    pinned: "Pinned",
    pin: "Pin",
    unpin: "Unpin",
    now: "Now",
    later: "Later",
    today: "Today",
    tomorrow: "Tomorrow",
    openAs: "Open in {app} as {who}",
    takePhoto: "Take a photo",
    noFilePicker: "This phone cannot pick a file",
    assistant: "Assistant",
    askAssistant: "Ask how to do something, or what to do",
    send: "Send",
    confirm: "Confirm",
    "rule.required": "required",
    "rule.type": "a value of another type",
    "rule.format": "a wrong format",
    "rule.range": "out of range",
    "rule.zone": "not a time zone",
    "rule.file": "not an uploaded file",
    "rule.encoding": "a wrong encoding",
    "rule.permission": "not a permission of the model",
    "rule.scope": "not a scope of the model",
    "rule.count": "a wrong number of arguments",
    "rule.unknown": "not a parameter",
    "error.forbidden": "You may not do this",
    "error.invalidArgument": "Invalid input: {rule}",
    "error.wrongState": "Not possible while the {machine} is “{current}”",
    "error.wrongTransition": "Not possible while the {machine} is “{from}”",
    "error.unavailable": "{system} is unavailable: try again later",
  },
  de: {
    signIn: "Anmelden",
    signOut: "Abmelden",
    more: "Mehr",
    loading: "Wird geladen…",
    language: "Sprache",
    theme: "Design",
    light: "Hell",
    dark: "Dunkel",
    system: "System",
    menu: "Menü",
    save: "Speichern",
    cancel: "Abbrechen",
    yes: "Ja",
    no: "Nein",
    total: "Gesamt",
    fileUnavailable: "die Datei ist nicht verfügbar",
    searchMenu: "Menü durchsuchen (Strg+K)",
    nothingFound: "Nichts gefunden",
    pinned: "Angeheftet",
    pin: "Anheften",
    unpin: "Lösen",
    now: "Jetzt",
    later: "Später",
    today: "Heute",
    tomorrow: "Morgen",
    openAs: "In {app} als {who} öffnen",
    takePhoto: "Foto aufnehmen",
    noFilePicker: "Dieses Telefon kann keine Datei auswählen",
    assistant: "Assistent",
    askAssistant: "Fragen Sie, wie etwas geht oder was zu tun ist",
    send: "Senden",
    confirm: "Bestätigen",
    upload: "Hochladen",
    permissionGroups: "Berechtigungsgruppen",
    overdue: "Überfällig",
    add: "Hinzufügen",
    clear: "Leeren",
    "rule.required": "Pflichtfeld",
    "rule.type": "ein Wert eines anderen Typs",
    "rule.format": "ein falsches Format",
    "rule.range": "außerhalb des Bereichs",
    "rule.zone": "keine Zeitzone",
    "rule.file": "keine hochgeladene Datei",
    "rule.encoding": "eine falsche Kodierung",
    "rule.permission": "keine Berechtigung des Modells",
    "rule.scope": "kein Bereich des Modells",
    "rule.count": "eine falsche Anzahl von Argumenten",
    "rule.unknown": "kein Parameter",
    "error.forbidden": "Das dürfen Sie nicht",
    "error.invalidArgument": "Ungültige Eingabe: {rule}",
    "error.wrongState": "Nicht möglich, solange {machine} „{current}“ ist",
    "error.wrongTransition": "Nicht möglich, solange {machine} „{from}“ ist",
    "error.unavailable": "{system} ist nicht erreichbar: versuchen Sie es später",
  },
};

/**
 * detectLang is the saved choice, then the browser's language (on a phone
 * React Native has a navigator without one: the locale of Intl), then
 * English.
 */
export function detectLang(): Lang {
  try {
    const saved = globalThis.localStorage?.getItem(storeKey);
    if (saved && (languages as readonly string[]).includes(saved)) return saved as Lang;
  } catch {
    // storage is unavailable
  }
  const locale = (typeof navigator !== "undefined" && navigator.language) || Intl.DateTimeFormat().resolvedOptions().locale || "en";
  const nav = locale.slice(0, 2).toLowerCase();
  return (languages as readonly string[]).includes(nav) ? (nav as Lang) : "en";
}

/** saveLang keeps the user's choice. */
export function saveLang(l: Lang) {
  try {
    globalThis.localStorage?.setItem(storeKey, l);
  } catch {
    // storage is unavailable
  }
}

export interface LangState {
  lang: Lang;
  setLang(l: Lang): void;
}

export const LangContext = createContext<LangState>({ lang: "en", setLang: () => {} });

/** useLang is the current language and its setter. */
export function useLang(): LangState {
  return useContext(LangContext);
}

/** useT translates the runtime's and the catalog's own texts. */
export function useT(): (key: string) => string {
  const { lang } = useLang();
  return (key) => texts[lang][key] ?? texts.en[key] ?? key;
}

const locales: Record<Lang, string> = { en: "en-US", de: "de-DE" };

/** locale is the Intl locale of a language. */
export function locale(l: Lang): string {
  return locales[l];
}

function isMoney(v: unknown): v is { amount: string | number; currency: string } {
  return typeof v === "object" && v !== null && "amount" in v && "currency" in v &&
    typeof (v as { currency: unknown }).currency === "string";
}

/** humanize makes a name readable: UpdateContacts — Update contacts. */
export function humanize(name: string): string {
  return name.replace(/(?<=.)[A-Z]/g, (c) => " " + c.toLowerCase()).replace(/^./, (c) => c.toUpperCase());
}

/**
 * permissionLabel is a permission as the type and the method:
 * Organization.Employee.UpdateContacts — Employee: Update contacts. A
 * permission group stays as it is.
 */
export function permissionLabel(p: string): string {
  const parts = p.split(".");
  if (parts.length < 2 || parts.some((x) => !/^[A-Za-z]\w*$/.test(x))) return p;
  return `${humanize(parts[parts.length - 2])}: ${humanize(parts[parts.length - 1])}`;
}

/**
 * formatValue formats a value by its ReasonR type for display: dates,
 * timestamps, numbers and money (a value with amount and currency) by the
 * language, permissions as the type and the method; other objects as JSON.
 */
export function formatValue(type: string | undefined, value: Value, lang: Lang): string {
  if (value === null || value === undefined) return "";
  const loc = locale(lang);
  const t = (type ?? "").replace(/\?$/, "");
  if (isMoney(value)) {
    const n = Number(value.amount);
    try {
      return new Intl.NumberFormat(loc, { style: "currency", currency: value.currency.toUpperCase() }).format(n);
    } catch {
      return `${new Intl.NumberFormat(loc).format(n)} ${value.currency}`;
    }
  }
  if (typeof value === "string") {
    if (t === "Permission") return permissionLabel(value);
    if (t === "timestamp") {
      const d = new Date(value);
      return isNaN(d.getTime()) ? value : new Intl.DateTimeFormat(loc, { dateStyle: "medium", timeStyle: "short" }).format(d);
    }
    if (t === "date") {
      const d = new Date(value + "T00:00:00Z");
      return isNaN(d.getTime()) ? value : new Intl.DateTimeFormat(loc, { dateStyle: "medium", timeZone: "UTC" }).format(d);
    }
    if (t === "bigint") return value;
    if (t === "decimal" && value.trim() !== "" && !isNaN(Number(value))) {
      return new Intl.NumberFormat(loc, { maximumFractionDigits: 20 }).format(Number(value));
    }
    return value;
  }
  if (typeof value === "number") {
    // An integer names as often as it counts, a year or a position: its
    // digits go as they are, 2020, not 2,020.
    if (t === "int" || t === "bigint") return String(value);
    return new Intl.NumberFormat(loc, { maximumFractionDigits: 20 }).format(value);
  }
  if (typeof value === "boolean") {
    return texts[lang][value ? "yes" : "no"];
  }
  return JSON.stringify(value);
}
