import { describe, expect, it } from "vitest";
import { dir, formatMessage, pickLang, setServedTexts, translate } from "../src/i18n";

describe("formatMessage", () => {
  it("fills placeholders and ICU arguments by the language's plural rules", () => {
    const rides = "{n, plural, =0 {No rides} one {# ride} other {# rides}}";
    expect(formatMessage(rides, "en", { n: 0 })).toBe("No rides");
    expect(formatMessage(rides, "en", { n: 1 })).toBe("1 ride");
    expect(formatMessage(rides, "en", { n: 1200 })).toBe("1,200 rides");
    const ru = "{n, plural, one {# поездка} few {# поездки} many {# поездок} other {# поездки}}";
    expect(formatMessage(ru, "ru", { n: 21 })).toBe("21 поездка");
    expect(formatMessage(ru, "ru", { n: 5 })).toBe("5 поездок");
    expect(formatMessage("{k, select, car {A car for {who}} other {Something}}", "en", { k: "car", who: "Emma" })).toBe("A car for Emma");
    expect(formatMessage("{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}", "en", { n: 3 })).toBe("3rd");
    expect(formatMessage("Rank #1 for {who}", "en", { who: "Emma" })).toBe("Rank #1 for Emma");
    expect(formatMessage("{missing} {n, plural, one {#} other {#}}", "en", {})).toBe("{missing} {n, plural, one {#} other {#}}");
  });

  it("speaks the manifest's texts of a language the runtime has none of", () => {
    expect(translate("fr", "signIn")).toBe("Sign in");
    setServedTexts("fr", { signIn: "Se connecter", noAccess: "Pas d'accès à {appName}" });
    expect(translate("fr", "signIn")).toBe("Se connecter");
    expect(translate("fr", "noAccess", { appName: "Rider" })).toBe("Pas d'accès à Rider");
    expect(translate("fr", "signOut")).toBe("Sign out");
  });

  it("picks the app's language and its direction", () => {
    expect(pickLang(["de", "en"], "de")).toMatch(/^(de|en)$/);
    expect(pickLang(["xx"], "xx")).toBe("xx");
    expect(dir("ar")).toBe("rtl");
    expect(dir("he-IL")).toBe("rtl");
    expect(dir("de")).toBe("ltr");
  });
});
