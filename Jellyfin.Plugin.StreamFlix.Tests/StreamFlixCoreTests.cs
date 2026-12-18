using System;
using System.Collections.Generic;
using Jellyfin.Data;
using Jellyfin.Plugin.StreamFlix.Configuration;
using Jellyfin.Plugin.StreamFlix.Controllers;
using Jellyfin.Plugin.StreamFlix.Services;
using Xunit;

namespace Jellyfin.Plugin.StreamFlix.Tests;


public partial class StreamFlixCoreTests
{
    [Fact]
    public void LiveTvCompatibility_DefaultsToFalseAndRespectsExplicitUserPermissions()
    {
        var defaultCfg = new PluginConfiguration();
        Assert.False(defaultCfg.EnableLiveTv);

        var defaultReq = new SaveAdminConfigRequest();
        Assert.False(defaultReq.EnableLiveTv);

        var defaultProf = new StreamFlixProfileConfig();
        Assert.False(defaultProf.LiveTvPermissionInitialized);

        var allowedUser = new FakeUserEntity();
        allowedUser.Permissions.Add(new FakePerm { Kind = "EnableLiveTvAccess", Value = true });
        Assert.True(StreamFlixStartupTask.HasLiveTvAccessCompat(allowedUser));

        var deniedUser = new FakeUserEntity();
        deniedUser.Permissions.Add(new FakePerm { Kind = "EnableLiveTvAccess", Value = false });
        Assert.False(StreamFlixStartupTask.HasLiveTvAccessCompat(deniedUser));

        // Pre-existing plugin user with populated Permissions but no EnableLiveTvAccess entry yet:
        // Jellyfin's HasPermission evaluates missing permission rows as false until initialized.
        var preExistingPluginUser = new FakeUserEntity();
        preExistingPluginUser.Permissions.Add(new FakePerm { Kind = "EnableMediaPlayback", Value = true });
        Assert.False(StreamFlixStartupTask.HasLiveTvAccessCompat(preExistingPluginUser));

        // TrySetUserPermissionCompat flips an existing EnableLiveTvAccess row cleanly
        Assert.True(StreamFlixStartupTask.TrySetUserPermissionCompat(deniedUser, "EnableLiveTvAccess", true));
        Assert.True(StreamFlixStartupTask.HasLiveTvAccessCompat(deniedUser));
        Assert.False(StreamFlixStartupTask.TrySetUserPermissionCompat(deniedUser, "EnableLiveTvAccess", true));
        Assert.True(StreamFlixStartupTask.TrySetUserPermissionCompat(deniedUser, "EnableLiveTvAccess", false));
        Assert.False(StreamFlixStartupTask.HasLiveTvAccessCompat(deniedUser));
    }

    [Fact]
    public void NormalizeNavHiddenBuiltIns_PreservesLiveTvAndStripsInvalidEntries()
    {
        var normalized = StreamFlixController.NormalizeNavHiddenBuiltIns(
            new[] { "Series", " livetv ", "MOVIES", "unknown_tab", string.Empty, null, "LIVETV", "hot" });
        Assert.Equal(new[] { "series", "livetv", "movies", "hot" }, normalized);
        Assert.Empty(StreamFlixController.NormalizeNavHiddenBuiltIns(null));
    }

    [Fact]
    public void HeroTrailerPreviewAndHomeRows_DefaultEnabledAndNormalizeCleanly()
    {
        var defaultCfg = new PluginConfiguration();
        Assert.True(defaultCfg.EnableHeroTrailerPreview);
        Assert.False(defaultCfg.MigratedHeroYouTubeTrailers);
        Assert.Empty(defaultCfg.HomeRowOrder);
        Assert.Empty(defaultCfg.HomeHiddenRows);

        var defaultReq = new SaveAdminConfigRequest();
        Assert.True(defaultReq.EnableHeroTrailerPreview);

        var normalizedOrder = StreamFlixController.NormalizeHomeRowIds(
            new[] { " Movies ", "TOP10", "resume", "invalid_row", "movies", "LIVETV", string.Empty, null, "watchagain" });
        Assert.Equal(new[] { "movies", "top10", "resume", "livetv", "watchagain" }, normalizedOrder);
        Assert.Empty(StreamFlixController.NormalizeHomeRowIds(null));
    }

