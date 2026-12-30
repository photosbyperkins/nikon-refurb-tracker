# NikonUSA Refurbished Tracker (`nikon-refurb-tracker`)

An open-source real-time deal and restock tracker for **Windows, macOS and Linux**, covering [NikonUSA Refurbished Cameras & Lenses](https://www.nikonusa.com/refurbished-cameras).

Built to catch **sub-50% of MSRP flash sales** and **high-demand camera/lens restocks** (such as refurbished Nikon Z8, Z9, Zf, Z6III, Z50II, and S-Line NIKKOR Z lenses) within seconds.

---

![The Deals page: a scoreboard, filters, and refurbished cameras with their stock, price, price new and discount](docs/deals.png)

<details>
<summary><b>More screenshots</b></summary>

**Watchlist:** items, rules, and when things come back in stock
![The Watchlist page, with a rule for Z lenses under $500 and a grid of restocks by weekday and time](docs/watchlist.png)

**History:** price and stock of one item
![The history of one camera: a price line, stock by day, and its last restocks](docs/history.png)

**On a phone**, in the light theme
<br><img src="docs/phone.png" width="300" alt="The Deals page on a phone, where each item is a card">

The screenshots show sample data.

</details>

---

## Why This Tracker Exists (The "Hidden MSRP" Problem on NikonUSA)

When NikonUSA runs a flash refurbished sale (e.g., *"10% Off Select Refurbished Products"*), their product listing JSON replaces the brand-new price comparison field with the regular refurbished price—showing only `"10% Off"` instead of the true total discount off MSRP. Furthermore, even when no flash sale is running, NikonUSA often compares the refurbished price against the *discounted new street price* rather than the *official brand-new MSRP*.

**How `nikon-refurb-tracker` solves this:**
1. **Direct Next.js JSON Polling**: Queries NikonUSA's `/_next/data/{buildId}/en-US/refurbished-cameras.json?limit=99` endpoint directly (with automatic `buildId` self-healing), scanning the entire refurbished catalog and exact warehouse stock counts in `< 1 second`.
2. **True New-MSRP Resolver**: Automatically maps every refurbished product (`{slug}-refurbished` and `{sku}B`/`{sku}Q`) to its brand-new NikonUSA catalog counterpart (`{slug}` and `{sku}`), extracting and caching the **official Brand-New MSRP** so it can accurately compute **% of MSRP** and immediately flag items priced **$\le 50\%$ of MSRP**.
3. **Out-of-Stock Watchlist Probing**: Directly monitors `/_next/data/{buildId}/en-US/p/{slug}/{sku}/overview.json` for out-of-stock items (like the Nikon Zf `1761Q` or Z8 `1695Q`) that are hidden from Nikon's main refurbished page until the moment inventory drops.

---

## Features

- **Deals at half price or better:** flags any camera, kit or lens at or under 50% of its true brand-new MSRP. You set the threshold.
- **Compared with buying new:** shows what Nikon charges for a new one today, and warns when that's no more than the refurbished price.
- **All-time lows and sales:** marks items at the lowest price seen, and tells you when Nikon runs a storewide sale.
- **Stock and sellout forecasts:** exact warehouse stock, units sold and restocked in the last 24 hours, and how long the rest should last.
- **Filters that fit the gear:** by mount (Z FX, Z DX, F, optics and accessories), category, stock, promo and all-time low, with search (press `/`) and sortable columns.
- **The full catalog:** over 270 refurbished cameras, lenses, adapters, flashes and optics, including the pages Nikon hides when they sell out.
- **Watchlist:** watch any item for a price, a discount, any price drop, or the moment it's back in stock.
- **Rules:** watch everything that fits a description, such as any Z lens under $500, including items Nikon adds later.
- **New arrivals:** an alert when Nikon lists something refurbished for the first time.
- **Restock times:** which days and times items come back, and how long they last.
- **Calm alerts:** a deal is announced once, a big sale comes as one summary, and there are quiet hours and a snooze for each item. An alert that can't be delivered is sent again later, if the deal still stands.
- **Alerts where you want them:** desktop notifications with a chime, [ntfy.sh](https://ntfy.sh), Discord, Telegram and Pushover, each with its own test button.
- **Price and stock history:** a chart and table for every item, by day or by every change.
- **Correct a price in place:** when Nikon's data has no MSRP or the wrong one, type the right one in the table.
- **Yours to keep:** export the deals as CSV, and back up or restore your settings, watchlist, rules and corrected prices as one file.

The dashboard updates live, follows your light or dark theme, and works on a phone, with a keyboard and with a screen reader.

---

## Quick Start

### Option A: 1-Click Standalone Download (No Python Required)

Download the latest precompiled executable from the [**GitHub Releases page**](https://github.com/photosbyperkins/nikon-refurb-tracker/releases/latest):

- **Windows (10/11):** Download **`NikonRefurbTracker-Windows.exe`** and double-click to launch. It starts in your Windows system tray (yellow **`N`** icon) and automatically opens the dashboard at `http://127.0.0.1:8470`.
  - *Note: Because this is a free open-source build without a paid Microsoft certificate, click **More info &rarr; Run anyway** if Windows SmartScreen prompts on first launch.*
- **macOS (Apple Silicon only):** Download **`NikonRefurbTracker-macOS.zip`**, double-click to unzip **`NikonRefurbTracker.app`**, and move it to Applications. The app doesn't run on an Intel Mac: use Option B there.
  - *Note: On first launch, **Right-click (or Ctrl+click) `NikonRefurbTracker.app` &rarr; Open** (or run `xattr -cr NikonRefurbTracker.app` in Terminal) to bypass macOS Gatekeeper for unsigned open-source apps.*

---

### Option B: Run from Python Source

Requires **Python 3.10+**.

```bash
git clone https://github.com/photosbyperkins/nikon-refurb-tracker.git
cd nikon-refurb-tracker
pip install -e ".[dev]"
```

#### Run a Fast Terminal Scan or Browse the Catalog

```bash
# Scan all in-stock NikonUSA refurbished items and resolve true New MSRPs:
nikon-tracker check

# Show only hot deals priced at <= 50% of official New MSRP:
nikon-tracker check --sub50

# Browse or search every known refurbished item, in stock or not:
nikon-tracker catalog --search "Z 8"
nikon-tracker catalog --category "NIKKOR Z"

# Add any SKU or URL to your restock & sub-50% MSRP watchlist:
nikon-tracker watch 1695Q
```

#### Launch the System Tray App & Local Web Dashboard

```bash
nikon-tracker start
```

- Opens the dashboard at **`http://127.0.0.1:8470`** and places a yellow Nikon **`N`** icon in your system tray or menu bar.
- To have it start by itself when you log in, turn on **Start at login** in Settings or in the tray menu.
- On Linux, notifications need the `notify-send` command. Most desktops have it, in a package called `libnotify` or `libnotify-bin`.
- For headless/server mode without a system tray icon:
  ```bash
  nikon-tracker start --headless --no-browser
  ```

- To open the dashboard from another device, set a password and listen on the network. Without the password it refuses to start, because the dashboard shows your settings and tokens.
  ```bash
  NIKON_TRACKER_PASSWORD="something long" nikon-tracker start --headless --host 0.0.0.0
  ```
  Your browser asks for a name and the password; any name works. Over plain `http` the password isn't encrypted, so use this at home or behind a proxy with `https`, and don't open the port to the internet.

---

### Option C: Docker, for a Computer That's Always On

The tracker only finds deals while it runs, so a home server or NAS is a good place for it. This needs Docker with Compose.

```bash
git clone https://github.com/photosbyperkins/nikon-refurb-tracker.git
cd nikon-refurb-tracker
echo 'NIKON_TRACKER_PASSWORD=something long' > .env
docker compose up -d
```

Then open `http://<that computer>:8470`, and set up a phone or chat channel in Settings: a container can't show desktop notifications. For quiet hours in your own time zone, add a line such as `TZ=America/Los_Angeles` to `.env`. Your data stays in the `tracker-data` volume.

To update:
```bash
git pull
docker compose up -d --build
```

---

## Building Standalone Executables Locally (Windows `.exe` / macOS `.app`)

You can also package the tracker locally using PyInstaller:

**Windows (PowerShell):**
```powershell
pyinstaller --noconfirm --onefile --windowed --name "NikonRefurbTracker-Windows" --collect-submodules uvicorn --collect-submodules pystray --add-data "src/nikon_tracker/web/static;nikon_tracker/web/static" --add-data "src/nikon_tracker/data;nikon_tracker/data" src/nikon_tracker/tray.py
```

**macOS (Terminal):**
```bash
pyinstaller --noconfirm --windowed --name "NikonRefurbTracker" --collect-submodules uvicorn --collect-submodules pystray --add-data "src/nikon_tracker/web/static:nikon_tracker/web/static" --add-data "src/nikon_tracker/data:nikon_tracker/data" src/nikon_tracker/tray.py
```

---

## Development

The app is Python. Its dashboard is React and TypeScript in [`frontend/`](frontend), and the built files are committed in `src/nikon_tracker/web/static`, so **you only need Node (22.12 or newer) to change the dashboard**.

**Python:**
```bash
pip install -e ".[dev]"
ruff check src tests scripts frontend/e2e
mypy
pytest --cov
```

**Dashboard** (in `frontend/`):
```bash
npm ci
npm run dev        # Live reload. Needs "nikon-tracker start --headless --no-browser" running too.
npm run check      # Types, lint, format and unit tests.
npx playwright install chromium
npm run test:e2e   # Drives the dashboard in a real browser, offline.
npm run build      # Commit the result: CI fails when it is out of date.
```

After changing a model in `src/nikon_tracker/models.py`, run `python scripts/export_schema.py` and then `npm run types`, so the TypeScript types match.

---

## License

MIT License — see [LICENSE](LICENSE). The bundled fonts, Barlow Condensed and Outfit, are under the [SIL Open Font License](src/nikon_tracker/web/static/licenses). Not affiliated with or endorsed by Nikon Inc.
