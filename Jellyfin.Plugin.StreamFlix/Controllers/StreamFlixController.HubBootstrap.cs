using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Mime;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.StreamFlix.Configuration;
using Jellyfin.Plugin.StreamFlix.Services;
using MediaBrowser.Controller;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.StreamFlix.Controllers;

// Single-Request Home Hub Bootstrap & Portable JSON Configuration Backup / Restore
public partial class StreamFlixController
{
    [HttpGet("Hub/Bootstrap")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> GetHubBootstrap([FromQuery] string? profileId = null)
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!HasHouseholdAccess(config, caller))
        {
            return GoogleRequired(config);
        }

        await EnsureCallerJellyfinProfileIfNeededAsync(config, caller).ConfigureAwait(false);

        if (caller.JellyfinUser == null)
        {
            return StatusCode(401, new { code = "jellyfin_auth_required", message = "Active Jellyfin user session is required." });
        }

        StreamFlixProfileConfig? profile = null;
        if (IsGuestSession(caller))
        {
            profile = FindProfile(config, caller.Session?.LockedProfileId);
        }
        else if (IsEffectiveActiveAdmin(caller))
        {
            profile = FindProfile(config, profileId) ?? FindProfileLinkedToUserId(config, caller.JellyfinUser.Id);
        }
        else
        {
            var requested = FindProfile(config, profileId);
            profile = IsProfileLinkedToUserId(requested, caller.JellyfinUser.Id)
                ? requested
                : FindProfileLinkedToUserId(config, caller.JellyfinUser.Id);
        }

        var scores = GetPopularScoresCached(_libraryManager, _userManager, _userDataManager);
        var displayPrefsManager = HttpContext?.RequestServices?.GetService<IDisplayPreferencesManager>();
        var payload = JellyfinCompat.BuildHubBootstrap(
            _libraryManager,
            _userDataManager,
            caller.JellyfinUser,
            _appHost.SystemId,
            profile?.AllowedLibraryIds,
            config.HeroLibraryIds,
            scores,
            displayPrefsManager,
            enforceKidsSafeRatings: profile?.IsKids == true);

