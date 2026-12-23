# Native Android migration plan

## Goal

Move ZenFalah from a browser app to a locally built, sideloaded Android app. Make
it an ambient, zero-shame cue for presence and intentional breaks, without
monitoring other apps or interrupting active sessions.

## Build and distribution

- Keep the source in a private GitHub Free repository; do not rely on GitHub
  Pages or Actions for the Android workflow.
- Build locally with Gradle and install on a personal device using ADB. Verify
  the current Android developer-verification requirements for the intended
  devices and distribution path before release.
- Verify current fees and eligibility before sharing: the proposed limited
  distribution path covers up to 50 devices at no charge; broader distribution
  outside Google Play is expected to require a one-time $25 registration fee.
- Back up the release signing keystore and its credentials securely. Consistent
  signing is needed for in-place updates that preserve local app data.
- Copilot Enterprise may reduce development effort but is not a platform fee
  or a requirement for using the app.

## Preserve the existing app

- Port the intention timer, saved and starred intentions, Standard and Iman
  modes, prayer banner, prayer completion behavior, and Google Tasks sync.
- Preserve the existing prayer-time calculation settings, including Leuven,
  Europe/Brussels, seasonal calculation methods, Shafi'i Asr, and the
  high-latitude safeguard. Validate results against the current app.
- Plan an explicit export/import path for existing browser data where
  feasible; do not assume Android can access browser storage or credentials.
- Keep the existing web app available until the Android replacement and data
  migration have been validated.

## Ambient cues

- Add a Jetpack Glance home-screen widget showing the current internal state
  and offering a route back into the app.
- Use local alarms and NotificationCompat actions for **Bismillāh** and
  **Let me drift**. Monitor only ZenFalah's own gaps and runaway timers; do not
  inspect other apps, browsing, or device usage.
- Represent states with discrete tints: T0 green, T1 pale linen, T2 amber,
  and T3 dusk. Cues must not close an active session.
- Define and document the internal thresholds and transitions for T0–T3 before
  implementation; preserve the distinction between an intentional break and a
  runaway timer.
- Request notification and exact-alarm access when needed, explain the impact
  of denial, and provide an inexact fallback where possible. Reschedule
  outstanding reminders after reboot and account for Android battery
  restrictions. Explain optional unrestricted battery/autostart settings
  without promising exact delivery on every device.

## Intentional breaks and guardrails

- **Let me drift** defaults to 15 minutes for a standard intentional break:
  hold T1 pale linen during the break, then move to T2 and notify when it ends.
- Offer 10 minutes for switching to a laptop or tablet, and **Until next
  prayer** for offline life or intentional rest.
- Allow at most two consecutive **Let me drift** taps; then offer **Until next
  prayer** or **Let go** instead. Define when this counter resets.
- Vary reminder cadence slightly, while preserving the promised initial break
  duration and avoiding repeated intrusive alerts.
- Require opening the app after 2–3 consecutive shade-only **Bismillāh** taps.
  Choose the exact threshold and reset behavior before implementation.
- Define what **Let go** does, how a missing or recalculated next prayer is
  handled, and how break actions interact with an active timer before
  implementation.

## Validation and rollout

1. Define state transitions, guardrails, data migration, and permission-denied
   behavior.
2. Port core functionality and add tests for timer, prayer, persistence, and
   migration parity.
3. Implement and test the widget, notifications, alarm recovery, tint
   transitions, and action limits, including reboot and permission denial.
4. Build a signed release locally, install with ADB, and test an in-place
   update on representative devices. Check behavior under battery restrictions.
5. Document installation, backup, permissions, and troubleshooting before
   retiring the web app.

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
