# StreamFlix TV for Samsung Smart TVs (Tizen)

The official Jellyfin app for Samsung TVs bundles its own copy of Jellyfin Web, so server-side web
plugins such as StreamFlix never show up there. **StreamFlix TV** is a small Tizen web app that shows
your server's own web client full screen, so StreamFlix (profiles, PINs, Seerr Discover rows and
requests, accent colors) works with the Samsung remote.

Built for the Samsung 2021 Neo QLED (QN85A, Tizen 6.0); other Samsung TVs with Tizen 4.0 (2018) or newer
should work too. The app is plain ES5 for older browser engines. How it is installed depends on the Tizen
version (see below).

## What it does

- First start: enter your server address once (pre-filled when the `STREAMFLIX_TV_SERVER_URL` repository
  variable is set).
- Remote: arrows, OK and **Back** work inside StreamFlix as usual. Hold **Back** to leave the app (Samsung
  system behaviour).
- **Colour keys** open the StreamFlix TV menu: Reload, Display size, Change server, Exit. Remotes without
  colour keys (e.g. the QN85A Smart Remote): press **123** and pick a colour on screen.
- **Display size** is a slider from 50 % to 200 % (100 % = the TV's 1920×1080 layout) with live preview;
  it is suspended automatically while a video plays so the TV's video plane is never scaled.
- Play/Pause, Stop, Rewind and Fast-forward keys are registered for the player.

Requires StreamFlix **1.0.2.7 or newer** on the server: its TV-shell bridge tells the app when StreamFlix is
ready and forwards the colour keys. Avoid `X-Frame-Options` / `frame-ancestors` headers on the Jellyfin
host in your reverse proxy, otherwise the frame stays black.

## Install (TV in Developer Mode)

Every plugin release attaches `StreamFlix-TV.wgt`, signed with the Tizen SDK's sample developer
certificate. Stable link: `https://github.com/<owner>/<repo>/releases/latest/download/StreamFlix-TV.wgt`

1. **Developer Mode on the TV:** open *Apps*, type `1 2 3 4 5` on the remote (123 button for the number
   pad), switch *Developer mode* **On**, enter the IP address of the computer you install from as
   *Host PC IP*, then restart the TV (hold the power button until it turns off and on).
2. **Install from any Linux machine with Docker** in the same network (for example the Docker host that
   runs Jellyfin). Replace `TV_IP` with the TV's address:

   ```bash
   cd /tmp && curl -fL -o StreamFlix-TV.wgt \
     https://github.com/<owner>/<repo>/releases/latest/download/StreamFlix-TV.wgt
   docker run --rm --network host -v /tmp:/wgt vitalets/tizen-webos-sdk:3.0 sh -c \
     'sdb connect TV_IP && tizen install -s TV_IP:26101 --name StreamFlix-TV.wgt -- /wgt'
   ```

   Success ends with `Tizen application is successfully installed.` The app then appears under *Apps*.
   To update, run the same two commands with the new release.

### Tizen 7 or newer (2023+ TVs) or "certificate" errors

Newer TVs only accept apps signed with a Samsung certificate for that specific TV. Use
[Jellyfin2Samsung](https://github.com/Jellyfin2Samsung/Samsung-Jellyfin-Installer): choose *custom .wgt*,
select `StreamFlix-TV.wgt` and install; the tool creates the Samsung certificate and re-signs the app.

## Older TV browser engines

Samsung TVs keep the browser engine of their model year (2021 / Tizen 6.0: Chromium 76). StreamFlix 1.0.2.8+
ships generated fallbacks for the CSS features such engines lack (see `tools/legacy-css.mjs`), so the layout matches
newer devices.

## Limitations

- Playback uses the TV's web engine through Jellyfin Web. Jellyfin Web recognises Tizen and enables the TV's
  hardware codecs, but some formats may still be transcoded.
- Developer-Mode apps can disappear after major Samsung firmware updates; reinstall with the same commands.
