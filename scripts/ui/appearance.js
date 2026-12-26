// Set colors before first paint. The map also runs this when opened independently.
(() => {
  const themeKey = "fable.appearance.theme";
  // The former mode was also auto-saved on first paint, so it cannot signal opt-in.
  const darkKey = "fable.appearance.dark";
  const brightnessKey = "fable.appearance.brightness.";
  const themes = {
    original: "dark", midnight: "dark", amber: "light", paper: "light",
    ink: "dark", sakura: "light", bamboo: "light",
  };
  const root = document.documentElement;
  const schemeMeta = document.querySelector('meta[name="color-scheme"]');
  const toolbar = document.querySelector('meta[name="theme-color"]');
  const levels = { light: 50, dark: 50 };
  let selected, dark, syncControls;

  function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function level(raw) {
    const n = Number(raw);
    return raw && Number.isInteger(n) && n >= 0 && n <= 100 ? n : 50;
  }

  function setPalette(node, theme) {
    node.dataset.scheme = dark ? "dark" : themes[theme];
    node.toggleAttribute("data-alternate", dark);
  }

  function syncToolbar() {
    const style = getComputedStyle(root);
    toolbar.content = root.dataset.brightness === "50"
      ? style.getPropertyValue("--bg").trim() : style.backgroundColor;
  }

  function setBrightness(value) {
    // Keep room for text contrast at both ends of the slider.
    const light = root.dataset.scheme === "light";
    const delta = (value - 50) / 50;
    const lift = light ? 55 : 10;
    const dim = light ? 11 : 48;
    root.style.setProperty("--surface-mix", delta > 0 ? "white " + delta * lift + "%" : "black " + -delta * dim + "%");
    const contrast = Math.max(0, light ? -delta : delta) * 22;
    root.style.setProperty("--ink-mix", (light ? "black " : "white ") + contrast + "%");
    root.dataset.brightness = value;
    if (document.readyState !== "loading") syncToolbar();
  }

  function apply(theme, forceDark) {
    selected = Object.hasOwn(themes, theme) ? theme : "original";
    dark = forceDark;
    if (selected === "original") {
      if (root.hasAttribute("data-theme")) delete root.dataset.theme;
    } else if (root.dataset.theme !== selected) root.dataset.theme = selected;
    setPalette(root, selected);
    const scheme = root.dataset.scheme;
    schemeMeta.content = scheme === "light" ? "only light" : "dark";
    setBrightness(levels[scheme]);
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
        levels[scheme] = level(brightness);
        apply(theme, parentRoot.hasAttribute("data-alternate"));
      };
      sync();
      new MutationObserver(sync).observe(parentRoot, {
        attributes: true, attributeFilter: ["data-theme", "data-scheme", "data-alternate", "data-brightness"],
      });
      return;
    }
  }

  function restore() {
    levels.light = level(read(brightnessKey + "light"));
    levels.dark = level(read(brightnessKey + "dark"));
    apply(read(themeKey), read(darkKey) === "on");
  }
  restore();
  window.addEventListener("storage", event => {
    if ([themeKey, darkKey, brightnessKey + "light", brightnessKey + "dark", null].includes(event.key)) restore();
  });

  document.addEventListener("DOMContentLoaded", () => {
    const dialog = document.getElementById("appearance-dialog");
    if (!dialog) return;
    const options = dialog.querySelectorAll('[name="appearance-theme"]');
    const darkSwitch = document.getElementById("appearance-dark");
    const status = document.getElementById("appearance-status");
    const open = document.getElementById("appearance-open");
    const slider = document.getElementById("appearance-brightness");
    const output = document.getElementById("brightness-value");

    function save(key, value) {
      try { localStorage.setItem(key, value); }
      catch { status.textContent = "เปลี่ยนแล้ว แต่บันทึกบนอุปกรณ์นี้ไม่ได้"; }
    }

    function showLevel() {
      slider.value = levels[root.dataset.scheme];
      output.value = slider.value + "%";
      slider.style.setProperty("--fill", output.value);
      slider.setAttribute("aria-valuetext", output.value);
    }

    syncControls = () => {
      showLevel();
      darkSwitch.checked = dark;
      for (const radio of options) {
        const card = radio.closest("label");
        setPalette(card, radio.value);
        radio.checked = radio.value === selected;
        if (!radio.checked) continue;
        const name = card.querySelector("strong").textContent;
        const tone = dark ? "ดาร์กโหมด" : "สีดั้งเดิม";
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
      levels[root.dataset.scheme] = level(slider.value);
      setBrightness(levels[root.dataset.scheme]);
      showLevel();
    });
    slider.addEventListener("change", () => save(brightnessKey + root.dataset.scheme, levels[root.dataset.scheme]));
    document.getElementById("brightness-reset").addEventListener("click", () => {
      levels[root.dataset.scheme] = 50;
      setBrightness(50);
      showLevel();
      save(brightnessKey + root.dataset.scheme, 50);
    });
    dialog.addEventListener("change", event => {
      const { name, value } = event.target;
      if (name === "appearance-theme") {
        apply(value, dark);
        save(themeKey, selected);
      } else if (event.target === darkSwitch) {
        apply(selected, darkSwitch.checked);
        save(darkKey, dark ? "on" : "off");
      }
    });
  });
})();
