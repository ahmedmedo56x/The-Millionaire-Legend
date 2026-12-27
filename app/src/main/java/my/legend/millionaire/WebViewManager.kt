package my.legend.millionaire

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.util.Log
import android.view.ViewGroup
import android.view.WindowInsetsController
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.ValueCallback
import android.widget.FrameLayout
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

/**
 * Owns the single WebView: secure local loading, lifecycle, back handling and
 * recovery from a crashed renderer. Only the assets under /assets/ are served;
 * every other navigation is blocked and no file:// access is allowed.
 */
class WebViewManager(
    private val activity: Activity,
    private val container: FrameLayout,
    private val onExit: () -> Unit
) {
    companion object {
        private const val TAG = "MillionaireWeb"
        const val FILE_CHOOSER_REQUEST = 1001
    }

    private val assetLoader: WebViewAssetLoader = WebViewAssetLoader.Builder()
        .addPathHandler(AppConfig.ASSET_PATH, WebViewAssetLoader.AssetsPathHandler(activity))
        .build()

    private var destroyed = false
    private var showingErrorPage = false

    /** LAN transport owned by the app, independent of the WebView instance. */
    private val lanBridge = LanBridge(activity.applicationContext) { type, payload ->
        emitLanEvent(type, payload)
    }

    private var webView: WebView = createWebView()

    /** Currently open .qs file-chooser callback (owned by MainActivity). */
    var fileChooserCallback: ValueCallback<Array<out Uri>>? = null

    init {
        container.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        loadStartPage()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView {
        val view = WebView(activity)
        view.setBackgroundColor(AppConfig.backgroundColor(AppConfig.isDarkTheme(activity)))
        view.overScrollMode = WebView.OVER_SCROLL_NEVER
        view.isVerticalScrollBarEnabled = false

        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            setGeolocationEnabled(false)
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            mediaPlaybackRequiresUserGesture = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
            textZoom = 100
            loadsImagesAutomatically = true
        }

        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val url = request.url
                // The game is a single local document. Never navigate away.
                return !(url.scheme == "https" && url.host == AppConfig.ASSET_HOST)
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                if (!request.isForMainFrame || destroyed) return
                // Never bounce between index.html and error.html forever.
                if (showingErrorPage || request.url.toString() == AppConfig.ERROR_URL) return
                Log.e(TAG, "Main-frame load failed: ${error.errorCode}")
                showingErrorPage = true
                view.loadUrl(AppConfig.ERROR_URL)
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                if (url == AppConfig.START_URL) showingErrorPage = false
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail
            ): Boolean {
                Log.e(TAG, "WebView renderer gone; rebuilding the view")
                if (!destroyed) {
                    container.postDelayed({ recreate() }, 150L)
                }
                return true
            }
        }

        view.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                if (BuildConfig.DEBUG) {
                    Log.d(TAG, "${message.message()} @${message.lineNumber()}")
                }
                return true
            }

            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<out Uri>>,
                params: WebChromeClient.FileChooserParams
            ): Boolean {
                if (destroyed) return false
                fileChooserCallback = callback
                activity.runOnUiThread { requestFileChooser() }
                return true
            }
        }

        view.addJavascriptInterface(HostBridge(), AppConfig.BRIDGE_NAME)
        view.addJavascriptInterface(lanBridge, AppConfig.LAN_BRIDGE_NAME)
        return view
    }

    /** Delivers a LAN state change to the page on the UI thread. */
    private fun emitLanEvent(type: String, payload: JSONObject) {
        if (destroyed) return
        val expression =
            "window.__mlLanEvent && window.__mlLanEvent(" +
                JSONObject.quote(type) + "," + JSONObject.quote(payload.toString()) + ");"
        activity.runOnUiThread {
            if (!destroyed) webView.evaluateJavascript(expression, null)
        }
    }

    /** The narrow JS-visible surface: lifecycle, version and a validated
     *  https-only external link opener. No command execution, file access or
     *  arbitrary intent is exposed. */
    inner class HostBridge {
        @JavascriptInterface
        fun exitApp() {
            activity.runOnUiThread { onExit() }
        }

        @JavascriptInterface
        fun getVersionName(): String = BuildConfig.VERSION_NAME

        @JavascriptInterface
        fun getVersionCode(): Int = BuildConfig.VERSION_CODE

        @JavascriptInterface
        fun getPlatform(): String = "android"

        /** Returns the persisted native theme so the WebView can match it on first paint. */
        @JavascriptInterface
        fun isDarkTheme(): Boolean = AppConfig.isDarkTheme(activity)

        /** Keeps the native splash/window background in sync with the in-app theme. */
        @JavascriptInterface
        fun setTheme(dark: Boolean) {
            AppConfig.setDarkTheme(activity, dark)
            val bg = AppConfig.backgroundColor(dark)
            activity.runOnUiThread {
                container.setBackgroundColor(bg)
                webView.setBackgroundColor(bg)
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
                    @Suppress("DEPRECATION")
                    activity.window.statusBarColor = bg
                    @Suppress("DEPRECATION")
                    activity.window.navigationBarColor = bg
                } else {
                    val lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                        WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                    activity.window.insetsController?.setSystemBarsAppearance(
                        if (dark) lightBars else 0,
                        lightBars
                    )
                }
            }
        }

        @JavascriptInterface
        fun openExternal(url: String?) {
            val value = url?.trim().orEmpty()
            // Only https links leave the app; never file:, javascript:, intent:
            // or a URL containing raw whitespace/control characters.
            if (value.length > 2048 ||
                !value.startsWith("https://", ignoreCase = true) ||
                value.any { it.isWhitespace() }
            ) return
            activity.runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(value))
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    activity.startActivity(intent)
                } catch (error: Exception) {
                    // Do not log the URL; it may contain query parameters.
                    Log.w(TAG, "Unable to open external link: ${error.javaClass.simpleName}")
                }
            }
        }

        @JavascriptInterface
        fun saveQuestionFile(fileName: String?, content: String?) {
            activity.runOnUiThread {
                QsFileStore.write(activity, fileName, content) { ok, message ->
                    val expression =
                        "window.__mlFileSaved && window.__mlFileSaved(" +
                            (if (ok) "true" else "false") +
                            ", org.json.JSONObject.quote(" + org.json.JSONObject.quote(message) + "));"
                    webView.evaluateJavascript(expression, null)
                }
            }
        }
    }

    /** Exports a question collection through the .qs file bridge. */
    fun saveQuestionFile(fileName: String, content: String) {
        if (destroyed) return
        activity.runOnUiThread {
            QsFileStore.write(activity, fileName, content) { ok, message ->
                val expression =
                    "window.__mlFileSaved && window.__mlFileSaved(" +
                        (if (ok) "true" else "false") +
                        ", org.json.JSONObject.quote(" + org.json.JSONObject.quote(message) + "));"
                webView.evaluateJavascript(expression, null)
            }
        }
    }

    private fun requestFileChooser() {
        if (destroyed || fileChooserCallback == null) return
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
        try {
            activity.startActivityForResult(intent, FILE_CHOOSER_REQUEST)
        } catch (t: Throwable) {
            Log.w(TAG, "Unable to open file chooser: ${t.message}")
            fileChooserCallback = null
        }
    }

    fun loadStartPage() {
        if (destroyed) return
        showingErrorPage = false
        webView.loadUrl(AppConfig.START_URL)
    }

    fun reload() {
        if (destroyed) return
        webView.reload()
    }

    fun onPause() {
        if (destroyed) return
        webView.evaluateJavascript(AppConfig.JS_PAUSE, null)
        webView.onPause()
        webView.pauseTimers()
    }

    fun onResume() {
        if (destroyed) return
        webView.resumeTimers()
        webView.onResume()
        webView.evaluateJavascript(AppConfig.JS_RESUME, null)
    }

    /**
     * Asks the page to consume the back gesture. The callback receives true
     * when the page handled it; otherwise the activity should finish.
     */
    fun handleBack(onResult: (Boolean) -> Unit) {
        if (destroyed) {
            onResult(false)
            return
        }
        webView.evaluateJavascript(AppConfig.JS_BACK) { result ->
            onResult(result == "true")
        }
    }

    fun destroy() {
        if (destroyed) return
        destroyed = true
        try {
            lanBridge.stopAll()
            webView.stopLoading()
            webView.removeJavascriptInterface(AppConfig.BRIDGE_NAME)
            webView.removeJavascriptInterface(AppConfig.LAN_BRIDGE_NAME)
            webView.clearHistory()
            container.removeView(webView)
            webView.removeAllViews()
            webView.destroy()
        } catch (t: Throwable) {
            Log.w(TAG, "WebView cleanup failed", t)
        }
    }

    private fun recreate() {
        if (destroyed) return
        try {
            lanBridge.stopAll()
            container.removeView(webView)
            webView.removeJavascriptInterface(AppConfig.BRIDGE_NAME)
            webView.removeJavascriptInterface(AppConfig.LAN_BRIDGE_NAME)
            webView.destroy()
        } catch (t: Throwable) {
            Log.w(TAG, "Old WebView cleanup failed", t)
        }
        webView = createWebView()
        container.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        loadStartPage()
    }
}
