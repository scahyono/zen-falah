const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const crypto = require("node:crypto");

globalThis.adhan = require("../vendor/adhan.umd.min.js");
require("../prayer-times.js");
const prayerTimes = globalThis.LeuvenPrayerTimes;
const source = fs.readFileSync(require.resolve("../app.js"), "utf8");

function createApp(storage, clock, getCurrent = () => prayerTimes.getCurrent(new Date(clock.now)), android) {
  const elements = new Map();
  function element(selector) {
    if (!elements.has(selector)) {
      elements.set(selector, {
        innerHTML: "",
        handlers: {},
        attributes: {},
        classList: { add() {}, remove() {} },
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(event, handler) { this.handlers[event] = handler; },
        querySelector(childSelector) {
          if (selector === "#tasks-authorize") return { textContent: "" };
          if (selector === "#app" && childSelector === ".saved-list") {
            return { hidden: this.innerHTML.includes('<div class="saved-list" hidden>') };
          }
          return null;
        },
        querySelectorAll() { return []; },
      });
    }
    return elements.get(selector);
  }
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [clock.now])); }
    static now() { return clock.now; }
  }
  const document = {
    querySelector: element,
    addEventListener() {},
    createElement() { return {}; },
    head: { append() {} },
    visibilityState: "visible",
  };
  const localStorage = {
    getItem(key) { return storage[key] ?? null; },
    setItem(key, value) { storage[key] = value; },
  };
  const context = vm.createContext({
    document, localStorage, crypto, URL, Date: ClockDate, navigator: {},
    window: { indexedDB: { open() { return {}; } }, ZenFalahAndroid: android, addEventListener() {} },
    LeuvenPrayerTimes: {
      ...prayerTimes,
      getCurrent,
      getNextPrayer: (instant) => prayerTimes.getNextPrayer(instant || new ClockDate()),
    },
    setInterval() {}, setTimeout() {}, clearTimeout() {},
  });
  vm.runInContext(source, context);
  return {
    app: element("#app"),
    notice: element("#notice"),
    topbarNote: element("#topbar-note"),
    dialogEyebrow: element("#dialog-eyebrow"),
    intentionSubmitLabel: element("#intention-submit-label"),
    modeToggle: element("#mode-toggle"),
    value: (expression) => vm.runInContext(expression, context),
    refresh: () => vm.runInContext("refreshTransitionHour()", context),
    click: (action, id) => element("#app").handlers.click({
      target: { closest: () => ({ dataset: { action, id }, setAttribute() {} }) },
    }),
    check: (id, checked) => element("#app").handlers.change({
      target: { closest: () => ({ dataset: { intentionId: id }, checked }) },
    }),
    clickMode: () => element("#mode-toggle").handlers.click(),
  };
}

function createAndroidBridge() {
  const updates = [];
  return {
    updates,
    notificationsAvailable: () => true,
    exactAlarmsAvailable: () => true,
    syncState: (...args) => updates.push(args),
  };
}

function createImanApp(storage, clock, getCurrent) {
  const view = createApp(storage, clock, getCurrent);
  if (view.value('state.mode') !== "iman") view.clickMode();
  return view;
}