    [Fact]
    public void SeerrDiscoverRows_DefaultOn_KnownRowIdsAndCategories()
    {
        Assert.True(new PluginConfiguration().EnableSeerrDiscoverRows);
        Assert.True(new PluginConfiguration().ShowHeroBadges);
        Assert.True(new PluginConfiguration().ShowTop10RankBadges);
        Assert.Null(new SaveAdminConfigRequest().ShowHeroBadges);
        Assert.Null(new SaveAdminConfigRequest().EnableSeerrDiscoverRows);

        var normalized = StreamFlixController.NormalizeHomeRowIds(
            new[] { "SeerrTrending", "seerrmovies", "seerrtv", "seerrunknown" });
        Assert.Equal(new[] { "seerrtrending", "seerrmovies", "seerrtv" }, normalized);

        Assert.Equal("trending", StreamFlixSeerrService.NormalizeDiscoverCategory(" Trending "));
        Assert.Equal("movies", StreamFlixSeerrService.NormalizeDiscoverCategory("movie"));
        Assert.Equal("tv", StreamFlixSeerrService.NormalizeDiscoverCategory("series"));
        Assert.Null(StreamFlixSeerrService.NormalizeDiscoverCategory("person"));
        Assert.Equal(new[] { "trending", "movies", "tv" }, StreamFlixSeerrService.DiscoverCategoryIds);
    }

    [Theory]
    [InlineData("https://www.youtube.com/watch?v=zSWdZVtXT7E", "zSWdZVtXT7E")]
    [InlineData("https://m.youtube.com/watch?list=PL123&v=zSWdZVtXT7E&t=12s", "zSWdZVtXT7E")]
    [InlineData("https://youtu.be/zSWdZVtXT7E?si=abc123", "zSWdZVtXT7E")]
    [InlineData("https://www.youtube-nocookie.com/embed/zSWdZVtXT7E?autoplay=1", "zSWdZVtXT7E")]
    [InlineData("https://www.youtube.com/shorts/zSWdZVtXT7E", "zSWdZVtXT7E")]
    [InlineData("zSWdZVtXT7E", "zSWdZVtXT7E")]
    [InlineData("https://vimeo.com/123456789", null)]
    [InlineData("not-a-valid-id", null)]
    [InlineData("", null)]
    public void ExtractYouTubeVideoId_ParsesAllYouTubeFormatsStrictly(string raw, string? expected)
    {
        Assert.Equal(expected, StreamFlixController.ExtractYouTubeVideoId(raw));
    }

    [Fact]
    public void BuildYouTubeEmbedRelayHtml_IncludesError153ReferrerPolicyAndPostMessageBridge()
    {
        var html = StreamFlixController.BuildYouTubeEmbedRelayHtml("zSWdZVtXT7E", autoplay: true, mute: true, controls: false, loop: false, startSeconds: 10);
        Assert.Contains("meta name=\"referrer\" content=\"strict-origin-when-cross-origin\"", html);
        Assert.Contains("referrerpolicy=\"strict-origin-when-cross-origin\"", html);
        Assert.Contains("https://www.youtube-nocookie.com/embed/", html);
        Assert.Contains("autoplay=1&mute=1&controls=0", html);
        Assert.Contains("&start=10", html);
        Assert.Contains("streamflix-yt", html);
    }

