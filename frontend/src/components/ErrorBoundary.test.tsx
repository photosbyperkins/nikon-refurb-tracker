import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ErrorBoundary } from "./ErrorBoundary";

it("renders a healthy page without a warning", () => {
  render(
    <ErrorBoundary>
      <h1>Deals</h1>
    </ErrorBoundary>,
  );
  expect(screen.getByRole("heading", { name: "Deals" })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps navigation available after a page crashes and offers a working reload", async () => {
  const user = userEvent.setup({ delay: null });
  const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});
  const failure = new Error("Unable to render prices");
  function BrokenPage(): never {
    throw failure;
  }
  render(
    <>
      <nav aria-label="Pages" />
      <ErrorBoundary>
        <BrokenPage />
      </ErrorBoundary>
    </>,
    {
      onCaughtError(error) {
        expect(error).toBe(failure);
      },
    },
  );
  expect(screen.getByRole("navigation", { name: "Pages" })).toBeTruthy();
  const alert = within(screen.getByRole("alert"));
  expect(alert.getByRole("heading", { name: "This page ran into a problem" })).toBeTruthy();
  expect(alert.getByText("The tracker keeps checking for deals in the background.")).toBeTruthy();
  expect(reload).not.toHaveBeenCalled();
  await user.click(alert.getByRole("button", { name: "Reload the dashboard" }));
  expect(reload).toHaveBeenCalledOnce();
});
