import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { messageOf } from "../api/client";
import { IconButton } from "../components/Button";
import { Icon } from "../components/Icon";

type ToastTone = "done" | "bad";

interface Toast {
  id: number;
  text: string;
  tone: ToastTone;
}

interface Toasts {
  notify: (text: string, tone?: ToastTone) => void;
  /** Shows a failed request's message. */
  notifyError: (error: unknown) => void;
}

const SHOWN_MS: Record<ToastTone, number> = { done: 5000, bad: 9000 };
const MAX_SHOWN = 3;

const ToastContext = createContext<Toasts | null>(null);

export function useToasts(): Toasts {
  const toasts = useContext(ToastContext);
  if (!toasts) throw new Error("useToasts needs a ToastProvider above it");
  return toasts;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setShown((toasts) => toasts.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback<Toasts["notify"]>(
    (text, tone = "done") => {
      const id = nextId.current++;
      setShown((toasts) => [...toasts, { id, text, tone }].slice(-MAX_SHOWN));
      window.setTimeout(() => dismiss(id), SHOWN_MS[tone]);
    },
    [dismiss],
  );

  const notifyError = useCallback<Toasts["notifyError"]>(
    (error) => notify(messageOf(error), "bad"),
    [notify],
  );

  const [value] = useState(() => ({ notify, notifyError }));

  const list = (tone: ToastTone) =>
    shown
      .filter((toast) => toast.tone === tone)
      .map((toast) => (
        <div key={toast.id} className="toast" data-tone={tone}>
          <Icon name={tone === "bad" ? "warning" : "done"} />
          <p>{toast.text}</p>
          <IconButton label="Dismiss" icon="close" onClick={() => dismiss(toast.id)} />
        </div>
      ));

  return (
    <ToastContext value={value}>
      {children}
      {/* Both regions are always on the page, or screen readers miss the first message. */}
      <div className="toasts">
        <div role="status">{list("done")}</div>
        <div role="alert">{list("bad")}</div>
      </div>
    </ToastContext>
  );
}
