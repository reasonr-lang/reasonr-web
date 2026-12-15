// The address of a screen: a string parameter that would read back as
// another value (a numeric id from an external system) goes quoted, so the
// screen opens again on a reload with the same string.
import { afterEach, describe, expect, it } from "vitest";
import { parseRoute, routeURL } from "../src/App";

afterEach(() => history.replaceState(null, "", "/"));

describe("route", () => {
  it("a string id that reads as a number is quoted and reads back as the string", () => {
    const url = routeURL({ app: "Orbit", screen: "Crm.DealPage", params: { dealId: "2019" } });
    expect(url).toBe("/ui/Orbit/Crm.DealPage?dealId=%222019%22");
    history.replaceState(null, "", url);
    expect(parseRoute().params).toEqual({ dealId: "2019" });
  });

  it("other strings stay bare; numbers and booleans stay JSON", () => {
    const url = routeURL({ app: "Orbit", screen: "S", params: { dealId: "D-2019", count: 3, open: true } });
    expect(url).toBe("/ui/Orbit/S?dealId=D-2019&count=3&open=true");
    history.replaceState(null, "", url);
    expect(parseRoute().params).toEqual({ dealId: "D-2019", count: 3, open: true });
  });
});