    [Fact]
    public void HomePreferences_OrderedViewsAndHomeSectionsRespectUserConfiguration()
    {
        var gMovies = Guid.Parse("10000000-0000-0000-0000-000000000001");
        var gShows = Guid.Parse("20000000-0000-0000-0000-000000000002");
        var gAnimeMovies = Guid.Parse("30000000-0000-0000-0000-000000000003");
        var gAnimeShows = Guid.Parse("40000000-0000-0000-0000-000000000004");
        var gUnrankedDocs = Guid.Parse("50000000-0000-0000-0000-000000000005");

        var folders = new[]
        {
            (Id: gAnimeMovies, Name: "Anime Movies"),
            (Id: gAnimeShows, Name: "Anime Shows"),
            (Id: gUnrankedDocs, Name: "Documentaries"),
            (Id: gMovies, Name: "Movies"),
            (Id: gShows, Name: "TV Shows"),
        };

        // User configured Library Order: Anime Shows -> Movies -> Anime Movies -> TV Shows (with Documentaries newly added & unranked)
        var orderedViews = new[]
        {
            gAnimeShows.ToString("D"),
            gMovies.ToString("N"),
            gAnimeMovies.ToString("N"),
            gShows.ToString("D"),
        };

        var sorted = JellyfinCompat.SortItemsByOrderedViews(
            folders,
            orderedViews,
            f => f.Id,
            f => f.Name);

        Assert.Equal(
            new[] { "Anime Shows", "Movies", "Anime Movies", "TV Shows", "Documentaries" },
            sorted.Select(f => f.Name).ToArray());

        // Empty CustomPrefs -> HasCustomSections is false so default layout applies
        var emptyParsed = JellyfinCompat.ParseHomeSectionsFromCustomPrefs(new Dictionary<string, string?>
        {
            ["chromecastVersion"] = "stable",
        });
        Assert.False(emptyParsed.HasCustomSections);
        Assert.Empty(emptyParsed.Sections);

        // Configured Home Screen Sections 1–9 (Issue #23 user configuration)
        var customParsed = JellyfinCompat.ParseHomeSectionsFromCustomPrefs(new Dictionary<string, string?>
        {
            ["homesection0"] = "librarybuttons",
            ["homesection1"] = "resume",
            ["homesection2"] = "nextup",
            ["homesection3"] = "latestmedia",
            ["homesection4"] = "resumebook",
            ["homesection5"] = "livetv",
            ["homesection6"] = "resumeaudio",
            ["homesection7"] = "none",
            ["homesection8"] = "none",
        });
        Assert.True(customParsed.HasCustomSections);
        Assert.Equal(
            new[]
            {
                "smalllibrarytiles",
                "resume",
                "nextup",
                "latestmedia",
                "resumebook",
                "livetv",
                "resumeaudio",
                "none",
                "none",
                "none",
            },
            customParsed.Sections);
    }

    [Theory]
    [InlineData("oled", "oled")]
    [InlineData("  GLASS ", "glass")]
    [InlineData("Midnight", "midnight")]
    [InlineData("netflix", "netflix")]
    [InlineData("invalid_theme", "netflix")]
    [InlineData("", "netflix")]
    [InlineData(null, "netflix")]
    public void NormalizeVisualPreset_ValidatesAndFallsBackToNetflix(string? input, string expected)
    {
        Assert.Equal(expected, StreamFlixController.NormalizeVisualPreset(input));
    }

    [Theory]
    [InlineData("compact", "compact")]
    [InlineData("  LARGE ", "large")]
    [InlineData("Standard", "standard")]
    [InlineData("huge", "standard")]
    [InlineData("", "standard")]
    [InlineData(null, "standard")]
    public void NormalizeCardDensity_ValidatesAndFallsBackToStandard(string? input, string expected)
    {
        Assert.Equal(expected, StreamFlixController.NormalizeCardDensity(input));
    }

    [Fact]
    public void PluginConfiguration_DefaultsForV099Features_AreEnabledAndStandard()
    {
        var cfg = new PluginConfiguration();
        Assert.True(cfg.EnableRichDetailBadges);
        Assert.True(cfg.EnableSkipIntro);
        Assert.Equal("netflix", cfg.VisualPreset);
        Assert.Equal("standard", cfg.CardDensity);
        Assert.False(Plugin.HasMeaningfulUserConfig(cfg));

        // Customizing any v0.9.9 setting marks configuration as meaningful for shadow backup persistence
        var presetCfg = new PluginConfiguration { VisualPreset = "oled" };
        Assert.True(Plugin.HasMeaningfulUserConfig(presetCfg));

        var densityCfg = new PluginConfiguration { CardDensity = "large" };
        Assert.True(Plugin.HasMeaningfulUserConfig(densityCfg));

        var skipDisabledCfg = new PluginConfiguration { EnableSkipIntro = false };
        Assert.True(Plugin.HasMeaningfulUserConfig(skipDisabledCfg));

        var badgesDisabledCfg = new PluginConfiguration { EnableRichDetailBadges = false };
        Assert.True(Plugin.HasMeaningfulUserConfig(badgesDisabledCfg));
    }

