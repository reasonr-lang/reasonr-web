// Languages and formats (plan 0033, §3).
import { describe, expect, it } from "vitest";
import { detectLang, formatValue, saveLang } from "@tycheg/reasonr-runtime";
import { setServedTexts } from "@tycheg/reasonr-core";

describe("formatValue", () => {
  it("formats money by the language", () => {
    expect(formatValue("Money", { amount: "1234.5", currency: "usd" }, "en")).toBe("$1,234.50");
    // An integer is a year or a position as often as a count: no grouping.
    expect(formatValue("int", 2020, "en")).toBe("2020");
    expect(formatValue("int?", 12345, "de")).toBe("12345");
    expect(formatValue("float", 1234.5, "en")).toBe("1,234.5");
    expect(formatValue("Money", { amount: "1234.5", currency: "usd" }, "de")).toBe("1.234,50 $");
  });
  it("formats dates and timestamps", () => {
    expect(formatValue("date", "2026-11-30", "en")).toBe("Nov 30, 2026");
    expect(formatValue("date?", "2026-11-30", "de")).toBe("30.11.2026");
    expect(formatValue("timestamp", "not a time", "en")).toBe("not a time");
  });
  it("formats numbers, booleans and the rest", () => {
    expect(formatValue("decimal", "1234.25", "de")).toBe("1.234,25");
    expect(formatValue("int", 12000, "en")).toBe("12000");
    expect(formatValue("bool", true, "de")).toBe("Yes"); // English until a manifest brings German
    setServedTexts("de", { yes: "Ja" });
    expect(formatValue("bool", true, "de")).toBe("Ja");
    expect(formatValue("Permission", "Organization.Employee.UpdateContacts", "en")).toBe("Employee: Update contacts");
    expect(formatValue("string", "Austin", "de")).toBe("Austin");
    expect(formatValue(undefined, null, "en")).toBe("");
    expect(formatValue("Point", { lat: 1, lon: 2 }, "en")).toBe('{"lat":1,"lon":2}');
  });
});

describe("detectLang", () => {
  it("keeps the user's choice", () => {
    saveLang("de");
    expect(detectLang()).toBe("de");
    saveLang("en");
    expect(detectLang()).toBe("en");
  });
});

describe("Russian", () => {
  it("formats numbers, money and dates in Russian", () => {
    expect(formatValue("decimal", "4200000", "ru").replace(/\s/g, " ")).toBe("4 200 000");
    expect(formatValue("Money", { amount: "1234.5", currency: "rub" }, "ru").replace(/\s/g, " ")).toBe("1 234,50 ₽");
    expect(formatValue("date", "2026-11-30", "ru")).toBe("30 нояб. 2026 г.");
    expect(formatValue("bool", false, "ru")).toBe("Нет");
  });

  it("is a choice the user keeps", () => {
    saveLang("ru");
    expect(detectLang()).toBe("ru");
    saveLang("en");
  });
});
