// DreyMail. Copyright (C) 2026 samschultzponsys.
// Licensed under the GNU Affero General Public License v3.0 only; see LICENSE and NOTICE.
// Modified by samschultzponsys, 2026-11-19: the conversation-notifications setting in the bridge; which icon on each side (11.5).
// Modified by samschultzponsys, 2026-11-19: Back asks the web app, so it stays within the mailbox you are in.
// Modified by samschultzponsys, 2026-12-02: picking several files to attach hands all of them to the page (not none).
// Modified by samschultzponsys, 2026-12-03: attachments download into Downloads through the bridge, with progress, and open with a tap.
// Modified by samschultzponsys, 2026-12-14: a notification tapped while the app is open goes to its message without reloading the app.

package io.github.samschultzponsys.dreymail

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.MimeTypeMap
import android.widget.EditText
import android.widget.FrameLayout
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject

/** DreyMail in a WebView, plus what a browser can't do: per-account notification channels and sounds. */
class MainActivity : Activity() {
    companion object {
        const val EXTRA_PATH = "path"
        private const val FILE_REQUEST = 41
    }

    private lateinit var web: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    /** Origin of the page now showing; the bridge only answers the DreyMail server's own pages. */
    @Volatile private var currentOrigin: String? = null

    private fun serverOrigin(): String? = Prefs.serverUrl(this)?.let { runCatching { Uri.parse(it).let { u -> "${u.scheme}://${u.authority}" } }.getOrNull() }
    private fun originOf(url: String?): String? = url?.let { runCatching { Uri.parse(it).let { u -> "${u.scheme}://${u.authority}" } }.getOrNull() }
    private fun onServer() = currentOrigin != null && currentOrigin == serverOrigin()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        val root = FrameLayout(this).apply { addView(web, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT) }
        // Edge to edge (Android 15+): keep the page clear of the status and navigation bars.
        root.setOnApplyWindowInsetsListener { v, insets ->
            @Suppress("DEPRECATION")
            v.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            insets
        }
        setContentView(root)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            userAgentString = "$userAgentString DreyMailAndroid/${BuildConfig.VERSION_NAME}"
        }
        CookieManager.getInstance().setAcceptCookie(true)
        web.addJavascriptInterface(Bridge(), "DreyMailAndroid")

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                return when {
                    url.startsWith("mailto:") -> { openMailto(url); true }
                    // The app and its sign-in (an OIDC provider and back) load here.
                    url.startsWith("http://") || url.startsWith("https://") -> false
                    else -> { openExternal(url); true }
                }
            }

            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                currentOrigin = originOf(url)
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                currentOrigin = originOf(url)
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            // Links in mail open as new windows: the server's own (a mailto: compose) load here,
            // everything else goes to the browser.
            override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
                val probe = WebView(this@MainActivity)
                probe.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
                        val url = request.url.toString()
                        if (originOf(url) == serverOrigin()) web.loadUrl(url) else openExternal(url)
                        v.destroy()
                        return true
                    }
                }
                (resultMsg.obj as WebView.WebViewTransport).webView = probe
                resultMsg.sendToTarget()
                return true
            }

            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return runCatching { startActivityForResult(params.createIntent(), FILE_REQUEST) }.isSuccess.also { if (!it) fileCallback = null }
            }
        }

        // Attachments: downloaded with the login cookie into Downloads.
        web.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            runCatching {
                val name = URLUtil.guessFileName(url, contentDisposition, mimeType)
                val req = DownloadManager.Request(Uri.parse(url))
                    .addRequestHeader("cookie", CookieManager.getInstance().getCookie(url))
                    .addRequestHeader("user-agent", userAgent)
                    .setMimeType(mimeType)
                    .setTitle(name)
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
                getSystemService(DownloadManager::class.java).enqueue(req)
            }
        }

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }

        if (Prefs.serverUrl(this) == null) askForServer() else open(intent)
        // Updates are checked in onResume (at start, and when coming back after a while).
    }

    override fun onResume() {
        super.onResume()
        Updater.resumePendingInstall(this)
        Updater.checkIfDue(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        open(intent)
    }

    /** Opens the server, a notification's message, or a new message for a mailto: link. */
    private fun open(intent: Intent?) {
        val base = Prefs.serverUrl(this) ?: return askForServer()
        val data = intent?.data
        when {
            data?.scheme == "mailto" -> openMailto(data.toString())
            data?.scheme == "dreymail" -> go(base.trimEnd('/'), linkPath(data?.getQueryParameter("path")))
            intent?.getStringExtra(EXTRA_PATH) != null -> go(base.trimEnd('/'), intent.getStringExtra(EXTRA_PATH)!!.let { if (it.startsWith("/")) it else "/$it" })
            web.url == null -> web.loadUrl(base)
        }
    }

    /**
     * Shows `path` (26.12.11). With the app already open on the server, the page goes there itself,
     * as a tap on a browser notification does: reloading the whole app threw away everything it had
     * loaded and made a notification's message wait for the app to start again. Older servers, a
     * signed-out page or no page yet: loaded as before.
     */
    private fun go(base: String, path: String) {
        if (!onServer() || web.url == null) return web.loadUrl(base + path)
        web.evaluateJavascript("window.dreymailOpen ? String(window.dreymailOpen(${JSONObject.quote(path)})) : 'old'") { r ->
            if (r?.trim('"') != "true") web.loadUrl(base + path)
        }
    }

    /** Only a path on the configured server: a dreymail:// link can never point the app elsewhere. */
    private fun linkPath(path: String?): String = if (path != null && path.startsWith("/") && !path.startsWith("//")) path else "/"

    private fun openMailto(mailto: String) {
        val base = Prefs.serverUrl(this) ?: return
        web.loadUrl("$base/?mailto=${Uri.encode(mailto)}")
    }

    private fun openExternal(url: String) {
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    }

    private fun askForServer() {
        val input = EditText(this).apply {
            hint = "https://mail.example.com"
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            setText(Prefs.serverUrl(this@MainActivity) ?: "")
        }
        val box = FrameLayout(this).apply { setPadding(48, 16, 48, 0); addView(input) }
        AlertDialog.Builder(this)
            .setTitle("Your DreyMail server")
            .setMessage("Enter the address of your DreyMail server.")
            .setView(box)
            .setCancelable(Prefs.serverUrl(this) != null)
            .setPositiveButton("Connect") { _, _ ->
                val raw = input.text.toString().trim().trimEnd('/')
                val url = if (raw.startsWith("http://") || raw.startsWith("https://")) raw else "https://$raw"
                val u = Uri.parse(url)
                if (u.host.isNullOrEmpty()) return@setPositiveButton askForServer()
                Prefs.setServerUrl(this, "${u.scheme}://${u.authority}")
                web.loadUrl(Prefs.serverUrl(this)!!)
            }
            .show()
    }

    @Deprecated("Back navigation inside the WebView")
    override fun onBackPressed() {
        // DreyMail 11.6: on the server's pages the web app decides (a step back within the mailbox
        // you are in, never into another one); at an inbox the app goes to the background. Older
        // servers and other pages: the WebView's own history.
        if (onServer()) {
            web.evaluateJavascript("window.dreymailBack ? (window.dreymailBack() ? 'done' : 'leave') : 'old'") { r ->
                when (r?.trim('"')) {
                    "done" -> {}
                    "leave" -> moveTaskToBack(true)
                    else -> plainBack()
                }
            }
        } else plainBack()
    }

    private fun plainBack() {
        if (web.canGoBack()) web.goBack() else @Suppress("DEPRECATION") super.onBackPressed()
    }

    /**
     * The files picked for an attachment. Several picked at once come as ClipData, which
     * FileChooserParams.parseResult ignores (it reads only the single-file data URI), so the page
     * got nothing when more than one was picked.
     */
    private fun pickedFiles(resultCode: Int, data: Intent?): Array<Uri>? {
        if (resultCode != Activity.RESULT_OK || data == null) return null
        val clip = data.clipData
        if (clip != null && clip.itemCount > 0) {
            val uris = (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
            if (uris.isNotEmpty()) return uris.toTypedArray()
        }
        return data.data?.let { arrayOf(it) } ?: WebChromeClient.FileChooserParams.parseResult(resultCode, data)
    }

    @Deprecated("File chooser result")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == FILE_REQUEST) {
            fileCallback?.onReceiveValue(pickedFiles(resultCode, data))
            fileCallback = null
            return
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    /** window.DreyMailAndroid: what the web app may ask of the phone. Only the server's pages may use it. */
    inner class Bridge {
        @JavascriptInterface
        fun info(): String = JSONObject()
            .put("version", BuildConfig.VERSION_NAME)
            .put("installKind", "android")
            // The phone's font size setting: the web app sizes its interface to match.
            .put("fontScale", resources.configuration.fontScale.toDouble())
            .toString()

        @JavascriptInterface
        fun setAccounts(json: String) {
            if (onServer()) runCatching { Notifier.syncChannels(this@MainActivity, json) }
        }

        @JavascriptInterface
        fun registerPush(firebaseJson: String) {
            if (!onServer()) return
            Prefs.setFirebase(this@MainActivity, firebaseJson)
            if (!DreyMailApp.initFirebase(applicationContext)) return
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                val keys = WebPushCrypto.keys(this@MainActivity)
                val detail = JSONObject().put("token", token).put("p256dh", keys.p256dh).put("auth", keys.auth)
                runOnUiThread {
                    web.evaluateJavascript("window.dispatchEvent(new CustomEvent('dreymail-android-token', { detail: $detail }))", null)
                }
            }
        }

        @JavascriptInterface
        fun openChannelSettings(accountId: String) {
            if (!onServer()) return
            val intent = Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                .putExtra(Settings.EXTRA_CHANNEL_ID, Notifier.channelId(accountId))
            runOnUiThread { runCatching { startActivity(intent) } }
        }

        /** Whether notifications show as conversations with the mailbox's icon (DreyMail 11.4). */
        @JavascriptInterface
        fun conversations(): Boolean = Prefs.conversations(this@MainActivity)

        @JavascriptInterface
        fun setConversations(on: Boolean) {
            if (!onServer()) return
            Prefs.setConversations(this@MainActivity, on)
            if (!on) runCatching { Notifier.dropConversations(this@MainActivity) }
        }

        /** JSON { left, right }: which icon notifications show on each side (DreyMail 11.5). */
        @JavascriptInterface
        fun notificationIcons(): String = JSONObject()
            .put("left", Prefs.leftIcon(this@MainActivity))
            .put("right", Prefs.rightIcon(this@MainActivity))
            .toString()

        @JavascriptInterface
        fun setNotificationIcons(left: String, right: String) {
            if (!onServer()) return
            if (left in setOf("app", "mailbox", "group", "color")) Prefs.setLeftIcon(this@MainActivity, left)
            if (right in setOf("mailbox", "group", "color", "none")) Prefs.setRightIcon(this@MainActivity, right)
            if (left == "app") runCatching { Notifier.dropConversations(this@MainActivity) }
        }

        @JavascriptInterface
        fun checkForUpdates() {
            if (onServer()) Updater.check(this@MainActivity, manual = true)
        }

        @JavascriptInterface
        fun changeServer() {
            if (onServer()) runOnUiThread { askForServer() }
        }

        /**
         * An attachment downloaded into Downloads with the login cookie (26.12.9). The page used to
         * hand over the file as a blob: link, which Android's download manager can't fetch, so
         * nothing was saved. Only addresses on the server. Returns the download's id, or -1.
         */
        @JavascriptInterface
        fun download(url: String, filename: String, mimeType: String): Long {
            if (!onServer() || originOf(url) != serverOrigin()) return -1
            return runCatching {
                val name = URLUtil.guessFileName(url, "attachment; filename=\"${filename.replace("\"", "")}\"", mimeType)
                val req = DownloadManager.Request(Uri.parse(url))
                    .addRequestHeader("cookie", CookieManager.getInstance().getCookie(url))
                    .addRequestHeader("x-dreymail", "1")
                    .setMimeType(mimeType.ifBlank { "application/octet-stream" })
                    .setTitle(name)
                    .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
                getSystemService(DownloadManager::class.java).enqueue(req)
            }.getOrDefault(-1)
        }

        /** JSON { status: running | done | failed | gone, received, total }: how a download() is going. */
        @JavascriptInterface
        fun downloadStatus(id: Long): String {
            val out = JSONObject().put("status", "gone").put("received", 0).put("total", -1)
            if (!onServer()) return out.toString()
            runCatching {
                getSystemService(DownloadManager::class.java).query(DownloadManager.Query().setFilterById(id))?.use { c ->
                    if (!c.moveToFirst()) return@use
                    val status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                    out.put("status", when (status) {
                        DownloadManager.STATUS_SUCCESSFUL -> "done"
                        DownloadManager.STATUS_FAILED -> "failed"
                        else -> "running"
                    })
                    out.put("received", c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)))
                    out.put("total", c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)))
                }
            }
            return out.toString()
        }

        /** Opens a finished download() in the app for its type. False when no app on the phone opens it. */
        @JavascriptInterface
        fun openDownload(id: Long): Boolean {
            if (!onServer()) return false
            val dm = getSystemService(DownloadManager::class.java)
            val uri = runCatching { dm.getUriForDownloadedFile(id) }.getOrNull() ?: return false
            var type = runCatching { dm.getMimeTypeForDownloadedFile(id) }.getOrNull()
            if (type.isNullOrBlank() || type == "application/octet-stream") {
                // The server sends attachments as octet-stream: go by the file's extension instead.
                val name = runCatching {
                    dm.query(DownloadManager.Query().setFilterById(id))?.use { c -> if (c.moveToFirst()) c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TITLE)) else null }
                }.getOrNull() ?: ""
                type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase()) ?: "*/*"
            }
            val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            return try {
                startActivity(intent)
                true
            } catch (e: ActivityNotFoundException) {
                false
            }
        }
    }
}
