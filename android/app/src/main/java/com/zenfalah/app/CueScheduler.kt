package com.zenfalah.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import androidx.glance.appwidget.updateAll
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

internal object CueScheduler {
    private const val PREFS = "zenfalah_cues"
    const val ACTION_ALARM = "com.zenfalah.app.CUE_ALARM"
    const val EXTRA_KIND = "cue_kind"

    private const val KIND_GAP = "gap"
    private const val KIND_BREAK = "break"
    private const val GAP_REQUEST = 1
    private const val LEGACY_TIMER_REQUEST = 2
    private const val BREAK_REQUEST = 3

    const val ACTION_BISMILLAH = "bismillah"
    const val ACTION_BREAK = "take-break"
    const val ACTION_UNTIL_PRAYER = "until-prayer"
    const val ACTION_LET_GO = "let-go"

    const val BREAK_TAPS = "drift_taps" // Keep the counter across in-place updates.
    const val BREAK_LIMIT = 2
    private const val BREAK_MS = 15 * 60 * 1000L
    private const val GAP_AFTER_MS = 45 * 60 * 1000L
    private const val REMINDER_LIMIT = 4 // Initial cue and three follow-ups.

    fun preferences(context: Context) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    @Synchronized
    fun syncState(
        context: Context,
        activeSince: Long,
        lastInteractionAt: Long,
        mode: String,
        prayerEndsAt: Long,
    ) {
        val now = System.currentTimeMillis()
        val prefs = preferences(context)
        val previousInteraction = prefs.getLong("last_interaction_at", 0L)
        // A notification action can be newer than the WebView's last interaction.
        val lastInteraction = maxOf(previousInteraction, lastInteractionAt).takeIf { it in 1..now } ?: now
        val safePrayerEnd = prayerEndsAt.takeIf { it > now && it <= now + 24 * 60 * 60 * 1000L } ?: 0L
        val editor = prefs.edit()
            .putLong("active_since", activeSince.coerceIn(0L, now))
            .putLong("last_interaction_at", lastInteraction)
            .putString("mode", if (mode == "iman") "iman" else "standard")
            .putLong("prayer_ends_at", safePrayerEnd)
        if (activeSince == 0L && lastInteraction != previousInteraction) {
            CueNotifier.dismiss(context)
            if (prefs.getLong("break_until", 0L) in 1..lastInteraction) {
                editor.remove("break_until").remove("break_reminders").remove("break_next_reminder")
            }
        }
        editor.apply()
        scheduleFromState(context)
        CoroutineScope(Dispatchers.IO).launch {
            ZenFalahWidget().updateAll(context)
        }
    }

    @Synchronized
    fun scheduleFromState(context: Context) {
        val prefs = preferences(context)
        cancel(context, LEGACY_TIMER_REQUEST)
        if (prefs.getLong("active_since", 0L) > 0L) {
            CueNotifier.dismiss(context)
            cancel(context, GAP_REQUEST)
            cancel(context, BREAK_REQUEST)
            prefs.edit()
                .remove("break_until")
                .remove(BREAK_TAPS)
                .remove("break_reminders")
                .remove("break_next_reminder")
                .remove("shade_bismillah_taps")
                .remove("gap_notified_for")
                .apply()
            return
        }

        val breakUntil = prefs.getLong("break_until", 0L)
        if (breakUntil > 0L) {
            cancel(context, GAP_REQUEST)
            if (prefs.getInt("break_reminders", 0) < REMINDER_LIMIT) {
                schedule(context, BREAK_REQUEST, maxOf(breakUntil, prefs.getLong("break_next_reminder", 0L)))
            } else cancel(context, BREAK_REQUEST)
            return
        }

        cancel(context, BREAK_REQUEST)
        val lastInteraction = prefs.getLong("last_interaction_at", 0L)
        if (lastInteraction > 0L && prefs.getLong("gap_notified_for", 0L) != lastInteraction) {
            schedule(context, GAP_REQUEST, lastInteraction + GAP_AFTER_MS)
        } else cancel(context, GAP_REQUEST)
    }

