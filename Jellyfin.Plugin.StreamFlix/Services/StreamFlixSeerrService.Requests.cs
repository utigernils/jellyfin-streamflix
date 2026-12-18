using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.StreamFlix.Configuration;

namespace Jellyfin.Plugin.StreamFlix.Services;

public static partial class StreamFlixSeerrService
{
    public static async Task<List<SeerrRequestEntry>> GetRecentRequestsAsync(
        PluginConfiguration config,
        bool isKidsProfile,
        bool callerIsAdmin = true,
        StreamFlixProfileConfig? callerProfile = null,
        string? callerEmail = null,
        CancellationToken cancellationToken = default)
    {
        var entries = new List<SeerrRequestEntry>();
        if (!IsConfigured(config))
        {
            return entries;
        }

        var baseUrl = NormalizeBaseUrl(config.SeerrUrl);
        var apiKey = config.SeerrApiKey.Trim();
        await ValidateSafeSeerrBaseUrlAsync(baseUrl, cancellationToken).ConfigureAwait(false);
        var authCtx = await ResolveApiAuthContextAsync(baseUrl, apiKey, cancellationToken).ConfigureAwait(false);

        int? callerSeerrUserId = null;
        if (!callerIsAdmin)
        {
            callerSeerrUserId = await ResolveMatchingSeerrUserIdAsync(
                baseUrl,
                apiKey,
                authCtx?.ApiUserHeader,
                authCtx?.AdminUserId,
                callerProfile,
                callerEmail,
                callerIsAdmin: false,
                cancellationToken).ConfigureAwait(false);
            if (!callerSeerrUserId.HasValue)
            {
                return entries;
            }
        }

        var scopeTag = callerIsAdmin
            ? "admin"
            : $"u:{callerSeerrUserId!.Value.ToString(CultureInfo.InvariantCulture)}";
        var reqCacheKey = $"{baseUrl}|{(isKidsProfile ? "1" : "0")}|{scopeTag}";
        List<SeerrRequestEntry>? staleFallback = null;
        if (RecentRequestsCache.TryGetValue(reqCacheKey, out var cachedReqs))
        {
            if (cachedReqs.ExpiresAtUtc > DateTime.UtcNow)
            {
                return cachedReqs.Entries;
            }

            if (DateTime.UtcNow - cachedReqs.ExpiresAtUtc < TimeSpan.FromMinutes(10))
            {
                staleFallback = cachedReqs.Entries;
            }
        }

        var listUrl = callerIsAdmin
            ? $"{baseUrl}/api/v1/request?take=15&skip=0&sort=added"
            : $"{baseUrl}/api/v1/request?take=15&skip=0&sort=added&requestedBy={callerSeerrUserId!.Value.ToString(CultureInfo.InvariantCulture)}";

        string raw;
        try
        {
            using var listCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            listCts.CancelAfter(TimeSpan.FromSeconds(22));
            using var resp = await SendSeerrWithCircuitBreakerAsync(
                HttpMethod.Get,
                listUrl,
                baseUrl,
                apiKey,
                authCtx?.ApiUserHeader,
                null,
                listCts.Token).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode)
            {
                throw new InvalidOperationException($"Seerr requests endpoint returned HTTP {(int)resp.StatusCode}.");
            }

            raw = await resp.Content.ReadAsStringAsync(listCts.Token).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested && staleFallback != null)
        {
            return staleFallback;
        }
        using var doc = JsonDocument.Parse(raw);
        if (!doc.RootElement.TryGetProperty("results", out var results) || results.ValueKind != JsonValueKind.Array)
        {
            return entries;
        }

        var parsedRows = new List<(
            int RequestId,
            int RequestStatus,
            string MediaType,
            int TmdbId,
            int MediaStatus,
            bool IsDownloading,
            int? DownloadProgress,
            string? JellyfinMediaId,
            List<int> Seasons,
            string CreatedAt,
            int? RequestedByUserId)>();

