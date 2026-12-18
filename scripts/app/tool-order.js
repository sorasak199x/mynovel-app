import { $ } from "../ui/dom.js";

const PROJECT_TOOL_ORDER_KEY = "fable-project-tool-order-v1";

function applyProjectToolOrder(order) {
  const nav = $("#project-nav");
  const buttons = [...nav.querySelectorAll("button[data-page]")];
  const byPage = new Map(buttons.map(button => [button.dataset.page, button]));
  const preferred = Array.isArray(order)
    ? order.filter((page, index) => byPage.has(page) && order.indexOf(page) === index)
    : [];
  [...preferred, ...byPage.keys()]
    .filter((page, index, pages) => pages.indexOf(page) === index)
    .forEach(page => nav.append(byPage.get(page)));
}

function saveProjectToolOrder() {
  try {
    localStorage.setItem(
      PROJECT_TOOL_ORDER_KEY,
      JSON.stringify(
        [...$("#project-nav").querySelectorAll("button[data-page]")].map(button => button.dataset.page)
      )
    );
  } catch (error) {
    console.error("Could not save project tool order:", error);
  }
}

export function setupProjectToolReordering() {
  const nav = $("#project-nav");
  try {
    const saved = JSON.parse(localStorage.getItem(PROJECT_TOOL_ORDER_KEY) || "[]");
    applyProjectToolOrder(saved);
  } catch (error) {
    console.error("Could not read project tool order:", error);
  }
  let activeDrag = null;
  let suppressNextClick = false;
  nav.addEventListener("pointerdown", event => {
    const button = event.target.closest("#project-nav button[data-page]");
    if (!button || !event.isPrimary || event.button !== 0 || activeDrag) return;
    const sidebar = nav.closest(".sidebar");
    const scrollContainer =
      sidebar && sidebar.scrollHeight > sidebar.clientHeight ? sidebar : document.scrollingElement;
    const drag = {
      button,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      startScrollLeft: nav.scrollLeft,
      startScrollTop: scrollContainer?.scrollTop || 0,
      scrollContainer,
      offsetX: 0,
      offsetY: 0,
      moved: false,
      scrolling: null,
      timer: null,
    };
    drag.timer = window.setTimeout(() => {
      if (drag.scrolling) return;
      const bounds = button.getBoundingClientRect();
      drag.offsetX = event.clientX - bounds.left;
      drag.offsetY = event.clientY - bounds.top;
      drag.initialOrder = [...nav.querySelectorAll("button[data-page]")].map(item => item.dataset.page).join(",");
      drag.placeholder = document.createElement("span");
      drag.placeholder.className = "project-tool-placeholder";
      drag.placeholder.setAttribute("aria-hidden", "true");
      drag.placeholder.style.cssText = `display:block;flex:0 0 ${bounds.width}px;width:${bounds.width}px;height:${bounds.height}px;visibility:hidden;pointer-events:none`;
      nav.insertBefore(drag.placeholder, button);
      drag.started = true;
      button.classList.add("is-reordering");
      button.style.position = "fixed";
      button.style.left = `${bounds.left}px`;
      button.style.top = `${bounds.top}px`;
      button.style.width = `${bounds.width}px`;
      button.style.height = `${bounds.height}px`;
      button.style.zIndex = "1000";
      button.style.pointerEvents = "none";
      button.style.boxShadow = "0 8px 24px #0008";
      button.style.cursor = "grabbing";
      button.style.opacity = ".55";
      document.body.append(button);
    }, 380);
    activeDrag = drag;
  });
  document.addEventListener("pointermove", event => {
    const drag = activeDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.started) {
      const dx = event.clientX - drag.startX,
        dy = event.clientY - drag.startY;
      if (!drag.scrolling && drag.pointerType === "touch" && Math.hypot(dx, dy) > 8) {
        if (Math.abs(dx) >= Math.abs(dy) && nav.scrollWidth > nav.clientWidth) drag.scrolling = "horizontal";
        else if (drag.scrollContainer && drag.scrollContainer.scrollHeight > drag.scrollContainer.clientHeight)
          drag.scrolling = "vertical";
        if (drag.scrolling) clearTimeout(drag.timer);
      }
      if (drag.scrolling === "horizontal") {
        nav.scrollLeft = drag.startScrollLeft - dx;
        event.preventDefault();
        return;
      }
      if (drag.scrolling === "vertical") {
        drag.scrollContainer.scrollTop = drag.startScrollTop - dy;
        event.preventDefault();
        return;
      }
      if (Math.hypot(dx, dy) > 8) {
        clearTimeout(drag.timer);
        activeDrag = null;
        suppressNextClick = true;
        window.setTimeout(() => {
          suppressNextClick = false;
        }, 0);
      }
      return;
    }
    event.preventDefault();
    drag.button.style.left = `${event.clientX - drag.offsetX}px`;
    drag.button.style.top = `${event.clientY - drag.offsetY}px`;
    const target = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest("#project-nav button[data-page]");
    if (!target || target === drag.button) return;
    const bounds = target.getBoundingClientRect();
    const horizontal = getComputedStyle(nav).display === "flex";
    const before = horizontal
      ? event.clientX < bounds.left + bounds.width / 2
      : event.clientY < bounds.top + bounds.height / 2;
    nav.insertBefore(drag.placeholder, before ? target : target.nextSibling);
    drag.moved =
      drag.initialOrder !==
      [...nav.querySelectorAll("button[data-page],.project-tool-placeholder")]
        .map(item => item.dataset.page || drag.button.dataset.page)
        .join(",");
  });
  const finishDrag = event => {
    const drag = activeDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    clearTimeout(drag.timer);
    if (drag.started) {
      nav.insertBefore(drag.button, drag.placeholder);
      drag.placeholder.remove();
      drag.button.classList.remove("is-reordering");
      drag.button.style.cssText = "";
      if (drag.moved) saveProjectToolOrder();
      suppressNextClick = true;
      window.setTimeout(() => {
        suppressNextClick = false;
      }, 0);
    } else if (drag.scrolling) {
      suppressNextClick = true;
      window.setTimeout(() => {
        suppressNextClick = false;
      }, 0);
    }
    activeDrag = null;
  };
  document.addEventListener("pointerup", finishDrag);
  document.addEventListener("pointercancel", finishDrag);
  nav.addEventListener(
    "click",
    event => {
      if (!suppressNextClick) return;
      suppressNextClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true
  );
}
