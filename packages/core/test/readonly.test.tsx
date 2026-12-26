// An extension's readonly(field) (compiler plan 0068): the input shows its
// value, the browser disables its controls, a change does not reach the
// form, and the catalog's input gets readOnly.
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ReactNode } from "react";
import { ScreenView, setHost, type Attrs, type Item, type ScreenEnv } from "@reasonr/core";

setHost({
  label: (rr, value) => ({ "data-rr": rr, ...(value !== undefined ? { "data-rr-value": JSON.stringify(value) } : {}) }),
  inputLabel: (rr) => ({ "data-rr": rr }),
  Box: ({ attrs, children }: { attrs?: Attrs; children?: ReactNode }) => <div {...attrs}>{children}</div>,
  Link: ({ href, attrs, children }: { href: string; attrs: Attrs; go(): void; children?: ReactNode }) => <a href={href} {...attrs}>{children}</a>,
  Auto: () => null,
  ReadOnly: ({ children }: { children?: ReactNode }) => <fieldset disabled>{children}</fieldset>,
});

const registry = {
  Form: ({ children }: { children?: Item[] }) => <form>{children?.map((c) => <div key={c.key}>{c.node}</div>)}</form>,
  TextInput: ({ value, onChange, readOnly }: { value?: string; onChange(v: string): void; readOnly?: boolean }) => (
    <input data-readonly={String(!!readOnly)} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
  ),
};

function env(readOnly: boolean): ScreenEnv {
  return {
    api: {} as ScreenEnv["api"],
    manifest: { version: 1, app: "Office", lang: "en", title: "Office", platforms: ["web"], screens: {}, places: [] },
    view: {
      version: 1, app: "Office", screen: "Hiring.Page", lang: "en", platform: "web", title: "Page",
      nodes: [{
        id: 1, kind: "primitive", primitive: "Form",
        bind: { type: "Hiring.Application", method: "Note", command: true, args: [{ name: "text", type: "string", from: "input", input: true, value: "kept" }] },
        children: [{ id: 2, kind: "field", field: "text", fieldType: "string", input: true, readOnly, primitive: "TextInput" }],
      }],
    },
    params: {}, states: {}, registry,
    navigate: () => {}, back: () => {}, reload: () => {}, say: () => {},
    href: () => "",
  };
}

describe("a read-only input", () => {
  it("is disabled and keeps its value", () => {
    const r = render(<ScreenView env={env(true)} />);
    const input = r.container.querySelector("input")!;
    expect(input.closest("fieldset")!.disabled).toBe(true);
    expect(input.getAttribute("data-readonly")).toBe("true");
    fireEvent.change(input, { target: { value: "changed" } });
    expect(r.container.querySelector("input")!.value).not.toBe("changed");
  });
  it("is an input like another without readonly", () => {
    const r = render(<ScreenView env={env(false)} />);
    expect(r.container.querySelector("fieldset")).toBeNull();
    expect(r.container.querySelector("input")!.getAttribute("data-readonly")).toBe("false");
  });
});
