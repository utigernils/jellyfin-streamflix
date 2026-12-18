// StreamFlix TV: tells the app whether a video/audio element is playing, so the TV only stays awake
// (no screensaver) during playback. Media events do not bubble, so they are captured on document.
(function () {
    if (window.__streamflixTvHooked) {
        return;
    }
    window.__streamflixTvHooked = true;
    var last = null;
    function update() {
        var playing = false;
        var media = document.querySelectorAll('video, audio');
        for (var i = 0; i < media.length; i++) {
            if (!media[i].paused && !media[i].ended) {
                playing = true;
                break;
            }
        }
        if (playing !== last) {
            last = playing;
            try {
                window.StreamFlixTV.setPlaying(playing);
            } catch (e) {}
        }
    }
    ['play', 'playing', 'pause', 'ended', 'emptied', 'abort'].forEach(function (type) {
        document.addEventListener(type, update, true);
    });
    setInterval(update, 15000);
    update();
})();
