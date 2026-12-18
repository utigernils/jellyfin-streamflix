/* StreamFlix Client (08/14) — Cinema Hub, Hero Billboard, Top 10 & Live Search */
    /* ----------------------------------------------------------------------
       6. FULL STREAMFLIX CINEMA HUB (Hero Billboard, Live Search, Top 10 & Carousels)
       ---------------------------------------------------------------------- */
    function isOnHomeRoute() {
        var h = (window.location.hash || '').toLowerCase();
        return h === '' || h === '#' || h === '#/' || h === '#!/' || h.indexOf('#/home') === 0 || h.indexOf('#!/home') === 0 || h.indexOf('#/index') === 0 || h.indexOf('#!/index') === 0;
    }

    function getJellyfinAuthContext() {
        var ac = typeof resolveActiveApiClient === 'function' ? resolveActiveApiClient() : window.ApiClient;
        var userId = (state.activeProfile && state.activeProfile.jellyfinUserId)
            || getActiveUserId()
            || (ac && typeof ac.getCurrentUserId === 'function' ? ac.getCurrentUserId() : null);
        var token = (state.activeProfile && state.activeProfile.accessToken)
            || getActiveToken()
            || (ac && typeof ac.accessToken === 'function' ? ac.accessToken() : null);
        return { userId: userId, token: token };
    }

    function getItemBackdropUrl(item, maxWidth) {
        if (!item) {
            return '';
        }
        var w = maxWidth || 1280;
        if (item.BackdropImageTags && item.BackdropImageTags.length > 0) {
            return apiBase() + '/Items/' + encodeURIComponent(item.Id) + '/Images/Backdrop/0?maxWidth=' + w + '&quality=85';
        }
        if (item.Type === 'TvChannel' && item.CurrentProgram && item.CurrentProgram.Id) {
            var cp = item.CurrentProgram;
            if (cp.BackdropImageTags && cp.BackdropImageTags.length > 0) {
                return apiBase() + '/Items/' + encodeURIComponent(cp.Id) + '/Images/Backdrop/0?maxWidth=' + w + '&quality=85';
            }
            if (cp.ImageTags && cp.ImageTags.Thumb) {
                return apiBase() + '/Items/' + encodeURIComponent(cp.Id) + '/Images/Thumb?maxWidth=' + w + '&quality=85';
            }
            if (cp.ImageTags && cp.ImageTags.Primary) {
                return apiBase() + '/Items/' + encodeURIComponent(cp.Id) + '/Images/Primary?maxWidth=' + w + '&quality=85';
            }
        }
        if (item.ParentBackdropItemId && (!item.ParentBackdropImageTags || item.ParentBackdropImageTags.length > 0)) {
            return apiBase() + '/Items/' + encodeURIComponent(item.ParentBackdropItemId) + '/Images/Backdrop/0?maxWidth=' + w + '&quality=85';
        }
        if ((item.Type === 'Episode' || item.Type === 'Program') && item.ImageTags && item.ImageTags.Primary) {
            return apiBase() + '/Items/' + encodeURIComponent(item.Id) + '/Images/Primary?maxWidth=' + w + '&quality=85';
        }
        if (item.ImageTags && item.ImageTags.Thumb) {
            return apiBase() + '/Items/' + encodeURIComponent(item.Id) + '/Images/Thumb?maxWidth=' + w + '&quality=85';
        }
        if (item.SeriesId) {
            return apiBase() + '/Items/' + encodeURIComponent(item.SeriesId) + '/Images/Backdrop/0?maxWidth=' + w + '&quality=85';
        }
        if (item.Type === 'Program' && item.ChannelId) {
            return apiBase() + '/Items/' + encodeURIComponent(item.ChannelId) + '/Images/Primary?maxWidth=' + w + '&quality=85';
        }
        return apiBase() + '/Items/' + encodeURIComponent(item.Id) + '/Images/Primary?maxWidth=' + w + '&quality=85';
    }

    function getItemPosterUrl(item, maxWidth) {
        if (!item || !item.Id) {
            return '';
        }
        if (item.ImageTags && typeof item.ImageTags === 'object') {
            var isEp = item.Type === 'Episode' && Boolean(item.SeriesId);
            var hasTag = isEp
                ? Boolean(item.SeriesPrimaryImageTag || item.ImageTags.Primary || item.ImageTags.Thumb)
                : Boolean(item.ImageTags.Primary || item.ImageTags.Thumb || (Array.isArray(item.BackdropImageTags) && item.BackdropImageTags.length > 0));
            if (!hasTag) {
                return '';
            }
            if (!isEp && !item.ImageTags.Primary && item.ImageTags.Thumb) {
                return apiBase() + '/Items/' + encodeURIComponent(item.Id) + '/Images/Thumb?maxWidth=' + (maxWidth || 420) + '&quality=85';
            }
            if (!isEp && !item.ImageTags.Primary && Array.isArray(item.BackdropImageTags) && item.BackdropImageTags.length > 0) {
                return apiBase() + '/Items/' + encodeURIComponent(item.Id) + '/Images/Backdrop/0?maxWidth=' + (maxWidth || 420) + '&quality=85';
            }
        }
        var w = maxWidth || 420;
        var targetId = (item.Type === 'Episode' && item.SeriesId) ? item.SeriesId : item.Id;
        return apiBase() + '/Items/' + encodeURIComponent(targetId) + '/Images/Primary?maxWidth=' + w + '&quality=85';
    }

    function isPhotoMediaItem(item) {
        return Boolean(item && (item.Type === 'Photo' || item.Type === 'PhotoAlbum' || String(item.MediaType || '').toLowerCase() === 'photo'));
    }

    function formatRuntimeTicks(ticks) {
        if (!ticks || ticks <= 0) {
            return '';
        }
        var totalMins = Math.round(ticks / 600000000);
        if (totalMins <= 0) {
            return '';
        }
        if (totalMins < 60) {
            return totalMins + 'm';
        }
        var hrs = Math.floor(totalMins / 60);
        var mins = totalMins % 60;
        return hrs + 'h ' + (mins > 0 ? mins + 'm' : '');
    }

    function toggleFavoriteItem(item, btnEl) {
        var auth = getJellyfinAuthContext();
        if (!auth.userId || !auth.token || !item || !item.Id) {
            return;
        }
        var uid = encodeURIComponent(auth.userId);
        var iid = encodeURIComponent(item.Id);
        var isFav = item.UserData && item.UserData.IsFavorite;
        var method = isFav ? 'DELETE' : 'POST';
        apiFetch('/UserFavoriteItems/' + iid + '?userId=' + uid, {
            method: method
        }).catch(function () {
            return apiFetch('/Users/' + uid + '/FavoriteItems/' + iid, {
                method: method
            });
        }).then(function (userData) {
            item.UserData = userData || item.UserData || {};
            item.UserData.IsFavorite = !isFav;
            if (btnEl) {
                btnEl.classList.toggle('active', item.UserData.IsFavorite);
                btnEl.innerHTML = item.UserData.IsFavorite ? icon('check') : icon('plus');
                btnEl.title = item.UserData.IsFavorite ? 'Remove from My List' : 'Add to My List';
            }
            // Favorites/played state is per Jellyfin user, so every profile's cached personal rows are stale
            state.personalRowsByUser = {};
            if (state.liveTvData && Array.isArray(state.liveTvData.channels)) {
                var favNorm = normalizeGuid(item.Id);
                state.liveTvData.channels.forEach(function (ch) {
                    if (ch && normalizeGuid(ch.Id) === favNorm) {
                        ch.UserData = ch.UserData || {};
                        ch.UserData.IsFavorite = item.UserData.IsFavorite;
                    }
                });
                if (state.activeCategory === 'livetv') {
                    renderCinemaHubContents();
                }
            }
            loadCinemaHubData(true);
        }).catch(function () {});
    }

    function togglePlayedItem(item, btnEl, onComplete) {
        var auth = getJellyfinAuthContext();
        if (!auth.userId || !auth.token || !item || !item.Id) {
            return Promise.resolve(null);
        }
        var uid = encodeURIComponent(auth.userId);
        var iid = encodeURIComponent(item.Id);
        var isPlayed = Boolean(item.UserData && item.UserData.Played);
        var nextPlayed = !isPlayed;
        var method = isPlayed ? 'DELETE' : 'POST';
        return apiFetch('/UserPlayedItems/' + iid + '?userId=' + uid, {
            method: method
        }).catch(function () {
            return apiFetch('/Users/' + uid + '/PlayedItems/' + iid, {
                method: method
            });
        }).then(function (userData) {
            item.UserData = (userData && typeof userData === 'object') ? userData : (item.UserData || {});
            item.UserData.Played = nextPlayed;
            if (!userData || typeof userData !== 'object') {
                item.UserData.PlaybackPositionTicks = 0;
                item.UserData.PlayedPercentage = 0;
            }
            if (btnEl) {
                btnEl.classList.toggle('active', nextPlayed);
                btnEl.setAttribute('aria-label', nextPlayed ? 'Mark unwatched' : 'Mark watched');
                if (btnEl.hasAttribute('title')) {
                    btnEl.setAttribute('title', nextPlayed ? 'Mark unwatched' : 'Mark watched');
                }
            }
            // Favorites/played state is per Jellyfin user, so every profile's cached personal rows are stale
            state.personalRowsByUser = {};
            if (typeof onComplete === 'function') {
                try { onComplete(nextPlayed, item.UserData); } catch (eCb) {}
            }
            loadCinemaHubData(true);
            return item.UserData;
        }).catch(function () { return null; });
    }

    function syncServerPlaybackPosition(itemId, ticks, fallbackUnplayed) {
        var auth = getJellyfinAuthContext();
        if (!auth.userId || !auth.token || !itemId) {
            return Promise.resolve();
        }
        var uid = encodeURIComponent(auth.userId);
        var iid = encodeURIComponent(itemId);
        var payload = JSON.stringify({ PlaybackPositionTicks: Math.max(0, Math.round(Number(ticks) || 0)) });
        var reqOpts = {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload
        };
        return apiFetch('/Users/' + uid + '/Items/' + iid + '/UserData', reqOpts)
            .catch(function () {
                return apiFetch('/Items/' + iid + '/UserData?userId=' + uid, reqOpts);
            })
            .catch(function () {
                if (fallbackUnplayed && !ticks) {
                    return apiFetch('/UserPlayedItems/' + iid + '?userId=' + uid, { method: 'DELETE' });
                }
            })
            .catch(function () {});
    }

    function removeFromContinueWatching(item) {
        if (!item || !item.Id) {
            return;
        }
        var ud = item.UserData || {};
        var prevTicks = Number(ud.PlaybackPositionTicks) || 0;
        var prevPct = Number(ud.PlayedPercentage) || 0;
        var wasPlayed = Boolean(ud.Played);
        var normId = normalizeGuid(item.Id);
        var resumeList = (state.hubData && Array.isArray(state.hubData.resumeItems)) ? state.hubData.resumeItems : [];
        var prevIndex = -1;
        for (var i = 0; i < resumeList.length; i++) {
            if (resumeList[i] && normalizeGuid(resumeList[i].Id) === normId) {
                prevIndex = i;
                if (!prevTicks && resumeList[i].UserData) {
                    prevTicks = Number(resumeList[i].UserData.PlaybackPositionTicks) || 0;
                    prevPct = Number(resumeList[i].UserData.PlayedPercentage) || prevPct;
                }
                break;
            }
        }

        hidePreviewNow();

        var assignUserData = function (target, patchObj) {
            if (!target) {
                return;
            }
            var nextUd = {};
            var srcUd = target.UserData || {};
            Object.keys(srcUd).forEach(function (k) { nextUd[k] = srcUd[k]; });
            Object.keys(patchObj).forEach(function (k) { nextUd[k] = patchObj[k]; });
            target.UserData = nextUd;
        };
        var clearItemProgress = function (target) {
            if (target && target.UserData) {
                assignUserData(target, { PlaybackPositionTicks: 0, PlayedPercentage: 0 });
            }
        };
        clearItemProgress(item);
        if (state.itemCache[item.Id]) {
            clearItemProgress(state.itemCache[item.Id]);
        }
        if (state.hubData && Array.isArray(state.hubData.resumeItems)) {
            state.hubData.resumeItems = state.hubData.resumeItems.filter(function (x) {
                if (x && normalizeGuid(x.Id) === normId) {
                    clearItemProgress(x);
                    return false;
                }
                return true;
            });
        }
        renderCinemaHubContents();
        syncServerPlaybackPosition(item.Id, 0, !wasPlayed);

        var displayName = item.SeriesName ? (item.SeriesName + (item.Name ? ' · ' + item.Name : '')) : (item.Name || 'Title');
        showActionToast('Removed “' + displayName + '” from Continue Watching', 'Undo', function () {
            var restoreProgress = function (target) {
                if (!target) {
                    return;
                }
                var nextTicks = prevTicks || 6000000000;
                var nextPct = prevPct > 0
                    ? prevPct
                    : (target.RunTimeTicks > 0 && nextTicks > 0
                        ? Math.min(99, Math.max(2, Math.round(nextTicks / target.RunTimeTicks * 100)))
                        : 25);
                assignUserData(target, { PlaybackPositionTicks: nextTicks, PlayedPercentage: nextPct });
            };
            restoreProgress(item);
            if (state.itemCache[item.Id]) {
                restoreProgress(state.itemCache[item.Id]);
            }
            if (state.hubData) {
                var cur = Array.isArray(state.hubData.resumeItems) ? state.hubData.resumeItems.slice() : [];
                var exists = cur.some(function (x) { return x && normalizeGuid(x.Id) === normId; });
                if (!exists) {
                    var insertAt = prevIndex >= 0 ? Math.min(prevIndex, cur.length) : 0;
                    cur.splice(insertAt, 0, item);
                    state.hubData.resumeItems = cur;
                }
            }
            renderCinemaHubContents();
            syncServerPlaybackPosition(item.Id, prevTicks || 6000000000, false);
            showToast('Restored “' + displayName + '”', 'success', 2400);
        }, 5000);
    }

    function showPlaybackLoader(labelText) {
        try {
            document.body.classList.add('streamflix-autoplaying');
            var loader = document.getElementById('streamflix-playback-loader');
            if (!loader) {
                loader = document.createElement('div');
                loader.id = 'streamflix-playback-loader';
                loader.innerHTML = ''
                    + '<div class="streamflix-spinner-ring"></div>'
                    + '<div class="streamflix-loader-text" style="font-size:15px;font-weight:700;letter-spacing:0.4px;color:#e5e5e5;">'
                    + escapeHtml(labelText || 'Starting playback…')
                    + '</div>';
                document.body.appendChild(loader);
            }
            if (state.loaderSafetyTimeout) {
                clearTimeout(state.loaderSafetyTimeout);
            }
            state.loaderSafetyTimeout = setTimeout(function () {
                hidePlaybackLoader();
            }, 8000);
        } catch (e) {}
    }

    function hidePlaybackLoader() {
        state.autoPlayPending = null;
        if (state.autoPlayTimer) {
            clearInterval(state.autoPlayTimer);
            state.autoPlayTimer = null;
        }
        if (state.shortcutPollTimer) {
            clearInterval(state.shortcutPollTimer);
            state.shortcutPollTimer = null;
        }
        if (state.loaderSafetyTimeout) {
            clearTimeout(state.loaderSafetyTimeout);
            state.loaderSafetyTimeout = null;
        }
        document.body.classList.remove('streamflix-autoplaying');
        var loader = document.getElementById('streamflix-playback-loader');
        if (loader && loader.parentNode) {
            loader.parentNode.removeChild(loader);
        }
    }

    function findCachedItemById(itemId) {
        if (!itemId) {
            return null;
        }
        if (state.itemCache && state.itemCache[itemId]) {
            return state.itemCache[itemId];
        }
        var norm = normalizeGuid(itemId);
        var d = state.hubData || {};
        var lists = [
            d.heroItems, d.resumeItems, d.nextUpItems, d.top10Items,
            d.favoriteItems, d.recentMovies, d.recentSeries,
            d.allMovies, d.allSeries, d.collectionsItems,
            state.liveTvData && state.liveTvData.channels,
            state.liveTvData && state.liveTvData.onNow,
            state.liveTvData && state.liveTvData.recordings,
            state.liveTvEpg && state.liveTvEpg.programs,
            state.hotTabExtra && state.hotTabExtra.upcomingEpisodes,
            state.searchResults, state.browseFilter && state.browseFilter.items
        ];
        for (var i = 0; i < lists.length; i++) {
            var arr = lists[i];
            if (!Array.isArray(arr)) {
                continue;
            }
            for (var j = 0; j < arr.length; j++) {
                if (arr[j] && normalizeGuid(arr[j].Id) === norm) {
                    return arr[j];
                }
            }
        }
        return null;
    }

    function resolvePlayableItem(itemOrId) {
        var initialObj = (itemOrId && typeof itemOrId === 'object') ? itemOrId : null;
        var rawId = typeof itemOrId === 'string' ? itemOrId : (initialObj && initialObj.Id);
        if (!rawId) {
            return Promise.resolve(null);
        }

        var cached = initialObj || findCachedItemById(rawId);
        var itemPromise = (cached && cached.Type)
            ? Promise.resolve(cached)
            : fetchFullItemDetails(rawId).catch(function () { return cached || { Id: rawId, Type: 'Movie' }; });

        return itemPromise.then(function (item) {
            if (!item || !item.Id) {
                return { Id: rawId, Type: 'Movie', ServerId: resolveKnownServerId() };
            }
            if (!item.ServerId) {
                item.ServerId = resolveKnownServerId();
            }

            var auth = getJellyfinAuthContext();
            var uid = auth && auth.userId ? encodeURIComponent(auth.userId) : '';
            var t = (item.Type || '').toLowerCase();

            // If item is an airing Live TV Program, tune directly into its Live TV Channel
            if (t === 'program' && item.ChannelId) {
                var chCached = findCachedItemById(item.ChannelId);
                if (chCached && chCached.Id) {
                    return chCached;
                }
                return fetchFullItemDetails(item.ChannelId).then(function (chFull) {
                    if (chFull && chFull.Id) {
                        return chFull;
                    }
                    return {
                        Id: item.ChannelId,
                        Name: item.ChannelName || item.Name || 'Live TV',
                        Type: 'TvChannel',
                        MediaType: 'Video',
                        ServerId: item.ServerId || resolveKnownServerId()
                    };
                }).catch(function () {
                    return {
                        Id: item.ChannelId,
                        Name: item.ChannelName || item.Name || 'Live TV',
                        Type: 'TvChannel',
                        MediaType: 'Video',
                        ServerId: item.ServerId || resolveKnownServerId()
                    };
                });
            }
            if (t === 'tvchannel') {
                return item;
            }

            // If item is a TV Series or Season, resolve the concrete Episode to play (Resumable -> NextUp -> First Episode)
            if ((t === 'series' || t === 'season') && uid) {
                var seriesId = t === 'series' ? item.Id : (item.SeriesId || item.Id);
                return fetchUserItems(uid, 'ParentId=' + encodeURIComponent(item.Id) + '&Recursive=true&IncludeItemTypes=Episode&Filters=IsResumable&SortBy=DatePlayed&SortOrder=Descending&Limit=1')
                    .then(function (resResume) {
                        if (resResume && Array.isArray(resResume.Items) && resResume.Items.length > 0) {
                            return resResume.Items[0];
                        }
                        if (t === 'series') {
                            return apiFetch('/Shows/NextUp?userId=' + uid + '&SeriesId=' + encodeURIComponent(seriesId) + '&Limit=1')
                                .then(function (resNext) {
                                    if (resNext && Array.isArray(resNext.Items) && resNext.Items.length > 0) {
                                        return resNext.Items[0];
                                    }
                                    return null;
                                })
                                .catch(function () { return null; });
                        }
                        return null;
                    })
                    .then(function (foundEp) {
                        if (foundEp && foundEp.Id) {
                            return foundEp;
                        }
                        return apiFetch('/Shows/' + encodeURIComponent(seriesId) + '/Episodes?userId=' + uid + '&Limit=1')
                            .then(function (resEps) {
                                if (resEps && Array.isArray(resEps.Items) && resEps.Items.length > 0) {
                                    return resEps.Items[0];
                                }
                                return fetchUserItems(uid, 'ParentId=' + encodeURIComponent(item.Id) + '&Recursive=true&IncludeItemTypes=Episode&SortBy=ParentIndexNumber,IndexNumber,SortName&Limit=1')
                                    .then(function (resFallback) {
                                        return (resFallback && Array.isArray(resFallback.Items) && resFallback.Items[0]) || item;
                                    });
                            })
                            .catch(function () { return item; });
                    })
                    .catch(function () { return item; });
            }

            // If item is a BoxSet (Collection) or Folder, resolve its first resumable or first playable child Movie/Episode
            // (music albums are expanded to tracks by the audio player or remote cast dispatch instead)
            if ((t === 'boxset' || t === 'folder' || t === 'collectionfolder' || item.IsFolder) && t !== 'musicalbum' && uid) {
                return fetchUserItems(uid, 'ParentId=' + encodeURIComponent(item.Id) + '&Recursive=true&IncludeItemTypes=Movie,Episode,Video&Filters=IsResumable&SortBy=DatePlayed&SortOrder=Descending&Limit=1')
                    .then(function (resResume) {
                        if (resResume && Array.isArray(resResume.Items) && resResume.Items.length > 0) {
                            return resResume.Items[0];
                        }
                        return fetchUserItems(uid, 'ParentId=' + encodeURIComponent(item.Id) + '&Recursive=true&IncludeItemTypes=Movie,Episode,Video&SortBy=PremiereDate,ProductionYear,SortName&Limit=1')
                            .then(function (resFirst) {
                                return (resFirst && Array.isArray(resFirst.Items) && resFirst.Items[0]) || item;
                            });
                    })
                    .catch(function () { return item; });
            }

            return item;
        });
    }

    function applyTrackSelectionToDetailDom(detailPage, audioIdx, subIdx) {
        if (!detailPage) {
            return;
        }
        try {
            if (audioIdx !== undefined && audioIdx !== null && audioIdx !== '') {
                var audioSel = detailPage.querySelector('.selectAudio');
                if (audioSel && String(audioSel.value) !== String(audioIdx)) {
                    audioSel.value = String(audioIdx);
                    audioSel.dispatchEvent(new Event('change', { bubbles: true }));
                }
            }
            if (subIdx !== undefined && subIdx !== null && subIdx !== '') {
                var subSel = detailPage.querySelector('.selectSubtitles');
                if (subSel && String(subSel.value) !== String(subIdx)) {
                    subSel.value = String(subIdx);
                    subSel.dispatchEvent(new Event('change', { bubbles: true }));
                }
            }
        } catch (e) {}
    }

    function findUpgradedItemsContainer() {
        var candidates = document.querySelectorAll(
            '#indexPage:not(.hide) .itemsContainer, '
            + '.page:not(.hide) .itemsContainer, '
            + '.itemsContainer[is="emby-itemscontainer"], '
            + '.itemsContainer'
        );
        for (var i = 0; i < candidates.length; i++) {
            var c = candidates[i];
            if (c && typeof c.notifyRefreshNeeded === 'function') {
                return c;
            }
        }
        var hostWrap = document.getElementById('streamflix-shortcut-host-wrap');
        if (!hostWrap && document.body) {
            hostWrap = document.createElement('div');
            hostWrap.id = 'streamflix-shortcut-host-wrap';
            hostWrap.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;';
            hostWrap.innerHTML = '<div is="emby-itemscontainer" class="itemsContainer streamflix-shortcut-host"></div>';
            document.body.appendChild(hostWrap);
        }
        var created = hostWrap ? hostWrap.querySelector('.itemsContainer') : null;
        if (created && typeof created.notifyRefreshNeeded === 'function') {
            return created;
        }
        return candidates[0] || created || null;
    }

    function tryInPlaceJellyfinShortcutPlay(targetId, itemObj, forcedStartPositionTicks) {
        try {
            patchJellyfinApiClientMethods();
            var container = findUpgradedItemsContainer();
            if (!container) {
                return false;
            }
            var serverId = (itemObj && itemObj.ServerId) || resolveKnownServerId();
            if (!serverId) {
                return false;
            }
            var itemType = (itemObj && itemObj.Type) || 'Movie';
            var isLiveChannel = itemType === 'TvChannel';
            var isAudioType = itemType === 'Audio' || itemType === 'AudioBook' || itemType === 'MusicAlbum';
            var isFolder = !isLiveChannel && (itemType === 'Series' || itemType === 'Season' || itemType === 'BoxSet' || itemType === 'Folder' || itemType === 'MusicAlbum');
            var hasForcedPos = !isLiveChannel && typeof forcedStartPositionTicks === 'number' && isFinite(forcedStartPositionTicks) && forcedStartPositionTicks >= 0;
            var posTicks = isLiveChannel
                ? 0
                : (hasForcedPos
                    ? Math.floor(forcedStartPositionTicks)
                    : ((itemObj && itemObj.UserData && itemObj.UserData.PlaybackPositionTicks)
                        ? Number(itemObj.UserData.PlaybackPositionTicks)
                        : 0));
            var actionName = posTicks > 0 ? 'resume' : 'play';
            var mediaTypeAttr = (isAudioType || (isLiveChannel && itemObj && itemObj.ChannelType === 'Radio')) ? 'Audio' : 'Video';

            // IMPORTANT: In Jellyfin Web's shortcuts.js, dom.parentWithAttribute(e.target, 'data-id') stops at the first element with data-id
            // and reads data-serverid, data-type, data-mediatype, data-isfolder, and data-positionticks from THAT element.
            // So data-id MUST be on tempCard (with all data-* attributes), and NOT duplicated without data-serverid on tempBtn!
            var tempCard = document.createElement('div');
            tempCard.className = 'card playableItemCard';
            tempCard.setAttribute('data-id', targetId);
            tempCard.setAttribute('data-serverid', serverId);
            tempCard.setAttribute('data-type', itemType);
            tempCard.setAttribute('data-mediatype', mediaTypeAttr);
            tempCard.setAttribute('data-isfolder', isFolder ? 'true' : 'false');
            if (posTicks > 0) {
                tempCard.setAttribute('data-positionticks', String(posTicks));
            }
            tempCard.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';

            var tempBtn = document.createElement('button');
            tempBtn.type = 'button';
            tempBtn.className = 'itemAction cardOverlayFab-primary';
            tempBtn.setAttribute('data-action', actionName);
            tempCard.appendChild(tempBtn);
            container.appendChild(tempCard);

            var clickEvt = new MouseEvent('click', {
                bubbles: true,
                cancelable: true,
                view: window
            });
            tempBtn.dispatchEvent(clickEvt);

            setTimeout(function () {
                if (tempCard.parentNode) {
                    tempCard.parentNode.removeChild(tempCard);
                }
            }, 3000);

            // In Jellyfin Web's shortcuts.js (onClick), e.preventDefault() is called synchronously whenever executeAction runs!
            return Boolean(clickEvt.defaultPrevented);
        } catch (e) {
            return false;
        }
    }

    function playItemImmediately(itemOrId, audioStreamIndex, subtitleStreamIndex, forcedStartPositionTicks, playOpts) {
        var itemObj = (itemOrId && typeof itemOrId === 'object') ? itemOrId : null;
        var targetId = typeof itemOrId === 'string' ? itemOrId : (itemObj && itemObj.Id);
        if (!targetId) {
            return;
        }

        // Prevent duplicate concurrent play calls for the same item on slow mobile/HLS connections
        var isWpFollow = Boolean(playOpts && playOpts.fromWatchPartyFollow);
        var normTarget = normalizeGuid(targetId);
        var wpScopeBefore = typeof getWatchPartyGuestScope === 'function' ? getWatchPartyGuestScope() : null;
        var targetTypeLower = (itemObj && itemObj.Type) ? String(itemObj.Type).toLowerCase() : '';
        var isContainerTarget = targetTypeLower === 'series' || targetTypeLower === 'season' || targetTypeLower === 'boxset' || targetTypeLower === 'folder' || targetTypeLower === 'collectionfolder';
        if (wpScopeBefore && wpScopeBefore.itemId && itemObj && !isContainerTarget && isPlaybackBlockedByWatchPartyGuestScope(targetId, true)) {
            if (!isWpFollow) {
                isPlaybackBlockedByWatchPartyGuestScope(targetId, false);
                return;
            }
        }
        var nowTs = Date.now();
        var dedupWindowMs = isWpFollow ? 4500 : 2000;
        if (!(playOpts && playOpts.forceReplay) && state.lastPlayNormId === normTarget && state.lastPlayTimestamp && (nowTs - state.lastPlayTimestamp < dedupWindowMs)) {
            return;
        }
        state.lastPlayNormId = normTarget;
        state.lastPlayTimestamp = nowTs;
        state.lastPlayRawTarget = itemObj || targetId;
        state.lastPlayAudioIndex = audioStreamIndex;
        state.lastPlaySubtitleIndex = subtitleStreamIndex;
        state.lastPlayForcedTicks = forcedStartPositionTicks;

        if (state.activeProfile && state.activeProfile.accessToken && state.activeProfile.jellyfinUserId) {
            applyJellyfinServerCredentials({
                serverId: state.activeProfile.serverId || (state.config && state.config.serverId),
                userId: state.activeProfile.jellyfinUserId,
                accessToken: state.activeProfile.accessToken
            });
        }
        patchJellyfinApiClientMethods();
        if (typeof syncAutomaticWebGpuPlayerPreference === 'function') {
            syncAutomaticWebGpuPlayerPreference(null, normTarget);
        }

        // 1. Immediately close any open StreamFlix detail modal AND show the dark playback transition loader
        // so the card disappears right away instead of staying stuck on screen!
        if (state.activeDetailModal && typeof state.activeDetailModal.close === 'function') {
            try { state.activeDetailModal.close(true); } catch (eDmPlay) {}
            state.activeDetailModal = null;
        }
        var openModals = document.querySelectorAll('.streamflix-modal-backdrop');
        for (var m = 0; m < openModals.length; m++) {
            if (openModals[m].parentNode) {
                openModals[m].parentNode.removeChild(openModals[m]);
            }
        }
        document.body.classList.remove('streamflix-modal-open');
        hidePlaybackLoader();

        var remoteCast = typeof getActiveRemoteCastState === 'function' ? getActiveRemoteCastState() : { connected: false };
        var isRemoteCasting = Boolean(remoteCast && remoteCast.connected);

        var blocksRemoteAudio = function (candidate) {
            if (isRemoteCasting && remoteCast.isDirectSession && remoteCast.supportsAudio === false
                && typeof isRemoteCastAudioItem === 'function' && isRemoteCastAudioItem(candidate)) {
                showToast((remoteCast.deviceName || 'This remote player') + ' cannot play audio.', 'info');
                return true;
            }
            return false;
        };
        if (blocksRemoteAudio(itemObj)) {
            return;
        }
        if (!isRemoteCasting && itemObj && (itemObj.Type === 'Audio' || itemObj.Type === 'AudioBook' || itemObj.Type === 'MusicAlbum') && typeof playStreamFlixAudioItem === 'function') {
            playStreamFlixAudioItem(itemObj);
            return;
        }
        if (itemObj && itemObj.Type === 'Book') {
            var bookSrv = itemObj.ServerId || resolveKnownServerId();
            window.location.hash = '#/details?id=' + encodeURIComponent(targetId) + (bookSrv ? '&serverId=' + encodeURIComponent(bookSrv) : '');
            return;
        }
        if (itemObj && isPhotoMediaItem(itemObj) && !(isRemoteCasting && remoteCast.isDirectSession && remoteCast.supportsPhoto)) {
            var photoSrv = itemObj.ServerId || resolveKnownServerId();
            window.location.hash = '#/details?id=' + encodeURIComponent(targetId) + (photoSrv ? '&serverId=' + encodeURIComponent(photoSrv) : '');
            return;
        }

        if (!isRemoteCasting) {
            showPlaybackLoader(isWpFollow ? 'Syncing Watch Party…' : 'Starting playback…');
        }

        var hasCustomTracks = (audioStreamIndex !== undefined && audioStreamIndex !== null && audioStreamIndex !== '')
            || (subtitleStreamIndex !== undefined && subtitleStreamIndex !== null && subtitleStreamIndex !== '');

        resolvePlayableItem(itemObj || targetId).then(function (playableItem) {
            if (blocksRemoteAudio(playableItem)) {
                return;
            }
            if (!isRemoteCasting && playableItem && (playableItem.Type === 'Audio' || playableItem.Type === 'AudioBook' || playableItem.Type === 'MusicAlbum') && typeof playStreamFlixAudioItem === 'function') {
                hidePlaybackLoader();
                playStreamFlixAudioItem(playableItem);
                return;
            }
            if (playableItem && playableItem.Type === 'Book') {
                hidePlaybackLoader();
                var resolvedBookSrv = playableItem.ServerId || resolveKnownServerId();
                window.location.hash = '#/details?id=' + encodeURIComponent(playableItem.Id || targetId) + (resolvedBookSrv ? '&serverId=' + encodeURIComponent(resolvedBookSrv) : '');
                return;
            }
            if (playableItem && isPhotoMediaItem(playableItem) && !(isRemoteCasting && remoteCast.isDirectSession && remoteCast.supportsPhoto)) {
                hidePlaybackLoader();
                var resolvedPhotoSrv = playableItem.ServerId || resolveKnownServerId();
                window.location.hash = '#/details?id=' + encodeURIComponent(playableItem.Id || targetId) + (resolvedPhotoSrv ? '&serverId=' + encodeURIComponent(resolvedPhotoSrv) : '');
                return;
            }
            var playableId = (playableItem && playableItem.Id) || targetId;
            var wpGuestScope = typeof getWatchPartyGuestScope === 'function' ? getWatchPartyGuestScope() : null;
            var ensureWpScopeReady = Promise.resolve();
            if (wpGuestScope) {
                var hasLiveActiveRoom = Boolean(
                    typeof watchPartyState !== 'undefined'
                    && watchPartyState
                    && watchPartyState.activeGroup
                    && String(watchPartyState.activeGroup.roomId || '').trim().toUpperCase() === wpGuestScope.roomId
                );
                if (!hasLiveActiveRoom && typeof joinWatchPartyRoom === 'function') {
                    // Sync the live Watch Party room before judging eligibility so a newly started movie is never falsely rejected.
                    ensureWpScopeReady = joinWatchPartyRoom(wpGuestScope.roomId).catch(function () { return null; });
                }
            }

            var guestBoundLobbyMedia = false;
            return ensureWpScopeReady.then(function () {
                if (!wpGuestScope) {
                    return true;
                }
                var refreshedScope = getWatchPartyGuestScope();
                // If the Watch Party is still in Lobby mode and controls are unlocked ("Everyone Controls"),
                // let the guest select the single movie by binding it server-side BEFORE Jellyfin opens /PlaybackInfo.
                if (refreshedScope && !refreshedScope.itemId) {
                    var activeWpRoom = (typeof watchPartyState !== 'undefined' && watchPartyState) ? watchPartyState.activeGroup : null;
                    if (activeWpRoom && !activeWpRoom.itemId && typeof canControlWatchPartyRoom === 'function' && canControlWatchPartyRoom(activeWpRoom) && typeof sendWatchPartyCommand === 'function') {
                        return sendWatchPartyCommand('set_media', {
                            item: playableItem || { Id: playableId },
                            positionSeconds: forcedStartPositionTicks > 0 ? (forcedStartPositionTicks / 10000000) : 0,
                            isPlaying: true
                        }).then(function (updatedRoom) {
                            if (updatedRoom && updatedRoom.itemId && normalizeGuid(updatedRoom.itemId) === normalizeGuid(playableId)) {
                                guestBoundLobbyMedia = true;
                                var boundName = updatedRoom.itemName || (playableItem && playableItem.Name) || '';
                                if (state.config) {
                                    state.config.guestPassWatchPartyItemId = updatedRoom.itemId;
                                    state.config.guestPassWatchPartyItemName = boundName;
                                }
                                if (state.googleUser) {
                                    state.googleUser.guestPassWatchPartyItemId = updatedRoom.itemId;
                                    state.googleUser.guestPassWatchPartyItemName = boundName;
                                    saveJson(GOOGLE_KEY, state.googleUser);
                                }
                                return true;
                            }
                            // A 404 (ended Gate already shown) or 403 (host's movie already launching) must not stack the modal on top.
                            var liveRoom = watchPartyState.activeGroup;
                            if (!isVideoPlayerActive()) {
                                hidePlaybackLoader();
                            }
                            if (!isGateOpen() && !isVideoPlayerActive() && !(liveRoom && liveRoom.itemId)
                                && typeof openWatchTogetherModal === 'function' && !document.getElementById('bfx-wp-modal-root')) {
                                openWatchTogetherModal({});
                            }
                            return false;
                        });
                    }
                    hidePlaybackLoader();
                    showToast('Waiting for ' + ((activeWpRoom && activeWpRoom.hostName) || 'the host') + ' to start the movie in this Watch Party.', 'info');
                    if (typeof openWatchTogetherModal === 'function' && !document.getElementById('bfx-wp-modal-root')) {
                        openWatchTogetherModal({});
                    }
                    return false;
                }
                if (isPlaybackBlockedByWatchPartyGuestScope(playableId, false)) {
                    var switchedToPartyItem = Boolean(state.lastPlayNormId && state.lastPlayNormId !== normalizeGuid(playableId));
                    if (!switchedToPartyItem && !isVideoPlayerActive()) {
                        hidePlaybackLoader();
                    }
                    return false;
                }
                return true;
            }).then(function (allowedToPlay) {
                if (!allowedToPlay) {
                    return;
                }
            state.lastPlayNormId = normalizeGuid(playableId);
            state.lastPlayRawTarget = playableItem || playableId;
            state.lastPlayTimestamp = Date.now();
            if (typeof syncAutomaticWebGpuPlayerPreference === 'function') {
                syncAutomaticWebGpuPlayerPreference(null, playableId);
            }
            var serverId = (playableItem && playableItem.ServerId) || resolveKnownServerId();

            var effectiveForcedTicks = forcedStartPositionTicks;
            if (typeof onWatchPartyBeforePlayResolved === 'function') {
                var wpPlayOpts = guestBoundLobbyMedia ? Object.assign({}, playOpts || {}, { fromWatchPartyFollow: true }) : (playOpts || {});
                var wpTicks = onWatchPartyBeforePlayResolved(playableItem || { Id: playableId }, effectiveForcedTicks, wpPlayOpts);
                if (typeof wpTicks === 'number' && isFinite(wpTicks) && wpTicks >= 0) {
                    effectiveForcedTicks = wpTicks;
                }
            }
            state.lastPlayForcedTicks = effectiveForcedTicks;
            var hasForcedStart = typeof effectiveForcedTicks === 'number' && isFinite(effectiveForcedTicks) && effectiveForcedTicks >= 0;

            if (isRemoteCasting) {
                var castTitle = (playableItem && playableItem.Name) || (itemObj && itemObj.Name) || 'title';
                var castTargetName = remoteCast.deviceName || remoteCast.client || 'remote player';
                var startTicks = hasForcedStart
                    ? Math.floor(effectiveForcedTicks)
                    : ((playableItem && playableItem.UserData && Number(playableItem.UserData.PlaybackPositionTicks) > 0)
                        ? Math.floor(Number(playableItem.UserData.PlaybackPositionTicks))
                        : 0);
                if (remoteCast.isDirectSession && remoteCast.sessionId && typeof sendRemoteCastPlay === 'function') {
                    sendRemoteCastPlay(remoteCast.sessionId, playableItem || { Id: playableId, Name: castTitle }, audioStreamIndex, subtitleStreamIndex, startTicks, castTargetName);
                    return;
                }
                if (hasCustomTracks && typeof dispatchPlayToNativeCastSession === 'function') {
                    dispatchPlayToNativeCastSession(remoteCast, playableItem || { Id: playableId, Name: castTitle }, audioStreamIndex, subtitleStreamIndex, startTicks).then(function (sent) {
                        if (!sent) {
                            if (tryInPlaceJellyfinShortcutPlay(playableId, playableItem, effectiveForcedTicks)) {
                                showToast('Sending "' + castTitle + '" to ' + castTargetName + '…', 'info');
                            } else {
                                navigateAndClickDetailPlay();
                            }
                        }
                    });
                    return;
                }
                if (tryInPlaceJellyfinShortcutPlay(playableId, playableItem, effectiveForcedTicks)) {
                    showToast('Sending "' + castTitle + '" to ' + castTargetName + '…', 'info');
                    return;
                }
            }

            var forceFromBeginning = hasForcedStart && Math.floor(effectiveForcedTicks) === 0;
            var detailBtnSelector = forceFromBeginning
                ? '.btnPlay:not(.hide), .mainDetailButtons button[data-action="play"]:not(.hide), .btnResume:not(.hide), .mainDetailButtons button[data-action="resume"]:not(.hide)'
                : '.btnResume:not(.hide), .btnPlay:not(.hide), .mainDetailButtons button[data-action="resume"]:not(.hide), .mainDetailButtons button[data-action="play"]:not(.hide)';

            function pollUntilVideoPlayerStarts(maxWaitMs) {
                var pollStarted = Date.now();
                var waitLimit = maxWaitMs || 6500;
                if (state.shortcutPollTimer) {
                    clearInterval(state.shortcutPollTimer);
                }
                state.shortcutPollTimer = setInterval(function () {
                    if (isVideoPlayerActive() || document.querySelector('.dialogContainer:not([data-bfx-dismissing="true"]) .dialog:not(.hide)')) {
                        hidePlaybackLoader();
                        return;
                    }
                    if (Date.now() - pollStarted > waitLimit) {
                        hidePlaybackLoader();
                    }
                }, 100);
            }

            function navigateAndClickDetailPlay() {
                if (!isRemoteCasting) {
                    showPlaybackLoader(isWpFollow ? 'Syncing Watch Party…' : 'Starting playback…');
                }
                state.autoPlayPending = {
                    id: playableId,
                    audioIndex: audioStreamIndex,
                    subtitleIndex: subtitleStreamIndex,
                    startedAt: Date.now(),
                    clickedOnce: false
                };

                var nowHash = window.location.hash || '';
                var nowMatch = nowHash.match(/[?&]id=([a-f0-9-]+)/i);
                var nowId = nowMatch ? nowMatch[1] : '';
                if (normalizeGuid(nowId) !== normalizeGuid(playableId) || nowHash.indexOf('details') === -1 || (serverId && nowHash.indexOf('serverId=') === -1)) {
                    window.location.hash = '#/details?id=' + encodeURIComponent(playableId)
                        + (serverId ? '&serverId=' + encodeURIComponent(serverId) : '');
                }

                if (state.autoPlayTimer) {
                    clearInterval(state.autoPlayTimer);
                }
                state.autoPlayTimer = setInterval(function () {
                    if (!state.autoPlayPending) {
                        hidePlaybackLoader();
                        return;
                    }
                    if ((state.autoPlayPending.clickedOnce && isVideoPlayerActive()) || document.querySelector('.dialogContainer:not([data-bfx-dismissing="true"]) .dialog:not(.hide)')) {
                        hidePlaybackLoader();
                        return;
                    }
                    if (Date.now() - state.autoPlayPending.startedAt > 7500) {
                        hidePlaybackLoader();
                        return;
                    }
                    var dp = document.querySelector('#itemDetailPage:not(.hide)');
                    if (!dp) {
                        return;
                    }
                    var mainBtns = dp.querySelector('.mainDetailButtons:not(.hide)');
                    var nameEl = dp.querySelector('.itemName, h1.itemName, .parentName');
                    var hasLoadedTitle = Boolean(nameEl && (nameEl.textContent || '').trim().length > 0);
                    var playBtn = dp.querySelector(detailBtnSelector);
                    if (playBtn && mainBtns && hasLoadedTitle) {
                        var pending = state.autoPlayPending;
                        if (!pending.clickedOnce) {
                            pending.clickedOnce = true;
                            applyTrackSelectionToDetailDom(dp, pending.audioIndex, pending.subtitleIndex);
                            playBtn.click();
                            pollUntilVideoPlayerStarts(6000);
                        }
                    }
                }, 90);
            }

            // 2. Try in-place Jellyfin shortcut playback first whenever default tracks are used (or whenever Watch Party forces an exact start position!).
            // When tryInPlaceJellyfinShortcutPlay returns true, shortcuts.js has synchronously called playbackManager.play() —
            // do NOT fire a second navigateAndClickDetailPlay() call that would collide with POST /Items/{id}/PlaybackInfo!
            if ((!hasCustomTracks || hasForcedStart) && tryInPlaceJellyfinShortcutPlay(playableId, playableItem, effectiveForcedTicks)) {
                pollUntilVideoPlayerStarts(6500);
                return;
            }

            // 3. If #itemDetailPage is already visible and loaded for this exact playable item, click its native Play/Resume button ONCE
            var curHash = window.location.hash || '';
            var curIdMatch = curHash.match(/[?&]id=([a-f0-9-]+)/i);
            var curId = curIdMatch ? curIdMatch[1] : '';
            var detailPage = document.querySelector('#itemDetailPage:not(.hide)');
            if (detailPage && normalizeGuid(curId) === normalizeGuid(playableId)) {
                var curMainBtns = detailPage.querySelector('.mainDetailButtons:not(.hide)');
                var curNameEl = detailPage.querySelector('.itemName, h1.itemName, .parentName');
                var curLoaded = Boolean(curMainBtns && curNameEl && (curNameEl.textContent || '').trim().length > 0);
                var directPlayBtn = detailPage.querySelector(detailBtnSelector);
                if (directPlayBtn && curLoaded) {
                    applyTrackSelectionToDetailDom(detailPage, audioStreamIndex, subtitleStreamIndex);
                    directPlayBtn.click();
                    pollUntilVideoPlayerStarts(6000);
                    return;
                }
            }

            // 4. Otherwise navigate to #/details?id=...&serverId=... while keeping #itemDetailPage hidden behind the loader
            navigateAndClickDetailPlay();
            });
        }).catch(function () {
            hidePlaybackLoader();
        });
    }

    function navigateOrPlayItem(itemOrId) {
        if (itemOrId && typeof itemOrId === 'object' && itemOrId.Type === 'BoxSet'
            && !(state.config && state.config.enableCollectionShowcase === false)
            && typeof openHeroDetailModal === 'function') {
            openHeroDetailModal(itemOrId);
            return;
        }
        playItemImmediately(itemOrId);
    }

    function fetchFullItemDetails(itemId) {
        var auth = getJellyfinAuthContext();
        var uid = auth && auth.userId ? encodeURIComponent(auth.userId) : '';
        // Only pass valid Jellyfin C# ItemFields enum names (SeriesId, SeasonId, and CanDownload are returned by default on BaseItemDto)
        var fields = 'Overview,Genres,MediaSources,MediaStreams,People,ExternalUrls,Studios,Taglines,ParentId,Chapters';
        if (uid) {
            return apiFetch('/Items/' + encodeURIComponent(itemId) + '?userId=' + uid + '&Fields=' + fields)
                .catch(function () {
                    return apiFetch('/Users/' + uid + '/Items/' + encodeURIComponent(itemId) + '?Fields=' + fields);
                })
                .catch(function () {
                    return apiFetch('/Items/' + encodeURIComponent(itemId) + '?userId=' + uid);
                })
                .catch(function () {
                    return apiFetch('/Users/' + uid + '/Items/' + encodeURIComponent(itemId));
                })
                .catch(function () {
                    return apiFetch('/Items/' + encodeURIComponent(itemId));
                });
        }
        return apiFetch('/Items/' + encodeURIComponent(itemId) + '?Fields=' + fields)
            .catch(function () {
                return apiFetch('/Items/' + encodeURIComponent(itemId));
            });
    }

    function openHeroDetailModalById(itemId, options) {
        if (!itemId) {
            return;
        }
        var cached = findCachedItemById(itemId);
        if (cached && cached.Id && cached.Name) {
            openHeroDetailModal(cached, options);
            return;
        }
        fetchFullItemDetails(itemId).then(function (fullItem) {
            if (fullItem && fullItem.Id) {
                openHeroDetailModal(fullItem, options);
            } else {
                var sid = resolveKnownServerId();
                window.location.hash = '#/details?id=' + encodeURIComponent(itemId) + (sid ? '&serverId=' + encodeURIComponent(sid) : '');
            }
        }).catch(function () {
            var sid = resolveKnownServerId();
            window.location.hash = '#/details?id=' + encodeURIComponent(itemId) + (sid ? '&serverId=' + encodeURIComponent(sid) : '');
        });
    }

    function fetchUserItems(uid, queryString) {
        var hasFilters = queryString.indexOf('Filters=') !== -1;
        return apiFetch('/Items?userId=' + uid + '&' + queryString).then(function (res) {
            if (res && Array.isArray(res.Items)) {
                return res;
            }
            return apiFetch('/Users/' + uid + '/Items?' + queryString);
        }).catch(function () {
            return apiFetch('/Users/' + uid + '/Items?' + queryString);
        }).catch(function () {
            if (hasFilters) {
                return { Items: [] };
            }
            return apiFetch('/Items?' + queryString);
        }).catch(function () {
            return { Items: [] };
        });
    }

    function fetchResumeItems(uid, fields) {
        var qs = 'Recursive=true&Limit=12&MediaTypes=Video&Fields=' + fields;
        return apiFetch('/UserItems/Resume?userId=' + uid + '&' + qs).catch(function () {
            return apiFetch('/Users/' + uid + '/Items/Resume?' + qs);
        }).catch(function () {
            return apiFetch('/UserItems/Resume?' + qs);
        }).catch(function () {
            return { Items: [] };
        });
    }

    function fetchUserViews(uid) {
        return apiFetch('/UserViews?userId=' + uid).then(function (res) {
            if (res && Array.isArray(res.Items)) {
                return res;
            }
            return apiFetch('/Users/' + uid + '/Views');
        }).catch(function () {
            return apiFetch('/Users/' + uid + '/Views');
        }).catch(function () {
            return apiFetch('/UserViews');
        }).catch(function () {
            return { Items: [] };
        });
    }

    function ensureCinemaHubMounted() {
        var existingHub = document.getElementById('streamflix-cinema-hub');
        if (!state.cinemaHubEnabled || !isOnHomeRoute() || isGateOpen()) {
            if (existingHub) {
                existingHub.style.display = 'none';
            }
            document.body.classList.remove('streamflix-hub-filtered', 'streamflix-hub-active');
            return;
        }
        if (existingHub) {
            // flow-root (not block) so the hero's negative top margin can't collapse through the hub
            existingHub.style.display = 'flow-root';
            if (existingHub.classList.contains('streamflix-hub-ready')) {
                document.body.classList.add('streamflix-hub-active');
            }
        }

        var auth = getJellyfinAuthContext();
        if (!auth.userId || !auth.token) {
            return;
        }

        var homeSections = document.querySelector('#indexPage:not(.hide) .homeSectionsContainer')
            || document.querySelector('.tabContent.is-active .homeSectionsContainer')
            || document.querySelector('.homeSectionsContainer')
            || document.querySelector('#indexPage:not(.hide) .sections')
            || document.querySelector('.homeTab .sections');

        var homePageContainer = document.querySelector('#indexPage:not(.hide)')
            || document.querySelector('.page.homePage:not(.hide)');

        var fallbackContainer = document.querySelector('#fallbackPage:not(.hide)')
            || document.querySelector('.mainAnimatedPages');

        if (fallbackContainer && fallbackContainer.id === 'fallbackPage') {
            fallbackContainer.classList.add('streamflix-recovered');
        }

        // If existingHub was previously mounted inside #fallbackPage or .mainAnimatedPages and #indexPage is now ready, move it into #indexPage
        if (existingHub && homeSections && homeSections.parentNode && existingHub.parentNode !== homeSections.parentNode) {
            homeSections.parentNode.insertBefore(existingHub, homeSections);
        }

        if (!existingHub) {
            if (homeSections && homeSections.parentNode) {
                existingHub = document.createElement('div');
                existingHub.id = 'streamflix-cinema-hub';
                homeSections.parentNode.insertBefore(existingHub, homeSections);
            } else if (homePageContainer) {
                existingHub = document.createElement('div');
                existingHub.id = 'streamflix-cinema-hub';
                homePageContainer.insertBefore(existingHub, homePageContainer.firstChild);
            } else if (fallbackContainer) {
                existingHub = document.createElement('div');
                existingHub.id = 'streamflix-cinema-hub';
                fallbackContainer.insertBefore(existingHub, fallbackContainer.firstChild);
            } else {
                return;
            }

            if (state.hubData.loaded && state.hubData.userId === auth.userId) {
                renderCinemaHubContents();
            } else {
                existingHub.innerHTML = buildHubSkeletonHtml();
            }
        }

        if (state.hubData.userId !== auth.userId || (!state.hubData.loaded && !state.hubData.loading)) {
            loadCinemaHubData(false);
        }
    }

    var TOP10_SESSION_SEED_KEY = 'streamflix_top10_session_seed';

    function getSessionRandomSeed() {
        if (state.sessionRandomSeed) {
            return state.sessionRandomSeed;
        }
        try {
            var existing = sessionStorage.getItem(TOP10_SESSION_SEED_KEY);
            if (existing) {
                state.sessionRandomSeed = existing;
                return existing;
            }
            var created = String(Date.now()) + '_' + String(Math.floor(Math.random() * 1000000000));
            sessionStorage.setItem(TOP10_SESSION_SEED_KEY, created);
            state.sessionRandomSeed = created;
            return created;
        } catch (e) {
            state.sessionRandomSeed = String(Date.now());
            return state.sessionRandomSeed;
        }
    }

    function hashSeedString(str) {
        var h = 2166136261 >>> 0;
        var s = String(str || 'streamflix');
        for (var i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul ? Math.imul(h, 16777619) : ((h * 16777619) >>> 0);
        }
        return h >>> 0;
    }

    function seededShuffle(items, seedStr) {
        var arr = (items || []).slice().sort(function (a, b) {
            var ka = normalizeGuid(a && a.Id);
            var kb = normalizeGuid(b && b.Id);
            return ka < kb ? -1 : (ka > kb ? 1 : 0);
        });
        var a = hashSeedString(seedStr) || 1;
        var nextRand = function () {
            a = (a + 0x6D2B79F5) | 0;
            var t = Math.imul ? Math.imul(a ^ (a >>> 15), 1 | a) : ((a ^ (a >>> 15)) * (1 | a));
            t = (t + (Math.imul ? Math.imul(t ^ (t >>> 7), 61 | t) : ((t ^ (t >>> 7)) * (61 | t)))) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        for (var i = arr.length - 1; i > 0; i--) {
            var j = Math.floor(nextRand() * (i + 1));
            var tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
        }
        return arr;
    }

    function dedupeMediaItems(list) {
        var out = [];
        var seen = {};
        (list || []).forEach(function (it) {
            if (!it || !it.Id) {
                return;
            }
            var key = normalizeGuid(it.Id);
            if (!key || seen[key]) {
                return;
            }
            seen[key] = true;
            out.push(it);
        });
        return out;
    }

    function hasBackdropArt(it) {
        return Boolean(it && ((Array.isArray(it.BackdropImageTags) && it.BackdropImageTags.length > 0)
            || (Array.isArray(it.ParentBackdropImageTags) && it.ParentBackdropImageTags.length > 0)));
    }

    function computeTop10Items(movies, series, popularScores, mode) {
        var pool = dedupeMediaItems([].concat(movies || [], series || []));
        if (!pool.length) {
            return [];
        }
        var selMode = String(mode || (state.config && state.config.top10SelectionMode) || 'most_played').toLowerCase();
        var scores = popularScores || {};

        if (selMode === 'daily_random' || selMode === 'session_random') {
            var now = new Date();
            var seedBase = selMode === 'daily_random'
                ? ('daily:' + now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate())
                : ('session:' + getSessionRandomSeed());
            var serverSalt = (state.config && state.config.serverId) || '';
            var withPoster = pool.filter(function (it) {
                return (it.ImageTags && it.ImageTags.Primary) || hasBackdropArt(it);
            });
            var candidatePool = withPoster.length >= 10 ? withPoster : pool;
            return seededShuffle(candidatePool, seedBase + ':' + serverSalt).slice(0, 10);
        }

        if (selMode === 'recently_added') {
            return pool.slice().sort(function (a, b) {
                var da = Date.parse(a.DateCreated || '') || 0;
                var db = Date.parse(b.DateCreated || '') || 0;
                if (db !== da) {
                    return db - da;
                }
                return (Number(b.CommunityRating) || 0) - (Number(a.CommunityRating) || 0);
            }).slice(0, 10);
        }

        if (selMode === 'community_rating') {
            return pool.slice().sort(function (a, b) {
                var ra = Number(a.CommunityRating) || 0;
                var rb = Number(b.CommunityRating) || 0;
                if (rb !== ra) {
                    return rb - ra;
                }
                var da = Date.parse(a.DateCreated || '') || 0;
                var db = Date.parse(b.DateCreated || '') || 0;
                return db - da;
            }).slice(0, 10);
        }

        // Default: 'most_played' (server-wide engagement score across all Jellyfin users, falling back cleanly to user plays + rating + recency)
        return pool.slice().sort(function (a, b) {
            var sa = Number(scores[normalizeGuid(a.Id)]) || 0;
            var sb = Number(scores[normalizeGuid(b.Id)]) || 0;
            if (sb !== sa) {
                return sb - sa;
            }
            var ua = ((a.UserData && Number(a.UserData.PlayCount)) || 0) * 3
                + (a.UserData && a.UserData.Played ? 2 : 0)
                + (a.UserData && a.UserData.IsFavorite ? 1.5 : 0);
            var ub = ((b.UserData && Number(b.UserData.PlayCount)) || 0) * 3
                + (b.UserData && b.UserData.Played ? 2 : 0)
                + (b.UserData && b.UserData.IsFavorite ? 1.5 : 0);
            if (ub !== ua) {
                return ub - ua;
            }
            var ra = Number(a.CommunityRating) || 0;
            var rb = Number(b.CommunityRating) || 0;
            if (rb !== ra) {
                return rb - ra;
            }
            return (Date.parse(b.DateCreated || '') || 0) - (Date.parse(a.DateCreated || '') || 0);
        }).slice(0, 10);
    }

    function getTop10RowTitle() {
        if (typeof isKidsProfileActive === 'function' && isKidsProfileActive()) {
            return sfT('row_top10_kids');
        }
        var mode = String((state.config && state.config.top10SelectionMode) || 'most_played').toLowerCase();
        if (mode === 'community_rating') {
            return sfT('row_top10_rated');
        }
        if (mode === 'recently_added') {
            return sfT('row_top10_recent');
        }
        if (mode === 'daily_random') {
            return 'Top 10 Daily Spotlight';
        }
        if (mode === 'session_random') {
            return 'Top 10 Spotlight Picks';
        }
        return sfT('row_top10_today', { brand: getBrandName() });
    }

    function areHeroBadgesEnabled() {
        return !(state.config && state.config.showHeroBadges === false);
    }

    function areTop10RankBadgesEnabled() {
        return !(state.config && state.config.showTop10RankBadges === false);
    }

    function getTop10Rank(itemId) {
        if (!itemId || !state.hubData || !state.hubData.top10RankMap) {
            return 0;
        }
        return state.hubData.top10RankMap[normalizeGuid(itemId)] || 0;
    }

    function getHeroSlideLimit() {
        var n = state.config && state.config.heroSlideCount !== undefined
            ? Number(state.config.heroSlideCount)
            : 8;
        return Math.max(1, Math.min(15, n || 8));
    }

    function getHeroIntervalMs() {
        if (state.config && state.config.heroRotationSeconds !== undefined && state.config.heroRotationSeconds !== null) {
            var sec = Number(state.config.heroRotationSeconds);
            if (!isNaN(sec) && sec <= 0) {
                return 0;
            }
            if (!isNaN(sec)) {
                return Math.max(3, Math.min(120, sec)) * 1000;
            }
        }
        return 9000;
    }

    function computeHeroItems(d) {
        d = d || state.hubData || {};
        var limit = getHeroSlideLimit();
        var cfg = state.config || {};
        var heroLibs = Array.isArray(cfg.heroLibraryIds) ? cfg.heroLibraryIds : [];
        var contentType = String(cfg.heroContentType || 'all').toLowerCase();
        var selMode = String(cfg.heroSelectionMode || 'recent').toLowerCase();

        var fullPool = dedupeMediaItems([].concat(d.allMovies || [], d.allSeries || []));
        var basePool = (heroLibs.length > 0 && Array.isArray(d.filteredHeroPool) && d.filteredHeroPool.length > 0)
            ? dedupeMediaItems(d.filteredHeroPool)
            : fullPool;

        var typeFiltered = basePool;
        if (contentType === 'movies') {
            typeFiltered = basePool.filter(function (it) { return it.Type === 'Movie'; });
        } else if (contentType === 'series') {
            typeFiltered = basePool.filter(function (it) { return it.Type === 'Series'; });
        }
        if (!typeFiltered.length) {
            typeFiltered = basePool.length ? basePool : dedupeMediaItems(d.rawHeroItems || []);
        }

        var artPool = typeFiltered.filter(hasBackdropArt);
        var candidates = artPool.length >= Math.min(limit, 3) ? artPool : typeFiltered;
        var ordered = [];

        if (selMode === 'top10') {
            var candById = {};
            candidates.forEach(function (it) { candById[normalizeGuid(it.Id)] = it; });
            (d.top10Items || []).forEach(function (t) {
                var hit = candById[normalizeGuid(t.Id)];
                if (hit) {
                    ordered.push(hit);
                }
            });
            if (ordered.length < limit) {
                var used = {};
                ordered.forEach(function (it) { used[normalizeGuid(it.Id)] = true; });
                candidates.slice().sort(smartByRating).forEach(function (it) {
                    if (ordered.length < limit && !used[normalizeGuid(it.Id)]) {
                        used[normalizeGuid(it.Id)] = true;
                        ordered.push(it);
                    }
                });
            }
        } else if (selMode === 'top_rated') {
            ordered = candidates.slice().sort(function (a, b) {
                var diff = (Number(b.CommunityRating) || 0) - (Number(a.CommunityRating) || 0);
                if (diff !== 0) {
                    return diff;
                }
                return (Date.parse(b.DateCreated || '') || 0) - (Date.parse(a.DateCreated || '') || 0);
            });
        } else if (selMode === 'random') {
            ordered = seededShuffle(candidates, 'hero:' + getSessionRandomSeed() + ':' + ((cfg && cfg.serverId) || ''));
        } else {
            ordered = candidates.slice().sort(function (a, b) {
                return (Date.parse(b.DateCreated || '') || 0) - (Date.parse(a.DateCreated || '') || 0);
            });
        }

        return ordered.slice(0, limit);
    }

    function recomputeHubDerivedLists() {
        var d = state.hubData;
        if (!d) {
            return;
        }
        var topList = computeTop10Items(d.allMovies, d.allSeries, d.popularScores, state.config && state.config.top10SelectionMode);
        if (!topList.length && Array.isArray(d.rawTop10Items) && d.rawTop10Items.length) {
            topList = d.rawTop10Items.slice(0, 10);
        }
        d.top10Items = topList;
        var rankMap = {};
        topList.forEach(function (it, idx) {
            if (it && it.Id) {
                rankMap[normalizeGuid(it.Id)] = idx + 1;
            }
        });
        d.top10RankMap = rankMap;

        var computedHero = computeHeroItems(d);
        d.heroItems = computedHero.length ? computedHero : (d.rawHeroItems || []).slice(0, getHeroSlideLimit());
        if (state.heroIndex >= d.heroItems.length) {
            state.heroIndex = 0;
        }
    }

    var DEFAULT_JELLYFIN_HOME_SLOTS = [
        'smalllibrarytiles',
        'resume',
        'resumeaudio',
        'resumebook',
        'livetv',
        'nextup',
        'latestmedia',
        'none',
        'none',
        'none'
    ];

    function parseCustomPrefsHomeSectionsJs(customPrefs) {
        if (!customPrefs || typeof customPrefs !== 'object') {
            return { hasCustomHomeSections: false, homeSections: [] };
        }
        var ci = {};
        Object.keys(customPrefs).forEach(function (k) {
            if (k && customPrefs[k] != null) {
                ci[String(k).trim().toLowerCase()] = String(customPrefs[k]).trim().toLowerCase();
            }
        });
        var hasAny = false;
        for (var i = 0; i < DEFAULT_JELLYFIN_HOME_SLOTS.length; i++) {
            if (ci['homesection' + i]) {
                hasAny = true;
                break;
            }
        }
        if (!hasAny) {
            return { hasCustomHomeSections: false, homeSections: [] };
        }
        var out = [];
        for (var s = 0; s < DEFAULT_JELLYFIN_HOME_SLOTS.length; s++) {
            var raw = ci['homesection' + s] || DEFAULT_JELLYFIN_HOME_SLOTS[s];
            if (raw === 'librarybuttons' || raw === 'smalllibrarytiles') {
                out.push('smalllibrarytiles');
            } else if (raw === 'resume' || raw === 'nextup' || raw === 'latestmedia' || raw === 'livetv'
                || raw === 'resumeaudio' || raw === 'resumebook' || raw === 'activerecordings' || raw === 'none') {
                out.push(raw);
            } else {
                out.push('none');
            }
        }
        return { hasCustomHomeSections: true, homeSections: out };
    }

    function normalizeUserHomePreferences(rawPrefs) {
        if (!rawPrefs || typeof rawPrefs !== 'object') {
            return {
                hasCustomHomeSections: false,
                homeSections: [],
                orderedViews: [],
                latestItemsExcludes: [],
                myMediaExcludes: [],
                hidePlayedInLatest: false
            };
        }
        var normGuidList = function (arr) {
            var out = [];
            var seen = {};
            (Array.isArray(arr) ? arr : []).forEach(function (id) {
                var n = normalizeGuid(id);
                if (n && !seen[n]) {
                    seen[n] = true;
                    out.push(n);
                }
            });
            return out;
        };
        var secs = (Array.isArray(rawPrefs.homeSections) ? rawPrefs.homeSections : []).map(function (s) {
            var clean = String(s || '').trim().toLowerCase();
            return clean === 'librarybuttons' ? 'smalllibrarytiles' : clean;
        });
        var hasCustom = Boolean(rawPrefs.hasCustomHomeSections) && secs.length > 0;
        return {
            hasCustomHomeSections: hasCustom,
            homeSections: secs,
            orderedViews: normGuidList(rawPrefs.orderedViews),
            latestItemsExcludes: normGuidList(rawPrefs.latestItemsExcludes),
            myMediaExcludes: normGuidList(rawPrefs.myMediaExcludes),
            hidePlayedInLatest: Boolean(rawPrefs.hidePlayedInLatest)
        };
    }

    function sortViewsByOrderedIds(views, orderedIds) {
        var list = Array.isArray(views) ? views.slice() : [];
        if (list.length <= 1 || !Array.isArray(orderedIds) || orderedIds.length === 0) {
            return list;
        }
        var rankMap = {};
        orderedIds.forEach(function (id, idx) {
            var n = normalizeGuid(id);
            if (n && rankMap[n] === undefined) {
                rankMap[n] = idx;
            }
        });
        return list.map(function (v, origIdx) {
            var n = v && v.Id ? normalizeGuid(v.Id) : '';
            var r = (n && rankMap[n] !== undefined) ? rankMap[n] : (10000 + origIdx);
            return { view: v, rank: r, origIdx: origIdx };
        }).sort(function (a, b) {
            return a.rank !== b.rank ? (a.rank - b.rank) : (a.origIdx - b.origIdx);
        }).map(function (entry) {
            return entry.view;
        });
    }

    function filterLatestPlayedIfConfigured(items, hidePlayed) {
        var arr = Array.isArray(items) ? items : [];
        if (!hidePlayed) {
            return arr;
        }
        return arr.filter(function (it) {
            return !(it && it.UserData && it.UserData.Played);
        });
    }

    function invalidateHubHomePreferencesCache() {
        var auth = getJellyfinAuthContext();
        var uid = (auth && auth.userId) || (state.hubData && state.hubData.userId) || '';
        try {
            if (typeof saveProfileHomeRowPrefs === 'function') {
                saveProfileHomeRowPrefs(null);
            }
        } catch (eProf) {}
        if (uid) {
            try { sessionStorage.removeItem(getHubSwrStorageKey(uid)); } catch (e1) {}
            try { sessionStorage.removeItem(getClassicHubSwrKey(uid)); } catch (e2) {}
        }
        state.libraryViewData = {};
        if (state.hubData) {
            state.hubData.loaded = false;
        }
        if (auth && auth.userId && auth.token) {
            loadCinemaHubData(false);
        }
    }

    // Only server-confirmed household sessions may refresh the scoped wall cache (never cold-boot or Guest Pass state)
    function persistShowcaseWallCache() {
        try {
            if (state.configLoadedFromServer && hasHouseholdAccess() && !isGuestPassSession()) {
                var wallCache = getShowcaseItemsForWall().slice(0, 36);
                if (wallCache.length > 0 && typeof getShowcaseCacheScopeKey === 'function') {
                    saveJson(SHOWCASE_ITEMS_KEY, { scope: getShowcaseCacheScopeKey(state.config), items: wallCache });
                }
            }
        } catch (eWall) {}
    }

    function getHubSwrStorageKey(userId) {
        var pid = (state.activeProfile && state.activeProfile.id) ? state.activeProfile.id : 'default';
        return HUB_SWR_CACHE_PREFIX + normalizeGuid(userId) + '_' + pid;
    }

    function applyHubBootstrapPayload(boot, silentRefresh, saveToSwrCache, userIdForCache) {
        var kFilter = typeof filterItemsForKidsMode === 'function' ? filterItemsForKidsMode : function (arr) { return arr || []; };
        var kidsActive = typeof isKidsProfileActive === 'function' && isKidsProfileActive();
        var homePrefs = normalizeUserHomePreferences(boot.userHomePreferences);

        stampServerIdOnItems(boot.allMovies);
        stampServerIdOnItems(boot.allSeries);
        stampServerIdOnItems(boot.resumeItems);
        stampServerIdOnItems(boot.resumeAudioItems);
        stampServerIdOnItems(boot.resumeBookItems);
        stampServerIdOnItems(boot.nextUpItems);
        stampServerIdOnItems(boot.favoriteItems);
        stampServerIdOnItems(boot.collectionsItems);
        stampServerIdOnItems(boot.filteredHeroPool);

        var mappedLibLatest = [];
        if (Array.isArray(boot.libraryLatest)) {
            boot.libraryLatest.forEach(function (entry) {
                if (!entry || !entry.id) {
                    return;
                }
                stampServerIdOnItems(entry.items);
                var cleanLibItems = filterLatestPlayedIfConfigured(
                    dedupeMediaItems(kFilter(entry.items || [])),
                    homePrefs.hidePlayedInLatest
                );
                if (cleanLibItems.length > 0) {
                    mappedLibLatest.push({
                        id: entry.id,
                        name: entry.name || 'Library',
                        collectionType: entry.collectionType || '',
                        items: cleanLibItems.slice(0, 20)
                    });
                }
            });
        }

        state.hubData.userHomePreferences = homePrefs;
        state.hubData.allMovies = dedupeMediaItems(kFilter(boot.allMovies || []));
        state.hubData.allSeries = dedupeMediaItems(kFilter(boot.allSeries || []));
        state.hubData.recentMovies = filterLatestPlayedIfConfigured(state.hubData.allMovies, homePrefs.hidePlayedInLatest).slice(0, 18);
        state.hubData.recentSeries = filterLatestPlayedIfConfigured(state.hubData.allSeries, homePrefs.hidePlayedInLatest).slice(0, 18);
        state.hubData.rawHeroItems = dedupeMediaItems([].concat(state.hubData.allMovies.slice(0, 18), state.hubData.allSeries.slice(0, 18))).slice(0, 15);
        state.hubData.rawTop10Items = [];
        state.hubData.resumeItems = dedupeMediaItems(kFilter(boot.resumeItems || []));
        state.hubData.resumeAudioItems = kidsActive ? [] : dedupeMediaItems(boot.resumeAudioItems || []);
        state.hubData.resumeBookItems = kidsActive ? [] : dedupeMediaItems(boot.resumeBookItems || []);
        state.hubData.nextUpItems = dedupeMediaItems(kFilter(boot.nextUpItems || []));
        state.hubData.favoriteItems = dedupeMediaItems(kFilter(boot.favoriteItems || []));
        state.hubData.collectionsItems = dedupeMediaItems(kFilter(boot.collectionsItems || []));
        state.hubData.filteredHeroPool = dedupeMediaItems(kFilter(boot.filteredHeroPool || []));
        state.hubData.views = sortViewsByOrderedIds(Array.isArray(boot.views) ? boot.views : [], homePrefs.orderedViews);
        state.hubData.libraryLatest = mappedLibLatest;
        state.hubData.popularScores = (boot.popularScores && typeof boot.popularScores === 'object') ? boot.popularScores : {};

        var rawMoviesTotal = Number(boot.totalMoviesCount) || 0;
        var rawSeriesTotal = Number(boot.totalSeriesCount) || 0;
        var rawColsTotal = Number(boot.totalCollectionsCount) || 0;
        state.hubData.totalMoviesCount = kidsActive ? state.hubData.allMovies.length : Math.max(rawMoviesTotal, state.hubData.allMovies.length);
        state.hubData.totalSeriesCount = kidsActive ? state.hubData.allSeries.length : Math.max(rawSeriesTotal, state.hubData.allSeries.length);
        state.hubData.totalCollectionsCount = kidsActive ? state.hubData.collectionsItems.length : Math.max(rawColsTotal, state.hubData.collectionsItems.length);

        recomputeHubDerivedLists();
        state.hubData.loading = false;
        state.hubData.loaded = true;

        if (saveToSwrCache && userIdForCache) {
            saveSessionJson(getHubSwrStorageKey(userIdForCache), {
                savedAt: Date.now(),
                payload: boot
            });
        }

        persistShowcaseWallCache();

        if (!silentRefresh) {
            state.heroIndex = 0;
        }
        if (state.searchQuery) {
            var freshLocalHits = matchHubItemsLocally(state.searchQuery);
            if (freshLocalHits.length > 0) {
                state.searchResults = mergeUniqueMediaItems(freshLocalHits, state.searchResults || []);
            }
        }
        if (typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile() && typeof ensureLiveTvHubDataLoaded === 'function') {
            ensureLiveTvHubDataLoaded(false);
        }
        renderCinemaHubContents();
        enhanceLibraryListPages();
        setTimeout(function () {
            if (normalizeGuid(getJellyfinAuthContext().userId) === normalizeGuid(userIdForCache || '')) {
                loadPersonalRows(false);
            }
        }, 1200);
    }

    // Classic-fallback snapshot: profile-scoped (never shared across profiles on one Jellyfin user) and Kids-filtered on hydrate
    function getClassicHubSwrKey(userId) {
        return getHubSwrStorageKey(userId) + '_classic';
    }

    function tryHydrateHubFromSessionSwr(userId) {
        if (!userId || state.hubData.loaded) {
            return false;
        }
        try {
            var raw = sessionStorage.getItem(getClassicHubSwrKey(userId));
            if (!raw) {
                return false;
            }
            var snap = JSON.parse(raw);
            if (!snap || typeof snap !== 'object' || Date.now() - (Number(snap.ts) || 0) > 30 * 60 * 1000) {
                return false;
            }
            var snapHomePrefs = normalizeUserHomePreferences(snap.userHomePreferences);
            var kidsActive = isKidsProfileActive();
            var snapList = function (arr) { return filterItemsForKidsMode(Array.isArray(arr) ? arr : []); };
            state.hubData.userId = userId;
            state.hubData.userHomePreferences = snapHomePrefs;
            state.hubData.rawHeroItems = snapList(snap.rawHeroItems);
            state.hubData.resumeItems = snapList(snap.resumeItems);
            state.hubData.resumeAudioItems = kidsActive ? [] : snapList(snap.resumeAudioItems);
            state.hubData.resumeBookItems = kidsActive ? [] : snapList(snap.resumeBookItems);
            state.hubData.nextUpItems = snapList(snap.nextUpItems);
            state.hubData.favoriteItems = snapList(snap.favoriteItems);
            state.hubData.allMovies = snapList(snap.allMovies);
            state.hubData.allSeries = snapList(snap.allSeries);
            state.hubData.recentMovies = filterLatestPlayedIfConfigured(state.hubData.allMovies, snapHomePrefs.hidePlayedInLatest).slice(0, 18);
            state.hubData.recentSeries = filterLatestPlayedIfConfigured(state.hubData.allSeries, snapHomePrefs.hidePlayedInLatest).slice(0, 18);
            state.hubData.collectionsItems = snapList(snap.collectionsItems);
            state.hubData.libraryLatest = (Array.isArray(snap.libraryLatest) ? snap.libraryLatest : []).filter(Boolean).map(function (le) {
                return { id: le.id, name: le.name, collectionType: le.collectionType, items: snapList(le.items) };
            });
            state.hubData.totalMoviesCount = Number(snap.totalMoviesCount) || state.hubData.allMovies.length;
            state.hubData.totalSeriesCount = Number(snap.totalSeriesCount) || state.hubData.allSeries.length;
            state.hubData.totalCollectionsCount = Number(snap.totalCollectionsCount) || state.hubData.collectionsItems.length;
            state.hubData.views = sortViewsByOrderedIds(Array.isArray(snap.views) ? snap.views : [], snapHomePrefs.orderedViews);
            state.hubData.popularScores = (snap.popularScores && typeof snap.popularScores === 'object') ? snap.popularScores : {};
            recomputeHubDerivedLists();
            state.hubData.loaded = true;
            return true;
        } catch (e) {
            return false;
        }
    }

    function saveHubToSessionSwr(userId) {
        if (!userId) {
            return;
        }
        try {
            var d = state.hubData;
            sessionStorage.setItem(getClassicHubSwrKey(userId), JSON.stringify({
                ts: Date.now(),
                userHomePreferences: d.userHomePreferences || null,
                rawHeroItems: (d.rawHeroItems || []).slice(0, 15),
                resumeItems: (d.resumeItems || []).slice(0, 12),
                resumeAudioItems: (d.resumeAudioItems || []).slice(0, 12),
                resumeBookItems: (d.resumeBookItems || []).slice(0, 12),
                nextUpItems: (d.nextUpItems || []).slice(0, 12),
                favoriteItems: (d.favoriteItems || []).slice(0, 24),
                allMovies: (d.allMovies || []).slice(0, 48),
                allSeries: (d.allSeries || []).slice(0, 48),
                collectionsItems: (d.collectionsItems || []).slice(0, 36),
                libraryLatest: (d.libraryLatest || []).map(function (le) {
                    return { id: le.id, name: le.name, collectionType: le.collectionType, items: (le.items || []).slice(0, 16) };
                }),
                totalMoviesCount: d.totalMoviesCount || 0,
                totalSeriesCount: d.totalSeriesCount || 0,
                totalCollectionsCount: d.totalCollectionsCount || 0,
                views: (d.views || []).slice(0, 24),
                popularScores: d.popularScores || {}
            }));
        } catch (e) {}
    }

    function loadCinemaHubData(silentRefresh) {
        var auth = getJellyfinAuthContext();
        if (!auth.userId || !auth.token) {
            return;
        }

        var hadSwr = tryHydrateHubFromSessionSwr(auth.userId);
        if (hadSwr && !silentRefresh) {
            renderCinemaHubContents();
        }

        var reqSeq = (state.hubLoadSeq = (state.hubLoadSeq || 0) + 1);
        state.hubData.loading = true;
        state.hubData.userId = auth.userId;

        // Instant Stale-While-Revalidate (SWR) paint from sessionStorage if fresh (< 10 min)
        if (!silentRefresh && !state.hubData.loaded) {
            var swrCached = loadSessionJson(getHubSwrStorageKey(auth.userId), null);
            if (swrCached && swrCached.payload && swrCached.savedAt && (Date.now() - Number(swrCached.savedAt) < 10 * 60 * 1000)) {
                try {
                    applyHubBootstrapPayload(swrCached.payload, false, false, auth.userId);
                    silentRefresh = true;
                } catch (eSwr) {}
            }
        }

        var pid = (state.activeProfile && state.activeProfile.id) || '';
        apiFetch('/StreamFlix/Hub/Bootstrap?profileId=' + encodeURIComponent(pid)).then(function (boot) {
            if (state.hubLoadSeq !== reqSeq || normalizeGuid(getJellyfinAuthContext().userId) !== normalizeGuid(auth.userId)) {
                return;
            }
            if (!boot || !Array.isArray(boot.allMovies) || !Array.isArray(boot.allSeries)) {
                throw new Error('Invalid bootstrap payload');
            }
            applyHubBootstrapPayload(boot, silentRefresh, true, auth.userId);
        }).catch(function () {
            if (state.hubLoadSeq !== reqSeq || normalizeGuid(getJellyfinAuthContext().userId) !== normalizeGuid(auth.userId)) {
                return;
            }
            loadCinemaHubDataClassicFallback(auth, reqSeq, silentRefresh, hadSwr);
        });
    }

    function syncPostPlaybackHubProgress(playedItem, posTicks, durTicks) {
        var auth = getJellyfinAuthContext();
        if (auth && auth.userId) {
            try {
                sessionStorage.removeItem(getClassicHubSwrKey(auth.userId));
                sessionStorage.removeItem(getHubSwrStorageKey(auth.userId));
            } catch (eSwrClr) {}
        }
        var targetObj = (playedItem && typeof playedItem === 'object') ? playedItem : null;
        var rawId = targetObj ? targetObj.Id : (typeof playedItem === 'string' ? playedItem : '');
        var normId = normalizeGuid(rawId);
        var ticks = Math.max(0, Math.floor(Number(posTicks) || 0));
        var runtimeTicks = Math.max(0, Math.floor(Number(durTicks) || (targetObj && Number(targetObj.RunTimeTicks)) || 0));
        if (normId && state.hubData && state.hubData.loaded && ticks > 0) {
            var completed = runtimeTicks > 0 && (ticks / runtimeTicks) >= 0.93;
            var pct = runtimeTicks > 0 ? Math.min(100, Math.max(2, Math.round((ticks / runtimeTicks) * 100))) : 10;
            var patchItem = function (it) {
                if (!it || normalizeGuid(it.Id) !== normId) {
                    return false;
                }
                var nextUd = {};
                var prevUd = it.UserData || {};
                Object.keys(prevUd).forEach(function (k) { nextUd[k] = prevUd[k]; });
                if (completed) {
                    nextUd.PlaybackPositionTicks = 0;
                    nextUd.PlayedPercentage = 100;
                    nextUd.Played = true;
                } else {
                    nextUd.PlaybackPositionTicks = ticks;
                    nextUd.PlayedPercentage = pct;
                    nextUd.LastPlayedDate = new Date().toISOString();
                }
                if (!it.RunTimeTicks && runtimeTicks > 0) {
                    it.RunTimeTicks = runtimeTicks;
                }
                it.UserData = nextUd;
                return true;
            };
            var touched = false;
            [
                state.hubData.heroItems,
                state.hubData.rawHeroItems,
                state.hubData.filteredHeroPool,
                state.hubData.resumeItems,
                state.hubData.nextUpItems,
                state.hubData.allMovies,
                state.hubData.allSeries,
                state.hubData.recentMovies,
                state.hubData.recentSeries,
                state.hubData.top10Items,
                state.hubData.favoriteItems
            ].forEach(function (arr) {
                if (!Array.isArray(arr)) { return; }
                arr.forEach(function (it) {
                    if (patchItem(it)) {
                        touched = true;
                    }
                });
            });
            if (state.itemCache && state.itemCache[rawId]) {
                patchItem(state.itemCache[rawId]);
            }
            if (!completed && Array.isArray(state.hubData.resumeItems)) {
                var resumeCandidate = targetObj || findCachedItemById(rawId);
                if (resumeCandidate && resumeCandidate.Id && (resumeCandidate.Type === 'Movie' || resumeCandidate.Type === 'Episode' || resumeCandidate.Type === 'Video')) {
                    patchItem(resumeCandidate);
                    var filteredRes = state.hubData.resumeItems.filter(function (x) {
                        return x && normalizeGuid(x.Id) !== normId;
                    });
                    filteredRes.unshift(resumeCandidate);
                    state.hubData.resumeItems = filteredRes.slice(0, 16);
                    touched = true;
                }
            } else if (completed && Array.isArray(state.hubData.resumeItems)) {
                state.hubData.resumeItems = state.hubData.resumeItems.filter(function (x) {
                    return x && normalizeGuid(x.Id) !== normId;
                });
                touched = true;
            }
            if (touched && isOnHomeRoute() && document.getElementById('streamflix-cinema-hub')) {
                renderCinemaHubContents();
            }
        }
        setTimeout(function () {
            if (!isVideoPlayerActive()) {
                loadCinemaHubData(true);
                if (typeof loadPersonalRows === 'function') {
                    loadPersonalRows(true);
                }
            }
        }, 700);
    }

    function loadCinemaHubDataClassicFallback(auth, reqSeq, silentRefresh, hadSwr) {
        var uid = encodeURIComponent(auth.userId);
        // Only pass valid C# ItemFields enum names
        var fields = 'Overview,Genres,PrimaryImageAspectRatio,DateCreated';
        var kFilter = typeof filterItemsForKidsMode === 'function' ? filterItemsForKidsMode : function (arr) { return arr || []; };

        // Stage 1: Fast above-the-fold queries (Hero, Continue Watching, Next Up, Navigation Views & Home DisplayPreferences) so initial paint never waits on full library scans
        var pHero = fetchUserItems(uid, 'IncludeItemTypes=Movie,Series&Recursive=true&Limit=15&SortBy=DateCreated,SortName&SortOrder=Descending&Fields=' + fields);
        var pResume = fetchResumeItems(uid, fields);
        var pNextUp = apiFetch('/Shows/NextUp?userId=' + uid + '&Limit=12&Fields=' + fields).catch(function () { return { Items: [] }; });
        var pViews = fetchUserViews(uid);
        var pDispPrefs = apiFetch('/DisplayPreferences/usersettings?userId=' + uid + '&client=emby').catch(function () { return null; });
        var pUserDoc = apiFetch('/Users/' + uid).catch(function () { return null; });

        Promise.all([pHero, pResume, pNextUp, pViews, pDispPrefs, pUserDoc]).then(function (stage1) {
            if (state.hubLoadSeq !== reqSeq || normalizeGuid(getJellyfinAuthContext().userId) !== normalizeGuid(auth.userId)) {
                return null;
            }
            var rawDisp = stage1[4] || null;
            var rawUserCfg = (stage1[5] && stage1[5].Configuration) || {};
            var parsedSec = parseCustomPrefsHomeSectionsJs(rawDisp && (rawDisp.CustomPrefs || rawDisp.customPrefs));
            var fbHomePrefs = normalizeUserHomePreferences({
                hasCustomHomeSections: parsedSec.hasCustomHomeSections,
                homeSections: parsedSec.homeSections,
                orderedViews: rawUserCfg.OrderedViews || rawUserCfg.orderedViews || [],
                latestItemsExcludes: rawUserCfg.LatestItemsExcludes || rawUserCfg.latestItemsExcludes || [],
                myMediaExcludes: rawUserCfg.MyMediaExcludes || rawUserCfg.myMediaExcludes || [],
                hidePlayedInLatest: Boolean(rawUserCfg.HidePlayedInLatest || rawUserCfg.hidePlayedInLatest)
            });
            state.hubData.userHomePreferences = fbHomePrefs;
            state.hubData.rawHeroItems = kFilter((stage1[0] && stage1[0].Items) || []);
            state.hubData.resumeItems = kFilter((stage1[1] && stage1[1].Items) || []);
            state.hubData.nextUpItems = kFilter((stage1[2] && stage1[2].Items) || []);
            state.hubData.views = sortViewsByOrderedIds((stage1[3] && stage1[3].Items) || [], fbHomePrefs.orderedViews);
            if (!state.hubData.rawTop10Items || !state.hubData.rawTop10Items.length) {
                state.hubData.rawTop10Items = state.hubData.rawHeroItems.slice(0, 10);
            }

            var ltvStage1On = typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile();
            if (ltvStage1On && typeof ensureLiveTvHubDataLoaded === 'function') {
                ensureLiveTvHubDataLoaded(false);
            }

            if (!hadSwr && !silentRefresh && (state.hubData.rawHeroItems.length || state.hubData.resumeItems.length || state.hubData.views.length || ltvStage1On)) {
                recomputeHubDerivedLists();
                state.hubData.loaded = true;
                state.heroIndex = 0;
                renderCinemaHubContents();
            }

            // Stage 2: Full catalog rows & non-blocking SWR popularity scores
            var pFavs = fetchUserItems(uid, 'IncludeItemTypes=Movie,Series,Episode,BoxSet&Recursive=true&Filters=IsFavorite&Limit=48&Fields=' + fields);
            var pMovies = fetchUserItems(uid, 'IncludeItemTypes=Movie&Recursive=true&Limit=96&SortBy=DateCreated,SortName&SortOrder=Descending&Fields=' + fields);
            var pSeries = fetchUserItems(uid, 'IncludeItemTypes=Series&Recursive=true&Limit=96&SortBy=DateCreated,SortName&SortOrder=Descending&Fields=' + fields + ',ChildCount');
            var pCollections = fetchUserItems(uid, 'IncludeItemTypes=BoxSet&Recursive=true&Limit=72&SortBy=SortName&SortOrder=Ascending&Fields=' + fields);
            var popularQuery = (state.activeProfile && state.activeProfile.id)
                ? ('/StreamFlix/PopularScores?profileId=' + encodeURIComponent(state.activeProfile.id))
                : '/StreamFlix/PopularScores';
            var pPopular = apiFetch(popularQuery).catch(function () { return { scores: {} }; });

            return Promise.all([pFavs, pMovies, pSeries, pCollections, pPopular]);
        }).then(function (results) {
            if (!results || state.hubLoadSeq !== reqSeq || normalizeGuid(getJellyfinAuthContext().userId) !== normalizeGuid(auth.userId)) {
                return null;
            }
            var kidsActive = typeof isKidsProfileActive === 'function' && isKidsProfileActive();
            var fbPrefs = state.hubData.userHomePreferences || normalizeUserHomePreferences(null);
            state.hubData.favoriteItems = kFilter((results[0] && results[0].Items) || []);
            state.hubData.allMovies = kFilter((results[1] && results[1].Items) || []);
            state.hubData.allSeries = kFilter((results[2] && results[2].Items) || []);
            state.hubData.recentMovies = filterLatestPlayedIfConfigured(state.hubData.allMovies, fbPrefs.hidePlayedInLatest).slice(0, 18);
            state.hubData.recentSeries = filterLatestPlayedIfConfigured(state.hubData.allSeries, fbPrefs.hidePlayedInLatest).slice(0, 18);
            state.hubData.collectionsItems = kFilter((results[3] && results[3].Items) || []);
            var rawMoviesTotal = Number(results[1] && results[1].TotalRecordCount) || 0;
            var rawSeriesTotal = Number(results[2] && results[2].TotalRecordCount) || 0;
            var rawCollectionsTotal = Number(results[3] && results[3].TotalRecordCount) || 0;
            state.hubData.totalMoviesCount = kidsActive
                ? state.hubData.allMovies.length
                : Math.max(rawMoviesTotal, state.hubData.allMovies.length);
            state.hubData.totalSeriesCount = kidsActive
                ? state.hubData.allSeries.length
                : Math.max(rawSeriesTotal, state.hubData.allSeries.length);
            state.hubData.totalCollectionsCount = kidsActive
                ? state.hubData.collectionsItems.length
                : Math.max(rawCollectionsTotal, state.hubData.collectionsItems.length);
            state.hubData.popularScores = (results[4] && results[4].scores) || {};
            state.hubData.filteredHeroPool = [];
            state.hubData.libraryLatest = [];

            var extraPromises = [];

            if (fbPrefs.hasCustomHomeSections || fbPrefs.orderedViews.length > 0) {
                var latestExcludeMap = {};
                fbPrefs.latestItemsExcludes.forEach(function (exId) { latestExcludeMap[normalizeGuid(exId)] = true; });
                var videoViews = (state.hubData.views || []).filter(function (v) {
                    if (!v || !v.Id || latestExcludeMap[normalizeGuid(v.Id)]) {
                        return false;
                    }
                    var ct = String(v.CollectionType || '').toLowerCase();
                    return !(ct === 'music' || ct === 'books' || ct === 'audiobooks' || ct === 'photos' || ct === 'playlists' || ct === 'livetv');
                });
                if (videoViews.length > 0) {
                    extraPromises.push(
                        Promise.all(videoViews.map(function (vv) {
                            var ct = String(vv.CollectionType || '').toLowerCase();
                            var iTypes = ct === 'movies' ? 'Movie' : (ct === 'tvshows' ? 'Series' : (ct === 'boxsets' ? 'BoxSet' : 'Movie,Series,Video'));
                            var latestFilter = fbPrefs.hidePlayedInLatest ? '&Filters=IsUnplayed' : '';
                            return fetchUserItems(uid, 'ParentId=' + encodeURIComponent(vv.Id) + '&Recursive=true&IncludeItemTypes=' + iTypes + latestFilter + '&Limit=20&SortBy=DateCreated,SortName&SortOrder=Descending&Fields=' + fields)
                                .then(function (r) { return { view: vv, items: (r && r.Items) || [] }; })
                                .catch(function () { return { view: vv, items: [] }; });
                        })).then(function (libLatestList) {
                            var builtLatest = [];
                            libLatestList.forEach(function (entry) {
                                var cleaned = filterLatestPlayedIfConfigured(dedupeMediaItems(kFilter(entry.items)), fbPrefs.hidePlayedInLatest).slice(0, 20);
                                if (cleaned.length > 0) {
                                    builtLatest.push({
                                        id: entry.view.Id,
                                        name: entry.view.Name || 'Library',
                                        collectionType: String(entry.view.CollectionType || '').toLowerCase(),
                                        items: cleaned
                                    });
                                }
                            });
                            state.hubData.libraryLatest = builtLatest;
                        })
                    );
                }
            }

            var heroLibs = (state.config && Array.isArray(state.config.heroLibraryIds)) ? state.config.heroLibraryIds : [];
            if (heroLibs.length > 0) {
                var libPromises = heroLibs.map(function (libId) {
                    return fetchUserItems(uid, 'ParentId=' + encodeURIComponent(libId) + '&Recursive=true&IncludeItemTypes=Movie,Series&Limit=60&SortBy=DateCreated,SortName&SortOrder=Descending&Fields=' + fields)
                        .catch(function () { return { Items: [] }; });
                });
                extraPromises.push(
                    Promise.all(libPromises).then(function (libResults) {
                        var combinedHeroPool = [];
                        libResults.forEach(function (lr) {
                            combinedHeroPool = combinedHeroPool.concat((lr && lr.Items) || []);
                        });
                        state.hubData.filteredHeroPool = kFilter(dedupeMediaItems(combinedHeroPool));
                    })
                );
            }

            // Only query Collections/BoxSets library views by ParentId when top-level BoxSet query returned nothing
            if (state.hubData.collectionsItems.length === 0) {
                var boxsetViews = state.hubData.views.filter(function (v) {
                    var ct = (v && v.CollectionType || '').toLowerCase();
                    var nm = (v && v.Name || '').toLowerCase();
                    return ct === 'boxsets' || nm.indexOf('collection') !== -1;
                });
                boxsetViews.forEach(function (bv) {
                    extraPromises.push(
                        fetchUserItems(uid, 'ParentId=' + encodeURIComponent(bv.Id) + '&Recursive=true&Limit=72&SortBy=SortName&SortOrder=Ascending&Fields=' + fields)
                            .then(function (bRes) {
                                var seenCol = {};
                                state.hubData.collectionsItems.forEach(function (c) {
                                    if (c && c.Id) { seenCol[normalizeGuid(c.Id)] = true; }
                                });
                                ((bRes && bRes.Items) || []).forEach(function (it) {
                                    if (it && it.Id && !seenCol[normalizeGuid(it.Id)] && it.Type !== 'Episode' && it.Type !== 'Season') {
                                        seenCol[normalizeGuid(it.Id)] = true;
                                        state.hubData.collectionsItems.push(it);
                                    }
                                });
                            })
                            .catch(function () {})
                    );
                });
            }

            // Fallback: if top-level Recursive queries returned no movies/series but the user has library views, query each view by ParentId
            if (state.hubData.allMovies.length === 0 && state.hubData.allSeries.length === 0 && state.hubData.views.length > 0) {
                var viewPromises = state.hubData.views.map(function (v) {
                    return fetchUserItems(uid, 'ParentId=' + encodeURIComponent(v.Id) + '&Recursive=true&IncludeItemTypes=Movie,Series,BoxSet,Video&Limit=60&SortBy=DateCreated,SortName&SortOrder=Descending&Fields=' + fields);
                });
                extraPromises.push(
                    Promise.all(viewPromises).then(function (viewResList) {
                        var seenIds = {};
                        viewResList.forEach(function (vr) {
                            ((vr && vr.Items) || []).forEach(function (it) {
                                if (!it || !it.Id || seenIds[it.Id]) {
                                    return;
                                }
                                seenIds[it.Id] = true;
                                if (it.Type === 'Series') {
                                    state.hubData.allSeries.push(it);
                                } else if (it.Type === 'BoxSet') {
                                    state.hubData.collectionsItems.push(it);
                                } else {
                                    state.hubData.allMovies.push(it);
                                }
                            });
                        });
                        state.hubData.recentMovies = state.hubData.allMovies.slice(0, 18);
                        state.hubData.recentSeries = state.hubData.allSeries.slice(0, 18);
                        if (!state.hubData.totalMoviesCount) {
                            state.hubData.totalMoviesCount = state.hubData.allMovies.length;
                        }
                        if (!state.hubData.totalSeriesCount) {
                            state.hubData.totalSeriesCount = state.hubData.allSeries.length;
                        }
                        if (!state.hubData.totalCollectionsCount) {
                            state.hubData.totalCollectionsCount = state.hubData.collectionsItems.length;
                        }
                    })
                );
            }

            return Promise.all(extraPromises);
        }).then(function () {
            if (state.hubLoadSeq !== reqSeq || normalizeGuid(getJellyfinAuthContext().userId) !== normalizeGuid(auth.userId)) {
                return;
            }
            recomputeHubDerivedLists();
            state.hubData.loading = false;
            state.hubData.loaded = true;
            saveHubToSessionSwr(auth.userId);
            persistShowcaseWallCache();
            if (state.searchQuery) {
                var freshLocalHits = matchHubItemsLocally(state.searchQuery);
                if (freshLocalHits.length > 0) {
                    state.searchResults = mergeUniqueMediaItems(freshLocalHits, state.searchResults || []);
                }
            }
            renderCinemaHubContents();
            enhanceLibraryListPages();
            setTimeout(function () {
                if (normalizeGuid(getJellyfinAuthContext().userId) === normalizeGuid(auth.userId)) {
                    loadPersonalRows(false);
                    if (typeof isLiveTvEnabledForCurrentProfile === 'function' && isLiveTvEnabledForCurrentProfile() && typeof ensureLiveTvHubDataLoaded === 'function') {
                        ensureLiveTvHubDataLoaded(false);
                    }
                }
            }, 1200);
        }).catch(function () {
            if (state.hubLoadSeq === reqSeq) {
                state.hubData.loading = false;
            }
        });
    }
