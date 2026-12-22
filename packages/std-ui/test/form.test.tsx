// A form's sections hold its inputs by their labels, and a form with steps
// is a wizard: one section a step, Back and Next, the last one submits.
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScreenContext, type Item, type ScreenEnv } from "@reasonr/runtime";
import { primitives } from "@reasonr/std-ui";

const rr = { root: {}, submit: { "data-rr": "submit" } } as never;
const env = { api: {}, manifest: { lang: "en" }, view: { screen: "S" }, registry: primitives, params: {}, states: {} } as unknown as ScreenEnv;
const P = (name: string) => primitives[name] as (p: Record<string, unknown>) => React.ReactNode;

const input = (key: string, label: string): Item => ({ key, label, inputId: "in-" + key, node: <input id={"in-" + key} /> });
const section = (key: string, label: string, ...inputs: Item[]): Item => {
  const S = P("Section");
  return { key, label, node: <S caption={label} rr={rr}>{inputs}</S> };
};

function show(props: Record<string, unknown>) {
  const F = P("Form");
  return render(<ScreenContext.Provider value={env}><F rr={rr} caption="Add" {...props} /></ScreenContext.Provider>);
}

describe("a form's sections", () => {
  it("label the inputs inside them", () => {
    const r = show({ children: [section("a", "Who", input("name", "Name"))] });
    expect(r.getByText("Who")).toBeTruthy();
    expect(r.getByLabelText("Name")).toBeTruthy();
  });
});

describe("a wizard", () => {
  it("shows one step at a time and submits from the last", () => {
    const submit = vi.fn(async () => true);
    const r = show({ steps: true, submit, children: [section("a", "Who", input("name", "Name")), section("b", "How to reach", input("phone", "Phone"))] });
    expect(r.queryByLabelText("Name")).toBeTruthy();
    expect(r.queryByLabelText("Phone")).toBeNull();
    expect(r.container.querySelector('[data-rr="submit"]')).toBeNull();
    fireEvent.click(r.container.querySelector('[data-rr="next"]')!);
    expect(r.queryByLabelText("Phone")).toBeTruthy();
    expect(r.queryByLabelText("Name")).toBeNull();
    fireEvent.click(r.container.querySelector('[data-rr="submit"]')!);
    expect(submit).toHaveBeenCalledOnce();
    fireEvent.click(r.container.querySelector('[data-rr="back"]')!);
    expect(r.queryByLabelText("Name")).toBeTruthy();
  });

  it("takes an input outside a section as a step of its own", () => {
    const r = show({ steps: true, children: [input("name", "Name")] });
    expect(r.getByLabelText("Name")).toBeTruthy();
    expect(r.container.querySelector('[data-rr="submit"]')).toBeTruthy();
  });
});
