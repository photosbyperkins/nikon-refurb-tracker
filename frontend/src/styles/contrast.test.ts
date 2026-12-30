import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

const tokens = readFileSync(import.meta.dirname + "/tokens.css", "utf8");

type RGB = [number, number, number];

function luminance([r, g, b]: RGB) {
  const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function ratio(a: RGB, b: RGB) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function tint([r, g, b]: RGB, [pr, pg, pb]: RGB, share = 0.14): RGB {
  const rest = 1 - share;
  return [share * r + rest * pr, share * g + rest * pg, share * b + rest * pb];
}

const surfaces = ["page", "panel", "raised"];
const accents = ["good", "low", "alarm", "note", "brand-ink", "ink-soft"];

describe.each(["dark", "light"])("%s theme", (theme) => {
  beforeEach(() => {
    const style = document.createElement("style");
    style.textContent = tokens;
    document.head.append(style);
    document.documentElement.dataset.theme = theme;
    expect(getComputedStyle(document.documentElement).getPropertyValue("color-scheme")).toBe(theme);
    return () => style.remove();
  });
  function color(name: string): RGB {
    const root = getComputedStyle(document.documentElement);
    const hex = root.getPropertyValue("--" + name).trim();
    expect(hex, `--${name}`).toMatch(/^#[a-f0-9]{6}$/i);
    const channel = (offset: number) => parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return [channel(1), channel(3), channel(5)];
  }
  function check(words: string[], backgrounds: string[], min: number) {
    for (const word of words) {
      for (const background of backgrounds) {
        expect(
          ratio(color(word), color(background)),
          `--${word} on --${background}`,
        ).toBeGreaterThanOrEqual(min);
      }
    }
  }
  it("keeps text legible on all four surfaces", () =>
    check(["ink", ...accents], [...surfaces, "pressed"], 4.5));
  it("keeps faint text legible", () => check(["ink-faint"], surfaces, 4.5));
  it("keeps controls distinct", () => check(["control"], surfaces, 3));
  it("keeps the primary action legible", () => check(["on-brand"], ["brand"], 4.5));
  it("keeps tag text legible on its own 14% tint over the panel", () => {
    for (const name of accents) {
      const ink = color(name);
      expect(ratio(ink, tint(ink, color("panel"))), `--${name} tag`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("keeps the numbers on the restock grid legible at its strongest tint", () => {
    const strongest = tint(color("chart-stock"), color("raised"), 0.55);
    expect(ratio(color("ink"), strongest)).toBeGreaterThanOrEqual(4.5);
  });
  it("keeps both chart series visible", () => check(["chart-price", "chart-stock"], ["panel"], 3));
});
