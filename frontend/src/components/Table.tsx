import type { ComponentPropsWithRef, ReactNode } from "react";

/**
 * A table that turns into cards when its columns no longer fit: each row becomes a card, and each
 * cell shows its `label`. `fits` says how much room the columns need (see kit.css).
 *
 * Cards are drawn by changing `display`, and some browsers then stop treating the elements as a
 * table. The roles below look redundant, but they keep it one for screen readers.
 */
export function Table({
  fits,
  scroll = false,
  head,
  children,
}: {
  fits: "wide" | "medium" | "narrow";
  /** For long lists: scrolls inside a fixed height while it is a table. */
  scroll?: boolean;
  /** The columns, in the order of each row's cells. */
  head: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="table-area" data-fits={fits}>
      <div className={scroll ? "table-frame table-scroll" : "table-frame"}>
        <table className="table" role="table">
          <thead role="rowgroup">
            <tr role="row">{head}</tr>
          </thead>
          <tbody role="rowgroup">{children}</tbody>
        </table>
      </div>
    </div>
  );
}

export function Column({
  sorted,
  onSort,
  sortIcon,
  children,
}: {
  sorted?: "ascending" | "descending" | undefined;
  /** Makes the name a button. Cards show only the name, to screen readers: they have no header. */
  onSort?: () => void;
  sortIcon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <th scope="col" role="columnheader" aria-sort={sorted}>
      {onSort ? (
        <>
          <button type="button" className="sort-button" onClick={onSort}>
            {children}
            {sortIcon}
          </button>
          <span className="cards-only" hidden>
            {children}
          </span>
        </>
      ) : (
        children
      )}
    </th>
  );
}

/** The column of each row's buttons, which needs no visible name. */
export function ActionsColumn() {
  return (
    <Column>
      <span className="sr-only">Actions</span>
    </Column>
  );
}

export function Row(props: ComponentPropsWithRef<"tr">) {
  return <tr role="row" {...props} />;
}

/** `label` is the column's name, shown beside the value on a card. */
export function Cell({ label, ...props }: ComponentPropsWithRef<"td"> & { label?: string }) {
  return <td role="cell" data-label={label} {...props} />;
}
