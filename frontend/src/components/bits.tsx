import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export type Tone = "ok" | "warn" | "bad" | "info" | "neutral" | "brand";

export function Tag({
  tone = "neutral",
  icon,
  title,
  children,
}: {
  tone?: Tone;
  icon?: IconName;
  title?: string;
  children: ReactNode;
}) {
  return (
    <span className="tag" data-tone={tone} title={title}>
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  );
}

/** A colored dot and the words that say what it means. */
export function Status({
  tone,
  pulse,
  children,
}: {
  tone: Tone;
  pulse?: boolean;
  children: ReactNode;
}) {
  return (
    <span className="status" data-tone={tone} data-pulse={pulse || undefined}>
      <span className="status-dot" aria-hidden="true" />
      {children}
    </span>
  );
}

export function Banner({
  tone,
  icon,
  action,
  children,
}: {
  tone: "bad" | "brand";
  icon: IconName;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="banner" data-tone={tone} role={tone === "bad" ? "alert" : "status"}>
      <Icon name={icon} size={20} />
      <p>{children}</p>
      {action}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children && <p className="soft">{children}</p>}
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="empty" role="alert">
      <h2>This didn’t load</h2>
      <p className="soft">{message}</p>
      <button type="button" className="button button-plain" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

export function PageHeader({
  title,
  detail,
  children,
}: {
  title: string;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {detail && <p className="soft">{detail}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  );
}
