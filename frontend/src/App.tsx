import { useEffect, type ComponentType } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Shell } from "./components/Shell";
import { AlertsPage } from "./pages/AlertsPage";
import { DealsPage } from "./pages/DealsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { WatchlistPage } from "./pages/WatchlistPage";
import { usePage, type Page } from "./state/route";
import { ToastProvider } from "./state/toasts";
import { TrackerProvider } from "./state/tracker";

const VIEWS: Record<Page, ComponentType> = {
  deals: DealsPage,
  watchlist: WatchlistPage,
  alerts: AlertsPage,
  settings: SettingsPage,
};

export function App() {
  const page = usePage();
  const View = VIEWS[page];
  useEffect(() => {
    // In braces: newer browsers return a promise here, which React would take for a cleanup.
    window.scrollTo(0, 0);
    // A link inside the old page took the focus with it.
    if (document.activeElement === document.body) document.getElementById("main")?.focus();
  }, [page]);
  return (
    <ToastProvider>
      <TrackerProvider>
        <Shell page={page}>
          <ErrorBoundary key={page}>
            <View />
          </ErrorBoundary>
        </Shell>
      </TrackerProvider>
    </ToastProvider>
  );
}
