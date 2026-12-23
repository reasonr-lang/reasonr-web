import type { ReactElement, ReactNode } from "react";
import type { RenderResult } from "@testing-library/react";
import type { Mock } from "vitest";
import type { Api, Item, Msg, RR, ScreenEnv, TypeView, Value } from "@reasonr/runtime";

/** Labels for UI tests whose values say what they mark: submit, input:<field>, item:<key>. */
export function testRR(root?: string): RR;

/** The props every command primitive takes (binds(command)). */
export interface TestCommand {
  submit: Mock<() => Promise<boolean>>;
  busy: boolean;
  errors: string[];
  errorNames: string[];
  values: Record<string, unknown>;
  setValue: Mock<(field: string, value: unknown) => void>;
  children: Item[];
  onDone: Mock<() => void>;
  rr: RR;
}

/**
 * The props of a command primitive (binds(command)): submit answers ok
 * (a mock), no errors, the form's values; setValue and onDone are mocks.
 */
export function testCommand(values?: Record<string, unknown>): TestCommand;

/** Elements of children or a part: a caption and a node each. */
export function testItems(entries: Record<string, ReactNode>): Item[];

/** A screen environment that records navigation, reloads and messages. */
export interface TestScreen extends ScreenEnv {
  navigated: Array<{ screen: string; params: Record<string, Value> } | { back: true }>;
  reloads: number;
  said: Msg[];
}

/**
 * A screen environment: app Test, its screens (name → title), the captions
 * of enumeration values by type; navigation and reloads are recorded.
 */
export function testScreen(opts?: { screens?: Record<string, string>; types?: Record<string, TypeView>; me?: string; api?: Api }): TestScreen;

/** Renders an element on a test screen (testScreen); the result has env. */
export function renderOnScreen(ui: ReactElement, env?: TestScreen): RenderResult & { env: TestScreen };

/**
 * expectReachable checks that a UI test reaches every place a primitive
 * renders (compiler plan 0067): each labelled element is shown or held by
 * a shown control (rr.holds), and no submit is disabled while idle.
 */
export function expectReachable(container: Element): void;
