// The web runtime conformance suite (RFC §22): the runtime runs the taxi
// screen descriptions (fixtures/: copies of the compiler/internal/uiview golden files) —
// labels, data, visibility, forms, sending a command, overriding an
// implementation. The same set of descriptions is the contract for a mobile runtime.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, type Item } from "@tycheg/reasonr-runtime";
import { primitives, Shell } from "@tycheg/reasonr-std-ui";
import manifest from "./fixtures/admin.manifest.json";
import orderView from "./fixtures/admin.order.json";
import ordersView from "./fixtures/admin.orders.json";

const o1 = "00000000-0000-0000-0000-0000000000a1";
const details = { orderId: o1, status: "searching", orderRoute: { from: { lat: 55.75, lon: 37.62 }, to: { lat: 55.8, lon: 37.6 }, distanceKm: 10 },
  requestedClass: "economy", price: { amount: "400", currency: "rub" }, placedAt: "2026-01-01T00:00:00Z", driverName: null };

type Call = { method: string; url: string; body?: unknown; auth?: string };
let calls: Call[] = [];
let liveOrders = false;
let sortedOrders = false;
let rejected: unknown = null;
let appStates: Record<string, unknown> | undefined;
let staleOnce = false; // the first manifest names an order screen by an old hash
let receiptsOn = false; // the manifest asks for UI receipts
let manifestLang: string | undefined; // the language the app answers in
let beacon = false; // the root layout has a primitive with a command parameter

/** The orders screen with its table bound live: true. */
function liveView() {
  const v = JSON.parse(JSON.stringify(ordersView));
  const mark = (nodes: any[]) => {
    for (const n of nodes ?? []) {
      for (const prm of n.params ?? []) if (prm.name === "live") prm.value = { value: true };
      mark(n.children);
    }
  };
  mark(v.nodes);
  return v;
}
/**
 * The orders screen whose filter chooses an order of @sorts: the input is
 * marked sort, and its enumeration names the orders by the row fields.
 */
function sortView() {
  const v = JSON.parse(JSON.stringify(ordersView));
  const mark = (nodes: any[]) => {
    for (const n of nodes ?? []) {
      for (const a of n.bind?.args ?? []) if (a.name === "wanted") Object.assign(a, { sort: true, default: false, value: undefined, type: "Ordering.OrderListSort?" });
      mark(n.children);
    }
  };
  mark(v.nodes);
  v.types["Ordering.OrderListSort"] = { values: ["placedAt", "placedAtDesc"] };
  return v;
}
/**
 * The orders screen whose table takes a command parameter: move calls a
 * command for a row (the target from the row) with the value it passes.
 */
let movable = false;
function moveView() {
  const v = JSON.parse(JSON.stringify(ordersView));
  const mark = (nodes: any[]) => {
    for (const n of nodes ?? []) {
      if (n.id === 3)
        n.params = [...(n.params ?? []), {
          name: "move",
          provided: ["reason"],
          command: {
            type: "Ordering.Order", method: "Cancel", command: true,
            target: { name: "order", type: "Ordering.Order.Id", from: "row", node: 3, field: "orderId" },
            args: [{ name: "reason", type: "string", from: "provided", field: "reason" }],
          },
        }];
      mark(n.children);
    }
  };
  mark(v.nodes);
  return v;
}
/** The orders screen as a download (plan 0047): node 3 answers a stream, read only when asked. */
let exported = false;
function exportView() {
  const v = JSON.parse(JSON.stringify(ordersView));
  const n = v.nodes.find((x: any) => x.id === 3);
  n.primitive = "ExportButton";
  n.bind.result = "stream<Ordering.OrderRow>";
  n.bind.args = n.bind.args.filter((a: any) => a.name !== "pageReq");
  n.params = [{ name: "format", value: { value: "csv" } }];
  n.children = n.children.filter((c: any) => c.part === "Filters");
  return v;
}
/** The order screen whose edit computes its target on the server from the screen's parameters. */
let computedTarget = false;
function computedView() {
  const v = JSON.parse(JSON.stringify(orderView));
  const mark = (nodes: any[]) => {
    for (const n of nodes ?? []) {
      if (n.id === 18 && n.bind) n.bind.target = { name: "order", type: "Ordering.Order.Id", from: "expr", expr: { func: "ui.AdminOrder:Order.Edit.order", args: [{ name: "orderId", type: "Ordering.Order.Id", from: "param", field: "orderId" }] } };
      mark(n.children);
    }
  };
  mark(v.nodes);
  return v;
}
let data: Record<string, unknown> = {};

