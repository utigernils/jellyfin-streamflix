using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.StreamFlix.Configuration;

namespace Jellyfin.Plugin.StreamFlix.Services;

/// <summary>
/// Seerr Discover rows (Trending, Popular Movies, Popular Series) for the StreamFlix home screen.
/// Results come from Seerr's own <c>/api/v1/discover/*</c> endpoints, so they match the lists shown in Seerr,
/// and every card can be requested through the existing StreamFlix request flow.
/// </summary>
public static partial class StreamFlixSeerrService
{
    /// <summary>Maximum number of cards returned per Discover row.</summary>
    public const int MaxDiscoverItemsPerRow = 30;

    private const int MaxDiscoverPagesPerRow = 2;

    private static readonly TimeSpan DiscoverCacheLifetime = TimeSpan.FromMinutes(10);

    private static readonly ConcurrentDictionary<string, CachedSearchResult> DiscoverCache = new(StringComparer.OrdinalIgnoreCase);

    private static readonly string[] KnownDiscoverCategories = { "trending", "movies", "tv" };

    /// <summary>Gets the Discover row categories in their default display order.</summary>
    public static IReadOnlyList<string> DiscoverCategoryIds => KnownDiscoverCategories;

    /// <summary>
    /// Maps user input to a known Discover category (<c>trending</c>, <c>movies</c>, <c>tv</c>), or <c>null</c>.
    /// </summary>
    /// <param name="raw">The raw category name.</param>
    /// <returns>The normalized category, or <c>null</c> when unknown.</returns>
    public static string? NormalizeDiscoverCategory(string? raw)
    {
        var c = (raw ?? string.Empty).Trim().ToLowerInvariant();
        return c switch
        {
            "trending" => "trending",
            "movies" or "movie" or "popular-movies" => "movies",
            "tv" or "series" or "shows" or "popular-tv" => "tv",
            _ => null,
        };
    }

    /// <summary>Clears cached Discover rows (after requests, cancellations or Seerr setting changes).</summary>
    public static void ClearDiscoverCache() => DiscoverCache.Clear();

    /// <summary>
    /// Loads one Discover row from Seerr. Titles that are already fully available or blocklisted are skipped,
    /// so the row only shows titles that can still be requested (or are already on their way).
    /// </summary>
    /// <param name="config">The plugin configuration.</param>
    /// <param name="category">The Discover category.</param>
    /// <param name="isKidsProfile">Whether mature TMDB genres must be filtered out.</param>
    /// <param name="cancellationToken">The cancellation token.</param>
    /// <returns>The Discover row items.</returns>
    public static async Task<List<SeerrMediaItem>> DiscoverAsync(
        PluginConfiguration config,
        string category,
        bool isKidsProfile,
        CancellationToken cancellationToken = default)
    {
        var items = new List<SeerrMediaItem>();
        var cat = NormalizeDiscoverCategory(category);
        if (cat == null || !IsConfigured(config))
        {
            return items;
        }

        var baseUrl = NormalizeBaseUrl(config.SeerrUrl);
        var cacheKey = $"{baseUrl}|{cat}|{(isKidsProfile ? "1" : "0")}";
        if (DiscoverCache.TryGetValue(cacheKey, out var cached) && cached.ExpiresAtUtc > DateTime.UtcNow)
        {
            return cached.Items;
        }

        if (IsTemporarilyUnreachable(baseUrl))
        {
            throw new InvalidOperationException("Seerr is temporarily unreachable — retrying shortly.");
        }

        var apiKey = config.SeerrApiKey.Trim();
        await ValidateSafeSeerrBaseUrlAsync(baseUrl, cancellationToken).ConfigureAwait(false);
        var authCtx = await ResolveApiAuthContextAsync(baseUrl, apiKey, cancellationToken).ConfigureAwait(false);

        var path = cat switch
        {
            "trending" => "/api/v1/discover/trending",
            "movies" => "/api/v1/discover/movies",
            _ => "/api/v1/discover/tv",
        };
        var fallbackMediaType = cat switch
        {
            "movies" => "movie",
            "tv" => "tv",
            _ => string.Empty,
        };

        var seen = new HashSet<string>(StringComparer.Ordinal);
        for (var page = 1; page <= MaxDiscoverPagesPerRow && items.Count < MaxDiscoverItemsPerRow; page++)
        {
            var url = baseUrl + path + "?page=" + page.ToString(CultureInfo.InvariantCulture);
            using var resp = await SendSeerrWithCircuitBreakerAsync(HttpMethod.Get, url, baseUrl, apiKey, authCtx?.ApiUserHeader, null, cancellationToken).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode)
            {
                if (page == 1)
                {
                    throw new InvalidOperationException($"Seerr discover returned HTTP {(int)resp.StatusCode}.");
                }

                break;
            }

            var raw = await resp.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            using var doc = JsonDocument.Parse(raw);
            if (!doc.RootElement.TryGetProperty("results", out var results) || results.ValueKind != JsonValueKind.Array)
            {
                break;
            }

            foreach (var el in results.EnumerateArray())
            {
                var parsed = TryParseDiscoverResult(el, fallbackMediaType, isKidsProfile);
                if (parsed == null || parsed.MediaStatus == 5 || parsed.MediaStatus == 6)
                {
                    continue;
                }

                var key = parsed.MediaType + ":" + parsed.TmdbId.ToString(CultureInfo.InvariantCulture);
                if (!seen.Add(key))
                {
                    continue;
                }

                items.Add(parsed);
                if (items.Count >= MaxDiscoverItemsPerRow)
                {
                    break;
                }
            }

            var totalPages = JsonInt(doc.RootElement, "totalPages", 1);
            if (page >= totalPages)
            {
                break;
            }
        }

