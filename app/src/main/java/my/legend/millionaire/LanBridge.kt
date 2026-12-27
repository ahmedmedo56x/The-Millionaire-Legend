package my.legend.millionaire

import android.content.Context
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.UUID

/**
 * The only JavaScript-visible LAN surface.
 *
 * Methods return immediately (the TCP work happens on background threads) and
 * push state changes through [postEvent], which the WebView turns into
 * `window.__mlLanEvent(type, json)`. The JS layer never shows "joined" before
 * a real JOIN_ACCEPTED event arrives from the host.
 */
class LanBridge(
    private val context: Context,
    private val postEvent: (type: String, payload: JSONObject) -> Unit
) {
    private val lock = Any()
    private val random = SecureRandom()
    private var server: LanServer? = null
    private var client: LanClient? = null
    private var nearby: NearbyScanner? = null

    @JavascriptInterface
    fun startHost(name: String?, playerId: String?, connectionMode: String?): String {
        synchronized(lock) {
            client?.leave()
            client = null
            server?.stop()
            server = null

            val hostId = sanitizeId(playerId) ?: "host-" + UUID.randomUUID()
            val hostName = LanRoom.sanitizeName(name).ifEmpty { "المضيف" }
            // Six ASCII digits, preserving leading zeroes (for example 004821).
            val code = LanRoom.formatCode(random.nextInt(1_000_000))
            val mode = if (connectionMode == "hotspot") "hotspot" else "wifi"
            val lanServer = LanServer(context, code, hostId, hostName, mode) { type, payload ->
                postEvent(type, payload)
            }
            val result = lanServer.start()
            if (result == null) {
                lanServer.stop()
                return JSONObject()
                    .put("ok", false)
                    .put("reason", "server_start_failed")
                    .toString()
            }
            server = lanServer
            return result.toString()
        }
    }

    @JavascriptInterface
    fun stopHost() {
        synchronized(lock) {
            server?.stop()
            server = null
        }
    }

    @JavascriptInterface
    fun joinRoom(
        code: String?,
        address: String?,
        playerId: String?,
        name: String?
    ): String {
        if (!LanRoom.isValidCode(code)) {
            return JSONObject().put("ok", false).put("reason", "invalid_code").toString()
        }
        val guestName = LanRoom.sanitizeName(name)
        if (guestName.isEmpty()) {
            return JSONObject().put("ok", false).put("reason", "invalid_name").toString()
        }
        val guestId = sanitizeId(playerId) ?: "guest-" + UUID.randomUUID()
        synchronized(lock) {
            server?.stop()
            server = null
            client?.leave()
            client = null
            val lanClient = LanClient(context) { type, payload ->
                postEvent(type, payload)
            }
            client = lanClient
            lanClient.join(code!!, address, guestId, guestName)
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun leaveRoom() {
        synchronized(lock) {
            client?.leave()
            client = null
        }
    }

    @JavascriptInterface
    fun sendMessage(message: String?) {
        if (message.isNullOrBlank() || message.length > 16 * 1024) return
        val parsed = try {
            JSONObject(message)
        } catch (_: Throwable) {
            return
        }
        synchronized(lock) {
            if (server != null) {
                // Host-side gameplay events are broadcast to every guest.
                server?.broadcastFromHost(parsed)
            } else {
                client?.send(parsed)
            }
        }
    }

    /** اكتشاف عن قرب على نفس الشبكة: يُشغَّل فقط أثناء فتح شاشة "قريبون". */
    @JavascriptInterface
    fun startNearby(name: String?, friendCode: String?): String {
        val safeName = LanRoom.sanitizeName(name)
        val code = (friendCode ?: "").filter { it.isDigit() }
        if (safeName.isEmpty() || code.length !in 7..12) {
            return JSONObject().put("ok", false).put("reason", "invalid_profile").toString()
        }
        synchronized(lock) {
            nearby?.stop()
            val scanner = NearbyScanner(context) { payload -> postEvent("nearby", payload) }
            nearby = scanner
            scanner.start(safeName, code)
        }
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun stopNearby() {
        synchronized(lock) {
            nearby?.stop()
            nearby = null
        }
    }

    @JavascriptInterface
    fun nearbySnapshot(): String {
        synchronized(lock) {
            return (nearby?.snapshot() ?: JSONObject().put("players", JSONArray()).put("rooms", JSONArray())).toString()
        }
    }

    @JavascriptInterface
    fun localAddresses(): String {
        val array = JSONArray()
        try {
            val interfaces = java.util.Collections.list(
                java.net.NetworkInterface.getNetworkInterfaces()
            )
            for (iface in interfaces) {
                if (!iface.isUp || iface.isLoopback) continue
                for (address in java.util.Collections.list(iface.inetAddresses)) {
                    if (address is java.net.Inet4Address && address.isSiteLocalAddress) {
                        address.hostAddress?.let { array.put(it) }
                    }
                }
            }
        } catch (_: Throwable) {
            // Empty is a valid answer; the UI can request a manual address.
        }
        return array.toString()
    }

    fun stopAll() {
        synchronized(lock) {
            client?.leave()
            client = null
            server?.stop()
            server = null
        }
    }

    private fun sanitizeId(raw: String?): String? {
        val id = raw?.trim().orEmpty()
        if (id.isEmpty() || id.length > LanRoom.MAX_ID_LENGTH) return null
        if (!id.matches(Regex("^[A-Za-z0-9_-]+$"))) return null
        return id
    }
}
