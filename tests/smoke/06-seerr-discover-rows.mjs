import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
    rootDir,
    combinedJs,
    configHtml,
    makeStorage,
    MockBroadcastChannel,
    createLiveTvHubDom,
} from './context.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const discoverRows = [
    {
        category: 'trending',
        error: null,
        results: [
            { tmdbId: 1100, mediaType: 'movie', title: 'Trending Movie One', year: '2026', overview: 'A trending movie.', rating: 7.9, posterUrl: 'https://image.tmdb.org/t/p/w342/a.jpg', backdropUrl: '', mediaStatus: 1, statusLabel: 'Not Requested', downloadProgress: null, jellyfinMediaId: null },
            { tmdbId: 2200, mediaType: 'tv', title: 'Trending Series Two', year: '2025', overview: 'A trending series.', rating: 8.4, posterUrl: 'https://image.tmdb.org/t/p/w342/b.jpg', backdropUrl: '', mediaStatus: 4, statusLabel: 'Partially Available', downloadProgress: null, jellyfinMediaId: null },
            { tmdbId: 0, mediaType: 'person', title: 'Should Be Dropped' },
        ],
    },
    {
        category: 'movies',
        error: null,
        results: [
            { tmdbId: 3300, mediaType: 'movie', title: 'Popular Movie Three', year: '2024', overview: '', rating: 6.5, posterUrl: 'https://image.tmdb.org/t/p/w342/c.jpg', backdropUrl: '', mediaStatus: 2, statusLabel: 'Pending', downloadProgress: null, jellyfinMediaId: null },
        ],
    },
    {
        category: 'tv',
        error: null,
        results: [
            { tmdbId: 4400, mediaType: 'tv', title: 'Popular Series Four', year: '2023', overview: '', rating: 8.0, posterUrl: 'https://image.tmdb.org/t/p/w342/d.jpg', backdropUrl: '', mediaStatus: 1, statusLabel: 'Not Requested', downloadProgress: null, jellyfinMediaId: null },
        ],
    },
];

