import { configure, getConfig } from "@testing-library/dom";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { onTestFinished, vi } from "vitest";
import { ToastProvider } from "../state/toasts";
import { TrackerProvider } from "../state/tracker";
import { now } from "./fakeServer";

export function button(name: string | RegExp) {
  return screen.getByRole("button", { name });
}

export async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

export async function renderDashboard(children: ReactNode) {
  vi.useFakeTimers({ now: Date.parse(now) });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  // Flush React updates without Testing Library’s zero-delay timeout on the stopped clock.
  const { asyncWrapper } = getConfig();
  configure({ asyncWrapper: async (work) => await act(async () => work()) });
  onTestFinished(() => configure({ asyncWrapper }));
  const user = userEvent.setup({ delay: null });
  await act(async () => {
    render(
      <ToastProvider>
        <TrackerProvider>{children}</TrackerProvider>
      </ToastProvider>,
    );
  });
  return user;
}
