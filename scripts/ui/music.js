import { createMusicPlayer } from "./music-player.js";

const key = "fable.music.v1";
const byId = id => document.getElementById(id);
const panel = byId("music-settings");
const volume = byId("music-volume");
const quick = byId("music-quick");
const play = byId("music-play");
const mute = byId("music-mute");
const hint = byId("music-hint");
const player = createMusicPlayer(render);
let lastVolume = 30;
let state = "idle";

// Playback itself is always opt-in on a new visit.
try {
  const prefs = JSON.parse(localStorage.getItem(key));
  if (Number.isInteger(prefs?.volume) && prefs.volume >= 0 && prefs.volume <= 100) volume.value = prefs.volume;
} catch { /* Allow playback with storage disabled. */ }

function save() {
  try { localStorage.setItem(key, JSON.stringify({ volume: Number(volume.value) })); }
  catch { hint.textContent = "บันทึกค่าเพลงบนอุปกรณ์นี้ไม่ได้"; }
}

function selectSection(music) {
  panel.hidden = !music;
  hint.hidden = !music;
  byId("theme-settings").hidden = music;
  document.querySelector("#appearance-dialog .motion-switch").hidden = music;
  byId("music-section").setAttribute("aria-pressed", music);
  byId("theme-section").setAttribute("aria-pressed", !music);
  byId("appearance-dialog").scrollTop = 0;
}
byId("music-section").addEventListener("click", () => selectSection(true));
byId("theme-section").addEventListener("click", () => selectSection(false));

const playing = () => state === "playing" || state === "loading";

function label(button, text) {
  button.title = text;
  button.setAttribute("aria-label", text);
}

function render(next) {
  state = next;
  const title = byId("music-title").textContent;
  const action = state === "loading" ? "ยกเลิกการโหลด" : playing() ? "พักเพลง" : "เล่นเพลง";
  const messages = {
    idle: "เปียโน กีตาร์ และลมในกอไผ่", paused: "พักเพลง", loading: "กำลังโหลดเพลง…",
    playing: "กำลังเล่น · วนซ้ำ", error: "โหลดเพลงไม่ได้ กดเล่นเพื่อลองอีกครั้ง",
  };
  panel.dataset.state = state;
  byId("music-status").textContent = messages[state];
  quick.hidden = state === "idle";
  quick.querySelector(".nav-text").textContent = title;
  for (const button of [play, quick]) {
    label(button, action + " " + title);
    button.querySelector(".music-action use").setAttribute("href",
      playing() ? "#music-pause-icon" : "#music-play-icon");
  }
}

function toggle() {
  if (playing()) player.pause();
  else player.play("bamboo");
}

function updateVolume() {
  const value = Number(volume.value);
  if (value) lastVolume = value;
  player.setVolume(value);
  const text = value + "%";
  panel.querySelector("output").value = text;
  volume.style.setProperty("--fill", text);
  volume.setAttribute("aria-valuetext", text);
  mute.classList.toggle("muted", !value);
  label(mute, value ? "ปิดเสียง" : "เปิดเสียง");
}

play.addEventListener("click", toggle);
quick.addEventListener("click", toggle);
volume.addEventListener("input", updateVolume);
volume.addEventListener("change", save);
mute.addEventListener("click", () => {
  volume.value = Number(volume.value) ? 0 : lastVolume;
  updateVolume();
  save();
});

function stopMusic() {
  if (playing()) player.pause();
}
window.addEventListener("pagehide", stopMusic);
new MutationObserver(() => {
  if (document.body.classList.contains("auth-required")) stopMusic();
}).observe(document.body, { attributeFilter: ["class"] });

updateVolume();
render("idle");
