import type { ComponentProps, MouseEvent } from "react";
import { Icon, type IconName } from "./Icon";

type Look = "main" | "plain" | "quiet" | "danger";

interface Shared {
  look?: Look;
  icon?: IconName;
  compact?: boolean;
}

function classFor({ look = "plain", compact = false }: Shared, extra?: string): string {
  return ["button", `button-${look}`, compact && "button-compact", extra].filter(Boolean).join(" ");
}

/** While `busy`, the button keeps focus and its place, spins its icon and ignores clicks. */
export function Button({
  look,
  icon,
  compact,
  busy = false,
  className,
  onClick,
  children,
  ...rest
}: ComponentProps<"button"> & Shared & { busy?: boolean }) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (busy) event.preventDefault();
    else onClick?.(event);
  };
  return (
    <button
      type="button"
      {...rest}
      className={classFor({ look, compact }, className)}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={handleClick}
    >
      {busy ? <span className="spinner" aria-hidden="true" /> : icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function LinkButton({
  look,
  icon,
  compact,
  className,
  children,
  ...rest
}: ComponentProps<"a"> & Shared) {
  return (
    <a {...rest} className={classFor({ look, compact }, className)}>
      {icon && <Icon name={icon} />}
      {children}
    </a>
  );
}

/** A square button with only an icon. `label` is its name and its tooltip. */
export function IconButton({
  label,
  icon,
  busy = false,
  className,
  onClick,
  ...rest
}: Omit<ComponentProps<"button">, "children"> & {
  label: string;
  icon: IconName;
  busy?: boolean;
}) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (busy) event.preventDefault();
    else onClick?.(event);
  };
  return (
    <button
      type="button"
      title={label}
      {...rest}
      aria-label={label}
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      className={["icon-button", className].filter(Boolean).join(" ")}
      onClick={handleClick}
    >
      {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name={icon} />}
    </button>
  );
}
