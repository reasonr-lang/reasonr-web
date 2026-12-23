// Screens across contexts (compiler plan 0066) and what a UI test reaches
// (plan 0067): a member's frame gets its section's title from the record
// it reads and the members the user sees; an embedded screen shows its own
// description and data; a link carries link:<screen>, a holder the labels
// of what it holds, a primitive's control the call of its command.
import { render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ReactNode } from "react";
import { ScreenView, setHost, type Attrs, type Item, type RR, type ScreenEnv, type SectionFrame } from "@reasonr/core";

setHost({
  label: (rr, value) => ({ "data-rr": rr, ...(value !== undefined ? { "data-rr-value": JSON.stringify(value) } : {}) }),
  inputLabel: (rr) => ({ "data-rr": rr }),
  Box: ({ attrs, children }: { attrs?: Attrs; children?: ReactNode }) => <div {...attrs}>{children}</div>,
  Link: ({ href, attrs, children }: { href: string; attrs: Attrs; go(): void; children?: ReactNode }) => <a href={href} {...attrs}>{children}</a>,
  Auto: () => null,
});

const registry = {
  SectionTabs: ({ section, children }: { section: SectionFrame; children?: Item[] }) => (
    <section data-title={section.title}>
      {section.members.map((m) => <a key={m.screen} href={m.href} {...m.rr} data-current={m.current}>{m.title}</a>)}
      {children?.map((c) => <div key={c.key}>{c.node}</div>)}
    </section>
  ),
  Link: ({ rr, href }: { rr: RR; href: string }) => <a href={href} {...rr.root}>link</a>,
  More: ({ rr, children }: { rr: RR; children?: Item[] }) => <button {...rr.holds(children ?? [])}>⋯</button>,
  Card: ({ rr, data }: { rr: RR; data?: { title?: string } }) => <p {...rr.root}>{data?.title}</p>,
  Thumbs: ({ rr }: { rr: RR }) => <button {...rr.calls("rate", { messageId: "m1" }, { score: 1 })}>👍</button>,
};

const param = (name: string, type: string) => ({ name, type, from: "param" as const, field: name });

function env(over: Partial<ScreenEnv>): ScreenEnv {
  return {
    api: {} as ScreenEnv["api"],
    manifest: { version: 1, app: "Console", lang: "en", title: "Console", platforms: ["web"], screens: { "Knowledge.BasePage": "h1" },
      places: [{ name: "Console.AgentEvals:Message.Said.rate", screen: "Evals.AgentEvals", node: 5, type: "Conversations.Message", method: "Rate", command: true, param: "rate" }] },
    view: { version: 1, app: "Console", screen: "Evals.AgentEvals", lang: "en", platform: "web", title: "Evaluations", nodes: [] },
    params: { agentId: "a1" }, states: {}, registry,
    navigate: () => {}, back: () => {}, reload: () => {}, say: () => {},
    href: (s, p) => `/ui/Console/${s}?${new URLSearchParams(p as Record<string, string>)}`,
    ...over,
  };
}

