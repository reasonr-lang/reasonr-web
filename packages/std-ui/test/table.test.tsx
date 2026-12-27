// Table: pages by number with the total, and columns that sort by the
// query's @sorts; the order's input is not a filter.
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScreenContext, type Paging, type RR, type ScreenEnv, type Sorting } from "@reasonr/runtime";
import { primitives } from "@reasonr/std-ui";

const rr: RR = { root: { "data-rr": "table" }, submit: {}, open: {}, more: { "data-rr-more": "" }, input: () => ({}), result: () => ({}), item: () => ({}), holds: () => ({}), calls: () => ({}),
  sort: (field: string, shown?: string) => ({ "data-rr": "sort:" + field, "data-rr-value": JSON.stringify(shown ?? null) }) };

function show(props: { sorting?: Sorting; paging?: Paging; total?: number; hasMore?: boolean }) {
  const env = { api: {}, manifest: { lang: "en" }, view: { screen: "Geo.Cities" }, registry: primitives, params: {}, states: {} } as unknown as ScreenEnv;
  const { Table } = primitives;
  const columns = [
    { key: "1", label: "Name", field: "name", render: (r: { name: string }) => r.name },
    { key: "2", label: "Code", field: "code", render: (r: { code: string }) => r.code },
    { key: "3", label: "Region", field: "region", render: (r: { region: string }) => r.region },
  ];
  const filters = [
    { key: "4", label: "Order", field: "order", node: <span data-rr="filter:order" /> },
    { key: "5", label: "Region", field: "inRegion", node: <span data-rr="filter:inRegion" /> },
  ];
  const data = { items: [{ name: "Austin", code: "AUS", region: "Texas" }], next: null, total: props.total };
  return render(
    <ScreenContext.Provider value={env}>
      <Table rr={rr} data={data} columns={columns} filters={filters} size={20} {...props} />
    </ScreenContext.Provider>,
  );
}

describe("table", () => {
  it("sorts by a column whose name is an order, both ways when <name>Desc is one", () => {
    const set = vi.fn();
    const { container } = show({ sorting: { param: "order", orders: ["name", "nameDesc", "code"], current: "nameDesc", set } });
    const heads = [...container.querySelectorAll("th")];
    const sorters = heads.filter((th) => th.classList.contains("ant-table-column-has-sorters")).map((th) => th.textContent);
    expect(sorters).toEqual(["Name", "Code"]);
    expect(heads[0].getAttribute("aria-sort")).toBe("descending");
    fireEvent.click(heads[1]);
    expect(set).toHaveBeenLastCalledWith("code");
    fireEvent.click(heads[0]);
    expect(set).toHaveBeenLastCalledWith(undefined);
  });

  it("labels a sorting header with the order it shows for UI tests", () => {
    const { container } = show({ sorting: { param: "order", orders: ["name", "nameDesc", "code"], current: "nameDesc", set: () => {} } });
    expect(container.querySelector('th[data-rr="sort:name"]')?.getAttribute("data-rr-value")).toBe('"nameDesc"');
    expect(container.querySelector('th[data-rr="sort:code"]')?.getAttribute("data-rr-value")).toBe("null");
    expect(container.querySelector('th[data-rr="sort:region"]')).toBeNull();
  });

  it("no order chosen is the first one", () => {
    const { container } = show({ sorting: { param: "order", orders: ["name", "nameDesc"], set: () => {} } });
    expect(container.querySelector("th")?.getAttribute("aria-sort")).toBe("ascending");
  });

  it("does not show the order's input as a filter", () => {
    const { container } = show({ sorting: { param: "order", orders: ["name"], set: () => {} } });
    expect(container.querySelector('[data-rr="filter:order"]')).toBeNull();
    expect(container.querySelector('[data-rr="filter:inRegion"]')).not.toBeNull();
  });

  it("keeps the order's input when a header chooses not every order", () => {
    const { container } = show({ sorting: { param: "order", orders: ["name", "byRegionAndName"], set: () => {} } });
    expect(container.querySelector('[data-rr="filter:order"]')).not.toBeNull();
  });

  it("goes to a page by its number, with the total", () => {
    const goTo = vi.fn();
    const { container } = show({ paging: { number: 1, goTo }, total: 45 });
    expect(container.textContent).toContain("Total: 45");
    expect(container.querySelectorAll(".ant-pagination-item").length).toBe(3);
    fireEvent.click(container.querySelector(".ant-pagination-item-3 a")!);
    expect(goTo).toHaveBeenCalledWith(3, 20);
    expect(container.textContent).not.toContain("More");
    fireEvent.click(container.querySelector("[data-rr-more] button")!);
    expect(goTo).toHaveBeenLastCalledWith(2, 20);
  });

  it("the last page has no next for UI tests", () => {
    const { container } = show({ paging: { number: 3, goTo: () => {} }, total: 45 });
    expect(container.querySelector("[data-rr-more]")).toBeNull();
  });

  it("reads on by More without pages", () => {
    const { container } = show({ hasMore: true });
    expect(container.querySelector(".ant-pagination")).toBeNull();
    expect(container.querySelector("[data-rr-more]")?.textContent).toBe("More");
  });
});
