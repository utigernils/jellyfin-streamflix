                function renderDiagnosticOutput(outBox, res, fallbackSummary) {
                    var st = (res && res.status) || 'ok';
                    var dotClass = st === 'ok' ? 'ok' : (st === 'warn' ? 'warn' : 'bad');
                    var rows = ((res && res.checks) || []).map(function (c) {
                        var cst = c.status || 'ok';
                        var pillLabel = cst === 'ok' ? 'PASS' : (cst === 'warn' ? 'WARN' : 'ERROR');
                        var codeBadge = c.code ? '<span class="bfx-hc-code">' + esc(c.code) + '</span>' : '';
                        return ''
                            + '<div class="bfx-oauth-check">'
                            + '  <span class="bfx-oauth-pill ' + esc(cst) + '">' + pillLabel + '</span>'
                            + '  <div>' + codeBadge + '<strong>' + esc(c.label) + ':</strong> ' + esc(c.detail) + '</div>'
                            + '</div>';
                    }).join('');
                    outBox.innerHTML = ''
                        + '<div class="bfx-oauth-summary"><span class="bfx-dot ' + dotClass + '"></span><span>' + esc((res && res.summary) || fallbackSummary) + '</span></div>'
                        + rows;
                }

                $('#StreamFlixTestOAuthBtn').addEventListener('click', function () {
                    var btn = $('#StreamFlixTestOAuthBtn');
                    var outBox = $('#StreamFlixOAuthTestResult');
                    btn.disabled = true;
                    btn.textContent = 'Testing…';
                    outBox.classList.remove('hide');
                    outBox.innerHTML = '<div class="bfx-oauth-summary">Checking Client ID, URIs &amp; Google reachability…</div>';

                    var rawEmails = String($('#ApprovedGoogleEmails').value || '')
                        .split(/[\r\n,;]+/)
                        .map(function (s) { return s.trim(); })
                        .filter(Boolean);

                    streamflixApi('POST', 'TestOAuthConfig', {
                        googleClientId: $('#GoogleClientId').value,
                        originUri: $('#StreamFlixOriginUri').textContent,
                        redirectUris: [
                            $('#StreamFlixRedirectUri1').textContent,
                            $('#StreamFlixRedirectUri2').textContent
                        ],
                        approvedEmails: rawEmails
                    }).then(function (res) {
                        btn.disabled = false;
                        btn.textContent = '✓ Test OAuth Config';
                        renderDiagnosticOutput(outBox, res, 'OAuth validation complete.');
                    }).catch(function (err) {
                        btn.disabled = false;
                        btn.textContent = '✓ Test OAuth Config';
                        outBox.innerHTML = '<div class="bfx-oauth-summary"><span class="bfx-dot bad"></span><span>' + esc(err.message || 'Validation request failed.') + '</span></div>';
                    });
                });

                $('#StreamFlixTestOidcBtn').addEventListener('click', function () {
                    var btn = $('#StreamFlixTestOidcBtn');
                    var outBox = $('#StreamFlixOidcTestResult');
                    btn.disabled = true;
                    btn.textContent = 'Testing…';
                    outBox.classList.remove('hide');
                    outBox.innerHTML = '<div class="bfx-oauth-summary">Fetching OIDC .well-known discovery &amp; JWKS signing keys…</div>';

                    streamflixApi('POST', 'TestOidcConfig', {
                        oidcIssuerUrl: $('#OidcIssuerUrl').value,
                        oidcClientId: $('#OidcClientId').value,
                        callbackUri: $('#StreamFlixOidcCallbackUri').textContent,
                        oidcRequireAllowlist: $('#OidcRequireAllowlist').checked,
                        approvedOidcUsers: parseOidcUsers($('#ApprovedOidcUsers').value)
                    }).then(function (res) {
                        btn.disabled = false;
                        btn.textContent = '✓ Test OIDC Discovery';
                        renderDiagnosticOutput(outBox, res, 'OIDC validation complete.');
                    }).catch(function (err) {
                        btn.disabled = false;
                        btn.textContent = '✓ Test OIDC Discovery';
                        outBox.innerHTML = '<div class="bfx-oauth-summary"><span class="bfx-dot bad"></span><span>' + esc(err.message || 'OIDC discovery check failed.') + '</span></div>';
                    });
                });

                $('#StreamFlixTestSeerrBtn').addEventListener('click', function () {
                    var btn = $('#StreamFlixTestSeerrBtn');
                    var outBox = $('#StreamFlixSeerrTestResult');
                    btn.disabled = true;
                    btn.textContent = 'Testing…';
                    outBox.classList.remove('hide');
                    outBox.innerHTML = '<div class="bfx-oauth-summary">Testing Seerr reachability &amp; API key…</div>';

                    var typedKey = $('#SeerrApiKey').value.trim();
                    var sendKey = typedKey ? typedKey : ((secretState.seerrSaved && !secretState.seerrClear) ? '__KEEP__' : '');

                    streamflixApi('POST', 'Seerr/Test', {
                        seerrUrl: $('#SeerrUrl').value.trim(),
                        seerrApiKey: sendKey
                    }).then(function (res) {
                        btn.disabled = false;
                        btn.textContent = '✓ Test Seerr Connection';
                        renderDiagnosticOutput(outBox, res, 'Seerr check complete.');
                    }).catch(function (err) {
                        btn.disabled = false;
                        btn.textContent = '✓ Test Seerr Connection';
                        outBox.innerHTML = '<div class="bfx-oauth-summary"><span class="bfx-dot bad"></span><span>' + esc(err.message || 'Seerr connection check failed.') + '</span></div>';
                    });
                });

                Array.prototype.forEach.call(page.querySelectorAll('[data-copy]'), function (btn) {
                    btn.addEventListener('click', function () {
                        var targetEl = $('#' + btn.getAttribute('data-copy'));
                        var text = targetEl ? targetEl.textContent : '';
                        var orig = btn.getAttribute('data-orig-label') || btn.textContent;
                        btn.setAttribute('data-orig-label', orig);
                        var done = function () {
                            if (btn._copyTimer) {
                                clearTimeout(btn._copyTimer);
                            }
                            btn.textContent = 'Copied';
                            btn._copyTimer = setTimeout(function () {
                                btn.textContent = orig;
                                btn._copyTimer = null;
                            }, 1400);
                        };
                        if (navigator.clipboard && navigator.clipboard.writeText) {
                            navigator.clipboard.writeText(text).then(done, function () { toast(text); });
                        } else {
                            toast(text);
                        }
                    });
                });

                function onAuthOrStatusChange() {
                    if (profiles.length) {
                        renderProfiles();
                    } else {
                        renderStatus();
                    }
                }

                ['#GoogleClientId', '#ApprovedGoogleEmails', '#OidcProviderName', '#OidcIssuerUrl', '#OidcClientId', '#ApprovedOidcUsers', '#SeerrUrl', '#SeerrApiKey'].forEach(function (sel) {
                    $(sel).addEventListener('input', onAuthOrStatusChange);
                });
                function syncAccentUi(hex) {
                    var clean = safeHexColor(hex);
                    $('#CustomAccentColor').value = clean.toUpperCase();
                    $('#CustomAccentColorPicker').value = clean.length === 4
                        ? ('#' + clean[1] + clean[1] + clean[2] + clean[2] + clean[3] + clean[3]).toLowerCase()
                        : clean.toLowerCase();
                    $('#StreamFlixConfigLogo').style.background = clean;
                    // Preview the accent across the whole admin page (tabs, buttons, checkboxes, badges)
                    var fullHex = clean.length === 4
                        ? ('#' + clean[1] + clean[1] + clean[2] + clean[2] + clean[3] + clean[3])
                        : clean;
                    var rgbParts = [1, 3, 5].map(function (i) { return parseInt(fullHex.substr(i, 2), 16) || 0; });
                    var darkHex = '#' + rgbParts.map(function (v) { return ('0' + Math.round(v * 0.82).toString(16)).slice(-2); }).join('');
                    var cfgRootStyle = document.documentElement && document.documentElement.style;
                    if (cfgRootStyle && typeof cfgRootStyle.setProperty === 'function') {
                        cfgRootStyle.setProperty('--bfx-cfg-accent', fullHex);
                        cfgRootStyle.setProperty('--bfx-cfg-accent-rgb', rgbParts.join(', '));
                        cfgRootStyle.setProperty('--bfx-cfg-accent-dark', darkHex);
                    }
                    Array.prototype.forEach.call(page.querySelectorAll('[data-accent-preset]'), function (sw) {
                        sw.classList.toggle('is-selected', String(sw.getAttribute('data-accent-preset') || '').toLowerCase() === clean.toLowerCase());
                    });
                }

                $('#CustomAccentColorPicker').addEventListener('input', function () {
                    syncAccentUi($('#CustomAccentColorPicker').value);
                });
                $('#CustomAccentColor').addEventListener('change', function () {
                    syncAccentUi($('#CustomAccentColor').value);
                });
                $('#StreamFlixAccentPresets').addEventListener('click', function (e) {
                    var sw = e.target.closest('button[data-accent-preset]');
                    if (sw) {
                        syncAccentUi(sw.getAttribute('data-accent-preset'));
                    }
                });

                function syncEmptyPasswordRemediationUi(list) {
                    if (Array.isArray(list)) {
                        emptyPasswordProfiles = list.filter(function (x) { return x && (x.label || x.profileName || x.username); });
                    }
                    var count = emptyPasswordProfiles.length;
                    var warnBox = $('#StreamFlixEmptyPwdWarning');
                    var summaryEl = $('#StreamFlixEmptyPwdSummary');
                    var healthBtn = $('#StreamFlixRandomizeEmptyPwdHealthBtn');
                    if (warnBox) {
                        warnBox.classList.toggle('hide', count === 0);
                    }
                    if (healthBtn) {
                        healthBtn.classList.toggle('hide', count === 0);
                    }
                    if (summaryEl && count > 0) {
                        var labels = emptyPasswordProfiles.map(function (x) {
                            return x.label || x.profileName || x.username;
                        });
                        summaryEl.innerHTML = '<strong>' + count + ' linked non-admin Jellyfin user(s) have an empty password:</strong> '
                            + esc(labels.join(', '))
                            + '. Assign random 256-bit passwords to close native passwordless login without touching admin accounts or existing passwords.';
                    } else if (summaryEl) {
                        summaryEl.innerHTML = '';
                    }
                }

                function refreshEmptyPasswordStatus() {
                    streamflixApi('GET', 'AdminConfig').then(function (cfg) {
                        syncEmptyPasswordRemediationUi(cfg && cfg.emptyPasswordProfiles);
                    }).catch(function () {});
                }

                function setRandomizeEmptyPwdButtonsBusy(busy) {
                    var btns = [
                        $('#StreamFlixRandomizeEmptyPwdProfilesBtn'),
                        $('#StreamFlixRandomizeEmptyPwdHealthBtn'),
                        $('#StreamFlixRandomizeEmptyPwdInlineBtn')
                    ];
                    btns.forEach(function (b) {
                        if (!b) {
                            return;
                        }
                        b.disabled = Boolean(busy);
                        b.textContent = busy ? 'Randomizing…' : 'Randomize Empty Passwords';
                    });
                }

                function runRandomizeEmptyPasswords() {
                    if (randomizePasswordsBusy) {
                        return Promise.resolve(null);
                    }
                    randomizePasswordsBusy = true;
                    setRandomizeEmptyPwdButtonsBusy(true);
                    return streamflixApi('POST', 'Admin/RandomizeEmptyPasswords', {}).then(function (res) {
                        randomizePasswordsBusy = false;
                        setRandomizeEmptyPwdButtonsBusy(false);
                        toast((res && res.message) || 'Passwordless linked users updated.');
                        syncEmptyPasswordRemediationUi(res && res.emptyPasswordProfiles);
                        loadProfiles();
                        return runHealthCheckNow().then(function () { return res; });
                    }).catch(function (err) {
                        randomizePasswordsBusy = false;
                        setRandomizeEmptyPwdButtonsBusy(false);
                        toast((err && err.message) || 'Could not randomize empty passwords.');
                        return null;
                    });
                }

                function runHealthCheckNow() {
                    var btn = $('#StreamFlixHealthCheckBtn');
                    var panel = $('#StreamFlixHealthCheckPanel');
                    btn.disabled = true;
                    btn.textContent = 'Checking…';
                    panel.classList.remove('hide');
                    panel.innerHTML = '<div class="bfx-oauth-summary">Running 10-point StreamFlix 1.0 system &amp; proxy health check…</div>';
                    return streamflixApi('GET', 'Admin/HealthCheck').then(function (res) {
                        btn.disabled = false;
                        btn.textContent = 'Run Health Check';
                        renderDiagnosticOutput(panel, res, 'Health check complete.');
                        var emptyList = (res && Array.isArray(res.emptyPasswordProfiles)) ? res.emptyPasswordProfiles : [];
                        syncEmptyPasswordRemediationUi(emptyList);
                        if (emptyList.length > 0) {
                            var bar = document.createElement('div');
                            bar.className = 'bfx-hc-remediate-bar';
                            bar.innerHTML = '<span>Assign random 256-bit passwords to the ' + emptyList.length + ' passwordless linked non-admin user(s) above.</span>'
                                + '<button type="button" class="bfx-btn bfx-btn-sm bfx-btn-red" id="StreamFlixRandomizeEmptyPwdInlineBtn" data-randomize-empty-pwds="1">Randomize Empty Passwords</button>';
                            panel.appendChild(bar);
                            if (randomizePasswordsBusy) {
                                setRandomizeEmptyPwdButtonsBusy(true);
                            }
                        }
                        return res;
                    }).catch(function (err) {
                        btn.disabled = false;
                        btn.textContent = 'Run Health Check';
                        panel.innerHTML = '<div class="bfx-oauth-summary"><span class="bfx-dot bad"></span><span>' + esc((err && err.message) || 'Health check failed.') + '</span></div>';
                        return null;
                    });
                }

                $('#StreamFlixHealthCheckBtn').addEventListener('click', runHealthCheckNow);
                if ($('#StreamFlixRandomizeEmptyPwdProfilesBtn')) {
                    $('#StreamFlixRandomizeEmptyPwdProfilesBtn').addEventListener('click', runRandomizeEmptyPasswords);
                }
                if ($('#StreamFlixRandomizeEmptyPwdHealthBtn')) {
                    $('#StreamFlixRandomizeEmptyPwdHealthBtn').addEventListener('click', runRandomizeEmptyPasswords);
                }
                if ($('#StreamFlixHealthCheckPanel')) {
                    $('#StreamFlixHealthCheckPanel').addEventListener('click', function (e) {
                        if (e.target && e.target.closest && e.target.closest('[data-randomize-empty-pwds="1"]')) {
                            runRandomizeEmptyPasswords();
                        }
                    });
                }

                $('#StreamFlixRepairProfilesBtn').addEventListener('click', function () {
                    var btn = $('#StreamFlixRepairProfilesBtn');
                    btn.disabled = true;
                    btn.textContent = 'Repairing…';
                    streamflixApi('POST', 'AdminConfig/RepairProfiles', {}).then(function (res) {
                        btn.disabled = false;
                        btn.textContent = '🔧 Repair Profile Links';
                        toast((res && res.message) || 'Profile check complete.');
                        loadProfiles();
                        runHealthCheckNow();
                    }).catch(function (err) {
                        btn.disabled = false;
                        btn.textContent = '🔧 Repair Profile Links';
                        toast((err && err.message) || 'Could not repair profile links.');
                    });
                });

                $('#StreamFlixExportBackupBtn').addEventListener('click', function () {
                    var btn = $('#StreamFlixExportBackupBtn');
                    var incSecrets = Boolean($('#StreamFlixExportIncludeSecrets') && $('#StreamFlixExportIncludeSecrets').checked);
                    btn.disabled = true;
                    streamflixApi('GET', 'AdminConfig/Export' + (incSecrets ? '?includeSecrets=true' : '')).then(function (backup) {
                        btn.disabled = false;
                        var jsonStr = JSON.stringify(backup, null, 2);
                        var blob = new Blob([jsonStr], { type: 'application/json' });
                        var url = URL.createObjectURL(blob);
                        var a = document.createElement('a');
                        var datePart = new Date().toISOString().slice(0, 10);
                        a.href = url;
                        a.download = 'streamflix-backup-v1-' + datePart + (incSecrets ? '-with-secrets' : '') + '.json';
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
                        toast('Exported StreamFlix JSON snapshot.');
                    }).catch(function (err) {
                        btn.disabled = false;
                        toast((err && err.message) || 'Export failed.');
                    });
                });

                var pendingImportPayload = null;
                var pendingImportScope = 'all';

                function closeImportPreviewModal() {
                    pendingImportPayload = null;
                    var m = $('#StreamFlixImportPreviewModal');
                    if (m) {
                        m.classList.add('hide');
                        if (m.parentNode !== page) {
                            page.appendChild(m);
                        }
                    }
                }

                function openImportPreviewModal(fileName, parsed) {
                    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                        toast('Selected file is not a valid StreamFlix configuration object.');
                        return;
                    }
                    pendingImportPayload = parsed;
                    pendingImportScope = 'all';
                    var profList = Array.isArray(parsed.profiles) ? parsed.profiles : [];
                    var exportedWhen = parsed.exportedAtUtc ? new Date(parsed.exportedAtUtc).toLocaleString() : 'Unknown date';
                    var presetName = String(parsed.visualPreset || 'netflix');
                    var scaleName = String(parsed.uiScale || 'standard') === 'large' ? 'Large' : 'Standard';
                    var langName = String(parsed.uiLanguage || 'auto').toUpperCase();
                    var profChips = profList.length
                        ? profList.slice(0, 8).map(function (p) {
                            return '<span class="bfx-badge" style="margin:2px 4px 2px 0;">' + esc((p.avatarEmoji ? p.avatarEmoji + ' ' : '') + (p.name || 'Profile')) + '</span>';
                        }).join('') + (profList.length > 8 ? '<span class="bfx-badge muted">+' + (profList.length - 8) + ' more</span>' : '')
                        : '<span style="opacity:.65;">None included in file (existing profiles kept)</span>';

                    $('#StreamFlixImportModalSub').textContent = 'File: ' + fileName + (parsed.pluginVersion ? (' · v' + parsed.pluginVersion) : '');
                    $('#StreamFlixImportPreviewSummary').innerHTML = ''
                        + '<div><strong>Exported:</strong> ' + esc(exportedWhen) + (parsed.includesSecrets ? ' <span class="bfx-badge amber">Includes Secrets</span>' : ' <span class="bfx-badge green">Sanitized (No Secrets)</span>') + '</div>'
                        + '<div style="margin-top:4px;"><strong>Appearance:</strong> Theme <code>' + esc(presetName) + '</code> · UI Size <code>' + esc(scaleName) + '</code> · Language <code>' + esc(langName) + '</code></div>'
                        + '<div style="margin-top:6px;"><strong>Profiles (' + profList.length + '):</strong> ' + profChips + '</div>';

                    var modalEl = $('#StreamFlixImportPreviewModal');
                    Array.prototype.forEach.call(modalEl.querySelectorAll('[data-import-scope]'), function (btn) {
                        btn.classList.toggle('is-selected', btn.getAttribute('data-import-scope') === 'all');
                    });
                    modalEl.classList.add('bfx-portal-backdrop');
                    if (modalEl.parentNode !== document.body) {
                        document.body.appendChild(modalEl);
                    }
                    modalEl.classList.remove('hide');
                }

                function handleBackupFileSelected(file) {
                    if (!file) {
                        return;
                    }
                    if (file.size > 5 * 1024 * 1024) {
                        toast('Backup file is too large (max 5 MB).');
                        return;
                    }
                    var reader = new FileReader();
                    reader.onload = function () {
                        var parsed = null;
                        try {
                            parsed = JSON.parse(String(reader.result || ''));
                        } catch (eJson) {
                            toast('Selected file is not valid JSON (SF-REQ-740).');
                            return;
                        }
                        openImportPreviewModal(file.name, parsed);
                    };
                    reader.readAsText(file);
                }

                Array.prototype.forEach.call($('#StreamFlixImportScopeChoices').querySelectorAll('[data-import-scope]'), function (sBtn) {
                    sBtn.addEventListener('click', function () {
                        pendingImportScope = sBtn.getAttribute('data-import-scope') === 'layout' ? 'layout' : 'all';
                        Array.prototype.forEach.call($('#StreamFlixImportScopeChoices').querySelectorAll('[data-import-scope]'), function (b) {
                            b.classList.toggle('is-selected', b === sBtn);
                        });
                    });
                });
                $('#StreamFlixImportCancelBtn').addEventListener('click', closeImportPreviewModal);
                $('#StreamFlixImportConfirmBtn').addEventListener('click', function () {
                    if (!pendingImportPayload) {
                        closeImportPreviewModal();
                        return;
                    }
                    var payloadToSend = {};
                    Object.keys(pendingImportPayload).forEach(function (k) {
                        if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') {
                            payloadToSend[k] = pendingImportPayload[k];
                        }
                    });
                    payloadToSend.importScope = pendingImportScope;
                    var scopeLabel = pendingImportScope === 'layout' ? 'Appearance & Home layout' : 'Full configuration backup';
                    closeImportPreviewModal();
                    Dashboard.showLoadingMsg();
                    streamflixApi('POST', 'AdminConfig/Import', payloadToSend).then(function (res) {
                        Dashboard.hideLoadingMsg();
                        if (res && res.adminConfig) {
                            applyAdminConfig(res.adminConfig);
                        }
                        loadProfiles();
                        if (typeof window.__STREAMFLIX_REFRESH_CONFIG__ === 'function') {
                            window.__STREAMFLIX_REFRESH_CONFIG__();
                        }
                        toast(scopeLabel + ' restored successfully.');
                    }).catch(function (err) {
                        Dashboard.hideLoadingMsg();
                        toast((err && err.message) || 'Backup import failed.');
                    });
                });

                $('#StreamFlixImportBackupBtn').addEventListener('click', function () {
                    $('#StreamFlixImportFileInput').value = '';
                    $('#StreamFlixImportFileInput').click();
                });
                var dropZone = $('#StreamFlixBackupDropZone');
                if (dropZone) {
                    dropZone.addEventListener('click', function () {
                        $('#StreamFlixImportFileInput').value = '';
                        $('#StreamFlixImportFileInput').click();
                    });
                    dropZone.addEventListener('keydown', function (ev) {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                            ev.preventDefault();
                            $('#StreamFlixImportFileInput').value = '';
                            $('#StreamFlixImportFileInput').click();
                        }
                    });
                    ['dragenter', 'dragover'].forEach(function (evName) {
                        dropZone.addEventListener(evName, function (ev) {
                            ev.preventDefault();
                            ev.stopPropagation();
                            dropZone.classList.add('is-dragover');
                        });
                    });
                    ['dragleave', 'drop'].forEach(function (evName) {
                        dropZone.addEventListener(evName, function (ev) {
                            ev.preventDefault();
                            ev.stopPropagation();
                            dropZone.classList.remove('is-dragover');
                        });
                    });
                    dropZone.addEventListener('drop', function (ev) {
                        var dt = ev.dataTransfer;
                        var droppedFile = dt && dt.files && dt.files[0];
                        if (droppedFile) {
                            handleBackupFileSelected(droppedFile);
                        }
                    });
                }
                $('#StreamFlixImportFileInput').addEventListener('change', function () {
                    var file = $('#StreamFlixImportFileInput').files && $('#StreamFlixImportFileInput').files[0];
                    handleBackupFileSelected(file);
                });

                $('#CustomBrandName').addEventListener('input', function () {
                    var val = $('#CustomBrandName').value.trim();
                    $('#StreamFlixConfigLogo').textContent = (val || 'STREAMFLIX').toUpperCase();
                });
                [
                    '#EnableStreamFlixUi',
                    '#EnableGoogleSignIn',
                    '#EnableCustomOidc',
                    '#OidcRequireAllowlist',
                    '#AllowStandardJellyfinLogin',
                    '#AllowTvQuickConnect',
                    '#AllowAdminFallbackLogin',
                    '#AdminFallbackLanOnly',
                    '#BypassLoginGateOnLan',
                    '#TreatTailscaleAsLocalLan',
                    '#EnableGuestPasses',
                    '#EnableWatchTogether',
                    '#EnableLiveTv',
                    '#EnableHeroTrailerPreview',
                    '#AllowHeroTrailerAudio',
                    '#EnableRichDetailBadges',
                    '#EnableSkipIntro',
                    '#ShowLibrariesInNav',
                    '#ShowHeroAdvanced',
                    '#EnableSeerr'
                ].forEach(function (sel) {
                    $(sel).addEventListener('change', onAuthOrStatusChange);
                });
                $('#ShowLibrariesInNav').addEventListener('change', function () {
                    var wrap = $('#StreamFlixNavLibrariesWrap');
                    if (wrap) {
                        wrap.classList.toggle('hide', !$('#ShowLibrariesInNav').checked);
                    }
                });
                $('#EnableLiveTv').addEventListener('change', function () {
                    if ($('#EnableLiveTv').checked) {
                        var ltvBuiltIn = page.querySelector('input[data-nav-builtin="livetv"]');
                        if (ltvBuiltIn) {
                            ltvBuiltIn.checked = true;
                        }
                    }
                });
                Array.prototype.forEach.call(page.querySelectorAll('input[data-nav-builtin]'), function (cb) {
                    cb.addEventListener('change', function () {
                        if (!navLibsTouched && selectedNavLibIds.length === 0) {
                            renderNavLibraries();
                        }
                    });
                });

                var CANONICAL_HOME_ROWS = [
                    { id: 'resume', label: 'Continue Watching' },
                    { id: 'nextup', label: 'Next Up' },
                    { id: 'livetv', label: 'Live TV · On Now (when Live TV enabled)' },
                    { id: 'personal', label: 'Top Picks for You' },
                    { id: 'because', label: 'Because You Watched (Dynamic)' },
                    { id: 'top10', label: 'Top 10 Today' },
                    { id: 'seerrtrending', label: 'Trending Now (Seerr)' },
                    { id: 'mylist', label: 'My List' },
                    { id: 'acclaimed', label: 'Critically Acclaimed' },
                    { id: 'movies', label: 'New Movies' },
                    { id: 'series', label: 'New Shows' },
                    { id: 'seerrmovies', label: 'Popular Movies to Request (Seerr)' },
                    { id: 'seerrtv', label: 'Popular Series to Request (Seerr)' },
                    { id: 'gems', label: 'Hidden Gems' },
                    { id: 'collections', label: 'Collections' },
                    { id: 'watchagain', label: 'Watch It Again' }
                ];
                var currentHomeRowOrder = CANONICAL_HOME_ROWS.map(function (r) { return r.id; });
                var currentHomeHiddenMap = {};

                function normalizeAdminHomeRowState(orderList, hiddenList) {
                    var seen = {};
                    var nextOrder = [];
                    (Array.isArray(orderList) ? orderList : []).forEach(function (id) {
                        var clean = String(id || '').trim().toLowerCase();
                        if (!seen[clean] && CANONICAL_HOME_ROWS.some(function (r) { return r.id === clean; })) {
                            seen[clean] = true;
                            nextOrder.push(clean);
                        }
                    });
                    CANONICAL_HOME_ROWS.forEach(function (r) {
                        if (!seen[r.id]) {
                            seen[r.id] = true;
                            nextOrder.push(r.id);
                        }
                    });
                    currentHomeRowOrder = nextOrder;
                    currentHomeHiddenMap = {};
                    (Array.isArray(hiddenList) ? hiddenList : []).forEach(function (id) {
                        var clean = String(id || '').trim().toLowerCase();
                        if (clean) {
                            currentHomeHiddenMap[clean] = true;
                        }
                    });
                }

                function renderHomeRowsEditor() {
                    var host = $('#StreamFlixHomeRowsEditor');
                    if (!host) {
                        return;
                    }
                    var labelMap = {};
                    CANONICAL_HOME_ROWS.forEach(function (r) { labelMap[r.id] = r.label; });
                    host.innerHTML = currentHomeRowOrder.map(function (id, idx) {
                        var checked = !currentHomeHiddenMap[id];
                        return ''
                            + '<div class="bfx-row" data-home-row-id="' + esc(id) + '" style="justify-content:space-between; padding:7px 10px; border-radius:8px; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.08);">'
                            + '  <label style="display:inline-flex; align-items:center; gap:8px; cursor:pointer; font-size:13px; font-weight:600;">'
                            + '    <input type="checkbox" data-home-row-cb="' + esc(id) + '"' + (checked ? ' checked' : '') + ' />'
                            + '    <span>' + esc(labelMap[id] || id) + '</span>'
                            + '  </label>'
                            + '  <div class="bfx-row" style="gap:4px;">'
                            + '    <button type="button" class="bfx-btn bfx-btn-sm" data-home-row-move="-1" data-row-idx="' + idx + '"' + (idx === 0 ? ' disabled' : '') + ' title="Move up">▲</button>'
                            + '    <button type="button" class="bfx-btn bfx-btn-sm" data-home-row-move="1" data-row-idx="' + idx + '"' + (idx === currentHomeRowOrder.length - 1 ? ' disabled' : '') + ' title="Move down">▼</button>'
                            + '  </div>'
                            + '</div>';
                    }).join('');

                    Array.prototype.forEach.call(host.querySelectorAll('input[data-home-row-cb]'), function (cb) {
                        cb.addEventListener('change', function () {
                            var rid = cb.getAttribute('data-home-row-cb');
                            if (rid) {
                                if (cb.checked) {
                                    delete currentHomeHiddenMap[rid];
                                } else {
                                    currentHomeHiddenMap[rid] = true;
                                }
                            }
                        });
                    });
                    Array.prototype.forEach.call(host.querySelectorAll('button[data-home-row-move]'), function (btn) {
                        btn.addEventListener('click', function () {
                            var idx = parseInt(btn.getAttribute('data-row-idx'), 10);
                            var dir = parseInt(btn.getAttribute('data-home-row-move'), 10);
                            var target = idx + dir;
                            if (idx >= 0 && target >= 0 && target < currentHomeRowOrder.length) {
                                var tmp = currentHomeRowOrder[idx];
                                currentHomeRowOrder[idx] = currentHomeRowOrder[target];
                                currentHomeRowOrder[target] = tmp;
                                renderHomeRowsEditor();
                            }
                        });
                    });
                    var isDefaultRows = currentHomeRowOrder.join(',') === CANONICAL_HOME_ROWS.map(function (r) { return r.id; }).join(',')
                        && Object.keys(currentHomeHiddenMap).length === 0;
                    setPill('HomeRowsCustomPill', isDefaultRows ? '' : 'ok', isDefaultRows ? 'Default Order' : 'Customized');
                }

                function getHomeRowOrderForSave() {
                    var defOrder = CANONICAL_HOME_ROWS.map(function (r) { return r.id; });
                    if (currentHomeRowOrder.join(',') === defOrder.join(',')) {
                        return [];
                    }
                    return currentHomeRowOrder.slice();
                }

                function getHomeHiddenRowsForSave() {
                    return CANONICAL_HOME_ROWS
                        .map(function (r) { return r.id; })
                        .filter(function (id) { return Boolean(currentHomeHiddenMap[id]); });
                }

                $('#StreamFlixResetHomeRowsBtn').addEventListener('click', function () {
                    normalizeAdminHomeRowState([], []);
                    renderHomeRowsEditor();
                });

                function renderRedirectUris() {
                    var base = window.location.origin + window.location.pathname.replace(/index\.html$/, '');
                    $('#StreamFlixOriginUri').textContent = window.location.origin;
                    $('#StreamFlixRedirectUri1').textContent = base;
                    $('#StreamFlixRedirectUri2').textContent = base.replace(/\/?$/, '/') + 'index.html';
                    try {
                        $('#StreamFlixOidcCallbackUri').textContent = new URL(ApiClient.getUrl('StreamFlix/Oidc/Callback'), window.location.origin).href;
                    } catch (e) {
                        $('#StreamFlixOidcCallbackUri').textContent = window.location.origin + '/StreamFlix/Oidc/Callback';
                    }
                    try {
                        var apiBaseEl = $('#StreamFlixClientApiBaseUri');
                        if (apiBaseEl) {
                            apiBaseEl.textContent = new URL(ApiClient.getUrl('StreamFlix/Api/v1'), window.location.origin).href;
                        }
                    } catch (eApi) {
                        if ($('#StreamFlixClientApiBaseUri')) {
                            $('#StreamFlixClientApiBaseUri').textContent = window.location.origin + '/StreamFlix/Api/v1';
                        }
                    }
                }

                function loadProfiles() {
                    return streamflixApi('GET', 'PublicConfig').then(function (pub) {
                        applyPublic(pub);
                        ensureClientBundle();
                    }).catch(function () {
                        renderProfiles();
                    });
                }

                function applyAdminConfig(cfg) {
                    $('#EnableStreamFlixUi').checked = cfg.enableStreamFlixUi !== false;
                    $('#CustomBrandName').value = cfg.customBrandName || '';
                    $('#StreamFlixConfigLogo').textContent = ((cfg.customBrandName || '').trim() || 'STREAMFLIX').toUpperCase();
                    syncAccentUi(cfg.customAccentColor || '#E50914');
                    $('#EnableGoogleSignIn').checked = cfg.enableGoogleSignIn !== false;
                    $('#AllowStandardJellyfinLogin').checked = Boolean(cfg.allowStandardJellyfinLogin);
                    serverQuickConnectEnabled = Boolean(cfg.serverQuickConnectEnabled);
                    if ($('#AllowTvQuickConnect')) {
                        $('#AllowTvQuickConnect').checked = Boolean(cfg.allowTvQuickConnect);
                    }
                    $('#AllowAdminFallbackLogin').checked = Boolean(cfg.allowAdminFallbackLogin);
                    $('#AdminFallbackLanOnly').checked = Boolean(cfg.adminFallbackLanOnly);
                    $('#BypassLoginGateOnLan').checked = Boolean(cfg.bypassLoginGateOnLan);
                    $('#TreatTailscaleAsLocalLan').checked = cfg.treatTailscaleAsLocalLan !== false;
                    $('#AutoProvisionJellyfinUsers').checked = cfg.autoProvisionJellyfinUsers !== false;
                    $('#EnableGuestPasses').checked = cfg.enableGuestPasses !== false;
                    selectedGuestPassManagerIds = Array.isArray(cfg.guestPassManagerProfileIds) ? cfg.guestPassManagerProfileIds.slice() : [];
                    guestPassManagersLoaded = true;
                    renderGuestPassManagers();
                    $('#EnableWatchTogether').checked = cfg.enableWatchTogether !== false;
                    $('#EnableLiveTv').checked = Boolean(cfg.enableLiveTv);
                    $('#EnableHeroTrailerPreview').checked = cfg.enableHeroTrailerPreview !== false;
                    var previewDurVal = Number(cfg.heroTrailerPreviewSeconds) || 6;
                    var previewSel = $('#HeroTrailerPreviewSeconds');
                    if (previewSel) {
                        var hasOpt = Array.prototype.some.call(previewSel.options, function (o) { return Number(o.value) === previewDurVal; });
                        if (!hasOpt) {
                            var customOpt = document.createElement('option');
                            customOpt.value = String(previewDurVal);
                            customOpt.textContent = previewDurVal + ' seconds';
                            previewSel.appendChild(customOpt);
                        }
                        previewSel.value = String(previewDurVal);
                    }
                    if ($('#AllowHeroTrailerAudio')) {
                        $('#AllowHeroTrailerAudio').checked = cfg.allowHeroTrailerAudio !== false;
                    }
                    $('#EnableRichDetailBadges').checked = cfg.enableRichDetailBadges !== false;
                    $('#ShowHeroBadges').checked = cfg.showHeroBadges !== false;
                    $('#ShowTop10RankBadges').checked = cfg.showTop10RankBadges !== false;
                    $('#EnableSkipIntro').checked = cfg.enableSkipIntro !== false;
                    $('#EnableHoverVideoPreviews').checked = cfg.enableHoverVideoPreviews !== false;
                    $('#EnableCommandPalette').checked = cfg.enableCommandPalette !== false;
                    $('#EnableCollectionShowcase').checked = cfg.enableCollectionShowcase !== false;
                    $('#EnableMyListTools').checked = cfg.enableMyListTools !== false;
                    $('#EnablePlayerExtras').checked = cfg.enablePlayerExtras !== false;
                    $('#AllowAutoSkipSegments').checked = cfg.allowAutoSkipSegments !== false;
                    $('#EnablePlayerChapterStrip').checked = cfg.enablePlayerChapterStrip !== false;
                    $('#EnableSeerrReadyBadge').checked = cfg.enableSeerrReadyBadge !== false;
                    $('#EnableSeerrDiscoverRows').checked = cfg.enableSeerrDiscoverRows !== false;
                    $('#EnableCustomClientApi').checked = cfg.enableCustomClientApi !== false;
                    $('#ClientApiAllowAuth').checked = cfg.clientApiAllowAuth !== false;
                    $('#ClientApiAllowDiscovery').checked = cfg.clientApiAllowDiscovery !== false;
                    $('#ClientApiAllowSegments').checked = cfg.clientApiAllowSegments !== false;
                    $('#ClientApiAllowProfileSync').checked = cfg.clientApiAllowProfileSync !== false;
                    $('#ClientApiAllowWatchParty').checked = cfg.clientApiAllowWatchParty !== false;
                    $('#ClientApiAllowSeerr').checked = cfg.clientApiAllowSeerr !== false;
                    $('#CustomClientAllowedOrigins').value = (cfg.customClientAllowedOrigins || []).join('\n');
                    var v1Banner = $('#StreamFlixWelcomeV1Banner');
                    if (v1Banner) {
                        v1Banner.classList.toggle('hide', Boolean(cfg.dismissedWelcomeV1Banner));
                    }
                    syncExtrasAndClientApiUi();
                    $('#VisualPreset').value = cfg.visualPreset || 'netflix';
                    $('#CardDensity').value = cfg.cardDensity || 'standard';
                    $('#UiScale').value = cfg.uiScale || 'standard';
                    $('#UiLanguage').value = cfg.uiLanguage || 'auto';
                    normalizeAdminHomeRowState(cfg.homeRowOrder, cfg.homeHiddenRows);
                    renderHomeRowsEditor();
                    var hasCustomHomeRows = (Array.isArray(cfg.homeRowOrder) && cfg.homeRowOrder.length > 0)
                        || (Array.isArray(cfg.homeHiddenRows) && cfg.homeHiddenRows.length > 0);
                    var rowsDet = $('#HomeRowsCollapseDetails');
                    if (rowsDet) {
                        rowsDet.open = hasCustomHomeRows;
                    }
                    setPill('HomeRowsCustomPill', hasCustomHomeRows ? 'ok' : '', hasCustomHomeRows ? 'Customized' : 'Default Order');
                    $('#SessionLifetimeDays').value = cfg.sessionLifetimeDays > 0 ? cfg.sessionLifetimeDays : 30;
                    $('#Top10SelectionMode').value = cfg.top10SelectionMode || 'most_played';
                    $('#HeroSelectionMode').value = cfg.heroSelectionMode || 'recent';
                    var heroType = cfg.heroContentType || 'all';
                    var heroRot = (typeof cfg.heroRotationSeconds === 'number' && cfg.heroRotationSeconds >= 0) ? cfg.heroRotationSeconds : 9;
                    var heroSlides = cfg.heroSlideCount > 0 ? cfg.heroSlideCount : 8;
                    $('#HeroContentType').value = heroType;
                    $('#HeroRotationSeconds').value = heroRot;
                    $('#HeroSlideCount').value = heroSlides;
                    selectedHeroLibIds = Array.isArray(cfg.heroLibraryIds) ? cfg.heroLibraryIds.slice() : [];
                    $('#ShowHeroAdvanced').checked = Boolean(heroType !== 'all' || heroRot !== 9 || heroSlides !== 8 || selectedHeroLibIds.length > 0);
                    renderHeroLibraries();

                    $('#ShowLibrariesInNav').checked = cfg.showLibrariesInNav !== false;
                    selectedNavHiddenBuiltIns = Array.isArray(cfg.navHiddenBuiltIns)
                        ? cfg.navHiddenBuiltIns.map(function (x) { return String(x || '').trim().toLowerCase(); })
                        : [];
                    selectedNavLibIds = Array.isArray(cfg.navLibraryIds) ? cfg.navLibraryIds.slice() : [];
                    navLibsTouched = false;
                    Array.prototype.forEach.call(page.querySelectorAll('input[data-nav-builtin]'), function (cb) {
                        var bid = String(cb.getAttribute('data-nav-builtin') || '').toLowerCase();
                        cb.checked = selectedNavHiddenBuiltIns.indexOf(bid) === -1;
                    });
                    renderNavLibraries();

                    var gClientId = cfg.googleClientId || '';
                    $('#GoogleClientId').value = gClientId;
                    $('#GoogleClientSecret').value = '';
                    secretState.googleSaved = Boolean(cfg.hasGoogleClientSecret);
                    secretState.googleClear = false;
                    $('#ApprovedGoogleEmails').value = (cfg.approvedGoogleAccounts || []).join('\n');
                    $('#GoogleAdvancedDetails').open = !gClientId;

                    $('#EnableCustomOidc').checked = Boolean(cfg.enableCustomOidc);
                    $('#OidcProviderName').value = cfg.oidcProviderName || '';
                    $('#OidcIssuerUrl').value = cfg.oidcIssuerUrl || '';
                    $('#OidcClientId').value = cfg.oidcClientId || '';
                    $('#OidcClientSecret').value = '';
                    secretState.oidcSaved = Boolean(cfg.hasOidcClientSecret);
                    secretState.oidcClear = false;
                    $('#OidcRequireAllowlist').checked = Boolean(cfg.oidcRequireAllowlist);
                    $('#ApprovedOidcUsers').value = (cfg.approvedOidcUsers || []).join('\n');

                    $('#EnableSeerr').checked = Boolean(cfg.enableSeerr);
                    $('#SeerrUrl').value = cfg.seerrUrl || '';
                    $('#SeerrApiKey').value = '';
                    secretState.seerrSaved = Boolean(cfg.hasSeerrApiKey);
                    secretState.seerrClear = false;
                    $('#SeerrAllowKids').checked = Boolean(cfg.seerrAllowKids);
                    $('#SeerrAllowGuests').checked = Boolean(cfg.seerrAllowGuests);
                    $('#AllowSelfSignedSeerrCerts').checked = Boolean(cfg.allowSelfSignedSeerrCerts);

                    syncEmptyPasswordRemediationUi(cfg.emptyPasswordProfiles);
                    syncSecretUi();
                    onAuthOrStatusChange();
                }

                function buildGitHubErrorRedirectUrl() {
                    var raw = String(($('#StreamFlixErrorSearchInput') && $('#StreamFlixErrorSearchInput').value) || '').trim().toUpperCase();
                    var m = /\b(SF-[A-Z]+-\d{2,3})\b/.exec(raw);
                    return ApiClient.getUrl('StreamFlix/ErrorDocs' + (m ? ('?code=' + encodeURIComponent(m[1])) : ''));
                }

                $('#StreamFlixOpenGitHubErrorsBtn').addEventListener('click', function () {
                    window.open(buildGitHubErrorRedirectUrl(), '_blank', 'noopener,noreferrer');
                });
                $('#StreamFlixErrorSearchInput').addEventListener('keydown', function (ev) {
                    if (ev.key === 'Enter') {
                        ev.preventDefault();
                        window.open(buildGitHubErrorRedirectUrl(), '_blank', 'noopener,noreferrer');
                    }
                });

                $('#StreamFlixCopyServerDiagBtn').addEventListener('click', function () {
                    streamflixApi('GET', 'Admin/HealthCheck').then(function (res) {
                        var lines = [
                            '### StreamFlix Server Health Report',
                            '- **Version:** `' + ((res && res.version) || '1.0.0.0') + '`',
                            '- **Server ABI:** `' + ((res && res.serverAbi) || 'unknown') + '`',
                            '- **Overall Status:** `' + String((res && res.status) || 'ok').toUpperCase() + '`',
                            '- **Summary:** ' + ((res && res.summary) || ''),
                            ''
                        ];
                        ((res && res.checks) || []).forEach(function (c) {
                            lines.push('- `[' + String(c.status || 'ok').toUpperCase() + ']` `' + (c.code || '') + '` **' + (c.label || '') + ':** ' + (c.detail || ''));
                        });
                        var md = lines.join('\n');
                        copyPlainText(md).then(function (ok) {
                            toast(ok ? 'Copied sanitized server diagnostic summary to clipboard.' : 'Diagnostic summary ready.');
                        });
                    }).catch(function (err) {
                        toast((err && err.message) || 'Could not generate server diagnostic summary.');
                    });
                });

                // Guided 60-Second Setup Wizard (v1.0)
                var wizardModalOpen = false;
                var wizardAutoPrompted = false;
                var wizardStep = 0;
                var wizardState = {
                    brandName: '',
                    accentColor: '#E50914',
                    visualPreset: 'netflix',
                    cardDensity: 'standard',
                    uiScale: 'standard',
                    uiLanguage: 'auto',
                    authMode: 'jellyfin',
                    lanBypass: false,
                    autoProvisionUsers: true,
                    createKidsProfile: false,
                    enableSkipIntro: true,
                    enableWatchTogether: true,
                    enableGuestPasses: true,
                    enableCustomClientApi: true,
                    seerrUrl: ''
                };
