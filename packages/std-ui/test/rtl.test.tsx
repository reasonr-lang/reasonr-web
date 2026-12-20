// A language written right to left lays the catalog out so (compiler plan
// 0053, U2): Ant Design's direction and its own words follow the language.
import { render, screen } from "@testing-library/react";
import { Button, DatePicker } from "antd";
import { describe, expect, it } from "vitest";
import { LangContext } from "@tycheg/reasonr-runtime";
import { UiProvider } from "../src/theme";

function inLang(lang: string) {
  return render(
    <LangContext.Provider value={{ lang, setLang: () => {} }}>
      <UiProvider>
        <Button>ok</Button>
        <DatePicker />
      </UiProvider>
    </LangContext.Provider>,
  );
}

describe("the catalog's direction", () => {
  it("is right to left in Arabic, with its words", () => {
    inLang("ar");
    expect(screen.getByRole("button").className).toContain("ant-btn-rtl");
    expect(screen.getByPlaceholderText("اختيار التاريخ")).toBeTruthy();
  });

  it("is left to right in Spanish, with its words", () => {
    inLang("es");
    expect(screen.getByRole("button").className).not.toContain("rtl");
    expect(screen.getByPlaceholderText("Seleccionar fecha")).toBeTruthy();
  });
});
