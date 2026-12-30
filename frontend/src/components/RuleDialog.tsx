import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { api, messageOf } from "../api/client";
import constants from "../api/generated/constants.json";
import type { WatchRuleItem } from "../api/types";
import { plural } from "../lib/format";
import { useToasts } from "../state/toasts";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { SelectBox, TextField } from "./fields";

const numberOrNull = (text: string) => (text.trim() === "" ? null : Number(text));

/** Adds a rule that watches every item that fits, or changes the one passed in. */
export function RuleDialog({
  rule,
  onSaved,
  onClose,
}: {
  rule?: WatchRuleItem;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { notify, notifyError } = useToasts();
  const [name, setName] = useState(rule?.name ?? "");
  const [search, setSearch] = useState(rule?.search ?? "");
  const [category, setCategory] = useState(rule?.category ?? "ALL");
  const [mount, setMount] = useState(rule?.mount ?? "ALL");
  const [maxPrice, setMaxPrice] = useState(rule?.max_price_dollars?.toString() ?? "");
  const [minOff, setMinOff] = useState(rule?.min_discount_pct_msrp?.toString() ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // If this dialog is closed while it saves, it must not close the next one.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (saving) return;
    const max = numberOrNull(maxPrice);
    const min = numberOrNull(minOff);
    const hasCondition =
      search.trim() !== "" || category !== "ALL" || mount !== "ALL" || max !== null || min !== null;
    if (!hasCondition) {
      setError("Set at least one condition.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const input = {
        name: name.trim(),
        search: search.trim(),
        category,
        mount,
        max_price_dollars: max,
        min_discount_pct_msrp: min,
        enabled: rule?.enabled ?? true,
      };
      const saved = await (rule?.id ? api.changeRule(rule.id, input) : api.addRule(input));
      notify(`Saved the rule. ${plural(saved.matching_now, "item")} in stock fit it now.`);
      onSaved();
      if (open.current) onClose();
    } catch (reason) {
      if (!open.current) notifyError(reason);
      setError(messageOf(reason));
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={rule ? "Edit the rule" : "Watch by rule"}
      detail={
        <p className="soft small">Alerts you to anything in stock that meets every condition</p>
      }
      onClose={onClose}
    >
      <form className="form" onSubmit={(event) => void submit(event)}>
        <TextField
          label="Words in the name"
          placeholder="24-70 2.8"
          hint="Every word must be there, in any order. An SKU works too."
          maxLength={80}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="form-pair">
          <SelectBox
            label="Category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="ALL">Any category</option>
            {constants.categories.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </SelectBox>
          <SelectBox label="Mount" value={mount} onChange={(event) => setMount(event.target.value)}>
            <option value="ALL">Any mount</option>
            {constants.mounts.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </SelectBox>
          <TextField
            label="At or under ($)"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="any"
            placeholder="Any price"
            value={maxPrice}
            onChange={(event) => setMaxPrice(event.target.value)}
          />
          <TextField
            label="At least this much off new (%)"
            type="number"
            inputMode="decimal"
            min="1"
            max="99"
            step="any"
            placeholder="Any discount"
            value={minOff}
            onChange={(event) => setMinOff(event.target.value)}
          />
        </div>
        <TextField
          label="Name"
          hint="Leave empty to name it after its conditions."
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button look="main" type="submit" busy={saving}>
            Save the rule
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
