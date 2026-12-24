package com.zenfalah.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

internal object CueNotifier {
    private const val CHANNEL_ID = "zenfalah_gentle_cues"
    private const val NOTIFICATION_ID = 7401

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Gentle ZenFalah cues",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Private reminders only when the intention timer is off."
        }
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    fun dismiss(context: Context) {
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
    }

    fun show(context: Context, title: String, message: String): Boolean {
        val prefs = CueScheduler.preferences(context)
        if (prefs.getLong("active_since", 0L) > 0L) return false
        ensureChannel(context)
        if (Build.VERSION.SDK_INT >= 33
            && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
            != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) return false
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false

        val canTakeBreak = prefs.getInt(CueScheduler.BREAK_TAPS, 0) < CueScheduler.BREAK_LIMIT
        val prayerEnd = prefs.getLong("prayer_ends_at", 0L)
        val returnLabel = if (prefs.getString("mode", "standard") == "iman") "Bismillāh" else "Return"
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(message))
            .setContentIntent(openApp(context))
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(
                0,
                returnLabel,
                if (prefs.getInt("shade_bismillah_taps", 0) >= 1) openApp(context, true)
                else action(context, CueScheduler.ACTION_BISMILLAH),
            )
            .apply {
                if (canTakeBreak) {
                    addAction(0, "Take a break · 15 min", action(context, CueScheduler.ACTION_BREAK))
                }
                if (prayerEnd > System.currentTimeMillis()) {
                    addAction(0, "Until next prayer", action(context, CueScheduler.ACTION_UNTIL_PRAYER))
                }
                if (!canTakeBreak) {
                    addAction(0, "Let go", action(context, CueScheduler.ACTION_LET_GO))
                }
            }
            .build()

        NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification)
        return true
    }

    private fun openApp(context: Context, acknowledge: Boolean = false): PendingIntent {
        val intent = Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (acknowledge) intent.action = CueScheduler.ACTION_BISMILLAH
        return PendingIntent.getActivity(
            context,
            if (acknowledge) 11 else 10,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun action(context: Context, action: String): PendingIntent {
        val intent = Intent(context, CueActionReceiver::class.java)
            .setAction("com.zenfalah.app.NOTIFICATION_ACTION.$action")
        return PendingIntent.getBroadcast(
            context,
            100 + action.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}