        return Ok(payload);
    }

    [HttpGet("AdminConfig/Export")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> ExportAdminConfigBackup([FromQuery] bool includeSecrets = false)
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller))
        {
            return StatusCode(403, new { code = "admin_required", message = "Only an active Jellyfin administrator profile can export StreamFlix backups." });
        }

        var exportedProfiles = (config.Profiles ?? new List<StreamFlixProfileConfig>()).Select(p => new
        {
            id = p.Id,
            name = p.Name,
            avatarColorIndex = p.AvatarColorIndex,
            avatarIconIndex = p.AvatarIconIndex,
            avatarEmoji = p.AvatarEmoji,
            avatarColorHex = SanitizeHexColor(p.AvatarColorHex),
            isKids = p.IsKids,
            kidsExitPinRequired = p.KidsExitPinRequired,
            maturityRating = p.MaturityRating,
            pinCode = StreamFlixSessionService.IsHashedPin(p.PinCode)
                ? p.PinCode
                : (StreamFlixSessionService.IsPlaintextPin(p.PinCode) ? StreamFlixSessionService.HashPin(p.PinCode!) : null),
            googleAccountEmail = p.GoogleAccountEmail,
            accountLockKind = p.AccountLockKind,
            autoplayNextEpisode = p.AutoplayNextEpisode,
            autoplayPreviews = p.AutoplayPreviews,
            allowedLibraryIds = (p.AllowedLibraryIds ?? new List<string>()).ToList(),
            seerrRequestQuota = p.SeerrRequestQuota,
            bedtimeStart = p.BedtimeStart ?? string.Empty,
            bedtimeEnd = p.BedtimeEnd ?? string.Empty,
            jellyfinUsername = p.JellyfinUsername,
            autoProvisionedFromJellyfinLogin = p.AutoProvisionedFromJellyfinLogin,
            hideFromHouseholdPicker = p.HideFromHouseholdPicker,
            uiPrefsCustomized = p.UiPrefsCustomized,
            visualPresetOverride = p.VisualPresetOverride ?? string.Empty,
            cardDensityOverride = p.CardDensityOverride ?? string.Empty,
            uiScaleOverride = p.UiScaleOverride ?? string.Empty,
            uiLanguageOverride = p.UiLanguageOverride ?? string.Empty,
            customHomeRowOrder = NormalizeHomeRowIds(p.CustomHomeRowOrder),
            customHomeHiddenRows = NormalizeHomeRowIds(p.CustomHomeHiddenRows),
            customNavHiddenBuiltIns = NormalizeNavHiddenBuiltIns(p.CustomNavHiddenBuiltIns),
            customNavLibraryIds = (p.CustomNavLibraryIds ?? new List<string>()).ToList(),
            customNavLibrariesConfigured = p.CustomNavLibrariesConfigured,
        }).ToList();

        return Ok(new
        {
            backupSchema = 2,
            includesSecrets = includeSecrets,
            exportedAtUtc = DateTime.UtcNow.ToString("O"),
            pluginVersion = Plugin.VersionString,
            setupWizardCompleted = config.SetupWizardCompleted,
            enableStreamFlixUi = config.EnableStreamFlixUi,
            customBrandName = config.CustomBrandName ?? string.Empty,
            customAccentColor = SanitizeHexColor(config.CustomAccentColor),
            enableGoogleSignIn = config.EnableGoogleSignIn,
            googleClientId = config.GoogleClientId ?? string.Empty,
            googleClientSecret = includeSecrets ? (config.GoogleClientSecret ?? string.Empty) : null,
            allowStandardJellyfinLogin = config.AllowStandardJellyfinLogin,
            allowTvQuickConnect = config.AllowTvQuickConnect,
            allowAdminFallbackLogin = config.AllowAdminFallbackLogin,
            adminFallbackLanOnly = config.AdminFallbackLanOnly,
            bypassLoginGateOnLan = config.BypassLoginGateOnLan,
            treatTailscaleAsLocalLan = config.TreatTailscaleAsLocalLan,
            autoProvisionJellyfinUsers = config.AutoProvisionJellyfinUsers,
            approvedGoogleAccounts = (config.ApprovedGoogleAccounts ?? new List<string>()).ToList(),
            sessionLifetimeDays = Math.Clamp(config.SessionLifetimeDays <= 0 ? 30 : config.SessionLifetimeDays, 1, 365),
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
            oidcClientSecret = includeSecrets ? (config.OidcClientSecret ?? string.Empty) : null,
            oidcRequireAllowlist = config.OidcRequireAllowlist,
            approvedOidcUsers = (config.ApprovedOidcUsers ?? new List<string>()).ToList(),
            enableGuestPasses = config.EnableGuestPasses,
            guestPassManagerProfileIds = (config.GuestPassManagerProfileIds ?? new List<string>()).ToList(),
            enableWatchTogether = config.EnableWatchTogether,
            enableLiveTv = config.EnableLiveTv,
            enableSeerr = config.EnableSeerr,
            seerrUrl = config.SeerrUrl ?? string.Empty,
            seerrApiKey = includeSecrets ? (config.SeerrApiKey ?? string.Empty) : null,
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
            enableCustomClientApi = config.EnableCustomClientApi,
            clientApiAllowAuth = config.ClientApiAllowAuth,
            clientApiAllowDiscovery = config.ClientApiAllowDiscovery,
            clientApiAllowSegments = config.ClientApiAllowSegments,
            clientApiAllowProfileSync = config.ClientApiAllowProfileSync,
            clientApiAllowWatchParty = config.ClientApiAllowWatchParty,
            clientApiAllowSeerr = config.ClientApiAllowSeerr,
            customClientAllowedOrigins = NormalizeClientAllowedOrigins(config.CustomClientAllowedOrigins),
            profiles = exportedProfiles,
        });
    }

    [HttpPost("AdminConfig/Import")]
    [AllowAnonymous]
    [RequestSizeLimit(2_097_152)]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> ImportAdminConfigBackup([FromBody] ImportConfigBackupRequest? request)
    {
        SetNoStoreSecurityHeaders();
        if (request == null)
        {
            return BadRequest(new { message = "Missing backup JSON payload." });
        }

        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller))
        {
            return StatusCode(403, new { code = "admin_required", message = "Only an active Jellyfin administrator profile can import StreamFlix backups." });
        }

        var isLayoutOnly = string.Equals((request.ImportScope ?? string.Empty).Trim(), "layout", StringComparison.OrdinalIgnoreCase);
        var importedProfilesCount = 0;
        List<string>? guestPassIdsToDisconnect = null;
        await SyncLock.WaitAsync().ConfigureAwait(false);
        try
        {
            var wasGuestPassesEnabled = config.EnableGuestPasses;

            if (!isLayoutOnly && request.EnableStreamFlixUi.HasValue)
            {
                config.EnableStreamFlixUi = request.EnableStreamFlixUi.Value;
            }

            if (request.CustomBrandName != null)
            {
                var brand = request.CustomBrandName.Trim();
                config.CustomBrandName = brand.Length > 32 ? brand.Substring(0, 32).Trim() : brand;
            }

            if (request.CustomAccentColor != null)
            {
                config.CustomAccentColor = SanitizeHexColor(request.CustomAccentColor);
            }

            if (!isLayoutOnly)
            {
                if (request.EnableGoogleSignIn.HasValue)
                {
                    config.EnableGoogleSignIn = request.EnableGoogleSignIn.Value;
                }

                if (request.AllowStandardJellyfinLogin.HasValue)
                {
                    config.AllowStandardJellyfinLogin = request.AllowStandardJellyfinLogin.Value;
                }

                if (request.AllowTvQuickConnect.HasValue)
                {
                    config.AllowTvQuickConnect = request.AllowTvQuickConnect.Value;
                }

                if (request.AllowAdminFallbackLogin.HasValue)
                {
                    config.AllowAdminFallbackLogin = request.AllowAdminFallbackLogin.Value;
                }

                if (request.AdminFallbackLanOnly.HasValue)
                {
                    config.AdminFallbackLanOnly = request.AdminFallbackLanOnly.Value;
                }

                if (request.BypassLoginGateOnLan.HasValue)
                {
                    config.BypassLoginGateOnLan = request.BypassLoginGateOnLan.Value;
                }

                if (request.TreatTailscaleAsLocalLan.HasValue)
                {
                    config.TreatTailscaleAsLocalLan = request.TreatTailscaleAsLocalLan.Value;
                }

                if (request.AutoProvisionJellyfinUsers.HasValue)
                {
                    config.AutoProvisionJellyfinUsers = request.AutoProvisionJellyfinUsers.Value;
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

                if (request.SessionLifetimeDays.HasValue)
                {
                    config.SessionLifetimeDays = Math.Clamp(request.SessionLifetimeDays.Value, 1, 365);
                }
            }

            if (request.Top10SelectionMode != null)
            {
                config.Top10SelectionMode = NormalizeTop10Mode(request.Top10SelectionMode);
            }

            if (request.HeroRotationSeconds.HasValue)
            {
                config.HeroRotationSeconds = Math.Clamp(request.HeroRotationSeconds.Value, 0, 120);
            }

            if (request.HeroSlideCount.HasValue)
            {
                config.HeroSlideCount = Math.Clamp(request.HeroSlideCount.Value, 1, 15);
            }

            if (request.HeroSelectionMode != null)
            {
                config.HeroSelectionMode = NormalizeHeroSelectionMode(request.HeroSelectionMode);
            }

            if (request.HeroContentType != null)
            {
                config.HeroContentType = NormalizeHeroContentType(request.HeroContentType);
            }

            if (request.HeroLibraryIds != null)
            {
                config.HeroLibraryIds = request.HeroLibraryIds
                    .Where(id => !string.IsNullOrWhiteSpace(id))
                    .Select(id => id.Trim())
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();
            }

            if (request.ShowLibrariesInNav.HasValue)
            {
                config.ShowLibrariesInNav = request.ShowLibrariesInNav.Value;
            }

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

            if (request.EnableHeroTrailerPreview.HasValue)
            {
                config.EnableHeroTrailerPreview = request.EnableHeroTrailerPreview.Value;
                config.MigratedHeroYouTubeTrailers = true;
            }

            if (request.HeroTrailerPreviewSeconds.HasValue)
            {
                config.HeroTrailerPreviewSeconds = Math.Clamp(request.HeroTrailerPreviewSeconds.Value, 3, 30);
            }

            if (request.AllowHeroTrailerAudio.HasValue)
            {
                config.AllowHeroTrailerAudio = request.AllowHeroTrailerAudio.Value;
            }

            if (request.EnableRichDetailBadges.HasValue)
            {
                config.EnableRichDetailBadges = request.EnableRichDetailBadges.Value;
            }

            if (request.EnableSkipIntro.HasValue)
            {
                config.EnableSkipIntro = request.EnableSkipIntro.Value;
            }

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

            if (!isLayoutOnly)
            {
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
            }

            if (request.VisualPreset != null)
            {
                config.VisualPreset = NormalizeVisualPreset(request.VisualPreset);
            }

            if (request.CardDensity != null)
            {
                config.CardDensity = NormalizeCardDensity(request.CardDensity);
            }

            if (request.UiScale != null)
            {
                config.UiScale = NormalizeUiScale(request.UiScale);
            }

            if (request.UiLanguage != null)
            {
                config.UiLanguage = NormalizeUiLanguage(request.UiLanguage);
            }

            if (request.HomeRowOrder != null)
            {
                config.HomeRowOrder = NormalizeHomeRowIds(request.HomeRowOrder);
            }

            if (request.HomeHiddenRows != null)
            {
                config.HomeHiddenRows = NormalizeHomeRowIds(request.HomeHiddenRows);
            }

            if (!isLayoutOnly)
            {
            var prevOidcIssuer = config.OidcIssuerUrl;
            var prevSeerrUrl = config.SeerrUrl;
            if (request.EnableCustomOidc.HasValue)
            {
                config.EnableCustomOidc = request.EnableCustomOidc.Value;
            }

            if (request.OidcProviderName != null)
            {
                var oidcName = request.OidcProviderName.Trim();
                config.OidcProviderName = oidcName.Length > 32 ? oidcName.Substring(0, 32).Trim() : oidcName;
            }

            if (request.OidcIssuerUrl != null)
            {
                config.OidcIssuerUrl = request.OidcIssuerUrl.Trim();
            }

            if (request.OidcClientId != null)
            {
                config.OidcClientId = request.OidcClientId.Trim();
            }

            if (request.OidcRequireAllowlist.HasValue)
            {
                config.OidcRequireAllowlist = request.OidcRequireAllowlist.Value;
            }

            if (request.ApprovedOidcUsers != null)
            {
                config.ApprovedOidcUsers = request.ApprovedOidcUsers
                    .Select(u => (u ?? string.Empty).Trim())
                    .Where(u => !string.IsNullOrEmpty(u))
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();
            }

            if (request.EnableGuestPasses.HasValue)
            {
                config.EnableGuestPasses = request.EnableGuestPasses.Value;
            }

            if (request.EnableWatchTogether.HasValue)
            {
                config.EnableWatchTogether = request.EnableWatchTogether.Value;
            }

            if (request.EnableLiveTv.HasValue)
            {
                config.EnableLiveTv = request.EnableLiveTv.Value;
            }

            if (request.EnableSeerr.HasValue)
            {
                config.EnableSeerr = request.EnableSeerr.Value;
            }

            if (request.SeerrUrl != null)
            {
                config.SeerrUrl = StreamFlixSeerrService.NormalizeBaseUrl(request.SeerrUrl);
                StreamFlixSeerrService.ResetTransientCaches();
            }

            if (request.SeerrAllowKids.HasValue)
            {
                config.SeerrAllowKids = request.SeerrAllowKids.Value;
            }

            if (request.SeerrAllowGuests.HasValue)
            {
                config.SeerrAllowGuests = request.SeerrAllowGuests.Value;
            }

            if (request.AllowSelfSignedSeerrCerts.HasValue)
            {
                config.AllowSelfSignedSeerrCerts = request.AllowSelfSignedSeerrCerts.Value;
            }

            if (request.SetupWizardCompleted.HasValue)
            {
                config.SetupWizardCompleted = request.SetupWizardCompleted.Value;
            }
            else
            {
                config.SetupWizardCompleted = true;
            }

            if (!string.IsNullOrWhiteSpace(request.GoogleClientId))
            {
                config.GoogleClientId = request.GoogleClientId.Trim();
            }

            if (!string.IsNullOrWhiteSpace(request.GoogleClientSecret) && !string.Equals(request.GoogleClientSecret.Trim(), "__KEEP__", StringComparison.Ordinal))
            {
                config.GoogleClientSecret = request.GoogleClientSecret.Trim();
            }

            // SEC-04: a restored backup must never carry the stored OIDC secret / Seerr key to a different origin
            config.OidcClientSecret = ResolveUrlBoundSecret(config.OidcClientSecret, request.OidcClientSecret, clear: false, prevOidcIssuer, config.OidcIssuerUrl);
            config.SeerrApiKey = ResolveUrlBoundSecret(config.SeerrApiKey, request.SeerrApiKey, clear: false, prevSeerrUrl, config.SeerrUrl);

            if (request.Profiles is { Count: > 0 })
            {
                var nextProfiles = new List<StreamFlixProfileConfig>();
                var existingById = (config.Profiles ?? new List<StreamFlixProfileConfig>())
                    .Where(p => !string.IsNullOrWhiteSpace(p.Id))
                    .GroupBy(p => p.Id.Trim(), StringComparer.OrdinalIgnoreCase)
                    .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
                var seenImportedIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                foreach (var src in request.Profiles.Take(MaxProfilesCount))
                {
                    if (src == null || string.IsNullOrWhiteSpace(src.Name))
                    {
                        continue;
                    }

                    var rawCandidateId = !string.IsNullOrWhiteSpace(src.Id) ? src.Id.Trim() : string.Empty;
                    var candidateId = Plugin.IsSafeProfileId(rawCandidateId) ? rawCandidateId : $"streamflix_{Guid.NewGuid():N}";
                    var pid = seenImportedIds.Add(candidateId) ? candidateId : $"streamflix_{Guid.NewGuid():N}";
                    seenImportedIds.Add(pid);
                    existingById.TryGetValue(pid, out var prevProf);
                    var cleanName = src.Name.Trim();
                    if (cleanName.Length > 40)
                    {
                        cleanName = cleanName.Substring(0, 40).Trim();
                    }

                    string? cleanPin = prevProf?.PinCode;
                    if (!string.IsNullOrWhiteSpace(src.PinCode))
                    {
                        var trimmedSrcPin = src.PinCode.Trim();
                        if (StreamFlixSessionService.IsHashedPin(trimmedSrcPin))
                        {
                            cleanPin = trimmedSrcPin;
                        }
                        else if (PinRegex.IsMatch(trimmedSrcPin))
                        {
                            cleanPin = StreamFlixSessionService.HashPin(trimmedSrcPin);
                        }
                    }

                    string? cleanLockEmail = null;
                    string? cleanLockKind = null;
                    if (!string.IsNullOrWhiteSpace(src.GoogleAccountEmail))
                    {
                        var trimmedLock = src.GoogleAccountEmail.Trim();
                        if (trimmedLock.Length <= 128 && !trimmedLock.Any(char.IsControl))
                        {
                            var normKind = NormalizeAccountLockKind(src.AccountLockKind);
                            if (EmailRegex.IsMatch(trimmedLock))
                            {
                                cleanLockEmail = trimmedLock.ToLowerInvariant();
                                cleanLockKind = string.IsNullOrEmpty(normKind) ? null : normKind;
                            }
                            else if (normKind is "oidc" or "jellyfin")
                            {
                                cleanLockEmail = trimmedLock;
                                cleanLockKind = normKind;
                            }
                        }
                    }

                    nextProfiles.Add(new StreamFlixProfileConfig
                    {
                        Id = pid,
                        Name = cleanName,
                        AvatarColorIndex = Math.Clamp(src.AvatarColorIndex, 0, 64),
                        AvatarIconIndex = Math.Clamp(src.AvatarIconIndex, 0, 128),
                        AvatarEmoji = string.IsNullOrWhiteSpace(src.AvatarEmoji) ? "🎬" : src.AvatarEmoji.Trim(),
                        AvatarColorHex = SanitizeHexColor(src.AvatarColorHex),
                        IsKids = src.IsKids,
                        KidsExitPinRequired = src.KidsExitPinRequired,
                        MaturityRating = string.IsNullOrWhiteSpace(src.MaturityRating) ? "TV-MA / R (All Maturity Levels)" : src.MaturityRating.Trim(),
                        PinCode = cleanPin,
                        GoogleAccountEmail = cleanLockEmail,
                        AccountLockKind = cleanLockKind,
                        AutoplayNextEpisode = src.AutoplayNextEpisode,
                        AutoplayPreviews = src.AutoplayPreviews,
                        AllowedLibraryIds = (src.AllowedLibraryIds ?? new List<string>())
                            .Where(x => !string.IsNullOrWhiteSpace(x))
                            .Select(x => x.Trim())
                            .Distinct(StringComparer.OrdinalIgnoreCase)
                            .ToList(),
                        SeerrRequestQuota = Math.Clamp(src.SeerrRequestQuota, -1, 500),
                        BedtimeStart = src.IsKids && !string.IsNullOrEmpty(NormalizeTimeString(src.BedtimeStart)) && !string.IsNullOrEmpty(NormalizeTimeString(src.BedtimeEnd))
                            ? NormalizeTimeString(src.BedtimeStart)
                            : string.Empty,
                        BedtimeEnd = src.IsKids && !string.IsNullOrEmpty(NormalizeTimeString(src.BedtimeStart)) && !string.IsNullOrEmpty(NormalizeTimeString(src.BedtimeEnd))
                            ? NormalizeTimeString(src.BedtimeEnd)
                            : string.Empty,
                        JellyfinUserId = prevProf?.JellyfinUserId,
                        JellyfinUsername = !string.IsNullOrWhiteSpace(src.JellyfinUsername) ? src.JellyfinUsername.Trim() : prevProf?.JellyfinUsername,
                        IsPluginCreatedJellyfinUser = prevProf?.IsPluginCreatedJellyfinUser ?? false,
                        PermissionsInitialized = prevProf?.PermissionsInitialized ?? false,
                        LiveTvPermissionInitialized = prevProf?.LiveTvPermissionInitialized ?? false,
                        AutoProvisionedFromJellyfinLogin = src.AutoProvisionedFromJellyfinLogin || (prevProf?.AutoProvisionedFromJellyfinLogin ?? false),
                        HideFromHouseholdPicker = src.HideFromHouseholdPicker || (prevProf?.HideFromHouseholdPicker ?? false),
                        UiPrefsCustomized = src.UiPrefsCustomized || ((request.BackupSchema ?? 1) < 2 && prevProf is { UiPrefsCustomized: true }),
                        VisualPresetOverride = !string.IsNullOrWhiteSpace(src.VisualPresetOverride)
                            ? NormalizeVisualPreset(src.VisualPresetOverride)
                            : (((request.BackupSchema ?? 1) < 2 && !src.UiPrefsCustomized && prevProf is { UiPrefsCustomized: true }) ? (prevProf.VisualPresetOverride ?? string.Empty) : string.Empty),
                        CardDensityOverride = !string.IsNullOrWhiteSpace(src.CardDensityOverride)
                            ? NormalizeCardDensity(src.CardDensityOverride)
                            : (((request.BackupSchema ?? 1) < 2 && !src.UiPrefsCustomized && prevProf is { UiPrefsCustomized: true }) ? (prevProf.CardDensityOverride ?? string.Empty) : string.Empty),
                        UiScaleOverride = !string.IsNullOrWhiteSpace(src.UiScaleOverride)
                            ? NormalizeUiScale(src.UiScaleOverride)
                            : (((request.BackupSchema ?? 1) < 2 && !src.UiPrefsCustomized && prevProf is { UiPrefsCustomized: true }) ? (prevProf.UiScaleOverride ?? string.Empty) : string.Empty),
                        UiLanguageOverride = !string.IsNullOrWhiteSpace(src.UiLanguageOverride)
                            ? NormalizeUiLanguage(src.UiLanguageOverride)
                            : (((request.BackupSchema ?? 1) < 2 && !src.UiPrefsCustomized && prevProf is { UiPrefsCustomized: true }) ? (prevProf.UiLanguageOverride ?? string.Empty) : string.Empty),
                        CustomHomeRowOrder = src.UiPrefsCustomized ? NormalizeHomeRowIds(src.CustomHomeRowOrder) : (((request.BackupSchema ?? 1) < 2 && prevProf is { UiPrefsCustomized: true }) ? NormalizeHomeRowIds(prevProf.CustomHomeRowOrder) : NormalizeHomeRowIds(src.CustomHomeRowOrder)),
                        CustomHomeHiddenRows = src.UiPrefsCustomized ? NormalizeHomeRowIds(src.CustomHomeHiddenRows) : (((request.BackupSchema ?? 1) < 2 && prevProf is { UiPrefsCustomized: true }) ? NormalizeHomeRowIds(prevProf.CustomHomeHiddenRows) : NormalizeHomeRowIds(src.CustomHomeHiddenRows)),
                        CustomNavHiddenBuiltIns = src.UiPrefsCustomized ? NormalizeNavHiddenBuiltIns(src.CustomNavHiddenBuiltIns) : (((request.BackupSchema ?? 1) < 2 && prevProf is { UiPrefsCustomized: true }) ? NormalizeNavHiddenBuiltIns(prevProf.CustomNavHiddenBuiltIns) : NormalizeNavHiddenBuiltIns(src.CustomNavHiddenBuiltIns)),
                        CustomNavLibraryIds = (src.UiPrefsCustomized ? src.CustomNavLibraryIds : (((request.BackupSchema ?? 1) < 2 && prevProf is { UiPrefsCustomized: true }) ? prevProf.CustomNavLibraryIds : src.CustomNavLibraryIds) ?? new List<string>()).Where(x => !string.IsNullOrWhiteSpace(x)).Select(x => x.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).ToList(),
                        CustomNavLibrariesConfigured = src.CustomNavLibrariesConfigured || ((request.BackupSchema ?? 1) < 2 && !src.UiPrefsCustomized && prevProf is { UiPrefsCustomized: true, CustomNavLibrariesConfigured: true }),
                    });
                }

                if (nextProfiles.Count > 0)
                {
                    config.Profiles = nextProfiles;
                    importedProfilesCount = nextProfiles.Count;
                }
            }

            if (request.GuestPassManagerProfileIds != null)
            {
                var eligibleIds = new HashSet<string>(
                    (config.Profiles ?? new List<StreamFlixProfileConfig>())
                        .Where(p => !p.IsKids && !IsProfileLinkedToAdmin(p) && !string.IsNullOrWhiteSpace(p.Id))
                        .Select(p => p.Id),
                    StringComparer.OrdinalIgnoreCase);
                config.GuestPassManagerProfileIds = request.GuestPassManagerProfileIds
                    .Select(id => (id ?? string.Empty).Trim())
                    .Where(id => !string.IsNullOrEmpty(id) && eligibleIds.Contains(id))
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();
            }
            }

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
        return Ok(new
        {
            ok = true,
            importedProfilesCount,
            adminConfig = BuildAdminConfigResponse(config),
        });
    }

    internal static string NormalizeTimeString(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return string.Empty;
        }

        var trimmed = raw.Trim();
        if (TimeSpan.TryParseExact(trimmed, @"hh\:mm", System.Globalization.CultureInfo.InvariantCulture, out var ts)
            && ts.TotalHours >= 0 && ts.TotalHours < 24)
        {
            return $"{ts.Hours:D2}:{ts.Minutes:D2}";
        }

        return string.Empty;
    }

    [HttpGet("Admin/HealthCheck")]
    [HttpGet("AdminConfig/HealthCheck")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> RunAdminHealthCheck()
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller))
        {
            return StatusCode(403, new
            {
                code = "admin_required",
                errorCode = StreamFlixErrorCodes.AdminRequired,
                message = "Only an active Jellyfin administrator profile can run the StreamFlix Health Check.",
            });
        }

        var checks = new List<object>();
        var overallStatus = "ok";
        void AddCheck(string status, string diagCode, string label, string detail)
        {
            checks.Add(new
            {
                status,
                code = diagCode,
                label,
                detail,
            });
            if (status == "error")
            {
                overallStatus = "error";
            }
            else if (status == "warn" && overallStatus == "ok")
            {
                overallStatus = "warn";
            }
        }

        // 1. Embedded Web Assets & index.html Injection Check (SF-HC-01)
        var scriptAsset = Plugin.GetEmbeddedScriptBundle();
        var styleAsset = Plugin.GetEmbeddedStylesheetBundle();
        var diskIndexPath = Plugin.Instance?.IndexHtmlPath ?? string.Empty;
        var diskHasTag = false;
        if (!string.IsNullOrEmpty(diskIndexPath) && System.IO.File.Exists(diskIndexPath))
        {
            try
            {
                var idxText = await System.IO.File.ReadAllTextAsync(diskIndexPath).ConfigureAwait(false);
                diskHasTag = idxText.Contains(Plugin.StartComment, StringComparison.Ordinal);
            }
            catch
            {
            }
        }

        if (scriptAsset.Bytes.Length > 10_000 && styleAsset.Bytes.Length > 5_000)
        {
            var jsBrKb = scriptAsset.BrotliBytes.Length > 0 ? $"{scriptAsset.BrotliBytes.Length / 1024} KB br" : "uncompressed";
            var cssBrKb = styleAsset.BrotliBytes.Length > 0 ? $"{styleAsset.BrotliBytes.Length / 1024} KB br" : "uncompressed";
            var modeDesc = diskHasTag
                ? "Disk index.html + Zero-Flash IStartupFilter active"
                : "Zero-Flash IStartupFilter + Admin BootGuard active";
            AddCheck("ok", "SF-HC-01", "Web UI Bundle & Pre-Compression", $"JS ({scriptAsset.Bytes.Length / 1024} KB → {jsBrKb}) & CSS ({styleAsset.Bytes.Length / 1024} KB → {cssBrKb}) ready · {modeDesc} · v={Plugin.AssetCacheVersion}.");
        }
        else
        {
            AddCheck("error", "SF-HC-01", "Web UI Bundle & Injection", "Embedded ClientScript or ClientStyles resource is unexpectedly small or missing.");
        }

        // 2. XML Configuration & Shadow Backup Persistence Check (SF-HC-02)
        var xmlExists = Plugin.Instance != null && System.IO.File.Exists(Plugin.Instance.ConfigurationFilePath);
        var shadowJsonExists = Plugin.Instance != null && System.IO.File.Exists(Plugin.Instance.PersistentBackupJsonPath);
        var hasSigningKey = !string.IsNullOrWhiteSpace(config.SessionSigningKey) && config.SessionSigningKey.Length >= 32;
        if (xmlExists && hasSigningKey)
        {
            AddCheck("ok", "SF-HC-02", "Config & Signing Persistence", $"XML config saved · Shadow JSON backup {(shadowJsonExists ? "present" : "will write on next save")} · HMAC session key healthy.");
        }
        else
        {
            AddCheck("warn", "SF-HC-02", "Config & Signing Persistence", $"XML file {(xmlExists ? "present" : "not written yet")} · Save settings once to initialize persistent backups.");
        }

        // 3. Household Gate & Owner Protection Check (SF-HC-03)
        var googleReady = config.EnableGoogleSignIn && !string.IsNullOrWhiteSpace(config.GoogleClientId);
        var oidcReady = StreamFlixOidcService.IsConfigured(config);
        var stdReady = config.AllowStandardJellyfinLogin;
        var lanBypass = config.BypassLoginGateOnLan;
        if (!googleReady && !oidcReady && !stdReady && !lanBypass)
        {
            AddCheck("warn", StreamFlixErrorCodes.GateUnconfiguredOrOwnerUnprotected, "Household Sign-In Gate", "No primary sign-in method is configured yet (only Administrator fallback is active). Enable Google, OIDC, or Standard Jellyfin login.");
        }
        else
        {
            var unprotectedAdminProfiles = (config.Profiles ?? new List<StreamFlixProfileConfig>())
                .Where(p => IsProfileLinkedToAdmin(p) && !StreamFlixSessionService.IsConfiguredPin(p.PinCode) && string.IsNullOrWhiteSpace(p.GoogleAccountEmail))
                .Select(p => p.Name)
                .ToList();
            if (unprotectedAdminProfiles.Count > 0)
            {
                AddCheck("warn", StreamFlixErrorCodes.GateUnconfiguredOrOwnerUnprotected, "Admin Profile Lock", $"Admin-linked profile(s) ({string.Join(", ", unprotectedAdminProfiles)}) have no PIN or Account Lock set.");
            }
            else
            {
                AddCheck("ok", "SF-HC-03", "Household Sign-In & Admin Security", "Sign-in gate is active and administrator profiles are protected.");
            }
        }

        // 4. Profile <-> Jellyfin User Integrity Check (SF-HC-04)
        var profilesList = config.Profiles ?? new List<StreamFlixProfileConfig>();
        var brokenProfiles = new List<string>();
        var disabledProfiles = new List<string>();
        foreach (var p in profilesList)
        {
            if (string.IsNullOrWhiteSpace(p.JellyfinUserId) || !Guid.TryParse(p.JellyfinUserId, out var pGuid))
            {
                brokenProfiles.Add($"{p.Name} ({StreamFlixErrorCodes.ProfileUnlinked})");
                continue;
            }

            var u = _userManager.GetUserById(pGuid);
            if (u == null)
            {
                brokenProfiles.Add($"{p.Name} ({StreamFlixErrorCodes.ProfileUnlinked}: missing Jellyfin user)");
            }
            else if (StreamFlixStartupTask.IsUserDisabledCompat(u))
            {
                disabledProfiles.Add($"{p.Name} ({StreamFlixErrorCodes.ProfileJellyfinUserDisabled})");
            }
        }

        if (brokenProfiles.Count > 0 || disabledProfiles.Count > 0)
        {
            var issues = brokenProfiles.Concat(disabledProfiles);
            AddCheck("warn", StreamFlixErrorCodes.ProfileUnlinked, "Profile ↔ Jellyfin User Links", $"Attention needed on: {string.Join("; ", issues)}.");
        }
        else
        {
            AddCheck("ok", "SF-HC-04", "Profile ↔ Jellyfin User Links", $"All {profilesList.Count} profile(s) are linked to active Jellyfin server users.");
        }

        // 5. Media Libraries & Compile-Time Adapter Check (SF-HC-05)
        var libs = JellyfinCompat.GetServerMediaLibraries(_libraryManager);
        var showcase = GetShowcaseItemsCached(_libraryManager);
        if (libs.Count > 0)
        {
            AddCheck("ok", "SF-HC-05", "Media Libraries & Hub Adapter", $"{libs.Count} media library folder(s) accessible · {showcase.Count} showcase title(s) cached.");
        }
        else
        {
            AddCheck("warn", "SF-HC-05", "Media Libraries & Hub Adapter", "0 media libraries found in Jellyfin yet. Add Movies or Shows in Dashboard → Libraries.");
        }

        // 6. Reverse Proxy, Subpath & HTTPS Scheme Check (SF-HC-06)
        var fwdProto = Request.Headers["X-Forwarded-Proto"].FirstOrDefault();
        var fwdPrefix = Request.Headers["X-Forwarded-Prefix"].FirstOrDefault();
        var subpathDetected = StreamFlixStartupFilter.ResolveSubpathPrefix(Request.PathBase.Value, Request.Path.Value, fwdPrefix);
        var subpathLabel = string.IsNullOrEmpty(subpathDetected) ? "/ (root)" : subpathDetected;
        var effectiveHttps = Request.IsHttps || string.Equals(fwdProto, "https", StringComparison.OrdinalIgnoreCase);
        if ((googleReady || oidcReady) && !effectiveHttps && !StreamFlixSessionService.IsLocalLanRequest(HttpContext, config.TreatTailscaleAsLocalLan))
        {
            AddCheck("warn", StreamFlixErrorCodes.OidcProxyHeaderMismatch, "Reverse Proxy & HTTPS Headers", $"Request arrived over plain HTTP without X-Forwarded-Proto: https (Host: {Request.Host}, BasePath: {subpathLabel}). Configure ForwardedHeaders on your reverse proxy for OAuth/OIDC.");
        }
        else
        {
            AddCheck("ok", "SF-HC-06", "Origin, Subpath & Proxy Headers", $"Host: {Request.Host} · BasePath: {subpathLabel} · Scheme: {(effectiveHttps ? "HTTPS" : "HTTP (Local/LAN)")}.");
        }

        // 7. Custom OIDC Live Check if enabled (SF-HC-07)
        if (config.EnableCustomOidc)
        {
            if (!oidcReady)
            {
                AddCheck("error", StreamFlixErrorCodes.OidcNotConfigured, "Custom OIDC SSO", "Custom OIDC is enabled, but Issuer URL or Client ID is empty.");
            }
            else
            {
                try
                {
                    using var oidcCts = CancellationTokenSource.CreateLinkedTokenSource(HttpContext.RequestAborted);
                    oidcCts.CancelAfter(TimeSpan.FromSeconds(5));
                    var cbUri = $"{(effectiveHttps ? "https" : Request.Scheme)}://{Request.Host}{subpathDetected}/StreamFlix/Oidc/Callback";
                    var (oSt, oSum, _) = await StreamFlixOidcService.TestDiscoveryAsync(
                        config.OidcIssuerUrl,
                        config.OidcClientId,
                        cbUri,
                        config.OidcRequireAllowlist,
                        config.ApprovedOidcUsers?.Count ?? 0,
                        oidcCts.Token).ConfigureAwait(false);
                    AddCheck(oSt, oSt == "ok" ? "SF-HC-07" : StreamFlixErrorCodes.OidcDiscoveryFailed, $"OIDC ({StreamFlixOidcService.GetDisplayProviderName(config)})", oSum);
                }
                catch (Exception ex)
                {
                    AddCheck("error", StreamFlixErrorCodes.OidcDiscoveryFailed, "Custom OIDC SSO", ex.Message);
                }
            }
        }

        // 8. Seerr Live Check if enabled (SF-HC-08)
        if (config.EnableSeerr)
        {
            if (!StreamFlixSeerrService.IsConfigured(config))
            {
                AddCheck("error", StreamFlixErrorCodes.SeerrForbidden, "Seerr Integration", "Seerr is enabled, but URL or API Key is missing.");
            }
            else
            {
                try
                {
                    using var seerrCts = CancellationTokenSource.CreateLinkedTokenSource(HttpContext.RequestAborted);
                    seerrCts.CancelAfter(TimeSpan.FromSeconds(5));
                    var (sSt, sSum, _) = await StreamFlixSeerrService.TestConnectionAsync(config.SeerrUrl, config.SeerrApiKey, seerrCts.Token).ConfigureAwait(false);
                    AddCheck(sSt, sSt == "ok" ? "SF-HC-08" : StreamFlixErrorCodes.SeerrUnreachable, "Seerr Integration", sSum);
                }
                catch (Exception ex)
                {
                    AddCheck("error", StreamFlixErrorCodes.SeerrUnreachable, "Seerr Integration", ex.Message);
                }
            }
        }

        // 9. Skip Intro & MediaSegments Capability Check (SF-HC-09)
        var loadedAsms = AppDomain.CurrentDomain.GetAssemblies();
        var hasIntroSkipper = loadedAsms.Any(a => (a.GetName().Name ?? string.Empty).Contains("IntroSkipper", StringComparison.OrdinalIgnoreCase));
        var hasNativeMediaSegments =
