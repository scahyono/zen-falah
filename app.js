const STORAGE_KEY = "stillpoint-state-v1";

const app = document.querySelector("#app");
const dialog = document.querySelector("#intention-dialog");
const form = document.querySelector("#intention-form");
const input = document.querySelector("#intention-input");
const notice = document.querySelector("#notice");

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return {
      intentions: Array.isArray(saved.intentions) ? saved.intentions.filter((item) => item && typeof item.id === "string" && typeof item.text === "string") : [],
      sessions: Array.isArray(saved.sessions) ? saved.sessions.filter((item) => item && typeof item.completedAt === "number") : [],
      active: saved.active && typeof saved.active.text === "string" && typeof saved.active.startedAt === "number" ? saved.active : null,
    };
  } catch {
    showNotice("Your saved focus data could not be read on this device.");
    return { intentions: [], sessions: [], active: null };
  }
}

let state = loadState();
let noticeTimeout;
let wakeLockSentinel = null;
let wakeLockRequest = null;
let wakeLockNoticeShown = false;

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    showNotice("Your browser could not save this update. Check your device storage settings.");
  }
}

function showNotice(message) {
  notice.textContent = message;
  notice.classList.add("is-visible");
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => notice.classList.remove("is-visible"), 3600);
}

function showWakeLockFallback() {
  if (wakeLockNoticeShown) return;
  wakeLockNoticeShown = true;
  showNotice("This browser can’t keep the screen awake. Adjust your device’s screen timeout to keep focusing.");
}

function requestScreenWakeLock() {
  if (!state.active || document.visibilityState !== "visible") return Promise.resolve();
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

function renderHome() {
  const hasSaved = state.intentions.length > 0;
  app.innerHTML = `
    <section class="welcome">
      <div class="eyebrow">Pause. Breathe. Begin.</div>
      <h1>Make room for<br>one thing.</h1>
      <p class="welcome-copy">A gentle place to set an intention and give it<br class="desktop-break"> the time and attention it deserves.</p>
    </section>
    <section class="focus-card" aria-labelledby="focus-title">
      <div class="card-heading">
        <div class="eyebrow">Your next small step</div>
        <h2 id="focus-title">What feels important right now?</h2>
      </div>
      <div class="actions">
        <button class="button button-primary" type="button" data-action="add">
          <span class="button-icon" aria-hidden="true">＋</span><span>Set a new intention</span>
        </button>
        <button class="button button-secondary" type="button" data-action="toggle-saved" aria-expanded="false">
          <span class="button-icon" aria-hidden="true">◷</span><span>Choose a saved intention</span>
        </button>
      </div>
      <div class="saved-list" hidden>
        <p class="saved-list-title">Your saved intentions</p>
        ${hasSaved
          ? `<div class="saved-options">${state.intentions.slice().reverse().map((item) => `
              <button class="saved-intention" type="button" data-action="start-saved" data-id="${escapeHTML(item.id)}">
                <span class="saved-intention-label">${escapeHTML(item.text)}</span><span class="saved-intention-arrow" aria-hidden="true">↗</span>
              </button>`).join("")}</div>`
          : '<p class="empty-list">Nothing saved just yet. Set your first intention and it will be here next time.</p>'}
      </div>
    </section>
    <p class="footnote"><span aria-hidden="true">✳</span> No goals to hit. No rush. Just you and what matters.</p>
    ${completedToday() ? `<div class="summary"><span class="summary-mark" aria-hidden="true">✓</span><span><strong>${completedToday()} ${completedToday() === 1 ? "moment" : "moments"}</strong> of focus today</span></div>` : ""}
  `;
}

function renderActive() {
  app.innerHTML = `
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
          <span aria-hidden="true">✓</span><span>Complete intention</span>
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
  saveState();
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
  state.active = null;
  releaseScreenWakeLock();
  saveState();
  renderHome();
  showNotice("Intention complete. Thank yourself for showing up.");
}

app.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  switch (button.dataset.action) {
    case "add":
      dialog.showModal();
      input.focus();
      break;
    case "toggle-saved": {
      const list = app.querySelector(".saved-list");
      list.hidden = !list.hidden;
      button.setAttribute("aria-expanded", String(!list.hidden));
      break;
    }
    case "start-saved": {
      const saved = state.intentions.find((item) => item.id === button.dataset.id);
      if (saved) startIntention(saved.text, saved.id);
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
  if (document.visibilityState === "visible" && state.active) requestScreenWakeLock();
  else if (document.visibilityState !== "visible") releaseScreenWakeLock();
});

if (state.active) renderActive();
else renderHome();
setInterval(updateTimer, 1000);
if (state.active) requestScreenWakeLock();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {
      showNotice("Offline support could not be enabled. The app will still work online.");
    });
  });
}