test("Standard mode is the default and hides Iman features until enabled", () => {
  const storage = {};
  const clock = { now: Date.parse("2026-01-15T11:55:00Z") };
  let view = createApp(storage, clock);
  assert.equal(view.value('state.mode'), "standard");
  assert.equal(view.value("state.intentions.length"), 0);
  assert.equal(view.modeToggle.attributes["aria-pressed"], "false");
  assert.doesNotMatch(view.app.innerHTML, /transition-banner|Keep wudu|prayer-2026/);
  assert.match(view.app.innerHTML, /To mend, to strive or to let go\?/);
  assert.match(view.app.innerHTML, /No goals to hit\. No rush\. Just you and what matters\./);

  view.value('state.intentions.push({ id: "ordinary", text: "Read a book" }); todayGoogleTasks = [{ id: "google:list:1", text: "Google task", googleTask: true, dueDate: null }]; renderHome();');
  assert.match(view.app.innerHTML, /Google task/);
  view.clickMode();
  assert.equal(view.value('state.mode'), "iman");
  assert.equal(view.modeToggle.attributes["aria-pressed"], "true");
  assert.match(view.app.innerHTML, /transition-banner/);
  assert.match(view.app.innerHTML, /Keep wudu/);
  assert.equal(view.value('state.intentions.filter((item) => item.prayerDate === "2026-01-15").length'), 5);

  view.clickMode();
  assert.equal(view.value('state.mode'), "standard");
  assert.doesNotMatch(view.app.innerHTML, /transition-banner|Keep wudu|prayer-2026/);
  assert.match(view.app.innerHTML, /Read a book/);
  assert.match(view.app.innerHTML, /Google task/);

  view = createApp(storage, clock);
  assert.equal(view.value('state.mode'), "standard");
  assert.doesNotMatch(view.app.innerHTML, /transition-banner|Keep wudu|prayer-2026/);
});

test("Iman mode uses its proposal labels without changing Standard labels", () => {
  const view = createApp({}, { now: Date.parse("2026-01-15T11:55:00Z") });
  assert.equal(view.topbarNote.textContent, "A little space to focus");
  assert.equal(view.dialogEyebrow.textContent, "A moment for what matters");
  assert.equal(view.intentionSubmitLabel.textContent, "Begin focusing");

  view.clickMode();
  assert.equal(view.topbarNote.textContent, "One duty at a time, for God alone.");
  assert.equal(view.dialogEyebrow.textContent, "For His sake?");
  assert.equal(view.intentionSubmitLabel.textContent, "Bismillāh — begin");
  assert.match(view.app.innerHTML, /For God alone: mend, grow, or entrust\?/);
  assert.match(view.app.innerHTML, /Do what is asked\. Leave the verdict to Him\./);
  assert.match(view.app.innerHTML, /Calculated for Leuven/);

  view.value('state.sessions.push({ completedAt: Date.now() }); renderHome();');
  assert.match(view.app.innerHTML, /Muḥāsaba/);
  assert.match(view.app.innerHTML, /1 moment witnessed/);
  view.value('startIntention("Write");');
  assert.match(view.app.innerHTML, /Done — ask acceptance/);
  view.click("complete");
  assert.equal(view.notice.textContent, "Alḥamdulillāh · Rabbanā taqabbal minnā");

  view.clickMode();
  assert.equal(view.topbarNote.textContent, "A little space to focus");
  assert.equal(view.dialogEyebrow.textContent, "A moment for what matters");
  assert.equal(view.intentionSubmitLabel.textContent, "Begin focusing");
  assert.match(view.app.innerHTML, /To mend, to strive or to let go\?/);
  assert.match(view.app.innerHTML, /No goals to hit\. No rush\. Just you and what matters\./);
});

test("prayer banner starts wudu, preserves completion on reload, and resets at the next prayer", () => {
  const storage = {};
  const clock = { now: Date.parse("2026-01-15T11:55:00Z") };
  let view = createImanApp(storage, clock);
  assert.match(view.app.innerHTML, /Dhuhr · 12:52 until 14:45/);
  assert.doesNotMatch(view.app.innerHTML, /sunrise/i);
  assert.equal(view.value("state.intentions.length"), 6);
  view.click("start-wudu");
  assert.equal(view.value("state.active.text"), "Keep wudu");
  view.click("complete");
  assert.match(view.app.innerHTML, /data-action="start-prayer" data-id="prayer-2026-01-15-dhuhr"/);

  view = createImanApp(storage, clock);
  assert.equal(view.value("state.completedIntentions.length"), 1);
  clock.now = Date.parse("2026-01-15T13:45:00Z");
  view.refresh();
  assert.match(view.app.innerHTML, /Asr · 14:45 until 17:04/);
  assert.equal(view.value("state.intentions.length"), 6);
  assert.equal(view.value("state.completedIntentions.length"), 0);
});

