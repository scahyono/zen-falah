# Android migration: implementation and design decisions

**Status: sideloaded Android preview.** A debug APK has been built locally,
installed and tested on Android 8.1. The existing progressive web app (PWA)
remains available. This is not a production release or a rewrite of the
screens in Kotlin.

## What is shared with the PWA?

**Both versions run the same HTML, CSS and JavaScript.** Android packages those
files in the APK and runs them in a local WebView. Kotlin handles the parts
that need Android services. This keeps one implementation of the timer,
prayer rules and task sync, so a fix to any of them applies to both versions.

- **Screens and focus sessions:** [index.html](../../index.html),
  [styles.css](../../styles.css) and [app.js](../../app.js) provide Standard
  and Iman modes, saved and starred intentions, the count-up timer, completion
  history, reset and the Web Audio music loop. Elapsed time is calculated from
  the saved start time, not by counting ticks. A reload can therefore resume
  the timer without a background service running every second.
- **Prayer features:** [prayer-times.js](../../prayer-times.js) and the bundled
  Adhan library calculate Leuven prayer times offline in `Europe/Brussels`.
  Both versions use MWL in standard time, UOIF (12°) in daylight saving time,
  Shafi'i Asr and the same high-latitude safeguard. The **Keep wudu** banner,
  five daily intentions and prayer completion rules are shared. Android also
  uses the next prayer start calculated by this code for **Until next prayer**;
  sunrise ends Fajr but is not the next prayer.
- **Google Tasks:** JavaScript calls the same REST API, filters for overdue
  and today's all-day tasks plus undated tasks, caches results, reconciles
  completion changes in both directions and builds task edit links. Only the
  authorization flow and how links open differ. Cached tasks are available
  offline; fetching or updating tasks at Google requires a connection.

### How a change reaches each version

The browser [service worker](../../service-worker.js) caches the web app after
it loads. Android skips service-worker registration. Instead, the
[`stagePwaAssets` Gradle task](../../android/app/build.gradle.kts) stages the
shared files, icon, manifest, Adhan library and license for packaging in the
APK. [MainActivity.kt](../../android/app/src/main/java/com/zenfalah/app/MainActivity.kt)
uses `WebViewAssetLoader` to serve the packaged `index.html` at
`https://appassets.androidplatform.net/assets/index.html`. This address
resolves inside the app. The timer and prayer calculations work offline
from the first launch, without a hosted site or a second cache to update.

Edit the root web files, not the generated Android assets. For example, change
the timer layout once in the web source. Update the PWA cache version for web
users, and rebuild and install the APK for Android users. Publishing the PWA
does **not** update an installed APK. When adding a shared offline asset,
include it in both the service worker's `APP_SHELL` and the Gradle copy list.

## What differs by platform?

| Feature | Browser PWA | Android APK |
| --- | --- | --- |
| Google Tasks authorization | Google Identity Services in the browser | Google Play services handles consent and returns an in-memory access token to the shared sync code. |
| Task edit links | Open in a new browser tab | Android opens the HTTPS link outside the app's WebView. |
| Keep the screen awake during focus | Screen Wake Lock API when available | Android sets `WebView.keepScreenOn` while the timer runs. |
| Backup and restore | Browser download and file input | Android's system document pickers let the user choose the file and location. |
| Idle and break reminders | None | Local alarms, notification actions and Android permission controls. |
| Home screen | A PWA shortcut opens the app | A Jetpack Glance widget shows **Timer off** or the time focus started. Tap it to open ZenFalah. |

