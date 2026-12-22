// The helpers of implementation tests: labels, a command's props, a screen
// that records navigation.
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useScreen } from "@reasonr/runtime";
import { renderOnScreen, testCommand, testItems, testRR, testScreen } from "../src/testing";

afterEach(cleanup);

function Go() {
  const env = useScreen();
  return <button onClick={() => env.navigate("Riders.RiderAccount", { tab: "profile" })}>{env.manifest.screens["Riders.RiderAccount"]}</button>;
}

describe("@reasonr/vite/testing", () => {
  it("labels say what they mark", () => {
    const rr = testRR("card");
    expect(rr.root).toEqual({ "data-rr": "card" });
    expect(rr.input("phone")["data-rr"]).toBe("input:phone");
    expect(rr.item({ id: 1 })["data-rr"]).toBe('item:{"id":1}');
  });

  it("a command submits ok and has no errors", async () => {
    const c = testCommand({ note: "hi" });
    expect(await c.submit()).toBe(true);
    expect(c.values).toEqual({ note: "hi" });
    expect(c.errors).toEqual([]);
    expect(testItems({ Name: "x" })[0]).toMatchObject({ label: "Name", field: "Name", node: "x" });
  });

  it("a screen knows the app's screens and records where it went", () => {
    const env = testScreen({ screens: { "Riders.RiderAccount": "Account" } });
    const { getByText } = renderOnScreen(<Go />, env);
    fireEvent.click(getByText("Account"));
    expect(env.navigated).toEqual([{ screen: "Riders.RiderAccount", params: { tab: "profile" } }]);
    expect(env.href("Riders.RiderAccount", { tab: "profile" })).toBe("/ui/Test/Riders.RiderAccount?tab=profile");
  });
});