        PruneBoundedSeerrCache(DiscoverCache, 64, v => v.ExpiresAtUtc);
        DiscoverCache[cacheKey] = new CachedSearchResult(items, DateTime.UtcNow.Add(DiscoverCacheLifetime));
        return items;
    }

    private static SeerrMediaItem? TryParseDiscoverResult(JsonElement el, string fallbackMediaType, bool isKidsProfile)
    {
        if (el.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        var mediaType = JsonStr(el, "mediaType").Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(mediaType))
        {
            mediaType = fallbackMediaType;
        }

        if (mediaType is not ("movie" or "tv"))
        {
            return null;
        }

        if (JsonBool(el, "adult"))
        {
            return null;
        }

        var isMature = HasMatureTmdbGenre(el);
        if (isKidsProfile && isMature)
        {
            return null;
        }

        var tmdbId = JsonInt(el, "id");
        if (tmdbId <= 0)
        {
            return null;
        }

        var title = FirstNonEmpty(JsonStr(el, "title"), JsonStr(el, "name"), JsonStr(el, "originalTitle"), JsonStr(el, "originalName"));
        if (string.IsNullOrEmpty(title))
        {
            return null;
        }

        var dateRaw = FirstNonEmpty(JsonStr(el, "releaseDate"), JsonStr(el, "firstAirDate"));
        var year = dateRaw.Length >= 4 && int.TryParse(dateRaw.AsSpan(0, 4), out var yr) && yr >= 1888 && yr <= 2100
            ? yr.ToString(CultureInfo.InvariantCulture)
            : string.Empty;

        var overview = JsonStr(el, "overview").Trim();
        var rating = Math.Round(Math.Clamp(JsonDouble(el, "voteAverage"), 0, 10), 1);
        var posterUrl = BuildSafeTmdbImageUrl(JsonStr(el, "posterPath"), "w342");
        var backdropUrl = BuildSafeTmdbImageUrl(JsonStr(el, "backdropPath"), "w1280");

        var mediaStatus = 1;
        int? downloadProgress = null;
        var isDownloading = false;
        string? jfMediaId = null;
        int? tvdbId = null;
        if (el.TryGetProperty("mediaInfo", out var mi) && mi.ValueKind == JsonValueKind.Object)
        {
            var stStandard = NormalizeMediaStatus(JsonInt(mi, "status", 1));
            var st4k = NormalizeMediaStatus(JsonInt(mi, "status4k", 1));
            mediaStatus = stStandard != 1 ? stStandard : st4k;
            (isDownloading, downloadProgress) = ExtractDownloadProgress(mi);
            var jfId = FirstNonEmpty(JsonStr(mi, "jellyfinMediaId"), JsonStr(mi, "jellyfinMediaId4k"));
            if (!string.IsNullOrEmpty(jfId))
            {
                jfMediaId = jfId;
            }

            var rawTvdb = JsonInt(mi, "tvdbId", 0);
            if (rawTvdb > 0)
            {
                tvdbId = rawTvdb;
            }
        }

        StoreCachedMediaMeta(mediaType, tmdbId, title, year, posterUrl, backdropUrl, tvdbId, isAdult: false, isMatureForKids: isMature);

        var statusLabel = isDownloading && mediaStatus is 2 or 3
            ? (downloadProgress.HasValue && downloadProgress.Value > 0 ? $"Downloading · {downloadProgress.Value}%" : "Downloading")
            : MapStatusLabel(mediaStatus);

        return new SeerrMediaItem(
            TmdbId: tmdbId,
            MediaType: mediaType,
            Title: title,
            Year: year,
            Overview: overview,
            Rating: rating,
            PosterUrl: posterUrl,
            BackdropUrl: backdropUrl,
            MediaStatus: mediaStatus,
            StatusLabel: statusLabel,
            DownloadProgress: isDownloading ? downloadProgress : null,
            JellyfinMediaId: jfMediaId);
    }
}
