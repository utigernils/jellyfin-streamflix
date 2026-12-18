                function closeSetupWizard(markSkipped) {
                    wizardModalOpen = false;
                    var m = $('#StreamFlixSetupWizardModal');
                    if (m) {
                        m.classList.add('hide');
                        if (m.parentNode !== page) {
                            page.appendChild(m);
                        }
                    }
                    if (markSkipped) {
                        saveAdminConfigPayload({ setupWizardCompleted: true }, true);
                    }
                }

                function initWizardStateFromForm() {
                    wizardState.brandName = ($('#CustomBrandName').value || '').trim();
                    wizardState.accentColor = safeHexColor($('#CustomAccentColor').value || '#E50914');
                    wizardState.visualPreset = $('#VisualPreset').value || 'netflix';
                    wizardState.cardDensity = $('#CardDensity').value || 'standard';
                    wizardState.uiScale = $('#UiScale').value || 'standard';
                    wizardState.uiLanguage = $('#UiLanguage').value || 'auto';
                    if ($('#EnableCustomOidc').checked && $('#OidcIssuerUrl').value.trim()) {
                        wizardState.authMode = 'oidc';
                    } else if ($('#EnableGoogleSignIn').checked && $('#GoogleClientId').value.trim() && !$('#AllowStandardJellyfinLogin').checked) {
                        wizardState.authMode = 'google';
                    } else if ($('#AllowStandardJellyfinLogin').checked && $('#EnableGoogleSignIn').checked && $('#GoogleClientId').value.trim()) {
                        wizardState.authMode = 'hybrid';
                    } else {
                        wizardState.authMode = 'jellyfin';
                    }
                    wizardState.lanBypass = Boolean($('#BypassLoginGateOnLan').checked);
                    wizardState.autoProvisionUsers = Boolean($('#AutoProvisionJellyfinUsers').checked);
                    wizardState.createKidsProfile = !profiles.some(function (p) { return Boolean(p && p.isKids); });
                    wizardState.enableSkipIntro = Boolean($('#EnableSkipIntro').checked);
                    wizardState.enableWatchTogether = Boolean($('#EnableWatchTogether').checked);
                    wizardState.enableGuestPasses = Boolean($('#EnableGuestPasses').checked);
                    wizardState.enableCustomClientApi = Boolean($('#EnableCustomClientApi').checked);
                    wizardState.seerrUrl = ($('#SeerrUrl').value || '').trim();
                }

                function renderSetupWizardStep() {
                    $('#StreamFlixWizardStepBadge').textContent = 'Step ' + (wizardStep + 1) + ' of 4';
                    Array.prototype.forEach.call($('#StreamFlixWizardProgress').children, function (dot, idx) {
                        dot.classList.toggle('is-done', idx < wizardStep);
                        dot.classList.toggle('is-active', idx === wizardStep);
                    });
                    $('#StreamFlixWizardPrevBtn').style.visibility = wizardStep === 0 ? 'hidden' : 'visible';
                    $('#StreamFlixWizardNextBtn').textContent = wizardStep === 3 ? '✓ Finish & Launch StreamFlix' : 'Next →';

                    var body = $('#StreamFlixWizardBody');
                    if (wizardStep === 0) {
                        $('#StreamFlixWizardTitle').textContent = '1. Brand & Visual Theme';
                        $('#StreamFlixWizardSub').textContent = 'Pick your streaming brand wordmark, accent color, and default cinema look.';
                        var accents = ['#E50914', '#2563EB', '#7C3AED', '#059669', '#D97706', '#EC4899'];
                        var presets = [
                            { id: 'netflix', name: 'Netflix Classic', desc: '#141414 cinema dark' },
                            { id: 'oled', name: 'OLED Pure Black', desc: 'True #000000 pitch black' },
                            { id: 'glass', name: 'Cinema Glass', desc: 'Frosted sapphire glow' },
                            { id: 'midnight', name: 'Prime Midnight', desc: 'Deep slate theater' }
                        ];
                        body.innerHTML = ''
                            + '<div class="inputContainer" style="margin:0 0 12px;">'
                            + '  <label class="inputLabel inputLabelUnfocused" for="WizBrandName">Brand wordmark (leave empty for STREAMFLIX)</label>'
                            + '  <input id="WizBrandName" type="text" maxlength="32" is="emby-input" placeholder="STREAMFLIX" value="' + esc(wizardState.brandName) + '" style="width:100%;" />'
                            + '</div>'
                            + '<div style="margin:0 0 12px;">'
                            + '  <div class="inputLabel" style="margin-bottom:6px;">Accent color</div>'
                            + '  <div class="bfx-accent-presets">'
                            + accents.map(function (hx) {
                                var sel = hx.toLowerCase() === wizardState.accentColor.toLowerCase() ? ' is-selected' : '';
                                return '<button type="button" class="bfx-accent-swatch' + sel + '" data-wiz-accent="' + hx + '" style="background:' + hx + ';" title="' + hx + '"></button>';
                            }).join('')
                            + '  </div>'
                            + '</div>'
                            + '<div class="inputLabel" style="margin-bottom:6px;">Default Visual Theme (profiles can customize their own later)</div>'
                            + '<div class="bfx-wiz-choice-grid">'
                            + presets.map(function (pr) {
                                var sel = pr.id === wizardState.visualPreset ? ' is-selected' : '';
                                return '<button type="button" class="bfx-wiz-choice' + sel + '" data-wiz-preset="' + pr.id + '"><strong>' + esc(pr.name) + '</strong><small>' + esc(pr.desc) + '</small></button>';
                            }).join('')
                            + '</div>'
                            + '<div class="inputLabel" style="margin:12px 0 6px;">Default UI Size</div>'
                            + '<div class="bfx-wiz-choice-grid">'
                            + '<button type="button" class="bfx-wiz-choice' + (wizardState.uiScale !== 'large' ? ' is-selected' : '') + '" data-wiz-uiscale="standard"><strong>Standard</strong><small>Balanced cinema scale</small></button>'
                            + '<button type="button" class="bfx-wiz-choice' + (wizardState.uiScale === 'large' ? ' is-selected' : '') + '" data-wiz-uiscale="large"><strong>Large</strong><small>Bigger text, buttons &amp; cards</small></button>'
                            + '</div>';
                        body.querySelector('#WizBrandName').addEventListener('input', function (e) {
                            wizardState.brandName = e.target.value;
                        });
                        Array.prototype.forEach.call(body.querySelectorAll('[data-wiz-accent]'), function (sw) {
                            sw.addEventListener('click', function () {
                                wizardState.accentColor = sw.getAttribute('data-wiz-accent');
                                renderSetupWizardStep();
                            });
                        });
                        Array.prototype.forEach.call(body.querySelectorAll('[data-wiz-preset]'), function (pb) {
                            pb.addEventListener('click', function () {
                                wizardState.visualPreset = pb.getAttribute('data-wiz-preset');
                                renderSetupWizardStep();
                            });
                        });
                        Array.prototype.forEach.call(body.querySelectorAll('[data-wiz-uiscale]'), function (sb) {
                            sb.addEventListener('click', function () {
                                wizardState.uiScale = sb.getAttribute('data-wiz-uiscale') === 'large' ? 'large' : 'standard';
                                renderSetupWizardStep();
                            });
                        });
                    } else if (wizardStep === 1) {
                        $('#StreamFlixWizardTitle').textContent = '2. Household Sign-In Mode';
                        $('#StreamFlixWizardSub').textContent = 'Choose how household members unlock "Who\'s watching?" before selecting a profile.';
                        var modes = [
                            { id: 'jellyfin', name: 'Jellyfin Username & Password', desc: 'Zero external keys needed — works immediately with your Jellyfin users.' },
                            { id: 'hybrid', name: 'Hybrid (SSO + Jellyfin Login)', desc: 'Show Google / OIDC buttons alongside standard Jellyfin login.' },
                            { id: 'google', name: 'Google Sign-In Only', desc: 'Require approved Google accounts (configure Client ID in Sign-In & SSO).' },
                            { id: 'oidc', name: 'Custom OIDC SSO', desc: 'Authentik, Authelia, Pocket ID, or Keycloak (configure in Sign-In & SSO).' }
                        ];
                        body.innerHTML = ''
                            + '<div class="bfx-wiz-choice-grid">'
                            + modes.map(function (m) {
                                var sel = m.id === wizardState.authMode ? ' is-selected' : '';
                                return '<button type="button" class="bfx-wiz-choice' + sel + '" data-wiz-auth="' + m.id + '"><strong>' + esc(m.name) + '</strong><small>' + esc(m.desc) + '</small></button>';
                            }).join('')
                            + '</div>'
                            + '<label style="display:flex; align-items:flex-start; gap:9px; margin-top:12px; padding:10px 12px; border-radius:9px; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.1); cursor:pointer;">'
                            + '  <input type="checkbox" id="WizLanBypass"' + (wizardState.lanBypass ? ' checked' : '') + ' style="accent-color:#E50914; margin-top:3px;" />'
                            + '  <div><div style="font-weight:700; font-size:.9em;">Bypass Sign-In Gate on Home Network (LAN &amp; Tailscale)</div><div style="font-size:.8em; opacity:.7;">Jump straight to "Who\'s watching?" at home while keeping PINs and remote login active.</div></div>'
                            + '</label>';
                        Array.prototype.forEach.call(body.querySelectorAll('[data-wiz-auth]'), function (ab) {
                            ab.addEventListener('click', function () {
                                wizardState.authMode = ab.getAttribute('data-wiz-auth');
                                renderSetupWizardStep();
                            });
                        });
                        body.querySelector('#WizLanBypass').addEventListener('change', function (e) {
                            wizardState.lanBypass = e.target.checked;
                        });
                    } else if (wizardStep === 2) {
                        $('#StreamFlixWizardTitle').textContent = '3. Household Profiles & Kids Mode';
                        $('#StreamFlixWizardSub').textContent = 'Every StreamFlix profile maps to its own Jellyfin user so watch history and My List never mix.';
                        var hasKids = profiles.some(function (p) { return Boolean(p && p.isKids); });
                        body.innerHTML = ''
                            + '<div class="bfx-callout ok" style="margin:0 0 12px;">Currently configured: <strong>' + profiles.length + ' household profile(s)</strong>. You can add, PIN-lock, or reorder profiles anytime in <em>Manage Profiles</em>.</div>'
                            + '<label style="display:flex; align-items:flex-start; gap:9px; margin-bottom:10px; padding:10px 12px; border-radius:9px; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.1); cursor:pointer;">'
                            + '  <input type="checkbox" id="WizAutoProv"' + (wizardState.autoProvisionUsers ? ' checked' : '') + ' style="accent-color:#E50914; margin-top:3px;" />'
                            + '  <div><div style="font-weight:700; font-size:.9em;">Automatically create dedicated Jellyfin users for new profiles</div><div style="font-size:.8em; opacity:.7;">Recommended — keeps Continue Watching, Next Up, and parental limits separate.</div></div>'
                            + '</label>'
                            + (!hasKids
                                ? ('<label style="display:flex; align-items:flex-start; gap:9px; padding:10px 12px; border-radius:9px; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.1); cursor:pointer;">'
                                    + '  <input type="checkbox" id="WizCreateKids"' + (wizardState.createKidsProfile ? ' checked' : '') + ' style="accent-color:#E50914; margin-top:3px;" />'
                                    + '  <div><div style="font-weight:700; font-size:.9em;">Create a dedicated Kids Profile (PG / TV-Y7)</div><div style="font-size:.8em; opacity:.7;">Adds a family-safe Kids World profile with Kids Exit Lock enabled.</div></div>'
                                    + '</label>')
                                : '');
                        body.querySelector('#WizAutoProv').addEventListener('change', function (e) {
                            wizardState.autoProvisionUsers = e.target.checked;
                        });
                        var ck = body.querySelector('#WizCreateKids');
                        if (ck) {
                            ck.addEventListener('change', function (e) {
                                wizardState.createKidsProfile = e.target.checked;
                            });
                        }
                    } else {
                        $('#StreamFlixWizardTitle').textContent = '4. Playback Extras & Launch';
                        $('#StreamFlixWizardSub').textContent = 'Enable StreamFlix\'s cinema playback features and finish your 1.0 setup.';
                        body.innerHTML = ''
                            + '<label style="display:flex; align-items:flex-start; gap:9px; margin-bottom:9px; padding:10px 12px; border-radius:9px; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.1); cursor:pointer;">'
                            + '  <input type="checkbox" id="WizSkipIntro"' + (wizardState.enableSkipIntro ? ' checked' : '') + ' style="accent-color:#E50914; margin-top:3px;" />'
                            + '  <div><div style="font-weight:700; font-size:.9em;">Skip Intro &amp; Exact-Credits Next Episode</div><div style="font-size:.8em; opacity:.7;">Uses Jellyfin MediaSegments, Intro Skipper, and MKV chapters automatically.</div></div>'
                            + '</label>'
                            + '<label style="display:flex; align-items:flex-start; gap:9px; margin-bottom:9px; padding:10px 12px; border-radius:9px; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.1); cursor:pointer;">'
                            + '  <input type="checkbox" id="WizWatchParty"' + (wizardState.enableWatchTogether ? ' checked' : '') + ' style="accent-color:#E50914; margin-top:3px;" />'
                            + '  <div><div style="font-weight:700; font-size:.9em;">Watch Together Synced Rooms</div><div style="font-size:.8em; opacity:.7;">Host real-time synced movie nights with 1-click room links.</div></div>'
                            + '</label>'
                            + '<label style="display:flex; align-items:flex-start; gap:9px; margin-bottom:9px; padding:10px 12px; border-radius:9px; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.1); cursor:pointer;">'
                            + '  <input type="checkbox" id="WizGuestPass"' + (wizardState.enableGuestPasses ? ' checked' : '') + ' style="accent-color:#E50914; margin-top:3px;" />'
                            + '  <div><div style="font-weight:700; font-size:.9em;">Temporary QR Guest Passes</div><div style="font-size:.8em; opacity:.7;">Issue time-limited, revocable guest links locked to a viewer profile.</div></div>'
                            + '</label>'
                            + '<label style="display:flex; align-items:flex-start; gap:9px; margin-bottom:11px; padding:10px 12px; border-radius:9px; background:rgba(255,255,255,.04); border:1px solid rgba(255,255,255,.1); cursor:pointer;">'
                            + '  <input type="checkbox" id="WizClientApi"' + (wizardState.enableCustomClientApi ? ' checked' : '') + ' style="accent-color:#E50914; margin-top:3px;" />'
                            + '  <div><div style="font-weight:700; font-size:.9em;">Custom Client &amp; Third-Party App API (<code>/StreamFlix/Api/v1</code>)</div><div style="font-size:.8em; opacity:.7;">Allow native TV, mobile &amp; desktop apps to connect — uncheck to disable external API endpoints.</div></div>'
                            + '</label>'
                            + '<div class="inputContainer" style="margin:0;">'
                            + '  <label class="inputLabel inputLabelUnfocused" for="WizSeerrUrl">Optional Seerr / Jellyseerr URL (can add API key later)</label>'
                            + '  <input id="WizSeerrUrl" type="text" is="emby-input" placeholder="http://localhost:5055" value="' + esc(wizardState.seerrUrl) + '" style="width:100%;" />'
                            + '</div>';
                        body.querySelector('#WizSkipIntro').addEventListener('change', function (e) { wizardState.enableSkipIntro = e.target.checked; });
                        body.querySelector('#WizWatchParty').addEventListener('change', function (e) { wizardState.enableWatchTogether = e.target.checked; });
                        body.querySelector('#WizGuestPass').addEventListener('change', function (e) { wizardState.enableGuestPasses = e.target.checked; });
                        body.querySelector('#WizClientApi').addEventListener('change', function (e) { wizardState.enableCustomClientApi = e.target.checked; });
                        body.querySelector('#WizSeerrUrl').addEventListener('input', function (e) { wizardState.seerrUrl = e.target.value; });
                    }
                }

                function openSetupWizard() {
                    initWizardStateFromForm();
                    wizardStep = 0;
                    wizardModalOpen = true;
                    var modal = $('#StreamFlixSetupWizardModal');
                    if (modal) {
                        modal.classList.add('bfx-portal-backdrop');
                        if (modal.parentNode !== document.body) {
                            document.body.appendChild(modal);
                        }
                        modal.classList.remove('hide');
                        renderSetupWizardStep();
                    }
                }

                function parseOriginLines(text) {
                    return String(text || '')
                        .split(/[\r\n,;]+/)
                        .map(function (s) { return s.trim(); })
                        .filter(Boolean);
                }

                function syncExtrasAndClientApiUi() {
                    var extraIds = [
                        '#EnableHoverVideoPreviews', '#EnableCommandPalette', '#EnableCollectionShowcase',
                        '#EnableMyListTools', '#EnablePlayerExtras', '#AllowAutoSkipSegments', '#EnablePlayerChapterStrip'
                    ];
                    var enCount = extraIds.filter(function (sel) { return Boolean($(sel) && $(sel).checked); }).length;
                    setPill('ExtrasSummaryPill', enCount > 0 ? 'ok' : '', enCount + ' / ' + extraIds.length + ' Enabled');

                    var apiOn = Boolean($('#EnableCustomClientApi') && $('#EnableCustomClientApi').checked);
                    setPill('ClientApiSectionPill', apiOn ? 'ok' : '', apiOn ? 'Enabled' : 'Disabled');
                    setPill('AuthClientApiCardPill', apiOn ? 'ok' : '', apiOn ? 'Enabled' : 'Disabled');
                    var mirrorCb = $('#AuthMirrorEnableCustomClientApi');
                    if (mirrorCb && mirrorCb.checked !== apiOn) {
                        mirrorCb.checked = apiOn;
                    }
                    var apiBody = $('#ClientApiConfigBody');
                    if (apiBody) {
                        apiBody.classList.toggle('hide', !apiOn);
                    }
                    var apiDisabledHint = $('#ClientApiDisabledHint');
                    if (apiDisabledHint) {
                        apiDisabledHint.classList.toggle('hide', apiOn);
                    }
                    var scopeIds = [
                        '#ClientApiAllowAuth', '#ClientApiAllowSegments', '#ClientApiAllowDiscovery',
                        '#ClientApiAllowProfileSync', '#ClientApiAllowWatchParty', '#ClientApiAllowSeerr'
                    ];
                    var scCount = scopeIds.filter(function (sel) { return Boolean($(sel) && $(sel).checked); }).length;
                    setPill('ClientApiScopesPill', scCount > 0 ? 'ok' : '', scCount + ' / ' + scopeIds.length + ' Scopes');
                }

                [
                    '#EnableHoverVideoPreviews', '#EnableCommandPalette', '#EnableCollectionShowcase',
                    '#EnableMyListTools', '#EnablePlayerExtras', '#AllowAutoSkipSegments', '#EnablePlayerChapterStrip',
                    '#EnableCustomClientApi', '#ClientApiAllowAuth', '#ClientApiAllowSegments', '#ClientApiAllowDiscovery',
                    '#ClientApiAllowProfileSync', '#ClientApiAllowWatchParty', '#ClientApiAllowSeerr'
                ].forEach(function (sel) {
                    var el = $(sel);
                    if (el) {
                        el.addEventListener('change', syncExtrasAndClientApiUi);
                    }
                });

                if ($('#StreamFlixDismissV1BannerBtn')) {
                    $('#StreamFlixDismissV1BannerBtn').addEventListener('click', function () {
                        var b = $('#StreamFlixWelcomeV1Banner');
                        if (b) { b.classList.add('hide'); }
                        saveAdminConfigPayload({ dismissedWelcomeV1Banner: true }, true).catch(function () {});
                    });
                }
                if ($('#AuthMirrorEnableCustomClientApi')) {
                    $('#AuthMirrorEnableCustomClientApi').addEventListener('change', function (e) {
                        if ($('#EnableCustomClientApi')) {
                            $('#EnableCustomClientApi').checked = Boolean(e.target.checked);
                        }
                        syncExtrasAndClientApiUi();
                    });
                }
                if ($('#AuthJumpClientApiScopesBtn')) {
                    $('#AuthJumpClientApiScopesBtn').addEventListener('click', function () {
                        setConfigTab('features');
                        var sec = $('#StreamFlixClientApiSection');
                        if (sec && sec.scrollIntoView) { sec.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
                    });
                }
                if ($('#StreamFlixJumpClientApiBtn')) {
                    $('#StreamFlixJumpClientApiBtn').addEventListener('click', function () {
                        setConfigTab('features');
                        var sec = $('#StreamFlixClientApiSection');
                        if (sec && sec.scrollIntoView) { sec.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
                    });
                }

                var activeProxyKind = 'nginx';
                function buildProxySnippet(kind) {
                    var host = window.location.hostname || 'media.example.com';
                    var sub = '';
                    try {
                        var u = new URL(ApiClient.getUrl('StreamFlix/PublicConfig'), window.location.origin);
                        var idx = u.pathname.indexOf('/StreamFlix/');
                        sub = idx > 0 ? u.pathname.slice(0, idx) : '';
                    } catch (e) {}
                    var pathPrefix = sub || '';
                    if (kind === 'caddy') {
                        return host + ' {\n'
                            + '    encode zstd gzip\n'
                            + (pathPrefix
                                ? ('    handle ' + pathPrefix + '* {\n        reverse_proxy 127.0.0.1:8096\n    }\n')
                                : '    reverse_proxy 127.0.0.1:8096\n')
                            + '    header {\n'
                            + '        Strict-Transport-Security "max-age=31536000; includeSubDomains"\n'
                            + '        X-Content-Type-Options "nosniff"\n'
                            + '        Referrer-Policy "strict-origin-when-cross-origin"\n'
                            + '        # Omit X-Frame-Options DENY/SAMEORIGIN so LG webOS / Tizen TV iframe apps load over HTTPS\n'
                            + '    }\n'
                            + '}';
                    }
                    if (kind === 'traefik') {
                        return 'http:\n'
                            + '  routers:\n'
                            + '    jellyfin-streamflix:\n'
                            + '      rule: "Host(`' + host + '`)' + (pathPrefix ? (' && PathPrefix(`' + pathPrefix + '`)') : '') + '"\n'
                            + '      entryPoints: [websecure]\n'
                            + '      tls:\n'
                            + '        certResolver: letsencrypt\n'
                            + '      service: jellyfin-svc\n'
                            + '  services:\n'
                            + '    jellyfin-svc:\n'
                            + '      loadBalancer:\n'
                            + '        servers:\n'
                            + '          - url: "http://127.0.0.1:8096"';
                    }
                    if (kind === 'fail2ban') {
                        return '# /etc/fail2ban/filter.d/jellyfin-streamflix.conf\n'
                            + '[Definition]\n'
                            + 'failregex = ^.*Authentication request for .* has been denied \\(IP: "<HOST>"\\)\\..*$\n'
                            + '            ^.*StreamFlix.*(?:rate.?limit|invalid_pin|SF-PIN-312|SF-AUTH-102).*<HOST>.*$\n'
                            + 'ignoreregex =\n\n'
                            + '# /etc/fail2ban/jail.d/jellyfin-streamflix.local\n'
                            + '[jellyfin-streamflix]\n'
                            + 'enabled  = true\n'
                            + 'port     = http,https\n'
                            + 'filter   = jellyfin-streamflix\n'
                            + 'logpath  = /var/log/jellyfin/log_*.log\n'
                            + 'maxretry = 6\n'
                            + 'findtime = 600\n'
                            + 'bantime  = 1800';
                    }
                    var loc = pathPrefix || '/';
                    var wsLoc = (pathPrefix || '') + '/socket';
                    return 'server {\n'
                        + '    listen 443 ssl http2;\n'
                        + '    server_name ' + host + ';\n\n'
                        + '    client_max_body_size 20M;\n'
                        + '    add_header X-Content-Type-Options "nosniff" always;\n'
                        + '    add_header Referrer-Policy "strict-origin-when-cross-origin" always;\n'
                        + '    # Omit X-Frame-Options DENY/SAMEORIGIN so LG webOS / Tizen TV iframe apps load over HTTPS\n\n'
                        + '    location ' + loc + ' {\n'
                        + '        proxy_pass http://127.0.0.1:8096' + pathPrefix + ';\n'
                        + '        proxy_set_header Host $host;\n'
                        + '        proxy_set_header X-Real-IP $remote_addr;\n'
                        + '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n'
                        + '        proxy_set_header X-Forwarded-Proto $scheme;\n'
                        + '        proxy_set_header X-Forwarded-Host $http_host;\n'
                        + '        proxy_buffering off;\n'
                        + '    }\n\n'
                        + '    location ' + wsLoc + ' {\n'
                        + '        proxy_pass http://127.0.0.1:8096' + wsLoc + ';\n'
                        + '        proxy_http_version 1.1;\n'
                        + '        proxy_set_header Upgrade $http_upgrade;\n'
                        + '        proxy_set_header Connection "upgrade";\n'
                        + '        proxy_set_header Host $host;\n'
                        + '        proxy_set_header X-Real-IP $remote_addr;\n'
                        + '        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n'
                        + '        proxy_set_header X-Forwarded-Proto $scheme;\n'
                        + '    }\n'
                        + '}';
                }

                function openProxyGenModal() {
                    var m = $('#StreamFlixProxyGenModal');
                    if (!m) { return; }
                    m.classList.add('bfx-portal-backdrop');
                    if (m.parentNode !== document.body) { document.body.appendChild(m); }
                    $('#StreamFlixProxyGenCode').textContent = buildProxySnippet(activeProxyKind);
                    m.classList.remove('hide');
                }
                function closeProxyGenModal() {
                    var m = $('#StreamFlixProxyGenModal');
                    if (m) {
                        m.classList.add('hide');
                        if (m.parentNode !== page) { page.appendChild(m); }
                    }
                }
                if ($('#StreamFlixOpenProxyGenBtn')) {
                    $('#StreamFlixOpenProxyGenBtn').addEventListener('click', openProxyGenModal);
                }
                if ($('#StreamFlixJumpProxyWizardBtn')) {
                    $('#StreamFlixJumpProxyWizardBtn').addEventListener('click', function () {
                        setConfigTab('system');
                        openProxyGenModal();
                    });
                }
                if ($('#StreamFlixProxyGenCloseBtn')) {
                    $('#StreamFlixProxyGenCloseBtn').addEventListener('click', closeProxyGenModal);
                }
                if ($('#StreamFlixProxyGenCopyBtn')) {
                    $('#StreamFlixProxyGenCopyBtn').addEventListener('click', function () {
                        copyPlainText($('#StreamFlixProxyGenCode').textContent || '').then(function (ok) {
                            toast(ok ? 'Copied configuration snippet to clipboard.' : 'Snippet ready to copy.');
                        });
                    });
                }
                if ($('#StreamFlixProxyGenTabs')) {
                    Array.prototype.forEach.call($('#StreamFlixProxyGenTabs').querySelectorAll('[data-proxy-kind]'), function (tb) {
                        tb.addEventListener('click', function () {
                            activeProxyKind = tb.getAttribute('data-proxy-kind') || 'nginx';
                            Array.prototype.forEach.call($('#StreamFlixProxyGenTabs').querySelectorAll('[data-proxy-kind]'), function (b) {
                                b.classList.toggle('bfx-btn-red', b === tb);
                            });
                            $('#StreamFlixProxyGenCode').textContent = buildProxySnippet(activeProxyKind);
                        });
                    });
                }

                function buildAdminPayloadFromForm(overrides) {
                    var days = parseInt($('#SessionLifetimeDays').value, 10);
                    if (!(days >= 1 && days <= 365)) { days = 30; }
                    var heroSecs = parseInt($('#HeroRotationSeconds').value, 10);
                    if (isNaN(heroSecs) || heroSecs < 0 || heroSecs > 120) { heroSecs = 9; }
                    var heroSlides = parseInt($('#HeroSlideCount').value, 10);
                    if (isNaN(heroSlides) || heroSlides < 1 || heroSlides > 15) { heroSlides = 8; }
                    var googleSecretTyped = $('#GoogleClientSecret').value.trim();
                    var oidcSecretTyped = $('#OidcClientSecret').value.trim();
                    var seerrKeyTyped = $('#SeerrApiKey').value.trim();
                    var base = {
                        enableStreamFlixUi: $('#EnableStreamFlixUi').checked,
                        customBrandName: $('#CustomBrandName').value.trim().slice(0, 32),
                        customAccentColor: safeHexColor($('#CustomAccentColor').value),
                        requireGoogleAuth: true,
                        enableGoogleSignIn: $('#EnableGoogleSignIn').checked,
                        allowStandardJellyfinLogin: $('#AllowStandardJellyfinLogin').checked,
                        allowTvQuickConnect: $('#AllowTvQuickConnect') ? $('#AllowTvQuickConnect').checked : false,
                        allowAdminFallbackLogin: $('#AllowAdminFallbackLogin').checked,
                        adminFallbackLanOnly: $('#AdminFallbackLanOnly').checked,
                        bypassLoginGateOnLan: $('#BypassLoginGateOnLan').checked,
                        treatTailscaleAsLocalLan: $('#TreatTailscaleAsLocalLan').checked,
                        autoProvisionJellyfinUsers: $('#AutoProvisionJellyfinUsers').checked,
                        enableGuestPasses: $('#EnableGuestPasses').checked,
                        guestPassManagerProfileIds: getCheckedGuestPassManagerIds(),
                        enableWatchTogether: $('#EnableWatchTogether').checked,
                        enableLiveTv: $('#EnableLiveTv').checked,
                        googleClientId: $('#GoogleClientId').value.trim(),
                        googleClientSecret: googleSecretTyped || '__KEEP__',
                        clearGoogleClientSecret: Boolean(secretState.googleClear && !googleSecretTyped),
                        approvedGoogleAccounts: parseEmails($('#ApprovedGoogleEmails').value),
                        sessionLifetimeDays: days,
                        top10SelectionMode: $('#Top10SelectionMode').value || 'most_played',
                        heroRotationSeconds: heroSecs,
                        heroSlideCount: heroSlides,
                        heroSelectionMode: $('#HeroSelectionMode').value || 'recent',
                        heroContentType: $('#HeroContentType').value || 'all',
                        heroLibraryIds: getCheckedHeroLibraryIds(),
                        enableHeroTrailerPreview: $('#EnableHeroTrailerPreview').checked,
                        heroTrailerPreviewSeconds: Math.max(3, Math.min(30, parseInt($('#HeroTrailerPreviewSeconds').value, 10) || 6)),
                        allowHeroTrailerAudio: $('#AllowHeroTrailerAudio').checked,
                        enableRichDetailBadges: $('#EnableRichDetailBadges').checked,
                        showHeroBadges: $('#ShowHeroBadges').checked,
                        showTop10RankBadges: $('#ShowTop10RankBadges').checked,
                        enableSkipIntro: $('#EnableSkipIntro').checked,
                        enableHoverVideoPreviews: $('#EnableHoverVideoPreviews').checked,
                        enableCommandPalette: $('#EnableCommandPalette').checked,
                        enableCollectionShowcase: $('#EnableCollectionShowcase').checked,
                        enableMyListTools: $('#EnableMyListTools').checked,
                        enablePlayerExtras: $('#EnablePlayerExtras').checked,
                        allowAutoSkipSegments: $('#AllowAutoSkipSegments').checked,
                        enablePlayerChapterStrip: $('#EnablePlayerChapterStrip').checked,
                        enableSeerrReadyBadge: $('#EnableSeerrReadyBadge').checked,
                        enableSeerrDiscoverRows: $('#EnableSeerrDiscoverRows').checked,
                        enableCustomClientApi: $('#EnableCustomClientApi').checked,
                        clientApiAllowAuth: $('#ClientApiAllowAuth').checked,
                        clientApiAllowDiscovery: $('#ClientApiAllowDiscovery').checked,
                        clientApiAllowSegments: $('#ClientApiAllowSegments').checked,
                        clientApiAllowProfileSync: $('#ClientApiAllowProfileSync').checked,
                        clientApiAllowWatchParty: $('#ClientApiAllowWatchParty').checked,
                        clientApiAllowSeerr: $('#ClientApiAllowSeerr').checked,
                        customClientAllowedOrigins: parseOriginLines($('#CustomClientAllowedOrigins').value),
                        visualPreset: $('#VisualPreset').value || 'netflix',
                        cardDensity: $('#CardDensity').value || 'standard',
                        uiScale: $('#UiScale').value || 'standard',
                        uiLanguage: $('#UiLanguage').value || 'auto',
                        homeRowOrder: getHomeRowOrderForSave(),
                        homeHiddenRows: getHomeHiddenRowsForSave(),
                        showLibrariesInNav: $('#ShowLibrariesInNav').checked,
                        navHiddenBuiltIns: getUncheckedNavBuiltIns(),
                        navLibraryIds: getConfiguredNavLibraryIdsForSave(),
                        enableCustomOidc: $('#EnableCustomOidc').checked,
                        oidcProviderName: $('#OidcProviderName').value.trim().slice(0, 32),
                        oidcIssuerUrl: $('#OidcIssuerUrl').value.trim(),
                        oidcClientId: $('#OidcClientId').value.trim(),
                        oidcClientSecret: oidcSecretTyped || '__KEEP__',
                        clearOidcClientSecret: Boolean(secretState.oidcClear && !oidcSecretTyped),
                        oidcRequireAllowlist: $('#OidcRequireAllowlist').checked,
                        approvedOidcUsers: parseOidcUsers($('#ApprovedOidcUsers').value),
                        enableSeerr: $('#EnableSeerr').checked,
                        seerrUrl: $('#SeerrUrl').value.trim(),
                        seerrApiKey: seerrKeyTyped || '__KEEP__',
                        clearSeerrApiKey: Boolean(secretState.seerrClear && !seerrKeyTyped),
                        seerrAllowKids: $('#SeerrAllowKids').checked,
                        seerrAllowGuests: $('#SeerrAllowGuests').checked,
                        allowSelfSignedSeerrCerts: $('#AllowSelfSignedSeerrCerts').checked,
                        setupWizardCompleted: true
                    };
                    if (overrides) {
                        Object.keys(overrides).forEach(function (k) { base[k] = overrides[k]; });
                    }
                    return base;
                }

                function saveAdminConfigPayload(overrides, silent) {
                    var payload = buildAdminPayloadFromForm(overrides);
                    return streamflixApi('POST', 'AdminConfig', payload).then(function (saved) {
                        applyAdminConfig(saved || payload);
                        if (!silent) {
                            toast('Setup saved.');
                        }
                        loadProfiles();
                        if (typeof window.__STREAMFLIX_REFRESH_CONFIG__ === 'function') {
                            window.__STREAMFLIX_REFRESH_CONFIG__();
                        }
                        return saved;
                    });
                }

                $('#StreamFlixOpenWizardBtn').addEventListener('click', openSetupWizard);
                $('#StreamFlixWizardDismissBtn').addEventListener('click', function () { closeSetupWizard(true); });
                $('#StreamFlixWizardPrevBtn').addEventListener('click', function () {
                    if (wizardStep > 0) {
                        wizardStep--;
                        renderSetupWizardStep();
                    }
                });
                $('#StreamFlixWizardNextBtn').addEventListener('click', function () {
                    if (wizardStep < 3) {
                        wizardStep++;
                        renderSetupWizardStep();
                        return;
                    }
                    $('#CustomBrandName').value = wizardState.brandName.trim().slice(0, 32);
                    syncAccentUi(wizardState.accentColor);
                    $('#VisualPreset').value = wizardState.visualPreset;
                    $('#CardDensity').value = wizardState.cardDensity;
                    $('#UiScale').value = wizardState.uiScale || 'standard';
                    $('#UiLanguage').value = wizardState.uiLanguage || 'auto';
                    $('#AllowStandardJellyfinLogin').checked = (wizardState.authMode === 'jellyfin' || wizardState.authMode === 'hybrid');
                    $('#EnableGoogleSignIn').checked = (wizardState.authMode === 'google' || wizardState.authMode === 'hybrid');
                    if (wizardState.authMode === 'oidc') {
                        $('#EnableCustomOidc').checked = true;
                    }
                    $('#BypassLoginGateOnLan').checked = wizardState.lanBypass;
                    $('#AutoProvisionJellyfinUsers').checked = wizardState.autoProvisionUsers;
                    $('#EnableSkipIntro').checked = wizardState.enableSkipIntro;
                    $('#EnableWatchTogether').checked = wizardState.enableWatchTogether;
                    $('#EnableGuestPasses').checked = wizardState.enableGuestPasses;
                    $('#EnableCustomClientApi').checked = wizardState.enableCustomClientApi;
                    syncExtrasAndClientApiUi();
                    if (wizardState.seerrUrl.trim()) {
                        $('#SeerrUrl').value = wizardState.seerrUrl.trim();
                        $('#EnableSeerr').checked = true;
                    }
                    Dashboard.showLoadingMsg();
                    var hasExistingKids = profiles.some(function (p) { return Boolean(p && p.isKids); });
                    var kidsPromise = (wizardState.createKidsProfile && !hasExistingKids)
                        ? streamflixApi('POST', 'Profiles', {
                            name: 'Kids',
                            avatarEmoji: '🦁',
                            avatarColorHex: '#00ACC1',
                            isKids: true,
                            kidsExitPinRequired: true,
                            maturityRating: 'Older Kids (TV-Y7 / PG)',
                            autoplayNextEpisode: true,
                            autoplayPreviews: false
                        }).catch(function () { return null; })
                        : Promise.resolve(null);

                    saveAdminConfigPayload({ setupWizardCompleted: true, resetVisualOverrides: true }, true)
                        .then(function () { return kidsPromise; })
                        .then(function () {
                            Dashboard.hideLoadingMsg();
                            closeSetupWizard(false);
                            loadProfiles();
                            setConfigTab('system');
                            runHealthCheckNow();
                            toast('StreamFlix setup complete!');
                        })
                        .catch(function (err) {
                            Dashboard.hideLoadingMsg();
                            toast((err && err.message) || 'Could not finish setup wizard.');
                        });
                });

                function loadPageData() {
                    if (!docKeydownBound) {
                        document.addEventListener('keydown', onDocumentKeydown);
                        docKeydownBound = true;
                    }
                    applyTabFromLocationHash();
                    Dashboard.showLoadingMsg();
                    renderRedirectUris();
                    loadProfiles();
                    loadHeroLibraries();
                    loadActiveDevices();

                    streamflixApi('GET', 'AdminConfig').then(function (cfg) {
                        applyAdminConfig(cfg || {});
                        Dashboard.hideLoadingMsg();
                        var h = String(window.location.hash || '');
                        var forceWiz = /[?&]wizard=1\b/i.test(h);
                        var suppressWiz = /[?&]wizard=0\b/i.test(h);
                        if (forceWiz || (!wizardAutoPrompted && !suppressWiz && cfg && cfg.setupWizardCompleted === false)) {
                            wizardAutoPrompted = true;
                            openSetupWizard();
                        }
                    }).catch(function () {
                        Dashboard.hideLoadingMsg();
                    });
                }

                page.addEventListener('viewshow', loadPageData);
                page.addEventListener('viewhide', function () {
                    if (docKeydownBound) {
                        document.removeEventListener('keydown', onDocumentKeydown);
                        docKeydownBound = false;
                    }
                    closeConfirmModal(false);
                    closeQrModal();
                    closeImportPreviewModal();
                    closeProxyGenModal();
                    if (wizardModalOpen) {
                        closeSetupWizard(false);
                    }
                });

                form.addEventListener('submit', function (e) {
                    e.preventDefault();
                    var days = parseInt($('#SessionLifetimeDays').value, 10);
                    if (!(days >= 1 && days <= 365)) {
                        toast('"Stay signed in" must be between 1 and 365 days.');
                        return false;
                    }
                    var heroSecs = parseInt($('#HeroRotationSeconds').value, 10);
                    if (isNaN(heroSecs) || heroSecs < 0 || heroSecs > 120) {
                        toast('Hero auto-rotation interval must be between 0 and 120 seconds.');
                        return false;
                    }
                    var heroSlides = parseInt($('#HeroSlideCount').value, 10);
                    if (isNaN(heroSlides) || heroSlides < 1 || heroSlides > 15) {
                        toast('Number of hero slides must be between 1 and 15.');
                        return false;
                    }

                    Dashboard.showLoadingMsg();
                    var payload = buildAdminPayloadFromForm();

                    streamflixApi('POST', 'AdminConfig', payload).then(function (saved) {
                        Dashboard.hideLoadingMsg();
                        applyAdminConfig(saved || payload);
                        toast('Settings saved.');
                        loadProfiles();
                        if (typeof window.__STREAMFLIX_REFRESH_CONFIG__ === 'function') {
                            window.__STREAMFLIX_REFRESH_CONFIG__();
                        }
                    }).catch(function (err) {
                        Dashboard.hideLoadingMsg();
                        toast((err && err.message) || 'Saving failed. Please try again.');
                    });
                    return false;
                });
            })();
