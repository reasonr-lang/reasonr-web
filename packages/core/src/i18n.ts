// Languages and formats (plan 0033, §3): English by default, German and
// Russian as translations. The user's choice is kept in the browser; the app API answers
// in the language it is asked for (Accept-Language). Dates, numbers and money
// follow the language through Intl. The runtime's texts come with the app's
// manifest (plan 0053, U1): std/runtime.rr of the compiler and the model's
// ui.<name> texts, so a project adds a language; the tables here are what
// the runtime says before the manifest arrives. A text may hold ICU
// arguments: {count, plural, one {# ride} other {# rides}}.
import { createContext, useContext } from "react";
import type { Value } from "./types";

/** The languages the runtime has texts for before an app's manifest arrives. */
export const languages: readonly string[] = ["en", "de", "ru"];
/** A language: a BCP 47 tag, en or de-CH. */
export type Lang = string;

const storeKey = "reasonr.lang";

/** The runtime's and the catalog's own texts. */
const texts: Record<string, Record<string, string>> = {
  en: {
    signIn: "Sign in",
    signOut: "Sign out",
    more: "More",
    export: "Download",
    thisWeek: "This week",
    lastWeek: "Last week",
    thisMonth: "This month",
    lastMonth: "Last month",
    thisQuarter: "This quarter",
    lastQuarter: "Last quarter",
    thisYear: "This year",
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
    openAs: "Open in {appName} as {who}",
    takePhoto: "Take a photo",
    noFilePicker: "This phone cannot pick a file",
    assistant: "Assistant",
    askAssistant: "Ask how to do something, or what to do",
    send: "Send",
    confirm: "Confirm",
    noAccess: "You have no access to the app {appName}",
    noActAs: "You may not act as {who} in the app {appName}: {why}",
    noScreen: "The app has no screen {screenName}",
    "rule.required": "required",
    "rule.type": "a value of another type",
    "rule.format": "a wrong format",
    "rule.range": "out of range",
    "rule.zone": "not a time zone",
    "rule.file": "not an uploaded file",
    "rule.limits": "a file of another kind or too large",
    "rule.encoding": "a wrong encoding",
    "rule.permission": "not a permission of the model",
    "rule.scope": "not a scope of the model",
    "rule.count": "a wrong number of arguments",
    "rule.unknown": "not a parameter",
    "error.forbidden": "You may not do this",
    "error.invalidArgument": "Invalid input: {why}",
    "error.wrongState": "Not possible while the {machine} is “{current}”",
    "error.wrongTransition": "Not possible while the {machine} is “{from}”",
    "error.unavailable": "{system} is unavailable: try again later",
    signedOut: "Signed out",
    nothingYet: "Nothing yet",
    pushReady: "This device gets notifications",
    pushAsking: "Asking the device…",
    pushRefused: "The device gives no notifications: {why}",
  },
  de: {
    signIn: "Anmelden",
    signOut: "Abmelden",
    more: "Mehr",
    export: "Herunterladen",
    thisWeek: "Diese Woche",
    lastWeek: "Letzte Woche",
    thisMonth: "Dieser Monat",
    lastMonth: "Letzter Monat",
    thisQuarter: "Dieses Quartal",
    lastQuarter: "Letztes Quartal",
    thisYear: "Dieses Jahr",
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
    openAs: "In {appName} als {who} öffnen",
    takePhoto: "Foto aufnehmen",
    noFilePicker: "Dieses Telefon kann keine Datei auswählen",
    assistant: "Assistent",
    askAssistant: "Fragen Sie, wie etwas geht oder was zu tun ist",
    send: "Senden",
    confirm: "Bestätigen",
    noAccess: "Sie haben keinen Zugriff auf die App {appName}",
    noActAs: "Sie dürfen in der App {appName} nicht als {who} handeln: {why}",
    noScreen: "Die App hat keinen Bildschirm {screenName}",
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
    "rule.limits": "eine Datei anderer Art oder zu groß",
    "rule.encoding": "eine falsche Kodierung",
    "rule.permission": "keine Berechtigung des Modells",
    "rule.scope": "kein Bereich des Modells",
    "rule.count": "eine falsche Anzahl von Argumenten",
    "rule.unknown": "kein Parameter",
    "error.forbidden": "Das dürfen Sie nicht",
    "error.invalidArgument": "Ungültige Eingabe: {why}",
    "error.wrongState": "Nicht möglich, solange {machine} „{current}“ ist",
    "error.wrongTransition": "Nicht möglich, solange {machine} „{from}“ ist",
    "error.unavailable": "{system} ist nicht erreichbar: versuchen Sie es später",
    signedOut: "Abgemeldet",
    nothingYet: "Noch nichts",
    pushReady: "Dieses Gerät erhält Benachrichtigungen",
    pushAsking: "Das Gerät wird gefragt…",
    pushRefused: "Das Gerät erhält keine Benachrichtigungen: {why}",
  },  ru: {
    signIn: "Войти",
    signOut: "Выйти",
    more: "Ещё",
    export: "Скачать",
    thisWeek: "Эта неделя",
    lastWeek: "Прошлая неделя",
    thisMonth: "Этот месяц",
    lastMonth: "Прошлый месяц",
    thisQuarter: "Этот квартал",
    lastQuarter: "Прошлый квартал",
    thisYear: "Этот год",
    loading: "Загрузка…",
    language: "Язык",
    theme: "Тема",
    light: "Светлая",
    dark: "Тёмная",
    system: "Как в системе",
    menu: "Меню",
    save: "Сохранить",
    cancel: "Отмена",
    yes: "Да",
    no: "Нет",
    total: "Всего",
    fileUnavailable: "файл недоступен",
    searchMenu: "Поиск по меню (Ctrl+K)",
    nothingFound: "Ничего не найдено",
    pinned: "Закреплённые",
    pin: "Закрепить",
    unpin: "Открепить",
    now: "Сейчас",
    later: "Позже",
    today: "Сегодня",
    tomorrow: "Завтра",
    openAs: "Открыть в {appName} от имени {who}",
    takePhoto: "Сделать фото",
    noFilePicker: "Этот телефон не умеет выбирать файлы",
    assistant: "Ассистент",
    askAssistant: "Спросите, как что-то сделать или что делать дальше",
    send: "Отправить",
    confirm: "Подтвердить",
    noAccess: "Нет доступа к приложению {appName}",
    noActAs: "В приложении {appName} нельзя действовать от имени {who}: {why}",
    noScreen: "В приложении нет экрана {screenName}",
    upload: "Загрузить",
    permissionGroups: "Группы прав",
    overdue: "Просрочено",
    add: "Добавить",
    clear: "Очистить",
    "rule.required": "обязательное поле",
    "rule.type": "значение другого типа",
    "rule.format": "неверный формат",
    "rule.range": "вне допустимых границ",
    "rule.zone": "не часовой пояс",
    "rule.file": "не загруженный файл",
    "rule.limits": "файл другого вида или слишком большой",
    "rule.encoding": "неверная кодировка",
    "rule.permission": "не право модели",
    "rule.scope": "не область видимости модели",
    "rule.count": "неверное число аргументов",
    "rule.unknown": "нет такого параметра",
    "error.forbidden": "Это вам недоступно",
    "error.invalidArgument": "Неверный ввод: {why}",
    "error.wrongState": "Нельзя, пока {machine} — «{current}»",
    "error.wrongTransition": "Нельзя, пока {machine} — «{from}»",
    "error.unavailable": "{system} недоступна: попробуйте позже",
    signedOut: "Вы вышли",
    nothingYet: "Пока ничего",
    pushReady: "Это устройство получает уведомления",
    pushAsking: "Спрашиваем устройство…",
    pushRefused: "Устройство не получает уведомления: {why}",
  },
};