test("Fajr banner shows sunrise as its end, not separately", () => {
  const view = createImanApp({}, { now: Date.parse("2026-01-15T05:40:00Z") });
  assert.match(view.app.innerHTML, /Fajr · 06:39 until 08:37/);
  assert.doesNotMatch(view.app.innerHTML, /sunrise/i);
});

test("daily prayers can be completed early and stay complete when their window starts", () => {
  const storage = {};
  const clock = { now: Date.parse("2026-01-15T11:55:00Z") };
  let view = createImanApp(storage, clock);
  assert.match(view.app.innerHTML, /data-id="prayer-2026-01-15-fajr"[\s\S]*data-id="prayer-2026-01-15-dhuhr"[\s\S]*data-id="prayer-2026-01-15-asr"[\s\S]*data-id="prayer-2026-01-15-maghrib"[\s\S]*data-id="prayer-2026-01-15-isha"/);
  view.check("prayer-2026-01-15-asr", true);
  view.click("start-wudu");
  view.click("complete");
  assert.match(view.app.innerHTML, /data-action="start-prayer" data-id="prayer-2026-01-15-dhuhr"/);
  view.click("start-prayer", "prayer-2026-01-15-dhuhr");
  assert.equal(view.value("state.active.text"), "Dhuhr");
  view.click("complete");
  assert.match(view.app.innerHTML, /Dhuhr · Done/);

  clock.now = Date.parse("2026-01-15T13:45:00Z");
  view.refresh();
  assert.equal(view.value('state.completedIntentions.includes("prayer-2026-01-15-asr")'), true);
  assert.match(view.app.innerHTML, /data-action="start-wudu"/);
  view.click("start-wudu");
  view.click("complete");
  assert.match(view.app.innerHTML, /data-id="prayer-2026-01-15-asr" disabled/);
  assert.match(view.app.innerHTML, /Asr · Done/);
  view.click("start-prayer", "prayer-2026-01-15-asr");
  assert.equal(view.value('state.completedIntentions.includes("prayer-2026-01-15-asr")'), true);
  assert.equal(view.value("state.active"), null);

  view = createImanApp(storage, clock);
  assert.match(view.app.innerHTML, /Asr · Done/);
  assert.equal(view.value('state.intentions.filter((item) => item.prayerDate === "2026-01-15").length'), 5);
});

test("banner checkboxes complete wudu and toggle the current prayer", () => {
  const storage = {};
  const clock = { now: Date.parse("2026-01-15T11:55:00Z") };
  let view = createImanApp(storage, clock);
  const wuduId = view.value('state.intentions.find((item) => item.text === "Keep wudu").id');
  assert.match(view.app.innerHTML, new RegExp(`class="transition-banner-checkbox"[^>]*data-intention-id="${wuduId}"[^>]*aria-label="Mark as done: Keep wudu"`));
  view.check(wuduId, true);
  assert.match(view.app.innerHTML, /class="transition-banner-checkbox"[^>]*data-intention-id="prayer-2026-01-15-dhuhr"[^>]*aria-label="Mark as done: Dhuhr"/);
  view.check("prayer-2026-01-15-dhuhr", true);
  assert.match(view.app.innerHTML, /class="transition-banner-checkbox"[^>]*aria-label="Mark as not done: Dhuhr" checked/);
  assert.match(view.app.innerHTML, /data-id="prayer-2026-01-15-dhuhr" disabled/);
  view = createImanApp(storage, clock);
  assert.match(view.app.innerHTML, /Dhuhr · Done/);
  view.check("prayer-2026-01-15-dhuhr", false);
  assert.match(view.app.innerHTML, /class="transition-banner-checkbox"[^>]*aria-label="Mark as done: Dhuhr"/);
  assert.doesNotMatch(view.app.innerHTML, /data-id="prayer-2026-01-15-dhuhr" disabled/);
});

