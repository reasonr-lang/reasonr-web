// The tenant's brand (compiler plan 0053, U3): the manifest's theme
// becomes Ant Design's tokens, its dark colours in the dark theme.
import { render, screen } from "@testing-library/react";
import { theme as antTheme } from "antd";
import { describe, expect, it } from "vitest";
import { BrandContext, type Theme } from "@tycheg/reasonr-runtime";
import { UiProvider } from "../src/theme";

function Tokens() {
  const { token } = antTheme.useToken();
  return <span data-testid="tokens">{[token.colorPrimary, token.borderRadius, token.fontFamily.split(",")[0], token.colorBgLayout].join(" ")}</span>;
}

const lonestar: Theme = { name: "lonestar", tokens: { primary: "#b3261e", radius: "2", font: "Georgia", background: "#faf6f0" }, dark: { primary: "#d0473f" } };

describe("the brand", () => {
  it("maps the theme's tokens", () => {
    render(<BrandContext.Provider value={lonestar}><UiProvider><Tokens /></UiProvider></BrandContext.Provider>);
    expect(screen.getByTestId("tokens").textContent).toBe("#b3261e 2 Georgia #faf6f0");
  });

  it("is the catalog's own without one", () => {
    render(<UiProvider><Tokens /></UiProvider>);
    expect(screen.getByTestId("tokens").textContent).toMatch(/^#2f6fed 8 Inter /);
  });
});
