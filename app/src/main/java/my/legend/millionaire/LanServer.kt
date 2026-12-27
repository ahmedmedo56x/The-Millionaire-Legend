package my.legend.millionaire

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

/**
 * Host side of the LAN tournament.
 *
 * A plain TCP server (line-delimited JSON) plus an NSD/mDNS advertisement so a
 * guest can find the room from its 6-digit code. The host owns the room and
 * the player list; a guest is displayed only after [LanRoom.join] succeeded
 * and JOIN_ACCEPTED was written to its socket.
 */
class LanServer(
    private val context: Context,
    private val code: String,
    private val hostPlayerId: String,
    private val hostName: String,
    private val connectionMode: String = "wifi",
    private val onEvent: (type: String, payload: JSONObject) -> Unit
) {
    companion object {
        private const val TAG = "MillionaireLanServer"
        private const val SERVICE_TYPE = "_millionaire._tcp."
        private const val MAX_LINE = 16 * 1024
        private const val MAX_MESSAGES = 60
        private const val RATE_WINDOW_MS = 10_000L
        private const val SOCKET_TIMEOUT_MS = 60_000
        private const val MAX_CLIENTS = 32

        /** Only these gameplay messages may travel from a guest to the host. */
        private val GUEST_GAME_MESSAGES = setOf("READY", "ANSWER")
    }

    private val room = LanRoom(code)
    private var serverSocket: ServerSocket? = null
    private var nsdManager: NsdManager? = null
    private var registrationListener: NsdManager.RegistrationListener? = null
    private var multicastLock: WifiManager.MulticastLock? = null
    private val clients = ConcurrentHashMap<String, ClientConnection>()

    @Volatile
    private var running = false

    private class ClientConnection(
        val socket: Socket,
        val output: OutputStream,
        val key: String
    ) {
        @Volatile
        var playerId: String? = null
        var windowStart: Long = 0L
        var windowCount: Int = 0
    }

    /** Starts the server and returns the connection info, or null on failure. */
    fun start(): JSONObject? {
        if (running) return null
        return try {
            val socket = ServerSocket(0)
            socket.reuseAddress = true
            serverSocket = socket
            running = true

            val host = room.join(hostPlayerId, hostName)
            if (host !is LanJoinResult.Accepted) {
                stopInternal()
                return null
            }

            thread(name = "ml-lan-accept", isDaemon = true) { acceptLoop(socket) }
            registerNsd(socket.localPort)
            acquireMulticastLock()

            proposeState()
            JSONObject().apply {
                put("ok", true)
                put("code", code)
                put("port", socket.localPort)
                put("connectionMode", connectionMode)
                put("addresses", JSONArray(localAddresses(connectionMode)))
                put("players", playersJson(includeIds = true))
                put("you", playerJson(host.player, includeId = true))
                put("capacity", LanRoom.MAX_PLAYERS)
            }
        } catch (t: Throwable) {
            Log.w(TAG, "Unable to start LAN server", t)
            stopInternal()
            null
        }
    }

    fun stop() {
        if (running) {
            broadcast(
                JSONObject()
                    .put("t", "ROOM_CLOSED")
                    .put("reason", "host_closed")
            )
        }
        stopInternal()
    }

    fun isRunning(): Boolean = running

    private fun acceptLoop(socket: ServerSocket) {
        while (running) {
            val client = try {
                socket.accept()
            } catch (t: Throwable) {
                break
            }
            if (clients.size >= MAX_CLIENTS || room.count() >= LanRoom.MAX_PLAYERS) {
                try { client.close() } catch (_: Throwable) {}
                continue
            }
            try {
                client.tcpNoDelay = true
                client.soTimeout = SOCKET_TIMEOUT_MS
                val connection = ClientConnection(
                    socket = client,
                    output = client.getOutputStream(),
                    key = client.remoteSocketAddress.toString() + "-" + System.nanoTime()
                )
                clients[connection.key] = connection
                thread(name = "ml-lan-client", isDaemon = true) {
                    handleClient(connection)
                }
            } catch (t: Throwable) {
                try { client.close() } catch (_: Throwable) {}
            }
        }
    }

    private fun handleClient(connection: ClientConnection) {
        var joined = false
        try {
            val input = connection.socket.getInputStream()
            while (running) {
                val line = readLine(input) ?: break
                if (!allowMessage(connection)) {
                    send(connection, JSONObject().put("t", "ERROR").put("reason", "rate_limited"))
                    break
                }
                val message = try {
                    JSONObject(line)
                } catch (_: Throwable) {
                    continue
                }
                when (message.optString("t")) {
                    "JOIN" -> {
                        if (joined) continue
                        val joinCode = message.optString("code")
                        if (!LanRoom.isValidCode(joinCode) || joinCode != code) {
                            send(connection, JSONObject().put("t", "JOIN_REJECTED").put("reason", "invalid_code"))
                            break
                        }
                        val result = room.join(
                            message.optString("playerId"),
                            message.optString("name")
                        )
                        when (result) {
                            is LanJoinResult.Rejected -> {
                                send(
                                    connection,
                                    JSONObject().put("t", "JOIN_REJECTED").put("reason", result.reason)
                                )
                                break
                            }
                            is LanJoinResult.Accepted -> {
                                joined = true
                                connection.playerId = result.player.id
                                send(
                                    connection,
                                    JSONObject()
                                        .put("t", "JOIN_ACCEPTED")
                                        .put("code", code)
                                        .put("capacity", LanRoom.MAX_PLAYERS)
                                        .put("connectionMode", connectionMode)
                                        .put("players", playersJson(includeIds = false))
                                        .put("you", playerJson(result.player, includeId = true))
                                )
                                proposeState()
                            }
                        }
                    }
                    "PING" -> send(connection, JSONObject().put("t", "PONG"))
                    "LEAVE" -> break
                    else -> {
                        val type = message.optString("t")
                        val playerId = connection.playerId
                        if (joined && playerId != null && type in GUEST_GAME_MESSAGES) {
                            // The server, not the guest, assigns the identity. A
                            // client can never spoof another player's answers.
                            val forwarded = JSONObject(message.toString())
                                .put("senderId", playerId)
                            onEvent("game_message", forwarded)
                        }
                    }
                }
            }
        } catch (_: Throwable) {
            // Socket died: fall through to the cleanup below.
        } finally {
            clients.remove(connection.key)
            try { connection.socket.close() } catch (_: Throwable) {}
            val playerId = connection.playerId
            if (joined && playerId != null && room.leave(playerId)) {
                proposeState()
            }
        }
    }

    private fun allowMessage(connection: ClientConnection): Boolean {
        val now = System.currentTimeMillis()
        if (now - connection.windowStart > RATE_WINDOW_MS) {
            connection.windowStart = now
            connection.windowCount = 0
        }
        connection.windowCount += 1
        return connection.windowCount <= MAX_MESSAGES
    }

    private fun proposeState() {
        val publicMessage = JSONObject()
            .put("t", "ROOM_STATE")
            .put("code", code)
            .put("capacity", LanRoom.MAX_PLAYERS)
            .put("count", room.count())
            .put("connectionMode", connectionMode)
            .put("players", playersJson(includeIds = false))
        broadcast(publicMessage)

        // The host UI lives in the same process and needs stable player ids to
        // validate READY/ANSWER messages. Those ids are never broadcast to the
        // other guests.
        val hostMessage = JSONObject(publicMessage.toString())
            .put("players", playersJson(includeIds = true))
        onEvent("room_state", hostMessage)
    }

    /** Host-authoritative gameplay broadcasts originate in the WebView. */
    fun broadcastFromHost(message: JSONObject): Boolean {
        if (!running || message.length() == 0) return false
        val type = message.optString("t")
        if (type.isEmpty()) return false
        if (message.toString().length > MAX_LINE) return false
        broadcast(message)
        return true
    }

    private fun broadcast(message: JSONObject) {
        for (connection in clients.values) {
            if (connection.playerId != null) send(connection, message)
        }
    }

    private fun send(connection: ClientConnection, message: JSONObject) {
        try {
            synchronized(connection.output) {
                connection.output.write((message.toString() + "\n").toByteArray(StandardCharsets.UTF_8))
                connection.output.flush()
            }
        } catch (_: Throwable) {
            try { connection.socket.close() } catch (_: Throwable) {}
        }
    }

    private fun playersJson(includeIds: Boolean): JSONArray {
        val array = JSONArray()
        for (player in room.snapshot()) {
            array.put(playerJson(player, includeId = includeIds))
        }
        return array
    }

    private fun playerJson(player: LanPlayer, includeId: Boolean): JSONObject {
        val objectValue = JSONObject()
            .put("name", player.name)
            .put("host", player.id == hostPlayerId)
        if (includeId) objectValue.put("id", player.id)
        return objectValue
    }

    private fun readLine(input: InputStream): String? {
        val buffer = ByteArrayOutputStream()
        var byte = input.read()
        if (byte == -1) return null
        while (byte != -1 && byte != '\n'.code) {
            if (buffer.size() >= MAX_LINE) {
                throw IOException("LAN line too long")
            }
            if (byte != '\r'.code) buffer.write(byte)
            byte = input.read()
        }
        return String(buffer.toByteArray(), StandardCharsets.UTF_8)
    }

    private fun registerNsd(port: Int) {
        val manager = context.getSystemService(Context.NSD_SERVICE) as? NsdManager ?: return
        nsdManager = manager
        val info = NsdServiceInfo().apply {
            serviceName = "ML-$code"
            serviceType = SERVICE_TYPE
            this.port = port
            try {
                setAttribute("code", code)
                setAttribute("host", hostName.take(24))
            } catch (_: Throwable) {
                // TXT records are a fallback; the service name also carries the code.
            }
        }
        val listener = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(info: NsdServiceInfo) {
                Log.i(TAG, "LAN service registered")
            }

            override fun onRegistrationFailed(info: NsdServiceInfo, errorCode: Int) {
                Log.w(TAG, "LAN NSD registration failed: $errorCode")
                onEvent(
                    "host_warning",
                    JSONObject().put("reason", "nsd_register_failed").put("code", code)
                )
            }

            override fun onServiceUnregistered(info: NsdServiceInfo) = Unit

            override fun onUnregistrationFailed(info: NsdServiceInfo, errorCode: Int) = Unit
        }
        registrationListener = listener
        try {
            manager.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (t: Throwable) {
            Log.w(TAG, "Unable to register LAN service", t)
            onEvent(
                "host_warning",
                JSONObject().put("reason", "nsd_register_failed").put("code", code)
            )
        }
    }

    private fun acquireMulticastLock() {
        try {
            val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            val lock = wifi?.createMulticastLock("ml-lan-host") ?: return
            lock.setReferenceCounted(false)
            lock.acquire()
            multicastLock = lock
        } catch (t: Throwable) {
            Log.w(TAG, "Multicast lock unavailable", t)
        }
    }

    private fun stopInternal() {
        running = false
        try { serverSocket?.close() } catch (_: Throwable) {}
        serverSocket = null
        for (connection in clients.values) {
            try { connection.socket.close() } catch (_: Throwable) {}
        }
        clients.clear()
        val manager = nsdManager
        val listener = registrationListener
        if (manager != null && listener != null) {
            try { manager.unregisterService(listener) } catch (_: Throwable) {}
        }
        nsdManager = null
        registrationListener = null
        try {
            multicastLock?.release()
        } catch (_: Throwable) {}
        multicastLock = null
        room.close()
    }

    /** Local IPv4 addresses, preferring the interface for the chosen mode. */
    private fun localAddresses(mode: String): List<String> {
        val result = mutableListOf<String>()
        val hotspot = mode == "hotspot"
        try {
            val interfaces = Collections.list(NetworkInterface.getNetworkInterfaces())
                .sortedBy { iface ->
                    val name = iface.name.lowercase()
                    val hotspotLike = name.startsWith("ap") ||
                        name.startsWith("swlan") ||
                        name.startsWith("rndis") ||
                        name.startsWith("softap")
                    val wifiLike = name.startsWith("wlan")
                    when {
                        hotspot && hotspotLike -> 0
                        !hotspot && wifiLike && !hotspotLike -> 0
                        hotspot && wifiLike -> 1
                        !hotspot && hotspotLike -> 1
                        name.startsWith("eth") -> 2
                        else -> 3
                    }
                }
            for (iface in interfaces) {
                if (!iface.isUp || iface.isLoopback) continue
                for (address in Collections.list(iface.inetAddresses)) {
                    if (address is Inet4Address && address.isSiteLocalAddress) {
                        val host = address.hostAddress ?: continue
                        if (!result.contains(host)) result.add(host)
                    }
                }
            }
        } catch (_: Throwable) {
            // Returning an empty list lets the UI ask for a manual address.
        }
        return result
    }
}
