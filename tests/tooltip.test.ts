import { afterEach, describe, expect, it, vi } from "vitest";
import { attachTooltipHost } from "../src/core/index.js";

describe("attachTooltipHost", () => {
  let detach = () => {};

  afterEach(() => {
    detach();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  /** Rests the pointer on a button whose tooltip says `text`, and returns the tooltip. */
  function hover(text: string, rect: Partial<DOMRect> = {}): HTMLElement {
    vi.useFakeTimers();
    const button = document.createElement("button");
    button.dataset.tooltip = text;
    document.body.append(button);
    button.getBoundingClientRect = () => ({ left: 100, top: 0, bottom: 44, width: 46, height: 44, ...rect }) as DOMRect;
    detach = attachTooltipHost();
    const tip = document.querySelector<HTMLElement>(".fui-tooltip")!;
    tip.getBoundingClientRect = () => ({ width: 120, height: 30 }) as DOMRect;
    button.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(500);
    return tip;
  }

  it("shows one line as plain text", () => {
    const tip = hover("Minimize");
    expect(tip.dataset.visible).toBe("true");
    expect(tip.textContent).toBe("Minimize");
    expect(tip.children).toHaveLength(0);
  });

  it("sets the first of several lines apart from its details", () => {
    const tip = hover("Switch to Light Theme\nRight-Click to Follow Windows\nMore");
    expect(tip.querySelector(".fui-tooltip-title")?.textContent).toBe("Switch to Light Theme");
    expect(tip.querySelector(".fui-tooltip-details")?.textContent).toBe("Right-Click to Follow Windows\nMore");
  });

  it("never reads the text as markup", () => {
    const tip = hover("<b>Bold</b>\n<i>Italic</i>");
    expect(tip.querySelector("b, i")).toBeNull();
  });

  it("points its arrow at the middle of the element", () => {
    const tip = hover("Minimize");
    expect(tip.style.left).toBe("63px");
    expect(tip.style.getPropertyValue("--fui-tooltip-arrow-x")).toBe("60px");
    expect(tip.dataset.side).toBe("below");
  });

  it("keeps the arrow off the corners when the window's edge pushes the tooltip aside", () => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1000);
    const tip = hover("Close", { left: 992, width: 8 });
    expect(tip.style.left).toBe("872px");
    expect(tip.style.getPropertyValue("--fui-tooltip-arrow-x")).toBe("108px");
  });
});
