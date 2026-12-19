// StreamFlix TV: Android TV WebViews report a small CSS viewport (a 1080p Chromecast is 960x540),
// while StreamFlix's and Jellyfin's TV layouts are designed for the 1920x1080 viewport of Smart TV
// browsers. The app sets window.__streamflixTvViewport = { width, scale } before running this script;
// width 0 restores the device default. A MutationObserver keeps the setting if the page rewrites it.
(function () {
    window.__streamflixTvApplyViewport = function () {
        var cfg = window.__streamflixTvViewport || { width: 0, scale: 1 };
        var content = cfg.width > 0
            ? 'width=' + cfg.width + ', initial-scale=' + cfg.scale + ', minimum-scale=' + cfg.scale
                + ', maximum-scale=' + cfg.scale + ', user-scalable=no'
            : 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no';
        var head = document.head || document.getElementsByTagName('head')[0];
        if (!head) {
            return false;
        }
        var metas = document.querySelectorAll('meta[name="viewport"]');
        var meta = metas[0];
        for (var i = 1; i < metas.length; i++) {
            metas[i].parentNode.removeChild(metas[i]);
        }
        if (!meta) {
            meta = document.createElement('meta');
            meta.setAttribute('name', 'viewport');
            head.appendChild(meta);
        }
        if (meta.getAttribute('content') !== content) {
            meta.setAttribute('content', content);
        }
        return true;
    };
    var applied = window.__streamflixTvApplyViewport();
    if (applied && !window.__streamflixTvViewportObserver && window.MutationObserver) {
        window.__streamflixTvViewportObserver = new MutationObserver(function () {
            window.__streamflixTvApplyViewport();
        });
        window.__streamflixTvViewportObserver.observe(document.head, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['content']
        });
    }
    return applied;
})();
