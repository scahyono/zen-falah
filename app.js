const STORAGE_KEY = "zenfalah-state-v1";

const app = document.querySelector("#app");
const dialog = document.querySelector("#intention-dialog");
const form = document.querySelector("#intention-form");
const input = document.querySelector("#intention-input");
const notice = document.querySelector("#notice");
const topbarNote = document.querySelector("#topbar-note");
const dialogEyebrow = document.querySelector("#dialog-eyebrow");
const intentionSubmitLabel = document.querySelector("#intention-submit-label");
const modeToggle = document.querySelector("#mode-toggle");
const musicToggle = document.querySelector("#music-toggle");
const tasksConnect = document.querySelector("#tasks-connect");
const tasksDialog = document.querySelector("#tasks-dialog");
const tasksAuthorize = document.querySelector("#tasks-authorize");
const tasksStatus = document.querySelector("#tasks-status");
const backupExport = document.querySelector("#backup-export");
const backupImport = document.querySelector("#backup-import");
const backupFile = document.querySelector("#backup-file");
const notificationSettings = document.querySelector("#notification-settings");
const exactAlarmSettings = document.querySelector("#exact-alarm-settings");
const GOOGLE_CLIENT_ID = "831114780318-ni18da68o1qg5p62o8mu0b8l85468r9p.apps.googleusercontent.com";
const GOOGLE_TASKS_SCOPE = "https://www.googleapis.com/auth/tasks";
const TASKS_DB_NAME = "zenfalah-google-tasks";
const TASKS_STORE_NAME = "dailyTasks";
const DAILY_PRAYERS = ["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"];
const MAX_STARRED_INTENTIONS = 3;
const afrobeatLoop = {
  bpm: 100,
  steps: 16,
  kick: [0, 5, 8, 11, 14],
  clap: [2, 6, 10, 14],
  shaker: [1, 3, 5, 7, 9, 11, 13, 15],
  bass: [
    [0, 110], [3, 110], [6, 130.81], [8, 98], [11, 98], [14, 146.83],
  ],
  chords: [
    [2, [220, 261.63, 329.63]],
    [7, [220, 261.63, 329.63]],
    [10, [196, 246.94, 293.66]],
    [15, [196, 246.94, 293.66]],
  ],
};

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    const completionChanges = saved.completionChanges && typeof saved.completionChanges === "object"
      ? Object.fromEntries(Object.entries(saved.completionChanges).filter(([, change]) =>
          change && typeof change.done === "boolean" && typeof change.changedAt === "number"
        ))
      : {};
    const completedIntentions = Array.isArray(saved.completedIntentions)
      ? [...new Set(saved.completedIntentions.filter((id) => typeof id === "string"))]
      : [];
    completedIntentions.forEach((id) => {
      if (!completionChanges[id]) completionChanges[id] = { done: true, changedAt: Date.now() };
    });
    return {
      mode: saved.mode === "iman" ? "iman" : "standard",
      intentions: Array.isArray(saved.intentions) ? saved.intentions.filter((item) => item && typeof item.id === "string" && typeof item.text === "string") : [],
      completedIntentions,
      starredIntentions: Array.isArray(saved.starredIntentions)
        ? [...new Set(saved.starredIntentions.filter((id) => typeof id === "string"))]
        : [],
      completionChanges,
      sessions: Array.isArray(saved.sessions) ? saved.sessions.filter((item) => item && typeof item.completedAt === "number") : [],
      active: saved.active && typeof saved.active.text === "string" && typeof saved.active.startedAt === "number" ? saved.active : null,
      lastInteractionAt: typeof saved.lastInteractionAt === "number" ? saved.lastInteractionAt : Date.now(),
      transitionWindows: saved.transitionWindows && typeof saved.transitionWindows === "object" && !Array.isArray(saved.transitionWindows)
        ? saved.transitionWindows
        : {},
    };
  } catch {
    showNotice("Your saved focus data could not be read on this device.");
    return { mode: "standard", intentions: [], completedIntentions: [], starredIntentions: [], completionChanges: {}, sessions: [], active: null, lastInteractionAt: Date.now(), transitionWindows: {} };
  }
}

let noticeTimeout;
let state = loadState();
let wakeLockSentinel = null;
let wakeLockRequest = null;
let wakeLockNoticeShown = false;
let audioContext = null;
let musicNodes = [];
let musicLoopTimer = null;
let googleTokenClient = null;
let googleTasksAccessToken = null;
let googleIdentityScriptPromise = null;
let todayGoogleTasks = [];
let savedListIsOpen = false;
let currentLocalDate = getLocalDateKey();
let renderedTransitionWindow = null;
let renderedPrayer = null;
let renderedPrayerSchedule = null;
let renderedPrayerDate = null;
let renderedBannerKey = null;
let prayerCalculationFailed = false;
let nextPrayerAt = 0;

function saveState(interaction = true) {
  if (interaction) state.lastInteractionAt = Date.now();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    showNotice("Your browser could not save this update. Check your device storage settings.");
  }
  syncAndroidState();
}

function syncAndroidState() {
  if (!window.ZenFalahAndroid) return;
  window.ZenFalahAndroid.syncState(
    state.active ? Math.max(1, state.active.startedAt) : 0,
    state.lastInteractionAt,
    state.mode,
    state.mode === "iman" ? nextPrayerAt : 0,
  );
}

function refreshAndroidSettings() {
  const android = window.ZenFalahAndroid;
  if (!android) return;
  notificationSettings.hidden = Boolean(state.active) || android.notificationsAvailable();
  exactAlarmSettings.hidden = Boolean(state.active) || android.exactAlarmsAvailable();
}

