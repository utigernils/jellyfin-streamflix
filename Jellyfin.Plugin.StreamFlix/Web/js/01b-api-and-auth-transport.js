/* StreamFlix Client (01b) — Runtime Detection, Auth Transport, Error Codes & API Fetch */
    function normalizeGuid(id) {
        return String(id || '').replace(/-/g, '').toLowerCase();
    }

    function isJellyfinMediaPlayerApp() {
        try {
            var ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
            if (/JellyfinMediaPlayer|\bJMP\/|JellyfinDesktop/i.test(ua)) {
                return true;
            }
            if (window.NativeShell && window.jmpInfo) {
                return true;
            }
        } catch (e) {}
        return false;
    }

    function getApiClientNativeServerId(ac) {
        try {
            if (ac && ac._serverInfo && ac._serverInfo.Id) {
                return String(ac._serverInfo.Id);
            }
            var sidFn = ac && (ac.__origServerId || ac.serverId);
            if (typeof sidFn === 'function') {
                return String(sidFn.call(ac) || '');
            }
        } catch (e) {}
        return '';
    }

    // StreamFlix-managed credentials belong to one Jellyfin server; never hand them to clients bound to another.
    function isApiClientOnServer(ac, serverId) {
        var nativeSid = getApiClientNativeServerId(ac);
        return !nativeSid || !serverId || normalizeGuid(nativeSid) === normalizeGuid(serverId);
    }

    function hasServerSelectionDom() {
        try {
            return Boolean(document.querySelector('#selectServerPage:not(.hide), .page:not(.hide) .addServerForm'));
        } catch (e) {}
        return false;
    }

    function isServerSelectionRoute() {
        try {
            if (document.querySelector('#fallbackPage:not(.hide)')) {
                return false;
            }
            if (hasServerSelectionDom()) {
                return canSwitchJellyfinServer() || hasHouseholdAccess();
            }
            var h = String(window.location.hash || '').toLowerCase();
            return /^#!?\/(selectserver|addserver)(\.html)?([/?#]|$)/.test(h) && canSwitchJellyfinServer();
        } catch (e) {}
        return false;
    }

    function isSafeJmpScriptPath(rawPath) {
        if (typeof rawPath !== 'string') {
            return false;
        }
        var trimmed = rawPath.trim();
        if (!trimmed || /[?#\\\r\n\t]/.test(trimmed)) {
            return false;
        }
        if (/^(qrc|file):\/+/i.test(trimmed) || /^https?:\/\//i.test(trimmed)) {
            return true;
        }
        return trimmed.charAt(0) === '/' && trimmed.charAt(1) !== '/';
    }

    function getJmpSavedServerUrl() {
        try {
            var mainCfg = window.jmpInfo && window.jmpInfo.settings && window.jmpInfo.settings.main;
            return String((mainCfg && mainCfg.userWebClient) || '').trim();
        } catch (e) {}
        return '';
    }

    function hasJmpSavedServerSwitcher() {
        try {
            return Boolean(window.jmpInfo && isSafeJmpScriptPath(window.jmpInfo.scriptPath) && getJmpSavedServerUrl());
        } catch (e) {}
        return false;
    }

    function canSwitchJellyfinServer() {
        try {
            var ns = window.NativeShell;
            return Boolean(
                hasJmpSavedServerSwitcher()
                || (ns && typeof ns.selectServer === 'function')
                || (ns && ns.AppHost && typeof ns.AppHost.supports === 'function' && ns.AppHost.supports('multiserver'))
                || (window.appHost && typeof window.appHost.supports === 'function' && window.appHost.supports('multiserver'))
                || isJellyfinMediaPlayerApp()
                || document.querySelector('#myPreferencesMenuPage .btnSelectServer:not(.hide), #myPreferencesMenuPage .selectServer:not(.hide)')
            );
        } catch (e) {}
        return false;
    }

    // Kids Mode: switching servers counts as leaving Kids Mode (exit lock applies; unlocked Kids profiles get a session stamp).
    function ensureKidsServerSwitchAllowed(retry) {
        if (!isKidsProfileActive() || getValidKidsExitSession()) {
            return true;
        }
        if (!isKidsExitLockRequired()) {
            saveKidsExitSession('');
            return true;
        }
        requestExitKidsVerification(null).then(function (res) {
            if (res && res.verified) {
                retry();
            }
        });
        return false;
    }

    function stopUiForServerSwitch(closeGate) {
        try {
            closeAccountDropdown();
            stopTvPairSignInPolling();
            stopTvQuickConnectPolling();
            stopHeroVideoPreview(false);
            if (closeGate) {
                closeOverlayGate();
            }
        } catch (e) {}
    }

    var jmpResetBusy = false;
    var jmpSelectorFallbackTimer = null;

    function resetJmpSavedServer(skipConfirm) {
        if (!hasJmpSavedServerSwitcher()) {
            return false;
        }
        if (jmpResetBusy) {
            return true;
        }
        if (!ensureKidsServerSwitchAllowed(function () { resetJmpSavedServer(skipConfirm); })) {
            return false;
        }
        var targetUrl = String(window.jmpInfo.scriptPath).trim().replace(/\/+$/, '') + '/find-webclient.html';
        var currentSavedUrl = getJmpSavedServerUrl();

        var performReset = function () {
            jmpResetBusy = true;
            // Keep the Gate up until navigation starts; the lifecycle tick restores state if the page does not unload.
            stopUiForServerSwitch(false);
            var navigated = false;
            var goNow = function () {
                if (navigated) {
                    return;
                }
                navigated = true;
                try {
                    window.location.href = targetUrl;
                } catch (eNav) {}
                setTimeout(function () { jmpResetBusy = false; }, 4000);
                scheduleLifecycleTick(600);
            };
            try {
                window.jmpInfo.settings.main.userWebClient = '';
            } catch (eSet) {}
            try {
                if (window.api && window.api.settings && typeof window.api.settings.setValue === 'function') {
                    var timer = setTimeout(goNow, 800);
                    window.api.settings.setValue('main', 'userWebClient', '', function () {
                        clearTimeout(timer);
                        goNow();
                    });
                    return true;
                }
            } catch (eApi) {}
            goNow();
            return true;
        };

        if (skipConfirm) {
            return performReset();
        }
        jmpResetBusy = true;
        confirmDialog({
            title: 'Change Desktop Server?',
            message: (currentSavedUrl ? ('Current server: ' + currentSavedUrl + ' — ') : '')
                + 'You will return to the Jellyfin Media Player server address screen to connect to another server. Your sign-in session is kept.',
            confirmText: 'Change Server'
        }).then(function (ok) {
            jmpResetBusy = false;
            if (ok) {
                performReset();
            }
        });
        return true;
    }

    function openJellyfinServerSelector(opts) {
        var options = (opts && typeof opts === 'object') ? opts : {};
        if (!ensureKidsServerSwitchAllowed(function () { openJellyfinServerSelector(options); })) {
            return false;
        }
        if (options.preferJmpAddressScreen && hasJmpSavedServerSwitcher()) {
            return resetJmpSavedServer(Boolean(options.skipConfirm));
        }
        stopUiForServerSwitch(true);

        try {
            if (window.NativeShell && typeof window.NativeShell.selectServer === 'function') {
                window.NativeShell.selectServer();
                return true;
            }
        } catch (eNs) {}

        var navigatedViaNative = false;
        try {
            if (window.Dashboard && typeof window.Dashboard.selectServer === 'function') {
                window.Dashboard.selectServer();
                navigatedViaNative = true;
            } else if (window.Emby && window.Emby.Page && typeof window.Emby.Page.show === 'function') {
                window.Emby.Page.show('/selectserver');
                navigatedViaNative = true;
            }
        } catch (eDash) {
            navigatedViaNative = false;
        }
        if (!navigatedViaNative) {
            try {
                window.location.hash = '#/selectserver';
            } catch (eHash) {}
        }
        scheduleLifecycleTick(0);

        if (hasJmpSavedServerSwitcher()) {
            // JMP web builds without a mounted server list ("Page not found"): fall back to the desktop address screen.
            clearTimeout(jmpSelectorFallbackTimer);
            jmpSelectorFallbackTimer = setTimeout(function () {
                jmpSelectorFallbackTimer = null;
                if (hasServerSelectionDom()) {
                    return;
                }
                if (/^#!?\/(selectserver|addserver)/i.test(String(window.location.hash || ''))) {
                    window.location.hash = '#/home';
                }
                resetJmpSavedServer(false);
            }, 700);
        }
        return true;
    }

    function isBundledLocalProtocolOnly() {
        try {
            if (window.location && /^(file|qrc):/i.test(window.location.protocol || '')) {
                return true;
            }
        } catch (e) {}
        return false;
    }

    function isStreamFlixRuntimeEnabled() {
        if (state.pluginDisabled || isBundledLocalProtocolOnly()) {
            return false;
        }
        if (state.config && state.config.enableStreamFlixUi === false) {
            return false;
        }
        return true;
    }

    function resolveActiveApiClient() {
        try {
            if (window.ApiClient) {
                return window.ApiClient;
            }
            var mgrs = [
                window.ServerConnections,
                window.ConnectionManager,
                window.Emby && window.Emby.ConnectionManager
            ];
            for (var i = 0; i < mgrs.length; i++) {
                var cm = mgrs[i];
                if (cm && typeof cm.currentApiClient === 'function') {
                    var cur = cm.currentApiClient();
                    if (cur) {
                        return cur;
                    }
                }
            }
        } catch (e) {}
        return null;
    }

    function resolveDetectedSubpathPrefix() {
        try {
            if (typeof document !== 'undefined') {
                var curtain = document.getElementById('sf-boot-curtain');
                var attr = curtain && curtain.getAttribute('data-sf-base');
                if (attr) {
                    var cleanAttr = String(attr).trim().replace(/\/+$/, '');
                    if (cleanAttr && cleanAttr !== '/') {
                        return cleanAttr.charAt(0) === '/' ? cleanAttr : ('/' + cleanAttr);
                    }
                }
            }
            if (typeof window !== 'undefined' && window.location && window.location.pathname) {
                var p = String(window.location.pathname);
                var low = p.toLowerCase();
                var webIdx = low.indexOf('/web/');
                if (webIdx === -1 && /\/web$/i.test(p)) {
                    webIdx = p.length - 4;
                }
                if (webIdx > 0) {
                    var sub = p.slice(0, webIdx).replace(/\/+$/, '');
                    if (sub && sub !== '/') {
                        return sub.charAt(0) === '/' ? sub : ('/' + sub);
                    }
                }
            }
        } catch (e) {}
        return '';
    }

    function apiBase() {
        var ac = resolveActiveApiClient();
        if (ac && typeof ac.serverAddress === 'function') {
            var addr = ac.serverAddress();
            if (addr) {
                return addr.replace(/\/+$/, '');
            }
        }
        return window.location.origin + resolveDetectedSubpathPrefix();
    }

    function isSafeSameOriginUrl(urlStr) {
        if (!urlStr || typeof urlStr !== 'string') {
            return false;
        }
        var trimmed = urlStr.trim();
        if (!trimmed || trimmed.indexOf('//') === 0) {
            return false;
        }
        if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https?:/i.test(trimmed)) {
            return false;
        }
        try {
            var resolved = new URL(trimmed, window.location.origin);
            if (resolved.origin === window.location.origin) {
                return true;
            }
            var base = apiBase();
            if (base) {
                var baseOrigin = new URL(base, window.location.origin).origin;
                if (resolved.origin === baseOrigin) {
                    return true;
                }
            }
        } catch (e) {}
        return false;
    }

    function getJellyfinDeviceInfo() {
        var deviceId = 'streamflix-web-client';
        var deviceName = 'StreamFlix Web';
        var appName = 'Jellyfin Web';
        var appVersion = '10.11.0';
        try {
            var storedDeviceId = localStorage.getItem('_deviceId2');
            if (storedDeviceId) {
                deviceId = storedDeviceId;
            }
            var ac = resolveActiveApiClient();
            if (ac) {
                if (typeof ac.deviceId === 'function' && ac.deviceId()) {
                    deviceId = ac.deviceId();
                } else if (ac._deviceId) {
                    deviceId = ac._deviceId;
                }
                if (typeof ac.deviceName === 'function' && ac.deviceName()) {
                    deviceName = ac.deviceName();
                } else if (ac._deviceName) {
                    deviceName = ac._deviceName;
                }
                if (typeof ac.appName === 'function' && ac.appName()) {
                    appName = ac.appName();
                } else if (ac._appName) {
                    appName = ac._appName;
                }
                if (typeof ac.appVersion === 'function' && ac.appVersion()) {
                    appVersion = ac.appVersion();
                } else if (ac._appVersion) {
                    appVersion = ac._appVersion;
                }
            }
        } catch (e) {}
        return {
            deviceId: deviceId,
            deviceName: deviceName,
            appName: appName,
            appVersion: appVersion
        };
    }

    function getEmbyAuthHeader(token) {
        var dev = getJellyfinDeviceInfo();
        var cleanTok = sanitizeHeaderField(token);
        var header = 'MediaBrowser Client="' + sanitizeHeaderField(dev.appName)
            + '", Device="' + sanitizeHeaderField(dev.deviceName)
            + '", DeviceId="' + sanitizeHeaderField(dev.deviceId)
            + '", Version="' + sanitizeHeaderField(dev.appVersion) + '"';
        if (cleanTok) {
            header += ', Token="' + cleanTok + '"';
        }
        return header;
    }

    function isAdminRouteHash() {
        if (state.embeddedAdminModalOpen) {
            return true;
        }
        var h = (window.location.hash || '').toLowerCase();
        return h.indexOf('configurationpage') !== -1
            || h.indexOf('dashboard') !== -1
            || h.indexOf('#/metadata') === 0
            || h.indexOf('#!/metadata') === 0;
    }

    function saveAdminAuth(authObj) {
        if (!authObj || !authObj.accessToken || !authObj.userId) {
            return;
        }
        var clean = {
            userId: String(authObj.userId),
            userName: String(authObj.userName || (authObj.user && (authObj.user.Name || authObj.user.name)) || 'Administrator'),
            accessToken: String(authObj.accessToken),
            serverId: String(authObj.serverId || (state.config && state.config.serverId) || ''),
            user: authObj.user || {
                Id: String(authObj.userId),
                Name: String(authObj.userName || 'Administrator'),
                Policy: { IsAdministrator: true }
            }
        };
        if (!clean.user.Policy && clean.user.policy) {
            clean.user.Policy = clean.user.policy;
        }
        if (!clean.user.Policy) {
            clean.user.Policy = { IsAdministrator: true };
        } else {
            clean.user.Policy.IsAdministrator = true;
        }
        state.adminAuth = clean;
        saveJson(ADMIN_AUTH_KEY, clean);
    }

    function clearAdminAuth() {
        state.adminAuth = null;
        state.adminWarmAttempted = false;
        saveJson(ADMIN_AUTH_KEY, null);
    }

    function getActiveAdminAuthForRoute() {
        if (!isAdminRouteHash()) {
            return null;
        }
        if ((state.config && state.config.isGuestPass) || (state.googleUser && state.googleUser.authKind === 'guest_pass')) {
            return null;
        }
        if (state.adminAuth && state.adminAuth.accessToken && state.adminAuth.userId) {
            return state.adminAuth;
        }
        return null;
    }

    function getActiveToken() {
        var ac = resolveActiveApiClient();
        if (!isStreamFlixRuntimeEnabled()) {
            return ac && typeof ac.accessToken === 'function' ? ac.accessToken() : null;
        }
        var adm = getActiveAdminAuthForRoute();
        if (adm) {
            return adm.accessToken;
        }
        if (isAdminRouteHash()) {
            if (state.activeProfile && state.activeProfile.isAdmin && state.activeProfile.accessToken) {
                return state.activeProfile.accessToken;
            }
            if (!state.activeProfile && ac && typeof ac.accessToken === 'function') {
                return ac.accessToken();
            }
            if (ac && ac._currentUser && ac._currentUser.Policy && ac._currentUser.Policy.IsAdministrator && typeof ac.accessToken === 'function') {
                return ac.accessToken();
            }
            return null;
        }
        return (state.activeProfile && state.activeProfile.accessToken)
            || (ac && typeof ac.accessToken === 'function' ? ac.accessToken() : null);
    }

    function getActiveUserId() {
        var ac = resolveActiveApiClient();
        if (!isStreamFlixRuntimeEnabled()) {
            return ac && typeof ac.getCurrentUserId === 'function' ? ac.getCurrentUserId() : null;
        }
        var adm = getActiveAdminAuthForRoute();
        if (adm) {
            return adm.userId;
        }
        if (isAdminRouteHash()) {
            if (state.activeProfile && state.activeProfile.isAdmin && state.activeProfile.jellyfinUserId) {
                return state.activeProfile.jellyfinUserId;
            }
            if (!state.activeProfile && ac && typeof ac.getCurrentUserId === 'function') {
                return ac.getCurrentUserId();
            }
            if (ac && ac._currentUser && ac._currentUser.Policy && ac._currentUser.Policy.IsAdministrator && typeof ac.getCurrentUserId === 'function') {
                return ac.getCurrentUserId();
            }
            return null;
        }
        return (state.activeProfile && state.activeProfile.jellyfinUserId)
            || (ac && typeof ac.getCurrentUserId === 'function' ? ac.getCurrentUserId() : null);
    }

    function buildJellyfinAuthHeaders(extraHeaders) {
        var h = {};
        if (extraHeaders) {
            Object.keys(extraHeaders).forEach(function (k) {
                h[k] = extraHeaders[k];
            });
        }
        if (!h['Accept']) {
            h['Accept'] = 'application/json';
        }
        var token = sanitizeHeaderField(getActiveToken());
        if (token) {
            var authVal = getEmbyAuthHeader(token);
            h['Authorization'] = authVal;
            h['X-Emby-Authorization'] = authVal;
            h['X-Emby-Token'] = token;
        }
        return h;
    }

    function stampServerIdOnItems(payload) {
        try {
            var sid = resolveKnownServerId();
            if (!sid || !payload) {
                return payload;
            }
            var list = Array.isArray(payload) ? payload : (Array.isArray(payload.Items) ? payload.Items : null);
            if (list) {
                for (var i = 0; i < list.length; i++) {
                    if (list[i] && typeof list[i] === 'object') {
                        if (!list[i].ServerId) {
                            list[i].ServerId = sid;
                        }
                        if (list[i].Id) {
                            putCachedItem(list[i].Id, list[i]);
                        }
                    }
                }
            } else if (payload.Id && !payload.ServerId) {
                payload.ServerId = sid;
                putCachedItem(payload.Id, payload);
            }
        } catch (e) {}
        return payload;
    }

    var CLIENT_ERROR_CODE_MAP = {
        google_required: 'SF-AUTH-101',
        auth_required: 'SF-AUTH-101',
        jellyfin_auth_required: 'SF-AUTH-110',
        invalid_credentials: 'SF-AUTH-102',
        login_locked: 'SF-AUTH-103',
        google_disabled: 'SF-AUTH-104',
        google_not_configured: 'SF-AUTH-104',
        google_unverified: 'SF-AUTH-105',
        not_approved: 'SF-AUTH-106',
        standard_login_disabled: 'SF-AUTH-107',
        admin_fallback_disabled: 'SF-AUTH-108',
        lan_only: 'SF-AUTH-108',
        remote_access_disabled: 'SF-AUTH-111',
        cross_origin_forbidden: 'SF-AUTH-112',
        quickconnect_disabled: 'SF-AUTH-107',
        quickconnect_invalid: 'SF-AUTH-102',
        quickconnect_expired: 'SF-AUTH-102',
        oidc_disabled: 'SF-OIDC-201',
        oidc_unconfigured: 'SF-OIDC-201',
        oidc_discovery_failed: 'SF-OIDC-202',
        oidc_state_invalid: 'SF-OIDC-203',
        oidc_handoff_expired: 'SF-OIDC-203',
        oidc_begin_failed: 'SF-OIDC-204',
        oidc_exchange_failed: 'SF-OIDC-204',
        oidc_callback_error: 'SF-OIDC-205',
        oidc_session_invalid: 'SF-OIDC-205',
        oidc_not_approved: 'SF-OIDC-205',
        oidc_poll_invalid: 'SF-OIDC-206',
        profile_not_found: 'SF-PROF-300',
        profile_unlinked: 'SF-PROF-301',
        auth_failed: 'SF-PROF-302',
        user_disabled: 'SF-PROF-303',
        google_lock: 'SF-PROF-304',
        google_locked: 'SF-PROF-304',
        google_lock_forbidden: 'SF-PROF-304',
        admin_link_forbidden: 'SF-PROF-305',
        link_change_forbidden: 'SF-PROF-305',
        invalid_link: 'SF-PROF-306',
        admin_profile_required: 'SF-PROF-307',
        profile_account_mismatch: 'SF-PROF-307',
        profile_protection_required: 'SF-PROF-307',
        bedtime_locked: 'SF-PROF-308',
        profile_bedtime_locked: 'SF-PROF-308',
        pin_required: 'SF-PIN-310',
        adult_pin_required: 'SF-PIN-311',
        pin_invalid: 'SF-PIN-312',
        pin_locked: 'SF-PIN-313',
        seerr_forbidden: 'SF-SEERR-401',
        seerr_permission_denied: 'SF-SEERR-401',
        seerr_cancel_forbidden: 'SF-SEERR-401',
        seerr_unreachable: 'SF-SEERR-402',
        seerr_timeout: 'SF-SEERR-403',
        seerr_request_failed: 'SF-SEERR-404',
        seerr_cancel_failed: 'SF-SEERR-404',
        invalid_media: 'SF-SEERR-404',
        seerr_quota_exceeded: 'SF-SEERR-405',
        seerr_rate_limited: 'SF-SEERR-406',
        rate_limited: 'SF-REQ-749',
        guest_passes_disabled: 'SF-GUEST-501',
        guest_invalid: 'SF-GUEST-502',
        guest_expired: 'SF-GUEST-502',
        guest_handoff_missing: 'SF-GUEST-502',
        guest_handoff_expired: 'SF-GUEST-502',
        guest_locked: 'SF-GUEST-503',
        guest_pass_restricted: 'SF-GUEST-504',
        guest_pass_permission_required: 'SF-GUEST-504',
        guest_profile_locked: 'SF-GUEST-504',
        guest_profile_invalid: 'SF-GUEST-504',
        guest_user_unavailable: 'SF-GUEST-504',
        guest_auth_failed: 'SF-GUEST-504',
        guest_admin_forbidden: 'SF-GUEST-505',
        admin_profile_forbidden: 'SF-GUEST-505',
        admin_required: 'SF-ADMIN-601',
        admin_only: 'SF-ADMIN-601',
        admin_not_found: 'SF-REQ-743',
        admin_token_failed: 'SF-SRV-750',
        boot_blocked: 'SF-BOOT-001',
        room_not_found: 'SF-WP-622',
        host_only: 'SF-WP-621',
        watch_party_disabled: 'SF-WP-621',
        watchparty_disabled: 'SF-WP-621',
        watchparty_media_forbidden: 'SF-WP-621',
        guest_forbidden: 'SF-WP-621',
        external_profile_forbidden: 'SF-WP-621',
        kids_forbidden: 'SF-WP-621',
        invalid_position: 'SF-WP-620',
        invalid_targets: 'SF-WP-620',
        invalid_payload: 'SF-REQ-740',
        invalid_item_id: 'SF-REQ-740',
        invalid_code: 'SF-REQ-740',
        code_expired: 'SF-REQ-744',
        item_not_found: 'SF-REQ-744',
        ui_render_fault: 'SF-UI-801',
        client_api_disabled: 'SF-API-901',
        client_api_auth_required: 'SF-API-902',
        client_api_scope_disabled: 'SF-API-903',
        client_api_rate_limited: 'SF-API-904',
        client_api_origin_denied: 'SF-API-905'
    };

    function resolveStreamFlixErrorCode(status, symbolicCode, path) {
        var sym = String(symbolicCode || '').trim().toLowerCase();
        var p = String(path || '').toLowerCase();
        if (sym === 'rate_limited' && p.indexOf('/seerr/') !== -1) {
            return 'SF-SEERR-406';
        }
        if (sym && CLIENT_ERROR_CODE_MAP[sym]) {
            return CLIENT_ERROR_CODE_MAP[sym];
        }
        if (p.indexOf('/api/v1/') !== -1) {
            if (status === 400) { return 'SF-REQ-740'; }
            if (status === 401) { return 'SF-API-902'; }
            if (status === 403) { return 'SF-API-903'; }
            if (status === 404) { return 'SF-REQ-744'; }
            if (status === 429) { return 'SF-API-904'; }
            return 'SF-SRV-750';
        }
        if (p.indexOf('/adminconfig') !== -1) {
            return status === 403 ? 'SF-ADMIN-601' : 'SF-ADMIN-602';
        }
        if (p.indexOf('/auth/tvpair/') !== -1) {
            if (status === 429) { return 'SF-AUTH-103'; }
            if (status === 401) { return 'SF-AUTH-101'; }
            if (status === 403) { return 'SF-REQ-743'; }
            if (status === 404) { return 'SF-REQ-744'; }
            return status === 400 ? 'SF-REQ-740' : 'SF-SRV-750';
        }
        if (p.indexOf('/seerr/') !== -1) {
            if (status === 504) { return 'SF-SEERR-403'; }
            if (status === 429) { return 'SF-SEERR-405'; }
            if (status === 403) { return 'SF-SEERR-401'; }
            return status >= 500 ? 'SF-SEERR-402' : 'SF-SEERR-404';
        }
        if (p.indexOf('/oidc/') !== -1) {
            return (status === 401 || status === 403) ? 'SF-OIDC-205' : 'SF-OIDC-204';
        }
        if (p.indexOf('/guest') !== -1) {
            return status === 429 ? 'SF-GUEST-503' : (status === 403 ? 'SF-GUEST-504' : 'SF-GUEST-502');
        }
        if (p.indexOf('/watchparty') !== -1) {
            return status === 404 ? 'SF-WP-622' : (status === 403 ? 'SF-WP-621' : 'SF-WP-620');
        }
        if (p.indexOf('/profiles') !== -1) {
            if (status === 409) { return 'SF-PROF-301'; }
            if (status === 429) { return 'SF-PIN-313'; }
            if (status === 404) { return 'SF-PROF-300'; }
            return 'SF-PROF-306';
        }
        if (p.indexOf('/hub/bootstrap') !== -1) {
            return status === 401 ? 'SF-AUTH-101' : 'SF-HUB-701';
        }
        if (status === 400) { return 'SF-REQ-740'; }
        if (status === 401) { return 'SF-AUTH-101'; }
        if (status === 403) { return 'SF-REQ-743'; }
        if (status === 404) { return 'SF-REQ-744'; }
        if (status === 429) { return 'SF-REQ-749'; }
        return status >= 500 ? 'SF-SRV-750' : '';
    }

    var STREAMFLIX_GITHUB_ERROR_DOCS_URL = 'https://github.com/streamflix-dev/jellyfin-streamflix/wiki/Error-Codes';

    function extractStreamFlixErrorCode(text) {
        var m = /\b(SF-[A-Z]+-\d{2,3})\b/.exec(String(text || '').toUpperCase());
        return m ? m[1] : '';
    }

    function getStreamFlixErrorDocsUrl(code) {
        var extracted = extractStreamFlixErrorCode(code);
        if (extracted) {
            return STREAMFLIX_GITHUB_ERROR_DOCS_URL + '#' + extracted.toLowerCase();
        }
        return STREAMFLIX_GITHUB_ERROR_DOCS_URL;
    }

    function sanitizeDiagnosticText(raw) {
        return String(raw || '')
            .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[redacted-email]')
            .replace(/(token|api_key|secret|stateId|pollSecret)=[^&\s]+/gi, '$1=[redacted]')
            .slice(0, 280);
    }

    function buildDiagnosticReportMarkdown(opts) {
        opts = opts || {};
        var last = state.lastDiagnosticError || {};
        var rawCode = opts.code || extractStreamFlixErrorCode(opts.message) || extractStreamFlixErrorCode(last.code) || '';
        var code = rawCode || 'Manual snapshot';
        var cleanRoute = String(opts.route || last.route || ((window.location && window.location.hash) || '#/home')).split('?')[0];
        var sub = resolveDetectedSubpathPrefix() || '/ (root)';
        var lines = [
            '### StreamFlix Diagnostic Report',
            '- **Error Code:** `' + code + '`',
            '- **Reference Guide:** ' + getStreamFlixErrorDocsUrl(rawCode),
            '- **StreamFlix Version:** `' + ((state.config && state.config.version) || VERSION) + '`',
            '- **HTTP Status / Endpoint:** `' + (opts.status || last.status || 'n/a') + '` · `' + sanitizeDiagnosticText(cleanRoute) + '`',
            '- **Subpath / Layout:** `' + sub + '` · `' + (isJellyfinMediaPlayerApp() ? 'Desktop (JMP)' : 'Web Browser') + '`',
            '- **Phase:** `' + (state.appPhase || 'UNKNOWN') + '`',
            '- **Message:** ' + sanitizeDiagnosticText(opts.message || last.message || 'Manual diagnostic snapshot'),
            '- **Timestamp (UTC):** `' + new Date().toISOString() + '`'
        ];
        return lines.join('\n');
    }

    function isPromptOnlyErrorCode(symbolicCode) {
        var c = String(symbolicCode || '').toLowerCase();
        return c === 'google_required' || c === 'pin_required' || c === 'adult_pin_required';
    }

    var DEFAULT_API_TIMEOUT_MS = 12000;
    var activeEpochControllers = {
        profile: [],
        category: [],
        modal: []
    };
    var renderedFaultLogCount = 0;

    function abortNavigationEpoch(scope) {
        var targets = scope === 'profile'
            ? ['profile', 'category', 'modal']
            : (scope && activeEpochControllers[scope] ? [scope] : []);
        for (var t = 0; t < targets.length; t++) {
            var bucket = activeEpochControllers[targets[t]];
            if (!Array.isArray(bucket) || !bucket.length) {
                continue;
            }
            activeEpochControllers[targets[t]] = [];
            for (var i = 0; i < bucket.length; i++) {
                try {
                    bucket[i].__sfNavigationAborted = true;
                    bucket[i].abort();
                } catch (eAb) {}
            }
        }
    }

    function safeRenderBoundary(scope, renderFn, fallbackValue) {
        try {
            return renderFn();
        } catch (err) {
            var fallback = fallbackValue !== undefined ? fallbackValue : '';
            if (renderedFaultLogCount < 25) {
                renderedFaultLogCount++;
                var msg = sanitizeDiagnosticText((err && err.message) || String(err || 'Render fault'));
                state.lastDiagnosticError = {
                    code: 'SF-UI-801',
                    status: 'client-ui',
                    route: String(scope || 'ui'),
                    message: msg,
                    at: Date.now()
                };
                if (typeof console !== 'undefined' && typeof console.warn === 'function') {
                    console.warn('[StreamFlix SF-UI-801] Isolated UI render fault in ' + scope + ': ' + msg + ' — ' + getStreamFlixErrorDocsUrl('SF-UI-801'));
                }
            }
            return fallback;
        }
    }

    function apiFetch(path, options) {
        var rawOpts = options || {};
        var fetchOpts = {};
        Object.keys(rawOpts).forEach(function (k) {
            if (k !== 'timeoutMs' && k !== 'epochScope') {
                fetchOpts[k] = rawOpts[k];
            }
        });
        fetchOpts.headers = buildJellyfinAuthHeaders(rawOpts.headers);
        var isStreamFlixApi = path.indexOf('/StreamFlix/') === 0;
        if (isStreamFlixApi && state.googleUser && state.googleUser.token) {
            fetchOpts.headers['X-StreamFlix-Session'] = state.googleUser.token;
        }

        var timeoutMs = typeof rawOpts.timeoutMs === 'number' ? rawOpts.timeoutMs : DEFAULT_API_TIMEOUT_MS;
        var epochScope = rawOpts.epochScope || '';
        var ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
        var timeoutId = null;
        var timedOut = false;

        if (ctrl) {
            if (rawOpts.signal) {
                if (rawOpts.signal.aborted) {
                    try { ctrl.abort(); } catch (ePreAb) {}
                } else if (typeof rawOpts.signal.addEventListener === 'function') {
                    rawOpts.signal.addEventListener('abort', function () {
                        try { ctrl.abort(); } catch (eExtAb) {}
                    }, { once: true });
                }
            }
            fetchOpts.signal = ctrl.signal;
            if (timeoutMs > 0) {
                timeoutId = setTimeout(function () {
                    timedOut = true;
                    try { ctrl.abort(); } catch (eTo) {}
                }, timeoutMs);
            }
            if (epochScope && activeEpochControllers[epochScope]) {
                activeEpochControllers[epochScope].push(ctrl);
            }
        }

        var cleanupRequestTracking = function () {
            if (timeoutId) {
                clearTimeout(timeoutId);
                timeoutId = null;
            }
            if (ctrl && epochScope && activeEpochControllers[epochScope]) {
                var idx = activeEpochControllers[epochScope].indexOf(ctrl);
                if (idx !== -1) {
                    activeEpochControllers[epochScope].splice(idx, 1);
                }
            }
        };

        var fetchFn = nativeFetch || window.fetch;
        return fetchFn(apiBase() + path, fetchOpts).then(function (res) {
            cleanupRequestTracking();
            if (!res.ok) {
                return res.text().then(function (txt) {
                    var msg = 'HTTP ' + res.status;
                    var parsed = null;
                    try {
                        parsed = JSON.parse(txt);
                        if (parsed && parsed.message) {
                            msg = parsed.message;
                        }
                    } catch (e) {
                        if (txt && txt.length < 300) {
                            msg = txt;
                        }
                    }
                    var symCode = (parsed && parsed.code) || '';
                    var sfCode = (parsed && parsed.errorCode) || resolveStreamFlixErrorCode(res.status, symCode, path);
                    var displayMsg = msg;
                    if (sfCode && !isPromptOnlyErrorCode(symCode) && displayMsg.indexOf(sfCode) === -1) {
                        displayMsg = displayMsg + ' (' + sfCode + ')';
                    }
                    var err = new Error(displayMsg);
                    err.rawMessage = msg;
                    err.status = res.status;
                    err.code = symCode;
                    err.errorCode = sfCode;
                    err.data = parsed;
                    if (!isPromptOnlyErrorCode(symCode)) {
                        state.lastDiagnosticError = {
                            code: sfCode || ('HTTP-' + res.status),
                            status: res.status,
                            route: String(path || '').split('?')[0],
                            message: sanitizeDiagnosticText(displayMsg),
                            at: Date.now()
                        };
                    }
                    if (isStreamFlixApi && err.code === 'google_required') {
                        handleHouseholdSessionLost();
                    }
                    throw err;
                });
            }
            var ct = res.headers.get('content-type') || '';
            if (ct.indexOf('application/json') !== -1) {
                return res.json().then(stampServerIdOnItems);
            }
            return res.text();
        }, function (fetchErr) {
            cleanupRequestTracking();
            if (timedOut) {
                var toErr = new Error('Server request timed out after ' + Math.round(timeoutMs / 1000) + 's (SF-HUB-701)');
                toErr.code = 'request_timeout';
                toErr.errorCode = 'SF-HUB-701';
                toErr.isTimeout = true;
                state.lastDiagnosticError = {
                    code: 'SF-HUB-701',
                    status: 'timeout',
                    route: String(path || '').split('?')[0],
                    message: toErr.message,
                    at: Date.now()
                };
                throw toErr;
            }
            if (ctrl && ctrl.__sfNavigationAborted) {
                var navErr = new Error('Superseded navigation request cancelled');
                navErr.code = 'navigation_aborted';
                navErr.isNavigationAbort = true;
                throw navErr;
            }
            throw fetchErr;
        });
    }

    function isKnownTopLevelViewId(parentId) {
        if (!parentId) {
            return false;
        }
        var normPid = normalizeGuid(parentId);
        var views = (state.hubData && Array.isArray(state.hubData.views)) ? state.hubData.views : [];
        for (var i = 0; i < views.length; i++) {
            if (views[i] && normalizeGuid(views[i].Id) === normPid) {
                return true;
            }
        }
        var h = (window.location.hash || '');
        if (h.indexOf(parentId) !== -1 && (h.indexOf('topParentId=') !== -1 || h.indexOf('#/list') === 0 || h.indexOf('#/movies') === 0 || h.indexOf('#/tv') === 0)) {
            return true;
        }
        return false;
    }

    function inferItemTypesForParentOrRoute(parentId, existingTypes) {
        if (existingTypes) {
            return existingTypes;
        }
        if (parentId && parentId !== 'undefined' && parentId !== 'null') {
            var normPid = normalizeGuid(parentId);
            var views = (state.hubData && Array.isArray(state.hubData.views)) ? state.hubData.views : [];
            for (var i = 0; i < views.length; i++) {
                var v = views[i];
                if (v && normalizeGuid(v.Id) === normPid) {
                    var ct = (v.CollectionType || '').toLowerCase();
                    var vName = (v.Name || '').toLowerCase();
                    if (ct === 'movies' || vName.indexOf('movie') !== -1) {
                        return 'Movie';
                    }
                    if (ct === 'tvshows' || vName.indexOf('show') !== -1 || vName.indexOf('tv') !== -1) {
                        return 'Series';
                    }
                    if (ct === 'boxsets' || vName.indexOf('collection') !== -1) {
                        return 'BoxSet';
                    }
                }
            }
            try {
                var safePidSel = cssEscape(parentId);
                var links = document.querySelectorAll('a[href*="' + safePidSel + '"], [data-id="' + safePidSel + '"]');
                for (var j = 0; j < links.length; j++) {
                    var href = (links[j].getAttribute('href') || '').toLowerCase();
                    var dType = (links[j].getAttribute('data-collectiontype') || '').toLowerCase();
                    var lText = (links[j].textContent || '').trim().toLowerCase();
                    if (href.indexOf('collectiontype=movies') !== -1 || href.indexOf('#/movies') !== -1 || dType === 'movies' || lText === 'movies') {
                        return 'Movie';
                    }
                    if (href.indexOf('collectiontype=tvshows') !== -1 || href.indexOf('#/tv') !== -1 || dType === 'tvshows' || lText === 'shows' || lText === 'tv shows') {
                        return 'Series';
                    }
                    if (href.indexOf('collectiontype=boxsets') !== -1 || dType === 'boxsets' || lText === 'collections') {
                        return 'BoxSet';
                    }
                }
            } catch (e) {}
        }
        var h = (window.location.hash || '').toLowerCase();
        if (h.indexOf('#/movies') === 0 || h.indexOf('collectiontype=movies') !== -1) {
            return 'Movie';
        }
        if (h.indexOf('#/tv') === 0 || h.indexOf('collectiontype=tvshows') !== -1) {
            return 'Series';
        }
        if (h.indexOf('collectiontype=boxsets') !== -1 || h.indexOf('#/list') === 0) {
            return 'BoxSet,Movie,Series';
        }
        return '';
    }

    function getProfileAvatarUrl(prof) {
        if (!prof || !prof.id || !prof.useCustomAvatarImage || !prof.avatarImageTag) {
            return '';
        }
        var safeId = String(prof.id || '').trim();
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(safeId)) {
            return '';
        }
        // Native <img> loads cannot send session headers; the scoped capability token (t) authorizes them server-side.
        var token = String(prof.avatarToken || '');
        return apiBase() + '/StreamFlix/Profiles/' + encodeURIComponent(safeId) + '/Avatar?v=' + encodeURIComponent(String(prof.avatarImageTag))
            + (/^[0-9a-f]{32}$/i.test(token) ? '&t=' + encodeURIComponent(token) : '');
    }

    function getProfileAvatarInnerHtml(prof, extraImgClass) {
        var emoji = escapeHtml((prof && (prof.icon || prof.avatarEmoji)) || '🎬');
        var url = getProfileAvatarUrl(prof);
        if (!url) {
            return emoji;
        }
        var cls = 'bfx-prof-custom-img' + (extraImgClass ? (' ' + extraImgClass) : '');
        return '<span class="bfx-prof-emoji-fb" aria-hidden="true">' + emoji + '</span>'
            + '<img class="' + escapeHtml(cls) + '" src="' + escapeHtml(url) + '" alt="" data-bfx-avatar-img="1" />';
    }

    if (typeof document !== 'undefined' && document.addEventListener && !window.__bfxAvatarErrBound) {
        window.__bfxAvatarErrBound = true;
        document.addEventListener('error', function (ev) {
            var t = ev && ev.target;
            if (t && t.tagName === 'IMG' && t.getAttribute && t.getAttribute('data-bfx-avatar-img') === '1') {
                t.style.display = 'none';
            }
        }, true);
    }

    /* ----------------------------------------------------------------------
       Multi-Language UI Localization Engine (Auto + 14 Languages)
       ---------------------------------------------------------------------- */
    var SF_SUPPORTED_LANGUAGES = [
        { code: 'auto', label: 'Auto (Match Browser / Jellyfin)' },
        { code: 'en', label: 'English' },
        { code: 'es', label: 'Español' },
        { code: 'fr', label: 'Français' },
        { code: 'de', label: 'Deutsch' },
        { code: 'pt', label: 'Português' },
        { code: 'it', label: 'Italiano' },
        { code: 'nl', label: 'Nederlands' },
        { code: 'pl', label: 'Polski' },
        { code: 'ru', label: 'Русский' },
        { code: 'tr', label: 'Türkçe' },
        { code: 'ja', label: '日本語' },
        { code: 'ko', label: '한국어' },
        { code: 'zh', label: '简体中文' },
        { code: 'ar', label: 'العربية' }
    ];

    var SF_LANG_SET = {
        en: 1, es: 1, fr: 1, de: 1, pt: 1, it: 1, nl: 1,
        pl: 1, ru: 1, tr: 1, ja: 1, ko: 1, zh: 1, ar: 1
    };

    var SF_I18N = {
        en: {
            nav_home: 'Home', nav_shows: 'Shows', nav_movies: 'Movies', nav_hot: 'New & Popular',
            nav_livetv: 'Live TV', nav_collections: 'Collections', nav_top10: 'Top 10', nav_mylist: 'My List',
            nav_search: 'Search', nav_new_hot: 'New & Hot',
            surprise_me: 'Surprise Me', play: 'Play', resume: 'Resume', more_info: 'More Info',
            trailer: 'Trailer', episodes: 'Episodes', more_like_this: 'More Like This', shuffle: 'Shuffle',
            explore_all: 'Explore all', new_badge: 'New',
            search_placeholder: 'Titles, genres…', search_placeholder_req: 'Titles, genres, or request…',
            row_mymedia: 'My Media', row_continue: 'Continue Watching for {name}', row_nextup: 'Next Up',
            row_recent_in: 'Recently Added in {name}', row_new_movies: 'New Movies', row_new_shows: 'New Shows',
            row_livetv_now: 'Live TV · On Now', row_top_picks: 'Top Picks for {name}',
            row_watch_again: 'Watch It Again', row_acclaimed: 'Critically Acclaimed', row_gems: 'Hidden Gems',
            row_seerr_trending: 'Trending Now', row_seerr_movies: 'Popular Movies to Request', row_seerr_tv: 'Popular Series to Request',
            row_because_watched: 'Because you watched',
            row_top10_today: 'Top 10 in {brand} Today', row_top10_kids: 'Top 10 Kids Favorites Today',
            row_top10_rated: 'Top 10 Highest Rated', row_top10_recent: 'Top 10 Recently Added',
            whos_watching: 'Who\'s watching?', manage_profiles: 'Manage Profiles', done: 'Done',
            add_profile: 'Add Profile', pick_profile_sub: 'Pick your profile to jump back into your shows.',
            sign_in: 'Sign in', sign_out: 'Sign out', exit_guest: 'Exit Guest Pass',
            continue_google: 'Continue with Google', scan_phone: 'Scan with Phone', hide_phone_qr: 'Hide Phone QR',
            have_guest_pass: 'Have a Guest Pass?', guest_pass: 'Guest Pass', guest_passes: 'Guest Passes',
            watch_together: 'Watch Together', media_requests: 'Media Requests', settings: 'Settings',
            client_settings: 'Client Settings', switch_server: 'Switch Server', cast: 'Cast', casting: 'Casting', quick_connect: 'Quick Connect',
            exit_kids: 'Exit Kids Mode', manage: 'Manage', dashboard: 'Dashboard',
            skip_intro: 'Skip Intro', skip_recap: 'Skip Recap', skip_credits: 'Skip Credits',
            skip_preview: 'Skip Preview', skip_ad: 'Skip Ad',
            next_episode: 'Next Episode', up_next: 'Up Next', play_next: 'Play Next', watch_credits: 'Watch Credits',
            ui_size: 'UI Size', ui_size_standard: 'Standard', ui_size_large: 'Large', app_language: 'App Language',
            chapters: 'Chapters', playback_speed: 'Playback Speed', sleep_timer: 'Sleep Timer', undo: 'Undo',
            skipped_intro: 'Skipped Intro', skipped_recap: 'Skipped Recap', quick_jump: 'Quick Jump',
            ready_badge: '{n} Ready', upload_photo: 'Upload Photo', remove_photo: 'Remove Photo', unwatched: 'Unwatched', all: 'All'
        },
        es: {
            nav_home: 'Inicio', nav_shows: 'Series', nav_movies: 'Películas', nav_hot: 'Novedades populares',
            nav_livetv: 'TV en vivo', nav_collections: 'Colecciones', nav_top10: 'Top 10', nav_mylist: 'Mi lista',
            nav_search: 'Buscar', nav_new_hot: 'Novedades',
            surprise_me: 'Sorpréndeme', play: 'Reproducir', resume: 'Reanudar', more_info: 'Más información',
            trailer: 'Tráiler', episodes: 'Episodios', more_like_this: 'Más títulos similares', shuffle: 'Aleatorio',
            explore_all: 'Ver todo', new_badge: 'Nuevo',
            search_placeholder: 'Títulos, géneros…', search_placeholder_req: 'Títulos, géneros o solicitar…',
            row_mymedia: 'Mis medios', row_continue: 'Seguir viendo para {name}', row_nextup: 'A continuación',
            row_recent_in: 'Recién añadidos en {name}', row_new_movies: 'Películas nuevas', row_new_shows: 'Series nuevas',
            row_livetv_now: 'TV en vivo · Ahora', row_top_picks: 'Selección para {name}',
            row_watch_again: 'Volver a ver', row_acclaimed: 'Aclamadas por la crítica', row_gems: 'Joyas ocultas',
            row_because_watched: 'Porque viste',
            row_top10_today: 'Top 10 en {brand} hoy', row_top10_kids: 'Top 10 infantil de hoy',
            row_top10_rated: 'Top 10 mejor valorados', row_top10_recent: 'Top 10 recién añadidos',
            whos_watching: '¿Quién está viendo?', manage_profiles: 'Administrar perfiles', done: 'Listo',
            add_profile: 'Añadir perfil', pick_profile_sub: 'Elige tu perfil para seguir disfrutando.',
            sign_in: 'Iniciar sesión', sign_out: 'Cerrar sesión', exit_guest: 'Salir del pase de invitado',
            continue_google: 'Continuar con Google', scan_phone: 'Escanear con el móvil', hide_phone_qr: 'Ocultar QR',
            have_guest_pass: '¿Tienes un pase de invitado?', guest_pass: 'Pase de invitado', guest_passes: 'Pases de invitado',
            watch_together: 'Ver juntos', media_requests: 'Peticiones', settings: 'Ajustes',
            client_settings: 'Ajustes del cliente', switch_server: 'Cambiar servidor', cast: 'Transmitir', casting: 'Transmitiendo', quick_connect: 'Conexión rápida',
            exit_kids: 'Salir del modo Infantil', manage: 'Editar', dashboard: 'Panel',
            skip_intro: 'Omitir intro', skip_recap: 'Omitir resumen', skip_credits: 'Omitir créditos',
            skip_preview: 'Omitir avance', skip_ad: 'Omitir anuncio',
            next_episode: 'Siguiente episodio', up_next: 'A continuación', play_next: 'Siguiente', watch_credits: 'Ver créditos',
            ui_size: 'Tamaño de interfaz', ui_size_standard: 'Estándar', ui_size_large: 'Grande', app_language: 'Idioma',
            chapters: 'Capítulos', playback_speed: 'Velocidad', sleep_timer: 'Temporizador', undo: 'Deshacer',
            skipped_intro: 'Intro omitida', skipped_recap: 'Resumen omitido', quick_jump: 'Salto rápido',
            ready_badge: '{n} listos', upload_photo: 'Subir foto', remove_photo: 'Quitar foto', unwatched: 'No vistos', all: 'Todo'
        },
        fr: {
            nav_home: 'Accueil', nav_shows: 'Séries', nav_movies: 'Films', nav_hot: 'Nouveautés',
            nav_livetv: 'TV en direct', nav_collections: 'Collections', nav_top10: 'Top 10', nav_mylist: 'Ma liste',
            nav_search: 'Rechercher', nav_new_hot: 'Nouveautés',
            surprise_me: 'Surprenez-moi', play: 'Lecture', resume: 'Reprendre', more_info: 'Plus d\'infos',
            trailer: 'Bande-annonce', episodes: 'Épisodes', more_like_this: 'Titres similaires', shuffle: 'Aléatoire',
            explore_all: 'Tout explorer', new_badge: 'Nouveau',
            search_placeholder: 'Titres, genres…', search_placeholder_req: 'Titres, genres ou demander…',
            row_mymedia: 'Mes médias', row_continue: 'Reprendre avec {name}', row_nextup: 'À suivre',
            row_recent_in: 'Ajoutés récemment dans {name}', row_new_movies: 'Nouveaux films', row_new_shows: 'Nouvelles séries',
            row_livetv_now: 'TV en direct · En cours', row_top_picks: 'Sélection pour {name}',
            row_watch_again: 'À revoir', row_acclaimed: 'Acclamés par la critique', row_gems: 'Pépites cachées',
            row_because_watched: 'Parce que vous avez regardé',
            row_top10_today: 'Top 10 sur {brand} aujourd\'hui', row_top10_kids: 'Top 10 Jeunesse aujourd\'hui',
            row_top10_rated: 'Top 10 les mieux notés', row_top10_recent: 'Top 10 récents',
            whos_watching: 'Qui regarde ?', manage_profiles: 'Gérer les profils', done: 'Terminé',
            add_profile: 'Ajouter un profil', pick_profile_sub: 'Choisissez votre profil pour reprendre la lecture.',
            sign_in: 'Se connecter', sign_out: 'Se déconnecter', exit_guest: 'Quitter le pass invité',
            continue_google: 'Continuer avec Google', scan_phone: 'Scanner avec mobile', hide_phone_qr: 'Masquer le QR',
            have_guest_pass: 'Vous avez un pass invité ?', guest_pass: 'Pass invité', guest_passes: 'Pass invités',
            watch_together: 'Regarder ensemble', media_requests: 'Demandes', settings: 'Paramètres',
            client_settings: 'Paramètres client', switch_server: 'Changer de serveur', cast: 'Caster', casting: 'Cast actif', quick_connect: 'Connexion rapide',
            exit_kids: 'Quitter l\'espace Jeunesse', manage: 'Gérer', dashboard: 'Tableau de bord',
            skip_intro: 'Ignorer l\'intro', skip_recap: 'Ignorer le résumé', skip_credits: 'Ignorer le générique',
            skip_preview: 'Ignorer l\'aperçu', skip_ad: 'Ignorer la pub',
            next_episode: 'Épisode suivant', up_next: 'À suivre', play_next: 'Suivant', watch_credits: 'Voir le générique',
            ui_size: 'Taille de l\'interface', ui_size_standard: 'Standard', ui_size_large: 'Grande', app_language: 'Langue',
            chapters: 'Chapitres', playback_speed: 'Vitesse', sleep_timer: 'Minuterie', undo: 'Annuler',
            skipped_intro: 'Intro ignorée', skipped_recap: 'Résumé ignoré', quick_jump: 'Accès rapide',
            ready_badge: '{n} prêts', upload_photo: 'Importer une photo', remove_photo: 'Retirer la photo', unwatched: 'Non vus', all: 'Tout'
        },
        de: {
            nav_home: 'Startseite', nav_shows: 'Serien', nav_movies: 'Filme', nav_hot: 'Neu & beliebt',
            nav_livetv: 'Live-TV', nav_collections: 'Sammlungen', nav_top10: 'Top 10', nav_mylist: 'Meine Liste',
            nav_search: 'Suche', nav_new_hot: 'Neu & beliebt',
            surprise_me: 'Überrasch mich', play: 'Abspielen', resume: 'Fortsetzen', more_info: 'Weitere Infos',
            trailer: 'Trailer', episodes: 'Folgen', more_like_this: 'Ähnliche Titel', shuffle: 'Zufall',
            explore_all: 'Alle ansehen', new_badge: 'Neu',
            search_placeholder: 'Titel, Genres…', search_placeholder_req: 'Titel, Genres oder anfragen…',
            row_mymedia: 'Meine Medien', row_continue: 'Weiterschauen für {name}', row_nextup: 'Als Nächstes',
            row_recent_in: 'Kürzlich hinzugefügt in {name}', row_new_movies: 'Neue Filme', row_new_shows: 'Neue Serien',
            row_livetv_now: 'Live-TV · Jetzt', row_top_picks: 'Top-Auswahl für {name}',
            row_watch_again: 'Nochmal ansehen', row_acclaimed: 'Von Kritikern gefeiert', row_gems: 'Geheimtipps',
            row_seerr_trending: 'Gerade angesagt', row_seerr_movies: 'Beliebte Filme zum Anfragen', row_seerr_tv: 'Beliebte Serien zum Anfragen',
            row_because_watched: 'Weil du Folgendes angesehen hast:',
            row_top10_today: 'Top 10 in {brand} heute', row_top10_kids: 'Top 10 Kinder heute',
            row_top10_rated: 'Top 10 am besten bewertet', row_top10_recent: 'Top 10 neu hinzugefügt',
            whos_watching: 'Wer schaut gerade?', manage_profiles: 'Profile verwalten', done: 'Fertig',
            add_profile: 'Profil hinzufügen', pick_profile_sub: 'Wähle dein Profil, um weiterzuschauen.',
            sign_in: 'Anmelden', sign_out: 'Abmelden', exit_guest: 'Gastpass beenden',
            continue_google: 'Weiter mit Google', scan_phone: 'Mit Handy scannen', hide_phone_qr: 'QR ausblenden',
            have_guest_pass: 'Hast du einen Gastpass?', guest_pass: 'Gastpass', guest_passes: 'Gastpässe',
            watch_together: 'Gemeinsam schauen', media_requests: 'Anfragen', settings: 'Einstellungen',
            client_settings: 'Client-Einstellungen', switch_server: 'Server wechseln', cast: 'Streamen', casting: 'Verbunden', quick_connect: 'Schnellverbindung',
            exit_kids: 'Kinderbereich verlassen', manage: 'Verwalten', dashboard: 'Dashboard',
            skip_intro: 'Intro überspringen', skip_recap: 'Rückblick überspringen', skip_credits: 'Abspann überspringen',
            skip_preview: 'Vorschau überspringen', skip_ad: 'Werbung überspringen',
            next_episode: 'Nächste Folge', up_next: 'Als Nächstes', play_next: 'Nächste starten', watch_credits: 'Abspann ansehen',
            ui_size: 'Oberflächengröße', ui_size_standard: 'Standard', ui_size_large: 'Groß', app_language: 'Sprache',
            chapters: 'Kapitel', playback_speed: 'Geschwindigkeit', sleep_timer: 'Schlummerfunktion', undo: 'Rückgängig',
            skipped_intro: 'Intro übersprungen', skipped_recap: 'Rückblick übersprungen', quick_jump: 'Schnellzugriff',
            ready_badge: '{n} bereit', upload_photo: 'Foto hochladen', remove_photo: 'Foto entfernen', unwatched: 'Ungesehen', all: 'Alle'
        },
        pt: {
            nav_home: 'Início', nav_shows: 'Séries', nav_movies: 'Filmes', nav_hot: 'Bombando',
            nav_livetv: 'TV ao vivo', nav_collections: 'Coleções', nav_top10: 'Top 10', nav_mylist: 'Minha lista',
            nav_search: 'Buscar', nav_new_hot: 'Novidades',
            surprise_me: 'Surpreenda-me', play: 'Assistir', resume: 'Continuar', more_info: 'Mais informações',
            trailer: 'Trailer', episodes: 'Episódios', more_like_this: 'Títulos semelhantes', shuffle: 'Aleatório',
            explore_all: 'Ver tudo', new_badge: 'Novo',
            search_placeholder: 'Títulos, gêneros…', search_placeholder_req: 'Títulos, gêneros ou pedir…',
            row_mymedia: 'Minha mídia', row_continue: 'Continuar assistindo como {name}', row_nextup: 'A seguir',
            row_recent_in: 'Adicionados recentemente em {name}', row_new_movies: 'Filmes novos', row_new_shows: 'Séries novas',
            row_livetv_now: 'TV ao vivo · Agora', row_top_picks: 'Escolhas para {name}',
            row_watch_again: 'Assistir novamente', row_acclaimed: 'Aclamados pela crítica', row_gems: 'Pérolas escondidas',
            row_because_watched: 'Porque você assistiu a',
            row_top10_today: 'Top 10 no {brand} hoje', row_top10_kids: 'Top 10 Infantil hoje',
            row_top10_rated: 'Top 10 mais bem avaliados', row_top10_recent: 'Top 10 recém-adicionados',
            whos_watching: 'Quem está assistindo?', manage_profiles: 'Gerenciar perfis', done: 'Concluído',
            add_profile: 'Adicionar perfil', pick_profile_sub: 'Escolha seu perfil para continuar assistindo.',
            sign_in: 'Entrar', sign_out: 'Sair', exit_guest: 'Sair do passe de convidado',
            continue_google: 'Continuar com o Google', scan_phone: 'Ler QR com o celular', hide_phone_qr: 'Ocultar QR',
            have_guest_pass: 'Tem um passe de convidado?', guest_pass: 'Passe de convidado', guest_passes: 'Passes de convidado',
            watch_together: 'Assistir juntos', media_requests: 'Pedidos', settings: 'Configurações',
            client_settings: 'Opções do cliente', switch_server: 'Trocar servidor', cast: 'Transmitir', casting: 'Transmitindo', quick_connect: 'Conexão rápida',
            exit_kids: 'Sair do modo Infantil', manage: 'Editar', dashboard: 'Painel',
            skip_intro: 'Pular abertura', skip_recap: 'Pular resumo', skip_credits: 'Pular créditos',
            skip_preview: 'Pular prévia', skip_ad: 'Pular anúncio',
            next_episode: 'Próximo episódio', up_next: 'A seguir', play_next: 'Próximo', watch_credits: 'Ver créditos',
            ui_size: 'Tamanho da interface', ui_size_standard: 'Padrão', ui_size_large: 'Grande', app_language: 'Idioma',
            chapters: 'Capítulos', playback_speed: 'Velocidade', sleep_timer: 'Temporizador', undo: 'Desfazer',
            skipped_intro: 'Abertura pulada', skipped_recap: 'Resumo pulado', quick_jump: 'Acesso rápido',
            ready_badge: '{n} prontos', upload_photo: 'Enviar foto', remove_photo: 'Remover foto', unwatched: 'Não assistidos', all: 'Tudo'
        },
        it: {
            nav_home: 'Home', nav_shows: 'Serie TV', nav_movies: 'Film', nav_hot: 'Nuovi e popolari',
            nav_livetv: 'TV dal vivo', nav_collections: 'Collezioni', nav_top10: 'Top 10', nav_mylist: 'La mia lista',
            nav_search: 'Cerca', nav_new_hot: 'Novità',
            surprise_me: 'Sorprendimi', play: 'Riproduci', resume: 'Riprendi', more_info: 'Altre info',
            trailer: 'Trailer', episodes: 'Episodi', more_like_this: 'Altri simili', shuffle: 'Casuale',
            explore_all: 'Sfoglia tutto', new_badge: 'Nuovo',
            search_placeholder: 'Titoli, generi…', search_placeholder_req: 'Titoli, generi o richiedi…',
            row_mymedia: 'I miei media', row_continue: 'Continua a guardare per {name}', row_nextup: 'Prossimo episodio',
            row_recent_in: 'Aggiunti di recente in {name}', row_new_movies: 'Nuovi film', row_new_shows: 'Nuove serie',
            row_livetv_now: 'TV dal vivo · Ora', row_top_picks: 'Scelti per {name}',
            row_watch_again: 'Guarda di nuovo', row_acclaimed: 'Acclamati dalla critica', row_gems: 'Perle nascoste',
            row_because_watched: 'Perché hai guardato',
            row_top10_today: 'Top 10 su {brand} oggi', row_top10_kids: 'Top 10 Bambini oggi',
            row_top10_rated: 'Top 10 più votati', row_top10_recent: 'Top 10 recenti',
            whos_watching: 'Chi sta guardando?', manage_profiles: 'Gestisci profili', done: 'Fatto',
            add_profile: 'Aggiungi profilo', pick_profile_sub: 'Scegli il tuo profilo per riprendere la visione.',
            sign_in: 'Accedi', sign_out: 'Esci', exit_guest: 'Esci dal pass ospite',
            continue_google: 'Continua con Google', scan_phone: 'Inquadra con il telefono', hide_phone_qr: 'Nascondi QR',
            have_guest_pass: 'Hai un pass ospite?', guest_pass: 'Pass ospite', guest_passes: 'Pass ospiti',
            watch_together: 'Guarda insieme', media_requests: 'Richieste', settings: 'Impostazioni',
            client_settings: 'Impostazioni client', switch_server: 'Cambia server', cast: 'Trasmetti', casting: 'In trasmissione', quick_connect: 'Accesso rapido',
            exit_kids: 'Esci da Bambini', manage: 'Gestisci', dashboard: 'Bacheca',
            skip_intro: 'Salta intro', skip_recap: 'Salta riassunto', skip_credits: 'Salta titoli',
            skip_preview: 'Salta anteprima', skip_ad: 'Salta spot',
            next_episode: 'Prossimo episodio', up_next: 'In coda', play_next: 'Riproduci successivo', watch_credits: 'Guarda titoli',
            ui_size: 'Dimensione interfaccia', ui_size_standard: 'Standard', ui_size_large: 'Grande', app_language: 'Lingua',
            chapters: 'Capitoli', playback_speed: 'Velocità', sleep_timer: 'Timer sonno', undo: 'Annulla',
            skipped_intro: 'Intro saltata', skipped_recap: 'Riassunto saltato', quick_jump: 'Salto rapido',
            ready_badge: '{n} pronti', upload_photo: 'Carica foto', remove_photo: 'Rimuovi foto', unwatched: 'Non visti', all: 'Tutti'
        },
        nl: {
            nav_home: 'Home', nav_shows: 'Series', nav_movies: 'Films', nav_hot: 'Nieuw & populair',
            nav_livetv: 'Live-tv', nav_collections: 'Collecties', nav_top10: 'Top 10', nav_mylist: 'Mijn lijst',
            nav_search: 'Zoeken', nav_new_hot: 'Nieuw',
            surprise_me: 'Verras mij', play: 'Afspelen', resume: 'Hervatten', more_info: 'Meer info',
            trailer: 'Trailer', episodes: 'Afleveringen', more_like_this: 'Vergelijkbare titels', shuffle: 'Willekeurig',
            explore_all: 'Alles bekijken', new_badge: 'Nieuw',
            search_placeholder: 'Titels, genres…', search_placeholder_req: 'Titels, genres of aanvragen…',
            row_mymedia: 'Mijn media', row_continue: 'Verderkijken voor {name}', row_nextup: 'Volgende',
            row_recent_in: 'Onlangs toegevoegd in {name}', row_new_movies: 'Nieuwe films', row_new_shows: 'Nieuwe series',
            row_livetv_now: 'Live-tv · Nu op tv', row_top_picks: 'Aanraders voor {name}',
            row_watch_again: 'Opnieuw kijken', row_acclaimed: 'Veelgeprezen', row_gems: 'Verborgen parels',
            row_because_watched: 'Omdat je keek naar',
            row_top10_today: 'Top 10 op {brand} vandaag', row_top10_kids: 'Top 10 Kids vandaag',
            row_top10_rated: 'Top 10 hoogst gewaardeerd', row_top10_recent: 'Top 10 nieuw toegevoegd',
            whos_watching: 'Wie kijkt er?', manage_profiles: 'Profielen beheren', done: 'Klaar',
            add_profile: 'Profiel toevoegen', pick_profile_sub: 'Kies je profiel om verder te kijken.',
            sign_in: 'Inloggen', sign_out: 'Uitloggen', exit_guest: 'Gastpas sluiten',
            continue_google: 'Doorgaan met Google', scan_phone: 'Scan met telefoon', hide_phone_qr: 'QR verbergen',
            have_guest_pass: 'Heb je een gastpas?', guest_pass: 'Gastpas', guest_passes: 'Gastpassen',
            watch_together: 'Samen kijken', media_requests: 'Aanvragen', settings: 'Instellingen',
            client_settings: 'Clientinstellingen', switch_server: 'Server wisselen', cast: 'Casten', casting: 'Verbonden', quick_connect: 'Snel koppelen',
            exit_kids: 'Kids-modus verlaten', manage: 'Beheren', dashboard: 'Dashboard',
            skip_intro: 'Intro overslaan', skip_recap: 'Samenvatting overslaan', skip_credits: 'Aftiteling overslaan',
            skip_preview: 'Voorstukje overslaan', skip_ad: 'Reclame overslaan',
            next_episode: 'Volgende aflevering', up_next: 'Hierna', play_next: 'Volgende starten', watch_credits: 'Aftiteling kijken',
            ui_size: 'Interfacegrootte', ui_size_standard: 'Standaard', ui_size_large: 'Groot', app_language: 'Taal',
            chapters: 'Hoofdstukken', playback_speed: 'Snelheid', sleep_timer: 'Slaaptimer', undo: 'Ongedaan maken',
            skipped_intro: 'Intro overgeslagen', skipped_recap: 'Samenvatting overgeslagen', quick_jump: 'Snel springen',
            ready_badge: '{n} klaar', upload_photo: 'Foto uploaden', remove_photo: 'Foto verwijderen', unwatched: 'Onbekeken', all: 'Alles'
        },
        pl: {
            nav_home: 'Strona główna', nav_shows: 'Seriale', nav_movies: 'Filmy', nav_hot: 'Nowe i popularne',
            nav_livetv: 'TV na żywo', nav_collections: 'Kolekcje', nav_top10: 'Top 10', nav_mylist: 'Moja lista',
            nav_search: 'Szukaj', nav_new_hot: 'Nowości',
            surprise_me: 'Zaskocz mnie', play: 'Odtwórz', resume: 'Wznów', more_info: 'Więcej informacji',
            trailer: 'Zwiastun', episodes: 'Odcinki', more_like_this: 'Podobne tytuły', shuffle: 'Losowo',
            explore_all: 'Zobacz wszystko', new_badge: 'Nowość',
            search_placeholder: 'Tytuły, gatunki…', search_placeholder_req: 'Tytuły, gatunki lub poproś…',
            row_mymedia: 'Moje multimedia', row_continue: 'Oglądaj dalej: {name}', row_nextup: 'Następne',
            row_recent_in: 'Ostatnio dodane w {name}', row_new_movies: 'Nowe filmy', row_new_shows: 'Nowe seriale',
            row_livetv_now: 'TV na żywo · Teraz', row_top_picks: 'Wybrane dla {name}',
            row_watch_again: 'Obejrzyj ponownie', row_acclaimed: 'Docenione przez krytyków', row_gems: 'Ukryte perełki',
            row_because_watched: 'Ponieważ obejrzałeś',
            row_top10_today: 'Top 10 w {brand} dzisiaj', row_top10_kids: 'Top 10 dla dzieci dzisiaj',
            row_top10_rated: 'Top 10 najwyżej oceniane', row_top10_recent: 'Top 10 ostatnio dodane',
            whos_watching: 'Kto ogląda?', manage_profiles: 'Zarządzaj profilami', done: 'Gotowe',
            add_profile: 'Dodaj profil', pick_profile_sub: 'Wybierz swój profil, aby kontynuować oglądanie.',
            sign_in: 'Zaloguj się', sign_out: 'Wyloguj się', exit_guest: 'Zakończ przepustkę gościa',
            continue_google: 'Kontynuuj przez Google', scan_phone: 'Zeskanuj telefonem', hide_phone_qr: 'Ukryj kod QR',
            have_guest_pass: 'Masz przepustkę gościa?', guest_pass: 'Przepustka gościa', guest_passes: 'Przepustki gości',
            watch_together: 'Oglądaj razem', media_requests: 'Prośby o tytuły', settings: 'Ustawienia',
            client_settings: 'Ustawienia klienta', switch_server: 'Zmień serwer', cast: 'Przesyłaj', casting: 'Przesyłanie', quick_connect: 'Szybkie łączenie',
            exit_kids: 'Wyjdź z trybu Dzieci', manage: 'Edytuj', dashboard: 'Panel',
            skip_intro: 'Pomiń czołówkę', skip_recap: 'Pomiń skrót', skip_credits: 'Pomiń napisy',
            skip_preview: 'Pomiń zapowiedź', skip_ad: 'Pomiń reklamę',
            next_episode: 'Następny odcinek', up_next: 'Za chwilę', play_next: 'Odtwórz następny', watch_credits: 'Oglądaj napisy',
            ui_size: 'Rozmiar interfejsu', ui_size_standard: 'Standardowy', ui_size_large: 'Duży', app_language: 'Język',
            chapters: 'Rozdziały', playback_speed: 'Prędkość', sleep_timer: 'Wyłącznik czasowy', undo: 'Cofnij',
            skipped_intro: 'Pominięto czołówkę', skipped_recap: 'Pominięto skrót', quick_jump: 'Szybki skok',
            ready_badge: '{n} gotowe', upload_photo: 'Prześlij zdjęcie', remove_photo: 'Usuń zdjęcie', unwatched: 'Nieobejrzane', all: 'Wszystko'
        },
        ru: {
            nav_home: 'Главная', nav_shows: 'Сериалы', nav_movies: 'Фильмы', nav_hot: 'Новинки и популярное',
            nav_livetv: 'ТВ-эфир', nav_collections: 'Коллекции', nav_top10: 'Топ-10', nav_mylist: 'Мой список',
            nav_search: 'Поиск', nav_new_hot: 'Новинки',
            surprise_me: 'Удиви меня', play: 'Смотреть', resume: 'Продолжить', more_info: 'Подробнее',
            trailer: 'Трейлер', episodes: 'Серии', more_like_this: 'Похожие', shuffle: 'Случайно',
            explore_all: 'Смотреть все', new_badge: 'Новое',
            search_placeholder: 'Названия, жанры…', search_placeholder_req: 'Названия, жанры или запрос…',
            row_mymedia: 'Моя медиатека', row_continue: 'Продолжить просмотр ({name})', row_nextup: 'Далее',
            row_recent_in: 'Недавно добавлено в {name}', row_new_movies: 'Новые фильмы', row_new_shows: 'Новые сериалы',
            row_livetv_now: 'ТВ-эфир · Сейчас', row_top_picks: 'Подборка для {name}',
            row_watch_again: 'Посмотреть снова', row_acclaimed: 'Признанные критиками', row_gems: 'Скрытые шедевры',
            row_because_watched: 'Потому что вы смотрели',
            row_top10_today: 'Топ-10 в {brand} сегодня', row_top10_kids: 'Топ-10 для детей сегодня',
            row_top10_rated: 'Топ-10 по рейтингу', row_top10_recent: 'Топ-10 новинок',
            whos_watching: 'Кто смотрит?', manage_profiles: 'Управление профилями', done: 'Готово',
            add_profile: 'Добавить профиль', pick_profile_sub: 'Выберите профиль, чтобы продолжить просмотр.',
            sign_in: 'Войти', sign_out: 'Выйти', exit_guest: 'Выйти из гостевого доступа',
            continue_google: 'Войти через Google', scan_phone: 'Вход по QR с телефона', hide_phone_qr: 'Скрыть QR-код',
            have_guest_pass: 'Есть гостевой код?', guest_pass: 'Гостевой пропуск', guest_passes: 'Гостевые пропуска',
            watch_together: 'Смотреть вместе', media_requests: 'Запросы', settings: 'Настройки',
            client_settings: 'Настройки клиента', switch_server: 'Сменить сервер', cast: 'Трансляция', casting: 'Транслируется', quick_connect: 'Быстрый вход',
            exit_kids: 'Выйти из детского режима', manage: 'Профили', dashboard: 'Панель',
            skip_intro: 'Пропустить заставку', skip_recap: 'Пропустить повтор', skip_credits: 'Пропустить титры',
            skip_preview: 'Пропустить анонс', skip_ad: 'Пропустить рекламу',
            next_episode: 'Следующая серия', up_next: 'Далее', play_next: 'Включить следующую', watch_credits: 'Смотреть титры',
            ui_size: 'Размер интерфейса', ui_size_standard: 'Стандартный', ui_size_large: 'Крупный', app_language: 'Язык',
            chapters: 'Главы', playback_speed: 'Скорость', sleep_timer: 'Таймер сна', undo: 'Отменить',
            skipped_intro: 'Заставка пропущена', skipped_recap: 'Повтор пропущен', quick_jump: 'Быстрый переход',
            ready_badge: '{n} готово', upload_photo: 'Загрузить фото', remove_photo: 'Удалить фото', unwatched: 'Непросмотренные', all: 'Все'
        },
        tr: {
            nav_home: 'Ana Sayfa', nav_shows: 'Diziler', nav_movies: 'Filmler', nav_hot: 'Yeni ve Popüler',
            nav_livetv: 'Canlı TV', nav_collections: 'Koleksiyonlar', nav_top10: 'Top 10', nav_mylist: 'Listem',
            nav_search: 'Ara', nav_new_hot: 'Yeni',
            surprise_me: 'Şaşırt Beni', play: 'Oynat', resume: 'Devam Et', more_info: 'Daha Fazla Bilgi',
            trailer: 'Fragman', episodes: 'Bölümler', more_like_this: 'Benzer İçerikler', shuffle: 'Karıştır',
            explore_all: 'Tümünü Gör', new_badge: 'Yeni',
            search_placeholder: 'Yapımlar, türler…', search_placeholder_req: 'Yapımlar, türler veya istek…',
            row_mymedia: 'Medyam', row_continue: '{name} için İzlemeye Devam Et', row_nextup: 'Sıradaki',
            row_recent_in: '{name} içinde Yeni Eklenenler', row_new_movies: 'Yeni Filmler', row_new_shows: 'Yeni Diziler',
            row_livetv_now: 'Canlı TV · Şimdi Yayında', row_top_picks: '{name} için Seçtiklerimiz',
            row_watch_again: 'Yeniden İzle', row_acclaimed: 'Beğeni Toplayanlar', row_gems: 'Gizli Hazineler',
            row_because_watched: 'Şunu izlediğiniz için:',
            row_top10_today: 'Bugün {brand} Top 10', row_top10_kids: 'Bugün Çocuk Top 10',
            row_top10_rated: 'En Yüksek Puanlı Top 10', row_top10_recent: 'Yeni Eklenen Top 10',
            whos_watching: 'Kim izliyor?', manage_profiles: 'Profilleri Yönet', done: 'Bitti',
            add_profile: 'Profil Ekle', pick_profile_sub: 'İzlemeye devam etmek için profilini seç.',
            sign_in: 'Oturum Aç', sign_out: 'Oturumu Kapat', exit_guest: 'Misafir Geçişinden Çık',
            continue_google: 'Google ile Devam Et', scan_phone: 'Telefonla Tara', hide_phone_qr: 'QR Kodu Gizle',
            have_guest_pass: 'Misafir geçiş kodun var mı?', guest_pass: 'Misafir Geçişi', guest_passes: 'Misafir Geçişleri',
            watch_together: 'Birlikte İzle', media_requests: 'İstekler', settings: 'Ayarlar',
            client_settings: 'İstemci Ayarları', switch_server: 'Sunucu Değiştir', cast: 'Yansıt', casting: 'Yansıtılıyor', quick_connect: 'Hızlı Bağlan',
            exit_kids: 'Çocuk Modundan Çık', manage: 'Yönet', dashboard: 'Kontrol Paneli',
            skip_intro: 'İntroyu Atla', skip_recap: 'Özeti Atla', skip_credits: 'Jeneriği Atla',
            skip_preview: 'Fragmanı Atla', skip_ad: 'Reklamı Atla',
            next_episode: 'Sonraki Bölüm', up_next: 'Sıradaki', play_next: 'Sonrakini Oynat', watch_credits: 'Jeneriği İzle',
            ui_size: 'Arayüz Boyutu', ui_size_standard: 'Standart', ui_size_large: 'Büyük', app_language: 'Dil',
            chapters: 'Bölümler', playback_speed: 'Oynatma Hızı', sleep_timer: 'Uyku Zamanlayıcısı', undo: 'Geri Al',
            skipped_intro: 'İntro Atlandı', skipped_recap: 'Özet Atlandı', quick_jump: 'Hızlı Geçiş',
            ready_badge: '{n} Hazır', upload_photo: 'Fotoğraf Yükle', remove_photo: 'Fotoğrafı Kaldır', unwatched: 'İzlenmeyenler', all: 'Tümü'
        },
        ja: {
            nav_home: 'ホーム', nav_shows: 'シリーズ', nav_movies: '映画', nav_hot: '新着＆人気',
            nav_livetv: 'ライブTV', nav_collections: 'コレクション', nav_top10: 'トップ10', nav_mylist: 'マイリスト',
            nav_search: '検索', nav_new_hot: '新着',
            surprise_me: 'おまかせ再生', play: '再生', resume: '続きから再生', more_info: '詳細情報',
            trailer: '予告編', episodes: 'エピソード', more_like_this: '似ている作品', shuffle: 'シャッフル',
            explore_all: 'すべて見る', new_badge: '新着',
            search_placeholder: 'タイトル、ジャンル…', search_placeholder_req: 'タイトル、ジャンル、リクエスト…',
            row_mymedia: 'マイメディア', row_continue: '{name}の視聴中コンテンツ', row_nextup: '次に観る',
            row_recent_in: '{name}の新着', row_new_movies: '新着映画', row_new_shows: '新着シリーズ',
            row_livetv_now: 'ライブTV · 放送中', row_top_picks: '{name}へのおすすめ',
            row_watch_again: 'もう一度観る', row_acclaimed: '高評価の名作', row_gems: '隠れた名作',
            row_because_watched: '視聴履歴に基づくおすすめ:',
            row_top10_today: '今日の{brand}トップ10', row_top10_kids: '今日のキッズトップ10',
            row_top10_rated: '高評価トップ10', row_top10_recent: '新着トップ10',
            whos_watching: 'どなたが観ますか？', manage_profiles: 'プロフィールの管理', done: '完了',
            add_profile: 'プロフィールを追加', pick_profile_sub: 'プロフィールを選んで視聴を再開しましょう。',
            sign_in: 'ログイン', sign_out: 'ログアウト', exit_guest: 'ゲストパスを終了',
            continue_google: 'Googleで続行', scan_phone: 'スマホでQRスキャン', hide_phone_qr: 'QRを隠す',
            have_guest_pass: 'ゲストパスをお持ちですか？', guest_pass: 'ゲストパス', guest_passes: 'ゲストパス管理',
            watch_together: '一緒に観る', media_requests: 'リクエスト', settings: '設定',
            client_settings: 'クライアント設定', switch_server: 'サーバーを切り替え', cast: 'キャスト', casting: 'キャスト中', quick_connect: 'クイック接続',
            exit_kids: 'キッズモードを終了', manage: '管理', dashboard: 'ダッシュボード',
            skip_intro: 'イントロをスキップ', skip_recap: 'あらすじをスキップ', skip_credits: 'エンディングをスキップ',
            skip_preview: '予告をスキップ', skip_ad: '広告をスキップ',
            next_episode: '次のエピソード', up_next: '次に再生', play_next: '次を再生', watch_credits: 'クレジットを観る',
            ui_size: '表示サイズ', ui_size_standard: '標準', ui_size_large: '大', app_language: '表示言語',
            chapters: 'チャプター', playback_speed: '再生速度', sleep_timer: 'スリープタイマー', undo: '元に戻す',
            skipped_intro: 'イントロをスキップしました', skipped_recap: 'あらすじをスキップしました', quick_jump: 'クイックジャンプ',
            ready_badge: '{n}件 準備完了', upload_photo: '写真をアップロード', remove_photo: '写真を削除', unwatched: '未視聴', all: 'すべて'
        },
        ko: {
            nav_home: '홈', nav_shows: '시리즈', nav_movies: '영화', nav_hot: 'NEW! 요즘 대세',
            nav_livetv: '실시간 TV', nav_collections: '컬렉션', nav_top10: 'TOP 10', nav_mylist: '내가 찜한 리스트',
            nav_search: '검색', nav_new_hot: '대세 콘텐츠',
            surprise_me: '랜덤 추천', play: '재생', resume: '이어보기', more_info: '상세 정보',
            trailer: '예고편', episodes: '회차 정보', more_like_this: '비슷한 콘텐츠', shuffle: '셔플',
            explore_all: '모두 보기', new_badge: '신규',
            search_placeholder: '제목, 장르…', search_placeholder_req: '제목, 장르 또는 요청…',
            row_mymedia: '내 미디어', row_continue: '{name} 님이 시청 중인 콘텐츠', row_nextup: '다음 회차',
            row_recent_in: '{name} 최신 등록', row_new_movies: '새로 올라온 영화', row_new_shows: '새로 올라온 시리즈',
            row_livetv_now: '실시간 TV · 현재 방송 중', row_top_picks: '{name} 님을 위한 추천',
            row_watch_again: '다시 보기', row_acclaimed: '평단의 찬사를 받은 작품', row_gems: '숨은 명작',
            row_because_watched: '시청하신 콘텐츠 기반 추천:',
            row_top10_today: '오늘 {brand}의 TOP 10', row_top10_kids: '오늘 키즈 TOP 10',
            row_top10_rated: '최고 평점 TOP 10', row_top10_recent: '최신 등록 TOP 10',
            whos_watching: '시청할 프로필을 선택하세요', manage_profiles: '프로필 관리', done: '완료',
            add_profile: '프로필 추가', pick_profile_sub: '프로필을 선택해 시청을 계속하세요.',
            sign_in: '로그인', sign_out: '로그아웃', exit_guest: '게스트 패스 종료',
            continue_google: 'Google로 계속하기', scan_phone: '휴대폰으로 QR 스캔', hide_phone_qr: 'QR 숨기기',
            have_guest_pass: '게스트 패스가 있으신가요?', guest_pass: '게스트 패스', guest_passes: '게스트 패스 관리',
            watch_together: '같이 보기', media_requests: '콘텐츠 요청', settings: '설정',
            client_settings: '클라이언트 설정', switch_server: '서버 전환', cast: '전송', casting: '전송 중', quick_connect: '빠른 연결',
            exit_kids: '키즈 모드 나가기', manage: '관리', dashboard: '대시보드',
            skip_intro: '오프닝 건너뛰기', skip_recap: '줄거리 건너뛰기', skip_credits: '엔딩 건너뛰기',
            skip_preview: '예고 건너뛰기', skip_ad: '광고 건너뛰기',
            next_episode: '다음 화', up_next: '다음 재생', play_next: '다음 화 재생', watch_credits: '크레딧 보기',
            ui_size: '인터페이스 크기', ui_size_standard: '표준', ui_size_large: '크게', app_language: '언어',
            chapters: '챕터', playback_speed: '재생 속도', sleep_timer: '취침 타이머', undo: '실행 취소',
            skipped_intro: '오프닝 건너뜀', skipped_recap: '줄거리 건너뜀', quick_jump: '빠른 이동',
            ready_badge: '{n}개 준비됨', upload_photo: '사진 업로드', remove_photo: '사진 제거', unwatched: '미시청', all: '전체'
        },
        zh: {
            nav_home: '首页', nav_shows: '剧集', nav_movies: '电影', nav_hot: '最新热播',
            nav_livetv: '直播电视', nav_collections: '合集', nav_top10: '热门前10', nav_mylist: '我的片单',
            nav_search: '搜索', nav_new_hot: '热播',
            surprise_me: '随机推荐', play: '播放', resume: '继续播放', more_info: '更多信息',
            trailer: '预告片', episodes: '剧集列表', more_like_this: '相似推荐', shuffle: '随机播放',
            explore_all: '查看全部', new_badge: '新上',
            search_placeholder: '片名、类型…', search_placeholder_req: '片名、类型或求片…',
            row_mymedia: '我的媒体库', row_continue: '{name} 的继续观看', row_nextup: '接下来播放',
            row_recent_in: '{name} 最近添加', row_new_movies: '最新电影', row_new_shows: '最新剧集',
            row_livetv_now: '直播电视 · 正在播出', row_top_picks: '为 {name} 精选',
            row_watch_again: '再次观看', row_acclaimed: '高分佳作', row_gems: '冷门佳片',
            row_because_watched: '因为您观看过',
            row_top10_today: '今日 {brand} 热门前 10', row_top10_kids: '今日少儿热门前 10',
            row_top10_rated: '最高评分前 10', row_top10_recent: '最新添加前 10',
            whos_watching: '谁在观看？', manage_profiles: '管理资料', done: '完成',
            add_profile: '添加资料', pick_profile_sub: '选择您的个人资料以继续观看。',
            sign_in: '登录', sign_out: '退出登录', exit_guest: '退出访客通行证',
            continue_google: '通过 Google 继续', scan_phone: '手机扫码登录', hide_phone_qr: '隐藏二维码',
            have_guest_pass: '有访客通行证？', guest_pass: '访客通行证', guest_passes: '管理访客通行证',
            watch_together: '一起看', media_requests: '求片中心', settings: '设置',
            client_settings: '客户端设置', switch_server: '切换服务器', cast: '投屏', casting: '投屏中', quick_connect: '快速连接',
            exit_kids: '退出少儿模式', manage: '管理', dashboard: '控制台',
            skip_intro: '跳过片头', skip_recap: '跳过前情提要', skip_credits: '跳过片尾',
            skip_preview: '跳过预告', skip_ad: '跳过广告',
            next_episode: '下一集', up_next: '即将播放', play_next: '播放下一集', watch_credits: '观看片尾',
            ui_size: '界面大小', ui_size_standard: '标准', ui_size_large: '大号', app_language: '界面语言',
            chapters: '章节', playback_speed: '播放速度', sleep_timer: '睡眠定时', undo: '撤销',
            skipped_intro: '已跳过片头', skipped_recap: '已跳过提要', quick_jump: '快速跳转',
            ready_badge: '{n} 部已就绪', upload_photo: '上传照片', remove_photo: '移除照片', unwatched: '未观看', all: '全部'
        },
        ar: {
            nav_home: 'الرئيسية', nav_shows: 'مسلسلات', nav_movies: 'أفلام', nav_hot: 'جديد ورائج',
            nav_livetv: 'بث مباشر', nav_collections: 'مجموعات', nav_top10: 'أفضل 10', nav_mylist: 'قائمتي',
            nav_search: 'بحث', nav_new_hot: 'رائج',
            surprise_me: 'فاجئني', play: 'تشغيل', resume: 'استئناف', more_info: 'مزيد من المعلومات',
            trailer: 'إعلان', episodes: 'الحلقات', more_like_this: 'عناوين مشابهة', shuffle: 'عشوائي',
            explore_all: 'استكشاف الكل', new_badge: 'جديد',
            search_placeholder: 'عناوين، تصنيفات…', search_placeholder_req: 'عناوين، تصنيفات أو طلب…',
            row_mymedia: 'مكتبتي', row_continue: 'متابعة المشاهدة لـ {name}', row_nextup: 'التالي',
            row_recent_in: 'أضيف مؤخراً في {name}', row_new_movies: 'أفلام جديدة', row_new_shows: 'مسلسلات جديدة',
            row_livetv_now: 'بث مباشر · يعرض الآن', row_top_picks: 'مختارات لـ {name}',
            row_watch_again: 'شاهد مجدداً', row_acclaimed: 'نالت إعجاب النقاد', row_gems: 'جواهر مخفية',
            row_because_watched: 'لأنك شاهدت',
            row_top10_today: 'أفضل 10 في {brand} اليوم', row_top10_kids: 'أفضل 10 للأطفال اليوم',
            row_top10_rated: 'أفضل 10 الأعلى تقييماً', row_top10_recent: 'أفضل 10 المضافة حديثاً',
            whos_watching: 'من يشاهد؟', manage_profiles: 'إدارة الملفات', done: 'تم',
            add_profile: 'إضافة ملف', pick_profile_sub: 'اختر ملفك الشخصي لمتابعة المشاهدة.',
            sign_in: 'تسجيل الدخول', sign_out: 'تسجيل الخروج', exit_guest: 'إنهاء تصريح الضيف',
            continue_google: 'المتابعة باستخدام Google', scan_phone: 'مسح بالهاتف', hide_phone_qr: 'إخفاء الرمز',
            have_guest_pass: 'هل لديك تصريح ضيف؟', guest_pass: 'تصريح ضيف', guest_passes: 'تصاريح الضيوف',
            watch_together: 'المشاهدة معاً', media_requests: 'الطلبات', settings: 'الإعدادات',
            client_settings: 'إعدادات التطبيق', switch_server: 'تبديل الخادم', cast: 'بث للشاشة', casting: 'جارٍ البث', quick_connect: 'اتصال سريع',
            exit_kids: 'الخروج من وضع الأطفال', manage: 'إدارة', dashboard: 'لوحة التحكم',
            skip_intro: 'تخطي المقدمة', skip_recap: 'تخطي الملخص', skip_credits: 'تخطي النهاية',
            skip_preview: 'تخطي العرض', skip_ad: 'تخطي الإعلان',
            next_episode: 'الحلقة التالية', up_next: 'التالي', play_next: 'تشغيل التالي', watch_credits: 'مشاهدة الشارة',
            ui_size: 'حجم الواجهة', ui_size_standard: 'قياسي', ui_size_large: 'كبير', app_language: 'اللغة',
            chapters: 'الفصول', playback_speed: 'السرعة', sleep_timer: 'مؤقت النوم', undo: 'تراجع',
            skipped_intro: 'تم تخطي المقدمة', skipped_recap: 'تم تخطي الملخص', quick_jump: 'انتقال سريع',
            ready_badge: '{n} جاهز', upload_photo: 'رفع صورة', remove_photo: 'إزالة الصورة', unwatched: 'غير مشاهد', all: 'الكل'
        }
    };

    function normalizeUiLanguageCode(raw) {
        var s = String(raw || '').trim().toLowerCase();
        if (!s || s === 'auto') {
            return 'auto';
        }
        var primary = s.split(/[-_]/)[0];
        return SF_LANG_SET[primary] ? primary : 'auto';
    }

    function detectImplicitDisplayLanguage() {
        try {
            var uid = (state.activeProfile && state.activeProfile.jellyfinUserId) || '';
            if (uid) {
                var jfUserLang = localStorage.getItem(uid + '-language');
                var parsedJf = normalizeUiLanguageCode(jfUserLang);
                if (parsedJf !== 'auto') {
                    return parsedJf;
                }
            }
            var htmlLang = document.documentElement && document.documentElement.getAttribute('lang');
            var parsedHtml = normalizeUiLanguageCode(htmlLang);
            if (parsedHtml !== 'auto') {
                return parsedHtml;
            }
            var navLang = (typeof navigator !== 'undefined' && navigator.language) ? navigator.language : '';
            var parsedNav = normalizeUiLanguageCode(navLang);
            if (parsedNav !== 'auto') {
                return parsedNav;
            }
        } catch (eLang) {}
        return 'en';
    }

    function getConfiguredUiLanguageChoice() {
        var pid = state.activeProfile && state.activeProfile.id;
        if (pid && state.config && Array.isArray(state.config.profiles)) {
            for (var i = 0; i < state.config.profiles.length; i++) {
                var rec = state.config.profiles[i];
                if (rec && rec.id === pid && rec.uiPrefsCustomized && rec.uiLanguageOverride) {
                    var normRec = normalizeUiLanguageCode(rec.uiLanguageOverride);
                    if (normRec !== 'auto') {
                        return normRec;
                    }
                }
            }
            var stored = loadJson('streamflix_visual_prefs_v1_' + pid, null);
            if (stored && stored.customized && stored.uiLanguage) {
                var normLoc = normalizeUiLanguageCode(stored.uiLanguage);
                if (normLoc !== 'auto') {
                    return normLoc;
                }
            }
        }
        return normalizeUiLanguageCode(state.config && state.config.uiLanguage);
    }

    function getEffectiveUiLanguage(overrideChoice) {
        var choice = overrideChoice ? normalizeUiLanguageCode(overrideChoice) : getConfiguredUiLanguageChoice();
        if (choice && choice !== 'auto' && SF_LANG_SET[choice]) {
            return choice;
        }
        return detectImplicitDisplayLanguage();
    }

    function sfT(key, vars) {
        var lang = getEffectiveUiLanguage();
        var dict = SF_I18N[lang] || SF_I18N.en;
        var template = (dict && dict[key]) || SF_I18N.en[key] || key;
        if (!vars) {
            return template;
        }
        return String(template).replace(/\{(\w+)\}/g, function (_, k) {
            return vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : '';
        });
    }
