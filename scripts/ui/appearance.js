// This small, synchronous script sets the scheme before styles are painted.
// The map also runs it when opened independently.
(() => {
  const themeKey = "fable.appearance.theme";
  const modeKey = "fable.appearance.mode";
  const themes = {
    original: "dark", midnight: "dark", amber: "light", paper: "light",
    ink: "dark", sakura: "light", bamboo: "light",
  };
  const modes = ["theme", "system", "light", "dark"];
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  const schemeMeta = document.querySelector('meta[name="color-scheme"]');
  const toolbar = document.querySelector('meta[name="theme-color"]');
  let selected = "original";
  let mode = "theme";
  let syncControls;

  function colorScheme(theme) {
    if (mode === "theme") return themes[theme];
    if (mode === "system") return system.matches ? "dark" : "light";
    return mode;
  }

  function setPalette(node, theme, scheme) {
    node.dataset.scheme = scheme;
    node.toggleAttribute("data-alternate", scheme !== themes[theme]);
  }

  function syncToolbar() {
    const color = getComputedStyle(root).getPropertyValue("--bg").trim();
    if (color) toolbar.content = color;
  }

  function apply(theme, scheme) {
    if (theme === "original") delete root.dataset.theme;
    else if (root.dataset.theme !== theme) root.dataset.theme = theme;
    setPalette(root, theme, scheme);
    schemeMeta.content = scheme === "light" ? "only light" : "dark";
    if (document.readyState !== "loading") syncToolbar();
    syncControls?.();
  }

  document.addEventListener("DOMContentLoaded", syncToolbar);

  // In the embedded map, use the parent's live values even if storage is blocked.
  if (document.currentScript.hasAttribute("data-follow-parent") && window.parent !== window) {
    let parentRoot;
    try { parentRoot = window.parent.document.documentElement; } catch {}
    if (parentRoot?.dataset.scheme) {
      const sync = () => apply(parentRoot.dataset.theme || "original", parentRoot.dataset.scheme);
      sync();
      new MutationObserver(sync).observe(parentRoot, {
        attributes: true, attributeFilter: ["data-theme", "data-scheme"],
      });
      return;
    }
  }

  function update(theme, preference) {
    selected = Object.hasOwn(themes, theme) ? theme : "original";
    mode = modes.includes(preference) ? preference : "theme";
    apply(selected, colorScheme(selected));
  }

  function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  update(read(themeKey), read(modeKey));
  system.addEventListener("change", () => {
    if (mode === "system") apply(selected, colorScheme(selected));
  });
  window.addEventListener("storage", event => {
    if (event.key === themeKey) update(event.newValue, mode);
    else if (event.key === modeKey) update(selected, event.newValue);
    else if (event.key === null) update(null, null);
  });

  document.addEventListener("DOMContentLoaded", () => {
    const dialog = document.getElementById("appearance-dialog");
    if (!dialog) return;
    const options = dialog.querySelectorAll('[name="appearance-theme"]');
    const preferences = dialog.querySelectorAll('[name="appearance-mode"]');
    const status = document.getElementById("appearance-status");
    const open = document.getElementById("appearance-open");
    syncControls = () => {
      for (const radio of preferences) radio.checked = radio.value === mode;
      for (const radio of options) {
        const card = radio.closest("label");
        setPalette(card, radio.value, colorScheme(radio.value));
        radio.checked = radio.value === selected;
        if (!radio.checked) continue;
        const name = card.querySelector("strong").textContent;
        const tone = root.dataset.scheme === "light" ? "สว่าง" : "มืด";
        status.textContent = "กำลังใช้ธีม" + name + " · " + tone;
        open.title = "ตั้งค่า · " + name + " · " + tone;
      }
    };
    syncControls();
    open.addEventListener("click", () => {
      dialog.showModal();
      dialog.scrollTop = 0;
      dialog.querySelector('[name="appearance-theme"]:checked').focus({ preventScroll: true });
    });
    dialog.addEventListener("change", event => {
      const { name, value } = event.target;
      if (name !== "appearance-theme" && name !== "appearance-mode") return;
      const choosingTheme = name === "appearance-theme";
      update(choosingTheme ? value : selected, choosingTheme ? mode : value);
      try { localStorage.setItem(choosingTheme ? themeKey : modeKey, choosingTheme ? selected : mode); }
      catch { status.textContent = "เปลี่ยนแล้ว แต่บันทึกบนอุปกรณ์นี้ไม่ได้"; }
    });
  });
})();
