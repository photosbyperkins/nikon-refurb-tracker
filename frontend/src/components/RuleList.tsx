import { useCallback, useEffect, useRef, useState } from "react";
import { api, messageOf } from "../api/client";
import type { WatchRuleItem } from "../api/types";
import { shortCategory } from "../lib/catalog";
import { formatMoney, formatNumber, formatPercent } from "../lib/format";
import { useToasts } from "../state/toasts";
import { useTracker } from "../state/tracker";
import { EmptyState, LoadError } from "./bits";
import { Button, IconButton } from "./Button";
import { RuleDialog } from "./RuleDialog";
import { ActionsColumn, Cell, Column, Row, Table } from "./Table";

export function describeConditions(rule: WatchRuleItem): string[] {
  const conditions: string[] = [];
  if (rule.search) conditions.push(`“${rule.search}” in the name`);
  if (rule.category !== "ALL") conditions.push(shortCategory(rule.category));
  if (rule.mount !== "ALL") conditions.push(rule.mount);
  if (rule.max_price_dollars !== null) {
    conditions.push(`At or under ${formatMoney(rule.max_price_dollars)}`);
  }
  if (rule.min_discount_pct_msrp !== null) {
    conditions.push(`${formatPercent(rule.min_discount_pct_msrp)} off or more`);
  }
  return conditions;
}

/** The rules that watch every item that fits them. */
export function RuleList() {
  const { revision } = useTracker();
  const { notify, notifyError } = useToasts();
  const [rules, setRules] = useState<WatchRuleItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"add" | WatchRuleItem | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const load = useCallback(
    () =>
      api.rules().then(
        (response) => {
          setRules(response.items);
          setError(null);
        },
        (reason: unknown) => setError(messageOf(reason)),
      ),
    [],
  );
  useEffect(() => void load(), [load, revision]);

  const remove = async (rule: WatchRuleItem) => {
    if (rule.id === null) return;
    try {
      await api.removeRule(rule.id);
      notify(`Removed the rule ${rule.title}.`);
      addButton.current?.focus(); // The row is gone, and the button that had the focus with it.
    } catch (reason) {
      notifyError(reason);
    }
    await load();
  };

  return (
    <section className="stack" aria-labelledby="rules">
      <div className="results-bar">
        <div>
          <h2 id="rules">Rules</h2>
          <p className="soft small">Watch everything that fits, such as any Z lens under $500</p>
        </div>
        <span className="spacer" />
        <Button ref={addButton} icon="add" onClick={() => setDialog("add")}>
          Add a rule
        </Button>
      </div>
      {!rules && error ? (
        <LoadError message={error} onRetry={() => void load()} />
      ) : !rules ? (
        <p className="soft">Loading your rules</p>
      ) : rules.length === 0 ? (
        <EmptyState title="No rules yet">
          A rule alerts you to items you haven’t picked one by one, and to ones Nikon adds later.
        </EmptyState>
      ) : (
        <Table
          fits="narrow"
          head={
            <>
              <Column>Rule</Column>
              <Column>Conditions</Column>
              <Column>In stock now</Column>
              <ActionsColumn />
            </>
          }
        >
          {rules.map((rule) => (
            <RuleRow
              key={rule.id}
              rule={rule}
              onEdit={() => setDialog(rule)}
              onRemove={() => remove(rule)}
            />
          ))}
        </Table>
      )}
      {dialog && (
        <RuleDialog
          {...(dialog !== "add" && { rule: dialog })}
          onSaved={() => void load()}
          onClose={() => setDialog(null)}
        />
      )}
    </section>
  );
}

function RuleRow({
  rule,
  onEdit,
  onRemove,
}: {
  rule: WatchRuleItem;
  onEdit: () => void;
  onRemove: () => Promise<void>;
}) {
  const [removing, setRemoving] = useState(false);
  return (
    <Row>
      <Cell>
        <strong>{rule.title}</strong>
      </Cell>
      <Cell label="Conditions">
        <ul className="rules">
          {describeConditions(rule).map((condition) => (
            <li key={condition}>{condition}</li>
          ))}
        </ul>
      </Cell>
      <Cell label="In stock now" className="figures">
        {formatNumber(rule.matching_now)}
      </Cell>
      <Cell className="row-actions">
        <IconButton label={`Edit the rule ${rule.title}`} icon="edit" onClick={onEdit} />
        <IconButton
          label={`Remove the rule ${rule.title}`}
          icon="remove"
          busy={removing}
          onClick={() => {
            setRemoving(true);
            void onRemove().finally(() => setRemoving(false));
          }}
        />
      </Cell>
    </Row>
  );
}