test("checking the active banner intention completes its timer", () => {
  const storage = {};
  const clock = { now: Date.parse("2026-01-15T11:55:00Z") };
  let view = createImanApp(storage, clock);
  const wuduId = view.value('state.intentions.find((item) => item.text === "Keep wudu").id');
  view.click("start-wudu");
  view = createImanApp(storage, clock);
  assert.equal(view.value("state.active.text"), "Keep wudu");
  view.check(wuduId, true);
  assert.equal(view.value("state.active"), null);
  assert.equal(view.value("state.sessions.length"), 1);
  assert.equal(view.value("state.sessions[0].intention"), "Keep wudu");
  assert.match(view.app.innerHTML, /data-action="start-prayer" data-id="prayer-2026-01-15-dhuhr"/);
  view = createApp(storage, clock);
  assert.equal(view.value("state.active"), null);
  assert.match(view.app.innerHTML, /data-action="start-prayer" data-id="prayer-2026-01-15-dhuhr"/);
});

test("checking the banner does not interrupt a different active intention", () => {
  const view = createImanApp({}, { now: Date.parse("2026-01-15T11:55:00Z") });
  view.value('startIntention("Work")');
  const wuduId = view.value('state.intentions.find((item) => item.text === "Keep wudu").id');
  view.check(wuduId, true);
  assert.equal(view.value("state.active.text"), "Work");
  assert.match(view.app.innerHTML, /class="active-view"/);
  assert.match(view.app.innerHTML, /data-action="start-prayer" data-id="prayer-2026-01-15-dhuhr"/);
});

test("Fajr remains marked as ended until Dhuhr and wudu resets take precedence", () => {
  const clock = { now: Date.parse("2026-01-15T05:40:00Z") };
  const view = createImanApp({}, clock);
  view.click("start-wudu");
  view.click("complete");
  assert.match(view.app.innerHTML, /data-action="start-prayer" data-id="prayer-2026-01-15-fajr"/);
  assert.doesNotMatch(view.app.innerHTML, /is-prayer-overdue/);
  clock.now = Date.parse("2026-01-15T07:37:00Z");
  view.refresh();
  assert.match(view.app.innerHTML, /Fajr · ended at 08:37/);
  assert.match(view.app.innerHTML, /data-action="start-prayer" data-id="prayer-2026-01-15-fajr"/);
  assert.match(view.app.innerHTML, /transition-banner is-prayer-overdue/);
  view.check("prayer-2026-01-15-fajr", true);
  assert.doesNotMatch(view.app.innerHTML, /is-prayer-overdue/);
  view.check("prayer-2026-01-15-fajr", false);
  assert.match(view.app.innerHTML, /transition-banner is-prayer-overdue/);

  view.value('getTransitionWindowKey = () => "2026-01-15-18"');
  view.refresh();
  assert.match(view.app.innerHTML, /data-action="start-wudu"/);
  clock.now = Date.parse("2026-01-15T11:52:00Z");
  view.refresh();
  assert.match(view.app.innerHTML, /Dhuhr · 12:52 until 14:45/);
  assert.doesNotMatch(view.app.innerHTML, /Fajr · ended|is-prayer-overdue/);
});

test("the banner follows Fajr completion even while Keep wudu is the action", () => {
  const storage = {};
  const clock = { now: Date.parse("2026-01-15T07:37:00Z") };
  let view = createImanApp(storage, clock);
  assert.match(view.app.innerHTML, /data-action="start-wudu"/);
  assert.match(view.app.innerHTML, /transition-banner is-prayer-overdue/);
  view.check("prayer-2026-01-15-fajr", true);
  assert.doesNotMatch(view.app.innerHTML, /is-prayer-overdue/);
  view = createImanApp(storage, clock);
  assert.match(view.app.innerHTML, /data-action="start-wudu"/);
  assert.doesNotMatch(view.app.innerHTML, /is-prayer-overdue/);
});

