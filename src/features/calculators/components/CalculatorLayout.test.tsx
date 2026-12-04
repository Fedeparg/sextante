import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import es from "../../../../messages/es.json";

import CalculatorLayout from "./CalculatorLayout";

/** jsdom has no layout: each `<aside>` reports the height a phone would give it. */
let summaryHeight = 0;
let resizeCallbacks: (() => void)[] = [];

beforeEach(() => {
  summaryHeight = 90;
  resizeCallbacks = [];
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.tagName === "ASIDE" ? summaryHeight : 0;
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: () => void) {
        resizeCallbacks.push(() => this.callback());
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.style.scrollPaddingTop = "";
});

const scrollPadding = () => Number.parseFloat(document.documentElement.style.scrollPaddingTop) || 0;

function renderLayout() {
  return renderWithIntl(
    <CalculatorLayout
      layout="grid"
      inputs={<input aria-label="Field" />}
      results={<p>Full result</p>}
      summary="Verdict"
    />,
  );
}

describe("CalculatorLayout summary and keyboard focus (WCAG 2.4.11)", () => {
  it("reserves the pinned summary's height so a focused field never scrolls under it", () => {
    renderLayout();

    expect(screen.getByRole("complementary", { name: es.calculator.summary.label })).toBeInTheDocument();
    expect(scrollPadding()).toBeGreaterThanOrEqual(90);
  });

  it("follows the summary's height when it changes (longer verdict, larger text, hidden from md up)", () => {
    renderLayout();

    summaryHeight = 140;
    for (const notify of resizeCallbacks) notify();
    expect(scrollPadding()).toBeGreaterThanOrEqual(140);

    summaryHeight = 0;
    for (const notify of resizeCallbacks) notify();
    expect(scrollPadding()).toBe(0);
  });

  it("releases the padding when the summary unmounts", () => {
    const { unmount } = renderLayout();
    unmount();

    expect(scrollPadding()).toBe(0);
  });
});
