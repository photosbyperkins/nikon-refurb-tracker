const CHANNELS: Record<string, string> = {
  desktop: "Desktop",
  ntfy: "ntfy",
  discord: "Discord",
  telegram: "Telegram",
  pushover: "Pushover",
  browser_open: "Browser",
};

/** The name to show for a channel the server reports. */
export function channelName(channel: string): string {
  return CHANNELS[channel] ?? channel;
}
