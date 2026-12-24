package com.zenfalah.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class CueActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == CueScheduler.ACTION_ALARM) {
            CueScheduler.onAlarm(context, intent.getStringExtra(CueScheduler.EXTRA_KIND).orEmpty())
        } else {
            CueScheduler.onNotificationAction(context, intent.action?.substringAfterLast('.') ?: return)
        }
    }
}
