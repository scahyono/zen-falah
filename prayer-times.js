(function (root) {
  const TIME_ZONE = "Europe/Brussels";
  const coordinates = new adhan.Coordinates(50.8798, 4.7005);
  const dateFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  });
  const offsetFormatter = new Intl.DateTimeFormat("en", {
    timeZone: TIME_ZONE, timeZoneName: "shortOffset",
  });
  const timeFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });

  function dateParts(instant) {
    const parts = Object.fromEntries(dateFormatter.formatToParts(instant).map(({ type, value }) => [type, value]));
    return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
  }

  function dateKey({ year, month, day }) {
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  function scheduleForDate(parts) {
    const { year, month, day } = parts;
    const noonUtc = new Date(Date.UTC(year, month - 1, day, 12));
    const offset = offsetFormatter.formatToParts(noonUtc).find(({ type }) => type === "timeZoneName").value;
    if (!["GMT+1", "GMT+01:00", "GMT+2", "GMT+02:00"].includes(offset)) {
      throw new Error(`Unexpected Brussels time zone offset: ${offset}`);
    }
    const daylightSaving = offset === "GMT+2" || offset === "GMT+02:00";
    const params = daylightSaving ? adhan.CalculationMethod.Other() : adhan.CalculationMethod.MuslimWorldLeague();
    if (daylightSaving) {
      params.fajrAngle = 12;
      params.ishaAngle = 12;
    }
    params.madhab = adhan.Madhab.Shafi;
    const times = new adhan.PrayerTimes(coordinates, new Date(year, month - 1, day, 12), params);
    const names = ["fajr", "sunrise", "dhuhr", "asr", "sunset", "maghrib", "isha"];
    if (names.some((name) => !Number.isFinite(times[name].getTime()))) {
      throw new Error("Could not calculate Leuven prayer times.");
    }
    return { times, key: dateKey(parts), method: daylightSaving ? "UOIF" : "MWL" };
  }

  function scheduleForAdjacentDate(parts, days) {
    const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days, 12));
    return scheduleForDate({
      year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
    });
  }

  function getCurrent(instant = new Date()) {
    const parts = dateParts(instant);
    const today = scheduleForDate(parts);
    const { times } = today;
    let name;
    let start;
    let end;
    let lastPrayer = null;
    let key = today.key;
    let method = today.method;
    if (instant >= times.isha) {
      name = "Isha"; start = times.isha; end = scheduleForAdjacentDate(parts, 1).times.fajr;
    } else if (instant >= times.maghrib) {
      name = "Maghrib"; start = times.maghrib; end = times.isha;
    } else if (instant >= times.asr) {
      name = "Asr"; start = times.asr; end = times.maghrib;
    } else if (instant >= times.dhuhr) {
      name = "Dhuhr"; start = times.dhuhr; end = times.asr;
    } else if (instant >= times.sunrise) {
      name = null;
      lastPrayer = {
        name: "Fajr", start: times.fajr, end: times.sunrise,
        key: `prayer-${today.key}-fajr`, dateKey: today.key, ended: true,
      };
    } else if (instant >= times.fajr) {
      name = "Fajr"; start = times.fajr; end = times.sunrise;
    } else {
      const previous = scheduleForAdjacentDate(parts, -1);
      name = "Isha"; start = previous.times.isha; end = times.fajr; key = previous.key; method = previous.method;
    }
    return {
      prayer: name ? { name, start, end, key: `prayer-${key}-${name.toLowerCase()}`, dateKey: key } : null,
      lastPrayer,
      dateKey: today.key,
      method,
    };
  }

  function getNextPrayer(instant = new Date()) {
    const parts = dateParts(instant);
    const today = scheduleForDate(parts);
    for (const name of ["fajr", "dhuhr", "asr", "maghrib", "isha"]) {
      if (today.times[name] > instant) {
        return { name: name[0].toUpperCase() + name.slice(1), time: today.times[name], dateKey: today.key };
      }
    }
    const tomorrow = scheduleForAdjacentDate(parts, 1);
    return { name: "Fajr", time: tomorrow.times.fajr, dateKey: tomorrow.key };
  }

  root.LeuvenPrayerTimes = {
    getCurrent,
    getNextPrayer,
    scheduleForDate,
    formatTime: (time) => timeFormatter.format(time),
  };
})(globalThis);
