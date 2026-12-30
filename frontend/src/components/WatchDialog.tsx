import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { messageOf } from "../api/client";
import type { WatchlistItem } from "../api/types";
import { useToasts } from "../state/toasts";
import { useTracker } from "../state/tracker";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { Switch, TextField } from "./fields";

const numberOrNull = (text: string) => (text.trim() === "" ? null : Number(text));

/** Adds an item to the watchlist, or changes the rules of the one passed in. */
export function WatchDialog({ item, onClose }: { item?: WatchlistItem; onClose: () => void }) {
  const { watch } = useTracker();
  const { notify, notifyError } = useToasts();
  const [address, setAddress] = useState("");
  const [label, setLabel] = useState(item?.label ?? "");
  const [maxPrice, setMaxPrice] = useState(item?.max_price_dollars?.toString() ?? "");
  const [minOff, setMinOff] = useState(
    item ? (item.min_discount_pct_msrp?.toString() ?? "") : "50",
  );
  const [restock, setRestock] = useState(item?.notify_on_restock ?? true);
  const [priceDrop, setPriceDrop] = useState(item?.notify_on_price_drop ?? true);
  const [openPage, setOpenPage] = useState(item?.auto_open_browser ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Saving can take seconds. If this dialog is closed meanwhile, it must not close the next one.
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
    setSaving(true);
    setError(null);
    try {
      await watch({
        ...(item
          ? { sku: item.sku, slug: item.slug, product_key: item.product_key }
          : { url_or_sku: address.trim() }),
        label: label.trim(),
        max_price_dollars: numberOrNull(maxPrice),
        min_discount_pct_msrp: numberOrNull(minOff),
        notify_on_restock: restock,
        notify_on_price_drop: priceDrop,
        auto_open_browser: openPage,
        ...(item && { enabled: item.enabled }),
      });
      notify(item ? `Saved the rules for ${item.label}.` : "Added to your watchlist.");
      if (open.current) onClose();
    } catch (reason) {
      if (!open.current) notifyError(reason);
      setError(messageOf(reason));
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={item ? "Edit alert rules" : "Watch an item"}
      detail={item && <p className="soft small">{item.label}</p>}
      onClose={onClose}
    >
      <form className="form" onSubmit={(event) => void submit(event)}>
        {!item && (
          <TextField
            label="Nikon page address or SKU"
            placeholder="1695Q"
            hint="Items that are out of stock work too."
            required
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
        )}
        <TextField
          label="Name"
          hint={item ? undefined : "Leave empty to use Nikon’s name for it."}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <div className="form-pair">
          <TextField
            label="Alert at or under ($)"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            placeholder="Not used"
            value={maxPrice}
            onChange={(event) => setMaxPrice(event.target.value)}
          />
          <TextField
            label="Alert at this much off new (%)"
            type="number"
            inputMode="decimal"
            min="1"
            max="99"
            step="any"
            placeholder="Not used"
            value={minOff}
            onChange={(event) => setMinOff(event.target.value)}
          />
        </div>
        <Switch
          label="Back in stock"
          hint="Alert as soon as it can be bought again."
          checked={restock}
          onChange={(event) => setRestock(event.target.checked)}
        />
        <Switch
          label="Any price drop"
          checked={priceDrop}
          onChange={(event) => setPriceDrop(event.target.checked)}
        />
        <Switch
          label="Open the Nikon page"
          hint="Opens it in your browser when an alert goes off."
          checked={openPage}
          onChange={(event) => setOpenPage(event.target.checked)}
        />
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button look="main" type="submit" busy={saving}>
            {item ? "Save rules" : "Add to watchlist"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
