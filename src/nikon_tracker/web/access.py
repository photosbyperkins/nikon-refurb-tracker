"""Who may use the dashboard: an optional password, and no requests from other websites."""

from __future__ import annotations

import asyncio
import base64
import binascii
import hmac
import ipaddress
from urllib.parse import urlsplit

from starlette.datastructures import Headers
from starlette.responses import PlainTextResponse
from starlette.types import ASGIApp, Receive, Scope, Send

# Answers without the password, so Docker can tell whether the tracker is up. It reveals nothing else.
HEALTH_PATH = "/healthz"
WRONG_PASSWORD_WAIT_SECONDS = 1.0


class AccessControl:
    """Checks every request before the app sees it."""

    def __init__(self, app: ASGIApp, password: str = "", only_this_computer: bool = False) -> None:
        self.app = app
        self.password = password
        self.only_this_computer = only_this_computer

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        if scope["path"] == HEALTH_PATH:
            await PlainTextResponse("ok")(scope, receive, send)
            return

        headers = Headers(scope=scope)
        if self.password and not await self._has_password(headers):
            response = PlainTextResponse(
                "This tracker needs its password.",
                status_code=401,
                headers={"WWW-Authenticate": 'Basic realm="Nikon Refurb Tracker", charset="UTF-8"'},
            )
            await response(scope, receive, send)
            return
        # A website can point its own name at this computer, and would then pass for the dashboard.
        if self.only_this_computer and not is_this_computer(_host_name(headers.get("host", ""))):
            response = PlainTextResponse(
                "Without a password, this tracker only answers at 127.0.0.1 and localhost.\n"
                "To use another address, set NIKON_TRACKER_PASSWORD.",
                status_code=403,
            )
            await response(scope, receive, send)
            return
        # The browser adds the password by itself, so another website could otherwise use it too.
        if scope["method"] not in ("GET", "HEAD", "OPTIONS") and _is_from_another_site(headers):
            response = PlainTextResponse("Requests from other websites aren’t allowed.", status_code=403)
            await response(scope, receive, send)
            return
        await self.app(scope, receive, send)

    async def _has_password(self, headers: Headers) -> bool:
        scheme, _, encoded = headers.get("authorization", "").partition(" ")
        if scheme.lower() != "basic":
            return False
        try:
            _, _, given = base64.b64decode(encoded, validate=True).partition(b":")
        except (binascii.Error, ValueError):
            return False
        if hmac.compare_digest(given, self.password.encode("utf-8")):
            return True
        await asyncio.sleep(WRONG_PASSWORD_WAIT_SECONDS)  # Guessing should take long.
        return False


def is_this_computer(host: str) -> bool:
    """True if `host` can only mean the computer itself."""
    if host == "localhost" or host.endswith(".localhost"):
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def _host_name(header: str) -> str:
    """A Host header without its port, or the brackets around an IPv6 address."""
    try:
        return urlsplit(f"//{header}").hostname or ""
    except ValueError:
        return ""


def _is_from_another_site(headers: Headers) -> bool:
    site = headers.get("sec-fetch-site")
    if site is not None:
        return site not in ("same-origin", "none")
    # Browsers leave that header out on plain http, except on localhost, but do name the origin.
    origin = headers.get("origin")
    if origin is None:
        return False
    return urlsplit(origin).netloc not in (headers.get("host"), headers.get("x-forwarded-host"))


def basic_auth(password: str) -> dict[str, str]:
    """The header that gives the password, for the tracker's own requests to itself."""
    if not password:
        return {}
    token = base64.b64encode(f"tracker:{password}".encode()).decode("ascii")
    return {"Authorization": f"Basic {token}"}
