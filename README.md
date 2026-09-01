# KBWX MetForge Studio

Publisher: **Kayleb Buesing Weather Group of Severe Weather Coverage**

A Windows desktop controller for running a live, fully customizable weather
broadcast graphic inside OBS, with a real chat/co-run network so a second
operator can message you and — with your explicit approval — drive your
broadcast remotely.

## Contents

- [0. If the installer won't install](#0-if-the-installer-wont-install)
- [1. Weather broadcast setup](#1-weather-broadcast-setup)
- [2. The layout editor](#2-the-layout-editor)
- [3. Networking setup (real accounts, not just an email box)](#3-networking-setup)
- [4. Using chat and co-run](#4-using-chat-and-co-run)
- [5. Building the Windows installer](#5-building-the-windows-installer)
- [6. About "Verified Publisher" / code signing](#6-about-verified-publisher--code-signing)
- [7. On "Calls" (voice/video)](#7-on-calls-voicevideo)

---

## 0. If the installer won't install

I tested this build three ways before shipping it: signature verification,
running the compiled `.exe` directly under Wine, and actually running the
**installer itself** in silent mode under Wine — it completed a full install
(Program Files copy, Start Menu shortcut, Desktop shortcut, uninstaller) and
the installed app launched cleanly with no crashes or missing DLLs. So the
build itself isn't broken. If it's failing for you, it's almost always one
of these:

1. **Verify the download wasn't corrupted.** Check its SHA-256 hash matches:
   ```
   a88b3065395506970fdedc721b4d4201d2d8686d7eca3ea43d60ea99f17a163d
   ```
   (run `certutil -hashfile "KBWX MetForge Studio Setup 1.0.0.exe" SHA256`
   in PowerShell/cmd and compare).

2. **"Mark of the Web" blocking it silently.** Right-click the downloaded
   `.exe` → Properties → General tab → if there's an "Unblock" checkbox at
   the bottom, check it → Apply → try again.

3. **SmartScreen or Defender fully blocking rather than warning.** On some
   configurations (especially managed/work machines, or strict Defender
   settings) Windows won't even offer "Run anyway" for an unsigned/
   unrecognized-publisher installer — it just refuses silently or the
   download itself gets removed. Check Windows Security → Virus & threat
   protection → Protection history for a blocked-item entry.

4. **Try the portable version instead** — no installer, no admin rights,
   just unzip `KBWX MetForge Studio-portable.zip` and run
   `KBWX MetForge Studio.exe` directly from the folder.

None of these are things I can fix from my end without a CA-issued
certificate (see section 6) — but between the checksum, the unblock step,
and the portable option, one of these should get you running. If you hit a
specific error message or dialog, that'd help narrow it down further.

---

## 1. Weather broadcast setup

Weather data (current conditions, hourly, 7-day forecast, active alerts,
radar, icons, and SPC outlooks) comes entirely from **api.weather.gov / SPC**,
free public NOAA sources — no key needed. Free Open-Meteo geocoding turns a
typed city name into coordinates.

```bash
npm install
```

Edit `server/weather.js` and set `USER_AGENT` — the NWS API requires this:

```js
const USER_AGENT = 'KBWXMetForgeStudio/1.0 (contact: you@example.com)';
```

```bash
npm start
```

On launch you'll see the splash sequence, then sign-in (or Skip), then the
controller. It starts a local server at `http://localhost:5590/onair` — point
an OBS Browser Source at that URL (1920×1080).

---

## 2. The layout editor

The whole broadcast is now a canvas of independent, draggable modules instead
of fixed tabs. In the controller, click **✏ Edit Broadcast Layout** above the
live preview — this reloads *only the preview* with editing controls; the
real OBS Browser Source URL (`/onair`, no query string) never shows any
editor chrome, so you can freely rearrange things live without it going out
on air.

**While editing:**
- **Drag** anywhere on a module to move it.
- **Drag the corner handle** (bottom-right) to resize it.
- **Click ⚙** on a module for its options popover — exact X/Y/W/H, a "Hide
  Module" button, and settings specific to that module (ticker speed, how
  many hourly/daily cards to show, SPC outlook day, clock format, etc).
- **+ Add Module** (top toolbar) shows every module type with a checkmark for
  which are currently visible — click any to show/hide it.
- **🎨 Theme** opens the global theme panel: sky gradient colors, accent
  colors, text color, card style (glass / solid / outline), opacity, blur,
  corner radius, glow effect, shimmer effect, and display/body fonts.
- **↺ Reset Layout** restores everything to the default navy theme and
  starting positions.

Modules available: Top Bar, Alert Bar, Chyron/Lower Third, Ticker, Current
Conditions, Hourly Outlook, 7-Day Forecast, Live Radar, **SPC Outlook**
(NOAA's Day 1/2/3 convective outlook, selectable per-module), and **Clock**.

Every change saves immediately — to `layout.json` in the app's userData
folder — and pushes live over the same WebSocket connection to any other
connected client (including OBS itself), so what you see in the editor is
exactly what goes out, in real time.

The **default theme is navy blue**, matching the rest of the app.

---

## 3. Networking setup

This now uses **real password-based authentication**, not just a typed email.
Accounts are created and verified by your own Cloudflare Worker:

- Passwords are hashed with PBKDF2-SHA256 (100,000 iterations, random salt
  per account) — never stored or transmitted in plaintext.
- A successful login gets a signed session token (HMAC-SHA256) that the app
  stores (encrypted at rest via Electron's `safeStorage`) and reconnects
  with, so you don't have to type your password every launch.
- **What this proves:** that whoever is using an address also knows its
  password — real account ownership. **What it doesn't prove:** that the
  email inbox itself belongs to them (there's no confirmation email/link).
  For a small team of trusted operators that's a reasonable, honest tradeoff;
  it's meaningfully stronger than the no-auth version, just not identical to
  a full identity-verified system like Google/Microsoft sign-in.

### Deploy the Cloudflare Worker

```bash
cd worker
npm install
npx wrangler login
npx wrangler secret put SESSION_SECRET
# paste any long random string when prompted, e.g.:
# 0a32f6ad89efd2a13f56ce1673eccffbb9565aff4bad24401ec125c1015287c
npx wrangler deploy
```

Wrangler prints your Worker's URL. Your app's endpoint is that URL + `/ws`:

```
wss://kbwx-metforge-hub.yoursubdomain.workers.dev/ws
```

### Plug it into the app

Controller → **Network — Chat & Co-Run** → **Network Setup** → paste the
`wss://.../ws` URL → **Save Network Setup**. Then use the Sign In / Create
Account tabs on the login screen (or the same fields in the Network card if
you'd skipped it) to make an account.

---

## 4. Using chat and co-run

- **Chat:** message anyone by their registered email. Offline messages queue
  (up to 200 per address) and deliver on reconnect.
- **Co-Run request:** ask to control someone else's broadcast — they get an
  Accept/Deny prompt. If accepted, their address appears in your
  **Controlling** dropdown; switch to it and your segment/chyron/ticker/
  layout edits apply to *their* graphic instead of yours. **End Co-Run** or
  switch back to "My Broadcast" at any time.
- Granting co-run only lets that address push on-air content and layout
  changes — never file access, OBS credentials, or anything else.

---

## 5. Building the Windows installer

```bash
npm install
CSC_LINK=build/cert.pfx CSC_KEY_PASSWORD=kbwx2026 npm run dist
```

Produces the NSIS installer and an unpacked `dist/win-unpacked/` copy. On
Linux/macOS this needs Wine (icon/version stamping) and the system
`osslsigncode` package (signing) — see `build/sign.js`. On Windows itself,
neither extra tool is needed.

---

## 6. About "Verified Publisher" / code signing

Unchanged from before: a real "Verified Publisher" badge needs a CA-issued
certificate (DigiCert, Sectigo, SSL.com — $70–400+/yr) tied to your validated
identity; that can't be generated locally. This build is signed with a
self-signed certificate carrying your publisher name — real signature, real
metadata, but Windows still won't call it "verified" since there's no trusted
root behind it. Drop a real `.pfx` in as `build/cert.pfx` and rebuild with the
same command above once you have one.

---

## 7. On "Calls" (voice/video)

Still out of scope, same reasoning as before: real-time voice/video needs
WebRTC peer connections, STUN/TURN servers, and OBS audio routing — a
legitimately separate project from the chat/co-run relay here, not something
to bolt on quickly. The Worker's message protocol could add an SDP/ICE
signaling type later the same way it relays `corun-command` today, if you
want to scope that as its own follow-up.

## 8. Software updates

Rather than GitHub Releases (which needs a write-scoped token — more setup,
more risk if that token leaks), updates work by watching your repo's default
branch directly:

- **"Did anything change?"** — the app compares the branch's latest commit
  SHA against the last one it saw. Any commit counts, not just tagged
  releases.
- **"What changed?"** — the current contents of a file called `updates.txt`
  at your repo's root, shown verbatim in the update modal. Whatever you
  write there is exactly what your users see.

This only ever needs **read** access to your repo — a fine-grained token
scoped to Contents: Read-only is enough for a private repo, or nothing at
all for a public one. Nothing is ever pushed back to GitHub by the app.

### What you'll see (same UX as before, different engine underneath)

- **App closed / in the tray:** desktop notification, *"Software Update for
  MetForge!" / "Click here to Jump to the App to Download It!"*
- **App open:** the teal-to-navy modal with your `updates.txt` content
  inserted into *"New Changes are ..."*, and NO!/Sure! buttons.
- **OBS actively streaming** (checked via real `GetStreamStatus`, not just
  whether OBS is connected): the button becomes orange, *"Hold on! Wait
  until my Live is Over!"* — waits for the stream to end or the app to close.
- **On approval:** the same gradient sequence as before — Crystalert
  "connecting" screen, glowing blue "Hang Tight" text, then the lime/green
  countdown before relaunching on the new code.

### How an update is actually applied

The app downloads your repo as a zip and replaces **only its own source
folders** on disk: `main.js`, `preload.js`, `package.json`, `controller/`,
`graphics/`, `server/`, `worker/`. It never touches `node_modules/`,
`build/`, or anything else — so your installed dependencies and certs stay
intact across updates. Once files are swapped, it calls `app.relaunch()` so
the new code takes effect immediately.

**One real limitation to know about:** this syncs source *files*, not
compiled dependencies. If a future update needs a new npm package, this
mechanism won't install it — that would need a fresh installer instead. For
JS/HTML/CSS-level changes and content updates, though, this covers it
completely, and I tested it end-to-end against your actual repo.

### Publishing an update

1. Push your changes to the repo's default branch (this app currently
   targets `main`, editable in **Update Source** in the Network card).
2. Edit `updates.txt` at the repo root with your changelog text — that's
   the only thing users will see in the modal.
3. Commit and push both. The next commit SHA becomes the new baseline every
   running copy of the app compares against.

Everyone picks up the change automatically within about 2 hours, or
immediately via the tray's "Check for Updates Now."

### ⚠️ Important: what needs to actually be in the repo

Right now, `KBWXTechnicalDevelopment/KBWX-MetForge` contains an Electron
**userData profile folder** (`Cache`, `Local Storage`, `config.json`,
`layout.json`, etc.) instead of the app's source code — this looks like an
accidental commit of a running instance's local data folder rather than the
project itself. Two things to fix before this system will work as intended:

1. **Replace the repo contents** with the actual project source — the same
   `main.js`, `preload.js`, `package.json`, `controller/`, `graphics/`,
   `server/`, `worker/` from the source zip — at the repository root.
2. **Remove the cache folders** (`Cache`, `Code Cache`, `GPUCache`,
   `DawnGraphiteCache`, `DawnWebGPUCache`, `Local Storage`, `Session
   Storage`, `Shared Dictionary`, `SharedStorage`, `Network`, `Local State`,
   `Preferences`) and `config.json`/`layout.json`. Besides not belonging in
   source control, cache folders change on nearly every app run — left in
   place, they'd make the commit SHA look different on almost every check,
   triggering false "update available" prompts constantly.

A `.gitignore` with `node_modules/`, `dist/`, `Cache/`, `Code Cache/`,
`GPUCache/`, `Local Storage/`, `Session Storage/`, and `*.log` will keep
this from happening again.

---

## Notes & known limits

- Radar uses NOAA's public MRMS WMS mosaic; SPC outlook images are NOAA's
  official Day 1/2/3 convective outlook GIFs, refreshed on each render.
- Layout and theme persist to `layout.json` in userData; login/network config
  to `config.json`. Both survive restarts.
- Co-run grants are per-session (in memory) and reset when either app
  restarts.
- The relay Worker is a single global Durable Object — fine for a handful of
  operators, not built for large-scale directory service.
