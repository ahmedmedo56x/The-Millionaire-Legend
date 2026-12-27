package my.legend.millionaire

import android.app.Activity

/**
 * Fixed application identity and the single local origin used by the WebView.
 * The package id is part of the product contract and must not change.
 */
object AppConfig {
    const val APP_NAME_AR = "أسطورة المليون"
    const val APP_NAME_EN = "The Millionaire Legend"

    const val PACKAGE_ID = "my.legend.millionaire"
    const val VERSION_NAME = "1.0.0"
    const val VERSION_CODE = 1
    const val MIN_SDK = 24

    /** Secure local origin provided by WebViewAssetLoader. */
    const val ASSET_HOST = "appassets.androidplatform.net"
    const val ASSET_PATH = "/assets/"
    const val START_URL = "https://$ASSET_HOST/assets/www/index.html"
    const val ERROR_URL = "https://$ASSET_HOST/assets/www/error.html"

    /** Name of the narrow JavaScript bridges. */
    const val BRIDGE_NAME = "MillionaireHost"
    const val LAN_BRIDGE_NAME = "MillionaireLan"

    const val JS_BACK = "window.__onBack ? window.__onBack() : false"
    const val JS_PAUSE = "window.__onPause && window.__onPause()"
    const val JS_RESUME = "window.__onResume && window.__onResume()"

    /** Light (cream) and dark window backgrounds applied before the WebView paints. */
    const val BACKGROUND_COLOR = 0xFFF4F2EC.toInt()
    const val BACKGROUND_COLOR_DARK = 0xFF07080B.toInt()

    private const val PREFS_NAME = "millionaire_appearance"
    private const val PREF_DARK_THEME = "dark_theme"

    fun isDarkTheme(activity: Activity): Boolean =
        activity.getSharedPreferences(PREFS_NAME, Activity.MODE_PRIVATE)
            .getBoolean(PREF_DARK_THEME, false)

    fun setDarkTheme(activity: Activity, dark: Boolean) {
        activity.getSharedPreferences(PREFS_NAME, Activity.MODE_PRIVATE)
            .edit()
            .putBoolean(PREF_DARK_THEME, dark)
            .apply()
    }

    fun backgroundColor(dark: Boolean): Int =
        if (dark) BACKGROUND_COLOR_DARK else BACKGROUND_COLOR
}