/**
 * detectLang is the saved choice, then the browser's language (on a phone
 * React Native has a navigator without one: the locale of Intl), then
 * English.
 */
export function detectLang(): Lang {
  const saved = savedLang();
  if (saved) return saved;
  return deviceLang() ?? "en";
}

/** deviceLang is the browser's or the phone's language, its base: de of de-CH. */
export function deviceLang(): Lang | undefined {
  const locale = (typeof navigator !== "undefined" && navigator.language) || Intl.DateTimeFormat().resolvedOptions().locale;
  return locale ? locale.split("-")[0].toLowerCase() : undefined;
}

/** savedLang is the user's own choice of a language, if they made one. */
export function savedLang(): Lang | undefined {
  try {
    const saved = globalThis.localStorage?.getItem(storeKey);
    if (saved && /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(saved)) return saved;
  } catch {
    // storage is unavailable
  }
  return undefined;
}

/**
 * pickLang is the language an app speaks to the user: their choice, then
 * the device's, among the app's languages; otherwise the app's base one.
 */
export function pickLang(available: readonly string[], base: string): Lang {
  for (const l of [savedLang(), deviceLang()]) {
    if (l && available.includes(l)) return l;
  }
  return base;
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
  /** The languages the user picks among: the app's, once its manifest arrived. */
  languages?: readonly string[];
}

export const LangContext = createContext<LangState>({ lang: "en", setLang: () => {} });

/** The runtime's texts the app's manifest brought, by language. */
const served: Record<string, Record<string, string>> = {};

