// One storage entry per theme lets different tabs edit different themes independently.
const prefix = "fable.appearance.motion.";
const ranges = {
  size:       { min: 50, max: 200, step: 5, initial: 100 },
  speed:      { min: 25, max: 200, step: 5, initial: 100 },
  frequency:  { min: 25, max: 200, step: 5, initial: 100 },
  randomness: { min: 0, max: 100, step: 5, initial: 0 },
};

function normalize(values) {
  const settings = {};
  for (const [name, { min, max, step, initial }] of Object.entries(ranges)) {
    const n = values?.[name];
    settings[name] = Number.isFinite(n)
      ? Math.max(min, Math.min(max, Math.round(n / step) * step))
      : initial;
  }
  return settings;
}

function read(theme) {
  try { return normalize(JSON.parse(localStorage.getItem(prefix + theme))); }
  catch { return normalize(); }
}

export function createMotionSettings(themes, onUpdate) {
  const settings = new Map(themes.map(theme => [theme, read(theme)]));
  const panel = document.querySelector(".motion-panel");
  const inputs = panel?.querySelectorAll("[data-motion-setting]") || [];
  const reset = document.getElementById("motion-reset");
  const error = document.getElementById("motion-error");
  const unsaved = new Set();
  let active = "original";

  function showValue(input) {
    const name = input.dataset.motionSetting;
    const value = settings.get(active)[name];
    const { min, max } = ranges[name];
    input.value = value;
    input.setAttribute("aria-valuetext", value + "%");
    input.style.setProperty("--fill", (value - min) * 100 / (max - min) + "%");
    input.nextElementSibling.value = value + "%";
  }

  function sync(theme, available, reduced) {
    active = theme;
    if (!panel) return;
    const label = document.querySelector(`.theme-option[data-skin="${theme}"] strong`);
    document.getElementById("motion-theme").textContent = label.textContent;
    const help = theme === "midnight" ? "เพิ่มจำนวนเพื่อให้ดาวแน่นขึ้นและดาวตกถี่ขึ้น"
      : "เพิ่มการสุ่มเพื่อให้ตำแหน่งและจังหวะหลากหลายขึ้น";
    document.getElementById("motion-help").textContent = available ? help
      : reduced ? "อุปกรณ์ตั้งค่าให้ลดการเคลื่อนไหว" : "เปิดแอนิเมชันด้านล่างเพื่อปรับค่า";
    reset.disabled = !available;
    error.hidden = !unsaved.has(theme);
    for (const input of inputs) {
      input.disabled = !available;
      showValue(input);
    }
  }

  // Avoid rebuilding hundreds of particles for each pixel of a drag.
  const pending = new Map();
  function refresh(theme, name) {
    if (name === "size" || name === "speed") return onUpdate(theme, name);
    clearTimeout(pending.get(theme));
    pending.delete(theme);
    if (!name) return onUpdate(theme);
    pending.set(theme, setTimeout(() => {
      pending.delete(theme);
      onUpdate(theme);
    }, 65));
  }

  function commit(name, value) {
    const next = name ? { ...settings.get(active), [name]: value } : normalize();
    settings.set(active, next);
    try {
      localStorage.setItem(prefix + active, JSON.stringify(next));
      unsaved.delete(active);
    } catch {
      unsaved.add(active);
    }
    error.hidden = !unsaved.has(active);
    for (const input of inputs) showValue(input);
    refresh(active, name);
  }

  for (const input of inputs) {
    const name = input.dataset.motionSetting;
    const { min, max, step } = ranges[name];
    Object.assign(input, { min, max, step });
    input.addEventListener("input", () => commit(name, input.valueAsNumber));
  }
  reset?.addEventListener("click", () => commit());

  const dialog = document.getElementById("appearance-dialog");
  const preview = document.getElementById("motion-preview");
  preview?.addEventListener("click", () => {
    preview.setAttribute("aria-pressed", dialog.classList.toggle("preview-workspace"));
    dialog.scrollTop = 0;
  });
  dialog?.addEventListener("close", () => {
    dialog.classList.remove("preview-workspace");
    preview.setAttribute("aria-pressed", "false");
  });

  window.addEventListener("storage", event => {
    if (event.key !== null && !event.key.startsWith(prefix)) return;
    for (const theme of themes) {
      if (event.key !== null && event.key !== prefix + theme) continue;
      settings.set(theme, read(theme));
      unsaved.delete(theme);
      if (theme === active && panel) {
        error.hidden = true;
        for (const input of inputs) showValue(input);
      }
      onUpdate(theme);
    }
  });
  return { get: theme => settings.get(theme), sync };
}
