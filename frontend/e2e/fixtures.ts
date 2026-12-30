import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { test as base, expect, type Locator, type Page } from "@playwright/test";

const FIRST_PORT = 8480;

/** Waits for the server to answer, or fails with what it printed. */
async function ready(url: string, output: () => string): Promise<void> {
  for (let attempt = 0; attempt < 150; attempt++) {
    const answered = await fetch(`${url}/api/status`).then(
      (response) => response.ok,
      () => false,
    );
    if (answered) return;
    await wait(100);
  }
  throw new Error(`The test server didn't start:\n${output()}`);
}

/**
 * Each worker gets its own offline server, so tests run side by side. Every test starts from the
 * same data, and fails if the page logs an error.
 */
export const test = base.extend<{ cleanSlate: void }, { server: string }>({
  server: [
    // Playwright reads a fixture's needs from this pattern, even when there are none.
    // eslint-disable-next-line no-empty-pattern
    async ({}, provide, worker) => {
      const port = FIRST_PORT + worker.parallelIndex;
      const url = `http://127.0.0.1:${port}`;
      const child = spawn(
        process.env.PYTHON ?? "python",
        ["e2e/serve.py", "--port", String(port)],
        { stdio: ["ignore", "ignore", "pipe"] },
      );
      let printed = "";
      child.stderr.on("data", (chunk: Buffer) => (printed += chunk.toString()));
      await ready(url, () => printed);
      await provide(url);
      const gone = once(child, "exit");
      child.kill();
      await gone;
    },
    { scope: "worker" },
  ],
  baseURL: async ({ server }, provide) => provide(server),
  cleanSlate: [
    async ({ request, page }, provide) => {
      await request.post("/__test__/reset");
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("console", (message) => {
        // A refused request logs this too, and some tests refuse one on purpose.
        if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) {
          problems.push(message.text());
        }
      });
      await provide();
      expect(problems, "errors in the page's console").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export const Z8 = "Nikon Z 8 Mirrorless Body (Refurbished)";
export const Z6II = "Nikon Z 6II + NIKKOR Z 24-70mm f/4 S Kit (Refurbished)";

export function row(page: Page, name: string): Locator {
  return page.getByRole("row").filter({ has: page.getByRole("link", { name, exact: true }) });
}

/** The names in the results, top to bottom. */
export function names(page: Page): Locator {
  return page.locator("tbody .product-name");
}
