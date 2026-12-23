// The primitives of the pilot plans: machine states, countdowns, numbers,
// charts, timelines and files.
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScreenContext, type ScreenEnv } from "@reasonr/runtime";
import { primitives } from "@reasonr/std-ui";
import { fileOf, left, size, stateTone } from "../src/more";

const rr = (name: string) => ({ root: { "data-rr": name }, item: () => ({}), more: {} });

function env(api: Record<string, unknown> = {}): ScreenEnv {
  return {
    api,
    view: { types: { TripStatus: { values: ["booked", "riding", "done"], labels: { riding: "On the way" } } } },
    registry: primitives, manifest: {}, params: {}, states: {},
  } as unknown as ScreenEnv;
}

function show(node: React.ReactNode, e = env()) {
  return render(<ScreenContext.Provider value={e}>{node}</ScreenContext.Provider>);
}

afterEach(() => vi.useRealTimers());

describe("machine states", () => {
  it("a state's tone follows its place", () => {
    expect([0, 1, 2].map((i) => stateTone(i, 3))).toEqual(["default", "processing", "success"]);
  });

  it("a badge and a stepper show the state's caption and place", () => {
    const { StateBadge, Stepper } = primitives;
    const { container } = show(<>
      <StateBadge value="riding" type="TripStatus" rr={rr("badge")} />
      <Stepper value="riding" type="TripStatus" rr={rr("steps")} />
    </>);
    expect(container.querySelector('[data-rr="badge"]')!.textContent).toBe("On the way");
    const steps = container.querySelector('[data-rr="steps"]')!;
    expect(steps.textContent).toContain("booked");
    expect(steps.textContent).toContain("On the way");
    expect(steps.querySelector(".ant-steps-item-process")!.textContent).toContain("On the way");
  });
});

describe("stream text", () => {
  it("shows the text as it streams, then the field", () => {
    const { StreamText } = primitives;
    let send: (t: string) => void = () => {};
    const stop = vi.fn();
    const source = vi.fn((on: (t: string) => void) => {
      send = on;
      return stop;
    });
    const { container, rerender } = show(<StreamText value={null} source={source} rr={rr("answer")} />);
    expect(container.querySelector('[data-rr="answer"]')).toBeNull();
    act(() => send("Hel"));
    act(() => send("lo"));
    expect(container.querySelector('[data-rr="answer"]')!.textContent).toBe("Hello");
    expect(container.querySelector('[data-rr="answer"]')!.getAttribute("aria-busy")).toBe("true");
    rerender(<ScreenContext.Provider value={env()}><StreamText value="Hello, Ann" source={source} rr={rr("answer")} /></ScreenContext.Provider>);
    expect(container.querySelector('[data-rr="answer"]')!.textContent).toBe("Hello, Ann");
    expect(stop).toHaveBeenCalledTimes(1);
    expect(source).toHaveBeenCalledTimes(1);
  });

  it("does not subscribe when the field is there", () => {
    const { StreamText } = primitives;
    const source = vi.fn(() => () => {});
    const { container } = show(<StreamText value="Done" source={source} rr={rr("answer")} />);
    expect(container.textContent).toBe("Done");
    expect(source).not.toHaveBeenCalled();
  });
});

describe("countdown", () => {
  it("formats the time left", () => {
    expect([left(7_000), left(299_000), left(3_909_000), left(-5)]).toEqual(["0:07", "4:59", "1:05:09", "0:00"]);
  });

  it("ticks and turns overdue", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    const { Countdown } = primitives;
    const { container } = show(<Countdown value="2026-11-30T10:00:02Z" rr={rr("left")} />);
    const el = () => container.querySelector('[data-rr="left"]')!.textContent;
    expect(el()).toBe("0:02");
    act(() => vi.advanceTimersByTime(3000));
    expect(el()).toBe("Overdue");
  });
});

