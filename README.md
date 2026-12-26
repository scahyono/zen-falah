# zen-falah

Instant calm and forward momentum through a simple, focused intention timer.

**Try the demo:** https://scahyono.github.io/zen-falah/

The crescent mode toggle opens Iman mode; Standard mode is the default. Prayer times use Leuven coordinates and the Europe/Brussels time zone: Muslim World League in standard time and UOIF (12° Fajr and Isha) during daylight saving time, with Shafi'i Asr. Sunrise marks the end of Fajr. Isha is shown until the next Fajr. Times are calculated using [Adhan JS](https://github.com/batoulapps/adhan-js), including its middle-of-the-night high-latitude safeguard, and may differ from local mosque timetables.

In Iman mode, the five daily prayers appear in saved intentions and can be completed early. After “Keep wudu” is complete, the banner shows the corresponding prayer; completed prayers remain completed when their time starts. Use the banner checkbox to complete its intention, including while its timer is running.

The banner stays light green unless the displayed prayer’s window has ended and the prayer is unchecked, even while “Keep wudu” is the action. For example, unchecked Fajr turns the banner light red at sunrise. It returns to green as soon as you check Fajr done or Dhuhr begins.

Synced Google Tasks have an edit icon that opens the original task in Google Tasks, where its details and recurrence can be edited. Older cached tasks may need to be synced again to obtain an edit link.

Completed intentions disappear from the saved list after the local calendar day on which they were completed. The list stays open while you manage checkboxes, stars, or Google Tasks, and closes when you start focusing.

Star up to three saved intentions to keep them at the top of the list. Stars are saved on this device, including for synced Google Tasks. Completing a starred intention does not free its slot that day; unstar it manually, or wait until the next day when it is hidden and automatically unstarred.

## Native Android preview

The `android` project packages the PWA files from the repository into an offline
Android app. It keeps the existing timer, saved intentions, modes, prayer
calculations, and Google Tasks REST sync; Google authorization uses Android
Play services rather than the browser sign-in popup. State and task-cache
backups can be exported from the footer and restored on another install. The
PWA and Android app have separate on-device storage, so export a backup from
the updated PWA before switching; no browser storage is read automatically.

Build locally with JDK 17, Android SDK Platform 35, Build Tools 34.0.0, and
Platform Tools (ADB). Set `JAVA_HOME` and `ANDROID_HOME`, then add
`%ANDROID_HOME%\platform-tools` to `PATH`. The included Windows wrapper
downloads Gradle 8.9 on first use.

```powershell
cd android
.\gradlew.bat :app:assembleDebug
adb devices
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

Or open `android` in Android Studio and run the `app` configuration. The debug
APK is for local installation; create a signed release with a locally held
keystore for updates or sharing, and keep a secure backup of that keystore.
Connect a device with USB debugging enabled and authorize this computer before
installing. Never commit signing credentials. Open ZenFalah once, then use the
launcher's widget picker to add the ZenFalah timer status. Tap the widget to return.

For Google Tasks, enable the Google Tasks API and register the Android app
(`com.zenfalah.app`) with the signing-certificate SHA-1 fingerprints used for
debug and release builds in the Google Cloud project. The Android authorization
flow requests the Tasks scope at runtime; access tokens are kept in memory and
are not included in backups. Google Tasks sync requires Google Play services
and a correctly configured Google Cloud OAuth consent screen.

Reminders appear **only in Android notifications, only while the intention
timer is off**. After 45 idle minutes, expand the notification to choose
**Return** (**Bismillāh** in Iman mode) or **Take a break · 15 min**. After two
consecutive breaks, **Let go** replaces the break button. Iman mode also offers
**Until next prayer** when available. Starting an intention clears the
notification and cancels pending reminders. Completing or resetting the timer
starts a new 45-minute idle period. Neither the app nor the widget shows nudges.

If access is missing, the home screen footer offers **Notification settings**
and **Exact-alarm settings**. Notifications need permission; without exact-alarm
access Android can delay reminders. Unrestricted battery/autostart settings may
improve delivery but are optional. The app uses only its own interaction, timer,
prayer and break times, not other apps, browsing history or Digital Wellbeing data.

Back up the release signing keystore separately from ZenFalah's JSON data
backup. Losing the signing key prevents installing future updates over an
existing signed install. JSON backups contain intention names and cached task
details; store them somewhere private.
