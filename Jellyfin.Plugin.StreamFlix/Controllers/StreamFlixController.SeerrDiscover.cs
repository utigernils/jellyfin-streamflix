using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Mime;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.StreamFlix.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.StreamFlix.Controllers;

// Seerr Discover rows (Trending / Popular Movies / Popular Series) for the home screen
public partial class StreamFlixController
{
    [HttpGet("Seerr/Discover")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    public async Task<ActionResult<object>> DiscoverSeerr(
        [FromQuery] string? categories = null,
        [FromQuery] string? profileId = null)
    {
        SetNoStoreSecurityHeaders();
        var config = Config;
        if (!config.EnableSeerrDiscoverRows)
        {
            return Ok(new { enabled = false, rows = Array.Empty<object>() });
        }

        var caller = await GetCallerAsync(config).ConfigureAwait(false);
        var (allowed, isKids, resolvedProfile, denyReason) = await EvaluateSeerrPermissionAsync(config, caller, profileId).ConfigureAwait(false);
        if (!allowed)
        {
            return StatusCode(403, new { code = "seerr_forbidden", message = denyReason });
        }

        var requested = (categories ?? string.Empty)
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(StreamFlixSeerrService.NormalizeDiscoverCategory)
            .Where(c => c != null)
            .Select(c => c!)
            .Distinct(StringComparer.Ordinal)
            .ToList();
        if (requested.Count == 0)
        {
            requested = StreamFlixSeerrService.DiscoverCategoryIds.ToList();
        }

        using var cts = CancellationTokenSource.CreateLinkedTokenSource(HttpContext.RequestAborted);
        cts.CancelAfter(TimeSpan.FromSeconds(12));

        async Task<(string Category, List<StreamFlixSeerrService.SeerrMediaItem> Items, string? Error)> LoadRowAsync(string category)
        {
            try
            {
                var rowItems = await StreamFlixSeerrService.DiscoverAsync(config, category, isKids, cts.Token).ConfigureAwait(false);
                return (category, rowItems, null);
            }
            catch (OperationCanceledException) when (!HttpContext.RequestAborted.IsCancellationRequested)
            {
                return (category, new List<StreamFlixSeerrService.SeerrMediaItem>(), "seerr_timeout");
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "StreamFlix: Seerr discover row '{Category}' failed.", category);
                return (category, new List<StreamFlixSeerrService.SeerrMediaItem>(), "seerr_unreachable");
            }
        }

        (string Category, List<StreamFlixSeerrService.SeerrMediaItem> Items, string? Error)[] loaded;
        try
        {
            loaded = await Task.WhenAll(requested.Select(LoadRowAsync)).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            return Ok(new { enabled = true, rows = Array.Empty<object>() });
        }

        return Ok(new
        {
            enabled = true,
            rows = loaded.Select(r => new
            {
                category = r.Category,
                error = r.Error,
                results = r.Items.Select(i => new
                {
                    tmdbId = i.TmdbId,
                    mediaType = i.MediaType,
                    title = i.Title,
                    year = i.Year,
                    overview = i.Overview,
                    rating = i.Rating,
                    posterUrl = i.PosterUrl,
                    backdropUrl = i.BackdropUrl,
                    mediaStatus = i.MediaStatus,
                    statusLabel = i.StatusLabel,
                    downloadProgress = i.DownloadProgress,
                    jellyfinMediaId = VerifyLocalJellyfinMediaId(i.JellyfinMediaId, caller, resolvedProfile),
                }).ToList(),
            }).ToList(),
        });
    }
}