describe("numbers and charts", () => {
  it("a tile shows its caption and value; a chart sizes bars by the largest", () => {
    const { KpiTile, Chart } = primitives;
    const rows = [{ city: "Austin", rides: 10 }, { city: "Dallas", rides: 5 }];
    const { container } = show(<>
      <KpiTile value={1234} type="int" caption="Rides" rr={rr("kpi")} />
      <Chart data={rows} label={(r: any) => r.city} amount={(r: any) => r.rides} rr={rr("chart")} />
    </>);
    expect(container.querySelector('[data-rr="kpi"]')!.textContent).toContain("Rides");
    expect(container.querySelector('[data-rr="kpi"]')!.textContent).toContain("1,234");
    const bars = container.querySelectorAll('[data-rr="chart"] [role="meter"]');
    expect([...bars].map((b) => (b as HTMLElement).style.width)).toEqual(["100%", "50%"]);
  });

  it("a timeline renders its children per row", () => {
    const { Timeline } = primitives;
    const children = [{ key: "name", label: "Name", render: (row: any) => <b>{row.name}</b> }];
    const { container } = show(<Timeline data={{ items: [{ name: "booked" }, { name: "started" }] }} children={children} rr={rr("tl")} />);
    expect([...container.querySelectorAll('[data-rr="tl"] b')].map((b) => b.textContent)).toEqual(["booked", "started"]);
  });
});

