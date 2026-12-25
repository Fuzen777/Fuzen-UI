import { describe, expect, it } from "vitest";
import {
  computePopoverPosition,
  formatColorValue,
  hexToHsl,
  hexToHsv,
  hexToRgb,
  hslToHex,
  hsvToHex,
  parseColorInput,
  parseHexColor,
  rgbToHex,
} from "../src/core/index.js";

describe("parseHexColor", () => {
  it("accepts #rrggbb and rrggbb in any case with whitespace", () => {
    expect(parseHexColor(" #A1B2C3 ")).toBe("#a1b2c3");
    expect(parseHexColor("155DFC")).toBe("#155dfc");
  });

  it("rejects shorthand and invalid values", () => {
    expect(parseHexColor("#123")).toBeNull();
    expect(parseHexColor("#12345")).toBeNull();
    expect(parseHexColor("#zzzzzz")).toBeNull();
    expect(parseHexColor("red")).toBeNull();
  });
});

describe("parseColorInput", () => {
  it("detects hex, shorthand hex, rgb, rgba, hsl, hsla, hsv, and hsva", () => {
    expect(parseColorInput("#236E98")).toEqual({ hex: "#236e98", format: "hex" });
    expect(parseColorInput("155dfc")).toEqual({ hex: "#155dfc", format: "hex" });
    expect(parseColorInput("#f0a")).toEqual({ hex: "#ff00aa", format: "hex" });
    expect(parseColorInput("rgb(230, 0, 118)")).toEqual({ hex: "#e60076", format: "rgb" });
    expect(parseColorInput("rgba(230 0 118 / 0.5)")).toEqual({ hex: "#e60076", format: "rgb" });
    expect(parseColorInput("hsl(168 78% 42%)")).toEqual({
      hex: hslToHex({ h: 168, s: 78, l: 42 }),
      format: "hsl",
    });
    expect(parseColorInput("hsla(120, 100%, 50%, 0.8)")).toEqual({
      hex: "#00ff00",
      format: "hsl",
    });
    expect(parseColorInput("hsv(275 80% 90%)")).toEqual({
      hex: hsvToHex({ h: 275, s: 0.8, v: 0.9 }),
      format: "hsv",
    });
    expect(parseColorInput("hsva(0deg, 100%, 100%, 1)")).toEqual({
      hex: "#ff0000",
      format: "hsv",
    });
  });

  it("rejects out-of-range and unrecognized strings", () => {
    expect(parseColorInput("")).toBeNull();
    expect(parseColorInput("not a color")).toBeNull();
    expect(parseColorInput("rgb(256, 0, 0)")).toBeNull();
    expect(parseColorInput("rgb(-1, 0, 0)")).toBeNull();
    expect(parseColorInput("hsl(120, 101%, 50%)")).toBeNull();
    expect(parseColorInput("hsv(120, 50%, 120%)")).toBeNull();
    expect(parseColorInput("#236g98")).toBeNull();
  });
});

describe("color space conversions", () => {
  it.each([
    "#ff0000",
    "#00ff00",
    "#0000ff",
    "#000000",
    "#ffffff",
    "#808080",
    "#155dfc",
    "#236e98",
    "#e05522",
  ])("round-trips %s through HSV, RGB, and HSL", (hex) => {
    expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    expect(rgbToHex(hexToRgb(hex))).toBe(hex);
    expect(parseHexColor(hslToHex(hexToHsl(hex)))).not.toBeNull();
  });

  it("clamps channels and wraps hue cleanly", () => {
    expect(hsvToHex({ h: 0, s: 2, v: 2 })).toBe("#ff0000");
    expect(hsvToHex({ h: 120, s: -1, v: 0 })).toBe("#000000");
    expect(hsvToHex({ h: 360, s: 1, v: 1 })).toBe("#ff0000");
    expect(hsvToHex({ h: -60, s: 1, v: 1 })).toBe("#ff00ff");
    expect(rgbToHex({ r: 300, g: -10, b: 127.6 })).toBe("#ff0080");
    expect(hslToHex({ h: 360, s: 120, l: 50 })).toBe("#ff0000");
  });

  it("formats hex, rgb, and hsl strings for clipboard copy", () => {
    expect(formatColorValue("#236E98", "hex")).toBe("#236e98");
    expect(formatColorValue("#236e98", "rgb")).toBe("rgb(35, 110, 152)");
    expect(formatColorValue("#ff0000", "hsl")).toBe("hsl(0 100% 50%)");
  });
});

describe("computePopoverPosition", () => {
  const panel = { width: 264, height: 280 };
  const viewport = { width: 800, height: 600 };

  it("places below anchor when space permits", () => {
    const pos = computePopoverPosition(
      { left: 100, top: 80, right: 128, bottom: 108, width: 28, height: 28 },
      panel,
      viewport,
    );
    expect(pos).toEqual({ left: 100, top: 116, side: "below" });
  });

  it("flips above anchor when near the bottom edge", () => {
    const pos = computePopoverPosition(
      { left: 100, top: 500, right: 128, bottom: 528, width: 28, height: 28 },
      panel,
      viewport,
    );
    expect(pos).toEqual({ left: 100, top: 212, side: "above" });
  });

  it("clamps horizontally and vertically within viewport edges", () => {
    const posRight = computePopoverPosition(
      { left: 760, top: 40, right: 788, bottom: 68, width: 28, height: 28 },
      panel,
      viewport,
    );
    expect(posRight.left).toBe(528);

    const posLeft = computePopoverPosition(
      { left: -40, top: -20, right: 0, bottom: 8, width: 40, height: 28 },
      panel,
      viewport,
    );
    expect(posLeft.left).toBe(8);
    expect(posLeft.top).toBe(16);
  });
});
