package my.legend.millionaire

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.ValueCallback
import android.widget.FrameLayout

/**
 * Single-activity host. The UI is a local WebView; this class only owns the
 * window, the back gesture and the lifecycle hand-off.
 */
class MainActivity : Activity() {

    private lateinit var container: FrameLayout
    private lateinit var web: WebViewManager

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        container = FrameLayout(this)
        container.setBackgroundColor(AppConfig.backgroundColor(AppConfig.isDarkTheme(this)))
        setContentView(container)

        applyEdgeToEdgeInsets(AppConfig.isDarkTheme(this))

        web = WebViewManager(this, container) { finish() }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT
            ) { handleBack() }
        }
    }

    /**
     * Android 15 enforces edge-to-edge for apps targeting SDK 35+. Instead of
     * relying on CSS safe-area support inside WebView, pad the container by the
     * real system-bar/cutout/IME insets so nothing is ever hidden.
     */
    private fun applyEdgeToEdgeInsets(dark: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return

        window.setDecorFitsSystemWindows(false)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }
        val lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
            WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
        window.insetsController?.setSystemBarsAppearance(
            if (dark) lightBars else 0,
            lightBars
        )

        container.setOnApplyWindowInsetsListener { view, insets ->
            // The keyboard panning (adjustPan) is handled by the framework; do
            // not pad by IME insets, otherwise every focused input would shove
            // the game layout upwards and break the game-screen layout.
            val bars = insets.getInsets(
                WindowInsets.Type.systemBars() or
                    WindowInsets.Type.displayCutout()
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        container.requestApplyInsets()
    }

    private fun handleBack() {
        if (!::web.isInitialized) {
            finish()
            return
        }
        web.handleBack { handled ->
            if (!handled && !isFinishing) finish()
        }
    }

    /**
     * Legacy path. Kept active on every API level: if a device or an OEM build
     * ignores the OnBackInvokedDispatcher callback, the in-app back stack must
     * still win over finishing the activity.
     */
    @SuppressLint("GestureBackNavigation")
    @Deprecated("Deprecated in Java; kept for API < 33 and OEM fallbacks")
    override fun onBackPressed() {
        handleBack()
    }

    /**
     * Receives the result of the Android file picker used for importing .qs
     * question collections. The callback is owned by WebViewManager; here it is
     * resolved and returned to the JavaScript layer.
     */
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == WebViewManager.FILE_CHOOSER_REQUEST) {
            val callback = web.fileChooserCallback
            web.fileChooserCallback = null
            if (resultCode == Activity.RESULT_OK && callback != null) {
                val uri: Uri? = data?.getData()
                if (uri != null) {
                    try {
                        callback.onReceiveValue(arrayOf(uri))
                        return
                    } catch (t: Throwable) {
                        Log.w("MillionaireMain", "File chooser callback failed", t)
                    }
                }
            }
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onResume() {
        super.onResume()
        if (::web.isInitialized) AppLifecycle.onForeground(web)
    }

    override fun onPause() {
        if (::web.isInitialized) AppLifecycle.onBackground(web)
        super.onPause()
    }

    override fun onDestroy() {
        if (::web.isInitialized) AppLifecycle.onDestroy(web)
        super.onDestroy()
    }
}