        foreach (var el in results.EnumerateArray())
        {
            var reqId = JsonInt(el, "id", 0);
            var reqStatus = Math.Clamp(JsonInt(el, "status", 1), 1, 5);
            var createdAt = JsonStr(el, "createdAt");
            var is4kReq = JsonBool(el, "is4k");

            int? reqById = null;
            if (el.TryGetProperty("requestedBy", out var rbEl) && rbEl.ValueKind == JsonValueKind.Object)
            {
                var parsedRb = JsonInt(rbEl, "id", 0);
                if (parsedRb > 0)
                {
                    reqById = parsedRb;
                }
            }

            if (!callerIsAdmin && (!callerSeerrUserId.HasValue || reqById != callerSeerrUserId.Value))
            {
                continue;
            }

            var mediaType = FirstNonEmpty(JsonStr(el, "type")).ToLowerInvariant();
            var tmdbId = 0;
            var mediaStatus = 2;
            var isDownloading = false;
            int? dlProgress = null;
            string? jfMediaId = null;

            if (el.TryGetProperty("media", out var mediaEl) && mediaEl.ValueKind == JsonValueKind.Object)
            {
                tmdbId = JsonInt(mediaEl, "tmdbId", 0);
                if (string.IsNullOrEmpty(mediaType))
                {
                    mediaType = JsonStr(mediaEl, "mediaType").Trim().ToLowerInvariant();
                }

                var rawSt = is4kReq ? JsonInt(mediaEl, "status4k", JsonInt(mediaEl, "status", 2)) : JsonInt(mediaEl, "status", 2);
                mediaStatus = NormalizeMediaStatus(rawSt);
                (isDownloading, dlProgress) = ExtractDownloadProgress(mediaEl);
                var jfId = FirstNonEmpty(JsonStr(mediaEl, "jellyfinMediaId"), JsonStr(mediaEl, "jellyfinMediaId4k"));
                if (!string.IsNullOrEmpty(jfId))
                {
                    jfMediaId = jfId;
                }

                var inlineTitle = FirstNonEmpty(JsonStr(mediaEl, "title"), JsonStr(mediaEl, "name"));
                if (tmdbId > 0 && !string.IsNullOrEmpty(inlineTitle) && mediaType is "movie" or "tv")
                {
                    var inlinePoster = BuildSafeTmdbImageUrl(JsonStr(mediaEl, "posterPath"), "w342");
                    var inlineBackdrop = BuildSafeTmdbImageUrl(JsonStr(mediaEl, "backdropPath"), "w1280");
                    StoreCachedMediaMeta(mediaType, tmdbId, inlineTitle, string.Empty, inlinePoster, inlineBackdrop, null, false, false);
                }
            }

            if (tmdbId <= 0 || mediaType is not ("movie" or "tv"))
            {
                continue;
            }

            var reqSeasons = new List<int>();
            if (el.TryGetProperty("seasons", out var sArr) && sArr.ValueKind == JsonValueKind.Array)
            {
                foreach (var sEl in sArr.EnumerateArray())
                {
                    var sn = sEl.ValueKind == JsonValueKind.Number
                        ? (sEl.TryGetInt32(out var directSn) ? directSn : 0)
                        : JsonInt(sEl, "seasonNumber", 0);
                    if (sn > 0 && sn <= 200 && !reqSeasons.Contains(sn))
                    {
                        reqSeasons.Add(sn);
                    }
                }

                reqSeasons.Sort();
            }

            parsedRows.Add((reqId, reqStatus, mediaType, tmdbId, mediaStatus, isDownloading, dlProgress, jfMediaId, reqSeasons, createdAt, reqById));
            if (parsedRows.Count >= 18)
            {
                break;
            }
        }

        if (parsedRows.Count == 0)
        {
            return entries;
        }

        var uncachedPairs = parsedRows
            .Select(r => (r.MediaType, r.TmdbId))
            .Distinct()
            .Where(pair =>
            {
                var ck = $"{pair.MediaType}:{pair.TmdbId.ToString(CultureInfo.InvariantCulture)}";
                return !MediaMetaCache.TryGetValue(ck, out var c) || c.ExpiresAtUtc <= DateTime.UtcNow;
            })
            .Take(6)
            .ToList();

        if (uncachedPairs.Count > 0)
        {
            using var metaCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            metaCts.CancelAfter(TimeSpan.FromSeconds(4));
            using var gate = new SemaphoreSlim(6, 6);

            var fetchTasks = uncachedPairs.Select(async pair =>
            {
                var acquired = false;
                try
                {
                    await gate.WaitAsync(metaCts.Token).ConfigureAwait(false);
                    acquired = true;

                    var cacheKey = $"{pair.MediaType}:{pair.TmdbId.ToString(CultureInfo.InvariantCulture)}";
                    if (MediaMetaCache.TryGetValue(cacheKey, out var cached) && cached.ExpiresAtUtc > DateTime.UtcNow)
                    {
                        return;
                    }

                    var metaUrl = $"{baseUrl}/api/v1/{pair.MediaType}/{pair.TmdbId.ToString(CultureInfo.InvariantCulture)}";
                    using var metaResp = await SendSeerrAsync(HttpMethod.Get, metaUrl, apiKey, authCtx?.ApiUserHeader, null, metaCts.Token).ConfigureAwait(false);
                    if (!metaResp.IsSuccessStatusCode)
                    {
                        return;
                    }

                    using var mDoc = JsonDocument.Parse(await metaResp.Content.ReadAsStringAsync(metaCts.Token).ConfigureAwait(false));
                    var mRoot = mDoc.RootElement;
                    var mTitle = FirstNonEmpty(JsonStr(mRoot, "title"), JsonStr(mRoot, "name"), JsonStr(mRoot, "originalTitle"), JsonStr(mRoot, "originalName"));
                    var mDate = FirstNonEmpty(JsonStr(mRoot, "releaseDate"), JsonStr(mRoot, "firstAirDate"));
                    var mYear = mDate.Length >= 4 && int.TryParse(mDate.AsSpan(0, 4), out var yr) && yr >= 1888 && yr <= 2100
                        ? yr.ToString(CultureInfo.InvariantCulture)
                        : string.Empty;
                    var mPoster = BuildSafeTmdbImageUrl(JsonStr(mRoot, "posterPath"), "w342");
                    var mBackdrop = BuildSafeTmdbImageUrl(JsonStr(mRoot, "backdropPath"), "w1280");
                    int? mTvdb = null;
                    if (mRoot.TryGetProperty("externalIds", out var extIds) && extIds.ValueKind == JsonValueKind.Object)
                    {
                        var tvdbVal = JsonInt(extIds, "tvdbId", 0);
                        if (tvdbVal > 0)
                        {
                            mTvdb = tvdbVal;
                        }
                    }

                    StoreCachedMediaMeta(pair.MediaType, pair.TmdbId, mTitle, mYear, mPoster, mBackdrop, mTvdb, JsonBool(mRoot, "adult"), HasMatureDetailGenres(mRoot));
                }
                catch
                {
                }
                finally
                {
                    if (acquired)
                    {
                        gate.Release();
                    }
                }
            });

            await Task.WhenAll(fetchTasks).ConfigureAwait(false);
        }

