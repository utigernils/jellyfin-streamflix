import { runBundleAndCssChecks } from './smoke/01-bundles-and-css.mjs';
import { runSessionAndGateChecks } from './smoke/02-sessions-and-gates.mjs';
import { runVmHubAndFeatureChecks } from './smoke/03-vm-hub-and-features.mjs';
import { runV1HardeningAndTransparencyChecks } from './smoke/04-v1-hardening-and-transparency.mjs';
import { runIssuesAndPolishChecks } from './smoke/05-issues-53-54-cast-and-polish.mjs';
import { runSeerrDiscoverRowChecks } from './smoke/06-seerr-discover-rows.mjs';
import { runHeroAndRankBadgeChecks } from './smoke/07-hero-and-rank-badges.mjs';
import { runAccentColorChecks } from './smoke/08-accent-colors.mjs';
import { runAndroidTvShellChecks } from './smoke/09-android-tv-shell.mjs';
import { runTizenShellChecks } from './smoke/10-tizen-shell.mjs';
import { runLegacyTvCssChecks } from './smoke/11-legacy-tv-css.mjs';

runBundleAndCssChecks();
await runSessionAndGateChecks();
await runVmHubAndFeatureChecks();
await runV1HardeningAndTransparencyChecks();
await runIssuesAndPolishChecks();
await runSeerrDiscoverRowChecks();
await runHeroAndRankBadgeChecks();
runAccentColorChecks();
runAndroidTvShellChecks();
runTizenShellChecks();
runLegacyTvCssChecks();

console.log('ALL STREAMFLIX SMOKE CHECKS PASSED!');
