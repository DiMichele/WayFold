import {
  LANG_OPTIONS,
  applyStatic,
  emitLangChange,
  getLang,
  onLangChange,
  setLang,
  t,
  type Lang,
} from "./i18n.ts";

const FLAG_CODES: Record<Lang, string> = {
  it: "IT",
  en: "GB",
  fr: "FR",
  es: "ES",
  de: "DE",
};

export function initChrome(): void {
  initLangMenu();
  applyStatic();
  initFpsMenus();
  initModeInfo();
}

function initLangMenu(): void {
  const toggle = document.getElementById("langToggle");
  const menu = document.getElementById("langMenu");
  if (!toggle || !menu) return;

  if (!menu.childElementCount) {
    for (const opt of LANG_OPTIONS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lang-opt";
      btn.dataset.lang = opt.id;
      btn.setAttribute("role", "option");
      btn.innerHTML = `<span class="lang-flag">${FLAG_CODES[opt.id]}</span><span>${opt.name}</span>`;
      menu.append(btn);
    }
  }

  const refresh = () => {
    const lang = getLang();
    const flag = document.getElementById("langFlag");
    if (flag) flag.textContent = FLAG_CODES[lang] ?? "IT";
    menu.querySelectorAll<HTMLButtonElement>(".lang-opt").forEach((el) => {
      const on = el.dataset.lang === lang;
      el.classList.toggle("on", on);
      el.setAttribute("aria-selected", on ? "true" : "false");
    });
    toggle.setAttribute("aria-label", t("lang.label"));
    toggle.setAttribute("aria-expanded", menu.classList.contains("open") ? "true" : "false");
  };

  document.addEventListener("click", () => {
    menu.classList.remove("open");
    refresh();
  });

  toggle.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = menu.classList.toggle("open");
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
  });

  menu.querySelectorAll<HTMLButtonElement>(".lang-opt").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const lang = el.dataset.lang as Lang | undefined;
      if (lang && lang !== getLang()) {
        setLang(lang);
        emitLangChange();
      }
      menu.classList.remove("open");
      refresh();
    });
  });

  refresh();
}

const MODE_INFO: Record<string, { title: string; body: string }> = {
  files: { title: "nav.files", body: "info.files" },
  diode: { title: "nav.diode", body: "info.diode" },
  net: { title: "nav.net", body: "info.net" },
};

