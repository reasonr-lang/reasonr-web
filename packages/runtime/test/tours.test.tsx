// The tours' player (compiler plan 0059): a first visit's tour starts once,
// a step points at its place, a step that acts waits for the command, the
// help menu starts a tour again and shows the hints.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commandEvent, keepTours, mergeMarks, tourEvent, type Manifest } from "../../core/src";
import { anchorOf, startable, Tours } from "../src/tours";
import { withTenant } from "../src/App";

const manifest: Manifest = {
  version: 1, app: "Office", lang: "en", title: "Office", platforms: ["web"], screens: { "Booking.Rides": "h1", "Booking.RidePage": "h2" },
  features: ["tips"],
  tours: [
    { name: "FirstLook", title: "Your first look", app: "Office", first: true, steps: [
      { screen: "Booking.Rides", text: "The rides" },
      { screen: "Booking.Rides", node: 2, place: "Office.Rides:Ride.Book", text: "Book a ride", do: true, then: "Booked" },
    ] },
    { name: "Tips", app: "Office", feature: "tips", steps: [{ screen: "Booking.Rides", text: "Tips are new" }] },
    { name: "ByHand", app: "Office", steps: [{ screen: "Booking.Rides", text: "Only from the menu" }] },
  ],
};

describe("tours", () => {
  afterEach(() => {
    localStorage.clear();
    document.body.innerHTML = "";
  });

  it("starts the tours of a first visit and of a flag turned on, not those done", () => {
    const tours = manifest.tours!;
    expect(startable(tours, ["tips"], { done: [], skipped: [] }).map((t) => t.name)).toEqual(["FirstLook", "Tips"]);
    expect(startable(tours, [], { done: ["FirstLook"], skipped: [] }).map((t) => t.name)).toEqual([]);
  });

  it("finds a step's place, else its field's input", () => {
    document.body.innerHTML = `<div data-rr="place:Office.Rides:Ride.Book"></div><input data-rr="input:Office.Rides:Ride.Book.riderName">`;
    expect(anchorOf({ place: "Office.Rides:Ride.Book" })?.tagName).toBe("DIV");
    expect(anchorOf({ field: "riderName" })?.tagName).toBe("INPUT");
    expect(anchorOf({ place: "Office.Rides:Ride.Other" })).toBeNull();
  });

  it("plays a tour: next, a step that waits for the command, done once", () => {
    const place = document.createElement("div");
    place.setAttribute("data-rr", "place:Office.Rides:Ride.Book");
    document.body.appendChild(place);
    const { unmount } = render(<Tours manifest={manifest} user="ann" screen="Booking.Rides" navigate={() => {}} />);
    expect(screen.getByText("The rides")).toBeTruthy();
    fireEvent.click(screen.getByText("Next"));
    expect(screen.getByText("Book a ride")).toBeTruthy();
    expect((screen.getByText("Done") as HTMLButtonElement).disabled).toBe(true);
    expect(document.querySelector('[data-rr="tour:highlight"]')).not.toBeNull();
    act(() => { dispatchEvent(new CustomEvent(commandEvent, { detail: { app: "Office", screen: "Booking.Rides", node: 2 } })); });
    expect(screen.getByText("Booked")).toBeTruthy();
    fireEvent.click(screen.getByText("Done"));
    // The flag's tour comes next; skipped, nothing starts again.
    expect(screen.getByText("Tips are new")).toBeTruthy();
    fireEvent.click(screen.getByText("Skip"));
    expect(document.querySelector('[data-rr="tour:step"]')).toBeNull();
    unmount();
    render(<Tours manifest={manifest} user="ann" screen="Booking.Rides" navigate={() => {}} />);
    expect(document.querySelector('[data-rr="tour:step"]')).toBeNull();
    // The help menu starts any tour.
    fireEvent.click(document.querySelector('[data-rr="help"]')!);
    fireEvent.click(document.querySelector('[data-rr="help:tour:ByHand"]')!);
    expect(screen.getByText("Only from the menu")).toBeTruthy();
  });

  it("marks the nodes with hints in the help mode", () => {
    const node = document.createElement("div");
    node.setAttribute("data-rr-hint", "As the rider gave it");
    document.body.appendChild(node);
    render(<Tours manifest={{ ...manifest, tours: [] }} user="bob" screen="Booking.Rides" navigate={() => {}} />);
    fireEvent.click(document.querySelector('[data-rr="help"]')!);
    fireEvent.click(document.querySelector('[data-rr="help:hints"]')!);
    expect(document.querySelector('[data-rr="hint"]')?.getAttribute("title")).toBe("As the rider gave it");
  });

  it("moves a tour that acts to its training tenant, goes on there and comes back at its end", async () => {
    const train = vi.fn(async () => {});
    const { unmount } = render(<Tours manifest={manifest} user="ann" screen="Booking.Rides" navigate={() => {}} train={train} />);
    await act(async () => {});
    expect(train).toHaveBeenCalledWith(manifest.tours![0]);
    expect(document.querySelector('[data-rr="tour:step"]')).toBeNull(); // the app moves first
    unmount();
    // The app comes back in the training tenant: the tour plays there.
    const untrain = vi.fn();
    render(<Tours manifest={manifest} user="ann" screen="Booking.Rides" navigate={() => {}} training="FirstLook" untrain={untrain} />);
    expect(screen.getByText("The rides")).toBeTruthy();
    fireEvent.click(screen.getByText("Skip"));
    expect(untrain).toHaveBeenCalledOnce();
  });

  it("starts no tour by itself in a page a UI test drives, but when the driver plays the tours", () => {
    const g = globalThis as { __reasonr?: object };
    g.__reasonr = { inputs: {}, driven: true };
    const { unmount } = render(<Tours manifest={manifest} user="carl" screen="Booking.Rides" navigate={() => {}} />);
    expect(document.querySelector('[data-rr="tour:step"]')).toBeNull();
    unmount();
    g.__reasonr = { inputs: {}, driven: true, tours: true };
    render(<Tours manifest={manifest} user="carl" screen="Booking.Rides" navigate={() => {}} />);
    expect(screen.getByText("The rides")).toBeTruthy();
    delete g.__reasonr;
  });

  it("starts the tour the assistant offers", () => {
    render(<Tours manifest={{ ...manifest, tours: [manifest.tours![2]] }} user="bob" screen="Booking.Rides" navigate={() => {}} />);
    expect(document.querySelector('[data-rr="tour:step"]')).toBeNull();
    act(() => { dispatchEvent(new CustomEvent(tourEvent, { detail: { name: "ByHand" } })); });
    expect(screen.getByText("Only from the menu")).toBeTruthy();
  });

  it("keeps the progress in the model when the app has TourProgress: waits for it, records each tour and what the device took meanwhile", async () => {
    localStorage.setItem("reasonr.tours.Office.dan", JSON.stringify({ done: ["ByHand"], skipped: [] }));
    let answer: (v: { done: string[]; skipped: string[] }) => void = () => {};
    const save = vi.fn(async () => true);
    const stop = keepTours({ load: () => new Promise((r) => (answer = r)), save });
    render(<Tours manifest={manifest} user="dan" screen="Booking.Rides" navigate={() => {}} />);
    // Taken on another device: it does not start here.
    expect(document.querySelector('[data-rr="tour:step"]')).toBeNull();
    await act(async () => answer({ done: ["FirstLook"], skipped: [] }));
    expect(save).toHaveBeenCalledWith("ByHand", false);
    expect(screen.getByText("Tips are new")).toBeTruthy();
    fireEvent.click(screen.getByText("Skip"));
    expect(save).toHaveBeenCalledWith("Tips", true);
    stop();
  });

  it("merges the device's marks with the model's", () => {
    expect(mergeMarks({ done: ["A"], skipped: ["B", "C"] }, { done: ["C"], skipped: [] })).toEqual({
      marks: { done: ["C", "A"], skipped: ["B"] },
      missing: [{ tour: "A", skipped: false }, { tour: "B", skipped: true }],
    });
  });

  it("signs in to another data tenant with the same roles", () => {
    expect(withTenant("Test role=admin, actor=Staff:1", "test-9")).toBe("Test tenant=test-9, role=admin, actor=Staff:1");
    expect(withTenant("Test tenant=acme, role=admin", "test-9")).toBe("Test tenant=test-9, role=admin");
    expect(withTenant("Test tenant=acme role=admin", "test-9")).toBe("Test tenant=test-9, role=admin");
  });
});
