import type { AlertEvent, TrackerStatus } from "../api/types";

export interface TrackerEvent {
  event: string;
  status?: TrackerStatus;
  changed_skus?: string[];
  triggered_alerts?: AlertEvent[];
}

const RECONNECT_MS = 5000;

/** Listens to the tracker's event stream, reconnecting until the returned function is called. */
export function listenForEvents(
  onEvent: (event: TrackerEvent) => void,
  onConnection: (connected: boolean) => void,
): () => void {
  let source: EventSource | null = null;
  let retry: number | undefined;

  const connect = () => {
    source = new EventSource("/api/events");
    source.onopen = () => onConnection(true);
    source.onmessage = (message: MessageEvent<string>) => {
      let event: TrackerEvent;
      try {
        event = JSON.parse(message.data) as TrackerEvent;
      } catch {
        return; // A cut-off message: the next one brings the full state.
      }
      onEvent(event);
    };
    source.onerror = () => {
      source?.close();
      onConnection(false);
      retry = window.setTimeout(connect, RECONNECT_MS);
    };
  };

  connect();
  return () => {
    window.clearTimeout(retry);
    source?.close();
  };
}
