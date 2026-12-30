import { useEffect, useState } from "react";
import { api, messageOf } from "../api/client";
import type { AlertEvent, Snooze } from "../api/types";
import { EmptyState, LoadError, PageHeader, Tag } from "../components/bits";
import { Button, IconButton, LinkButton } from "../components/Button";
import { Icon } from "../components/Icon";
import { ProductCell } from "../components/ProductCell";
import { ScannerControls } from "../components/Shell";
import { SnoozeDialog } from "../components/SnoozeDialog";
import { channelName } from "../lib/channels";
import { formatDate, formatDateTime, formatMoney, formatPercent } from "../lib/format";
import { useToasts } from "../state/toasts";
import { useTracker } from "../state/tracker";
import { ActionsColumn, Cell, Column, Row, Table } from "../components/Table";

const REASONS: Record<AlertEvent["event_type"], string> = {
  SUB_50_MSRP: "Hot deal",
  FLASH_SALE_DROP: "Sale price",
  WATCHLIST_PRICE: "Your price",
  WATCHLIST_PRICE_DROP: "Price drop",
  WATCHLIST_RESTOCK: "Back in stock",
  RULE_MATCH: "Your rule",
  NEW_ARRIVAL: "New arrival",
  TEST_ALERT: "Test",
};

/** Where an alert went, and which channels haven’t taken it yet. */
function SentTo({ alert }: { alert: AlertEvent }) {
  const sent = alert.channels_sent.map(channelName).join(", ");
  const waiting = alert.channels_waiting.map(channelName).join(", ");
  return (
    <>
      {sent}
      {waiting && <p className="faint small">Not sent yet: {waiting}</p>}
      {!sent && !waiting && <span className="faint">Only this list</span>}
    </>
  );
}

export function AlertsPage() {
  const { alerts, snoozes, refreshAlerts } = useTracker();
  const { notify, notifyError } = useToasts();
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [snoozing, setSnoozing] = useState<AlertEvent | null>(null);
  const snoozedSkus = new Set(snoozes.map((snooze) => snooze.sku));

  const load = async () => {
    setRefreshing(true);
    try {
      await refreshAlerts();
      setError(null);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setRefreshing(false);
    }
  };

  // Alerts arrive while the page is closed, so look again each time it opens.
  useEffect(() => {
    refreshAlerts().catch((reason: unknown) => setError(messageOf(reason)));
  }, [refreshAlerts]);

  const sendTest = async () => {
    setTesting(true);
    try {
      const { channels_sent: sent } = await api.testAlert();
      if (sent.length > 0) notify(`Test alert sent: ${sent.map(channelName).join(", ")}.`);
      else notify("No channel sent the test. Turn one on in Settings.", "bad");
      await refreshAlerts();
      setError(null);
    } catch (reason) {
      notifyError(reason);
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <PageHeader title="Alerts" detail="What the tracker told you about, newest first">
        <ScannerControls />
      </PageHeader>
      {snoozes.length > 0 && <SnoozedItems snoozes={snoozes} />}
      <section className="stack" aria-label="Alert history">
        <div className="results-bar">
          <span className="spacer" />
          <Button look="quiet" icon="reset" compact busy={refreshing} onClick={() => void load()}>
            Refresh
          </Button>
          <Button icon="send" compact busy={testing} onClick={() => void sendTest()}>
            Send a test alert
          </Button>
        </div>
        {error ? (
          <LoadError message={error} onRetry={() => void load()} />
        ) : !alerts ? (
          <p className="soft">Loading alerts</p>
        ) : alerts.length === 0 ? (
          <EmptyState title="No alerts yet">
            They show up here when a deal meets your threshold or a watchlist rule.
          </EmptyState>
        ) : (
          <Table
            fits="medium"
            head={
              <>
                <Column>Item</Column>
                <Column>Reason</Column>
                <Column>Price then</Column>
                <Column>Sent to</Column>
                <Column>When</Column>
                <ActionsColumn />
              </>
            }
          >
            {alerts.map((alert) => (
              <Row key={alert.id ?? alert.triggered_at + alert.sku}>
                <Cell>
                  <ProductCell name={alert.name} href={alert.product_url} sku={alert.sku}>
                    <p className="faint small">{alert.message}</p>
                  </ProductCell>
                </Cell>
                <Cell label="Reason">
                  <Tag tone={alert.event_type === "SUB_50_MSRP" ? "brand" : "neutral"}>
                    {REASONS[alert.event_type]}
                  </Tag>
                </Cell>
                <Cell label="Price then" className="figures">
                  <strong className="price">{formatMoney(alert.effective_price_dollars)}</strong>
                  {alert.msrp_dollars !== null && (
                    <p className="faint small">
                      {formatPercent(alert.discount_pct_vs_msrp)} off{" "}
                      {formatMoney(alert.msrp_dollars)}
                    </p>
                  )}
                </Cell>
                <Cell label="Sent to">
                  <SentTo alert={alert} />
                </Cell>
                <Cell label="When" className="figures">
                  {formatDateTime(alert.triggered_at)}
                </Cell>
                <Cell className="row-actions">
                  {!snoozedSkus.has(alert.sku) && (
                    <IconButton
                      label={`Snooze alerts about ${alert.name}`}
                      icon="snooze"
                      onClick={() => setSnoozing(alert)}
                    />
                  )}
                  <LinkButton
                    compact
                    href={alert.product_url}
                    target="_blank"
                    rel="noopener"
                    aria-label={`View ${alert.name}`}
                  >
                    View
                    <Icon name="open" size={14} />
                  </LinkButton>
                </Cell>
              </Row>
            ))}
          </Table>
        )}
      </section>
      {snoozing && <SnoozeDialog item={snoozing} onClose={() => setSnoozing(null)} />}
    </>
  );
}

function SnoozedItems({ snoozes }: { snoozes: Snooze[] }) {
  const { refreshAlerts } = useTracker();
  const { notify, notifyError } = useToasts();
  const [ending, setEnding] = useState<string | null>(null);

  const end = async (snooze: Snooze) => {
    setEnding(snooze.sku);
    try {
      await api.endSnooze(snooze.sku);
      await refreshAlerts();
      notify(`Alerts about ${snooze.name} are back on.`);
      document.getElementById("main")?.focus(); // The button that had the focus is gone.
    } catch (reason) {
      notifyError(reason);
    } finally {
      setEnding(null);
    }
  };

  return (
    <section className="stack" aria-labelledby="snoozed">
      <h2 id="snoozed">Snoozed</h2>
      <ul className="panel plain-list">
        {snoozes.map((snooze) => (
          <li key={snooze.sku} className="results-bar">
            <span>
              {snooze.name} <span className="faint small">until {formatDate(snooze.until)}</span>
            </span>
            <span className="spacer" />
            <Button
              compact
              busy={ending === snooze.sku}
              aria-label={`End the snooze of ${snooze.name}`}
              onClick={() => void end(snooze)}
            >
              End now
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
