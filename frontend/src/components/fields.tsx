import { useId, type ComponentProps, type ReactNode } from "react";
import { Icon } from "./Icon";

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
}

/** A labelled text or number input, with its hint and error tied to it for screen readers. */
export function TextField({
  label,
  hint,
  error,
  ...input
}: FieldProps & Omit<ComponentProps<"input">, "id" | "className">) {
  const id = useId();
  const described = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ");
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        {...input}
        id={id}
        className="input"
        aria-invalid={error ? true : undefined}
        aria-describedby={described || undefined}
      />
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
    </div>
  );
}

export function SearchField({ label, ...input }: { label: string } & ComponentProps<"input">) {
  return (
    <div className="search">
      <Icon name="search" />
      <input {...input} type="search" className="input" aria-label={label} />
    </div>
  );
}

/** A dropdown for a filter row, where the choice itself says what it is. */
export function SelectField({
  label,
  children,
  ...select
}: { label: string } & ComponentProps<"select">) {
  return (
    <select {...select} className="input select" aria-label={label}>
      {children}
    </select>
  );
}

/** A labelled dropdown for a form. */
export function SelectBox({
  label,
  children,
  ...select
}: { label: string } & ComponentProps<"select">) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select {...select} id={id} className="input">
        {children}
      </select>
    </div>
  );
}

export function Switch({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & Omit<ComponentProps<"input">, "id" | "type" | "role">) {
  const id = useId();
  return (
    <div className="switch-row">
      <div>
        <label htmlFor={id}>{label}</label>
        {hint && (
          <p id={`${id}-hint`} className="field-hint">
            {hint}
          </p>
        )}
      </div>
      <input
        {...input}
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
    </div>
  );
}

/** A filter that is on or off. */
export function ToggleChip({
  pressed,
  children,
  ...button
}: { pressed: boolean } & ComponentProps<"button">) {
  return (
    <button type="button" {...button} className="chip" aria-pressed={pressed}>
      {pressed && <Icon name="done" size={14} />}
      {children}
    </button>
  );
}

/** One choice of a few, drawn as a strip. */
export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="segments">
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label key={option.value}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}
