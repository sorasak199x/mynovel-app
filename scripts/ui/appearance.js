// Set colors before first paint. The map also runs this when opened independently.
(() => {
  const themeKey = "fable.appearance.theme";
  const modeKey = "fable.appearance.mode";
  const brightnessKey = "fable.appearance.brightness.";
  const themes = {
    original: "dark", midnight: "dark", amber: "light", paper: "light",
    ink: "dark", sakura: "light", bamboo: "light",
  };
  const root = document.documentElement;
  const schemeMeta = document.querySelector('meta[name="color-scheme"]');
  const toolbar = document.querySelector('meta[name="theme-color"]');
  let selected, mode, syncControls;

  function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function level(raw) {
    const n = Number(raw);
    return raw && Number.isInteger(n) && n >= 0 && n <= 100 ? n : 50;
  }

  function setPalette(node, theme) {
    node.dataset.scheme = mode;
    node.toggleAttribute("data-alternate", mode !== themes[theme]);
  }

  function syncToolbar() {
    const style = getComputedStyle(root);
    toolbar.content = root.dataset.brightness === "50"
      ? style.getPropertyValue("--bg").trim() : style.backgroundColor;
  }

  function setBrightness(value) {
    // Keep room for text contrast at both ends of the slider.
    const light = mode === "light";
    const delta = (value - 50) / 50;
    const lift = light ? 55 : 10;
    const dim = light ? 11 : 48;
    root.style.setProperty("--surface-mix", delta > 0 ? "white " + delta * lift + "%" : "black " + -delta * dim + "%");
    const contrast = Math.max(0, light ? -delta : delta) * 22;
    root.style.setProperty("--ink-mix", (light ? "black " : "white ") + contrast + "%");
    root.dataset.brightness = value;
    if (document.readyState !== "loading") syncToolbar();
  }

  function apply(theme, scheme, brightness) {
    selected = Object.hasOwn(themes, theme) ? theme : "original";
    mode = scheme;
    if (selected === "original") delete root.dataset.theme;
    else if (root.dataset.theme !== selected) root.dataset.theme = selected;
    setPalette(root, selected);
    schemeMeta.content = mode === "light" ? "only light" : "dark";
    setBrightness(brightness);
    syncControls?.();
  }

  document.addEventListener("DOMContentLoaded", syncToolbar);

  // Match the live workspace, including changes made while storage is blocked.
  if (document.currentScript.hasAttribute("data-follow-parent") && window.parent !== window) {
    let parentRoot;
    try { parentRoot = window.parent.document.documentElement; } catch {}
    if (parentRoot?.dataset.scheme) {
      const sync = () => {
        const { theme, scheme, brightness } = parentRoot.dataset;
        apply(theme, scheme, level(brightness));
      };
      sync();
      new MutationObserver(sync).observe(parentRoot, {
        attributes: true, attributeFilter: ["data-theme", "data-scheme", "data-brightness"],
      });
      return;
    }
  }

  const levels = { light: 50, dark: 50 };
  function restore() {
    const theme = read(themeKey);
    let scheme = read(modeKey);
    // Resolve old "system" and "theme" settings once, retaining the last visible tone.
    if (scheme !== "light" && scheme !== "dark") {
      scheme = scheme === "system"
        ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
        : (Object.hasOwn(themes, theme) ? themes[theme] : themes.original);
      try { localStorage.setItem(modeKey, scheme); } catch {}
    }
    levels.light = level(read(brightnessKey + "light"));
    levels.dark = level(read(brightnessKey + "dark"));
    apply(theme, scheme, levels[scheme]);
  }
  restore();
  window.addEventListener("storage", event => {
    if ([themeKey, modeKey, brightnessKey + "light", brightnessKey + "dark", null].includes(event.key)) restore();
  });

  document.addEventListener("DOMContentLoaded", () => {
    const dialog = document.getElementById("appearance-dialog");
    if (!dialog) return;
    const options = dialog.querySelectorAll('[name="appearance-theme"]');
    const preferences = dialog.querySelectorAll('[name="appearance-mode"]');
    const status = document.getElementById("appearance-status");
    const open = document.getElementById("appearance-open");
    const slider = document.getElementById("appearance-brightness");
    const output = document.getElementById("brightness-value");

    function save(key, value) {
      try { localStorage.setItem(key, value); }
      catch { status.textContent = "เปลี่ยนแล้ว แต่บันทึกบนอุปกรณ์นี้ไม่ได้"; }
    }

    function showLevel() {
      slider.value = levels[mode];
      output.value = slider.value + "%";
      slider.style.setProperty("--fill", output.value);
      slider.setAttribute("aria-valuetext", output.value);
    }

    syncControls = () => {
      showLevel();
      for (const radio of preferences) radio.checked = radio.value === mode;
      for (const radio of options) {
        const card = radio.closest("label");
        setPalette(card, radio.value);
        radio.checked = radio.value === selected;
        if (!radio.checked) continue;
        const name = card.querySelector("strong").textContent;
        const tone = mode === "light" ? "สว่าง" : "มืด";
        status.textContent = "กำลังใช้ธีม" + name + " · " + tone;
        open.title = "ตั้งค่า · " + name + " · " + tone;
      }
    };
    syncControls();
    open.addEventListener("click", () => {
      dialog.showModal();
      dialog.scrollTop = 0;
      const focus = document.getElementById("music-settings").hidden
        ? dialog.querySelector('[name="appearance-theme"]:checked') : document.getElementById("music-play");
      focus.focus({ preventScroll: true });
    });
    slider.addEventListener("input", () => {
      levels[mode] = level(slider.value);
      setBrightness(levels[mode]);
      showLevel();
    });
    slider.addEventListener("change", () => save(brightnessKey + mode, levels[mode]));
    document.getElementById("brightness-reset").addEventListener("click", () => {
      levels[mode] = 50;
      setBrightness(50);
      showLevel();
      save(brightnessKey + mode, 50);
    });
    dialog.addEventListener("change", event => {
      const { name, value } = event.target;
      if (name === "appearance-theme") {
        apply(value, mode, levels[mode]);
        save(themeKey, selected);
      } else if (name === "appearance-mode") {
        apply(selected, value, levels[value]);
        save(modeKey, mode);
      }
    });
  });
})();