    @Synchronized
    fun onAlarm(context: Context, kind: String) {
        val prefs = preferences(context)
        if (prefs.getLong("active_since", 0L) > 0L) return
        val now = System.currentTimeMillis()
        val breakUntil = prefs.getLong("break_until", 0L)
        when (kind) {
            KIND_GAP -> {
                val lastInteraction = prefs.getLong("last_interaction_at", 0L)
                if (breakUntil > 0L || lastInteraction <= 0L || now - lastInteraction < GAP_AFTER_MS
                    || prefs.getLong("gap_notified_for", 0L) == lastInteraction
                ) return
                if (CueNotifier.show(context, "A little space to return", "A gentle nudge, whenever you're ready.")) {
                    prefs.edit().putLong("gap_notified_for", lastInteraction).apply()
                }
            }
            KIND_BREAK -> {
                val reminders = prefs.getInt("break_reminders", 0)
                if (breakUntil <= 0L || breakUntil > now || now < prefs.getLong("break_next_reminder", 0L)
                    || reminders >= REMINDER_LIMIT
                ) return
                if (!CueNotifier.show(context, "Your intentional break has ended", "Return when you're ready.")) return
                prefs.edit().putInt("break_reminders", reminders + 1).apply()
                if (reminders + 1 < REMINDER_LIMIT) {
                    val jitter = (SystemClock.elapsedRealtime() % 240_001L) - 120_000L
                    val nextReminder = now + BREAK_MS + jitter
                    prefs.edit().putLong("break_next_reminder", nextReminder).apply()
                    schedule(context, BREAK_REQUEST, nextReminder)
                }
            }
        }
    }

    @Synchronized
    fun onNotificationAction(context: Context, action: String, openedApp: Boolean = false) {
        val prefs = preferences(context)
        if (prefs.getLong("active_since", 0L) > 0L) return
        val now = System.currentTimeMillis()
        val taps = prefs.getInt(BREAK_TAPS, 0)
        val deadline = when (action) {
            ACTION_BISMILLAH -> {
                val requiresApp = prefs.getInt("shade_bismillah_taps", 0) > 0
                if (requiresApp != openedApp) return
                0L
            }
            ACTION_BREAK -> {
                if (taps >= BREAK_LIMIT) return
                now + BREAK_MS
            }
            ACTION_UNTIL_PRAYER -> {
                val prayer = prefs.getLong("prayer_ends_at", 0L)
                if (prayer <= now) {
                    CueNotifier.show(context, "Prayer time has changed", "Open ZenFalah to refresh the calculation.")
                    return
                }
                prayer
            }
            ACTION_LET_GO -> 0L
            else -> return
        }
        prefs.edit()
            .putInt("shade_bismillah_taps", if (action == ACTION_BISMILLAH && !openedApp) 1 else 0)
            .putLong("last_interaction_at", now)
            .putLong("break_until", deadline)
            .putInt(BREAK_TAPS, if (action == ACTION_BREAK) taps + 1 else 0)
            .putInt("break_reminders", 0)
            .putLong("break_next_reminder", 0L)
            .apply()
        CueNotifier.dismiss(context)
        scheduleFromState(context)
    }

    private fun alarmIntent(context: Context) =
        Intent(context, CueActionReceiver::class.java).setAction(ACTION_ALARM)

    private fun schedule(context: Context, requestCode: Int, atMillis: Long) {
        val alarmManager = context.getSystemService(AlarmManager::class.java)
        val kind = when (requestCode) {
            GAP_REQUEST -> KIND_GAP
            BREAK_REQUEST -> KIND_BREAK
            else -> error("Unknown reminder request: $requestCode")
        }
        val pendingIntent = PendingIntent.getBroadcast(
            context,
            requestCode,
            alarmIntent(context).putExtra(EXTRA_KIND, kind),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val triggerAt = maxOf(System.currentTimeMillis() + 1_000L, atMillis)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent)
            return
        }
        try {
            if (alarmManager.canScheduleExactAlarms()) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent)
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent)
            }
        } catch (error: SecurityException) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pendingIntent)
        }
    }

    private fun cancel(context: Context, requestCode: Int) {
        val pendingIntent = PendingIntent.getBroadcast(
            context,
            requestCode,
            alarmIntent(context),
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
        ) ?: return
        context.getSystemService(AlarmManager::class.java).cancel(pendingIntent)
        pendingIntent.cancel()
    }
}
