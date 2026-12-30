import type { ReactNode } from "react";

/**
 * A table that turns into cards when its columns no longer fit: each row becomes a card, and each
 * cell shows its `data-label`. `fits` says how much room the columns need (see kit.css).
 */
export function Table({
  fits,
  scroll = false,
  children,
}: {
  fits: "wide" | "medium" | "narrow";
  /** For long lists: scrolls inside a fixed height while it is a table. */
  scroll?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="table-area" data-fits={fits}>
      <div className={scroll ? "table-frame table-scroll" : "table-frame"}>
        <table className="table">{children}</table>
      </div>
    </div>
  );
}
