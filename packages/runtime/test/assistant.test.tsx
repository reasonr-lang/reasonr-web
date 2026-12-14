// The assistant's chat on the web: an answer with its instruction's link,
// a proposed command run once the user confirms it.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Api } from "@tycheg/reasonr-core";
import { AssistantChat } from "../src/assistant";

describe("the assistant's chat", () => {
  it("answers with a link, proposes a command and runs it once confirmed", async () => {
    const assistant = vi.fn()
      .mockResolvedValueOnce({ reply: "I will assign car 101.", links: [{ title: "Assigning a car", url: "https://docs/assign.en.md" }],
        proposal: { id: "p1", tool: "Dispatch.Job.Assign", title: "Assign a unit", args: {} } })
      .mockResolvedValueOnce({ reply: "Done: Assign a unit." });
    const api = { assistant } as unknown as Api;
    const { container } = render(<AssistantChat api={api} />);
    fireEvent.click(container.querySelector('[data-rr="assistant:open"]')!);
    fireEvent.change(container.querySelector('[data-rr="assistant:input"]')!, { target: { value: "assign car 101 to the ride" } });
    await act(async () => fireEvent.click(container.querySelector('[data-rr="assistant:send"]')!));
    await waitFor(() => expect(screen.getByText("I will assign car 101.")).toBeTruthy());
    expect(assistant).toHaveBeenCalledWith({ messages: [{ role: "user", text: "assign car 101 to the ride" }] });
    expect(container.querySelector('[data-rr="assistant:link"]')!.getAttribute("href")).toBe("https://docs/assign.en.md");
    await act(async () => fireEvent.click(container.querySelector('[data-rr="assistant:confirm"]')!));
    await waitFor(() => expect(screen.getByText("Done: Assign a unit.")).toBeTruthy());
    expect(assistant).toHaveBeenLastCalledWith({ confirm: "p1" });
    expect(container.querySelector('[data-rr="assistant:confirm"]')).toBeNull();
  });
});
