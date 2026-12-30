"""Rule evaluation and multi-channel alert dispatcher for NikonUSA Refurbished Tracker."""

from __future__ import annotations

import asyncio
import html
import logging
import shutil
import subprocess
import sys
import time
import webbrowser
from collections.abc import Sequence
from datetime import datetime, timedelta, timezone

import httpx

from nikon_tracker.database import TrackerDatabase
from nikon_tracker.models import (
    AlertEvent,
    AlertType,
    TrackerSettings,
    VariantSnapshot,
    WatchlistEntry,
    WatchRule,
)

logger = logging.getLogger(__name__)

# An alert that a channel didn't take is tried again with later checks: first with the next one,
# then after 2, 4, 8, 16 and 30 minutes, for a day at most.
RETRY_FOR = timedelta(days=1)
LONGEST_WAIT_MINUTES = 30
# A popup fails for reasons that rarely pass, and one that timed out may have been shown after all.
POPUP_TRIES = 3

# Up to this many alerts at once are sent one by one. More become one summary, and open one tab.
FEW_ALERTS = 2
LINES_IN_SUMMARY = 10

# These answer something you asked for, so a summary starts with them.
PERSONAL_ALERTS = ("WATCHLIST_RESTOCK", "WATCHLIST_PRICE", "WATCHLIST_PRICE_DROP", "RULE_MATCH")

REFURBISHED_PAGE = "https://www.nikonusa.com/refurbished-cameras"


def enabled_channels(settings: TrackerSettings) -> list[str]:
    """Phone and chat channels that are switched on and filled in."""
    switches = {
        "ntfy": settings.ntfy_enabled,
        "discord": settings.discord_enabled,
        "telegram": settings.telegram_enabled,
        "pushover": settings.pushover_enabled,
    }
    return [name for name, on in switches.items() if on and _is_filled_in(name, settings)]


def _is_filled_in(channel: str, settings: TrackerSettings) -> bool:
    needed = {
        "ntfy": [settings.ntfy_topic],
        "discord": [settings.discord_webhook_url],
        "telegram": [settings.telegram_bot_token, settings.telegram_chat_id],
        "pushover": [settings.pushover_user_key, settings.pushover_api_token],
    }
    return all(value.strip() for value in needed[channel])


