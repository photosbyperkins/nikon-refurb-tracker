import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { IconButton } from "./Button";

/**
 * A modal on the browser's own <dialog>: it traps focus, closes on Escape and gives focus back to
 * whatever opened it. Render it to open it, and stop rendering it when `onClose` runs.
 */
export function Dialog({
  title,
  detail,
  wide = false,
  onClose,
  children,
}: {
  title: string;
  detail?: ReactNode;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // Before paint, and closed before the element leaves the page, so focus can return.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={wide ? "dialog dialog-wide" : "dialog"}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Browsers close a dialog on a second Escape whatever onCancel says.
      onClose={() => {
        if (!ref.current?.open) onClose();
      }}
      // On press, not click: a text selection that ends outside must not close it.
      onPointerDown={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="dialog-frame">
        <header className="dialog-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {detail}
          </div>
          <IconButton label="Close" icon="close" onClick={onClose} />
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  );
}
