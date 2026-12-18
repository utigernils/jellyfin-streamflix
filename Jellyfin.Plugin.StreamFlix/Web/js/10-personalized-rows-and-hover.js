/* StreamFlix Client (10/14) — Per-Profile Rows, Hover Preview Cards & Accent Theme */
    /* ----------------------------------------------------------------------
       v7.2 — Rows picked for the active profile
       ---------------------------------------------------------------------- */
    var PERSONAL_ROWS_TTL_MS = 10 * 60 * 1000;

    // Scoped per Jellyfin user AND StreamFlix profile so a Kids profile sharing an adult account never sees adult rows
    function getPersonalRowsKey(userId) {
        return userId ? normalizeGuid(userId) + ':' + ((state.activeProfile && state.activeProfile.id) || 'default') : '';
    }

    function getPersonalRows() {
        var key = getPersonalRowsKey(getJellyfinAuthContext().userId);
        var entry = key ? state.personalRowsByUser[key] : null;
        return (entry && entry.data) || null;
    }

    function personalRowItems() {
        var pr = getPersonalRows();
        if (!pr) {
            return [];
        }
        var out = [].concat(pr.topPicks || [], pr.watchAgain || []);
        (pr.because || []).forEach(function (b) { out = out.concat(b.items || []); });
        return out;
    }

    function loadPersonalRows(force) {
        var auth = getJellyfinAuthContext();
        if (!auth.userId || !auth.token) {
            return;
        }
        var key = getPersonalRowsKey(auth.userId);
        var existing = state.personalRowsByUser[key];
        if (existing && (existing.loading || (!force && Date.now() - existing.fetchedAt < PERSONAL_ROWS_TTL_MS))) {
            return;
        }
        var entry = { loading: true, fetchedAt: Date.now(), data: existing ? existing.data : null };
        state.personalRowsByUser[key] = entry;

        var uid = encodeURIComponent(auth.userId);
        var fields = 'Overview,Genres,PrimaryImageAspectRatio,DateCreated';
        var pPlayed = fetchUserItems(uid, 'Recursive=true&IncludeItemTypes=Movie,Episode&Filters=IsPlayed&SortBy=DatePlayed&SortOrder=Descending&Limit=30&Fields=' + fields);
        var pAgain = fetchUserItems(uid, 'Recursive=true&IncludeItemTypes=Movie,Series&Filters=IsPlayed&SortBy=DatePlayed&SortOrder=Descending&Limit=18&Fields=' + fields);

        Promise.all([pPlayed, pAgain]).then(function (res) {
            var kFilter = typeof filterItemsForKidsMode === 'function' ? filterItemsForKidsMode : function (arr) { return arr || []; };
            var played = kFilter((res[0] && res[0].Items) || []);
            var again = kFilter((res[1] && res[1].Items) || []);
            var d = state.hubData || {};
            var resumePool = kFilter(Array.isArray(d.resumeItems) ? d.resumeItems : []);
            var favPool = kFilter(Array.isArray(d.favoriteItems) ? d.favoriteItems : []);
            var localCatalog = kFilter(dedupeMediaItems([].concat(d.allMovies || [], d.allSeries || [])));

            var seenSeedIds = {};
            var excludedRecIds = {};
            var seeds = [];
            var pushSeedFromItem = function (it) {
                if (!it) {
                    return;
                }
                var rawId = it.Type === 'Episode' ? (it.SeriesId || it.Id) : it.Id;
                var normSeed = normalizeGuid(rawId);
                var name = it.Type === 'Episode' ? (it.SeriesName || it.Name) : it.Name;
                if (!rawId || !normSeed || !name || seenSeedIds[normSeed]) {
                    return;
                }
                seenSeedIds[normSeed] = true;
                excludedRecIds[normSeed] = true;
                var genres = Array.isArray(it.Genres) ? it.Genres.slice() : [];
                if (!genres.length) {
                    for (var cIdx = 0; cIdx < localCatalog.length; cIdx++) {
                        if (normalizeGuid(localCatalog[cIdx].Id) === normSeed && Array.isArray(localCatalog[cIdx].Genres)) {
                            genres = localCatalog[cIdx].Genres.slice();
                            break;
                        }
                    }
                }
                seeds.push({ id: rawId, normId: normSeed, name: name, genres: genres, type: it.Type === 'Episode' ? 'Series' : (it.Type || '') });
            };

            // Dynamic seed order: 1) most recently engaged Continue Watching (>8% or >=4 min in) + recent Played titles, 2) My List fallback
            var activeResumes = resumePool.filter(function (it) {
                var pct = (it && it.UserData && Number(it.UserData.PlayedPercentage)) || 0;
                var posTicks = (it && it.UserData && Number(it.UserData.PlaybackPositionTicks)) || 0;
                return pct >= 8 || posTicks >= 2400000000;
            });
            var combinedRecent = [].concat(played.slice(0, 4), activeResumes.slice(0, 4)).sort(function (a, b) {
                var ta = (a && a.UserData && a.UserData.LastPlayedDate) ? Date.parse(a.UserData.LastPlayedDate) : 0;
                var tb = (b && b.UserData && b.UserData.LastPlayedDate) ? Date.parse(b.UserData.LastPlayedDate) : 0;
                return (tb || 0) - (ta || 0);
            });
            combinedRecent.forEach(pushSeedFromItem);
            played.forEach(pushSeedFromItem);
            activeResumes.forEach(pushSeedFromItem);
            if (seeds.length < 2) {
                favPool.forEach(pushSeedFromItem);
            }
            again.forEach(function (it) {
                if (it && it.Id) {
                    excludedRecIds[normalizeGuid(it.Id)] = true;
                }
            });
            seeds = seeds.slice(0, 3);

            var tally = {};
            var add = function (list, weight) {
                (list || []).forEach(function (it) {
                    (it.Genres || []).forEach(function (g) {
                        tally[g] = (tally[g] || 0) + weight;
                    });
                });
            };
            add(played, 1);
            add(activeResumes, 2);
            add(again, 2);
            add(favPool, 2);
            var topGenre = Object.keys(tally).sort(function (a, b) { return tally[b] - tally[a]; })[0] || '';

            var buildLocalSimilarFallback = function (seed) {
                if (!seed || !Array.isArray(seed.genres) || !seed.genres.length || !localCatalog.length) {
                    return [];
                }
                var gMap = {};
                seed.genres.forEach(function (g) { gMap[String(g || '').toLowerCase()] = true; });
                return localCatalog.filter(function (cand) {
                    if (!cand || !cand.Id) { return false; }
                    var cNorm = normalizeGuid(cand.Id);
                    if (cNorm === seed.normId || excludedRecIds[cNorm] || (cand.UserData && cand.UserData.Played)) {
                        return false;
                    }
                    return Array.isArray(cand.Genres) && cand.Genres.some(function (cg) { return gMap[String(cg || '').toLowerCase()]; });
                }).map(function (cand) {
                    var shared = 0;
                    (cand.Genres || []).forEach(function (cg) {
                        if (gMap[String(cg || '').toLowerCase()]) { shared++; }
                    });
                    var sameTypeBonus = (seed.type && cand.Type === seed.type) ? 0.6 : 0;
                    var score = shared * 3 + sameTypeBonus + (Math.min(10, Number(cand.CommunityRating) || 6.5) * 0.35);
                    return { item: cand, score: score };
                }).sort(function (a, b) {
                    return b.score - a.score;
                }).slice(0, 18).map(function (x) { return x.item; });
            };

            var pBecause = seeds.map(function (seed) {
                return apiFetch('/Items/' + encodeURIComponent(seed.id) + '/Similar?userId=' + uid + '&Limit=24&Fields=' + fields)
                    .then(function (r) {
                        var apiItems = kFilter((r && r.Items) || []).filter(function (x) {
                            var xn = x && x.Id ? normalizeGuid(x.Id) : '';
                            return xn && xn !== seed.normId && !excludedRecIds[xn] && !(x.UserData && x.UserData.Played);
                        });
                        if (apiItems.length < 6) {
                            apiItems = dedupeMediaItems(apiItems.concat(buildLocalSimilarFallback(seed)));
                        }
                        return { seed: seed, items: apiItems };
                    })
                    .catch(function () {
                        return { seed: seed, items: buildLocalSimilarFallback(seed) };
                    });
            });
            var pTop = topGenre
                ? fetchUserItems(uid, 'Recursive=true&IncludeItemTypes=Movie,Series&Genres=' + encodeURIComponent(topGenre) + '&Filters=IsUnplayed&SortBy=CommunityRating&SortOrder=Descending&Limit=24&Fields=' + fields)
                : Promise.resolve({ Items: [] });

            return Promise.all([Promise.all(pBecause), pTop]).then(function (r2) {
                var used = {};
                var because = r2[0].map(function (b) {
                    var items = b.items.filter(function (x) {
                        var xn = normalizeGuid(x.Id);
                        return xn && !used[xn];
                    }).slice(0, 18);
                    items.forEach(function (x) { used[normalizeGuid(x.Id)] = true; });
                    return { seed: b.seed, items: items };
                }).filter(function (b) { return b.items.length >= 3; }).slice(0, 2);
                var top = kFilter((r2[1] && r2[1].Items) || []).filter(function (x) { return x && x.Id; });
                entry.data = {
                    topGenre: topGenre,
                    topPicks: top.length >= 4 ? top.slice(0, 18) : [],
                    because: because,
                    watchAgain: again.length >= 3 ? again : []
                };
            });
        }).catch(function () {}).then(function () {
            entry.loading = false;
            entry.fetchedAt = Date.now();
            if (getPersonalRowsKey(getJellyfinAuthContext().userId) !== key) {
                return;
            }
            var pr = entry.data;
            var hasAny = pr && (pr.topPicks.length || pr.because.length || pr.watchAgain.length);
            if (hasAny && state.activeCategory === 'all' && !state.searchQuery && document.getElementById('streamflix-cinema-hub')) {
                renderCinemaHubContents();
            }
        });
    }

    /* ----------------------------------------------------------------------
       v7.2 — Hover previews (desktop pointers only)
       ---------------------------------------------------------------------- */
    var hoverPreview = { el: null, card: null, item: null, pending: null, showTimer: null, hideTimer: null, trailerTimer: null, ytWatchdog: null, ytIframe: null, videoEl: null, videoMuted: true, mx: -1, my: -1, lastClosedAt: 0, dismissedCard: null, suppressUntil: 0 };
    var PREVIEW_CARD_SEL = '.streamflix-poster-card, .streamflix-top10-card, .streamflix-wide-card';
    var PREVIEW_BLOCKER_SEL = '.streamflix-paddle, .streamflix-row-link';

    function canAutoplayHoverCardVideo() {
        if (!state.config || state.config.enableHoverVideoPreviews === false) {
            return false;
        }
        if (!state.activeProfile || state.activeProfile.autoplayPreviews === false) {
            return false;
        }
        if (isGateOpen() || isVideoPlayerActive()) {
            return false;
        }
        if (typeof isMobileDockViewportActive === 'function' && isMobileDockViewportActive()) {
            return false;
        }
        try {
            if (navigator.connection && (navigator.connection.saveData || /2g|3g/i.test(String(navigator.connection.effectiveType || '')))) {
                return false;
            }
        } catch (eConn) {}
        return true;
    }

    function stopHoverPreviewVideo() {
        if (hoverPreview.trailerTimer) {
            clearTimeout(hoverPreview.trailerTimer);
            hoverPreview.trailerTimer = null;
        }
        if (hoverPreview.ytWatchdog) {
            clearTimeout(hoverPreview.ytWatchdog);
            hoverPreview.ytWatchdog = null;
        }
        hoverPreview.ytIframe = null;
        hoverPreview.videoEl = null;
        var el = hoverPreview.el;
        if (!el) {
            return;
        }
        el.classList.remove('is-pv-video-playing');
        var muteBtn = el.querySelector('.bfx-pv-mute-btn');
        if (muteBtn) {
            muteBtn.classList.add('is-hidden');
        }
        Array.prototype.forEach.call(el.querySelectorAll('.bfx-pv-yt-wrap'), function (w) {
            var ifr = w.querySelector('iframe');
            if (ifr) {
                try { ifr.src = 'about:blank'; } catch (eIfr) {}
            }
            if (w.parentNode) {
                w.parentNode.removeChild(w);
            }
        });
        Array.prototype.forEach.call(el.querySelectorAll('video.bfx-pv-video'), function (v) {
            try {
                v.pause();
                v.removeAttribute('src');
                v.load();
            } catch (eVid) {}
            if (v.parentNode) {
                v.parentNode.removeChild(v);
            }
        });
    }

    function syncHoverPreviewMuteUi() {
        var el = hoverPreview.el;
        var btn = el && el.querySelector('.bfx-pv-mute-btn');
        if (!btn) {
            return;
        }
        var allowAudio = !(state.config && state.config.allowHeroTrailerAudio === false);
        if (!allowAudio || !el.classList.contains('is-pv-video-playing')) {
            btn.classList.add('is-hidden');
            return;
        }
        var muted = hoverPreview.videoMuted !== false;
        btn.classList.remove('is-hidden');
        btn.innerHTML = icon(muted ? 'volumeOff' : 'volume');
        btn.title = muted ? 'Unmute preview' : 'Mute preview';
        btn.setAttribute('aria-label', btn.title);
    }

    function toggleHoverPreviewMute() {
        var allowAudio = !(state.config && state.config.allowHeroTrailerAudio === false);
        if (!allowAudio) {
            hoverPreview.videoMuted = true;
            syncHoverPreviewMuteUi();
            return;
        }
        hoverPreview.videoMuted = !(hoverPreview.videoMuted !== false);
        var muted = hoverPreview.videoMuted;
        if (hoverPreview.videoEl) {
            try {
                hoverPreview.videoEl.muted = muted;
                hoverPreview.videoEl.volume = muted ? 0 : 0.85;
            } catch (eVm) {}
        }
        if (hoverPreview.ytIframe && typeof sendCommandToYouTubeRelay === 'function') {
            if (muted) {
                sendCommandToYouTubeRelay(hoverPreview.ytIframe, 'mute', []);
            } else {
                sendCommandToYouTubeRelay(hoverPreview.ytIframe, 'setVolume', [85]);
                sendCommandToYouTubeRelay(hoverPreview.ytIframe, 'unMute', []);
            }
        }
        syncHoverPreviewMuteUi();
    }

    function scheduleHoverPreviewTrailer(item) {
        stopHoverPreviewVideo();
        if (!item || !item.Id || !canAutoplayHoverCardVideo()) {
            return;
        }
        if (item.Type === 'BoxSet' || item.Type === 'TvChannel' || item.Type === 'Program' || typeof resolveItemTrailerDescriptor !== 'function') {
            return;
        }
        var targetId = item.Id;
        var descPromise = resolveItemTrailerDescriptor(item);
        hoverPreview.trailerTimer = setTimeout(function () {
            hoverPreview.trailerTimer = null;
            if (!canAutoplayHoverCardVideo() || !hoverPreview.el || !hoverPreview.el.classList.contains('is-open')
                || !hoverPreview.item || hoverPreview.item.Id !== targetId) {
                return;
            }
            var auth = getJellyfinAuthContext();
            if (!auth || !auth.token) {
                return;
            }
            descPromise.then(function (desc) {
                if (!desc || !canAutoplayHoverCardVideo() || !hoverPreview.el || !hoverPreview.el.classList.contains('is-open')
                    || !hoverPreview.item || hoverPreview.item.Id !== targetId) {
                    return;
                }
                var mediaBox = hoverPreview.el.querySelector('.bfx-pv-media');
                if (!mediaBox) {
                    return;
                }
                hoverPreview.videoMuted = true;
                if (desc.kind === 'local' && desc.localTrailerId) {
                    var vid = document.createElement('video');
                    vid.className = 'bfx-pv-video';
                    vid.muted = true;
                    vid.volume = 0;
                    vid.playsInline = true;
                    vid.setAttribute('playsinline', '');
                    vid.preload = 'metadata';
                    vid.src = apiBase() + '/Videos/' + encodeURIComponent(desc.localTrailerId) + '/stream?static=true&api_key=' + encodeURIComponent(auth.token);
                    vid.addEventListener('playing', function () {
                        if (!hoverPreview.item || hoverPreview.item.Id !== targetId) {
                            stopHoverPreviewVideo();
                            return;
                        }
                        if (typeof stopHeroVideoPreview === 'function') {
                            stopHeroVideoPreview(false);
                        }
                        vid.classList.add('is-playing');
                        hoverPreview.el.classList.add('is-pv-video-playing');
                        syncHoverPreviewMuteUi();
                    });
                    vid.addEventListener('ended', stopHoverPreviewVideo);
                    vid.addEventListener('error', stopHoverPreviewVideo);
                    hoverPreview.videoEl = vid;
                    mediaBox.insertBefore(vid, mediaBox.querySelector('.bfx-pv-scrim'));
                    var p = vid.play();
                    if (p && typeof p.catch === 'function') {
                        p.catch(stopHoverPreviewVideo);
                    }
                } else if (desc.kind === 'youtube' && desc.youtubeId && typeof buildYouTubeRelaySrc === 'function') {
                    var wrap = document.createElement('div');
                    wrap.className = 'bfx-pv-yt-wrap';
                    var ifr = document.createElement('iframe');
                    ifr.className = 'bfx-pv-yt-iframe';
                    ifr.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                    ifr.setAttribute('allow', 'accelerometer; autoplay; encrypted-media');
                    ifr.setAttribute('tabindex', '-1');
                    ifr.setAttribute('aria-hidden', 'true');
                    ifr.src = buildYouTubeRelaySrc(desc.youtubeId, { autoplay: true, mute: true, controls: false, startSeconds: 10, hero: false });
                    hoverPreview.ytIframe = ifr;
                    wrap.appendChild(ifr);
                    mediaBox.insertBefore(wrap, mediaBox.querySelector('.bfx-pv-scrim'));
                    if (!hoverPreview.ytMsgBound) {
                        hoverPreview.ytMsgBound = true;
                        window.addEventListener('message', function (ev) {
                            var d = ev && ev.data;
                            if (!d || d.source !== 'streamflix-yt' || !hoverPreview.ytIframe || ev.source !== hoverPreview.ytIframe.contentWindow) {
                                return;
                            }
                            if (d.event === 'state' && d.state === 1 && hoverPreview.el && hoverPreview.el.classList.contains('is-open')) {
                                if (hoverPreview.ytWatchdog) {
                                    clearTimeout(hoverPreview.ytWatchdog);
                                    hoverPreview.ytWatchdog = null;
                                }
                                if (typeof stopHeroVideoPreview === 'function') {
                                    stopHeroVideoPreview(false);
                                }
                                var yw = hoverPreview.ytIframe.parentNode;
                                if (yw && yw.classList) { yw.classList.add('is-playing'); }
                                hoverPreview.el.classList.add('is-pv-video-playing');
                                syncHoverPreviewMuteUi();
                            } else if ((d.event === 'state' && d.state === 0) || d.event === 'error') {
                                stopHoverPreviewVideo();
                            }
                        });
                    }
                    hoverPreview.ytWatchdog = setTimeout(function () {
                        hoverPreview.ytWatchdog = null;
                        if (hoverPreview.ytIframe === ifr && hoverPreview.el && !hoverPreview.el.classList.contains('is-pv-video-playing')) {
                            stopHoverPreviewVideo();
                        }
                    }, 6000);
                }
            });
        }, 1150);
    }

    function suppressHoverPreview(durationMs) {
        hoverPreview.suppressUntil = Math.max(hoverPreview.suppressUntil || 0, Date.now() + (durationMs || 450));
        hidePreviewNow();
    }

    // Closes only the currently open preview popup without cancelling a pending showTimer for the next movie card
    function clearPreviewSourceCardClass() {
        if (hoverPreview.card && hoverPreview.card.classList) {
            hoverPreview.card.classList.remove('is-pv-source');
        }
        try {
            Array.prototype.forEach.call(document.querySelectorAll('.is-pv-source'), function (node) {
                node.classList.remove('is-pv-source');
            });
        } catch (e) {}
    }

    function closeOpenPreviewVisuals() {
        clearTimeout(hoverPreview.hideTimer);
        hoverPreview.hideTimer = null;
        stopHoverPreviewVideo();
        var el = hoverPreview.el;
        var wasOpen = Boolean(el && el.classList.contains('is-open'));
        clearPreviewSourceCardClass();
        hoverPreview.card = null;
        hoverPreview.item = null;
        if (wasOpen) {
            hoverPreview.lastClosedAt = Date.now();
            el.classList.remove('is-open');
            el.setAttribute('aria-hidden', 'true');
        }
    }

    function hidePreviewNow() {
        clearTimeout(hoverPreview.showTimer);
        hoverPreview.showTimer = null;
        hoverPreview.pending = null;
        closeOpenPreviewVisuals();
    }

    function scheduleHidePreview() {
        clearTimeout(hoverPreview.showTimer);
        hoverPreview.showTimer = null;
        hoverPreview.pending = null;
        clearTimeout(hoverPreview.hideTimer);
        hoverPreview.hideTimer = setTimeout(closeOpenPreviewVisuals, 120);
    }

    function isPointerOverCardAt(card, x, y) {
        if (!card || !card.isConnected) {
            return false;
        }
        if (document.elementsFromPoint) {
            var stack = document.elementsFromPoint(x, y);
            for (var i = 0; i < stack.length; i++) {
                var node = stack[i];
                if (node && node.closest && node.closest(PREVIEW_BLOCKER_SEL)) {
                    return false;
                }
                if (card === node || card.contains(node)) {
                    return true;
                }
            }
            return false;
        }
        var r = card.getBoundingClientRect();
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }

    function findUnderlyingOtherCard(x, y) {
        if (!document.elementsFromPoint || x < 0 || y < 0) {
            return null;
        }
        var curCard = hoverPreview.card;
        if (curCard && curCard.isConnected) {
            var cr = curCard.getBoundingClientRect();
            if (x >= cr.left - 4 && x <= cr.right + 4 && y >= cr.top - 4 && y <= cr.bottom + 4) {
                return null;
            }
        }
        var stack = document.elementsFromPoint(x, y);
        for (var i = 0; i < stack.length; i++) {
            var node = stack[i];
            if (hoverPreview.el && (node === hoverPreview.el || hoverPreview.el.contains(node))) {
                continue;
            }
            if (node && node.closest && node.closest(PREVIEW_BLOCKER_SEL)) {
                return null;
            }
            var cand = node && node.closest ? node.closest(PREVIEW_CARD_SEL) : null;
            if (cand && cand !== curCard && (!hoverPreview.item || cand.getAttribute('data-item-id') !== hoverPreview.item.Id)) {
                return cand;
            }
        }
        return null;
    }

    // Rows can re-render while the mouse rests on a card; find the fresh copy of the card under the pointer
    function findLiveHoverCard(card, item) {
        if (hoverPreview.mx < 0 || !document.elementFromPoint) {
            return card && card.isConnected ? card : null;
        }
        if (card && card.isConnected) {
            // The page may have scrolled since the countdown began - only open if the pointer is still over it
            return isPointerOverCardAt(card, hoverPreview.mx, hoverPreview.my) ? card : null;
        }
        if (document.elementsFromPoint) {
            var stack = document.elementsFromPoint(hoverPreview.mx, hoverPreview.my);
            for (var i = 0; i < stack.length; i++) {
                var c = stack[i] && stack[i].closest ? stack[i].closest(PREVIEW_CARD_SEL) : null;
                if (c && item && c.getAttribute('data-item-id') === item.Id) {
                    return c;
                }
            }
        }
        var under = document.elementFromPoint(hoverPreview.mx, hoverPreview.my);
        var live = under && under.closest ? under.closest(PREVIEW_CARD_SEL) : null;
        return live && item && live.getAttribute('data-item-id') === item.Id ? live : null;
    }

    function preloadPreviewImage(item) {
        try {
            var img = new Image();
            img.decoding = 'async';
            img.src = getItemBackdropUrl(item, 780);
        } catch (e) {}
    }

    function buildPreviewHtml(item, placeholder) {
        var title = item.SeriesName || item.Name || '';
        var logo = getItemLogoUrl(item, 420);
        var rating = item.CommunityRating ? Number(item.CommunityRating).toFixed(1) : '';
        var year = item.ProductionYear ? String(item.ProductionYear) : '';
        var runtime = item.Type === 'Series' ? 'Series' : (item.Type === 'BoxSet' ? 'Collection' : (isPhotoMediaItem(item) ? 'Photos' : formatRuntimeTicks(item.RunTimeTicks).trim()));
        var isFav = item.UserData && item.UserData.IsFavorite;
        var isPlayed = item.UserData && item.UserData.Played;
        var pct = item.UserData && item.UserData.PlayedPercentage ? Math.min(100, Math.max(2, Math.round(item.UserData.PlayedPercentage))) : 0;
        var genres = Array.isArray(item.Genres) ? item.Genres.slice(0, 3) : [];
        var sub = item.Type === 'Episode' ? ('S' + (item.ParentIndexNumber || 1) + ':E' + (item.IndexNumber || 1) + ' · ' + item.Name) : '';
        var left = pct ? formatTimeLeft(item) : '';
        var safePlaceholder = placeholder ? safeCssUrl(placeholder) : '';
        return ''
            + '<div class="bfx-pv-media" data-pv="info">'
            + (safePlaceholder ? '<div class="bfx-pv-ph" style="background-image:url(&quot;' + escapeHtml(safePlaceholder) + '&quot;)"></div>' : '')
            + '  <img class="bfx-pv-img" src="' + escapeHtml(getItemBackdropUrl(item, 780)) + '" alt="" data-bfx-img="pv" />'
            + '  <div class="bfx-pv-scrim"></div>'
            + '  <button type="button" class="bfx-pv-mute-btn is-hidden" data-pv="pv-mute" title="Unmute preview" aria-label="Unmute preview">' + icon('volumeOff') + '</button>'
            + (logo
                ? '<img class="bfx-pv-logo" src="' + escapeHtml(logo) + '" alt="' + escapeHtml(title) + '" data-bfx-logo-fallback="pv" />'
                : '<div class="bfx-pv-title">' + escapeHtml(title) + '</div>')
            + (pct ? '<div class="bfx-pv-bar"><span style="width:' + pct + '%;"></span></div>' : '')
            + '</div>'
            + '<div class="bfx-pv-body" data-pv="info">'
            + '  <div class="bfx-pv-actions">'
            + '    <button type="button" class="bfx-pv-play" data-pv="' + (item.Type === 'BoxSet' ? 'info' : 'play') + '" aria-label="' + (item.Type === 'BoxSet' ? 'Explore' : (pct ? sfT('resume') : sfT('play'))) + '">' + icon('play') + '<span>' + escapeHtml(item.Type === 'BoxSet' ? 'Explore' : (pct ? sfT('resume') : sfT('play'))) + '</span></button>'
            + '    <button type="button" class="bfx-pv-btn' + (isFav ? ' active' : '') + '" data-pv="fav" title="' + (isFav ? 'Remove from My List' : 'Add to My List') + '" aria-label="My List">' + icon(isFav ? 'check' : 'plus') + '</button>'
            + (item.Type !== 'BoxSet' ? '    <button type="button" class="bfx-pv-btn' + (isPlayed ? ' active' : '') + '" data-pv="played" title="' + (isPlayed ? 'Mark unwatched' : 'Mark watched') + '" aria-label="Watched">' + icon('eye') + '</button>' : '')
            + (pct > 0 ? '    <button type="button" class="bfx-pv-btn bfx-pv-remove" data-pv="remove-resume" title="Remove from Continue Watching" aria-label="Remove from Continue Watching">' + icon('close') + '</button>' : '')
            + '    <button type="button" class="bfx-pv-btn bfx-pv-more" data-pv="info" title="More info" aria-label="More info">' + icon('chevronDown') + '</button>'
            + '  </div>'
            + '  <div class="bfx-pv-meta">'
            + (rating ? '<span class="bfx-pv-rating">' + icon('star') + escapeHtml(rating) + '</span>' : '')
            + (year ? '<span>' + escapeHtml(year) + '</span>' : '')
            + (item.OfficialRating ? '<span class="streamflix-maturity-pill">' + escapeHtml(item.OfficialRating) + '</span>' : '')
            + (left ? '<span class="bfx-pv-left">' + escapeHtml(left) + '</span>' : (runtime ? '<span>' + escapeHtml(runtime) + '</span>' : ''))
            + '  </div>'
            + (sub ? '<div class="bfx-pv-sub">' + escapeHtml(sub) + '</div>' : '')
            + (genres.length ? '<div class="bfx-pv-genres">' + genres.map(escapeHtml).join('<i></i>') + '</div>' : '')
            + '</div>';
    }

    function ensurePreviewEl() {
        if (hoverPreview.el && hoverPreview.el.parentNode) {
            return hoverPreview.el;
        }
        var el = document.createElement('div');
        el.id = 'bfx-hover-preview';
        el.setAttribute('aria-hidden', 'true');
        el.addEventListener('mouseenter', function () {
            clearTimeout(hoverPreview.hideTimer);
            hoverPreview.hideTimer = null;
        });
        el.addEventListener('mouseleave', function (ev) {
            var to = ev && ev.relatedTarget;
            var nextCard = to && to.closest ? to.closest(PREVIEW_CARD_SEL) : null;
            if (nextCard) {
                if (nextCard === hoverPreview.card
                    || (hoverPreview.item && nextCard.getAttribute('data-item-id') === hoverPreview.item.Id)) {
                    clearTimeout(hoverPreview.hideTimer);
                    hoverPreview.hideTimer = null;
                    return;
                }
                // Sliding directly off the open hover menu onto another movie card:
                // close the current popup immediately so it gets out of the way and queue the new card.
                closeOpenPreviewVisuals();
                queuePreviewForCard(nextCard);
                return;
            }
            scheduleHidePreview();
        });
        el.addEventListener('click', function (ev) {
            var target = ev.target && ev.target.closest ? ev.target.closest('[data-pv]') : null;
            var item = hoverPreview.item;
            if (!target || !item) {
                return;
            }
            var act = target.getAttribute('data-pv');
            if (act === 'pv-mute') {
                ev.preventDefault();
                ev.stopPropagation();
                toggleHoverPreviewMute();
                return;
            }
            if (act === 'play') {
                hidePreviewNow();
                navigateOrPlayItem(item);
            } else if (act === 'fav') {
                toggleFavoriteItem(item, target);
            } else if (act === 'played') {
                togglePlayedItem(item, target);
            } else if (act === 'remove-resume') {
                removeFromContinueWatching(item);
            } else {
                hidePreviewNow();
                openHeroDetailModal(item);
            }
        });
        document.body.appendChild(el);
        hoverPreview.el = el;
        return el;
    }

    function isCardMostlyClippedInCarousel(card, artRect) {
        if (!card || !card.closest || !card.closest('.streamflix-carousel-track')) {
            return false;
        }
        var vw = window.innerWidth || document.documentElement.clientWidth || 1280;
        var visLeft = Math.max(0, artRect.left);
        var visRight = Math.min(vw, artRect.right);
        var visWidth = Math.max(0, visRight - visLeft);
        if (artRect.width > 0 && visWidth < artRect.width * 0.62) {
            return true;
        }
        var wrap = card.closest('.streamflix-carousel-wrap');
        if (wrap) {
            if (!wrap.classList.contains('at-start') && artRect.right <= 76) {
                return true;
            }
            if (!wrap.classList.contains('at-end') && artRect.left >= vw - 76) {
                return true;
            }
        }
        return false;
    }

    function showPreviewFor(card, item) {
        if (!card || !item || !card.isConnected || state.accountDropdownOpen || isGateOpen() || isVideoPlayerActive()
            || (hoverPreview.suppressUntil && Date.now() < hoverPreview.suppressUntil)
            || document.querySelector('.streamflix-modal-backdrop')) {
            return;
        }
        var artEl = card.querySelector('.streamflix-poster-img-wrap, .streamflix-wide-img-wrap, .streamflix-top10-poster') || card;
        var rect = artEl.getBoundingClientRect();
        if (rect.width < 40 || rect.bottom < 0 || rect.top > window.innerHeight || isCardMostlyClippedInCarousel(card, rect)) {
            return;
        }
        var el = ensurePreviewEl();
        var isWide = card.classList.contains('streamflix-wide-card');
        var cardImg = card.querySelector('img');
        var placeholder = cardImg && cardImg.classList.contains('is-loaded') ? (cardImg.currentSrc || cardImg.src || '') : '';
        var W = Math.round(Math.min(isWide ? 420 : 356, Math.max(isWide ? 332 : 296, rect.width * (isWide ? 1.28 : 1.46))));
        W = Math.min(W, window.innerWidth - 24);
        clearTimeout(hoverPreview.hideTimer);
        hoverPreview.hideTimer = null;
        clearPreviewSourceCardClass();
        hoverPreview.card = card;
        hoverPreview.item = item;
        hoverPreview.dismissedCard = null;
        hoverPreview.anchorTop = rect.top;
        hoverPreview.anchorLeft = rect.left;
        el.style.transition = 'none';
        el.classList.remove('is-open');
        el.style.width = W + 'px';
        el.innerHTML = buildPreviewHtml(item, placeholder);
        hydrateCompleteImages(el);
        var H = el.offsetHeight || Math.round(W * 0.9);
        var cx = rect.left + rect.width / 2;
        var left = Math.max(12, Math.min(window.innerWidth - W - 12, cx - W / 2));
        var top = rect.top + rect.height / 2 - H * 0.48;
        var hdr = document.querySelector('.skinHeader:not(.osdHeader)');
        var minTop = Math.max(12, hdr ? Math.min(96, Math.round(hdr.getBoundingClientRect().bottom) + 8) : 72);
        top = Math.max(minTop, Math.min(window.innerHeight - H - 12, top));
        el.style.left = Math.round(left) + 'px';
        el.style.top = Math.round(top) + 'px';
        var originX = Math.max(0, Math.min(W, cx - left));
        var originY = Math.max(0, Math.min(H, rect.top + rect.height / 2 - top));
        el.style.transformOrigin = Math.round(originX) + 'px ' + Math.round(originY) + 'px';
        el.style.setProperty('--bfx-pv-from', (rect.width / W).toFixed(3));
        void el.offsetWidth;
        el.style.transition = '';
        card.classList.add('is-pv-source');
        el.classList.add('is-open');
        el.setAttribute('aria-hidden', 'false');
        scheduleHoverPreviewTrailer(item);
    }

    function queuePreviewForCard(card) {
        if (!card || !card.isConnected) {
            return;
        }
        var open = Boolean(hoverPreview.el && hoverPreview.el.classList.contains('is-open'));
        if (card === hoverPreview.card
            || (open && hoverPreview.item && card.getAttribute('data-item-id') === hoverPreview.item.Id)) {
            // Same title (or the same card re-rendered underneath) - keep the preview, don't re-open it
            hoverPreview.card = card;
            clearTimeout(hoverPreview.hideTimer);
            hoverPreview.hideTimer = null;
            return;
        }
        if (card === hoverPreview.pending) {
            // Moving between the card's own children shouldn't restart the countdown
            clearTimeout(hoverPreview.hideTimer);
            hoverPreview.hideTimer = null;
            return;
        }
        var item = card.__bfxItem || findCachedItemById(card.getAttribute('data-item-id'));
        if (!item || !item.Id) {
            return;
        }
        var warmHandoff = open || (Date.now() - (hoverPreview.lastClosedAt || 0) < 450);
        if (open) {
            // Close the previous card's popup immediately so it never blocks adjacent cards
            closeOpenPreviewVisuals();
        } else {
            clearTimeout(hoverPreview.hideTimer);
            hoverPreview.hideTimer = null;
        }
        clearTimeout(hoverPreview.showTimer);
        hoverPreview.pending = card;
        preloadPreviewImage(item);
        hoverPreview.showTimer = setTimeout(function () {
            hoverPreview.showTimer = null;
            hoverPreview.pending = null;
            var live = findLiveHoverCard(card, item);
            if (live) {
                showPreviewFor(live, item);
            }
        }, warmHandoff ? 140 : 460);
    }

    function installHoverPreview() {
        if (hoverPreview.installed) {
            return;
        }
        hoverPreview.installed = true;
        // Support mouse/trackpad hover on touchscreen & 2-in-1 hybrid laptops (where primary pointer may report coarse)
        var anyHoverMq = window.matchMedia ? window.matchMedia('(any-hover: hover)') : null;
        var hoverMq = window.matchMedia ? window.matchMedia('(hover: hover)') : null;
        var supportsHover = Boolean((anyHoverMq && anyHoverMq.matches) || (hoverMq && hoverMq.matches));
        if (!supportsHover) {
            return;
        }
        var lastPointerWasTouch = false;
        document.addEventListener('pointerdown', function (ev) {
            if (ev && ev.pointerType === 'touch') {
                lastPointerWasTouch = true;
                hidePreviewNow();
            } else if (ev && ev.pointerType && ev.pointerType !== 'touch') {
                lastPointerWasTouch = false;
            }
        }, true);
        document.addEventListener('pointermove', function (ev) {
            if (ev && ev.pointerType === 'mouse') {
                lastPointerWasTouch = false;
            }
        }, true);
        document.body.classList.add('bfx-hover-previews');
        document.addEventListener('mouseover', function (ev) {
            if (lastPointerWasTouch || (document.body && document.body.classList.contains('bfx-phone-mode'))) {
                return;
            }
            if (hoverPreview.suppressUntil && Date.now() < hoverPreview.suppressUntil) {
                return;
            }
            if (ev.target && ev.target.closest && ev.target.closest(PREVIEW_BLOCKER_SEL)) {
                hidePreviewNow();
                return;
            }
            var card = ev.target && ev.target.closest ? ev.target.closest(PREVIEW_CARD_SEL) : null;
            if (!card) {
                return;
            }
            if (card === hoverPreview.dismissedCard) {
                return;
            }
            var artEl = card.querySelector('.streamflix-poster-img-wrap, .streamflix-wide-img-wrap, .streamflix-top10-poster') || card;
            if (isCardMostlyClippedInCarousel(card, artEl.getBoundingClientRect())) {
                return;
            }
            queuePreviewForCard(card);
        }, true);
        document.addEventListener('mousemove', function (ev) {
            var moved = hoverPreview.mx >= 0 && (Math.abs(ev.clientX - hoverPreview.mx) + Math.abs(ev.clientY - hoverPreview.my) >= 2);
            hoverPreview.mx = ev.clientX;
            hoverPreview.my = ev.clientY;
            if (hoverPreview.suppressUntil && Date.now() < hoverPreview.suppressUntil) {
                return;
            }
            if (ev.target && ev.target.closest && ev.target.closest(PREVIEW_BLOCKER_SEL)) {
                hidePreviewNow();
                return;
            }
            var isOpen = Boolean(hoverPreview.el && hoverPreview.el.classList.contains('is-open'));
            if (isOpen && hoverPreview.el && ev.target && ev.target.nodeType && hoverPreview.el.contains(ev.target)) {
                // Inside the action/body area of the open preview, keep the current preview rock-solid so every button is easy to click
                if (ev.target.closest && ev.target.closest('.bfx-pv-body')) {
                    if (hoverPreview.showTimer) {
                        clearTimeout(hoverPreview.showTimer);
                        hoverPreview.showTimer = null;
                        hoverPreview.pending = null;
                    }
                    return;
                }
                // In the overhanging top artwork edge, peek through to see if the user moved onto an adjacent movie card underneath
                var peekCard = findUnderlyingOtherCard(ev.clientX, ev.clientY);
                if (peekCard && peekCard !== hoverPreview.dismissedCard) {
                    if (hoverPreview.pending !== peekCard) {
                        var peekItem = peekCard.__bfxItem || findCachedItemById(peekCard.getAttribute('data-item-id'));
                        if (peekItem && peekItem.Id) {
                            clearTimeout(hoverPreview.showTimer);
                            hoverPreview.pending = peekCard;
                            preloadPreviewImage(peekItem);
                            hoverPreview.showTimer = setTimeout(function () {
                                hoverPreview.showTimer = null;
                                hoverPreview.pending = null;
                                var stillUnder = findUnderlyingOtherCard(hoverPreview.mx, hoverPreview.my);
                                if (stillUnder === peekCard) {
                                    showPreviewFor(peekCard, peekItem);
                                }
                            }, 160);
                        }
                    }
                } else if (hoverPreview.showTimer) {
                    clearTimeout(hoverPreview.showTimer);
                    hoverPreview.showTimer = null;
                    hoverPreview.pending = null;
                }
                return;
            }
            if (moved && !hoverPreview.showTimer && !isOpen) {
                var underCard = ev.target && ev.target.closest ? ev.target.closest(PREVIEW_CARD_SEL) : null;
                if (underCard && underCard !== hoverPreview.dismissedCard) {
                    queuePreviewForCard(underCard);
                }
            }
        }, { passive: true, capture: true });
        document.documentElement.addEventListener('mouseleave', scheduleHidePreview);
        window.addEventListener('blur', function () {
            hidePreviewNow();
        });
        document.addEventListener('mouseout', function (ev) {
            var card = ev.target && ev.target.closest ? ev.target.closest(PREVIEW_CARD_SEL) : null;
            if (!card) {
                return;
            }
            var to = ev.relatedTarget;
            if (to && card.contains(to)) {
                return;
            }
            if (card === hoverPreview.dismissedCard) {
                hoverPreview.dismissedCard = null;
            }
            if (to && hoverPreview.el && hoverPreview.el.contains(to)) {
                return;
            }
            if (to && to.closest && to.closest(PREVIEW_CARD_SEL)) {
                // Straight onto the next card: its own mouseover / queuePreviewForCard handles the handoff
                return;
            }
            scheduleHidePreview();
        }, true);
        var hideIfOpen = function (ev) {
            if (ev && ev.target && ev.target.nodeType && hoverPreview.el && hoverPreview.el.contains && hoverPreview.el.contains(ev.target)) {
                return;
            }
            if (hoverPreview.showTimer || (hoverPreview.el && hoverPreview.el.classList.contains('is-open'))) {
                hidePreviewNow();
            }
        };
        window.addEventListener('scroll', function (ev) {
            // Close only when the hovered card really moved. Image loads and scroll anchoring fire scroll events
            // without moving anything under the pointer; a pending open re-checks the pointer when it fires.
            var c = hoverPreview.card;
            if (!c || !hoverPreview.el || !hoverPreview.el.classList.contains('is-open')) {
                return;
            }
            var t = ev && ev.target;
            if (t && t.nodeType === 1 && !t.contains(c)) {
                return;
            }
            var r = c.getBoundingClientRect();
            if (Math.abs(r.top - hoverPreview.anchorTop) < 6 && Math.abs(r.left - hoverPreview.anchorLeft) < 6) {
                return;
            }
            hideIfOpen(ev);
        }, true);
        window.addEventListener('resize', hideIfOpen);
        window.addEventListener('hashchange', hideIfOpen);
        document.addEventListener('mousedown', function (ev) {
            if (ev && ev.target && ev.target.nodeType && hoverPreview.el && hoverPreview.el.contains && hoverPreview.el.contains(ev.target)) {
                clearTimeout(hoverPreview.showTimer);
                hoverPreview.showTimer = null;
                hoverPreview.pending = null;
                return;
            }
            if (hoverPreview.card || hoverPreview.pending) {
                hoverPreview.dismissedCard = hoverPreview.card || hoverPreview.pending;
            }
            hideIfOpen(ev);
        }, true);
        document.addEventListener('keydown', function (ev) {
            if (ev.key === 'Escape') {
                if (hoverPreview.card || hoverPreview.pending) {
                    hoverPreview.dismissedCard = hoverPreview.card || hoverPreview.pending;
                }
                hideIfOpen();
            }
        });
    }

    /* ----------------------------------------------------------------------
       v7.2 — Per-profile accent colour
       ---------------------------------------------------------------------- */
    function hexToRgb(hex) {
        var m = String(hex || '').trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
        if (!m) {
            return null;
        }
        var h = m[1];
        if (h.length === 3) {
            h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
        }
        var n = parseInt(h, 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    function relativeLuminance(rgb) {
        var a = rgb.map(function (v) {
            v /= 255;
            return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
    }

    function applyBrandAccentTheme() {
        var accentHex = sanitizeHexColor((state.config && state.config.customAccentColor) || '#E50914', '#E50914');
        var root = document.documentElement;
        var rgb = hexToRgb(accentHex) || [229, 9, 20];
        var accentInk = relativeLuminance(rgb) > 0.45 ? '#0a0a0a' : '#ffffff';
        if (state.brandAccentSig === accentHex && (!root.style || typeof root.style.getPropertyValue !== 'function' || root.style.getPropertyValue('--bfx-accent') === accentHex)) {
            return;
        }
        state.brandAccentSig = accentHex;
        var brighten = rgb.map(function (v) { return Math.min(255, Math.round(v + (255 - v) * 0.12)); });
        var hoverHex = '#' + brighten.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('');
        var softRgba = 'rgba(' + rgb.join(', ') + ', 0.22)';
        var toHex = function (arr) { return '#' + arr.map(function (v) { return ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2); }).join(''); };
        var lightHex = toHex(rgb.map(function (v) { return v + (255 - v) * 0.25; }));
        var darkHex = toHex(rgb.map(function (v) { return v * 0.82; }));
        var deepHex = toHex(rgb.map(function (v) { return v * 0.66; }));
        root.style.setProperty('--streamflix-red', accentHex);
        root.style.setProperty('--streamflix-red-hover', hoverHex);
        root.style.setProperty('--streamflix-red-soft', softRgba);
        root.style.setProperty('--bfx-accent', accentHex);
        root.style.setProperty('--bfx-accent-rgb', rgb.join(', '));
        root.style.setProperty('--bfx-accent-ink', accentInk);
        root.style.setProperty('--bfx-accent-light', lightHex);
        root.style.setProperty('--bfx-accent-dark', darkHex);
        root.style.setProperty('--bfx-accent-deep', deepHex);
        root.style.setProperty('--accent', accentHex);
        root.style.setProperty('--deftraback', softRgba);
        root.style.setProperty('--theme-primary-color', accentHex);
        root.style.setProperty('--theme-accent-text-color', accentHex);
    }

    function applyProfileAccent(profile) {
        applyBrandAccentTheme();
        var color = (profile && profile.color) || '';
        if (state.accentSig === color) {
            return;
        }
        state.accentSig = color;
        var root = document.documentElement;
        var rgb = hexToRgb(color);
        if (!rgb) {
            root.style.removeProperty('--bfx-profile-avatar-color');
            root.style.removeProperty('--bfx-profile-avatar-rgb');
            return;
        }
        var lum = relativeLuminance(rgb);
        var lift = lum < 0.06 ? 0.45 : (lum < 0.12 ? 0.25 : 0);
        rgb = rgb.map(function (v) { return Math.round(v + (255 - v) * lift); });
        root.style.setProperty('--bfx-profile-avatar-color', 'rgb(' + rgb.join(', ') + ')');
        root.style.setProperty('--bfx-profile-avatar-rgb', rgb.join(', '));
    }

    function buildHubSkeletonHtml() {
        var row = function (count, wide) {
            var cards = '';
            for (var i = 0; i < count; i++) {
                cards += '<div class="streamflix-skel streamflix-skel-card' + (wide ? ' wide' : '') + '"></div>';
            }
            return '<div class="streamflix-skel-row"><div class="streamflix-skel streamflix-skel-title"></div><div class="streamflix-skel-cards">' + cards + '</div></div>';
        };
        return ''
            + '<div class="streamflix-hub-skeleton" aria-busy="true" aria-label="Loading">'
            + '  <div class="streamflix-skel streamflix-skel-hero">'
            + '    <div class="streamflix-skel-hero-lines"><div class="streamflix-skel-line w60"></div><div class="streamflix-skel-line w40"></div><div class="streamflix-skel-line w80"></div></div>'
            + '  </div>'
            + row(6, true) + row(8, false) + row(8, false)
            + '</div>';
    }
