const STORAGE_KEY = "stillpoint-state-v1";

const app = document.querySelector("#app");
const dialog = document.querySelector("#intention-dialog");
const form = document.querySelector("#intention-form");
const input = document.querySelector("#intention-input");
const notice = document.querySelector("#notice");
const musicToggle = document.querySelector("#music-toggle");
const chordProgression = [
  [130.81, 196.00, 261.63, 329.63],
  [110.00, 164.81, 220.00, 261.63],
  [87.31, 130.81, 174.61, 220.00],
  [98.00, 146.83, 196.00, 220.00],
];
const lullabyMelody = [
  [261.63, 1], [261.63, 1], [392.00, 1], [392.00, 1], [440.00, 1], [440.00, 1], [392.00, 2],
  [349.23, 1], [349.23, 1], [329.63, 1], [329.63, 1], [293.66, 1], [293.66, 1], [261.63, 2],
  [392.00, 1], [392.00, 1], [349.23, 1], [349.23, 1], [329.63, 1], [329.63, 1], [293.66, 2],
  [392.00, 1], [392.00, 1], [349.23, 1], [349.23, 1], [329.63, 1], [329.63, 1], [293.66, 2],
  [261.63, 1], [261.63, 1], [392.00, 1], [392.00, 1], [440.00, 1], [440.00, 1], [392.00, 2],
  [349.23, 1], [349.23, 1], [329.63, 1], [329.63, 1], [293.66, 1], [293.66, 1], [261.63, 2],
];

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
let audioContext = null;
let musicNodes = [];
let musicProgressionTimer = null;
let musicMelodyTimer = null;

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

function updateMusicButton(isPlaying) {
  musicToggle.setAttribute("aria-pressed", String(isPlaying));
  musicToggle.setAttribute("aria-label", isPlaying ? "Stop Twinkle, Twinkle, Little Star" : "Play Twinkle, Twinkle, Little Star");
  musicToggle.title = isPlaying ? "Stop Twinkle, Twinkle, Little Star" : "Play Twinkle, Twinkle, Little Star";
  musicToggle.innerHTML = `<span aria-hidden="true">${isPlaying ? "⏹️" : "🎵"}</span>`;
}

function playLullabyPhrase(context, master) {
  const beat = 60 / 80;
  let noteStart = context.currentTime + 0.1;

  lullabyMelody.forEach(([frequency, beats]) => {
    const duration = beat * beats;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(0.0001, noteStart);
    envelope.gain.exponentialRampToValueAtTime(0.34, noteStart + 0.04);
    envelope.gain.exponentialRampToValueAtTime(0.0001, noteStart + duration * 0.9);
    oscillator.connect(envelope);
    envelope.connect(master);
    oscillator.start(noteStart);
    oscillator.stop(noteStart + duration);
    noteStart += duration;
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

    const voices = chordProgression[0].map((frequency, index) => {
      const oscillator = context.createOscillator();
      const voiceGain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      voiceGain.gain.value = [0.42, 0.26, 0.16, 0.1][index];
      oscillator.connect(voiceGain);
      voiceGain.connect(master);
      oscillator.start();
      musicNodes.push(oscillator, voiceGain);
      return oscillator;
    });

    let chordIndex = 0;
    musicProgressionTimer = setInterval(() => {
      chordIndex = (chordIndex + 1) % chordProgression.length;
      chordProgression[chordIndex].forEach((frequency, index) => {
        voices[index].frequency.setTargetAtTime(frequency, context.currentTime, 3);
      });
    }, 12000);
    const phraseDuration = lullabyMelody.reduce((duration, [, beats]) => duration + beats, 0) * (60 / 80);
    playLullabyPhrase(context, master);
    musicMelodyTimer = setInterval(() => playLullabyPhrase(context, master), phraseDuration * 1000);
    updateMusicButton(true);
    showNotice("Playing the gentle, familiar tune of Twinkle, Twinkle, Little Star.");
  } catch {
    stopChillMusic();
    showNotice("Chill music could not start. Try again from the play button.");
  }
}

function stopChillMusic() {
  clearInterval(musicProgressionTimer);
  musicProgressionTimer = null;
  clearInterval(musicMelodyTimer);
  musicMelodyTimer = null;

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
