package my.legend.millionaire

/**
 * Small lifecycle facade. The game runs in a WebView, so pausing/resuming the
 * page (and therefore its question timer) has to follow the activity lifecycle.
 * Keeping it here avoids leaking WebView references into the activity.
 */
object AppLifecycle {

    fun onForeground(manager: WebViewManager?) {
        manager?.onResume()
    }

    fun onBackground(manager: WebViewManager?) {
        manager?.onPause()
    }

    fun onDestroy(manager: WebViewManager?) {
        manager?.destroy()
    }
}
