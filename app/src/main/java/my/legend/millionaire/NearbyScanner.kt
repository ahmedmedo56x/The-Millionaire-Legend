package my.legend.millionaire

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import java.util.ArrayDeque

/**
 * اكتشاف "عن قرب" على نفس شبكة Wi-Fi/Hotspot عبر NSD (mDNS):
 *  - يبثّ حضور اللاعب (الاسم + كود الصداقة) تحت النوع `_mlplayer._tcp.`
 *  - يكتشف لاعبين آخرين من النوع نفسه
 *  - يكتشف غرف البطولة المفتوحة (`_millionaire._tcp.`) دون الحاجة لإدخال الكود
 *
 * لا يفتح أي منفذ ولا يتبادل بيانات حساسة: ما يُبثّ هو الاسم المعروض وكود الصداقة فقط.
 * يُشغَّل فقط عندما تفتح شاشة "الأصدقاء ← قريبون" ويتوقف بمجرد مغادرتها.
 */
class NearbyScanner(
    private val context: Context,
    private val onUpdate: (JSONObject) -> Unit
) {
    companion object {
        private const val TAG = "MillionaireNearby"
        private const val PLAYER_TYPE = "_mlplayer._tcp."
        private const val ROOM_TYPE = "_millionaire._tcp."
        private const val PRESENCE_PORT = 47831
    }

    private val lock = Any()
    private var nsd: NsdManager? = null
    private var regListener: NsdManager.RegistrationListener? = null
    private var playerDisc: NsdManager.DiscoveryListener? = null
    private var roomDisc: NsdManager.DiscoveryListener? = null
    private var multicastLock: WifiManager.MulticastLock? = null
    private var ownServiceName = ""
    private var running = false

    private val players = LinkedHashMap<String, JSONObject>()
    private val rooms = LinkedHashMap<String, JSONObject>()
    private val queue = ArrayDeque<NsdServiceInfo>()
    private val pendingKinds = ArrayDeque<Boolean>()
    private var resolving = false

    fun start(name: String, friendCode: String) {
        synchronized(lock) {
            if (running) stopLocked()
            val manager = context.getSystemService(Context.NSD_SERVICE) as? NsdManager ?: return
            nsd = manager
            running = true
            try {
                val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                multicastLock = wifi?.createMulticastLock("ml-nearby")?.apply {
                    setReferenceCounted(false)
                    acquire()
                }
            } catch (t: Throwable) {
                Log.w(TAG, "multicast lock failed", t)
            }
            register(manager, name, friendCode)
            discover(manager, PLAYER_TYPE, true)
            discover(manager, ROOM_TYPE, false)
        }
    }

    fun stop() {
        synchronized(lock) { stopLocked() }
    }

    fun snapshot(): JSONObject {
        synchronized(lock) {
            val p = JSONArray()
            players.values.forEach { p.put(it) }
            val r = JSONArray()
            rooms.values.forEach { r.put(it) }
            return JSONObject().put("players", p).put("rooms", r)
        }
    }

    // ------------------------------------------------------------ internals

    private fun stopLocked() {
        running = false
        val manager = nsd
        if (manager != null) {
            regListener?.let { try { manager.unregisterService(it) } catch (_: Throwable) {} }
            playerDisc?.let { try { manager.stopServiceDiscovery(it) } catch (_: Throwable) {} }
            roomDisc?.let { try { manager.stopServiceDiscovery(it) } catch (_: Throwable) {} }
        }
        regListener = null
        playerDisc = null
        roomDisc = null
        try { multicastLock?.release() } catch (_: Throwable) {}
        multicastLock = null
        players.clear()
        rooms.clear()
        queue.clear()
        pendingKinds.clear()
        resolving = false
    }

    private fun register(manager: NsdManager, name: String, friendCode: String) {
        val suffix = ByteArray(3).also { SecureRandom().nextBytes(it) }
            .joinToString("") { "%02x".format(it) }
        ownServiceName = "MP-$suffix"
        val info = NsdServiceInfo().apply {
            serviceName = ownServiceName
            serviceType = PLAYER_TYPE
            port = PRESENCE_PORT
            try {
                setAttribute("n", name.take(24))
                setAttribute("c", friendCode.take(12))
            } catch (_: Throwable) {
            }
        }
        val listener = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(info: NsdServiceInfo) {
                // قد يعدّل النظام الاسم عند التعارض؛ نحتفظ بالاسم النهائي لاستبعاد أنفسنا.
                ownServiceName = info.serviceName ?: ownServiceName
            }
            override fun onRegistrationFailed(info: NsdServiceInfo, errorCode: Int) {
                Log.w(TAG, "presence registration failed: $errorCode")
            }
            override fun onServiceUnregistered(info: NsdServiceInfo) = Unit
            override fun onUnregistrationFailed(info: NsdServiceInfo, errorCode: Int) = Unit
        }
        regListener = listener
        try {
            manager.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (t: Throwable) {
            Log.w(TAG, "register failed", t)
        }
    }

    private fun discover(manager: NsdManager, type: String, isPlayer: Boolean) {
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) = Unit
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                Log.w(TAG, "discovery failed: $type $errorCode")
            }
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            override fun onDiscoveryStopped(serviceType: String) = Unit
            override fun onServiceFound(service: NsdServiceInfo) {
                val n = service.serviceName ?: return
                if (isPlayer && n == ownServiceName) return
                if (!isPlayer && !n.startsWith("ML-")) return
                enqueue(service, isPlayer)
            }
            override fun onServiceLost(service: NsdServiceInfo) {
                val n = service.serviceName ?: return
                synchronized(lock) {
                    val removed = if (isPlayer) players.remove(n) != null else rooms.remove(n) != null
                    if (removed) emitLocked()
                }
            }
        }
        if (isPlayer) playerDisc = listener else roomDisc = listener
        try {
            manager.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (t: Throwable) {
            Log.w(TAG, "discover failed", t)
        }
    }

    private fun enqueue(service: NsdServiceInfo, isPlayer: Boolean) {
        synchronized(lock) {
            if (!running) return
            queue.addLast(service)
            pendingKinds.addLast(isPlayer)
        }
        resolveNext()
    }

    private fun resolveNext() {
        val manager: NsdManager
        val next: NsdServiceInfo
        val isPlayer: Boolean
        synchronized(lock) {
            if (!running || resolving) return
            manager = nsd ?: return
            next = queue.pollFirst() ?: return
            isPlayer = pendingKinds.pollFirst() ?: false
            resolving = true
        }
        try {
            manager.resolveService(next, object : NsdManager.ResolveListener {
                override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                    synchronized(lock) { resolving = false }
                    resolveNext()
                }

                override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
                    synchronized(lock) {
                        resolving = false
                        if (running) handleResolved(serviceInfo, isPlayer)
                    }
                    resolveNext()
                }
            })
        } catch (t: Throwable) {
            Log.w(TAG, "resolve failed", t)
            synchronized(lock) { resolving = false }
        }
    }

    private fun attr(info: NsdServiceInfo, key: String): String? = try {
        info.attributes?.get(key)?.toString(StandardCharsets.UTF_8)
    } catch (_: Throwable) {
        null
    }

    private fun handleResolved(info: NsdServiceInfo, isPlayer: Boolean) {
        val serviceName = info.serviceName ?: return
        if (isPlayer) {
            if (serviceName == ownServiceName) return
            val name = attr(info, "n")?.trim().orEmpty()
            val code = attr(info, "c")?.trim().orEmpty()
            if (name.isEmpty() || !code.matches(Regex("^[0-9]{7,12}$"))) return
            players[serviceName] = JSONObject().put("name", name).put("code", code)
        } else {
            val host = info.host?.hostAddress ?: return
            val port = info.port
            val code = attr(info, "code") ?: serviceName.removePrefix("ML-")
            if (!code.matches(Regex("^[0-9]{6}$")) || port !in 1..65535) return
            val hostName = attr(info, "host")?.trim().orEmpty()
            rooms[serviceName] = JSONObject()
                .put("code", code).put("host", host).put("port", port).put("name", hostName)
        }
        emitLocked()
    }

    private fun emitLocked() {
        val p = JSONArray()
        players.values.forEach { p.put(it) }
        val r = JSONArray()
        rooms.values.forEach { r.put(it) }
        try {
            onUpdate(JSONObject().put("players", p).put("rooms", r))
        } catch (_: Throwable) {
        }
    }
}