        foreach (var row in parsedRows)
        {
            var cacheKey = $"{row.MediaType}:{row.TmdbId.ToString(CultureInfo.InvariantCulture)}";
            MediaMetaCache.TryGetValue(cacheKey, out var meta);
            if (meta != null && (meta.IsAdult || (isKidsProfile && meta.IsMatureForKids)))
            {
                continue;
            }

            var title = meta != null && !string.IsNullOrEmpty(meta.Title)
                ? meta.Title
                : $"{(row.MediaType == "tv" ? "Series" : "Movie")} #{row.TmdbId.ToString(CultureInfo.InvariantCulture)}";
            var year = meta?.Year ?? string.Empty;
            var posterUrl = meta?.PosterUrl ?? string.Empty;
            var backdropUrl = meta?.BackdropUrl ?? string.Empty;

            string statusKey;
            string statusLabel;
            if (row.RequestStatus == 3)
            {
                statusKey = "declined";
                statusLabel = "Declined";
            }
            else if (row.RequestStatus == 4)
            {
                statusKey = "failed";
                statusLabel = "Failed";
            }
            else if (row.MediaStatus == 5)
            {
                statusKey = "available";
                statusLabel = "Available";
            }
            else if (row.MediaStatus == 4)
            {
                statusKey = "partial";
                statusLabel = "Partially Available";
            }
            else if (row.IsDownloading)
            {
                statusKey = "downloading";
                statusLabel = row.DownloadProgress.HasValue && row.DownloadProgress.Value > 0
                    ? $"Downloading · {row.DownloadProgress.Value}%"
                    : "Downloading";
            }
            else if (row.RequestStatus == 1)
            {
                statusKey = "pending";
                statusLabel = "Pending Approval";
            }
            else if (row.MediaStatus == 3)
            {
                statusKey = "processing";
                statusLabel = "Processing";
            }
            else
            {
                statusKey = "approved";
                statusLabel = "Approved · Queued";
            }

            var canCancelRow = callerIsAdmin
                || (row.RequestStatus == 1 && callerSeerrUserId.HasValue && row.RequestedByUserId == callerSeerrUserId.Value);

            entries.Add(new SeerrRequestEntry(
                RequestId: row.RequestId,
                TmdbId: row.TmdbId,
                MediaType: row.MediaType,
                Title: title,
                Year: year,
                PosterUrl: posterUrl,
                BackdropUrl: backdropUrl,
                RequestStatus: row.RequestStatus,
                MediaStatus: row.MediaStatus,
                StatusKey: statusKey,
                StatusLabel: statusLabel,
                DownloadProgress: row.IsDownloading ? row.DownloadProgress : null,
                Seasons: row.Seasons,
                CreatedAt: row.CreatedAt,
                JellyfinMediaId: row.JellyfinMediaId,
                RequestedByUserId: row.RequestedByUserId,
                CanCancel: canCancelRow));
        }