    [Fact]
    public void SubpathInjection_ZeroFlashCloak_BootGuard_AndBrotliAssets_WorkEndToEnd()
    {
        Assert.Equal("/jellyfin", StreamFlixStartupFilter.ResolveSubpathPrefix("/jellyfin/", "/web/index.html", null));
        Assert.Equal("/media/jf", StreamFlixStartupFilter.ResolveSubpathPrefix(null, "/media/jf/web/index.html", null));
        Assert.Equal("/cinema", StreamFlixStartupFilter.ResolveSubpathPrefix(null, "/web/index.html", "/cinema, /other"));
        Assert.Equal(string.Empty, StreamFlixStartupFilter.ResolveSubpathPrefix(null, "/web/index.html", "../evil"));

        var rawHtml = "<!DOCTYPE html><html><head><title>Jellyfin</title></head><body><div id=\"app\"></div></body></html>";
        var injected = StreamFlixStartupFilter.InjectBundleIfNeeded(rawHtml, "/jellyfin");
        Assert.Contains("id=\"sf-boot-cloak\"", injected);
        Assert.Contains("data-sf-base=\"/jellyfin\"", injected);
        Assert.Contains("href=\"/jellyfin/StreamFlix/ClientStyles?v=", injected);
        Assert.Contains("src=\"/jellyfin/StreamFlix/BootGuard?v=", injected);
        Assert.Contains("src=\"/jellyfin/StreamFlix/ClientScript?v=", injected);

        // Idempotent when re-injected with same subpath, and cleanly replaces when subpath changes
        var reinjectedSame = StreamFlixStartupFilter.InjectBundleIfNeeded(injected, "/jellyfin");
        Assert.Equal(injected, reinjectedSame);
        var reinjectedRoot = StreamFlixStartupFilter.InjectBundleIfNeeded(injected, string.Empty);
        Assert.Contains("href=\"/StreamFlix/ClientStyles?v=", reinjectedRoot);
        Assert.DoesNotContain("/jellyfin/StreamFlix/", reinjectedRoot);

        // Pre-compressed Brotli & Gzip bundles must be smaller than raw UTF-8 bytes
        var jsBundle = Plugin.GetEmbeddedScriptBundle();
        var cssBundle = Plugin.GetEmbeddedStylesheetBundle();
        Assert.True(jsBundle.Bytes.Length > 100_000);
        Assert.True(jsBundle.BrotliBytes.Length > 0 && jsBundle.BrotliBytes.Length < jsBundle.Bytes.Length / 2);
        Assert.True(jsBundle.GzipBytes.Length > 0 && jsBundle.GzipBytes.Length < jsBundle.Bytes.Length / 2);
        Assert.True(cssBundle.BrotliBytes.Length > 0 && cssBundle.BrotliBytes.Length < cssBundle.Bytes.Length);
    }

    [Fact]
    public void HeroTrailerAudio_BecauseRow_AndYouTubeRelaySecurity_Enforced()
    {
        var defCfg = new PluginConfiguration();
        Assert.Equal(6, defCfg.HeroTrailerPreviewSeconds);
        Assert.True(defCfg.AllowHeroTrailerAudio);
        Assert.False(Plugin.HasMeaningfulUserConfig(defCfg));

        var silentHeroCfg = new PluginConfiguration { AllowHeroTrailerAudio = false };
        Assert.True(Plugin.HasMeaningfulUserConfig(silentHeroCfg));

        var customPreviewCfg = new PluginConfiguration { HeroTrailerPreviewSeconds = 10 };
        Assert.True(Plugin.HasMeaningfulUserConfig(customPreviewCfg));

        var rows = StreamFlixController.NormalizeHomeRowIds(new[] { "resume", "because", "personal", "top10", "unknown_row" });
        Assert.Equal(new[] { "resume", "because", "personal", "top10" }, rows);

        var silentRelayHtml = StreamFlixController.BuildYouTubeEmbedRelayHtml("dQw4w9WgXcQ", autoplay: true, mute: false, controls: false, loop: false, startSeconds: 10, allowAudio: false, isHero: true);
        Assert.Contains("mute=1", silentRelayHtml);
        Assert.Contains("var allowAudio = false;", silentRelayHtml);
        Assert.Contains("var isHero = true;", silentRelayHtml);
        Assert.Contains("if (isHero && fn === 'pauseVideo') return;", silentRelayHtml);
        Assert.Contains("pointer-events:none;", silentRelayHtml);
        Assert.Contains("if (ev.source !== window.parent) return;", silentRelayHtml);
    }

