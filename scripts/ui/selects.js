import { arrowIcon } from "./dom.js";

const CUSTOM_SELECT_CLASSES = [
  "timeline-select",
  "checkin-project-select",
];

function closeCustomSelect(control) {
  if (!control) return;
  control.classList.remove("open");
  const trigger = control.querySelector(".custom-select-trigger");
  const menu = control.querySelector(".custom-select-menu");
  trigger?.setAttribute("aria-expanded", "false");
  menu?.classList.remove("open");
}

function syncCustomSelect(select) {
  const control = select.closest(".custom-select-control");
  if (!control) return;
  const trigger = control.querySelector(".custom-select-trigger");
  const menu = control.querySelector(".custom-select-menu");
  const selected = select.options[select.selectedIndex];
  const label = control.querySelector(".custom-select-trigger-label");
  label.textContent = selected?.textContent.trim() || "เลือก…";
  trigger.disabled = select.disabled || select.options.length === 0;
  trigger.setAttribute("aria-disabled", String(trigger.disabled));
  trigger.setAttribute(
    "aria-label",
    select.getAttribute("aria-label") || selected?.textContent.trim() || "เลือกตัวเลือก"
  );
  trigger.title = selected?.textContent.trim() || "";
  control.hidden = select.hidden;
  [...menu.children].forEach((optionButton, index) => {
    optionButton.setAttribute("aria-selected", String(index === select.selectedIndex));
    optionButton.disabled = Boolean(select.options[index]?.disabled);
  });
}

export function refreshCustomSelect(select) {
  if (!(select instanceof HTMLSelectElement)) return;
  let control = select.closest(".custom-select-control");
  if (!control) {
    control = document.createElement("div");
    control.className = `custom-select-control ${CUSTOM_SELECT_CLASSES.filter(className =>
      select.classList.contains(className)
    )
      .map(className => `custom-select-${className}`)
      .join(" ")}`;
    select.before(control);
    const input = select.dataset.editable
      ? control.parentElement?.querySelector(`input#${CSS.escape(select.dataset.editable)}`)
      : null;
    if (input) {
      control.classList.add("editable-select");
      control.append(input);
      input.addEventListener("input", () => closeCustomSelect(control));
      input.addEventListener("keydown", event => {
        if (event.key === "ArrowDown" && !event.isComposing) {
          event.preventDefault();
          if (!control.classList.contains("open")) trigger.click();
          (menu.querySelector('[aria-selected="true"]') || menu.querySelector("button"))?.focus();
        }
      });
      control.addEventListener("focusout", event => {
        if (!control.contains(event.relatedTarget)) closeCustomSelect(control);
      });
      control.addEventListener("mousedown", event => {
        if (event.target.closest(".custom-select-option")) event.preventDefault();
      });
    }
    control.append(select);
    select.classList.add("custom-select-native");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "custom-select-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("role", "combobox");
    const label = document.createElement("span");
    label.className = "custom-select-trigger-label";
    const arrow = document.createElement("span");
    arrow.className = "custom-select-trigger-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.innerHTML = arrowIcon();
    trigger.append(label, arrow);
    const menu = document.createElement("div");
    menu.className = "custom-select-menu";
    menu.setAttribute("role", "listbox");
    menu.id = `${select.id || "select"}-custom-options`;
    trigger.setAttribute("aria-controls", menu.id);
    control.append(trigger, menu);
    const selectId = select.id;
    if (selectId) {
      trigger.id = `${selectId}-custom-trigger`;
      document
        .querySelectorAll(`label[for="${CSS.escape(selectId)}"]`)
        .forEach(labelElement => (labelElement.htmlFor = trigger.id));
    }
    select.addEventListener("change", () => syncCustomSelect(select));
    control.addEventListener("click", event => {
      const optionButton = event.target.closest(".custom-select-option");
      if (optionButton) {
        const option = select.options[Number(optionButton.dataset.optionIndex)];
        if (!option || option.disabled) return;
        select.value = option.value;
        closeCustomSelect(control);
        syncCustomSelect(select);
        select.dispatchEvent(new Event("change", { bubbles: true }));
        if (input) {
          input.value = option.value;
          input.dispatchEvent(new Event("input", { bubbles:true }));
          input.focus();
          return;
        }
        trigger.focus();
        return;
      }
      if (event.target === input) closeCustomSelect(control);
      if (!event.target.closest(".custom-select-trigger")) return;
      const opening = !control.classList.contains("open");
      document.querySelectorAll(".custom-select-control.open").forEach(closeCustomSelect);
      if (opening) {
        if (input) {
          select.value = input.value.trim();
          syncCustomSelect(select);
        }
        control.classList.add("open");
        menu.classList.add("open");
        trigger.setAttribute("aria-expanded", "true");
      }
    });
    control.addEventListener("keydown", event => {
      const optionButton = event.target.closest(".custom-select-option");
      if (optionButton) {
        const options = [...menu.querySelectorAll(".custom-select-option:not(:disabled)")];
        const index = options.indexOf(optionButton);
        if (event.key === "ArrowDown") {
          event.preventDefault();
          options[index + 1]?.focus();
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          if (index > 0) options[index - 1].focus();
          else trigger.focus();
        } else if (event.key === "Home") {
          event.preventDefault();
          options[0]?.focus();
        } else if (event.key === "End") {
          event.preventDefault();
          options[options.length - 1]?.focus();
        } else if (event.key === "Escape") {
          event.preventDefault();
          closeCustomSelect(control);
          trigger.focus();
        } else if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          optionButton.click();
        }
        return;
      }
      if (event.target !== trigger) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (!control.classList.contains("open")) trigger.click();
      } else if (event.key === "Escape") {
        closeCustomSelect(control);
      }
    });
  }
  const menu = control.querySelector(".custom-select-menu");
  menu.innerHTML = "";
  [...select.options].forEach((option, index) => {
    if (option.hidden) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "custom-select-option";
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", String(index === select.selectedIndex));
    button.dataset.optionIndex = String(index);
    button.textContent = option.textContent.trim();
    button.disabled = option.disabled;
    menu.append(button);
  });
  if (!menu.children.length) {
    const empty = document.createElement("div");
    empty.className = "custom-select-option-empty";
    empty.textContent = "ไม่มีตัวเลือก";
    menu.append(empty);
  }
  syncCustomSelect(select);
}

export function refreshAllCustomSelects(root = document) {
  root.querySelectorAll("select").forEach(refreshCustomSelect);
}

document.addEventListener("click", event => {
  if (event.target.closest(".custom-select-control")) return;
  document.querySelectorAll(".custom-select-control.open").forEach(closeCustomSelect);
});

const customSelectObserver = new MutationObserver(records => {
  const selects = new Set();
  records.forEach(record => {
    const target = record.target instanceof HTMLSelectElement ? record.target : record.target.closest?.("select");
    if (target) selects.add(target);
    record.addedNodes.forEach(node => {
      if (!(node instanceof Element)) return;
      if (node.matches("select")) selects.add(node);
      node.querySelectorAll("select").forEach(select => selects.add(select));
    });
  });
  selects.forEach(refreshCustomSelect);
});

customSelectObserver.observe(document.body, {
  subtree: true,
  childList: true,
  attributes: true,
  attributeFilter: ["hidden", "disabled"],
});