The shared code detects `window.ZenFalahAndroid`, the JavaScript interface
provided by `MainActivity`. Google consent and file selection happen outside
the WebView, so it needs neither a sign-in popup nor direct file access.
For Google Tasks, enable the Tasks API and register `com.zenfalah.app` with
the signing certificate's SHA-1 fingerprint for each build you use. See the
[Android setup notes](../../README.md#native-android-preview).

### Find the debug SHA-1 on Windows

From the repository root in PowerShell, run:

```powershell
.\android\gradlew.bat :app:signingReport
```

Copy **SHA1** under **Variant: debug** into the Android OAuth client for
`com.zenfalah.app`. The **Store** line shows the keystore Gradle actually
uses. A release signed with a different key needs its own fingerprint.

If `keytool` reports `Keystore file does not exist` and the path still
starts with `~`, PowerShell passed the tilde literally. For the default
debug keystore, use the expanded path and enter the password when prompted:

```powershell
keytool -list -v -keystore "$env:USERPROFILE\.android\debug.keystore" -alias androiddebugkey
```

If **Store** lists another path, use that path instead. Do not regenerate
the key to fix a path error: that would change the signing certificate.

## Shared code does not mean shared data

The browser and Android WebView each have their own `localStorage` for
intentions, mode, stars, completion history and the active timer, and their
own IndexedDB cache for Google Tasks. Updating one installation does not
update the other. Google Tasks sync is not a sync service for ZenFalah data.

1. In the source app's footer, select **Back up data**. Both versions write
   the same versioned JSON format, including the active session and cached
   tasks. Keep the file private: it can contain intention names and task notes.
2. Transfer the file to the destination device. Back up any existing data
   there first: **Restore data** replaces the local state and task cache
   rather than merging them. Android accepts imports up to 5 MB.
3. Select **Restore data**, choose the file and verify your intentions and
   history. Authorize Google Tasks separately for live sync. Access tokens,
   Android permissions, pending breaks and notification counters are not
   transferred. The app opts out of Android Auto Backup.

## Why reminders are Android-only

Browser timers can pause in the background. Android's `AlarmManager` can
wake the [alarm receiver](../../android/app/src/main/java/com/zenfalah/app/CueActionReceiver.kt)
even when the WebView is closed. This allows local reminders without a
running web page, a push server or an internet connection.

A long-running timer can mean uninterrupted focus. ZenFalah treats it as a
reason to stay quiet, not evidence of distraction. The app does not inspect
other apps, browsing or device usage. Neither version shows reminder panels,
break countdowns, expiry messages or reminder tints. The Iman prayer banner
is part of the shared app, not an inactivity alert. The
[widget](../../android/app/src/main/java/com/zenfalah/app/ZenFalahWidget.kt)
shows status, not a prompt or the text of a private intention.

The reminder call, `ZenFalahAndroid.syncState`, sends only the timer start
time (zero if off), last recorded interaction, mode and next prayer start
(zero in Standard mode or if unavailable).
[CueScheduler.kt](../../android/app/src/main/java/com/zenfalah/app/CueScheduler.kt)
stores these values, break deadlines and action counters in Android
`SharedPreferences`. A notification action can happen while the WebView is
closed or still showing an older state. Android keeps the newer interaction
time and owns the break deadline so a page reload cannot undo the action.

- **Timer off:** after 45 idle minutes,
  [CueNotifier.kt](../../android/app/src/main/java/com/zenfalah/app/CueNotifier.kt)
  posts one low-priority notification using `NotificationCompat`.
  Automatic prayer changes do not restart the idle clock. A break replaces
  the idle alarm rather than adding a second reminder.
- **Timer running:** starting an intention dismisses the notification and
  cancels idle, break and follow-up alarms. The scheduler also rejects late
  alarms and notification actions while the timer runs. Completing or
  resetting the timer starts a fresh 45-minute idle period.
- **Recovery and permissions:** [BootReceiver.kt](../../android/app/src/main/java/com/zenfalah/app/BootReceiver.kt)
  rechecks saved state after reboot, an app update or an exact-alarm access
  change. If access is missing, the idle home screen footer offers
  **Notification settings** or **Exact-alarm settings**. Denying notifications
  suppresses reminders. The scheduler requests exact alarms when permitted
  and falls back to inexact alarms otherwise. Battery restrictions can delay
  delivery on either path.

### Intentional breaks and guardrails

These actions appear only in the expanded Android notification. The limits
prevent repeated snoozes and encourage a deliberate return without interrupting
an active intention.

- **Take a break · 15 min** sets a 15-minute deadline. If the timer is still
  off at expiry, Android posts one notification and schedules up to three
  follow-ups spaced about 15 minutes apart (±2 minutes). Follow-ups reuse
  the same notification rather than stacking alerts.
- After two consecutive breaks, offer **Let go** instead. It ends the break
  and returns to the normal idle schedule. Starting an intention, returning,
  choosing **Until next prayer**, or choosing **Let go** resets the break count.
- In Iman mode, **Until next prayer** is available when the next calculated
  prayer is known. If that time has passed when tapped, keep the current break
  unchanged and ask the user to refresh the calculation via Android notification.
- **Return** in Standard mode or **Bismillāh** in Iman mode acknowledges the
  reminder and starts a new idle period. The second consecutive return from
  the notification shade opens the app. Opening the app resets this counter.

## Build and distribution

- Build locally with JDK 17 and Android SDK Platform 35 using the
  [Windows setup instructions](../../README.md#native-android-preview).
  From the repository root, run `.\android\gradlew.bat :app:assembleDebug`.
  The APK supports Android 8.0 (API 26) and newer.
- Local Gradle builds and ADB installation let the source stay private on
  GitHub Free without depending on Pages, Actions or an app store. Copilot
  Enterprise is optional development tooling, not a platform fee.
- Use the same signing key for in-place updates that preserve app data.
  The preview uses a debug key. Back up the data before switching keys;
  a release signed with a different key cannot update the debug install
  in place. Keep the release keystore and credentials secure and backed up.
- Before sharing, check current developer-verification rules, fees and
  eligibility. The original plan assumed free limited distribution to 50
  devices and a one-time $25 fee for broader distribution outside Google Play.
  These are planning assumptions, not requirements for this local build.

## Verification and remaining work

- **Automated:** the [app tests](../../tests/prayer-banner.test.js) and
  [prayer-time tests](../../tests/prayer-times.test.js) cover the shared
  behavior, backup restore and the JavaScript side of the Android bridge.
  They use a simulated bridge, not Android's alarm or notification services.
- **Checked on Android 8.1 (API 27):** installed and updated the debug APK
  over ADB, verified timer persistence and widget provider registration,
  and tested a simulated idle gap and three-hour timer. A real 15-minute
  break kept its deadline across a reload and an APK update. It notified
  only in Android. Starting a timer canceled the next break; reset and
  completion each scheduled a fresh 45-minute idle alarm.
- **Still to verify:** placing and rendering the widget on a launcher,
  recovery after a physical reboot, permission denial and battery restrictions
  on newer Android versions, a real Google Tasks account, moving a backup
  through the Android file pickers, and a release-signed update.

### Connect an Android test device to Windows over USB

Use a phone or tablet running Android 8.0 or newer, a USB **data** cable,
and a trusted PC with [Android Platform Tools (ADB) installed](../../README.md#native-android-preview).
If you have separate testers, one person can follow the device steps while
the other runs the PC commands.

1. **Device:** Unlock it and open **Settings > About phone** (or **About
   tablet**). Find **Build number**. On Samsung, open **Software information**
   first.
2. **Device:** Tap **Build number** seven times. Enter your screen lock PIN
   if prompted. Android confirms that developer options are enabled. Skip
   this step if they are already enabled.
3. **Device:** Return to **Settings** and search for **Developer options**.
   Open it, turn on **USB debugging** under **Debugging**, and tap **OK**.
4. **Device:** Connect the cable to the PC. Keep the screen unlocked so you
   can see the authorization prompt.
5. **PC:** Open a new PowerShell window in the repository root and run
   `adb devices`. The first check may show `unauthorized`.
6. **Device:** When **Allow USB debugging?** appears, tap **Allow** only if
   you recognize the connected PC. Leave **Always allow from this computer**
   unchecked for a one-time test.
7. **PC:** Run `adb devices` again. The connection is ready when the device's
   serial number is followed by `device`, for example:

   ```text
   List of devices attached
   ABC123456    device
   ```

8. **PC:** With only the test device connected and the debug APK built, run:

   ```powershell
   adb install -r .\android\app\build\outputs\apk\debug\app-debug.apk
   ```

9. **Device:** Approve installation if prompted. Once PowerShell reports
   `Success`, open **ZenFalah** from the app drawer. When testing is finished,
   unplug the cable and turn off **USB debugging**.

**If the connection isn't ready**, retry `adb devices` after each fix:

- **No serial number:** Try another data cable or USB port. If the device
  shows a USB notification, select **File transfer**. On Windows, check the
  [manufacturer's USB driver](https://developer.android.com/studio/run/oem-usb).
- **`unauthorized`:** Unlock the device, reconnect it, and look for the
  authorization prompt. If it still doesn't appear, toggle **USB debugging**
  off and on.
- **`offline`:** Disconnect and reconnect the device. Wait for Android to
  finish starting before trying again.

### Test notification delivery and cancellation

1. Allow notifications. Leave the timer off for 45 minutes without interacting
   with ZenFalah. Check the notification shade for **A little space to return**.
   The open app and widget should show no reminder.
2. Expand the notification and tap **Take a break · 15 min**. The notification
   should disappear. Reopen ZenFalah without starting a timer. Check that no
   countdown appears and that Android notifies at the original break deadline.
3. Take a second break. When it expires, verify **Let go** replaces the break
   button. Leave this notification visible and start an intention. The
   notification should disappear, with no follow-ups while the timer runs.
4. Reset or complete the intention. After another 45 idle minutes, take a
   break and start an intention **before** the 15 minutes end. Keep the timer
   running past that deadline and past two hours. No reminder should appear.

## Effectiveness and limits

The aspirational outcomes are one hour per day of maintenance presence and
30 minutes per day reclaimed from distraction, not guaranteed results. The
proposed rationale cites one sec, Wellspent (2026), research on breaks longer
than ten minutes, and a 2025 digital-nudge trial; verify the original sources,
figures, and applicability before using those claims as evidence.

Without app monitoring, a cue can arrive only after an internal threshold.
Keep the phone visible as a physical anchor and optionally check Android
Digital Wellbeing to assess progress; neither requires ZenFalah to collect
other-app usage data.
