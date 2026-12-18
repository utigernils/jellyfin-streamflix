/* StreamFlix Client (08b) — Live Search, Search Page, Seerr Search & Hub Card Renderers */
    function abortPendingSearchRequests() {
        if (state.seerrSearchAbort) {
            try { state.seerrSearchAbort.abort(); } catch (eAb1) {}
            state.seerrSearchAbort = null;
        }
        if (state.seerrLocalAbort) {
            try { state.seerrLocalAbort.abort(); } catch (eAb2) {}
            state.seerrLocalAbort = null;
        }
        if (state.searchPeopleAbort) {
            try { state.searchPeopleAbort.abort(); } catch (eAb3) {}
            state.searchPeopleAbort = null;
        }
    }

    function cancelPendingSearch() {
        if (state.searchDebounce) {
            clearTimeout(state.searchDebounce);
            state.searchDebounce = null;
        }
        abortPendingSearchRequests();
        state.searchSeq = (state.searchSeq || 0) + 1;
        state.searchLocalLoading = false;
        state.seerrSearchLoading = false;
    }

    function isSearchPageActive() {
        return Boolean(
            state.mobileSearchOpen
            || (state.searchQuery && String(state.searchQuery).trim())
            || state.searchGenreFilter
        );
    }

    function closeSearchPage(skipRender) {
        cancelPendingSearch();
        state.mobileSearchOpen = false;
        state.searchQuery = '';
        state.searchTypeFilter = 'all';
        state.searchGenreFilter = '';
        state.searchResults = null;
        state.searchPeopleResults = null;
        state.seerrSearchResults = null;
        state.searchLocalLoading = false;
        state.seerrSearchLoading = false;
        if (document.body) {
            document.body.classList.remove('bfx-mobile-search-focused', 'bfx-search-page-open');
        }
        if (!skipRender) {
            renderCinemaHubContents();
            if (typeof syncMobileDockState === 'function') {
                syncMobileDockState();
            }
        }
    }

    function openSearchPage(initialQuery, shouldFocus) {
        var nextQ = typeof initialQuery === 'string' ? initialQuery : state.searchQuery;
        state.mobileSearchOpen = true;
        state.browseFilter = null;
        state.libraryBrowser = null;
        if (typeof initialQuery === 'string') {
            state.searchQuery = nextQ;
            state.searchGenreFilter = '';
        }
        if (!isOnHomeRoute()) {
            window.location.hash = '#/home';
            setTimeout(function () {
                ensureCinemaHubMounted();
                if (state.searchQuery && String(state.searchQuery).trim()) {
                    previewInstantLocalSearch(state.searchQuery);
                    runLiveSearch(state.searchQuery);
                } else {
                    renderCinemaHubContents();
                }
                if (typeof syncMobileDockState === 'function') {
                    syncMobileDockState();
                }
                try { window.scrollTo(0, 0); } catch (eScr0) {}
                if (shouldFocus !== false) {
                    var spInLater = document.getElementById('streamflix-search-page-input');
                    if (spInLater) {
                        try { spInLater.focus(); } catch (eF0) {}
                    }
                }
            }, 35);
            return;
        }
        ensureCinemaHubMounted();
        if (state.searchQuery && String(state.searchQuery).trim()) {
            previewInstantLocalSearch(state.searchQuery);
            runLiveSearch(state.searchQuery);
        } else {
            renderCinemaHubContents();
        }
        if (typeof syncMobileDockState === 'function') {
            syncMobileDockState();
        }
        try { window.scrollTo(0, 0); } catch (eScr1) {}
        if (shouldFocus !== false) {
            var spIn = document.getElementById('streamflix-search-page-input');
            if (spIn) {
                try {
                    spIn.focus();
                    var len = spIn.value ? spIn.value.length : 0;
                    if (spIn.setSelectionRange) {
                        spIn.setSelectionRange(len, len);
                    }
                } catch (eF1) {}
            }
        }
    }

    function getRecentSearchStorageKey() {
        var pid = (state.activeProfile && state.activeProfile.id)
            || getActiveUserId()
            || 'default';
        return RECENT_SEARCHES_PREFIX + String(pid).replace(/[^a-zA-Z0-9_-]/g, '');
    }

    function getRecentSearches() {
        var list = loadJson(getRecentSearchStorageKey(), []);
        if (!Array.isArray(list)) {
            return [];
        }
        return list.filter(function (q) {
            return typeof q === 'string' && q.trim().length >= 2 && q.trim().length <= 60;
        }).slice(0, 8);
    }

    function saveRecentSearch(rawQuery) {
        var clean = String(rawQuery || '').trim();
        if (clean.length < 2 || clean.length > 60) {
            return;
        }
        var cur = getRecentSearches().filter(function (existing) {
            return existing.toLowerCase() !== clean.toLowerCase();
        });
        cur.unshift(clean);
        saveJson(getRecentSearchStorageKey(), cur.slice(0, 8));
    }

    function removeRecentSearch(rawQuery) {
        var clean = String(rawQuery || '').trim().toLowerCase();
        var next = getRecentSearches().filter(function (existing) {
            return existing.toLowerCase() !== clean;
        });
        saveJson(getRecentSearchStorageKey(), next);
    }

    function clearRecentSearches() {
        saveJson(getRecentSearchStorageKey(), []);
    }

    function normalizeSearchText(str) {
        var s = String(str == null ? '' : str).toLowerCase();
        if (s && typeof s.normalize === 'function') {
            try {
                s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            } catch (eNfd) {}
        }
        return s.replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
    }

    function scoreSearchCandidate(it, rawQuery) {
        if (!it || !it.Id) {
            return 0;
        }
        var qNorm = normalizeSearchText(rawQuery);
        if (!qNorm) {
            return 0;
        }
        var qCompact = qNorm.replace(/\s+/g, '');
        var qTokens = qNorm.split(' ').filter(Boolean);

        var nameNorm = normalizeSearchText(it.Name);
        var nameCompact = nameNorm.replace(/\s+/g, '');
        var origNorm = normalizeSearchText(it.OriginalTitle);
        var origCompact = origNorm.replace(/\s+/g, '');
        var sortNorm = normalizeSearchText(it.SortName);
        var yearStr = it.ProductionYear ? String(it.ProductionYear) : '';
        var chNumRaw = (it.Type === 'TvChannel' && (it.Number || it.ChannelNumber)) ? String(it.Number || it.ChannelNumber).trim().toLowerCase() : '';
        var chNumNorm = chNumRaw ? normalizeSearchText(chNumRaw) : '';
        var curProgNorm = (it.Type === 'TvChannel' && it.CurrentProgram && it.CurrentProgram.Name) ? normalizeSearchText(it.CurrentProgram.Name) : '';
        var genresNorm = Array.isArray(it.Genres) ? normalizeSearchText(it.Genres.join(' ')) : '';
        var overviewNorm = (qNorm.length >= 3 && it.Overview) ? normalizeSearchText(it.Overview) : '';

        var rawTrimLow = String(rawQuery == null ? '' : rawQuery).trim().toLowerCase();
        var score = 0;
        if (nameNorm === qNorm || (origNorm && origNorm === qNorm)) {
            score = 1000;
        } else if (qCompact.length >= 2 && (nameCompact === qCompact || (origCompact && origCompact === qCompact))) {
            score = 960;
        } else if (chNumRaw && (chNumRaw === rawTrimLow || (chNumNorm && chNumNorm === qNorm))) {
            score = 920;
        } else if (nameNorm.indexOf(qNorm) === 0 || (origNorm && origNorm.indexOf(qNorm) === 0) || (sortNorm && sortNorm.indexOf(qNorm) === 0)) {
            score = 780;
        } else if (qCompact.length >= 3 && (nameCompact.indexOf(qCompact) === 0 || (origCompact && origCompact.indexOf(qCompact) === 0))) {
            score = 730;
        } else if ((' ' + nameNorm).indexOf(' ' + qNorm) !== -1 || (origNorm && (' ' + origNorm).indexOf(' ' + qNorm) !== -1)) {
            score = 590;
        } else if (qTokens.length > 1 && qTokens.every(function (tk) { return nameNorm.indexOf(tk) !== -1 || (origNorm && origNorm.indexOf(tk) !== -1); })) {
            score = 480;
        } else if (curProgNorm && (curProgNorm === qNorm || curProgNorm.indexOf(qNorm) === 0 || (' ' + curProgNorm).indexOf(' ' + qNorm) !== -1)) {
            score = 440;
        } else if (nameNorm.indexOf(qNorm) !== -1 || (origNorm && origNorm.indexOf(qNorm) !== -1)) {
            score = 360;
        } else if (qCompact.length >= 3 && (nameCompact.indexOf(qCompact) !== -1 || (origCompact && origCompact.indexOf(qCompact) !== -1))) {
            score = 330;
        } else if (curProgNorm && qNorm.length >= 3 && curProgNorm.indexOf(qNorm) !== -1) {
            score = 280;
        } else if (yearStr && yearStr === qNorm) {
            score = 260;
        } else if (qNorm.length >= 3 && genresNorm && (' ' + genresNorm).indexOf(' ' + qNorm) !== -1) {
            score = 200;
        } else if (qTokens.length >= 1 && qNorm.length >= 3 && overviewNorm && qTokens.every(function (tk) { return overviewNorm.indexOf(tk) !== -1; })) {
            score = 110;
        }

        if (score <= 0) {
            return 0;
        }
        var ratingBoost = Math.min(20, (Number(it.CommunityRating) || 0) * 2);
        var lenPenalty = Math.min(18, Math.max(0, nameNorm.length - qNorm.length) * 0.25);
        return score + ratingBoost - lenPenalty;
    }

    function rankSearchItems(items, rawQuery, keepZeroScoreServerHits) {
        if (!Array.isArray(items) || !items.length) {
            return [];
        }
        var seen = {};
        var scored = [];
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            if (!it || !it.Id || it.Type === 'Episode' || it.Type === 'Season') {
                continue;
            }
            var nid = normalizeGuid(it.Id);
            if (!nid || seen[nid]) {
                continue;
            }
            seen[nid] = true;
            var sc = scoreSearchCandidate(it, rawQuery);
            if (sc <= 0 && keepZeroScoreServerHits) {
                sc = 75 - Math.min(40, i * 0.5);
            }
            if (sc > 0) {
                scored.push({ item: it, score: sc });
            }
        }
        scored.sort(function (a, b) { return b.score - a.score; });
        return scored.slice(0, 60).map(function (entry) { return entry.item; });
    }

    function mergeUniqueMediaItems(primaryList, secondaryList) {
        var out = [];
        var seen = {};
        var pushList = function (arr) {
            if (!Array.isArray(arr)) {
                return;
            }
            for (var i = 0; i < arr.length; i++) {
                var it = arr[i];
                if (!it || !it.Id) {
                    continue;
                }
                var nid = normalizeGuid(it.Id);
                if (!nid || seen[nid]) {
                    continue;
                }
                seen[nid] = true;
                out.push(it);
            }
        };
        pushList(primaryList);
        pushList(secondaryList);
        return out.slice(0, 60);
    }

    function matchHubItemsLocally(cleanQuery) {
        var q = String(cleanQuery || '').trim();
        if (!q) {
            return [];
        }
        var d = state.hubData || {};
        var liveTvOn = typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile();
        var cachedList = [];
        if (state.itemCache && typeof state.itemCache === 'object') {
            Object.keys(state.itemCache).forEach(function (k) {
                var cit = state.itemCache[k];
                if (cit && cit.Id && (cit.Type === 'Movie' || cit.Type === 'Series' || cit.Type === 'BoxSet' || cit.Type === 'Video' || (liveTvOn && cit.Type === 'TvChannel'))) {
                    cachedList.push(cit);
                }
            });
        }
        var pool = [].concat(
            d.allMovies || [],
            d.allSeries || [],
            d.collectionsItems || [],
            d.rawHeroItems || [],
            d.rawTop10Items || [],
            d.favoriteItems || [],
            (liveTvOn && state.liveTvData && Array.isArray(state.liveTvData.channels)) ? state.liveTvData.channels : [],
            cachedList
        );
        var ranked = rankSearchItems(pool, q, false);
        return typeof filterItemsForKidsMode === 'function' ? filterItemsForKidsMode(ranked) : ranked;
    }

    function fetchLocalSearchItems(uid, cleanQuery, fields, signal) {
        var reqOpts = signal ? { signal: signal } : {};
        var liveTvOn = typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile();
        if (liveTvOn && (!state.liveTvData || !state.liveTvData.loaded) && typeof ensureLiveTvHubDataLoaded === 'function') {
            ensureLiveTvHubDataLoaded(false);
        }
        var itemTypes = liveTvOn ? 'Movie,Series,BoxSet,Video,TvChannel' : 'Movie,Series,BoxSet,Video';
        var qs = 'SearchTerm=' + encodeURIComponent(cleanQuery)
            + '&IncludeItemTypes=' + itemTypes + '&Recursive=true&Limit=60&Fields=' + fields + (liveTvOn ? ',ChannelInfo' : '');

        return apiFetch('/Users/' + uid + '/Items?' + qs, reqOpts)
            .then(function (r1) {
                if (r1 && Array.isArray(r1.Items)) {
                    return r1.Items;
                }
                return [];
            })
            .catch(function (err) {
                if (err && err.name === 'AbortError') {
                    throw err;
                }
                return apiFetch('/Items?userId=' + uid + '&' + qs, reqOpts)
                    .then(function (rFallback) {
                        return (rFallback && Array.isArray(rFallback.Items)) ? rFallback.Items : [];
                    });
            });
    }

    function fetchSearchPeople(uid, cleanQuery, signal) {
        if (!cleanQuery || cleanQuery.length < 2) {
            return Promise.resolve([]);
        }
        if (typeof isKidsProfileActive === 'function' && isKidsProfileActive()) {
            return Promise.resolve([]);
        }
        var reqOpts = signal ? { signal: signal } : {};
        return apiFetch('/Persons?searchTerm=' + encodeURIComponent(cleanQuery) + '&limit=8&userId=' + uid, reqOpts)
            .then(function (res) {
                return (res && Array.isArray(res.Items)) ? res.Items : [];
            })
            .catch(function (err) {
                if (err && err.name === 'AbortError') {
                    throw err;
                }
                return [];
            });
    }

    function previewInstantLocalSearch(rawQuery) {
        abortPendingSearchRequests();
        var clean = String(rawQuery || '').trim();
        if (!clean) {
            state.searchResults = null;
            state.searchPeopleResults = null;
            state.seerrSearchResults = null;
            state.searchLocalLoading = false;
            state.seerrSearchLoading = false;
            renderCinemaHubContents();
            return;
        }
        state.mobileSearchOpen = true;
        state.searchGenreFilter = '';
        state.searchResults = matchHubItemsLocally(clean);
        state.searchPeopleResults = null;
        state.seerrSearchResults = null;
        state.searchLocalLoading = true;
        state.seerrSearchLoading = Boolean(isCurrentProfileSeerrAllowed() && clean.length >= 2);
        renderCinemaHubContents();
    }

    function runLiveSearch(query) {
        var auth = getJellyfinAuthContext();
        if (!auth.userId || !auth.token) {
            return;
        }
        abortPendingSearchRequests();
        var seq = (state.searchSeq = (state.searchSeq || 0) + 1);
        var clean = (query || '').trim();
        if (!clean) {
            state.searchResults = null;
            state.searchPeopleResults = null;
            state.seerrSearchResults = null;
            state.searchLocalLoading = false;
            state.seerrSearchLoading = false;
            renderCinemaHubContents();
            return;
        }

        state.mobileSearchOpen = true;
        state.searchGenreFilter = '';
        var instantLocal = matchHubItemsLocally(clean);
        if (!Array.isArray(state.searchResults) || instantLocal.length > 0) {
            state.searchResults = rankSearchItems(mergeUniqueMediaItems(instantLocal, state.searchResults || []), clean, true);
        }

        var uid = encodeURIComponent(auth.userId);
        var fields = 'Overview,Genres,PrimaryImageAspectRatio';
        var seerrAllowed = isCurrentProfileSeerrAllowed() && clean.length >= 2;
        state.searchLocalLoading = true;
        state.seerrSearchLoading = seerrAllowed;
        if (!seerrAllowed) {
            state.seerrSearchResults = null;
        }

        var localAbort = typeof AbortController === 'function' ? new AbortController() : null;
        state.seerrLocalAbort = localAbort;
        fetchLocalSearchItems(uid, clean, fields, localAbort ? localAbort.signal : null)
            .then(function (rawHits) {
                if (state.searchSeq !== seq) {
                    return;
                }
                state.searchLocalLoading = false;
                var filteredHits = typeof filterItemsForKidsMode === 'function' ? filterItemsForKidsMode(rawHits || []) : (rawHits || []);
                var latestLocal = matchHubItemsLocally(clean);
                state.searchResults = rankSearchItems(mergeUniqueMediaItems(filteredHits, latestLocal), clean, true);
                renderCinemaHubContents();
            })
            .catch(function (err) {
                if ((err && err.name === 'AbortError') || state.searchSeq !== seq) {
                    return;
                }
                state.searchLocalLoading = false;
                state.searchResults = rankSearchItems(mergeUniqueMediaItems(state.searchResults || [], matchHubItemsLocally(clean)), clean, true);
                renderCinemaHubContents();
            });

        if (clean.length >= 2) {
            var peopleAbort = typeof AbortController === 'function' ? new AbortController() : null;
            state.searchPeopleAbort = peopleAbort;
            fetchSearchPeople(uid, clean, peopleAbort ? peopleAbort.signal : null)
                .then(function (peopleHits) {
                    if (state.searchSeq !== seq) {
                        return;
                    }
                    state.searchPeopleAbort = null;
                    state.searchPeopleResults = (peopleHits || []).filter(function (p) { return p && p.Name; }).slice(0, 8);
                    renderCinemaHubContents();
                })
                .catch(function () {});
        } else {
            state.searchPeopleResults = null;
        }

        if (seerrAllowed) {
            var pid = (state.activeProfile && state.activeProfile.id) || '';
            var seerrAbort = typeof AbortController === 'function' ? new AbortController() : null;
            state.seerrSearchAbort = seerrAbort;
            apiFetch(
                '/StreamFlix/Seerr/Search?query=' + encodeURIComponent(clean) + '&profileId=' + encodeURIComponent(pid),
                seerrAbort ? { signal: seerrAbort.signal } : {}
            )
                .then(function (sRes) {
                    if (state.searchSeq !== seq) {
                        return;
                    }
                    state.seerrSearchAbort = null;
                    state.seerrSearchLoading = false;
                    var rawSeerr = (sRes && Array.isArray(sRes.results)) ? sRes.results : [];
                    state.seerrSearchResults = rawSeerr;

                    var existingLocalMap = {};
                    (state.searchResults || []).forEach(function (li) {
                        if (li && li.Id) {
                            existingLocalMap[normalizeGuid(li.Id)] = true;
                        }
                    });
                    var missingJfIds = [];
                    rawSeerr.forEach(function (sItem) {
                        if (sItem && sItem.jellyfinMediaId) {
                            var normJf = normalizeGuid(sItem.jellyfinMediaId);
                            if (normJf && !existingLocalMap[normJf]) {
                                existingLocalMap[normJf] = true;
                                var cachedHit = findCachedItemById(sItem.jellyfinMediaId);
                                if (cachedHit && cachedHit.Id && cachedHit.Name) {
                                    var allowedCached = typeof filterItemsForKidsMode === 'function'
                                        ? filterItemsForKidsMode([cachedHit])
                                        : [cachedHit];
                                    if (allowedCached.length > 0) {
                                        state.searchResults = rankSearchItems(mergeUniqueMediaItems(state.searchResults || [], allowedCached), clean, true);
                                    }
                                } else if (missingJfIds.length < 4) {
                                    missingJfIds.push(sItem.jellyfinMediaId);
                                }
                            }
                        }
                    });

                    renderCinemaHubContents();

                    if (missingJfIds.length > 0) {
                        Promise.all(missingJfIds.map(function (mId) {
                            return fetchFullItemDetails(mId).catch(function () { return null; });
                        })).then(function (fetchedItems) {
                            if (state.searchSeq !== seq) {
                                return;
                            }
                            var validFetched = (fetchedItems || []).filter(function (x) {
                                return x && x.Id && x.Name && x.Type !== 'Episode' && x.Type !== 'Season';
                            });
                            if (typeof filterItemsForKidsMode === 'function') {
                                validFetched = filterItemsForKidsMode(validFetched);
                            }
                            if (validFetched.length > 0) {
                                state.searchResults = rankSearchItems(mergeUniqueMediaItems(state.searchResults || [], validFetched), clean, true);
                                renderCinemaHubContents();
                            }
                        });
                    }
                })
                .catch(function (err) {
                    if ((err && err.name === 'AbortError') || state.searchSeq !== seq) {
                        return;
                    }
                    state.seerrSearchAbort = null;
                    state.seerrSearchLoading = false;
                    state.seerrSearchResults = [];
                    renderCinemaHubContents();
                });
        }
    }

    function filterDeduplicatedSeerrResults(seerrList, localSearchList) {
        if (!Array.isArray(seerrList) || !seerrList.length) {
            return [];
        }
        var localIds = {};
        var localTitleKeys = {};
        var localMovieTitles = {};
        var d = state.hubData || {};
        [].concat(localSearchList || [], d.allMovies || [], d.allSeries || []).forEach(function (it) {
            if (!it) {
                return;
            }
            if (it.Id) {
                localIds[normalizeGuid(it.Id)] = it.Type || '';
            }
            var lowName = String(it.Name || '').trim().toLowerCase();
            var tKey = lowName + '|' + (it.ProductionYear || '');
            if (lowName) {
                localTitleKeys[tKey] = it.Type || '';
                if (it.Type === 'Movie') {
                    localMovieTitles[lowName] = it.ProductionYear || true;
                }
            }
        });
        return seerrList.filter(function (s) {
            if (!s || !s.tmdbId || !s.title) {
                return false;
            }
            var st = Number(s.mediaStatus) || 1;
            if (st === 7) {
                st = 1;
            }
            var isPartialTv = s.mediaType === 'tv' && st === 4;
            if (isPartialTv) {
                return true;
            }
            if (st === 5 || st === 6) {
                return false;
            }
            if (s.jellyfinMediaId && localIds[normalizeGuid(s.jellyfinMediaId)]) {
                return false;
            }
            var lowTitle = String(s.title || '').trim().toLowerCase();
            var sKey = lowTitle + '|' + (s.year || '');
            if (localTitleKeys[sKey]) {
                return false;
            }
            if (s.mediaType === 'movie' && !s.year && localMovieTitles[lowTitle]) {
                return false;
            }
            return true;
        });
    }

    function buildSeerrCardHtml(sItem) {
        var posterUrl = (typeof sItem.posterUrl === 'string' && /^https:\/\//i.test(sItem.posterUrl.trim())) ? sItem.posterUrl.trim() : '';
        var rawSt = Number(sItem.mediaStatus) || 1;
        var status = rawSt === 7 ? 1 : rawSt;
        var rawDl = (typeof sItem.downloadProgress === 'number' && !isNaN(sItem.downloadProgress))
            ? Math.max(0, Math.min(100, Math.round(sItem.downloadProgress)))
            : null;
        var customLbl = typeof sItem.statusLabel === 'string' ? sItem.statusLabel.trim() : '';
        var isDownloading = rawDl !== null || /^downloading/i.test(customLbl);
        var isPending = status === 2 || status === 3 || isDownloading;
        var isPartial = status === 4;
        var isTv = String(sItem.mediaType || '').toLowerCase() === 'tv';
        var key = (isTv ? 'tv' : 'movie') + ':' + sItem.tmdbId;
        var isSubmitting = Boolean(state.seerrSubmittingMap && state.seerrSubmittingMap[key]);

        var statusCls = isDownloading
            ? 'is-downloading'
            : (status === 3 ? 'is-processing' : (status === 2 ? 'is-pending' : (isPartial ? 'is-partial' : 'is-requestable')));

        var cornerTitle = isDownloading
            ? (customLbl || (rawDl !== null && rawDl > 0 ? ('Downloading · ' + rawDl + '%') : 'Downloading via Seerr'))
            : (status === 3
                ? 'Processing in Seerr'
                : (status === 2
                    ? 'Requested in Seerr'
                    : (isPartial ? 'Partially Available · Request Seasons via Seerr' : 'Available to Request via Seerr')));

        var cornerIcon = isDownloading
            ? icon('download')
            : (isPending ? icon('clock') : icon('seerrIcon'));

        var ctaAct = (!isTv && status === 1 && !isPending) ? 'quick-request' : 'open-modal';
        var ctaInner = isSubmitting
            ? '<span class="bfx-qbtn-mini-spin"></span><span>Sending…</span>'
            : (isDownloading
                ? (icon('download') + '<span>' + (rawDl !== null && rawDl > 0 ? (rawDl + '%') : 'Downloading') + '</span>')
                : (isPending
                    ? (icon('check') + '<span>Requested</span>')
                    : (icon('plus') + '<span>' + (isTv && isPartial ? 'Seasons' : 'Request') + '</span>')));

        var ctaTitle = isSubmitting
            ? 'Submitting request to Seerr…'
            : (isPending
                ? (cornerTitle + ' — click for details')
                : (isTv ? 'Choose seasons to request' : '1-click request via Seerr'));

        var subTagText = isDownloading
            ? (rawDl !== null && rawDl > 0 ? ('DL ' + rawDl + '%') : 'Downloading')
            : (isPending ? 'Requested' : (isPartial ? 'Partial' : 'Request'));

        var typeLabel = isTv ? 'Series' : 'Movie';
        var metaText = [sItem.year ? String(sItem.year) : '', typeLabel].filter(Boolean).join(' · ');
        var rating = sItem.rating ? Number(sItem.rating).toFixed(1) : '';
        var subLeft = [sItem.year ? String(sItem.year) : '', isTv ? 'TV' : 'Movie'].filter(Boolean).join(' · ');

        return ''
            + '<div class="streamflix-poster-card bfx-seerr-card" data-seerr-key="' + escapeHtml(key) + '" tabindex="0" role="button" aria-label="' + escapeHtml(sItem.title + ' (' + cornerTitle + ')') + '">'
            + '  <div class="streamflix-poster-img-wrap">'
            + '    <div class="streamflix-card-fallback">' + escapeHtml(sItem.title) + '</div>'
            + (posterUrl
                ? '    <img class="streamflix-poster-img" loading="lazy" decoding="async" src="' + escapeHtml(posterUrl) + '" referrerpolicy="no-referrer" alt="" data-bfx-img="fade" />'
                : '')
            + '    <span class="bfx-seerr-icon-badge ' + statusCls + '" title="' + escapeHtml(cornerTitle) + '" aria-label="' + escapeHtml(cornerTitle) + '">' + cornerIcon + '</span>'
            + (rawDl !== null && rawDl > 0
                ? '    <div class="bfx-seerr-card-dl"><div class="streamflix-progress-fill" style="width:' + rawDl + '%;"></div></div>'
                : '')
            + '    <div class="streamflix-card-hover-overlay">'
            + '      <div class="streamflix-card-info">'
            + '        <div class="streamflix-card-title">' + escapeHtml(sItem.title) + '</div>'
            + '        <div class="streamflix-card-meta">'
            + (rating ? '<span class="streamflix-card-rating">' + icon('star') + escapeHtml(rating) + '</span>' : '')
            + '<span>' + escapeHtml(metaText) + '</span></div>'
            + (sItem.overview ? '<div class="bfx-seerr-overview">' + escapeHtml(sItem.overview) + '</div>' : '')
            + '      </div>'
            + '      <div class="streamflix-card-quick-btns bfx-seerr-quick-btns">'
            + '        <button type="button" class="bfx-seerr-card-cta ' + statusCls + (isSubmitting ? ' is-busy' : '') + '" data-seerr-act="' + ctaAct + '" title="' + escapeHtml(ctaTitle) + '" aria-label="' + escapeHtml(ctaTitle) + '"' + (isSubmitting ? ' disabled' : '') + '>' + ctaInner + '</button>'
            + '        <button type="button" class="streamflix-qbtn streamflix-qbtn-end" data-seerr-act="open-modal" title="Details &amp; Options" aria-label="Details">' + icon('chevronDown') + '</button>'
            + '      </div>'
            + '    </div>'
            + '  </div>'
            + '  <div class="streamflix-poster-footer">'
            + '    <div class="streamflix-poster-name">' + escapeHtml(sItem.title) + '</div>'
            + '    <div class="streamflix-poster-sub"><span>' + escapeHtml(subLeft) + '</span><span class="bfx-seerr-sub-tag ' + statusCls + '">' + escapeHtml(subTagText) + '</span></div>'
            + '  </div>'
            + '</div>';
    }

    function bindSingleSeerrCard(card, sItem) {
        if (!card || !sItem || card.__bfxSeerrBound) {
            return;
        }
        card.__bfxSeerrBound = true;
        card.addEventListener('click', function (ev) {
            ev.stopPropagation();
            var actBtn = ev.target && ev.target.closest ? ev.target.closest('[data-seerr-act]') : null;
            var act = actBtn ? actBtn.getAttribute('data-seerr-act') : 'open-modal';
            if (act === 'quick-request' && typeof quickRequestSeerrMovie === 'function') {
                ev.preventDefault();
                quickRequestSeerrMovie(sItem);
                return;
            }
            openSeerrRequestModal(sItem);
        });
        card.addEventListener('keydown', function (ev) {
            if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === card) {
                ev.preventDefault();
                openSeerrRequestModal(sItem);
            }
        });
    }

    function refreshSingleSeerrCardDom(tmdbId, isTv) {
        var key = (isTv ? 'tv' : 'movie') + ':' + Number(tmdbId);
        var matchItem = null;
        (state.seerrSearchResults || []).forEach(function (s) {
            if (s && Number(s.tmdbId) === Number(tmdbId) && (String(s.mediaType || '').toLowerCase() === 'tv') === Boolean(isTv)) {
                matchItem = s;
            }
        });
        if (!matchItem) {
            matchItem = findSeerrDiscoverItem(tmdbId, isTv);
        }
        if (!matchItem) {
            return false;
        }
        var existingCards = document.querySelectorAll('[data-seerr-key="' + key + '"]');
        if (!existingCards || !existingCards.length) {
            return false;
        }
        Array.prototype.forEach.call(existingCards, function (oldCard) {
            var parent = oldCard.parentNode;
            if (!parent) {
                return;
            }
            var wrap = document.createElement('div');
            wrap.innerHTML = buildSeerrCardHtml(matchItem);
            var freshCard = wrap.firstElementChild;
            if (freshCard) {
                parent.replaceChild(freshCard, oldCard);
                bindSingleSeerrCard(freshCard, matchItem);
                hydrateCompleteImages(freshCard);
            }
        });
        return true;
    }

    function collectSearchGenres(limit) {
        var d = state.hubData || {};
        var pool = [].concat(d.allMovies || [], d.allSeries || []);
        var counts = {};
        var seenItem = {};
        for (var i = 0; i < pool.length; i++) {
            var it = pool[i];
            if (!it || !it.Id || !Array.isArray(it.Genres)) {
                continue;
            }
            var nid = normalizeGuid(it.Id);
            if (seenItem[nid]) {
                continue;
            }
            seenItem[nid] = true;
            for (var g = 0; g < it.Genres.length; g++) {
                var gName = String(it.Genres[g] || '').trim();
                if (!gName) {
                    continue;
                }
                counts[gName] = (counts[gName] || 0) + 1;
            }
        }
        var sorted = Object.keys(counts).sort(function (a, b) {
            return counts[b] - counts[a];
        });
        return sorted.slice(0, limit || 14).map(function (name) {
            return { name: name, count: counts[name] };
        });
    }

    function getGenreFilteredPool(genreName) {
        var target = String(genreName || '').trim().toLowerCase();
        if (!target) {
            return [];
        }
        var d = state.hubData || {};
        var pool = dedupeMediaItems([].concat(d.allMovies || [], d.allSeries || []));
        var matched = pool.filter(function (it) {
            return it && Array.isArray(it.Genres) && it.Genres.some(function (g) {
                return String(g || '').trim().toLowerCase() === target;
            });
        });
        matched.sort(function (a, b) {
            return (Number(b.CommunityRating) || 0) - (Number(a.CommunityRating) || 0);
        });
        return typeof filterItemsForKidsMode === 'function' ? filterItemsForKidsMode(matched) : matched;
    }

    function getSearchPageStats() {
        var seerrOk = isCurrentProfileSeerrAllowed();
        var liveTvOn = typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile();
        var hasQuery = Boolean(state.searchQuery && String(state.searchQuery).trim());
        var rawLocal = hasQuery
            ? (Array.isArray(state.searchResults) ? state.searchResults : [])
            : (state.searchGenreFilter ? getGenreFilteredPool(state.searchGenreFilter) : []);
        var baseLocal = liveTvOn
            ? rawLocal
            : rawLocal.filter(function (it) { return it && it.Type !== 'TvChannel'; });
        var movies = baseLocal.filter(function (it) { return it && (it.Type === 'Movie' || it.Type === 'Video'); });
        var series = baseLocal.filter(function (it) { return it && it.Type === 'Series'; });
        var collections = baseLocal.filter(function (it) { return it && it.Type === 'BoxSet'; });
        var channels = liveTvOn ? baseLocal.filter(function (it) { return it && it.Type === 'TvChannel'; }) : [];
        var seerrFiltered = (seerrOk && hasQuery)
            ? filterDeduplicatedSeerrResults(state.seerrSearchResults, baseLocal)
            : [];
        return {
            seerrOk: seerrOk,
            liveTvOn: liveTvOn,
            hasQuery: hasQuery,
            baseLocal: baseLocal,
            movies: movies,
            series: series,
            collections: collections,
            channels: channels,
            seerrFiltered: seerrFiltered
        };
    }

    function buildSearchPageTabsHtml() {
        var st = getSearchPageStats();
        if (!st.hasQuery && !state.searchGenreFilter) {
            return '';
        }
        var tf = state.searchTypeFilter || 'all';
        var totalAll = st.baseLocal.length + st.seerrFiltered.length;
        var tabs = [
            { id: 'all', label: 'All', count: totalAll, show: true },
            { id: 'movie', label: 'Movies', count: st.movies.length, show: st.movies.length > 0 || tf === 'movie' },
            { id: 'series', label: 'Shows', count: st.series.length, show: st.series.length > 0 || tf === 'series' },
            { id: 'livetv', label: 'Live TV', count: st.channels.length, show: st.liveTvOn && (st.channels.length > 0 || tf === 'livetv') },
            { id: 'collection', label: 'Collections', count: st.collections.length, show: st.collections.length > 0 || tf === 'collection' },
            { id: 'request', label: 'Request', count: st.seerrFiltered.length, show: st.seerrOk && st.hasQuery && (st.seerrFiltered.length > 0 || state.seerrSearchLoading || tf === 'request') }
        ];
        if (!tabs.some(function (t) { return t.id === tf && t.show; })) {
            tf = 'all';
            state.searchTypeFilter = 'all';
        }
        var pillsHtml = tabs.filter(function (t) { return t.show; }).map(function (t) {
            var active = tf === t.id;
            return '<button type="button" class="streamflix-pill' + (active ? ' active' : '') + '" data-sp-tab="' + t.id + '">'
                + escapeHtml(t.label)
                + (t.count > 0 ? ' <span class="bfx-sp-pill-cnt">' + t.count + '</span>' : '')
                + '</button>';
        }).join('');
        var genreChip = (state.searchGenreFilter && !st.hasQuery)
            ? ('<button type="button" class="bfx-sp-active-genre" data-sp-clear-genre="1" title="Clear genre filter">'
                + '<span>' + escapeHtml(state.searchGenreFilter) + '</span>'
                + icon('close')
                + '</button>')
            : '';
        return genreChip + '<nav class="streamflix-FilterPills bfx-sp-filter-pills" aria-label="Filter results">' + pillsHtml + '</nav>';
    }

    function buildSearchPageShellHtml() {
        var seerrOk = isCurrentProfileSeerrAllowed();
        var placeholder = seerrOk ? 'Titles, actors, genres, or request…' : 'Titles, actors, genres…';
        var isBusy = Boolean(state.searchLocalLoading || state.seerrSearchLoading);
        var hasVal = Boolean(state.searchQuery && String(state.searchQuery).length > 0);
        return ''
            + '<div id="streamflix-search-page" class="bfx-search-page">'
            + '  <div class="streamflix-subnav bfx-sp-subnav">'
            + '    <div class="bfx-sp-left">'
            + '      <button type="button" id="bfx-sp-back-btn" class="streamflix-ghost-btn bfx-sp-back-btn" title="Back to Browse" aria-label="Back to Browse">'
            +          icon('chevronLeft') + '<span>Browse</span>'
            + '      </button>'
            + '      <div id="streamflix-search-page-tabs" class="bfx-sp-tabs-slot">' + buildSearchPageTabsHtml() + '</div>'
            + '    </div>'
            + '    <div class="streamflix-subnav-right bfx-sp-right">'
            + (seerrOk
                ? '      <button type="button" class="streamflix-ghost-btn bfx-sp-reqs-btn" data-open-seerr-requests="1" title="View Media Requests">' + icon('seerrIcon') + '<span>Requests</span></button>'
                : '')
            + '      <div class="streamflix-search-box bfx-sp-bar' + (hasVal ? ' has-value' : '') + '">'
            + '        <span class="streamflix-search-icon" aria-hidden="true">' + icon('search') + '</span>'
            + '        <input type="search" id="streamflix-search-page-input" class="streamflix-search-input bfx-sp-input" placeholder="' + escapeHtml(placeholder) + '" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Search" value="' + escapeHtml(state.searchQuery || '') + '" />'
            + '        <span id="bfx-sp-spinner" class="bfx-sp-spinner' + (isBusy ? ' is-visible' : '') + '" aria-hidden="true"></span>'
            + '        <button type="button" id="bfx-sp-clear-btn" class="streamflix-search-clear bfx-sp-clear-btn' + (hasVal ? ' is-visible' : '') + '" title="Clear search" aria-label="Clear search">' + icon('close') + '</button>'
            + '      </div>'
            + '    </div>'
            + '  </div>'
            + '  <div id="streamflix-search-page-body" class="streamflix-rows bfx-sp-body">' + buildSearchPageBodyHtml() + '</div>'
            + '</div>';
    }

    function buildMobileTopSearchRowHtml(item) {
        var thumb = getItemBackdropUrl(item, 480);
        var metaBits = [];
        if (item.ProductionYear) { metaBits.push(String(item.ProductionYear)); }
        if (item.Type === 'Series') { metaBits.push('Series'); } else if (item.Type === 'Movie') { metaBits.push('Movie'); }
        if (item.OfficialRating) { metaBits.push(String(item.OfficialRating)); }
        var rating = item.CommunityRating ? Number(item.CommunityRating).toFixed(1) : '';
        return ''
            + '<div class="bfx-sp-mobile-row" data-sp-rec-id="' + escapeHtml(item.Id) + '" tabindex="0" role="button" aria-label="' + escapeHtml(item.Name || 'Title') + '">'
            + '  <div class="bfx-sp-mobile-thumb">'
            + '    <img loading="lazy" decoding="async" src="' + escapeHtml(thumb) + '" alt="" data-bfx-img="fade" />'
            + '  </div>'
            + '  <div class="bfx-sp-mobile-info">'
            + '    <div class="bfx-sp-mobile-title">' + escapeHtml(item.Name || '') + '</div>'
            + '    <div class="bfx-sp-mobile-meta">'
            +        (rating ? '<span class="bfx-sp-mobile-star">' + icon('star') + escapeHtml(rating) + '</span>' : '')
            +        (metaBits.length ? '<span>' + escapeHtml(metaBits.join(' · ')) + '</span>' : '')
            + '    </div>'
            + '  </div>'
            + '  <button type="button" class="bfx-sp-mobile-play" data-sp-rec-play="' + escapeHtml(item.Id) + '" title="Play ' + escapeHtml(item.Name || '') + '" aria-label="Play ' + escapeHtml(item.Name || '') + '">' + icon('play') + '</button>'
            + '</div>';
    }

    function buildSearchDiscoveryHtml() {
        var d = state.hubData || {};
        var recents = getRecentSearches();
        var genres = collectSearchGenres(14);
        var isPhone = Boolean(document.body && document.body.classList.contains('bfx-phone-mode'));
        var popularPool = dedupeMediaItems([].concat(
            d.top10Items || [],
            d.heroItems || [],
            d.recentMovies || [],
            d.recentSeries || [],
            d.allMovies || [],
            d.allSeries || []
        )).slice(0, isPhone ? 16 : 18);

        var html = '';
        if (recents.length > 0) {
            html += ''
                + '<section class="streamflix-row bfx-sp-section">'
                + '  <div class="streamflix-row-header bfx-sp-sec-head">'
                + '    <h2 class="streamflix-row-title">Recent Searches</h2>'
                + '    <button type="button" class="bfx-sp-link-btn" data-sp-clear-recents="1">Clear</button>'
                + '  </div>'
                + '  <div class="bfx-sp-chip-wrap">'
                + recents.map(function (rq) {
                    return '<div class="bfx-sp-recent-pill">'
                        + '<button type="button" class="bfx-sp-recent-go" data-sp-recent-q="' + escapeHtml(rq) + '">' + icon('clock') + '<span>' + escapeHtml(rq) + '</span></button>'
                        + '<button type="button" class="bfx-sp-recent-del" data-sp-del-recent="' + escapeHtml(rq) + '" title="Remove" aria-label="Remove ' + escapeHtml(rq) + '">' + icon('close') + '</button>'
                        + '</div>';
                }).join('')
                + '  </div>'
                + '</section>';
        }

        if (genres.length > 0) {
            html += ''
                + '<section class="streamflix-row bfx-sp-section">'
                + '  <div class="streamflix-row-header bfx-sp-sec-head">'
                + '    <h2 class="streamflix-row-title">Genres</h2>'
                + ((d.allMovies && d.allMovies.length) + (d.allSeries && d.allSeries.length) >= 2
                    ? '    <button type="button" class="streamflix-ghost-btn bfx-btn-xs" data-sp-surprise="1">' + icon('shuffle') + '<span>Surprise Me</span></button>'
                    : '')
                + '  </div>'
                + '  <div class="bfx-sp-chip-wrap">'
                + genres.map(function (gObj) {
                    return '<button type="button" class="bfx-sp-genre-pill" data-sp-genre="' + escapeHtml(gObj.name) + '">'
                        + '<span>' + escapeHtml(gObj.name) + '</span>'
                        + '<b class="bfx-sp-pill-cnt">' + gObj.count + '</b>'
                        + '</button>';
                }).join('')
                + '  </div>'
                + '</section>';
        }

        if (popularPool.length > 0) {
            html += ''
                + '<section class="streamflix-row streamflix-row-grid bfx-sp-section">'
                + '  <div class="streamflix-row-header">'
                + '    <h2 class="streamflix-row-title">' + (isPhone ? 'Recommended Searches' : 'Popular Searches') + '</h2>'
                + '  </div>'
                + (isPhone
                    ? '  <div class="bfx-sp-mobile-list">' + popularPool.map(buildMobileTopSearchRowHtml).join('') + '</div>'
                    : '  <div class="streamflix-grid">' + popularPool.map(buildPosterCardHtml).join('') + '</div>')
                + '</section>';
        } else if (!d.loaded) {
            html += '<div class="streamflix-filter-loading"><div class="streamflix-spinner-ring"></div><span>Loading your library…</span></div>';
        }
        return html;
    }

    function buildSearchQuickMatchesHtml(cleanQ) {
        if (!cleanQ || cleanQ.length < 2) {
            return '';
        }
        var qLow = cleanQ.toLowerCase();
        var matchingGenres = collectSearchGenres(30).filter(function (g) {
            return g.name.toLowerCase().indexOf(qLow) !== -1;
        }).slice(0, 4);
        var people = Array.isArray(state.searchPeopleResults) ? state.searchPeopleResults.slice(0, 6) : [];
        if (!matchingGenres.length && !people.length) {
            return '';
        }
        var chips = '';
        matchingGenres.forEach(function (g) {
            chips += '<button type="button" class="bfx-sp-quick-pill is-genre" data-sp-genre="' + escapeHtml(g.name) + '">'
                + '<span>Genre · <strong>' + escapeHtml(g.name) + '</strong></span>'
                + '</button>';
        });
        people.forEach(function (p) {
            var hasImg = p.ImageTags && p.ImageTags.Primary;
            var imgUrl = hasImg
                ? (apiBase() + '/Items/' + encodeURIComponent(p.Id) + '/Images/Primary?maxHeight=96&quality=85')
                : '';
            var initials = String(p.Name || '?').trim().charAt(0).toUpperCase();
            chips += '<button type="button" class="bfx-sp-quick-pill is-person" data-sp-person-name="' + escapeHtml(p.Name) + '" data-sp-person-id="' + escapeHtml(p.Id || '') + '">'
                + '<span class="bfx-sp-person-ava">'
                + (imgUrl ? '<img src="' + escapeHtml(imgUrl) + '" alt="" data-bfx-img="fade" />' : escapeHtml(initials))
                + '</span>'
                + '<span>' + escapeHtml(p.Name) + '</span>'
                + '</button>';
        });
        return '<div class="bfx-sp-quick-strip" aria-label="Matching people and genres">' + chips + '</div>';
    }

    function buildSearchPageBodyHtml() {
        var cleanQ = String(state.searchQuery || '').trim();
        if (!cleanQ && !state.searchGenreFilter) {
            return buildSearchDiscoveryHtml();
        }

        var st = getSearchPageStats();
        var tf = state.searchTypeFilter || 'all';
        var visibleChannels = (st.liveTvOn && (tf === 'all' || tf === 'livetv')) ? st.channels : [];
        var visibleLocal = st.baseLocal.filter(function (it) { return it && it.Type !== 'TvChannel'; });
        if (tf === 'movie') {
            visibleLocal = st.movies;
        } else if (tf === 'series') {
            visibleLocal = st.series;
        } else if (tf === 'collection') {
            visibleLocal = st.collections;
        } else if (tf === 'livetv' || tf === 'request') {
            visibleLocal = [];
        }
        var visibleSeerr = (tf === 'all' || tf === 'request') ? st.seerrFiltered : [];

        var quickHtml = cleanQ ? buildSearchQuickMatchesHtml(cleanQ) : '';
        var hasChannels = visibleChannels.length > 0;
        var hasLocal = visibleLocal.length > 0;
        var hasSeerr = visibleSeerr.length > 0;

        if (hasChannels || hasLocal || hasSeerr) {
            var html = quickHtml;
            if (hasChannels && typeof buildLiveTvCardHtml === 'function') {
                html += ''
                    + '<section class="streamflix-row streamflix-row-grid bfx-unified-search-section" data-row-id="search-livetv">'
                    + '  <div class="streamflix-row-header bfx-unified-search-header">'
                    + '    <h2 class="streamflix-row-title">Live TV Channels<span class="streamflix-row-count">' + visibleChannels.length + '</span></h2>'
                    + '  </div>'
                    + '  <div class="bfx-ltv-grid">' + visibleChannels.map(function (ch) { return buildLiveTvCardHtml(ch, 'channel'); }).join('') + '</div>'
                    + '</section>';
            }
            if (hasLocal) {
                var secHeading = state.searchGenreFilter && !cleanQ
                    ? (escapeHtml(state.searchGenreFilter) + ' Titles')
                    : (tf === 'movie'
                        ? 'Movies'
                        : (tf === 'series'
                            ? 'TV Shows'
                            : (tf === 'collection'
                                ? 'Collections'
                                : (st.seerrOk ? 'In Your Library' : 'Top Results'))));
                html += ''
                    + '<section class="streamflix-row streamflix-row-grid bfx-unified-search-section" data-row-id="search">'
                    + '  <div class="streamflix-row-header bfx-unified-search-header">'
                    + '    <h2 class="streamflix-row-title">' + secHeading + '<span class="streamflix-row-count">' + visibleLocal.length + '</span></h2>'
                    + (st.seerrOk && !hasSeerr && st.hasQuery && state.seerrSearchLoading
                        ? '    <span class="bfx-seerr-inline-spin"><span class="bfx-mini-ring"></span><span>Checking Seerr…</span></span>'
                        : '')
                    + '  </div>'
                    + '  <div class="streamflix-grid">' + visibleLocal.map(buildPosterCardHtml).join('') + '</div>'
                    + '</section>';
            } else if (cleanQ && tf !== 'request' && !hasChannels) {
                html += ''
                    + '<div class="bfx-search-lib-note">'
                    + '  <span>Not in your library yet for <strong>“' + escapeHtml(cleanQ) + '”</strong></span>'
                    + '</div>';
            }

            if (hasSeerr) {
                html += ''
                    + '<section class="streamflix-row streamflix-row-grid bfx-seerr-search-area" data-row-id="seerr-search" aria-label="Available to Request">'
                    + '  <div class="bfx-seerr-area-header">'
                    + '    <div class="bfx-seerr-area-heading">'
                    + '      <span class="bfx-seerr-area-ico">' + icon('seerrIcon') + '</span>'
                    + '      <h3 class="bfx-seerr-area-title">Available to Request</h3>'
                    + '      <span class="streamflix-row-count">' + visibleSeerr.length + '</span>'
                    + '      <span class="bfx-seerr-area-sub">From Seerr · Not in library</span>'
                    + '    </div>'
                    + '    <div class="bfx-seerr-area-actions">'
                    + (state.seerrSearchLoading
                        ? '      <span class="bfx-seerr-inline-spin"><span class="bfx-mini-ring"></span><span>Checking…</span></span>'
                        : '')
                    + '    </div>'
                    + '  </div>'
                    + '  <div class="streamflix-grid">' + visibleSeerr.map(buildSeerrCardHtml).join('') + '</div>'
                    + '</section>';
            }
            return html;
        }

        if (state.searchLocalLoading || state.seerrSearchLoading) {
            return quickHtml + '<div class="streamflix-filter-loading"><div class="streamflix-spinner-ring"></div><span>Searching “' + escapeHtml(cleanQ) + '”…</span></div>';
        }

        var emptyHint = st.seerrOk
            ? 'No matching titles were found in your library or on Seerr.'
            : 'Check spelling, try a broader keyword, or pick a genre.';
        return quickHtml
            + buildEmptyStateHtml('search', 'No matches for “' + (cleanQ || state.searchGenreFilter) + '”', emptyHint)
            + (st.seerrOk ? '<div class="bfx-seerr-empty-reqs-wrap"><button type="button" class="streamflix-ghost-btn bfx-btn-xs" data-open-seerr-requests="1">' + iconLabel('seerrIcon', 'View Media Requests') + '</button></div>' : '');
    }

    function buildSearchRowsHtml() {
        return buildSearchPageBodyHtml();
    }

    function bindSearchPageInteractive(pageRoot) {
        if (!pageRoot) {
            return;
        }
        var tabsEl = pageRoot.querySelector('#streamflix-search-page-tabs');
        if (tabsEl) {
            Array.prototype.forEach.call(tabsEl.querySelectorAll('[data-sp-tab]'), function (btn) {
                if (btn.__bfxBound) { return; }
                btn.__bfxBound = true;
                btn.addEventListener('click', function () {
                    state.searchTypeFilter = btn.getAttribute('data-sp-tab') || 'all';
                    renderCinemaHubContents();
                });
            });
            var clrGenreBtn = tabsEl.querySelector('[data-sp-clear-genre]');
            if (clrGenreBtn && !clrGenreBtn.__bfxBound) {
                clrGenreBtn.__bfxBound = true;
                clrGenreBtn.addEventListener('click', function () {
                    state.searchGenreFilter = '';
                    state.searchTypeFilter = 'all';
                    renderCinemaHubContents();
                });
            }
        }

        var bodyEl = pageRoot.querySelector('#streamflix-search-page-body') || pageRoot;

        Array.prototype.forEach.call(bodyEl.querySelectorAll('[data-sp-recent-q]'), function (btn) {
            if (btn.__bfxBound) { return; }
            btn.__bfxBound = true;
            btn.addEventListener('click', function () {
                var q = btn.getAttribute('data-sp-recent-q') || '';
                if (!q) { return; }
                state.searchQuery = q;
                state.searchTypeFilter = 'all';
                state.searchGenreFilter = '';
                var inp = document.getElementById('streamflix-search-page-input');
                if (inp) { inp.value = q; }
                previewInstantLocalSearch(q);
                runLiveSearch(q);
            });
        });

        Array.prototype.forEach.call(bodyEl.querySelectorAll('[data-sp-del-recent]'), function (btn) {
            if (btn.__bfxBound) { return; }
            btn.__bfxBound = true;
            btn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                removeRecentSearch(btn.getAttribute('data-sp-del-recent') || '');
                renderCinemaHubContents();
            });
        });

        var clrAllRecents = bodyEl.querySelector('[data-sp-clear-recents]');
        if (clrAllRecents && !clrAllRecents.__bfxBound) {
            clrAllRecents.__bfxBound = true;
            clrAllRecents.addEventListener('click', function () {
                clearRecentSearches();
                renderCinemaHubContents();
            });
        }

        Array.prototype.forEach.call(bodyEl.querySelectorAll('[data-sp-genre]'), function (btn) {
            if (btn.__bfxBound) { return; }
            btn.__bfxBound = true;
            btn.addEventListener('click', function () {
                var g = btn.getAttribute('data-sp-genre') || '';
                if (!g) { return; }
                cancelPendingSearch();
                state.searchQuery = '';
                state.searchResults = null;
                state.seerrSearchResults = null;
                state.searchPeopleResults = null;
                state.searchTypeFilter = 'all';
                state.searchGenreFilter = g;
                var inp = document.getElementById('streamflix-search-page-input');
                if (inp) { inp.value = ''; }
                renderCinemaHubContents();
                try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (eS) { window.scrollTo(0, 0); }
            });
        });

        Array.prototype.forEach.call(bodyEl.querySelectorAll('[data-sp-person-name]'), function (btn) {
            if (btn.__bfxBound) { return; }
            btn.__bfxBound = true;
            btn.addEventListener('click', function () {
                var pName = btn.getAttribute('data-sp-person-name') || '';
                var pId = btn.getAttribute('data-sp-person-id') || '';
                if (!pName) { return; }
                if (state.searchQuery && String(state.searchQuery).trim().length >= 2) {
                    saveRecentSearch(state.searchQuery);
                }
                closeSearchPage(true);
                applyBrowseFilter({ kind: 'person', role: 'Actor', name: pName, id: pId });
            });
        });

        var surpriseLink = bodyEl.querySelector('[data-sp-surprise]');
        if (surpriseLink && !surpriseLink.__bfxBound) {
            surpriseLink.__bfxBound = true;
            surpriseLink.addEventListener('click', function () {
                if (typeof triggerSurpriseMe === 'function') {
                    triggerSurpriseMe();
                }
            });
        }

        // Bind mobile recommended rows (tap row -> Detail Modal, tap play circle -> instant playback)
        Array.prototype.forEach.call(bodyEl.querySelectorAll('[data-sp-rec-id]'), function (row) {
            if (row.__bfxBound) { return; }
            row.__bfxBound = true;
            var rid = row.getAttribute('data-sp-rec-id') || '';
            var openRecommendedDetail = function () {
                var itemObj = findCachedItemById(rid);
                if (itemObj && itemObj.Id && itemObj.Name) {
                    openHeroDetailModal(itemObj);
                } else {
                    openHeroDetailModalById(rid);
                }
            };
            row.addEventListener('click', function (ev) {
                var playBtn = ev.target && ev.target.closest ? ev.target.closest('[data-sp-rec-play]') : null;
                if (playBtn) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    var cachedForPlay = findCachedItemById(rid);
                    playItemImmediately(cachedForPlay || rid);
                    return;
                }
                openRecommendedDetail();
            });
            row.addEventListener('keydown', function (ev) {
                if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === row) {
                    ev.preventDefault();
                    openRecommendedDetail();
                }
            });
        });

        // Save recent search when user clicks any poster or Live TV card inside active search results
        if (state.searchQuery && String(state.searchQuery).trim().length >= 2) {
            Array.prototype.forEach.call(bodyEl.querySelectorAll('.streamflix-poster-card, .bfx-ltv-card'), function (card) {
                if (card.__bfxRecentHooked) { return; }
                card.__bfxRecentHooked = true;
                card.addEventListener('click', function () {
                    if (state.searchQuery && String(state.searchQuery).trim().length >= 2) {
                        saveRecentSearch(state.searchQuery);
                    }
                }, true);
            });
        }

        if (typeof bindInteractiveCardsInContainer === 'function') {
            bindInteractiveCardsInContainer(bodyEl, null, null);
        }
        bindSeerrCardsInContainer(pageRoot);
    }

    function bindSeerrCardsInContainer(containerEl) {
        if (!containerEl) {
            return;
        }
        Array.prototype.forEach.call(containerEl.querySelectorAll('[data-open-seerr-requests]'), function (btn) {
            if (btn.__bfxReqBtnBound) {
                return;
            }
            btn.__bfxReqBtnBound = true;
            btn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                openSeerrRequestsModal();
            });
        });
        var map = {};
        (state.seerrSearchResults || []).concat((state.hotTabExtra && state.hotTabExtra.seerrComingSoon) || [], getSeerrDiscoverAllItems()).forEach(function (s) {
            if (s && s.tmdbId) {
                var k = (String(s.mediaType || '').toLowerCase() === 'tv' ? 'tv' : 'movie') + ':' + s.tmdbId;
                if (!map[k]) { map[k] = s; }
            }
        });
        Array.prototype.forEach.call(containerEl.querySelectorAll('[data-seerr-key]'), function (card) {
            var key = card.getAttribute('data-seerr-key');
            var sItem = map[key];
            if (sItem) {
                bindSingleSeerrCard(card, sItem);
            }
        });
        hydrateCompleteImages(containerEl);
    }

    function buildCardQuickButtons(item, withPlayed) {
        var isFav = item.UserData && item.UserData.IsFavorite;
        var isPlayed = item.UserData && item.UserData.Played;
        return ''
            + '<div class="streamflix-card-quick-btns">'
            + '  <button type="button" class="streamflix-qbtn play" data-action="play" aria-label="Play">' + icon('play') + '</button>'
            + '  <button type="button" class="streamflix-qbtn' + (isFav ? ' active' : '') + '" data-action="fav" aria-label="' + (isFav ? 'Remove from My List' : 'Add to My List') + '">' + icon(isFav ? 'check' : 'plus') + '</button>'
            + (withPlayed ? '  <button type="button" class="streamflix-qbtn' + (isPlayed ? ' active' : '') + '" data-action="played" aria-label="' + (isPlayed ? 'Mark unwatched' : 'Mark watched') + '">' + icon('eye') + '</button>' : '')
            + '  <button type="button" class="streamflix-qbtn streamflix-qbtn-end" data-action="info" aria-label="More Info">' + icon('chevronDown') + '</button>'
            + '</div>';
    }

    function buildCardMetaText(item) {
        var parts = [];
        if (item.ProductionYear) {
            parts.push(String(item.ProductionYear));
        }
        if (item.OfficialRating) {
            parts.push(String(item.OfficialRating));
        }
        var isPhotoItem = isPhotoMediaItem(item);
        var rt = isPhotoItem ? '' : formatRuntimeTicks(item.RunTimeTicks);
        if (rt && item.Type !== 'Series') {
            parts.push(rt.trim());
        } else if (item.Type === 'Series') {
            parts.push('Series');
        } else if (item.Type === 'BoxSet') {
            parts.push('Collection');
        } else if (isPhotoItem) {
            parts.push('Photos');
        }
        return parts.join(' · ');
    }

    function buildPosterCardHtml(item) {
        if (!item || !item.Id) {
            return '';
        }
        return safeRenderBoundary('card:poster', function () {
            var posterUrl = getItemPosterUrl(item, 400);
            var year = item.ProductionYear ? String(item.ProductionYear) : '';
            var isPlayed = item.UserData && item.UserData.Played;
            var genres = Array.isArray(item.Genres) ? item.Genres.slice(0, 2).join(' · ') : '';
            var rating = item.CommunityRating ? Number(item.CommunityRating).toFixed(1) : '';
            var topRank = getTop10Rank(item && item.Id);

            return ''
                + '<div class="streamflix-poster-card" data-item-id="' + escapeHtml(item.Id) + '" tabindex="0" role="button" aria-label="' + escapeHtml((topRank ? '#' + topRank + ' ' : '') + item.Name) + '">'
                + '  <div class="streamflix-poster-img-wrap">'
                + '    <div class="streamflix-card-fallback">' + escapeHtml(item.Name) + '</div>'
                + (posterUrl ? '    <img class="streamflix-poster-img" loading="lazy" src="' + escapeHtml(posterUrl) + '" alt="" data-bfx-img="fade" />' : '')
                + (topRank
                    ? (areTop10RankBadgesEnabled() ? '<span class="streamflix-top10-rank-badge" title="Ranked #' + topRank + ' in Top 10">#' + topRank + '</span>' : '')
                    : (isRecentlyAdded(item) ? '<span class="streamflix-card-flag">New</span>' : ''))
                + (isPlayed ? '<span class="streamflix-card-watched" title="Watched">' + icon('check') + '</span>' : '')
                + '    <div class="streamflix-card-hover-overlay">'
                + '      <div class="streamflix-card-info">'
                + '        <div class="streamflix-card-title">' + escapeHtml(item.Name) + '</div>'
                + '        <div class="streamflix-card-meta">'
                + (rating ? '<span class="streamflix-card-rating">' + icon('star') + escapeHtml(rating) + '</span>' : '')
                + '<span>' + escapeHtml(buildCardMetaText(item)) + '</span></div>'
                + (genres ? '<div class="streamflix-card-genres">' + escapeHtml(genres) + '</div>' : '')
                + '      </div>'
                + buildCardQuickButtons(item, true)
                + '    </div>'
                + '  </div>'
                + '  <div class="streamflix-poster-footer">'
                + '    <div class="streamflix-poster-name">' + escapeHtml(item.Name) + '</div>'
                + '    <div class="streamflix-poster-sub"><span>' + escapeHtml(year) + '</span>' + (rating ? '<span class="streamflix-card-rating">' + icon('star') + escapeHtml(rating) + '</span>' : '') + '</div>'
                + '  </div>'
                + '</div>';
        }, '');
    }

    function buildWideCardHtml(item, opts) {
        if (!item || !item.Id) {
            return '';
        }
        return safeRenderBoundary('card:wide', function () {
            var backdropUrl = getItemBackdropUrl(item, 640);
            var pct = (item.UserData && item.UserData.PlayedPercentage) ? Math.min(100, Math.max(2, Math.round(item.UserData.PlayedPercentage))) : 0;
            var isPlayed = Boolean(item.UserData && item.UserData.Played);
            var canMarkPlayed = item.Type !== 'TvChannel' && item.Type !== 'Program';
            var hasResumePos = Boolean((opts && typeof opts === 'object' && opts.removable) || pct > 0 || (item.UserData && item.UserData.PlaybackPositionTicks > 0));
            var title = item.SeriesName ? item.SeriesName : item.Name;
            var timeLeft = formatTimeLeft(item);
            var sub = item.SeriesName
                ? ('S' + (item.ParentIndexNumber || 1) + ' E' + (item.IndexNumber || 1) + ' · ' + item.Name)
                : (timeLeft || buildCardMetaText(item));

            return ''
                + '<div class="streamflix-wide-card' + (pct > 0 ? ' has-progress' : '') + '" data-item-id="' + escapeHtml(item.Id) + '" tabindex="0" role="button" aria-label="' + escapeHtml(title) + '">'
                + '  <div class="streamflix-wide-img-wrap">'
                + '    <div class="streamflix-card-fallback">' + escapeHtml(title) + '</div>'
                + '    <img class="streamflix-wide-img" loading="lazy" src="' + escapeHtml(backdropUrl) + '" alt="" data-bfx-img="fade" />'
                + '    <div class="streamflix-wide-scrim"></div>'
                + '    <button type="button" class="streamflix-wide-play" data-action="play" title="' + (pct > 0 ? 'Resume' : 'Play') + '" aria-label="Play">' + icon('play') + '</button>'
                + '    <div class="streamflix-wide-actions">'
                + (hasResumePos ? '      <button type="button" class="streamflix-qbtn streamflix-qbtn-remove-resume" data-action="remove-resume" title="Remove from Continue Watching" aria-label="Remove from Continue Watching">' + icon('close') + '</button>' : '')
                + (canMarkPlayed ? '      <button type="button" class="streamflix-qbtn' + (isPlayed ? ' active' : '') + '" data-action="played" title="' + (isPlayed ? 'Mark unwatched' : 'Mark watched') + '" aria-label="' + (isPlayed ? 'Mark unwatched' : 'Mark watched') + '">' + icon('eye') + '</button>' : '')
                + '      <button type="button" class="streamflix-qbtn" data-action="info" title="Details" aria-label="Details">' + icon('info') + '</button>'
                + '    </div>'
                + '    <div class="streamflix-wide-caption">'
                + '      <div class="streamflix-wide-title">' + escapeHtml(title) + '</div>'
                + '      <div class="streamflix-wide-sub">' + escapeHtml(sub) + '</div>'
                + '    </div>'
                + (pct > 0
                    ? '<div class="streamflix-progress-track"><div class="streamflix-progress-fill" style="width:' + pct + '%;"></div></div>'
                    : '')
                + '  </div>'
                + '</div>';
        }, '');
    }

    function buildTop10CardHtml(item, rank) {
        if (!item || !item.Id) {
            return '';
        }
        return safeRenderBoundary('card:top10', function () {
            var posterUrl = getItemPosterUrl(item, 400);
            return ''
                + '<div class="streamflix-top10-card" data-rank="' + rank + '" data-item-id="' + escapeHtml(item.Id) + '" tabindex="0" role="button" aria-label="' + escapeHtml('#' + rank + ' ' + item.Name) + '">'
                + '  <span class="streamflix-top10-num" aria-hidden="true">' + rank + '</span>'
                + '  <div class="streamflix-top10-poster">'
                + '    <div class="streamflix-card-fallback">' + escapeHtml(item.Name) + '</div>'
                + (posterUrl ? '    <img loading="lazy" src="' + escapeHtml(posterUrl) + '" alt="" data-bfx-img="fade" />' : '')
                + (areTop10RankBadgesEnabled() ? '    <span class="streamflix-top10-rank-badge" aria-hidden="true">#' + rank + '</span>' : '')
                + '    <div class="streamflix-card-hover-overlay">'
                + '      <div class="streamflix-card-info"><div class="streamflix-card-title">' + escapeHtml(item.Name) + '</div></div>'
                + buildCardQuickButtons(item, false)
                + '    </div>'
                + '  </div>'
                + '</div>';
        }, '');
    }

    function openManageContinueWatchingModal() {
        var resumeList = (state.hubData && Array.isArray(state.hubData.resumeItems)) ? state.hubData.resumeItems.slice() : [];
        if (!resumeList.length) {
            showToast('Nothing in Continue Watching right now.', 'info');
            return;
        }
        var selectedMap = {};
        var m = openModal('<div id="bfx-cw-manage-root"></div>', { className: 'streamflix-modal-md bfx-cw-manage-modal' });

        function renderModal() {
            var root = m.modal.querySelector('#bfx-cw-manage-root');
            if (!root) { return; }
            var selCount = Object.keys(selectedMap).filter(function (k) { return selectedMap[k]; }).length;
            var rowsHtml = resumeList.map(function (it) {
                var nid = normalizeGuid(it.Id);
                var checked = Boolean(selectedMap[nid]);
                var pct = (it.UserData && it.UserData.PlayedPercentage) ? Math.min(100, Math.max(1, Math.round(it.UserData.PlayedPercentage))) : 0;
                var title = it.SeriesName ? it.SeriesName : (it.Name || 'Title');
                var sub = it.SeriesName
                    ? ('S' + (it.ParentIndexNumber || 1) + ' E' + (it.IndexNumber || 1) + ' · ' + (it.Name || '') + (pct ? ' (' + pct + '%)' : ''))
                    : ((it.ProductionYear ? it.ProductionYear + ' · ' : '') + (pct ? pct + '% watched' : 'Started'));
                return ''
                    + '<label class="bfx-cw-row' + (checked ? ' is-checked' : '') + '">'
                    + '  <input type="checkbox" data-cw-id="' + escapeHtml(nid) + '"' + (checked ? ' checked' : '') + ' />'
                    + '  <img class="bfx-cw-thumb" src="' + escapeHtml(getItemBackdropUrl(it, 320)) + '" alt="" data-bfx-img="fade" />'
                    + '  <span class="bfx-cw-meta">'
                    + '    <span class="bfx-cw-title">' + escapeHtml(title) + '</span>'
                    + '    <span class="bfx-cw-sub">' + escapeHtml(sub) + '</span>'
                    + '  </span>'
                    + '</label>';
            }).join('');

            root.innerHTML = ''
                + '<div class="bfx-modal-top">'
                + '  <div class="bfx-modal-top-title">'
                + '    <span class="bfx-modal-kicker">CLEAN UP</span>'
                + '    <h2>Manage Continue Watching</h2>'
                + '    <p class="streamflix-modal-text">Select titles to clear from your Continue Watching row.</p>'
                + '  </div>'
                + '  <button type="button" class="streamflix-detail-close bfx-modal-close-inline" data-cw-close="1" aria-label="Close">' + icon('close') + '</button>'
                + '</div>'
                + '<div class="bfx-cw-toolbar">'
                + '  <button type="button" class="streamflix-ghost-btn bfx-btn-xs" id="bfx-cw-sel-barely">Select &lt; 10% Watched</button>'
                + '  <button type="button" class="streamflix-ghost-btn bfx-btn-xs" id="bfx-cw-sel-all">' + (selCount === resumeList.length ? 'Clear Selection' : 'Select All') + '</button>'
                + '</div>'
                + '<div class="bfx-cw-manage-list">' + rowsHtml + '</div>'
                + '<div class="streamflix-modal-actions">'
                + '  <button type="button" class="streamflix-ghost-btn" data-cw-close="1">Cancel</button>'
                + '  <button type="button" class="streamflix-btn-primary" id="bfx-cw-remove-btn"' + (selCount === 0 ? ' disabled' : '') + '>Remove Selected' + (selCount > 0 ? ' (' + selCount + ')' : '') + '</button>'
                + '</div>';

            hydrateCompleteImages(root);
            Array.prototype.forEach.call(root.querySelectorAll('[data-cw-close]'), function (btn) {
                btn.addEventListener('click', function () { m.close(false); });
            });
            Array.prototype.forEach.call(root.querySelectorAll('input[data-cw-id]'), function (cb) {
                cb.addEventListener('change', function () {
                    selectedMap[cb.getAttribute('data-cw-id')] = Boolean(cb.checked);
                    renderModal();
                });
            });
            var barelyBtn = root.querySelector('#bfx-cw-sel-barely');
            if (barelyBtn) {
                barelyBtn.addEventListener('click', function () {
                    var matchedAny = false;
                    resumeList.forEach(function (it) {
                        var pct = (it.UserData && Number(it.UserData.PlayedPercentage)) || 0;
                        if (pct < 10) {
                            selectedMap[normalizeGuid(it.Id)] = true;
                            matchedAny = true;
                        }
                    });
                    if (!matchedAny) {
                        showToast('No items are under 10% watched.', 'info');
                    }
                    renderModal();
                });
            }
            var selAllBtn = root.querySelector('#bfx-cw-sel-all');
            if (selAllBtn) {
                selAllBtn.addEventListener('click', function () {
                    var allSelected = selCount === resumeList.length;
                    resumeList.forEach(function (it) {
                        selectedMap[normalizeGuid(it.Id)] = !allSelected;
                    });
                    renderModal();
                });
            }
            var remBtn = root.querySelector('#bfx-cw-remove-btn');
            if (remBtn) {
                remBtn.addEventListener('click', function () {
                    var toRemove = resumeList.filter(function (it) { return Boolean(selectedMap[normalizeGuid(it.Id)]); });
                    if (!toRemove.length) { return; }
                    var removeIds = {};
                    toRemove.forEach(function (it) {
                        removeIds[normalizeGuid(it.Id)] = true;
                        var wasPlayed = Boolean(it.UserData && it.UserData.Played);
                        if (it.UserData) {
                            it.UserData.PlaybackPositionTicks = 0;
                            it.UserData.PlayedPercentage = 0;
                        }
                        syncServerPlaybackPosition(it.Id, 0, !wasPlayed);
                    });
                    if (state.hubData && Array.isArray(state.hubData.resumeItems)) {
                        state.hubData.resumeItems = state.hubData.resumeItems.filter(function (x) {
                            return x && !removeIds[normalizeGuid(x.Id)];
                        });
                    }
                    m.close(true);
                    renderCinemaHubContents();
                    showToast('Removed ' + toRemove.length + ' ' + (toRemove.length === 1 ? 'title' : 'titles') + ' from Continue Watching.', 'success');
                });
            }
        }

        renderModal();
    }

    function buildRowHtml(rowId, title, cardsHtml, opts) {
        if (!cardsHtml) {
            return '';
        }
        opts = opts || {};
        var safeRowCls = sanitizeClassNames(opts.className);
        return ''
            + '<section class="streamflix-row' + (safeRowCls ? ' ' + safeRowCls : '') + '" data-row-id="' + escapeHtml(rowId) + '">'
            + '  <div class="streamflix-row-header">'
            + '    <h2 class="streamflix-row-title">' + title + '</h2>'
            + (opts.actionHtml || (opts.link ? '<button type="button" class="streamflix-row-link" data-cat-link="' + escapeHtml(opts.link) + '">' + escapeHtml(sfT('explore_all')) + icon('chevronRight') + '</button>' : ''))
            + '  </div>'
            + '  <div class="streamflix-carousel-wrap at-start">'
            + '    <button type="button" class="streamflix-paddle left" data-scroll-dir="-1" aria-label="Scroll left">' + icon('chevronLeft') + '</button>'
            + '    <div class="streamflix-carousel-track">' + cardsHtml + '</div>'
            + '    <button type="button" class="streamflix-paddle right" data-scroll-dir="1" aria-label="Scroll right">' + icon('chevronRight') + '</button>'
            + '  </div>'
            + '</section>';
    }

    function buildGridSectionHtml(sectionId, title, itemsList, opts) {
        if (!Array.isArray(itemsList) || itemsList.length === 0) {
            return '';
        }
        opts = opts || {};
        var cardsHtml = itemsList.map(buildPosterCardHtml).join('');
        return ''
            + '<section class="streamflix-row streamflix-row-grid" data-row-id="' + escapeHtml(sectionId) + '">'
            + '  <div class="streamflix-row-header">'
            + '    <h2 class="streamflix-row-title">' + title + '</h2>'
            + (opts.actionHtml || '')
            + '  </div>'
            + '  <div class="streamflix-grid">' + cardsHtml + '</div>'
            + (opts.footerHtml || '')
            + '</section>';
    }

    function buildEmptyStateHtml(iconName, title, text) {
        return ''
            + '<div class="streamflix-empty-state">'
            + '  <div class="streamflix-empty-icon">' + icon(iconName) + '</div>'
            + '  <div class="streamflix-empty-title">' + escapeHtml(title) + '</div>'
            + (text ? '<div class="streamflix-empty-text">' + escapeHtml(text) + '</div>' : '')
            + '</div>';
    }

    function rowTitle(text, count) {
        return escapeHtml(text) + (count ? '<span class="streamflix-row-count">' + count + '</span>' : '');
    }
