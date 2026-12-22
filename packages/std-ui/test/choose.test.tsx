// A time zone and a country are chosen by name: the value stays the IANA
// name or the ISO code the model checks.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScreenContext, type ScreenEnv } from "@reasonr/runtime";
import { primitives } from "@reasonr/std-ui";
import { countries, zones } from "../src/inputs";

const rr = { root: {} } as never;

function show(name: string, value: string) {
  const env = { api: {}, manifest: { lang: "en" }, view: { screen: "S" }, registry: primitives, params: {}, states: {} } as unknown as ScreenEnv;
  const P = primitives[name] as (p: Record<string, unknown>) => React.ReactNode;
  return render(<ScreenContext.Provider value={env}><P value={value} onChange={() => {}} rr={rr} /></ScreenContext.Provider>);
}

describe("choosing by name", () => {
  it("offers the IANA time zones, UTC first", () => {
    const z = zones();
    expect(z[0]).toBe("UTC");
    expect(z).toContain("America/Chicago");
  });

  it("offers countries by name with their codes, not unions", () => {
    const c = countries("en");
    expect(c.find((x) => x.value === "US")?.label).toBe("United States (US)");
    expect(c.some((x) => x.value === "EU" || x.value === "UN")).toBe(false);
    expect(c.length).toBeGreaterThan(200);
  });

  it("shows the chosen zone and country by name", () => {
    expect(show("ZoneInput", "America/Chicago").container.textContent).toContain("America/Chicago");
    expect(show("CountryInput", "US").container.textContent).toContain("United States (US)");
  });
});
