package my.legend.millionaire

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.util.Log
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.nio.charset.StandardCharsets
import java.util.ArrayDeque
import kotlin.concurrent.thread

/**
 * Guest side of the LAN tournament.
 *
 * Finds the host through NSD (service name `ML-<code>` and a `code` TXT
 * record), or through an explicit `IP:PORT` that the host can read out loud
 * when mDNS is blocked by the network. The room is considered joined only
 * after the host answers JOIN_ACCEPTED; every rejection is surfaced to the UI.
 */
class LanClient(
    private val context: Context,
    private val onEvent: (type: String, payload: JSONObject) -> Unit
) {
    companion object {
        private const val TAG = "MillionaireLanClient"
        private const val SERVICE_TYPE = "_millionaire._tcp."
        private const val MAX_LINE = 8 * 1024
        private const val SOCKET_TIMEOUT_MS = 60_000
        private const val CONNECT_TIMEOUT_MS = 6_000
        private const val DISCOVERY_TIMEOUT_MS = 12_000L
        private const val HEARTBEAT_MS = 15_000L
    }

    @Volatile
    private var running = false

    @Volatile
    private var stopping = false

    private var socket: Socket? = null
    private var output: OutputStream? = null
    private var readerThread: Thread? = null
    private var heartbeatThread: Thread? = null
    private var nsdManager: NsdManager? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null
    private var multicastLock: WifiManager.MulticastLock? = null

    @Volatile
    private var foundHost: String? = null

    @Volatile
    private var foundPort = 0

    @Volatile
    private var discoveryFailed = false

    private val pendingServices = ArrayDeque<NsdServiceInfo>()
    private val resolveLock = Any()
    private var resolving = false

    @Volatile
    private var discoveryCode = ""

    fun join(code: String, address: String?, playerId: String, name: String) {
        stopInternal()
        running = true
        stopping = false
        thread(name = "ml-lan-join", isDaemon = true) {
            joinBlocking(code, address, playerId, name)
        }
    }

    fun leave() {
        if (running) {
            try {
                sendRaw(JSONObject().put("t", "LEAVE"))
            } catch (_: Throwable) {
                // Already gone; nothing else to do.
            }
        }
        stopInternal()
    }

    fun isRunning(): Boolean = running

    fun send(message: JSONObject) {
        if (!running) return
        try {
            sendRaw(message)
        } catch (_: Throwable) {
            lost("connection_lost")
        }
    }

    private fun joinBlocking(code: String, address: String?, playerId: String, name: String) {
        try {
            val explicit = if (address.isNullOrBlank()) null else parseEndpoint(address)
            if (!address.isNullOrBlank() && explicit == null) {
                fail("invalid_address")
                return
            }
            if (!running) return
            val endpoint = explicit ?: discover(code) ?: run {
                if (running) fail("room_not_found")
                return
            }
            if (!running) return
            connectAndJoin(endpoint.first, endpoint.second, code, playerId, name)
        } catch (t: Throwable) {
            Log.w(TAG, "LAN join failed", t)
            if (running) {
                fail(if (t is SocketTimeoutException) "connect_timeout" else "connection_failed")
            }
        }
    }

    private fun parseEndpoint(value: String): Pair<String, Int>? {
        val trimmed = value.trim()
        if (trimmed.isEmpty() || trimmed.length > 80) return null
        val separator = trimmed.lastIndexOf(':')
        if (separator <= 0 || separator == trimmed.length - 1) return null
        val host = trimmed.substring(0, separator).trim()
            .removePrefix("[")
            .removeSuffix("]")
        if (host.isEmpty() || host.contains(' ')) return null
        val port = trimmed.substring(separator + 1).trim().toIntOrNull() ?: return null
        if (port !in 1..65535) return null
        return host to port
    }

    private fun discover(code: String): Pair<String, Int>? {
        val manager = context.getSystemService(Context.NSD_SERVICE) as? NsdManager ?: return null
        nsdManager = manager
        discoveryCode = code
        foundHost = null
        foundPort = 0
        discoveryFailed = false
        synchronized(pendingServices) { pendingServices.clear() }
        acquireMulticastLock()

        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) = Unit

            override fun onServiceFound(service: NsdServiceInfo) {
                if (stopping) return
                val name = service.serviceName ?: ""
                if (name.startsWith("ML-$code")) enqueue(service)
            }

            override fun onServiceLost(service: NsdServiceInfo) = Unit

            override fun onDiscoveryStopped(serviceType: String) = Unit

            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                Log.w(TAG, "NSD discovery failed: $errorCode")
                discoveryFailed = true
            }

            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
        }
        discoveryListener = listener
        try {
            manager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (t: Throwable) {
            Log.w(TAG, "Unable to start NSD discovery", t)
            stopDiscovery()
            releaseMulticastLock()
            return null
        }

        val deadline = System.currentTimeMillis() + DISCOVERY_TIMEOUT_MS
        while (running && System.currentTimeMillis() < deadline) {
            if (foundHost != null && foundPort > 0) break
            if (discoveryFailed) break
            try {
                Thread.sleep(100)
            } catch (_: InterruptedException) {
                break
            }
        }
        stopDiscovery()
        releaseMulticastLock()
        val host = foundHost ?: return null
        return host to foundPort
    }

    private fun enqueue(service: NsdServiceInfo) {
        synchronized(pendingServices) { pendingServices.addLast(service) }
        resolveNext()
    }

    private fun resolveNext() {
        val manager = nsdManager ?: return
        val next: NsdServiceInfo
        synchronized(resolveLock) {
            if (resolving) return
            next = synchronized(pendingServices) { pendingServices.pollFirst() } ?: return
            resolving = true
        }
        try {
            manager.resolveService(next, object : NsdManager.ResolveListener {
                override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                    synchronized(resolveLock) { resolving = false }
                    resolveNext()
                }

                override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
                    synchronized(resolveLock) { resolving = false }
                    val host = serviceInfo.host?.hostAddress
                    val port = serviceInfo.port
                    if (host != null && port in 1..65535) {
                        val txt = try {
                            serviceInfo.attributes?.get("code")?.toString(StandardCharsets.UTF_8)
                        } catch (_: Throwable) {
                            null
                        }
                        if (txt == null || txt == discoveryCode) {
                            foundHost = host
                            foundPort = port
                        }
                    }
                    resolveNext()
                }
            })
        } catch (t: Throwable) {
            Log.w(TAG, "NSD resolve failed", t)
            synchronized(resolveLock) { resolving = false }
        }
    }

    private fun connectAndJoin(host: String, port: Int, code: String, playerId: String, name: String) {
        val client = Socket()
        client.connect(InetSocketAddress(host, port), CONNECT_TIMEOUT_MS)
        client.soTimeout = SOCKET_TIMEOUT_MS
        client.tcpNoDelay = true
        socket = client
        output = client.getOutputStream()

        sendRaw(
            JSONObject()
                .put("t", "JOIN")
                .put("code", code)
                .put("playerId", playerId)
                .put("name", name)
        )

        val input = client.getInputStream()
        val first = readLine(input) ?: throw IOException("empty join response")
        val message = JSONObject(first)
        when (message.optString("t")) {
            "JOIN_ACCEPTED" -> {
                onEvent("join_accepted", message)
                startReader(input)
                startHeartbeat()
            }
            "JOIN_REJECTED" -> fail(message.optString("reason", "join_rejected"))
            else -> fail("bad_protocol")
        }
    }

    private fun startReader(input: InputStream) {
        readerThread = thread(name = "ml-lan-reader", isDaemon = true) {
            var closedByHost = false
            try {
                while (running) {
                    val line = readLine(input) ?: break
                    val message = try {
                        JSONObject(line)
                    } catch (_: Throwable) {
                        continue
                    }
                    when (message.optString("t")) {
                        "ROOM_STATE" -> onEvent("room_state", message)
                        "ROOM_CLOSED" -> {
                            closedByHost = true
                            running = false
                            onEvent("room_closed", message)
                            break
                        }
                        "ERROR" -> onEvent("error", message)
                        "PONG" -> Unit
                        else -> {
                            // Host-authoritative match events (MATCH_START,
                            // QUESTION, ROUND_RESULT, MATCH_END, MATCH_SETUP,
                            // READY_STATE …) are delivered to the JS engine,
                            // which validates every field again.
                            if (message.optString("t").isNotEmpty()) {
                                onEvent("game_message", message)
                            }
                        }
                    }
                }
            } catch (_: Throwable) {
                // Socket timeout/EOF is handled as a disconnect below.
            }
            if (running && !closedByHost) {
                stopInternal()
                onEvent("disconnected", JSONObject().put("reason", "connection_lost"))
            }
        }
    }

    private fun startHeartbeat() {
        heartbeatThread = thread(name = "ml-lan-heartbeat", isDaemon = true) {
            while (running) {
                try {
                    Thread.sleep(HEARTBEAT_MS)
                } catch (_: InterruptedException) {
                    break
                }
                if (!running) break
                try {
                    sendRaw(JSONObject().put("t", "PING"))
                } catch (_: Throwable) {
                    lost("connection_lost")
                    break
                }
            }
        }
    }

    private fun sendRaw(message: JSONObject) {
        val stream = output ?: throw IOException("LAN socket not connected")
        synchronized(stream) {
            stream.write((message.toString() + "\n").toByteArray(StandardCharsets.UTF_8))
            stream.flush()
        }
    }

    private fun lost(reason: String) {
        if (!running) return
        stopInternal()
        onEvent("disconnected", JSONObject().put("reason", reason))
    }

    private fun fail(reason: String) {
        stopInternal()
        onEvent("join_rejected", JSONObject().put("reason", reason))
    }

    private fun readLine(input: InputStream): String? {
        val buffer = ByteArrayOutputStream()
        var byte = input.read()
        if (byte == -1) return null
        while (byte != -1 && byte != '\n'.code) {
            if (buffer.size() >= MAX_LINE) throw IOException("LAN line too long")
            if (byte != '\r'.code) buffer.write(byte)
            byte = input.read()
        }
        return String(buffer.toByteArray(), StandardCharsets.UTF_8)
    }

    private fun stopDiscovery() {
        val manager = nsdManager
        val listener = discoveryListener
        if (manager != null && listener != null) {
            try {
                manager.stopServiceDiscovery(listener)
            } catch (_: Throwable) {
                // Discovery may already be stopped.
            }
        }
        discoveryListener = null
        nsdManager = null
        synchronized(pendingServices) { pendingServices.clear() }
    }

    private fun acquireMulticastLock() {
        try {
            val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            val lock = wifi?.createMulticastLock("ml-lan-guest") ?: return
            lock.setReferenceCounted(false)
            lock.acquire()
            multicastLock = lock
        } catch (t: Throwable) {
            Log.w(TAG, "Multicast lock unavailable", t)
        }
    }

    private fun releaseMulticastLock() {
        try {
            multicastLock?.release()
        } catch (_: Throwable) {
        }
        multicastLock = null
    }

    private fun stopInternal() {
        stopping = true
        running = false
        stopDiscovery()
        releaseMulticastLock()
        try {
            socket?.close()
        } catch (_: Throwable) {
        }
        socket = null
        output = null
        readerThread?.interrupt()
        heartbeatThread?.interrupt()
        readerThread = null
        heartbeatThread = null
        stopping = false
    }
}