function initModeInfo(): void {
  const dialog = document.createElement("dialog");
  dialog.className = "mode-info-dialog";
  dialog.innerHTML = `<div class="mode-info-panel"><header class="mode-info-head"><h2 id="mode-info-title"></h2><button type="button" class="mode-info-close" data-i18n-aria="info.close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header><div class="mode-info-body"></div></div>`;
  document.body.append(dialog);
  const title = dialog.querySelector<HTMLElement>("#mode-info-title")!;
  const body = dialog.querySelector<HTMLElement>(".mode-info-body")!;
  const close = dialog.querySelector<HTMLButtonElement>(".mode-info-close")!;
  let current = "files";

  const fill = (id: string) => {
    const spec = MODE_INFO[id];
    if (!spec) return;
    current = id;
    title.textContent = t(spec.title);
    body.replaceChildren();
    for (const paragraph of t(spec.body).split("\n\n")) {
      const p = document.createElement("p");
      p.textContent = paragraph;
      body.append(p);
    }
    close.setAttribute("aria-label", t("info.close"));
  };

  const open = (id: string) => {
    fill(id);
    if (!dialog.open) dialog.showModal();
  };

  const button = (id: string) => {
    const control = document.createElement("button");
    control.type = "button";
    control.className = "mode-info";
    control.dataset.modeInfo = id;
    control.setAttribute("aria-label", t("info.open"));
    control.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>`;
    control.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      open(id);
    });
    return control;
  };

  document.querySelectorAll<HTMLElement>(".relay-view-heading--files").forEach((el) => el.append(button("files")));
  document.querySelectorAll<HTMLElement>(".relay-view-heading--diode").forEach((el) => el.append(button("diode")));
  document.querySelectorAll<HTMLElement>(".relay-view-heading--net").forEach((el) => el.append(button("net")));
  document.querySelectorAll<HTMLElement>(".optic-card--file").forEach((el) => el.append(button("files")));
  document.querySelectorAll<HTMLElement>(".optic-card--diode").forEach((el) => el.append(button("diode")));
  document.querySelectorAll<HTMLElement>(".optic-card--network").forEach((el) => el.append(button("net")));

  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  onLangChange(() => {
    document.querySelectorAll<HTMLButtonElement>(".mode-info").forEach((el) => {
      el.setAttribute("aria-label", t("info.open"));
    });
    if (dialog.open) fill(current);
  });
}

function initFpsMenus(): void {
  document.querySelectorAll<HTMLSelectElement>(".diode-fps select").forEach((select) => enhanceSelect(select, false));
  document.querySelectorAll<HTMLSelectElement>("#cfg-color, #dx-color, #net-color, [data-camera-picker]").forEach((select) => enhanceSelect(select, true));
  document.addEventListener("click", () => {
    document.querySelectorAll<HTMLElement>(".diode-fps-menu").forEach((menu) => {
      menu.hidden = true;
      menu.parentElement?.querySelector(".diode-fps-value")?.setAttribute("aria-expanded", "false");
    });
  });
  onLangChange(() => {
    document.querySelectorAll<HTMLSelectElement>(".diode-fps-native").forEach((select) => select.dispatchEvent(new Event("relay:select-sync")));
  });
}

/** The native popup is a light system menu and overlaps the dark control. */
function enhanceSelect(select: HTMLSelectElement, labeled: boolean): void {
  if (select.dataset.fpsMenu === "1" || !select.parentElement) return;
  select.dataset.fpsMenu = "1";
  select.classList.add("diode-fps-native");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");

  const button = document.createElement("button");
  button.type = "button";
  button.className = "diode-fps-value";
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  const label = select.getAttribute("aria-label");
  if (label) button.setAttribute("aria-label", label);
  const labelId = select.getAttribute("aria-labelledby");
  if (labelId) {
    button.id = `${select.id}-trigger`;
    button.setAttribute("aria-labelledby", `${labelId} ${button.id}`);
  }

  const menu = document.createElement("div");
  menu.className = "diode-fps-menu";
  menu.setAttribute("role", "listbox");
  menu.hidden = true;

  const shell = document.createElement("span");
  shell.className = labeled ? "diode-opt" : "diode-fps-shell";

  const sync = () => {
    const signature = [...select.options].map((option) => `${option.value}\u0000${option.textContent}`).join("\u0001");
    if (menu.dataset.values !== signature) {
      menu.dataset.values = signature;
      menu.replaceChildren();
      for (const option of select.options) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "diode-fps-opt";
        item.setAttribute("role", "option");
        item.dataset.value = option.value;
        item.textContent = option.textContent?.trim() || option.value;
        item.addEventListener("click", (event) => {
          event.stopPropagation();
          if (select.disabled) return;
          if (select.value !== option.value) {
            select.value = option.value;
            select.dispatchEvent(new Event("change", { bubbles: true }));
          }
          sync();
          menu.hidden = true;
          button.setAttribute("aria-expanded", "false");
        });
        menu.append(item);
      }
    }
    const selected = select.selectedOptions[0];
    button.textContent = selected?.textContent?.trim() || select.value || "—";
    button.disabled = select.disabled;
    menu.querySelectorAll<HTMLButtonElement>(".diode-fps-opt").forEach((opt) => {
      const on = opt.dataset.value === select.value;
      opt.classList.toggle("is-on", on);
      opt.setAttribute("aria-selected", on ? "true" : "false");
    });
  };

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (select.disabled) return;
    const willOpen = menu.hidden;
    document.querySelectorAll<HTMLElement>(".diode-fps-menu").forEach((other) => {
      if (other !== menu) other.hidden = true;
    });
    menu.hidden = !willOpen;
    button.setAttribute("aria-expanded", willOpen ? "true" : "false");
    if (willOpen) {
      select.dispatchEvent(new Event("relay:select-open"));
      menu.style.top = "";
      menu.style.bottom = "";
      const spaceBelow = window.innerHeight - button.getBoundingClientRect().bottom;
      if (spaceBelow < menu.scrollHeight + 12) {
        menu.style.top = "auto";
        menu.style.bottom = "calc(100% + .35rem)";
      }
    }
  });

  select.addEventListener("change", sync);
  select.addEventListener("relay:select-sync", sync);
  // A click on the surrounding control used to activate the native popup.
  const blockNativePopup = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  for (const type of ["pointerdown", "mousedown", "mouseup", "click", "keydown"]) {
    select.addEventListener(type, blockNativePopup);
  }
  const pill = select.parentElement;
  if (pill?.classList.contains("diode-fps")) {
    pill.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest(".diode-fps-value, .diode-fps-menu")) return;
      event.preventDefault();
      event.stopPropagation();
      if (!select.disabled) button.click();
    });
  }
  new MutationObserver(sync).observe(select, { childList: true, attributes: true, attributeFilter: ["disabled"] });
  shell.append(button, menu);
  select.insertAdjacentElement("afterend", shell);
  sync();
}
