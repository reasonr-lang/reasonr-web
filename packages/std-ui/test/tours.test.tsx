// TourProgress (compiler plan 0059, R4): beside the menu it keeps the
// tours' progress in the model — its query's fields read, its command
// called with the tour — and shows nothing.
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { tourKeeper } from "@reasonr/runtime";
import { primitives } from "@reasonr/std-ui";

const P = primitives.TourProgress as (p: Record<string, unknown>) => React.ReactElement;

describe("TourProgress", () => {
  it("is the tours' keeper while it stands", async () => {
    const finish = vi.fn(async () => true);
    const { container, unmount } = render(
      <P progress={async () => ({ took: ["FirstShift"], passed: ["WhatsNew"] })}
        done={(v: { took: string[] }) => v.took} skipped={(v: { passed: string[] }) => v.passed} finish={finish} rr={{ root: {} }} />,
    );
    expect(container.innerHTML).toBe("");
    const k = tourKeeper()!;
    expect(await k.load()).toEqual({ done: ["FirstShift"], skipped: ["WhatsNew"] });
    await k.save("Tips", true);
    expect(finish).toHaveBeenCalledWith("Tips", true);
    unmount();
    expect(tourKeeper()).toBeNull();
  });
});
