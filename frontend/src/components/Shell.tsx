import type { ReactNode } from "react";
import { formatNumber, formatRelativeTime, formatTime, secondsUntil } from "../lib/format";
import { useNow } from "../state/hooks";
import { PAGES, type Page } from "../state/route";
import { chooseTheme, useTheme } from "../state/theme";
import { useTracker } from "../state/tracker";
import { Status, type Tone } from "./bits";
import { Button, IconButton } from "./Button";
import type { IconName } from "./Icon";
import { Icon } from "./Icon";
import { Mark } from "./Mark";

const PLACES: Record<Page, { label: string; icon: IconName }> = {
  deals: { label: "Deals", icon: "deals" },
  watchlist: { label: "Watchlist", icon: "watch" },
  alerts: { label: "Alerts", icon: "alerts" },
  settings: { label: "Settings", icon: "settings" },
};

export function Shell({ page, children }: { page: Page; children: ReactNode }) {
  const { status, watchlist, alerts, update } = useTracker();
  const counts: Partial<Record<Page, number | undefined>> = {
    deals: status?.in_stock_count,
    watchlist: watchlist?.items.length,
    alerts: alerts?.length,
  };

  return (
    <div className="shell">
      <a className="skip-link" href="#main" onClick={focusMain}>
        Skip to content
      </a>
      <div className="rail">
        <a className="rail-brand" href="#deals">
          <Mark />
          <span>
            Refurb <span className="rail-brand-second">Tracker</span>
          </span>
        </a>
        <nav className="rail-nav" aria-label="Pages">
          {PAGES.map((name) => {
            const { label, icon } = PLACES[name];
            const count = counts[name];
            return (
              <a key={name} href={`#${name}`} aria-current={name === page ? "page" : undefined}>
                <Icon name={icon} size={20} />
                <span>{label}</span>
                {count !== undefined && <span className="rail-count">{formatNumber(count)}</span>}
              </a>
            );
          })}
        </nav>
        <div className="rail-foot">
          <ScannerStatus />
          <div className="rail-foot-row">
            <span className="faint small rail-version">
              {status ? `Version ${status.version}` : ""}
              {update && (
                <a href={update.url} target="_blank" rel="noopener">
                  Get version {update.version}
                </a>
              )}
            </span>
            <ThemeSwitch />
          </div>
        </div>
      </div>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}

/** The address holds the page name, so the skip link moves focus without changing it. */
function focusMain(event: React.MouseEvent) {
  event.preventDefault();
  document.getElementById("main")?.focus();
}

function ScannerStatus() {
  const { status, connected, checking } = useTracker();
  const now = useNow();

  let tone: Tone = "ok";
  let text: string;
  const wait = secondsUntil(status?.next_poll_at, now);
  if (!status) {
    [tone, text] = ["neutral", "Connecting"];
  } else if (!connected) {
    [tone, text] = ["warn", "Reconnecting"];
  } else if (checking || status.is_polling_now) {
    [tone, text] = ["brand", "Checking Nikon"];
  } else if (status.is_paused) {
    [tone, text] = ["warn", "Paused"];
  } else if (status.last_error) {
    [tone, text] = ["bad", "Last check failed"];
  } else {
    text = wait === null ? `Every ${status.poll_interval_seconds}s` : `Next check in ${wait}s`;
  }

  return (
    <div className="scanner">
      <Status tone={tone} pulse={tone === "brand"}>
        {text}
      </Status>
      {status && (
        <p className="faint small scanner-last">
          Last check: {formatRelativeTime(status.last_poll_at, now).toLowerCase()}
        </p>
      )}
      {status?.quiet_until && (
        <p className="faint small scanner-last">Quiet until {formatTime(status.quiet_until)}</p>
      )}
    </div>
  );
}

function ThemeSwitch() {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <IconButton
      label={`Use the ${next} theme`}
      icon={next === "light" ? "sun" : "moon"}
      onClick={() => chooseTheme(next)}
    />
  );
}

/** Mute, pause and check, in the header of every page. */
export function ScannerControls() {
  const { status, checking, checkNow, setPaused, setMuted } = useTracker();
  const paused = status?.is_paused ?? false;
  const muted = status?.mute_desktop ?? false;
  return (
    <>
      <Button
        look="quiet"
        icon={muted ? "muted" : "alerts"}
        disabled={!status}
        title="Desktop notifications and sound"
        onClick={() => void setMuted(!muted)}
      >
        {muted ? "Unmute" : "Mute"}
      </Button>
      <Button
        icon={paused ? "play" : "pause"}
        disabled={!status}
        onClick={() => void setPaused(!paused)}
      >
        {paused ? "Resume" : "Pause"}
      </Button>
      <Button look="main" icon="scan" busy={checking} onClick={() => void checkNow()}>
        {checking ? "Checking" : "Check now"}
      </Button>
    </>
  );
}