describe("a member's frame", () => {
  it("has the record's title and the members the user sees, the open one current", () => {
    const e = env({
      view: {
        version: 1, app: "Console", screen: "Evals.AgentEvals", lang: "en", platform: "web", title: "Evaluations",
        nodes: [{
          id: 1, kind: "primitive", primitive: "SectionTabs", frame: true,
          bind: { type: "Agents.Agent", method: "Card", result: "Agents.AgentCard", args: [param("agentId", "Agents.Agent.Id")] },
          section: { name: "Agents.AgentPage", title: "{name}", members: [
            { screen: "Agents.AgentOverview", title: "Overview", args: [param("agentId", "Agents.Agent.Id")] },
            { screen: "Evals.AgentEvals", title: "Evaluations", args: [param("agentId", "Evals.Agent.Id")] },
            { screen: "Billing.AgentCosts", title: "Costs", args: [param("agentId", "Billing.Agent.Id")] },
          ] },
          children: [
            { id: 2, kind: "primitive", primitive: "Link", to: { screen: "Knowledge.BasePage", args: [] } },
            { id: 3, kind: "primitive", primitive: "More", children: [
              { id: 4, kind: "primitive", primitive: "Card", place: "Console.AgentEvals:Suite.Archive", bind: { type: "Evals.Suite", method: "Archive", command: true } },
            ] },
            { id: 5, kind: "primitive", primitive: "Thumbs", place: "Console.AgentEvals:Message.Said", bind: { type: "Conversations.Message", method: "Said", result: "list<MessageRow>" },
              params: [{ name: "rate", command: { type: "Conversations.Message", method: "Rate", command: true } }] },
          ],
        }],
      },
      states: { "1": { data: { name: "Support bot" }, members: [true, true, false] } },
    });
    const r = render(<ScreenView env={e} />);
    expect(r.container.querySelector("section")!.getAttribute("data-title")).toBe("Support bot");
    const tabs = [...r.container.querySelectorAll('section > a[data-rr^="link:"]')].map((a) => a.getAttribute("data-rr"));
    expect(tabs).toEqual(["link:Agents.AgentOverview", "link:Evals.AgentEvals"]);
    expect(r.container.querySelector('[data-rr="link:Evals.AgentEvals"]')!.getAttribute("data-current")).toBe("true");
    expect(r.container.querySelector('[data-rr="link:Agents.AgentOverview"]')!.getAttribute("href")).toBe("/ui/Console/Agents.AgentOverview?agentId=a1");
    // A Link carries link:<screen>; a holder the labels of what it holds.
    expect(r.container.querySelector('a[data-rr="link:Knowledge.BasePage"]')).toBeTruthy();
    expect(r.container.querySelector("[data-rr-holds]")!.getAttribute("data-rr-holds")!.split(" ")).toContain("place:Console.AgentEvals:Suite.Archive");
    // A primitive's control calls its command: the place, the row, the values.
    const thumb = r.container.querySelector('[data-rr^="call:"]')!;
    expect(thumb.getAttribute("data-rr")).toBe("call:Console.AgentEvals:Message.Said.rate:m1");
    expect(JSON.parse(thumb.getAttribute("data-rr-values")!)).toEqual({ score: 1 });
  });
});

describe("an embedded screen", () => {
  it("shows its own description and data, without a title", async () => {
    const api = {
      screen: async () => ({
        version: 1, app: "Console", screen: "Knowledge.BasePage", lang: "en", platform: "web", title: "Base",
        nodes: [{ id: 1, kind: "primitive", primitive: "Card", place: "Console.BasePage:KnowledgeBase.Card", bind: { type: "Knowledge.KnowledgeBase", method: "Card", result: "BaseCard" } }],
      }),
      data: async (_app: string, _screen: string, params: Record<string, unknown>) => ({ nodes: { "1": { data: { title: "Base " + String(params.baseId) } } } }),
    };
    const e = env({
      api: api as unknown as ScreenEnv["api"],
      view: { version: 1, app: "Console", screen: "Agents.BaseView", lang: "en", platform: "web", title: "Base view",
        nodes: [{ id: 1, kind: "primitive", primitive: "EmbedScreen", to: { screen: "Knowledge.BasePage", args: [param("baseId", "Knowledge.KnowledgeBase.Id")] } }] },
      params: { baseId: "b7" },
    });
    const r = render(<ScreenView env={e} />);
    await waitFor(() => expect(r.container.querySelector('[data-rr="screen:Console.Knowledge.BasePage"]')).toBeTruthy());
    expect(r.container.querySelector('[data-rr="place:Console.BasePage:KnowledgeBase.Card"]')!.textContent).toBe("Base b7");
    expect(r.container.textContent).not.toContain("Base view");
  });
});