def evaluate_variant_alerts(
    previous: VariantSnapshot | None,
    current: VariantSnapshot,
    settings: TrackerSettings,
    watchlist_by_sku: dict[str, WatchlistEntry],
    db: TrackerDatabase | None = None,
    rules: Sequence[WatchRule] = (),
    is_new_arrival: bool = False,
    has_channels: bool = True,
) -> list[AlertEvent]:
    """Evaluate a single refurbished variant against global, watchlist and watch-rule alerts.

    Without channels, the dashboard's list is where alerts go, so one listed there counts as told.
    """
    if not current.is_on_stock:
        return []

    events: list[AlertEvent] = []
    watch = watchlist_by_sku.get(current.sku.upper())
    if watch and not watch.enabled:
        watch = None
    name, price = current.name, f"${current.effective_price_dollars:,.2f}"
    was = f"${previous.effective_price_dollars:,.2f}" if previous else ""

    msrp_str = f"${current.msrp_dollars:,.2f}" if current.msrp_dollars else "N/A"
    disc_str = (
        f"{current.discount_pct_vs_msrp:.1f}% off MSRP ({current.pct_of_msrp:.1f}% of MSRP)"
        if current.discount_pct_vs_msrp is not None and current.pct_of_msrp is not None
        else "MSRP unknown"
    )
    qty_str = f"{current.available_quantity} in stock" if current.available_quantity > 0 else "In Stock"

    def add(event_type: AlertType, title: str, message: str, open_page: bool = False) -> None:
        events.append(
            AlertEvent(
                event_type=event_type,
                sku=current.sku,
                name=name,
                title=title,
                message=f"{message} • {qty_str}.{_new_costs_less(current)}",
                product_url=current.product_url,
                image_url=current.image_url,
                effective_price_dollars=current.effective_price_dollars,
                msrp_dollars=current.msrp_dollars,
                discount_pct_vs_msrp=current.discount_pct_vs_msrp,
                available_quantity=current.available_quantity,
                previous_price_dollars=previous.effective_price_dollars if previous else None,
                auto_open_browser=open_page or bool(watch and watch.auto_open_browser),
            )
        )

    # 1. Watchlist Restock check
    if watch and watch.notify_on_restock and previous is not None and not previous.is_on_stock:
        add(
            "WATCHLIST_RESTOCK",
            f"🚨 RESTOCK: {name} ({price})",
            f"{name} [{current.sku}] is BACK IN STOCK on NikonUSA! "
            f"Price: {price} (MSRP {msrp_str} • {disc_str})",
        )

    # 2. Watchlist Target Price or Target % Off MSRP check
    price_reported = False
    if watch:
        hit_price = (
            watch.max_price_dollars is not None
            and current.effective_price_dollars <= watch.max_price_dollars
        )
        hit_pct = (
            watch.min_discount_pct_msrp is not None
            and current.discount_pct_vs_msrp is not None
            and current.discount_pct_vs_msrp >= watch.min_discount_pct_msrp
        )
        if hit_price or hit_pct:
            price_reported = True
            reason = (
                f"<= target ${watch.max_price_dollars:,.2f}"
                if hit_price and watch.max_price_dollars is not None
                else f">= {watch.min_discount_pct_msrp:.0f}% off MSRP"
            )
            add(
                "WATCHLIST_PRICE",
                f"🎯 Watchlist Deal: {name} @ {price}",
                f"Watchlisted {name} [{current.sku}] hit your rule ({reason})! "
                f"Now {price} vs {msrp_str} MSRP ({disc_str})",
            )
        elif (
            watch.notify_on_price_drop
            and previous is not None
            and current.refurb_sale_cents < previous.refurb_sale_cents
        ):
            price_reported = True
            drop = (previous.refurb_sale_cents - current.refurb_sale_cents) / 100.0
            add(
                "WATCHLIST_PRICE_DROP",
                f"📉 Watchlist Price Drop: {name} (-${drop:,.2f} -> {price})",
                f"Watchlisted {name} [{current.sku}] dropped from {was} to {price} "
                f"(MSRP {msrp_str} • {disc_str})",
            )

    # 3. Your watch rules. One alert, whichever rules fit.
    fitting = [rule.title for rule in rules if rule.matches(current)]
    if fitting and not price_reported:
        price_reported = True
        add(
            "RULE_MATCH",
            f"🎯 {fitting[0]}: {name} @ {price}",
            f"{name} [{current.sku}] fits your rule: {'; '.join(fitting)}. "
            f"Now {price} vs {msrp_str} MSRP ({disc_str})",
        )

    # 4. Global Sub-50% of MSRP (or custom global_discount_threshold_pct) Hot Deal check
    if price_reported:
        pass
    elif (
        current.discount_pct_vs_msrp is not None
        and current.discount_pct_vs_msrp >= settings.global_discount_threshold_pct
    ):
        add(
            "SUB_50_MSRP",
            f"🔥 {current.discount_pct_vs_msrp:.0f}% OFF MSRP: {name} ({price})",
            f"{name} [{current.sku}] is {current.pct_of_msrp:.1f}% of New MSRP! "
            f"Refurb Sale: {price} | "
            f"New MSRP: {msrp_str} (Save ${current.savings_vs_msrp_dollars or 0:,.2f})",
            open_page=settings.auto_open_browser_on_sub50,
        )

    # 5. Extra Refurbished Flash Sale Drop check
    elif settings.alert_on_any_extra_refurb_sale and previous is not None:
        price_drop_ratio = (
            (previous.refurb_sale_cents - current.refurb_sale_cents) / previous.refurb_sale_cents
            if previous.refurb_sale_cents > 0
            else 0.0
        )
        new_flash_promo = current.is_extra_refurb_sale and not previous.is_extra_refurb_sale
        if price_drop_ratio >= 0.05 or new_flash_promo:
            add(
                "FLASH_SALE_DROP",
                f"⚡ Price Drop: {name} now {price}",
                f"{name} [{current.sku}] dropped from {was} to {price} "
                f"(MSRP {msrp_str} • {disc_str})",
            )

    # 6. Something Nikon never listed before, unless it's in the news already
    if is_new_arrival and settings.alert_on_new_arrivals and not events:
        add(
            "NEW_ARRIVAL",
            f"🆕 New Arrival: {name} ({price})",
            f"{name} [{current.sku}] is refurbished on NikonUSA for the first time. "
            f"Price: {price} (MSRP {msrp_str} • {disc_str})",
        )

    # Deduplicate against recent alerts_log in SQLite
    return [
        event
        for event in events
        if db is None
        or not db.already_alerted(
            event.sku,
            event.event_type,
            event.effective_price_dollars,
            settings.alert_cooldown_minutes,
            include_unheard=not has_channels,
        )
    ]