test("new Leuven day creates new tasks while preserving the previous Isha overnight", () => {
  const clock = { now: Date.parse("2026-01-15T22:30:00Z") };
  const view = createImanApp({}, clock);
  view.click("start-wudu");
  view.click("complete");
  view.check("prayer-2026-01-15-isha", true);
  assert.match(view.app.innerHTML, /Isha · Done/);
  clock.now = Date.parse("2026-01-15T23:30:00Z");
  view.refresh();
  assert.match(view.app.innerHTML, /data-id="prayer-2026-01-15-isha" disabled/);
  assert.equal(view.value('state.intentions.filter((item) => item.prayerDate === "2026-01-16").length'), 5);
  assert.equal(view.value('state.completedIntentions.includes("prayer-2026-01-15-isha")'), true);
  assert.equal(view.value('state.completedIntentions.includes("prayer-2026-01-16-isha")'), false);
  const savedList = view.app.innerHTML.split('<div class="saved-list"')[1];
  assert.doesNotMatch(savedList, /data-id="prayer-2026-01-15-/);
  assert.match(savedList, /data-id="prayer-2026-01-16-isha"/);
});

test("daily tasks use the Leuven date when the device is in another time zone", () => {
  const original = process.env.TZ;
  try {
    process.env.TZ = "Pacific/Honolulu";
    const view = createImanApp({}, { now: Date.parse("2026-01-15T23:30:00Z") });
    assert.equal(view.value('state.intentions.filter((item) => item.prayerDate === "2026-01-16").length'), 5);
    assert.match(view.app.innerHTML, /data-id="prayer-2026-01-16-fajr"/);
    assert.match(view.app.innerHTML, /Isha · 18:56 until 06:38/);
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test("edit icons appear only for synced tasks and use safe task links", () => {
  const view = createImanApp({}, { now: Date.parse("2026-01-15T11:55:00Z") });
  assert.doesNotMatch(view.app.innerHTML, /saved-intention-edit/);
  view.value(`todayGoogleTasks = [
    { id: "google:list:1", text: "Recurring task", googleTask: true, webViewLink: "https://tasks.google.com/task/abc?authuser=0&view=details" },
    { id: "google:list:2", text: "Old cached task", googleTask: true },
    { id: "google:list:3", text: "Unsafe task", googleTask: true, webViewLink: "javascript:alert(1)" }
  ]; renderHome();`);
  assert.match(view.app.innerHTML, /href="https:\/\/tasks\.google\.com\/task\/abc\?authuser=0&amp;view=details"[^>]*aria-label="Edit Recurring task in Google Tasks"/);
  assert.match(view.app.innerHTML, /data-action="edit-task-unavailable" aria-label="Edit Old cached task in Google Tasks"/);
  assert.match(view.app.innerHTML, /data-action="edit-task-unavailable" aria-label="Edit Unsafe task in Google Tasks"/);
  assert.doesNotMatch(view.app.innerHTML, /href="javascript:/);
  view.click("edit-task-unavailable");
  assert.match(view.notice.textContent, /Google did not provide an edit link/);
});

test("stars sort saved and Google intentions first and persist across reloads and task refreshes", () => {
  const storage = {};
  const clock = { now: Date.parse("2026-01-15T11:55:00Z") };
  let view = createImanApp(storage, clock);
  view.value(`state.intentions.push(
    { id: "local", text: "Local intention" },
    { id: "other", text: "Other intention" }
  ); todayGoogleTasks = [{ id: "google:list:1", text: "Google task", googleTask: true, dueDate: null }]; renderHome();`);
  view.check("local", true);
  view.click("toggle-star", "local");
  assert.match(view.app.innerHTML, /aria-expanded="true"/);
  assert.match(view.app.innerHTML, /<div class="saved-list">/);
  assert.match(view.app.innerHTML, /class="saved-intention-checkbox"[^>]*data-intention-id="local"[^>]*>\s*<button class="saved-intention-star"[^>]*aria-label="Unstar Local intention" aria-pressed="true"/);
  assert.ok(view.app.innerHTML.indexOf('data-id="local"') < view.app.innerHTML.indexOf('data-id="other"'));
  view.click("toggle-star", "google:list:1");
  view = createImanApp(storage, clock);
  view.value(`todayGoogleTasks = [{ id: "google:list:1", text: "Refreshed Google task", googleTask: true, dueDate: null }]; renderHome();`);
  assert.match(view.app.innerHTML, /aria-label="Unstar Refreshed Google task" aria-pressed="true"/);
  assert.ok(view.app.innerHTML.indexOf('data-id="google:list:1"') < view.app.innerHTML.indexOf('data-id="other"'));
  assert.ok(view.app.innerHTML.indexOf('data-id="local"') < view.app.innerHTML.indexOf('data-id="other"'));
  view.click("toggle-star", "local");
  assert.match(view.app.innerHTML, /aria-label="Star Local intention" aria-pressed="false"/);
  assert.ok(view.app.innerHTML.indexOf('data-id="google:list:1"') < view.app.innerHTML.indexOf('data-id="local"'));
  view = createImanApp(storage, clock);
  assert.equal(view.value('state.starredIntentions.includes("local")'), false);
  assert.equal(view.value('state.starredIntentions.includes("google:list:1")'), true);
});

test("saved intentions hide old completions and unstar them at the local day boundary", () => {
  const clock = { now: new Date(2026, 0, 15, 23, 59).getTime() };
  const storage = {};
  const view = createApp(storage, clock);
  view.value(`state.intentions.push(
    { id: "local", text: "Local task" },
    { id: "unfinished", text: "Unfinished task" }
  ); todayGoogleTasks = [{ id: "google:list:1", text: "Google task", googleTask: true, dueDate: null }];
  renderHome();`);
  view.click("toggle-saved");
  view.click("toggle-star", "local");
  view.click("toggle-star", "google:list:1");
  view.check("local", true);
  view.check("google:list:1", true);
  assert.match(view.app.innerHTML, /aria-expanded="true"/);
  assert.match(view.app.innerHTML, /Local task/);
  assert.match(view.app.innerHTML, /Google task/);
  assert.equal(view.value("state.starredIntentions.length"), 2);

  clock.now = new Date(2026, 0, 16, 0, 0).getTime();
  view.value("updateTimer()");
  assert.match(view.app.innerHTML, /aria-expanded="true"/);
  assert.doesNotMatch(view.app.innerHTML, /Local task|Google task/);
  assert.match(view.app.innerHTML, /Unfinished task/);
  assert.equal(view.value("state.starredIntentions.length"), 0);
  assert.equal(JSON.parse(storage["zenfalah-state-v1"]).starredIntentions.length, 0);
  assert.equal(view.value('state.completedIntentions.includes("local")'), true);
});

test("only three intentions can be starred until one is unstarred, including completed stars", () => {
  const clock = { now: new Date(2026, 0, 15, 12).getTime() };
  const storage = {};
  let view = createApp(storage, clock);
  view.value(`state.intentions.push(...["a", "b", "c", "d"].map((id) => ({ id, text: id }))); renderHome(true);`);
  for (const id of ["a", "b", "c"]) view.click("toggle-star", id);
  view.check("a", true);
  view.click("toggle-star", "d");
  assert.match(view.notice.textContent, /up to three/);
  assert.equal(view.value('state.starredIntentions.includes("d")'), false);
  assert.match(view.app.innerHTML, /aria-expanded="true"/);
  view = createApp(storage, clock);
  view.click("toggle-star", "a");
  view.click("toggle-star", "d");
  assert.equal(view.value("state.starredIntentions.length"), 3);
  assert.equal(view.value('state.starredIntentions.includes("d")'), true);
});

test("saved list remains open through management and refreshes but closes when focus starts", async () => {
  const view = createApp({}, { now: new Date(2026, 0, 15, 12).getTime() });
  view.value(`state.intentions.push({ id: "local", text: "Local task" }); renderHome();`);
  view.click("toggle-saved");
  view.check("local", true);
  assert.match(view.app.innerHTML, /aria-expanded="true"/);
  view.check("local", false);
  view.click("edit-task-unavailable");
  assert.match(view.app.innerHTML, /aria-expanded="true"/);
  view.value(`listAllGooglePages = async () => []; cacheDueTasks = async () => {};`);
  await view.value("syncDueGoogleTasks()");
  assert.match(view.app.innerHTML, /aria-expanded="true"/);
  view.click("start-saved", "local");
  assert.match(view.app.innerHTML, /class="active-view"/);
  view.click("reset");
  assert.match(view.app.innerHTML, /aria-expanded="false"/);
});

test("sync hides remote tasks completed before today without hiding today's completions", async () => {
  const clock = { now: new Date(2026, 0, 15, 12).getTime() };
  const view = createApp({}, clock);
  const old = new Date(2026, 0, 14, 12).toISOString();
  const today = new Date(2026, 0, 15, 1).toISOString();
  view.value(`
    listAllGooglePages = async (url) => String(url).includes("/users/@me/lists")
      ? [{ id: "list" }]
      : [
        { id: "old", title: "Old completion", status: "completed", completed: "${old}" },
        { id: "today", title: "Today completion", status: "completed", completed: "${today}" },
        { id: "open", title: "Open task", status: "needsAction" }
      ];
    cacheDueTasks = async () => {};
  `);
  await view.value("syncDueGoogleTasks()");
  assert.doesNotMatch(view.app.innerHTML, /Old completion/);
  assert.match(view.app.innerHTML, /Today completion/);
  assert.match(view.app.innerHTML, /Open task/);
});

test("sync preserves Google's task web link in the cache and edit button", async () => {
  const view = createImanApp({}, { now: Date.parse("2026-01-15T11:55:00Z") });
  view.value(`
    listAllGooglePages = async (url) => String(url).includes("/users/@me/lists")
      ? [{ id: "list" }]
      : [{ id: "task", title: "Synced task", status: "needsAction", webViewLink: "https://tasks.google.com/task/abc" }];
    cacheDueTasks = async (tasks) => { globalThis.testCachedTasks = tasks; };
  `);
  await view.value("syncDueGoogleTasks()");
  assert.match(view.value("tasksStatus.textContent"), /^Synced /);
  assert.equal(view.value("testCachedTasks[0].webViewLink"), "https://tasks.google.com/task/abc");
  assert.match(view.app.innerHTML, /href="https:\/\/tasks\.google\.com\/task\/abc"[^>]*aria-label="Edit Synced task in Google Tasks"/);
});

test("calculation failures are reported without breaking the transition banner", () => {
  const view = createImanApp({}, { now: Date.parse("2026-01-15T11:55:00Z") }, () => {
    throw new Error("Calculation failed");
  });
  assert.match(view.notice.textContent, /Prayer times are unavailable/);
  view.value('getTransitionWindowKey = () => "2026-01-15-06"');
  view.refresh();
  assert.match(view.app.innerHTML, /6 AM transition hour/);
  assert.match(view.app.innerHTML, /Keep wudu/);
});

test("idle time and legacy break deadlines never display a reminder in the PWA or Android app", () => {
  for (const android of [undefined, createAndroidBridge()]) {
    const clock = { now: Date.parse("2026-01-15T11:55:00Z") };
    const storage = {
      "zenfalah-state-v1": JSON.stringify({
        lastInteractionAt: clock.now, breakUntil: clock.now + 15 * 60_000, driftTaps: 1,
      }),
    };
    const view = createApp(storage, clock, undefined, android);
    const home = view.app.innerHTML;
    assert.doesNotMatch(home, /ambient-cue|data-action="break-|Take a break|Gentle reminder/);
    if (android) assert.deepEqual(android.updates.at(-1), [0, clock.now, "standard", 0]);

    clock.now += 45 * 60_000;
    view.value("updateTimer()");
    assert.equal(view.app.innerHTML, home);
    assert.ok(!view.notice.textContent);
  }
});

test("Android receives the running timer across reload and a fresh idle time on reset or completion", () => {
  const clock = { now: Date.parse("2026-01-15T11:55:00Z") };
  const storage = {};
  const android = createAndroidBridge();
  let view = createApp(storage, clock, undefined, android);
  view.value('startIntention("Read")');
  const startedAt = clock.now;
  assert.deepEqual(android.updates.at(-1), [startedAt, startedAt, "standard", 0]);

  clock.now += 2 * 60 * 60_000 + 1_000;
  android.updates.length = 0;
  view = createApp(storage, clock, undefined, android);
  view.value("updateTimer()");
  assert.equal(view.value('document.querySelector("#timer-value").textContent'), "02:00:01");
  assert.doesNotMatch(view.app.innerHTML, /ambient-cue|data-action="break-|Take a break|running a while/);
  assert.ok(!view.notice.textContent);
  assert.ok(android.updates.length > 0 && android.updates.every(([start]) => start === startedAt));

  view.click("reset");
  assert.deepEqual(android.updates.at(-1), [0, clock.now, "standard", 0]);
  view.value('startIntention("Read")');
  clock.now += 60_000;
  view.click("complete");
  assert.deepEqual(android.updates.at(-1), [0, clock.now, "standard", 0]);
});

test("Android permission controls are available only when needed and the timer is off", () => {
  const clock = { now: Date.parse("2026-01-15T11:55:00Z") };
  const android = createAndroidBridge();
  android.notificationsAvailable = () => false;
  android.exactAlarmsAvailable = () => false;
  android.requestNotificationPermission = () => { android.notificationsAvailable = () => true; };
  const view = createApp({}, clock, undefined, android);
  assert.equal(view.value("notificationSettings.hidden"), false);
  assert.equal(view.value("exactAlarmSettings.hidden"), false);
  view.value('startIntention("Read")');
  assert.equal(view.value("notificationSettings.hidden"), true);
  assert.equal(view.value("exactAlarmSettings.hidden"), true);
  view.click("reset");
  clock.now += 45 * 60_000;
  view.value("notificationSettings.handlers.click(); window.refreshAndroidSettings()");
  assert.equal(android.updates.at(-1)[1], clock.now);
  assert.equal(view.value("notificationSettings.hidden"), true);
  assert.equal(view.value("exactAlarmSettings.hidden"), false);
});

test("automatic prayer transitions update Android's next prayer without resetting the inactivity deadline", () => {
  const clock = { now: Date.parse("2026-01-15T11:55:00Z") };
  const android = createAndroidBridge();
  const view = createApp({}, clock, undefined, android);
  view.clickMode();
  const lastInteraction = clock.now;
  clock.now = Date.parse("2026-01-15T13:45:00Z");
  view.refresh();
  const nextPrayer = prayerTimes.getNextPrayer(new Date(clock.now)).time.getTime();
  assert.deepEqual(android.updates.at(-1), [0, lastInteraction, "iman", nextPrayer]);
  assert.match(view.app.innerHTML, /Asr · 14:45 until 17:04/);
  assert.doesNotMatch(view.app.innerHTML, /ambient-cue|Until next prayer/);
});

test("backup restore brings back local intentions and cached Google tasks", () => {
  const storage = {};
  const view = createApp(storage, { now: Date.parse("2026-01-15T11:55:00Z") });
  view.value("cacheDueTasks = async () => {}");
  const backup = JSON.stringify({
    version: 1,
    state: {
      mode: "standard",
      intentions: [{ id: "local-1", text: "Read a book" }],
      sessions: [],
    },
    googleTasks: [{ id: "google:list:1", text: "Review notes", googleTask: true }],
  });

  view.value(`importBackupContents(${JSON.stringify(backup)})`);

  assert.equal(view.value('state.intentions[0].text'), "Read a book");
  assert.equal(view.value('todayGoogleTasks[0].text'), "Review notes");
  assert.equal(JSON.parse(storage["zenfalah-state-v1"]).intentions[0].id, "local-1");
  assert.match(view.notice.textContent, /restored on this device/);
});