/** setServedTexts keeps the runtime's texts of a manifest in its language. */
export function setServedTexts(lang: Lang, t: Record<string, string> | undefined) {
  if (t) served[lang] = t;
}

/** text is a runtime's text: the manifest's, then the runtime's own, then English's. */
function text(lang: Lang, key: string): string | undefined {
  return served[lang]?.[key] ?? texts[lang]?.[key] ?? texts[lang.split("-")[0]]?.[key] ?? texts.en[key];
}

/** useLang is the current language and its setter. */
export function useLang(): LangState {
  return useContext(LangContext);
}

/** translate is a text of the runtime in a language, its {names} filled. */
export function translate(lang: Lang, key: string, args: Record<string, Value> = {}): string {
  return formatMessage(text(lang, key) ?? key, lang, args);
}

/** useT translates the runtime's and the catalog's own texts. */
export function useT(): (key: string) => string {
  const { lang } = useLang();
  return (key) => text(lang, key) ?? key;
}

const locales: Record<string, string> = { en: "en-US", de: "de-DE", ru: "ru-RU" };

/** locale is the Intl locale of a language. */
export function locale(l: Lang): string {
  return locales[l] ?? l;
}

/** dir is the direction a language is written in: rtl for Arabic, Hebrew, Persian and Urdu. */
export function dir(l: Lang): "ltr" | "rtl" {
  return ["ar", "he", "fa", "ur", "ps", "yi", "dv", "ckb"].includes(l.split("-")[0]) ? "rtl" : "ltr";
}

/**
 * formatMessage fills a text's {name} placeholders and its ICU arguments —
 * {count, plural, =0 {none} one {# ride} other {# rides}}, select,
 * selectordinal — by the language's plural rules; a placeholder without
 * a value stays as it is. arg formats a value for a placeholder.
 */
export function formatMessage(t: string, lang: Lang, args: Record<string, Value>, arg: (name: string, v: Value) => string = (_, v) => String(v)): string {
  return fill(t, lang, args, arg, undefined);
}

function closing(t: string, i: number): number {
  let depth = 0;
  for (let j = i; j < t.length; j++) {
    if (t[j] === "{") depth++;
    else if (t[j] === "}" && --depth === 0) return j;
  }
  return -1;
}

function fill(t: string, lang: Lang, args: Record<string, Value>, arg: (name: string, v: Value) => string, hash: string | undefined): string {
  let out = "";
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "#" && hash !== undefined) {
      out += hash;
      continue;
    }
    if (c !== "{") {
      out += c;
      continue;
    }
    const j = closing(t, i);
    if (j < 0) return out + t.slice(i);
    const inner = t.slice(i + 1, j);
    const comma = inner.indexOf(",");
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
    const v = args[name];
    if (v === undefined || v === null) out += "{" + inner + "}";
    else if (comma < 0) out += arg(name, v);
    else out += icu(inner.slice(comma + 1), v, lang, args, arg, hash);
    i = j;
  }
  return out;
}

function icu(rest: string, v: Value, lang: Lang, args: Record<string, Value>, arg: (name: string, v: Value) => string, hash: string | undefined): string {
  const comma = rest.indexOf(",");
  const kind = rest.slice(0, comma).trim();
  let body = rest.slice(comma + 1).trim();
  let offset = 0;
  const m = /^offset:\s*(\d+)/.exec(body);
  if (m) {
    offset = Number(m[1]);
    body = body.slice(m[0].length);
  }
  const cases: Record<string, string> = {};
  for (;;) {
    body = body.trim();
    const i = body.indexOf("{");
    if (i <= 0) break;
    const j = closing(body, i);
    if (j < 0) break;
    cases[body.slice(0, i).trim()] = body.slice(i + 1, j);
    body = body.slice(j + 1);
  }
  if (kind === "select") {
    const c = cases[String(v)] ?? cases.other;
    return c === undefined ? String(v) : fill(c, lang, args, arg, hash);
  }
  const n = Number(v);
  if (isNaN(n)) return String(v);
  const exact = cases["=" + n];
  if (exact !== undefined) return fill(exact, lang, args, arg, undefined);
  const shown = n - offset;
  let cat = "other";
  try {
    cat = new Intl.PluralRules(locale(lang), { type: kind === "selectordinal" ? "ordinal" : "cardinal" }).select(shown);
  } catch {
    // Intl without plural rules: other
  }
  const c = cases[cat] ?? cases.other;
  return c === undefined ? String(v) : fill(c, lang, args, arg, new Intl.NumberFormat(locale(lang)).format(shown));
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
    return text(lang, value ? "yes" : "no") ?? String(value);
  }
  return JSON.stringify(value);
}
