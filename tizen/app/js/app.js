/*
 * StreamFlix TV for Samsung Smart TVs (Tizen).
 *
 * The official Jellyfin Tizen app bundles its own copy of Jellyfin Web, so server-side web plugins
 * such as StreamFlix never appear there. This shell instead shows the server's own web client
 * (/web/) full screen in a frame, which is what StreamFlix supports for Smart TV shells.
 *
 * - First start: enter the server address (pre-filled from the build when configured).
 * - Colour keys (on remotes without them: the 123 button's colour bar) open the menu:
 *   Reload, Display size (zoom slider), Change server, Exit.
 * - The StreamFlix plugin's TV-shell bridge (14a2-tv-shell-bridge.js) reports "ready", whether a
 *   video is active, and forwards colour keys; zoom is suspended while a video is active.
 *
 * Plain ES5 on purpose: older Samsung TVs ship old browser engines.
 */
(function () {
    'use strict';

    var STORE_SERVER = 'streamflix-tv.server';
    var STORE_ZOOM = 'streamflix-tv.zoom';
    var STORE_HINT = 'streamflix-tv.menu-hint-shown';
    var ZOOM_MIN = 50;
    var ZOOM_MAX = 200;
    var ZOOM_STEP = 5;
    var ZOOM_DEFAULT = 100;
    var READY_TIMEOUT_MS = 25000;
    var PREVIEW_DELAY_MS = 120;

    var KEY = {
        LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, ESC: 27, BACK: 10009,
        RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, IME_DONE: 65376, IME_CANCEL: 65385
    };
    var MENU_KEYS = [KEY.RED, KEY.GREEN, KEY.YELLOW, KEY.BLUE];
    var REGISTER_KEYS = [
        'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind',
        'MediaTrackPrevious', 'MediaTrackNext', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue'
    ];

    var TEXT = {
        en: {
            setupHint: 'Address of your Jellyfin server',
            setupExample: 'e.g. https://jellyfin.example.com or http://192.168.1.20:8096',
            setupTip: 'Tip: a colour key opens this app\'s menu (on remotes without colour keys: 123 button).',
            connect: 'Connect',
            invalidUrl: 'Please enter a valid server address.',
            reload: 'Reload',
            displaySize: 'Display size',
            changeServer: 'Change server',
            exit: 'Exit',
            zoomHint: 'Use \u25C0 \u25B6 to adjust \u00B7 100 % = TV standard',
            ok: 'OK',
            reset: 'Reset',
            cancel: 'Cancel',
            errorTitle: 'StreamFlix is not responding',
            errorDetail: 'Check that the server is reachable and that the StreamFlix plugin is up to date (1.0.2.7 or newer).',
            retry: 'Try again',
            menuHint: 'Colour key (or 123 button) = StreamFlix TV menu'
        },
        de: {
            setupHint: 'Adresse deines Jellyfin-Servers',
            setupExample: 'z. B. https://jellyfin.example.com oder http://192.168.1.20:8096',
            setupTip: 'Tipp: Eine Farbtaste öffnet das Menü dieser App (Fernbedienungen ohne Farbtasten: 123-Taste).',
            connect: 'Verbinden',
            invalidUrl: 'Bitte gib eine gültige Server-Adresse ein.',
            reload: 'Neu laden',
            displaySize: 'Anzeigegrösse',
            changeServer: 'Server ändern',
            exit: 'Beenden',
            zoomHint: 'Mit \u25C0 \u25B6 anpassen \u00B7 100 % = TV-Standard',
            ok: 'OK',
            reset: 'Zurücksetzen',
            cancel: 'Abbrechen',
            errorTitle: 'StreamFlix antwortet nicht',
            errorDetail: 'Prüfe, ob der Server erreichbar ist und das StreamFlix-Plugin aktuell ist (1.0.2.7 oder neuer).',
            retry: 'Erneut versuchen',
            menuHint: 'Farbtaste (oder 123-Taste) = StreamFlix-TV-Menü'
        }
    };

    // ------------------------------------------------------------------ pure helpers (unit tested)

    function normalizeServerUrl(raw) {
        if (raw === null || raw === undefined) {
            return null;
        }
        var s = String(raw).replace(/^\s+|\s+$/g, '');
        if (!s || /^https?:\/\/$/i.test(s)) {
            return null;
        }
        if (!/^[a-z][a-z0-9+.\-]*:\/\//i.test(s)) {
            s = 'https://' + s;
        }
        var m = /^(https?):\/\/([^\/?#:\s]+)(?::(\d{1,5}))?([^?#\s]*)(?:[?#]\S*)?$/i.exec(s);
        if (!m) {
            return null;
        }
        var path = m[4] || '';
        var web = path.toLowerCase().indexOf('/web');
        if (web >= 0 && (path.length === web + 4 || path.charAt(web + 4) === '/')) {
            path = path.substring(0, web);
        }
        path = path.replace(/\/+$/, '');
        return m[1].toLowerCase() + '://' + m[2].toLowerCase() + (m[3] ? ':' + m[3] : '') + path;
    }

    /** True when a message origin belongs to the configured server (scheme/port may differ after redirects). */
    function sameHost(origin, serverUrl) {
        var a = /^https?:\/\/([^\/:]+)/i.exec(origin || '');
        var b = /^https?:\/\/([^\/:]+)/i.exec(serverUrl || '');
        return !!(a && b && a[1].toLowerCase() === b[1].toLowerCase());
    }

    function clampZoom(zoom) {
        var z = parseInt(zoom, 10);
        if (isNaN(z)) {
            z = ZOOM_DEFAULT;
        }
        z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
        return Math.round(z / ZOOM_STEP) * ZOOM_STEP;
    }

    /** Frame size and scale for a zoom level: 100 % = the TV's own 1920px layout, 50 % = twice as much space. */
    function frameLayout(zoom, viewportWidth, viewportHeight, videoActive) {
        var z = clampZoom(zoom);
        if (z === 100 || videoActive) {
            return { width: '100%', height: '100%', transform: 'none' };
        }
        return {
            width: Math.round(viewportWidth * 100 / z) + 'px',
            height: Math.round(viewportHeight * 100 / z) + 'px',
            transform: 'scale(' + (z / 100) + ')'
        };
    }

    function frameUrl(serverUrl) {
        return serverUrl + '/web/?sftvShell=tizen';
    }

    // Exposed for the repository's smoke tests only.
    window.StreamFlixTvShell = {
        normalizeServerUrl: normalizeServerUrl,
        sameHost: sameHost,
        clampZoom: clampZoom,
        frameLayout: frameLayout,
        frameUrl: frameUrl
    };

    if (!document.getElementById('frame')) {
        return;
    }

    // ------------------------------------------------------------------ state & DOM

    var lang = /^de\b/i.test((navigator.language || navigator.userLanguage || 'en')) ? 'de' : 'en';
    var t = TEXT[lang];
    var state = {
        server: null,
        zoom: ZOOM_DEFAULT,
        zoomBefore: ZOOM_DEFAULT,
        videoActive: false,
        ready: false,
        readyTimer: null,
        previewTimer: null,
        toastTimer: null,
        overlay: null,
        focusables: [],
        focusIndex: 0
    };

    function $(id) {
        return document.getElementById(id);
    }

    function store(key, value) {
        try {
            if (value === null) {
                window.localStorage.removeItem(key);
            } else {
                window.localStorage.setItem(key, String(value));
            }
        } catch (e) {}
    }

    function load(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (e) {
            return null;
        }
    }

    function setText(id, value) {
        var node = $(id);
        if (node) {
            node.textContent = value;
        }
    }

    function show(id) {
        $(id).className = $(id).className.replace(/\s*\bhidden\b/g, '');
    }

    function hide(id) {
        var node = $(id);
        if (!/\bhidden\b/.test(node.className)) {
            node.className += ' hidden';
        }
    }

    function isHidden(id) {
        return /\bhidden\b/.test($(id).className);
    }

    function applyTexts() {
        setText('setup-hint', t.setupHint);
        setText('setup-example', t.setupExample);
        setText('setup-tip', t.setupTip);
        setText('connect', t.connect);
        setText('menu-reload', t.reload);
        setText('menu-zoom', t.displaySize);
        setText('menu-server', t.changeServer);
        setText('menu-exit', t.exit);
        setText('zoom-title', t.displaySize);
        setText('zoom-hint', t.zoomHint);
        setText('zoom-ok', t.ok);
        setText('zoom-reset', t.reset);
        setText('zoom-cancel', t.cancel);
        setText('error-title', t.errorTitle);
        setText('error-detail', t.errorDetail);
        setText('error-retry', t.retry);
        setText('error-server-btn', t.changeServer);
        $('server').setAttribute('placeholder', 'https://');
    }

    // ------------------------------------------------------------------ remote keys & exit

    function registerKeys() {
        try {
            var supported = {};
            var list = window.tizen.tvinputdevice.getSupportedKeys();
            for (var i = 0; i < list.length; i++) {
                supported[list[i].name] = true;
            }
            for (var k = 0; k < REGISTER_KEYS.length; k++) {
                if (supported[REGISTER_KEYS[k]]) {
                    try {
                        window.tizen.tvinputdevice.registerKey(REGISTER_KEYS[k]);
                    } catch (e) {}
                }
            }
        } catch (e2) {}
    }

    function exitApp() {
        try {
            window.tizen.application.getCurrentApplication().exit();
        } catch (e) {
            window.close();
        }
    }

    // ------------------------------------------------------------------ focus handling for the shell's own screens

    function setFocusables(containerId, preferredId) {
        var nodes = $(containerId).querySelectorAll('[data-focus]');
        state.focusables = [];
        for (var i = 0; i < nodes.length; i++) {
            state.focusables.push(nodes[i]);
        }
        state.focusIndex = 0;
        for (var j = 0; j < state.focusables.length; j++) {
            if (state.focusables[j].id === preferredId) {
                state.focusIndex = j;
            }
        }
        focusCurrent();
    }

    function focusCurrent() {
        for (var i = 0; i < state.focusables.length; i++) {
            state.focusables[i].className = state.focusables[i].className.replace(/\s*\bfocused\b/g, '');
        }
        var node = state.focusables[state.focusIndex];
        if (node) {
            node.className += ' focused';
            try {
                node.focus();
            } catch (e) {}
        }
    }

    function moveFocus(delta) {
        if (!state.focusables.length) {
            return;
        }
        state.focusIndex = (state.focusIndex + delta + state.focusables.length) % state.focusables.length;
        focusCurrent();
    }

    function focusFrame() {
        state.focusables = [];
        var frame = $('frame');
        try {
            if (document.activeElement && document.activeElement !== frame && document.activeElement.blur) {
                document.activeElement.blur();
            }
            frame.focus();
            frame.contentWindow.focus();
        } catch (e) {}
    }

    // ------------------------------------------------------------------ frame & zoom

    function applyFrameZoom(zoom) {
        var layout = frameLayout(zoom, window.innerWidth || 1920, window.innerHeight || 1080, state.videoActive);
        var style = $('frame').style;
        style.width = layout.width;
        style.height = layout.height;
        style.webkitTransform = layout.transform;
        style.transform = layout.transform;
    }

    function loadFrame() {
        hideAllOverlays();
        hide('setup');
        state.ready = false;
        clearTimeout(state.readyTimer);
        state.readyTimer = setTimeout(function () {
            if (!state.ready) {
                showError();
            }
        }, READY_TIMEOUT_MS);
        applyFrameZoom(state.zoom);
        $('frame').src = frameUrl(state.server);
        focusFrame();
    }

    function onBridgeMessage(ev) {
        var frame = $('frame');
        if (!frame || ev.source !== frame.contentWindow || !sameHost(ev.origin, state.server)) {
            return;
        }
        var data = ev.data;
        if (!data || typeof data !== 'object' || data.source !== 'streamflix-tv') {
            return;
        }
        if (data.type === 'ready') {
            state.ready = true;
            clearTimeout(state.readyTimer);
            if (state.overlay === 'error') {
                closeOverlay();
            }
            if (!load(STORE_HINT)) {
                store(STORE_HINT, '1');
                toast(t.menuHint, 7000);
            }
        } else if (data.type === 'media') {
            state.videoActive = !!data.video;
            applyFrameZoom(state.overlay === 'zoom' ? state.zoomPreview : state.zoom);
        } else if (data.type === 'menu') {
            showMenu();
        }
    }

    // ------------------------------------------------------------------ screens

    function hideAllOverlays() {
        hide('menu');
        hide('zoom');
        hide('error');
        state.overlay = null;
    }

    function openOverlay(name, preferredId) {
        hideAllOverlays();
        clearTimeout(state.toastTimer);
        hide('toast');
        show(name);
        state.overlay = name;
        setFocusables(name, preferredId);
    }

    function closeOverlay() {
        hideAllOverlays();
        if (state.server && isHidden('setup')) {
            focusFrame();
        }
    }

    function showSetup(error) {
        hideAllOverlays();
        show('setup');
        var input = $('server');
        var defaults = window.STREAMFLIX_TV_CONFIG || {};
        input.value = state.server || defaults.defaultServerUrl || 'https://';
        if (error) {
            setText('setup-error', error);
            show('setup-error');
        } else {
            hide('setup-error');
        }
        setFocusables('setup', 'server');
    }

    function connect() {
        var normalized = normalizeServerUrl($('server').value);
        if (!normalized) {
            showSetup(t.invalidUrl);
            return;
        }
        state.server = normalized;
        store(STORE_SERVER, normalized);
        try {
            $('server').blur();
        } catch (e) {}
        loadFrame();
    }

    function showMenu() {
        if (!isHidden('setup')) {
            return;
        }
        openOverlay('menu', 'menu-reload');
    }

    function showError() {
        setText('error-server', state.server || '');
        openOverlay('error', 'error-retry');
    }

    function renderZoom(zoom) {
        var pct = (zoom - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN) * 100;
        setText('zoom-value', zoom + ' %');
        $('zoom-fill').style.width = pct + '%';
        $('zoom-knob').style.left = pct + '%';
        $('zoom-slider').setAttribute('aria-valuenow', String(zoom));
    }

    function showZoom() {
        state.zoomBefore = state.zoom;
        state.zoomPreview = state.zoom;
        renderZoom(state.zoom);
        openOverlay('zoom', 'zoom-slider');
    }

    function previewZoom(zoom) {
        state.zoomPreview = clampZoom(zoom);
        renderZoom(state.zoomPreview);
        clearTimeout(state.previewTimer);
        state.previewTimer = setTimeout(function () {
            applyFrameZoom(state.zoomPreview);
        }, PREVIEW_DELAY_MS);
    }

    function commitZoom(zoom) {
        clearTimeout(state.previewTimer);
        state.zoom = clampZoom(zoom);
        store(STORE_ZOOM, state.zoom);
        applyFrameZoom(state.zoom);
        closeOverlay();
    }

    function cancelZoom() {
        commitZoom(state.zoomBefore);
    }

    function toast(message, ms) {
        var node = $('toast');
        node.textContent = message;
        show('toast');
        clearTimeout(state.toastTimer);
        state.toastTimer = setTimeout(function () {
            hide('toast');
        }, ms || 3000);
    }

    // ------------------------------------------------------------------ actions & keys

    function activate(id) {
        switch (id) {
            case 'connect':
                connect();
                break;
            case 'menu-reload':
                loadFrame();
                break;
            case 'menu-zoom':
                showZoom();
                break;
            case 'menu-server':
            case 'error-server-btn':
                showSetup(null);
                break;
            case 'menu-exit':
                exitApp();
                break;
            case 'zoom-ok':
            case 'zoom-slider':
                commitZoom(state.zoomPreview);
                break;
            case 'zoom-reset':
                commitZoom(ZOOM_DEFAULT);
                break;
            case 'zoom-cancel':
                cancelZoom();
                break;
            case 'error-retry':
                loadFrame();
                break;
        }
    }

    function onBack() {
        if (state.overlay === 'zoom') {
            cancelZoom();
        } else if (state.overlay) {
            closeOverlay();
        } else if (!isHidden('setup') && state.server && $('frame').src) {
            hide('setup');
            focusFrame();
        } else {
            exitApp();
        }
    }

    function onKeyDown(ev) {
        var code = ev.keyCode;
        var current = state.focusables[state.focusIndex];
        var onInput = current && current.tagName === 'INPUT';
        var onSlider = current && current.id === 'zoom-slider';

        if (code === KEY.BACK || (code === KEY.ESC && !onInput)) {
            ev.preventDefault();
            onBack();
            return;
        }
        if (MENU_KEYS.indexOf(code) >= 0) {
            ev.preventDefault();
            if (!state.overlay && isHidden('setup')) {
                showMenu();
            }
            return;
        }
        if (!state.focusables.length) {
            return;
        }
        if (onSlider && (code === KEY.LEFT || code === KEY.RIGHT)) {
            ev.preventDefault();
            previewZoom(state.zoomPreview + (code === KEY.RIGHT ? ZOOM_STEP : -ZOOM_STEP));
            return;
        }
        if (code === KEY.UP || code === KEY.LEFT) {
            if (onInput && code === KEY.LEFT) {
                return;
            }
            ev.preventDefault();
            moveFocus(-1);
        } else if (code === KEY.DOWN || code === KEY.RIGHT) {
            if (onInput && code === KEY.RIGHT) {
                return;
            }
            ev.preventDefault();
            moveFocus(1);
        } else if (code === KEY.ENTER || code === KEY.IME_DONE) {
            ev.preventDefault();
            if (onInput && code === KEY.ENTER && document.activeElement !== current) {
                // Re-open the on-screen keyboard after it was dismissed.
                current.focus();
                return;
            }
            activate(onInput ? 'connect' : current.id);
        } else if (code === KEY.IME_CANCEL && onInput) {
            try {
                current.blur();
            } catch (e) {}
        }
    }

    function bindClicks() {
        var ids = ['connect', 'menu-reload', 'menu-zoom', 'menu-server', 'menu-exit', 'zoom-ok', 'zoom-reset',
            'zoom-cancel', 'error-retry', 'error-server-btn'];
        for (var i = 0; i < ids.length; i++) {
            (function (id) {
                $(id).addEventListener('click', function () {
                    activate(id);
                });
            })(ids[i]);
        }
    }

    // ------------------------------------------------------------------ start

    applyTexts();
    registerKeys();
    bindClicks();
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('message', onBridgeMessage, false);
    $('frame').addEventListener('load', function () {
        if (!state.overlay && isHidden('setup')) {
            focusFrame();
        }
    });
    window.addEventListener('resize', function () {
        applyFrameZoom(state.overlay === 'zoom' ? state.zoomPreview : state.zoom);
    });

    state.zoom = clampZoom(load(STORE_ZOOM) || ZOOM_DEFAULT);
    state.zoomPreview = state.zoom;
    state.server = normalizeServerUrl(load(STORE_SERVER));
    if (state.server) {
        loadFrame();
    } else {
        showSetup(null);
    }
})();
