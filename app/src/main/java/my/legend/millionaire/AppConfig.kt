package my.legend.millionaire

/**
 * Fixed application identity and the single local origin used by the WebView.
 * The package id is part of the product contract and must not change.
 */
object AppConfig {
    const val APP_NAME_AR = "أسطورة المليون"
    const val APP_NAME_EN = "The Millionaire Legend"

    const val PACKAGE_ID = "my.legend.millionaire"
    const val VERSION_NAME = "0.9.8"
    const val VERSION_CODE = 69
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

    const val BACKGROUND_COLOR = 0xFF10152F.toInt()
}
