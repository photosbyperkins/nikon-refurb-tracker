const moneyFormat = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const percentFormat = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
  useGrouping: false,
});

const numberFormat = new Intl.NumberFormat("en-US");

const utcDayFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function formatMoney(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return moneyFormat.format(value === 0 ? 0 : value);
}

export function formatPercent(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 10) / 10;
  return `${percentFormat.format(rounded === 0 ? 0 : rounded)}%`;
}

export function formatNumber(value: number): string {
  return numberFormat.format(value === 0 ? 0 : value);
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${formatNumber(count)} ${count === 1 ? one : many}`;
}

export function formatRelativeTime(iso: string | null | undefined, now?: number): string {
  if (!iso) return "Never";
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "Never";

  const diffSeconds = Math.floor(((now ?? Date.now()) - then) / 1000);
  if (diffSeconds < 5) return "Just now";
  if (diffSeconds < 60) return `${diffSeconds}s ago`;

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  return new Date(then).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDate(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function formatTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** A length of time in the largest unit that keeps it readable: "under an hour", "6 hours". */
export function formatHours(hours: number): string {
  if (hours < 1) return "under an hour";
  if (hours < 47.5) return plural(Math.round(hours), "hour");
  return plural(Math.round(hours / 24), "day");
}

export function formatDay(day: string): string {
  const match = DAY_RE.exec(day.trim());
  if (!match) return day;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  // Construct and format in UTC so a date-only string never shifts across local time zones.
  return utcDayFormat.format(new Date(Date.UTC(year, month - 1, date)));
}

export function secondsUntil(iso: string | null | undefined, now?: number): number | null {
  if (!iso) return null;
  const target = Date.parse(iso);
  if (Number.isNaN(target)) return null;
  return Math.max(0, Math.round((target - (now ?? Date.now())) / 1000));
}
