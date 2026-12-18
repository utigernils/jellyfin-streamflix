using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Xml;
using System.Xml.Linq;
using Jellyfin.Plugin.StreamFlix.Configuration;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.StreamFlix;

/// <summary>
/// StreamFlix Plugin for Jellyfin — transforms Jellyfin Web into a Netflix UI with flexible authentication
/// (Google OAuth 2.0, Standard Jellyfin Login, Admin Fallback, LAN Bypass) and real Jellyfin Server User profiles.
/// </summary>
public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    public const string StartComment = "<!-- BEGIN StreamFlix Plugin -->";
    public const string EndComment = "<!-- END StreamFlix Plugin -->";
    public const string HeadStartComment = "<!-- BEGIN StreamFlix Boot Cloak -->";
    public const string HeadEndComment = "<!-- END StreamFlix Boot Cloak -->";

    public sealed record EmbeddedAssetBundle(
        string Text,
        byte[] Bytes,
        byte[] BrotliBytes,
        byte[] GzipBytes,
        string ETag);

    private static readonly object DiskIndexLock = new();
    private static readonly object ConfigPersistLock = new();
    private static readonly JsonSerializerOptions BackupJsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true,
    };

    private static long _lastInjectTicks;

    private readonly IApplicationPaths _appPaths;
    private readonly ILogger<Plugin> _logger;

    public Plugin(
        IApplicationPaths applicationPaths,
        IXmlSerializer xmlSerializer,
        ILogger<Plugin> logger)
        : base(applicationPaths, xmlSerializer)
    {
        Instance = this;
        _appPaths = applicationPaths;
        _logger = logger;

        CleanupOrphanedTempFilesSafe();

        // Snapshot any pre-existing XML before BasePlugin lazy-loads Configuration (BasePlugin overwrites XML on parse error)
        SnapshotExistingXmlBeforeLoad();
        EnsureConfigurationRecoveredOnStartup();
        RunV7MigrationIfNeeded();

        // Immediately inject into index.html on disk if writable at plugin startup
        InjectScriptIntoDiskIndexIfWritable();
    }

    /// <summary>
    /// Gets the plugin version as a short string (e.g. <c>0.5.6</c>) for UI display.
    /// </summary>
    public static string VersionString
    {
        get
        {
            var v = typeof(Plugin).Assembly.GetName().Version;
            if (v == null)
            {
                return "0.0.0";
            }

            return v.Revision > 0
                ? $"{v.Major}.{v.Minor}.{v.Build}.{v.Revision}"
                : $"{v.Major}.{v.Minor}.{v.Build}";
        }
    }

    /// <summary>
    /// Gets the cache-busting version token appended to injected JS/CSS URLs (<c>?v=...</c>) so browsers
    /// automatically load updated Web UI assets immediately after any plugin update without a hard refresh.
    /// </summary>
    public static string AssetCacheVersion => AssetVersionCache.Value;

    public static Plugin? Instance { get; private set; }

    public override string Name => "StreamFlix";

    public override Guid Id => Guid.Parse("7cc1a505-91f6-4661-b4f9-7eee8be33b19");

    public override string ConfigurationFileName => "Jellyfin.Plugin.StreamFlix.xml";

    public override string Description =>
        "Zero-flash cinema UI for Jellyfin (10.9–12.x) with Household SSO (OIDC, Google, Phone QR), real Jellyfin user profiles, synced Watch Together, QR Guest Passes, keyless Seerr requests, and a Custom Client REST API.";

    public string IndexHtmlPath => Path.Combine(_appPaths.WebPath, "index.html");

    internal string PersistentBackupJsonPath => Path.Combine(_appPaths.DataPath, "StreamFlix", "config-backup.json");

    internal string BrandingCssBackupPath => Path.Combine(_appPaths.DataPath, "StreamFlix", "branding-customcss-backup.css");

    internal string AvatarsDirectoryPath => Path.Combine(_appPaths.DataPath, "StreamFlix", "Avatars");

    private static readonly Regex SafeProfileIdFileRegex = new(@"^[a-zA-Z0-9_\-]{1,64}$", RegexOptions.Compiled, TimeSpan.FromMilliseconds(100));
    private static readonly Regex SafeSubpathPrefixRegex = new(@"^/[A-Za-z0-9._/\-]+$", RegexOptions.Compiled, TimeSpan.FromMilliseconds(100));
    private static readonly Regex DelimitedBrandingCssRegex = new(
        @"(?:/\*\s*STREAMFLIX-BEGIN\s*\*/[\s\S]*?/\*\s*STREAMFLIX-END\s*\*/|/\*\s*STREAMFLIX_CUSTOM_CSS_START\s*\*/[\s\S]*?/\*\s*STREAMFLIX_CUSTOM_CSS_END\s*\*/|/\*\s*BEGIN\s+StreamFlix\b[^*]*\*/[\s\S]*?/\*\s*END\s+StreamFlix\b[^*]*\*/)\s*",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled,
        TimeSpan.FromMilliseconds(250));
    private static readonly XmlReaderSettings SafeXmlReaderSettings = new()
    {
        DtdProcessing = DtdProcessing.Prohibit,
        XmlResolver = null,
    };
    private static readonly Regex LegacyIndexBodyCleanupRegex = new(
        $"{Regex.Escape(StartComment)}[\\s\\S]*?{Regex.Escape(EndComment)}\\s*",
        RegexOptions.Multiline | RegexOptions.Compiled,
        TimeSpan.FromMilliseconds(250));
    private static readonly Regex LegacyIndexHeadCleanupRegex = new(
        $"{Regex.Escape(HeadStartComment)}[\\s\\S]*?{Regex.Escape(HeadEndComment)}\\s*",
        RegexOptions.Multiline | RegexOptions.Compiled,
        TimeSpan.FromMilliseconds(250));

    public static bool IsSafeProfileId(string? rawId)
    {
        return !string.IsNullOrWhiteSpace(rawId) && SafeProfileIdFileRegex.IsMatch(rawId.Trim());
    }

    public static bool TryValidateAvatarImageBytes(byte[]? data, out string contentType, out string extension)
    {
        contentType = string.Empty;
        extension = string.Empty;
        if (data == null || data.Length < 16 || data.Length > 262144)
        {
            return false;
        }

        // PNG magic: 89 50 4E 47 0D 0A 1A 0A
        if (data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47
            && data[4] == 0x0D && data[5] == 0x0A && data[6] == 0x1A && data[7] == 0x0A)
        {
            contentType = "image/png";
            extension = "png";
            return true;
        }

        // JPEG magic: FF D8 FF
        if (data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF)
        {
            contentType = "image/jpeg";
            extension = "jpg";
            return true;
        }

        // WebP magic: RIFF....WEBP
        if (data[0] == 0x52 && data[1] == 0x49 && data[2] == 0x46 && data[3] == 0x46
            && data[8] == 0x57 && data[9] == 0x45 && data[10] == 0x42 && data[11] == 0x50)
        {
            contentType = "image/webp";
            extension = "webp";
            return true;
        }

        return false;
    }

    public string? SaveProfileAvatarBytes(string? profileId, byte[] imageBytes)
    {
        var cleanId = (profileId ?? string.Empty).Trim();
        if (!SafeProfileIdFileRegex.IsMatch(cleanId) || !TryValidateAvatarImageBytes(imageBytes, out _, out var ext))
        {
            return null;
        }

        Directory.CreateDirectory(AvatarsDirectoryPath);
        DeleteProfileAvatarBytes(cleanId);
        var dest = Path.Combine(AvatarsDirectoryPath, $"{cleanId}.{ext}");
        File.WriteAllBytes(dest, imageBytes);
        var hash = SHA256.HashData(imageBytes);
        return Convert.ToHexString(hash.AsSpan(0, 6)).ToLowerInvariant();
    }

    public bool TryReadProfileAvatarBytes(string? profileId, out byte[] bytes, out string contentType, out string etag)
    {
        bytes = Array.Empty<byte>();
        contentType = string.Empty;
        etag = string.Empty;
        var cleanId = (profileId ?? string.Empty).Trim();
        if (!SafeProfileIdFileRegex.IsMatch(cleanId) || !Directory.Exists(AvatarsDirectoryPath))
        {
            return false;
        }

        foreach (var ext in new[] { "webp", "jpg", "png" })
        {
            var cand = Path.Combine(AvatarsDirectoryPath, $"{cleanId}.{ext}");
            if (!File.Exists(cand))
            {
                continue;
            }

            var raw = File.ReadAllBytes(cand);
            if (!TryValidateAvatarImageBytes(raw, out contentType, out _))
            {
                continue;
            }

            bytes = raw;
            var hash = SHA256.HashData(raw);
            etag = $"\"sf-av-{Convert.ToHexString(hash.AsSpan(0, 6)).ToLowerInvariant()}\"";
            return true;
        }

        return false;
    }

    public void DeleteProfileAvatarBytes(string? profileId)
    {
        var cleanId = (profileId ?? string.Empty).Trim();
        if (!SafeProfileIdFileRegex.IsMatch(cleanId) || !Directory.Exists(AvatarsDirectoryPath))
        {
            return;
        }

        foreach (var ext in new[] { "webp", "jpg", "png" })
        {
            var cand = Path.Combine(AvatarsDirectoryPath, $"{cleanId}.{ext}");
            try
            {
                if (File.Exists(cand))
                {
                    File.Delete(cand);
                }
            }
            catch
            {
            }
        }
    }

    internal string XmlBackupFilePath => ConfigurationFilePath + ".bak";

    public static string NormalizeSubpathPrefix(string? rawPrefix)
    {
        if (string.IsNullOrWhiteSpace(rawPrefix))
        {
            return string.Empty;
        }

        var trimmed = rawPrefix.Trim().Replace('\\', '/').TrimEnd('/');
        if (string.IsNullOrEmpty(trimmed) || trimmed == "/")
        {
            return string.Empty;
        }

        if (!trimmed.StartsWith("/", StringComparison.Ordinal))
        {
            trimmed = "/" + trimmed;
        }

        if (trimmed.Contains("..", StringComparison.Ordinal)
            || trimmed.Contains("//", StringComparison.Ordinal)
            || !SafeSubpathPrefixRegex.IsMatch(trimmed))
        {
            return string.Empty;
        }

        return trimmed;
    }

    public static string BuildHeadBootCloakBlock()
    {
        return $"{HeadStartComment}\n"
            + "<style id=\"sf-boot-cloak\">"
            + "html:not([data-sf-ready=\"1\"]):not([data-sf-admin-recovery=\"1\"]){background:#0a0a0d!important;}"
            + "html:not([data-sf-ready=\"1\"]):not([data-sf-admin-recovery=\"1\"]) body{background:#0a0a0d!important;}"
            + "html:not([data-sf-ready=\"1\"]):not([data-sf-admin-recovery=\"1\"]) body > :not(#sf-boot-curtain):not(#streamflix-overlay-root){opacity:0!important;pointer-events:none!important;}"
            + "#sf-boot-curtain{position:fixed;top:0;right:0;bottom:0;left:0;inset:0;z-index:2147483640;background:radial-gradient(circle at 50% 38%,rgba(229,9,20,.12),#0a0a0d 64%);display:flex;align-items:center;justify-content:center;color:#f5f5f7;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;transition:opacity .22s ease;}"
            + "#sf-boot-curtain.sf-curtain-done{opacity:0;pointer-events:none;}"
            + "#sf-boot-curtain .sf-boot-pulse{width:38px;height:38px;border-radius:50%;border:3px solid rgba(255,255,255,.14);border-top-color:#E50914;animation:sfBootSpin .75s linear infinite;}"
            + "@keyframes sfBootSpin{to{transform:rotate(360deg);}}"
            + "</style>\n"
            + $"{HeadEndComment}";
    }

    public static string BuildInjectionBlock(string? basePathPrefix = null)
    {
        var v = Uri.EscapeDataString(AssetCacheVersion);
        var prefix = NormalizeSubpathPrefix(basePathPrefix);
        var attrBase = WebUtilityHtmlEncodeAttr(prefix);
        return $"{StartComment}\n"
            + $"<div id=\"sf-boot-curtain\" data-sf-base=\"{attrBase}\"><div class=\"sf-boot-pulse\" aria-hidden=\"true\"></div></div>\n"
            + $"<link rel=\"stylesheet\" href=\"{prefix}/StreamFlix/ClientStyles?v={v}\" />\n"
            + $"<script src=\"{prefix}/StreamFlix/BootGuard?v={v}\"></script>\n"
            + $"<script src=\"{prefix}/StreamFlix/ClientScript?v={v}\" defer></script>\n"
            + $"{EndComment}";
    }

    private static string WebUtilityHtmlEncodeAttr(string value)
    {
        return (value ?? string.Empty)
            .Replace("&", "&amp;", StringComparison.Ordinal)
            .Replace("\"", "&quot;", StringComparison.Ordinal)
            .Replace("<", "&lt;", StringComparison.Ordinal)
            .Replace(">", "&gt;", StringComparison.Ordinal);
    }

    /// <inheritdoc />
    public override void SaveConfiguration(PluginConfiguration config)
    {
        ArgumentNullException.ThrowIfNull(config);

        lock (ConfigPersistLock)
        {
            try
            {
                var configPath = ConfigurationFilePath;
                var configDir = Path.GetDirectoryName(configPath);
                if (!string.IsNullOrEmpty(configDir))
                {
                    Directory.CreateDirectory(configDir);
                }

                // Write to a temporary sibling file first, then atomically replace the live XML file so a server
                // restart during a plugin update can never leave a truncated XML file that Jellyfin wipes on boot.
                var tmpXmlPath = configPath + ".tmp";
                XmlSerializer.SerializeToFile(config, tmpXmlPath);
                File.Move(tmpXmlPath, configPath, overwrite: true);
            }
            catch
            {
                base.SaveConfiguration(config);
            }

            if (HasMeaningfulUserConfig(config))
            {
                WriteShadowBackupsSafe(config);
            }
        }
    }

    /// <inheritdoc />
    public override void UpdateConfiguration(BasePluginConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(configuration);

        lock (ConfigPersistLock)
        {
            if (configuration is PluginConfiguration incoming)
            {
                var existing = Configuration;
                if (existing != null)
                {
                    // Guard against partial/stale configuration posts wiping profiles, guest passes, secrets, or session keys
                    if ((incoming.Profiles == null || incoming.Profiles.Count == 0)
                        && existing.Profiles != null
                        && existing.Profiles.Count > 0)
                    {
                        incoming.Profiles = existing.Profiles;
                        incoming.ProfilesSeeded = existing.ProfilesSeeded;
                    }

                    if ((incoming.DeletedProfileIds == null || incoming.DeletedProfileIds.Count == 0)
                        && existing.DeletedProfileIds != null
                        && existing.DeletedProfileIds.Count > 0)
                    {
                        incoming.DeletedProfileIds = existing.DeletedProfileIds;
                    }

                    if ((incoming.GuestPasses == null || incoming.GuestPasses.Count == 0)
                        && existing.GuestPasses != null
                        && existing.GuestPasses.Count > 0)
                    {
                        incoming.GuestPasses = existing.GuestPasses;
                    }

                    if ((incoming.GuestPassManagerProfileIds == null || incoming.GuestPassManagerProfileIds.Count == 0)
                        && existing.GuestPassManagerProfileIds != null
                        && existing.GuestPassManagerProfileIds.Count > 0)
                    {
                        incoming.GuestPassManagerProfileIds = existing.GuestPassManagerProfileIds;
                    }

                    if (string.IsNullOrWhiteSpace(incoming.SessionSigningKey) && !string.IsNullOrWhiteSpace(existing.SessionSigningKey))
                    {
                        incoming.SessionSigningKey = existing.SessionSigningKey;
                    }

                    if (string.Equals(incoming.GoogleClientSecret, "__KEEP__", StringComparison.Ordinal))
                    {
                        incoming.GoogleClientSecret = existing.GoogleClientSecret;
                    }

                    if (string.Equals(incoming.OidcClientSecret, "__KEEP__", StringComparison.Ordinal))
                    {
                        incoming.OidcClientSecret = existing.OidcClientSecret;
                    }

                    if (string.Equals(incoming.SeerrApiKey, "__KEEP__", StringComparison.Ordinal))
                    {
                        incoming.SeerrApiKey = existing.SeerrApiKey;
                    }

                    if (incoming.SessionVersion <= 1 && existing.SessionVersion > 1)
                    {
                        incoming.SessionVersion = existing.SessionVersion;
                    }

                    if (!incoming.MigratedV7 && existing.MigratedV7)
                    {
                        incoming.MigratedV7 = true;
                    }

                    if (!incoming.MigratedHeroYouTubeTrailers && existing.MigratedHeroYouTubeTrailers)
                    {
                        incoming.MigratedHeroYouTubeTrailers = true;
                    }

                    if (!incoming.SetupWizardCompleted && existing.SetupWizardCompleted)
                    {
                        incoming.SetupWizardCompleted = true;
                    }

                    if (!incoming.FirstGoogleAccountClaimed && (existing.FirstGoogleAccountClaimed || (incoming.ApprovedGoogleAccounts != null && incoming.ApprovedGoogleAccounts.Count > 0)))
                    {
                        incoming.FirstGoogleAccountClaimed = true;
                    }
                }
                else if (incoming.ApprovedGoogleAccounts != null && incoming.ApprovedGoogleAccounts.Count > 0)
                {
                    incoming.FirstGoogleAccountClaimed = true;
                }
            }

            base.UpdateConfiguration(configuration);

            if (configuration is PluginConfiguration savedCfg)
            {
                WriteShadowBackupsSafe(savedCfg);
            }
        }
    }

    /// <summary>
    /// Re-runs the on-disk injection at most every 10 minutes (it touches index.html and branding.xml, so it should not
    /// run on every page load).
    /// </summary>
    public void EnsureInjectedThrottled()
    {
        var now = DateTime.UtcNow.Ticks;
        var last = Interlocked.Read(ref _lastInjectTicks);
        if (now - last < TimeSpan.FromMinutes(10).Ticks)
        {
            return;
        }

        if (Interlocked.CompareExchange(ref _lastInjectTicks, now, last) == last)
        {
            InjectScriptIntoDiskIndexIfWritable();
        }
    }

    internal static bool HasMeaningfulUserConfig(PluginConfiguration? cfg)
    {
        if (cfg == null)
        {
            return false;
        }

        return cfg.SetupWizardCompleted
            || (cfg.Profiles != null && cfg.Profiles.Count > 0)
            || (cfg.GuestPasses != null && cfg.GuestPasses.Count > 0)
            || !string.IsNullOrWhiteSpace(cfg.GoogleClientId)
            || !string.IsNullOrWhiteSpace(cfg.GoogleClientSecret)
            || (cfg.ApprovedGoogleAccounts != null && cfg.ApprovedGoogleAccounts.Count > 0)
            || cfg.EnableCustomOidc
            || !string.IsNullOrWhiteSpace(cfg.OidcIssuerUrl)
            || !string.IsNullOrWhiteSpace(cfg.OidcClientId)
            || cfg.EnableSeerr
            || cfg.AllowSelfSignedSeerrCerts
            || !string.IsNullOrWhiteSpace(cfg.SeerrUrl)
            || !string.IsNullOrWhiteSpace(cfg.SeerrApiKey)
            || !string.IsNullOrWhiteSpace(cfg.CustomBrandName)
            || !string.IsNullOrWhiteSpace(cfg.SessionSigningKey)
            || cfg.AllowStandardJellyfinLogin
            || cfg.AllowTvQuickConnect
            || cfg.AllowAdminFallbackLogin
            || cfg.AdminFallbackLanOnly
            || cfg.BypassLoginGateOnLan
            || !cfg.TreatTailscaleAsLocalLan
            || !cfg.EnableGoogleSignIn
            || !cfg.EnableGuestPasses
            || !cfg.EnableWatchTogether
            || cfg.EnableLiveTv
            || !cfg.EnableHeroTrailerPreview
            || !cfg.AllowHeroTrailerAudio
            || (cfg.HeroTrailerPreviewSeconds > 0 && cfg.HeroTrailerPreviewSeconds != 6)
            || !cfg.EnableRichDetailBadges
            || !cfg.EnableSkipIntro
            || !string.Equals(Controllers.StreamFlixController.NormalizeVisualPreset(cfg.VisualPreset), "netflix", StringComparison.Ordinal)
            || !string.Equals(Controllers.StreamFlixController.NormalizeCardDensity(cfg.CardDensity), "standard", StringComparison.Ordinal)
            || !string.Equals(Controllers.StreamFlixController.NormalizeUiScale(cfg.UiScale), "standard", StringComparison.Ordinal)
            || !string.Equals(Controllers.StreamFlixController.NormalizeUiLanguage(cfg.UiLanguage), "auto", StringComparison.Ordinal)
            || !cfg.EnableStreamFlixUi
            || !cfg.ShowLibrariesInNav
            || !string.Equals((cfg.CustomAccentColor ?? "#E50914").Trim(), "#E50914", StringComparison.OrdinalIgnoreCase)
            || (cfg.NavHiddenBuiltIns != null && cfg.NavHiddenBuiltIns.Count > 0)
            || (cfg.NavLibraryIds != null && cfg.NavLibraryIds.Count > 0)
            || (cfg.HomeRowOrder != null && cfg.HomeRowOrder.Count > 0)
            || (cfg.HomeHiddenRows != null && cfg.HomeHiddenRows.Count > 0);
    }

    private void SnapshotExistingXmlBeforeLoad()
    {
        try
        {
            var xmlPath = ConfigurationFilePath;
            if (!File.Exists(xmlPath))
            {
                return;
            }

            var xmlText = File.ReadAllText(xmlPath, Encoding.UTF8);
            if (string.IsNullOrWhiteSpace(xmlText))
            {
                return;
            }

            // Only snapshot non-blank XML that has already been migrated or populated with user settings/profiles
            if (xmlText.Contains("<StreamFlixProfileConfig>", StringComparison.OrdinalIgnoreCase)
                || xmlText.Contains("<StreamFlixGuestPass>", StringComparison.OrdinalIgnoreCase)
                || xmlText.Contains("<SessionSigningKey>", StringComparison.OrdinalIgnoreCase)
                || xmlText.Contains("<GoogleClientId>", StringComparison.OrdinalIgnoreCase)
                || xmlText.Contains("<OidcIssuerUrl>", StringComparison.OrdinalIgnoreCase)
                || xmlText.Contains("<SeerrUrl>", StringComparison.OrdinalIgnoreCase)
                || xmlText.Contains("<EnableLiveTv>true</EnableLiveTv>", StringComparison.OrdinalIgnoreCase)
                || xmlText.Contains("<MigratedV7>true</MigratedV7>", StringComparison.OrdinalIgnoreCase))
            {
                WriteFileAtomicallyDurable(XmlBackupFilePath, xmlText, restrictUnixPermissions: true);
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "StreamFlix: pre-load XML snapshot skipped.");
        }
    }

    private void EnsureConfigurationRecoveredOnStartup()
    {
        try
        {
            var current = Configuration;
            if (HasMeaningfulUserConfig(current))
            {
                // Keep persistent shadow backup synced on startup for existing installations upgrading to this build
                WriteShadowBackupsSafe(current);
                return;
            }

            // Current loaded config appears blank/fresh — check if a persistent backup exists from before a plugin update
            PluginConfiguration? recovered = TryLoadJsonShadowBackup() ?? TryRecoverFromXmlBackup();
            if (recovered != null && HasMeaningfulUserConfig(recovered))
            {
                Configuration = recovered;
                SaveConfiguration(recovered);
                _logger.LogInformation("StreamFlix: recovered plugin configuration ({ProfileCount} profiles) from backup after plugin update.", recovered.Profiles?.Count ?? 0);
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "StreamFlix: configuration recovery check encountered a non-fatal error.");
        }
    }

    private void WriteShadowBackupsSafe(PluginConfiguration config)
    {
        try
        {
            var jsonPath = PersistentBackupJsonPath;
            var jsonContent = JsonSerializer.Serialize(config, BackupJsonOptions);
            WriteFileAtomicallyDurable(jsonPath, jsonContent, restrictUnixPermissions: true);

            if (File.Exists(ConfigurationFilePath))
            {
                var xmlContent = File.ReadAllText(ConfigurationFilePath, Encoding.UTF8);
                if (!string.IsNullOrWhiteSpace(xmlContent))
                {
                    WriteFileAtomicallyDurable(XmlBackupFilePath, xmlContent, restrictUnixPermissions: true);
                }
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "StreamFlix: could not write configuration shadow backup.");
        }
    }

    private PluginConfiguration? TryLoadJsonShadowBackup()
    {
        try
        {
            var jsonPath = PersistentBackupJsonPath;
            if (!File.Exists(jsonPath))
            {
                return null;
            }

            var raw = File.ReadAllText(jsonPath, Encoding.UTF8);
            if (string.IsNullOrWhiteSpace(raw))
            {
                return null;
            }

            return JsonSerializer.Deserialize<PluginConfiguration>(raw, BackupJsonOptions);
        }
        catch
        {
            return null;
        }
    }

    private PluginConfiguration? TryRecoverFromXmlBackup()
    {
        try
        {
            var bakPath = XmlBackupFilePath;
            if (!File.Exists(bakPath))
            {
                return null;
            }

            try
            {
                if (XmlSerializer.DeserializeFromFile(typeof(PluginConfiguration), bakPath) is PluginConfiguration deserialized
                    && HasMeaningfulUserConfig(deserialized))
                {
                    return deserialized;
                }
            }
            catch
            {
                // Fall through to tolerant XDocument element-by-element recovery
            }

            XDocument doc;
            using (var stream = File.OpenRead(bakPath))
            using (var reader = XmlReader.Create(stream, SafeXmlReaderSettings))
            {
                doc = XDocument.Load(reader);
            }

            var root = doc.Root;
            if (root == null)
            {
                return null;
            }

            static string? Val(XElement parent, string name) =>
                parent.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, name, StringComparison.OrdinalIgnoreCase))?.Value;

            static bool BoolVal(XElement parent, string name, bool fallback) =>
                bool.TryParse(Val(parent, name), out var b) ? b : fallback;

            static int IntVal(XElement parent, string name, int fallback) =>
                int.TryParse(Val(parent, name), NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) ? n : fallback;

            var cfg = new PluginConfiguration
            {
                EnableStreamFlixUi = BoolVal(root, nameof(PluginConfiguration.EnableStreamFlixUi), true),
                CustomBrandName = Val(root, nameof(PluginConfiguration.CustomBrandName)) ?? string.Empty,
                CustomAccentColor = Val(root, nameof(PluginConfiguration.CustomAccentColor)) ?? "#E50914",
                RequireGoogleAuth = true,
                EnableGoogleSignIn = BoolVal(root, nameof(PluginConfiguration.EnableGoogleSignIn), true),
                AllowStandardJellyfinLogin = BoolVal(root, nameof(PluginConfiguration.AllowStandardJellyfinLogin), false),
                AllowTvQuickConnect = BoolVal(root, nameof(PluginConfiguration.AllowTvQuickConnect), false),
                AllowAdminFallbackLogin = BoolVal(root, nameof(PluginConfiguration.AllowAdminFallbackLogin), false),
                AdminFallbackLanOnly = BoolVal(root, nameof(PluginConfiguration.AdminFallbackLanOnly), false),
                BypassLoginGateOnLan = BoolVal(root, nameof(PluginConfiguration.BypassLoginGateOnLan), false),
                TreatTailscaleAsLocalLan = BoolVal(root, nameof(PluginConfiguration.TreatTailscaleAsLocalLan), true),
                FirstGoogleAccountClaimed = BoolVal(root, nameof(PluginConfiguration.FirstGoogleAccountClaimed), false),
                AutoProvisionJellyfinUsers = BoolVal(root, nameof(PluginConfiguration.AutoProvisionJellyfinUsers), true),
                ProfilesSeeded = BoolVal(root, nameof(PluginConfiguration.ProfilesSeeded), false),
                GoogleClientId = Val(root, nameof(PluginConfiguration.GoogleClientId)) ?? string.Empty,
                GoogleClientSecret = Val(root, nameof(PluginConfiguration.GoogleClientSecret)) ?? string.Empty,
                SessionSigningKey = Val(root, nameof(PluginConfiguration.SessionSigningKey)) ?? string.Empty,
                SessionVersion = IntVal(root, nameof(PluginConfiguration.SessionVersion), 1),
                SessionLifetimeDays = IntVal(root, nameof(PluginConfiguration.SessionLifetimeDays), 30),
                Top10SelectionMode = Val(root, nameof(PluginConfiguration.Top10SelectionMode)) ?? "most_played",
                HeroRotationSeconds = IntVal(root, nameof(PluginConfiguration.HeroRotationSeconds), 9),
                HeroSlideCount = IntVal(root, nameof(PluginConfiguration.HeroSlideCount), 8),
                HeroSelectionMode = Val(root, nameof(PluginConfiguration.HeroSelectionMode)) ?? "recent",
                HeroContentType = Val(root, nameof(PluginConfiguration.HeroContentType)) ?? "all",
                EnableHeroTrailerPreview = BoolVal(root, nameof(PluginConfiguration.EnableHeroTrailerPreview), true),
                HeroTrailerPreviewSeconds = Math.Clamp(IntVal(root, nameof(PluginConfiguration.HeroTrailerPreviewSeconds), 6), 3, 30),
                AllowHeroTrailerAudio = BoolVal(root, nameof(PluginConfiguration.AllowHeroTrailerAudio), true),
                EnableRichDetailBadges = BoolVal(root, nameof(PluginConfiguration.EnableRichDetailBadges), true),
                EnableSkipIntro = BoolVal(root, nameof(PluginConfiguration.EnableSkipIntro), true),
                VisualPreset = Controllers.StreamFlixController.NormalizeVisualPreset(Val(root, nameof(PluginConfiguration.VisualPreset))),
                CardDensity = Controllers.StreamFlixController.NormalizeCardDensity(Val(root, nameof(PluginConfiguration.CardDensity))),
                UiScale = Controllers.StreamFlixController.NormalizeUiScale(Val(root, nameof(PluginConfiguration.UiScale))),
                UiLanguage = Controllers.StreamFlixController.NormalizeUiLanguage(Val(root, nameof(PluginConfiguration.UiLanguage))),
                MigratedHeroYouTubeTrailers = BoolVal(root, nameof(PluginConfiguration.MigratedHeroYouTubeTrailers), false),
                ShowLibrariesInNav = BoolVal(root, nameof(PluginConfiguration.ShowLibrariesInNav), true),
                EnableCustomOidc = BoolVal(root, nameof(PluginConfiguration.EnableCustomOidc), false),
                OidcProviderName = Val(root, nameof(PluginConfiguration.OidcProviderName)) ?? string.Empty,
                OidcIssuerUrl = Val(root, nameof(PluginConfiguration.OidcIssuerUrl)) ?? string.Empty,
                OidcClientId = Val(root, nameof(PluginConfiguration.OidcClientId)) ?? string.Empty,
                OidcClientSecret = Val(root, nameof(PluginConfiguration.OidcClientSecret)) ?? string.Empty,
                OidcRequireAllowlist = BoolVal(root, nameof(PluginConfiguration.OidcRequireAllowlist), false),
                EnableGuestPasses = BoolVal(root, nameof(PluginConfiguration.EnableGuestPasses), true),
                EnableWatchTogether = BoolVal(root, nameof(PluginConfiguration.EnableWatchTogether), true),
                EnableLiveTv = BoolVal(root, nameof(PluginConfiguration.EnableLiveTv), false),
                EnableSeerr = BoolVal(root, nameof(PluginConfiguration.EnableSeerr), false),
                SeerrUrl = Val(root, nameof(PluginConfiguration.SeerrUrl)) ?? string.Empty,
                SeerrApiKey = Val(root, nameof(PluginConfiguration.SeerrApiKey)) ?? string.Empty,
                SeerrAllowKids = BoolVal(root, nameof(PluginConfiguration.SeerrAllowKids), false),
                SeerrAllowGuests = BoolVal(root, nameof(PluginConfiguration.SeerrAllowGuests), false),
                AllowSelfSignedSeerrCerts = BoolVal(root, nameof(PluginConfiguration.AllowSelfSignedSeerrCerts), false),
                EnableHoverVideoPreviews = BoolVal(root, nameof(PluginConfiguration.EnableHoverVideoPreviews), true),
                EnableCommandPalette = BoolVal(root, nameof(PluginConfiguration.EnableCommandPalette), true),
                EnableCollectionShowcase = BoolVal(root, nameof(PluginConfiguration.EnableCollectionShowcase), true),
                EnableMyListTools = BoolVal(root, nameof(PluginConfiguration.EnableMyListTools), true),
                EnablePlayerExtras = BoolVal(root, nameof(PluginConfiguration.EnablePlayerExtras), true),
                AllowAutoSkipSegments = BoolVal(root, nameof(PluginConfiguration.AllowAutoSkipSegments), true),
                EnablePlayerChapterStrip = BoolVal(root, nameof(PluginConfiguration.EnablePlayerChapterStrip), true),
                EnableSeerrReadyBadge = BoolVal(root, nameof(PluginConfiguration.EnableSeerrReadyBadge), true),
                EnableSeerrDiscoverRows = BoolVal(root, nameof(PluginConfiguration.EnableSeerrDiscoverRows), true),
                ShowHeroBadges = BoolVal(root, nameof(PluginConfiguration.ShowHeroBadges), true),
                ShowTop10RankBadges = BoolVal(root, nameof(PluginConfiguration.ShowTop10RankBadges), true),
                DismissedWelcomeV1Banner = BoolVal(root, nameof(PluginConfiguration.DismissedWelcomeV1Banner), false),
                EnableCustomClientApi = BoolVal(root, nameof(PluginConfiguration.EnableCustomClientApi), true),
                ClientApiAllowAuth = BoolVal(root, nameof(PluginConfiguration.ClientApiAllowAuth), true),
                ClientApiAllowDiscovery = BoolVal(root, nameof(PluginConfiguration.ClientApiAllowDiscovery), true),
                ClientApiAllowSegments = BoolVal(root, nameof(PluginConfiguration.ClientApiAllowSegments), true),
                ClientApiAllowProfileSync = BoolVal(root, nameof(PluginConfiguration.ClientApiAllowProfileSync), true),
                ClientApiAllowWatchParty = BoolVal(root, nameof(PluginConfiguration.ClientApiAllowWatchParty), true),
                ClientApiAllowSeerr = BoolVal(root, nameof(PluginConfiguration.ClientApiAllowSeerr), true),
                SetupWizardCompleted = BoolVal(root, nameof(PluginConfiguration.SetupWizardCompleted), false),
                MigratedV7 = BoolVal(root, nameof(PluginConfiguration.MigratedV7), true),
            };

            var clientOriginsEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.CustomClientAllowedOrigins), StringComparison.OrdinalIgnoreCase));
            if (clientOriginsEl != null)
            {
                cfg.CustomClientAllowedOrigins = clientOriginsEl.Elements()
                    .Select(x => (x.Value ?? string.Empty).Trim())
                    .Where(x => !string.IsNullOrEmpty(x))
                    .ToList();
            }

            var approvedOidcEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.ApprovedOidcUsers), StringComparison.OrdinalIgnoreCase));
            if (approvedOidcEl != null)
            {
                cfg.ApprovedOidcUsers = approvedOidcEl.Elements()
                    .Select(x => (x.Value ?? string.Empty).Trim())
                    .Where(x => !string.IsNullOrEmpty(x))
                    .ToList();
            }

            var approvedEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.ApprovedGoogleAccounts), StringComparison.OrdinalIgnoreCase));
            if (approvedEl != null)
            {
                cfg.ApprovedGoogleAccounts = approvedEl.Elements()
                    .Select(x => (x.Value ?? string.Empty).Trim())
                    .Where(x => !string.IsNullOrEmpty(x))
                    .ToList();
            }

            var heroLibsEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.HeroLibraryIds), StringComparison.OrdinalIgnoreCase));
            if (heroLibsEl != null)
            {
                cfg.HeroLibraryIds = heroLibsEl.Elements()
                    .Select(x => (x.Value ?? string.Empty).Trim())
                    .Where(x => !string.IsNullOrEmpty(x))
                    .ToList();
            }

            var navHiddenEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.NavHiddenBuiltIns), StringComparison.OrdinalIgnoreCase));
            if (navHiddenEl != null)
            {
                cfg.NavHiddenBuiltIns = navHiddenEl.Elements()
                    .Select(x => (x.Value ?? string.Empty).Trim())
                    .Where(x => !string.IsNullOrEmpty(x))
                    .ToList();
            }

            var navLibsEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.NavLibraryIds), StringComparison.OrdinalIgnoreCase));
            if (navLibsEl != null)
            {
                cfg.NavLibraryIds = navLibsEl.Elements()
                    .Select(x => (x.Value ?? string.Empty).Trim())
                    .Where(x => !string.IsNullOrEmpty(x))
                    .ToList();
            }

            var homeRowOrderEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.HomeRowOrder), StringComparison.OrdinalIgnoreCase));
            if (homeRowOrderEl != null)
            {
                cfg.HomeRowOrder = homeRowOrderEl.Elements()
                    .Select(x => (x.Value ?? string.Empty).Trim().ToLowerInvariant())
                    .Where(x => !string.IsNullOrEmpty(x))
                    .ToList();
            }

            var homeHiddenEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.HomeHiddenRows), StringComparison.OrdinalIgnoreCase));
            if (homeHiddenEl != null)
            {
                cfg.HomeHiddenRows = homeHiddenEl.Elements()
                    .Select(x => (x.Value ?? string.Empty).Trim().ToLowerInvariant())
                    .Where(x => !string.IsNullOrEmpty(x))
                    .ToList();
            }

            var gpMgrEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.GuestPassManagerProfileIds), StringComparison.OrdinalIgnoreCase));
            if (gpMgrEl != null)
            {
                cfg.GuestPassManagerProfileIds = gpMgrEl.Elements()
                    .Select(x => (x.Value ?? string.Empty).Trim())
                    .Where(x => !string.IsNullOrEmpty(x))
                    .ToList();
            }

            var deletedEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.DeletedProfileIds), StringComparison.OrdinalIgnoreCase));
            if (deletedEl != null)
            {
                cfg.DeletedProfileIds = deletedEl.Elements()
                    .Select(x => (x.Value ?? string.Empty).Trim())
                    .Where(x => !string.IsNullOrEmpty(x))
                    .ToList();
            }

            var profilesEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.Profiles), StringComparison.OrdinalIgnoreCase));
            if (profilesEl != null)
            {
                foreach (var pEl in profilesEl.Elements())
                {
                    var pName = Val(pEl, nameof(StreamFlixProfileConfig.Name)) ?? string.Empty;
                    if (string.IsNullOrWhiteSpace(pName))
                    {
                        continue;
                    }

                    static List<string> ReadStrList(XElement parent, string name)
                    {
                        var el = parent.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, name, StringComparison.OrdinalIgnoreCase));
                        return el != null
                            ? el.Elements().Select(x => (x.Value ?? string.Empty).Trim()).Where(x => !string.IsNullOrEmpty(x)).ToList()
                            : new List<string>();
                    }

                    var allowedLibs = ReadStrList(pEl, nameof(StreamFlixProfileConfig.AllowedLibraryIds));

                    cfg.Profiles.Add(new StreamFlixProfileConfig
                    {
                        Id = Val(pEl, nameof(StreamFlixProfileConfig.Id)) ?? string.Empty,
                        Name = pName,
                        AvatarColorIndex = IntVal(pEl, nameof(StreamFlixProfileConfig.AvatarColorIndex), 0),
                        AvatarIconIndex = IntVal(pEl, nameof(StreamFlixProfileConfig.AvatarIconIndex), 0),
                        AvatarEmoji = Val(pEl, nameof(StreamFlixProfileConfig.AvatarEmoji)) ?? "🎬",
                        AvatarColorHex = Val(pEl, nameof(StreamFlixProfileConfig.AvatarColorHex)) ?? "#E50914",
                        UseCustomAvatarImage = BoolVal(pEl, nameof(StreamFlixProfileConfig.UseCustomAvatarImage), false),
                        AvatarImageTag = Val(pEl, nameof(StreamFlixProfileConfig.AvatarImageTag)) ?? string.Empty,
                        IsKids = BoolVal(pEl, nameof(StreamFlixProfileConfig.IsKids), false),
                        KidsExitPinRequired = BoolVal(pEl, nameof(StreamFlixProfileConfig.KidsExitPinRequired), true),
                        MaturityRating = Val(pEl, nameof(StreamFlixProfileConfig.MaturityRating)) ?? "TV-MA / R (All Maturity Levels)",
                        PinCode = Val(pEl, nameof(StreamFlixProfileConfig.PinCode)),
                        GoogleAccountEmail = Val(pEl, nameof(StreamFlixProfileConfig.GoogleAccountEmail)),
                        AccountLockKind = Val(pEl, nameof(StreamFlixProfileConfig.AccountLockKind)),
                        AutoplayNextEpisode = BoolVal(pEl, nameof(StreamFlixProfileConfig.AutoplayNextEpisode), true),
                        AutoplayPreviews = BoolVal(pEl, nameof(StreamFlixProfileConfig.AutoplayPreviews), true),
                        AutoSkipIntroMode = Controllers.StreamFlixController.NormalizeAutoSkipIntroMode(Val(pEl, nameof(StreamFlixProfileConfig.AutoSkipIntroMode))),
                        HideFromHouseholdPicker = BoolVal(pEl, nameof(StreamFlixProfileConfig.HideFromHouseholdPicker), false),
                        AllowedLibraryIds = allowedLibs,
                        SeerrRequestQuota = IntVal(pEl, nameof(StreamFlixProfileConfig.SeerrRequestQuota), 0),
                        BedtimeStart = Val(pEl, nameof(StreamFlixProfileConfig.BedtimeStart)) ?? string.Empty,
                        BedtimeEnd = Val(pEl, nameof(StreamFlixProfileConfig.BedtimeEnd)) ?? string.Empty,
                        JellyfinUserId = Val(pEl, nameof(StreamFlixProfileConfig.JellyfinUserId)),
                        JellyfinUsername = Val(pEl, nameof(StreamFlixProfileConfig.JellyfinUsername)),
                        IsPluginCreatedJellyfinUser = BoolVal(pEl, nameof(StreamFlixProfileConfig.IsPluginCreatedJellyfinUser), false),
                        PermissionsInitialized = BoolVal(pEl, nameof(StreamFlixProfileConfig.PermissionsInitialized), false),
                        LiveTvPermissionInitialized = BoolVal(pEl, nameof(StreamFlixProfileConfig.LiveTvPermissionInitialized), false),
                        AutoProvisionedFromJellyfinLogin = BoolVal(pEl, nameof(StreamFlixProfileConfig.AutoProvisionedFromJellyfinLogin), false),
                        UiPrefsCustomized = BoolVal(pEl, nameof(StreamFlixProfileConfig.UiPrefsCustomized), false),
                        VisualPresetOverride = Val(pEl, nameof(StreamFlixProfileConfig.VisualPresetOverride)) ?? string.Empty,
                        CardDensityOverride = Val(pEl, nameof(StreamFlixProfileConfig.CardDensityOverride)) ?? string.Empty,
                        UiScaleOverride = Val(pEl, nameof(StreamFlixProfileConfig.UiScaleOverride)) ?? string.Empty,
                        UiLanguageOverride = Val(pEl, nameof(StreamFlixProfileConfig.UiLanguageOverride)) ?? string.Empty,
                        CustomHomeRowOrder = ReadStrList(pEl, nameof(StreamFlixProfileConfig.CustomHomeRowOrder)),
                        CustomHomeHiddenRows = ReadStrList(pEl, nameof(StreamFlixProfileConfig.CustomHomeHiddenRows)),
                        CustomNavHiddenBuiltIns = ReadStrList(pEl, nameof(StreamFlixProfileConfig.CustomNavHiddenBuiltIns)),
                        CustomNavLibraryIds = ReadStrList(pEl, nameof(StreamFlixProfileConfig.CustomNavLibraryIds)),
                        CustomNavLibrariesConfigured = BoolVal(pEl, nameof(StreamFlixProfileConfig.CustomNavLibrariesConfigured), false),
                    });
                }
            }

            var guestPassesEl = root.Elements().FirstOrDefault(e => string.Equals(e.Name.LocalName, nameof(PluginConfiguration.GuestPasses), StringComparison.OrdinalIgnoreCase));
            if (guestPassesEl != null)
            {
                foreach (var gpEl in guestPassesEl.Elements())
                {
                    var gpId = Val(gpEl, nameof(StreamFlixGuestPass.Id)) ?? string.Empty;
                    var gpProfileId = Val(gpEl, nameof(StreamFlixGuestPass.ProfileId)) ?? string.Empty;
                    if (string.IsNullOrWhiteSpace(gpId) || string.IsNullOrWhiteSpace(gpProfileId))
                    {
                        continue;
                    }

                    cfg.GuestPasses.Add(new StreamFlixGuestPass
                    {
                        Id = gpId,
                        Label = Val(gpEl, nameof(StreamFlixGuestPass.Label)) ?? string.Empty,
                        ProfileId = gpProfileId,
                        ProfileNameSnapshot = Val(gpEl, nameof(StreamFlixGuestPass.ProfileNameSnapshot)) ?? string.Empty,
                        CreatedAtUtc = Val(gpEl, nameof(StreamFlixGuestPass.CreatedAtUtc)) ?? string.Empty,
                        ExpiresAtUtc = Val(gpEl, nameof(StreamFlixGuestPass.ExpiresAtUtc)) ?? string.Empty,
                        MaxRedemptions = IntVal(gpEl, nameof(StreamFlixGuestPass.MaxRedemptions), 0),
                        RedemptionCount = IntVal(gpEl, nameof(StreamFlixGuestPass.RedemptionCount), 0),
                        LastRedeemedAtUtc = Val(gpEl, nameof(StreamFlixGuestPass.LastRedeemedAtUtc)),
                        Revoked = BoolVal(gpEl, nameof(StreamFlixGuestPass.Revoked), false),
                        RevokedAtUtc = Val(gpEl, nameof(StreamFlixGuestPass.RevokedAtUtc)),
                        SecretNonce = Val(gpEl, nameof(StreamFlixGuestPass.SecretNonce)) ?? string.Empty,
                        WatchPartyRoomId = Val(gpEl, nameof(StreamFlixGuestPass.WatchPartyRoomId)) ?? string.Empty,
                        WatchPartyItemId = Val(gpEl, nameof(StreamFlixGuestPass.WatchPartyItemId)) ?? string.Empty,
                        WatchPartyItemName = Val(gpEl, nameof(StreamFlixGuestPass.WatchPartyItemName)) ?? string.Empty,
                    });
                }
            }

            return cfg;
        }
        catch
        {
            return null;
        }
    }

    private void RunV7MigrationIfNeeded()
    {
        try
        {
            var cfg = Configuration;
            var dirty = false;

            if (!cfg.RequireGoogleAuth)
            {
                cfg.RequireGoogleAuth = true;
                dirty = true;
            }

            if (cfg.SessionVersion <= 0)
            {
                cfg.SessionVersion = 1;
                dirty = true;
            }

            if (cfg.SessionLifetimeDays <= 0)
            {
                cfg.SessionLifetimeDays = 30;
                dirty = true;
            }

            if (cfg.HeroRotationSeconds < 0)
            {
                cfg.HeroRotationSeconds = 9;
                dirty = true;
            }

            if (cfg.HeroSlideCount <= 0)
            {
                cfg.HeroSlideCount = 8;
                dirty = true;
            }

            if (string.IsNullOrWhiteSpace(cfg.Top10SelectionMode))
            {
                cfg.Top10SelectionMode = "most_played";
                dirty = true;
            }

            if (string.IsNullOrWhiteSpace(cfg.HeroSelectionMode))
            {
                cfg.HeroSelectionMode = "recent";
                dirty = true;
            }

            if (string.IsNullOrWhiteSpace(cfg.HeroContentType))
            {
                cfg.HeroContentType = "all";
                dirty = true;
            }

            var normalizedPreset = Controllers.StreamFlixController.NormalizeVisualPreset(cfg.VisualPreset);
            if (!string.Equals(cfg.VisualPreset, normalizedPreset, StringComparison.Ordinal))
            {
                cfg.VisualPreset = normalizedPreset;
                dirty = true;
            }

            var normalizedDensity = Controllers.StreamFlixController.NormalizeCardDensity(cfg.CardDensity);
            if (!string.Equals(cfg.CardDensity, normalizedDensity, StringComparison.Ordinal))
            {
                cfg.CardDensity = normalizedDensity;
                dirty = true;
            }

            var normalizedScale = Controllers.StreamFlixController.NormalizeUiScale(cfg.UiScale);
            if (!string.Equals(cfg.UiScale, normalizedScale, StringComparison.Ordinal))
            {
                cfg.UiScale = normalizedScale;
                dirty = true;
            }

            var normalizedLang = Controllers.StreamFlixController.NormalizeUiLanguage(cfg.UiLanguage);
            if (!string.Equals(cfg.UiLanguage, normalizedLang, StringComparison.Ordinal))
            {
                cfg.UiLanguage = normalizedLang;
                dirty = true;
            }

            if (cfg.GuestPasses == null)
            {
                cfg.GuestPasses = new List<StreamFlixGuestPass>();
                dirty = true;
            }

            if (!cfg.SetupWizardCompleted && HasMeaningfulUserConfig(cfg))
            {
                cfg.SetupWizardCompleted = true;
                dirty = true;
            }

            if (!cfg.MigratedV7)
            {
                cfg.MigratedV7 = true;
                dirty = true;
            }

            if (!cfg.MigratedHeroYouTubeTrailers)
            {
                cfg.EnableHeroTrailerPreview = true;
                cfg.MigratedHeroYouTubeTrailers = true;
                dirty = true;
            }

            if (cfg.Profiles != null)
            {
                foreach (var p in cfg.Profiles)
                {
                    if (p != null
                        && !string.IsNullOrWhiteSpace(p.PinCode)
                        && !Services.StreamFlixSessionService.IsHashedPin(p.PinCode))
                    {
                        if (Services.StreamFlixSessionService.IsPlaintextPin(p.PinCode))
                        {
                            p.PinCode = Services.StreamFlixSessionService.HashPin(p.PinCode);
                            dirty = true;
                        }
                        else
                        {
                            p.PinCode = null;
                            dirty = true;
                        }
                    }
                }
            }

            if (dirty)
            {
                SaveConfiguration();
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "StreamFlix: configuration migration failed (non-fatal).");
        }
    }

    private static byte[] CompressBytesBrotli(byte[] raw)
    {
        if (raw.Length == 0)
        {
            return Array.Empty<byte>();
        }

        try
        {
            using var ms = new MemoryStream();
            using (var br = new BrotliStream(ms, CompressionLevel.Optimal, leaveOpen: true))
            {
                br.Write(raw, 0, raw.Length);
            }

            return ms.ToArray();
        }
        catch
        {
            return Array.Empty<byte>();
        }
    }

    private static byte[] CompressBytesGzip(byte[] raw)
    {
        if (raw.Length == 0)
        {
            return Array.Empty<byte>();
        }

        try
        {
            using var ms = new MemoryStream();
            using (var gz = new GZipStream(ms, CompressionLevel.Optimal, leaveOpen: true))
            {
                gz.Write(raw, 0, raw.Length);
            }

            return ms.ToArray();
        }
        catch
        {
            return Array.Empty<byte>();
        }
    }

    private static EmbeddedAssetBundle AssembleEmbeddedBundle(string resourcePrefix, string extension, bool precompress = true)
    {
        try
        {
            var asm = typeof(Plugin).Assembly;
            var names = asm.GetManifestResourceNames()
                .Where(n => n.StartsWith(resourcePrefix, StringComparison.Ordinal) && n.EndsWith(extension, StringComparison.Ordinal))
                .OrderBy(n => n, StringComparer.Ordinal)
                .ToArray();

            if (names.Length > 0)
            {
                var parts = new List<string>(names.Length);
                foreach (var resName in names)
                {
                    using var stream = asm.GetManifestResourceStream(resName);
                    if (stream != null)
                    {
                        using var reader = new StreamReader(stream, Encoding.UTF8);
                        parts.Add(reader.ReadToEnd());
                    }
                }

                var text = string.Join("\n", parts);
                var bytes = Encoding.UTF8.GetBytes(text);
                var brotli = precompress ? CompressBytesBrotli(bytes) : Array.Empty<byte>();
                var gzip = precompress ? CompressBytesGzip(bytes) : Array.Empty<byte>();
                var hash = SHA256.HashData(bytes);
                var etag = "\"" + Convert.ToHexString(hash, 0, 12).ToLowerInvariant() + "\"";
                return new EmbeddedAssetBundle(text, bytes, brotli, gzip, etag);
            }
        }
        catch
        {
            // Ignore resource read error
        }

        return new EmbeddedAssetBundle(string.Empty, Array.Empty<byte>(), Array.Empty<byte>(), Array.Empty<byte>(), string.Empty);
    }

    private static readonly Lazy<EmbeddedAssetBundle> EmbeddedStylesheet =
        new(() => AssembleEmbeddedBundle("Jellyfin.Plugin.StreamFlix.Web.css.", ".css", precompress: true));

    private static readonly Lazy<EmbeddedAssetBundle> EmbeddedScript =
        new(() => AssembleEmbeddedBundle("Jellyfin.Plugin.StreamFlix.Web.js.", ".js", precompress: true));

    private static readonly Lazy<EmbeddedAssetBundle> EmbeddedConfigPage =
        new(() => AssembleEmbeddedBundle("Jellyfin.Plugin.StreamFlix.Configuration.", ".html", precompress: false));

    private static readonly Lazy<string> AssetVersionCache = new(() =>
    {
        var v = typeof(Plugin).Assembly.GetName().Version;
        var fullVer = v == null ? "0.0.0.0" : $"{v.Major}.{v.Minor}.{v.Build}.{Math.Max(0, v.Revision)}";
        try
        {
            var cssBytes = EmbeddedStylesheet.Value.Bytes;
            var jsBytes = EmbeddedScript.Value.Bytes;
            using var sha = SHA256.Create();
            if (cssBytes.Length > 0)
            {
                sha.TransformBlock(cssBytes, 0, cssBytes.Length, null, 0);
            }

            if (jsBytes.Length > 0)
            {
                sha.TransformBlock(jsBytes, 0, jsBytes.Length, null, 0);
            }

            sha.TransformFinalBlock(Array.Empty<byte>(), 0, 0);
            var shortHash = Convert.ToHexString(sha.Hash ?? Array.Empty<byte>(), 0, 4).ToLowerInvariant();
            return string.IsNullOrEmpty(shortHash) ? fullVer : $"{fullVer}-{shortHash}";
        }
        catch
        {
            return fullVer;
        }
    });

    public static string GetEmbeddedStylesheetContent() => EmbeddedStylesheet.Value.Text;

    public static EmbeddedAssetBundle GetEmbeddedStylesheetBundle() => EmbeddedStylesheet.Value;

    public static EmbeddedAssetBundle GetEmbeddedScriptBundle() => EmbeddedScript.Value;

    public static EmbeddedAssetBundle GetEmbeddedConfigPageBundle() => EmbeddedConfigPage.Value;

    internal static void WriteFileAtomicallyDurable(string path, string content, bool restrictUnixPermissions = false)
    {
        var dir = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(dir))
        {
            Directory.CreateDirectory(dir);
        }

        var tmpPath = $"{path}.sf.{Environment.ProcessId}.{Guid.NewGuid():N}.tmp";
        try
        {
            var utf8NoBom = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);
            var bytes = utf8NoBom.GetBytes(content ?? string.Empty);
            using (var fs = new FileStream(tmpPath, FileMode.Create, FileAccess.Write, FileShare.None, 4096, FileOptions.WriteThrough))
            {
                fs.Write(bytes, 0, bytes.Length);
                fs.Flush(flushToDisk: true);
            }

            if (restrictUnixPermissions && !OperatingSystem.IsWindows())
            {
                try
                {
                    File.SetUnixFileMode(tmpPath, UnixFileMode.UserRead | UnixFileMode.UserWrite);
                }
                catch
                {
                    // Ignore filesystems that do not support POSIX chmod (e.g. Docker bind-mounted SMB/NTFS/FAT)
                }
            }

            File.Move(tmpPath, path, overwrite: true);
        }
        catch
        {
            try
            {
                if (File.Exists(tmpPath))
                {
                    File.Delete(tmpPath);
                }
            }
            catch
            {
            }

            throw;
        }
    }

    private static void WriteFileAtomically(string path, string content) =>
        WriteFileAtomicallyDurable(path, content, restrictUnixPermissions: false);

    private void CleanupOrphanedTempFilesSafe()
    {
        try
        {
            var cutoffUtc = DateTime.UtcNow - TimeSpan.FromMinutes(5);
            var candidateDirs = new[]
            {
                _appPaths.WebPath,
                _appPaths.ConfigurationDirectoryPath,
                Path.GetDirectoryName(ConfigurationFilePath),
                Path.Combine(_appPaths.DataPath, "StreamFlix"),
            }
            .Where(d => !string.IsNullOrWhiteSpace(d) && Directory.Exists(d))
            .Distinct(StringComparer.OrdinalIgnoreCase);

            foreach (var dir in candidateDirs)
            {
                foreach (var file in Directory.EnumerateFiles(dir!, "*.tmp", SearchOption.TopDirectoryOnly))
                {
                    var name = Path.GetFileName(file);
                    if (!name.Contains(".sf.", StringComparison.OrdinalIgnoreCase)
                        && !name.EndsWith(".sf.tmp", StringComparison.OrdinalIgnoreCase)
                        && !string.Equals(name, "config-backup.json.tmp", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }

                    try
                    {
                        if (File.GetLastWriteTimeUtc(file) <= cutoffUtc)
                        {
                            File.Delete(file);
                        }
                    }
                    catch
                    {
                    }
                }
            }
        }
        catch
        {
        }
    }

    // A selector from the FINAL rule of every legacy bundle StreamFlix ever injected into CustomCss (v0.5 – v0.9.2.6),
    // so the max LastIndexOf always lands in the bundle's last rule. Several also repeat throughout the bundle,
    // which is why anchoring on the first hit used to leave most of it behind (#43).
    private static readonly string[] LegacyStylesheetEndAnchors =
    {
        ".bfx-bedtime-actions",
        ".bfx-kids-world-chip",
        "#streamflix-toast-host",
        "#streamflix-osd-upnext",
        ".bfx-prefs-feature-card",
        ".bfx-gp-code-label",
        ".bfx-gp-spot-meta",
        ".bfx-mn-key-hint",
        ".streamflix-surprise-btn",
        ".streamflix-hero-arrow .bfx-icon",
    };

    internal static int FindLegacyStylesheetEndIndex(string css, int startIdx)
    {
        var anchorIdx = LegacyStylesheetEndAnchors.Max(a => css.LastIndexOf(a, StringComparison.OrdinalIgnoreCase));
        if (anchorIdx < startIdx)
        {
            return -1;
        }

        var depth = 0;
        var inComment = false;
        var quote = '\0';
        for (var i = startIdx; i < css.Length; i++)
        {
            var ch = css[i];
            if (inComment)
            {
                if (ch == '*' && i + 1 < css.Length && css[i + 1] == '/')
                {
                    inComment = false;
                    i++;
                }

                continue;
            }

            if (quote != '\0')
            {
                if (ch == '\\' && i + 1 < css.Length)
                {
                    i++;
                }
                else if (ch == quote)
                {
                    quote = '\0';
                }

                continue;
            }

            if (ch == '/' && i + 1 < css.Length && css[i + 1] == '*')
            {
                inComment = true;
                i++;
                continue;
            }

            if (ch == '"' || ch == '\'')
            {
                quote = ch;
                continue;
            }

            if (ch == '{')
            {
                depth++;
            }
            else if (ch == '}')
            {
                if (depth > 0)
                {
                    depth--;
                }

                if (depth == 0 && i > anchorIdx)
                {
                    return i + 1;
                }
            }
        }

        return -1;
    }

    public static string StripStreamFlixBrandingCssBlocks(string? customCss, out bool removedStreamFlixCss)
    {
        removedStreamFlixCss = false;
        if (string.IsNullOrEmpty(customCss))
        {
            return string.Empty;
        }

        var working = customCss;

        // 1. Remove explicit /* STREAMFLIX-BEGIN */ ... /* STREAMFLIX-END */ or /* BEGIN StreamFlix ... */ blocks only
        var afterDelimited = DelimitedBrandingCssRegex.Replace(working, string.Empty);
        if (!string.Equals(afterDelimited, working, StringComparison.Ordinal))
        {
            working = afterDelimited;
            removedStreamFlixCss = true;
        }

        // 2. Remove legacy pre-v0.9.2.7 full embedded StreamFlix stylesheet if present, NEVER touching user CSS
        //    that merely mentions "streamflix" in a comment, selector (#streamflix-cinema-hub), or custom property.
        if (working.IndexOf("Inspired by Automationxperts/jellyflix", StringComparison.OrdinalIgnoreCase) >= 0
            && working.IndexOf("#streamflix-overlay-root", StringComparison.OrdinalIgnoreCase) >= 0)
        {
            var normalizedWorking = working.Replace("\r\n", "\n", StringComparison.Ordinal);
            var normalizedEmbedded = GetEmbeddedStylesheetContent().Replace("\r\n", "\n", StringComparison.Ordinal).Trim();
            var exactIdx = !string.IsNullOrWhiteSpace(normalizedEmbedded)
                ? normalizedWorking.IndexOf(normalizedEmbedded, StringComparison.Ordinal)
                : -1;
            if (exactIdx >= 0)
            {
                working = normalizedWorking.Remove(exactIdx, normalizedEmbedded.Length);
                removedStreamFlixCss = true;
            }
            else
            {
                var headerIdx = normalizedWorking.IndexOf("/* ===", StringComparison.Ordinal);
                if (headerIdx >= 0 && headerIdx <= 32 && string.IsNullOrWhiteSpace(normalizedWorking.Substring(0, headerIdx)))
                {
                    var endIdx = FindLegacyStylesheetEndIndex(normalizedWorking, headerIdx);
                    if (endIdx > headerIdx)
                    {
                        working = normalizedWorking.Remove(headerIdx, endIdx - headerIdx);
                        removedStreamFlixCss = true;
                    }
                }
            }
        }

        if (!removedStreamFlixCss)
        {
            return customCss;
        }

        return string.IsNullOrWhiteSpace(working) ? string.Empty : working.Trim();
    }

    internal static bool TryCleanStreamFlixBrandingXml(string? xml, out string cleanedXml, out string previousCustomCss)
    {
        cleanedXml = xml ?? string.Empty;
        previousCustomCss = string.Empty;
        if (string.IsNullOrWhiteSpace(xml) || xml.IndexOf("STREAMFLIX", StringComparison.OrdinalIgnoreCase) < 0)
        {
            return false;
        }

        XDocument doc;
        try
        {
            using var reader = XmlReader.Create(new StringReader(xml), SafeXmlReaderSettings);
            doc = XDocument.Load(reader, LoadOptions.PreserveWhitespace);
        }
        catch (XmlException)
        {
            return false;
        }

        var customCssEl = doc.Root?.Elements()
            .FirstOrDefault(e => string.Equals(e.Name.LocalName, "CustomCss", StringComparison.OrdinalIgnoreCase));
        if (customCssEl == null || string.IsNullOrEmpty(customCssEl.Value))
        {
            return false;
        }

        var rawCss = customCssEl.Value;
        string strippedCss;
        bool removed;
        try
        {
            strippedCss = StripStreamFlixBrandingCssBlocks(rawCss, out removed);
        }
        catch (RegexMatchTimeoutException)
        {
            return false;
        }

        if (!removed)
        {
            return false;
        }

        previousCustomCss = rawCss;
        if (string.IsNullOrWhiteSpace(strippedCss))
        {
            customCssEl.RemoveNodes();
        }
        else
        {
            customCssEl.Value = strippedCss;
        }

        var sb = new StringBuilder();
        if (doc.Declaration != null)
        {
            sb.Append(doc.Declaration).Append('\n');
        }

        sb.Append(doc.ToString(SaveOptions.DisableFormatting));
        cleanedXml = sb.ToString();
        return !string.Equals(xml, cleanedXml, StringComparison.Ordinal);
    }

    private static bool TryStripLegacyIndexHtmlBlocks(string content, out string cleaned)
    {
        cleaned = LegacyIndexHeadCleanupRegex.Replace(
            LegacyIndexBodyCleanupRegex.Replace(content, string.Empty),
            string.Empty);
        return !string.Equals(content, cleaned, StringComparison.Ordinal)
            && cleaned.Contains("</html>", StringComparison.OrdinalIgnoreCase);
    }

    public void CleanConflictingBrandingCssIfPresent()
    {
        try
        {
            var brandingPath = Path.Combine(_appPaths.ConfigurationDirectoryPath, "branding.xml");
            if (!File.Exists(brandingPath))
            {
                return;
            }

            var xml = File.ReadAllText(brandingPath);
            if (TryCleanStreamFlixBrandingXml(xml, out var cleaned, out var previousCustomCss))
            {
                try
                {
                    if (!string.IsNullOrWhiteSpace(previousCustomCss))
                    {
                        WriteFileAtomicallyDurable(BrandingCssBackupPath, previousCustomCss, restrictUnixPermissions: true);
                    }
                }
                catch (Exception bakEx)
                {
                    _logger.LogDebug(bakEx, "StreamFlix: could not write branding.xml CustomCss backup.");
                }

                WriteFileAtomicallyDurable(brandingPath, cleaned);
                _logger.LogInformation("StreamFlix: removed legacy StreamFlix block from branding.xml while preserving user CustomCss.");
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "StreamFlix: could not inspect branding.xml.");
        }
    }

    public bool InjectScriptIntoDiskIndexIfWritable()
    {
        lock (DiskIndexLock)
        {
            CleanConflictingBrandingCssIfPresent();

            // Clean up any legacy on-disk index.html injection block atomically; StreamFlixStartupFilter injects at request time
            // ONLY while the plugin is active and EnableStreamFlixUi is true, so disabling StreamFlix in Jellyfin
            // immediately restores 100% unmodified native Jellyfin UI without manual container/file edits.
            try
            {
                var indexPath = IndexHtmlPath;
                if (File.Exists(indexPath)
                    && TryStripLegacyIndexHtmlBlocks(File.ReadAllText(indexPath), out var cleaned))
                {
                    WriteFileAtomically(indexPath, cleaned);
                    _logger.LogInformation("StreamFlix: removed legacy on-disk block from {Path} atomically (using clean in-memory IStartupFilter injection).", indexPath);
                }
            }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "StreamFlix: index.html on disk is read-only; relying on request-time IStartupFilter middleware.");
            }

            return true;
        }
    }

    public override void OnUninstalling()
    {
        // Note: Intentionally never touch ConfigurationFilePath or PersistentBackupJsonPath so plugin updates
        // or reinstalls never lose the administrator's StreamFlix configuration or household profiles.
        try
        {
            var indexPath = IndexHtmlPath;
            if (File.Exists(indexPath)
                && TryStripLegacyIndexHtmlBlocks(File.ReadAllText(indexPath), out var cleanedIndex))
            {
                WriteFileAtomicallyDurable(indexPath, cleanedIndex);
            }

            CleanConflictingBrandingCssIfPresent();
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "StreamFlix: could not clean up index.html during uninstall.");
        }

        base.OnUninstalling();
    }

    public IEnumerable<PluginPageInfo> GetPages()
    {
        return new[]
        {
            new PluginPageInfo
            {
                Name = Name,
                DisplayName = "StreamFlix",
                EnableInMainMenu = true,
                MenuSection = "server",
                MenuIcon = "movie_filter",
                EmbeddedResourcePath = string.Format(
                    CultureInfo.InvariantCulture,
                    "{0}.Configuration.configPage.html",
                    GetType().Namespace),
            },
        };
    }
}