describe("tables", () => {
  it("a page's totals show in the enumeration's order with captions", () => {
    const { Table } = primitives;
    const page = { items: [], next: null, totals: { done: 2, booked: 5, riding: 1 } };
    const { container } = show(<Table data={page} columns={[]} rr={rr("tbl")} />);
    const tags = [...container.querySelectorAll('[data-rr="totals"] .ant-tag')].map((x) => x.textContent);
    expect(tags).toEqual(["booked 5", "On the way 1", "done 2"]);
  });

  it("totals are tabs that filter by their value when the query has that filter", () => {
    const { Table } = primitives;
    const page = { items: [], next: null, totals: { done: 2, booked: 5 } };
    let value: unknown = "booked";
    const set = vi.fn((_: string, v: unknown) => { value = v; return true; });
    const filter = { has: (t: string) => t === "TripStatus", get: () => value, set };
    const { container, rerender } = show(<Table data={page} columns={[]} filter={filter} rr={rr("tbl")} />);
    const tab = (k: string) => container.querySelector(`[data-rr-total="${k}"]`)!;
    expect(tab("booked").className).toContain("checked");
    fireEvent.click(tab("done"));
    expect(set).toHaveBeenLastCalledWith("TripStatus", "done");
    rerender(<ScreenContext.Provider value={env()}><Table data={page} columns={[]} filter={filter} rr={rr("tbl")} /></ScreenContext.Provider>);
    fireEvent.click(tab("done"));
    expect(set).toHaveBeenLastCalledWith("TripStatus", undefined);
  });

  it("an empty optional text filter is none", () => {
    const { TextInput } = primitives;
    const onChange = vi.fn();
    const { container } = show(<TextInput value="x" type="string?" onChange={onChange} rr={rr("f")} />);
    fireEvent.change(container.querySelector("input")!, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });
});

describe("files", () => {
  it("sizes", () => {
    expect([size(512), size(1536), size(2.5 * 1024 * 1024)]).toEqual(["512 B", "1.5 KB", "2.5 MB"]);
  });

  it("an input uploads the file and passes its token", async () => {
    const upload = vi.fn().mockResolvedValue({ file: "tok", id: "f1", name: "receipt.pdf", media: "application/pdf", size: 3 });
    const onChange = vi.fn();
    const { FileInput } = primitives;
    const { container } = show(<FileInput onChange={onChange} uploadFor="Expenses.Claim.Submit.receipt" rr={rr("in")} />, env({ upload }));
    const input = container.querySelector('[data-rr="in"] input[type="file"]')!;
    const file = new File(["abc"], "receipt.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("tok"));
    expect(upload).toHaveBeenCalledWith(file, "receipt.pdf", "Expenses.Claim.Submit.receipt");
    expect(container.querySelector('[data-rr="in"]')!.textContent).toContain("receipt.pdf");
    // The native input stays out of sight: the theme's styles show [hidden] inputs.
    expect((input as HTMLElement).style.display).toBe("none");
  });

  it("a file dropped on the input is uploaded (compiler plan 0053, U5)", async () => {
    const upload = vi.fn().mockResolvedValue({ file: "tok2", id: "f2", name: "photo.jpg", media: "image/jpeg", size: 3 });
    const onChange = vi.fn();
    const { FileInput } = primitives;
    const { container } = show(<FileInput onChange={onChange} rr={rr("drop")} />, env({ upload }));
    const zone = container.querySelector('[data-rr="drop"]')!;
    const file = new File(["abc"], "photo.jpg", { type: "image/jpeg" });
    fireEvent.dragOver(zone, { dataTransfer: { types: ["Files"], files: [file] } });
    expect((zone as HTMLElement).style.outline).toContain("dashed");
    fireEvent.drop(zone, { dataTransfer: { types: ["Files"], files: [file] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("tok2"));
    expect(upload).toHaveBeenCalledWith(file, "photo.jpg", undefined);
  });

  it("several files: a new upload adds its token, a removed file leaves", async () => {
    const upload = vi.fn().mockResolvedValue({ file: "f2|application/pdf|3|b.pdf", id: "f2", name: "b.pdf", media: "application/pdf", size: 3 });
    const onChange = vi.fn();
    const { FilesInput } = primitives;
    const shown = { id: "f1", name: "a.pdf", media: "application/pdf", size: 5 };
    const { container } = show(<FilesInput value={[shown]} onChange={onChange} rr={rr("files")} />, env({ upload }));
    expect(container.querySelector('[data-rr="files"]')!.textContent).toContain("a.pdf");
    const input = container.querySelector('[data-rr="files"] input[type="file"]')!;
    const file = new File(["abc"], "b.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(["f1|application/pdf|5|a.pdf", "f2|application/pdf|3|b.pdf"]));
    fireEvent.click(container.querySelector('[data-rr-file="0"] button[aria-label="remove"]')!);
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("a file token reads as the file", () => {
    expect(fileOf("f1|image/png|12|a|b.png")).toEqual({ id: "f1", media: "image/png", size: 12, name: "a|b.png" });
    expect(fileOf("nonsense")).toBeNull();
  });

  it("a link shows the name and size", () => {
    const { FileLink } = primitives;
    const { container } = show(<FileLink value={{ id: "f1", name: "a.pdf", media: "application/pdf", size: 2048 }} rr={rr("link")} />);
    expect(container.querySelector('[data-rr="link"]')!.textContent).toBe("a.pdf2.0 KB");
  });

  it("a file the engine has no content for says so, in a link and in a gallery", async () => {
    const download = vi.fn().mockRejectedValue(new Error("HTTP 404"));
    const { FileLink, Gallery } = primitives;
    const { container } = show(<>
      <FileLink value={{ id: "f1", name: "a.pdf", media: "application/pdf", size: 2048 }} rr={rr("link")} />
      <Gallery value={[{ id: "f2", name: "b.png", media: "image/png", size: 10 }]} rr={rr("gallery")} />
    </>, env({ download }));
    fireEvent.click(container.querySelector('[data-rr="link"] button')!);
    await waitFor(() => expect(container.querySelector('[data-rr="link"]')!.textContent).toBe("a.pdfthe file is unavailable"));
    // The gallery's image could not load: it is a link with the name instead.
    await waitFor(() => expect(container.querySelector('[data-rr="gallery"] button')?.textContent).toBe("b.png"));
  });

  it("a suggest input offers the rows of its query and keeps typed text", async () => {
    const suggest = vi.fn().mockResolvedValue([{ label: "6th St, Austin" }, { label: "6th Ave, Austin" }]);
    const onChange = vi.fn();
    const { SuggestInput } = primitives;
    const { container } = show(<SuggestInput value="" onChange={onChange} suggest={suggest}
      label={(r: any) => r.label} keyOf={(r: any) => r.label} rr={rr("sug")} />);
    const input = container.querySelector('[data-rr="sug"] input, input[data-rr="sug"]') as HTMLInputElement;
    fireEvent.change(input, { target: { value: "6th" } });
    await waitFor(() => expect(suggest).toHaveBeenCalledWith("6th"));
    expect(onChange).toHaveBeenCalledWith("6th");
    await waitFor(() => expect(document.body.textContent).toContain("6th Ave, Austin"));
  });

  it("a phone input keeps digits and phone signs", () => {
    const onChange = vi.fn();
    const { PhoneInput } = primitives;
    const { container } = show(<PhoneInput value="" onChange={onChange} rr={rr("tel")} />);
    fireEvent.change(container.querySelector('[data-rr="tel"]')!, { target: { value: "+1 (512) 555-01x9" } });
    expect(onChange).toHaveBeenCalledWith("+1 (512) 555-019");
  });
});
