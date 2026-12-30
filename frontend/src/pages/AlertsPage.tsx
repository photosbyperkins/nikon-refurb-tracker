import { useEffect, useState } from "react";
import { api, messageOf } from "../api/client";
import type { AlertEvent } from "../api/types";
import { EmptyState, LoadError, PageHeader, Tag } from "../components/bits";
import { Button, LinkButton } from "../components/Button";
import { Icon } from "../components/Icon";
import { ProductCell } from "../components/ProductCell";
import { ScannerControls } from "../components/Shell";
import { channelName } from "../lib/channels";
import { formatDateTime, formatMoney, formatPercent } from "../lib/format";
import { useToasts } from "../state/toasts";
import { useTracker } from "../state/tracker";
import { Table } from "../components/Table";

const REASONS: Record<AlertEvent["event_type"], string> = {
  SUB_50_MSRP: "Hot deal",
  FLASH_SALE_DROP: "Sale price",
  WATCHLIST_PRICE: "Your price",
  WATCHLIST_PRICE_DROP: "Price drop",
  WATCHLIST_RESTOCK: "Back in stock",
  TEST_ALERT: "Test",
};

export function AlertsPage() {
  const { alerts, refreshAlerts } = useTracker();
  const { notify, notifyError } = useToasts();
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [testing, setTesting] = useState(false);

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
          <Table fits="medium">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Reason</th>
                <th scope="col">Price then</th>
                <th scope="col">Sent to</th>
                <th scope="col">When</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {alerts.map((alert) => (
                <tr key={alert.id ?? alert.triggered_at + alert.sku}>
                  <td>
                    <ProductCell name={alert.name} href={alert.product_url} sku={alert.sku}>
                      <p className="faint small">{alert.message}</p>
                    </ProductCell>
                  </td>
                  <td data-label="Reason">
                    <Tag tone={alert.event_type === "SUB_50_MSRP" ? "brand" : "neutral"}>
                      {REASONS[alert.event_type]}
                    </Tag>
                  </td>
                  <td data-label="Price then" className="figures">
                    <strong className="price">{formatMoney(alert.effective_price_dollars)}</strong>
                    {alert.msrp_dollars !== null && (
                      <p className="faint small">
                        {formatPercent(alert.discount_pct_vs_msrp)} off{" "}
                        {formatMoney(alert.msrp_dollars)}
                      </p>
                    )}
                  </td>
                  <td data-label="Sent to">
                    {alert.channels_sent.length > 0 ? (
                      alert.channels_sent.map(channelName).join(", ")
                    ) : (
                      <span className="faint">Only this list</span>
                    )}
                  </td>
                  <td data-label="When" className="figures">
                    {formatDateTime(alert.triggered_at)}
                  </td>
                  <td className="row-actions">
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
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>
    </>
  );
}
