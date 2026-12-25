import { describe, expect, it } from "vitest";
import { isDarkRgb, parseCssColor } from "../src/core/titleBar.js";

describe("titleBar color helpers", () => {
  it("parses rgb, rgba, CSS4 space-separated rgb, and color(srgb ...)", () => {
    expect(parseCssColor("rgb(23, 23, 23)")).toEqual({ r: 23, g: 23, b: 23, a: 1 });
    expect(parseCssColor("rgba(17, 17, 17, 0.5)")).toEqual({ r: 17, g: 17, b: 17, a: 0.5 });
    expect(parseCssColor("rgb(255 255 255 / 4%)")).toEqual({ r: 255, g: 255, b: 255, a: 0.04 });
    expect(parseCssColor("color(srgb 0.1 0.2 0.3 / 1)")).toEqual({ r: 26, g: 51, b: 77, a: 1 });
    expect(parseCssColor("transparent")).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseCssColor("not-a-color")).toBeNull();
  });

  it("classifies dark and light RGB luminance accurately", () => {
    expect(isDarkRgb(0x11, 0x11, 0x11)).toBe(true);
    expect(isDarkRgb(0x17, 0x17, 0x17)).toBe(true);
    expect(isDarkRgb(0xf5, 0xf5, 0xf5)).toBe(false);
  });
});
