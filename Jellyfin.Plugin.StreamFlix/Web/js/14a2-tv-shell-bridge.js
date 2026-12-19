/* StreamFlix Client (14a2) — StreamFlix TV Shell Bridge (Samsung Tizen app) */
    /* ----------------------------------------------------------------------
       The StreamFlix TV app for Samsung TVs (tizen/ in this repository) shows Jellyfin Web in a
       full-screen frame and loads it as /web/?sftvShell=tizen. Inside that frame only, this bridge
       tells the app when StreamFlix is ready and whether a video is active (the app suspends its
       zoom during playback), forwards the colour keys that open the app's menu, and pauses media
       when the TV app is sent to the background. It posts nothing but these flags.
       ---------------------------------------------------------------------- */
    (function initStreamFlixTvShellBridge() {
        var SHELL_STORAGE_KEY = 'streamflix-tv-shell';
        var shell = '';
        try {
            if (window.parent === window || !/\bTizen\b/i.test(navigator.userAgent || '')) {
                return;
            }
            var match = /[?&]sftvShell=([a-z]+)/.exec(window.location.search || '');
            if (match) {
                shell = match[1];
                try {
                    window.sessionStorage.setItem(SHELL_STORAGE_KEY, shell);
                } catch (e) {}
            } else {
                try {
                    shell = window.sessionStorage.getItem(SHELL_STORAGE_KEY) || '';
                } catch (e2) {}
            }
        } catch (e3) {
            return;
        }
        if (shell !== 'tizen') {
            return;
        }

        function post(message) {
            message.source = 'streamflix-tv';
            try {
                window.parent.postMessage(message, '*');
            } catch (e) {}
        }

        // Colour keys (registered by the app) open the StreamFlix TV menu.
        var MENU_KEY_CODES = { 403: true, 404: true, 405: true, 406: true };
        window.addEventListener('keydown', function (ev) {
            var code = ev.keyCode || ev.which;
            if (MENU_KEY_CODES[code] || /^ColorF[0-3]/.test(ev.key || '')) {
                ev.preventDefault();
                ev.stopPropagation();
                post({ type: 'menu' });
            }
        }, true);

        // A video is "active" while the player shows one (paused included), so the app keeps the
        // video plane unscaled for the whole playback session.
        var lastVideo = null;
        function updateMedia() {
            var active = false;
            var videos = document.getElementsByTagName('video');
            for (var i = 0; i < videos.length; i++) {
                var v = videos[i];
                if ((v.currentSrc || v.src) && !v.ended) {
                    active = true;
                    break;
                }
            }
            if (active !== lastVideo) {
                lastVideo = active;
                post({ type: 'media', video: active });
            }
        }
        ['loadstart', 'play', 'playing', 'pause', 'ended', 'emptied', 'abort'].forEach(function (type) {
            document.addEventListener(type, updateMedia, true);
        });
        setInterval(updateMedia, 5000);

        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) {
                return;
            }
            var media = document.querySelectorAll('video, audio');
            for (var i = 0; i < media.length; i++) {
                try {
                    media[i].pause();
                } catch (e) {}
            }
        });

        post({ type: 'ready', version: typeof VERSION !== 'undefined' ? VERSION : '' });
        updateMedia();
    })();
