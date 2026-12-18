import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
    rootDir,
    jsDir,
    cssDir,
    cssFiles,
    combinedJs,
    configShellHtml,
    configJs,
    configHtml,
    readJsPrefix,
    readCssPrefix,
    readCtrl,
    splitTopLevel,
} from './context.mjs';

export async function runV1HardeningAndTransparencyChecks() {
    const css01 = readCssPrefix('01');
    const css02 = readCssPrefix('02');
    const css03 = readCssPrefix('03');
    const css08 = readCssPrefix('08');
    const css09 = readCssPrefix('09');
    // 7. v1.0.0-dev checks: Subpath detection, Zero-Flash curtain dismissal, Server-Synced Profile Prefs, Error Code Reference & 60s Setup Wizard
    const configHtmlV1 = configHtml;
    assert.match(configHtmlV1, /id="StreamFlixSetupWizardModal"/, 'Admin console must include 60-Second Guided Setup Wizard modal');
    assert.match(configHtmlV1, /data-cfg-tab="errors"/, 'Admin console must expose dedicated Error Codes reference tab');
    assert.match(configHtmlV1, /id="StreamFlixRepairProfilesBtn"/, 'System & Backup must expose 1-click Repair Profile Links button');
    assert.match(configHtmlV1, /id="StreamFlixExportIncludeSecrets"/, 'System & Backup must expose optional Include Secrets migration toggle');
    assert.match(combinedJs, /function resolveDetectedSubpathPrefix\b/, 'Client must include Jellyfin subpath BaseUrl resolver');
    assert.match(combinedJs, /function dismissStreamFlixBootCurtain\b/, 'Client must dismiss zero-flash #sf-boot-curtain on mount');
    assert.match(combinedJs, /function syncProfileUiPreferencesToServer\b/, 'Client must sync per-profile UI preferences to server');
    assert.match(combinedJs, /function openErrorCodeReferenceModal\b/, 'Client must expose Error Code Reference redirect/lookup handler');
    assert.match(combinedJs, /function getStreamFlixErrorDocsUrl\b/, 'Client must resolve external GitHub ERROR_CODES.md URLs');
    assert.doesNotMatch(combinedJs, /STREAMFLIX_FALLBACK_ERROR_GUIDE/, 'Error code prose table must live on GitHub rather than inside the plugin bundle');
    assert.match(configHtmlV1, /id="StreamFlixOpenGitHubErrorsBtn"/, 'Admin Error Codes tab must redirect to external GitHub ERROR_CODES.md');
    assert.match(combinedJs, /function autoSelectGoogleCastFromPlayOnSheet\b/, 'Cast action must bypass single-step Play On -> Google Cast intermediary');
    assert.match(combinedJs, /data-id="Google Cast"/, 'Cast matcher must match upstream Jellyfin Web actionSheet data-id="Google Cast"');
    assert.match(combinedJs, /#app-remote-play-menu:not\(\.MuiModal-hidden\)/, 'Cast matcher must handle keepMounted React #app-remote-play-menu');
    assert.match(css03, /body\.bfx-cast-probing\s+\.actionSheet/, 'CSS must hide transient Play On sheet during direct Google Cast probing');
    assert.match(css01, /data-bfx-ui-size="large"/, 'CSS must define whole-interface Large UI size scale rules');
    assert.match(combinedJs, /var SF_SUPPORTED_LANGUAGES\s*=/, 'Client must include 14-language + Auto localization engine');
    assert.match(configHtmlV1, /id="UiScale"/, 'Admin console must expose Default UI Size selector');
    assert.match(configHtmlV1, /id="UiLanguage"/, 'Admin console must expose Default UI Language selector');
    assert.match(css03, /\.streamflix-paddle\s*\{[\s\S]*?z-index:\s*40;/, 'Carousel < / > paddles must sit above hovered Top 10 & poster cards');
    assert.match(combinedJs, /function suppressHoverPreview\b/, 'Clicking or hovering carousel < / > paddles must suppress hover preview popups');
    assert.match(combinedJs, /function isCardMostlyClippedInCarousel\b/, 'Clipped edge cards under carousel paddles must not open hover previews');
    assert.match(combinedJs, /function pickControllableSessionFromList\b/, 'OSD track switcher must resolve SupportsRemoteControl session (#24)');
    assert.match(combinedJs, /function isSafeJellyfinSessionId\b/, 'OSD track switcher must validate session IDs and scope to active user (#24)');
    assert.match(css08, /body\.bfx-settings-subpage\s+label\.checkboxContainer\.emby-checkbox-label/, 'CSS must prevent checkbox overlap when <label> is itself .checkboxContainer (#25)');
    assert.match(css08, /body\.bfx-settings-subpage\s+\.userPreferencesPage\s+form\s+\.MuiFilledInput-root/, 'CSS must theme Jellyfin React/MUI Display settings controls (#26)');

    // 8. v1.0.6-rc.1 checks: Unified Monotonic Hero Progress Bar, Smooth Audio Fade + Off Option, Dynamic Because You Watched, Per-Series Track Memory, Non-Dashboard Theme & SW Skew Refresh
    assert.match(combinedJs, /function onHeroTrailerStartedForSlide\b/, 'Hero billboard must transition smoothly into video phase without resetting progress');
    assert.match(combinedJs, /function fadeHeroTrailerVolume\b/, 'Hero trailer must ramp audio volume smoothly via cosine ease-in-out');
    assert.match(combinedJs, /function isHeroTrailerAudioAllowed\b/, 'Hero trailer must enforce server-wide allowHeroTrailerAudio off toggle');
    assert.doesNotMatch(combinedJs, /stopHeroVideoPreview\(true\);\s*restartHeroTimer\(\);/, 'Ending a Hero trailer preview must NEVER call restartHeroTimer() and reset progress to 0');
    assert.match(combinedJs, /function recordSeriesTrackPreference\b/, 'OSD track switcher must persist per-series audio & subtitle preferences');
    assert.match(combinedJs, /function maybeApplyRememberedSeriesTracks\b/, 'OSD track switcher must auto-apply remembered audio & subtitle streams on subsequent episodes');
    assert.match(combinedJs, /function checkServiceWorkerVersionSkew\b/, 'Client must detect stale service-worker bundle skew and refresh safely');
    assert.match(css08, /body\.bfx-active:not\(\.bfx-admin-route\):not\(\.dashboardDocument\)/, 'Non-dashboard dark cinema theme must strictly exclude Dashboard routes');
    assert.match(configHtmlV1, /id="HeroTrailerPreviewSeconds"/, 'Admin console must expose Hero Trailer Preview Duration selector');
    assert.match(configHtmlV1, /id="AllowHeroTrailerAudio"/, 'Admin console must expose Allow Hero Trailer Audio toggle');
    assert.match(configHtmlV1, /id="StreamFlixImportPreviewModal"/, 'Admin console must expose interactive Import Preview & Scope modal');
    console.log('[PASS] v1.0 Zero-Flash Cloak, Unified Hero Progress Bar, Audio Fade, Dynamic Because You Watched, Series Track Memory, Non-Dashboard Theme & Backup Preview verified');

    // 9. v1.0.6-rc.2 checks: Unpaused Slide 1 Hero Trailer, OIDC GA (Out of Beta), External GitHub Error Docs, Quota Eviction, AbortController Epochs, Fault Boundaries & Self-Signed Seerr Toggle
    assert.doesNotMatch(combinedJs, /sendCommandToYouTubeRelay\(activeHeroYtIframe,\s*'pauseVideo'/, 'Hero trailer must never dispatch pauseVideo or start paused on Slide 1');
    assert.doesNotMatch(combinedJs, /heroVideoPausedByHover/, 'Hero billboard must not pause trailers on mouse hover or show pause/unpause UI');
    assert.doesNotMatch(configHtmlV1, /bfx-beta-tag/, 'Custom OpenID Connect (OIDC) must be graduated out of Beta in Admin UI');
    assert.match(configHtmlV1, /id="AllowSelfSignedSeerrCerts"/, 'Admin Seerr section must expose explicit self-signed HTTPS opt-in toggle');
    assert.match(combinedJs, /function pruneTransientStorageCaches\b/, 'Client must include multi-tier QuotaExceededError storage eviction');
    assert.match(combinedJs, /function abortNavigationEpoch\b/, 'Client must cancel superseded in-flight category/modal/profile requests via AbortController');
    assert.match(combinedJs, /function safeRenderBoundary\b/, 'Client must isolate card, row, modal, and OSD renders inside safeRenderBoundary');
    assert.match(combinedJs, /function safeHttpOrRelativeUrl\b/, 'Client must enforce strict URL/CSS scheme sanitization');
    const errorDocsMd = fs.readFileSync(path.join(rootDir, 'docs/wiki/Error-Codes.md'), 'utf8');
    for (const requiredCode of ['SF-BOOT-001', 'SF-AUTH-101', 'SF-OIDC-208', 'SF-PIN-312', 'SF-SEERR-402', 'SF-UI-801']) {
        assert.match(errorDocsMd, new RegExp('^##\\s+' + requiredCode + '\\b', 'm'), 'docs/wiki/Error-Codes.md must include heading anchor for ' + requiredCode);
    }
    assert.match(combinedJs, /data-ep-watched-id="/, 'Series Detail Modal episode rows must expose per-episode watched/unwatched toggle buttons (#27)');
    assert.match(combinedJs, /id="streamflix-modal-season-watched-btn"/, 'Series Detail Modal must expose per-season watched/unwatched toggle button (#27)');
    assert.match(combinedJs, /class="streamflix-ep-watched-badge"/, 'Watched episode rows must display a watched checkmark badge on episode thumbnails (#27)');

    // 10. v1.0.6-rc.3 checks: GitHub Issues #28 through #37
    const css06 = readCssPrefix('06');
    const css07 = readCssPrefix('07');
    // #28: Native app MUI back arrow + corner brand shift
    assert.match(css07, /ArrowBackIcon[\s\S]*?#bfx-fixed-corner-brand[\s\S]*?left:\s*64px\s*!important/, 'Native app MUI ArrowBackIcon must shift #bfx-fixed-corner-brand to left: 64px (#28)');
    assert.match(css07, /z-index:\s*9991\s*!important/, 'Native app MUI ArrowBackIcon button must sit above corner brand at z-index 9991 (#28)');
    assert.match(combinedJs, /function syncNativeAppMuiBackButtonState\b/, 'JS fallback class sync for MUI ArrowBackIcon must be defined (#28)');
    // #29: Unified 16.5px legacy checkboxes & wrapped mobile labels
    assert.match(css08, /\.emby-checkbox-label:not\(\.hide\)\s*>\s*\.checkboxOutline\s*\{[\s\S]*?width:\s*16\.5px\s*!important/, 'Legacy .emby-checkbox must use 16.5px box (#29)');
    assert.match(css08, /height:\s*auto\s*!important;\s*min-height:\s*38px\s*!important;\s*padding:\s*8px\s+12px\s+8px\s+46px\s*!important/, 'Settings checkbox labels must grow with wrapped text instead of overlapping descriptions (#29)');
    // #30: Subtitles trailing checkbox card merge
    assert.match(css08, /form\s*>\s*\.verticalSection:not\(\.hide\)\s*\+\s*\.checkboxContainer:not\(\.hide\)::before/, 'Trailing sibling .checkboxContainer on Subtitles settings must visually merge into .verticalSection card (#30)');
    assert.match(combinedJs, /function syncSubpageTrailingSectionCheckboxes\b/, 'JS fallback class sync for trailing section checkboxes must be defined (#30)');
    // #31: Touch bottom-sheet <select> picker
    assert.match(combinedJs, /function installTouchSelectBottomSheetInterceptor\b/, 'Coarse-pointer <select> bottom-sheet interceptor must be installed (#31)');
    assert.match(combinedJs, /function openStreamFlixSelectBottomSheet\b/, 'StreamFlix dark bottom-sheet <select> dialog builder must be defined (#31)');
    assert.match(css08, /\.bfx-touch-select-sheet\s*\{/, 'Bottom-sheet <select> picker styles must be present (#31)');
    // #32: Brand accent isolation (profile avatar color must NEVER hijack --bfx-accent) + red window header icon
    assert.doesNotMatch(combinedJs, /function applyProfileAccent[\s\S]{0,650}setProperty\('--bfx-accent'/, 'applyProfileAccent must NEVER overwrite --bfx-accent with the profile avatar color (#32)');
    assert.match(combinedJs, /root\.style\.setProperty\('--bfx-accent',\s*accentHex\)/, 'applyBrandAccentTheme must bind --bfx-accent to StreamFlix red / custom brand accent (#32)');
    assert.match(css08, /\.bfx-cs-head-ico\s*\{[\s\S]*?rgba\(var\(--bfx-accent-rgb\),\s*0\.16\)/, 'Modal header icon tile (.bfx-cs-head-ico) must use the StreamFlix accent instead of sky/indigo (#32)');
    // #33: Selected visual preset checkbox swatch
    assert.match(css06, /\.bfx-preset-tile\.is-active\s+\.bfx-preset-swatch\s*\{[\s\S]*?viewBox='0 0 24 24'/, 'Selected visual preset swatch must render as a StreamFlix-red checked square (#33)');
    // #34: StreamFlix modal 16.5px flex:none checkboxes
    assert.match(css08, /body\.bfx-active\s+\.streamflix-modal\s+input\[type="checkbox"\][\s\S]*?flex:\s*none\s*!important;[\s\S]*?width:\s*16\.5px\s*!important/, 'StreamFlix modal checkboxes must be fixed 16.5px flex:none boxes (#34)');
    // #35 & #41: Modal action ghost buttons match Save button (6px radius, exact 40px height compensating for 1px border)
    assert.match(css08, /body\.bfx-active\s+\.streamflix-modal-actions\s+\.streamflix-ghost-btn:not\(\.hide\)\s*\{[\s\S]*?border-radius:\s*6px\s*!important;[\s\S]*?padding:\s*10px\s+23px\s*!important;[\s\S]*?line-height:\s*18px\s*!important/, 'Modal action ghost buttons must match Save button 6px corners and exact 40px height (#35, #41)');
    // #36: Rounded-rectangle top bar matching Hero buttons (12px / 8px)
    assert.match(css03, /\.streamflix-FilterPills\s*\{[\s\S]*?border-radius:\s*12px;/, 'Top-bar .streamflix-FilterPills must use 12px rounded-rectangle corners (#36)');
    assert.match(css03, /\.streamflix-pill\s*\{[\s\S]*?border-radius:\s*8px;/, 'Top-bar .streamflix-pill tabs must use nested 8px corners (#36)');
    assert.match(css06, /body:not\(\.bfx-tv-mode\)\s+#streamflix-surprise-btn\s*\{[\s\S]*?border-radius:\s*12px;/, 'Top-bar #streamflix-surprise-btn must use 12px corners (#36)');
    // #37: Admin pages Save button & centered 16.5px legacy checkboxes
    assert.match(css08, /body\.bfx-admin-route\s+\.MuiButton-containedPrimary:not\(\.Mui-disabled\)/, 'Admin routes must style primary MUI and .button-submit buttons in StreamFlix red (#37)');
    assert.match(css08, /body\.bfx-admin-route\s+\.emby-checkbox-label:not\(\.hide\)\s*>\s*\.checkboxOutline/, 'Admin routes must style legacy .emby-checkbox controls as centered 16.5px StreamFlix checkboxes (#37)');
    // #38: Restrict "Who's watching?" picker & quick-switcher to Household Profiles while allowing admin Household/External control
    assert.match(combinedJs, /var householdProfiles = profiles\.filter\(function \(p\) \{ return !p\.isExternalUser; \}\);/, 'Profile Picker must filter out external user profiles when not in Manage mode (#38)');
    assert.match(combinedJs, /id="streamflix-prof-household"/, 'Profile Editor must expose admin Household Profile visibility toggle (#38)');
    assert.match(configHtmlV1, /data-act="toggle-household"/, 'Admin console profile cards must expose 1-click Household / External toggle (#38)');

    // UI & 3-Tab Profile Configurator Repolish
    assert.match(combinedJs, /data-prof-tab="identity"[\s\S]*?data-prof-tab="access"[\s\S]*?data-prof-tab="account"/, 'Profile Configurator must organize settings into 3 clean tabs (Profile & Avatar, Access & Parental, Account & Playback)');
    assert.match(combinedJs, /window\.__STREAMFLIX_OPEN_PROFILE_EDITOR__\s*=/, 'Client must expose __STREAMFLIX_OPEN_PROFILE_EDITOR__ for direct Admin Console profile editing');
    assert.match(css02, /\.streamflix-field\s*>\s*label:not\(\.streamflix-check\):not\(\.bfx-nav-cust-chip\)/, 'Field label uppercase rule must not override .streamflix-check or .bfx-nav-cust-chip labels');
    assert.match(configHtmlV1, /id="StreamFlixAddProfileAdminBtn"/, 'Admin Console Household Profiles section must provide a direct + Add Profile button');
    assert.match(configHtmlV1, /data-act="edit"/, 'Admin Console profile cards must provide a direct Edit action button');

    // #39: Hover preview Play/Resume rounded-rectangle shape & zero button clipping on narrow Top 10 cards
    const css04 = readCssPrefix('04');
    const css05 = readCssPrefix('05');
    assert.match(css04, /\.bfx-pv-play\s*\{[\s\S]*?border-radius:\s*9px;/, 'Hover preview Play/Resume button must match Hero rounded-rectangle shape rather than a 999px pill (#39)');
    assert.match(css04, /\.bfx-pv-play\s*\{[\s\S]*?flex:\s*0\s+1\s+auto;\s*min-width:\s*0;/, 'Hover preview Play/Resume button must shrink gracefully without pushing action buttons off-card (#39)');
    assert.match(css04, /\.bfx-pv-btn\s*\{[\s\S]*?flex:\s*0\s+0\s+34px;\s*width:\s*34px;\s*height:\s*34px;/, 'Hover preview circular action buttons must all fit inside narrow Top 10 preview cards (#39)');
    // #40: Consistent Hero brand-row ("S Film / S Series") & action-row vertical anchors + 0px subnav jump across hero/hero-less tabs
    assert.match(css03, /\.streamflix-hero-content-slot\s*\{[\s\S]*?min-height:\s*412px;/, 'Hero content slot must reserve consistent vertical height so S Film / S Series stays anchored across slides and tabs (#40)');
    assert.match(css03, /\.streamflix-hero-actions\s*\{\s*margin-top:\s*auto;/, 'Hero action row must pin to the bottom of .streamflix-hero-content-slot across slides (#40)');
    assert.match(css03, /#streamflix-cinema-hub:not\(\.streamflix-has-hero\)\s*>\s*\.streamflix-subnav[\s\S]*?margin-top:\s*var\(--bfx-subnav-top,\s*0px\);/, 'Hero-less tabs must offset .streamflix-subnav by --bfx-subnav-top so the top bar never jumps 10px (#40)');
    assert.match(combinedJs, /hub\.style\.setProperty\('--bfx-subnav-top',\s*subnavTop\s*\+\s*'px'\);\s*if\s*\(!hub\.classList\.contains\('streamflix-has-hero'\)\)/, 'syncHeroBleed must set --bfx-subnav-top before early-returning on hero-less tabs (#40)');
    assert.match(css05, /\.streamflix-hero-content-slot\s*\{\s*min-height:\s*252px;\s*\}/, 'Phone hero content slot must define responsive min-height (#40)');

    console.log('[PASS] v1.0.6-rc.6 UI Repolish + All 14 GitHub Issues (#27 through #40) verified');

    // 11. v1.0.6-rc.7 (1.0 Feature Freeze) checks: Custom Client API v1, GitHub Wiki Error Docs, Seerr Pinned Footer, UI Size Switcher & Hero Progress Sync
    assert.match(configHtmlV1, /id="EnableCustomClientApi"/, 'Admin Console must expose Custom Client API v1 master toggle');
    assert.match(configHtmlV1, /id="ClientApiScopesDetails"/, 'Admin Console must group Client API scopes inside a calm collapsible <details> drawer');
    assert.match(configHtmlV1, /id="StreamFlixOpenProxyGenBtn"/, 'Admin Console System & Backup must expose Reverse Proxy & fail2ban Config Generator');
    assert.doesNotMatch(configHtmlV1, /inside the plugin binary/i, 'Admin Console must not state that error docs are omitted from the plugin binary');
    assert.doesNotMatch(combinedJs, /inside the plugin binary/i, 'Client JS must not state that error docs are omitted from the plugin binary');
    assert.match(combinedJs, /https:\/\/github\.com\/streamflix-dev\/jellyfin-streamflix\/wiki\/Error-Codes/, 'Client error links must point to the official GitHub Wiki Error-Codes page');
    assert.match(css07, /#bfx-seerr-modal-root\s*\{[\s\S]*?display:\s*flex;[\s\S]*?flex-direction:\s*column;[\s\S]*?max-height:\s*88vh;/, 'Seerr Request Modal root must be a bounded flex column so the Request button never clips off-screen');
    assert.match(css07, /\.bfx-seerr-foot\s*\{[\s\S]*?flex:\s*none;/, 'Seerr Request Modal footer (.bfx-seerr-foot) must remain pinned at the bottom');
    assert.match(combinedJs, /data-bfx-quick-uiscale="/, 'User Settings Hub must expose inline Standard | Large UI Size switcher pills');
    assert.match(combinedJs, /function syncPostPlaybackHubProgress\b/, 'Exiting playback must immediately sync PlaybackPositionTicks back to Hero & Continue Watching');
    assert.doesNotMatch(combinedJs, /if\s*\(intervalMs\s*<=\s*0\s*\|\|\s*prefersReducedMotion\(\)\)/, 'Hero progress timer must not freeze at 0% when OS reduced-motion is active');

    const wikiErrorDocsMd = fs.readFileSync(path.join(cssDir, '../../../docs/wiki/Error-Codes.md'), 'utf8');
    for (const wikiCode of ['SF-BOOT-001', 'SF-PROF-308', 'SF-API-901', 'SF-API-902', 'SF-API-903', 'SF-API-904', 'SF-API-905']) {
        assert.match(wikiErrorDocsMd, new RegExp('^##\\s+' + wikiCode + '\\b', 'm'), 'docs/wiki/Error-Codes.md must include heading anchor for ' + wikiCode);
    }
    const readmeMd = fs.readFileSync(path.join(cssDir, '../../../README.md'), 'utf8');
    assert.doesNotMatch(readmeMd, /^##\s+SF-BOOT-001\b/m, 'README.md must link to GitHub Wiki Error-Codes rather than embedding raw SF-* tables');
    assert.match(readmeMd, /StreamFlix `1\.0` Stable/i, 'README.md must document StreamFlix 1.0 Stable');
    console.log('[PASS] v1.0.6-rc.7 (1.0 Feature Freeze) Client API v1, GitHub Wiki, Seerr Footer, UI Size & Hero Progress checks verified');

    // 12. v1.0.6-rc.8 checks: Setup Wizard + Sign-In & SSO Client API Disable Toggle, OSD Network Recovery & Repo Hygiene
    assert.match(configHtmlV1, /id="WizClientApi"/, 'Guided Setup Wizard Step 4 must expose #WizClientApi enable/disable toggle');
    assert.match(configHtmlV1, /id="AuthMirrorEnableCustomClientApi"/, 'Sign-In & SSO tab must expose mirrored #AuthMirrorEnableCustomClientApi toggle');
    assert.match(configHtmlV1, /id="ClientApiDisabledHint"/, 'Admin Console must show #ClientApiDisabledHint confirmation callout when Client API is disabled');
    assert.match(combinedJs, /\.catch\(function\s*\(\)\s*\{\s*osdState\.fetching\s*=\s*false;\s*if\s*\(osdState\.infoTries\s*<\s*5\)\s*\{\s*osdState\.infoTries\+\+;\s*osdState\.infoFor\s*=\s*'';/, 'Video player refreshOsdInfo must reset osdState.infoFor on transient fetch failures so metadata retries recover');
    assert.ok(fs.existsSync(path.join(cssDir, '../../../.github/workflows/codeql.yml')), 'Repository must include CodeQL static security workflow');
    assert.ok(fs.existsSync(path.join(cssDir, '../../../.github/dependabot.yml')), 'Repository must include Dependabot configuration');
    assert.ok(fs.existsSync(path.join(cssDir, '../../../CONTRIBUTING.md')), 'Repository must include CONTRIBUTING.md');
    assert.ok(fs.existsSync(path.join(cssDir, '../../../CHANGELOG.md')), 'Repository must include CHANGELOG.md');
    console.log('[PASS] v1.0.6-rc.8 Setup Wizard & Dashboard API Disable Toggle, Player OSD Recovery & Repo Polish checks verified');

    // 13. v1.0.6-rc.9 Security Audit (SEC-01..07) & Option B Modular Architecture checks
    assert.match(combinedJs, /function openTvPairConfirmModal\b/, 'SEC-01: ?tvpair= URL handoff must open explicit user confirmation modal instead of silent auto-approval');
    assert.match(combinedJs, /return openTvPairConfirmModal\(code\);/, 'SEC-01: completePendingTvPairApprovalIfAny must delegate to openTvPairConfirmModal');
    assert.doesNotMatch(combinedJs, /adultPin:\s*String\(adultPin/, 'SEC-05: saveKidsExitSession must never store raw adultPin digits in sessionStorage');
    assert.match(combinedJs, /exitToken:\s*String\(exitToken/, 'SEC-05: saveKidsExitSession must store only server-signed exitToken');
    assert.ok(!fs.existsSync(path.join(rootDir, 'docs', 'ERROR_CODES.md')), 'Duplicate docs/ERROR_CODES.md must stay removed');
    assert.ok(!fs.existsSync(path.join(rootDir, 'docs', 'ERROR-CODES.md')), 'Duplicate docs/ERROR-CODES.md must stay removed');
    assert.ok(fs.existsSync(path.join(jsDir, '09a-smart-collections-and-catalog.js')), 'Option B: 09a-smart-collections-and-catalog.js must exist');
    assert.ok(fs.existsSync(path.join(jsDir, '09b-livetv-and-hub-render.js')) && fs.existsSync(path.join(jsDir, '09c-hero-billboard-and-trailers.js')), 'Modular 09b/09c hub & hero modules must exist');
    assert.ok(fs.existsSync(path.join(jsDir, '12b-kids-mode.js')), 'Option B: 12b-kids-mode.js must exist');
    assert.ok(fs.existsSync(path.join(jsDir, '12c-watch-together-sync.js')) && fs.existsSync(path.join(jsDir, '12d-watch-together-ui.js')), 'Modular 12c/12d Watch Together modules must exist');
    assert.ok(fs.existsSync(path.join(rootDir, 'Jellyfin.Plugin.StreamFlix', 'Controllers', 'StreamFlixController.OidcAndRelay.cs')), 'Option B: StreamFlixController.OidcAndRelay.cs must exist');
    console.log('[PASS] v1.0.6-rc.9 Security Audit (SEC-01..07) & Option B Modular Architecture verified');

    // 14. GitHub Issues #41, #43, #44, #45, #46 regression checks
    assert.match(css02, /\.streamflix-btn-primary\s*\{[\s\S]*?padding:\s*11px\s+24px;[\s\S]*?line-height:\s*18px;/, '#41: .streamflix-btn-primary must have explicit 18px line-height + 11px vertical padding (40px)');
    assert.match(combinedJs, /function isPhotoMediaItem\(item\)/, '#44: Shared isPhotoMediaItem helper must centralize Photo/PhotoAlbum detection');
    assert.match(combinedJs, /var totalMins = Math\.round\(ticks \/ 600000000\);\s*if\s*\(totalMins <= 0\)\s*\{\s*return '';\s*\}/, '#44: formatRuntimeTicks must never render "0m" for sub-minute or photo items');
    assert.match(combinedJs, /var kicker = isPhotoHero\s*\?\s*'Photos'/, '#44: Photos library/item Hero must display "Photos" label instead of "Film"');
    assert.match(combinedJs, /activeHeroLibCt === 'homevideos' && \/photo\/i\.test\(activeHeroLibName\) && item\.Type !== 'Video'/, '#44: Home Videos & Photos library must preserve Video runtime/label for real video items');
    assert.match(configHtmlV1, /#StreamFlixConfigPage\s+\.emby-checkbox-label:not\(\.hide\)\s+\.checkboxLabel\s*\{\s*margin:0\s*!important;\s*padding:0\s*!important;/, '#45: Admin page .checkboxLabel must reset Jellyfin default left padding to prevent double-indent');
    assert.match(configHtmlV1, /#StreamFlixConfigPage\s+\.checkboxContainer\s+\.fieldDescription,[\s\S]*?margin:4px 0 0\s*!important;\s*padding-left:28px\s*!important/, '#45: Admin page checkbox descriptions must align with checkbox label left offset without left margin');
    assert.match(configHtmlV1, /#StreamFlixConfigPage\s+\.bfx-prof-name\s*\{[^}]*white-space:normal;\s*overflow-wrap:anywhere;/, '#45: Admin page profile names must wrap cleanly without ellipsis truncation');
    assert.match(configHtmlV1, /#StreamFlixConfigPage\s+select\[is="emby-select"\][\s\S]*?text-overflow:ellipsis\s*!important/, '#45: Admin page select fields must not clip text abruptly');
    assert.match(css08, /#myPreferencesMenuPage\.bfx-prefs-menu-enhanced\s+a\.emby-button:not\(\.listItem\)/, '#46: Settings menu block wrapper reset must not override direct a.listItem tiles such as 2FA');
    assert.match(css08, /#myPreferencesMenuPage\s+\.bfx-prefs-group-card\s*>\s*\.listItem\s+span\.material-icons:not\(\.listItemIcon\)\s*\{\s*display:\s*none\s*!important;/, '#46: Settings menu must hide duplicate trailing material-icons chevrons on 2FA / Metadata rows');
    assert.match(css08, /#myPreferencesMenuPage\s+\.bfx-prefs-group-card\s*>\s*\.listItem:hover\s+\.bfx-prefs-row-chev/, '#46: Direct .listItem tiles must match hover chevron animation');
    console.log('[PASS] GitHub Issues #41, #43, #44, #45 & #46 regression checks verified');

    // 15. 1.0 hardening audit (Option B) regression checks
    for (const deadFn of ['openHomeLayoutCustomizerModal', 'openWatchTogetherHubModal', 'initiateProfileSwitch', 'openProfilePickerOverlay', 'openStreamFlixAdminSettings']) {
        assert.doesNotMatch(combinedJs, new RegExp('\\b' + deadFn + '\\b'), 'H2: Command palette must not reference undefined ' + deadFn + '()');
    }
    assert.match(combinedJs, /window\.__STREAMFLIX_SWITCH_PROFILE__\(p\.id\)/, 'H2: Command palette profile actions must switch via __STREAMFLIX_SWITCH_PROFILE__');
    assert.match(combinedJs, /Fields=OfficialRating,Genres&SearchTerm=[\s\S]{0,200}?remoteItems = filterItemsForKidsMode\(/, 'H2: Command palette remote search must request rating/genre fields and apply the Kids filter');
    assert.match(combinedJs, /function getPersonalRowsKey\(userId\)[\s\S]*?state\.activeProfile\.id/, 'H3: Personal rows cache must be scoped per StreamFlix profile');
    assert.match(combinedJs, /state\.itemCache = \{\};\s*state\.personalRowsByUser = \{\};/, 'H3: Profile activation must reset cached personal rows');
    assert.doesNotMatch(combinedJs, /HUB_SWR_KEY_PREFIX/, 'H3: Classic hub SWR snapshot must not use an unscoped per-user key');
    assert.match(combinedJs, /function getClassicHubSwrKey\(userId\)\s*\{\s*return getHubSwrStorageKey\(userId\) \+ '_classic';/, 'H3: Classic hub SWR snapshot must be profile-scoped');
    const quickConnectNot = ':not(.hide):not(.bfx-prefs-hidden-row):not([data-bfx-row-kind="quickconnect"])';
    const prefsBaseIdx = css08.indexOf('a.emby-button.listItem' + quickConnectNot + ',');
    const prefsHoverIdx = css08.indexOf('a.emby-button' + quickConnectNot + ':hover');
    assert.ok(prefsBaseIdx > 0 && prefsHoverIdx > prefsBaseIdx, 'H6: #46 Settings row :hover background must come after the equal-specificity transparent base rule');
    const portalAppends = [...configJs.matchAll(/parentNode !== document\.body\)\s*\{\s*document\.body\.appendChild\((\w+)\)/g)].map((m) => m[1]);
    assert.ok(portalAppends.length >= 5, 'H7: Admin Console portal modals must be detected');
    for (const portalVar of new Set(portalAppends)) {
        assert.ok(configJs.includes(portalVar + ".classList.add('bfx-portal-backdrop')"), 'H7: Admin modal "' + portalVar + '" moved to <body> must add .bfx-portal-backdrop');
    }
    assert.match(configJs, /function closeProxyGenModal\(\)\s*\{[\s\S]*?page\.appendChild\(m\)/, 'H7: Proxy generator modal must re-parent into the page when closed');
    assert.match(configJs, /function openAdminProfileEditor\(profileId\)\s*\{\s*ensureClientBundle\(\)\.then\(/, 'Admin profile editor must wait for the client bundle before opening');
    const errorCodesCs = fs.readFileSync(path.join(rootDir, 'Jellyfin.Plugin.StreamFlix', 'Services', 'StreamFlixErrorCodes.cs'), 'utf8');
    const csCodes = [...new Set([...errorCodesCs.matchAll(/"(SF-[A-Z]+-\d+)"/g)].map((m) => m[1]))].sort();
    const wikiCodes = [...new Set([...wikiErrorDocsMd.matchAll(/^##\s+(SF-[A-Z]+-\d+)\b/gm)].map((m) => m[1]))].sort();
    assert.ok(csCodes.length >= 61, 'StreamFlixErrorCodes.cs must define the full SF-* catalog');
    assert.deepStrictEqual(wikiCodes, csCodes, 'docs/wiki/Error-Codes.md headings must match StreamFlixErrorCodes.cs 1-to-1');
    const wikiProxyMd = fs.readFileSync(path.join(rootDir, 'docs', 'wiki', 'Reverse-Proxy-and-Fail2Ban.md'), 'utf8');
    assert.doesNotMatch(wikiProxyMd, /StreamFlix AuthFailure/, 'Wiki fail2ban filter must not reference a log line StreamFlix never emits');
    assert.ok(wikiProxyMd.includes('failregex = ^.*Authentication request for .* has been denied \\(IP: "<HOST>"\\)\\..*$'), 'Wiki fail2ban filter must match the Admin generator regex');
    const wikiAuthMd = fs.readFileSync(path.join(rootDir, 'docs', 'wiki', 'Authentication-and-SSO.md'), 'utf8');
    assert.doesNotMatch(wikiAuthMd + wikiProxyMd, /StreamFlix\/Google\/Callback/, 'Wiki must not document the nonexistent /StreamFlix/Google/Callback redirect URI');

    // 16. Transport security, no-store headers, SHA-pinned workflows & release provenance
    const workflowsDir = path.join(rootDir, '.github', 'workflows');
    const workflowFiles = fs.readdirSync(workflowsDir).filter((f) => /\.ya?ml$/i.test(f));
    assert.ok(workflowFiles.length >= 4, 'All core GitHub workflow files must exist');
    for (const wf of workflowFiles) {
        const lines = fs.readFileSync(path.join(workflowsDir, wf), 'utf8').split(/\r?\n/);
        for (const line of lines) {
            const trimmed = line.replace(/^\s*-\s*/, '').trim();
            if (/^uses:\s*/.test(trimmed) && !/^uses:\s*\.\//.test(trimmed)) {
                assert.match(trimmed, /^uses:\s*(['"]?)[^@\s'"]+@[0-9a-f]{40}\1(?:\s+#.*)?$/, `Workflow ${wf} action must be 40-char SHA-pinned: ${trimmed}`);
            }
        }
    }
    const buildPluginYml = fs.readFileSync(path.join(workflowsDir, 'build-plugin.yml'), 'utf8');
    assert.match(buildPluginYml, /SHA256SUMS\.txt/, 'build-plugin.yml must generate and attach SHA256SUMS.txt');
    assert.match(buildPluginYml, /actions\/attest-build-provenance@[0-9a-f]{40}/, 'build-plugin.yml must attest build provenance via SHA-pinned action');
    const ciDevYml = fs.readFileSync(path.join(workflowsDir, 'ci-dev.yml'), 'utf8');
    assert.match(ciDevYml, /Repository Security & Hygiene Gate/, 'ci-dev.yml must run the Repository Security & Hygiene Gate');

    const ctrlAuthCs = readCtrl('Auth');
    const ctrlOidcCs = fs.readFileSync(path.join(rootDir, 'Jellyfin.Plugin.StreamFlix', 'Controllers', 'StreamFlixController.OidcAndRelay.cs'), 'utf8');
    const ctrlSeerrCs = fs.readFileSync(path.join(rootDir, 'Jellyfin.Plugin.StreamFlix', 'Controllers', 'StreamFlixController.SeerrAndShowcase.cs'), 'utf8');
    const ctrlGuestCs = fs.readFileSync(path.join(rootDir, 'Jellyfin.Plugin.StreamFlix', 'Controllers', 'StreamFlixController.GuestPasses.cs'), 'utf8');
    assert.match(ctrlAuthCs, /TestOAuthConfig\([\s\S]{0,120}SetNoStoreSecurityHeaders\(\);/, 'TestOAuthConfig must send no-store security headers');
    assert.match(ctrlOidcCs, /BeginOidcSignIn\([\s\S]{0,120}SetNoStoreSecurityHeaders\(\);/, 'BeginOidcSignIn must send no-store security headers');
    assert.match(ctrlOidcCs, /StartOidcSignIn\([\s\S]{0,220}SetNoStoreSecurityHeaders\(\);/, 'StartOidcSignIn must send no-store security headers');
    assert.match(ctrlOidcCs, /CompleteOidcHandoff\([\s\S]{0,120}SetNoStoreSecurityHeaders\(\);/, 'CompleteOidcHandoff must send no-store security headers');
    assert.match(ctrlOidcCs, /TestOidcConfig\([\s\S]{0,120}SetNoStoreSecurityHeaders\(\);/, 'TestOidcConfig must send no-store security headers');
    assert.match(ctrlSeerrCs, /GetPopularScores\([\s\S]{0,120}SetNoStoreSecurityHeaders\(\);/, 'GetPopularScores must send no-store security headers');
    assert.match(ctrlOidcCs, /AppendHandoffCookie\(/, 'OIDC handoff/state cookies must use HTTPS __Host- prefix helpers');
    assert.match(ctrlGuestCs, /AppendHandoffCookie\(/, 'Guest Pass handoff cookies must use HTTPS __Host- prefix helpers');

    // 17. Icon catalog completeness & 1.0 release version parity
    const iconPathsMatch = combinedJs.match(/var ICON_PATHS = \{([\s\S]*?)\n    \};/);
    assert.ok(iconPathsMatch, 'ICON_PATHS map must exist in client JS bundle');
    const definedIcons = new Set([...iconPathsMatch[1].matchAll(/^\s*['"]?([a-zA-Z0-9_]+)['"]?\s*:/gm)].map((m) => m[1]));
    const iconRefRe = /\b(?:icon|iconLabel)\(\s*(?:'([a-zA-Z0-9_]+)'|[^'"(),?]+\?\s*'([a-zA-Z0-9_]+)'\s*:\s*'([a-zA-Z0-9_]+)')|iconName\s*:\s*'([a-zA-Z0-9_]+)'/g;
    let ternaryIconRefs = 0;
    for (const m of combinedJs.matchAll(iconRefRe)) {
        if (m[2]) ternaryIconRefs++;
        for (const key of m.slice(1).filter(Boolean)) {
            assert.ok(definedIcons.has(key), `Unknown icon key "${key}" referenced in Web/js bundle`);
        }
    }
    assert.ok(ternaryIconRefs > 0, 'Icon key scan must cover ternary icon()/iconLabel() branches');
    const csprojText = fs.readFileSync(path.join(rootDir, 'Jellyfin.Plugin.StreamFlix', 'Jellyfin.Plugin.StreamFlix.csproj'), 'utf8');
    const buildYamlText = fs.readFileSync(path.join(rootDir, 'build.yaml'), 'utf8');
    const csprojVer = (csprojText.match(/<StreamFlixVersion[^>]*>([^<]+)<\/StreamFlixVersion>/) || [])[1];
    const jsVer = (combinedJs.match(/var VERSION = '([^']+)';/) || [])[1];
    const yamlVer = (buildYamlText.match(/^version:\s*"([^"]+)"/m) || [])[1];
    const wfVer = (buildPluginYml.match(/PLUGIN_VERSION:\s*"([^"]+)"/) || [])[1];
    assert.ok(csprojVer && csprojVer === jsVer && csprojVer === yamlVer && csprojVer === wfVer,
        `Version mismatch across .csproj (${csprojVer}), JS (${jsVer}), build.yaml (${yamlVer}), and build-plugin.yml (${wfVer})`);
    assert.match(css07, /\.bfx-seerr-card-cta\s*\{[^}]*flex:\s*1 1 0%?;[^}]*height:\s*28px;[^}]*border-radius:\s*8px;/, 'Seerr card CTA must use matched 28px height, 8px radius, and flex: 1 1 0 to prevent clipping on narrow cards');
    assert.match(css07, /\.bfx-seerr-card-cta\s*>\s*span:not\(\.bfx-qbtn-mini-spin\)\s*\{[^}]*min-width:\s*0;[^}]*text-overflow:\s*ellipsis;/, 'Seerr card CTA text span must truncate cleanly without clipping its leading icon');
    assert.match(css07, /\.bfx-seerr-quick-btns\s+\.streamflix-qbtn\s*\{[^}]*width:\s*28px;[^}]*height:\s*28px;[^}]*border-radius:\s*8px;/, 'Seerr card details button must match the 28px height and 8px radius of the CTA');

    // 18. Same-Screen Co-Watching ("Watching on This Screen") & static-analysis hardening invariants
    const ctrlWpCs = fs.readFileSync(path.join(rootDir, 'Jellyfin.Plugin.StreamFlix', 'Controllers', 'StreamFlixController.WatchParty.cs'), 'utf8');
    assert.match(ctrlWpCs, /\[HttpPost\("WatchParty\/CoWatchProgress"\)\]/, 'Co-Watch progress sync POST endpoint must exist');
    assert.match(ctrlWpCs, /SyncCoWatchProgress[\s\S]{0,600}SetNoStoreSecurityHeaders\(\);/, 'SyncCoWatchProgress must send no-store headers');
    assert.match(ctrlWpCs, /SyncCoWatchProgress[\s\S]{0,1200}IsGuestSession\(caller\)/, 'SyncCoWatchProgress must deny Guest Pass sessions');
    assert.match(ctrlWpCs, /SyncCoWatchProgress[\s\S]{0,1600}sourceProfile == null \? !effectiveAdmin : IsExternalUserProfile\(sourceProfile\)/, 'SyncCoWatchProgress must deny external and unmapped non-admin callers');
    assert.match(ctrlWpCs, /SyncCoWatchProgress[\s\S]{0,2200}TryConsumeRateWindow\(/, 'SyncCoWatchProgress must enforce rate limiting');
    assert.match(ctrlWpCs, /IsCoWatchPlayableItem\(libItem\)/, 'SyncCoWatchProgress must restrict targets to playable media');
    assert.match(ctrlWpCs, /IsKidsSafeOfficialRating\(/, 'SyncCoWatchProgress must enforce Kids rating checks on Kids target profiles');
    assert.match(ctrlWpCs, /SaveUserDataCompat\(/, 'SyncCoWatchProgress must use cross-ABI SaveUserDataCompat');
    assert.match(ctrlOidcCs, /LocalRedirect\(BuildOidcReturnUrl\(/, 'OIDC local return redirects must use LocalRedirect');
    assert.match(ctrlGuestCs, /LocalRedirect\(BuildGuestReturnUrl\(/, 'Guest Pass local return redirects must use LocalRedirect');
    assert.match(ctrlAuthCs, /first Google sign-in claimed; initial account added to Approved Google Accounts/, 'First-claim log must use a constant message');
    assert.doesNotMatch(ctrlAuthCs, /sign-in claimed[^\n]*\{Email\}/i, 'First-claim log must not include email addresses');
    assert.match(combinedJs, /CO_WATCH_PROFILES_KEY = 'streamflix_cowatch_profiles_v1'/, 'Co-watch tagged profiles must use per-tab sessionStorage key');
    assert.match(combinedJs, /\/StreamFlix\/WatchParty\/CoWatchProgress/, 'Frontend must POST co-watch playback progress to backend');
    assert.match(combinedJs, /onCoWatchVideoEvent\('ended'/, 'Video player ended event must flush co-watch completion');
    assert.match(combinedJs, /onCoWatchOsdTeardown\(osdState\.info, endedPosTicks/, 'Video player teardown must flush final co-watch progress for the resolved OSD item only');
    assert.match(combinedJs, /sanitizeCoWatchForActiveProfile\(\)/, 'Profile activation must sanitize active co-watch list');
    assert.match(combinedJs, /clearCoWatchProfiles\(\)/, 'Household sign-out must clear tagged co-watch profiles');
    assert.match(css09, /\.bfx-cowatch-card\s*\{/, 'Co-watch modal card styles must exist in 09a-kids-and-watch-together.css');
    assert.match(css09, /\.bfx-cowatch-av\s*\{[^}]*position:\s*relative;[^}]*overflow:\s*hidden;/, 'Co-watch profile avatar must clip custom avatar photos cleanly');

    // 19. Empty-password linked profile Health Check warning & 1-click remediation invariants
    const ctrlHubCs = fs.readFileSync(path.join(rootDir, 'Jellyfin.Plugin.StreamFlix', 'Controllers', 'StreamFlixController.HubBootstrap.cs'), 'utf8');
    const ctrlMainCs = fs.readFileSync(path.join(rootDir, 'Jellyfin.Plugin.StreamFlix', 'Controllers', 'StreamFlixController.cs'), 'utf8');
    assert.match(ctrlHubCs, /\[HttpGet\("Admin\/HealthCheck"\)\][\s\S]{0,120}\[HttpGet\("AdminConfig\/HealthCheck"\)\]/, 'HealthCheck must serve both /StreamFlix/Admin/HealthCheck and /StreamFlix/AdminConfig/HealthCheck');
    assert.match(ctrlHubCs, /"SF-HC-11"[\s\S]{0,200}Linked Profile Password Security/, 'HealthCheck must include SF-HC-11 Linked Profile Password Security check');
    assert.match(ctrlHubCs, /\[HttpPost\("Admin\/RandomizeEmptyPasswords"\)\]/, 'Admin empty-password remediation endpoint must exist at POST /StreamFlix/Admin/RandomizeEmptyPasswords');
    assert.match(ctrlHubCs, /\[HttpPost\("AdminConfig\/RandomizeEmptyPasswords"\)\]/, 'Empty-password remediation endpoint must also exist at POST /StreamFlix/AdminConfig/RandomizeEmptyPasswords');
    const clearSeerrHandler = (configJs.match(/\$\('#ClearSeerrApiKeyBtn'\)\.addEventListener\('click', function \(\) \{[\s\S]*?\n\s*\}\);/) || [''])[0];
    assert.ok(clearSeerrHandler, '#ClearSeerrApiKeyBtn click handler must exist');
    assert.doesNotMatch(clearSeerrHandler, /cfg\.emptyPasswordProfiles/, '#ClearSeerrApiKeyBtn click handler must not reference out-of-scope cfg.emptyPasswordProfiles');
    assert.match(ctrlHubCs, /RandomizeEmptyProfilePasswords\(\)[\s\S]{0,350}SetNoStoreSecurityHeaders\(\);/, 'RandomizeEmptyProfilePasswords must send no-store security headers');
    assert.match(ctrlHubCs, /RandomizeEmptyProfilePasswords\(\)[\s\S]{0,550}IsEffectiveActiveAdmin\(caller\)/, 'RandomizeEmptyProfilePasswords must require an effective active admin');
    assert.match(ctrlHubCs, /RandomizeEmptyProfilePasswords\(\)[\s\S]{0,1100}TryConsumeRateWindow\(/, 'RandomizeEmptyProfilePasswords must enforce rate limiting');
    assert.match(ctrlHubCs, /RandomizeEmptyProfilePasswords\(\)[\s\S]{0,1500}Retry-After/, 'RandomizeEmptyProfilePasswords must set Retry-After header when rate limited');
    assert.match(ctrlHubCs, /RandomizeEmptyLinkedUserPasswordsAsync\(/, 'RandomizeEmptyProfilePasswords must delegate to RandomizeEmptyLinkedUserPasswordsAsync');
    assert.match(ctrlMainCs, /emptyPasswordProfiles\s*=/, 'AdminConfig response must surface emptyPasswordProfiles for immediate Profiles section warning');
    assert.match(configShellHtml, /id="StreamFlixEmptyPwdWarning"/, 'Admin Console Profiles section must include empty-password warning callout');
    assert.match(configShellHtml, /id="StreamFlixRandomizeEmptyPwdProfilesBtn"/, 'Admin Console Profiles section must include 1-click Randomize Empty Passwords button');
    assert.match(configShellHtml, /id="StreamFlixRandomizeEmptyPwdHealthBtn"/, 'Admin Console Health Check section must include 1-click Randomize Empty Passwords button');
    assert.match(configJs, /streamflixApi\('GET', 'Admin\/HealthCheck'\)/, 'Admin Console Health Check must query /StreamFlix/Admin/HealthCheck');
    assert.match(configJs, /streamflixApi\('POST', 'Admin\/RandomizeEmptyPasswords'/, 'Admin Console remediation button must POST to /StreamFlix/Admin/RandomizeEmptyPasswords');
    assert.match(configJs, /function runRandomizeEmptyPasswords\(\)[\s\S]{0,900}runHealthCheckNow\(\)/, 'Randomize Empty Passwords action must refresh the Health Check afterward');

    // 20. Video playback transparency regression guard across all visual presets, Kids Mode, Settings & native players
    assert.equal(cssFiles[cssFiles.length - 1], '09b-livetv-fallbacks-and-safeguards.css', '09b-livetv-fallbacks-and-safeguards.css must be the final stylesheet in ClientStyles bundle order');
    // Older engines (QtWebEngine 5.15 / Safari < 15.4) drop a whole rule when one selector is unsupported:
    // every :has() rule outside @supports must be isolated, and :not() must stay CSS3 (no `:not(a, b)` lists).
    // uses shared splitTopLevel from context.mjs
    const ruleSelectors = (css) => {
        const out = [], stack = [];
        let buf = '';
        for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
            if (ch === '{') {
                const prelude = buf.trim();
                if (!prelude.startsWith('@') && !stack.includes(true)) out.push(prelude);
                stack.push(prelude.startsWith('@supports'));
                buf = '';
            } else if (ch === '}') { stack.pop(); buf = ''; } else if (ch === ';') buf = ''; else buf += ch;
        }
        return out;
    };
    for (const cf of cssFiles) {
        for (const sel of ruleSelectors(fs.readFileSync(path.join(cssDir, cf), 'utf8'))) {
            if (sel.includes(':has(')) {
                const mixed = splitTopLevel(sel).filter((part) => !part.includes(':has('));
                assert.deepEqual(mixed, [], `${cf}: :has() rule must not share a selector list with standard selectors: ${mixed.join(', ')}`);
            }
            for (let i = sel.indexOf(':not('); i !== -1; i = sel.indexOf(':not(', i + 5)) {
                let depth = 0, j = i + 4;
                for (; j < sel.length; j++) {
                    if (sel[j] === '(') depth++;
                    else if (sel[j] === ')' && --depth === 0) break;
                }
                const arg = sel.slice(i + 5, j);
                assert.equal(splitTopLevel(arg).length, 1, `${cf}: CSS4 :not() selector list is unsupported on older engines: :not(${arg})`);
            }
        }
    }
    const videoGuard = 'html:not\\(\\.bfx-in-video\\):not\\(\\.transparentDocument\\):not\\(\\.backgroundContainer-transparent\\):not\\(\\.bfx-native-exo-playing\\)';
    const bodyGuard = ':not\\(\\.streamflix-in-video-player\\):not\\(\\.bfx-native-exo-playing\\)';
    assert.match(css01, new RegExp(`html\\.bfx-active-html${videoGuard.slice(4)},\\s*${videoGuard} body\\.bfx-active${bodyGuard},\\s*${videoGuard} body\\.bfx-active${bodyGuard} \\.backgroundContainer:not\\(\\.backgroundContainer-transparent\\)\\s*\\{`),
        'Global cinema background must exclude html.transparentDocument and all video player states');
    assert.match(css01, new RegExp(`${videoGuard}:has\\(`), 'Isolated :has() html background rule must exclude html.transparentDocument');
    assert.match(css01, new RegExp(`${videoGuard} body\\.bfx-active${bodyGuard} \\.backgroundContainer\\.withBackdrop:not\\(\\.backgroundContainer-transparent\\)\\s*\\{`),
        'Backdrop gradient must exclude html.transparentDocument and all video player states');
    assert.match(css01, /html\.bfx-in-video,\s*html\.transparentDocument,\s*html\.backgroundContainer-transparent,\s*body\.transparentDocument,\s*body\.streamflix-in-video-player,/,
        'Early transparency block must cover Jellyfin html.transparentDocument');
    for (const preset of ['oled', 'glass', 'midnight']) {
        const presetSel = `${videoGuard} body\\.bfx-active\\[data-bfx-preset="${preset}"\\]${bodyGuard}`;
        assert.match(css01, new RegExp(`${presetSel},\\s*${presetSel} \\.backgroundContainer:not\\(\\.backgroundContainer-transparent\\),\\s*${presetSel} #indexPage\\s*[,{]`),
            `Visual preset "${preset}" body, .backgroundContainer & #indexPage backgrounds must exclude html.transparentDocument and all video player states`);
        assert.doesNotMatch(css01, new RegExp(`(^|,)\\s*body\\.bfx-active\\[data-bfx-preset="${preset}"\\]\\s+#indexPage`, 'm'),
            `Visual preset "${preset}" must not keep an unguarded opaque #indexPage background`);
    }
    assert.match(css01, new RegExp(`${videoGuard} body\\.bfx-active\\[data-bfx-preset="oled"\\]${bodyGuard} #streamflix-cinema-hub\\s*\\{`), 'OLED Cinema Hub background must exclude video player states');
    assert.match(css08, new RegExp(`${videoGuard} body\\.bfx-settings-route${bodyGuard}\\s*\\{`), 'Settings route ambient body gradient must exclude video player states');
    assert.match(css09, new RegExp(`${videoGuard} body\\.bfx-kids-mode${bodyGuard}\\s*\\{`), 'Kids Mode ambient body gradient must exclude video player states');
    assert.match(css08, /body\.bfx-phone-mode\.bfx-mobile-dock-ready:not\(\.bfx-tv-mode\):not\(\.streamflix-in-video-player\):not\(\.bfx-native-exo-playing\)[^{]*::after\s*\{/,
        'Mobile dock bottom scrim must hide during native ExoPlayer playback');
    assert.match(css08, /body\.bfx-phone-mode\.bfx-mobile-dock-ready:not\(\.bfx-tv-mode\):not\(\.streamflix-in-video-player\):not\(\.bfx-native-exo-playing\)[^{]*#streamflix-mobile-dock\s*\{/,
        'Mobile dock must hide during native ExoPlayer playback');
    const cssLast = fs.readFileSync(path.join(cssDir, cssFiles[cssFiles.length - 1]), 'utf8');
    const safeguard = (cssLast.match(/Authoritative End-of-Bundle Video Player Transparency Safeguard[\s\S]*?\*\/\s*([^{]+)\{([^}]*)\}/) || []);
    assert.ok(safeguard[1], 'End-of-bundle video transparency safeguard must exist');
    assert.match(safeguard[2], /background:\s*transparent\s*!important;\s*background-color:\s*transparent\s*!important;\s*background-image:\s*none\s*!important;/,
        'End-of-bundle safeguard must force transparent background and background-image: none during playback');
    const safeguardSelectors = splitTopLevel(safeguard[1]);
    for (const sel of ['html.transparentDocument', 'body.transparentDocument', '.backgroundContainer.backgroundContainer-transparent',
        'body.bfx-active[data-bfx-preset] .backgroundContainer.backgroundContainer-transparent',
        'body.bfx-active[data-bfx-preset].streamflix-in-video-player #indexPage', 'body.bfx-active[data-bfx-preset].bfx-native-exo-playing #indexPage',
        ...['bfx-in-video', 'transparentDocument', 'backgroundContainer-transparent', 'bfx-native-exo-playing'].flatMap((c) => [
            `html.${c}`, `html.${c} body.bfx-active[data-bfx-preset]`, `html.${c} body.bfx-active[data-bfx-preset] .backgroundContainer`, `html.${c} body.bfx-active[data-bfx-preset] #indexPage`])]) {
        assert.ok(safeguardSelectors.includes(sel), `End-of-bundle safeguard must include \`${sel}\``);
    }
    assert.match(css09, /html\.bfx-in-video \.backdropContainer,\s*html\.transparentDocument \.backdropContainer,\s*html\.bfx-native-exo-playing \.backdropContainer,\s*body\.streamflix-in-video-player \.backdropContainer,\s*body\.bfx-native-exo-playing \.backdropContainer\s*\{\s*display:\s*none\s*!important;\s*opacity:\s*0\s*!important;\s*\}/,
        'Lingering .backdropContainer must be hidden during playback');
    assert.match(css09, new RegExp(`${videoGuard} body\\.bfx-active\\[data-bfx-preset\\]${bodyGuard}:has\\(\\.backgroundContainer\\.backgroundContainer-transparent\\) #indexPage\\s*\\{`),
        'Isolated :has() frame-0 safeguard must mirror the preset video guard and also clear #indexPage');

    // isVideoPlayerActive(): foreground playback only (never Theme Videos, background browsing, or reverse-proxy /video/ subpaths)
    const isVideoPlayerActiveSrc = (readJsPrefix('06').match(/function isVideoPlayerActive\(\) \{[\s\S]*?\n {4}\}\n/) || [])[0];
    assert.ok(isVideoPlayerActiveSrc, 'isVideoPlayerActive() must exist in 06a-header-brand-and-account-menu.js');
    const probeVideoActive = ({ hash = '', pathname = '/web/index.html', pages = [], onTop = false, video = {}, fs: fsMode = null, withBackdrop = false, docClasses = [], osdBottom = false } = {}) => {
        const container = { contains: (el) => el === container || el === htmlVideo };
        const htmlVideo = video && { offsetWidth: 1280, offsetHeight: 720, paused: false, ended: false, readyState: 4, closest: () => container, ...video };
        const visiblePage = (pred) => pages.find((p) => !p.hidden && pred(p)) || null;
        const docClassSet = new Set(docClasses);
        const document = {
            documentElement: { classList: { contains: (c) => docClassSet.has(c) } },
            fullscreenElement: fsMode === 'video' ? htmlVideo : fsMode === 'container' ? container : null,
            querySelector(sel) {
                if (sel === '#videoOsdPage:not(.hide)') return visiblePage((p) => p.id === 'videoOsdPage');
                if (sel === '.mainAnimatedPages > .page:not(.hide):not(#videoOsdPage)') return visiblePage((p) => p.id !== 'videoOsdPage');
                if (sel.includes('.videoPlayerContainer-onTop')) return onTop ? { offsetWidth: 1280, offsetHeight: 720 } : null;
                if (sel.includes('video.htmlvideoplayer')) return htmlVideo || null;
                if (sel === '.backgroundContainer.withBackdrop') return withBackdrop ? {} : null;
                if (sel === '.videoOsdBottom:not(.hide)') return osdBottom ? {} : null;
                throw new Error(`Unexpected isVideoPlayerActive() selector: ${sel}`);
            },
        };
        return vm.runInContext(`${isVideoPlayerActiveSrc}\nisVideoPlayerActive();`, vm.createContext({ window: { location: { hash, pathname } }, document }));
    };
    const osdHidden = { id: 'videoOsdPage', hidden: true };
    for (const [label, opts] of [
        ['#/video hash', { hash: '#/video', video: null }],
        ['#!/video hash', { hash: '#!/video', video: null }],
        ['html.transparentDocument (webOS/TV)', { docClasses: ['transparentDocument'], video: null }],
        ['html.backgroundContainer-transparent (webOS/TV)', { docClasses: ['backgroundContainer-transparent'], video: null }],
        ['visible #videoOsdPage', { pages: [{ id: 'videoOsdPage' }], video: null }],
        ['.videoPlayerContainer-onTop', { onTop: true, video: null }],
        ['iOS webkitDisplayingFullscreen', { pages: [{ id: 'itemDetailPage' }], video: { paused: true, webkitDisplayingFullscreen: true } }],
        ['document.fullscreenElement on video', { pages: [{ id: 'indexPage' }], fs: 'video' }],
        ['document.fullscreenElement on player container', { withBackdrop: true, fs: 'container' }],
        ['foreground playing HTML5 video', { pages: [osdHidden] }],
        ['TV layout playing video with visible .videoOsdBottom', { docClasses: ['layout-tv'], pages: [{ id: 'indexPage' }], osdBottom: true }],
    ]) {
        assert.equal(probeVideoActive(opts), true, `isVideoPlayerActive() must return true for ${label}`);
    }
    for (const [label, opts] of [
        ['Theme Video behind #itemDetailPage', { pages: [osdHidden, { id: 'itemDetailPage' }] }],
        ['background video behind #indexPage', { pages: [osdHidden, { id: 'indexPage' }] }],
        ['background video behind .backgroundContainer.withBackdrop', { pages: [osdHidden], withBackdrop: true }],
        ['paused video without fullscreen', { video: { paused: true } }],
        ['ended video without fullscreen', { video: { ended: true } }],
        ['unbuffered video (readyState < 2)', { video: { readyState: 1 } }],
        ['tiny inline video', { video: { offsetWidth: 80 } }],
        ['reverse-proxy /video/web/index.html on #/home', { hash: '#/home', pathname: '/video/web/index.html', pages: [{ id: 'indexPage' }], video: null }],
    ]) {
        assert.equal(probeVideoActive(opts), false, `isVideoPlayerActive() must return false for ${label}`);
    }
}