export async function runScenario({ enableSeerrDiscoverRows = true, seerrEnabled = true, homeHiddenRows = [], profile, extraConfig = {} }) {
    const localStore = makeStorage();
    const sessionStore = makeStorage();
    const fullProfile = { ...profile, accessToken: 'tok_sd' };
    localStore.setItem('streamflix_session_v7', JSON.stringify({
        token: 'signed.household.token',
        email: 'owner@example.com',
        authKind: 'google',
        isAdmin: Boolean(profile.isAdmin),
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
    }));
    localStore.setItem('jellyfin_credentials', JSON.stringify({
        Servers: [{ Id: 'srv_sd', UserId: profile.jellyfinUserId, AccessToken: 'tok_sd', ManualAddress: 'https://jellyfin.example.com' }],
    }));
    localStore.setItem('streamflix_active_profile_v64', JSON.stringify(fullProfile));
    sessionStore.setItem('streamflix_tab_profile_v1', JSON.stringify(fullProfile));

    const doc = createLiveTvHubDom();
    const fetchedUrls = [];
    const win = {
        location: { origin: 'https://jellyfin.example.com', pathname: '/web/index.html', hash: '#/home', search: '', assign() {}, reload() {}, replace() {} },
        history: { length: 1, replaceState() {}, back() {} },
        navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', clipboard: { writeText: async () => {} } },
        document: doc,
        localStorage: localStore,
        sessionStorage: sessionStore,
        BroadcastChannel: MockBroadcastChannel,
        ApiClient: {
            _serverInfo: { Id: 'srv_sd', UserId: profile.jellyfinUserId, AccessToken: 'tok_sd' },
            accessToken: () => 'tok_sd',
            getCurrentUserId: () => profile.jellyfinUserId,
            serverId: () => 'srv_sd',
        },
        URL,
        URLSearchParams,
        Headers,
        Response,
        AbortController,
        MutationObserver: class { observe() {} disconnect() {} },
        CustomEvent: class { constructor(type) { this.type = type; } },
        Image: class { set src(_) { if (this.onload) this.onload(); } },
        matchMedia: () => ({ matches: false, addEventListener() {} }),
        requestAnimationFrame: (fn) => { fn(); return 1; },
        setTimeout: (fn, ms) => (!ms || ms <= 1600 ? setTimeout(() => { try { fn(); } catch {} }, Math.min(Number(ms) || 0, 18)) : 1),
        clearTimeout() {},
        setInterval: () => 1,
        clearInterval() {},
        addEventListener() {},
        scrollTo() {},
        innerWidth: 1440,
        innerHeight: 900,
        fetch: async (url) => {
            const u = String(url);
            fetchedUrls.push(u);
            if (u.includes('/StreamFlix/PublicConfig')) {
                return json({
                    version: '1.0.2.1',
                    assetVersion: '1.0.2.1',
                    serverId: 'srv_sd',
                    serverName: 'StreamFlix',
                    enableStreamFlixUi: true,
                    hasAccess: true,
                    isAdmin: Boolean(profile.isAdmin),
                    seerrEnabled,
                    seerrAllowKids: false,
                    enableSeerrDiscoverRows,
                    homeRowOrder: [],
                    homeHiddenRows,
                    session: { authKind: 'google', email: 'owner@example.com', expiresAt: new Date(Date.now() + 86400000).toISOString() },
                    showLibrariesInNav: true,
                    navHiddenBuiltIns: [],
                    navLibraryIds: [],
                    profiles: [profile],
                    ...extraConfig,
                });
            }
            if (u.includes('/StreamFlix/Hub/Bootstrap')) {
                return json({
                    allMovies: [{ Id: 'mov_1', Name: 'Interstellar', Type: 'Movie', ProductionYear: 2014, CommunityRating: 8.7, ImageTags: { Primary: 'p1' }, BackdropImageTags: ['b1'] }],
                    allSeries: [],
                    resumeItems: [],
                    nextUpItems: [],
                    favoriteItems: [],
                    collectionsItems: [],
                    filteredHeroPool: [],
                    views: [{ Id: 'lib_m', Name: 'Movies', CollectionType: 'movies' }],
                    popularScores: {},
                    totalMoviesCount: 1,
                    totalSeriesCount: 0,
                    totalCollectionsCount: 0,
                });
            }
            if (u.includes('/StreamFlix/Seerr/Discover')) {
                return json({ enabled: true, rows: discoverRows });
            }
            if (u.includes('/Users/Me')) {
                return json({ Id: profile.jellyfinUserId, Name: profile.name, Policy: { IsAdministrator: Boolean(profile.isAdmin) } });
            }
            return json({ Items: [] });
        },
    };
    win.window = win;
    win.self = win;
    vm.runInContext(combinedJs, vm.createContext(win));
    await new Promise((r) => setTimeout(r, 120));
    return { hub: doc.getElementById('streamflix-cinema-hub'), fetchedUrls, doc };
}

