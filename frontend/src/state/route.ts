import { useSyncExternalStore } from "react";

export const PAGES = ["deals", "watchlist", "alerts", "settings"] as const;
export type Page = (typeof PAGES)[number];

/** The page is in the address (#watchlist), so Back, reload and bookmarks work. */
function currentPage(): Page {
  const name = window.location.hash.replace(/^#\/?/, "");
  return PAGES.find((page) => page === name) ?? "deals";
}

function subscribe(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

export function usePage(): Page {
  return useSyncExternalStore(subscribe, currentPage);
}

export function goTo(page: Page): void {
  window.location.hash = page;
}
