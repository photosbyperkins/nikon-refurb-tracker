import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { api, ApiError, messageOf, type Channel } from "../api/client";
import type { TrackerSettings } from "../api/types";
import { LoadError, PageHeader } from "../components/bits";
import { Button, LinkButton } from "../components/Button";
import { Switch, TextField } from "../components/fields";
import { ScannerControls } from "../components/Shell";
import { channelName } from "../lib/channels";
import { plural } from "../lib/format";
import { useToasts } from "../state/toasts";
import { useTracker } from "../state/tracker";

type KeysOf<T> = {
  [K in keyof TrackerSettings]: TrackerSettings[K] extends T ? K : never;
}[keyof TrackerSettings];
type NumberKey = KeysOf<number>;
type TextKey = KeysOf<string>;
type SwitchKey = KeysOf<boolean>;

const NUMBER_KEYS: NumberKey[] = [
  "poll_interval_seconds",
  "global_discount_threshold_pct",
  "alert_cooldown_minutes",
];

/** Number fields stay text while they are typed in, so they can be empty for a moment. */
type Draft = Omit<TrackerSettings, NumberKey> &
  Record<NumberKey, string> & {
    /** Kept by the computer and not with the settings. null when it can’t be changed. */
    startsAtLogin: boolean | null;
  };

function toDraft(settings: TrackerSettings, startsAtLogin: boolean | null): Draft {
  const numbers = Object.fromEntries(NUMBER_KEYS.map((key) => [key, String(settings[key])]));
  return { ...settings, ...(numbers as Record<NumberKey, string>), startsAtLogin };
}

function fromDraft({ startsAtLogin: _, ...draft }: Draft): TrackerSettings {
  const numbers = Object.fromEntries(NUMBER_KEYS.map((key) => [key, Number(draft[key])]));
  return { ...draft, ...(numbers as Record<NumberKey, number>) };
}

