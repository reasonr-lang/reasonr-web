// Tabs: each tab is a screen, and the open screen's tab is the active one.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScreenContext, type ScreenEnv } from "@reasonr/runtime";
import { primitives } from "@reasonr/std-ui";

function show(screen: string) {
  const env = { api: {}, manifest: { lang: "en" }, view: { screen }, registry: primitives, params: {}, states: {} } as unknown as ScreenEnv;
  const { Tabs } = primitives;
  const tabs = [
    { key: "2", label: "Bases", screen: "Organization.Bases", node: <a data-rr="link:Organization.Bases">Bases</a> },
    { key: "3", label: "Archived", screen: "Organization.ArchivedBases", node: <a data-rr="link:Organization.ArchivedBases">Archived</a> },
  ];
  return render(<ScreenContext.Provider value={env}><Tabs>{tabs}</Tabs></ScreenContext.Provider>);
}

describe("tabs", () => {
  it("marks the open screen's tab", () => {
    const { container } = show("Organization.ArchivedBases");
    expect(container.querySelectorAll(".ant-tabs-tab").length).toBe(2);
    expect(container.querySelector(".ant-tabs-tab-active")?.textContent).toBe("Archived");
  });

  it("keeps each tab a link to its screen", () => {
    const { container } = show("Organization.Bases");
    expect(container.querySelector(".ant-tabs-tab-active")?.textContent).toBe("Bases");
    expect(container.querySelector('[data-rr="link:Organization.ArchivedBases"]')).not.toBeNull();
  });
});
