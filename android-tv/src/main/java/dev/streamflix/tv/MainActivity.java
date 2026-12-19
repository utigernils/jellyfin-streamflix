package dev.streamflix.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * StreamFlix TV: a full-screen Android TV / Google TV shell around the Jellyfin web client, so the
 * StreamFlix plugin UI (profiles, Seerr Discover rows, requests, accent colors) runs on the TV.
 *
 * <ul>
 *   <li>Identifies as a TV ("StreamFlixTV/x (Android TV)" in the User-Agent) so StreamFlix and
 *       Jellyfin Web switch to their D-pad TV layouts.</li>
 *   <li>Back is forwarded to the page as a webOS-style "GoBack" key; if nothing in the page handled
 *       it, the shell navigates back or asks to press Back again to exit.</li>
 *   <li>Holding Back (or the Menu key) opens: Reload, Change server, Exit.</li>
 *   <li>The screen stays awake only while media is playing.</li>
 * </ul>
 */
public class MainActivity extends Activity {

    private static final String PREFS = "streamflix_tv";
    private static final String KEY_SERVER = "server_url";
    /** Pre-1.0.2.6 "Display size" choice (layout width), migrated to the zoom slider. */
    private static final String KEY_VIEWPORT = "viewport_width";
    private static final String KEY_ZOOM = "zoom_percent";
    /** 100 % = the 1920px layout of Smart TV browsers that StreamFlix's TV mode is designed for. */
    static final int TV_LAYOUT_WIDTH = 1920;
    static final int ZOOM_MIN = 50;
    static final int ZOOM_MAX = 200;
    static final int ZOOM_STEP = 5;
    static final int ZOOM_DEFAULT = 100;
    private static final long LONG_PRESS_MS = 700L;
    private static final long EXIT_WINDOW_MS = 2000L;
    private static final Pattern HOME_ROUTE = Pattern.compile("#/?(home(\\.html)?)?/?(\\?.*)?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern HAS_SCHEME = Pattern.compile("^[a-z][a-z0-9+.-]*://.*", Pattern.CASE_INSENSITIVE);

    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private FrameLayout root;
    private WebView webView;
    private View overlay;
    private String serverUrl;
    private String backJs = "";
    private String playbackHookJs = "";
    private String pauseMediaJs = "";
    private String viewportJs = "";
    private long backDownAt = -1L;
    private long lastExitPromptAt = 0L;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        setContentView(root);
        enterImmersive();

        backJs = readAsset("back.js");
        playbackHookJs = readAsset("playback-hook.js");
        pauseMediaJs = readAsset("pause-media.js");
        viewportJs = readAsset("viewport.js");

        serverUrl = normalizeServerUrl(prefs().getString(KEY_SERVER, null));
        if (serverUrl == null) {
            showSetup(null);
        } else {
            startWeb();
        }
    }