        PruneBoundedSeerrCache(RecentRequestsCache, 128, v => v.ExpiresAtUtc);
        RecentRequestsCache[reqCacheKey] = new CachedRequestsResult(entries, DateTime.UtcNow.AddSeconds(15));
        return entries;
    }

    public static async Task<SeerrSubmitResult> SubmitRequestAsync(
        PluginConfiguration config,
        int tmdbId,
        string mediaType,
        List<int>? requestedSeasons,
        bool? requestedIs4k,
        int? requestedServerId,
        StreamFlixProfileConfig? callerProfile,
        string? callerEmail,
        bool callerIsAdmin = false,
        CancellationToken cancellationToken = default)
    {
        if (tmdbId <= 0)
        {
            throw new InvalidOperationException("Invalid media identifier.");
        }

        var cleanType = (mediaType ?? string.Empty).Trim().ToLowerInvariant();
        if (cleanType is not ("movie" or "tv"))
        {
            throw new InvalidOperationException("Media type must be 'movie' or 'tv'.");
        }

        if (!callerIsAdmin)
        {
            requestedServerId = null;
        }

        var baseUrl = NormalizeBaseUrl(config.SeerrUrl);
        var apiKey = config.SeerrApiKey.Trim();
        await ValidateSafeSeerrBaseUrlAsync(baseUrl, cancellationToken).ConfigureAwait(false);
        var authCtx = await ResolveApiAuthContextAsync(baseUrl, apiKey, cancellationToken).ConfigureAwait(false);

        // 1. Inspect available Radarr / Sonarr servers in Seerr so un-defaulted or 4K-only setups ALWAYS work!
        var servers = await GetServiceServersAsync(baseUrl, apiKey, authCtx?.ApiUserHeader, cleanType, cancellationToken).ConfigureAwait(false);
        SeerrServiceServer? chosenServer = null;
        if (callerIsAdmin && requestedServerId.HasValue && requestedServerId.Value >= 0)
        {
            chosenServer = servers.FirstOrDefault(s => s.Id == requestedServerId.Value);
        }

        bool effectiveIs4k;
        if (chosenServer != null)
        {
            effectiveIs4k = chosenServer.Is4k;
        }
        else if (requestedIs4k.HasValue)
        {
            effectiveIs4k = requestedIs4k.Value;
            chosenServer = servers.FirstOrDefault(s => s.Is4k == effectiveIs4k && s.IsDefault)
                ?? servers.FirstOrDefault(s => s.Is4k == effectiveIs4k);
        }
        else
        {
            var stdDefault = servers.FirstOrDefault(s => !s.Is4k && s.IsDefault) ?? servers.FirstOrDefault(s => !s.Is4k);
            if (stdDefault != null)
            {
                effectiveIs4k = false;
                chosenServer = stdDefault;
            }
            else
            {
                var only4k = servers.FirstOrDefault(s => s.Is4k && s.IsDefault) ?? servers.FirstOrDefault(s => s.Is4k);
                effectiveIs4k = only4k != null;
                chosenServer = only4k;
            }
        }

        // Only attach explicit serverId/profileId/rootFolder for administrators (or when Seerr has NO default server marked for an admin submission).
        var tierHasDefault = servers.Any(s => s.Is4k == effectiveIs4k && s.IsDefault);
        var attachExplicitService = callerIsAdmin && chosenServer != null && (requestedServerId.HasValue || !tierHasDefault);

        // 2. Resolve the requesting household profile's imported Seerr User ID and enforce Seerr user permissions & quotas!
        int? targetSeerrUserId = await ResolveMatchingSeerrUserIdAsync(
            baseUrl,
            apiKey,
            authCtx?.ApiUserHeader,
            authCtx?.AdminUserId,
            callerProfile,
            callerEmail,
            callerIsAdmin,
            cancellationToken).ConfigureAwait(false);

        if (!callerIsAdmin)
        {
            if (!targetSeerrUserId.HasValue || (authCtx != null && targetSeerrUserId.Value == authCtx.AdminUserId))
            {
                throw new UnauthorizedAccessException("Your Jellyfin account has not been imported into Seerr yet. Ask an administrator to import users in Seerr → Users.");
            }
        }
        else if (targetSeerrUserId.HasValue && authCtx != null && targetSeerrUserId.Value == authCtx.AdminUserId)
        {
            targetSeerrUserId = null;
        }

        // 3. For TV shows, resolve unrequested aired seasons & tvdbId cleanly
        List<int>? finalSeasons = null;
        int? tvdbId = null;
        if (cleanType == "tv")
        {
            var partialEnabled = await GetPublicSettingsAsync(baseUrl, apiKey, authCtx?.ApiUserHeader, cancellationToken).ConfigureAwait(false);
            var seasons = (requestedSeasons ?? new List<int>())
                .Where(s => s > 0 && s <= 200)
                .Distinct()
                .OrderBy(s => s)
                .ToList();

            var metaKey = $"tv:{tmdbId.ToString(CultureInfo.InvariantCulture)}";
            MediaMetaCache.TryGetValue(metaKey, out var cachedMeta);
            tvdbId = cachedMeta?.TvdbId;

            if (seasons.Count == 0 || !partialEnabled || !tvdbId.HasValue)
            {
                try
                {
                    using var tvCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                    tvCts.CancelAfter(TimeSpan.FromSeconds(8));
                    var tvDetail = await GetMediaDetailsAsync(config, "tv", tmdbId, tvCts.Token).ConfigureAwait(false);
                    if (tvDetail.TvdbId.HasValue && tvDetail.TvdbId.Value > 0)
                    {
                        tvdbId = tvDetail.TvdbId;
                    }

                    if (seasons.Count == 0 || !partialEnabled)
                    {
                        var airedRequestable = tvDetail.Seasons
                            .Where(s => s.EpisodeCount > 0 && s.Status is 1 or 4)
                            .Select(s => s.SeasonNumber)
                            .ToList();
                        if (airedRequestable.Count == 0)
                        {
                            airedRequestable = tvDetail.Seasons
                                .Where(s => s.Status is 1 or 4)
                                .Select(s => s.SeasonNumber)
                                .ToList();
                        }

                        if (airedRequestable.Count == 0 && tvDetail.Seasons.Count > 0)
                        {
                            airedRequestable = tvDetail.Seasons
                                .Where(s => s.Status != 5)
                                .Select(s => s.SeasonNumber)
                                .ToList();
                        }

                        if (airedRequestable.Count > 0)
                        {
                            seasons = airedRequestable;
                        }
                    }
                }
                catch
                {
                }
            }

            if (seasons.Count == 0)
            {
                seasons.Add(1);
            }

            finalSeasons = seasons;
        }

        string BuildRequestBodyJson(int? forUserId)
        {
            var dict = new Dictionary<string, object>
            {
                ["mediaType"] = cleanType,
                ["mediaId"] = tmdbId,
                ["is4k"] = effectiveIs4k,
            };

            if (cleanType == "tv" && finalSeasons != null)
            {
                dict["seasons"] = finalSeasons;
                if (tvdbId.HasValue && tvdbId.Value > 0)
                {
                    dict["tvdbId"] = tvdbId.Value;
                }
            }

            if (attachExplicitService && chosenServer != null)
            {
                dict["serverId"] = chosenServer.Id;
                if (chosenServer.ActiveProfileId > 0)
                {
                    dict["profileId"] = chosenServer.ActiveProfileId;
                }

                if (!string.IsNullOrWhiteSpace(chosenServer.ActiveDirectory))
                {
                    dict["rootFolder"] = chosenServer.ActiveDirectory;
                }
            }

            if (forUserId.HasValue && forUserId.Value > 0)
            {
                dict["userId"] = forUserId.Value;
            }

            return JsonSerializer.Serialize(dict);
        }

        // Authenticate as the target Seerr user via X-Api-User for non-admin callers so Seerr enforces their REQUEST permission, quotas, and AUTO_APPROVE policy.
        var submitApiUserHeader = !callerIsAdmin && targetSeerrUserId.HasValue
            ? targetSeerrUserId.Value.ToString(CultureInfo.InvariantCulture)
            : authCtx?.ApiUserHeader;
        var payloadJson = BuildRequestBodyJson(callerIsAdmin ? targetSeerrUserId : null);

        using var resp = await SendSeerrWithCircuitBreakerAsync(
            HttpMethod.Post,
            baseUrl + "/api/v1/request",
            baseUrl,
            apiKey,
            submitApiUserHeader,
            payloadJson,
            cancellationToken).ConfigureAwait(false);

        var respBody = await resp.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);

        SearchCache.Clear();
        DiscoverCache.Clear();
        RecentRequestsCache.Clear();

        if ((int)resp.StatusCode == 409)
        {
            return new SeerrSubmitResult(true, null, 2, "Requested", "This title has already been requested in Seerr.");
        }

        if ((int)resp.StatusCode == 202)
        {
            var note = ExtractSeerrError(respBody) ?? "All available seasons are already requested or in your library.";
            return new SeerrSubmitResult(true, null, 2, "Requested", note);
        }

        if ((int)resp.StatusCode is 401 or 403)
        {
            var permErr = ExtractSeerrError(respBody) ?? "You do not have permission or remaining quota in Seerr to submit this request.";
            throw new UnauthorizedAccessException(permErr);
        }

        if (!resp.IsSuccessStatusCode)
        {
            var errMsg = ExtractSeerrError(respBody) ?? $"Seerr returned HTTP {(int)resp.StatusCode}.";
            throw new InvalidOperationException(errMsg);
        }

        int? createdReqId = null;
        var reqStatus = 2; // 1=PENDING, 2=APPROVED
        var newMediaStatus = 2;
        try
        {
            using var doc = JsonDocument.Parse(respBody);
            var root = doc.RootElement;

            // Guard against misconfigured reverse proxies that turned POST /api/v1/request into GET /api/v1/request
            if (root.TryGetProperty("results", out _) && !root.TryGetProperty("id", out _))
            {
                throw new InvalidOperationException("Seerr URL redirected POST to GET — update your Seerr URL in StreamFlix settings to the direct https:// or http://ip:port address.");
            }

            var parsedId = JsonInt(root, "id", 0);
            if (parsedId > 0)
            {
                createdReqId = parsedId;
            }

            reqStatus = JsonInt(root, "status", 2);
            if (root.TryGetProperty("media", out var mediaEl) && mediaEl.ValueKind == JsonValueKind.Object)
            {
                var rawMSt = effectiveIs4k
                    ? JsonInt(mediaEl, "status4k", JsonInt(mediaEl, "status", 2))
                    : JsonInt(mediaEl, "status", 2);
                newMediaStatus = Math.Clamp(NormalizeMediaStatus(rawMSt), 2, 5);
            }
        }
        catch (InvalidOperationException)
        {
            throw;
        }
        catch
        {
        }

        var statusLabel = reqStatus == 1
            ? "Pending Approval"
            : (newMediaStatus >= 3 ? "Processing" : "Requested");
        var toastMsg = reqStatus == 1
            ? "Request submitted (awaiting approval in Seerr)!"
            : "Request approved & sent to Seerr!";

        return new SeerrSubmitResult(true, createdReqId, newMediaStatus, statusLabel, toastMsg);
    }

    public static async Task<(bool Ok, string Message)> CancelRequestAsync(
        PluginConfiguration config,
        int requestId,
        bool callerIsAdmin = true,
        StreamFlixProfileConfig? callerProfile = null,
        string? callerEmail = null,
        CancellationToken cancellationToken = default)
    {
        if (requestId <= 0)
        {
            throw new InvalidOperationException("Invalid request ID.");
        }

        var baseUrl = NormalizeBaseUrl(config.SeerrUrl);
        var apiKey = config.SeerrApiKey.Trim();
        await ValidateSafeSeerrBaseUrlAsync(baseUrl, cancellationToken).ConfigureAwait(false);
        var authCtx = await ResolveApiAuthContextAsync(baseUrl, apiKey, cancellationToken).ConfigureAwait(false);

        var deleteApiUserHeader = authCtx?.ApiUserHeader;
        if (!callerIsAdmin)
        {
            var callerSeerrUserId = await ResolveMatchingSeerrUserIdAsync(
                baseUrl,
                apiKey,
                authCtx?.ApiUserHeader,
                authCtx?.AdminUserId,
                callerProfile,
                callerEmail,
                callerIsAdmin: false,
                cancellationToken).ConfigureAwait(false);
            if (!callerSeerrUserId.HasValue)
            {
                throw new UnauthorizedAccessException("You can only cancel media requests submitted by your own account.");
            }

            using (var inspectResp = await SendSeerrWithCircuitBreakerAsync(
                HttpMethod.Get,
                $"{baseUrl}/api/v1/request/{requestId.ToString(CultureInfo.InvariantCulture)}",
                baseUrl,
                apiKey,
                authCtx?.ApiUserHeader,
                null,
                cancellationToken).ConfigureAwait(false))
            {
                if ((int)inspectResp.StatusCode == 404)
                {
                    return (true, "Request was already removed.");
                }

                if (!inspectResp.IsSuccessStatusCode)
                {
                    throw new InvalidOperationException($"Could not inspect request in Seerr (HTTP {(int)inspectResp.StatusCode}).");
                }

                var inspectRaw = await inspectResp.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
                using var inspectDoc = JsonDocument.Parse(inspectRaw);
                var inspectRoot = inspectDoc.RootElement;
                var reqStatus = JsonInt(inspectRoot, "status", 0);
                var reqById = inspectRoot.TryGetProperty("requestedBy", out var rbEl) && rbEl.ValueKind == JsonValueKind.Object
                    ? JsonInt(rbEl, "id", 0)
                    : 0;

                if (reqById <= 0 || reqById != callerSeerrUserId.Value)
                {
                    throw new UnauthorizedAccessException("You can only cancel media requests that you submitted.");
                }

                if (reqStatus != 1)
                {
                    throw new UnauthorizedAccessException("Only pending requests can be canceled by non-administrators.");
                }
            }

            deleteApiUserHeader = callerSeerrUserId.Value.ToString(CultureInfo.InvariantCulture);
        }

        using var resp = await SendSeerrWithCircuitBreakerAsync(
            HttpMethod.Delete,
            $"{baseUrl}/api/v1/request/{requestId.ToString(CultureInfo.InvariantCulture)}",
            baseUrl,
            apiKey,
            deleteApiUserHeader,
            null,
            cancellationToken).ConfigureAwait(false);

        SearchCache.Clear();
        DiscoverCache.Clear();
        RecentRequestsCache.Clear();

        if ((int)resp.StatusCode == 404)
        {
            return (true, "Request was already removed.");
        }

        if ((int)resp.StatusCode is 401 or 403)
        {
            var body = await resp.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            throw new UnauthorizedAccessException(ExtractSeerrError(body) ?? "You do not have permission to cancel this request.");
        }

        if (!resp.IsSuccessStatusCode)
        {
            var body = await resp.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            throw new InvalidOperationException(ExtractSeerrError(body) ?? $"Could not cancel request (HTTP {(int)resp.StatusCode}).");
        }

        return (true, "Request canceled.");
    }

    private static async Task<CachedApiAuthContext?> ResolveApiAuthContextAsync(
        string baseUrl,
        string apiKey,
        CancellationToken cancellationToken)
    {
        var cacheKey = $"{baseUrl}|{apiKey.GetHashCode(StringComparison.Ordinal)}";
        if (ApiAuthCache.TryGetValue(cacheKey, out var cached) && cached.ExpiresAtUtc > DateTime.UtcNow)
        {
            return cached.Verified ? cached : null;
        }

        // 1. Standard check without X-Api-User (works when Seerr user #1 exists)
        using (var meResp = await SendSeerrAsync(HttpMethod.Get, baseUrl + "/api/v1/auth/me", apiKey, null, null, cancellationToken).ConfigureAwait(false))
        {
            if (meResp.IsSuccessStatusCode)
            {
                var adminId = 1;
                try
                {
                    using var doc = JsonDocument.Parse(await meResp.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false));
                    adminId = Math.Max(1, JsonInt(doc.RootElement, "id", 1));
                }
                catch
                {
                }

                var okCtx = new CachedApiAuthContext(null, adminId, DateTime.UtcNow.AddMinutes(15));
                PruneBoundedSeerrCache(ApiAuthCache, 32, v => v.ExpiresAtUtc);
                ApiAuthCache[cacheKey] = okCtx;
                return okCtx;
            }
        }

        // 2. Recovery when initial Seerr setup user #1 was deleted: query /api/v1/user once to locate an admin ID, then fall back to a brief bounded probe.
        try
        {
            using var usersCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            usersCts.CancelAfter(TimeSpan.FromSeconds(4));
            using var usersResp = await SendSeerrAsync(HttpMethod.Get, baseUrl + "/api/v1/user?take=100&skip=0", apiKey, null, null, usersCts.Token).ConfigureAwait(false);
            if (usersResp.IsSuccessStatusCode)
            {
                using var uDoc = JsonDocument.Parse(await usersResp.Content.ReadAsStringAsync(usersCts.Token).ConfigureAwait(false));
                if (uDoc.RootElement.TryGetProperty("results", out var uResults) && uResults.ValueKind == JsonValueKind.Array)
                {
                    foreach (var uEl in uResults.EnumerateArray())
                    {
                        var uid = JsonInt(uEl, "id", 0);
                        var uPerms = JsonInt(uEl, "permissions", 0);
                        if (uid > 0 && (uPerms & 2) != 0)
                        {
                            var headerVal = uid.ToString(CultureInfo.InvariantCulture);
                            var recoveredFromList = new CachedApiAuthContext(headerVal, uid, DateTime.UtcNow.AddMinutes(15));
                            PruneBoundedSeerrCache(ApiAuthCache, 32, v => v.ExpiresAtUtc);
                            ApiAuthCache[cacheKey] = recoveredFromList;
                            return recoveredFromList;
                        }
                    }
                }
            }
        }
        catch
        {
        }

        for (var candidateId = 2; candidateId <= 6; candidateId++)
        {
            var headerVal = candidateId.ToString(CultureInfo.InvariantCulture);
            try
            {
                using var probeCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                probeCts.CancelAfter(TimeSpan.FromSeconds(2));
                using var probeResp = await SendSeerrAsync(HttpMethod.Get, baseUrl + "/api/v1/auth/me", apiKey, headerVal, null, probeCts.Token).ConfigureAwait(false);
                if (!probeResp.IsSuccessStatusCode)
                {
                    continue;
                }

                using var doc = JsonDocument.Parse(await probeResp.Content.ReadAsStringAsync(probeCts.Token).ConfigureAwait(false));
                var foundId = JsonInt(doc.RootElement, "id", candidateId);
                var perms = JsonInt(doc.RootElement, "permissions", 0);
                if ((perms & 2) != 0 || candidateId == 2)
                {
                    var recovered = new CachedApiAuthContext(headerVal, foundId, DateTime.UtcNow.AddMinutes(15));
                    PruneBoundedSeerrCache(ApiAuthCache, 32, v => v.ExpiresAtUtc);
                    ApiAuthCache[cacheKey] = recovered;
                    return recovered;
                }
            }
            catch
            {
            }
        }

        var unverifiedFallback = new CachedApiAuthContext(null, 1, DateTime.UtcNow.AddMinutes(1), Verified: false);
        PruneBoundedSeerrCache(ApiAuthCache, 32, v => v.ExpiresAtUtc);
        ApiAuthCache[cacheKey] = unverifiedFallback;
        return null;
    }

    private static async Task<List<SeerrServiceServer>> GetServiceServersAsync(
        string baseUrl,
        string apiKey,
        string? apiUserHeader,
        string mediaType,
        CancellationToken cancellationToken)
    {
        var serviceKind = mediaType == "tv" ? "sonarr" : "radarr";
        var cacheKey = $"{baseUrl}|{serviceKind}";
        if (ServersCache.TryGetValue(cacheKey, out var cached) && cached.ExpiresAtUtc > DateTime.UtcNow)
        {
            return cached.Servers;
        }

        var list = new List<SeerrServiceServer>();
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            cts.CancelAfter(TimeSpan.FromSeconds(4));
            using var resp = await SendSeerrAsync(HttpMethod.Get, $"{baseUrl}/api/v1/service/{serviceKind}", apiKey, apiUserHeader, null, cts.Token).ConfigureAwait(false);
            if (resp.IsSuccessStatusCode)
            {
                using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(cts.Token).ConfigureAwait(false));
                if (doc.RootElement.ValueKind == JsonValueKind.Array)
                {
                    foreach (var el in doc.RootElement.EnumerateArray())
                    {
                        var id = JsonInt(el, "id", -1);
                        if (id < 0)
                        {
                            continue;
                        }

                        var name = FirstNonEmpty(JsonStr(el, "name"), serviceKind == "sonarr" ? "Sonarr" : "Radarr");
                        var is4k = JsonBool(el, "is4k");
                        var isDefault = JsonBool(el, "isDefault");
                        var activeProfileId = JsonInt(el, "activeProfileId", 0);
                        var activeDir = JsonStr(el, "activeDirectory").Trim();
                        list.Add(new SeerrServiceServer(id, name, is4k, isDefault, activeProfileId, activeDir));
                    }
                }
            }
        }
        catch
        {
        }

        PruneBoundedSeerrCache(ServersCache, 32, v => v.ExpiresAtUtc);
        ServersCache[cacheKey] = new CachedServiceServers(list, DateTime.UtcNow.AddMinutes(2));
        return list;
    }

    private static async Task<bool> GetPublicSettingsAsync(
        string baseUrl,
        string apiKey,
        string? apiUserHeader,
        CancellationToken cancellationToken)
    {
        if (PublicSettingsCache.TryGetValue(baseUrl, out var cached) && cached.ExpiresAtUtc > DateTime.UtcNow)
        {
            return cached.PartialRequestsEnabled;
        }

        var partialEnabled = true;
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            cts.CancelAfter(TimeSpan.FromSeconds(3));
            using var resp = await SendSeerrAsync(HttpMethod.Get, baseUrl + "/api/v1/settings/public", apiKey, apiUserHeader, null, cts.Token).ConfigureAwait(false);
            if (resp.IsSuccessStatusCode)
            {
                using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(cts.Token).ConfigureAwait(false));
                if (doc.RootElement.TryGetProperty("partialRequestsEnabled", out var prop)
                    && (prop.ValueKind == JsonValueKind.True || prop.ValueKind == JsonValueKind.False))
                {
                    partialEnabled = prop.GetBoolean();
                }
            }
        }
        catch
        {
        }

        PruneBoundedSeerrCache(PublicSettingsCache, 32, v => v.ExpiresAtUtc);
        PublicSettingsCache[baseUrl] = new CachedPublicSettings(partialEnabled, DateTime.UtcNow.AddMinutes(5));
        return partialEnabled;
    }

    private static async Task<int?> ResolveMatchingSeerrUserIdAsync(
        string baseUrl,
        string apiKey,
        string? apiUserHeader,
        int? adminUserId,
        StreamFlixProfileConfig? profile,
        string? callerEmail,
        bool callerIsAdmin,
        CancellationToken cancellationToken)
    {
        if (profile == null && string.IsNullOrWhiteSpace(callerEmail))
        {
            return null;
        }

        var users = await GetSeerrUsersCachedAsync(baseUrl, apiKey, apiUserHeader, cancellationToken).ConfigureAwait(false);
        if (users.Count == 0)
        {
            return null;
        }

        bool IsEligibleUser(SeerrUserSummary u)
        {
            if (callerIsAdmin)
            {
                return true;
            }

            // Seerr Permission.ADMIN == 2; non-admin Jellyfin callers may never map onto a Seerr administrator account.
            if ((u.Permissions & 2) != 0)
            {
                return false;
            }

            if (adminUserId.HasValue && u.Id == adminUserId.Value)
            {
                return false;
            }

            return true;
        }

        var jfNorm = NormalizeHexGuid(profile?.JellyfinUserId);
        if (!string.IsNullOrEmpty(jfNorm))
        {
            var byJf = users.FirstOrDefault(u => string.Equals(u.JellyfinUserIdNorm, jfNorm, StringComparison.OrdinalIgnoreCase));
            if (byJf != null)
            {
                return IsEligibleUser(byJf) ? byJf.Id : null;
            }
        }

        if (!string.IsNullOrEmpty(jfNorm) && !string.IsNullOrWhiteSpace(profile?.JellyfinUsername))
        {
            var verifiedJfUsername = profile!.JellyfinUsername.Trim();
            var byVerifiedUsername = users.FirstOrDefault(u =>
                string.IsNullOrEmpty(u.JellyfinUserIdNorm)
                && string.Equals(u.Username, verifiedJfUsername, StringComparison.OrdinalIgnoreCase));
            if (byVerifiedUsername != null)
            {
                return IsEligibleUser(byVerifiedUsername) ? byVerifiedUsername.Id : null;
            }
        }

        var verifiedEmail = (callerEmail ?? string.Empty).Trim().ToLowerInvariant();
        if (!string.IsNullOrEmpty(verifiedEmail))
        {
            var byEmail = users.FirstOrDefault(u => string.Equals(u.Email, verifiedEmail, StringComparison.OrdinalIgnoreCase));
            if (byEmail != null)
            {
                return IsEligibleUser(byEmail) ? byEmail.Id : null;
            }
        }

        return null;
    }

    private static async Task<List<SeerrUserSummary>> GetSeerrUsersCachedAsync(
        string baseUrl,
        string apiKey,
        string? apiUserHeader,
        CancellationToken cancellationToken)
    {
        if (UsersCache.TryGetValue(baseUrl, out var cached) && cached.ExpiresAtUtc > DateTime.UtcNow)
        {
            return cached.Users;
        }

        var list = new List<SeerrUserSummary>();
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            cts.CancelAfter(TimeSpan.FromSeconds(4));
            using var resp = await SendSeerrAsync(HttpMethod.Get, baseUrl + "/api/v1/user?take=100&skip=0", apiKey, apiUserHeader, null, cts.Token).ConfigureAwait(false);
            if (resp.IsSuccessStatusCode)
            {
                using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(cts.Token).ConfigureAwait(false));
                if (doc.RootElement.TryGetProperty("results", out var results) && results.ValueKind == JsonValueKind.Array)
                {
                    foreach (var uEl in results.EnumerateArray())
                    {
                        var id = JsonInt(uEl, "id", 0);
                        if (id <= 0)
                        {
                            continue;
                        }

                        var jfId = NormalizeHexGuid(JsonStr(uEl, "jellyfinUserId"));
                        var uname = FirstNonEmpty(JsonStr(uEl, "jellyfinUsername"), JsonStr(uEl, "username"), JsonStr(uEl, "displayName"));
                        var email = JsonStr(uEl, "email").Trim();
                        var perms = JsonInt(uEl, "permissions", 0);
                        list.Add(new SeerrUserSummary(id, jfId, uname, email, perms));
                    }
                }
            }
        }
        catch
        {
        }

        PruneBoundedSeerrCache(UsersCache, 32, v => v.ExpiresAtUtc);
        UsersCache[baseUrl] = new CachedSeerrUsers(list, DateTime.UtcNow.AddMinutes(5));
        return list;
    }
}
