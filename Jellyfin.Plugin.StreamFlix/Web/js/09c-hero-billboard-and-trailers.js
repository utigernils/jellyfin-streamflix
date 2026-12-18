/* StreamFlix Client (09c) — Hero Billboard Slides, Trailer Previews & Ambient Color */
    function stepHeroSlide(delta) {
        var slides = getActiveHeroItems();
        if (!slides || slides.length <= 1) {
            return;
        }
        state.heroIndex = (state.heroIndex + delta + slides.length * 10) % slides.length;
        resetHeroSlideTimelineState();
        renderHeroSlide();
        restartHeroTimer(true);
    }

    function renderHeroSlide() {
        var hero = document.getElementById('streamflix-hero-billboard');
        var heroItems = getActiveHeroItems();
        if (!hero || !heroItems.length) {
            if (hero) {
                hero.style.display = 'none';
            }
            return;
        }
        hero.style.display = 'flex';
        hero.style.backgroundImage = 'none';

        var prevFocusKey = '';
        var curActive = document.activeElement;
        if (curActive && hero.contains(curActive)) {
            if (curActive.id === 'streamflix-hero-play-btn') {
                prevFocusKey = 'play';
            } else if (curActive.id === 'streamflix-hero-info-btn') {
                prevFocusKey = 'info';
            } else if (curActive.id === 'streamflix-hero-fav-btn') {
                prevFocusKey = 'fav';
            } else if (curActive.classList && curActive.classList.contains('prev')) {
                prevFocusKey = 'prev';
            } else if (curActive.classList && curActive.classList.contains('next')) {
                prevFocusKey = 'next';
            } else if (curActive.classList && curActive.classList.contains('streamflix-hero-dot')) {
                prevFocusKey = 'dot';
            }
        }

        // Persistent layers: background stack (crossfades), content slot and slide navigation
        var bgStack = hero.querySelector('.streamflix-hero-bg-stack');
        if (!bgStack) {
            hero.innerHTML = ''
                + '<div class="streamflix-hero-bg-stack" aria-hidden="true"></div>'
                + '<div class="streamflix-hero-content-slot"></div>'
                + '<div class="streamflix-hero-nav">'
                + '  <button type="button" class="streamflix-hero-arrow prev" aria-label="Previous featured title" title="Previous featured title">' + icon('chevronLeft') + '</button>'
                + '  <div class="streamflix-hero-dots"></div>'
                + '  <button type="button" class="streamflix-hero-arrow next" aria-label="Next featured title" title="Next featured title">' + icon('chevronRight') + '</button>'
                + '</div>';
            bgStack = hero.querySelector('.streamflix-hero-bg-stack');
            var prevBtn = hero.querySelector('.streamflix-hero-arrow.prev');
            var nextBtn = hero.querySelector('.streamflix-hero-arrow.next');
            if (prevBtn) {
                prevBtn.addEventListener('click', function () { stepHeroSlide(-1); });
            }
            if (nextBtn) {
                nextBtn.addEventListener('click', function () { stepHeroSlide(1); });
            }
            state.heroPaused = false;
            // Touch swipe left/right on phones & tablets to flip hero slides
            var touchStartX = 0;
            var touchStartY = 0;
            var touchTracking = false;
            hero.addEventListener('touchstart', function (ev) {
                if (!ev.touches || ev.touches.length !== 1) {
                    touchTracking = false;
                    return;
                }
                if (ev.target && ev.target.closest && ev.target.closest('button, a, input')) {
                    touchTracking = false;
                    return;
                }
                touchStartX = ev.touches[0].clientX;
                touchStartY = ev.touches[0].clientY;
                touchTracking = true;
            }, { passive: true });
            hero.addEventListener('touchend', function (ev) {
                if (!touchTracking || !ev.changedTouches || !ev.changedTouches.length) {
                    return;
                }
                touchTracking = false;
                var dx = ev.changedTouches[0].clientX - touchStartX;
                var dy = ev.changedTouches[0].clientY - touchStartY;
                var slides = getActiveHeroItems();
                if (slides.length > 1 && Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.5) {
                    stepHeroSlide(dx < 0 ? 1 : -1);
                }
            }, { passive: true });
        }
        var slot = hero.querySelector('.streamflix-hero-content-slot');
        var navEl = hero.querySelector('.streamflix-hero-nav');
        var dotsEl = hero.querySelector('.streamflix-hero-dots');
        if (navEl) {
            navEl.style.display = heroItems.length > 1 ? 'flex' : 'none';
        }

        var slideIdx = state.heroIndex % heroItems.length;
        var item = heroItems[slideIdx];
        var backdropUrl = getItemBackdropUrl(item, 1920);
        var prevItemId = hero.getAttribute('data-hero-item');
        var itemChanged = prevItemId !== item.Id;
        hero.setAttribute('data-hero-item', item.Id);

        if (bgStack.getAttribute('data-src') !== backdropUrl) {
            bgStack.setAttribute('data-src', backdropUrl);
            var layer = document.createElement('div');
            layer.className = 'streamflix-hero-bg';
            var safeHeroBg = safeCssUrl(backdropUrl);
            if (safeHeroBg) {
                layer.style.backgroundImage = 'url("' + safeHeroBg + '")';
            }
            var reveal = function () {
                if (layer.getAttribute('data-shown') === '1' || bgStack.getAttribute('data-src') !== backdropUrl) {
                    return;
                }
                layer.setAttribute('data-shown', '1');
                bgStack.appendChild(layer);
                applyHeroAmbient(backdropUrl);
                void layer.offsetWidth;
                layer.classList.add('is-visible');
                var olds = bgStack.querySelectorAll('.streamflix-hero-bg');
                Array.prototype.forEach.call(olds, function (old) {
                    if (old !== layer) {
                        setTimeout(function () {
                            if (old.parentNode) {
                                old.parentNode.removeChild(old);
                            }
                        }, 1000);
                    }
                });
            };
            var pre = new Image();
            pre.onload = reveal;
            pre.onerror = reveal;
            pre.src = backdropUrl;
            setTimeout(reveal, 1500);
        }

        var activeHeroLibView = (state.activeCategory && state.activeCategory.indexOf('lib:') === 0 && typeof findLibraryViewById === 'function')
            ? findLibraryViewById(state.activeCategory.slice(4))
            : null;
        var activeHeroLibCt = activeHeroLibView ? String(activeHeroLibView.CollectionType || '').toLowerCase() : '';
        var activeHeroLibName = activeHeroLibView ? String(activeHeroLibView.Name || '').trim() : '';
        var isPhotoHero = isPhotoMediaItem(item)
            || activeHeroLibCt === 'photos'
            || (activeHeroLibCt === 'homevideos' && /photo/i.test(activeHeroLibName) && item.Type !== 'Video');
        var year = item.ProductionYear ? String(item.ProductionYear) : '';
        var rating = item.OfficialRating ? String(item.OfficialRating) : '';
        var runtime = (item.Type === 'Series' || isPhotoHero) ? '' : formatRuntimeTicks(item.RunTimeTicks);
        var genres = Array.isArray(item.Genres) ? item.Genres.slice(0, 3) : [];
        var community = item.CommunityRating ? Number(item.CommunityRating).toFixed(1) : '';
        var isFav = item.UserData && item.UserData.IsFavorite;
        var hasResume = item.UserData && item.UserData.PlaybackPositionTicks && item.UserData.PlaybackPositionTicks > 0;
        var resumePct = hasResume && item.RunTimeTicks ? Math.min(100, Math.max(2, Math.round(item.UserData.PlaybackPositionTicks / item.RunTimeTicks * 100))) : 0;
        var logoUrl = getItemLogoUrl(item, 800);
        var kicker = isPhotoHero
            ? 'Photos'
            : (item.Type === 'Series'
                ? 'Series'
                : (item.Type === 'BoxSet'
                    ? 'Collection'
                    : (item.Type === 'MusicVideo'
                        ? 'Music Video'
                        : ((item.Type === 'Video' && activeHeroLibCt === 'homevideos') ? (activeHeroLibName || 'Video') : 'Film'))));
        var heroRank = getTop10Rank(item && item.Id);
        var brandInitial = getBrandLogoText().charAt(0) || 'S';
        var showHeroBadges = areHeroBadgesEnabled();
        var slotSig = item.Id + ':' + kicker + ':' + (isFav ? 1 : 0) + ':' + heroRank + ':' + brandInitial + ':' + (showHeroBadges ? 1 : 0) + ':' + (item.UserData ? item.UserData.PlaybackPositionTicks || 0 : 0);
        var slotFresh = slot.getAttribute('data-sig') !== slotSig || !slot.firstChild;
        slot.setAttribute('data-sig', slotSig);

        var titleHtml = logoUrl
            ? '<h1 class="streamflix-hero-title streamflix-hero-title-has-logo">'
                + '<img class="streamflix-hero-logo" src="' + escapeHtml(logoUrl) + '" alt="" data-bfx-logo-fallback="hero" />'
                + '<span class="streamflix-hero-title-text">' + escapeHtml(item.Name) + '</span></h1>'
            : '<h1 class="streamflix-hero-title">' + escapeHtml(item.Name) + '</h1>';

        if (slotFresh) {
            slot.innerHTML = ''
                + '<div class="streamflix-hero-content' + (itemChanged ? ' streamflix-hero-swap' : '') + '">'
                + (showHeroBadges
                    ? ('  <div class="streamflix-hero-brand-row">'
                        + '    <span class="streamflix-n-badge">' + escapeHtml(brandInitial) + '</span>'
                        + '    <span class="streamflix-hero-series-tag">' + escapeHtml(kicker) + '</span>'
                        + (heroRank
                            ? '<span class="streamflix-hero-top10-pill"><b>TOP 10</b><span>#' + heroRank + ' Today</span></span>'
                            : (isRecentlyAdded(item) ? '<span class="streamflix-hero-new">Recently added</span>' : ''))
                        + '  </div>')
                    : '')
                + titleHtml
                + '  <div class="streamflix-hero-meta-row">'
                + (community ? '<span class="streamflix-hero-rating">' + icon('star') + escapeHtml(community) + '</span>' : '')
                + (year ? '<span>' + escapeHtml(year) + '</span>' : '')
                + (rating ? '<span class="streamflix-maturity-pill">' + escapeHtml(rating) + '</span>' : '')
                + (runtime ? '<span>' + escapeHtml(runtime.trim()) + '</span>' : '')
                + (genres.length ? '<span class="streamflix-hero-genres">' + genres.map(escapeHtml).join('<i></i>') + '</span>' : '')
                + '  </div>'
                + (item.Overview ? '<p class="streamflix-hero-overview">' + escapeHtml(item.Overview) + '</p>' : '')
                + (resumePct
                    ? '<div class="streamflix-hero-progress"><div class="streamflix-hero-progress-bar"><span style="width:' + resumePct + '%;"></span></div><span>' + escapeHtml(formatTimeLeft(item)) + '</span></div>'
                    : '')
                + '  <div class="streamflix-hero-actions">'
                + '    <button type="button" class="streamflix-hero-play" id="streamflix-hero-play-btn">' + iconLabel('play', hasResume ? sfT('resume') : sfT('play')) + '</button>'
                + '    <button type="button" class="streamflix-hero-secondary" id="streamflix-hero-info-btn">' + iconLabel('info', sfT('more_info')) + '</button>'
                + '    <button type="button" class="streamflix-hero-icon-btn' + (isFav ? ' active' : '') + '" id="streamflix-hero-fav-btn" title="' + (isFav ? 'Remove from My List' : 'Add to My List') + '" aria-label="' + (isFav ? 'Remove from My List' : 'Add to My List') + '">' + icon(isFav ? 'check' : 'plus') + '</button>'
                + '    <button type="button" class="streamflix-hero-icon-btn bfx-hero-mute-btn is-hidden" id="streamflix-hero-mute-btn" title="' + (isHeroPreviewCurrentlyMuted() ? 'Turn on trailer audio' : 'Turn off trailer audio') + '" aria-label="' + (isHeroPreviewCurrentlyMuted() ? 'Turn on trailer audio' : 'Turn off trailer audio') + '">' + icon(isHeroPreviewCurrentlyMuted() ? 'volumeOff' : 'volume') + '</button>'
                + '  </div>'
                + '</div>';
            hydrateCompleteImages(slot);
        }

        if (heroItems.length <= 1) {
            dotsEl.innerHTML = '';
        } else if (dotsEl.children.length === heroItems.length) {
            Array.prototype.forEach.call(dotsEl.children, function (dNode, idx) {
                var wasActive = dNode.classList.contains('active');
                var isNowActive = idx === slideIdx;
                dNode.classList.toggle('active', isNowActive);
                dNode.classList.toggle('done', idx < slideIdx);
                var fillEl = dNode.querySelector('.streamflix-hero-dot-fill');
                if (fillEl) {
                    if (!isNowActive) {
                        fillEl.style.transition = 'none';
                        fillEl.style.transform = idx < slideIdx ? 'scaleX(1)' : 'scaleX(0)';
                        void fillEl.offsetWidth;
                        fillEl.style.transition = '';
                    } else if (!wasActive) {
                        fillEl.style.transition = 'none';
                        fillEl.style.transform = 'scaleX(0)';
                        void fillEl.offsetWidth;
                        fillEl.style.transition = '';
                    }
                }
            });
        } else {
            dotsEl.innerHTML = heroItems.map(function (_, idx) {
                return '<button type="button" class="streamflix-hero-dot' + (idx === slideIdx ? ' active' : '') + (idx < slideIdx ? ' done' : '') + '" data-slide-idx="' + idx + '" aria-label="Show title ' + (idx + 1) + ' of ' + heroItems.length + '"><span class="streamflix-hero-dot-fill"></span></button>';
            }).join('');
            Array.prototype.forEach.call(dotsEl.querySelectorAll('.streamflix-hero-dot'), function (dot) {
                dot.addEventListener('click', function () {
                    state.heroIndex = parseInt(dot.getAttribute('data-slide-idx'), 10) || 0;
                    resetHeroSlideTimelineState();
                    renderHeroSlide();
                    restartHeroTimer(true);
                });
            });
        }

        if (slotFresh) {
            document.getElementById('streamflix-hero-play-btn').addEventListener('click', function () {
                navigateOrPlayItem(item);
            });
            document.getElementById('streamflix-hero-info-btn').addEventListener('click', function () {
                openHeroDetailModal(item);
            });
            document.getElementById('streamflix-hero-fav-btn').addEventListener('click', function () {
                toggleFavoriteItem(item, null);
                renderHeroSlide();
            });
            var muteHeroBtn = document.getElementById('streamflix-hero-mute-btn');
            if (muteHeroBtn) {
                muteHeroBtn.addEventListener('click', function (ev) {
                    ev.stopPropagation();
                    if (!isHeroTrailerAudioAllowed()) {
                        setHeroPreviewMutedPref(true, false);
                        muteHeroBtn.classList.add('is-hidden');
                        return;
                    }
                    var nextMuted = !isHeroPreviewCurrentlyMuted();
                    setHeroPreviewMutedPref(nextMuted, true);
                });
            }
        }

        if (itemChanged) {
            state.heroTrailerAttemptedSlide = '';
            scheduleHeroVideoPreview(item);
        } else if (!state.heroVideoActive && !heroPreviewTimer && state.heroTrailerAttemptedSlide !== item.Id && canAutoplayHeroVideoPreview()) {
            scheduleHeroVideoPreview(item);
        }

        if (prevFocusKey) {
            var focusTarget = null;
            if (prevFocusKey === 'play') {
                focusTarget = document.getElementById('streamflix-hero-play-btn');
            } else if (prevFocusKey === 'info') {
                focusTarget = document.getElementById('streamflix-hero-info-btn');
            } else if (prevFocusKey === 'fav') {
                focusTarget = document.getElementById('streamflix-hero-fav-btn');
            } else if (prevFocusKey === 'prev') {
                focusTarget = hero.querySelector('.streamflix-hero-arrow.prev');
            } else if (prevFocusKey === 'next') {
                focusTarget = hero.querySelector('.streamflix-hero-arrow.next');
            } else if (prevFocusKey === 'dot') {
                focusTarget = dotsEl.querySelector('.streamflix-hero-dot.active') || dotsEl.querySelector('.streamflix-hero-dot');
            }
            if (focusTarget && document.activeElement !== focusTarget) {
                try { focusTarget.focus({ preventScroll: true }); } catch (eFoc) { try { focusTarget.focus(); } catch (e2) {} }
            }
        }
        paintHeroProgress();
    }

    var HERO_TICK_MS = 80;
    var HERO_LEAD_IN_MS = 1400;
    var HERO_FADEOUT_MS = 650;
    var HERO_SETTLE_MS = 950;

    function getHeroTrailerPreviewDurationMs() {
        var sec = (state.config && state.config.heroTrailerPreviewSeconds !== undefined && state.config.heroTrailerPreviewSeconds !== null)
            ? Number(state.config.heroTrailerPreviewSeconds)
            : 6;
        if (!isFinite(sec) || sec <= 0) {
            sec = 6;
        }
        return Math.max(3, Math.min(30, Math.round(sec))) * 1000;
    }

    function isHeroTrailerAudioAllowed() {
        return !(state.config && state.config.allowHeroTrailerAudio === false);
    }

    function loadProfileHeroAudioMutedPref() {
        if (!isHeroTrailerAudioAllowed()) {
            return true;
        }
        var pid = (state.activeProfile && state.activeProfile.id) ? String(state.activeProfile.id) : 'default';
        var saved = loadJson(HERO_AUDIO_PREF_PREFIX + pid, null);
        if (saved && typeof saved === 'object' && typeof saved.muted === 'boolean') {
            return saved.muted;
        }
        return state.heroPreviewMuted !== false;
    }

    function isHeroPreviewCurrentlyMuted() {
        if (!isHeroTrailerAudioAllowed()) {
            return true;
        }
        var pid = (state.activeProfile && state.activeProfile.id) ? String(state.activeProfile.id) : '';
        if (state.heroPreviewMutedLoadedFor !== pid) {
            state.heroPreviewMutedLoadedFor = pid;
            state.heroPreviewMuted = loadProfileHeroAudioMutedPref();
        }
        return Boolean(state.heroPreviewMuted !== false);
    }

    function syncHeroMuteButtonDom() {
        var muteBtn = document.getElementById('streamflix-hero-mute-btn');
        if (!muteBtn) {
            return;
        }
        if (!isHeroTrailerAudioAllowed() || !state.heroVideoActive || heroFadeOutTimer) {
            muteBtn.classList.add('is-hidden');
            return;
        }
        var muted = isHeroPreviewCurrentlyMuted();
        muteBtn.classList.remove('is-hidden');
        muteBtn.innerHTML = icon(muted ? 'volumeOff' : 'volume');
        muteBtn.title = muted ? 'Turn on trailer audio' : 'Turn off trailer audio';
        muteBtn.setAttribute('aria-label', muteBtn.title);
    }

    function setHeroPreviewMutedPref(muted, persist) {
        var wantMuted = !isHeroTrailerAudioAllowed() || Boolean(muted);
        state.heroPreviewMuted = wantMuted;
        var pid = (state.activeProfile && state.activeProfile.id) ? String(state.activeProfile.id) : 'default';
        state.heroPreviewMutedLoadedFor = (state.activeProfile && state.activeProfile.id) ? String(state.activeProfile.id) : '';
        if (persist) {
            saveJson(HERO_AUDIO_PREF_PREFIX + pid, { muted: wantMuted });
        }
        var hero = document.getElementById('streamflix-hero-billboard');
        if (hero && state.heroVideoActive && !heroFadeOutTimer) {
            if (wantMuted) {
                fadeHeroTrailerVolume(heroCurrentVolume, 0, 220, function () {
                    if (activeHeroYtIframe) {
                        sendCommandToYouTubeRelay(activeHeroYtIframe, 'mute', []);
                    }
                    var vMute = hero.querySelector('video.bfx-hero-preview-video');
                    if (vMute) {
                        vMute.muted = true;
                    }
                });
            } else {
                if (activeHeroYtIframe) {
                    sendCommandToYouTubeRelay(activeHeroYtIframe, 'setVolume', [0]);
                    sendCommandToYouTubeRelay(activeHeroYtIframe, 'unMute', []);
                }
                var vUnmute = hero.querySelector('video.bfx-hero-preview-video');
                if (vUnmute) {
                    vUnmute.volume = 0;
                    vUnmute.muted = false;
                }
                fadeHeroTrailerVolume(0, 100, 320);
            }
        }
        syncHeroMuteButtonDom();
    }

    function willCurrentSlideAttemptTrailer() {
        if (!canAutoplayHeroVideoPreview()) {
            return false;
        }
        var items = getActiveHeroItems();
        if (!items || !items.length) {
            return false;
        }
        var it = items[state.heroIndex % items.length];
        if (!it || !it.Id || it.Type === 'TvChannel' || it.Type === 'Program' || it.Type === 'BoxSet') {
            return false;
        }
        var normKey = normalizeGuid((it.Type === 'Episode' && it.SeriesId && (!it.RemoteTrailers || !it.RemoteTrailers.length)) ? it.SeriesId : it.Id);
        if (state.heroTrailerCache && state.heroTrailerCache.hasOwnProperty(normKey) && !state.heroTrailerCache[normKey]) {
            return false;
        }
        return true;
    }

    function resetHeroSlideTimelineState() {
        var intervalMs = getHeroIntervalMs();
        var attemptTrailer = intervalMs > 0 && willCurrentSlideAttemptTrailer();
        var previewMs = getHeroTrailerPreviewDurationMs();
        state.heroElapsed = 0;
        state.heroProgressFrac = 0;
        state.heroPhase = attemptTrailer ? 'preroll' : 'static';
        state.heroPlannedTotalMs = attemptTrailer
            ? Math.max(intervalMs, HERO_LEAD_IN_MS + previewMs + HERO_FADEOUT_MS + HERO_SETTLE_MS)
            : intervalMs;
        state.heroPhaseAnchorFrac = 0;
        state.heroPhaseElapsedMs = 0;
        state.heroPhaseBudgetMs = Math.max(1000, intervalMs);
        state.heroVideoPlayElapsedMs = 0;
        state.heroVideoPlayCapMs = previewMs;
        state.heroFadeOutStarted = false;
        state.heroTrailerOnlyActive = false;
        state.heroWasHardPaused = false;
        state.heroLastTickTs = Date.now();
    }

    function onHeroTrailerUnavailableForSlide() {
        if (state.heroPhase !== 'preroll') {
            return;
        }
        var baseMs = getHeroIntervalMs();
        state.heroPhase = 'tail';
        state.heroPhaseAnchorFrac = state.heroProgressFrac || 0;
        state.heroPhaseElapsedMs = 0;
        state.heroPhaseBudgetMs = Math.max(1800, baseMs - (state.heroElapsed || 0));
    }

    function onHeroTrailerStartedForSlide(targetId) {
        var baseMs = getHeroIntervalMs();
        var previewMs = getHeroTrailerPreviewDurationMs();
        state.heroVideoActive = true;
        state.heroVideoItemId = targetId;
        state.heroPhase = 'video';
        state.heroPhaseElapsedMs = 0;
        state.heroVideoPlayElapsedMs = 0;
        state.heroVideoPlayCapMs = previewMs;
        state.heroFadeOutStarted = false;
        if (baseMs <= 0) {
            state.heroTrailerOnlyActive = true;
            state.heroProgressFrac = 0;
            state.heroPhaseAnchorFrac = 0;
            state.heroPhaseBudgetMs = previewMs + HERO_FADEOUT_MS;
            state.heroLastTickTs = Date.now();
            var hStatic = document.getElementById('streamflix-hero-billboard');
            if (hStatic) {
                hStatic.classList.remove('is-static-rotation');
            }
            paintHeroProgress();
            if (!state.heroTimer) {
                restartHeroTimer(true);
            }
            return;
        }
        state.heroPhaseAnchorFrac = state.heroProgressFrac || 0;
        state.heroPhaseBudgetMs = Math.max(
            previewMs + HERO_FADEOUT_MS + HERO_SETTLE_MS,
            baseMs - (state.heroElapsed || 0)
        );
    }

    function onHeroTrailerEndedEarlyForSlide() {
        stopHeroVideoPreview(true);
        if (state.heroPhase === 'video') {
            state.heroPhase = 'tail';
            state.heroPhaseAnchorFrac = state.heroProgressFrac || 0;
            state.heroPhaseElapsedMs = 0;
            state.heroPhaseBudgetMs = Math.max(1100, Math.min(2200, (state.heroPhaseBudgetMs || 2000) - (state.heroPhaseElapsedMs || 0)));
        }
    }

    function paintHeroProgress() {
        var heroRoot = document.getElementById('streamflix-hero-billboard');
        var fill = heroRoot ? heroRoot.querySelector('.streamflix-hero-dot.active .streamflix-hero-dot-fill') : null;
        if (fill) {
            var intervalMs = getHeroIntervalMs();
            if (intervalMs <= 0 && !state.heroTrailerOnlyActive) {
                if (heroRoot) {
                    heroRoot.classList.add('is-static-rotation');
                }
                fill.style.transform = 'scaleX(1)';
                return;
            }
            if (heroRoot) {
                heroRoot.classList.remove('is-static-rotation');
            }
            var frac = typeof state.heroProgressFrac === 'number'
                ? state.heroProgressFrac
                : ((state.heroElapsed || 0) / Math.max(1000, intervalMs));
            fill.style.transform = 'scaleX(' + Math.min(1, Math.max(0, frac)).toFixed(4) + ')';
        }
    }

    // Unified story-style hero timer: factors trailer preview + crossfade seamlessly into one monotonic [0 -> 1] progress bar
    // with zero reset on trailer start/end, pausing only on hidden tabs, open modals/player, or search.
    function restartHeroTimer(skipReset) {
        if (state.heroTimer) {
            clearInterval(state.heroTimer);
            state.heroTimer = null;
        }
        if (!skipReset) {
            resetHeroSlideTimelineState();
        } else {
            state.heroLastTickTs = Date.now();
        }
        var heroRoot = document.getElementById('streamflix-hero-billboard');
        var intervalMs = getHeroIntervalMs();
        var runTrailerOnly = intervalMs <= 0 && Boolean(state.heroTrailerOnlyActive);
        if (heroRoot) {
            heroRoot.classList.toggle('is-static-rotation', intervalMs <= 0 && !runTrailerOnly);
            heroRoot.classList.remove('is-paused');
        }
        paintHeroProgress();
        if (intervalMs <= 0 && !runTrailerOnly) {
            return;
        }
        state.heroTimer = setInterval(function () {
            var now = Date.now();
            var dt = Math.min(240, Math.max(0, now - (state.heroLastTickTs || now)));
            state.heroLastTickTs = now;

            var heroEl = document.getElementById('streamflix-hero-billboard');
            var curHero = getActiveHeroItems();
            var curInterval = getHeroIntervalMs();
            var trailerOnlyTick = curInterval <= 0 && Boolean(state.heroTrailerOnlyActive);
            if (!heroEl || (curInterval <= 0 && !trailerOnlyTick)) {
                clearInterval(state.heroTimer);
                state.heroTimer = null;
                state.heroTrailerOnlyActive = false;
                if (heroEl && curInterval <= 0) {
                    heroEl.classList.add('is-static-rotation');
                    paintHeroProgress();
                }
                return;
            }
            heroEl.classList.remove('is-static-rotation');
            if (!isHeroTrailerAudioAllowed() && state.heroVideoActive) {
                syncHeroMuteButtonDom();
            }

            var hardPaused = heroHardPaused();
            if (hardPaused) {
                state.heroWasHardPaused = true;
                if (state.heroVideoActive || heroPreviewTimer) {
                    stopHeroVideoPreview(false);
                }
                heroEl.classList.add('is-paused');
                return;
            }
            if (state.heroWasHardPaused) {
                state.heroWasHardPaused = false;
                if (!state.heroVideoActive && (state.heroPhase === 'video' || state.heroPhase === 'preroll')) {
                    var willRetryTrailer = curInterval > 0 && willCurrentSlideAttemptTrailer();
                    state.heroPhase = willRetryTrailer ? 'preroll' : 'tail';
                    state.heroPhaseAnchorFrac = state.heroProgressFrac || 0;
                    state.heroPhaseElapsedMs = 0;
                    state.heroPhaseBudgetMs = Math.max(2200, (curInterval || 9000) * (1 - (state.heroProgressFrac || 0)));
                }
            }
            if (!state.heroVideoActive && !heroPreviewTimer && curHero.length > 0 && !trailerOnlyTick) {
                var activeSlideItem = curHero[state.heroIndex % curHero.length];
                if (activeSlideItem && activeSlideItem.Id && state.heroTrailerAttemptedSlide !== activeSlideItem.Id && canAutoplayHeroVideoPreview()) {
                    scheduleHeroVideoPreview(activeSlideItem);
                }
            }
            // Hero trailers never pause mid-play and expose zero pause/unpause UI; single-item slides still run trailer preview cap cleanly
            heroEl.classList.toggle('is-paused', curHero.length <= 1 && !trailerOnlyTick);
            if (curHero.length <= 1 && !trailerOnlyTick) {
                if (state.heroVideoActive && !state.heroFadeOutStarted) {
                    state.heroVideoPlayElapsedMs = (state.heroVideoPlayElapsedMs || 0) + dt;
                    if (state.heroVideoPlayElapsedMs >= (state.heroVideoPlayCapMs || getHeroTrailerPreviewDurationMs())) {
                        state.heroFadeOutStarted = true;
                        beginHeroTrailerCrossfadeOut(state.heroVideoItemId);
                    }
                }
                return;
            }

            if (trailerOnlyTick) {
                state.heroPhaseElapsedMs = (state.heroPhaseElapsedMs || 0) + dt;
                var staticBudget = Math.max(1000, state.heroPhaseBudgetMs || (getHeroTrailerPreviewDurationMs() + HERO_FADEOUT_MS));
                state.heroProgressFrac = Math.min(1, state.heroPhaseElapsedMs / staticBudget);
                paintHeroProgress();
                if (state.heroProgressFrac >= 0.9995 || (!state.heroVideoActive && !heroFadeOutTimer)) {
                    state.heroTrailerOnlyActive = false;
                    clearInterval(state.heroTimer);
                    state.heroTimer = null;
                    heroEl.classList.add('is-static-rotation');
                    paintHeroProgress();
                }
                return;
            }

            state.heroElapsed = (state.heroElapsed || 0) + dt;
            var candidateFrac = state.heroProgressFrac || 0;

            if (state.heroPhase === 'video') {
                state.heroPhaseElapsedMs = (state.heroPhaseElapsedMs || 0) + dt;
                if (state.heroVideoActive && !state.heroFadeOutStarted) {
                    state.heroVideoPlayElapsedMs = (state.heroVideoPlayElapsedMs || 0) + dt;
                    if (state.heroVideoPlayElapsedMs >= (state.heroVideoPlayCapMs || getHeroTrailerPreviewDurationMs())) {
                        state.heroFadeOutStarted = true;
                        beginHeroTrailerCrossfadeOut(state.heroVideoItemId);
                    }
                }
                var vBudget = Math.max(1000, state.heroPhaseBudgetMs || curInterval);
                candidateFrac = (state.heroPhaseAnchorFrac || 0) + (1 - (state.heroPhaseAnchorFrac || 0)) * (state.heroPhaseElapsedMs / vBudget);
            } else if (state.heroPhase === 'tail') {
                state.heroPhaseElapsedMs = (state.heroPhaseElapsedMs || 0) + dt;
                var tBudget = Math.max(800, state.heroPhaseBudgetMs || 1800);
                candidateFrac = (state.heroPhaseAnchorFrac || 0) + (1 - (state.heroPhaseAnchorFrac || 0)) * (state.heroPhaseElapsedMs / tBudget);
            } else if (state.heroPhase === 'preroll') {
                var planned = Math.max(curInterval, state.heroPlannedTotalMs || curInterval);
                var rawPre = state.heroElapsed / planned;
                // Keep smooth forward motion while waiting for buffer, capping at 72% until trailer resolves or times out
                var stillWaiting = Boolean(heroPreviewTimer || activeHeroYtIframe || heroEl.querySelector('video.bfx-hero-preview-video'));
                candidateFrac = stillWaiting ? Math.min(0.72, rawPre) : rawPre;
            } else {
                candidateFrac = state.heroElapsed / curInterval;
            }

            // Strictly monotonic within the current slide: never jump backward or reset
            state.heroProgressFrac = Math.min(1, Math.max(state.heroProgressFrac || 0, candidateFrac));

            if (state.heroProgressFrac >= 0.9995) {
                stopHeroVideoPreview(true);
                state.heroIndex = (state.heroIndex + 1) % curHero.length;
                resetHeroSlideTimelineState();
                renderHeroSlide();
                return;
            }
            paintHeroProgress();
        }, HERO_TICK_MS);
    }

    // Let the hero billboard bleed up underneath Jellyfin's fixed header for an edge-to-edge look,
    // and keep .streamflix-subnav pinned at the exact same vertical Y coordinate on hero and hero-less tabs.
    function syncHeroBleed(hub) {
        hub = hub || document.getElementById('streamflix-cinema-hub');
        if (!hub) {
            return;
        }
        var offset = 0;
        try {
            var el = hub.parentNode;
            while (el && el.nodeType === 1) {
                offset += el.scrollTop || 0;
                el = el.parentNode;
            }
            offset += hub.getBoundingClientRect().top + (window.pageYOffset || 0);
        } catch (e) {
            offset = 0;
        }
        offset = Math.max(0, Math.min(220, Math.round(offset)));

        var headerH = (window.innerWidth || 1024) <= 640 ? 54 : 64;
        if (typeof window.getComputedStyle === 'function') {
            try {
                var cssHeaderH = parseInt(window.getComputedStyle(hub).getPropertyValue('--bfx-header-h'), 10);
                if (isFinite(cssHeaderH) && cssHeaderH > 0) {
                    headerH = cssHeaderH;
                }
            } catch (eHdr) {}
        }
        var subnavTop = Math.max(0, headerH - offset);
        hub.style.setProperty('--bfx-subnav-top', subnavTop + 'px');

        if (!hub.classList.contains('streamflix-has-hero')) {
            hub.style.removeProperty('--bfx-bleed');
            hub.style.removeProperty('--bfx-hero-pad-top');
            return;
        }
        hub.style.setProperty('--bfx-bleed', offset + 'px');
        var topAnchor = Math.max(offset, headerH);
        var subnav = hub.querySelector('.streamflix-subnav');
        var subnavH = (subnav && subnav.offsetHeight) ? subnav.offsetHeight : 62;
        var padTop = Math.round(topAnchor + subnavH + 20);
        hub.style.setProperty('--bfx-hero-pad-top', padTop + 'px');
    }

    function heroHardPaused() {
        var hub = document.getElementById('streamflix-cinema-hub');
        return Boolean(document.hidden || state.searchQuery || state.browseFilter || isGateOpen() || isVideoPlayerActive()
            || !hub || hub.style.display === 'none' || !isOnHomeRoute()
            || document.body.classList.contains('streamflix-modal-open') || document.querySelector('.streamflix-modal-backdrop'));
    }

    /* Ambient colour: sample the backdrop and let the page below the hero take on its hue */
    function rgbToHsl(rgb) {
        var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        var h = 0, s = 0, l = (mx + mn) / 2;
        if (mx !== mn) {
            var d = mx - mn;
            s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
            h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : (mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
            h /= 6;
        }
        return [h, s, l];
    }

    function hslToRgb(hsl) {
        var h = hsl[0], s = hsl[1], l = hsl[2];
        if (s === 0) {
            return [l * 255, l * 255, l * 255];
        }
        var hue = function (p, q, t) {
            if (t < 0) { t += 1; }
            if (t > 1) { t -= 1; }
            if (t < 1 / 6) { return p + (q - p) * 6 * t; }
            if (t < 1 / 2) { return q; }
            if (t < 2 / 3) { return p + (q - p) * (2 / 3 - t) * 6; }
            return p;
        };
        var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        var p = 2 * l - q;
        return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
    }

    function sampleAmbientColor(url, cb) {
        if (state.ambientCache[url]) {
            cb(state.ambientCache[url]);
            return;
        }
        var img = new Image();
        img.onload = function () {
            try {
                var c = document.createElement('canvas');
                c.width = 32;
                c.height = 18;
                var ctx = c.getContext && c.getContext('2d');
                if (!ctx) {
                    return;
                }
                ctx.drawImage(img, 0, 0, 32, 18);
                var d = ctx.getImageData(0, 0, 32, 18).data;
                var r = 0, g = 0, b = 0, w = 0, ar = 0, ag = 0, ab = 0, n = 0;
                for (var i = 0; i < d.length; i += 4) {
                    var R = d[i], G = d[i + 1], B = d[i + 2];
                    var hsl = rgbToHsl([R, G, B]);
                    ar += R; ag += G; ab += B; n++;
                    if (hsl[2] > 0.12 && hsl[2] < 0.82 && hsl[1] > 0.22) {
                        var wt = hsl[1] * hsl[1];
                        r += R * wt; g += G * wt; b += B * wt; w += wt;
                    }
                }
                var vivid = w > 0.6;
                var base = vivid ? [r / w, g / w, b / w] : [ar / n, ag / n, ab / n];
                var out = rgbToHsl(base);
                out[1] = Math.min(0.72, Math.max(out[1], vivid ? 0.38 : 0.08));
                out[2] = 0.3;
                var css = 'rgb(' + hslToRgb(out).map(function (v) { return Math.round(v); }).join(', ') + ')';
                putAmbientCache(url, css);
                cb(css);
            } catch (e) {
                // cross-origin artwork taints the canvas — keep the neutral background
            }
        };
        img.src = url;
    }

    var heroPreviewTimer = null;
    var heroYtWatchdogTimer = null;
    var heroPlayCapTimer = null;
    var heroFadeOutTimer = null;
    var heroAudioFadeTimer = null;
    var heroCurrentVolume = 0;
    var activeHeroYtIframe = null;
    var heroYtMessageBound = false;

    function clearHeroAudioFadeTimer() {
        if (heroAudioFadeTimer) {
            clearInterval(heroAudioFadeTimer);
            heroAudioFadeTimer = null;
        }
    }

    function applyImmediateHeroTrailerVolume(volInt) {
        var clamped = Math.max(0, Math.min(100, Math.round(Number(volInt) || 0)));
        heroCurrentVolume = clamped;
        if (activeHeroYtIframe) {
            sendCommandToYouTubeRelay(activeHeroYtIframe, 'setVolume', [clamped]);
        }
        var hero = document.getElementById('streamflix-hero-billboard');
        var vid = hero && hero.querySelector('video.bfx-hero-preview-video');
        if (vid) {
            try { vid.volume = clamped / 100; } catch (eVol) {}
        }
    }

    function fadeHeroTrailerVolume(fromVol, toVol, durationMs, onDone) {
        clearHeroAudioFadeTimer();
        var startVol = Math.max(0, Math.min(100, Number(fromVol) || 0));
        var endVol = Math.max(0, Math.min(100, Number(toVol) || 0));
        if (!durationMs || durationMs <= 40 || prefersReducedMotion()) {
            applyImmediateHeroTrailerVolume(endVol);
            if (typeof onDone === 'function') { onDone(); }
            return;
        }
        var startedAt = Date.now();
        applyImmediateHeroTrailerVolume(startVol);
        heroAudioFadeTimer = setInterval(function () {
            var t = Math.min(1, (Date.now() - startedAt) / durationMs);
            // Smooth cosine ease-in-out curve for natural cinema audio ducking
            var eased = 0.5 - 0.5 * Math.cos(Math.PI * t);
            var cur = startVol + (endVol - startVol) * eased;
            applyImmediateHeroTrailerVolume(cur);
            if (t >= 1) {
                clearHeroAudioFadeTimer();
                if (typeof onDone === 'function') { onDone(); }
            }
        }, 45);
    }

    function extractYouTubeVideoIdClient(rawUrl) {
        if (!rawUrl || typeof rawUrl !== 'string') {
            return '';
        }
        var trimmed = rawUrl.trim();
        if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
            return trimmed;
        }
        try {
            var u = new URL(trimmed);
            var host = String(u.hostname || '').toLowerCase().replace(/^(www\.|m\.)/, '');
            var cand = '';
            if (host === 'youtu.be') {
                cand = String(u.pathname || '').replace(/^\/+/, '').split('/')[0] || '';
            } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
                var p = String(u.pathname || '').replace(/^\/+/, '');
                if (p.toLowerCase() === 'watch') {
                    cand = u.searchParams.get('v') || '';
                } else {
                    var segs = p.split('/');
                    if (segs.length >= 2 && /^(embed|v|shorts|live)$/i.test(segs[0])) {
                        cand = segs[1] || '';
                    }
                }
            }
            return /^[A-Za-z0-9_-]{11}$/.test(cand) ? cand : '';
        } catch (eUrl) {
            return '';
        }
    }

    function extractClientRemoteYouTubeId(item) {
        if (!item || !Array.isArray(item.RemoteTrailers)) {
            return '';
        }
        for (var i = 0; i < item.RemoteTrailers.length; i++) {
            var rt = item.RemoteTrailers[i];
            var vid = extractYouTubeVideoIdClient(rt && (rt.Url || rt.url));
            if (vid) {
                return vid;
            }
        }
        return '';
    }

    function buildYouTubeRelaySrc(youtubeId, opts) {
        opts = opts || {};
        var startSec = Number(opts.startSeconds) > 0 ? Math.floor(Number(opts.startSeconds)) : 0;
        var isHero = Boolean(opts.hero);
        var forceMute = (isHero && !isHeroTrailerAudioAllowed()) || opts.mute !== false;
        return apiBase() + '/StreamFlix/Trailers/Embed/' + encodeURIComponent(youtubeId)
            + '?autoplay=' + (opts.autoplay === false ? '0' : '1')
            + '&mute=' + (forceMute ? '1' : '0')
            + '&controls=' + (opts.controls ? '1' : '0')
            + (isHero ? '&hero=1' : '')
            + (opts.loop ? '&loop=1' : '')
            + (startSec > 0 ? ('&start=' + startSec) : '');
    }

    function sendCommandToYouTubeRelay(iframeEl, cmd, args) {
        if (!iframeEl || !iframeEl.contentWindow) {
            return;
        }
        try {
            iframeEl.contentWindow.postMessage({
                target: 'streamflix-yt',
                cmd: cmd,
                args: Array.isArray(args) ? args : []
            }, '*');
        } catch (ePost) {}
    }

    function resolveItemTrailerDescriptor(item) {
        if (!item || !item.Id) {
            return Promise.resolve(null);
        }
        var lookupId = (item.Type === 'Episode' && item.SeriesId && (!item.RemoteTrailers || !item.RemoteTrailers.length))
            ? item.SeriesId
            : item.Id;
        var normKey = normalizeGuid(lookupId);
        if (!state.heroTrailerCache) {
            state.heroTrailerCache = {};
        }
        if (!state.heroTrailerInFlight) {
            state.heroTrailerInFlight = {};
        }
        if (state.heroTrailerCache.hasOwnProperty(normKey)) {
            return Promise.resolve(state.heroTrailerCache[normKey]);
        }
        if (state.heroTrailerInFlight[normKey]) {
            return state.heroTrailerInFlight[normKey];
        }

        var clientRemoteYt = extractClientRemoteYouTubeId(item);
        var activeProfId = (state.activeProfile && state.activeProfile.id) ? String(state.activeProfile.id) : '';
        var resolveUrl = '/StreamFlix/Trailers/Resolve?itemId=' + encodeURIComponent(lookupId)
            + (activeProfId ? ('&profileId=' + encodeURIComponent(activeProfId)) : '');
        var p = apiFetch(resolveUrl)
            .then(function (res) {
                var desc = null;
                if (res && res.ok && res.kind === 'youtube' && res.youtubeId && /^[A-Za-z0-9_-]{11}$/.test(res.youtubeId)) {
                    desc = { kind: 'youtube', youtubeId: res.youtubeId, title: res.title || '' };
                } else if (clientRemoteYt) {
                    desc = { kind: 'youtube', youtubeId: clientRemoteYt, title: item.Name || '' };
                } else if (res && res.ok && res.kind === 'local' && res.localTrailerId) {
                    desc = { kind: 'local', localTrailerId: res.localTrailerId, title: res.title || '' };
                }
                state.heroTrailerCache[normKey] = desc;
                delete state.heroTrailerInFlight[normKey];
                return desc;
            })
            .catch(function () {
                var fallback = clientRemoteYt ? { kind: 'youtube', youtubeId: clientRemoteYt, title: item.Name || '' } : null;
                state.heroTrailerCache[normKey] = fallback;
                delete state.heroTrailerInFlight[normKey];
                return fallback;
            });

        state.heroTrailerInFlight[normKey] = p;
        return p;
    }

    function beginHeroTrailerCrossfadeOut(targetId) {
        if (heroFadeOutTimer) {
            return;
        }
        var curHero = document.getElementById('streamflix-hero-billboard');
        if (!curHero || (targetId && curHero.getAttribute('data-hero-item') !== targetId)) {
            stopHeroVideoPreview(true);
            return;
        }
        var muteBtn = document.getElementById('streamflix-hero-mute-btn');
        if (muteBtn) {
            muteBtn.classList.add('is-hidden');
        }
        var wasUnmuted = isHeroTrailerAudioAllowed() && !isHeroPreviewCurrentlyMuted() && heroCurrentVolume > 0;
        if (wasUnmuted) {
            fadeHeroTrailerVolume(heroCurrentVolume, 0, Math.max(200, HERO_FADEOUT_MS - 60), function () {
                if (activeHeroYtIframe) {
                    sendCommandToYouTubeRelay(activeHeroYtIframe, 'mute', []);
                }
                var vDone = curHero.querySelector('video.bfx-hero-preview-video');
                if (vDone) {
                    vDone.muted = true;
                }
            });
        } else {
            if (activeHeroYtIframe) {
                sendCommandToYouTubeRelay(activeHeroYtIframe, 'mute', []);
            }
            var vImmediate = curHero.querySelector('video.bfx-hero-preview-video');
            if (vImmediate) {
                vImmediate.muted = true;
            }
        }
        if (activeHeroYtIframe) {
            var ytWrap = activeHeroYtIframe.parentNode;
            if (ytWrap && ytWrap.classList) {
                ytWrap.classList.remove('is-playing');
            }
        }
        var vid = curHero.querySelector('video.bfx-hero-preview-video');
        if (vid) {
            vid.classList.remove('is-playing');
        }
        heroFadeOutTimer = setTimeout(function () {
            heroFadeOutTimer = null;
            // Tear down trailer DOM cleanly WITHOUT calling restartHeroTimer() so the Hero progress bar never resets!
            stopHeroVideoPreview(true);
        }, HERO_FADEOUT_MS);
    }

    function scheduleHeroPreviewPlayCap(targetId) {
        // When auto-rotation is disabled (HeroRotationSeconds === 0), enforce preview cap via standalone timer;
        // when auto-rotation is active, restartHeroTimer's unified tick loop drives beginHeroTrailerCrossfadeOut in sync with hover-pause.
        if (getHeroIntervalMs() > 0 || heroPlayCapTimer || heroFadeOutTimer) {
            return;
        }
        heroPlayCapTimer = setTimeout(function () {
            heroPlayCapTimer = null;
            beginHeroTrailerCrossfadeOut(targetId);
        }, getHeroTrailerPreviewDurationMs());
    }

    function ensureHeroYouTubeMessageListener() {
        if (heroYtMessageBound) {
            return;
        }
        heroYtMessageBound = true;
        window.addEventListener('message', function (ev) {
            var d = ev && ev.data;
            if (!d || d.source !== 'streamflix-yt' || !activeHeroYtIframe || ev.source !== activeHeroYtIframe.contentWindow) {
                return;
            }
            var curHero = document.getElementById('streamflix-hero-billboard');
            var targetId = activeHeroYtIframe.getAttribute('data-target-item') || '';
            if (!curHero || !targetId || curHero.getAttribute('data-hero-item') !== targetId || heroHardPaused()) {
                stopHeroVideoPreview(false);
                return;
            }
            if (d.event === 'state') {
                if (d.state === 1) {
                    if (heroYtWatchdogTimer) {
                        clearTimeout(heroYtWatchdogTimer);
                        heroYtWatchdogTimer = null;
                    }
                    var firstStart = !state.heroVideoActive;
                    if (firstStart) {
                        onHeroTrailerStartedForSlide(targetId);
                    }
                    var wrap = activeHeroYtIframe.parentNode;
                    if (wrap && wrap.classList && !heroFadeOutTimer) {
                        wrap.classList.add('is-playing');
                    }
                    curHero.classList.add('is-video-playing');
                    var shouldMute = isHeroPreviewCurrentlyMuted();
                    if (!shouldMute && !heroFadeOutTimer && firstStart) {
                        sendCommandToYouTubeRelay(activeHeroYtIframe, 'setVolume', [0]);
                        sendCommandToYouTubeRelay(activeHeroYtIframe, 'unMute', []);
                        fadeHeroTrailerVolume(0, 100, 420);
                    } else if (shouldMute) {
                        sendCommandToYouTubeRelay(activeHeroYtIframe, 'mute', []);
                    }
                    syncHeroMuteButtonDom();
                    scheduleHeroPreviewPlayCap(targetId);
                } else if (d.state === 0) {
                    onHeroTrailerEndedEarlyForSlide();
                }
            } else if (d.event === 'error') {
                stopHeroVideoPreview(true);
                onHeroTrailerUnavailableForSlide();
            }
        });
    }

    function stopHeroVideoPreview(endedNaturally) {
        clearHeroAudioFadeTimer();
        heroCurrentVolume = 0;
        if (heroPreviewTimer) {
            clearTimeout(heroPreviewTimer);
            heroPreviewTimer = null;
        }
        if (heroYtWatchdogTimer) {
            clearTimeout(heroYtWatchdogTimer);
            heroYtWatchdogTimer = null;
        }
        if (heroPlayCapTimer) {
            clearTimeout(heroPlayCapTimer);
            heroPlayCapTimer = null;
        }
        if (heroFadeOutTimer) {
            clearTimeout(heroFadeOutTimer);
            heroFadeOutTimer = null;
        }
        if (!endedNaturally) {
            state.heroTrailerAttemptedSlide = '';
        }
        activeHeroYtIframe = null;
        state.heroVideoActive = false;
        state.heroVideoItemId = '';
        var hero = document.getElementById('streamflix-hero-billboard');
        if (!hero) {
            return;
        }
        hero.classList.remove('is-video-playing');
        var muteBtn = document.getElementById('streamflix-hero-mute-btn');
        if (muteBtn) {
            muteBtn.classList.add('is-hidden');
        }
        var ytWraps = hero.querySelectorAll('.bfx-hero-yt-wrap');
        Array.prototype.forEach.call(ytWraps, function (w) {
            var ifr = w.querySelector('iframe');
            if (ifr) {
                try { ifr.src = 'about:blank'; } catch (eIfr) {}
            }
            if (w.parentNode) {
                w.parentNode.removeChild(w);
            }
        });
        var vids = hero.querySelectorAll('video.bfx-hero-preview-video');
        Array.prototype.forEach.call(vids, function (v) {
            try {
                v.pause();
                v.removeAttribute('src');
                v.load();
            } catch (eV) {}
            if (v.parentNode) {
                v.parentNode.removeChild(v);
            }
        });
    }

    function canAutoplayHeroVideoPreview() {
        if (!state.config || state.config.enableHeroTrailerPreview === false) {
            return false;
        }
        if (!state.activeProfile || state.activeProfile.autoplayPreviews === false) {
            return false;
        }
        if (heroHardPaused()) {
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

    function scheduleHeroVideoPreview(item) {
        stopHeroVideoPreview(false);
        if (!item || !item.Id || !canAutoplayHeroVideoPreview()) {
            return;
        }
        if (item.Type === 'TvChannel' || item.Type === 'Program' || item.Type === 'BoxSet') {
            state.heroTrailerAttemptedSlide = item.Id;
            return;
        }
        var targetId = item.Id;
        state.heroTrailerAttemptedSlide = targetId;
        var descriptorPromise = resolveItemTrailerDescriptor(item);

        heroPreviewTimer = setTimeout(function () {
            heroPreviewTimer = null;
            if (!canAutoplayHeroVideoPreview()) {
                state.heroTrailerAttemptedSlide = '';
                return;
            }
            var hero = document.getElementById('streamflix-hero-billboard');
            if (!hero || hero.getAttribute('data-hero-item') !== targetId) {
                return;
            }
            var auth = getJellyfinAuthContext();
            if (!auth || !auth.userId || !auth.token) {
                return;
            }

            descriptorPromise.then(function (desc) {
                if (!desc || !canAutoplayHeroVideoPreview()) {
                    if (!desc) {
                        onHeroTrailerUnavailableForSlide();
                    }
                    return;
                }
                var curHero = document.getElementById('streamflix-hero-billboard');
                var bgStack = curHero && curHero.querySelector('.streamflix-hero-bg-stack');
                if (!curHero || !bgStack || curHero.getAttribute('data-hero-item') !== targetId) {
                    return;
                }

                if (desc.kind === 'youtube' && desc.youtubeId) {
                    ensureHeroYouTubeMessageListener();
                    var wrap = document.createElement('div');
                    wrap.className = 'bfx-hero-yt-wrap';
                    var ifr = document.createElement('iframe');
                    ifr.className = 'bfx-hero-yt-iframe';
                    ifr.setAttribute('data-target-item', targetId);
                    ifr.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                    ifr.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture');
                    ifr.setAttribute('tabindex', '-1');
                    ifr.setAttribute('aria-hidden', 'true');
                    ifr.setAttribute('title', (desc.title || item.Name || 'Trailer') + ' Preview');
                    ifr.src = buildYouTubeRelaySrc(desc.youtubeId, { autoplay: true, mute: true, controls: false, startSeconds: 10, hero: true });
                    activeHeroYtIframe = ifr;
                    wrap.appendChild(ifr);
                    bgStack.appendChild(wrap);
                    heroYtWatchdogTimer = setTimeout(function () {
                        heroYtWatchdogTimer = null;
                        if (activeHeroYtIframe === ifr && !state.heroVideoActive) {
                            stopHeroVideoPreview(true);
                            onHeroTrailerUnavailableForSlide();
                        }
                    }, 3500);
                    return;
                }

                if (desc.kind === 'local' && desc.localTrailerId) {
                    var streamUrl = apiBase() + '/Videos/' + encodeURIComponent(desc.localTrailerId) + '/stream?static=true&api_key=' + encodeURIComponent(auth.token);
                    var vid = document.createElement('video');
                    vid.className = 'bfx-hero-preview-video';
                    var shouldStartMuted = isHeroPreviewCurrentlyMuted();
                    vid.muted = true;
                    vid.volume = 0;
                    vid.playsInline = true;
                    vid.setAttribute('playsinline', '');
                    vid.setAttribute('webkit-playsinline', '');
                    vid.preload = 'metadata';
                    vid.src = streamUrl;

                    var onEnded = function () {
                        if (state.heroVideoItemId === targetId) {
                            onHeroTrailerEndedEarlyForSlide();
                        }
                    };
                    var onErr = function () {
                        stopHeroVideoPreview(true);
                        onHeroTrailerUnavailableForSlide();
                    };
                    vid.addEventListener('playing', function () {
                        if (curHero.getAttribute('data-hero-item') !== targetId || heroHardPaused()) {
                            stopHeroVideoPreview(false);
                            return;
                        }
                        var firstStart = !state.heroVideoActive;
                        if (firstStart) {
                            onHeroTrailerStartedForSlide(targetId);
                        }
                        vid.classList.add('is-playing');
                        curHero.classList.add('is-video-playing');
                        if (!shouldStartMuted && isHeroTrailerAudioAllowed() && !heroFadeOutTimer && firstStart) {
                            vid.volume = 0;
                            vid.muted = false;
                            fadeHeroTrailerVolume(0, 100, 420);
                        } else {
                            vid.muted = true;
                        }
                        syncHeroMuteButtonDom();
                        scheduleHeroPreviewPlayCap(targetId);
                    });
                    vid.addEventListener('ended', onEnded);
                    vid.addEventListener('error', onErr);

                    bgStack.appendChild(vid);
                    var playPromise = vid.play();
                    if (playPromise && typeof playPromise.catch === 'function') {
                        playPromise.catch(function () {
                            stopHeroVideoPreview(true);
                            onHeroTrailerUnavailableForSlide();
                        });
                    }
                }
            });
        }, HERO_LEAD_IN_MS);
    }

    function applyHeroAmbient(url) {
        sampleAmbientColor(url, function (css) {
            var hub = document.getElementById('streamflix-cinema-hub');
            var stack = document.querySelector('#streamflix-hero-billboard .streamflix-hero-bg-stack');
            if (hub && stack && stack.getAttribute('data-src') === url) {
                hub.style.setProperty('--bfx-ambient', css);
            }
        });
    }