if (window.ZenFalahAndroid) {
  notificationSettings.addEventListener("click", () => {
    saveState();
    window.ZenFalahAndroid.requestNotificationPermission();
  });
  exactAlarmSettings.addEventListener("click", () => {
    saveState();
    window.ZenFalahAndroid.openExactAlarmSettings();
  });
  window.refreshAndroidSettings = refreshAndroidSettings;
}
window.handleAndroidPageError = showNotice;

function makeBackup(tasks = todayGoogleTasks) {
  return JSON.stringify({
    version: 1,
    exportedAt: new Date().toISOString(),
    state,
    googleTasks: tasks,
  }, null, 2);
}

function importBackupContents(contents) {
  let backup;
  try {
    backup = JSON.parse(contents);
  } catch {
    showNotice("That file is not valid ZenFalah backup JSON.");
    return;
  }
  if (!backup || backup.version !== 1 || !backup.state
      || !Array.isArray(backup.state.intentions) || !Array.isArray(backup.state.sessions)) {
    showNotice("That file is not a supported ZenFalah backup.");
    return;
  }
  const tasks = Array.isArray(backup.googleTasks)
    ? backup.googleTasks.filter((task) => task && typeof task.id === "string"
      && typeof task.text === "string" && task.googleTask === true)
    : [];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(backup.state));
  } catch {
    showNotice("This device could not restore the backup. Check its storage settings.");
    return;
  }
  state = loadState();
  state.lastInteractionAt = Date.now();
  todayGoogleTasks = tasks;
  cacheDueTasks(tasks, getLocalDateKey()).catch((error) => showNotice(error.message));
  updateModeToggle();
  renderedBannerKey = null;
  if (state.mode === "iman") refreshTransitionHour();
  else {
    renderedTransitionWindow = null;
    renderedPrayer = null;
    renderedPrayerSchedule = null;
    renderedPrayerDate = null;
    if (state.active) renderActive();
    else renderHome();
  }
  saveState();
  showNotice("Your ZenFalah data was restored on this device.");
}