function respond(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

beforeEach(() => {
  calls = [];
  data = {
    "Ordering.AdminOrder": { nodes: { "1": { data: details }, "28": { hidden: true } } },
    "Ordering.AdminOrders": { nodes: { "3": { data: { items: [{ orderId: o1, status: "searching", price: details.price, placedAt: details.placedAt }], next: null }, rows: { "11": [true] } } } },
  };
  sessionStorage.setItem("reasonr.session", JSON.stringify({ authorization: "Test actor=Staff:s1, role=admin", me: "s1", label: "Staff" }));
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://test");
    const call: Call = { method: init?.method ?? "GET", url: url.pathname + url.search, auth: new Headers(init?.headers).get("Authorization") ?? undefined };
    if (init?.body) call.body = JSON.parse(String(init.body));
    calls.push(call);
    const p = url.pathname;
    if (p === "/app/_login") return respond({ test: true });
    if (p === "/app/Admin") {
      const m: any = { ...manifest, states: appStates, receipts: receiptsOn, ...(manifestLang ? { lang: manifestLang, texts: { signOut: "Abmelden" } } : {}) }; // the engine serves the runtime's texts in the app's language
      if (beacon)
        m.nodes = [...m.nodes, { id: 99, kind: "primitive", primitive: "Beacon", params: [{ name: "ping", provided: ["place"], command: {
          type: "Ordering.Staff", method: "Ping", command: true, target: { name: "staff", type: "Ordering.Staff.Id", from: "me" },
          args: [{ name: "place", type: "string", from: "provided", field: "place" }] } }] }];
      if (staleOnce) {
        staleOnce = false;
        m.screens = { ...m.screens, "Ordering.AdminOrder": "old" };
      }
      return respond(m);
    }
    if (p === "/app/Admin/screens/Ordering.AdminOrder.old.json") return respond({ error: "changed" }, 404);
    if (p.startsWith("/app/Admin/screens/Ordering.AdminOrder.")) return respond(computedTarget ? computedView() : orderView);
    if (p.startsWith("/app/Admin/screens/Ordering.AdminOrders.")) return respond(liveOrders ? liveView() : sortedOrders ? sortView() : movable ? moveView() : exported ? exportView() : ordersView);
    if (p === "/app/Admin/_receipts") return Promise.resolve(new Response(null, { status: 204 }));
    if (call.method === "POST") return respond(rejected ?? { status: "accepted", position: "7", notifications: [] });
    if (exported && url.searchParams.get("format"))
      return Promise.resolve(new Response("orderId,status\n", { headers: { "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="List.csv"' } }));
    const name = p.split("/")[3];
    if (data[name]) return respond(liveOrders && name === "Ordering.AdminOrders" ? { ...data[name], reads: ["Ordering.Order"] } : data[name]);
    return respond({ error: "none" }, 404);
  });
});

afterEach(() => {
  cleanup();
  rejected = null;
  appStates = undefined;
  sortedOrders = false;
  movable = false;
  exported = false;
  computedTarget = false;
  beacon = false;
  manifestLang = undefined;
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

function open(path: string, registry = primitives) {
  history.pushState(null, "", path);
  return render(<App primitives={registry} shell={Shell} />);
}

const rr = (label: string) => document.querySelector(`[data-rr="${label}"]`);

describe("web runtime", () => {
  it("opens a screen with data, labels and visibility", async () => {
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`);
    await waitFor(() => expect(rr("screen:Admin.Ordering.AdminOrder")).not.toBeNull());
    const result = rr("result:Admin.AdminOrder:Order.Details");
    expect(JSON.parse(result!.getAttribute("data-rr-value")!).status).toBe("searching");
    expect(rr("place:Admin.AdminOrder:Order.Edit")).not.toBeNull();
    // A node the server hid (Confirm, if) is not drawn.
    expect(rr("place:Admin.AdminOrder:Order.Cancel")).toBeNull();
    expect(screen.getByText("Looking for a driver")).toBeTruthy();
    const dataCall = calls.find((c) => c.url.startsWith("/app/Admin/Ordering.AdminOrder?"));
    expect(dataCall?.url).toContain(`orderId=${o1}`);
    expect(dataCall?.auth).toBe("Test actor=Staff:s1, role=admin");
  });

  it("an app in a language the person did not choose speaks its own", async () => {
    localStorage.removeItem("reasonr.lang");
    manifestLang = "de";
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`);
    await waitFor(() => expect(screen.getByText("Abmelden")).toBeTruthy());
  });

  it("a page opened before the model changed rereads the manifest", async () => {
    staleOnce = true;
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`);
    await waitFor(() => expect(rr("screen:Admin.Ordering.AdminOrder")).not.toBeNull());
    expect(calls.filter((c) => c.url === "/app/Admin").length).toBe(2);
    expect(rr("problem")).toBeNull();
  });

  it("an app opens on the first menu item the user may see", async () => {
    open("/ui/Admin");
    await waitFor(() => expect(rr("screen:Admin.Ordering.AdminOrders")).not.toBeNull());
    cleanup();
    calls = [];
    appStates = { "2": { hidden: true } };
    open("/ui/Admin");
    await waitFor(() => expect(calls.some((c) => c.url.startsWith("/app/Admin/screens/Dispatch.NewDriver."))).toBe(true));
    expect(calls.some((c) => c.url.startsWith("/app/Admin/screens/Ordering.AdminOrders."))).toBe(false);
  });

  it("sends a place command: the target and inputs with initial values from the data", async () => {
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`);
    await waitFor(() => expect(rr("open:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("open:Admin.AdminOrder:Order.Edit")!);
    await waitFor(() => expect(rr("submit:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    const w = window as unknown as { __reasonr: { inputs: Record<string, (v: unknown) => void> } };
    await waitFor(() => expect(w.__reasonr.inputs["input:Admin.AdminOrder:Order.Edit.requestedClass"]).toBeTypeOf("function"));
    act(() => w.__reasonr.inputs["input:Admin.AdminOrder:Order.Edit.requestedClass"]("comfort"));
    fireEvent.click(rr("submit:Admin.AdminOrder:Order.Edit")!);
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("/app/Admin/Ordering.AdminOrder/18");
    expect(post.body).toEqual({ target: o1, args: { orderRoute: details.orderRoute, requestedClass: "comfort" } });
    // After the command the screen data is reread with after.
    await waitFor(() => expect(calls.some((c) => c.url.includes("after=7"))).toBe(true));
  });

  it("a target the layout computes goes as the screen's parameters: the server builds it", async () => {
    computedTarget = true;
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`);
    await waitFor(() => expect(rr("open:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("open:Admin.AdminOrder:Order.Edit")!);
    await waitFor(() => expect(rr("submit:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("submit:Admin.AdminOrder:Order.Edit")!);
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toMatchObject({ params: { orderId: o1 } });
    expect((post.body as { target?: unknown }).target).toBeUndefined();
  });

  it("a primitive beside the menu calls its command at the app's root: presence", async () => {
    beacon = true;
    function Beacon(p: { ping(place: string): Promise<boolean> }) {
      useEffect(() => void p.ping("Admin · Orders"), []);
      return null;
    }
    open("/ui/Admin/Ordering.AdminOrders", { ...primitives, Beacon: Beacon as never });
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("/app/Admin/_app/99?param=ping");
    expect(post.body).toEqual({ target: "s1", args: { place: "Admin · Orders" } });
  });

  it("table rows: item labels and navigation by open", async () => {
    open("/ui/Admin/Ordering.AdminOrders");
    await waitFor(() => expect(rr(`item:Admin.AdminOrders:Order.List:${o1}`)).not.toBeNull());
    expect(rr("open:Admin.AdminOrders:Order.Cancel")).not.toBeNull();
    fireEvent.click(rr(`item:Admin.AdminOrders:Order.List:${o1}`)!);
    await waitFor(() => expect(location.pathname).toBe("/ui/Admin/Ordering.AdminOrder"));
    expect(location.search).toContain(o1);
  });

  it("a query filter: the node is queried again with the new value", async () => {
    open("/ui/Admin/Ordering.AdminOrders");
    const w = window as unknown as { __reasonr: { inputs: Record<string, (v: unknown) => void> } };
    const label = "input:Admin.AdminOrders:Order.List.wanted";
    await waitFor(() => expect(w.__reasonr.inputs[label]).toBeTypeOf("function"));
    // Without act: like the runner in a browser, rendering comes after microtasks.
    w.__reasonr.inputs[label]("assigned");
    await waitFor(() => expect(calls.some((c) => c.url.startsWith("/app/Admin/Ordering.AdminOrders/3?"))).toBe(true));
    const q = calls.find((c) => c.url.startsWith("/app/Admin/Ordering.AdminOrders/3?"))!;
    expect(JSON.parse(new URLSearchParams(q.url.split("?")[1]).get("args")!)).toEqual({ wanted: "assigned", pageReq: { size: 20, cursor: null, number: 1 } });
  });

  it("a stream is not read with the screen: a filter changes what the download asks, the browser saves the file", async () => {
    exported = true;
    data["Ordering.AdminOrders"] = { nodes: {} };
    const saved: string[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:report", revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
    open("/ui/Admin/Ordering.AdminOrders");
    const w = window as unknown as { __reasonr: { inputs: Record<string, (v: unknown) => void> } };
    const label = "input:Admin.AdminOrders:Order.List.wanted";
    await waitFor(() => expect(w.__reasonr.inputs[label]).toBeTypeOf("function"));
    w.__reasonr.inputs[label]("assigned");
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.some((c) => c.url.startsWith("/app/Admin/Ordering.AdminOrders/3?"))).toBe(false);
    fireEvent.click(document.querySelector("[data-rr-format=csv]")!);
    await waitFor(() => expect(saved).toEqual(["List.csv"]));
    const q = new URLSearchParams(calls.find((c) => c.url.startsWith("/app/Admin/Ordering.AdminOrders/3?"))!.url.split("?")[1]);
    expect([q.get("format"), JSON.parse(q.get("args")!)]).toEqual(["csv", { wanted: "assigned" }]);
    click.mockRestore();
  });

  it("a table goes to a page by its number", async () => {
    const orders = data["Ordering.AdminOrders"] as { nodes: Record<string, { data: Record<string, unknown> }> };
    orders.nodes["3"].data.total = 45;
    open("/ui/Admin/Ordering.AdminOrders");
    await waitFor(() => expect(document.querySelector(".ant-pagination-item-3 a")).not.toBeNull());
    fireEvent.click(document.querySelector(".ant-pagination-item-2 a")!);
    await waitFor(() => expect(calls.some((c) => c.url.startsWith("/app/Admin/Ordering.AdminOrders/3?"))).toBe(true));
    const q = calls.find((c) => c.url.startsWith("/app/Admin/Ordering.AdminOrders/3?"))!;
    expect(JSON.parse(new URLSearchParams(q.url.split("?")[1]).get("args")!)).toEqual({ wanted: "searching", pageReq: { size: 20, cursor: null, number: 2 } });
  });

  it("a column header chooses the order of @sorts, from the first page; none chosen is the first", async () => {
    sortedOrders = true;
    open("/ui/Admin/Ordering.AdminOrders");
    await waitFor(() => expect(document.querySelector("th.ant-table-column-has-sorters")).not.toBeNull());
    expect(rr("input:Admin.AdminOrders:Order.List.wanted")).toBeNull();
    fireEvent.click(document.querySelector("th.ant-table-column-has-sorters")!);
    await waitFor(() => expect(calls.some((c) => c.url.startsWith("/app/Admin/Ordering.AdminOrders/3?"))).toBe(true));
    const q = calls.find((c) => c.url.startsWith("/app/Admin/Ordering.AdminOrders/3?"))!;
    expect(JSON.parse(new URLSearchParams(q.url.split("?")[1]).get("args")!)).toEqual({ wanted: "placedAtDesc", pageReq: { size: 20, cursor: null, number: 1 } });
  });

  it("an own primitive implementation overrides the catalog one", async () => {
    function MyTable(p: { data: { items: unknown[] }; columns: { key: string }[]; rr: { root: Record<string, string> } }) {
      return <div {...p.rr.root} data-my-table={p.data.items.length}>{p.columns.length}</div>;
    }
    open("/ui/Admin/Ordering.AdminOrders", { ...primitives, Table: MyTable as never });
    await waitFor(() => expect(document.querySelector("[data-my-table]")).not.toBeNull());
    expect(document.querySelector("[data-my-table]")!.getAttribute("data-my-table")).toBe("1");
  });

  it("a primitive calls its command parameter for a row: the target from the row, the values it passes", async () => {
    movable = true;
    const results: boolean[] = [];
    function Board(p: { data: { items: { orderId: string }[] }; move(row: unknown, reason: string): Promise<boolean>; rr: { root: Record<string, string> } }) {
      return (
        <div {...p.rr.root}>
          <button data-board-move onClick={() => p.move(p.data.items[0], "late").then((ok) => results.push(ok))}>move</button>
        </div>
      );
    }
    open("/ui/Admin/Ordering.AdminOrders", { ...primitives, Table: Board as never });
    await waitFor(() => expect(document.querySelector("[data-board-move]")).not.toBeNull());
    fireEvent.click(document.querySelector("[data-board-move]")!);
    await waitFor(() => expect(results).toEqual([true]));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("/app/Admin/Ordering.AdminOrders/3?param=move");
    expect(post.body).toEqual({ target: o1, args: { reason: "late" } });
    // After the command the screen data is reread with after.
    await waitFor(() => expect(calls.some((c) => c.url.includes("after=7"))).toBe(true));
    // A refusal is false, and the runtime says why.
    rejected = { status: "rejected", errors: [{ name: "tooLate", type: "Ordering.Order" }] };
    fireEvent.click(document.querySelector("[data-board-move]")!);
    await waitFor(() => expect(results).toEqual([true, false]));
    await waitFor(() => expect(document.querySelector('[data-rr="error:tooLate"]')).not.toBeNull());
  });

  it("a primitive without an implementation draws the automatic UI", async () => {
    const { Card: _card, ...rest } = primitives;
    void _card;
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`, rest);
    await waitFor(() => expect(rr("place:Admin.AdminOrder:Order.Details")).not.toBeNull());
    const items: Item[] = [];
    void items;
  });

  it("rereads a live screen after a change signal", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    liveOrders = true;
    try {
      open("/ui/Admin/Ordering.AdminOrders");
      await waitFor(() => expect(rr(`item:Admin.AdminOrders:Order.List:${o1}`)).not.toBeNull());
      const reads = () => calls.filter((c) => c.url.startsWith("/app/Admin/Ordering.AdminOrders")).length;
      const before = reads();
      // A change of a type the screen does not read does not reread it.
      act(() => {
        dispatchEvent(new CustomEvent("reasonr:change", { detail: { position: 11, types: ["Dispatch.Driver"] } }));
      });
      await act(async () => {
        vi.advanceTimersByTime(1100);
      });
      expect(reads()).toBe(before);
      act(() => {
        dispatchEvent(new CustomEvent("reasonr:change", { detail: { position: 9, types: ["Ordering.Order"] } }));
        dispatchEvent(new CustomEvent("reasonr:change", { detail: { position: 10 } }));
      });
      await act(async () => {
        vi.advanceTimersByTime(1100);
      });
      await waitFor(() => expect(reads()).toBe(before + 1));
      expect(calls.at(-1)?.url).toContain("after=10");
    } finally {
      liveOrders = false;
      vi.useRealTimers();
    }
  });
  it("watches a live screen over the WebSocket: its data, then the rows that changed", async () => {
    liveOrders = true;
    const rows = data["Ordering.AdminOrders"] as { nodes: Record<string, { data: { items: Record<string, unknown>[] } }> };
    const row = rows.nodes["3"].data.items[0];
    const patch = { position: "12", nodes: { "3": { rows: { key: "orderId", upsert: [{ ...row, status: "completed" }], remove: [] }, visible: { "11": [true] } } } };
    const watched: string[] = [];
    class FakeSocket {
      readyState = 0;
      onopen?: () => void;
      onmessage?: (e: { data: string }) => void;
      onclose?: () => void;
      constructor() {
        setTimeout(() => {
          this.readyState = 1;
          this.onopen?.();
        });
      }
      send(text: string) {
        const m = JSON.parse(text) as { watch?: string; path?: string };
        if (!m.watch) return;
        watched.push(m.path ?? "");
        const say = (x: object) => setTimeout(() => this.onmessage?.({ data: JSON.stringify({ watch: m.watch, ...x }) }));
        say({ event: "data", data: rows });
        say({ event: "patch", data: patch });
      }
      close() {}
    }
    vi.stubGlobal("WebSocket", FakeSocket);
    try {
      open("/ui/Admin/Ordering.AdminOrders");
      await waitFor(() => expect(rr(`item:Admin.AdminOrders:Order.List:${o1}`)?.textContent).toMatch(/completed/i));
      expect(watched[0]).toMatch(/^\/app\/Admin\/Ordering\.AdminOrders\?/);
    } finally {
      liveOrders = false;
      vi.unstubAllGlobals();
    }
  });
  it("a refused argument reads as its field and the rule", async () => {
    rejected = { status: "rejected", errors: [{ name: "invalidArgument", args: { path: "orderRoute.from", rule: "required" } }] };
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`);
    await waitFor(() => expect(rr("open:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("open:Admin.AdminOrder:Order.Edit")!);
    await waitFor(() => expect(rr("submit:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("submit:Admin.AdminOrder:Order.Edit")!);
    await waitFor(() => expect(rr("error:invalidArgument")?.textContent).toContain("Order route: required"));
  });
  it("a form's labels name their inputs", async () => {
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`);
    await waitFor(() => expect(rr("open:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("open:Admin.AdminOrder:Order.Edit")!);
    await waitFor(() => expect(rr("submit:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    const labels = [...document.querySelectorAll<HTMLLabelElement>(".ant-modal label[for], .ant-drawer label[for]")];
    expect(labels.length).toBeGreaterThan(0);
    for (const l of labels) expect(document.getElementById(l.htmlFor), l.textContent ?? "").not.toBeNull();
  });
  it("a form shows every error of its command, each by its name", async () => {
    const names = ["badPlate", "badYear", "badVin", "unknownModel", "unknownColor", "unknownClass", "unknownGroup"];
    rejected = { status: "rejected", errors: names.map((name) => ({ name, args: {} })) };
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`);
    await waitFor(() => expect(rr("open:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("open:Admin.AdminOrder:Order.Edit")!);
    await waitFor(() => expect(rr("submit:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("submit:Admin.AdminOrder:Order.Edit")!);
    for (const name of names) await waitFor(() => expect(rr("error:" + name)).not.toBeNull());
  });
  it("an error without a text reads as words, a built-in one by the runtime's text", async () => {
    rejected = { status: "rejected", errors: [
      { name: "noRates", type: "Ordering.Order", args: { vehicleClass: "limo" } },
      { name: "wrongState", type: "Dispatch.Unit", args: { machine: "state", current: "onJob" } },
      { name: "invalidArgument", args: { path: "", rule: "type" } },
    ] };
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`);
    await waitFor(() => expect(rr("open:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("open:Admin.AdminOrder:Order.Edit")!);
    await waitFor(() => expect(rr("submit:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("submit:Admin.AdminOrder:Order.Edit")!);
    const text = (name: string) => document.querySelector(`span[data-rr="error:${name}"]`)?.textContent;
    await waitFor(() => expect(text("noRates")).toBe("No rates"));
    expect(text("wrongState")).toBe("Not possible while the state is “on job”");
    expect(text("invalidArgument")).toBe("Invalid input: a value of another type");
  });
  it("what reaches the user leaves a receipt, and the app sends them when asked", async () => {
    receiptsOn = true;
    rejected = { status: "rejected", errors: [{ name: "tooFar", args: {} }] };
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`);
    await waitFor(() => expect(rr("open:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("open:Admin.AdminOrder:Order.Edit")!);
    await waitFor(() => expect(rr("submit:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    fireEvent.click(rr("submit:Admin.AdminOrder:Order.Edit")!);
    const got = () => ((window as any).__reasonr?.receipts ?? []).map((r: any) => r.kind + ":" + r.name);
    await waitFor(() => expect(got()).toContain("error:tooFar"));
    expect(got()).toContain("screen:Ordering.AdminOrder");
    await waitFor(() => expect(calls.some((c) => c.url === "/app/Admin/_receipts")).toBe(true), { timeout: 3000 });
    const sent = calls.find((c) => c.url === "/app/Admin/_receipts")!.body as { receipts: { kind: string; name: string }[] };
    expect(sent.receipts.map((r) => r.kind + ":" + r.name)).toContain("error:tooFar");
    receiptsOn = false;
  });

  it("an error toast shows the text, closes and goes away by itself", async () => {
    rejected = { status: "rejected", errors: [{ name: "tooFar", args: {} }] };
    const toast = () => document.querySelector('[data-rr="messages"] [data-rr="error:tooFar"]');
    const say = async () => {
      fireEvent.click(rr("open:Admin.AdminOrder:Order.Edit")!);
      await waitFor(() => expect(rr("submit:Admin.AdminOrder:Order.Edit")).not.toBeNull());
      fireEvent.click(rr("submit:Admin.AdminOrder:Order.Edit")!);
      await waitFor(() => expect(toast()).not.toBeNull());
    };
    open(`/ui/Admin/Ordering.AdminOrder?orderId=${o1}`);
    await waitFor(() => expect(rr("open:Admin.AdminOrder:Order.Edit")).not.toBeNull());
    await say();
    fireEvent.click(toast()!.querySelector('[data-rr="close"]')!);
    await waitFor(() => expect(toast()).toBeNull());
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await say();
      await act(async () => {
        vi.advanceTimersByTime(10_000);
      });
      await waitFor(() => expect(toast()).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });
});
