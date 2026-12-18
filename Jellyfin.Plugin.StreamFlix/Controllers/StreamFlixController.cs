using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Mime;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.StreamFlix.Configuration;
using Jellyfin.Plugin.StreamFlix.Services;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Authentication;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Net;
using MediaBrowser.Controller.QuickConnect;
using MediaBrowser.Controller.Session;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

#if JF1011 || JF12
using JUser = Jellyfin.Database.Implementations.Entities.User;
#else
using JUser = Jellyfin.Data.Entities.User;
#endif

namespace Jellyfin.Plugin.StreamFlix.Controllers;


/// <summary>
/// Serves the embedded StreamFlix Netflix UI script &amp; styles, verifies Google OAuth 2.0 tokens and issues signed
/// household sessions, and provisions/activates real Jellyfin Server Users per profile so every profile has its own
/// independent Watch History, Continue Watching, Next Up, and Favorites.
/// </summary>
/// <remarks>
/// Access model (v7):
/// <list type="bullet">
/// <item>Household access = a valid signed StreamFlix session (from Google sign-in), OR a Jellyfin administrator token,
/// OR the Google gate is switched off.</item>
/// <item>Profiles can additionally be locked with a PIN and/or to one specific Google account.</item>
/// <item>Only administrators may link profiles to administrator accounts, delete Jellyfin users, or change secrets.</item>
/// </list>
/// </remarks>
[ApiController]
[Route("StreamFlix")]
[RequestSizeLimit(65_536)]
[StreamFlixSameOriginGuard]
[StreamFlixErrorEnvelope]
public partial class StreamFlixController : ControllerBase
{
    private const int MaxProfilesCount = 64;
    private const int MaxStoredGuestPasses = 100;
    private const int MaxActiveGuestPasses = 50;

    private static readonly HttpClient HttpClient = new(new SocketsHttpHandler
    {
        AllowAutoRedirect = false,
        UseCookies = false,
        PooledConnectionLifetime = TimeSpan.FromMinutes(10),
        ConnectTimeout = TimeSpan.FromSeconds(5),
        ConnectCallback = StreamFlixSessionService.ConnectSafeExternalSocketAsync,
    })
    {
        Timeout = TimeSpan.FromSeconds(8),
        MaxResponseContentBufferSize = 2L * 1024 * 1024,
    };

    private static readonly SemaphoreSlim SyncLock = new(1, 1);

    private static readonly ConcurrentDictionary<string, ConcurrentBag<string>> ActiveGuestTokens = new(StringComparer.Ordinal);
    private static readonly ConcurrentDictionary<string, (int Count, DateTimeOffset WindowReset)> SeerrRequestRateMap = new(StringComparer.OrdinalIgnoreCase);

    private static readonly Regex EmailRegex = new(@"^[^@\s]+@[^@\s]+\.[^@\s]+$", RegexOptions.Compiled, TimeSpan.FromMilliseconds(250));

    private static readonly Regex PinRegex = new(@"^\d{4,8}$", RegexOptions.Compiled, TimeSpan.FromMilliseconds(250));

    private static readonly Regex HexColorRegex = new(@"^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$", RegexOptions.Compiled, TimeSpan.FromMilliseconds(250));

    private static readonly Regex GoogleClientIdRegex = new(@"^[0-9]{6,}-[a-zA-Z0-9_-]{8,}\.apps\.googleusercontent\.com$", RegexOptions.Compiled, TimeSpan.FromMilliseconds(250));

    private static readonly object PopularCacheLock = new();

    private static readonly object ShowcaseCacheLock = new();

    private static DateTime _lastSyncUtc = DateTime.MinValue;

    private static DateTime _showcaseCachedAtUtc = DateTime.MinValue;

    private static List<JellyfinCompat.ShowcaseItemDto> _showcaseCache = new();

    private static readonly ConcurrentDictionary<string, (DateTime CachedAtUtc, List<JellyfinCompat.ShowcaseItemDto> Items)> ScopedShowcaseCache = new(StringComparer.OrdinalIgnoreCase);

    private static DateTime _popularCachedAtUtc = DateTime.MinValue;

    private static Dictionary<string, double> _popularScoresCache = new(StringComparer.OrdinalIgnoreCase);

    private static int _showcaseRefreshInFlight;

    private static int _popularRefreshInFlight;

    private readonly IUserManager _userManager;
    private readonly IUserDataManager _userDataManager;
    private readonly ISessionManager _sessionManager;
    private readonly IServerApplicationHost _appHost;
    private readonly ILibraryManager _libraryManager;
    private readonly IAuthorizationContext _authContext;
    private readonly ILogger<StreamFlixController> _logger;

    public StreamFlixController(
        IUserManager userManager,
        IUserDataManager userDataManager,
        ISessionManager sessionManager,
        IServerApplicationHost appHost,
        ILibraryManager libraryManager,
        IAuthorizationContext authContext,
        ILogger<StreamFlixController> logger)
    {
        _userManager = userManager;
        _userDataManager = userDataManager;
        _sessionManager = sessionManager;
        _appHost = appHost;
        _libraryManager = libraryManager;
        _authContext = authContext;
        _logger = logger;
    }


    private static PluginConfiguration Config => Plugin.Instance?.Configuration ?? new PluginConfiguration();

    [HttpGet("ClientScript")]
    [AllowAnonymous]
    public ActionResult GetClientScript()
    {
        return ServeAsset(Plugin.GetEmbeddedScriptBundle(), "application/javascript; charset=utf-8");
    }

    [HttpGet("ClientStyles")]
    [AllowAnonymous]
    public ActionResult GetClientStyles()
    {
        return ServeAsset(Plugin.GetEmbeddedStylesheetBundle(), "text/css; charset=utf-8");
    }

    [HttpGet("ErrorDocs")]
    [AllowAnonymous]
    public IActionResult RedirectToErrorDocs([FromQuery] string? code = null)
    {
        SetNoStoreSecurityHeaders();
        return Redirect(StreamFlixErrorCodes.GetDocsUrl(code));
    }

    private void LogFail2BanAuthDenied(string? attemptedIdentity, PluginConfiguration? configOverride = null)
    {
        var cfg = configOverride ?? Config;
        var safeIdentity = StreamFlixSessionService.SanitizeFail2BanIdentity(attemptedIdentity);
        if (StreamFlixSessionService.TryResolveFail2BanClientIp(HttpContext, cfg.TreatTailscaleAsLocalLan, out var clientIp))
        {
            _logger.LogInformation(StreamFlixSessionService.Fail2BanAuthDeniedLogTemplate, safeIdentity, clientIp);
            return;
        }

        // Never emit 127.0.0.1 / ::1 into Fail2Ban's failregex pattern (which would ban a local Nginx reverse proxy if X-Forwarded-For / X-Real-IP is missing)
        var rawSocketIp = HttpContext?.Connection?.RemoteIpAddress?.ToString() ?? "loopback";
        _logger.LogWarning(
            "StreamFlix: denied authentication for '{Identity}' from loopback socket ({SocketIp}) without X-Forwarded-For / X-Real-IP; skipped Fail2Ban IP emission so localhost proxy is never banned.",
            safeIdentity,
            rawSocketIp);
    }

    [HttpGet("ErrorCatalog")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public ActionResult<object> GetErrorCatalog([FromQuery] string? code = null)
    {
        Response.Headers["Cache-Control"] = "no-cache";
        return Ok(new
        {
            version = Plugin.VersionString,
            external = true,
            docsUrl = StreamFlixErrorCodes.GetDocsUrl(code),
        });
    }

    [HttpGet("PublicConfig")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> GetPublicConfig()
    {
        SetNoStoreSecurityHeaders();
        Plugin.Instance?.EnsureInjectedThrottled();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (HasHouseholdAccess(config, caller))
        {
            await SyncProfilesAsync(config, force: false).ConfigureAwait(false);
            await EnsureCallerJellyfinProfileIfNeededAsync(config, caller).ConfigureAwait(false);
        }

        return Ok(BuildPublicState(config, caller));
    }

    [HttpGet("AdminConfig")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> GetAdminConfig()
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller))
        {
            return StatusCode(403, new { code = "admin_required", message = "Only a Jellyfin administrator can read StreamFlix admin configuration." });
        }

        return Ok(BuildAdminConfigResponse(config));
    }

