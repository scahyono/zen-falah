package com.zenfalah.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.NotificationManagerCompat
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private var pageReady = false
    private var pendingBackup: String? = null
    private val assetLoader by lazy {
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
    }

    private val notificationPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) {
        refreshAndroidSettings()
    }

    private val backupExportPicker = registerForActivityResult(
        ActivityResultContracts.CreateDocument("application/json"),
    ) { uri ->
        val contents = pendingBackup
        pendingBackup = null
        if (uri == null || contents == null) return@registerForActivityResult
        try {
            contentResolver.openOutputStream(uri)?.bufferedWriter(StandardCharsets.UTF_8)?.use {
                it.write(contents)
            } ?: throw IllegalStateException("Could not write the backup file.")
            reportPageError("Your private backup was saved to the selected location.")
        } catch (error: Exception) {
            reportPageError(error.message ?: "ZenFalah could not save the backup.")
        }
    }

    private val backupImportPicker = registerForActivityResult(
        ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri == null) return@registerForActivityResult
        try {
            val contents = contentResolver.openInputStream(uri)?.use { input ->
                val output = ByteArrayOutputStream()
                val buffer = ByteArray(8_192)
                var total = 0
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    total += count
                    if (total > MAX_BACKUP_BYTES) throw IllegalArgumentException("The selected backup is larger than 5 MB.")
                    output.write(buffer, 0, count)
                }
                String(output.toByteArray(), StandardCharsets.UTF_8)
            } ?: throw IllegalStateException("Could not read the selected backup.")
            webView.evaluateJavascript(
                "window.handleAndroidBackupImport?.(${JSONObject.quote(contents)})",
                null,
            )
        } catch (error: Exception) {
            reportPageError(error.message ?: "ZenFalah could not read that backup.")
        }
    }

    private val authorizationLauncher = registerForActivityResult(
        ActivityResultContracts.StartIntentSenderForResult(),
    ) { result ->
        if (result.resultCode != Activity.RESULT_OK) {
            reportGoogleTasksError("Google authorization was not completed. You can try again.")
            return@registerForActivityResult
        }
        try {
            val data = result.data ?: throw IllegalStateException("Google returned no authorization result.")
            val authorizationResult = Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data)
            val accessToken = authorizationResult.accessToken
            if (accessToken.isNullOrBlank()) {
                reportGoogleTasksError("Google did not provide an access token. Try again.")
            } else {
                webView.evaluateJavascript(
                    "window.handleAndroidGoogleTasksToken?.(${JSONObject.quote(accessToken)})",
                    null,
                )
            }
        } catch (error: Exception) {
            reportGoogleTasksError(error.message ?: "Google authorization failed. Try again.")
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        CueNotifier.ensureChannel(this)
        WindowCompat.setDecorFitsSystemWindows(window, false)

        if (savedInstanceState == null) handleReturn(intent)
        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            addJavascriptInterface(AndroidBridge(), "ZenFalahAndroid")
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ) = assetLoader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    val uri = request.url
                    if (uri.toString() == APP_URL) return false
                    if (uri.scheme != "https") return true
                    return try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        true
                    } catch (error: android.content.ActivityNotFoundException) {
                        reportPageError("No browser is available to open this link.")
                        true
                    }
                }

                override fun onPageFinished(view: WebView, url: String) {
                    pageReady = url == APP_URL
                }
            }
        }
        val content = FrameLayout(this).apply {
            addView(
                webView,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                ),
            )
        }
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val systemBarTypes = WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout()
            val safeInsets = insets.getInsets(systemBarTypes)
            view.setPadding(
                safeInsets.left,
                safeInsets.top,
                safeInsets.right,
                safeInsets.bottom,
            )
            WindowInsetsCompat.Builder(insets)
                .setInsets(systemBarTypes, Insets.NONE)
                .build()
        }
        setContentView(content)
        webView.loadUrl(APP_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleReturn(intent)
    }

    private fun handleReturn(intent: Intent) {
        if (intent.action == CueScheduler.ACTION_BISMILLAH) {
            CueScheduler.onNotificationAction(this, CueScheduler.ACTION_BISMILLAH, openedApp = true)
        }
    }

    override fun onResume() {
        super.onResume()
        CueScheduler.preferences(this).edit().putInt("shade_bismillah_taps", 0).apply()
        refreshAndroidSettings()
    }

    private fun refreshAndroidSettings() {
        CueScheduler.scheduleFromState(this)
        if (pageReady) webView.evaluateJavascript("window.refreshAndroidSettings?.()", null)
    }

    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack()
        else super.onBackPressed()
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("ZenFalahAndroid")
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun reportGoogleTasksError(message: String) {
        val quoted = JSONObject.quote(message)
        runOnUiThread {
            if (::webView.isInitialized && pageReady) {
                webView.evaluateJavascript("window.handleAndroidGoogleTasksError?.($quoted)", null)
            }
        }
    }

    private fun reportPageError(message: String) {
        val quoted = JSONObject.quote(message)
        runOnUiThread {
            if (::webView.isInitialized && pageReady) {
                webView.evaluateJavascript("window.handleAndroidPageError?.($quoted)", null)
            }
        }
    }

    private fun authorizeGoogleTasks() {
        val request = AuthorizationRequest.builder()
            .setRequestedScopes(listOf(Scope(GOOGLE_TASKS_SCOPE)))
            .build()
        Identity.getAuthorizationClient(this)
            .authorize(request)
            .addOnSuccessListener { result ->
                if (result.hasResolution()) {
                    val pendingIntent = result.pendingIntent
                    if (pendingIntent == null) {
                        reportGoogleTasksError("Google could not open its authorization screen.")
                    } else {
                        authorizationLauncher.launch(
                            IntentSenderRequest.Builder(pendingIntent).build(),
                        )
                    }
                } else {
                    val accessToken = result.accessToken
                    if (accessToken.isNullOrBlank()) {
                        reportGoogleTasksError("Google did not provide an access token. Try again.")
                    } else {
                        webView.evaluateJavascript(
                            "window.handleAndroidGoogleTasksToken?.(${JSONObject.quote(accessToken)})",
                            null,
                        )
                    }
                }
            }
            .addOnFailureListener { error ->
                reportGoogleTasksError(error.message ?: "Google authorization failed. Try again.")
            }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun syncState(
            activeSince: Long,
            lastInteractionAt: Long,
            mode: String,
            prayerEndsAt: Long,
        ) {
            CueScheduler.syncState(this@MainActivity, activeSince, lastInteractionAt, mode, prayerEndsAt)
            runOnUiThread {
                if (::webView.isInitialized) {
                    webView.keepScreenOn = activeSince > 0L
                }
            }
        }

        @JavascriptInterface
        fun requestGoogleTasksAuthorization() {
            runOnUiThread { authorizeGoogleTasks() }
        }

        @JavascriptInterface
        fun saveBackup(contents: String) {
            if (contents.length > MAX_BACKUP_BYTES) {
                reportPageError("This backup is larger than 5 MB and could not be saved.")
                return
            }
            runOnUiThread {
                pendingBackup = contents
                backupExportPicker.launch("zenfalah-backup.json")
            }
        }

        @JavascriptInterface
        fun openBackupPicker() {
            runOnUiThread { backupImportPicker.launch(arrayOf("application/json", "text/*")) }
        }

        @JavascriptInterface
        fun exactAlarmsAvailable(): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
            return getSystemService(android.app.AlarmManager::class.java).canScheduleExactAlarms()
        }

        @JavascriptInterface
        fun notificationsAvailable() = NotificationManagerCompat.from(this@MainActivity).areNotificationsEnabled()

        @JavascriptInterface
        fun openExactAlarmSettings() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
            val alarmManager = getSystemService(android.app.AlarmManager::class.java)
            if (alarmManager.canScheduleExactAlarms()) return
            runOnUiThread {
                try {
                    startActivity(
                        Intent(
                            Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                            Uri.parse("package:$packageName"),
                        ),
                    )
                } catch (error: android.content.ActivityNotFoundException) {
                    reportPageError("Exact-alarm settings are not available on this device.")
                }
            }
        }

        @JavascriptInterface
        fun openNotificationSettings() {
            runOnUiThread {
                try {
                    startActivity(
                        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, packageName),
                    )
                } catch (error: android.content.ActivityNotFoundException) {
                    reportPageError("Notification settings are not available on this device.")
                }
            }
        }

        @JavascriptInterface
        fun requestNotificationPermission() {
            runOnUiThread {
                if (notificationsAvailable()) return@runOnUiThread
                val prefs = CueScheduler.preferences(this@MainActivity)
                val wasRequested = prefs.getBoolean("notification_prompt_requested", false)
                if (Build.VERSION.SDK_INT < 33 || wasRequested) {
                    openNotificationSettings()
                    return@runOnUiThread
                }
                prefs.edit().putBoolean("notification_prompt_requested", true).apply()
                notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    companion object {
        private const val APP_URL = "https://appassets.androidplatform.net/assets/index.html"
        private const val GOOGLE_TASKS_SCOPE = "https://www.googleapis.com/auth/tasks"
        private const val MAX_BACKUP_BYTES = 5 * 1024 * 1024
    }
}
