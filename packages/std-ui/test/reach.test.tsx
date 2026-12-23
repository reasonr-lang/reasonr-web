// What the interface hides from a UI test, it holds (compiler plan 0067):
// a "⋯" menu's button, a wizard's Next and a closed menu group carry the
// labels of what they show; a section's frame (plan 0066) shows its title,
// its members as tabs and the member.
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScreenContext, type Item, type RR, type ScreenEnv, type SectionFrame } from "@reasonr/runtime";
import { primitives } from "@reasonr/std-ui";
import { expectReachable } from "@reasonr/vite/testing";

const rr: RR = {
  root: {}, submit: { "data-rr": "submit:Office.Cards:Card.Add" }, open: {}, more: {},
  input: () => ({}), result: () => ({}), item: () => ({}),
  holds: (items) => ({ "data-rr-holds": items.flatMap((it) => it.labels ?? []).join(" ") }),
  calls: () => ({}),
};
const env = {
  api: {}, manifest: { app: "Office", lang: "en", screens: {} }, view: { screen: "Office.Cards" }, registry: primitives,
  params: {}, states: {}, me: "u1",
} as unknown as ScreenEnv;
const P = (name: string) => primitives[name] as (p: Record<string, unknown>) => React.ReactNode;
const show = (name: string, props: Record<string, unknown>) => {
  const C = P(name);
  return render(<ScreenContext.Provider value={env}><C rr={rr} {...props} /></ScreenContext.Provider>);
};
const holder = (r: ReturnType<typeof render>, label: string) =>
  [...r.baseElement.querySelectorAll("[data-rr-holds]")].find((e) => e.getAttribute("data-rr-holds")!.split(" ").includes(label));

describe("More", () => {
  const actions: Item[] = [
    { key: "1", node: <button data-rr="place:Office.Cards:Card.Archive">Archive</button>, labels: ["place:Office.Cards:Card.Archive", "open:Office.Cards:Card.Archive"] },
    { key: "2", node: <button data-rr="place:Office.Cards:Card.Delete">Delete</button>, labels: ["place:Office.Cards:Card.Delete"] },
  ];
  it("holds its actions behind ⋯ and shows them when pressed", () => {
    const r = show("More", { children: actions });
    const button = holder(r, "place:Office.Cards:Card.Delete");
    expect(button?.textContent).toBe("⋯");
    expect(holder(r, "open:Office.Cards:Card.Archive")).toBe(button);
    expect(r.baseElement.querySelector('[data-rr="place:Office.Cards:Card.Delete"]')).toBeNull();
    expectReachable(r.container);
    fireEvent.click(button!);
    expectReachable(r.baseElement);
    expect(r.baseElement.querySelector('[data-rr="place:Office.Cards:Card.Delete"]')).toBeTruthy();
  });
  it("shows nothing without actions", () => {
    const r = show("More", { children: [] });
    expect(r.container.textContent).toBe("");
  });
});

describe("a wizard's Next", () => {
  it("holds the later steps' inputs and the submit", () => {
    const steps: Item[] = [
      { key: "a", label: "Who", node: <input />, labels: ["input:Office.Cards:Card.Add.name"] },
      { key: "b", label: "Where", node: <input />, labels: ["input:Office.Cards:Card.Add.city"] },
    ];
    const r = show("Form", { steps: true, children: steps, submit: vi.fn(), errors: [] });
    const next = r.container.querySelector('[data-rr="next"]')!;
    const held = next.getAttribute("data-rr-holds")!.split(" ");
    expect(held).toContain("input:Office.Cards:Card.Add.city");
    expect(held).toContain("submit:Office.Cards:Card.Add");
    expect(held).not.toContain("input:Office.Cards:Card.Add.name");
  });
});

describe("SectionTabs", () => {
  const go = vi.fn();
  const section: SectionFrame = {
    name: "Agents.AgentPage", title: "Support bot",
    members: [
      { screen: "Agents.Overview", title: "Overview", href: "/ui/Office/Agents.Overview?agentId=a1", go, current: true, rr: { "data-rr": "link:Agents.Overview" } },
      { screen: "Evals.AgentEvals", title: "Evaluations", href: "/ui/Office/Evals.AgentEvals?agentId=a1", go, current: false, rr: { "data-rr": "link:Evals.AgentEvals" } },
    ],
  };
  it("shows the title, the members as tabs and the member", () => {
    const r = show("SectionTabs", { section, children: [{ key: "1", node: <p>the overview</p> }] });
    expect(r.getByText("Support bot")).toBeTruthy();
    expect(r.getByText("the overview")).toBeTruthy();
    const tab = r.container.querySelector('[data-rr="link:Evals.AgentEvals"]') as HTMLAnchorElement;
    expect(tab.getAttribute("href")).toBe("/ui/Office/Evals.AgentEvals?agentId=a1");
    fireEvent.click(tab);
    expect(go).toHaveBeenCalled();
  });
  it("shows no tabs for one member", () => {
    const r = show("SectionTabs", { section: { ...section, members: section.members.slice(0, 1) }, children: [] });
    expect(r.container.querySelector('[data-rr="link:Agents.Overview"]')).toBeNull();
  });
});

describe("expectReachable", () => {
  it("refuses a place hidden with no holder and a disabled submit", () => {
    const r = render(<div>
      <button data-rr="place:A:B" style={{ display: "none" }}>hidden</button>
      <button data-rr="submit:A:C" disabled>Send</button>
      <span data-rr="link:A.D" style={{ opacity: 0 }}>on hover</span>
    </div>);
    expect(() => expectReachable(r.container)).toThrow(/place:A:B is hidden[\s\S]*submit:A:C is disabled/);
  });
  it("takes a place a shown control holds", () => {
    const r = render(<div>
      <button data-rr-holds="place:A:B">⋯</button>
      <div style={{ display: "none" }}><button data-rr="place:A:B">Archive</button></div>
    </div>);
    expect(() => expectReachable(r.container)).not.toThrow();
  });
});