    [HttpGet("AdminPageHtml")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> GetAdminPageHtml()
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller))
        {
            return StatusCode(403, new { code = "admin_required", message = "Only a Jellyfin administrator can open StreamFlix settings." });
        }

        return Ok(new { html = Plugin.GetEmbeddedConfigPageBundle().Text });
    }

    [HttpPost("AdminConfig")]
    [AllowAnonymous]
    [RequestSizeLimit(524_288)]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> SaveAdminConfig([FromBody] SaveAdminConfigRequest? request)
    {
        SetNoStoreSecurityHeaders();
        if (request == null)
        {
            return BadRequest(new { message = "Missing configuration payload." });
        }

        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller))
        {
            return StatusCode(403, new { code = "admin_required", message = "Only a Jellyfin administrator can update StreamFlix settings." });
        }

        List<string>? guestPassIdsToDisconnect = null;
        await SyncLock.WaitAsync().ConfigureAwait(false);
        try
        {
            config.EnableStreamFlixUi = request.EnableStreamFlixUi;
            var brand = (request.CustomBrandName ?? string.Empty).Trim();
            config.CustomBrandName = brand.Length > 32 ? brand.Substring(0, 32).Trim() : brand;
            if (!string.IsNullOrWhiteSpace(request.CustomAccentColor))
            {
                config.CustomAccentColor = SanitizeHexColor(request.CustomAccentColor);
            }

            // Household sign-in before "Who's watching?" is always enforced for security
            config.RequireGoogleAuth = true;
            config.EnableGoogleSignIn = request.EnableGoogleSignIn;
            config.AllowStandardJellyfinLogin = request.AllowStandardJellyfinLogin;
            config.AllowTvQuickConnect = request.AllowTvQuickConnect;
            config.AllowAdminFallbackLogin = request.AllowAdminFallbackLogin;
            config.AdminFallbackLanOnly = request.AdminFallbackLanOnly;
            config.BypassLoginGateOnLan = request.BypassLoginGateOnLan;
            if (request.TreatTailscaleAsLocalLan.HasValue)
            {
                config.TreatTailscaleAsLocalLan = request.TreatTailscaleAsLocalLan.Value;
            }

            config.AutoProvisionJellyfinUsers = request.AutoProvisionJellyfinUsers;

            config.GoogleClientId = (request.GoogleClientId ?? string.Empty).Trim();
            if (request.ClearGoogleClientSecret)
            {
                config.GoogleClientSecret = string.Empty;
            }
            else if (!string.IsNullOrWhiteSpace(request.GoogleClientSecret)
                && !string.Equals(request.GoogleClientSecret.Trim(), "__KEEP__", StringComparison.Ordinal))
            {
                config.GoogleClientSecret = request.GoogleClientSecret.Trim();
            }

            if (request.ApprovedGoogleAccounts != null)
            {
                config.ApprovedGoogleAccounts = request.ApprovedGoogleAccounts
                    .Select(e => (e ?? string.Empty).Trim().ToLowerInvariant())
                    .Where(e => EmailRegex.IsMatch(e))
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();
                if (config.ApprovedGoogleAccounts.Count > 0)
                {
                    config.FirstGoogleAccountClaimed = true;
                }
            }

            config.SessionLifetimeDays = Math.Clamp(request.SessionLifetimeDays <= 0 ? 30 : request.SessionLifetimeDays, 1, 365);
            config.Top10SelectionMode = NormalizeTop10Mode(request.Top10SelectionMode);
            config.HeroRotationSeconds = Math.Clamp(request.HeroRotationSeconds, 0, 120);
            config.HeroSlideCount = Math.Clamp(request.HeroSlideCount <= 0 ? 8 : request.HeroSlideCount, 1, 15);
            config.HeroSelectionMode = NormalizeHeroSelectionMode(request.HeroSelectionMode);
            config.HeroContentType = NormalizeHeroContentType(request.HeroContentType);

            if (request.HeroLibraryIds != null)
            {
                config.HeroLibraryIds = request.HeroLibraryIds
                    .Where(id => !string.IsNullOrWhiteSpace(id))
                    .Select(id => id.Trim())
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();
            }

            config.ShowLibrariesInNav = request.ShowLibrariesInNav;
            if (request.NavHiddenBuiltIns != null)
            {
                config.NavHiddenBuiltIns = NormalizeNavHiddenBuiltIns(request.NavHiddenBuiltIns);
            }

            if (request.NavLibraryIds != null)
            {
                config.NavLibraryIds = request.NavLibraryIds
                    .Where(id => !string.IsNullOrWhiteSpace(id))
                    .Select(id => id.Trim())
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();
            }

            config.EnableHeroTrailerPreview = request.EnableHeroTrailerPreview;
            if (request.HeroTrailerPreviewSeconds.HasValue)
            {
                config.HeroTrailerPreviewSeconds = Math.Clamp(request.HeroTrailerPreviewSeconds.Value, 3, 30);
            }
            else if (config.HeroTrailerPreviewSeconds <= 0)
            {
                config.HeroTrailerPreviewSeconds = 6;
            }

            if (request.AllowHeroTrailerAudio.HasValue)
            {
                config.AllowHeroTrailerAudio = request.AllowHeroTrailerAudio.Value;
            }

            config.EnableRichDetailBadges = request.EnableRichDetailBadges;
            config.EnableSkipIntro = request.EnableSkipIntro;
            if (request.EnableHoverVideoPreviews.HasValue)
            {
                config.EnableHoverVideoPreviews = request.EnableHoverVideoPreviews.Value;
            }

            if (request.EnableCommandPalette.HasValue)
            {
                config.EnableCommandPalette = request.EnableCommandPalette.Value;
            }

            if (request.EnableCollectionShowcase.HasValue)
            {
                config.EnableCollectionShowcase = request.EnableCollectionShowcase.Value;
            }

            if (request.EnableMyListTools.HasValue)
            {
                config.EnableMyListTools = request.EnableMyListTools.Value;
            }

            if (request.EnablePlayerExtras.HasValue)
            {
                config.EnablePlayerExtras = request.EnablePlayerExtras.Value;
            }

            if (request.AllowAutoSkipSegments.HasValue)
            {
                config.AllowAutoSkipSegments = request.AllowAutoSkipSegments.Value;
            }

            if (request.EnablePlayerChapterStrip.HasValue)
            {
                config.EnablePlayerChapterStrip = request.EnablePlayerChapterStrip.Value;
            }

            if (request.EnableSeerrReadyBadge.HasValue)
            {
                config.EnableSeerrReadyBadge = request.EnableSeerrReadyBadge.Value;
            }

            if (request.EnableSeerrDiscoverRows.HasValue)
            {
                config.EnableSeerrDiscoverRows = request.EnableSeerrDiscoverRows.Value;
            }

            if (request.ShowHeroBadges.HasValue)
            {
                config.ShowHeroBadges = request.ShowHeroBadges.Value;
            }

            if (request.ShowTop10RankBadges.HasValue)
            {
                config.ShowTop10RankBadges = request.ShowTop10RankBadges.Value;
            }

            if (request.DismissedWelcomeV1Banner.HasValue)
            {
                config.DismissedWelcomeV1Banner = request.DismissedWelcomeV1Banner.Value;
            }

            if (request.EnableCustomClientApi.HasValue)
            {
                config.EnableCustomClientApi = request.EnableCustomClientApi.Value;
            }

            if (request.ClientApiAllowAuth.HasValue)
            {
                config.ClientApiAllowAuth = request.ClientApiAllowAuth.Value;
            }

            if (request.ClientApiAllowDiscovery.HasValue)
            {
                config.ClientApiAllowDiscovery = request.ClientApiAllowDiscovery.Value;
            }

            if (request.ClientApiAllowSegments.HasValue)
            {
                config.ClientApiAllowSegments = request.ClientApiAllowSegments.Value;
            }

            if (request.ClientApiAllowProfileSync.HasValue)
            {
                config.ClientApiAllowProfileSync = request.ClientApiAllowProfileSync.Value;
            }

            if (request.ClientApiAllowWatchParty.HasValue)
            {
                config.ClientApiAllowWatchParty = request.ClientApiAllowWatchParty.Value;
            }

            if (request.ClientApiAllowSeerr.HasValue)
            {
                config.ClientApiAllowSeerr = request.ClientApiAllowSeerr.Value;
            }

            if (request.CustomClientAllowedOrigins != null)
            {
                config.CustomClientAllowedOrigins = NormalizeClientAllowedOrigins(request.CustomClientAllowedOrigins);
            }

            var prevPreset = NormalizeVisualPreset(config.VisualPreset);
            var prevDensity = NormalizeCardDensity(config.CardDensity);
            var prevScale = NormalizeUiScale(config.UiScale);
            var prevLang = NormalizeUiLanguage(config.UiLanguage);

            var nextPreset = NormalizeVisualPreset(request.VisualPreset);
            var nextDensity = NormalizeCardDensity(request.CardDensity);
            var nextScale = NormalizeUiScale(request.UiScale);
            var nextLang = NormalizeUiLanguage(request.UiLanguage);

            config.VisualPreset = nextPreset;
            config.CardDensity = nextDensity;
            config.UiScale = nextScale;
            config.UiLanguage = nextLang;

            var forceResetVis = request.ResetVisualOverrides == true;
            if (forceResetVis
                || !string.Equals(prevScale, nextScale, StringComparison.OrdinalIgnoreCase)
                || !string.Equals(prevDensity, nextDensity, StringComparison.OrdinalIgnoreCase)
                || !string.Equals(prevPreset, nextPreset, StringComparison.OrdinalIgnoreCase)
                || !string.Equals(prevLang, nextLang, StringComparison.OrdinalIgnoreCase))
            {
                foreach (var p in config.Profiles)
                {
                    if (p == null || !p.UiPrefsCustomized)
                    {
                        continue;
                    }

                    if (forceResetVis || !string.Equals(prevScale, nextScale, StringComparison.OrdinalIgnoreCase))
                    {
                        p.UiScaleOverride = string.Empty;
                    }

                    if (forceResetVis || !string.Equals(prevDensity, nextDensity, StringComparison.OrdinalIgnoreCase))
                    {
                        p.CardDensityOverride = string.Empty;
                    }

                    if (forceResetVis || !string.Equals(prevPreset, nextPreset, StringComparison.OrdinalIgnoreCase))
                    {
                        p.VisualPresetOverride = string.Empty;
                    }

                    if (forceResetVis || !string.Equals(prevLang, nextLang, StringComparison.OrdinalIgnoreCase))
                    {
                        p.UiLanguageOverride = string.Empty;
                    }

                    var hasAnyRemainingCustom = !string.IsNullOrWhiteSpace(p.VisualPresetOverride)
                        || !string.IsNullOrWhiteSpace(p.CardDensityOverride)
                        || !string.IsNullOrWhiteSpace(p.UiScaleOverride)
                        || !string.IsNullOrWhiteSpace(p.UiLanguageOverride)
                        || (p.CustomHomeRowOrder != null && p.CustomHomeRowOrder.Count > 0)
                        || (p.CustomHomeHiddenRows != null && p.CustomHomeHiddenRows.Count > 0)
                        || (p.CustomNavHiddenBuiltIns != null && p.CustomNavHiddenBuiltIns.Count > 0)
                        || p.CustomNavLibrariesConfigured;
                    if (!hasAnyRemainingCustom)
                    {
                        p.UiPrefsCustomized = false;
                    }
                }
            }
            config.MigratedHeroYouTubeTrailers = true;
            if (request.HomeRowOrder != null)
            {
                config.HomeRowOrder = NormalizeHomeRowIds(request.HomeRowOrder);
            }

            if (request.HomeHiddenRows != null)
            {
                config.HomeHiddenRows = NormalizeHomeRowIds(request.HomeHiddenRows);
            }

            var prevOidcIssuer = config.OidcIssuerUrl ?? string.Empty;
            config.EnableCustomOidc = request.EnableCustomOidc;
            var oidcName = (request.OidcProviderName ?? string.Empty).Trim();
            config.OidcProviderName = oidcName.Length > 32 ? oidcName.Substring(0, 32).Trim() : oidcName;
            config.OidcIssuerUrl = (request.OidcIssuerUrl ?? string.Empty).Trim();
            config.OidcClientId = (request.OidcClientId ?? string.Empty).Trim();
            config.OidcClientSecret = ResolveUrlBoundSecret(config.OidcClientSecret, request.OidcClientSecret, request.ClearOidcClientSecret, prevOidcIssuer, config.OidcIssuerUrl);

            config.OidcRequireAllowlist = request.OidcRequireAllowlist;
            if (request.ApprovedOidcUsers != null)
            {
                config.ApprovedOidcUsers = request.ApprovedOidcUsers
                    .Select(u => (u ?? string.Empty).Trim())
                    .Where(u => !string.IsNullOrEmpty(u))
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();
            }

            var prevSeerrUrl = config.SeerrUrl ?? string.Empty;
            config.EnableSeerr = request.EnableSeerr;
            config.SeerrUrl = StreamFlixSeerrService.NormalizeBaseUrl(request.SeerrUrl);
            config.SeerrApiKey = ResolveUrlBoundSecret(config.SeerrApiKey, request.SeerrApiKey, request.ClearSeerrApiKey, prevSeerrUrl, config.SeerrUrl);

            config.SeerrAllowKids = request.SeerrAllowKids;
            config.SeerrAllowGuests = request.SeerrAllowGuests;
            config.AllowSelfSignedSeerrCerts = request.AllowSelfSignedSeerrCerts;
            StreamFlixSeerrService.ResetTransientCaches();

            var wasGuestPassesEnabled = config.EnableGuestPasses;
            config.EnableGuestPasses = request.EnableGuestPasses;
            if (request.GuestPassManagerProfileIds != null)
            {
                var eligibleIds = new HashSet<string>(
                    (config.Profiles ?? new List<StreamFlixProfileConfig>())
                        .Where(p => !p.IsKids && !IsProfileLinkedToAdmin(p) && !string.IsNullOrWhiteSpace(p.Id))
                        .Select(p => p.Id.Trim()),
                    StringComparer.OrdinalIgnoreCase);
                config.GuestPassManagerProfileIds = request.GuestPassManagerProfileIds
                    .Where(id => !string.IsNullOrWhiteSpace(id) && eligibleIds.Contains(id.Trim()))
                    .Select(id => id.Trim())
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();
            }

            config.EnableWatchTogether = request.EnableWatchTogether;
            config.EnableLiveTv = request.EnableLiveTv;
            config.SetupWizardCompleted = request.SetupWizardCompleted ?? true;

            Plugin.Instance?.SaveConfiguration();
            if (StreamFlixOidcService.IsConfigured(config))
            {
                StreamFlixOidcService.WarmDiscoveryInBackground(config);
            }
            if (wasGuestPassesEnabled && !config.EnableGuestPasses && config.GuestPasses != null)
            {
                guestPassIdsToDisconnect = config.GuestPasses
                    .Where(gp => !string.IsNullOrWhiteSpace(gp.Id))
                    .Select(gp => gp.Id)
                    .ToList();
            }
        }
        finally
        {
            SyncLock.Release();
        }

        if (guestPassIdsToDisconnect != null)
        {
            foreach (var gpId in guestPassIdsToDisconnect)
            {
                await RevokeGuestJellyfinSessionsAsync(gpId).ConfigureAwait(false);
            }
        }

        Plugin.Instance?.InjectScriptIntoDiskIndexIfWritable();
        await SyncProfilesAsync(config, force: true).ConfigureAwait(false);
        return Ok(BuildAdminConfigResponse(config));
    }

    private static bool IsGateUnconfigured(PluginConfiguration config)
    {
        return (!config.EnableGoogleSignIn || string.IsNullOrWhiteSpace(config.GoogleClientId))
            && !StreamFlixOidcService.IsConfigured(config)
            && !config.AllowStandardJellyfinLogin;
    }

    internal static bool IsJellyfinUserAllowedStandardLogin(object? user, bool isLocalLan)
    {
        if (user == null || StreamFlixStartupTask.IsUserDisabledCompat(user))
        {
            return false;
        }

        if (StreamFlixStartupTask.IsUserAdminCompat(user))
        {
            return true;
        }

        return isLocalLan || StreamFlixStartupTask.HasRemoteAccessCompat(user);
    }

    internal static bool IsExternalUserProfile(StreamFlixProfileConfig? profile)
    {
        if (profile == null || StreamFlixStartupTask.IsOwnerProfile(profile))
        {
            return false;
        }

        return profile.HideFromHouseholdPicker || profile.AutoProvisionedFromJellyfinLogin;
    }

    private static bool HasHouseholdAccess(PluginConfiguration config, CallerContext caller)
    {
        if (caller.IsAdmin)
        {
            return true;
        }

        if (IsGateUnconfigured(config))
        {
            return false;
        }

        return (config.BypassLoginGateOnLan && caller.IsLocalLan)
            || caller.Session != null
            || (config.AllowStandardJellyfinLogin
                && caller.IsJellyfinAuthenticated
                && IsJellyfinUserAllowedStandardLogin(caller.JellyfinUser, caller.IsLocalLan));
    }

    private IQuickConnect? GetQuickConnectService()
    {
        try
        {
            return HttpContext?.RequestServices?.GetService<IQuickConnect>();
        }
        catch
        {
            return null;
        }
    }

    private bool IsServerQuickConnectEnabled()
    {
        try
        {
            return GetQuickConnectService()?.IsEnabled == true;
        }
        catch
        {
            return false;
        }
    }

    private bool IsQuickConnectEnabled(PluginConfiguration? config = null)
    {
        return (config ?? Config).AllowTvQuickConnect && IsServerQuickConnectEnabled();
    }

    private ObjectResult GoogleRequired(PluginConfiguration? config = null)
    {
        var cfg = config ?? Config;
        var hasGoogle = cfg.EnableGoogleSignIn && !string.IsNullOrWhiteSpace(cfg.GoogleClientId);
        var hasOidc = StreamFlixOidcService.IsConfigured(cfg);
        var msg = (hasGoogle || hasOidc) && cfg.AllowStandardJellyfinLogin
            ? "Please sign in to unlock StreamFlix."
            : (cfg.AllowStandardJellyfinLogin && !hasGoogle && !hasOidc
                ? "Please sign in with your Jellyfin account to continue."
                : "Please sign in to continue.");
        return StatusCode(401, new { code = "google_required", message = msg });
    }

    private async Task<CallerContext> GetCallerAsync(PluginConfiguration config)
    {
        var isLocalLan = StreamFlixSessionService.IsLocalLanRequest(HttpContext, config.TreatTailscaleAsLocalLan);
        var token = Request.Headers[StreamFlixSessionService.HeaderName].FirstOrDefault();
        var session = StreamFlixSessionService.Validate(config, token);
        var sessionIsAdmin = false;

        if (session != null)
        {
            if (string.Equals(session.AuthKind, StreamFlixSessionService.AuthKindGoogle, StringComparison.Ordinal))
            {
                if (!config.EnableGoogleSignIn)
                {
                    session = null;
                }
                else if (IsVerifiedSsoAdminOwner(config, session))
                {
                    sessionIsAdmin = true;
                }
            }
            else if (string.Equals(session.AuthKind, StreamFlixSessionService.AuthKindOidc, StringComparison.Ordinal))
            {
                if (!StreamFlixOidcService.IsConfigured(config))
                {
                    session = null;
                }
                else if (IsVerifiedSsoAdminOwner(config, session))
                {
                    sessionIsAdmin = true;
                }
            }
            else if (string.Equals(session.AuthKind, StreamFlixSessionService.AuthKindJellyfinAdmin, StringComparison.Ordinal))
            {
                if (!Guid.TryParse(session.JellyfinUserId, out var adminUid))
                {
                    session = null;
                }
                else
                {
                    var u = _userManager.GetUserById(adminUid);
                    if (u == null || StreamFlixStartupTask.IsUserDisabledCompat(u) || !StreamFlixStartupTask.IsUserAdminCompat(u))
                    {
                        session = null;
                    }
                    else if (config.AdminFallbackLanOnly && !IsGateUnconfigured(config) && !config.AllowStandardJellyfinLogin && !isLocalLan)
                    {
                        session = null;
                    }
                    else
                    {
                        sessionIsAdmin = true;
                    }
                }
            }
            else if (string.Equals(session.AuthKind, StreamFlixSessionService.AuthKindQuickConnect, StringComparison.Ordinal))
            {
                if (!IsQuickConnectEnabled(config) || !Guid.TryParse(session.JellyfinUserId, out var qcUid))
                {
                    session = null;
                }
                else
                {
                    var u = _userManager.GetUserById(qcUid);
                    if (u == null || StreamFlixStartupTask.IsUserDisabledCompat(u))
                    {
                        session = null;
                    }
                    else if (StreamFlixStartupTask.IsUserAdminCompat(u))
                    {
                        sessionIsAdmin = true;
                    }
                    else if (!IsJellyfinUserAllowedStandardLogin(u, isLocalLan))
                    {
                        session = null;
                    }
                }
            }
            else if (string.Equals(session.AuthKind, StreamFlixSessionService.AuthKindJellyfin, StringComparison.Ordinal))
            {
                if (!Guid.TryParse(session.JellyfinUserId, out var jfUid))
                {
                    session = null;
                }
                else
                {
                    var u = _userManager.GetUserById(jfUid);
                    if (u == null || StreamFlixStartupTask.IsUserDisabledCompat(u))
                    {
                        session = null;
                    }
                    else if (StreamFlixStartupTask.IsUserAdminCompat(u))
                    {
                        sessionIsAdmin = true;
                    }
                    else if (!config.AllowStandardJellyfinLogin || !IsJellyfinUserAllowedStandardLogin(u, isLocalLan))
                    {
                        session = null;
                    }
                }
            }
            else if (string.Equals(session.AuthKind, StreamFlixSessionService.AuthKindGuestPass, StringComparison.Ordinal))
            {
                if (!config.EnableGuestPasses)
                {
                    session = null;
                }
                else
                {
                    var lockedProf = FindProfile(config, session.LockedProfileId);
                    if (lockedProf == null || IsProfileLinkedToAdmin(lockedProf))
                    {
                        session = null;
                    }
                    else if (!string.IsNullOrWhiteSpace(lockedProf.JellyfinUserId)
                        && Guid.TryParse(lockedProf.JellyfinUserId, out var gpUid))
                    {
                        var gpUser = _userManager.GetUserById(gpUid);
                        if (gpUser != null && (StreamFlixStartupTask.IsUserDisabledCompat(gpUser) || StreamFlixStartupTask.IsUserAdminCompat(gpUser)))
                        {
                            session = null;
                        }
                    }
                }
            }
        }

        var isAuthenticated = false;
        var isAdmin = sessionIsAdmin;
        JUser? jellyfinAuthUser = null;
        try
        {
            var info = await _authContext.GetAuthorizationInfo(HttpContext).ConfigureAwait(false);
            if (info != null && info.IsAuthenticated && (info.IsApiKey || !StreamFlixStartupTask.IsUserDisabledCompat(info.User)))
            {
                var isGuestDeviceToken = !info.IsApiKey
                    && !string.IsNullOrEmpty(info.DeviceId)
                    && info.DeviceId.StartsWith("streamflix-guest-", StringComparison.OrdinalIgnoreCase);
                var isMismatchedGuestSession = isGuestDeviceToken
                    && session != null
                    && string.Equals(session.AuthKind, StreamFlixSessionService.AuthKindGuestPass, StringComparison.Ordinal)
                    && (!string.IsNullOrEmpty(session.GuestPassId)
                        && !info.DeviceId!.StartsWith($"streamflix-guest-{session.GuestPassId}-", StringComparison.OrdinalIgnoreCase));
                var isOrphanGuestDevice = isGuestDeviceToken
                    && (session == null
                        || !string.Equals(session.AuthKind, StreamFlixSessionService.AuthKindGuestPass, StringComparison.Ordinal)
                        || isMismatchedGuestSession);
                if (isOrphanGuestDevice)
                {
                    if (!string.IsNullOrWhiteSpace(info.Token))
                    {
                        await LogoutSingleJellyfinTokenAsync(info.Token).ConfigureAwait(false);
                    }
                }
                else
                {
                    isAuthenticated = true;
                    jellyfinAuthUser = info.User;
                    isAdmin = isAdmin || info.IsApiKey || StreamFlixStartupTask.IsUserAdminCompat(info.User);
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "StreamFlix: could not read Jellyfin authorization info.");
        }

        return new CallerContext(session, isAuthenticated, isAdmin, isLocalLan, jellyfinAuthUser);
    }

    private object BuildPublicState(PluginConfiguration config, CallerContext caller)
    {
        var hasAccess = HasHouseholdAccess(config, caller);
        var isGuestPass = IsGuestSession(caller);
        var isUnconfiguredGate = IsGateUnconfigured(config);
        var canShowAdminFallback = isUnconfiguredGate
            || (config.AllowAdminFallbackLogin && (!config.AdminFallbackLanOnly || caller.IsLocalLan));
        var effectiveAdmin = IsEffectiveActiveAdmin(caller);

        // The full Jellyfin user list is only needed (and only shown) to active administrators choosing a profile's account.
        var serverUsers = hasAccess && effectiveAdmin
            ? StreamFlixStartupTask.GetAllUsersCompat(_userManager)
                .OrderByDescending(u => StreamFlixStartupTask.IsUserAdminCompat(u))
                .ThenBy(u => StreamFlixStartupTask.GetInternalIdCompat(u))
                .Select(u => (object)new
                {
                    id = u.Id.ToString("N"),
                    name = u.Username,
                    isAdmin = StreamFlixStartupTask.IsUserAdminCompat(u),
                })
                .ToList()
            : new List<object>();

        var profilesSnapshot = (config.Profiles ?? new List<StreamFlixProfileConfig>()).ToList();
        if (isGuestPass)
        {
            profilesSnapshot = profilesSnapshot
                .Where(p => string.Equals(p.Id, caller.Session?.LockedProfileId, StringComparison.Ordinal) && !IsProfileLinkedToAdmin(p))
                .ToList();
        }
        else if (!caller.IsAdmin)
        {
            var isLanBypassOnly = caller.Session == null && config.BypassLoginGateOnLan && caller.IsLocalLan;
            var isNonAdminJfSession = (caller.Session != null && StreamFlixSessionService.IsNonAdminJellyfinAuthKind(caller.Session.AuthKind))
                || (caller.Session == null && !isLanBypassOnly && caller.IsJellyfinAuthenticated && caller.JellyfinUser != null);
            if (isNonAdminJfSession)
            {
                Guid? scopedUid = null;
                if (caller.Session != null && Guid.TryParse(caller.Session.JellyfinUserId, out var parsedSessUid))
                {
                    scopedUid = parsedSessUid;
                }
                else if (caller.JellyfinUser != null)
                {
                    scopedUid = caller.JellyfinUser.Id;
                }

                profilesSnapshot = scopedUid.HasValue
                    ? profilesSnapshot
                        .Where(p => !IsProfileLinkedToAdmin(p)
                            && !string.IsNullOrWhiteSpace(p.JellyfinUserId)
                            && Guid.TryParse(p.JellyfinUserId, out var pUid)
                            && pUid == scopedUid.Value)
                        .ToList()
                    : new List<StreamFlixProfileConfig>();
            }
            else
            {
                profilesSnapshot = profilesSnapshot
                    .Where(p => !IsExternalUserProfile(p)
                        || (!string.IsNullOrWhiteSpace(p.GoogleAccountEmail)
                            && DoesCallerOwnExplicitLock(config, p.GoogleAccountEmail, p.AccountLockKind, caller)))
                    .ToList();
            }
        }

        var activeGuestPass = isGuestPass && !string.IsNullOrWhiteSpace(caller.Session?.GuestPassId)
            ? (config.GuestPasses ?? new List<StreamFlixGuestPass>())
                .FirstOrDefault(g => string.Equals(g.Id, caller.Session!.GuestPassId, StringComparison.Ordinal))
            : null;
        var activeWpRoomId = isGuestPass ? (activeGuestPass?.WatchPartyRoomId ?? string.Empty) : string.Empty;
        var activeWpItemId = isGuestPass ? (activeGuestPass?.WatchPartyItemId ?? string.Empty) : string.Empty;
        var activeWpItemName = isGuestPass ? (activeGuestPass?.WatchPartyItemName ?? string.Empty) : string.Empty;
        if (!string.IsNullOrWhiteSpace(activeWpRoomId) && string.IsNullOrWhiteSpace(activeWpItemId))
        {
            if (StreamFlixWatchPartyService.TryGetActiveRoomMediaScope(activeWpRoomId, out var liveWpItemId, out var liveWpItemName)
                && !string.IsNullOrWhiteSpace(liveWpItemId))
            {
                activeWpItemId = liveWpItemId;
                activeWpItemName = liveWpItemName;
            }
        }

        var approvedSnapshot = (config.ApprovedGoogleAccounts ?? new List<string>()).ToList();
        var approvedOidcSnapshot = (config.ApprovedOidcUsers ?? new List<string>()).ToList();
        var oidcConfigured = StreamFlixOidcService.IsConfigured(config);
        var oidcProviderName = StreamFlixOidcService.GetDisplayProviderName(config);
        if (oidcConfigured && !hasAccess)
        {
            StreamFlixOidcService.WarmDiscoveryInBackground(config);
        }
        var seerrConfigured = StreamFlixSeerrService.IsConfigured(config);
        var seerrEnabled = hasAccess && seerrConfigured
            && (!isGuestPass || (config.SeerrAllowGuests && string.IsNullOrWhiteSpace(activeGuestPass?.WatchPartyRoomId)));
        var heroLibrariesSnapshot = (config.HeroLibraryIds ?? new List<string>())
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Select(id => id.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        var navHiddenBuiltInsSnapshot = (config.NavHiddenBuiltIns ?? new List<string>())
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Select(id => id.Trim().ToLowerInvariant())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        var navLibraryIdsSnapshot = (config.NavLibraryIds ?? new List<string>())
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Select(id => id.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        return new
        {
            version = Plugin.VersionString,
            assetVersion = Plugin.AssetCacheVersion,
            serverId = _appHost.SystemId,
            serverName = _appHost.FriendlyName,
            customBrandName = (config.CustomBrandName ?? string.Empty).Trim(),
            customAccentColor = SanitizeHexColor(config.CustomAccentColor),
            enableStreamFlixUi = config.EnableStreamFlixUi,
            requireGoogleAuth = true,
            enableGoogleSignIn = config.EnableGoogleSignIn,
            enableCustomOidc = config.EnableCustomOidc,
            oidcConfigured,
            oidcProviderName,
            oidcRequireAllowlist = config.OidcRequireAllowlist,
            hasOidcClientSecret = effectiveAdmin && !string.IsNullOrWhiteSpace(config.OidcClientSecret),
            allowStandardJellyfinLogin = config.AllowStandardJellyfinLogin,
            allowTvQuickConnect = config.AllowTvQuickConnect,
            quickConnectEnabled = IsQuickConnectEnabled(config),
            allowAdminFallbackLogin = config.AllowAdminFallbackLogin,
            adminFallbackLanOnly = config.AdminFallbackLanOnly,
            bypassLoginGateOnLan = config.BypassLoginGateOnLan,
            treatTailscaleAsLocalLan = config.TreatTailscaleAsLocalLan,
            isLocalLan = caller.IsLocalLan,
            canShowAdminFallback,
            googleClientId = effectiveAdmin || config.EnableGoogleSignIn ? config.GoogleClientId : string.Empty,
            googleConfigured = !string.IsNullOrWhiteSpace(config.GoogleClientId),
            hasGoogleClientSecret = effectiveAdmin && !string.IsNullOrWhiteSpace(config.GoogleClientSecret),
            hasAccess,
            isAdmin = effectiveAdmin,
            enableGuestPasses = config.EnableGuestPasses,
            guestPassManagerProfileIds = hasAccess && effectiveAdmin ? (config.GuestPassManagerProfileIds ?? new List<string>()).ToList() : new List<string>(),
            enableWatchTogether = config.EnableWatchTogether,
            enableLiveTv = config.EnableLiveTv,
            hasAnyAdultPin = hasAccess && !isGuestPass && (config.Profiles ?? new List<StreamFlixProfileConfig>()).Any(p => !p.IsKids && StreamFlixSessionService.IsConfiguredPin(p.PinCode)),
            isGuestPass,
            guestPassLabel = activeGuestPass?.Label,
            guestPassExpiresAt = !string.IsNullOrWhiteSpace(activeWpRoomId)
                ? caller.Session?.ExpiresAt.ToString("O")
                : (activeGuestPass?.ExpiresAtUtc ?? caller.Session?.ExpiresAt.ToString("O")),
            guestPassWatchPartyRoomId = isGuestPass ? activeWpRoomId : null,
            guestPassWatchPartyItemId = isGuestPass ? activeWpItemId : null,
            guestPassWatchPartyItemName = isGuestPass ? activeWpItemName : null,
            lockedProfileId = isGuestPass ? caller.Session?.LockedProfileId : null,
            seerrConfigured = effectiveAdmin && seerrConfigured,
            seerrEnabled,
            seerrAllowKids = config.SeerrAllowKids,
            seerrAllowGuests = config.SeerrAllowGuests,
            session = caller.Session == null
                ? null
                : new
                {
                    authKind = caller.Session.AuthKind,
                    providerName = string.Equals(caller.Session.AuthKind, StreamFlixSessionService.AuthKindOidc, StringComparison.Ordinal) ? oidcProviderName : null,
                    email = caller.Session.Email,
                    username = caller.Session.Username,
                    userId = caller.Session.JellyfinUserId,
                    guestPassId = caller.Session.GuestPassId,
                    lockedProfileId = caller.Session.LockedProfileId,
                    expiresAt = caller.Session.ExpiresAt,
                },
            top10SelectionMode = NormalizeTop10Mode(config.Top10SelectionMode),
            heroRotationSeconds = Math.Clamp(config.HeroRotationSeconds, 0, 120),
            heroSlideCount = Math.Clamp(config.HeroSlideCount <= 0 ? 8 : config.HeroSlideCount, 1, 15),
            heroSelectionMode = NormalizeHeroSelectionMode(config.HeroSelectionMode),
            heroContentType = NormalizeHeroContentType(config.HeroContentType),
            heroLibraryIds = hasAccess ? heroLibrariesSnapshot : new List<string>(),
            enableHeroTrailerPreview = config.EnableHeroTrailerPreview,
            heroTrailerPreviewSeconds = Math.Clamp(config.HeroTrailerPreviewSeconds <= 0 ? 6 : config.HeroTrailerPreviewSeconds, 3, 30),
            allowHeroTrailerAudio = config.AllowHeroTrailerAudio,
            enableRichDetailBadges = config.EnableRichDetailBadges,
            enableSkipIntro = config.EnableSkipIntro,
            enableHoverVideoPreviews = config.EnableHoverVideoPreviews,
            enableCommandPalette = config.EnableCommandPalette,
            enableCollectionShowcase = config.EnableCollectionShowcase,
            enableMyListTools = config.EnableMyListTools,
            enablePlayerExtras = config.EnablePlayerExtras,
            allowAutoSkipSegments = config.AllowAutoSkipSegments,
            enablePlayerChapterStrip = config.EnablePlayerChapterStrip,
            enableSeerrReadyBadge = config.EnableSeerrReadyBadge,
            enableSeerrDiscoverRows = config.EnableSeerrDiscoverRows,
            showHeroBadges = config.ShowHeroBadges,
            showTop10RankBadges = config.ShowTop10RankBadges,
            enableCustomClientApi = config.EnableCustomClientApi,
            visualPreset = NormalizeVisualPreset(config.VisualPreset),
            cardDensity = NormalizeCardDensity(config.CardDensity),
            uiScale = NormalizeUiScale(config.UiScale),
            uiLanguage = NormalizeUiLanguage(config.UiLanguage),
            homeRowOrder = NormalizeHomeRowIds(config.HomeRowOrder),
            homeHiddenRows = NormalizeHomeRowIds(config.HomeHiddenRows),
            showLibrariesInNav = config.ShowLibrariesInNav,
            navHiddenBuiltIns = navHiddenBuiltInsSnapshot,
            navLibraryIds = hasAccess ? navLibraryIdsSnapshot : new List<string>(),
            approvedGoogleAccounts = hasAccess && effectiveAdmin ? approvedSnapshot : new List<string>(),
            approvedOidcUsers = hasAccess && effectiveAdmin ? approvedOidcSnapshot : new List<string>(),
            serverUsers,
            serverLibraries = hasAccess && effectiveAdmin ? JellyfinCompat.GetServerMediaLibraries(_libraryManager) : new List<object>(),
            profiles = hasAccess ? profilesSnapshot.Select(p => MapProfilePublic(config, p, caller)).ToList() : new List<object>(),
            showcaseItems = hasAccess && !isGuestPass ? GetShowcaseItemsForCaller(config, caller, profilesSnapshot, effectiveAdmin) : new List<JellyfinCompat.ShowcaseItemDto>(),
        };
    }

    internal static string NormalizeVisualPreset(string? raw)
    {
        var clean = (raw ?? string.Empty).Trim().ToLowerInvariant();
        return clean switch
        {
            "oled" => "oled",
            "glass" => "glass",
            "midnight" => "midnight",
            _ => "netflix",
        };
    }

    internal static string NormalizeCardDensity(string? raw)
    {
        var clean = (raw ?? string.Empty).Trim().ToLowerInvariant();
        return clean switch
        {
            "compact" => "compact",
            "large" => "large",
            _ => "standard",
        };
    }

    internal static string NormalizeUiScale(string? raw)
    {
        var clean = (raw ?? string.Empty).Trim().ToLowerInvariant();
        return clean == "large" ? "large" : "standard";
    }

    internal static string NormalizeUiLanguage(string? raw)
    {
        var clean = (raw ?? string.Empty).Trim().ToLowerInvariant();
        if (clean.Length == 0 || clean == "auto")
        {
            return "auto";
        }

        var primary = clean.Split('-', '_')[0];
        return primary switch
        {
            "en" => "en",
            "es" => "es",
            "fr" => "fr",
            "de" => "de",
            "pt" => "pt",
            "it" => "it",
            "nl" => "nl",
            "pl" => "pl",
            "ru" => "ru",
            "tr" => "tr",
            "ja" => "ja",
            "ko" => "ko",
            "zh" => "zh",
            "ar" => "ar",
            _ => "auto",
        };
    }

    internal static string NormalizeAutoSkipIntroMode(string? raw)
    {
        var clean = (raw ?? string.Empty).Trim().ToLowerInvariant();
        return clean switch
        {
            "intro" => "intro",
            "intro_recap" => "intro_recap",
            _ => "off",
        };
    }

    internal static List<string> NormalizeClientAllowedOrigins(IEnumerable<string?>? raw)
    {
        if (raw == null)
        {
            return new List<string>();
        }

        return raw
            .Select(StreamFlixSameOriginGuardAttribute.NormalizeOriginEntry)
            .Where(o => !string.IsNullOrEmpty(o))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(32)
            .ToList();
    }

    internal static List<string> NormalizeNavHiddenBuiltIns(IEnumerable<string?>? raw)
    {
        if (raw == null)
        {
            return new List<string>();
        }

        var allowedBuiltIns = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "series",
            "movies",
            "hot",
            "livetv",
            "collections",
            "top10",
            "mylist",
        };
        return raw
            .Where(id => !string.IsNullOrWhiteSpace(id) && allowedBuiltIns.Contains(id!.Trim()))
            .Select(id => id!.Trim().ToLowerInvariant())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    internal static List<string> NormalizeHomeRowIds(IEnumerable<string?>? raw)
    {
        if (raw == null)
        {
            return new List<string>();
        }

        var allowedRowIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "mymedia",
            "resume",
            "nextup",
            "latestmedia",
            "livetv",
            "resumeaudio",
            "resumebook",
            "activerecordings",
            "personal",
            "because",
            "top10",
            "mylist",
            "acclaimed",
            "movies",
            "series",
            "gems",
            "collections",
            "watchagain",
            "seerrtrending",
            "seerrmovies",
            "seerrtv",
        };
        return raw
            .Where(id => !string.IsNullOrWhiteSpace(id) && allowedRowIds.Contains(id!.Trim()))
            .Select(id => id!.Trim().ToLowerInvariant())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    internal static bool HasSameUrlOrigin(string? urlA, string? urlB)
    {
        if (!Uri.TryCreate((urlA ?? string.Empty).Trim(), UriKind.Absolute, out var a)
            || !Uri.TryCreate((urlB ?? string.Empty).Trim(), UriKind.Absolute, out var b))
        {
            return false;
        }

        return string.Equals(a.Scheme, b.Scheme, StringComparison.OrdinalIgnoreCase)
            && string.Equals(a.DnsSafeHost, b.DnsSafeHost, StringComparison.OrdinalIgnoreCase)
            && a.Port == b.Port;
    }

    /// <summary>SEC-04: true when a URL-bound secret must not follow the URL (any origin change, incl. empty ↔ non-empty).</summary>
    internal static bool IsUrlOriginChange(string? previousUrl, string? nextUrl) =>
        !string.Equals((previousUrl ?? string.Empty).Trim(), (nextUrl ?? string.Empty).Trim(), StringComparison.OrdinalIgnoreCase)
        && !HasSameUrlOrigin(previousUrl, nextUrl);

    /// <summary>
    /// SEC-04: resolves a stored secret bound to a URL (OIDC client secret, Seerr API key). An explicitly supplied
    /// secret (non-empty, not <c>__KEEP__</c>) wins; otherwise the stored secret is dropped on any origin change.
    /// </summary>
    internal static string ResolveUrlBoundSecret(string? storedSecret, string? suppliedSecret, bool clear, string? previousUrl, string? nextUrl)
    {
        var supplied = (suppliedSecret ?? string.Empty).Trim();
        if (clear)
        {
            return string.Empty;
        }

        if (supplied.Length > 0 && !string.Equals(supplied, "__KEEP__", StringComparison.Ordinal))
        {
            return supplied;
        }

        return IsUrlOriginChange(previousUrl, nextUrl) ? string.Empty : storedSecret ?? string.Empty;
    }

    internal const string HostCookiePrefix = "__Host-";

    internal static string StripHostCookiePrefix(string? cookieName)
    {
        var name = cookieName ?? string.Empty;
        return name.StartsWith(HostCookiePrefix, StringComparison.Ordinal) ? name.Substring(HostCookiePrefix.Length) : name;
    }

    internal static string ResolveHandoffCookieName(string? baseName, bool isHttps)
    {
        var name = StripHostCookiePrefix(baseName);
        return isHttps && name.Length > 0 ? HostCookiePrefix + name : name;
    }

    internal static CookieOptions BuildHandoffCookieOptions(string scopedPath, bool isHttps, TimeSpan? maxAge = null)
    {
        // RFC 6265bis: __Host- cookies require Secure, Path="/", and no Domain attribute.
        return new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Lax,
            Secure = isHttps,
            Path = isHttps ? "/" : scopedPath,
            MaxAge = maxAge,
            IsEssential = true,
        };
    }

    private bool HasAnyHandoffCookie(string baseName)
    {
        var name = StripHostCookiePrefix(baseName);
        return name.Length > 0
            && (Request.Cookies.ContainsKey(HostCookiePrefix + name) || Request.Cookies.ContainsKey(name));
    }

    // Over HTTPS only the origin-bound __Host- cookie is accepted; unprefixed cookies may be injected by sibling subdomains or plain-HTTP origins.
    internal string? ReadHandoffCookie(string baseName)
    {
        var name = ResolveHandoffCookieName(baseName, IsEffectiveHttps());
        return name.Length > 0 && Request.Cookies.TryGetValue(name, out var value) ? value : null;
    }

    internal void AppendHandoffCookie(string baseName, string value, string scopedSubPath, TimeSpan maxAge)
    {
        var isHttps = IsEffectiveHttps();
        var name = StripHostCookiePrefix(baseName);
        var scopedPath = GetScopedCookiePath(scopedSubPath);
        if (Request.Cookies.ContainsKey(name))
        {
            // Retire shadowing legacy variants without emitting a deletion for the cookie being written.
            DeleteUnprefixedCookie(name, scopedPath, isHttps, includeScopedPath: isHttps);
        }

        Response.Cookies.Append(ResolveHandoffCookieName(name, isHttps), value, BuildHandoffCookieOptions(scopedPath, isHttps, maxAge));
    }

    internal void DeleteHandoffCookie(string baseName, string scopedSubPath)
    {
        var name = StripHostCookiePrefix(baseName);
        if (name.Length == 0)
        {
            return;
        }

        var isHttps = IsEffectiveHttps();
        var scopedPath = GetScopedCookiePath(scopedSubPath);
        if (isHttps)
        {
            Response.Cookies.Delete(HostCookiePrefix + name, BuildHandoffCookieOptions(scopedPath, isHttps: true));
        }

        DeleteUnprefixedCookie(name, scopedPath, isHttps, includeScopedPath: true);
    }

    private void DeleteUnprefixedCookie(string name, string scopedPath, bool secure, bool includeScopedPath)
    {
        // ResponseCookies.Delete drops earlier Set-Cookie entries for the same name whose path contains the given path,
        // so the broader base path must be deleted before the scoped path.
        var rootPath = GetCookieBasePath();
        if (!string.Equals(rootPath, scopedPath, StringComparison.Ordinal))
        {
            Response.Cookies.Delete(name, LegacyOptions(rootPath));
        }

        if (includeScopedPath)
        {
            Response.Cookies.Delete(name, LegacyOptions(scopedPath));
        }

        CookieOptions LegacyOptions(string path) => new()
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Lax,
            Secure = secure,
            Path = path,
            IsEssential = true,
        };
    }

    private void SetNoStoreSecurityHeaders()
    {
        Response.Headers["Cache-Control"] = "no-store, max-age=0";
        Response.Headers["Pragma"] = "no-cache";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        Response.Headers["Referrer-Policy"] = "no-referrer";
        Response.Headers["X-Frame-Options"] = "SAMEORIGIN";
        Response.Headers.TryAdd("Cross-Origin-Resource-Policy", "same-origin");
        Response.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()";
    }

    private void SetStrictAuthHtmlHeaders()
    {
        SetNoStoreSecurityHeaders();
        Response.Headers["X-Frame-Options"] = "DENY";
        Response.Headers["Content-Security-Policy"] = "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
    }

    private object BuildAdminConfigResponse(PluginConfiguration config)
    {
        var emptyPasswordUsers = StreamFlixStartupTask.FindEmptyPasswordLinkedUsers(config, _userManager);
        return new
        {
            version = Plugin.VersionString,
            enableStreamFlixUi = config.EnableStreamFlixUi,
            customBrandName = config.CustomBrandName ?? string.Empty,
            customAccentColor = SanitizeHexColor(config.CustomAccentColor),
            requireGoogleAuth = true,
            enableGoogleSignIn = config.EnableGoogleSignIn,
            allowStandardJellyfinLogin = config.AllowStandardJellyfinLogin,
            allowTvQuickConnect = config.AllowTvQuickConnect,
            serverQuickConnectEnabled = IsServerQuickConnectEnabled(),
            quickConnectEnabled = IsQuickConnectEnabled(config),
            allowAdminFallbackLogin = config.AllowAdminFallbackLogin,
            adminFallbackLanOnly = config.AdminFallbackLanOnly,
            bypassLoginGateOnLan = config.BypassLoginGateOnLan,
            treatTailscaleAsLocalLan = config.TreatTailscaleAsLocalLan,
            autoProvisionJellyfinUsers = config.AutoProvisionJellyfinUsers,
            googleClientId = config.GoogleClientId ?? string.Empty,
            hasGoogleClientSecret = !string.IsNullOrWhiteSpace(config.GoogleClientSecret),
            approvedGoogleAccounts = (config.ApprovedGoogleAccounts ?? new List<string>()).ToList(),
            sessionLifetimeDays = Math.Clamp(config.SessionLifetimeDays <= 0 ? 30 : config.SessionLifetimeDays, 1, 365),
            sessionVersion = Math.Max(1, config.SessionVersion),
            top10SelectionMode = NormalizeTop10Mode(config.Top10SelectionMode),
            heroRotationSeconds = Math.Clamp(config.HeroRotationSeconds, 0, 120),
            heroSlideCount = Math.Clamp(config.HeroSlideCount <= 0 ? 8 : config.HeroSlideCount, 1, 15),
            heroSelectionMode = NormalizeHeroSelectionMode(config.HeroSelectionMode),
            heroContentType = NormalizeHeroContentType(config.HeroContentType),
            heroLibraryIds = (config.HeroLibraryIds ?? new List<string>()).ToList(),
            enableHeroTrailerPreview = config.EnableHeroTrailerPreview,
            heroTrailerPreviewSeconds = Math.Clamp(config.HeroTrailerPreviewSeconds <= 0 ? 6 : config.HeroTrailerPreviewSeconds, 3, 30),
            allowHeroTrailerAudio = config.AllowHeroTrailerAudio,
            enableRichDetailBadges = config.EnableRichDetailBadges,
            enableSkipIntro = config.EnableSkipIntro,
            visualPreset = NormalizeVisualPreset(config.VisualPreset),
            cardDensity = NormalizeCardDensity(config.CardDensity),
            uiScale = NormalizeUiScale(config.UiScale),
            uiLanguage = NormalizeUiLanguage(config.UiLanguage),
            homeRowOrder = NormalizeHomeRowIds(config.HomeRowOrder),
            homeHiddenRows = NormalizeHomeRowIds(config.HomeHiddenRows),
            showLibrariesInNav = config.ShowLibrariesInNav,
            navHiddenBuiltIns = (config.NavHiddenBuiltIns ?? new List<string>()).ToList(),
            navLibraryIds = (config.NavLibraryIds ?? new List<string>()).ToList(),
            enableCustomOidc = config.EnableCustomOidc,
            oidcProviderName = config.OidcProviderName ?? string.Empty,
            oidcIssuerUrl = config.OidcIssuerUrl ?? string.Empty,
            oidcClientId = config.OidcClientId ?? string.Empty,
            hasOidcClientSecret = !string.IsNullOrWhiteSpace(config.OidcClientSecret),
            oidcRequireAllowlist = config.OidcRequireAllowlist,
            approvedOidcUsers = (config.ApprovedOidcUsers ?? new List<string>()).ToList(),
            enableGuestPasses = config.EnableGuestPasses,
            guestPassManagerProfileIds = (config.GuestPassManagerProfileIds ?? new List<string>()).ToList(),
            enableWatchTogether = config.EnableWatchTogether,
            enableLiveTv = config.EnableLiveTv,
            enableSeerr = config.EnableSeerr,
            seerrUrl = config.SeerrUrl ?? string.Empty,
            hasSeerrApiKey = !string.IsNullOrWhiteSpace(config.SeerrApiKey),
            seerrAllowKids = config.SeerrAllowKids,
            seerrAllowGuests = config.SeerrAllowGuests,
            allowSelfSignedSeerrCerts = config.AllowSelfSignedSeerrCerts,
            enableHoverVideoPreviews = config.EnableHoverVideoPreviews,
            enableCommandPalette = config.EnableCommandPalette,
            enableCollectionShowcase = config.EnableCollectionShowcase,
            enableMyListTools = config.EnableMyListTools,
            enablePlayerExtras = config.EnablePlayerExtras,
            allowAutoSkipSegments = config.AllowAutoSkipSegments,
            enablePlayerChapterStrip = config.EnablePlayerChapterStrip,
            enableSeerrReadyBadge = config.EnableSeerrReadyBadge,
            enableSeerrDiscoverRows = config.EnableSeerrDiscoverRows,
            showHeroBadges = config.ShowHeroBadges,
            showTop10RankBadges = config.ShowTop10RankBadges,
            dismissedWelcomeV1Banner = config.DismissedWelcomeV1Banner,
            enableCustomClientApi = config.EnableCustomClientApi,
            clientApiAllowAuth = config.ClientApiAllowAuth,
            clientApiAllowDiscovery = config.ClientApiAllowDiscovery,
            clientApiAllowSegments = config.ClientApiAllowSegments,
            clientApiAllowProfileSync = config.ClientApiAllowProfileSync,
            clientApiAllowWatchParty = config.ClientApiAllowWatchParty,
            clientApiAllowSeerr = config.ClientApiAllowSeerr,
            customClientAllowedOrigins = NormalizeClientAllowedOrigins(config.CustomClientAllowedOrigins),
            setupWizardCompleted = config.SetupWizardCompleted,
            emptyPasswordProfileCount = emptyPasswordUsers.Count,
            emptyPasswordProfiles = ProjectEmptyPasswordProfiles(emptyPasswordUsers),
        };
    }

    private static List<object> ProjectEmptyPasswordProfiles(IEnumerable<StreamFlixStartupTask.EmptyPasswordProfileInfo> users) =>
        users.Select(x => (object)new
        {
            profileId = x.ProfileId,
            profileName = x.ProfileName,
            username = x.Username,
            label = StreamFlixStartupTask.FormatEmptyPasswordProfileLabel(x),
        }).ToList();

    private ActionResult ServeAsset(Plugin.EmbeddedAssetBundle asset, string contentType)
    {
        // Always use ETag revalidation ("no-cache") rather than long-lived immutable caching so disabling the plugin
        // in Jellyfin immediately causes browsers to revalidate and stop executing cached StreamFlix assets.
        Response.Headers["Cache-Control"] = "no-cache";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        Response.Headers["Vary"] = "Accept-Encoding";

        var acceptEnc = Request.Headers["Accept-Encoding"].ToString();
        var useBrotli = asset.BrotliBytes.Length > 0 && acceptEnc.Contains("br", StringComparison.OrdinalIgnoreCase);
        var useGzip = !useBrotli && asset.GzipBytes.Length > 0 && acceptEnc.Contains("gzip", StringComparison.OrdinalIgnoreCase);
        var baseTag = string.IsNullOrEmpty(asset.ETag) ? "\"sf-empty\"" : asset.ETag.Trim('"');
        var variantEtag = useBrotli
            ? $"\"{baseTag}-br\""
            : (useGzip ? $"\"{baseTag}-gz\"" : $"\"{baseTag}\"");

        Response.Headers["ETag"] = variantEtag;

        var ifNoneMatch = Request.Headers["If-None-Match"].ToString();
        if (!string.IsNullOrEmpty(ifNoneMatch)
            && (ifNoneMatch.Contains(variantEtag, StringComparison.Ordinal) || ifNoneMatch.Contains($"\"{baseTag}\"", StringComparison.Ordinal)))
        {
            return StatusCode(StatusCodes.Status304NotModified);
        }

        if (useBrotli)
        {
            Response.Headers["Content-Encoding"] = "br";
            return File(asset.BrotliBytes, contentType);
        }

        if (useGzip)
        {
            Response.Headers["Content-Encoding"] = "gzip";
            return File(asset.GzipBytes, contentType);
        }

        return Content(asset.Text, contentType);
    }

    internal sealed record CallerContext(
        StreamFlixSessionService.SessionInfo? Session,
        bool IsJellyfinAuthenticated,
        bool IsAdmin,
        bool IsLocalLan = false,
        JUser? JellyfinUser = null);
}