export async function runSeerrDiscoverRowChecks() {
    const owner = { id: 'streamflix_owner', name: 'Owner', isAdmin: true, isOwner: true, jellyfinUserId: '11111111111111111111111111111111' };

    // 1. Enabled: home renders the three Discover rows with requestable Seerr cards
    const on = await runScenario({ profile: owner });
    assert.ok(on.hub, 'Cinema Hub must mount');
    assert.ok(on.fetchedUrls.some((u) => u.includes('/StreamFlix/Seerr/Discover?categories=trending%2Cmovies%2Ctv&profileId=streamflix_owner')), 'Home must load Seerr Discover rows for the active profile');
    const html = on.hub.innerHTML;
    assert.match(html, /data-row-id="seerr-discover-trending"/, 'Trending Now row must render');
    assert.match(html, /data-row-id="seerr-discover-movies"/, 'Popular Movies row must render');
    assert.match(html, /data-row-id="seerr-discover-tv"/, 'Popular Series row must render');
    assert.match(html, /data-seerr-key="movie:1100"/, 'Trending movie card must be a Seerr card');
    assert.match(html, /data-seerr-key="tv:2200"/, 'Trending series card must be a Seerr card');
    assert.doesNotMatch(html, /Should Be Dropped/, 'Non movie/tv results must be dropped');
    const movieCard = html.slice(html.indexOf('data-seerr-key="movie:1100"'), html.indexOf('data-seerr-key="tv:2200"'));
    assert.match(movieCard, /data-seerr-act="quick-request"/, 'Requestable movie cards must offer 1-click request');
    assert.match(movieCard, /data-seerr-act="open-modal"/, 'Cards must open the Seerr detail/request modal');
    const seriesCard = html.slice(html.indexOf('data-seerr-key="tv:2200"'));
    assert.match(seriesCard.slice(0, 4000), /<span>Seasons<\/span>/, 'Partially available series must offer season requests');
    const pendingCard = html.slice(html.indexOf('data-seerr-key="movie:3300"'));
    assert.match(pendingCard.slice(0, 4000), /<span>Requested<\/span>/, 'Pending titles must show the Requested state');

    // 2. Profile/admin hidden rows are respected
    const hidden = await runScenario({ profile: owner, homeHiddenRows: ['seerrmovies', 'seerrtv'] });
    assert.match(hidden.hub.innerHTML, /data-row-id="seerr-discover-trending"/, 'Visible Discover rows must still render');
    assert.doesNotMatch(hidden.hub.innerHTML, /data-row-id="seerr-discover-movies"/, 'Hidden Popular Movies row must not render');
    assert.doesNotMatch(hidden.hub.innerHTML, /data-row-id="seerr-discover-tv"/, 'Hidden Popular Series row must not render');

    // 3. Admin toggle off -> no Discover requests and no rows
    const off = await runScenario({ profile: owner, enableSeerrDiscoverRows: false });
    assert.equal(off.fetchedUrls.some((u) => u.includes('/StreamFlix/Seerr/Discover')), false, 'Disabled Discover rows must not query Seerr');
    assert.doesNotMatch(off.hub.innerHTML, /seerr-discover-/, 'Disabled Discover rows must not render');

    // 4. Kids profile without Seerr permission -> nothing
    const kids = await runScenario({ profile: { id: 'prof_kids', name: 'Kids', isKids: true, jellyfinUserId: '22222222222222222222222222222222' } });
    assert.equal(kids.fetchedUrls.some((u) => u.includes('/StreamFlix/Seerr/Discover')), false, 'Kids profiles without Seerr permission must not query Discover');

    // 5. Static wiring checks (server + admin page)
    const ctrl = fs.readFileSync(path.join(rootDir, 'Jellyfin.Plugin.StreamFlix', 'Controllers', 'StreamFlixController.SeerrDiscover.cs'), 'utf8');
    assert.match(ctrl, /\[HttpGet\("Seerr\/Discover"\)\]/, 'Discover endpoint must exist');
    assert.match(ctrl, /DiscoverSeerr\([\s\S]{0,200}SetNoStoreSecurityHeaders\(\);/, 'Discover endpoint must send no-store security headers');
    assert.match(ctrl, /EvaluateSeerrPermissionAsync\(config, caller, profileId\)/, 'Discover endpoint must enforce Seerr profile permissions');
    assert.match(configHtml, /id="EnableSeerrDiscoverRows"/, 'Admin page must expose the Discover rows toggle');
    assert.match(combinedJs, /applySeerrStatusUpdate\(tmdbId, isTv, nextStatus, nextLabel\) \{\s*updateSeerrDiscoverItemStatus/, 'Request status updates must refresh Discover cards');

    console.log('[PASS] Seerr Discover rows (Trending, Popular Movies, Popular Series, request CTAs, hidden rows, admin toggle, Kids gate) verified');
}