    // ------------------------------------------------------------------ web content

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void createWebView() {
        if (webView != null) {
            return;
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.BLACK);
        webView.setAlpha(0f);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setTextZoom(100);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        s.setUserAgentString(s.getUserAgentString() + " StreamFlixTV/" + BuildConfig.VERSION_NAME + " (Android TV)");

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new PlaybackBridge(), "StreamFlixTV");
        webView.setWebViewClient(new ShellWebViewClient());
        webView.setWebChromeClient(new ShellChromeClient());
        root.addView(webView, 0, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void startWeb() {
        removeOverlay();
        createWebView();
        webView.loadUrl(serverUrl + "/web/");
        webView.requestFocus();
    }

    private void destroyWebView() {
        if (webView == null) {
            return;
        }
        root.removeView(webView);
        webView.stopLoading();
        webView.destroy();
        webView = null;
    }

    private final class ShellWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String scheme = request.getUrl().getScheme();
            // Keep http(s) inside the shell; ignore intent:, market:, mailto: and similar links.
            return !("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme));
        }

        @Override
        public void onPageCommitVisible(WebView view, String url) {
            applyViewport(view);
            mainHandler.postDelayed(() -> view.setAlpha(1f), 150L);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            applyViewport(view);
            view.evaluateJavascript(playbackHookJs, null);
            view.setAlpha(1f);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                showError(getString(R.string.error_title), String.valueOf(error.getDescription()));
            }
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && response.getStatusCode() >= 500) {
                showError(getString(R.string.error_title), "HTTP " + response.getStatusCode());
            }
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
            // Never accept invalid certificates. Only report it when it concerns the server itself.
            handler.cancel();
            String failing = error.getUrl();
            if (failing != null && serverUrl != null && failing.startsWith(serverUrl)) {
                showError(getString(R.string.error_title), getString(R.string.error_ssl));
            }
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // The web renderer crashed or was killed for memory: rebuild instead of crashing the app.
            destroyWebView();
            mainHandler.post(MainActivity.this::startWeb);
            return true;
        }
    }

    private static final class ShellChromeClient extends WebChromeClient {
        @Override
        public Bitmap getDefaultVideoPoster() {
            // Hide WebView's grey play-button placeholder before a video starts.
            return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            request.deny();
        }
    }

    /** Called from playback-hook.js. Only toggles keep-screen-on; exposes nothing else. */
    private final class PlaybackBridge {
        @JavascriptInterface
        public void setPlaying(final boolean playing) {
            mainHandler.post(() -> setKeepScreenOn(playing));
        }
    }

    private void setKeepScreenOn(boolean on) {
        if (on) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    // ------------------------------------------------------------------ remote control

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        if (overlay != null || webView == null) {
            return super.dispatchKeyEvent(event);
        }
        if (code == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) {
                if (event.getRepeatCount() == 0) {
                    backDownAt = event.getEventTime();
                }
                return true;
            }
            if (event.getAction() == KeyEvent.ACTION_UP) {
                long held = backDownAt < 0 ? 0 : event.getEventTime() - backDownAt;
                backDownAt = -1L;
                if (held >= LONG_PRESS_MS) {
                    showMenu();
                } else {
                    handleBack();
                }
            }
            return true;
        }
        if (code == KeyEvent.KEYCODE_MENU) {
            if (event.getAction() == KeyEvent.ACTION_UP) {
                showMenu();
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private void handleBack() {
        final WebView view = webView;
        if (view == null) {
            finish();
            return;
        }
        view.evaluateJavascript(backJs, value -> {
            if ("\"handled\"".equals(value)) {
                lastExitPromptAt = 0L;
                return;
            }
            if (webView != view) {
                return;
            }
            if (!isHomeRoute(view.getUrl()) && view.canGoBack()) {
                view.goBack();
                return;
            }
            long now = SystemClock.uptimeMillis();
            if (now - lastExitPromptAt < EXIT_WINDOW_MS) {
                finish();
            } else {
                lastExitPromptAt = now;
                Toast.makeText(this, R.string.press_back_again, Toast.LENGTH_SHORT).show();
            }
        });
    }

    static boolean isHomeRoute(String url) {
        if (url == null) {
            return true;
        }
        int hash = url.indexOf('#');
        if (hash < 0) {
            return true;
        }
        return HOME_ROUTE.matcher(url.substring(hash)).matches();
    }

    private void showMenu() {
        String[] items = {
                getString(R.string.reload),
                getString(R.string.display_size),
                getString(R.string.change_server),
                getString(R.string.exit),
        };
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                .setTitle(R.string.app_name)
                .setItems(items, (dialog, which) -> {
                    if (which == 0) {
                        if (webView != null) {
                            webView.reload();
                        } else {
                            startWeb();
                        }
                    } else if (which == 1) {
                        showZoomDialog();
                    } else if (which == 2) {
                        showSetup(null);
                    } else {
                        finish();
                    }
                })
                .show();
    }

    /** Zoom slider: live preview while moving, OK saves, Cancel/Back restores the previous value. */
    private void showZoomDialog() {
        if (webView == null) {
            return;
        }
        final int original = zoomPercent();
        final int[] current = {original};

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(24), dp(8), dp(24), dp(4));
        final TextView value = text(getString(R.string.zoom_value, original), 26, Color.WHITE, true);
        box.addView(value);

        final SeekBar bar = new SeekBar(this);
        bar.setMax((ZOOM_MAX - ZOOM_MIN) / ZOOM_STEP);
        bar.setProgress((original - ZOOM_MIN) / ZOOM_STEP);
        bar.setKeyProgressIncrement(1);
        bar.setFocusable(true);
        box.addView(bar, new LinearLayout.LayoutParams(dp(480), ViewGroup.LayoutParams.WRAP_CONTENT));
        box.addView(text(getString(R.string.zoom_hint), 14, Color.parseColor("#A3A3A3"), false));

        final Runnable preview = () -> {
            if (webView != null) {
                applyViewport(webView, current[0]);
            }
        };
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                current[0] = ZOOM_MIN + progress * ZOOM_STEP;
                value.setText(getString(R.string.zoom_value, current[0]));
                mainHandler.removeCallbacks(preview);
                mainHandler.postDelayed(preview, 120L);
            }

            @Override
            public void onStartTrackingTouch(SeekBar seekBar) {
            }

            @Override
            public void onStopTrackingTouch(SeekBar seekBar) {
            }
        });

        final Runnable revert = () -> {
            mainHandler.removeCallbacks(preview);
            if (webView != null) {
                applyViewport(webView, original);
            }
        };
        AlertDialog dialog = new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                .setTitle(R.string.display_size)
                .setView(box)
                .setPositiveButton(android.R.string.ok, (d, which) -> {
                    mainHandler.removeCallbacks(preview);
                    saveZoom(current[0]);
                    if (webView != null) {
                        applyViewport(webView, current[0]);
                    }
                })
                .setNeutralButton(R.string.zoom_reset, (d, which) -> {
                    mainHandler.removeCallbacks(preview);
                    saveZoom(ZOOM_DEFAULT);
                    if (webView != null) {
                        applyViewport(webView, ZOOM_DEFAULT);
                    }
                })
                .setNegativeButton(android.R.string.cancel, (d, which) -> revert.run())
                .create();
        dialog.setOnCancelListener(d -> revert.run());
        Window window = dialog.getWindow();
        if (window != null) {
            // Keep the page visible and undimmed behind the slider so the preview can be judged.
            window.setGravity(Gravity.BOTTOM);
            window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        }
        dialog.show();
        bar.requestFocus();
    }

    private int zoomPercent() {
        SharedPreferences p = prefs();
        if (p.contains(KEY_ZOOM)) {
            return clampZoom(p.getInt(KEY_ZOOM, ZOOM_DEFAULT));
        }
        if (p.contains(KEY_VIEWPORT)) {
            int width = p.getInt(KEY_VIEWPORT, TV_LAYOUT_WIDTH);
            return width <= 0 ? ZOOM_MAX : clampZoom(Math.round(TV_LAYOUT_WIDTH * 100f / width));
        }
        return ZOOM_DEFAULT;
    }

    private void saveZoom(int zoom) {
        prefs().edit().putInt(KEY_ZOOM, clampZoom(zoom)).remove(KEY_VIEWPORT).apply();
    }

    static int clampZoom(int zoom) {
        int clamped = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom));
        return Math.round(clamped / (float) ZOOM_STEP) * ZOOM_STEP;
    }

    /** Layout width for a zoom level: 100 % = 1920px, 50 % = 3840px, 200 % = 960px. */
    static int layoutWidthForZoom(int zoom) {
        return Math.round(TV_LAYOUT_WIDTH * 100f / clampZoom(zoom));
    }

    /** Sets the page's layout viewport for the given zoom (see assets/viewport.js). */
    private void applyViewport(WebView view, int zoom) {
        int widthPx = view.getWidth() > 0 ? view.getWidth() : getResources().getDisplayMetrics().widthPixels;
        float density = getResources().getDisplayMetrics().density;
        float deviceCssWidth = density > 0 ? widthPx / density : widthPx;
        view.evaluateJavascript(viewportConfigJs(layoutWidthForZoom(zoom), deviceCssWidth) + viewportJs, null);
    }

    private void applyViewport(WebView view) {
        applyViewport(view, zoomPercent());
    }

    /** JS that publishes the viewport config; width 0 restores the device default. */
    static String viewportConfigJs(int targetWidth, float deviceCssWidth) {
        if (targetWidth <= 0 || deviceCssWidth <= 0) {
            return "window.__streamflixTvViewport={width:0,scale:1};\n";
        }
        float scale = deviceCssWidth / targetWidth;
        return String.format(Locale.ROOT, "window.__streamflixTvViewport={width:%d,scale:%.4f};\n", targetWidth, scale);
    }

    // ------------------------------------------------------------------ setup & error screens

    private void showSetup(String error) {
        removeOverlay();
        LinearLayout box = panel();

        box.addView(text(getString(R.string.app_name), 34, Color.WHITE, true));
        box.addView(text(getString(R.string.setup_hint), 18, Color.parseColor("#E5E5E5"), false));

        final EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setImeOptions(EditorInfo.IME_ACTION_GO);
        input.setTextColor(Color.WHITE);
        input.setHintTextColor(Color.parseColor("#808080"));
        input.setHint("https://");
        input.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        String prefill = serverUrl != null ? serverUrl : BuildConfig.DEFAULT_SERVER_URL;
        input.setText(prefill == null || prefill.isEmpty() ? "https://" : prefill);
        input.setSelection(input.getText().length());
        box.addView(input, wideParams());

        box.addView(text(getString(R.string.setup_example), 14, Color.parseColor("#A3A3A3"), false));
        if (error != null) {
            box.addView(text(error, 16, Color.parseColor("#FF6B6B"), true));
        }

        Button connect = new Button(this);
        connect.setText(R.string.connect);
        connect.setOnClickListener(v -> connect(input.getText().toString()));
        input.setOnEditorActionListener((v, actionId, ev) -> {
            connect(input.getText().toString());
            return true;
        });
        box.addView(connect, wideParams());
        box.addView(text(getString(R.string.setup_tip), 14, Color.parseColor("#A3A3A3"), false));

        showOverlay(box);
        input.requestFocus();
    }

    private void connect(String raw) {
        String normalized = normalizeServerUrl(raw);
        if (normalized == null) {
            showSetup(getString(R.string.invalid_url));
            return;
        }
        boolean changed = !normalized.equals(serverUrl);
        serverUrl = normalized;
        prefs().edit().putString(KEY_SERVER, normalized).apply();
        if (changed) {
            destroyWebView();
        }
        startWeb();
    }

    private void showError(String title, String detail) {
        mainHandler.post(() -> {
            removeOverlay();
            LinearLayout box = panel();
            box.addView(text(title, 28, Color.WHITE, true));
            box.addView(text(serverUrl == null ? "" : serverUrl, 16, Color.parseColor("#A3A3A3"), false));
            if (detail != null && !detail.isEmpty()) {
                box.addView(text(detail, 16, Color.parseColor("#E5E5E5"), false));
            }
            Button retry = new Button(this);
            retry.setText(R.string.retry);
            retry.setOnClickListener(v -> startWeb());
            box.addView(retry, wideParams());
            Button change = new Button(this);
            change.setText(R.string.change_server);
            change.setOnClickListener(v -> showSetup(null));
            box.addView(change, wideParams());
            showOverlay(box);
            retry.requestFocus();
        });
    }

    private LinearLayout panel() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.parseColor("#141414"));
        int pad = dp(48);
        box.setPadding(pad * 3, pad, pad * 3, pad);
        return box;
    }

    private TextView text(String value, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(value);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setGravity(Gravity.CENTER);
        if (bold) {
            t.setTypeface(Typeface.DEFAULT_BOLD);
        }
        t.setPadding(0, dp(6), 0, dp(6));
        return t;
    }

    private LinearLayout.LayoutParams wideParams() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(520), ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(8);
        return lp;
    }

    private void showOverlay(View view) {
        overlay = view;
        root.addView(view, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void removeOverlay() {
        if (overlay != null) {
            root.removeView(overlay);
            overlay = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Only reached while the setup/error screen is shown (dispatchKeyEvent handles the web view).
        if (overlay != null && webView != null && serverUrl != null) {
            removeOverlay();
            webView.setAlpha(1f);
            webView.requestFocus();
            return;
        }
        super.onBackPressed();
    }

    // ------------------------------------------------------------------ lifecycle

    @Override
    protected void onPause() {
        super.onPause();
        setKeepScreenOn(false);
        if (webView != null) {
            webView.evaluateJavascript(pauseMediaJs, null);
            webView.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        enterImmersive();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enterImmersive();
        }
    }

    @Override
    protected void onDestroy() {
        destroyWebView();
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    private void enterImmersive() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.systemBars());
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    // ------------------------------------------------------------------ helpers

    /**
     * Normalizes user input to "scheme://host[:port][/basepath]" without trailing slash or "/web".
     * Returns null when the input has no usable host.
     */
    static String normalizeServerUrl(String raw) {
        if (raw == null) {
            return null;
        }
        String s = raw.trim();
        if (s.isEmpty() || s.equalsIgnoreCase("https://") || s.equalsIgnoreCase("http://")) {
            return null;
        }
        if (!HAS_SCHEME.matcher(s).matches()) {
            s = "https://" + s;
        }
        Uri uri = Uri.parse(s);
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        String host = uri.getHost();
        if (!("http".equals(scheme) || "https".equals(scheme)) || host == null || host.isEmpty()) {
            return null;
        }
        String path = uri.getPath() == null ? "" : uri.getPath();
        int web = path.toLowerCase(Locale.ROOT).indexOf("/web");
        if (web >= 0 && (path.length() == web + 4 || path.charAt(web + 4) == '/')) {
            path = path.substring(0, web);
        }
        while (path.endsWith("/")) {
            path = path.substring(0, path.length() - 1);
        }
        String port = uri.getPort() > 0 ? ":" + uri.getPort() : "";
        return scheme + "://" + host.toLowerCase(Locale.ROOT) + port + path;
    }

    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "";
        }
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
