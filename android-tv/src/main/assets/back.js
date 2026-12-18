// StreamFlix TV: forwards the remote's Back button to the page as the same key event an LG webOS
// remote sends (key "GoBack", keyCode 461). StreamFlix and Jellyfin Web close dialogs, overlays and
// the player on it and call preventDefault(); the app only navigates back or exits when nobody did.
(function () {
    function withLegacyCode(ev) {
        try {
            Object.defineProperty(ev, 'keyCode', { get: function () { return 461; } });
            Object.defineProperty(ev, 'which', { get: function () { return 461; } });
        } catch (e) {}
        return ev;
    }
    try {
        var target = document.activeElement || document.body || document.documentElement;
        var init = { key: 'GoBack', code: 'GoBack', bubbles: true, cancelable: true };
        var notPrevented = target.dispatchEvent(withLegacyCode(new KeyboardEvent('keydown', init)));
        target.dispatchEvent(withLegacyCode(new KeyboardEvent('keyup', init)));
        return notPrevented ? 'unhandled' : 'handled';
    } catch (err) {
        return 'unhandled';
    }
})();
