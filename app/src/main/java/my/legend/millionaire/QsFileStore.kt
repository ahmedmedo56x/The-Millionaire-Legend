package my.legend.millionaire

import android.content.Context
import android.os.Build
import java.io.File
import java.io.FileOutputStream

/**
 * Writes an exported .qs question collection into the public Downloads folder
 * (Android 10+ via MediaStore) or the app-specific external files directory
 * (older targets). The game keeps zero runtime permissions, so the public
 * Downloads path is only used on API 29+ through the MediaStore resolver.
 */
object QsFileStore {

    private const val MIME_TYPE = "text/plain"

    fun write(
        context: Context,
        fileName: String?,
        content: String?,
        onDone: (ok: Boolean, message: String) -> Unit
    ) {
        val safeName = (fileName ?: "questions.qs")
            .replace(Regex("[\\\\/:*?\"<>|]+"), "-")
            .trim()
            .take(80)
        val finalName = if (safeName.endsWith(".qs", ignoreCase = true)) safeName else safeName + ".qs"

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val values = android.content.ContentValues().apply {
                put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, finalName)
                put(android.provider.MediaStore.MediaColumns.MIME_TYPE, MIME_TYPE)
                put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, "Download/")
            }
            val uri = resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            if (uri == null) {
                onDone(false, "تعذّر تحديد مجلد التنزيلات.")
                return
            }
            resolver.openOutputStream(uri)?.use { stream ->
                stream.write(content?.toByteArray(Charsets.UTF_8) ?: ByteArray(0))
            } ?: run {
                onDone(false, "تعذّر كتابة الملف.")
                return
            }
            onDone(true, "تم حفظ الملف.")
            return
        }

        val dir = context.getExternalFilesDir("Download")
        val target = File(dir, finalName)
        try {
            dir?.mkdirs()
            FileOutputStream(target).use { stream ->
                stream.write(content?.toByteArray(Charsets.UTF_8) ?: ByteArray(0))
            }
            onDone(true, "تم حفظ الملف.")
        } catch (t: Throwable) {
            onDone(false, "تعذّر حفظ الملف.")
        }
    }
}
