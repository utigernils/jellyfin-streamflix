// StreamFlix TV: pause playback when the app goes to the background (Home button, input switch).
(function () {
    var media = document.querySelectorAll('video, audio');
    for (var i = 0; i < media.length; i++) {
        try {
            media[i].pause();
        } catch (e) {}
    }
})();
