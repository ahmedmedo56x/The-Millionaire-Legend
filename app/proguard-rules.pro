# Keep the narrow JavaScript bridge reachable from WebView.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class my.legend.millionaire.WebViewManager$HostBridge { *; }

# The asset host is a compile-time constant used by the WebView client.
-keep class my.legend.millionaire.AppConfig { *; }
