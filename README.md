> [!NOTE]
> **Seerr Discover fork.** This fork adds **Seerr Discover rows** to the StreamFlix home screen: *Trending Now*, *Popular Movies to Request* and *Popular Series to Request* — the same lists Seerr shows, including titles that are not in your library yet. Movies can be requested with one click, series open the season picker, and titles that are already available are hidden. Admins can switch the rows off under **Plugin settings → Seerr → Show Seerr Discover rows**; every profile can hide or reorder them like any other home row.
>
> **Install this fork:** in Jellyfin, open **Dashboard → Plugins → Repositories**, remove the upstream StreamFlix repository if present, and add
> `https://raw.githubusercontent.com/<your-github-user>/<your-fork-name>/main/manifest.json`.
> The `Build Jellyfin Plugin & Update Repository Manifest` workflow builds all three Jellyfin targets, publishes a GitHub Release and updates `manifest.json` on every push to `main`.
>
> **Android TV / Google TV:** every release also carries `StreamFlix-TV.apk`, a full-screen remote-friendly shell that runs this StreamFlix UI on the TV (the official Jellyfin Android TV app is native and cannot show web plugins). See [`android-tv/README.md`](android-tv/README.md).
>
> **Samsung Smart TVs (Tizen):** every release also carries `StreamFlix-TV.wgt`, a full-screen Samsung TV app for this StreamFlix UI (the official Jellyfin Tizen app bundles its own web client and cannot show web plugins). See [`tizen/README.md`](tizen/README.md).

<div align="center">

# StreamFlix for Jellyfin

**A zero-flash cinema streaming platform for self-hosted Jellyfin (`10.9` – `12.x`) — featuring Household SSO (`OIDC`, `Google`, `Scan with Phone`), real Jellyfin user profiles with custom photo avatars, synchronized Watch Together rooms, Temporary QR Guest Passes, keyless Seerr media requests, and a toggleable Custom Client REST API (`/StreamFlix/Api/v1`).**