    [Fact]
    public void BrandingCssCleanup_PreservesUserCustomCssAndStripsOnlyStreamFlixBlocks()
    {
        // 1. User CSS mentioning "streamflix" in comments, selectors, or custom properties must NEVER be touched (#43)
        const string userCss = "/* streamflix tweak */\n#streamflix-cinema-hub { padding-top: 8px; }\n:root { --streamflix-red: #ff0055; }";
        var kept = Plugin.StripStreamFlixBrandingCssBlocks(userCss, out var removedUser);
        Assert.False(removedUser);
        Assert.Equal(userCss, kept);

        var userBrandingXml = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<BrandingOptions>\n  <LoginDisclaimer />\n  <CustomCss>/* streamflix tweak */ body { background: #000; }</CustomCss>\n</BrandingOptions>";
        Assert.False(Plugin.TryCleanStreamFlixBrandingXml(userBrandingXml, out var unchangedXml, out _));
        Assert.Equal(userBrandingXml, unchangedXml);

        // 2. Delimited /* STREAMFLIX-BEGIN */ ... /* STREAMFLIX-END */ block is stripped while user CSS around it is preserved
        const string mixedCss = "/* my header */\n.custom-card { border-radius: 12px; }\n/* STREAMFLIX-BEGIN */\nbody.bfx-active { background: #141414; }\n/* STREAMFLIX-END */\n.custom-footer { opacity: 0.9; }";
        var mixedBrandingXml = $"<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<BrandingOptions>\n  <CustomCss>{System.Security.SecurityElement.Escape(mixedCss)}</CustomCss>\n</BrandingOptions>";
        Assert.True(Plugin.TryCleanStreamFlixBrandingXml(mixedBrandingXml, out var cleanedMixedXml, out var backupCss));
        Assert.Equal(mixedCss, backupCss);
        Assert.DoesNotContain("STREAMFLIX-BEGIN", cleanedMixedXml, StringComparison.OrdinalIgnoreCase);
        Assert.Contains(".custom-card { border-radius: 12px; }", cleanedMixedXml, StringComparison.Ordinal);
        Assert.Contains(".custom-footer { opacity: 0.9; }", cleanedMixedXml, StringComparison.Ordinal);

        // 3. Legacy pre-v0.9.2.7 standalone embedded StreamFlix stylesheet (including CRLF vs LF XML normalization)
        //    is removed while trailing user CSS is preserved (#43)
        var legacyCss = Plugin.GetEmbeddedStylesheetContent();
        var legacyWithTrailingUser = legacyCss + "\r\n/* streamflix tweak */\r\n.user-after-legacy { color: #ff0055; }";
        var legacyXml = $"<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<BrandingOptions>\n  <CustomCss>{System.Security.SecurityElement.Escape(legacyWithTrailingUser)}</CustomCss>\n</BrandingOptions>";
        Assert.True(Plugin.TryCleanStreamFlixBrandingXml(legacyXml, out var cleanedLegacyXml, out _));
        Assert.DoesNotContain("#streamflix-overlay-root", cleanedLegacyXml, StringComparison.Ordinal);
        Assert.Contains(".user-after-legacy { color: #ff0055; }", cleanedLegacyXml, StringComparison.Ordinal);

        // 4. Older pre-v0.9.2.7 legacy stylesheet (differs from current bundle) followed by user CSS removes only the legacy block
        const string oldLegacyPlusUser = "/* ===\n   STREAMFLIX v7.1\n   Inspired by Automationxperts/jellyflix\n=== */\n#streamflix-overlay-root { display: block; }\n@media (prefers-reduced-motion: reduce) {\n  #streamflix-osd-upnext { animation: none !important; }\n}\n/* streamflix tweak */\n.my-tail-css { opacity: 0.85; }";
        var oldLegacyCleaned = Plugin.StripStreamFlixBrandingCssBlocks(oldLegacyPlusUser, out var removedOldLegacy);
        Assert.True(removedOldLegacy);
        Assert.DoesNotContain("#streamflix-overlay-root", oldLegacyCleaned, StringComparison.Ordinal);
        Assert.Contains(".my-tail-css { opacity: 0.85; }", oldLegacyCleaned, StringComparison.Ordinal);

        // 5. Malformed or DTD-bearing XML is rejected safely without throwing
        const string dtdXml = "<?xml version=\"1.0\"?><!DOCTYPE foo [<!ENTITY xxe \"boom\">]><BrandingOptions><CustomCss>/* STREAMFLIX-BEGIN */a{}/* STREAMFLIX-END */</CustomCss></BrandingOptions>";
        Assert.False(Plugin.TryCleanStreamFlixBrandingXml(dtdXml, out _, out _));
    }

    private const string LegacyBundleHeader = "/* ==========================================================================\n   STREAMFLIX v7.1\n   Inspired by Automationxperts/jellyflix\n   ========================================================================== */\n";

    private const string UserTailCss = "/* my overrides */\n#streamflix-cinema-hub { padding-top: 8px; }\n.my-tail-css { opacity: 0.85; }";

    [Fact]
    public void BrandingCssCleanup_RepeatedAnchorSelectors_RemovesWholeLegacyBundleOnly()
    {
        // #43: #streamflix-osd-upnext repeats throughout the bundle; anchoring on the first hit used to leave
        // everything after it behind. The LAST occurrence (inside the final rule) must define the end.
        const string oldBundle = LegacyBundleHeader
            + "#streamflix-overlay-root { position: fixed; }\n"
            + "#streamflix-osd-upnext { right: 24px; }\n"
            + ".bfx-osd-drawer-panel { width: 420px; }\n"
            + "#streamflix-osd-upnext .bfx-upnext-title { font-weight: 700; }\n"
            + "body.bfx-tv-mode #streamflix-osd-upnext { right: 48px; }\n"
            + "#streamflix-toast-host { bottom: 24px; }\n"
            + ".bfx-tracks-card { padding: 18px; }\n"
            + "@media (prefers-reduced-motion: reduce) {\n    .bfx-osd-drawer-panel,\n    #streamflix-osd-upnext {\n        animation: none !important;\n    }\n}\n";
        var cleaned = Plugin.StripStreamFlixBrandingCssBlocks(oldBundle + UserTailCss, out var removed);
        Assert.True(removed);
        Assert.Equal(UserTailCss, cleaned);

        // CRLF-stored legacy bundle behaves identically
        var crlf = (oldBundle + UserTailCss).Replace("\n", "\r\n", StringComparison.Ordinal);
        Assert.Equal(UserTailCss, Plugin.StripStreamFlixBrandingCssBlocks(crlf, out var removedCrlf));
        Assert.True(removedCrlf);

        // Full current bundle (CRLF) followed by user CSS that also targets #streamflix-* selectors
        var currentBundle = Plugin.GetEmbeddedStylesheetContent().Replace("\r\n", "\n", StringComparison.Ordinal);
        var userWithOverrides = UserTailCss + "\n#streamflix-osd-upnext { right: 64px; }";
        var currentPlusUser = (currentBundle + "\n" + userWithOverrides).Replace("\n", "\r\n", StringComparison.Ordinal);
        Assert.Equal(userWithOverrides, Plugin.StripStreamFlixBrandingCssBlocks(currentPlusUser, out var removedCurrent));
        Assert.True(removedCurrent);
    }

    [Fact]
    public void BrandingCssCleanup_UnclosedLegacyBlock_LeavesCssUntouched()
    {
        var unclosed = LegacyBundleHeader
            + "#streamflix-overlay-root { position: fixed; }\n"
            + "#streamflix-osd-upnext { right: 24px;\n"
            + UserTailCss;
        Assert.Equal(unclosed, Plugin.StripStreamFlixBrandingCssBlocks(unclosed, out var removed));
        Assert.False(removed);

        // Legacy-looking header without any known end-of-bundle selector is also left alone (no broad #streamflix- fallback)
        var noAnchor = LegacyBundleHeader + "#streamflix-overlay-root { position: fixed; }\n" + UserTailCss;
        Assert.Equal(noAnchor, Plugin.StripStreamFlixBrandingCssBlocks(noAnchor, out var removedNoAnchor));
        Assert.False(removedNoAnchor);
        Assert.Equal(-1, Plugin.FindLegacyStylesheetEndIndex(noAnchor, 0));
    }

    [Fact]
    public void BrandingCssCleanup_IgnoresBracesInsideCommentsAndStrings()
    {
        const string bundle = LegacyBundleHeader
            + "#streamflix-overlay-root { position: fixed; }\n"
            + "/* stray } brace { in a comment */\n"
            + ".bfx-quote::before { content: \"}\"; }\n"
            + ".bfx-quote::after { content: '{'; }\n"
            + "#streamflix-osd-upnext { /* } */ content: \"} \\\" {\"; right: 24px; }\n";
        var cleaned = Plugin.StripStreamFlixBrandingCssBlocks(bundle + UserTailCss, out var removed);
        Assert.True(removed);
        Assert.Equal(UserTailCss, cleaned);
        Assert.Equal(bundle.Length - 1, Plugin.FindLegacyStylesheetEndIndex(bundle + UserTailCss, 0));
    }

    private static System.Reflection.ParameterInfo[] SegmentParams(Type t, Type firstParam) =>
        Array.Find(t.GetMethods(), m => m.GetParameters()[0].ParameterType == firstParam)!.GetParameters();

    public class FakeLibraryManagerProxy : System.Reflection.DispatchProxy
    {
        public Func<System.Reflection.MethodInfo, object?[]?, object?>? Handler { get; set; }

        protected override object? Invoke(System.Reflection.MethodInfo? targetMethod, object?[]? args)
        {
            var result = Handler?.Invoke(targetMethod!, args);
            if (result != null)
            {
                return result;
            }

            var rt = targetMethod!.ReturnType;
            return rt.IsValueType && rt != typeof(void) ? Activator.CreateInstance(rt) : null;
        }
    }

    [Fact]
    public void SanitizeForLog_StripsControlCharsAndCapsLength()
    {
        Assert.Equal("alicebob", StreamFlixSessionService.SanitizeForLog("  alice\r\n\tbob\0  "));
        Assert.Equal(string.Empty, StreamFlixSessionService.SanitizeForLog(" \r\n "));
        Assert.Equal(10, StreamFlixSessionService.SanitizeForLog(new string('x', 50), maxLen: 10).Length);
    }

    [Fact]
    public void EmbeddedConfigPage_PreservesBackslashesSemicolonsAndReplacesPlaceholders()
    {
        var html = Plugin.GetEmbeddedConfigPageBundle().Text;
        Assert.False(string.IsNullOrWhiteSpace(html));
        Assert.StartsWith("<!DOCTYPE html>", html, StringComparison.Ordinal);
        Assert.DoesNotContain("/*__STREAMFLIX_CONFIG_CSS__*/", html, StringComparison.Ordinal);
        Assert.DoesNotContain("/*__STREAMFLIX_CONFIG_JS__*/", html, StringComparison.Ordinal);
        Assert.Contains(@"/\b(SmartTV|", html, StringComparison.Ordinal);
        Assert.Contains(".replace(/&/g, '&amp;')", html, StringComparison.Ordinal);
        Assert.Contains("<script type=\"text/javascript\">", html, StringComparison.Ordinal);
    }
}
