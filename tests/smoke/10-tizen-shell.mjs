import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const repoDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const read = (p) => fs.readFileSync(path.join(repoDir, p), 'utf8');

function runBridge({ ua = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36', framed = true, search = '?sftvShell=tizen', session = {} } = {}) {
    const posted = [];
    const winListeners = {};
    const docListeners = {};
    const videos = [];
    const parent = { postMessage: (msg, target) => posted.push({ msg, target }) };
    const win = {
        navigator: { userAgent: ua },
        location: { search },
        sessionStorage: { getItem: (k) => (k in session ? session[k] : null), setItem: (k, v) => { session[k] = v; } },
        addEventListener: (t, fn) => { winListeners[t] = fn; },
        setInterval: () => 0,
        VERSION: '9.9.9.9',
    };
    win.window = win;
    win.parent = framed ? parent : win;
    win.document = {
        hidden: false,
        addEventListener: (t, fn) => { docListeners[t] = fn; },
        getElementsByTagName: () => videos,
        querySelectorAll: () => videos,
    };
    vm.runInContext(read('Jellyfin.Plugin.StreamFlix/Web/js/14a2-tv-shell-bridge.js'), vm.createContext(win));
    return { posted, winListeners, docListeners, videos, session, win };
}

export function runTizenShellChecks() {
    // 1) Package manifest
    const config = read('tizen/app/config.xml');
    const appId = config.match(/<tizen:application id="([^"]+)" package="([^"]+)"/);
    assert.ok(appId, 'tizen:application must be declared');
    assert.match(appId[2], /^[A-Za-z0-9]{10}$/, 'Tizen package id must be exactly 10 alphanumeric characters');
    assert.equal(appId[1].split('.')[0], appId[2], 'application id must start with the package id');
    assert.match(appId[1].split('.')[1], /^[A-Za-z0-9]+$/, 'application name part must be alphanumeric');
    assert.match(config, /<tizen:profile name="tv-samsung"\/>/, 'Samsung TV profile');
    assert.match(config, /privilege name="http:\/\/tizen\.org\/privilege\/internet"/, 'internet privilege');
    assert.match(config, /privilege name="http:\/\/tizen\.org\/privilege\/tv\.inputdevice"/, 'remote key privilege');
    assert.match(config, /<access origin="\*" subdomains="true"\/>/, 'user-chosen server origins must be allowed');
    assert.match(config, /<content src="index\.html"\/>/, 'content entry');
    assert.match(config, /<widget [^>]* version="\d+\.\d+\.\d+"/, 'widget version must be x.y.z');
    const icon = fs.readFileSync(path.join(repoDir, 'tizen/app/icon.png'));
    assert.equal(icon.readUInt32BE(16), 512, 'icon width');
    assert.equal(icon.readUInt32BE(20), 423, 'icon height');

    // 2) Shell page
    const html = read('tizen/app/index.html');
    assert.match(html, /<iframe id="frame"[^>]*allow="autoplay; fullscreen; encrypted-media/, 'frame must allow media playback');
    assert.ok(html.indexOf('js/config.js') < html.indexOf('js/app.js'), 'config.js must load before app.js');

    // 3) App script: plain ES5 for old Samsung browser engines + helper behaviour
    const appJs = read('tizen/app/js/app.js');
    new vm.Script(appJs);
    assert.doesNotMatch(appJs, /=>|\blet\s|\bconst\s|`/, 'Tizen shell must stay ES5 (no arrow functions, let/const or template strings)');
    const ctx = { window: {}, document: { getElementById: () => null }, navigator: { language: 'de-CH' } };
    vm.runInNewContext(appJs, ctx);
    const shell = ctx.window.StreamFlixTvShell;
    const norm = shell.normalizeServerUrl;
    assert.equal(norm('streamcellar.datacenter.utigernils.ch'), 'https://streamcellar.datacenter.utigernils.ch');
    assert.equal(norm('  HTTPS://Jelly.Example.com/web/index.html#/home '), 'https://jelly.example.com');
    assert.equal(norm('http://192.168.1.20:8096/web/'), 'http://192.168.1.20:8096');
    assert.equal(norm('https://example.com/jellyfin/'), 'https://example.com/jellyfin');
    assert.equal(norm('https://example.com/webapps'), 'https://example.com/webapps');
    [null, '', 'https://', 'ftp://x.com', 'https:// bad host'].forEach((v) => assert.equal(norm(v), null, 'invalid: ' + v));
    assert.equal(shell.frameUrl('http://192.168.1.20:8096'), 'http://192.168.1.20:8096/web/?sftvShell=tizen');
    assert.ok(shell.sameHost('https://jelly.example.com', 'http://Jelly.Example.com:8096'), 'redirected scheme/port must still match');
    assert.ok(!shell.sameHost('https://evil.example.net', 'https://jelly.example.com'), 'other hosts must not match');
    assert.equal(shell.clampZoom(87), 85);
    assert.equal(shell.clampZoom(0), 50);
    assert.equal(shell.clampZoom('abc'), 100);
    assert.equal(JSON.stringify(shell.frameLayout(100, 1920, 1080, false)), JSON.stringify({ width: '100%', height: '100%', transform: 'none' }));
    assert.equal(JSON.stringify(shell.frameLayout(80, 1920, 1080, false)), JSON.stringify({ width: '2400px', height: '1350px', transform: 'scale(0.8)' }));
    assert.equal(shell.frameLayout(80, 1920, 1080, true).transform, 'none', 'zoom must be suspended while a video is active');
    assert.match(appJs, /registerKey\(REGISTER_KEYS\[k\]\)/, 'media and colour keys must be registered');
    assert.match(appJs, /!sameHost\(ev\.origin, state\.server\)/, 'bridge messages must come from the configured server');
    assert.match(appJs, /ev\.source !== frame\.contentWindow/, 'bridge messages must come from the frame');

    // 4) Plugin bridge (runs inside the frame)
    const b = runBridge();
    assert.equal(b.posted[0].msg.type, 'ready', 'bridge announces readiness');
    assert.equal(b.posted[0].msg.source, 'streamflix-tv');
    assert.equal(b.posted[0].msg.version, '9.9.9.9');
    assert.equal(b.session['streamflix-tv-shell'], 'tizen', 'shell mode persists across in-app navigations');
    let prevented = false;
    b.winListeners.keydown({ keyCode: 405, key: 'ColorF2Yellow', preventDefault: () => { prevented = true; }, stopPropagation() {} });
    assert.ok(prevented, 'colour keys are consumed');
    assert.ok(b.posted.some((p) => p.msg.type === 'menu'), 'colour key opens the app menu');
    b.videos.push({ currentSrc: 'blob:x', src: '', ended: false });
    b.docListeners.playing();
    assert.deepEqual(b.posted.filter((p) => p.msg.type === 'media').map((p) => p.msg.video), [false, true], 'video activity is reported once per change');
    b.videos.length = 0;
    b.docListeners.emptied();
    assert.equal(b.posted.filter((p) => p.msg.type === 'media').pop().msg.video, false);
    const keys = Object.keys(b.posted[0].msg).sort();
    assert.deepEqual(keys, ['source', 'type', 'version'], 'bridge posts only flags, no user data');
    assert.equal(runBridge({ ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131' }).posted.length, 0, 'inactive outside Tizen');
    assert.equal(runBridge({ framed: false }).posted.length, 0, 'inactive when not framed');
    assert.equal(runBridge({ search: '' }).posted.length, 0, 'inactive without the shell parameter');
    assert.equal(runBridge({ search: '', session: { 'streamflix-tv-shell': 'tizen' } }).posted[0].msg.type, 'ready', 'remembered shell mode after navigation');

    // 5) Samsung Back key is a remote Back for StreamFlix
    const js14b = read('Jellyfin.Plugin.StreamFlix/Web/js/14b-dpad-and-command-palette.js');
    assert.match(js14b, /k === 'XF86Back' \|\| ev\.keyCode === 10009/, 'Tizen Back (XF86Back / 10009) must close StreamFlix overlays');

    // 6) Release job
    const wf = read('.github/workflows/build-plugin.yml');
    assert.match(wf, /tizen-wgt:\s*\n\s*needs: build-and-publish/, 'WGT job must run after the plugin release');
    assert.match(wf, /vitalets\/tizen-webos-sdk:3\.0/, 'Tizen SDK image must be pinned to a version tag');
    assert.match(wf, /sed -i -E '\/<widget \/s\//, 'only the widget version may be rewritten (not the XML declaration)');
    assert.match(wf, /gh release upload "\$\{RELEASE_TAG\}" dist-tizen\/\* --clobber/, 'WGT must be attached to the release');

    console.log('[PASS] StreamFlix TV Samsung Tizen shell (manifest, ES5 app, helpers, plugin bridge, Back key, release job) verified');
}