[![Release](https://img.shields.io/github/v/release/streamflix-dev/jellyfin-streamflix?style=flat-square&label=release&color=E50914)](https://github.com/streamflix-dev/jellyfin-streamflix/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/streamflix-dev/jellyfin-streamflix/ci-dev.yml?branch=dev&style=flat-square&label=CI%20%283%20ABIs%20%2B%20Tests%29)](https://github.com/streamflix-dev/jellyfin-streamflix/actions/workflows/ci-dev.yml)
[![CodeQL](https://img.shields.io/github/actions/workflow/status/streamflix-dev/jellyfin-streamflix/codeql.yml?branch=main&style=flat-square&label=CodeQL%20Security)](https://github.com/streamflix-dev/jellyfin-streamflix/actions/workflows/codeql.yml)
[![Downloads](https://img.shields.io/github/downloads/streamflix-dev/jellyfin-streamflix/total?style=flat-square&label=downloads&color=46d369)](https://github.com/streamflix-dev/jellyfin-streamflix/releases)
[![Jellyfin](https://img.shields.io/badge/Jellyfin-10.9%20%E2%80%93%2012.x-00A4DC?style=flat-square)](manifest.json)
[![.NET](https://img.shields.io/badge/.NET-8.0%20%7C%209.0%20%7C%2010.0-512BD4?style=flat-square)](Jellyfin.Plugin.StreamFlix/Jellyfin.Plugin.StreamFlix.csproj)
[![GitHub Wiki](https://img.shields.io/badge/GitHub%20Wiki-Docs%20%26%20Client%20API-9be4ff?style=flat-square)](https://github.com/streamflix-dev/jellyfin-streamflix/wiki)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg?style=flat-square)](LICENSE)

Runs entirely inside your existing Jellyfin server (root `/` or any `/jellyfin` subpath) — zero sidecar containers, external databases, or manual HTML file edits required.

**[GitHub Wiki](https://github.com/streamflix-dev/jellyfin-streamflix/wiki)** · **[Custom Client API (`v1`)](https://github.com/streamflix-dev/jellyfin-streamflix/wiki/Custom-Client-API)** · **[Security Architecture](https://github.com/streamflix-dev/jellyfin-streamflix/wiki/Security-Architecture)** · **[Reverse Proxy & `fail2ban`](https://github.com/streamflix-dev/jellyfin-streamflix/wiki/Reverse-Proxy-and-Fail2Ban)** · **[`SF-*` Error Codes](https://github.com/streamflix-dev/jellyfin-streamflix/wiki/Error-Codes)** · **[Changelog](CHANGELOG.md)**

</div>

> [!NOTE]
> **StreamFlix `1.0` Stable (`v1.0.2` / `1.0.2.0`):** Available now on the `main` stable repository channel for Jellyfin `10.9.x`, `10.10.x`, `10.11.x`, and `12.x`. Release packages include `SHA256SUMS.txt` and GitHub Sigstore build provenance attestations.

---

## Quick Install & Compatibility

### 1. Add the Plugin Repository in Jellyfin
Open **Jellyfin Dashboard → Plugins → Repositories → `+`**, paste your preferred channel URL, install **StreamFlix** from the **Catalog**, and **restart Jellyfin**:

- **Stable Channel (`main`):**
  ```text
  https://raw.githubusercontent.com/streamflix-dev/jellyfin-streamflix/main/manifest.json
  ```
- **Development Channel (`dev`):**
  ```text
  https://raw.githubusercontent.com/streamflix-dev/jellyfin-streamflix/dev/manifest.json
  ```

### 2. Supported Server & Client Matrix

| Jellyfin Server | Target ABI | Runtime | Package |
| :--- | :--- | :--- | :--- |
| **12.x** | `12.0.0.0` | .NET 10.0 | `Jellyfin.Plugin.StreamFlix_12.0.0.zip` |
| **10.11.x** | `10.11.0.0` | .NET 9.0 | `Jellyfin.Plugin.StreamFlix_10.11.0.zip` |
| **10.9.x – 10.10.x** | `10.9.0.0` / `10.10.0.0` | .NET 8.0 | `Jellyfin.Plugin.StreamFlix_10.9.0.zip` |

> [!IMPORTANT]
> **Desktop Client Requirement (`Jellyfin Media Player 2.0+`):** On Windows, macOS, and Linux desktops, you **must use Jellyfin Media Player `2.0+` (Jellyfin Desktop)**. Legacy `1.x` releases (`1.12.0` and earlier) ship an outdated Qt 5 `QtWebEngine` (`Chromium 83/87`) and load bundled local HTML instead of your server's live StreamFlix interface.

---

## Showcase

<table>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/v09-oidc-login.gif" alt="StreamFlix 1.0 End-to-End OIDC Sign-In Walkthrough" />
      <br />
      <sub><b>Live Walkthrough: End-to-End OIDC Sign-In Flow</b> — Household Sign-In Gate &rarr; OpenID Connect provider &rarr; Who's Watching? &rarr; StreamFlix 1.0 Cinema Hub</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/home-hero.jpg" alt="StreamFlix 1.0 Home and Hero Billboard" />
      <br />
      <sub><b>1. StreamFlix 1.0 Cinema Hub &amp; Hero Billboard</b> — Full-bleed featured billboard with live story progress, frosted navigation, Continue Watching management &amp; Top 10 Today</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v09-profile-picker.jpg" alt="StreamFlix Who's Watching Profile Picker with Custom Photo Avatars" />
      <br />
      <sub><b>2. Who's Watching?</b> — Real Jellyfin user profiles with custom uploaded photo avatars, emoji badges, Kids mode &amp; SSO/PIN locks</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v10-command-palette.jpg" alt="StreamFlix Universal Ctrl+K Command Palette" />
      <br />
      <sub><b>3. Universal <code>Ctrl+K</code> Command Palette</b> — Instant keyboard jump to titles, profiles, Watch Together, Media Requests &amp; shortcuts (<code>?</code>)</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v10-seerr-request-modal.jpg" alt="StreamFlix Keyless Seerr Multi-Season Request Modal" />
      <br />
      <sub><b>4. Keyless Seerr Media Requests</b> — Search &amp; request movies or multi-season TV series with pinned action bar, 4K/HD server picker &amp; live Ready notifications</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/player-controls.jpg" alt="StreamFlix Cinema Video Player OSD with Skip Intro, Speed and Sleep Timer" />
      <br />
      <sub><b>5. Cinema Video Player OSD</b> — Unified Skip Intro/Recap/Credits pill, <code>0.75&times;&ndash;2&times;</code> playback speed, Sleep Timer, Picture-in-Picture &amp; Chapters drawer</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/v09-admin-console.jpg" alt="StreamFlix Calm 7-Tab Admin Console" />
      <br />
      <sub><b>6. Calm 7-Tab Admin Console</b> — Progressive-disclosure settings, 60-second Setup Wizard, 11-Point Health Doctor &amp; Custom Client API v1 controls</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>Expand Full 21-Screenshot Interactive Tour (Mobile Dock, Custom Client API, Franchise Timelines, SSO, Kids Mode &amp; More)</b></summary>
<br />
<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v10-phone-qr-signin.jpg" alt="StreamFlix Scan with Phone Instant QR Sign-In" />
      <br />
      <sub><b>Scan with Phone QR Pairing</b> — One-tap smartphone camera unlock for TVs, browsers &amp; desktop apps</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/edit-profile.jpg" alt="StreamFlix 3-Tab Profile Configurator" />
      <br />
      <sub><b>3-Tab Profile Configurator</b> — Upload custom photo avatars, configure Auto-Skip Intros/Recaps, PINs, SSO locks &amp; Kids Bedtime</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v10-collection-showcase.jpg" alt="StreamFlix Franchise Collection Showcase" />
      <br />
      <sub><b>Franchise Collection Showcase</b> — Chronological film timelines, watched completion percentage, total runtime &amp; 1-click Continue</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/title-details.jpg" alt="StreamFlix 2-Column Editorial Title Details Modal" />
      <br />
      <sub><b>2-Column Editorial Title Details</b> — Monochrome 4K/DV/Atmos/CC badges, inline trailers, cast links &amp; episode browser</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v09-account-menu.jpg" alt="StreamFlix Account Menu with Seerr Ready Badge" />
      <br />
      <sub><b>Account Pill Menu</b> — Instant profile switching, <i>Ready</i> request badge, Watch Together, Guest Passes &amp; Quick Connect</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v099-user-settings.jpg" alt="StreamFlix User Settings Hub with Inline UI Size Switcher" />
      <br />
      <sub><b>User Settings Hub</b> — Inline 1-click <code>Standard | Large</code> UI Size pills, synced visual themes &amp; GitHub Wiki diagnostics</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v099-visual-presets.jpg" alt="StreamFlix Visual Presets and Glass Audio Mini-Player" />
      <br />
      <sub><b>4 Visual Presets &amp; Audio Mini-Player</b> — <i>Netflix Classic</i>, <i>OLED Pure Black</i>, <i>Cinema Frosted Glass</i> &amp; <i>Prime Midnight Slate</i> plus persistent music bar</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/top-10-row.jpg" alt="StreamFlix Top 10 Today Carousel" />
      <br />
      <sub><b>Top 10 Today Carousel</b> — Server-wide engagement rankings with oversized outlined rank numerals</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v09-watch-together.jpg" alt="StreamFlix Watch Together Live Room" />
      <br />
      <sub><b>Watch Together Live Room</b> — Server-synced playback, drift correction, host lock &amp; 6-hour Guest Party combo links</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v09-guest-passes-qr.jpg" alt="StreamFlix Temporary QR Guest Passes" />
      <br />
      <sub><b>Temporary QR Guest Passes</b> — Expiring, device-capped SVG QR passes locked to a single non-admin viewer profile</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v09-kids-mode.jpg" alt="StreamFlix Dedicated Kids Mode" />
      <br />
      <sub><b>Dedicated Kids Mode</b> — Curated Kids World bubbles, server-enforced Bedtime schedule &amp; Adult PIN exit lock</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v09-mobile-showcase.jpg" alt="StreamFlix Mobile Floating Dock and Phone Account Sheet" />
      <br />
      <sub><b>Mobile Dock &amp; Phone Sheet</b> — Spring-animated floating bottom dock, 3-up touch carousels &amp; edge-to-edge account sheet</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v10-client-api-and-proxy.jpg" alt="StreamFlix Custom Client API v1 Admin Controls" />
      <br />
      <sub><b>Custom Client API (<code>/StreamFlix/Api/v1</code>)</b> — Master switch, 6 granular capability scopes &amp; strict opt-in CORS allowlist</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/v10-health-and-backup.jpg" alt="StreamFlix 11-Point Health Check and Proxy Config Generator" />
      <br />
      <sub><b>11-Point Health Doctor &amp; Proxy Generator</b> — Subpath/HTTPS/password checks (<code>SF-HC-01</code>–<code>11</code>), Nginx/Caddy/Traefik/<code>fail2ban</code> generator &amp; JSON backup</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/v10-setup-wizard.jpg" alt="StreamFlix 60-Second Guided Setup Wizard" />
      <br />
      <sub><b>60-Second Guided First-Run Setup Wizard</b> — Configure brand, visual theme, household SSO &amp; profiles in 4 calm steps</sub>
    </td>
  </tr>
</table>
</details>

<p align="center">
  <sub>Showcase media courtesy of <a href="https://studio.blender.org/films/">Blender Studio Open Movies</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>) — <i>Charge</i>, <i>Tears of Steel</i>, <i>Sintel</i>, <i>Cosmos Laundromat</i>, <i>Spring</i> &amp; <i>Sprite Fright</i> (&copy; Blender Foundation). All screenshots are captured directly from a real Chromium browser running StreamFlix.</sub>
</p>

---

## Core Capabilities at a Glance

| Pillar | Highlights |
| :--- | :--- |
| **Cinema Discovery & UI** | Zero-flash `IStartupFilter` boot curtain · Billboard Hero with muted trailer previews · Hybrid/touchscreen-safe Hover Video Previews · `Ctrl+K` Command Palette & `?` shortcut guide · Franchise Collection timelines (`BoxSet`) & admin **Add to Collection** · My List filters & batch *Manage Continue Watching* · 4 Visual Presets · `Standard` & `Large` UI Sizes · 14 UI Languages |
| **Cinema Player, TV & Cast** | Unified **Skip Intro / Recap / Credits** (`MediaSegments` + Intro Skipper + Chapters) · Per-profile **Auto-Skip** with 4.5s `Undo` toast · Slide-in **Episodes & Chapters** drawer · `0.75×`–`2×` Speed, **Sleep Timer** (`15m`/`30m`/`60m`/`End of Ep`) & **PiP** · **Remote Casting / Play on Device** (Google Cast & Jellyfin MPV Shim compatibility with live remote control bar) · **LG webOS & Smart TV** overscan OSD & video transparency · Persistent frosted-glass **Music & Audiobook Mini-Player** |
| **Household SSO & Profiles** | **Custom OIDC (`PKCE`)** (`Pocket ID`, `Authentik`, `Authelia`, `Keycloak`) · **Google OAuth 2.0** · **Scan with Phone** QR pairing (with automatic tab close) · **TV Sign-In Gate** (Scan with Phone, opt-in Jellyfin **Quick Connect**, and optional Jellyfin password) · **Multi-Server & JMP Server Switching** (`serverId`-isolated sessions) · LAN & Tailscale (`100.64.0.0/10`) auto-bypass · Real Jellyfin User per profile with library-scoped artwork · **Custom Photo Avatars** (magic-byte validated binary storage & scoped HMAC tokens) · PBKDF2-SHA256 (`210k`) PINs · Kids Mode + server-enforced Bedtime Lock |
| **Social & Guest Access** | Server-authoritative **Watch Together** sync rooms (host lock, drift correction, same-screen Co-Watching, single universal combo QR invites & automatic episode transitions) · **Movie-Scoped Watch Party & Temporary SVG QR Guest Passes** (auto-provisioned hidden external `Guest` account, 2-hour idle / active-movie extension / immediate post-movie teardown, and server-side route scoping) · Optional **Live TV** hub with 3-hour inline EPG & 1-click DVR |
| **Keyless Seerr Requests** | Search TMDB & request Movies or multi-season TV Series directly inside StreamFlix without exposing your Seerr API key · 4K / HD Radarr & Sonarr server selection · Rolling 7-day per-profile request quotas · Live download progress & `"N Ready"` header notification badge |
| **Custom Client API (`v1`)** | 24 authenticated REST endpoints under **`/StreamFlix/Api/v1/*`** for native Apple TV, Android TV, iOS, Android, Roku, Kodi, MPV & Electron apps — covering QR Pairing, OIDC PKCE Relay, Guest Passes, Intro Skipper-compatible Segments, Discovery, Watch Together & Keyless Seerr |

---

## Custom Client API (`/StreamFlix/Api/v1`) & GitHub Wiki

StreamFlix ships a calm, progressive-disclosure Admin Console alongside comprehensive developer and sysadmin documentation in the **[Official GitHub Wiki](https://github.com/streamflix-dev/jellyfin-streamflix/wiki)**:

- **[Custom Client API (`v1`) Developer Guide](https://github.com/streamflix-dev/jellyfin-streamflix/wiki/Custom-Client-API):** Complete endpoint reference (`/Auth/*`, `/Profiles/*`, `/Items/{id}/Segments` with Intro Skipper compatibility, `/Discovery/*`, `/WatchParty/*`, `/Seerr/*`), authentication headers (`X-Emby-Token` & `X-StreamFlix-Session`), scope switches, and `curl` / Swift / Kotlin / TypeScript examples.
- **[Security Architecture](https://github.com/streamflix-dev/jellyfin-streamflix/wiki/Security-Architecture):** How HMAC-SHA256 `v1` tokens, O(1) revocation epochs, PBKDF2-SHA256 PINs, `StreamFlixSameOriginGuardAttribute` (zero wildcard CORS), SSRF guards, and magic-byte avatar checks protect your server.
- **[Authentication, SSO & Guest Passes](https://github.com/streamflix-dev/jellyfin-streamflix/wiki/Authentication-and-SSO):** Step-by-step guides for Pocket ID, Authentik, Authelia, Keycloak, Google Cloud OAuth, and Scan-with-Phone QR pairing.
- **[Reverse Proxy & `fail2ban` Hardening](https://github.com/streamflix-dev/jellyfin-streamflix/wiki/Reverse-Proxy-and-Fail2Ban):** Ready-to-use Caddy, Nginx, Traefik, `/jellyfin` subpath, and `fail2ban` configurations (also available offline via the built-in **Proxy & `fail2ban` Config Generator** in **System & Backup**).
- **[Configuration Guide](https://github.com/streamflix-dev/jellyfin-streamflix/wiki/Configuration-Guide):** Walkthrough of all 7 Admin Console tabs, progressive-disclosure `<details>` drawers, and viewer customization.
- **[`SF-*` Error Code Reference](https://github.com/streamflix-dev/jellyfin-streamflix/wiki/Error-Codes):** Full diagnostic guide for every `SF-*` code emitted across Web, Desktop, and Custom Client APIs.

---

## Building & Testing from Source

```bash
# Build all three Jellyfin server ABIs
dotnet build Jellyfin.Plugin.StreamFlix/Jellyfin.Plugin.StreamFlix.csproj -c Release -p:JellyfinTarget=jf12     # Jellyfin 12.x        (.NET 10.0)
dotnet build Jellyfin.Plugin.StreamFlix/Jellyfin.Plugin.StreamFlix.csproj -c Release -p:JellyfinTarget=jf1011   # Jellyfin 10.11.x     (.NET 9.0)
dotnet build Jellyfin.Plugin.StreamFlix/Jellyfin.Plugin.StreamFlix.csproj -c Release -p:JellyfinTarget=jf109    # Jellyfin 10.9/10.10  (.NET 8.0)

# Run backend xUnit suite + frontend/API smoke tests
dotnet test Jellyfin.Plugin.StreamFlix.Tests/Jellyfin.Plugin.StreamFlix.Tests.csproj -c Release
node tests/smoke-ui-state.mjs
```

### Repository Structure

```text
Jellyfin.Plugin.StreamFlix/
├── Configuration/
│   ├── PluginConfiguration.cs                     # Strongly-typed XML + atomic shadow-backup config model
│   ├── configPage.html                            # 7-tab Admin Console & Setup Wizard HTML shell (MSBuild-assembled)
│   ├── configPage.css                             # Admin Console stylesheet
│   └── js/                                        # 01..04 modular Admin Console scripts (concatenated via MSBuild)
├── Controllers/
│   ├── StreamFlixController.cs                    # Core config, session, security headers & asset endpoints
│   ├── StreamFlixController.Auth.cs               # HMAC-SHA256 tokens, Google OAuth, Quick Connect & Admin Elevation
│   ├── StreamFlixController.Pairing.cs            # Scan-with-Phone QR device pairing endpoints
│   ├── StreamFlixController.OidcAndRelay.cs       # Custom OpenID Connect (PKCE) & Desktop/Mobile Relay views
│   ├── StreamFlixController.ClientApi.cs          # /StreamFlix/Api/v1/* Custom Client REST API (24 endpoints, 6 scopes)
│   ├── StreamFlixController.DevicesAndSessions.cs # Active devices, global revocation & session diagnostics
│   ├── StreamFlixController.GuestPasses.cs        # Temporary SVG QR Guest Passes & profile-locked sessions
│   ├── StreamFlixController.HubBootstrap.cs       # Single-roundtrip Cinema Hub bootstrap, 11-Point Health Check & Backup
│   ├── StreamFlixController.Profiles.cs           # Profile CRUD, activation, PBKDF2 PINs & Bedtime Lock
│   ├── StreamFlixController.AvatarsAndPrefs.cs    # Binary photo avatars (HMAC tokens) & synced UI preferences
│   ├── StreamFlixController.SeerrAndShowcase.cs   # Keyless Seerr / Jellyseerr proxy, 7-day quotas & Collection Showcase
│   ├── StreamFlixController.Trailers.cs           # Cached local & YouTube trailer resolver + embed relay
│   ├── StreamFlixController.WatchParty.cs         # Server-authoritative Watch Together, Co-Watching & QR invite endpoints
│   └── StreamFlixDtos.cs                          # Request & response DTO contracts
├── Services/
│   ├── JellyfinCompat*.cs                         # 3 partial files: Multi-ABI reflection layer (10.9 / 10.10 / 10.11 / 12.0)
│   ├── StreamFlixErrorCodes.cs                    # Structured SF-* error catalog & Same-Origin/CORS security filter
│   ├── StreamFlixOidcService.cs                   # OpenID Connect discovery, PKCE & JWKS token verification
│   ├── StreamFlixQrCode.cs                        # Zero-dependency ISO/IEC 18004 local SVG QR code encoder
│   ├── StreamFlixSeerrService*.cs                 # 3 partial files: Bounded-cache Seerr / Radarr / Sonarr client
│   ├── StreamFlixSessionService.cs                # HMAC-SHA256 sessions, PBKDF2 PINs, SSRF socket guard & fail2ban
│   ├── StreamFlixStartupFilter.cs                 # Zero-flash IStartupFilter boot curtain, Quick Connect guard & ETag
│   ├── StreamFlixStartupTask.cs                   # Scheduled startup maintenance task
│   ├── StreamFlixTvPairService.cs                 # TV QR pairing state & global guess-rate cap
│   └── StreamFlixWatchPartyService.cs             # Monotonic Watch Together room & timeline state machine
├── Web/
│   ├── css/                                       # 01..09b modular stylesheets (14 files: presets, responsive, cast & TV)
│   └── js/                                        # 01a..14b modular client runtime (26 balanced ES5 modules, zero deps)
Jellyfin.Plugin.StreamFlix.Tests/                  # xUnit suites split by domain (Core, Auth, Profiles, WatchParty, Errors, Hardening)
tests/
├── smoke-ui-state.mjs                             # Smoke suite entrypoint
└── smoke/                                         # 01..05 modular UI, CSS, bundle, security & feature smoke checks
docs/
├── screenshots/                                   # Real Chromium showcase captures (CC-BY Blender Open Movies)
└── wiki/                                          # Official GitHub Wiki source pages (auto-synced via Actions)
```

---

## Contributing, Security & License

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for multi-ABI build instructions and architecture guidelines.
- **Security Policy:** Report vulnerabilities privately via [GitHub Private Vulnerability Reporting](SECURITY.md).
- **License:** Licensed under the [GNU General Public License v3.0](LICENSE).
