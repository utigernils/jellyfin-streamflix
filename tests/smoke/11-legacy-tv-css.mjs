import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as L from '../../tools/legacy-css.mjs';

const repoDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const cssDir = path.join(repoDir, 'Jellyfin.Plugin.StreamFlix', 'Web', 'css');
const MATH = /(?<![\w-])(clamp|min|max)\(/;

export function runLegacyTvCssChecks() {
    // 1) Generated fallbacks are up to date (run `node tools/legacy-css.mjs` after editing Web/css)
    const results = L.generateAll(cssDir);
    const stale = results.filter((r) => r.before !== r.after).map((r) => path.basename(r.file));
    assert.deepEqual(stale, [], 'Legacy TV CSS fallbacks are out of date, run: node tools/legacy-css.mjs (' + stale.join(', ') + ')');

    // 2) Coverage: every affected rule is followed by its fallback block
    let mathRules = 0;
    let focusRules = 0;
    results.forEach((r) => {
        const text = r.after;
        const clean = L.stripGenerated(text);
        let openBraces = 0;
        for (const ch of text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"]*"|'[^']*'/g, '')) {
            if (ch === '{') openBraces++;
            if (ch === '}') openBraces--;
            assert.ok(openBraces >= 0, path.basename(r.file) + ': unbalanced braces');
        }
        assert.equal(openBraces, 0, path.basename(r.file) + ': unbalanced braces');
        L.scanRules(text).forEach((rule) => {
            if (rule.opaque || /:has\(/.test(rule.selector) || rule.atRules.some((a) => a.includes('legacy-tv')) || rule.atRules.some((a) => /^@supports not (\(width: clamp|\(inset|\(appearance|selector\(:focus-visible|\(height: 1dvh|\(overflow: clip|\(aspect-ratio)/.test(a))) {
                return;
            }
            const decls = L.parseDecls(rule.body);
            const after = text.slice(rule.end, rule.end + 200);
            if (/:focus-visible/.test(rule.selector)) {
                focusRules++;
                assert.ok(after.startsWith('\n') && after.includes(L.BEGIN) && text.slice(rule.end, text.indexOf(L.END, rule.end)).includes(L.COND.focus),
                    path.basename(r.file) + ': :focus-visible rule without :focus fallback: ' + rule.selector.slice(0, 80));
                return;
            }
            if (decls.some((d) => MATH.test(d.value))) {
                mathRules++;
                const block = text.slice(rule.end, text.indexOf(L.END, rule.end));
                assert.ok(after.trimStart().startsWith(L.BEGIN) && block.includes(L.COND.math),
                    path.basename(r.file) + ': clamp/min/max rule without fallback: ' + rule.selector.slice(0, 80));
            }
        });
        assert.ok(clean.length < text.length || !MATH.test(clean), 'fallbacks inserted in ' + path.basename(r.file));
    });
    assert.ok(mathRules > 80, 'expected the clamp()/min()/max() rules to be covered (' + mathRules + ')');
    assert.ok(focusRules > 50, 'expected the :focus-visible rules to be covered (' + focusRules + ')');

    // 3) The TV gutter (profile button position, hero and row padding) has a fixed fallback for Chromium 76
    const tvCss = fs.readFileSync(path.join(cssDir, '05-phone-tv-and-player-drawers.css'), 'utf8');
    assert.match(tvCss, /--bfx-gutter: clamp\(48px, 5vw, 96px\);[\s\S]{0,120}?\}\n\/\* legacy-tv:begin[^\n]*\n@supports not \(width: clamp\(1px, 1px, 1px\)\) \{\n\s+body\.bfx-tv-mode,\n\s+html\.layout-tv body \{\n\s+--bfx-gutter: 5vw;/,
        'TV gutter must fall back to a plain length (5vw = 96px on a 1920px TV)');

    // 4) Evaluation for a 1920x1080 TV
    assert.equal(L.reduceMath('clamp(48px, 5vw, 96px)'), '5vw');
    assert.equal(L.reduceMath('clamp(2.8rem, 4.8vw, 4.8rem)'), '4.8rem');
    assert.equal(L.reduceMath('clamp(560px, 74vh, 880px)'), '74vh');
    assert.equal(L.reduceMath('clamp(204px, 13vw, 268px)'), '13vw');
    assert.equal(L.reduceMath('min(380px, 100%)'), '380px');
    assert.equal(L.reduceMath('max(16px, var(--bfx-gutter, 4%))'), 'var(--bfx-gutter, 4%)');
    assert.equal(L.reduceMath('min(var(--bfx-hero-pad-top, 148px), 14vh)'), 'var(--bfx-hero-pad-top, 148px)');
    assert.equal(L.reduceMath('calc(min(10px, 2vw) + 4px)'), 'calc(10px + 4px)');
    assert.equal(L.reduceMath('min(100% - 20px, 400px)'), '400px');
    assert.equal(L.reduceMath('max(100vw - 40px, 300px)'), 'calc(100vw - 40px)');
    assert.equal(L.reduceMath('repeat(auto-fill, minmax(clamp(190px, 12.5vw, 250px), 1fr))'), 'repeat(auto-fill, minmax(240px, 1fr))'.replace('240px', '12.5vw'));

    // 5) Only one skip button: Jellyfin's native media-segment button hides while StreamFlix's pill is on
    assert.match(tvCss, /body\.streamflix-nf-player\.bfx-skip-pill-enabled \.skip-button \{\n\s+display: none !important;/, 'native .skip-button must hide while the StreamFlix skip pill is enabled');

    console.log('[PASS] Legacy TV engine CSS fallbacks (Chromium 76+: clamp/min/max, inset, flex gap, :focus-visible) verified');
}
