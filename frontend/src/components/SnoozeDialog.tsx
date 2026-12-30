import { useEffect, useRef, useState } from "react";
import { api, messageOf } from "../api/client";
import { formatDate } from "../lib/format";
import { useToasts } from "../state/toasts";
import { useTracker } from "../state/tracker";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

const CHOICES = [
  { days: 1, label: "For a day" },
  { days: 7, label: "For a week" },
  { days: 30, label: "For 30 days" },
];

/** Asks how long to send no alerts about an item. */
export function SnoozeDialog({
  item,
  onClose,
}: {
  item: { sku: string; name: string };
  onClose: () => void;
}) {
  const { refreshAlerts } = useTracker();
  const { notify, notifyError } = useToasts();
  const [saving, setSaving] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // If this dialog is closed while it saves, it must not close the next one.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const snooze = async (days: number) => {
    if (saving !== null) return;
    setSaving(days);
    try {
      const { until } = await api.snooze(item.sku, days);
      await refreshAlerts();
      notify(`No alerts about ${item.name} until ${formatDate(until)}.`);
      if (open.current) onClose();
    } catch (reason) {
      if (!open.current) notifyError(reason);
      setError(messageOf(reason));
      setSaving(null);
    }
  };

  return (
    <Dialog
      title="Snooze alerts"
      detail={<p className="soft small">{item.name}</p>}
      onClose={onClose}
    >
      <p>You won’t hear about price drops, restocks or deals on this item.</p>
      <div className="tag-row">
        {CHOICES.map(({ days, label }) => (
          <Button key={days} busy={saving === days} onClick={() => void snooze(days)}>
            {label}
          </Button>
        ))}
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
