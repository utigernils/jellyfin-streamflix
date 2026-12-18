    /* ----------------------------------------------------------------------
       Seerr Discover Rows: "Trending Now", "Popular Movies to Request" and
       "Popular Series to Request" from Seerr's /api/v1/discover endpoints,
       rendered with the standard Seerr cards so every title can be requested
       (1-click for movies, season picker for series) right from the home screen.
       ---------------------------------------------------------------------- */
    var SEERR_DISCOVER_TTL_MS = 10 * 60 * 1000;
    var SEERR_DISCOVER_RETRY_MS = 90 * 1000;
    var SEERR_DISCOVER_CATEGORIES = ['trending', 'movies', 'tv'];

    function isSeerrDiscoverEnabled() {
        var cfg = state.config || {};
        if (cfg.enableSeerrDiscoverRows === false) {
            return false;
        }
        return typeof isCurrentProfileSeerrAllowed === 'function' && isCurrentProfileSeerrAllowed();
    }

    function getSeerrDiscoverState() {
        if (!state.seerrDiscover || typeof state.seerrDiscover !== 'object') {
            state.seerrDiscover = { loading: false, loadedKey: '', expiresAt: 0, rows: {} };
        }
        return state.seerrDiscover;
    }

    function getSeerrDiscoverCacheKey() {
        var auth = typeof getJellyfinAuthContext === 'function' ? getJellyfinAuthContext() : null;
        var uid = auth && auth.userId ? normalizeGuid(auth.userId) : '';
        var pid = (state.activeProfile && state.activeProfile.id) || '';
        return uid + ':' + pid;
    }

    function isValidSeerrDiscoverItem(s) {
        if (!s || !s.tmdbId || !s.title) {
            return false;
        }
        var mt = String(s.mediaType || '').toLowerCase();
        return mt === 'movie' || mt === 'tv';
    }

    function getSeerrDiscoverAllItems() {
        var sd = state.seerrDiscover;
        if (!sd || !sd.rows) {
            return [];
        }
        var out = [];
        Object.keys(sd.rows).forEach(function (cat) {
            if (Array.isArray(sd.rows[cat])) {
                out = out.concat(sd.rows[cat]);
            }
        });
        return out;
    }

    function invalidateSeerrDiscoverRows() {
        var sd = getSeerrDiscoverState();
        sd.expiresAt = 0;
    }

    function rerenderHubForSeerrDiscover() {
        if (!document.getElementById('streamflix-cinema-hub')) {
            return;
        }
        if (state.searchQuery || state.libraryBrowser || state.browseFilter) {
            return;
        }
        var cat = state.activeCategory || 'all';
        if (cat !== 'all' && cat !== 'hot') {
            return;
        }
        if (typeof renderCinemaHubContents === 'function') {
            renderCinemaHubContents();
        }
    }

    function ensureSeerrDiscoverLoaded() {
        if (!isSeerrDiscoverEnabled()) {
            return;
        }
        var sd = getSeerrDiscoverState();
        var key = getSeerrDiscoverCacheKey();
        if (sd.loading) {
            return;
        }
        if (sd.loadedKey === key && Date.now() < sd.expiresAt) {
            return;
        }
        if (sd.loadedKey !== key) {
            sd.rows = {};
        }
        sd.loading = true;
        var requestKey = key;
        var pid = (state.activeProfile && state.activeProfile.id) || '';
        apiFetch('/StreamFlix/Seerr/Discover?categories=' + encodeURIComponent(SEERR_DISCOVER_CATEGORIES.join(',')) + '&profileId=' + encodeURIComponent(pid))
            .then(function (res) {
                sd.loading = false;
                if (getSeerrDiscoverCacheKey() !== requestKey) {
                    // The active profile changed while loading; the next render loads rows for the new profile.
                    return;
                }
                var rows = {};
                var anyError = false;
                (res && Array.isArray(res.rows) ? res.rows : []).forEach(function (r) {
                    if (!r || !r.category) {
                        return;
                    }
                    if (r.error) {
                        anyError = true;
                    }
                    rows[String(r.category)] = (Array.isArray(r.results) ? r.results : []).filter(isValidSeerrDiscoverItem);
                });
                var hadRows = getSeerrDiscoverAllItems().length > 0;
                sd.rows = rows;
                sd.loadedKey = requestKey;
                sd.expiresAt = Date.now() + (anyError ? SEERR_DISCOVER_RETRY_MS : SEERR_DISCOVER_TTL_MS);
                if (hadRows || getSeerrDiscoverAllItems().length > 0) {
                    rerenderHubForSeerrDiscover();
                }
            })
            .catch(function () {
                sd.loading = false;
                sd.loadedKey = requestKey;
                sd.expiresAt = Date.now() + SEERR_DISCOVER_RETRY_MS;
            });
    }

    function getSeerrDiscoverRowTitle(category) {
        if (category === 'movies') {
            return sfT('row_seerr_movies');
        }
        if (category === 'tv') {
            return sfT('row_seerr_tv');
        }
        return sfT('row_seerr_trending');
    }

    function buildSeerrDiscoverRowHtml(category) {
        if (!isSeerrDiscoverEnabled()) {
            return '';
        }
        ensureSeerrDiscoverLoaded();
        var sd = getSeerrDiscoverState();
        if (sd.loadedKey !== getSeerrDiscoverCacheKey()) {
            return '';
        }
        var items = sd.rows && Array.isArray(sd.rows[category]) ? sd.rows[category] : [];
        if (items.length === 0) {
            return '';
        }
        return buildRowHtml(
            'seerr-discover-' + category,
            rowTitle(getSeerrDiscoverRowTitle(category)),
            items.map(buildSeerrCardHtml).join(''),
            { className: 'bfx-row-seerr-discover' }
        );
    }

    function updateSeerrDiscoverItemStatus(tmdbId, isTv, nextStatus, nextLabel) {
        getSeerrDiscoverAllItems().forEach(function (it) {
            if (it && Number(it.tmdbId) === Number(tmdbId) && (String(it.mediaType || '').toLowerCase() === 'tv') === Boolean(isTv)) {
                it.mediaStatus = nextStatus;
                it.statusLabel = nextLabel;
                if (nextStatus === 1) {
                    it.downloadProgress = null;
                }
            }
        });
    }

    function findSeerrDiscoverItem(tmdbId, isTv) {
        var match = null;
        getSeerrDiscoverAllItems().forEach(function (s) {
            if (!match && s && Number(s.tmdbId) === Number(tmdbId) && (String(s.mediaType || '').toLowerCase() === 'tv') === Boolean(isTv)) {
                match = s;
            }
        });
        return match;
    }