def _new_costs_less(item: VariantSnapshot) -> str:
    """A warning to end an alert with when buying it brand-new is no dearer."""
    if item.savings_vs_new_dollars is None or item.savings_vs_new_dollars > 0:
        return ""
    costs = "less" if item.savings_vs_new_dollars < 0 else "the same"
    note = ", on back order" if item.new_availability == "backorder" else ""
    return f" Buying it new costs {costs}: ${item.new_retail_dollars or 0:,.2f}{note}."


def _can_show_popups() -> bool:
    """Whether this computer has desktop notifications at all. A server or container doesn't."""
    return sys.platform in ("win32", "darwin") or shutil.which("notify-send") is not None


class Summary(AlertEvent):
    """One message for many alerts, during a sale or after quiet hours."""


class AlertDispatcher:
    """Dispatches AlertEvents across Desktop, ntfy.sh, Discord, Telegram, and Pushover."""

    def __init__(
        self,
        db: TrackerDatabase | None = None,
        sound_debounce_seconds: float = 15.0,
    ) -> None:
        self.db = db
        self.mute_desktop: bool = False
        self.sound_debounce_seconds: float = sound_debounce_seconds
        self._last_sound_at: float = 0.0

    def _should_play_sound(self, settings: TrackerSettings) -> bool:
        """Return True if desktop sound is enabled and hasn't played within sound_debounce_seconds."""
        if not settings.desktop_sound_enabled or self.mute_desktop:
            return False
        now = time.monotonic()
        if self._last_sound_at > 0.0 and (now - self._last_sound_at) < self.sound_debounce_seconds:
            return False
        self._last_sound_at = now
        return True

    async def dispatch_batch(
        self, alerts: list[AlertEvent], settings: TrackerSettings
    ) -> list[AlertEvent]:
        """Send the alerts of one check to every enabled channel and record where each one went."""
        targets = self.targets(settings)
        # Everything waits until it has been sent, so nothing is lost if the tracker stops meanwhile.
        for alert in alerts:
            alert.channels_waiting = list(targets)
            if self.db is not None:
                self.db.log_alert(alert, heard=bool(targets))

        if not self._is_quiet(settings):
            sent = await asyncio.gather(*(self._deliver(t, alerts, settings) for t in targets))
            for target, results in zip(targets, sent, strict=True):
                for alert, ok in zip(alerts, results, strict=True):
                    if ok:
                        alert.channels_waiting.remove(target)
                        self._record(alert, target)

            tabs = [alert for alert in alerts if alert.auto_open_browser and alert.product_url]
            for alert in tabs[: FEW_ALERTS if len(alerts) <= FEW_ALERTS else 1]:
                try:
                    webbrowser.open(alert.product_url)
                    self._record(alert, "browser_open")
                except Exception as exc:
                    logger.warning("Failed to auto-open browser: %s", exc)
        return alerts

    def _record(self, alert: AlertEvent, channel: str) -> None:
        alert.channels_sent.append(channel)
        if self.db is not None and alert.id is not None:
            self.db.record_delivery(alert.id, channel)

    def targets(self, settings: TrackerSettings) -> list[str]:
        """Where alerts go right now."""
        desktop = (
            settings.desktop_notifications_enabled and not self.mute_desktop and _can_show_popups()
        )
        return (["desktop"] if desktop else []) + enabled_channels(settings)

    @staticmethod
    def _is_quiet(settings: TrackerSettings) -> bool:
        return settings.quiet_until(datetime.now().astimezone()) is not None

    async def _deliver(
        self, target: str, alerts: list[AlertEvent], settings: TrackerSettings
    ) -> list[bool]:
        """Send alerts to one target, as one summary if there are many. Returns which got there."""
        if len(alerts) > FEW_ALERTS:
            summary = self._summary(alerts, brief=target == "desktop")
            return [await self._send(target, summary, settings)] * len(alerts)
        return [await self._send(target, alert, settings) for alert in alerts]

    @staticmethod
    def _summary(alerts: list[AlertEvent], brief: bool) -> Summary:
        """Your watchlist and rules first, then the biggest discounts. Brief enough for a popup, or a list."""
        ranked = sorted(
            alerts,
            key=lambda a: (a.event_type not in PERSONAL_ALERTS, -(a.discount_pct_vs_msrp or 0.0)),
        )
        top = ranked[0]
        if brief:
            message = (
                f"Top deal: {top.name} (${top.effective_price_dollars:,.2f}) "
                f"+ {len(alerts) - 1} more deals. Open dashboard to view all."
            )
        else:
            lines = [
                f"• {a.name[:70]}: ${a.effective_price_dollars:,.2f}"
                + (f", {a.discount_pct_vs_msrp:.0f}% off MSRP" if a.discount_pct_vs_msrp else "")
                for a in ranked[:LINES_IN_SUMMARY]
            ]
            if len(ranked) > LINES_IN_SUMMARY:
                lines.append(f"…and {len(ranked) - LINES_IN_SUMMARY} more on the dashboard.")
            message = "\n".join(lines)
        return Summary(
            **{
                **top.model_dump(),
                "title": f"🔥 {len(alerts)} Nikon Refurbished Deals Found!",
                "message": message,
                "product_url": REFURBISHED_PAGE,
                "image_url": "",
            }
        )

    async def send_waiting(
        self, settings: TrackerSettings, news: Sequence[AlertEvent] = ()
    ) -> int:
        """Deliver alerts that didn't get through or were held in quiet hours. Returns how many did now.

        Call it once the check has stored the current stock: an alert is dropped when its item has
        sold out or costs more by now, since a late "back in stock" would be wrong. The same goes
        when the item has since been in the news at another price. `news` is about to be sent.
        """
        if self.db is None or self._is_quiet(settings):
            return 0
        now = datetime.now(timezone.utc)
        prices_in_news = {alert.sku: alert.effective_price_dollars for alert in news}
        waiting: dict[str, list[tuple[AlertEvent, int]]] = {t: [] for t in self.targets(settings)}
        snoozed = self.db.get_snoozes()
        for alert, target, attempts in self.db.due_deliveries(now):
            newest_price = prices_in_news.get(alert.sku) or self.db.latest_alert_price(alert.sku)
            if (
                target in waiting
                and alert.sku not in snoozed
                and alert.effective_price_dollars == newest_price
                and self._still_holds(alert, now)
            ):
                waiting[target].append((alert, attempts))
            else:
                self.db.drop_delivery(alert.id or 0, target)

        results = await asyncio.gather(
            *(
                self._deliver(target, [alert for alert, _ in entries], settings)
                for target, entries in waiting.items()
            )
        )
        for (target, entries), sent in zip(waiting.items(), results, strict=True):
            for (alert, attempts), ok in zip(entries, sent, strict=True):
                if ok:
                    self.db.record_delivery(alert.id or 0, target)
                elif target == "desktop" and attempts + 1 >= POPUP_TRIES:
                    self.db.record_failed_popup(alert.id or 0)
                else:
                    wait = timedelta(minutes=min(LONGEST_WAIT_MINUTES, 2**attempts))
                    self.db.postpone_delivery(alert.id or 0, target, now + wait)
        return sum(map(sum, results))

    def _still_holds(self, alert: AlertEvent, now: datetime) -> bool:
        if self.db is None or now - datetime.fromisoformat(alert.triggered_at) > RETRY_FOR:
            return False
        item = self.db.get_variant(alert.sku)
        return (
            item is not None
            and item.is_on_stock
            and item.effective_price_dollars <= alert.effective_price_dollars
        )

    async def dispatch(self, alert: AlertEvent, settings: TrackerSettings) -> AlertEvent:
        """Send an alert across all enabled channels and record it in the database."""
        return (await self.dispatch_batch([alert], settings))[0]

    async def dispatch_channel(
        self, alert: AlertEvent, settings: TrackerSettings, channel: str = "all"
    ) -> AlertEvent:
        """Send a test alert to one channel, on or off, or to all enabled ones. Tests aren't retried."""
        ch = channel.strip().lower()
        if ch in ("", "all"):
            targets = self.targets(settings)
        elif ch == "desktop" or (ch in _SENDERS and _is_filled_in(ch, settings)):
            targets = [ch]
        else:
            targets = []

        sent = await asyncio.gather(*(self._send(target, alert, settings) for target in targets))
        alert.channels_sent = [target for target, ok in zip(targets, sent, strict=True) if ok]
        if self.db is not None:
            self.db.log_alert(alert)
        return alert

    async def _send(self, channel: str, alert: AlertEvent, settings: TrackerSettings) -> bool:
        send = self._send_desktop if channel == "desktop" else getattr(self, _SENDERS[channel])
        return bool(await send(alert, settings))

    async def _send_desktop(
        self, alert: AlertEvent, settings: TrackerSettings
    ) -> str | None:
        """Show a native notification with a debounced sound on Windows, macOS or Linux."""
        play_sound = self._should_play_sound(settings)
        try:
            await asyncio.to_thread(
                self._send_desktop_sync,
                alert.title,
                alert.message,
                play_sound,
            )
            return "desktop"
        except Exception as exc:
            logger.warning("Desktop notification failed: %s", exc)
            return None

    @staticmethod
    def _send_desktop_sync(title: str, message: str, play_sound: bool) -> None:
        """Show the notification, or raise when this computer didn't take it."""
        if sys.platform == "win32":
            if play_sound:
                try:
                    import winsound

                    winsound.MessageBeep(winsound.MB_ICONEXCLAMATION)
                except Exception:
                    pass
            # Escape single quotes for PowerShell XML toast notification
            safe_title = (
                title.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("'", "''")
            )
            safe_msg = (
                message.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("'", "''")
            )
            ps_script = (
                "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null; "
                "$template = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02); "
                "$xml = New-Object Windows.Data.Xml.Dom.XmlDocument; "
                f"$xml.LoadXml('<toast><visual><binding template=\"ToastText02\"><text id=\"1\">{safe_title}</text><text id=\"2\">{safe_msg}</text></binding></visual></toast>'); "
                "$toast = [Windows.UI.Notifications.ToastNotification]::new($xml); "
                "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('NikonUSA Refurbished Tracker').Show($toast);"
            )
            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            subprocess.run(
                ["powershell", "-NoProfile", "-NonInteractive", "-Command", ps_script],
                capture_output=True,
                timeout=6,
                creationflags=creationflags,
                check=True,
            )
        elif sys.platform == "darwin":
            safe_title = title.replace("\\", "\\\\").replace('"', '\\"')
            safe_msg = message.replace("\\", "\\\\").replace('"', '\\"')
            sound_clause = ' sound name "Glass"' if play_sound else ""
            script = f'display notification "{safe_msg}" with title "{safe_title}"{sound_clause}'
            subprocess.run(["osascript", "-e", script], capture_output=True, timeout=5, check=True)
        else:
            # Comes with most Linux desktops, in the libnotify package. The text may hold markup.
            command = ["notify-send", "--app-name=Nikon Refurb Tracker", "--icon=camera-photo"]
            if play_sound:
                command.append("--hint=string:sound-name:message-new-instant")
            command += ["--", title, html.escape(message, quote=False)]
            subprocess.run(command, capture_output=True, timeout=5, check=True)

    async def _send_ntfy(
        self, alert: AlertEvent, settings: TrackerSettings
    ) -> str | None:
        base = settings.ntfy_server_url.rstrip("/")
        topic = settings.ntfy_topic.strip().lstrip("/")
        url = f"{base}/{topic}"
        headers = {
            # Headers hold only plain text, and none that starts with the space an emoji leaves.
            "Title": alert.title.encode("ascii", "ignore").decode("ascii").strip()
            or "NikonUSA Refurb Deal",
            "Priority": "high" if alert.event_type in ("SUB_50_MSRP", "WATCHLIST_RESTOCK") else "default",
            "Tags": "camera,fire",
            "Click": alert.product_url,
            "Actions": f"view, Open on NikonUSA, {alert.product_url}",
        }
        if settings.ntfy_token.strip():
            headers["Authorization"] = f"Bearer {settings.ntfy_token.strip()}"

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(url, content=alert.message.encode("utf-8"), headers=headers)
                resp.raise_for_status()
            return "ntfy"
        except Exception as exc:
            logger.warning("ntfy notification failed: %s", exc)
            return None

    async def _send_discord(
        self, alert: AlertEvent, settings: TrackerSettings
    ) -> str | None:
        color = 0x10B981 if alert.event_type == "SUB_50_MSRP" else 0xF6D300
        fields = [
            {
                "name": "Refurb Price",
                "value": f"**${alert.effective_price_dollars:,.2f}**",
                "inline": True,
            },
            {
                "name": "Official New MSRP",
                "value": f"${alert.msrp_dollars:,.2f}" if alert.msrp_dollars else "N/A",
                "inline": True,
            },
            {
                "name": "Discount vs MSRP",
                "value": f"**{alert.discount_pct_vs_msrp:.1f}% OFF**"
                if alert.discount_pct_vs_msrp is not None
                else "N/A",
                "inline": True,
            },
            {
                "name": "SKU",
                "value": f"`{alert.sku}`",
                "inline": True,
            },
            {
                "name": "Stock Quantity",
                "value": f"{alert.available_quantity} units",
                "inline": True,
            },
        ]
        if isinstance(alert, Summary):
            fields = []  # They describe one item.
        embed: dict[str, object] = {
            "title": alert.title,
            "url": alert.product_url,
            "description": alert.message,
            "color": color,
            "fields": fields,
            "footer": {"text": "NikonUSA Refurbished Tracker"},
        }
        if alert.image_url:
            embed["thumbnail"] = {"url": alert.image_url}

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(
                    settings.discord_webhook_url.strip(),
                    json={"embeds": [embed]},
                )
                resp.raise_for_status()
            return "discord"
        except Exception as exc:
            logger.warning("Discord webhook notification failed: %s", exc)
            return None

    async def _send_telegram(
        self, alert: AlertEvent, settings: TrackerSettings
    ) -> str | None:
        api_url = f"https://api.telegram.org/bot{settings.telegram_bot_token.strip()}/sendMessage"
        safe_title = html.escape(alert.title)
        safe_msg = html.escape(alert.message)
        safe_url = html.escape(alert.product_url, quote=True)
        text = (
            f"<b>{safe_title}</b>\n\n"
            f"{safe_msg}\n\n"
            f"🔗 <a href=\"{safe_url}\">View on NikonUSA.com</a>"
        )
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(
                    api_url,
                    json={
                        "chat_id": settings.telegram_chat_id.strip(),
                        "text": text,
                        "parse_mode": "HTML",
                        "disable_web_page_preview": False,
                    },
                )
                resp.raise_for_status()
            return "telegram"
        except Exception as exc:
            logger.warning("Telegram notification failed: %s", exc)
            return None

    async def _send_pushover(
        self, alert: AlertEvent, settings: TrackerSettings
    ) -> str | None:
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(
                    "https://api.pushover.net/1/messages.json",
                    data={
                        "token": settings.pushover_api_token.strip(),
                        "user": settings.pushover_user_key.strip(),
                        "title": alert.title,
                        "message": alert.message,
                        "url": alert.product_url,
                        "url_title": "View on NikonUSA",
                        "priority": "1" if alert.event_type == "SUB_50_MSRP" else "0",
                    },
                )
                resp.raise_for_status()
            return "pushover"
        except Exception as exc:
            logger.warning("Pushover notification failed: %s", exc)
            return None


_SENDERS = {
    "ntfy": "_send_ntfy",
    "discord": "_send_discord",
    "telegram": "_send_telegram",
    "pushover": "_send_pushover",
}
