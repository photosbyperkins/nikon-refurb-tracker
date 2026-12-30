import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

async function loadTheme() {
  vi.resetModules();
  const query = window.matchMedia("(prefers-color-scheme: light)");
  const matches = vi.spyOn(query, "matches", "get").mockReturnValue(false);
  const media = vi.spyOn(window, "matchMedia").mockReturnValue(query);
  document.documentElement.dataset.theme = "dark";
  const { chooseTheme, useTheme, THEME_KEY } = await import("./theme");
  expect(media).toHaveBeenCalledWith("(prefers-color-scheme: light)");
  const { result } = renderHook(useTheme);
  function device(light: boolean) {
    matches.mockReturnValue(light);
    act(() => {
      query.dispatchEvent(new Event("change"));
    });
  }
  function choose(theme: "light" | "dark") {
    act(() => chooseTheme(theme));
  }
  function expectTheme(theme: string) {
    expect(document.documentElement.dataset.theme).toBe(theme);
    expect(result.current).toBe(theme);
  }
  return { device, choose, expectTheme, key: THEME_KEY };
}

it("follows changes until an explicit theme is saved", async () => {
  const { device, choose, expectTheme, key } = await loadTheme();
  device(true);
  expectTheme("light");
  device(false);
  expectTheme("dark");
  choose("light");
  expectTheme("light");
  expect(localStorage.getItem(key)).toBe("light");
  device(true);
  device(false);
  expectTheme("light");
});

it("clears the override when choosing the device theme and follows future changes", async () => {
  const { device, choose, expectTheme, key } = await loadTheme();
  choose("light");
  expectTheme("light");
  choose("dark");
  expectTheme("dark");
  expect(localStorage.getItem(key)).toBeNull();
  device(true);
  expectTheme("light");
});

it("supports device changes and manual selection when storage is blocked", async () => {
  const { device, choose, expectTheme } = await loadTheme();
  const blocked = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("Blocked", "SecurityError");
  });
  try {
    device(true);
    expectTheme("light");
    choose("dark");
    expectTheme("dark");
    expect(blocked).toHaveBeenCalled();
  } finally {
    blocked.mockRestore();
  }
});

it("keeps a choice through device changes when storage is blocked", async () => {
  const { device, choose, expectTheme } = await loadTheme();
  const blocked = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("Blocked", "SecurityError");
  });
  try {
    choose("light");
    device(true);
    device(false);
    expectTheme("light");
  } finally {
    blocked.mockRestore();
  }
});
