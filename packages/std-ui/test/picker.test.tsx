// EntityPicker: a record's name, never its identifier, and a value that can
// be cleared.
import { fireEvent, render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { primitives } from "@reasonr/std-ui";

const rr = (name: string) => ({ root: { "data-rr": name }, item: () => ({}), more: {} });
const bases = [{ baseId: "b1", name: "North Lamar" }, { baseId: "b2", name: "Round Rock" }];

function picker(value: unknown, onChange = vi.fn()) {
  const search = vi.fn(async (text: string) => bases.filter((b) => b.name.toLowerCase().includes((text ?? "").toLowerCase())));
  const { EntityPicker } = primitives;
  const r = render(<EntityPicker value={value} type="Organization.Base.Id?" search={search} keyOf={(b: any) => b.baseId}
    label={(b: any) => b.name} onChange={onChange} rr={rr("pick")} />);
  return { ...r, search, onChange };
}

describe("entity picker", () => {
  it("shows the chosen record's name", async () => {
    const { container, search } = picker("b2");
    await waitFor(() => expect(container.querySelector(".ant-select-content")?.textContent ?? container.textContent).toContain("Round Rock"));
    expect(container.textContent).not.toContain("b2");
    expect(search).toHaveBeenCalledWith("");
  });

  it("offers the records when opened, before any text", async () => {
    const { container, search } = picker(undefined);
    fireEvent.mouseDown(container.querySelector(".ant-select")!);
    await waitFor(() => expect(search).toHaveBeenCalledWith(""));
    await waitFor(() => expect(document.body.textContent).toContain("North Lamar"));
  });

  it("clears the value", async () => {
    const { container, onChange } = picker("b1");
    await waitFor(() => expect(container.textContent).toContain("North Lamar"));
    const clear = container.querySelector(".ant-select-clear");
    expect(clear).not.toBeNull();
    fireEvent.mouseDown(clear!);
    fireEvent.click(clear!);
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls.at(-1)![0]).toBeUndefined();
  });
});