#if JF1011 || JF12
            true;
#else
            loadedAsms.Any(a => a.GetType("Jellyfin.Api.Controllers.MediaSegmentsController", throwOnError: false) != null);
#endif
        if (config.EnableSkipIntro)
        {
            var segProviders = new List<string>();
            if (hasNativeMediaSegments)
            {
                segProviders.Add("Jellyfin MediaSegments");
            }

            if (hasIntroSkipper)
            {
                segProviders.Add("Intro Skipper plugin");
            }

            segProviders.Add("Chapter markers");
            AddCheck("ok", "SF-HC-09", "Skip Intro & Exact-Credits Engine", $"Active ({string.Join(" + ", segProviders)}).");
        }
        else
        {
            AddCheck("ok", "SF-HC-09", "Skip Intro & Exact-Credits Engine", "Disabled in Appearance & Home settings.");
        }

        // 10. Cooperative Web Rewriters Check (SF-HC-10)
        var coPlugins = new List<string>();
        if (loadedAsms.Any(a => (a.GetName().Name ?? string.Empty).Contains("FileTransformation", StringComparison.OrdinalIgnoreCase)))
        {
            coPlugins.Add("File Transformation");
        }

        if (loadedAsms.Any(a => (a.GetName().Name ?? string.Empty).Contains("WebGPU", StringComparison.OrdinalIgnoreCase)))
        {
            coPlugins.Add("WebGPU Player");
        }

        AddCheck(
            "ok",
            "SF-HC-10",
            "Cooperative Web Middleware",
            coPlugins.Count > 0
                ? $"Cooperating cleanly alongside: {string.Join(", ", coPlugins)}."
                : "No conflicting HTML/CSS rewriter plugins detected.");

        // 11. Linked Non-Admin Profile Empty-Password Security Check (SF-HC-11)
        var emptyPasswordUsers = StreamFlixStartupTask.FindEmptyPasswordLinkedUsers(config, _userManager);
        if (emptyPasswordUsers.Count > 0)
        {
            var affectedLabels = emptyPasswordUsers
                .Select(StreamFlixStartupTask.FormatEmptyPasswordProfileLabel)
                .ToList();
            AddCheck(
                "warn",
                "SF-HC-11",
                "Linked Profile Password Security",
                $"{emptyPasswordUsers.Count} linked non-admin Jellyfin user(s) have an empty password: {string.Join(", ", affectedLabels)}. Anyone reaching Jellyfin's native login can sign in without a password. Click \"Randomize Empty Passwords\" to assign random 256-bit passwords.");
        }
        else
        {
            AddCheck(
                "ok",
                "SF-HC-11",
                "Linked Profile Password Security",
                "All linked non-admin Jellyfin users have passwords set.");
        }

        var repairableProfileCount = brokenProfiles.Count;

        var abiLabel =