backupExport.addEventListener("click", async () => {
  saveState();
  try {
    const tasks = await getCachedTodayTasks();
    const backup = makeBackup(tasks);
    if (window.ZenFalahAndroid) {
      window.ZenFalahAndroid.saveBackup(backup);
      return;
    }
    const url = URL.createObjectURL(new Blob([backup], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `zenfalah-backup-${getLocalDateKey()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showNotice("Your private backup was downloaded to this device.");
  } catch (error) {
    showNotice(error.message || "ZenFalah could not create a backup.");
  }
});

backupImport.addEventListener("click", () => {
  saveState();
  if (window.ZenFalahAndroid) window.ZenFalahAndroid.openBackupPicker();
  else backupFile.click();
});

backupFile.addEventListener("change", async () => {
  const file = backupFile.files?.[0];
  if (!file) return;
  try {
    importBackupContents(await file.text());
  } catch (error) {
    showNotice(error.message || "ZenFalah could not read that backup.");
  } finally {
    backupFile.value = "";
  }
});

window.handleAndroidBackupImport = importBackupContents;
function setIntentionCompletion(id, done, changedAt = Date.now()) {
  if (!state.completionChanges) state.completionChanges = {};
  state.completionChanges[id] = { done, changedAt };
  state.completedIntentions = done
    ? [...new Set([...state.completedIntentions, id])]
    : state.completedIntentions.filter((completedId) => completedId !== id);
  saveState(false);
}

function getGoogleTimestamp(task) {
  const timestamp = task.completed || task.updated;
  const milliseconds = typeof timestamp === "string" ? Date.parse(timestamp) : 0;
  return Number.isFinite(milliseconds) ? milliseconds : 0;
}

function showNotice(message) {
  notice.textContent = message;
  notice.classList.add("is-visible");
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => notice.classList.remove("is-visible"), 3600);
}

function setTasksStatus(message) {
  tasksStatus.textContent = message;
}

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getTransitionWindowKey(date = new Date()) {
  const hour = date.getHours();
  if (hour !== 6 && hour !== 18) return null;
  return `${getLocalDateKey(date)}-${String(hour).padStart(2, "0")}`;
}

function ensureTransitionIntention(windowKey) {
  if (state.transitionWindows[windowKey]) return;
  const text = "Keep wudu";
  let intention = state.intentions.find((item) => item.text.toLowerCase() === text.toLowerCase());
  if (!intention) {
    intention = { id: crypto.randomUUID(), text, createdAt: Date.now() };
    state.intentions.push(intention);
  }
  state.completedIntentions = state.completedIntentions.filter((id) => id !== intention.id);
  state.completionChanges[intention.id] = { done: false, changedAt: Date.now() };
  state.transitionWindows[windowKey] = true;
  saveState(false);
}

function ensureDailyPrayer(dateKey, name) {
  const id = `prayer-${dateKey}-${name.toLowerCase()}`;
  if (state.intentions.some((item) => item.id === id)) return false;
  state.intentions.push({ id, text: name, createdAt: Date.now(), dueDate: dateKey, prayerDate: dateKey });
  return true;
}

function refreshTransitionHour() {
  if (state.mode !== "iman") return;
  const windowKey = getTransitionWindowKey();
  let schedule;
  try {
    if (!globalThis.LeuvenPrayerTimes) throw new Error("Prayer-time library is unavailable.");
    schedule = LeuvenPrayerTimes.getCurrent();
    nextPrayerAt = window.ZenFalahAndroid ? LeuvenPrayerTimes.getNextPrayer().time.getTime() : 0;
    prayerCalculationFailed = false;
  } catch (error) {
    if (!prayerCalculationFailed) {
      console.error("Could not calculate prayer times:", error);
      showNotice("Prayer times are unavailable. Reload the app to try again.");
      prayerCalculationFailed = true;
    }
    schedule = null;
    nextPrayerAt = 0;
  }
  const prayer = schedule?.prayer || schedule?.lastPrayer || null;
  const bannerKey = `${windowKey}|${prayer?.key}|${prayer?.ended}|${prayer?.end.getTime()}|${schedule?.dateKey}|${schedule?.method}`;
  if (bannerKey === renderedBannerKey) return;
  if (schedule) {
    let added = false;
    for (const name of [...DAILY_PRAYERS].reverse()) added = ensureDailyPrayer(schedule.dateKey, name) || added;
    if (prayer) added = ensureDailyPrayer(prayer.dateKey, prayer.name) || added;
    if (added) saveState(false);
    renderedPrayerDate = schedule.dateKey;
  }
  if (windowKey) ensureTransitionIntention(windowKey);
  if (prayer) ensureTransitionIntention(prayer.key);
  renderedTransitionWindow = windowKey;
  renderedPrayer = prayer;
  renderedPrayerSchedule = schedule;
  renderedBannerKey = bannerKey;
  syncAndroidState();
  if (state.active) renderActive();
  else renderHome();
}

function openTasksDatabase() {
  if (!("indexedDB" in window)) {
    return Promise.reject(new Error("This browser does not support local task storage."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(TASKS_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(TASKS_STORE_NAME)) {
        request.result.createObjectStore(TASKS_STORE_NAME, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open local task storage."));
    request.onblocked = () => reject(new Error("Local task storage is blocked by another tab. Close other Zenfalah tabs and try again."));
  });
}

async function getCachedTodayTasks() {
  const today = getLocalDateKey();
  const db = await openTasksDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TASKS_STORE_NAME, "readonly");
    const request = transaction.objectStore(TASKS_STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result.filter((task) => task.dueDate === null || task.dueDate <= today));
    request.onerror = () => reject(request.error || new Error("Could not read cached tasks."));
    transaction.oncomplete = () => db.close();
    transaction.onerror = () => {
      db.close();
      reject(transaction.error || new Error("Could not read cached tasks."));
    };
  });
}

async function cacheDueTasks(tasks, syncDate) {
  const db = await openTasksDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TASKS_STORE_NAME, "readwrite");
    const store = transaction.objectStore(TASKS_STORE_NAME);
    store.clear();
    tasks.forEach((task) => {
      store.put({ ...task, syncedAt: syncDate, key: `${task.taskListId}:${task.id}` });
    });
    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onerror = () => {
      db.close();
      reject(transaction.error || new Error("Could not cache due tasks."));
    };
    transaction.onabort = () => {
      db.close();
      reject(transaction.error || new Error("Could not cache due tasks."));
    };
  });
}

function showCachedTodayTasks() {
  getCachedTodayTasks().then((tasks) => {
    todayGoogleTasks = tasks;
    if (!state.active) renderHome();
  }).catch((error) => {
    showNotice(error.message);
  });
}

function handleGoogleTokenResponse(response) {
  tasksAuthorize.disabled = false;
  tasksAuthorize.querySelector("span").textContent = "Sync overdue and today’s tasks";

  if (response.error || !response.access_token) {
    setTasksStatus(response.error_description || "Google authorization was not completed. You can try again.");
    return;
  }

  googleTasksAccessToken = response.access_token;
  setTasksStatus("Syncing overdue and today’s tasks…");
  syncDueGoogleTasks();
}

function loadGoogleIdentityServices() {
  if (googleIdentityScriptPromise) return googleIdentityScriptPromise;
  if (window.ZenFalahAndroid) {
    tasksAuthorize.disabled = false;
    tasksAuthorize.querySelector("span").textContent = "Sync overdue and today’s tasks";
    setTasksStatus("Connect your Google account to sync overdue and today’s tasks.");
    googleIdentityScriptPromise = Promise.resolve();
    return googleIdentityScriptPromise;
  }
  googleIdentityScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => {
      if (!window.google?.accounts?.oauth2) {
        reject(new Error("Google Identity Services did not initialize."));
        return;
      }
      googleTokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: GOOGLE_TASKS_SCOPE,
        callback: handleGoogleTokenResponse,
        error_callback: (error) => {
          tasksAuthorize.disabled = false;
          tasksAuthorize.querySelector("span").textContent = "Sync overdue and today’s tasks";
          setTasksStatus(error.message || "Google sign-in could not open. Check popup settings and try again.");
        },
      });
      tasksAuthorize.disabled = false;
      tasksAuthorize.querySelector("span").textContent = "Sync overdue and today’s tasks";
      resolve();
    };
    script.onerror = () => reject(new Error("Google sign-in could not be loaded."));
    document.head.append(script);
  }).catch((error) => {
    tasksAuthorize.disabled = true;
    setTasksStatus(`${error.message} Check your internet connection and reload.`);
  });
  return googleIdentityScriptPromise;
}

async function listAllGooglePages(url) {
  const items = [];
  let pageToken;

  do {
    const pageUrl = new URL(url);
    pageUrl.searchParams.set("maxResults", "100");
    if (pageToken) pageUrl.searchParams.set("pageToken", pageToken);

    const response = await fetch(pageUrl, {
      headers: { Authorization: `Bearer ${googleTasksAccessToken}` },
    });
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 401) googleTasksAccessToken = null;
      throw new Error(result.error?.message || "Google Tasks could not return today’s tasks.");
    }
    items.push(...(result.items || []));
    pageToken = result.nextPageToken;
  } while (pageToken);
  return items;
}

function getAllDayDueDate(due) {
  const match = typeof due === "string"
    ? due.match(/^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.0+)?(?:Z|\+00:00)$/)
    : null;
  return match ? match[1] : null;
}

async function patchGoogleTaskCompletion(task, done) {
  if (!googleTasksAccessToken || !task.taskListId || !task.googleTaskId) return false;
  const url = `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(task.taskListId)}/tasks/${encodeURIComponent(task.googleTaskId)}`;
  const response = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${googleTasksAccessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ status: done ? "completed" : "needsAction" }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    if (response.status === 401) googleTasksAccessToken = null;
    throw new Error(result.error?.message || "Google Tasks could not update completion status.");
  }
  return true;
}

async function syncGoogleTaskCompletion(id, done) {
  if (!googleTasksAccessToken || !id.startsWith("google:")) return;
  const task = todayGoogleTasks.find((item) => item.id === id);
  if (!task) return;
  try {
    await patchGoogleTaskCompletion(task, done);
  } catch (error) {
    showNotice(error.message);
  }
}

async function syncDueGoogleTasks() {
  const today = getLocalDateKey();
  const reconciliationPromises = [];
  tasksAuthorize.disabled = true;
  tasksAuthorize.querySelector("span").textContent = "Syncing…";

  try {
    const taskLists = await listAllGooglePages("https://tasks.googleapis.com/tasks/v1/users/@me/lists");
    const tasks = [];
    for (const taskList of taskLists) {
      const url = new URL(`https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskList.id)}/tasks`);
      url.searchParams.set("showCompleted", "true");
      url.searchParams.set("showDeleted", "false");
      url.searchParams.set("showHidden", "false");
      const taskItems = await listAllGooglePages(url);
      taskItems.forEach((task) => {
        const dueDate = task.due ? getAllDayDueDate(task.due) : null;
        if ((task.due && !dueDate) || (dueDate && dueDate > today)) return;
        const id = `google:${taskList.id}:${task.id}`;
        const remoteDone = task.status === "completed";
        const remoteChangedAt = getGoogleTimestamp(task);
        const localChange = state.completionChanges[id];

        if (localChange && localChange.changedAt >= remoteChangedAt) {
          if (remoteDone !== localChange.done) {
            reconciliationPromises.push(patchGoogleTaskCompletion({
              taskListId: taskList.id,
              googleTaskId: task.id,
            }, localChange.done));
          }
        } else {
          setIntentionCompletion(id, remoteDone, remoteChangedAt);
        }

        tasks.push({
          id,
          taskListId: taskList.id,
          googleTaskId: task.id,
          text: task.title || "Untitled task",
          notes: task.notes || "",
          dueDate,
          googleTask: true,
          status: task.status,
          updated: task.updated || "",
          completed: task.completed || "",
          webViewLink: task.webViewLink,
        });
      });
    }
    await Promise.all(reconciliationPromises);
    await cacheDueTasks(tasks, today);
    todayGoogleTasks = tasks;
    if (!state.active) renderHome();
    const overdueCount = tasks.filter((task) => task.dueDate < today).length;
    const todayCount = tasks.filter((task) => task.dueDate === today).length;
    const unscheduledCount = tasks.filter((task) => task.dueDate === null).length;
    const completedCount = tasks.filter((task) => task.status === "completed").length;
    setTasksStatus(tasks.length
      ? `Synced ${tasks.length} tasks (${completedCount} completed, ${overdueCount} overdue, ${todayCount} due today, ${unscheduledCount} without a due date). Find them under “Choose a saved intention”.`
      : "No overdue, due-today, or undated tasks found.");
    tasksAuthorize.querySelector("span").textContent = "Sync overdue and today’s tasks";
  } catch (error) {
    setTasksStatus(`${error.message} Reconnect and try again.`);
    tasksAuthorize.querySelector("span").textContent = "Retry sync";
  } finally {
    tasksAuthorize.disabled = false;
  }
}

tasksConnect.addEventListener("click", () => {
  saveState();
  tasksDialog.showModal();
  setTasksStatus("Sync unfinished overdue all-day tasks, tasks due today, and tasks without a due date into your saved intentions. Future and timed tasks are excluded.");
});

tasksAuthorize.addEventListener("click", () => {
  saveState();
  if (window.ZenFalahAndroid) {
    tasksAuthorize.disabled = true;
    tasksAuthorize.querySelector("span").textContent = "Connecting…";
    setTasksStatus("Waiting for Google authorization…");
    window.ZenFalahAndroid.requestGoogleTasksAuthorization();
    return;
  }
  if (!googleTokenClient) return;
  tasksAuthorize.disabled = true;
  tasksAuthorize.querySelector("span").textContent = "Connecting…";
  setTasksStatus("Waiting for Google authorization…");
  googleTokenClient.requestAccessToken();
});

tasksDialog.addEventListener("click", (event) => {
  if (event.target.closest("[data-close-tasks]")) tasksDialog.close();
});

loadGoogleIdentityServices();
showCachedTodayTasks();

window.handleAndroidGoogleTasksToken = (accessToken) => {
  googleTasksAccessToken = accessToken;
  syncDueGoogleTasks();
};

window.handleAndroidGoogleTasksError = (message) => {
  tasksAuthorize.disabled = false;
  tasksAuthorize.querySelector("span").textContent = "Retry sync";
  setTasksStatus(message || "Google authorization was not completed. You can try again.");
};

function showWakeLockFallback() {
  if (wakeLockNoticeShown) return;
  wakeLockNoticeShown = true;
  showNotice("This browser can’t keep the screen awake. Adjust your device’s screen timeout to keep focusing.");
}

function requestScreenWakeLock() {
  if (window.ZenFalahAndroid || !state.active || document.visibilityState !== "visible") return Promise.resolve();
  if (!("wakeLock" in navigator)) {
    showWakeLockFallback();
    return Promise.resolve();
  }
  if (wakeLockSentinel && !wakeLockSentinel.released) return Promise.resolve();
  if (wakeLockRequest) return wakeLockRequest;

  wakeLockRequest = navigator.wakeLock.request("screen")
    .then((sentinel) => {
      if (!state.active || document.visibilityState !== "visible") {
        return sentinel.release();
      }
      wakeLockSentinel = sentinel;
      sentinel.addEventListener("release", () => {
        if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
        if (state.active && document.visibilityState === "visible") requestScreenWakeLock();
      }, { once: true });
    })
    .catch(showWakeLockFallback)
    .finally(() => {
      wakeLockRequest = null;
    });

  return wakeLockRequest;
}

function releaseScreenWakeLock() {
  const sentinel = wakeLockSentinel;
  wakeLockSentinel = null;
  if (sentinel && !sentinel.released) {
    sentinel.release().catch(() => showNotice("The screen wake lock could not be released."));
  }
}

function updateMusicButton(isPlaying) {
  musicToggle.setAttribute("aria-pressed", String(isPlaying));
  musicToggle.setAttribute("aria-label", isPlaying ? "Stop the Afrobeat loop" : "Play the Afrobeat loop");
  musicToggle.title = isPlaying ? "Stop the Afrobeat loop" : "Play the Afrobeat loop";
  musicToggle.innerHTML = `<span aria-hidden="true">${isPlaying ? "⏹️" : "🎵"}</span>`;
}

function playTone(context, master, frequency, startAt, duration, peak, type = "sine") {
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  envelope.gain.setValueAtTime(0.0001, startAt);
  envelope.gain.exponentialRampToValueAtTime(peak, startAt + 0.012);
  envelope.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  oscillator.connect(envelope);
  envelope.connect(master);
  oscillator.start(startAt);
  oscillator.stop(startAt + duration + 0.01);
}

function playNoiseHit(context, master, noiseBuffer, startAt, cutoff, peak, duration) {
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const envelope = context.createGain();
  source.buffer = noiseBuffer;
  filter.type = "highpass";
  filter.frequency.value = cutoff;
  envelope.gain.setValueAtTime(peak, startAt);
  envelope.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  source.connect(filter);
  filter.connect(envelope);
  envelope.connect(master);
  source.start(startAt);
  source.stop(startAt + duration + 0.01);
}

function playKick(context, master, startAt) {
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(125, startAt);
  oscillator.frequency.exponentialRampToValueAtTime(48, startAt + 0.13);
  envelope.gain.setValueAtTime(0.0001, startAt);
  envelope.gain.exponentialRampToValueAtTime(0.75, startAt + 0.012);
  envelope.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.22);
  oscillator.connect(envelope);
  envelope.connect(master);
  oscillator.start(startAt);
  oscillator.stop(startAt + 0.24);
}

function createNoiseBuffer(context) {
  const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = Math.random() * 2 - 1;
  }
  return buffer;
}

function playAfrobeatLoop(context, master, noiseBuffer) {
  const stepDuration = 60 / afrobeatLoop.bpm / 2;
  const loopStart = context.currentTime + 0.1;

  afrobeatLoop.kick.forEach((step) => playKick(context, master, loopStart + step * stepDuration));
  afrobeatLoop.clap.forEach((step) => {
    playNoiseHit(context, master, noiseBuffer, loopStart + step * stepDuration, 1200, 0.26, 0.14);
  });
  afrobeatLoop.shaker.forEach((step) => {
    playNoiseHit(context, master, noiseBuffer, loopStart + step * stepDuration, 6500, 0.09, 0.045);
  });
  afrobeatLoop.bass.forEach(([step, frequency]) => {
    playTone(context, master, frequency, loopStart + step * stepDuration, 0.25, 0.46, "triangle");
  });
  afrobeatLoop.chords.forEach(([step, frequencies]) => {
    frequencies.forEach((frequency) => {
      playTone(context, master, frequency, loopStart + step * stepDuration, 0.18, 0.12, "triangle");
    });
  });
}

async function startChillMusic() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) {
    showNotice("This browser does not support background music.");
    return;
  }

  try {
    const context = new AudioContext();
    audioContext = context;
    await context.resume();

    const master = context.createGain();
    master.gain.setValueAtTime(0, context.currentTime);
    master.gain.setTargetAtTime(0.15, context.currentTime, 2.5);
    master.connect(context.destination);
    musicNodes = [master];

    const noiseBuffer = createNoiseBuffer(context);
    const loopDuration = afrobeatLoop.steps * (60 / afrobeatLoop.bpm / 2);
    playAfrobeatLoop(context, master, noiseBuffer);
    musicLoopTimer = setInterval(() => playAfrobeatLoop(context, master, noiseBuffer), loopDuration * 1000);
    updateMusicButton(true);
    showNotice("Playing an original, syncopated Afrobeat-inspired loop.");
  } catch {
    stopChillMusic();
    showNotice("Chill music could not start. Try again from the play button.");
  }
}

function stopChillMusic() {
  clearInterval(musicLoopTimer);
  musicLoopTimer = null;

  const context = audioContext;
  const nodes = musicNodes;
  audioContext = null;
  musicNodes = [];
  updateMusicButton(false);
  if (!context) return;

  const master = nodes[0];
  if (master && context.state !== "closed") {
    master.gain.setTargetAtTime(0, context.currentTime, 0.25);
    setTimeout(() => {
      nodes.slice(1).forEach((node) => {
        try {
          node.stop?.();
        } catch {
          // Oscillators may already have stopped.
        }
      });
      if (context.state !== "closed") context.close().catch(() => showNotice("Chill music could not stop cleanly."));
    }, 1000);
  } else if (context.state !== "closed") {
    context.close().catch(() => showNotice("Chill music could not stop cleanly."));
  }
}

musicToggle.addEventListener("click", () => {
  if (audioContext) stopChillMusic();
  else startChillMusic();
});

function updateModeToggle() {
  const imanMode = state.mode === "iman";
  modeToggle.setAttribute("aria-pressed", String(imanMode));
  modeToggle.setAttribute("aria-label", `Switch to ${imanMode ? "Standard" : "Iman"} mode`);
  modeToggle.title = `Switch to ${imanMode ? "Standard" : "Iman"} mode`;
  topbarNote.textContent = imanMode ? "One duty at a time, for God alone." : "A little space to focus";
  dialogEyebrow.textContent = imanMode ? "For His sake?" : "A moment for what matters";
  intentionSubmitLabel.textContent = imanMode ? "Bismillāh — begin" : "Begin focusing";
}

modeToggle.addEventListener("click", () => {
  state.mode = state.mode === "iman" ? "standard" : "iman";
  saveState();
  updateModeToggle();
  if (state.mode === "iman") {
    refreshTransitionHour();
    return;
  }
  renderedTransitionWindow = null;
  renderedPrayer = null;
  renderedPrayerSchedule = null;
  renderedPrayerDate = null;
  renderedBannerKey = null;
  if (state.active) renderActive();
  else renderHome();
});

updateModeToggle();

function escapeHTML(value) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function completedToday() {
  const today = new Date();
  return state.sessions.filter((session) => {
    const date = new Date(session.completedAt);
    return date.getFullYear() === today.getFullYear()
      && date.getMonth() === today.getMonth()
      && date.getDate() === today.getDate();
  }).length;
}

function completedBeforeToday(id, today) {
  const change = state.completionChanges[id];
  return state.completedIntentions.includes(id) && change?.done && change.changedAt > 0
    && getLocalDateKey(new Date(change.changedAt)) < today;
}

function removeExpiredStars(today) {
  const stars = state.starredIntentions.filter((id) => !completedBeforeToday(id, today));
  if (stars.length === state.starredIntentions.length) return;
  state.starredIntentions = stars;
  saveState(false);
}

function renderHome(savedListOpen = savedListIsOpen) {
  savedListIsOpen = savedListOpen;
  refreshAndroidSettings();
  const today = getLocalDateKey();
  removeExpiredStars(today);
  const completedCount = completedToday();
  const savedIntentions = [...state.intentions.filter((item) => state.mode === "iman"
    ? !item.prayerDate || item.prayerDate === renderedPrayerDate
    : !item.prayerDate && item.text.toLowerCase() !== "keep wudu"), ...todayGoogleTasks]
    .filter((item) => !completedBeforeToday(item.id, today))
    .reverse()
    .sort((a, b) => Number(state.starredIntentions.includes(b.id)) - Number(state.starredIntentions.includes(a.id))
      || getIntentionSortOrder(a) - getIntentionSortOrder(b));
  const hasSaved = savedIntentions.length > 0;
  app.innerHTML = `
    ${transitionBannerMarkup()}
    <section class="welcome">
      <div class="eyebrow">Pause. Breathe. Begin.</div>
      <h1>Make room for<br>one thing.</h1>
      <p class="welcome-copy">A gentle place to set an intention and give it<br class="desktop-break"> the time and attention it deserves.</p>
    </section>
    <section class="focus-card" aria-labelledby="focus-title">
      <div class="card-heading">
        <div class="eyebrow">Your next small step</div>
        <h2 id="focus-title">${state.mode === "iman" ? "For God alone: mend, grow, or entrust?" : "To mend, to strive or to let go?"}</h2>
      </div>
      <div class="actions">
        <button class="button button-primary" type="button" data-action="add">
          <span class="button-icon" aria-hidden="true">＋</span><span>Set a new intention</span>
        </button>
        <button class="button button-secondary" type="button" data-action="toggle-saved" aria-expanded="${savedListOpen}">
          <span class="button-icon" aria-hidden="true">◷</span><span>Choose a saved intention</span>
        </button>
      </div>
      <div class="saved-list"${savedListOpen ? "" : " hidden"}>
        <p class="saved-list-title">Your saved intentions</p>
        ${hasSaved
          ? `<div class="saved-options">${savedIntentions.map((item) => {
            const done = state.completedIntentions.includes(item.id);
            const starred = state.starredIntentions.includes(item.id);
            const editUrl = item.googleTask ? getGoogleTaskEditUrl(item) : null;
            const tag = done
              ? "DONE"
              : item.googleTask
                ? item.dueDate === null ? "NO DATE" : item.dueDate < getLocalDateKey() ? "OVERDUE" : "TODAY"
                : "";
            return `
              <div class="saved-intention${done ? " is-done" : ""}">
                <input class="saved-intention-checkbox" type="checkbox" data-intention-id="${escapeHTML(item.id)}" aria-label="${done ? "Mark as not done" : "Mark as done"}: ${escapeHTML(item.text)}"${done ? " checked" : ""}>
                <button class="saved-intention-star" type="button" data-action="toggle-star" data-id="${escapeHTML(item.id)}" aria-label="${starred ? "Unstar" : "Star"} ${escapeHTML(item.text)}" aria-pressed="${starred}" title="${starred ? "Unstar" : "Star"} intention">⭐</button>
                ${item.googleTask
                  ? editUrl
                    ? `<a class="saved-intention-edit" href="${escapeHTML(editUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Edit ${escapeHTML(item.text)} in Google Tasks" title="Edit in Google Tasks">✏️</a>`
                    : `<button class="saved-intention-edit" type="button" data-action="edit-task-unavailable" aria-label="Edit ${escapeHTML(item.text)} in Google Tasks" title="Google Tasks edit link unavailable">✏️</button>`
                  : ""}
                <button class="saved-intention-start" type="button" data-action="start-saved" data-id="${escapeHTML(item.id)}">
                  <span class="saved-intention-label">${escapeHTML(item.text)}</span>${tag ? `<span class="saved-intention-tag">${tag}</span>` : ""}<span class="saved-intention-arrow" aria-hidden="true">↗</span>
                </button>
              </div>`;
          }).join("")}</div>`
          : '<p class="empty-list">Nothing saved just yet. Set your first intention and it will be here next time.</p>'}
      </div>
    </section>
    <p class="footnote"><span aria-hidden="true">✳</span> ${state.mode === "iman" ? "Do what is asked. Leave the verdict to Him." : "No goals to hit. No rush. Just you and what matters."}</p>
    ${completedCount ? `<div class="summary"><span class="summary-mark" aria-hidden="true">✓</span><span>${state.mode === "iman"
      ? `<strong>Muḥāsaba</strong> · ${completedCount} ${completedCount === 1 ? "moment" : "moments"} witnessed`
      : `<strong>${completedCount} ${completedCount === 1 ? "moment" : "moments"}</strong> of focus today`}</span></div>` : ""}
  `;
}

function transitionBannerMarkup() {
  if (state.mode !== "iman" || (!renderedTransitionWindow && !renderedPrayer)) return "";
  const wudu = state.intentions.find((item) => item.text.toLowerCase() === "keep wudu");
  const prayerIntention = renderedPrayer && state.intentions.find((item) => item.id === renderedPrayer.key);
  const prayerOverdue = renderedPrayer?.ended && !state.completedIntentions.includes(renderedPrayer.key);
  const showPrayer = prayerIntention && wudu && state.completedIntentions.includes(wudu.id);
  const intention = showPrayer ? prayerIntention : wudu;
  const isActive = intention && state.active?.id === intention.id;
  const isDone = intention && state.completedIntentions.includes(intention.id);
  const startDisabled = isActive || (showPrayer && isDone);
  const transition = renderedTransitionWindow
    ? `${renderedTransitionWindow.endsWith("-06") ? "6 AM" : "6 PM"} transition hour`
    : "";
  const prayer = renderedPrayer
    ? renderedPrayer.ended
      ? `${renderedPrayer.name} · ended at ${LeuvenPrayerTimes.formatTime(renderedPrayer.end)}`
      : `${renderedPrayer.name} · ${LeuvenPrayerTimes.formatTime(renderedPrayer.start)} until ${LeuvenPrayerTimes.formatTime(renderedPrayer.end)}`
    : "";
  return `
    <div class="transition-banner${prayerOverdue ? " is-prayer-overdue" : ""}">
      ${intention ? `<input class="transition-banner-checkbox" type="checkbox" data-intention-id="${escapeHTML(intention.id)}" aria-label="${isDone ? "Mark as not done" : "Mark as done"}: ${escapeHTML(intention.text)}"${isDone ? " checked" : ""}>` : ""}
      <button class="transition-banner-start" type="button" data-action="${showPrayer ? "start-prayer" : "start-wudu"}"${showPrayer ? ` data-id="${escapeHTML(intention.id)}"` : ""}${startDisabled ? " disabled" : ""}>
        <span class="transition-banner-copy">
          <span class="transition-banner-label">${[transition, prayer].filter(Boolean).join(" · ")}</span>
          <span class="transition-banner-title">${escapeHTML(intention?.text || "Keep wudu")}${isActive ? " · In progress" : isDone ? " · Done" : ""}</span>
          ${renderedPrayerSchedule ? `<span class="transition-banner-detail">Calculated for Leuven · ${renderedPrayerSchedule.method} · Shafi’i</span>` : ""}
        </span>
        <span class="transition-banner-arrow" aria-hidden="true">${isActive || isDone ? "✓" : "↗"}</span>
      </button>
    </div>
  `;
}

function getIntentionSortOrder(intention) {
  if (state.completedIntentions.includes(intention.id)) return 3;
  if (!intention.dueDate) return 2;
  return intention.dueDate < getLocalDateKey() ? 1 : 0;
}

function getGoogleTaskEditUrl(task) {
  if (typeof task.webViewLink !== "string") return null;
  try {
    const url = new URL(task.webViewLink);
    if (url.protocol === "https:" && !url.username && !url.password
        && ["tasks.google.com", "calendar.google.com", "mail.google.com"].includes(url.hostname)) {
      return url.href;
    }
  } catch {
    return null;
  }
  return null;
}

function renderActive() {
  refreshAndroidSettings();
  app.innerHTML = `
    ${transitionBannerMarkup()}
    <section class="active-view">
      <div class="active-heading">
        <div class="eyebrow">This is your time</div>
        <h1>${escapeHTML(state.active.text)}</h1>
      </div>
      <div class="timer-wrap" aria-label="Time spent focusing">
        <div class="timer-orbit" aria-hidden="true"></div>
        <div class="timer-core">
          <div class="timer-label">Time with intention</div>
          <div class="timer-value" id="timer-value" role="timer" aria-live="off">00:00:00</div>
          <div class="timer-unit">hours &nbsp; minutes &nbsp; seconds</div>
        </div>
      </div>
      <div class="active-controls">
        <button class="button button-primary" type="button" data-action="complete">
          <span aria-hidden="true">✓</span><span>${state.mode === "iman" ? "Done — ask acceptance" : "Complete intention"}</span>
        </button>
        <button class="button button-quiet" type="button" data-action="reset">Reset</button>
      </div>
      <p class="active-note">${"wakeLock" in navigator ? "Your screen will stay awake while you focus." : "Take all the time you need. You’re right where you need to be."}</p>
    </section>
  `;
  updateTimer();
}

function formatDuration(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
}

function updateTimer() {
  const today = getLocalDateKey();
  if (today !== currentLocalDate) {
    currentLocalDate = today;
    removeExpiredStars(today);
    if (!state.active) renderHome();
  }
  const timer = document.querySelector("#timer-value");
  if (timer && state.active) timer.textContent = formatDuration(Date.now() - state.active.startedAt);
}

function startIntention(text, existingId) {
  const intention = text.trim();
  if (!intention) return;
  let id = existingId;
  if (!id) {
    const saved = state.intentions.find((item) => item.text.toLowerCase() === intention.toLowerCase());
    id = saved?.id || crypto.randomUUID();
    if (!saved) state.intentions.push({ id, text: intention, createdAt: Date.now() });
  }
  state.active = { id, text: intention, startedAt: Date.now() };
  savedListIsOpen = false;
  state.lastInteractionAt = Date.now();
  setIntentionCompletion(id, false);
  renderActive();
  requestScreenWakeLock();
}

function completeIntention() {
  if (!state.active) return;
  state.sessions.push({
    intention: state.active.text,
    startedAt: state.active.startedAt,
    completedAt: Date.now(),
    durationMs: Date.now() - state.active.startedAt,
  });
  const completedId = state.active.id;
  state.active = null;
  state.lastInteractionAt = Date.now();
  setIntentionCompletion(completedId, true);
  releaseScreenWakeLock();
  renderHome();
  showNotice(state.mode === "iman"
    ? "Alḥamdulillāh · Rabbanā taqabbal minnā"
    : "Intention complete. Thank yourself for showing up.");
}

app.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  saveState();
  switch (button.dataset.action) {
    case "add":
      dialog.showModal();
      input.focus();
      break;
    case "toggle-saved": {
      const list = app.querySelector(".saved-list");
      list.hidden = !list.hidden;
      savedListIsOpen = !list.hidden;
      button.setAttribute("aria-expanded", String(!list.hidden));
      break;
    }
    case "start-saved": {
      const saved = [...state.intentions, ...todayGoogleTasks].find((item) => item.id === button.dataset.id);
      if (saved) startIntention(saved.text, saved.id);
      break;
    }
    case "toggle-star": {
      const { id } = button.dataset;
      if (!state.starredIntentions.includes(id) && state.starredIntentions.length >= MAX_STARRED_INTENTIONS) {
        showNotice("You can star up to three intentions. Unstar one to make room.");
        break;
      }
      state.starredIntentions = state.starredIntentions.includes(id)
        ? state.starredIntentions.filter((starredId) => starredId !== id)
        : [...state.starredIntentions, id];
      saveState();
      renderHome(true);
      [...app.querySelectorAll('[data-action="toggle-star"]')]
        .find((star) => star.dataset.id === id)?.focus();
      break;
    }
    case "edit-task-unavailable":
      showNotice("Google did not provide an edit link for this task. Try syncing again or open Google Tasks.");
      break;
    case "start-wudu": {
      if (state.mode !== "iman") break;
      const intention = state.intentions.find((item) => item.text.toLowerCase() === "keep wudu");
      if (intention && state.active?.id !== intention.id) startIntention(intention.text, intention.id);
      break;
    }
    case "start-prayer": {
      if (state.mode !== "iman") break;
      const intention = state.intentions.find((item) => item.id === button.dataset.id && item.id === renderedPrayer?.key);
      const wudu = state.intentions.find((item) => item.text.toLowerCase() === "keep wudu");
      if (intention && wudu && state.completedIntentions.includes(wudu.id)
          && !state.completedIntentions.includes(intention.id) && state.active?.id !== intention.id) {
        startIntention(intention.text, intention.id);
      }
      break;
    }
    case "complete":
      completeIntention();
      break;
    case "reset":
      state.active = null;
      releaseScreenWakeLock();
      saveState();
      renderHome();
      showNotice("Timer reset. Choose another intention whenever you’re ready.");
      break;
  }
});

app.addEventListener("change", (event) => {
  const checkbox = event.target.closest("[data-intention-id]");
  if (!checkbox) return;
  const { intentionId } = checkbox.dataset;
  if (checkbox.checked && state.active?.id === intentionId) {
    completeIntention();
    return;
  }
  state.lastInteractionAt = Date.now();
  setIntentionCompletion(intentionId, checkbox.checked);
  syncGoogleTaskCompletion(intentionId, checkbox.checked);
  if (state.active) renderActive();
  else renderHome();
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const intention = input.value.trim();
  if (!intention) {
    input.focus();
    return;
  }
  dialog.close();
  form.reset();
  startIntention(intention);
});

dialog.addEventListener("click", (event) => {
  if (event.target.closest("[data-close-dialog]")) dialog.close();
});

dialog.addEventListener("close", () => form.reset());

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshTransitionHour();
  if (document.visibilityState === "visible" && state.active) requestScreenWakeLock();
  else if (document.visibilityState !== "visible") releaseScreenWakeLock();
});

if (state.mode === "iman") refreshTransitionHour();
else if (state.active) renderActive();
else renderHome();
if (window.ZenFalahAndroid) saveState(false);
setInterval(updateTimer, 1000);
setInterval(refreshTransitionHour, 30_000);
if (state.active) requestScreenWakeLock();

if ("serviceWorker" in navigator && !window.ZenFalahAndroid) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {
      showNotice("Offline support could not be enabled. The app will still work online.");
    });
  });
}
