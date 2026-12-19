/* StreamFlix Client (14b) — TV/Phone Detection, Spatial D-Pad Navigation, Bootstrap & Command Palette */
    /* ----------------------------------------------------------------------
       Device Layout Detection (Phone & TV) + 2D Spatial D-Pad Navigation
       ---------------------------------------------------------------------- */
    var TV_UA_RE = /\b(SmartTV|SMART-TV|Web0S|WebOS|Tizen|BRAVIA|AFT[A-Z0-9]*|FireTV|Android\s*TV|GoogleTV|AppleTV|CrKey|Chromecast|StreamFlixTV|Roku|Viera|NetCast|Xbox|PlayStation|SHIELD)\b/i;

    function detectTvEnvironment() {
        try {
            var search = (window.location && window.location.search) || '';
            var hash = (window.location && window.location.hash) || '';
            if (/[?&]tv=1\b/.test(search) || /[?&]tv=1\b/.test(hash)) {
                return true;
            }
            var docEl = document.documentElement;
            var body = document.body;
            if ((docEl && docEl.classList.contains('layout-tv')) || (body && body.classList.contains('layout-tv'))) {
                return true;
            }
            var ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
            if (ua && TV_UA_RE.test(ua)) {
                return true;
            }
        } catch (e) {}
        return false;
    }

    function detectPhoneEnvironment() {
        try {
            var docEl = document.documentElement;
            var body = document.body;
            if ((docEl && docEl.classList.contains('layout-mobile')) || (body && body.classList.contains('layout-mobile'))) {
                var vw = window.innerWidth || 1024;
                var vh = window.innerHeight || 768;
                if (vw <= 680 || (vh <= 520 && vw <= 960)) {
                    return true;
                }
            }
            var w = window.innerWidth || 1024;
            var h = window.innerHeight || 768;
            return w <= 640 || (h <= 500 && w <= 960);
        } catch (e) {
            return false;
        }
    }

    var flexGapSupportedCached = null;

    function checkFlexGapSupport() {
        if (flexGapSupportedCached !== null) {
            return flexGapSupportedCached;
        }
        try {
            if (!document.body) {
                return true;
            }
            var flex = document.createElement('div');
            flex.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;top:-9999px;visibility:hidden;pointer-events:none;';
            flex.appendChild(document.createElement('div'));
            flex.appendChild(document.createElement('div'));
            document.body.appendChild(flex);
            flexGapSupportedCached = flex.scrollHeight === 1;
            flex.parentNode.removeChild(flex);
        } catch (e) {
            flexGapSupportedCached = true;
        }
        return flexGapSupportedCached;
    }

    function syncDeviceLayoutClasses() {
        if (!document.body) {
            return;
        }
        var isTv = detectTvEnvironment();
        var isPhone = !isTv && detectPhoneEnvironment();
        document.body.classList.toggle('bfx-tv-mode', isTv);
        document.body.classList.toggle('bfx-phone-mode', isPhone);
        document.body.classList.toggle('bfx-native-phone-download', typeof supportsNativePhoneDownload === 'function' && supportsNativePhoneDownload());
        if (document.documentElement) {
            document.documentElement.classList.toggle('bfx-no-flex-gap', !checkFlexGapSupport());
        }
    }

    function isTvOrDpadActive() {
        return Boolean(document.body && (document.body.classList.contains('bfx-tv-mode') || document.body.classList.contains('bfx-dpad-nav')));
    }

    function isEditableTarget(el) {
        if (!el || el.nodeType !== 1) {
            return false;
        }
        if (el.isContentEditable) {
            return true;
        }
        var tag = (el.tagName || '').toUpperCase();
        if (tag === 'TEXTAREA' || tag === 'SELECT') {
            return true;
        }
        if (tag === 'INPUT') {
            var type = String(el.type || 'text').toLowerCase();
            return type !== 'checkbox' && type !== 'radio' && type !== 'button' && type !== 'submit';
        }
        return false;
    }

    function isRemoteBackEvent(ev) {
        if (!ev) {
            return false;
        }
        var k = ev.key;
        if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack') {
            return true;
        }
        // Samsung Tizen remotes send XF86Back (keyCode 10009); webOS sends GoBack (461).
        if (k === 'XF86Back' || ev.keyCode === 10009 || ev.keyCode === 461) {
            return true;
        }
        if (k === 'Backspace' && !isEditableTarget(ev.target)) {
            return true;
        }
        return false;
    }

    function isFocusableVisible(el) {
        if (!el || el.nodeType !== 1 || el.disabled) {
            return false;
        }
        if (el.classList.contains('streamflix-paddle') || el.classList.contains('bfx-osd-hide')) {
            return false;
        }
        // Keep 1-press-per-card navigation: skip nested quick-action micro-buttons inside cards (except reorder/edit buttons in Manage Profiles mode)
        var parentCard = el.closest ? el.closest('.streamflix-poster-card, .streamflix-wide-card, .streamflix-top10-card, .bfx-seerr-card, .streamflix-profile-tile') : null;
        if (parentCard && parentCard !== el) {
            if (!(state.manageMode && parentCard.classList.contains('streamflix-profile-tile') && el.classList.contains('streamflix-reorder-btn'))) {
                return false;
            }
        }
        var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) {
            return false;
        }
        var r = el.getBoundingClientRect();
        return r.width > 4 && r.height > 4;
    }

    function centerCardInRowTrack(card, instant) {
        if (!card || !card.closest) {
            return;
        }
        var track = card.closest('.streamflix-carousel-track');
        if (track && track.scrollWidth > track.clientWidth + 4) {
            var tr = track.getBoundingClientRect();
            var cr = card.getBoundingClientRect();
            var delta = (cr.left + cr.width / 2) - (tr.left + tr.width / 2);
            var nextLeft = Math.max(0, Math.min(track.scrollWidth - track.clientWidth, track.scrollLeft + delta));
            try {
                track.scrollTo({ left: nextLeft, behavior: (instant || prefersReducedMotion()) ? 'auto' : 'smooth' });
            } catch (e) {
                track.scrollLeft = nextLeft;
            }
        }
    }

    function scrollElementComfortablyIntoView(el) {
        if (!el) {
            return;
        }
        var modalScroll = el.closest ? el.closest('.streamflix-detail-scroll, .bfx-prof-ed-scroll, .bfx-nav-cust-scroll, .streamflix-modal-editor, .bfx-gp-modal, .bfx-mn-modal, .bfx-seerr-modal, .bfx-wp-modal, .bfx-kids-exit-modal, #streamflix-account-dropdown') : null;
        if (modalScroll && modalScroll.scrollHeight > modalScroll.clientHeight + 8) {
            var mr = modalScroll.getBoundingClientRect();
            var er = el.getBoundingClientRect();
            if (er.top < mr.top + 24 || er.bottom > mr.bottom - 24) {
                var targetTop = modalScroll.scrollTop + (er.top - mr.top) - Math.round(mr.height * 0.32);
                try {
                    modalScroll.scrollTo({ top: Math.max(0, targetTop), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
                } catch (e) {
                    modalScroll.scrollTop = Math.max(0, targetTop);
                }
            }
            return;
        }
        var r = el.getBoundingClientRect();
        var vh = window.innerHeight || 900;
        if (r.top < 88 || r.bottom > vh - 48) {
            var pageY = (window.pageYOffset || document.documentElement.scrollTop || 0) + r.top - Math.round(vh * 0.36);
            try {
                window.scrollTo({ top: Math.max(0, pageY), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
            } catch (e) {
                window.scrollTo(0, Math.max(0, pageY));
            }
        }
    }

    function focusSpatialTarget(el) {
        if (!el) {
            return false;
        }
        try {
            el.focus({ preventScroll: true });
        } catch (e) {
            try { el.focus(); } catch (e2) {}
        }
        centerCardInRowTrack(el, false);
        scrollElementComfortablyIntoView(el);
        return true;
    }

    function getActiveDpadScope() {
        var epDrawer = document.getElementById('streamflix-osd-episodes');
        if (osdState.episodesOpen && epDrawer) {
            return { kind: 'osd-overlay', roots: [epDrawer] };
        }
        var trPop = document.getElementById('streamflix-osd-tracks');
        if (osdState.tracksOpen && trPop) {
            return { kind: 'osd-overlay', roots: [trPop] };
        }
        var upNextEl = document.getElementById('streamflix-osd-upnext');
        if (osdState.upNextVisible && upNextEl) {
            return { kind: 'osd-overlay', roots: [upNextEl] };
        }
        var touchSelectBackdrop = document.getElementById('bfx-touch-select-backdrop');
        if (touchSelectBackdrop) {
            return { kind: 'modal', roots: [touchSelectBackdrop] };
        }
        var modals = document.querySelectorAll('.streamflix-modal-backdrop:not(.streamflix-modal-leave)');
        if (modals.length > 0) {
            return { kind: 'modal', roots: [modals[modals.length - 1]] };
        }
        if (document.querySelector('.dialogContainer .dialog:not(.hide), .actionSheet:not(.hide), .webgpuSettingsWindows .webgpuWindow:not([hidden]), .webgpuFailureDialog:not(.hide)')) {
            return null;
        }
        var dd = document.getElementById('streamflix-account-dropdown');
        if (state.accountDropdownOpen && dd) {
            return { kind: 'dropdown', roots: [dd] };
        }
        var gate = document.getElementById('streamflix-overlay-root');
        if (gate) {
            return { kind: 'gate', roots: [gate] };
        }
        var prefsKind = getUserPreferencesRouteKind();
        if (prefsKind) {
            var prefsPage = findActiveUserPreferencesPageEl(prefsKind);
            if (prefsPage && prefsPage.offsetParent !== null) {
                var prefsRoots = [prefsPage];
                var pHdrBtn = document.getElementById('streamflix-header-profile-btn');
                var pBrandBtn = document.getElementById('bfx-fixed-corner-brand');
                if (pHdrBtn) {
                    prefsRoots.unshift(pHdrBtn);
                }
                if (pBrandBtn) {
                    prefsRoots.unshift(pBrandBtn);
                }
                return { kind: 'settings', roots: prefsRoots };
            }
        }
        var hub = document.getElementById('streamflix-cinema-hub');
        if (hub && hub.offsetParent !== null) {
            var roots = [hub];
            var hdrBtn = document.getElementById('streamflix-header-profile-btn');
            if (hdrBtn) {
                roots.unshift(hdrBtn);
            }
            return { kind: 'hub', roots: roots };
        }
        return null;
    }

    function collectScopeTargets(scope) {
        var out = [];
        var seen = [];
        var sel = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), [tabindex="0"]';
        scope.roots.forEach(function (root) {
            if (!root) {
                return;
            }
            if (root.matches && root.matches(sel) && isFocusableVisible(root)) {
                seen.push(root);
                out.push(root);
            }
            Array.prototype.forEach.call(root.querySelectorAll(sel), function (el) {
                if (seen.indexOf(el) === -1 && isFocusableVisible(el)) {
                    seen.push(el);
                    out.push(el);
                }
            });
        });
        return out;
    }

    function pickBestSpatialCandidate(cur, candidates, dir) {
        var cr = cur.getBoundingClientRect();
        var cx = cr.left + cr.width / 2;
        var cy = cr.top + cr.height / 2;
        var best = null;
        var bestScore = Infinity;

        for (var i = 0; i < candidates.length; i++) {
            var cand = candidates[i];
            if (cand === cur) {
                continue;
            }
            var r = cand.getBoundingClientRect();
            var tx = r.left + r.width / 2;
            var ty = r.top + r.height / 2;
            var dx = tx - cx;
            var dy = ty - cy;
            var primary = 0;
            var crossGap = 0;

            if (dir === 'left') {
                if (dx >= -4) { continue; }
                primary = Math.max(0, cr.left - r.right) || Math.abs(dx);
                crossGap = r.bottom < cr.top ? (cr.top - r.bottom) : (r.top > cr.bottom ? (r.top - cr.bottom) : 0);
            } else if (dir === 'right') {
                if (dx <= 4) { continue; }
                primary = Math.max(0, r.left - cr.right) || Math.abs(dx);
                crossGap = r.bottom < cr.top ? (cr.top - r.bottom) : (r.top > cr.bottom ? (r.top - cr.bottom) : 0);
            } else if (dir === 'up') {
                if (dy >= -4) { continue; }
                primary = Math.max(0, cr.top - r.bottom) || Math.abs(dy);
                crossGap = r.right < cr.left ? (cr.left - r.right) : (r.left > cr.right ? (r.left - cr.right) : 0);
            } else if (dir === 'down') {
                if (dy <= 4) { continue; }
                primary = Math.max(0, r.top - cr.bottom) || Math.abs(dy);
                crossGap = r.right < cr.left ? (cr.left - r.right) : (r.left > cr.right ? (r.left - cr.right) : 0);
            }

            var centerCross = (dir === 'left' || dir === 'right') ? Math.abs(dy) : Math.abs(dx);
            var score = primary + crossGap * 3.2 + centerCross * 0.35;
            if (score < bestScore) {
                bestScore = score;
                best = cand;
            }
        }
        return best;
    }

    function pickAlignedRowEdgeCard(cards, targetCx, preferBottomRow) {
        if (!cards || !cards.length) {
            return null;
        }
        var edgeTop = preferBottomRow ? -Infinity : Infinity;
        cards.forEach(function (c) {
            var r = c.getBoundingClientRect();
            if (preferBottomRow) {
                if (r.top > edgeTop) { edgeTop = r.top; }
            } else {
                if (r.top < edgeTop) { edgeTop = r.top; }
            }
        });
        var sameBand = cards.filter(function (c) {
            return Math.abs(c.getBoundingClientRect().top - edgeTop) < 32;
        });
        var pool = sameBand.length ? sameBand : cards;
        var best = pool[0];
        var bestDx = Infinity;
        pool.forEach(function (c) {
            var r = c.getBoundingClientRect();
            var d = Math.abs((r.left + r.width / 2) - targetCx);
            if (d < bestDx) {
                bestDx = d;
                best = c;
            }
        });
        return best;
    }

    function handleDpadArrowKey(ev) {
        var keyMap = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
        var dir = keyMap[ev.key];
        if (!dir || ev.altKey || ev.ctrlKey || ev.metaKey) {
            return false;
        }
        if ((isVideoPlayerActive() || (document.body && document.body.classList.contains('streamflix-in-video-player')))
            && !osdState.episodesOpen && !osdState.tracksOpen && !osdState.upNextVisible
            && !document.querySelector('.streamflix-modal-backdrop.is-over-player:not(.streamflix-modal-leave)')) {
            return false;
        }
        var active = document.activeElement;
        if (isEditableTarget(active)) {
            var activeTag = ((active && active.tagName) || '').toUpperCase();
            var allowInputVerticalEscape = activeTag === 'INPUT' && (dir === 'up' || dir === 'down');
            if (!allowInputVerticalEscape) {
                return false;
            }
        }

        var scope = getActiveDpadScope();
        if (!scope) {
            return false;
        }

        document.body.classList.add('bfx-dpad-nav');
        hidePreviewNow();

        var hubCardSel = '[data-item-id], [data-seerr-key]';
        var inScope = active && scope.roots.some(function (r) { return r === active || (r.contains && r.contains(active)); });
        if (!inScope) {
            var initial = null;
            if (scope.kind === 'gate') {
                initial = scope.roots[0].querySelector('.streamflix-profile-tile:not(.streamflix-tile-locked)[data-profile-id]')
                    || scope.roots[0].querySelector('#streamflix-google-login-btn')
                    || scope.roots[0].querySelector('#streamflix-oidc-login-btn')
                    || scope.roots[0].querySelector('#streamflix-guest-code-input')
                    || scope.roots[0].querySelector('#streamflix-refresh-tv-qc, #streamflix-refresh-tv-qr')
                    || scope.roots[0].querySelector('#streamflix-login-username')
                    || scope.roots[0].querySelector('#streamflix-password-submit-btn')
                    || scope.roots[0].querySelector('.streamflix-profile-tile');
            } else if (scope.kind === 'modal') {
                initial = scope.roots[0].querySelector('#streamflix-modal-play-btn')
                    || scope.roots[0].querySelector('[data-mn-pick="0"]')
                    || scope.roots[0].querySelector('#bfx-mn-play-winner')
                    || scope.roots[0].querySelector('.streamflix-btn-primary:not(:disabled)')
                    || scope.roots[0].querySelector('button:not(:disabled)');
            } else if (scope.kind === 'dropdown') {
                initial = scope.roots[0].querySelector('.bfx-dd-prof, .bfx-dd-tile')
                    || scope.roots[0].querySelector('.streamflix-dd-item')
                    || scope.roots[0].querySelector('button:not(:disabled)');
            } else if (scope.kind === 'osd-overlay') {
                initial = scope.roots[0].querySelector('#streamflix-upnext-play, .bfx-upnext-play-btn, .streamflix-osd-upnext-play, button:not(:disabled), [tabindex="0"]');
            } else if (scope.kind === 'hub') {
                initial = document.querySelector('#streamflix-hero-billboard .streamflix-hero-play')
                    || document.querySelector('#streamflix-cinema-hub .streamflix-pill.active')
                    || document.querySelector('#streamflix-cinema-hub ' + hubCardSel);
            }
            if (!initial) {
                var all = collectScopeTargets(scope);
                initial = all[0] || null;
            }
            if (initial) {
                ev.preventDefault();
                focusSpatialTarget(initial);
                return true;
            }
            return false;
        }

        // Deterministic D-pad / Arrow-key navigation inside the Hero Billboard across 1080p & 4K TVs
        var heroBillboard = scope.kind === 'hub' ? document.getElementById('streamflix-hero-billboard') : null;
        if (heroBillboard && heroBillboard.contains(active) && heroBillboard.offsetParent !== null) {
            var heroControls = [
                document.getElementById('streamflix-hero-play-btn'),
                document.getElementById('streamflix-hero-info-btn'),
                document.getElementById('streamflix-hero-fav-btn'),
                heroBillboard.querySelector('.streamflix-hero-arrow.prev'),
                heroBillboard.querySelector('.streamflix-hero-dot.active') || heroBillboard.querySelector('.streamflix-hero-dot'),
                heroBillboard.querySelector('.streamflix-hero-arrow.next')
            ].filter(isFocusableVisible);
            var hIdx = heroControls.indexOf(active);
            if (active.classList && active.classList.contains('streamflix-hero-dot') && hIdx === -1) {
                hIdx = heroControls.indexOf(heroBillboard.querySelector('.streamflix-hero-dot.active'));
            }
            if (dir === 'left' || dir === 'right') {
                ev.preventDefault();
                var nextHeroIdx = dir === 'right' ? hIdx + 1 : hIdx - 1;
                if (hIdx !== -1 && heroControls[nextHeroIdx]) {
                    focusSpatialTarget(heroControls[nextHeroIdx]);
                }
                return true;
            }
            if (dir === 'down') {
                var firstRowCard = document.querySelector('#streamflix-cinema-hub .streamflix-row [data-item-id], #streamflix-cinema-hub .streamflix-row [data-seerr-key]');
                if (firstRowCard && isFocusableVisible(firstRowCard)) {
                    ev.preventDefault();
                    focusSpatialTarget(firstRowCard);
                    return true;
                }
            }
            if (dir === 'up') {
                var subPill = document.querySelector('#streamflix-cinema-hub .streamflix-pill.active, #streamflix-cinema-hub .streamflix-pill');
                var profBtn = document.getElementById('streamflix-header-profile-btn');
                var upHeroTarget = (subPill && isFocusableVisible(subPill)) ? subPill : profBtn;
                if (upHeroTarget && isFocusableVisible(upHeroTarget)) {
                    ev.preventDefault();
                    focusSpatialTarget(upHeroTarget);
                    return true;
                }
            }
        }

        // Row-aware fast-path for horizontal card carousels on Home / Movies / Shows / Collections / Live Search
        if (scope.kind === 'hub' && active.hasAttribute && (active.hasAttribute('data-item-id') || active.hasAttribute('data-seerr-key'))) {
            var rowEl = active.closest ? active.closest('.streamflix-row') : null;
            var trackEl = active.closest ? active.closest('.streamflix-carousel-track') : null;
            if (rowEl && trackEl) {
                var rowCards = Array.prototype.slice.call(trackEl.querySelectorAll(hubCardSel));
                var cIdx = rowCards.indexOf(active);
                if (dir === 'left' || dir === 'right') {
                    ev.preventDefault();
                    var nextIdx = dir === 'right' ? Math.min(rowCards.length - 1, cIdx + 1) : Math.max(0, cIdx - 1);
                    if (rowCards[nextIdx] && rowCards[nextIdx] !== active) {
                        focusSpatialTarget(rowCards[nextIdx]);
                    }
                    return true;
                }
                var allRows = Array.prototype.slice.call(document.querySelectorAll('#streamflix-cinema-hub .streamflix-row')).filter(function (rw) {
                    return rw.offsetParent !== null && rw.querySelector(hubCardSel);
                });
                var rIdx = allRows.indexOf(rowEl);
                if (dir === 'down' && rIdx !== -1 && rIdx + 1 < allRows.length) {
                    ev.preventDefault();
                    var curCx = active.getBoundingClientRect().left + active.getBoundingClientRect().width / 2;
                    var nextRowCards = Array.prototype.slice.call(allRows[rIdx + 1].querySelectorAll(hubCardSel));
                    var bestCard = pickAlignedRowEdgeCard(nextRowCards, curCx, false);
                    if (bestCard) {
                        focusSpatialTarget(bestCard);
                    }
                    return true;
                }
                if (dir === 'up' && rIdx > 0) {
                    ev.preventDefault();
                    var upCx = active.getBoundingClientRect().left + active.getBoundingClientRect().width / 2;
                    var prevRowCards = Array.prototype.slice.call(allRows[rIdx - 1].querySelectorAll(hubCardSel));
                    var bestUp = pickAlignedRowEdgeCard(prevRowCards, upCx, true);
                    if (bestUp) {
                        focusSpatialTarget(bestUp);
                    }
                    return true;
                }
                if (dir === 'up' && rIdx === 0) {
                    var heroPlay = document.querySelector('#streamflix-hero-billboard .streamflix-hero-play');
                    var activePill = document.querySelector('#streamflix-cinema-hub .streamflix-pill.active, #streamflix-cinema-hub .streamflix-pill');
                    var searchInput = document.getElementById('streamflix-live-search-input');
                    var topTarget = (state.searchQuery && searchInput && isFocusableVisible(searchInput))
                        ? searchInput
                        : ((heroPlay && isFocusableVisible(heroPlay)) ? heroPlay : activePill);
                    if (topTarget && isFocusableVisible(topTarget)) {
                        ev.preventDefault();
                        try { topTarget.focus({ preventScroll: true }); } catch (e) {}
                        try { window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); } catch (e2) { window.scrollTo(0, 0); }
                        return true;
                    }
                }
            }
        }

        var targets = collectScopeTargets(scope);
        var next = pickBestSpatialCandidate(active, targets, dir);
        if (next) {
            ev.preventDefault();
            focusSpatialTarget(next);
            return true;
        }
        return false;
    }

    function clearStaleHtmlCaches(targetVersion) {
        try {
            var verKey = 'streamflix_asset_ver';
            var desiredVer = String(targetVersion || (state.config && state.config.assetVersion) || VERSION);
            var prevVer = localStorage.getItem(verKey) || '';
            var versionChanged = prevVer !== desiredVer;
            if (versionChanged) {
                localStorage.setItem(verKey, desiredVer);
                if (window.caches && typeof window.caches.keys === 'function') {
                    window.caches.keys().then(function (names) {
                        names.forEach(function (n) { window.caches.delete(n); });
                    }).catch(function () {});
                }
            }
            if (navigator.serviceWorker && typeof navigator.serviceWorker.getRegistrations === 'function') {
                var swCleaned = localStorage.getItem('streamflix_sw_cleaned_v7');
                navigator.serviceWorker.getRegistrations().then(function (regs) {
                    regs.forEach(function (reg) {
                        if ((!swCleaned || versionChanged) && typeof reg.unregister === 'function') {
                            reg.unregister();
                        } else if (typeof reg.update === 'function') {
                            reg.update();
                        }
                    });
                    if (!swCleaned) {
                        localStorage.setItem('streamflix_sw_cleaned_v7', 'true');
                    }
                }).catch(function () {});
            }
        } catch (e) {}
    }

    // Public hooks used by the StreamFlix plugin configuration page
    window.__STREAMFLIX_VERSION__ = VERSION;
    window.__STREAMFLIX_REFRESH_CONFIG__ = function () {
        return fetchPublicConfig().then(function (cfg) {
            state.smartCache = null;
            if (typeof applyVisualPresetAndDensity === 'function') {
                applyVisualPresetAndDensity();
            }
            ensureHeaderWidgets();
            replaceToolbarLogoInPlace();
            if (document.getElementById('streamflix-cinema-hub') && typeof renderCinemaHubContents === 'function') {
                renderCinemaHubContents();
            }
            return cfg;
        });
    };
    window.__STREAMFLIX_OPEN_PROFILE_PICKER__ = function (manage) {
        if (typeof closeEmbeddedStreamFlixSettingsModal === 'function') {
            closeEmbeddedStreamFlixSettingsModal(true);
        }
        closeAccountDropdown();
        var wantManage = Boolean(manage);
        if (!isAdminConfigRoute() && typeof isKidsExitLockRequired === 'function' && isKidsExitLockRequired()) {
            return requestExitKidsVerification(null).then(function (res) {
                if (!res || !res.verified) {
                    return null;
                }
                state.explicitPickerOpen = true;
                state.openedDirectlyToManage = wantManage;
                state.manageMode = wantManage;
                if (hasHouseholdAccess()) {
                    renderProfilePickerGate();
                }
                return fetchPublicConfig().then(function () {
                    if (hasHouseholdAccess()) {
                        if (state.explicitPickerOpen) {
                            renderProfilePickerGate();
                        }
                    } else {
                        renderGoogleAuthGate();
                    }
                });
            });
        }
        state.explicitPickerOpen = true;
        state.openedDirectlyToManage = wantManage;
        state.manageMode = wantManage;
        if (hasHouseholdAccess()) {
            renderProfilePickerGate();
        }
        return fetchPublicConfig().then(function () {
            if (hasHouseholdAccess()) {
                if (state.explicitPickerOpen) {
                    renderProfilePickerGate();
                }
            } else {
                renderGoogleAuthGate();
            }
        });
    };
    window.__STREAMFLIX_SWITCH_PROFILE__ = function (profileId) {
        if (typeof closeEmbeddedStreamFlixSettingsModal === 'function') {
            closeEmbeddedStreamFlixSettingsModal(true);
        }
        return fetchPublicConfig().then(function () {
            var target = findProfileById(profileId);
            if (!target) {
                showToast('That profile no longer exists.', 'error');
                return;
            }
            if (!isGateOpen()) {
                renderProfilePickerGate();
            }
            handleSelectProfile(target);
        });
    };
    window.__STREAMFLIX_OPEN_GUEST_PASSES__ = openGuestPassesModal;
    window.__STREAMFLIX_OPEN_PROFILE_EDITOR__ = function (profileId, onDone) {
        fetchPublicConfig().then(function () {
            if (!profileId) {
                openProfileEditorModal(null, '', onDone);
                return;
            }
            var target = findProfileById(profileId);
            if (!target) {
                showToast('That profile no longer exists.', 'error');
                return;
            }
            openProfileEditorModal(target, '', onDone);
        }).catch(function () {
            var fallback = profileId ? findProfileById(profileId) : null;
            openProfileEditorModal(fallback, '', onDone);
        });
    };
    window.__STREAMFLIX_GET_APP_PHASE__ = function () {
        return state.appPhase;
    };
    window.__STREAMFLIX_SIGN_OUT_LOCAL__ = function (skipGateRender) {
        signOutHousehold({ skipServerLogout: true, silent: true, skipGateRender: Boolean(skipGateRender) });
    };

    function bootstrap() {
        try {
            if (isBundledLocalProtocolOnly()) {
                state.pluginDisabled = true;
                teardownStreamFlixUi();
                return;
            }
            if (document.body && isStreamFlixRuntimeEnabled()) {
                if (document.documentElement) {
                    document.documentElement.classList.add('bfx-active-html');
                }
                document.body.classList.add('bfx-active');
            }
            installStrictCspImageHandlers();
            syncDeviceLayoutClasses();
            installJellyfin12FetchInterceptor();
            patchJellyfinApiClientMethods();
            installGlobalCardClickInterceptor();
            if (typeof installTouchSelectBottomSheetInterceptor === 'function') {
                installTouchSelectBottomSheetInterceptor();
            }
            clearStaleHtmlCaches();
            fixBrokenJellyfinRoutes();
            installLifecycleWatchers();

            if (typeof capturePendingWatchPartyFromUrl === 'function') {
                capturePendingWatchPartyFromUrl();
            }
            if (typeof capturePendingTvPairFromUrl === 'function') {
                capturePendingTvPairFromUrl();
            }
            var guestCb = extractGuestCallbackFromUrl();
            var oidcCb = guestCb ? null : extractOidcCallbackFromUrl();
            var oauth = (guestCb || oidcCb) ? null : extractGoogleOAuthResultFromUrl();
            if (guestCb) {
                fetchPublicConfig(true).then(function () {
                    if (guestCb.error) {
                        if (hasHouseholdAccess()) {
                            state.explicitAuthPrompt = true;
                        }
                        renderGoogleAuthGate(null, guestCb.error);
                        return;
                    }
                    // Only skip Guest Pass redemption for a universal Watch Party combo link when this device ALREADY has
                    // a live, non-guest household profile active on this server. Devices on LAN bypass without an active
                    // profile MUST redeem the Guest Pass so they never get stranded on "Who's watching?".
                    var hasActiveHouseholdProfile = Boolean(
                        hasHouseholdAccess()
                        && !isGuestPassSession()
                        && state.activeProfile
                        && state.activeProfile.id
                        && state.activeProfile.accessToken
                        && findProfileById(state.activeProfile.id)
                    );
                    if (guestCb.watchPartyCode && hasActiveHouseholdProfile) {
                        evaluateAuthAndProfileGate();
                        if (typeof processPendingWatchPartyIfReady === 'function') {
                            processPendingWatchPartyIfReady();
                        }
                    } else {
                        completeGuestHandoff();
                    }
                });
            } else if (oidcCb) {
                fetchPublicConfig().then(function () {
                    if (oidcCb.error) {
                        if (typeof clearPendingOidcFlow === 'function') {
                            clearPendingOidcFlow();
                        }
                        takePendingProfileId();
                        if (hasHouseholdAccess()) {
                            state.explicitAuthPrompt = true;
                        }
                        renderGoogleAuthGate(null, oidcCb.error);
                    } else {
                        completeOidcHandoff(oidcCb);
                    }
                });
            } else if (oauth) {
                fetchPublicConfig().then(function () {
                    if (!oauth.stateOk) {
                        takePendingProfileId();
                        if (hasHouseholdAccess()) {
                            state.explicitAuthPrompt = true;
                        }
                        renderGoogleAuthGate(null, 'That sign-in attempt couldn\'t be verified. Please try again.');
                    } else if (oauth.error || !oauth.token) {
                        takePendingProfileId();
                        if (hasHouseholdAccess()) {
                            state.explicitAuthPrompt = true;
                        }
                        renderGoogleAuthGate(null, oauth.error === 'access_denied' ? 'Google sign-in was cancelled.' : ('Google sign-in failed (' + oauth.error + ').'));
                    } else {
                        verifyGoogleAccessToken(oauth.token, oauth.desktopRelayStateId);
                    }
                });
            } else {
                evaluateAuthAndProfileGate();
                fetchPublicConfig().then(function () {
                    if (typeof pollPendingOidcFlowIfActive === 'function') {
                        pollPendingOidcFlowIfActive();
                    }
                    if (typeof pollPendingGoogleDesktopFlowIfActive === 'function') {
                        pollPendingGoogleDesktopFlowIfActive();
                    }
                    if (typeof completePendingTvPairApprovalIfAny === 'function') {
                        completePendingTvPairApprovalIfAny();
                    }
                    rerenderPickerIfOpen();
                    evaluateAuthAndProfileGate();
                });
            }
        } catch (eBoot) {
            dismissStreamFlixBootCurtain();
        }
    }

    /* ----------------------------------------------------------------------
       A2: Quick Jump Command Palette (Ctrl+K / ⌘K) & Keyboard Shortcuts (?)
       ---------------------------------------------------------------------- */
    function openShortcutsGuideModal() {
        var existing = document.getElementById('bfx-shortcuts-modal-backdrop');
        if (existing && existing.parentNode) {
            existing.parentNode.removeChild(existing);
            return;
        }
        var bd = document.createElement('div');
        bd.id = 'bfx-shortcuts-modal-backdrop';
        bd.className = 'streamflix-modal-backdrop';
        bd.innerHTML = ''
            + '<div class="streamflix-modal bfx-shortcuts-modal" role="dialog" aria-modal="true" aria-labelledby="bfx-shortcuts-title">'
            + '  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;">'
            + '    <div>'
            + '      <h2 id="bfx-shortcuts-title" style="margin:0;font-size:20px;font-weight:800;">Keyboard Shortcuts</h2>'
            + '      <p class="streamflix-modal-text" style="margin:4px 0 0 0;">Navigate StreamFlix and control video playback hands-free.</p>'
            + '    </div>'
            + '    <button type="button" class="streamflix-ghost-btn" id="bfx-shortcuts-close" style="padding:7px 14px;">Close</button>'
            + '  </div>'
            + '  <div class="bfx-shortcuts-cols">'
            + '    <div class="bfx-shortcuts-col">'
            + '      <div class="bfx-shortcuts-sec">Browsing &amp; Navigation</div>'
            + '      <div class="bfx-sc-row"><span>Quick Jump Command Palette</span><span><kbd>Ctrl</kbd>+<kbd>K</kbd></span></div>'
            + '      <div class="bfx-sc-row"><span>Focus Search</span><span><kbd>/</kbd></span></div>'
            + '      <div class="bfx-sc-row"><span>Keyboard Shortcut Guide</span><span><kbd>?</kbd></span></div>'
            + '      <div class="bfx-sc-row"><span>Close Modal / Drawer</span><span><kbd>Esc</kbd></span></div>'
            + '      <div class="bfx-sc-row"><span>Spatial D-Pad Navigation</span><span><kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd></span></div>'
            + '    </div>'
            + '    <div class="bfx-shortcuts-col">'
            + '      <div class="bfx-shortcuts-sec">Video Player</div>'
            + '      <div class="bfx-sc-row"><span>Play / Pause</span><span><kbd>Space</kbd> / <kbd>K</kbd></span></div>'
            + '      <div class="bfx-sc-row"><span>Skip Intro / Recap / Credits</span><span><kbd>S</kbd></span></div>'
            + '      <div class="bfx-sc-row"><span>Toggle Fullscreen</span><span><kbd>F</kbd></span></div>'
            + '      <div class="bfx-sc-row"><span>Mute / Unmute</span><span><kbd>M</kbd></span></div>'
            + '      <div class="bfx-sc-row"><span>Rewind / Fast-Forward</span><span><kbd>←</kbd> / <kbd>→</kbd></span></div>'
            + '    </div>'
            + '  </div>'
            + '</div>';
        var closeIt = function () {
            document.removeEventListener('keydown', onKey);
            if (bd.parentNode) { bd.parentNode.removeChild(bd); }
        };
        var onKey = function (e) {
            if (e.key === 'Escape' || e.key === '?') {
                e.preventDefault();
                closeIt();
            }
        };
        bd.addEventListener('click', function (ev) { if (ev.target === bd) { closeIt(); } });
        document.body.appendChild(bd);
        var cBtn = bd.querySelector('#bfx-shortcuts-close');
        if (cBtn) { cBtn.addEventListener('click', closeIt); cBtn.focus(); }
        document.addEventListener('keydown', onKey);
    }

    function openCommandPaletteModal() {
        var existing = document.getElementById('bfx-cmd-palette-backdrop');
        if (existing && existing.parentNode) {
            existing.parentNode.removeChild(existing);
            return;
        }
        if (typeof hidePreviewNow === 'function') {
            hidePreviewNow();
        }
        var bd = document.createElement('div');
        bd.id = 'bfx-cmd-palette-backdrop';
        bd.className = 'streamflix-modal-backdrop bfx-cmd-backdrop';
        bd.innerHTML = ''
            + '<div class="streamflix-modal bfx-cmd-palette" role="dialog" aria-modal="true" aria-label="Quick Jump Command Palette">'
            + '  <div class="bfx-cmd-head">'
            + '    <span class="bfx-cmd-ico">' + icon('search') + '</span>'
            + '    <input type="text" id="bfx-cmd-input" class="bfx-cmd-input" placeholder="Jump to a title, switch profile, change theme, or run an action…" autocomplete="off" />'
            + '    <kbd class="bfx-cmd-esc">ESC</kbd>'
            + '  </div>'
            + '  <div class="bfx-cmd-results" id="bfx-cmd-results" role="listbox"></div>'
            + '  <div class="bfx-cmd-foot">'
            + '    <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>'
            + '    <span><kbd>Enter</kbd> Open</span>'
            + '    <span><kbd>Shift</kbd>+<kbd>Enter</kbd> Play</span>'
            + '    <span><kbd>?</kbd> All Shortcuts</span>'
            + '  </div>'
            + '</div>';
        document.body.appendChild(bd);
        var inputEl = bd.querySelector('#bfx-cmd-input');
        var listEl = bd.querySelector('#bfx-cmd-results');
        var activeIdx = 0;
        var currentEntries = [];
        var remoteItems = [];
        var searchTimer = null;

        var closePalette = function () {
            if (searchTimer) { clearTimeout(searchTimer); }
            document.removeEventListener('keydown', onPaletteKey, true);
            if (bd.parentNode) { bd.parentNode.removeChild(bd); }
        };

        var buildStaticActions = function () {
            var acts = [
                { kind: 'action', title: 'Go to Home', sub: 'Browse featured billboard & rows', iconName: 'home', run: function () { navigateToCategory('all'); } },
                { kind: 'action', title: 'Browse Movies', sub: 'Filter cinema hub to films', iconName: 'film', run: function () { navigateToCategory('movies'); } },
                { kind: 'action', title: 'Browse Series', sub: 'Filter cinema hub to TV shows', iconName: 'tv', run: function () { navigateToCategory('series'); } },
                { kind: 'action', title: 'New & Popular', sub: 'Trending, Coming Soon & Just Added', iconName: 'sparkle', run: function () { navigateToCategory('hot'); } },
                { kind: 'action', title: 'My List', sub: 'Saved favorites & watchlist', iconName: 'plus', run: function () { navigateToCategory('mylist'); } },
                { kind: 'action', title: 'Surprise Me', sub: 'Pick a random title to watch', iconName: 'shuffle', run: function () { if (typeof triggerSurpriseMe === 'function') { triggerSurpriseMe(); } } },
                { kind: 'action', title: 'Appearance & Home Layout', sub: 'Visual presets, UI size, language & rows', iconName: 'sliders', run: function () { openNavCustomizeModal(); } },
                { kind: 'action', title: 'Keyboard Shortcuts (?)', sub: 'View player & navigation hotkeys', iconName: 'info', run: function () { openShortcutsGuideModal(); } }
            ];
            var kidsActive = isKidsProfileActive();
            if (state.config && state.config.enableWatchTogether !== false && !kidsActive) {
                acts.push({ kind: 'action', title: 'Watch Together', sub: 'Host or join a synced watch party', iconName: 'users', run: function () { openWatchTogetherModal({}); } });
            }
            if (isCurrentProfileSeerrAllowed()) {
                acts.push({ kind: 'action', title: 'Media Requests (Seerr)', sub: 'Track or submit movie & show requests', iconName: 'plus', run: function () { openSeerrRequestsModal(); } });
            }
            getProfiles().forEach(function (p) {
                if (!p || p.isExternalUser || (state.activeProfile && p.id === state.activeProfile.id) || p.canActivate === false) {
                    return;
                }
                acts.push({
                    kind: 'profile',
                    title: 'Switch Profile: ' + p.name,
                    sub: p.isKids ? 'Kids Profile' : 'Household Profile',
                    emoji: p.icon || '🎬',
                    color: sanitizeHexColor(p.color, '#E50914'),
                    run: function () {
                        // Kids Mode must go through the picker so the Kids exit PIN gate is enforced
                        if (kidsActive) {
                            window.__STREAMFLIX_OPEN_PROFILE_PICKER__(false);
                        } else {
                            window.__STREAMFLIX_SWITCH_PROFILE__(p.id);
                        }
                    }
                });
            });
            if (isActiveProfileAdmin()) {
                acts.push({ kind: 'action', title: 'StreamFlix Admin Settings', sub: 'Configure profiles, SSO, Seerr & Client API', iconName: 'gear', run: function () { openStreamFlixAdminRoute('#/configurationpage?name=StreamFlix'); } });
            }
            return acts;
        };

        var navigateToCategory = function (catId) {
            if (!isOnHomeRoute()) {
                window.location.hash = '#/home';
            }
            state.activeCategory = catId;
            state.searchQuery = '';
            state.browseFilter = null;
            if (typeof renderCinemaHubContents === 'function') {
                renderCinemaHubContents();
            }
        };

        var collectLocalMatchingItems = function (qLower) {
            if (!qLower) { return []; }
            var seen = {};
            var out = [];
            var pools = [
                state.hubData && state.hubData.allMovies,
                state.hubData && state.hubData.allSeries,
                state.hubData && state.hubData.collectionsItems,
                remoteItems
            ];
            pools.forEach(function (pool) {
                if (!Array.isArray(pool)) { return; }
                pool.forEach(function (it) {
                    if (!it || !it.Id || seen[it.Id]) { return; }
                    var nm = String(it.Name || '').toLowerCase();
                    if (nm.indexOf(qLower) !== -1) {
                        seen[it.Id] = true;
                        out.push(it);
                    }
                });
            });
            return out.slice(0, 10);
        };

        var renderList = function () {
            var q = String((inputEl && inputEl.value) || '').trim();
            var qLower = q.toLowerCase();
            var staticActs = buildStaticActions().filter(function (a) {
                if (!qLower) { return true; }
                return a.title.toLowerCase().indexOf(qLower) !== -1 || a.sub.toLowerCase().indexOf(qLower) !== -1;
            });
            var mediaHits = collectLocalMatchingItems(qLower).map(function (it) {
                return {
                    kind: 'media',
                    item: it,
                    title: it.Name || 'Untitled',
                    sub: [it.Type === 'Series' ? 'Series' : (it.Type === 'BoxSet' ? 'Collection' : 'Movie'), it.ProductionYear || ''].filter(Boolean).join(' · '),
                    run: function (playDirect) {
                        if (playDirect) {
                            navigateOrPlayItem(it);
                        } else {
                            openHeroDetailModal(it);
                        }
                    }
                };
            });
            currentEntries = mediaHits.concat(staticActs.slice(0, qLower ? 8 : 10));
            if (activeIdx >= currentEntries.length) {
                activeIdx = Math.max(0, currentEntries.length - 1);
            }
            if (!currentEntries.length) {
                listEl.innerHTML = '<div class="bfx-cmd-empty">No matching titles or actions found.</div>';
                return;
            }
            listEl.innerHTML = currentEntries.map(function (ent, idx) {
                var badgeHtml = ent.kind === 'media'
                    ? '<img class="bfx-cmd-thumb" src="' + escapeHtml(getItemPosterUrl(ent.item, 120)) + '" alt="" />'
                    : (ent.kind === 'profile'
                        ? '<span class="bfx-cmd-av" style="background:' + escapeHtml(ent.color) + ';">' + escapeHtml(ent.emoji) + '</span>'
                        : '<span class="bfx-cmd-act-ico">' + icon(ent.iconName || 'chevronRight') + '</span>');
                return ''
                    + '<button type="button" class="bfx-cmd-row' + (idx === activeIdx ? ' is-active' : '') + '" role="option" aria-selected="' + (idx === activeIdx ? 'true' : 'false') + '" data-cmd-idx="' + idx + '">'
                    + badgeHtml
                    + '  <span class="bfx-cmd-copy"><span class="bfx-cmd-title">' + escapeHtml(ent.title) + '</span><span class="bfx-cmd-sub">' + escapeHtml(ent.sub) + '</span></span>'
                    + '  <span class="bfx-cmd-tag">' + (ent.kind === 'media' ? 'Title' : (ent.kind === 'profile' ? 'Profile' : 'Action')) + '</span>'
                    + '</button>';
            }).join('');
            Array.prototype.forEach.call(listEl.querySelectorAll('[data-cmd-idx]'), function (rowBtn) {
                rowBtn.addEventListener('mouseenter', function () {
                    activeIdx = parseInt(rowBtn.getAttribute('data-cmd-idx'), 10) || 0;
                    Array.prototype.forEach.call(listEl.querySelectorAll('.bfx-cmd-row'), function (r, rIdx) {
                        r.classList.toggle('is-active', rIdx === activeIdx);
                    });
                });
                rowBtn.addEventListener('click', function (ev) {
                    var idx = parseInt(rowBtn.getAttribute('data-cmd-idx'), 10) || 0;
                    var chosen = currentEntries[idx];
                    closePalette();
                    if (chosen && chosen.run) { chosen.run(Boolean(ev.shiftKey)); }
                });
            });
        };

        var onPaletteKey = function (ev) {
            if (ev.key === 'Escape') {
                ev.preventDefault();
                ev.stopPropagation();
                closePalette();
            } else if (ev.key === 'ArrowDown') {
                ev.preventDefault();
                if (currentEntries.length) {
                    activeIdx = (activeIdx + 1) % currentEntries.length;
                    renderList();
                }
            } else if (ev.key === 'ArrowUp') {
                ev.preventDefault();
                if (currentEntries.length) {
                    activeIdx = (activeIdx - 1 + currentEntries.length) % currentEntries.length;
                    renderList();
                }
            } else if (ev.key === 'Enter') {
                ev.preventDefault();
                var chosen = currentEntries[activeIdx];
                if (chosen && chosen.run) {
                    var shiftPlay = Boolean(ev.shiftKey);
                    closePalette();
                    chosen.run(shiftPlay);
                }
            }
        };

        inputEl.addEventListener('input', function () {
            activeIdx = 0;
            renderList();
            if (searchTimer) { clearTimeout(searchTimer); }
            var q = String(inputEl.value || '').trim();
            var auth = getJellyfinAuthContext();
            if (q.length >= 2 && auth && auth.userId) {
                searchTimer = setTimeout(function () {
                    apiFetch('/Items?userId=' + encodeURIComponent(auth.userId) + '&Recursive=true&IncludeItemTypes=Movie,Series,BoxSet&Fields=OfficialRating,Genres&SearchTerm=' + encodeURIComponent(q) + '&Limit=8')
                        .then(function (res) {
                            remoteItems = filterItemsForKidsMode((res && Array.isArray(res.Items)) ? res.Items : []);
                            if (bd.parentNode) { renderList(); }
                        })
                        .catch(function () {});
                }, 180);
            } else {
                remoteItems = [];
            }
        });

        bd.addEventListener('click', function (ev) { if (ev.target === bd) { closePalette(); } });
        document.addEventListener('keydown', onPaletteKey, true);
        renderList();
        try { inputEl.focus(); } catch (eFoc) {}
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootstrap);
    } else {
        bootstrap();
    }
})();
