const { test } = require("node:test");
const assert = require("node:assert/strict");

globalThis.adhan = require("../vendor/adhan.umd.min.js");
require("../prayer-times.js");
const { getCurrent, getNextPrayer, scheduleForDate, formatTime } = globalThis.LeuvenPrayerTimes;

test("uses MWL in winter and 12-degree UOIF during Belgian daylight saving", () => {
  const winter = scheduleForDate({ year: 2026, month: 1, day: 15 });
  const summer = scheduleForDate({ year: 2026, month: 6, day: 15 });
  assert.equal(winter.method, "MWL");
  assert.equal(summer.method, "UOIF");
  assert.equal(formatTime(winter.times.fajr), "06:39");
  assert.equal(formatTime(winter.times.asr), "14:45");
  assert.equal(formatTime(summer.times.fajr), "03:31");
  assert.equal(formatTime(summer.times.asr), "18:03");
  assert.equal(scheduleForDate({ year: 2026, month: 3, day: 28 }).method, "MWL");
  assert.equal(scheduleForDate({ year: 2026, month: 3, day: 29 }).method, "UOIF");
  assert.equal(scheduleForDate({ year: 2026, month: 10, day: 24 }).method, "UOIF");
  assert.equal(scheduleForDate({ year: 2026, month: 10, day: 25 }).method, "MWL");
  assert.equal(getCurrent(new Date("2026-03-29T00:30:00Z")).method, "MWL");
  assert.equal(getCurrent(new Date("2026-10-25T00:30:00Z")).method, "UOIF");
});

test("prayer windows change at their start and Fajr ends at sunrise", () => {
  const { times } = scheduleForDate({ year: 2026, month: 1, day: 15 });
  for (const [time, before, after] of [
    [times.fajr, "Isha", "Fajr"],
    [times.sunrise, "Fajr", null],
    [times.dhuhr, null, "Dhuhr"],
    [times.asr, "Dhuhr", "Asr"],
    [times.maghrib, "Asr", "Maghrib"],
    [times.isha, "Maghrib", "Isha"],
  ]) {
    assert.equal(getCurrent(new Date(time.getTime() - 1)).prayer?.name ?? null, before);
    assert.equal(getCurrent(time).prayer?.name ?? null, after);
  }
  assert.equal(getCurrent(new Date("2026-01-15T00:00:00Z")).prayer.key, "prayer-2026-01-14-isha");
  for (const [start, end] of [
    [times.fajr, times.sunrise],
    [times.dhuhr, times.asr],
    [times.asr, times.maghrib],
    [times.maghrib, times.isha],
    [times.isha, scheduleForDate({ year: 2026, month: 1, day: 16 }).times.fajr],
  ]) {
    assert.equal(getCurrent(start).prayer.end.getTime(), end.getTime());
  }
  assert.equal(getCurrent(new Date("2026-01-15T00:00:00Z")).prayer.end.getTime(), times.fajr.getTime());
});

test("calculations follow Leuven dates regardless of the device time zone", () => {
  const original = process.env.TZ;
  try {
    for (const zone of ["Pacific/Honolulu", "Asia/Tokyo", "Europe/Brussels"]) {
      process.env.TZ = zone;
      const current = getCurrent(new Date("2026-06-15T00:30:00Z"));
      assert.equal(current.prayer.key, "prayer-2026-06-14-isha");
      assert.equal(formatTime(current.prayer.end), "03:31");
      assert.equal(current.method, "UOIF");
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test("until-next-prayer uses the next prayer after sunrise and rolls over to the next day", () => {
  const today = scheduleForDate({ year: 2026, month: 1, day: 15 });
  const afterSunrise = getNextPrayer(new Date(today.times.sunrise.getTime() + 1));
  assert.equal(afterSunrise.name, "Dhuhr");
  assert.equal(afterSunrise.time.getTime(), today.times.dhuhr.getTime());

  const afterIsha = getNextPrayer(new Date(today.times.isha.getTime() + 1));
  const tomorrow = scheduleForDate({ year: 2026, month: 1, day: 16 });
  assert.equal(afterIsha.name, "Fajr");
  assert.equal(afterIsha.dateKey, "2026-01-16");
  assert.equal(afterIsha.time.getTime(), tomorrow.times.fajr.getTime());
});