export function SettingsPage() {
  const { status, update, refresh, refreshAlerts } = useTracker();
  const { notify, notifyError } = useToasts();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedDraft, setSavedDraft] = useState<Draft | null>(null);
  const [startsAtLogin, setStartsAtLogin] = useState<boolean | null>(null);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    let current = true;
    Promise.all([api.settings(), api.thisComputer()]).then(
      ([settings, computer]) => {
        if (!current) return;
        setStartsAtLogin(computer.starts_at_login);
        setDraft(toDraft(settings, computer.starts_at_login));
        setLoadError(null);
      },
      (reason: unknown) => {
        if (current) setLoadError(messageOf(reason));
      },
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  const header = (
    <PageHeader
      title="Settings"
      detail="How often to check, what counts as a deal, and where alerts go"
    >
      <ScannerControls />
    </PageHeader>
  );
  if (!draft) {
    return (
      <>
        {header}
        {loadError ? (
          <LoadError message={loadError} onRetry={() => setAttempt((count) => count + 1)} />
        ) : (
          <p className="soft">Loading settings</p>
        )}
      </>
    );
  }

  // Any edit makes a new draft, so this stops being true by itself.
  const saved = draft === savedDraft;
  const change = (part: Partial<Draft>) => {
    setDraft((old) => old && { ...old, ...part });
  };
  const text = (key: TextKey | NumberKey) => ({
    value: draft[key],
    error: errors[key],
    onChange: (event: { target: { value: string } }) => change({ [key]: event.target.value }),
  });
  const toggle = (key: SwitchKey) => ({
    checked: draft[key],
    onChange: (event: { target: { checked: boolean } }) => change({ [key]: event.target.checked }),
  });

  const save = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrors({});
    setFailed(null);
    setSavedDraft(null);
    try {
      const settings = await api.saveSettings(fromDraft(draft));
      let atLogin = startsAtLogin;
      if (draft.startsAtLogin !== null && draft.startsAtLogin !== startsAtLogin) {
        atLogin = (await api.setStartsAtLogin(draft.startsAtLogin)).starts_at_login;
        setStartsAtLogin(atLogin);
      }
      const stored = toDraft(settings, atLogin);
      // Anything typed while it was saving stays, and isn't saved yet.
      setDraft((current) => (current === draft ? stored : current));
      setSavedDraft(stored);
      await refresh();
    } catch (reason) {
      setFailed(messageOf(reason));
      if (reason instanceof ApiError) setErrors(reason.fields);
    } finally {
      setSaving(false);
    }
  };

  const test = async (channel: Channel) => {
    if (!form.current?.reportValidity()) return;
    try {
      const { channels_sent: sent } = await api.testAlert(channel, fromDraft(draft));
      if (sent.length > 0) notify(`Test alert sent to ${sent.map(channelName).join(", ")}.`);
      else {
        notify(`${channelName(channel)} didn’t send it. Check that it’s on and filled in.`, "bad");
      }
      await refreshAlerts();
    } catch (reason) {
      notifyError(reason);
    }
  };

  const restore = async (file: File) => {
    let backup: unknown;
    try {
      backup = JSON.parse(await file.text());
    } catch {
      notify("That file isn’t a tracker backup.", "bad");
      return;
    }
    try {
      const result = await api.restore(backup);
      notify(
        `Restored ${plural(result.watchlist_restored, "watchlist item")}` +
          (result.rules_restored > 0 ? `, ${plural(result.rules_restored, "rule")}` : "") +
          ` and ${plural(result.manual_msrps_restored, "price")}` +
          `${result.settings_restored ? ", and your settings" : ""}.`,
      );
      setDraft(toDraft(await api.settings(), startsAtLogin));
      setErrors({});
      setFailed(null);
      await refresh();
    } catch (reason) {
      notifyError(reason);
    }
  };

  return (
    <>
      {header}
      <form ref={form} onSubmit={(event) => void save(event)}>
        <div className="settings">
          <Group
            title="Checking"
            detail="A shorter wait finds deals sooner. Go below 30 seconds only during a big sale."
          >
            <TextField
              label="Seconds between checks"
              type="number"
              min="15"
              max="3600"
              required
              {...text("poll_interval_seconds")}
            />
          </Group>

          <Group
            title="Deals"
            detail="These rules cover everything in stock. Watchlist items have their own."
          >
            <TextField
              label="Alert at this much off the price new (%)"
              type="number"
              min="5"
              max="95"
              step="any"
              required
              {...text("global_discount_threshold_pct")}
            />
            <TextField
              label="Minutes before the same alert can repeat"
              hint="Only if the item sold out or changed price in between. A deal that hasn’t changed alerts once."
              type="number"
              min="1"
              required
              {...text("alert_cooldown_minutes")}
            />
            <Switch
              label="Sale prices"
              hint="Alert when an item in stock drops by 5% or more."
              {...toggle("alert_on_any_extra_refurb_sale")}
            />
            <Switch
              label="New arrivals"
              hint="Alert when Nikon lists something refurbished for the first time."
              {...toggle("alert_on_new_arrivals")}
            />
          </Group>

          <Group
            title="Quiet hours"
            detail="Alerts wait until they end. By then, only deals that still stand are sent."
          >
            <Switch label="Use quiet hours" {...toggle("quiet_hours_enabled")} />
            <div className="form-pair">
              <TextField label="From" type="time" required {...text("quiet_hours_start")} />
              <TextField label="Until" type="time" required {...text("quiet_hours_end")} />
            </div>
          </Group>

          <Group title="Desktop" test={<TestButton channel="desktop" onTest={test} />}>
            <Switch label="Desktop notifications" {...toggle("desktop_notifications_enabled")} />
            <Switch
              label="Sound"
              hint="At most one chime every 15 seconds."
              {...toggle("desktop_sound_enabled")}
            />
            <Switch
              label="Open the Nikon page"
              hint="Opens hot deals in your browser as they’re found."
              {...toggle("auto_open_browser_on_sub50")}
            />
          </Group>

          <Group
            title="ntfy"
            detail="Free push notifications on iPhone and Android. Subscribe to your topic in the ntfy app."
            test={<TestButton channel="ntfy" onTest={test} />}
          >
            <Switch label="Send to ntfy" {...toggle("ntfy_enabled")} />
            <TextField
              label="Topic"
              hint="Anyone who knows it can read your alerts, so make it hard to guess."
              autoComplete="off"
              {...text("ntfy_topic")}
            />
            <TextField label="Server" type="url" {...text("ntfy_server_url")} />
            <TextField
              label="Access token (only for a protected topic)"
              type="password"
              autoComplete="off"
              {...text("ntfy_token")}
            />
          </Group>

          <Group title="Discord" test={<TestButton channel="discord" onTest={test} />}>
            <Switch label="Send to Discord" {...toggle("discord_enabled")} />
            <TextField
              label="Webhook address"
              type="url"
              autoComplete="off"
              placeholder="https://discord.com/api/webhooks/…"
              {...text("discord_webhook_url")}
            />
          </Group>

          <Group title="Telegram" test={<TestButton channel="telegram" onTest={test} />}>
            <Switch label="Send to Telegram" {...toggle("telegram_enabled")} />
            <TextField
              label="Bot token"
              type="password"
              autoComplete="off"
              {...text("telegram_bot_token")}
            />
            <TextField label="Chat ID" autoComplete="off" {...text("telegram_chat_id")} />
          </Group>

          <Group title="Pushover" test={<TestButton channel="pushover" onTest={test} />}>
            <Switch label="Send to Pushover" {...toggle("pushover_enabled")} />
            <TextField label="User key" autoComplete="off" {...text("pushover_user_key")} />
            <TextField
              label="API token"
              type="password"
              autoComplete="off"
              {...text("pushover_api_token")}
            />
          </Group>

          <Group title="This tracker" detail={status ? `Version ${status.version}` : ""}>
            {update && (
              <p>
                <a href={update.url} target="_blank" rel="noopener">
                  Version {update.version} is out
                </a>
              </p>
            )}
            {draft.startsAtLogin !== null && (
              <Switch
                label="Start at login"
                hint="Starts in the background when you log in to this computer."
                checked={draft.startsAtLogin}
                onChange={(event) => change({ startsAtLogin: event.target.checked })}
              />
            )}
            <Switch
              label="Look for updates"
              hint="Asks GitHub once a day. It never installs anything."
              {...toggle("check_for_updates")}
            />
          </Group>

          <Group
            title="Backup"
            detail="One file with your settings, watchlist, rules and corrected prices. It includes your tokens, so keep it private."
          >
            <div className="tag-row">
              <LinkButton icon="save" href="/api/backup" download>
                Download a backup
              </LinkButton>
              <RestoreButton onFile={restore} />
            </div>
          </Group>
        </div>
        <div className="save-bar">
          <Button look="main" type="submit" busy={saving}>
            Save settings
          </Button>
          <p role="status" className="soft">
            {saved && "Saved."}
          </p>
          <p role="alert" className="field-error">
            {failed}
          </p>
        </div>
      </form>
    </>
  );
}

function Group({
  title,
  detail,
  test,
  children,
}: {
  title: string;
  detail?: string;
  test?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel" aria-label={title}>
      <header className="panel-head">
        <div>
          <h2>{title}</h2>
          {detail && <p className="soft small">{detail}</p>}
        </div>
        {test}
      </header>
      {children}
    </section>
  );
}

function TestButton({
  channel,
  onTest,
}: {
  channel: Channel;
  onTest: (channel: Channel) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      look="quiet"
      icon="send"
      compact
      busy={busy}
      aria-label={`Send a test to ${channelName(channel)}`}
      onClick={() => {
        setBusy(true);
        void onTest(channel).finally(() => setBusy(false));
      }}
    >
      Test
    </Button>
  );
}

function RestoreButton({ onFile }: { onFile: (file: File) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button icon="load" onClick={() => input.current?.click()}>
        Restore a backup
      </Button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        aria-label="Backup file"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = ""; // So the same file can be chosen again.
          if (file) void onFile(file);
        }}
      />
    </>
  );
}
