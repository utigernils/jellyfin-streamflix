import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const repoDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const tvDir = path.join(repoDir, 'android-tv');
const read = (p) => fs.readFileSync(path.join(repoDir, p), 'utf8');

function runBackScript(handler) {
    const listeners = [];
    class KeyboardEvent {
        constructor(type, init) {
            this.type = type;
            this.key = init.key;
            this.code = init.code;
            this.cancelable = !!init.cancelable;
            this.defaultPrevented = false;
        }
        preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
    }
    const seen = [];
    const target = {
        dispatchEvent(ev) {
            seen.push({ type: ev.type, key: ev.key, keyCode: ev.keyCode, which: ev.which });
            listeners.forEach((fn) => fn(ev));
            return !ev.defaultPrevented;
        },
    };
    listeners.push((ev) => { if (ev.type === 'keydown') handler(ev); });
    const result = vm.runInNewContext(read('android-tv/src/main/assets/back.js'), {
        KeyboardEvent,
        document: { activeElement: target, body: target, documentElement: target },
    });
    return { result, seen };
}

export function runAndroidTvShellChecks() {
    // 1) Manifest: TV launcher entry, banner, no touchscreen requirement, internet
    const manifest = read('android-tv/src/main/AndroidManifest.xml');
    assert.match(manifest, /android\.intent\.category\.LEANBACK_LAUNCHER/, 'Shell must appear on the Android TV home screen');
    assert.match(manifest, /android:banner="@drawable\/banner"/, 'Shell must declare a TV banner');
    assert.match(manifest, /android\.hardware\.touchscreen"\s+android:required="false"/, 'Touchscreen must not be required');
    assert.match(manifest, /android\.software\.leanback"\s+android:required="false"/, 'Leanback must be optional');
    assert.match(manifest, /android\.permission\.INTERNET/, 'Shell needs INTERNET');

    // 2) Banner is 320x180 (xhdpi TV banner size)
    const png = fs.readFileSync(path.join(tvDir, 'src/main/res/drawable-xhdpi/banner.png'));
    assert.equal(png.readUInt32BE(16), 320, 'banner width');
    assert.equal(png.readUInt32BE(20), 180, 'banner height');

    // 3) The shell's User-Agent token is detected as TV by StreamFlix; phones and desktops are not
    const js14b = read('Jellyfin.Plugin.StreamFlix/Web/js/14b-dpad-and-command-palette.js');
    const reSrc = js14b.match(/var TV_UA_RE = (\/.*\/i);/);
    assert.ok(reSrc, 'TV_UA_RE must exist');
    const tvRe = vm.runInNewContext(reSrc[1]);
    const activity = read('android-tv/src/main/java/dev/streamflix/tv/MainActivity.java');
    assert.match(activity, /" StreamFlixTV\/" \+ BuildConfig\.VERSION_NAME \+ " \(Android TV\)"/, 'Shell must append the StreamFlixTV UA token');
    const webview = 'Mozilla/5.0 (Linux; Android 12; Chromecast Build/STTE.230319.008.R1; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Safari/537.36';
    assert.ok(tvRe.test(webview + ' StreamFlixTV/1.0.2.4 (Android TV)'), 'StreamFlix TV shell must be detected as TV');
    assert.ok(tvRe.test(webview), 'Chromecast with Google TV WebViews (e.g. Jellyfin mobile app) must be detected as TV');
    assert.ok(!tvRe.test('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'), 'Phones must not be detected as TV');
    assert.ok(!tvRe.test('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'), 'Desktops must not be detected as TV');

    // 4) Back forwarding: webOS-style GoBack/461 that StreamFlix's isRemoteBackEvent understands
    assert.match(js14b, /k === 'GoBack'/, 'StreamFlix must treat GoBack as remote Back');
    const handled = runBackScript((ev) => { if (ev.key === 'GoBack') ev.preventDefault(); });
    assert.equal(handled.result, 'handled', 'Back handled by the page must not navigate the shell');
    assert.equal(handled.seen[0].keyCode, 461, 'Back keydown must carry webOS keyCode 461');
    assert.equal(handled.seen[0].which, 461, 'Back keydown must carry which 461');
    assert.deepEqual(handled.seen.map((e) => e.type), ['keydown', 'keyup']);
    const unhandled = runBackScript(() => {});
    assert.equal(unhandled.result, 'unhandled', 'Unhandled Back must fall back to history/exit');

    // 5) Playback hook reports playing state and installs only once
    const calls = [];
    const docListeners = {};
    let mediaPaused = true;
    const ctx = {
        window: { StreamFlixTV: { setPlaying: (p) => calls.push(p) } },
        document: {
            addEventListener: (t, fn) => { docListeners[t] = fn; },
            querySelectorAll: () => [{ get paused() { return mediaPaused; }, ended: false }],
        },
        setInterval: () => 0,
    };
    ctx.window.window = ctx.window;
    const hook = read('android-tv/src/main/assets/playback-hook.js');
    const sandbox = vm.createContext(Object.assign(ctx.window, { document: ctx.document, setInterval: ctx.setInterval }));
    vm.runInContext(hook, sandbox);
    mediaPaused = false; docListeners.playing();
    mediaPaused = true; docListeners.pause();
    vm.runInContext(hook, sandbox);
    assert.deepEqual(calls, [false, true, false], 'Playback hook must report play/pause transitions once');
    ['play', 'playing', 'pause', 'ended'].forEach((t) => assert.ok(docListeners[t], 'hook listens to ' + t));
    new vm.Script(read('android-tv/src/main/assets/pause-media.js'));

    // 6) Release workflow builds the APK after the plugin and attaches it to the release
    const wf = read('.github/workflows/build-plugin.yml');
    assert.match(wf, /android-tv-apk:\s*\n\s*needs: build-and-publish/, 'APK job must run after the plugin release');
    assert.match(wf, /gradle -p android-tv --no-daemon assembleRelease/, 'APK job must build android-tv');
    assert.match(wf, /gh release upload "\$\{RELEASE_TAG\}" dist-tv\/\* --clobber/, 'APK must be attached to the release');
    assert.match(wf, /StreamFlix-TV\.apk/, 'Stable APK asset name for releases/latest/download');

    console.log('[PASS] StreamFlix TV Android shell (manifest, banner, TV detection, Back forwarding, playback hook, release job) verified');
}
