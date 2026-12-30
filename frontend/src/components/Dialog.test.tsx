import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it } from "vitest";
import { Dialog } from "./Dialog";

function Example() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Inspect</button>
      {open && (
        <Dialog title="Price history" detail="Nikon Z 8" onClose={() => setOpen(false)}>
          <p>Three days of prices</p>
        </Dialog>
      )}
    </>
  );
}

async function openDialog() {
  const user = userEvent.setup({ delay: null });
  render(<Example />);
  await user.click(screen.getByRole("button", { name: "Inspect" }));
  const dialog = screen.getByRole<HTMLDialogElement>("dialog", { name: "Price history" });
  expect(dialog.open).toBe(true);
  return { user, dialog };
}

it("opens a named dialog with its detail and contents and closes with the Close button", async () => {
  const { user, dialog } = await openDialog();
  expect(within(dialog).getByText("Nikon Z 8")).toBeTruthy();
  expect(within(dialog).getByText("Three days of prices")).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("handles the browser's cancel event for Escape", async () => {
  const { dialog } = await openDialog();
  // happy-dom does not synthesize a native dialog cancel event from a key press.
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("ignores a selection ending on the backdrop and closes on a press starting there", async () => {
  const { dialog, user } = await openDialog();
  const content = within(dialog).getByText("Three days of prices");
  await user.pointer([
    { target: content, keys: "[MouseLeft>]" },
    { target: dialog, keys: "[/MouseLeft]" },
  ]);
  expect(dialog.open).toBe(true);
  await user.pointer({ target: dialog, keys: "[MouseLeft>]" });
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("dismisses the content when the browser closes the dialog directly", async () => {
  const { dialog } = await openDialog();
  act(() => dialog.close());
  expect(screen.queryByRole("dialog")).toBeNull();
});
