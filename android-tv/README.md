# StreamFlix TV (Android TV / Google TV)

The official Jellyfin Android TV app is a native client and never loads Jellyfin Web, so the StreamFlix
plugin UI cannot appear there. **StreamFlix TV** is a small full-screen shell around your server's web
client that makes StreamFlix (profiles, PINs, Seerr Discover rows and requests, accent colors) usable
with a TV remote.

## What it does

- Shows up on the Android TV / Google TV home screen (leanback banner).
- Identifies itself as a TV (`StreamFlixTV/<version> (Android TV)` in the User-Agent), so StreamFlix and
  Jellyfin Web switch to their D-pad TV layouts automatically.
- **Back** is forwarded to the page as a webOS-style `GoBack` key: dialogs, the player and overlays close
  first; on the home screen, press Back twice to exit.
- **Hold Back** (or press Menu) for: Reload, Display size (zoom slider), Change server, Exit.
- Renders the 1920×1080 layout of Smart TV browsers (Android TV WebViews only report 960×540, which made
  everything twice as large). *Display size* is a slider from 50 % to 200 % (100 % = 1920px TV layout)
  with a live preview: ◀ ▶ adjusts, OK saves, Back cancels.
- Keeps the screen awake only while something is playing; pauses playback when you leave the app.
- Rejects invalid TLS certificates; plain `http://` works for LAN addresses.

## Install

1. Every plugin release built by `.github/workflows/build-plugin.yml` attaches `StreamFlix-TV.apk`.
   Stable download link: `https://github.com/<owner>/<repo>/releases/latest/download/StreamFlix-TV.apk`
2. On the TV: *Settings → System → About →* click *Android TV OS build* 7× to enable developer options.
3. Install the **Downloader** app (by AFTVnews) from the Play Store, allow it under
   *Settings → Apps → Security & restrictions → Unknown sources*, then open the link above in it.
4. Start **StreamFlix TV** and enter your server address once (for example `https://jellyfin.example.com`
   or `http://192.168.1.20:8096`).

## Optional repository settings

| Setting | Type | Purpose |
| :--- | :--- | :--- |
| `STREAMFLIX_TV_SERVER_URL` | Actions **variable** | Pre-fills the server address on first start. |
| `SFTV_KEYSTORE_BASE64` | Actions **secret** | Base64 of a PKCS12 keystore (alias `streamflixtv`) for a stable signature. |
| `SFTV_KEYSTORE_PASSWORD` | Actions **secret** | Password of that keystore (also used as key password). |

Without the keystore secrets, every build is signed with a throwaway key, so Android only accepts an
update after the previous StreamFlix TV app was uninstalled. Create a keystore once, for example with
Docker:

```bash
docker run --rm -it -v "$PWD":/k -w /k eclipse-temurin:17-jdk \
  keytool -genkeypair -keystore streamflix-tv.jks -storetype PKCS12 -alias streamflixtv \
  -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=StreamFlix TV"
base64 -w0 streamflix-tv.jks   # paste the output into the SFTV_KEYSTORE_BASE64 secret
```

Keep `streamflix-tv.jks` and its password safe; losing them means reinstalling the app once.

## Limitations

Video plays through the WebView's HTML5 player, so Jellyfin may transcode formats the TV's browser
engine cannot decode directly (for example DTS/TrueHD audio or image-based subtitles).

## Build locally

Requires JDK 17, Gradle 8.7+ and the Android SDK (API 34):

```bash
gradle -p android-tv assembleRelease -PsfVersionName=1.0.0 -PsfVersionCode=1
```
