import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import type { Deal } from "../api/types";
import { formatMoney } from "../lib/format";
import { IconButton } from "./Button";

function sourceOf(deal: Deal): string {
  switch (deal.msrp_source) {
    case "new_catalog":
      return `From new SKU ${deal.new_sku}`;
    case "refurb_base":
      return "From Nikon’s base price";
    case "manual":
      return "Set by you";
    case "unknown":
      return "Not found yet";
  }
}

/** The price of the item when new, which you can correct in place. */
export function MsrpCell({
  deal,
  editing,
  onEdit,
  onCancel,
  onSave,
}: {
  deal: Deal;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (dollars: number) => Promise<void>;
}) {
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  // The form takes the focus with it when it goes. Hand it back, unless another row's form has it.
  useEffect(() => {
    const focusLost = document.activeElement === document.body;
    if (wasEditing.current && !editing && focusLost) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  if (editing) return <MsrpForm deal={deal} onCancel={onCancel} onSave={onSave} />;
  return (
    <>
      <span className="msrp">
        {formatMoney(deal.msrp_dollars)}
        <IconButton
          ref={editButton}
          label={`Edit the new price of ${deal.name}`}
          icon="edit"
          onClick={onEdit}
        />
      </span>
      <p className="faint small">{sourceOf(deal)}</p>
    </>
  );
}

function MsrpForm({
  deal,
  onCancel,
  onSave,
}: {
  deal: Deal;
  onCancel: () => void;
  onSave: (dollars: number) => Promise<void>;
}) {
  const [text, setText] = useState(deal.msrp_dollars?.toFixed(2) ?? "");
  const [invalid, setInvalid] = useState(false);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (saving) return;
    const dollars = Number(text);
    if (!Number.isFinite(dollars) || dollars <= 0) {
      setInvalid(true);
      input.current?.focus();
      return;
    }
    setSaving(true);
    await onSave(dollars);
    setSaving(false);
  };

  return (
    <form
      className="msrp-form"
      noValidate
      onSubmit={(event) => void submit(event)}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <input
        ref={input}
        className="input"
        type="number"
        inputMode="decimal"
        min="0.01"
        step="0.01"
        value={text}
        aria-label={`New price of ${deal.name}, in dollars`}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `msrp-error-${deal.sku}` : undefined}
        onChange={(event) => setText(event.target.value)}
      />
      <IconButton label="Save" icon="done" type="submit" busy={saving} />
      <IconButton label="Cancel" icon="close" onClick={onCancel} />
      {invalid && (
        <p id={`msrp-error-${deal.sku}`} className="field-error" role="alert">
          Enter a price above $0.
        </p>
      )}
    </form>
  );
}
