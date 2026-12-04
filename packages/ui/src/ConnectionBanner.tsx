import { StatusBanner } from "./StatusBanner";

export interface ConnectionBannerProps {
  readonly state: "disconnected" | "reconnecting";
}

const COPY: Readonly<Record<ConnectionBannerProps["state"], string>> = {
  // Truthful (§8.3): messages sent while offline are queued and go out on reconnect.
  disconnected: "Not connected. New messages send when the connection is back.",
  reconnecting: "Reconnecting…",
};

/**
 * Connection status banner for the WebSocket transport. `LuxeChatDemo` renders it only when
 * the gateway is configured, and only from the transport's observed status
 * (DESIGN_STANDARDS.md §8.3: never assert a state the app can't observe). In local mode the app
 * shows "Local session" instead.
 */
export function ConnectionBanner({ state }: ConnectionBannerProps) {
  return <StatusBanner tone="warning">{COPY[state]}</StatusBanner>;
}
