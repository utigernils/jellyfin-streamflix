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

    // 6) TV viewport: the shell renders the 1920px Smart TV layout instead of the WebView's 960x540
    const vpJs = read('android-tv/src/main/assets/viewport.js');
    function makeHead() {
        const head = { children: [], appendChild(el) { el.parentNode = head; head.children.push(el); }, removeChild(el) { head.children = head.children.filter((c) => c !== el); } };
        return head;
    }
    function makeMeta(content) {
        const attrs = { name: 'viewport', content };
        return { getAttribute: (k) => attrs[k], setAttribute: (k, v) => { attrs[k] = v; } };
    }
    function runViewport(cfg, head, observers) {
        const doc = {
            head,
            getElementsByTagName: () => [head],
            querySelectorAll: () => head.children.filter((c) => c.getAttribute('name') === 'viewport'),
            createElement: () => makeMeta(undefined),
        };
        const win = {
            __streamflixTvViewport: cfg,
            MutationObserver: class { constructor(fn) { this.fn = fn; observers.push(this); } observe() {} },
        };
        win.window = win;
        win.document = doc;
        const ctx = vm.createContext(win);
        return { ctx, result: vm.runInContext(vpJs, ctx) };
    }
    const head = makeHead();
    head.appendChild(makeMeta('width=device-width, initial-scale=1'));
    head.appendChild(makeMeta('width=device-width'));
    const observers = [];
    const { ctx: vpCtx, result } = runViewport({ width: 1920, scale: 0.5 }, head, observers);
    assert.equal(result, true, 'viewport script must apply');
    assert.equal(head.children.length, 1, 'duplicate viewport metas must be removed');
    assert.equal(head.children[0].getAttribute('content'), 'width=1920, initial-scale=0.5, minimum-scale=0.5, maximum-scale=0.5, user-scalable=no');
    head.children[0].setAttribute('content', 'width=device-width');
    observers[0].fn();
    assert.match(head.children[0].getAttribute('content'), /^width=1920,/, 'observer must restore the TV viewport if the page rewrites it');
    vpCtx.__streamflixTvViewport = { width: 0, scale: 1 };
    vm.runInContext(vpJs, vpCtx);
    assert.match(head.children[0].getAttribute('content'), /^width=device-width, initial-scale=1/, 'width 0 must restore the device default');
    assert.equal(observers.length, 1, 'only one observer may be installed');
    const emptyHead = makeHead();
    runViewport({ width: 1600, scale: 0.6 }, emptyHead, []);
    assert.equal(emptyHead.children.length, 1, 'missing viewport meta must be created');

    assert.match(activity, /TV_LAYOUT_WIDTH = 1920;/, '100 % zoom must match Smart TV browsers (1920x1080)');
    assert.match(activity, /ZOOM_MIN = 50;[\s\S]*ZOOM_MAX = 200;[\s\S]*ZOOM_STEP = 5;[\s\S]*ZOOM_DEFAULT = 100;/, 'Zoom slider range 50-200 % in 5 % steps, default 100 %');
    assert.match(activity, /onPageCommitVisible[\s\S]*?applyViewport\(view\)/, 'Viewport must be applied before the page becomes visible');
    assert.match(activity, /showZoomDialog\(\)/, 'Hold-Back menu must open the zoom slider');
    assert.match(activity, /new SeekBar\(this\)[\s\S]*setKeyProgressIncrement\(1\)/, 'Zoom slider must be adjustable with the D-pad');
    assert.match(activity, /postDelayed\(preview, 120L\)/, 'Zoom slider must preview live');
    assert.match(activity, /setOnCancelListener\(d -> revert\.run\(\)\)/, 'Back/Cancel must restore the previous zoom');
    assert.match(activity, /clearFlags\(WindowManager\.LayoutParams\.FLAG_DIM_BEHIND\)/, 'Slider must not dim the preview');
    assert.match(activity, /p\.contains\(KEY_VIEWPORT\)/, 'Old Display size choice must be migrated');
    ['display_size', 'zoom_value', 'zoom_hint', 'zoom_reset'].forEach((k) => {
        assert.match(read('android-tv/src/main/res/values/strings.xml'), new RegExp('name="' + k + '"'), 'en string ' + k);
        assert.match(read('android-tv/src/main/res/values-de/strings.xml'), new RegExp('name="' + k + '"'), 'de string ' + k);
    });
    ['values', 'values-de'].forEach((dir) => {
        assert.match(read('android-tv/src/main/res/' + dir + '/strings.xml'), /name="zoom_hint" formatted="false"/, 'zoom_hint contains a literal %');
    });

    // 7) Plugin: the TV hero never exceeds the screen, with fallbacks for TV browsers without min()
    const tvCss = read('Jellyfin.Plugin.StreamFlix/Web/css/05-phone-tv-and-player-drawers.css');
    const heroRule = (tvCss.match(/body\.bfx-tv-mode #streamflix-hero-billboard,\s*html\.layout-tv #streamflix-hero-billboard\s*\{[^}]*\}/) || [''])[0];
    assert.match(heroRule, /min-height: clamp\(560px, 74vh, 880px\);\s*\n[^\n]*\n\s*min-height: min\(clamp\(560px, 74vh, 880px\), 86vh\);/, 'TV hero min-height must be capped by the viewport, keeping the old value as fallback');
    assert.match(heroRule, /max-height: 90vh;/, 'TV hero must never be taller than the screen');
    assert.match(heroRule, /padding-bottom: min\(132px, 12vh\) !important;/, 'TV hero bottom padding must scale down on small viewports');
    assert.match(tvCss, /min-height: 436px;\s*\n\s*min-height: min\(436px, 54vh\);/, 'TV hero content slot must scale down on small viewports');

    // 8) Release workflow builds the APK after the plugin and attaches it to the release
    const wf = read('.github/workflows/build-plugin.yml');
    assert.match(wf, /android-tv-apk:\s*\n\s*needs: build-and-publish/, 'APK job must run after the plugin release');
    assert.match(wf, /gradle -p android-tv --no-daemon assembleRelease/, 'APK job must build android-tv');
    assert.match(wf, /gh release upload "\$\{RELEASE_TAG\}" dist-tv\/\* --clobber/, 'APK must be attached to the release');
    assert.match(wf, /StreamFlix-TV\.apk/, 'Stable APK asset name for releases/latest/download');

    console.log('[PASS] StreamFlix TV Android shell (manifest, banner, TV detection, Back forwarding, playback hook, release job) verified');
}