#if JF12
            "Jellyfin 12.x (.NET 10)";
#elif JF1011
            "Jellyfin 10.11 (.NET 9)";
#else
            "Jellyfin 10.9/10.10 (.NET 8)";
#endif

        var summaryText = overallStatus == "ok"
            ? $"All {checks.Count} release health checks passed on {abiLabel} (v{Plugin.VersionString})."
            : (overallStatus == "warn"
                ? $"Health check completed with warnings on {abiLabel} (v{Plugin.VersionString}). Review highlighted items below."
                : $"Health check detected configuration errors on {abiLabel} (v{Plugin.VersionString}).");

        return Ok(new
        {
            status = overallStatus,
            version = Plugin.VersionString,
            serverAbi = abiLabel,
            checkedAtUtc = DateTime.UtcNow.ToString("O"),
            repairableProfileCount,
            emptyPasswordProfileCount = emptyPasswordUsers.Count,
            emptyPasswordProfiles = ProjectEmptyPasswordProfiles(emptyPasswordUsers),
            summary = summaryText,
            checks,
        });
    }

    [HttpPost("Admin/RandomizeEmptyPasswords")]
    [HttpPost("AdminConfig/RandomizeEmptyPasswords")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> RandomizeEmptyProfilePasswords()
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller))
        {
            return StatusCode(403, new
            {
                code = "admin_required",
                errorCode = StreamFlixErrorCodes.AdminRequired,
                message = "Only an active Jellyfin administrator can randomize empty profile passwords.",
            });
        }

        var adminKey = caller.JellyfinUser?.Id.ToString("N") ?? "admin";
        var rateKey = "admin_rand_pwd|" + StreamFlixSessionService.GetRateLimitClientKey(HttpContext) + "|" + adminKey;
        if (!StreamFlixSessionService.TryConsumeRateWindow(rateKey, 10, TimeSpan.FromMinutes(5), out var retryAfter))
        {
            var secs = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds));
            Response.Headers["Retry-After"] = secs.ToString(System.Globalization.CultureInfo.InvariantCulture);
            return StatusCode(429, new
            {
                code = "rate_limited",
                errorCode = StreamFlixErrorCodes.RateLimitedGeneric,
                retryAfterSeconds = secs,
                message = $"Too many password randomization requests. Please wait {secs} seconds.",
            });
        }

        List<StreamFlixStartupTask.EmptyPasswordProfileInfo> randomized;
        List<StreamFlixStartupTask.EmptyPasswordProfileInfo> failed;
        List<StreamFlixStartupTask.EmptyPasswordProfileInfo> remainingEmpty;

        await SyncLock.WaitAsync(HttpContext.RequestAborted).ConfigureAwait(false);
        try
        {
            (randomized, failed) = await StreamFlixStartupTask
                .RandomizeEmptyLinkedUserPasswordsAsync(config, _userManager, _logger)
                .ConfigureAwait(false);
            remainingEmpty = StreamFlixStartupTask.FindEmptyPasswordLinkedUsers(config, _userManager);
        }
        finally
        {
            SyncLock.Release();
        }

        if (randomized.Count > 0)
        {
            var sanitizedNames = randomized.Select(x => StreamFlixSessionService.SanitizeForLog(x.Username));
            _logger.LogInformation(
                "StreamFlix: administrator randomized empty passwords for {Count} linked non-admin Jellyfin user(s): {Users}.",
                randomized.Count,
                string.Join(", ", sanitizedNames));
        }

        var randomizedLabels = randomized.Select(StreamFlixStartupTask.FormatEmptyPasswordProfileLabel).ToList();
        var msg = randomized.Count > 0
            ? (failed.Count > 0
                ? $"Assigned random 256-bit passwords to {randomized.Count} linked user(s); {failed.Count} could not be updated."
                : $"Assigned random 256-bit passwords to {randomized.Count} linked Jellyfin user(s): {string.Join(", ", randomizedLabels)}.")
            : (failed.Count > 0
                ? $"Could not randomize passwords for {failed.Count} linked user(s)."
                : "All linked non-admin Jellyfin users already have passwords set.");

        return Ok(new
        {
            ok = failed.Count == 0,
            randomizedCount = randomized.Count,
            failedCount = failed.Count,
            remainingEmptyPasswordCount = remainingEmpty.Count,
            randomizedProfiles = ProjectEmptyPasswordProfiles(randomized),
            failedProfiles = ProjectEmptyPasswordProfiles(failed),
            emptyPasswordProfiles = ProjectEmptyPasswordProfiles(remainingEmpty),
            message = msg,
        });
    }

    [HttpPost("AdminConfig/RepairProfiles")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> RepairHouseholdProfileLinks()
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        if (!IsEffectiveActiveAdmin(caller))
        {
            return StatusCode(403, new
            {
                code = "admin_required",
                errorCode = StreamFlixErrorCodes.AdminRequired,
                message = "Only an active Jellyfin administrator can repair household profile links.",
            });
        }

        var repairedNames = new List<string>();
        await SyncProfilesAsync(config, force: true).ConfigureAwait(false);

        await SyncLock.WaitAsync().ConfigureAwait(false);
        try
        {
            var primaryAdmin = StreamFlixStartupTask.GetPrimaryAdminUserCompat(_userManager);
            foreach (var p in config.Profiles ?? new List<StreamFlixProfileConfig>())
            {
                if (p == null || string.IsNullOrWhiteSpace(p.Name))
                {
                    continue;
                }

                var existingUser = (!string.IsNullOrWhiteSpace(p.JellyfinUserId) && Guid.TryParse(p.JellyfinUserId, out var parsedUid))
                    ? _userManager.GetUserById(parsedUid)
                    : null;

                if (existingUser != null)
                {
                    continue;
                }

                if (StreamFlixStartupTask.IsOwnerProfile(p) && primaryAdmin != null)
                {
                    p.JellyfinUserId = primaryAdmin.Id.ToString("N");
                    p.JellyfinUsername = primaryAdmin.Username;
                    repairedNames.Add(p.Name);
                    continue;
                }

                var wantedUsername = !string.IsNullOrWhiteSpace(p.JellyfinUsername) ? p.JellyfinUsername.Trim() : p.Name.Trim();
                var matched = StreamFlixStartupTask.FindSafeUserByName(_userManager, config, p, wantedUsername, p.Name);
                if (matched == null && config.AutoProvisionJellyfinUsers)
                {
                    matched = await StreamFlixStartupTask.CreatePluginManagedUserAsync(
                        _userManager,
                        StreamFlixStartupTask.GetAvailableUsername(_userManager, wantedUsername),
                        _logger).ConfigureAwait(false);
                    if (matched != null)
                    {
                        p.IsPluginCreatedJellyfinUser = true;
                        StreamFlixStartupTask.InitializeNewPluginUserPermissions(matched, primaryAdmin, p.AllowedLibraryIds);
                        p.PermissionsInitialized = true;
                        await _userManager.UpdateUserAsync(matched).ConfigureAwait(false);
                    }
                }

                if (matched != null)
                {
                    p.JellyfinUserId = matched.Id.ToString("N");
                    p.JellyfinUsername = matched.Username;
                    repairedNames.Add(p.Name);
                }
            }

            if (repairedNames.Count > 0)
            {
                Plugin.Instance?.SaveConfiguration();
            }
        }
        finally
        {
            SyncLock.Release();
        }

        return Ok(new
        {
            ok = true,
            repairedCount = repairedNames.Count,
            repairedProfiles = repairedNames,
            totalProfiles = config.Profiles?.Count ?? 0,
            message = repairedNames.Count > 0
                ? $"Repaired {repairedNames.Count} profile link(s): {string.Join(", ", repairedNames)}."
                : "All profiles are already linked to valid Jellyfin users.",
        });
    }
}
