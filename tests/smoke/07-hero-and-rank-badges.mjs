import assert from 'node:assert/strict';
import { configHtml } from './context.mjs';
import { runScenario } from './06-seerr-discover-rows.mjs';

const owner = { id: 'streamflix_owner', name: 'Owner', isAdmin: true, isOwner: true, jellyfinUserId: '11111111111111111111111111111111' };

const heroSlotHtml = (r) => {
    const hero = r.doc.getElementById('streamflix-hero-billboard');
    const slot = hero && hero.querySelector('.streamflix-hero-content-slot');
    return slot ? slot.innerHTML : '';
};

export async function runHeroAndRankBadgeChecks() {
    // Defaults: badge row above the hero title and #n rank badges on posters stay visible
    const def = await runScenario({ profile: owner });
    assert.match(heroSlotHtml(def), /streamflix-hero-brand-row/, 'Hero badge row must render by default');
    assert.match(def.hub.innerHTML, /streamflix-top10-rank-badge/, 'Top 10 rank badges must render by default');

    // Admin settings off: no hero badge row and no #n badges, but the Top 10 row itself stays
    const off = await runScenario({ profile: owner, extraConfig: { showHeroBadges: false, showTop10RankBadges: false } });
    assert.doesNotMatch(heroSlotHtml(off), /streamflix-hero-brand-row|streamflix-n-badge|streamflix-hero-top10-pill/, 'ShowHeroBadges=false must remove the hero badge row');
    assert.match(heroSlotHtml(off), /streamflix-hero-title/, 'Hero title must still render without badges');
    assert.doesNotMatch(off.hub.innerHTML, /streamflix-top10-rank-badge/, 'ShowTop10RankBadges=false must remove #n badges');
    assert.match(off.hub.innerHTML, /data-row-id="top10"/, 'Top 10 row must still render without #n badges');

    assert.match(configHtml, /id="ShowHeroBadges"/, 'Admin page must expose ShowHeroBadges');
    assert.match(configHtml, /id="ShowTop10RankBadges"/, 'Admin page must expose ShowTop10RankBadges');
    console.log('[PASS] Hero badge row & Top 10 rank badge toggles verified');
}
