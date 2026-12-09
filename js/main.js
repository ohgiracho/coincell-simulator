(function () {
  const data = window.COIN_CELL_DATA;
  const scoring = window.COIN_CELL_SCORING;
  const visuals = window.COIN_CELL_VISUALS;
  const charts = window.COIN_CELL_CHARTS;
  const i18n = window.COIN_CELL_I18N;
  const app = document.querySelector("#app");
  const historyKey = "coin-cell-sim-history";

  let state = createInitialState();
  let activeModalCleanup = null;
  let globalBound = false;

  function t(key, vars) {
    return i18n ? i18n.t(key, vars) : key;
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"]/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;"
    })[ch]);
  }

  function createInitialState() {
    return {
      screen: "setup",
      cellType: "cathode",
      objective: "balanced",
      assemblyMode: data.defaultAssemblyMode || "easy",
      shuffledTrayOrder: null,
      twistEvents: 0,
      prep: {
        drying: "standard",
        glovebox: "stable"
      },
      stepIndex: 0,
      layers: [],
      actions: [],
      mistakes: [],
      completedStepIds: [],
      autoCompletedCount: 0,
      activePreset: null,
      punchQuality: 95,
      messageKey: "messages.idle",
      messageVars: {},
      messageText: "",
      scores: scoring.createScores(),
      flags: {},
      result: null,
      resultSaved: false,
      /* v3 flow: punch → interactive antechamber entry purge → assembly → cleanup tail. */
      prepApplied: false,
      punchDone: false,
      entryPurgeDone: false,
      entryShortages: [],
      entryPacked: [],
      mascotMood: "normal",
      mascotKey: "mascot.setup",
      mascotVars: {},
      stageKey: "setup",
      labPrep: {
        dryElectrode: false,
        hexaneClean: false,
        driedKimtech: false,
        safeTools: false,
        wasteKilling: false,
        /* Set by openEntryPurgeModal() on completion (presets still provide 5 / 2). */
        purgeCycles: 0
      }
    };
  }

  function setMessage(key, vars) {
    state.messageKey = key;
    state.messageVars = vars || {};
    state.messageText = "";
  }

  /* ---------------------------------------------------------------- Mascot, stage HUD & shared FX helpers */
  const STAGE_KEYS = ["setup", "preflight", "punch", "entryPurge", "assembly", "cleanup", "result"];
  const CLEANUP_STEP_IDS = ["foil-bundle-out", "inside-cleanup-hexane", "glove-take-out", "waste-killing", "glove-ethanol-sweat", "chamber-vacuum"];
  /* Step kinds that never push a cross-section layer (dropDose still adds the wetting layer). */
  const NO_LAYER_KINDS = ["press", "pressClean", "attach", "kill", "hexane", "exitPurge", "gloveWipe", "vacuumHold", "glovePressure", "gloveHexane", "chamberUnload", "benchSetup", "metalRollPunch", "foilBundleOut", "insideClean", "gloveEthanol"];
  const MASCOT_MOOD_KEYS = ["normal", "happy", "panic", "proud"];

  function replaceWithHtml(el, html) {
    if (!el) {
      return null;
    }
    const tpl = document.createElement("template");
    tpl.innerHTML = String(html).trim();
    const next = tpl.content.firstElementChild;
    if (next) {
      el.replaceWith(next);
    }
    return next;
  }

  function setText(el, text) {
    if (el && el.textContent !== text) {
      el.textContent = text;
    }
  }

  function safeMood(mood) {
    return MASCOT_MOOD_KEYS.includes(mood) ? mood : "normal";
  }

  /* compact (setup / preflight): mentor greeting first, status message second.
     full (assembly): live status message first, mentor comment second. */
  function renderMascotBanner(variant) {
    const compact = variant === "compact";
    const mood = safeMood(state.mascotMood);
    const mascotText = state.mascotKey ? t(state.mascotKey, state.mascotVars) : "";
    const message = currentMessage();
    const main = compact ? (mascotText || message) : message;
    const sub = compact ? (mascotText ? message : "") : mascotText;
    return `
      <div class="mascot-banner is-mood-${mood}${compact ? " is-compact" : ""}" data-mascot-variant="${compact ? "compact" : "full"}" role="status" aria-live="polite">
        <div class="mascot-avatar">${visuals.renderMascot(mood)}</div>
        <div class="speech-bubble">
          <p class="bubble-main">${esc(main)}</p>
          ${sub ? `<p class="bubble-sub">${esc(sub)}</p>` : ""}
        </div>
      </div>
    `;
  }

  function setMascot(mood, key, vars) {
    state.mascotMood = safeMood(mood);
    state.mascotKey = key || "";
    state.mascotVars = vars || {};
    const banner = app.querySelector(".mascot-banner");
    if (banner) {
      replaceWithHtml(banner, renderMascotBanner(banner.dataset.mascotVariant));
    }
  }

  function resolveStage(activeStage) {
    if (activeStage === "assembly") {
      const step = getSequence()[state.stepIndex];
      if (step && CLEANUP_STEP_IDS.includes(step.id)) {
        return "cleanup";
      }
    }
    return STAGE_KEYS.includes(activeStage) ? activeStage : "setup";
  }

  function renderStageHud(activeStage) {
    const current = resolveStage(activeStage);
    state.stageKey = current;
    const currentIndex = STAGE_KEYS.indexOf(current);
    const items = STAGE_KEYS.map((key, index) => {
      const status = index < currentIndex ? "is-done" : index === currentIndex ? "is-current" : "is-upcoming";
      return `
        <li class="stage-hud-item ${status}" data-stage="${key}"${index === currentIndex ? ' aria-current="step"' : ""}>
          <span class="stage-hud-dot tabular">${index < currentIndex ? "✓" : index + 1}</span>
          <span class="stage-hud-label">${esc(i18n.t("stageHud." + key))}</span>
        </li>
      `;
    }).join("");
    return `<nav class="stage-hud" aria-label="Process Stages"><ol class="stage-hud-list">${items}</ol></nav>`;
  }

  /* Live HUD update while a pre-assembly modal (punch / entry purge) is open over the preflight screen. */
  function refreshStageHud(activeStage) {
    const nav = app.querySelector(".stage-hud");
    if (nav) {
      replaceWithHtml(nav, renderStageHud(activeStage));
    } else {
      state.stageKey = resolveStage(activeStage);
    }
  }

  /* Small in-modal mentor strip (avatar + one feedback line). */
  function renderMascotMini(mood, text) {
    const m = safeMood(mood);
    return `
      <div class="mascot-mini is-mood-${m}" data-mascot-mini data-mood="${m}">
        <span class="mascot-mini-avatar" data-mini-avatar>${visuals.renderMascot(m)}</span>
        <p class="mascot-mini-text" data-mini-text role="status" aria-live="polite">${esc(text)}</p>
      </div>
    `;
  }

  function updateMascotMini(root, mood, text) {
    if (!root) {
      return;
    }
    const m = safeMood(mood);
    if (root.dataset.mood !== m) {
      root.dataset.mood = m;
      root.className = `mascot-mini is-mood-${m}`;
      const avatar = root.querySelector("[data-mini-avatar]");
      if (avatar) {
        avatar.innerHTML = visuals.renderMascot(m);
      }
    }
    const textEl = root.querySelector("[data-mini-text]");
    if (textEl && typeof text === "string") {
      textEl.textContent = text;
    }
    bounceEl(root);
  }

  function canAnimate(el) {
    return Boolean(el) && typeof el.animate === "function";
  }

  function restartClass(el, cls, ms) {
    if (!el) {
      return;
    }
    el.classList.remove(cls);
    void el.offsetWidth; // restart CSS animation
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), ms || 600);
  }

  /* baseTransform keeps absolutely-centred elements (translate(-50%,-50%)) in place while shaking. */
  function shakeEl(el, baseTransform) {
    if (!el) {
      return;
    }
    restartClass(el, "is-shake", 520);
    if (canAnimate(el)) {
      const base = baseTransform ? `${baseTransform} ` : "";
      el.animate([
        { transform: `${base}translateX(0)` },
        { transform: `${base}translateX(-9px)` },
        { transform: `${base}translateX(8px)` },
        { transform: `${base}translateX(-6px)` },
        { transform: `${base}translateX(4px)` },
        { transform: `${base}translateX(0)` }
      ], { duration: 440, easing: "ease-out" });
    }
  }

  function bounceEl(el, baseTransform) {
    if (!canAnimate(el)) {
      return;
    }
    const base = baseTransform ? `${baseTransform} ` : "";
    el.animate([
      { transform: `${base}scale(1)` },
      { transform: `${base}scale(1.06)` },
      { transform: `${base}scale(0.98)` },
      { transform: `${base}scale(1)` }
    ], { duration: 320, easing: "ease-out" });
  }

  function fadeInEl(el) {
    if (!canAnimate(el)) {
      return;
    }
    el.animate([
      { opacity: 0, transform: "translateY(10px)" },
      { opacity: 1, transform: "translateY(0)" }
    ], { duration: 260, easing: "ease-out" });
  }

  /* Bouncy comic stamp. Returns the hide timer id (0 when persistent) so callers can clear it on cleanup. */
  function popStamp(el, text, holdMs) {
    if (!el) {
      return 0;
    }
    el.textContent = text;
    el.hidden = false;
    restartClass(el, "is-pop", 700);
    if (canAnimate(el)) {
      el.animate([
        { transform: "scale(0.3) rotate(-16deg)", opacity: 0 },
        { transform: "scale(1.18) rotate(-6deg)", opacity: 1, offset: 0.6 },
        { transform: "scale(1) rotate(-8deg)", opacity: 1 }
      ], { duration: 460, easing: "cubic-bezier(.2,1.5,.4,1)", fill: "forwards" });
    }
    if (holdMs === 0) {
      return 0;
    }
    return setTimeout(() => {
      el.hidden = true;
    }, holdMs || 1400);
  }

  /* Analog antechamber gauge: 0.00 MPa at the right, -0.10 MPa at the left, green zone <= -0.092 MPa. */
  const GAUGE_CX = 60;
  const GAUGE_CY = 64;
  const GAUGE_R = 48;

  function gaugeAngleDeg(pressure) {
    return (scoring.clamp(-(Number(pressure) || 0), 0, 0.1) / 0.1) * 180;
  }

  function gaugePoint(pressure, radius) {
    const a = (gaugeAngleDeg(pressure) * Math.PI) / 180;
    return {
      x: (GAUGE_CX + radius * Math.cos(a)).toFixed(2),
      y: (GAUGE_CY - radius * Math.sin(a)).toFixed(2)
    };
  }

  function renderPressureGauge() {
    const left = gaugePoint(-0.1, GAUGE_R);
    const right = gaugePoint(0, GAUGE_R);
    const green = gaugePoint(-0.092, GAUGE_R);
    const ticks = [];
    for (let i = 0; i <= 10; i += 1) {
      const p = -i * 0.01;
      const major = i % 5 === 0;
      const outer = gaugePoint(p, GAUGE_R - 6);
      const inner = gaugePoint(p, GAUGE_R - (major ? 14 : 10));
      ticks.push(`<line x1="${outer.x}" y1="${outer.y}" x2="${inner.x}" y2="${inner.y}" stroke="#334155" stroke-width="${major ? 1.8 : 1}"/>`);
      if (major) {
        const lp = gaugePoint(p, GAUGE_R - 22);
        const lx = i === 0 ? Number(lp.x) - 3 : i === 10 ? Number(lp.x) + 4 : Number(lp.x);
        const ly = (i === 0 || i === 10) ? GAUGE_CY - 7 : Number(lp.y) + 2.5;
        ticks.push(`<text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" text-anchor="middle" font-size="6.5" font-weight="600" fill="#334155">${p === 0 ? "0.00" : p.toFixed(2)}</text>`);
      }
    }
    return `
      <svg class="pressure-gauge" data-pressure-gauge viewBox="0 0 120 80" role="img" aria-label="MPa">
        <path d="M${GAUGE_CX - GAUGE_R - 6} ${GAUGE_CY} A${GAUGE_R + 6} ${GAUGE_R + 6} 0 0 1 ${GAUGE_CX + GAUGE_R + 6} ${GAUGE_CY} Z" fill="#F8FAFC" stroke="#0F172A" stroke-width="2"/>
        <path d="M${left.x} ${left.y} A${GAUGE_R} ${GAUGE_R} 0 0 1 ${right.x} ${right.y}" fill="none" stroke="#CBD5E1" stroke-width="7"/>
        <path class="gauge-green" d="M${left.x} ${left.y} A${GAUGE_R} ${GAUGE_R} 0 0 1 ${green.x} ${green.y}" fill="none" stroke="#22C55E" stroke-width="7"/>
        ${ticks.join("")}
        <g class="gauge-needle" data-gauge-needle transform="rotate(0 ${GAUGE_CX} ${GAUGE_CY})">
          <line x1="${GAUGE_CX - 6}" y1="${GAUGE_CY}" x2="${GAUGE_CX + GAUGE_R - 8}" y2="${GAUGE_CY}" stroke="#DC2626" stroke-width="2.6" stroke-linecap="round"/>
        </g>
        <circle cx="${GAUGE_CX}" cy="${GAUGE_CY}" r="4.6" fill="#0F172A"/>
        <text x="${GAUGE_CX}" y="${GAUGE_CY + 13}" text-anchor="middle" font-size="7" font-weight="700" fill="#0F172A">MPa</text>
      </svg>
    `;
  }

  function setGaugeNeedle(svg, pressure) {
    if (!svg) {
      return;
    }
    const needle = svg.querySelector("[data-gauge-needle]");
    if (needle) {
      needle.setAttribute("transform", `rotate(${(-gaugeAngleDeg(pressure)).toFixed(2)} ${GAUGE_CX} ${GAUGE_CY})`);
    }
    svg.classList.toggle("is-vacuum", pressure <= -0.092);
  }

  function formatMPa(pressure) {
    return `${(Math.abs(pressure) < 0.0005 ? 0 : pressure).toFixed(3)} MPa`;
  }

  /* Shared main-glovebox pressure bar (-2.0 .. +10.0 mbar, green band +1.0 .. +5.0 mbar). */
  function renderBoxPressurePanel(prefix, fillBtnAttr) {
    return `
      <div class="box-pressure-panel" data-${prefix}-box-panel>
        <div class="box-pressure-head">
          <span>${esc(t("modals.entryPurge.boxPressureLabel"))}</span>
          <strong class="tabular box-mbar-val" data-${prefix}-box-val>+3.2 mbar</strong>
          <span class="box-status-badge is-ok" data-${prefix}-box-badge>${esc(t("modals.entryPurge.boxOkBadge"))}</span>
        </div>
        <div class="box-pressure-bar">
          <span class="box-pressure-zone" style="left:25%; width:33.33%"></span>
          <span class="box-pressure-needle" data-${prefix}-box-needle style="left:43.3%"></span>
        </div>
        ${fillBtnAttr ? `
          <div class="box-pressure-actions">
            <button class="tool-button compact-btn" type="button" ${fillBtnAttr}>${esc(t("modals.entryPurge.boxArFillBtn"))}</button>
          </div>
        ` : ""}
      </div>
    `;
  }

  function updateBoxPressurePanel(root, prefix, mbar, badgeText, badgeTone) {
    const valEl = root.querySelector(`[data-${prefix}-box-val]`);
    const badgeEl = root.querySelector(`[data-${prefix}-box-badge]`);
    const needleEl = root.querySelector(`[data-${prefix}-box-needle]`);
    const panelEl = root.querySelector(`[data-${prefix}-box-panel]`);
    const sign = mbar >= 0 ? "+" : "";
    setText(valEl, `${sign}${mbar.toFixed(1)} mbar`);
    if (needleEl) {
      const pct = scoring.clamp(((mbar + 2) / 12) * 100, 2, 98);
      needleEl.style.left = `${pct.toFixed(1)}%`;
    }
    if (badgeEl && badgeText) {
      setText(badgeEl, badgeText);
      badgeEl.className = `box-status-badge is-${badgeTone || "ok"}`;
    }
    if (panelEl) {
      panelEl.classList.toggle("is-low", mbar < 0.8);
      panelEl.classList.toggle("is-high", mbar > 6.5);
      panelEl.classList.toggle("is-critical", mbar >= 8.2);
    }
  }

  function currentMessage() {
    if (state.messageText) {
      return state.messageText;
    }
    return state.messageKey ? t(state.messageKey, state.messageVars) : "";
  }

  function getSequence() {
    return data.cellTypes[state.cellType].sequence;
  }

  /* Legacy ids: "guided" -> "easy", "blind" -> "hard". Unknown ids fall back to the default. */
  function normalizeMode(mode) {
    if (mode === "guided") return "easy";
    if (mode === "blind") return "hard";
    if (mode && Object.prototype.hasOwnProperty.call(data.assemblyModes, mode)) return mode;
    return data.defaultAssemblyMode || "easy";
  }

  function getModeConfig() {
    state.assemblyMode = normalizeMode(state.assemblyMode);
    return data.assemblyModes[state.assemblyMode] || data.assemblyModes.easy;
  }

  function isHardMode() {
    return normalizeMode(state.assemblyMode) === "hard";
  }

  function shuffleArray(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function reshuffleTray() {
    state.shuffledTrayOrder = shuffleArray(data.trayOrder);
    return state.shuffledTrayOrder;
  }

  /* Ensures a valid shuffled order exists (same members as data.trayOrder). */
  function ensureShuffledTray() {
    const order = state.shuffledTrayOrder;
    const valid = Array.isArray(order)
      && order.length === data.trayOrder.length
      && data.trayOrder.every((key) => order.includes(key));
    return valid ? order : reshuffleTray();
  }

  function getPartLabel(partKey) {
    if (partKey === "electrode") {
      return data.cellTypes[state.cellType].electrodeLabel;
    }
    return data.parts[partKey].label;
  }

  function renderBar(score, tone) {
    const pct = scoring.clamp(Math.round(Number(score) || 0), 0, 100);
    const toneClass = tone ? ` bar-fill--${tone}` : "";
    return `<div class="bar-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span class="bar-fill${toneClass}" style="width:${pct}%"></span></div>`;
  }

  function updateChromeText() {
    const lang = i18n.getLang();
    document.documentElement.lang = lang;
    document.title = t("app.title");

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
      el.setAttribute("aria-label", t(el.dataset.i18nAria));
    });
    document.querySelectorAll("[data-lang]").forEach((btn) => {
      const active = btn.dataset.lang === lang;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
  }

  function rerenderActiveScreen() {
    closeModal();
    if (state.screen === "preflight") {
      renderPreflight();
    } else if (state.screen === "assembly") {
      renderAssembly();
    } else if (state.screen === "result") {
      state.result = scoring.calculateResults(state, data, i18n.getLang());
      showResult();
    } else {
      renderSetup();
    }
  }

  function bindGlobalControls() {
    if (globalBound) {
      return;
    }
    globalBound = true;

    document.querySelectorAll("[data-action='reset']").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeModal();
        const prevCell = state.cellType;
        const prevObj = state.objective;
        const prevMode = state.assemblyMode;
        state = createInitialState();
        state.cellType = prevCell;
        state.objective = prevObj;
        state.assemblyMode = prevMode;
        renderSetup();
      });
    });

    document.querySelectorAll("[data-action='history']").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeModal();
        renderHistory();
      });
    });

    document.querySelectorAll("[data-lang]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextLang = btn.dataset.lang;
        if (nextLang === i18n.getLang()) {
          return;
        }
        i18n.setLang(nextLang);
        updateChromeText();
        rerenderActiveScreen();
      });
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && app.querySelector(".modal-backdrop")) {
        closeModal();
      }
    });
  }

  /* ---------------------------------------------------------------- Modal manager */
  function closeModal() {
    if (typeof activeModalCleanup === "function") {
      try {
        activeModalCleanup();
      } catch (err) {
        /* ignore cleanup errors */
      }
      activeModalCleanup = null;
    }
    app.querySelectorAll(".modal-backdrop").forEach((node) => node.remove());
  }

  function openModal(contentHtml, onCleanup) {
    closeModal();
    activeModalCleanup = typeof onCleanup === "function" ? onCleanup : null;

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = contentHtml;
    app.appendChild(backdrop);

    const card = backdrop.querySelector(".modal-card");
    if (card && !card.querySelector("[data-modal-close]")) {
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "modal-close-btn";
      closeBtn.dataset.modalClose = "1";
      closeBtn.setAttribute("aria-label", t("common.close"));
      closeBtn.textContent = "×";
      card.appendChild(closeBtn);
    }

    backdrop.querySelectorAll("[data-modal-close]").forEach((btn) => {
      btn.addEventListener("click", closeModal);
    });

    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) {
        closeModal();
      }
    });

    return backdrop;
  }

  /* ---------------------------------------------------------------- Step & scoring helpers */
  function recordMistake(mistakeKey, vars) {
    state.mistakes.push({
      key: mistakeKey,
      vars: vars || {}
    });
    if (!state.flags) {
      state.flags = {};
    }
    if (mistakeKey === "separatorBreach") {
      state.flags.separatorBreach = true;
    }
    state.scores.stacking = scoring.clamp(state.scores.stacking - 2, 0, 100);
    state.scores.contamination = scoring.clamp(state.scores.contamination - 1, 0, 100);
  }

  function formatMistake(mistake) {
    if (mistake.key) {
      return {
        title: t(`mistakes.${mistake.key}.title`),
        detail: t(`mistakes.${mistake.key}.detail`, mistake.vars || {})
      };
    }
    return {
      title: esc(mistake.title || ""),
      detail: esc(mistake.detail || "")
    };
  }

  function addLayer(step, quality, detail) {
    const part = data.parts[step.partKey];
    const label = step.layerName || part.layerLabel;
    const offset = detail && typeof detail.offset === "number" ? detail.offset : 0;
    state.layers.push({
      partKey: step.partKey,
      label,
      className: part.className,
      quality,
      offset
    });
  }

  /* opts.keepMessage / opts.keepMascot: keep a message / mascot the minigame already set
     (e.g. dropGood, exitPurgeDone, vacuumHoldDone) instead of the generic stepDone text. */
  function completeStep(step, quality, detail = {}, opts = {}) {
    closeModal();
    scoring.applyQuality(state, step, quality, detail);
    state.completedStepIds.push(step.id);
    state.actions.push({
      stepId: step.id,
      partKey: step.partKey,
      quality,
      detail
    });

    if (!detail.noLayer && !NO_LAYER_KINDS.includes(step.kind)) {
      addLayer(step, quality, detail);
    }

    if (detail.autoCompleted) {
      state.autoCompletedCount += 1;
      setMessage("messages.autoDone", { step: step.title, quality });
    } else if (opts.keepMessage) {
      /* message already set by the minigame */
    } else if (step.kind === "press") {
      setMessage("messages.pressDone", { quality });
    } else {
      setMessage("messages.stepDone", { step: step.title, quality });
    }

    if (!opts.keepMascot) {
      if (detail.twistEvent) {
        setMascot("normal", "mascot.twistDrop");
      } else if (quality >= 85) {
        setMascot("happy", "mascot.goodStep");
      } else {
        setMascot("normal", "");
      }
    }

    state.stepIndex += 1;
    renderAssembly();
  }

  /* ---------------------------------------------------------------- Quick Preset Simulator */
  function runPresetSimulation(presetId) {
    closeModal();
    const preset = data.presets[presetId];
    if (!preset) {
      return;
    }
    const keepCell = state.cellType;
    const keepObj = state.objective;
    const keepMode = state.assemblyMode;

    state = createInitialState();
    state.cellType = keepCell;
    state.objective = keepObj;
    state.assemblyMode = keepMode;
    state.prep = Object.assign({}, preset.prep);
    state.labPrep = Object.assign({}, preset.labPrep);
    state.activePreset = presetId;
    state.scores = scoring.applyPrep(scoring.createScores(), state.prep, data);
    /* Presets skip the interactive antechamber: purgeCycles comes from preset.labPrep (5 or 2). */
    state.entryPurgeDone = true;
    state.punchDone = true;
    state.prepApplied = true;

    applyLabPrepScore(true);

    const punchStep = { kind: "punch", partKey: "electrode" };
    scoring.applyQuality(state, punchStep, preset.punchQuality);
    if (preset.punchQuality < 75) {
      recordMistake("punch", { quality: preset.punchQuality });
    }

    const sequence = getSequence();
    sequence.forEach((step) => {
      const override = (preset.steps && preset.steps[step.id]) || null;
      const quality = override ? override.quality : preset.defaultQuality;
      const detail = override && override.detail ? Object.assign({}, override.detail) : {};

      scoring.applyQuality(state, step, quality, detail);
      state.completedStepIds.push(step.id);
      state.actions.push({ stepId: step.id, partKey: step.partKey, quality, detail });
      if (!detail.noLayer && !NO_LAYER_KINDS.includes(step.kind)) {
        addLayer(step, quality, detail);
      }

      if (override && step.id === "electrode") {
        recordMistake("tap", { distance: detail.tapDistance || Math.abs(detail.offset || 0) * 4 });
      } else if (override && step.id === "separator") {
        recordMistake("separatorBreach");
      } else if (override && detail.offset) {
        recordMistake("tweezer", {
          step: step.title,
          pressure: detail.tweezerPressure || 85,
          wobble: detail.wobble || 10,
          scratch: detail.scratch || 6
        });
      }
    });

    state.stepIndex = sequence.length;
    showResult();
  }

  /* ---------------------------------------------------------------- Setup Screen */
  function renderPrepControl(groupKey) {
    const group = data.prepOptions[groupKey];
    const options = Object.entries(group.options)
      .map(([key, option]) => `
        <button class="segmented-option ${state.prep[groupKey] === key ? "is-selected" : ""}" type="button" data-prep-group="${groupKey}" data-prep-value="${key}">
          <strong>${esc(option.label)}</strong>
          <span>${esc(option.hint)}</span>
        </button>
      `)
      .join("");

    return `
      <div class="prep-group">
        <h3>${esc(group.label)}</h3>
        <div class="segmented-group">${options}</div>
      </div>
    `;
  }

  function renderSetup() {
    state.screen = "setup";
    state.assemblyMode = normalizeMode(state.assemblyMode);
    state.mascotMood = "normal";
    state.mascotKey = "mascot.setup";
    state.mascotVars = {};

    const cellCards = Object.values(data.cellTypes)
      .map((cell) => `
        <button class="choice-card ${state.cellType === cell.id ? "is-selected" : ""}" type="button" data-cell="${cell.id}">
          <span class="choice-kicker">${esc(t("setup.cellKicker"))}</span>
          <strong>${esc(cell.label)}</strong>
          <span>${esc(cell.description)}</span>
        </button>
      `)
      .join("");

    const objectiveCards = Object.entries(data.objectives)
      .map(([key, objective]) => `
        <button class="option-chip ${state.objective === key ? "is-selected" : ""}" type="button" data-objective="${key}">
          <strong>${esc(objective.label)}</strong>
          <span>${esc(objective.description)}</span>
        </button>
      `)
      .join("");

    const modeCards = Object.entries(data.assemblyModes)
      .map(([key, mode]) => `
        <button class="option-chip ${state.assemblyMode === key ? "is-selected" : ""}" type="button" data-mode="${key}">
          <strong>${esc(mode.label)}</strong>
          <span>${esc(mode.description)}</span>
        </button>
      `)
      .join("");

    app.innerHTML = `
      ${renderStageHud("setup")}
      <section class="setup-layout">
        <div class="setup-main card">
          ${renderMascotBanner("compact")}
          <div class="section-heading">
            <p class="eyebrow">${esc(t("setup.eyebrow"))}</p>
            <h2>${esc(t("setup.title"))}</h2>
          </div>
          <div class="choice-grid">${cellCards}</div>

          <div class="section-heading compact">
            <p class="eyebrow">${esc(t("setup.goalEyebrow"))}</p>
            <h2>${esc(t("setup.goalTitle"))}</h2>
          </div>
          <div class="option-grid">${objectiveCards}</div>

          <div class="section-heading compact">
            <p class="eyebrow">${esc(t("setup.modeEyebrow"))}</p>
            <h2>${esc(t("setup.modeTitle"))}</h2>
          </div>
          <div class="choice-grid compact-grid">${modeCards}</div>
        </div>

        <aside class="notebook-panel card">
          <div class="panel-title">
            <h2>${esc(t("setup.prepTitle"))}</h2>
          </div>
          ${renderPrepControl("drying")}
          ${renderPrepControl("glovebox")}
          <div class="start-panel">
            <button class="primary-button full-button" type="button" data-start>${esc(t("setup.start"))}</button>
            <p class="muted-copy">${esc(t("setup.startHint"))}</p>
          </div>
          <div class="prep-group quick-sim-box">
            <h3>${esc(t("setup.quickTitle"))}</h3>
            <p class="muted-copy">${esc(t("setup.quickDesc"))}</p>
            <div class="quick-actions">
              <button class="ghost-button" type="button" data-preset="standard">${esc(t("setup.quickStandard"))}</button>
              <button class="ghost-button" type="button" data-preset="wet">${esc(t("setup.quickWet"))}</button>
              <button class="ghost-button danger-ghost" type="button" data-preset="short">${esc(t("setup.quickShort"))}</button>
            </div>
          </div>
        </aside>
      </section>
    `;

    app.querySelectorAll("[data-cell]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.cellType = btn.dataset.cell;
        renderSetup();
      });
    });

    app.querySelectorAll("[data-objective]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.objective = btn.dataset.objective;
        renderSetup();
      });
    });

    app.querySelectorAll("[data-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.assemblyMode = normalizeMode(btn.dataset.mode);
        if (state.assemblyMode === "hard") {
          reshuffleTray();
        }
        renderSetup();
      });
    });

    app.querySelectorAll("[data-prep-group]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.prep[btn.dataset.prepGroup] = btn.dataset.prepValue;
        renderSetup();
      });
    });

    app.querySelector("[data-start]").addEventListener("click", startExperiment);
    app.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => runPresetSimulation(btn.dataset.preset));
    });
  }

  function startExperiment() {
    state.scores = scoring.applyPrep(scoring.createScores(), state.prep, data);
    state.stepIndex = 0;
    state.layers = [];
    state.actions = [];
    state.mistakes = [];
    state.completedStepIds = [];
    state.autoCompletedCount = 0;
    state.activePreset = null;
    state.result = null;
    state.resultSaved = false;
    state.assemblyMode = normalizeMode(state.assemblyMode);
    state.twistEvents = 0;
    state.prepApplied = false;
    state.punchDone = false;
    state.entryPurgeDone = false;
    state.entryShortages = [];
    state.labPrep.purgeCycles = 0;
    reshuffleTray();
    setMessage("messages.start", { cell: data.cellTypes[state.cellType].shortLabel });
    setMascot("normal", "mascot.preflight");
    state.stageKey = "preflight";
    renderPreflight();
  }

  /* ---------------------------------------------------------------- Preflight SOP Screen */
  function renderPreflight() {
    state.screen = "preflight";
    if (!state.punchDone) {
      state.mascotMood = "normal";
      state.mascotKey = "mascot.preflight";
      state.mascotVars = {};
    }
    const notes = i18n.t("preflight.notes");
    const noteItems = Array.isArray(notes) ? notes : [];

    const checkCards = data.sopChecks
      .map((key) => {
        const title = t(`preflight.checks.${key}.title`);
        const desc = key === "dryElectrode"
          ? t(`preflight.checks.dryElectrode.${state.cellType}`)
          : t(`preflight.checks.${key}.desc`);
        return `
          <label class="sop-card ${state.labPrep[key] ? "is-checked" : ""}">
            <input type="checkbox" data-preflight-check="${key}" ${state.labPrep[key] ? "checked" : ""}>
            <div>
              <strong>${esc(title)}</strong>
              <span>${esc(desc)}</span>
            </div>
          </label>
        `;
      })
      .join("");

    app.innerHTML = `
      ${renderStageHud("preflight")}
      <section class="preflight-layout">
        <div class="preflight-main card">
          ${renderMascotBanner("compact")}
          <p class="eyebrow">${esc(t("preflight.eyebrow"))}</p>
          <h2>${esc(t("preflight.title"))}</h2>
          <p class="preflight-copy">${esc(t("preflight.copy"))}</p>
          <div class="sop-grid">${checkCards}</div>
        </div>

        <aside class="notebook-panel card">
          <div class="panel-title">
            <h2>${esc(t("preflight.purgeTitle"))}</h2>
            <span class="tag-pill">${esc(t("preflight.purgeTarget"))}</span>
          </div>
          <p class="preflight-copy">${esc(t("preflight.purgeCopy"))}</p>
          <div class="purge-info-box">
            <strong class="purge-info-count tabular">4×</strong>
            <div class="purge-info-body">
              <p class="purge-info-title">${esc(t("modals.entryPurge.phase2Title"))}</p>
              <ol class="purge-flow">
                <li class="purge-flow-step">${esc(t("stageHud.punch"))}</li>
                <li class="purge-flow-step is-key">${esc(t("stageHud.entryPurge"))}</li>
                <li class="purge-flow-step">${esc(t("stageHud.assembly"))}</li>
              </ol>
            </div>
          </div>
          <div class="sop-note-list">
            ${noteItems.map((line) => `<p>${esc(line)}</p>`).join("")}
          </div>
          <button class="primary-button full-button" type="button" data-preflight-start>${esc(t("preflight.start"))}</button>
        </aside>
      </section>
    `;

    app.querySelectorAll("[data-preflight-check]").forEach((checkbox) => {
      checkbox.addEventListener("change", () => {
        const key = checkbox.dataset.preflightCheck;
        state.labPrep[key] = checkbox.checked;
        checkbox.closest(".sop-card").classList.toggle("is-checked", checkbox.checked);
      });
    });

    app.querySelector("[data-preflight-start]").addEventListener("click", () => {
      /* SOP scoring is applied once per run, even if a modal was dismissed and the button is pressed again. */
      if (!state.prepApplied) {
        applyLabPrepScore(false);
        state.prepApplied = true;
      }
      if (state.punchDone && !state.entryPurgeDone) {
        openEntryPurgeModal();
      } else {
        openElectrodePunchPrepModal();
      }
    });
  }

  function applyLabPrepScore(silent) {
    const checkedCount = data.sopChecks.filter((key) => Boolean(state.labPrep[key])).length;
    const [minPurge, maxPurge] = data.purgeRange;
    /* Interactive runs: purgeCycles is still 0 at preflight-start (the antechamber purge happens after
       punching and is scored inside openEntryPurgeModal), so only presets / completed entries are checked. */
    const purgeEvaluated = Boolean(silent) || Boolean(state.entryPurgeDone);

    if (purgeEvaluated && (state.labPrep.purgeCycles < minPurge || state.labPrep.purgeCycles > maxPurge)) {
      recordMistake("purge", { n: state.labPrep.purgeCycles });
      state.scores.moisture = scoring.clamp(state.scores.moisture - 12, 0, 100);
      state.scores.contamination = scoring.clamp(state.scores.contamination - 8, 0, 100);
    }

    if (checkedCount < data.sopChecks.length) {
      const missing = data.sopChecks.length - checkedCount;
      recordMistake("prepMissing", { missing });
      state.scores.contamination = scoring.clamp(state.scores.contamination - missing * 5, 0, 100);
      state.scores.moisture = scoring.clamp(state.scores.moisture - missing * 3, 0, 100);
    }

    if (!silent) {
      setMessage("messages.prepDone");
    }
  }

  /* ---------------------------------------------------------------- Assembly Workbench */
  function renderStepList(sequence, modeCfg) {
    return sequence
      .map((step, index) => {
        const status = index < state.stepIndex ? "done" : index === state.stepIndex ? "current" : "upcoming";
        const label = index < state.stepIndex || (modeCfg.showStepNames && !isHardMode())
          ? step.title
          : t("assembly.blindHidden");
        return `<li class="${status}"><span class="tabular">${index + 1}</span><p>${esc(label)}</p></li>`;
      })
      .join("");
  }

  function renderPartTray(currentStep, modeCfg) {
    const hard = Boolean(modeCfg.shuffleTray) || isHardMode();
    const order = hard ? ensureShuffledTray() : data.trayOrder;
    return order
      .filter((partKey) => data.parts[partKey])
      .filter((partKey) => !(partKey === "smallGlassFilter" && state.cellType !== "anode"))
      .map((partKey) => {
        const part = data.parts[partKey];
        const isCurrent = !hard && modeCfg.highlightParts && partKey === currentStep.partKey;
        const label = getPartLabel(partKey);
        return `
          <button class="part-button ${isCurrent ? "is-current" : ""}" type="button" data-part="${partKey}" title="${esc(part.description)}">
            <span class="part-visual">${visuals.renderPart(partKey, state.cellType, "tray")}</span>
            <span class="part-label">${esc(label)}</span>
          </button>
        `;
      })
      .join("");
  }

  function renderScoreMeter(label, value) {
    const score = Math.round(value);
    const tone = score >= 80 ? "pass" : score >= 55 ? "warn" : "fail";
    return `
      <div class="score-meter">
        <div class="score-meter-head">
          <span>${esc(label)}</span>
          <strong class="tabular">${score}</strong>
        </div>
        ${renderBar(score, tone)}
      </div>
    `;
  }

  function renderAssembly() {
    state.screen = "assembly";
    const sequence = getSequence();
    const currentStep = sequence[state.stepIndex];

    if (!currentStep) {
      showResult();
      return;
    }

    const modeCfg = getModeConfig();
    const hard = isHardMode();
    if (hard) {
      ensureShuffledTray();
    }
    const pct = Math.round((state.stepIndex / sequence.length) * 100);
    const pressed = state.completedStepIds.includes("press");
    const showDie = currentStep.kind === "press" || pressed;

    const currentStepCard = !hard && modeCfg.showStepNames
      ? `
        <div class="current-step is-easy">
          <div class="step-card-top">
            <p class="eyebrow">${esc(t("assembly.currentStep"))}</p>
            <span class="tag-pill mode-pill mode-pill--easy">${esc(t("assembly.easyTag"))}</span>
          </div>
          <h2>${esc(currentStep.title)}</h2>
          <p>${esc(currentStep.instruction)}</p>
          ${modeCfg.allowAutoStep ? `
            <button class="tool-button auto-step-btn" type="button" data-auto-step title="${esc(t("assembly.autoStepHint"))}">
              ${esc(t("assembly.autoStep"))}
            </button>
          ` : ""}
        </div>
      `
      : `
        <div class="current-step is-blind is-hard">
          <div class="step-card-top">
            <p class="eyebrow">${esc(t("assembly.currentStep"))}</p>
            <span class="tag-pill mode-pill mode-pill--hard">${esc(t("assembly.hardTag"))}</span>
          </div>
          <h2>${esc(t("assembly.hardTitle"))}</h2>
          <p>${esc(t("assembly.hardBody"))}</p>
        </div>
      `;

    const crossHtml = visuals.renderCrossSection(state.layers, state.cellType, {
      pressed,
      showDie,
      ghostPartKey: modeCfg.showStepNames && !hard ? currentStep.partKey : null,
      emptyText: i18n.getLang() === "en"
        ? "Select step 1 from the Part Tray to start stacking"
        : "우측 트레이에서 첫 부품을 선택해 적층을 시작하세요",
      labelFor: (partKey) => {
        if (partKey === "electrode") {
          return data.cellTypes[state.cellType].electrodeLabel;
        }
        return data.parts[partKey] ? data.parts[partKey].layerLabel : partKey;
      }
    });

    app.innerHTML = `
      ${renderStageHud("assembly")}
      <section class="game-layout">
        <aside class="left-panel card">
          <div class="panel-title">
            <h2>${esc(t("assembly.panelTitle"))}</h2>
          </div>
          <dl class="meta-list">
            <div><dt>${esc(t("assembly.cellType"))}</dt><dd>${esc(data.cellTypes[state.cellType].shortLabel)}</dd></div>
            <div><dt>${esc(t("assembly.objective"))}</dt><dd>${esc(data.objectives[state.objective].label)}</dd></div>
            <div><dt>${esc(t("assembly.mode"))}</dt><dd>${esc(modeCfg.label)}</dd></div>
            <div><dt>${esc(t("assembly.progress"))}</dt><dd class="tabular">${state.stepIndex + 1} / ${sequence.length}</dd></div>
          </dl>
          <div class="progress-wrap" aria-label="${esc(t("assembly.progressLabel"))}">
            ${renderBar(pct, "cobalt")}
          </div>
          ${currentStepCard}
          <ol class="step-list">${renderStepList(sequence, modeCfg)}</ol>
        </aside>

        <section class="workbench card">
          <div class="workbench-head">
            <div>
              <p class="eyebrow">${esc(t("assembly.benchLabel"))}</p>
              <h2>${esc(t("assembly.benchTitle"))}</h2>
            </div>
            <div class="workbench-quick">
              <button class="ghost-button compact-btn" type="button" data-preset="standard">${esc(t("assembly.quickRun"))}</button>
            </div>
          </div>
          <p class="workbench-hint">${esc(t("assembly.benchHint"))}</p>
          <div class="workbench-stage">
            ${crossHtml}
          </div>
          ${renderMascotBanner("full")}
        </section>

        <aside class="right-panel card">
          <div class="panel-title">
            <h2>${esc(t("assembly.trayTitle"))}</h2>
            <span class="tag-pill mode-pill mode-pill--${hard ? "hard" : "easy"}">${esc(t(hard ? "assembly.hardTag" : "assembly.easyTag"))}</span>
          </div>
          <div class="part-tray${hard ? " is-shuffled" : ""}">${renderPartTray(currentStep, modeCfg)}</div>
          <div class="score-board">
            <h3 class="subpanel-heading">${esc(t("assembly.scoresTitle"))}</h3>
            ${renderScoreMeter(t("meters.stacking"), state.scores.stacking)}
            ${renderScoreMeter(t("meters.alignment"), state.scores.alignment)}
            ${renderScoreMeter(t("meters.electrolyte"), state.scores.electrolyte)}
            ${renderScoreMeter(t("meters.lithium"), state.scores.lithium)}
            ${renderScoreMeter(t("meters.press"), state.scores.press)}
          </div>
        </aside>
      </section>
    `;

    app.querySelectorAll("[data-part]").forEach((btn) => {
      btn.addEventListener("click", () => handlePartSelection(btn.dataset.part));
    });

    const autoBtn = app.querySelector("[data-auto-step]");
    if (autoBtn) {
      autoBtn.addEventListener("click", () => completeStep(currentStep, 92, { autoCompleted: true }));
    }

    app.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => runPresetSimulation(btn.dataset.preset));
    });
  }

  function handlePartSelection(partKey) {
    const sequence = getSequence();
    const step = sequence[state.stepIndex];
    const modeCfg = getModeConfig();

    if (partKey !== step.partKey) {
      recordMistake("wrongOrder", {
        step: step.title,
        expected: getPartLabel(step.partKey),
        chosen: getPartLabel(partKey)
      });
      scoring.applyQuality(state, { kind: "align", partKey: step.partKey }, 55);
      if (modeCfg.showStepNames && !isHardMode()) {
        setMessage("messages.wrongPart", { part: getPartLabel(step.partKey) });
      } else {
        setMessage("messages.wrongPartBlind");
      }
      setMascot("panic", "mascot.wrongOrder");
      renderAssembly();
      return;
    }

    if (step.kind === "glovePressure") {
      openGlovePressureModal(step);
    } else if (step.kind === "gloveHexane") {
      openGloveHexaneModal(step);
    } else if (step.kind === "chamberUnload") {
      openChamberUnloadModal(step);
    } else if (step.kind === "benchSetup") {
      openBenchSetupModal(step);
    } else if (step.kind === "metalRollPunch") {
      openMetalRollPunchModal(step);
    } else if (step.kind === "foilBundleOut") {
      openFoilBundleOutModal(step);
    } else if (step.kind === "insideClean") {
      openInsideCleanModal(step);
    } else if (step.kind === "gloveEthanol") {
      openGloveEthanolModal(step);
    } else if (step.kind === "dropDose") {
      openDropDoseModal(step);
    } else if (step.kind === "exitPurge") {
      openExitPurgeModal(step);
    } else if (step.kind === "gloveWipe") {
      openGloveWipeModal(step);
    } else if (step.kind === "vacuumHold") {
      openVacuumHoldModal(step);
    } else if (step.kind === "attach") {
      openLithiumRollerModal(step);
    } else if (step.kind === "tweezer") {
      openTweezerTransferModal(step);
    } else if (step.kind === "tapAlign") {
      openTapAlignModal(step);
    } else if (step.kind === "hexane") {
      openHexaneCleanModal(step);
    } else if (step.kind === "dose") {
      openDoseModal(step);
    } else if (step.kind === "press") {
      openPressModal(step);
    } else if (step.kind === "pressClean") {
      openPressCleanModal(step);
    } else if (step.kind === "kill") {
      openKillingModal(step);
    } else {
      completeStep(step, 92);
    }
  }

  /* ---------------------------------------------------------------- Minigame 1: Electrode Punching */
  function openElectrodePunchPrepModal() {
    let bx = 135;
    let by = 92;
    let targetX = 180;
    let targetY = 104;
    let punches = [];
    let twistLevel = 0;
    let twisting = false;
    let moving = false;
    let activeKeys = {};
    let rafId = 0;
    let lastTime = performance.now();
    let punchFinished = false;

    const backdrop = openModal(`
      <div class="modal-card wide-modal">
        <p class="eyebrow">${esc(t("modals.punch.eyebrow"))}</p>
        <h2>${esc(t("modals.punch.title"))}</h2>
        <p class="modal-desc">${esc(t("modals.punch.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.punch.keys"))}</p>
        <div class="punch-stage" data-punch-stage tabindex="0" aria-label="${esc(t("modals.punch.stage"))}">
          <div class="electrode-sheet">
            <span class="punch-target" data-punch-target></span>
            <span class="cork-borer is-disc-puncher" data-punch-borer></span>
          </div>
          <div class="punch-vial-badge" data-punch-vial>
            <span class="pv-cap"></span>
            <span class="pv-body">💊 <strong class="tabular" data-punch-vial-count>0/3</strong></span>
          </div>
        </div>
        <div class="twist-meter-wrap">
          <div class="twist-meter"><span class="twist-band"></span><span class="twist-fill" data-twist-fill></span></div>
        </div>
        <div class="mini-status">
          <span>${esc(t("modals.punch.count"))} <strong class="tabular" data-punch-count>0 / 3</strong></span>
          <span>${esc(t("modals.punch.distance"))} <strong class="tabular" data-punch-dist>0px</strong></span>
          <span>${esc(t("modals.punch.twist"))} <strong class="tabular" data-punch-twist>0%</strong></span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-punch-reset>${esc(t("modals.punch.reset"))}</button>
          <button class="primary-button" type="button" data-punch-hold>${esc(t("modals.punch.action"))}</button>
          <button class="primary-button" type="button" data-punch-done disabled>${esc(t("modals.punch.done"))}</button>
        </div>
      </div>
    `, () => {
      cancelAnimationFrame(rafId);
      if (!punchFinished && state.screen === "preflight") {
        refreshStageHud("preflight");
      }
    });
    refreshStageHud("punch");

    const stage = backdrop.querySelector("[data-punch-stage]");
    const targetEl = backdrop.querySelector("[data-punch-target]");
    const borerEl = backdrop.querySelector("[data-punch-borer]");
    const twistFill = backdrop.querySelector("[data-twist-fill]");
    const countLabel = backdrop.querySelector("[data-punch-count]");
    const vialCountLabel = backdrop.querySelector("[data-punch-vial-count]");
    const vialBadge = backdrop.querySelector("[data-punch-vial]");
    const distLabel = backdrop.querySelector("[data-punch-dist]");
    const twistLabel = backdrop.querySelector("[data-punch-twist]");
    const holdBtn = backdrop.querySelector("[data-punch-hold]");
    const doneBtn = backdrop.querySelector("[data-punch-done]");

    function pickTarget() {
      const rect = stage.getBoundingClientRect();
      const w = rect.width || 360;
      const h = rect.height || 200;
      targetX = 85 + ((punches.length * 95 + 45) % Math.max(120, w - 170));
      targetY = h * (punches.length === 1 ? 0.56 : 0.44);
    }

    function updateVisuals() {
      const dist = Math.hypot(bx - targetX, by - targetY);
      targetEl.style.left = `${targetX}px`;
      targetEl.style.top = `${targetY}px`;
      borerEl.style.left = `${bx}px`;
      borerEl.style.top = `${by}px`;
      twistFill.style.width = `${twistLevel}%`;
      countLabel.textContent = `${punches.length} / 3`;
      setText(vialCountLabel, `${punches.length}/3`);
      if (vialBadge) {
        vialBadge.classList.toggle("is-filled", punches.length > 0);
      }
      distLabel.textContent = `${Math.round(dist)}px`;
      twistLabel.textContent = `${Math.round(twistLevel)}%`;
      doneBtn.disabled = punches.length < 3;
      holdBtn.disabled = punches.length >= 3;
    }

    function moveBorer(clientX, clientY) {
      const rect = stage.getBoundingClientRect();
      bx = scoring.clamp(clientX - rect.left, 28, rect.width - 28);
      by = scoring.clamp(clientY - rect.top, 28, rect.height - 28);
    }

    stage.addEventListener("pointerdown", (e) => {
      stage.focus();
      moving = true;
      moveBorer(e.clientX, e.clientY);
    });
    stage.addEventListener("pointermove", (e) => {
      if (moving) {
        moveBorer(e.clientX, e.clientY);
      }
    });
    const stopMove = () => { moving = false; };
    stage.addEventListener("pointerup", stopMove);
    stage.addEventListener("pointercancel", stopMove);

    stage.addEventListener("keydown", (e) => {
      if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        activeKeys[e.key] = true;
      } else if (e.key === " " && !twisting && punches.length < 3) {
        e.preventDefault();
        twisting = true;
      }
    });
    stage.addEventListener("keyup", (e) => {
      activeKeys[e.key] = false;
      if (e.key === " " && twisting) {
        releaseTwist();
      }
    });

    function releaseTwist() {
      if (!twisting || punches.length >= 3) {
        twisting = false;
        return;
      }
      twisting = false;
      const dist = Math.hypot(bx - targetX, by - targetY);
      const twistError = Math.abs(twistLevel - 75);
      const q = scoring.clamp(Math.round(104 - dist * 0.45 - twistError * 0.65), 45, 100);
      punches.push(q);
      twistLevel = 0;
      if (punches.length < 3) {
        pickTarget();
      }
    }

    holdBtn.addEventListener("pointerdown", () => {
      if (punches.length < 3) {
        twisting = true;
      }
    });
    holdBtn.addEventListener("pointerup", releaseTwist);
    holdBtn.addEventListener("pointercancel", releaseTwist);
    holdBtn.addEventListener("pointerleave", () => {
      if (twisting) {
        releaseTwist();
      }
    });

    backdrop.querySelector("[data-punch-reset]").addEventListener("click", () => {
      punches = [];
      twistLevel = 0;
      twisting = false;
      pickTarget();
      updateVisuals();
    });

    doneBtn.addEventListener("click", () => {
      const avg = Math.round(scoring.average(punches));
      state.punchQuality = avg;
      scoring.applyQuality(state, { kind: "punch", partKey: "electrode" }, avg);
      if (avg < 74) {
        recordMistake("punch", { quality: avg });
      }
      punchFinished = true;
      state.punchDone = true;
      closeModal();
      setMessage("messages.entryStart");
      setMascot("normal", "mascot.purgeLoop");
      /* openEntryPurgeModal() rolls the shortages and then sets mascot.shortageAlert. */
      openEntryPurgeModal();
    });

    pickTarget();
    updateVisuals();

    function tick(now) {
      const dt = Math.min(48, Math.max(0, now - lastTime));
      lastTime = now;
      if (activeKeys.ArrowLeft) bx = Math.max(28, bx - dt * 0.22);
      if (activeKeys.ArrowRight) bx = Math.min((stage.clientWidth || 360) - 28, bx + dt * 0.22);
      if (activeKeys.ArrowUp) by = Math.max(28, by - dt * 0.22);
      if (activeKeys.ArrowDown) by = Math.min((stage.clientHeight || 200) - 28, by + dt * 0.22);
      if (twisting && punches.length < 3) {
        twistLevel = scoring.clamp(twistLevel + dt * 0.085, 0, 100);
        if (twistLevel >= 100) {
          releaseTwist();
        }
      }
      updateVisuals();
      rafId = requestAnimationFrame(tick);
    }

    rafId = requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------------- Easter Egg: Glove Burst on Overpressure (>= 9.8 mbar) */
  function openGloveBurstEasterEggModal() {
    let restarted = false;
    function resetToSetup() {
      if (restarted) {
        return;
      }
      restarted = true;
      const keepCell = state.cellType;
      const keepObj = state.objective;
      const keepMode = state.assemblyMode;
      state = createInitialState();
      state.cellType = keepCell;
      state.objective = keepObj;
      state.assemblyMode = keepMode;
      renderSetup();
    }

    const backdrop = openModal(`
      <div class="modal-card glove-burst-modal" role="alertdialog" aria-live="assertive">
        <p class="eyebrow">${esc(t("modals.gloveBurst.eyebrow"))}</p>
        <h2>${esc(t("modals.gloveBurst.title"))}</h2>
        ${renderMascotMini("panic", t("modals.gloveBurst.title"))}
        <div class="gb-scene" aria-hidden="true">
          <svg viewBox="0 0 260 130" class="gb-svg">
            <polygon points="130,8 148,36 184,18 176,52 222,48 192,76 232,102 182,98 188,124 142,104 126,126 110,102 68,120 78,90 32,96 64,66 36,34 86,44 94,14 122,38"
              fill="#FEF08A" stroke="#DC2626" stroke-width="4" stroke-linejoin="round"/>
            <path d="M90 88 C78 58 96 34 118 42 C126 30 144 32 148 48 C166 40 182 60 168 88 Z"
              fill="#FCA5A5" stroke="#2B1D0E" stroke-width="3" stroke-dasharray="6 4"/>
            <text x="130" y="76" text-anchor="middle" font-size="22" font-weight="900" fill="#B91C1C">POP!!</text>
          </svg>
        </div>
        <p class="modal-desc">${esc(t("modals.gloveBurst.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.gloveBurst.sub"))}</p>
        <div class="modal-actions">
          <button class="primary-button danger-trap" type="button" data-gb-restart>${esc(t("modals.gloveBurst.restartBtn"))}</button>
        </div>
      </div>
    `, () => {
      resetToSetup();
    });

    const restartBtn = backdrop.querySelector("[data-gb-restart]");
    if (restartBtn) {
      restartBtn.addEventListener("click", () => {
        closeModal();
        resetToSetup();
      });
    }
  }

  /* ---------------------------------------------------------------- Pre-assembly: Antechamber Entry & 4× Ar Purge (initial vacuum + main-box Ar balance) */
  function openEntryPurgeModal() {
    const pool = data.entryShortagePool;
    if (!state.entryShortages || !state.entryShortages.length) {
      state.entryShortages = shuffleArray(pool.shortages).slice(0, 2 + Math.floor(Math.random() * 2));
    }
    const required = ["punchedElectrode", ...state.entryShortages];
    const decoy = shuffleArray(pool.decoys)[0];
    const candidateKeys = shuffleArray([...required, decoy, "wetTissue"]);
    const itemName = (k) => t(`entryItems.${k}.name`);
    const shortageText = state.entryShortages.map(itemName).join(", ");
    const O2_START = 209000;
    const H2O_START = 18500;
    const O2_END = 0.3;
    const H2O_END = 0.2;
    const RATE = 0.000085; // MPa per ms (~1.2 s per full stroke)

    let currentPhase = 0;
    let packed = [];
    let trapHit = false;
    /* Antechamber starts evacuated (-0.100 MPa) from the previous user. */
    let pressure = -0.1;
    let boxPressure = 3.2;
    let boxLowRecorded = false;
    let swellWarned = false;
    let bursted = false;
    let boxFillHold = false;
    let boxFillDownAt = 0;
    let boxFillPulseUntil = 0;
    let pumpMode = "";
    let initFillMode = false;
    let vacuumReached = false;
    let purgeCount = 0;
    let forceWarned = false;
    let entryFinished = false;
    let rafId = 0;
    let stampTimer = 0;
    let lastTime = performance.now();

    refreshStageHud("entryPurge");
    setMascot("normal", "mascot.shortageAlert", { item: shortageText });

    const backdrop = openModal(`
      <div class="modal-card wide-modal entry-purge-modal">
        <p class="eyebrow">${esc(t("modals.entryPurge.eyebrow"))}</p>
        <h2>${esc(t("modals.entryPurge.title"))}</h2>
        <p class="shortage-banner" role="alert">⚠ ${esc(t("modals.entryPurge.shortageAlert", { item: shortageText }))}</p>
        ${renderMascotMini("normal", t("modals.entryPurge.initialVacHint"))}

        <section class="entry-phase is-active" data-entry-phase="0">
          <h3>${esc(t("modals.entryPurge.phase0Title"))}</h3>
          <p class="modal-desc">${esc(t("modals.entryPurge.initialVacHint"))}</p>
          <div class="entry-purge-stage" data-entry-p0-stage>
            ${renderPressureGauge()}
            <div class="entry-lcds">
              <div class="lcd-readout"><span>${esc(t("modals.entryPurge.pressureLabel"))}</span><strong class="tabular" data-entry-p0-pressure></strong></div>
            </div>
            <div class="entry-p0-box">
              ${renderBoxPressurePanel("ep0", "data-entry-box-fill-p0")}
            </div>
          </div>
          <div class="modal-actions">
            <button class="tool-button" type="button" data-entry-init-argon aria-pressed="false">${esc(t("modals.entryPurge.argonBtn"))}</button>
            <button class="primary-button" type="button" data-entry-open-outer>${esc(t("modals.entryPurge.outerOpenBtn"))}</button>
          </div>
        </section>

        <section class="entry-phase" data-entry-phase="1" hidden>
          <h3>${esc(t("modals.entryPurge.phase1Title"))}</h3>
          <p class="modal-desc">${esc(t("modals.entryPurge.packHint"))}</p>
          <div class="entry-pack-layout">
            <div class="entry-zone">
              <strong>${esc(t("modals.entryPurge.benchLabel"))}</strong>
              <div class="entry-item-grid">
                ${candidateKeys.map((k) => `
                  <button class="entry-item-card" type="button" data-entry-item="${k}" aria-pressed="false">
                    ${state.entryShortages.includes(k) ? `<span class="shortage-badge">${esc(t("modals.entryPurge.shortageBadge"))}</span>` : ""}
                    <strong>${esc(itemName(k))}</strong>
                    <span class="entry-item-tag">${esc(t(`entryItems.${k}.tag`))}</span>
                    <small>${esc(t(`entryItems.${k}.desc`))}</small>
                  </button>
                `).join("")}
              </div>
            </div>
            <div class="entry-zone entry-tray">
              <strong>${esc(t("modals.entryPurge.packedLabel"))}</strong>
              <ul class="entry-tray-list" data-entry-tray></ul>
            </div>
          </div>
          <div class="modal-actions">
            <button class="primary-button" type="button" data-entry-close-outer disabled>${esc(t("modals.entryPurge.outerCloseBtn"))}</button>
          </div>
        </section>

        <section class="entry-phase" data-entry-phase="2" hidden>
          <h3>${esc(t("modals.entryPurge.phase2Title"))}</h3>
          <div class="entry-purge-stage" data-entry-purge-stage>
            ${renderPressureGauge()}
            <div class="entry-lcds">
              <div class="lcd-readout"><span>${esc(t("modals.entryPurge.pressureLabel"))}</span><strong class="tabular" data-entry-pressure></strong></div>
              <div class="lcd-readout"><span>${esc(t("modals.entryPurge.o2Label"))}</span><strong class="tabular" data-entry-o2></strong></div>
              <div class="lcd-readout"><span>${esc(t("modals.entryPurge.h2oLabel"))}</span><strong class="tabular" data-entry-h2o></strong></div>
            </div>
            <div class="purge-pips">
              <span>${esc(t("modals.entryPurge.cycleCountLabel"))}</span>
              ${[1, 2, 3, 4].map((n) => `<span class="purge-pip tabular" data-entry-pip="${n}">${n}</span>`).join("")}
            </div>
            <div class="flash-stamp" data-entry-stamp hidden></div>
          </div>
          ${renderBoxPressurePanel("ep2", "data-entry-box-fill-p2")}
          <div class="modal-actions">
            <button class="tool-button" type="button" data-entry-vacuum aria-pressed="false"></button>
            <button class="tool-button" type="button" data-entry-argon aria-pressed="false"></button>
            <button class="secondary-button" type="button" data-entry-reset>${esc(t("modals.entryPurge.reset"))}</button>
            <button class="primary-button" type="button" data-entry-open-inner>${esc(t("modals.entryPurge.innerOpenBtn"))}</button>
          </div>
        </section>
      </div>
    `, () => {
      cancelAnimationFrame(rafId);
      clearTimeout(stampTimer);
      if (!entryFinished) {
        refreshStageHud("preflight");
      }
    });

    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const phases = backdrop.querySelectorAll("[data-entry-phase]");
    const p0Stage = backdrop.querySelector("[data-entry-p0-stage]");
    const p0PressureEl = backdrop.querySelector("[data-entry-p0-pressure]");
    const p0ArgonBtn = backdrop.querySelector("[data-entry-init-argon]");
    const p0OpenOuterBtn = backdrop.querySelector("[data-entry-open-outer]");
    const trayEl = backdrop.querySelector("[data-entry-tray]");
    const outerCloseBtn = backdrop.querySelector("[data-entry-close-outer]");
    const purgeStage = backdrop.querySelector("[data-entry-purge-stage]");
    const gauges = backdrop.querySelectorAll("[data-pressure-gauge]");
    const pressureEl = backdrop.querySelector("[data-entry-pressure]");
    const o2El = backdrop.querySelector("[data-entry-o2]");
    const h2oEl = backdrop.querySelector("[data-entry-h2o]");
    const stampEl = backdrop.querySelector("[data-entry-stamp]");
    const vacuumBtn = backdrop.querySelector("[data-entry-vacuum]");
    const argonBtn = backdrop.querySelector("[data-entry-argon]");
    const innerOpenBtn = backdrop.querySelector("[data-entry-open-inner]");

    function showPhase(n) {
      currentPhase = n;
      phases.forEach((section) => {
        section.hidden = section.dataset.entryPhase !== String(n);
        if (!section.hidden) {
          fadeInEl(section);
        }
      });
    }

    function drainBoxPressure(delta) {
      boxPressure = scoring.clamp(boxPressure - delta, -1.8, 10.2);
      if (boxPressure < 0 && !boxLowRecorded) {
        boxLowRecorded = true;
        recordMistake("boxPressure", { p: boxPressure.toFixed(1) });
        state.scores.moisture = scoring.clamp(state.scores.moisture - 6, 0, 100);
        updateMascotMini(miniEl, "panic", t("mascot.boxLow"));
      }
    }

    function bindSmoothBoxFill(btn) {
      if (!btn) return;
      btn.addEventListener("pointerdown", (e) => {
        boxFillHold = true;
        boxFillDownAt = performance.now();
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore synthetic */ }
      });
      const stopFill = () => {
        if (boxFillHold && performance.now() - boxFillDownAt < 180) {
          boxFillPulseUntil = performance.now() + 260;
        }
        boxFillHold = false;
      };
      ["pointerup", "pointercancel"].forEach((ev) => btn.addEventListener(ev, stopFill));
      btn.addEventListener("keydown", (e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          boxFillPulseUntil = performance.now() + 280;
        }
      });
    }

    function boxBadgeFor(activeMode) {
      if (boxPressure >= 8.2) {
        return [t("modals.glovePressure.overPressureWarn"), "danger"];
      }
      if (boxPressure < 0.8) {
        return [t("modals.entryPurge.boxLowWarn"), "danger"];
      }
      if (activeMode === "vacuum") {
        return [t("modals.entryPurge.boxIsolatedBadge"), "isolated"];
      }
      if (activeMode === "argon") {
        return [t("modals.entryPurge.boxDropBadge"), "draining"];
      }
      return [t("modals.entryPurge.boxOkBadge"), "ok"];
    }

    /* ---- Phase 0: Release initial antechamber vacuum using main-box argon */
    function renderPhase0() {
      gauges.forEach((g) => setGaugeNeedle(g, pressure));
      setText(p0PressureEl, formatMPa(pressure));
      setText(p0ArgonBtn, t(initFillMode ? "modals.entryPurge.argonStop" : "modals.entryPurge.argonBtn"));
      p0ArgonBtn.setAttribute("aria-pressed", String(initFillMode));
      p0ArgonBtn.classList.toggle("is-active", initFillMode);
      p0OpenOuterBtn.classList.toggle("is-ready", pressure >= -0.01);
      const [badgeText, tone] = boxBadgeFor(initFillMode ? "argon" : "");
      updateBoxPressurePanel(backdrop, "ep0", boxPressure, badgeText, tone);
    }

    p0ArgonBtn.addEventListener("click", () => {
      initFillMode = !initFillMode;
      renderPhase0();
    });
    bindSmoothBoxFill(backdrop.querySelector("[data-entry-box-fill-p0]"));
    bindSmoothBoxFill(backdrop.querySelector("[data-entry-box-fill-p2]"));

    p0OpenOuterBtn.addEventListener("click", () => {
      if (pressure < -0.02) {
        shakeEl(p0Stage);
        updateMascotMini(miniEl, "panic", t("modals.entryPurge.needRefillOuterErr"));
        return;
      }
      initFillMode = false;
      showPhase(1);
      updateMascotMini(miniEl, "normal", t("mascot.shortageAlert", { item: shortageText }));
      renderPack();
    });

    const listHtml = (keys) => (keys.length ? keys.map((k) => `<li>${esc(itemName(k))}</li>`).join("") : "<li>—</li>");

    /* ---- Phase 1: pack the antechamber tray */
    function renderPack() {
      backdrop.querySelectorAll("[data-entry-item]").forEach((card) => {
        const on = packed.includes(card.dataset.entryItem);
        card.classList.toggle("is-packed", on);
        card.setAttribute("aria-pressed", String(on));
      });
      trayEl.innerHTML = listHtml(packed);
      outerCloseBtn.disabled = !required.every((k) => packed.includes(k));
    }

    backdrop.querySelectorAll("[data-entry-item]").forEach((card) => {
      card.addEventListener("click", () => {
        const key = card.dataset.entryItem;
        if (key === "wetTissue") {
          shakeEl(card);
          updateMascotMini(miniEl, "panic", t(trapHit ? "modals.entryPurge.dryWarn" : "modals.entryPurge.trapHit"));
          if (!trapHit) {
            trapHit = true;
            recordMistake("entryWetTrap");
            state.scores.moisture = scoring.clamp(state.scores.moisture - 6, 0, 100);
          }
          return;
        }
        packed = packed.includes(key) ? packed.filter((k) => k !== key) : [...packed, key];
        bounceEl(card);
        renderPack();
      });
    });

    outerCloseBtn.addEventListener("click", () => {
      showPhase(2);
      updateMascotMini(miniEl, "normal", t("mascot.purgeLoop"));
      renderPurge();
    });

    /* ---- Phase 2: 4× vacuum ↔ argon purge (isolated vacuum; argon refill drains box pressure) */
    function renderPurge() {
      const frac = Math.min(purgeCount, 4) / 4;
      gauges.forEach((g) => setGaugeNeedle(g, pressure));
      setText(pressureEl, formatMPa(pressure));
      setText(o2El, (O2_START * Math.pow(O2_END / O2_START, frac)).toFixed(frac >= 1 ? 1 : 0));
      setText(h2oEl, (H2O_START * Math.pow(H2O_END / H2O_START, frac)).toFixed(frac >= 1 ? 1 : 0));
      backdrop.querySelectorAll("[data-entry-pip]").forEach((pip) => {
        pip.classList.toggle("is-done", Number(pip.dataset.entryPip) <= purgeCount);
      });
      setText(vacuumBtn, t(pumpMode === "vacuum" ? "modals.entryPurge.vacuumStop" : "modals.entryPurge.vacuumBtn"));
      setText(argonBtn, t(pumpMode === "argon" ? "modals.entryPurge.argonStop" : "modals.entryPurge.argonBtn"));
      vacuumBtn.setAttribute("aria-pressed", String(pumpMode === "vacuum"));
      argonBtn.setAttribute("aria-pressed", String(pumpMode === "argon"));
      vacuumBtn.classList.toggle("is-active", pumpMode === "vacuum");
      argonBtn.classList.toggle("is-active", pumpMode === "argon");
      innerOpenBtn.classList.toggle("is-ready", purgeCount >= 4 && pressure >= -0.02 && boxPressure >= 0.8);
      const [badgeText, tone] = boxBadgeFor(pumpMode);
      updateBoxPressurePanel(backdrop, "ep2", boxPressure, badgeText, tone);
    }

    function setPump(mode) {
      pumpMode = pumpMode === mode ? "" : mode;
      renderPurge();
    }

    vacuumBtn.addEventListener("click", () => setPump("vacuum"));
    argonBtn.addEventListener("click", () => setPump("argon"));

    backdrop.querySelector("[data-entry-reset]").addEventListener("click", () => {
      pressure = 0;
      pumpMode = "";
      vacuumReached = false;
      purgeCount = 0;
      forceWarned = false;
      boxPressure = Math.max(boxPressure, 3.0);
      clearTimeout(stampTimer);
      stampEl.hidden = true;
      updateMascotMini(miniEl, "normal", t("mascot.purgeLoop"));
      renderPurge();
    });

    innerOpenBtn.addEventListener("click", () => {
      if (pressure < -0.02) {
        shakeEl(purgeStage);
        updateMascotMini(miniEl, "panic", t("modals.entryPurge.needArgonErr"));
        return;
      }
      if (boxPressure < 0.8) {
        shakeEl(backdrop.querySelector("[data-ep2-box-panel]"));
        updateMascotMini(miniEl, "panic", t("modals.entryPurge.boxLowWarn"));
        return;
      }
      if (purgeCount < 4) {
        if (purgeCount === 0 || !forceWarned) {
          forceWarned = purgeCount > 0;
          shakeEl(purgeStage);
          updateMascotMini(miniEl, "panic", t("modals.entryPurge.lowPurgeWarn", { n: purgeCount }));
          return;
        }
        recordMistake("entryPurge", { n: purgeCount });
        state.scores.moisture = scoring.clamp(state.scores.moisture - (4 - purgeCount) * 3, 0, 100);
        state.scores.contamination = scoring.clamp(state.scores.contamination - (4 - purgeCount) * 2, 0, 100);
      }
      pumpMode = "";
      const quality = (purgeCount >= 4 ? 98 : 45 + purgeCount * 10) - (boxLowRecorded ? 8 : 0);
      state.labPrep.purgeCycles = purgeCount;
      state.entryPacked = packed.slice();
      state.entryPurgeDone = true;
      scoring.applyQuality(state, { kind: "purge", partKey: "antechaberOut" }, scoring.clamp(quality, 35, 100), { purgeCount });
      entryFinished = true;
      cancelAnimationFrame(rafId);
      closeModal();
      setMessage("messages.entryPurgeDone", { n: purgeCount });
      setMascot("happy", "mascot.purgeDone");
      renderAssembly();
    });

    function tick(now) {
      if (bursted || entryFinished) {
        return;
      }
      const dt = Math.min(48, Math.max(0, now - lastTime));
      lastTime = now;
      let dirtyPhase0 = false;
      let dirtyPurge = false;

      if (boxFillHold || now < boxFillPulseUntil) {
        boxPressure = scoring.clamp(boxPressure + dt * 0.0044, -1.8, 10.2);
        if (boxPressure >= 8.0 && !swellWarned) {
          swellWarned = true;
          updateMascotMini(miniEl, "panic", t("mascot.gloveSwelling"));
        }
        if (boxPressure >= 9.8) {
          bursted = true;
          entryFinished = true;
          cancelAnimationFrame(rafId);
          closeModal();
          openGloveBurstEasterEggModal();
          return;
        }
        if (currentPhase === 0) dirtyPhase0 = true;
        else if (currentPhase === 2) dirtyPurge = true;
      }

      if (currentPhase === 0 && initFillMode) {
        const nextP = Math.min(0, pressure + dt * RATE);
        const dp = nextP - pressure;
        pressure = nextP;
        if (dp > 0) {
          drainBoxPressure((dp / 0.1) * 2.4);
        }
        if (pressure >= 0) {
          initFillMode = false;
        }
        dirtyPhase0 = true;
      } else if (currentPhase === 2 && pumpMode === "vacuum") {
        pressure = Math.max(-0.1, pressure - dt * RATE);
        if (pressure <= -0.092) {
          vacuumReached = true;
        }
        if (pressure <= -0.1) {
          pumpMode = "";
        }
        dirtyPurge = true;
      } else if (currentPhase === 2 && pumpMode === "argon") {
        const nextP = Math.min(0, pressure + dt * RATE);
        const dp = nextP - pressure;
        pressure = nextP;
        if (dp > 0) {
          drainBoxPressure((dp / 0.1) * 2.1);
        }
        if (vacuumReached && pressure >= -0.005) {
          vacuumReached = false;
          if (purgeCount < 4) {
            purgeCount += 1;
            forceWarned = false;
            clearTimeout(stampTimer);
            stampTimer = popStamp(stampEl, purgeCount >= 4 ? t("modals.entryPurge.readyStamp") : t("modals.entryPurge.purgeStamp", { n: purgeCount }));
            if (purgeCount >= 4) {
              updateMascotMini(miniEl, "happy", t("mascot.purgeDone"));
            }
          }
        }
        if (pressure >= 0) {
          pumpMode = "";
        }
        dirtyPurge = true;
      }
      if (dirtyPhase0) renderPhase0();
      if (dirtyPurge) renderPurge();
      rafId = requestAnimationFrame(tick);
    }

    renderPhase0();
    rafId = requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------------- Shared Spot-Wiper Controller */
  function bindSpotWiper(cfg) {
    const {
      backdrop,
      stage,
      miniEl,
      stainSelector,
      wetBtn,
      wetValEl,
      wetFillEl,
      countEl,
      doneBtn,
      spots,
      dryWarnKey,
      allCleanKey,
      countKey,
      wetnessLabelKey,
      extraCanFinish,
      onChange
    } = cfg;
    const total = spots.length;
    let cleaned = spots.map(() => false);
    let wetness = 0;
    let dryWipe = false;
    let pointerDown = false;
    let lastTime = performance.now();
    let rafId = 0;
    const timers = [];

    function cleanedCount() {
      return cleaned.filter(Boolean).length;
    }

    function sparkle(pos) {
      const el = document.createElement("span");
      el.className = "wipe-sparkle";
      el.textContent = "✦";
      el.style.left = `${pos.x}%`;
      el.style.top = `${pos.y}%`;
      stage.appendChild(el);
      timers.push(setTimeout(() => el.remove(), 700));
    }

    function render() {
      spots.forEach((s, i) => {
        const btn = stage.querySelector(`[data-${stainSelector}="${s.id}"]`);
        if (btn) {
          btn.classList.toggle("is-clean", cleaned[i]);
          btn.disabled = cleaned[i];
        }
      });
      const count = cleanedCount();
      if (countEl) {
        setText(countEl, t(countKey, { n: count, total }));
      }
      if (wetValEl) {
        setText(wetValEl, `${Math.round(wetness)}%`);
      }
      if (wetFillEl) {
        wetFillEl.style.width = `${Math.round(wetness)}%`;
      }
      if (doneBtn) {
        const extraOk = typeof extraCanFinish === "function" ? extraCanFinish(count) : true;
        doneBtn.disabled = count < total || !extraOk;
      }
      if (typeof onChange === "function") {
        onChange({ count, total, wetness, dryWipe });
      }
    }

    function wipe(index) {
      if (cleaned[index]) {
        return;
      }
      const s = spots[index];
      const btn = stage.querySelector(`[data-${stainSelector}="${s.id}"]`);
      if (wetness < 20) {
        dryWipe = true;
        if (btn) shakeEl(btn, "translate(-50%, -50%)");
        updateMascotMini(miniEl, "panic", t(dryWarnKey));
        return;
      }
      cleaned[index] = true;
      wetness = Math.max(0, wetness - 12);
      sparkle(s);
      if (cleanedCount() === total && allCleanKey) {
        updateMascotMini(miniEl, "happy", t(allCleanKey));
      }
      render();
    }

    const releasePointer = () => { pointerDown = false; };
    window.addEventListener("pointerup", releasePointer);

    spots.forEach((s, i) => {
      const btn = stage.querySelector(`[data-${stainSelector}="${s.id}"]`);
      if (!btn) return;
      btn.addEventListener("pointerdown", () => {
        pointerDown = true;
        wipe(i);
      });
      btn.addEventListener("pointerenter", () => {
        if (pointerDown) wipe(i);
      });
      btn.addEventListener("click", (e) => {
        if (e.detail === 0) wipe(i);
      });
    });
    stage.addEventListener("pointerdown", () => { pointerDown = true; });

    if (wetBtn) {
      wetBtn.addEventListener("click", () => {
        wetness = 100;
        if (wetnessLabelKey) {
          updateMascotMini(miniEl, "normal", `${t(wetnessLabelKey)} 100%`);
        }
        render();
      });
    }

    function tick(now) {
      const dt = Math.min(48, Math.max(0, now - lastTime));
      lastTime = now;
      if (wetness > 0) {
        wetness = Math.max(0, wetness - dt * 0.0035);
        if (wetValEl) setText(wetValEl, `${Math.round(wetness)}%`);
        if (wetFillEl) wetFillEl.style.width = `${Math.round(wetness)}%`;
      }
      rafId = requestAnimationFrame(tick);
    }

    render();
    rafId = requestAnimationFrame(tick);

    return {
      render,
      reset(keepMessage) {
        cleaned = spots.map(() => false);
        wetness = 0;
        if (keepMessage) updateMascotMini(miniEl, "normal", t(keepMessage));
        render();
      },
      snapshot() {
        return { count: cleanedCount(), total, wetness: Math.round(wetness), dryWipe };
      },
      destroy() {
        cancelAnimationFrame(rafId);
        timers.forEach(clearTimeout);
        window.removeEventListener("pointerup", releasePointer);
      }
    };
  }

  /* ---------------------------------------------------------------- Pre-step 1 & Post-step 22: Glove Pressure Balance (hands in / out) */
  function openGlovePressureModal(step) {
    const isIn = step.dir !== "out";
    let progress = 0;
    let boxPressure = isIn ? 2.4 : 3.4;
    let alarms = 0;
    let inAlarmZone = false;
    let swellWarned = false;
    let bursted = false;
    let moveHold = false;
    let pedalHold = false;
    let moveDownAt = 0;
    let pedalDownAt = 0;
    let movePulseUntil = 0;
    let pedalPulseUntil = 0;
    let stampShown = false;
    let rafId = 0;
    let stampTimer = 0;
    let lastTime = performance.now();

    const backdrop = openModal(`
      <div class="modal-card wide-modal glove-pressure-modal">
        <p class="eyebrow">${esc(t(isIn ? "modals.glovePressure.eyebrowIn" : "modals.glovePressure.eyebrowOut"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t(isIn ? "modals.glovePressure.bodyIn" : "modals.glovePressure.bodyOut"))}</p>
        <p class="modal-keyhint">${esc(t(isIn ? "modals.glovePressure.keysIn" : "modals.glovePressure.keysOut"))}</p>
        ${renderMascotMini("normal", t(isIn ? "mascot.gloveIn" : "mascot.gloveOut"))}
        <div class="glove-pressure-stage" data-gp-stage tabindex="0">
          <div class="gp-sleeve-wrap">
            <svg class="gp-hands-svg" viewBox="0 0 360 120" aria-hidden="true">
              <rect x="6" y="14" width="348" height="92" rx="14" fill="#E0F2FE" stroke="#2B1D0E" stroke-width="3"/>
              <path d="M18 60H342" stroke="#94A3B8" stroke-width="1.5" stroke-dasharray="5 4"/>
              <g data-gp-hands-g transform="translate(0 0)">
                <rect x="34" y="34" width="76" height="52" rx="16" fill="#3F3F46" stroke="#2B1D0E" stroke-width="3"/>
                <rect x="98" y="38" width="26" height="10" rx="5" fill="#3F3F46" stroke="#2B1D0E" stroke-width="2.2"/>
                <rect x="102" y="51" width="30" height="10" rx="5" fill="#3F3F46" stroke="#2B1D0E" stroke-width="2.2"/>
                <rect x="100" y="64" width="26" height="10" rx="5" fill="#3F3F46" stroke="#2B1D0E" stroke-width="2.2"/>
              </g>
            </svg>
            <div class="gp-depth-row">
              <span>${esc(t("modals.glovePressure.depthLabel"))}</span>
              <div class="gp-depth-bar"><span data-gp-depth-fill style="width:0%"></span></div>
              <strong class="tabular" data-gp-depth-val>0%</strong>
            </div>
          </div>
          ${renderBoxPressurePanel("gp", "")}
          <div class="flash-stamp" data-gp-stamp hidden></div>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-gp-move>${esc(t(isIn ? "modals.glovePressure.pushBtn" : "modals.glovePressure.pullBtn"))}</button>
          <button class="tool-button gp-pedal-btn" type="button" data-gp-pedal>${esc(t(isIn ? "modals.glovePressure.vacPedalBtn" : "modals.glovePressure.arPedalBtn"))}</button>
          <button class="secondary-button" type="button" data-gp-reset>${esc(t("modals.glovePressure.resetBtn"))}</button>
          <button class="primary-button" type="button" data-gp-done disabled>${esc(t("modals.glovePressure.doneBtn"))}</button>
        </div>
      </div>
    `, () => {
      cancelAnimationFrame(rafId);
      clearTimeout(stampTimer);
    });

    const stage = backdrop.querySelector("[data-gp-stage]");
    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const svgEl = backdrop.querySelector(".gp-hands-svg");
    const handsG = backdrop.querySelector("[data-gp-hands-g]");
    const depthFill = backdrop.querySelector("[data-gp-depth-fill]");
    const depthVal = backdrop.querySelector("[data-gp-depth-val]");
    const stampEl = backdrop.querySelector("[data-gp-stamp]");
    const moveBtn = backdrop.querySelector("[data-gp-move]");
    const pedalBtn = backdrop.querySelector("[data-gp-pedal]");
    const doneBtn = backdrop.querySelector("[data-gp-done]");

    function render() {
      const tx = isIn ? (progress / 100) * 190 : 190 - (progress / 100) * 190;
      const swell = boxPressure > 5.5 ? scoring.clamp((boxPressure - 5.5) / 4.3, 0, 1) : 0;
      const sx = 1 + swell * 0.22;
      const sy = 1 + swell * 0.30;
      const ty = -swell * 12;
      handsG.setAttribute("transform", `translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})`);
      if (svgEl) {
        svgEl.classList.toggle("is-swelling", boxPressure >= 7.2);
      }
      depthFill.style.width = `${Math.round(progress)}%`;
      setText(depthVal, `${Math.round(progress)}%`);
      const safe = boxPressure >= 0.4 && boxPressure <= 6.2;
      const badgeText = boxPressure > 6.2
        ? t("modals.glovePressure.overPressureWarn")
        : boxPressure < 0.4
          ? t("modals.glovePressure.underPressureWarn")
          : t("modals.glovePressure.targetBand");
      const tone = safe ? "ok" : "danger";
      updateBoxPressurePanel(backdrop, "gp", boxPressure, badgeText, tone);
      if (progress >= 100 && safe && !stampShown) {
        stampShown = true;
        clearTimeout(stampTimer);
        stampTimer = popStamp(stampEl, t("modals.glovePressure.completeStamp"), 0);
        updateMascotMini(miniEl, "happy", t("modals.glovePressure.completeStamp"));
      }
      doneBtn.disabled = progress < 100 || !safe;
    }

    moveBtn.addEventListener("pointerdown", (e) => {
      moveHold = true;
      moveDownAt = performance.now();
      try { moveBtn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    const stopMoveBtn = () => {
      if (moveHold && performance.now() - moveDownAt < 180) {
        movePulseUntil = performance.now() + 240;
      }
      moveHold = false;
    };
    ["pointerup", "pointercancel"].forEach((ev) => moveBtn.addEventListener(ev, stopMoveBtn));

    pedalBtn.addEventListener("pointerdown", (e) => {
      pedalHold = true;
      pedalDownAt = performance.now();
      try { pedalBtn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    const stopPedalBtn = () => {
      if (pedalHold && performance.now() - pedalDownAt < 180) {
        pedalPulseUntil = performance.now() + 240;
      }
      pedalHold = false;
    };
    ["pointerup", "pointercancel"].forEach((ev) => pedalBtn.addEventListener(ev, stopPedalBtn));

    moveBtn.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === "ArrowUp") {
        e.preventDefault();
        movePulseUntil = performance.now() + 250;
      }
    });
    pedalBtn.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        pedalPulseUntil = performance.now() + 250;
      }
    });

    backdrop.querySelector("[data-gp-reset]").addEventListener("click", () => {
      progress = 0;
      boxPressure = isIn ? 2.4 : 3.4;
      alarms = 0;
      inAlarmZone = false;
      swellWarned = false;
      stampShown = false;
      clearTimeout(stampTimer);
      stampEl.hidden = true;
      updateMascotMini(miniEl, "normal", t(isIn ? "mascot.gloveIn" : "mascot.gloveOut"));
      render();
    });

    doneBtn.addEventListener("click", () => {
      const distFromMid = Math.abs(boxPressure - 3.0);
      const quality = scoring.clamp(Math.round(100 - alarms * 10 - Math.max(0, distFromMid - 2) * 5), 40, 100);
      if (alarms > 0 || quality < 76) {
        recordMistake("glovePressure", { alarms });
      }
      setMessage(isIn ? "messages.glovePutInDone" : "messages.gloveTakeOutDone");
      setMascot("happy", "mascot.goodStep");
      completeStep(step, quality, { noLayer: true, alarms }, { keepMessage: true, keepMascot: true });
    });

    function tick(now) {
      if (bursted) {
        return;
      }
      const dt = Math.min(48, Math.max(0, now - lastTime));
      lastTime = now;
      let dirty = false;
      if ((moveHold || now < movePulseUntil) && progress < 100) {
        progress = scoring.clamp(progress + dt * 0.036, 0, 100);
        boxPressure = scoring.clamp(boxPressure + (isIn ? 1 : -1) * dt * 0.0048, -1.8, 10.2);
        dirty = true;
      }
      if (pedalHold || now < pedalPulseUntil) {
        boxPressure = scoring.clamp(boxPressure + (isIn ? -1 : 1) * dt * 0.0056, -1.8, 10.2);
        dirty = true;
      }
      if (dirty) {
        const nowAlarm = boxPressure > 6.8 || boxPressure < -0.2;
        if (nowAlarm && !inAlarmZone) {
          alarms += 1;
          progress = Math.max(0, progress - 4);
          shakeEl(stage);
          updateMascotMini(miniEl, "panic", t(boxPressure > 6.8 ? "modals.glovePressure.overPressureWarn" : "modals.glovePressure.underPressureWarn"));
        }
        inAlarmZone = nowAlarm;
        if (boxPressure >= 7.5 && !swellWarned) {
          swellWarned = true;
          updateMascotMini(miniEl, "panic", t("mascot.gloveSwelling"));
        }
        if (boxPressure >= 9.8) {
          bursted = true;
          cancelAnimationFrame(rafId);
          closeModal();
          openGloveBurstEasterEggModal();
          return;
        }
        render();
      }
      rafId = requestAnimationFrame(tick);
    }

    render();
    rafId = requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------------- Pre-step 2: Internal Glove Hexane Wipe */
  function openGloveHexaneModal(step) {
    const SPOTS = [
      { id: 1, x: 24, y: 34 }, { id: 2, x: 34, y: 58 },
      { id: 3, x: 68, y: 34 }, { id: 4, x: 76, y: 58 }
    ];
    let wiper = null;

    const backdrop = openModal(`
      <div class="modal-card wide-modal glove-wipe-modal">
        <p class="eyebrow">${esc(t("modals.gloveHexane.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.gloveHexane.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.gloveHexane.keys"))}</p>
        ${renderMascotMini("normal", t("modals.gloveHexane.body"))}
        <div class="glove-wipe-stage" data-gh-stage>
          <svg class="wipe-scene" viewBox="0 0 400 240" aria-hidden="true" preserveAspectRatio="none">
            <rect x="0" y="158" width="400" height="82" rx="10" fill="#475569" stroke="#2B1D0E" stroke-width="3"/>
            <g fill="#1F2937" stroke="#2B1D0E" stroke-width="3" stroke-linejoin="round">
              <path d="M40 158 V70 q0-14 12-14 q10 0 10 14 V40 q0-12 11-12 q11 0 11 12 V34 q0-12 11-12 q11 0 11 12 v8 q0-11 10-11 q10 0 10 11 V110 q0 24-18 48 Z"/>
              <path d="M360 158 V70 q0-14-12-14 q-10 0-10 14 V40 q0-12-11-12 q-11 0-11 12 V34 q0-12-11-12 q-11 0-11 12 v8 q0-11-10-11 q-10 0-10 11 V110 q0 24 18 48 Z"/>
            </g>
          </svg>
          ${SPOTS.map((s) => `
            <button class="wipe-stain" type="button" data-gh-stain="${s.id}" style="left:${s.x}%; top:${s.y}%" aria-label="stain ${s.id}"></button>
          `).join("")}
        </div>
        <div class="mini-status">
          <span><strong class="tabular" data-gh-count></strong></span>
          <span>${esc(t("modals.gloveHexane.wetness"))} <strong class="tabular" data-gh-wet-val>0%</strong>
            <span class="wipe-wet-meter"><span class="wipe-wet-fill" data-gh-wet-fill style="width:0%"></span></span>
          </span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-gh-wet>${esc(t("modals.gloveHexane.wetBtn"))}</button>
          <button class="primary-button" type="button" data-gh-done disabled>${esc(t("modals.gloveHexane.doneBtn"))}</button>
        </div>
      </div>
    `, () => { if (wiper) wiper.destroy(); });

    wiper = bindSpotWiper({
      backdrop,
      stage: backdrop.querySelector("[data-gh-stage]"),
      miniEl: backdrop.querySelector("[data-mascot-mini]"),
      stainSelector: "gh-stain",
      wetBtn: backdrop.querySelector("[data-gh-wet]"),
      wetValEl: backdrop.querySelector("[data-gh-wet-val]"),
      wetFillEl: backdrop.querySelector("[data-gh-wet-fill]"),
      countEl: backdrop.querySelector("[data-gh-count]"),
      doneBtn: backdrop.querySelector("[data-gh-done]"),
      spots: SPOTS,
      dryWarnKey: "modals.gloveHexane.dryWarn",
      allCleanKey: "modals.gloveHexane.allClean",
      countKey: "modals.gloveHexane.cleanCount",
      wetnessLabelKey: "modals.gloveHexane.wetness"
    });

    backdrop.querySelector("[data-gh-done]").addEventListener("click", () => {
      const snap = wiper.snapshot();
      const quality = snap.dryWipe ? 76 : 98;
      if (snap.dryWipe) {
        recordMistake("gloveWipe", { left: snap.total - snap.count, wetness: snap.wetness });
      }
      setMessage("messages.gloveHexaneDone");
      setMascot("happy", "mascot.goodStep");
      completeStep(step, quality, { noLayer: true, dryWipe: snap.dryWipe }, { keepMessage: true, keepMascot: true });
    });
  }

  /* ---------------------------------------------------------------- Pre-step 3: Open inner door & unload purged supplies */
  function openChamberUnloadModal(step) {
    const packed = (state.entryPacked && state.entryPacked.length)
      ? state.entryPacked.slice()
      : ["punchedElectrode", "driedKimtech"];
    const itemName = (k) => t(`entryItems.${k}.name`);
    let innerOpen = false;
    let unloaded = [];

    const backdrop = openModal(`
      <div class="modal-card wide-modal">
        <p class="eyebrow">${esc(t("modals.chamberUnload.eyebrow"))}</p>
        <h2>${esc(t("modals.chamberUnload.title"))}</h2>
        <p class="modal-desc">${esc(t("modals.chamberUnload.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.chamberUnload.keys"))}</p>
        ${renderMascotMini("normal", t("mascot.chamberUnload"))}
        <div class="kill-retrieval-bar">
          <button class="tool-button compact-btn" type="button" data-cu-open-inner>${esc(t("modals.chamberUnload.openInnerBtn"))}</button>
          <button class="tool-button compact-btn" type="button" data-cu-close-inner hidden>${esc(t("modals.chamberUnload.closeInnerBtn"))}</button>
        </div>
        <div class="entry-pack-layout">
          <div class="entry-zone">
            <strong>${esc(t("modals.entryPurge.packedLabel"))}</strong>
            <div class="entry-item-grid" data-cu-list></div>
          </div>
          <div class="entry-zone">
            <strong>${esc(t("modals.exitPurge.gloveboxZone"))}</strong>
            <ul class="entry-tray-list" data-cu-bench></ul>
          </div>
        </div>
        <div class="mini-status">
          <span data-cu-status>${esc(t("modals.chamberUnload.doorClosedHint"))}</span>
        </div>
        <div class="modal-actions">
          <button class="primary-button" type="button" data-cu-done disabled>${esc(t("modals.chamberUnload.doneBtn"))}</button>
        </div>
      </div>
    `);

    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const openBtn = backdrop.querySelector("[data-cu-open-inner]");
    const closeBtn = backdrop.querySelector("[data-cu-close-inner]");
    const listEl = backdrop.querySelector("[data-cu-list]");
    const benchEl = backdrop.querySelector("[data-cu-bench]");
    const statusEl = backdrop.querySelector("[data-cu-status]");
    const doneBtn = backdrop.querySelector("[data-cu-done]");

    function render() {
      const remaining = packed.filter((k) => !unloaded.includes(k));
      openBtn.hidden = innerOpen;
      closeBtn.hidden = !innerOpen;
      closeBtn.disabled = remaining.length > 0;
      listEl.innerHTML = remaining.length
        ? remaining.map((k) => `
            <button class="entry-item-card" type="button" data-cu-unload="${k}" ${innerOpen ? "" : "disabled"}>
              <strong>${esc(itemName(k))}</strong>
            </button>
          `).join("")
        : `<p class="modal-desc">—</p>`;
      benchEl.innerHTML = unloaded.length
        ? unloaded.map((k) => `<li>${esc(itemName(k))} ✓</li>`).join("")
        : "<li>—</li>";

      if (!innerOpen && remaining.length > 0) {
        setText(statusEl, t("modals.chamberUnload.doorClosedHint"));
      } else if (innerOpen && remaining.length > 0) {
        setText(statusEl, t("modals.chamberUnload.unloadHint"));
      } else if (innerOpen && remaining.length === 0) {
        setText(statusEl, t("modals.chamberUnload.closeDoorWarn"));
      } else {
        setText(statusEl, t("modals.chamberUnload.readyBadge"));
      }
      doneBtn.disabled = remaining.length > 0 || innerOpen;
    }

    openBtn.addEventListener("click", () => {
      innerOpen = true;
      updateMascotMini(miniEl, "normal", t("modals.chamberUnload.unloadHint"));
      render();
    });

    closeBtn.addEventListener("click", () => {
      innerOpen = false;
      updateMascotMini(miniEl, "happy", t("modals.chamberUnload.readyBadge"));
      render();
    });

    listEl.addEventListener("click", (e) => {
      if (!innerOpen) return;
      const btn = e.target.closest("[data-cu-unload]");
      if (!btn) return;
      unloaded.push(btn.dataset.cuUnload);
      if (unloaded.length >= packed.length) {
        updateMascotMini(miniEl, "normal", t("modals.chamberUnload.closeDoorWarn"));
      }
      render();
    });

    doneBtn.addEventListener("click", () => {
      setMessage("messages.chamberUnloadDone");
      setMascot("happy", "mascot.goodStep");
      completeStep(step, 98, { noLayer: true, count: unloaded.length }, { keepMessage: true, keepMascot: true });
    });

    render();
  }

  /* ---------------------------------------------------------------- Pre-step 3: Aluminum Foil & Li Plate Hexane Prep */
  function openBenchSetupModal(step) {
    const SPOTS = [{ id: 1, x: 38, y: 46 }, { id: 2, x: 52, y: 58 }, { id: 3, x: 64, y: 45 }];
    let foilLaid = false;
    let platePlaced = false;
    let wiper = null;

    const backdrop = openModal(`
      <div class="modal-card wide-modal">
        <p class="eyebrow">${esc(t("modals.benchSetup.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.benchSetup.body"))}</p>
        ${renderMascotMini("normal", t("modals.benchSetup.step1Foil"))}
        <div class="bench-setup-stage" data-bs-stage>
          <div class="bs-foil-sheet" data-bs-foil-el hidden></div>
          <div class="bs-teflon-plate" data-bs-plate-el hidden>
            <strong>Li Working Plate</strong>
          </div>
          ${SPOTS.map((s) => `
            <button class="wipe-stain bs-spot" type="button" data-bs-spot="${s.id}" style="left:${s.x}%; top:${s.y}%" hidden aria-label="plate stain ${s.id}"></button>
          `).join("")}
        </div>
        <div class="mini-status">
          <span data-bs-step-status>${esc(t("modals.benchSetup.step1Foil"))}</span>
          <span>${esc(t("modals.gloveHexane.wetness"))} <strong class="tabular" data-bs-wet-val>0%</strong>
            <span class="wipe-wet-meter"><span class="wipe-wet-fill" data-bs-wet-fill style="width:0%"></span></span>
          </span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-bs-foil>${esc(t("modals.benchSetup.layFoilBtn"))}</button>
          <button class="tool-button" type="button" data-bs-plate disabled>${esc(t("modals.benchSetup.placePlateBtn"))}</button>
          <button class="tool-button" type="button" data-bs-wet disabled>${esc(t("modals.benchSetup.wetBtn"))}</button>
          <button class="primary-button" type="button" data-bs-done disabled>${esc(t("modals.benchSetup.doneBtn"))}</button>
        </div>
      </div>
    `, () => { if (wiper) wiper.destroy(); });

    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const foilBtn = backdrop.querySelector("[data-bs-foil]");
    const plateBtn = backdrop.querySelector("[data-bs-plate]");
    const wetBtn = backdrop.querySelector("[data-bs-wet]");
    const doneBtn = backdrop.querySelector("[data-bs-done]");
    const foilEl = backdrop.querySelector("[data-bs-foil-el]");
    const plateEl = backdrop.querySelector("[data-bs-plate-el]");
    const stepStatusEl = backdrop.querySelector("[data-bs-step-status]");

    wiper = bindSpotWiper({
      backdrop,
      stage: backdrop.querySelector("[data-bs-stage]"),
      miniEl,
      stainSelector: "bs-spot",
      wetBtn,
      wetValEl: backdrop.querySelector("[data-bs-wet-val]"),
      wetFillEl: backdrop.querySelector("[data-bs-wet-fill]"),
      countEl: stepStatusEl,
      doneBtn,
      spots: SPOTS,
      dryWarnKey: "modals.benchSetup.dryWarn",
      allCleanKey: "modals.gloveHexane.allClean",
      countKey: "modals.benchSetup.step3Hexane",
      wetnessLabelKey: "",
      extraCanFinish: () => foilLaid && platePlaced
    });

    /* Keep initial phase label clean until plate is placed. */
    setText(stepStatusEl, t("modals.benchSetup.step1Foil"));

    foilBtn.addEventListener("click", () => {
      foilLaid = true;
      foilEl.hidden = false;
      bounceEl(foilEl);
      foilBtn.disabled = true;
      plateBtn.disabled = false;
      setText(stepStatusEl, t("modals.benchSetup.step2Plate"));
      updateMascotMini(miniEl, "normal", t("modals.benchSetup.step2Plate"));
    });

    plateBtn.addEventListener("click", () => {
      platePlaced = true;
      plateEl.hidden = false;
      bounceEl(plateEl);
      SPOTS.forEach((s) => {
        const spotBtn = backdrop.querySelector(`[data-bs-spot="${s.id}"]`);
        if (spotBtn) spotBtn.hidden = false;
      });
      plateBtn.disabled = true;
      wetBtn.disabled = false;
      setText(stepStatusEl, t("modals.benchSetup.step3Hexane", { n: 0 }));
      updateMascotMini(miniEl, "normal", t("modals.benchSetup.step3Hexane", { n: 0 }));
    });

    doneBtn.addEventListener("click", () => {
      const snap = wiper.snapshot();
      const quality = snap.dryWipe ? 76 : 98;
      if (snap.dryWipe) {
        recordMistake("benchSetup");
      }
      setMessage("messages.benchSetupDone");
      setMascot("happy", "mascot.goodStep");
      completeStep(step, quality, { noLayer: true, dryWipe: snap.dryWipe }, { keepMessage: true, keepMascot: true });
    });
  }

  /* ---------------------------------------------------------------- Pre-step 4: Metal Bag Rolling & Punching */
  function openMetalRollPunchModal(step) {
    let inBag = false;
    let thickness = 90;
    let rollerX = 50;
    let passes = 0;
    let lastDir = 0;
    let dragging = false;
    let lastX = null;
    let punched = false;

    const backdrop = openModal(`
      <div class="modal-card wide-modal">
        <p class="eyebrow">${esc(t("modals.metalRollPunch.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.metalRollPunch.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.metalRollPunch.rollHint"))}</p>
        ${renderMascotMini("normal", t("mascot.metalRoll"))}
        <div class="mrp-stage" data-mrp-stage tabindex="0">
          <div class="mrp-bag" data-mrp-bag-el>
            <div class="mrp-li-strip" data-mrp-strip>
              <span class="mrp-punch-hole" data-mrp-hole hidden></span>
            </div>
          </div>
          <div class="mrp-borer-badge" data-mrp-borer hidden>
            <span class="borer-tube"></span>
            <small>Cork borer</small>
          </div>
          <div class="roller-bar" data-mrp-bar hidden></div>
          <div class="flash-stamp" data-mrp-stamp hidden></div>
        </div>
        <div class="mini-status">
          <span>${esc(t("modals.metalRollPunch.thickness"))} <strong class="tabular" data-mrp-thick>90%</strong></span>
          <span>${esc(t("modals.metalRollPunch.pressure"))} <strong class="tabular" data-mrp-passes>0</strong></span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-mrp-bag>${esc(t("modals.metalRollPunch.insertBagBtn"))}</button>
          <button class="tool-button" type="button" data-mrp-roll-step disabled>${esc(t("modals.metalRollPunch.rollStepBtn"))}</button>
          <button class="secondary-button" type="button" data-mrp-punch disabled>${esc(t("modals.metalRollPunch.punchBtn"))}</button>
          <button class="primary-button" type="button" data-mrp-done disabled>${esc(t("modals.metalRollPunch.doneBtn"))}</button>
        </div>
      </div>
    `);

    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const stage = backdrop.querySelector("[data-mrp-stage]");
    const bagEl = backdrop.querySelector("[data-mrp-bag-el]");
    const stripEl = backdrop.querySelector("[data-mrp-strip]");
    const holeEl = backdrop.querySelector("[data-mrp-hole]");
    const borerBadge = backdrop.querySelector("[data-mrp-borer]");
    const barEl = backdrop.querySelector("[data-mrp-bar]");
    const stampEl = backdrop.querySelector("[data-mrp-stamp]");
    const thickEl = backdrop.querySelector("[data-mrp-thick]");
    const passEl = backdrop.querySelector("[data-mrp-passes]");
    const bagBtn = backdrop.querySelector("[data-mrp-bag]");
    const rollBtn = backdrop.querySelector("[data-mrp-roll-step]");
    const punchBtn = backdrop.querySelector("[data-mrp-punch]");
    const doneBtn = backdrop.querySelector("[data-mrp-done]");

    function render() {
      bagEl.classList.toggle("is-bagged", inBag);
      barEl.hidden = !inBag || punched;
      barEl.style.left = `${rollerX}%`;
      const scale = 1 + ((90 - thickness) / 60) * 0.45;
      stripEl.style.transform = `scale(${scale.toFixed(2)}, 1)`;
      setText(thickEl, `${Math.round(thickness)}%`);
      setText(passEl, `${passes}`);
      const thinEnough = thickness <= 44;
      if (borerBadge) {
        borerBadge.hidden = !inBag || !thinEnough;
        borerBadge.classList.toggle("is-punched", punched);
      }
      rollBtn.disabled = !inBag || punched;
      punchBtn.disabled = !inBag || !thinEnough || punched;
      doneBtn.disabled = !punched;
    }

    function applyRoll(nextX) {
      if (!inBag || punched) return;
      const delta = nextX - rollerX;
      const dist = Math.abs(delta);
      if (dist < 1) return;
      rollerX = scoring.clamp(nextX, 16, 84);
      const dir = delta > 0 ? 1 : -1;
      if (lastDir !== 0 && dir !== lastDir) {
        passes += 1;
      }
      lastDir = dir;
      thickness = scoring.clamp(thickness - dist * 0.38, 18, 90);
      render();
    }

    bagBtn.addEventListener("click", () => {
      inBag = true;
      bagBtn.disabled = true;
      bounceEl(bagEl);
      updateMascotMini(miniEl, "normal", t("modals.metalRollPunch.step2Roll"));
      render();
    });

    rollBtn.addEventListener("click", () => {
      applyRoll(rollerX < 50 ? 80 : 20);
      if (thickness <= 44) {
        updateMascotMini(miniEl, "happy", t("modals.metalRollPunch.step3Punch"));
      }
    });

    stage.addEventListener("pointerdown", (e) => {
      if (!inBag || punched) return;
      stage.focus();
      dragging = true;
      lastX = e.clientX;
    });
    stage.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const rect = stage.getBoundingClientRect();
      lastX = e.clientX;
      applyRoll(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100);
    });
    const endRoll = () => { dragging = false; lastX = null; };
    stage.addEventListener("pointerup", endRoll);
    stage.addEventListener("pointerleave", endRoll);
    stage.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") { e.preventDefault(); applyRoll(rollerX - 18); }
      else if (e.key === "ArrowRight") { e.preventDefault(); applyRoll(rollerX + 18); }
    });

    punchBtn.addEventListener("click", () => {
      punched = true;
      holeEl.hidden = false;
      popStamp(stampEl, t("modals.metalRollPunch.punchedBadge"), 0);
      updateMascotMini(miniEl, "happy", t("modals.metalRollPunch.punchedBadge"));
      render();
    });

    doneBtn.addEventListener("click", () => {
      const inBand = thickness >= 24 && thickness <= 42;
      const quality = inBand ? 98 : scoring.clamp(Math.round(90 - Math.abs(thickness - 33) * 1.1), 50, 95);
      if (!inBand) {
        recordMistake("metalRollPunch", { thickness: Math.round(thickness) });
      }
      setMessage("messages.metalRollPunchDone");
      setMascot("happy", "mascot.goodStep");
      completeStep(step, quality, { noLayer: true, thickness: Math.round(thickness) }, { keepMessage: true, keepMascot: true });
    });

    render();
  }

  /* ---------------------------------------------------------------- Minigame 2: Lithium Roller */
  function openLithiumRollerModal(step) {
    let rollerX = 50;
    let thickness = 88;
    let tearRisk = 4;
    let passes = 0;
    let evenness = 48;
    let pressure = 46;
    let dragging = false;
    let lastX = null;
    let lastDir = 0;
    let coveredLeft = false;
    let coveredRight = false;

    const backdrop = openModal(`
      <div class="modal-card wide-modal">
        <p class="eyebrow">${esc(t("modals.roller.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.roller.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.roller.keys"))}</p>
        <div class="roller-stage" data-roller-stage tabindex="0" aria-label="${esc(t("modals.roller.stage"))}">
          <div class="roller-foil-wrap">
            <div class="roller-disk">
              <div class="roller-lithium" data-roller-li></div>
            </div>
            <div class="roller-bar" data-roller-bar></div>
          </div>
        </div>
        <div class="mini-status">
          <span>${esc(t("modals.roller.thickness"))} <strong class="tabular" data-roll-thick>88%</strong></span>
          <span>${esc(t("modals.roller.tear"))} <strong class="tabular" data-roll-tear>4</strong></span>
          <span>${esc(t("modals.roller.evenness"))} <strong class="tabular" data-roll-even>48</strong></span>
          <span>${esc(t("modals.roller.passes"))} <strong class="tabular" data-roll-pass>0</strong></span>
          <span>${esc(t("modals.roller.pressure"))} <strong class="tabular" data-roll-pres>46</strong></span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-roll-reset>${esc(t("modals.roller.reset"))}</button>
          <button class="primary-button" type="button" data-roll-done>${esc(t("modals.roller.done"))}</button>
        </div>
      </div>
    `);

    const stage = backdrop.querySelector("[data-roller-stage]");
    const bar = backdrop.querySelector("[data-roller-bar]");
    const li = backdrop.querySelector("[data-roller-li]");
    const thickEl = backdrop.querySelector("[data-roll-thick]");
    const tearEl = backdrop.querySelector("[data-roll-tear]");
    const evenEl = backdrop.querySelector("[data-roll-even]");
    const passEl = backdrop.querySelector("[data-roll-pass]");
    const presEl = backdrop.querySelector("[data-roll-pres]");

    function render() {
      bar.style.left = `${rollerX}%`;
      /* 0.62 at the starting 88% thickness -> exactly 1.0 (edge-to-edge on the stainless disk)
         once thickness reaches the 26–40% target band. Smoothstep keeps the spread organic. */
      const spread = scoring.clamp((88 - thickness) / (88 - 40), 0, 1);
      const eased = spread * spread * (3 - 2 * spread);
      const scale = 0.62 + 0.38 * eased;
      li.style.transform = `scale(${scale.toFixed(3)})`;
      li.style.opacity = `${(0.7 + 0.3 * eased).toFixed(3)}`;
      li.classList.toggle("is-full", spread >= 1);
      thickEl.textContent = `${Math.round(thickness)}%`;
      tearEl.textContent = `${Math.round(tearRisk)}`;
      evenEl.textContent = `${Math.round(evenness)}`;
      passEl.textContent = `${passes}`;
      presEl.textContent = `${Math.round(pressure)}`;
    }

    function applyStroke(nextX, speedBoost) {
      const delta = nextX - rollerX;
      const dist = Math.abs(delta);
      if (dist < 0.2) {
        return;
      }
      rollerX = scoring.clamp(nextX, 14, 86);
      const dir = delta > 0 ? 1 : -1;
      if (rollerX < 30) coveredLeft = true;
      if (rollerX > 70) coveredRight = true;
      if (lastDir !== 0 && dir !== lastDir) {
        passes += 1;
        evenness = scoring.clamp(evenness + (coveredLeft && coveredRight ? 10 : 5), 0, 100);
      }
      lastDir = dir;

      const factor = (pressure / 55) * (speedBoost || 1);
      thickness = scoring.clamp(thickness - dist * 0.24 * factor, 10, 95);
      if (thickness < 22 || pressure > 78 || dist > 18) {
        tearRisk = scoring.clamp(tearRisk + Math.round(dist * 0.35 + (pressure > 78 ? 4 : 0)), 0, 100);
      } else if (dist > 1) {
        evenness = scoring.clamp(evenness + 1.2, 0, 100);
      }
      render();
    }

    stage.addEventListener("pointerdown", (e) => {
      stage.focus();
      dragging = true;
      lastX = e.clientX;
    });
    stage.addEventListener("pointermove", (e) => {
      if (!dragging) {
        return;
      }
      const rect = stage.getBoundingClientRect();
      const nextPercent = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      const speed = lastX == null ? 1 : Math.min(1.6, Math.abs(e.clientX - lastX) / 12 + 0.6);
      lastX = e.clientX;
      applyStroke(nextPercent, speed);
    });
    const endDrag = () => {
      dragging = false;
      lastX = null;
    };
    stage.addEventListener("pointerup", endDrag);
    stage.addEventListener("pointerleave", endDrag);
    stage.addEventListener("pointercancel", endDrag);

    stage.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        applyStroke(rollerX - 6, 1.0);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        applyStroke(rollerX + 6, 1.0);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        pressure = scoring.clamp(pressure + 6, 20, 95);
        render();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        pressure = scoring.clamp(pressure - 6, 20, 95);
        render();
      }
    });

    backdrop.querySelector("[data-roll-reset]").addEventListener("click", () => {
      rollerX = 50;
      thickness = 88;
      tearRisk = 4;
      passes = 0;
      evenness = 48;
      pressure = 46;
      lastDir = 0;
      coveredLeft = false;
      coveredRight = false;
      render();
    });

    backdrop.querySelector("[data-roll-done]").addEventListener("click", () => {
      const targetThick = 33;
      const thickScore = scoring.clamp(100 - Math.abs(thickness - targetThick) * 1.4, 30, 100);
      const quality = scoring.clamp(Math.round(thickScore * 0.5 + evenness * 0.4 + (100 - tearRisk) * 0.1 - (passes < 2 ? 10 : 0)), 35, 100);
      if (quality < 76) {
        recordMistake("roller", {
          thickness: Math.round(thickness),
          tear: Math.round(tearRisk),
          evenness: Math.round(evenness)
        });
      }
      completeStep(step, quality, {
        thickness: Math.round(thickness),
        tearRisk: Math.round(tearRisk),
        evenness: Math.round(evenness),
        passes,
        noLayer: true
      });
    });

    render();
  }

  /* ---------------------------------------------------------------- Glovebox hand model (shared by transfer minigames) */
  const DELICATE_PARTS = ["lithiumDisk", "separator", "electrode"];
  const TWIST_PRONE_PARTS = ["separator", "lithiumDisk", "spring"];
  const CLING_PARTS = ["separator", "largeGlassFilter", "smallGlassFilter"];

  /* Tremor amplitude in stage-% units: sticky/delicate parts shake more, Hard mode ~1.35x. */
  function baseTremorAmp(partKey) {
    const base = DELICATE_PARTS.includes(partKey) ? 1.15 : 0.7;
    return base * (isHardMode() ? 1.35 : 1);
  }

  /* Physiological multi-frequency hand tremor. */
  function tremorOffset(now, amp) {
    return {
      tx: Math.sin(now * 0.011) * amp + Math.cos(now * 0.023) * amp * 0.55,
      ty: Math.cos(now * 0.013) * amp * 0.8 + Math.sin(now * 0.019) * amp * 0.45
    };
  }

  /* Surprise tweezer-twist roll. ~48% baseline; twist-prone parts are much likelier and the first
     one of a run is guaranteed, so each run reliably gets 1–2 memorable events. After two events
     the chance drops sharply to avoid spamming every step. */
  function rollTwistEvent(partKey) {
    const count = state.twistEvents || 0;
    if (count >= 2) {
      return Math.random() < 0.06;
    }
    if (TWIST_PRONE_PARTS.includes(partKey)) {
      return count === 0 ? true : Math.random() < 0.75;
    }
    return Math.random() < 0.48;
  }

  /* ---------------------------------------------------------------- Minigame 3: Tweezer Transfer */
  function openTweezerTransferModal(step) {
    const partKey = step.partKey;
    const hard = isHardMode();
    const startX = 22;
    const startY = 50;
    const targetX = 77;
    const targetY = 50;
    const lagMs = hard ? 125 : 95;
    const baseAmp = baseTremorAmp(partKey);

    let phase = "idle"; // idle | grabbed | dropped | cling | placed
    let rawX = startX; // where the hand wants to go (cursor / arrow keys)
    let rawY = startY;
    let x = startX; // where the bulky glove actually is (lagged)
    let y = startY;
    let dispX = startX; // glove + live tremor (what the player sees)
    let dispY = startY;
    let pieceX = startX;
    let pieceY = startY;
    let pressure = 46;
    let wobble = 0;
    let scratch = 0;
    let drops = 0;
    let twistDrops = 0;
    let placedOffset = 0;
    let placeX = targetX;
    let placeY = targetY;
    let lastPx = startX;
    let lastPy = startY;
    let smoothSpeed = 0;
    let tremorAmp = baseAmp;
    let eventFired = false; // surprise twist: max once per modal run
    let corridorRolled = false;
    let twistActive = false;
    let clingUsed = false;
    let flicking = false;
    let flickTimer = 0;
    let grabStart = null;
    let missUntil = 0;
    let rafId = 0;
    let lastTime = performance.now();

    const isLithium = partKey === "lithiumDisk";
    const extraHint = isLithium ? t("modals.tweezer.bodyLithium") : t("modals.tweezer.bodyDefault");

    const backdrop = openModal(`
      <div class="modal-card wide-modal">
        <p class="eyebrow">${esc(t("modals.tweezer.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.tweezer.body", { part: getPartLabel(partKey) }))} ${esc(extraHint)}</p>
        <p class="modal-keyhint">${esc(t("modals.tweezer.keys"))}</p>
        <p class="glove-lag-note">${esc(t("modals.tweezer.gloveLagNote"))}</p>
        <div class="tweezer-guides">
          <span class="guide-pill" data-g1>${esc(t("modals.tweezer.guide1"))}</span>
          <span class="guide-pill" data-g2>${esc(t("modals.tweezer.guide2"))}</span>
          <span class="guide-pill" data-g3>${esc(t("modals.tweezer.guide3"))}</span>
        </div>
        <div class="tweezer-stage${hard ? " is-hard" : ""}" data-tw-stage tabindex="0" aria-label="${esc(t("modals.tweezer.stage"))}">
          <div class="tw-zone tw-storage">
            <strong>${esc(t("modals.tweezer.storage"))}</strong>
            <span>${esc(t("modals.tweezer.storageHint"))}</span>
          </div>
          <div class="tw-zone tw-target">
            <span class="tw-target-ring"></span>
            <strong>${esc(t("modals.tweezer.target"))}</strong>
            <span>${esc(t("modals.tweezer.targetHint"))}</span>
          </div>
          <div class="tw-floor" aria-hidden="true"></div>
          <div class="tw-piece" data-tw-piece>
            ${visuals.renderPart(partKey, state.cellType, "modal")}
          </div>
          <div class="tw-tweezer" data-tw-tweezer></div>
          <div class="tw-event" data-tw-event role="status" aria-live="polite" hidden>
            <strong>${esc(t("modals.tweezer.eventTwistTitle"))}</strong>
            <span>${esc(t("modals.tweezer.eventTwistBody"))}</span>
            <em>${esc(t("modals.tweezer.pickupPrompt"))}</em>
          </div>
          <div class="tw-event tw-event--cling" data-tw-cling role="status" aria-live="polite" hidden>
            <strong>${esc(t("modals.tweezer.staticClingTitle"))}</strong>
            <button class="primary-button compact-btn" type="button" data-tw-flick>${esc(t("modals.tweezer.staticClingBtn"))}</button>
          </div>
        </div>
        <div class="grip-bar-wrap">
          <div class="grip-bar">
            <span class="grip-sweet"></span>
            <span class="grip-marker" data-grip-marker></span>
          </div>
        </div>
        <div class="mini-status">
          <span>${esc(t("modals.tweezer.status"))} <strong data-tw-state>${esc(t("modals.tweezer.idle"))}</strong></span>
          <span>${esc(t("modals.tweezer.pressure"))} <strong class="tabular" data-tw-pres>0</strong></span>
          <span>${esc(t("modals.tweezer.wobble"))} <strong class="tabular" data-tw-wob>0</strong></span>
          <span>${esc(t("modals.tweezer.scratch"))} <strong class="tabular" data-tw-scr>0</strong></span>
          <span>${esc(t("modals.tweezer.drops"))} <strong class="tabular" data-tw-drp>0</strong></span>
          <span class="tremor-chip" data-tw-tremor-chip><i class="tremor-wave" aria-hidden="true"></i>${esc(t("modals.tweezer.tremorLabel"))} <strong class="tabular" data-tw-tremor>±0.0</strong></span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-tw-reset>${esc(t("modals.tweezer.reset"))}</button>
          <button class="primary-button" type="button" data-tw-done disabled>${esc(t("modals.tweezer.done"))}</button>
        </div>
      </div>
    `, () => {
      cancelAnimationFrame(rafId);
      clearTimeout(flickTimer);
    });

    const stage = backdrop.querySelector("[data-tw-stage]");
    const pieceEl = backdrop.querySelector("[data-tw-piece]");
    const twEl = backdrop.querySelector("[data-tw-tweezer]");
    const eventEl = backdrop.querySelector("[data-tw-event]");
    const clingEl = backdrop.querySelector("[data-tw-cling]");
    const flickBtn = backdrop.querySelector("[data-tw-flick]");
    const gripMarker = backdrop.querySelector("[data-grip-marker]");
    const g1 = backdrop.querySelector("[data-g1]");
    const g2 = backdrop.querySelector("[data-g2]");
    const g3 = backdrop.querySelector("[data-g3]");
    const stateLabel = backdrop.querySelector("[data-tw-state]");
    const presEl = backdrop.querySelector("[data-tw-pres]");
    const wobEl = backdrop.querySelector("[data-tw-wob]");
    const scrEl = backdrop.querySelector("[data-tw-scr]");
    const drpEl = backdrop.querySelector("[data-tw-drp]");
    const tremorEl = backdrop.querySelector("[data-tw-tremor]");
    const tremorChip = backdrop.querySelector("[data-tw-tremor-chip]");
    const doneBtn = backdrop.querySelector("[data-tw-done]");

    function render(now) {
      const time = typeof now === "number" ? now : performance.now();
      pieceEl.style.left = `${pieceX}%`;
      pieceEl.style.top = `${pieceY}%`;
      twEl.style.left = `${dispX}%`;
      twEl.style.top = `${dispY - 8}%`;
      twEl.classList.toggle("is-gripping", phase === "grabbed" || phase === "cling");
      twEl.classList.toggle("is-twisted", phase === "dropped" && twistActive);
      twEl.classList.toggle("is-flicking", flicking);
      pieceEl.classList.toggle("is-carried", phase === "grabbed");
      pieceEl.classList.toggle("is-dropped", phase === "dropped");
      pieceEl.classList.toggle("is-clinging", phase === "cling");
      pieceEl.classList.toggle("is-shaking", flicking);
      pieceEl.classList.toggle("is-placed", phase === "placed");
      gripMarker.style.left = `${pressure}%`;

      eventEl.hidden = !(phase === "dropped" && twistActive);
      clingEl.hidden = phase !== "cling";
      flickBtn.disabled = flicking;

      g1.classList.toggle("is-done", phase === "grabbed" || phase === "cling" || phase === "placed");
      g2.classList.toggle("is-done", phase === "grabbed" && pressure >= 25 && pressure <= 78);
      g3.classList.toggle("is-done", phase === "placed");

      let statusText;
      if (time < missUntil) {
        statusText = t("modals.tweezer.miss");
      } else if (phase === "grabbed" || phase === "cling") {
        statusText = t("modals.tweezer.grabbed");
      } else if (phase === "placed") {
        statusText = t("modals.tweezer.ready");
      } else if (phase === "dropped") {
        statusText = twistActive ? t("modals.tweezer.pickupPrompt") : t("modals.tweezer.dropped");
      } else {
        statusText = t("modals.tweezer.idle");
      }
      if (stateLabel.textContent !== statusText) {
        stateLabel.textContent = statusText;
      }
      presEl.textContent = `${Math.round(phase === "grabbed" || phase === "cling" ? pressure : 0)}`;
      wobEl.textContent = `${Math.round(wobble)}`;
      scrEl.textContent = `${Math.round(scratch)}`;
      drpEl.textContent = `${drops}`;
      tremorEl.textContent = `±${tremorAmp.toFixed(1)}`;
      tremorChip.classList.toggle("is-high", tremorAmp >= 1.6);
      doneBtn.disabled = phase !== "placed";
    }

    function toStageCoords(clientX, clientY) {
      const rect = stage.getBoundingClientRect();
      return {
        nx: scoring.clamp(((clientX - rect.left) / Math.max(1, rect.width)) * 100, 10, 90),
        ny: scoring.clamp(((clientY - rect.top) / Math.max(1, rect.height)) * 100, 16, 84)
      };
    }

    function canGripAt(px, py, keyboard) {
      const dist = Math.hypot(px - pieceX, py - pieceY);
      if (phase === "idle") {
        return dist <= (keyboard ? 24 : 20) || (keyboard && px < 42);
      }
      if (phase === "dropped") {
        return dist <= 18;
      }
      if (phase === "placed") {
        return dist <= 20;
      }
      return false;
    }

    function grip() {
      phase = "grabbed";
      twistActive = false;
      pressure = 48;
      lastPx = rawX;
      lastPy = rawY;
    }

    function settle() {
      flicking = false;
      phase = "placed";
      pieceX = placeX;
      pieceY = placeY;
    }

    function release() {
      grabStart = null;
      const distToTarget = Math.hypot(dispX - targetX, dispY - targetY);
      if (distToTarget <= 20) {
        placedOffset = Math.round((dispX - targetX) * 0.7);
        placeX = targetX + (dispX - targetX) * 0.45;
        placeY = targetY + (dispY - targetY) * 0.45;
        /* Static cling: thin films may stick to the tips (never on a step that already had a twist). */
        if (CLING_PARTS.includes(partKey) && !clingUsed && !eventFired && Math.random() < 0.35) {
          clingUsed = true;
          phase = "cling";
          return;
        }
        settle();
      } else {
        drops += 1;
        phase = "dropped";
        twistActive = false;
        pieceX = scoring.clamp(dispX, 10, 90);
        pieceY = scoring.clamp(dispY + 6, 18, 82);
      }
    }

    function triggerTwist() {
      eventFired = true;
      state.twistEvents = (state.twistEvents || 0) + 1;
      drops += 1;
      twistDrops += 1;
      grabStart = null;
      phase = "dropped";
      twistActive = true;
      wobble = scoring.clamp(wobble + 4, 0, 100);
      /* Bounces down onto the foil floor of the glovebox corridor. */
      pieceX = scoring.clamp(dispX + (Math.random() * 10 - 5), 38, 58);
      pieceY = 74 + Math.random() * 8;
    }

    function flick() {
      if (phase !== "cling" || flicking) {
        return;
      }
      flicking = true;
      render();
      clearTimeout(flickTimer);
      flickTimer = setTimeout(() => {
        if (phase === "cling") {
          settle();
          render();
        }
      }, 420);
    }

    flickBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    flickBtn.addEventListener("pointerup", (e) => e.stopPropagation());
    flickBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      flick();
    });

    stage.addEventListener("pointerdown", (e) => {
      stage.focus();
      if (phase === "cling") {
        return;
      }
      const { nx, ny } = toStageCoords(e.clientX, e.clientY);
      rawX = nx;
      rawY = ny;
      if (phase === "grabbed") {
        /* Click-to-carry mode: a second click releases at the glove's current position. */
        release();
        render();
        return;
      }
      if (canGripAt(nx, ny, false)) {
        grip();
        grabStart = { time: performance.now(), x: nx, y: ny };
        try {
          stage.setPointerCapture(e.pointerId);
        } catch (err) {
          /* pointer capture unsupported */
        }
      } else {
        missUntil = performance.now() + 900;
      }
      render();
    });

    stage.addEventListener("pointermove", (e) => {
      if (phase === "cling") {
        return;
      }
      const { nx, ny } = toStageCoords(e.clientX, e.clientY);
      if (phase === "grabbed") {
        const speed = Math.hypot(nx - lastPx, ny - lastPy);
        if (speed > 4.2) {
          wobble = scoring.clamp(wobble + speed * 0.55, 0, 100);
          scratch = scoring.clamp(scratch + speed * 0.35, 0, 100);
        }
      }
      lastPx = nx;
      lastPy = ny;
      rawX = nx;
      rawY = ny;
    });

    stage.addEventListener("pointerup", (e) => {
      if (phase !== "grabbed" || !grabStart) {
        return;
      }
      const { nx, ny } = toStageCoords(e.clientX, e.clientY);
      const held = performance.now() - grabStart.time;
      const moved = Math.hypot(nx - grabStart.x, ny - grabStart.y);
      if (held > 260 || moved > 4) {
        rawX = nx;
        rawY = ny;
        release();
        render();
      } else {
        grabStart = null; // quick click: keep carrying, click again to release
      }
    });

    stage.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Spacebar") {
        e.preventDefault();
        if (phase === "cling") {
          flick();
        } else if (phase === "grabbed") {
          release();
        } else if (canGripAt(dispX, dispY, true)) {
          grip();
        } else {
          missUntil = performance.now() + 900;
        }
        render();
      } else if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        if (phase === "cling") {
          return;
        }
        const stepSize = 5;
        const dx = e.key === "ArrowLeft" ? -stepSize : e.key === "ArrowRight" ? stepSize : 0;
        const dy = e.key === "ArrowUp" ? -stepSize : e.key === "ArrowDown" ? stepSize : 0;
        rawX = scoring.clamp(rawX + dx, 12, 88);
        rawY = scoring.clamp(rawY + dy, 18, 82);
      }
    });

    backdrop.querySelector("[data-tw-reset]").addEventListener("click", () => {
      clearTimeout(flickTimer);
      phase = "idle";
      rawX = startX;
      rawY = startY;
      x = startX;
      y = startY;
      dispX = startX;
      dispY = startY;
      pieceX = startX;
      pieceY = startY;
      pressure = 46;
      wobble = 0;
      scratch = 0;
      drops = 0;
      twistDrops = 0;
      placedOffset = 0;
      twistActive = false;
      flicking = false;
      grabStart = null;
      render();
    });

    doneBtn.addEventListener("click", () => {
      const centerErr = Math.abs(placedOffset);
      const plainDrops = Math.max(0, drops - twistDrops);
      /* Surprise twist drops are recoverable events: lighter penalty than careless drops. */
      const quality = scoring.clamp(
        Math.round(98 - centerErr * 2.1 - wobble * 0.35 - scratch * 0.35 - plainDrops * 10 - twistDrops * 4),
        40,
        100
      );
      if (partKey === "separator" && centerErr >= 9) {
        recordMistake("separatorBreach");
      } else if (quality < 74) {
        recordMistake("tweezer", {
          step: step.title,
          pressure: Math.round(pressure),
          wobble: Math.round(wobble),
          scratch: Math.round(scratch)
        });
      }
      completeStep(step, quality, {
        offset: placedOffset,
        tweezerPressure: Math.round(pressure),
        wobble: Math.round(wobble),
        scratch: Math.round(scratch),
        drops,
        twistEvent: twistDrops > 0,
        staticCling: clingUsed,
        tremor: Math.round(tremorAmp * 10) / 10
      });
    });

    function tick(now) {
      const dt = Math.min(48, Math.max(0, now - lastTime));
      lastTime = now;

      /* Thick-glove lag: the hand eases toward the intended point. */
      if (phase !== "cling") {
        const follow = 1 - Math.exp(-dt / lagMs);
        x += (rawX - x) * follow;
        y += (rawY - y) * follow;
      }
      const gap = Math.hypot(rawX - x, rawY - y);
      smoothSpeed += (gap - smoothSpeed) * 0.15;

      if (phase === "grabbed") {
        pressure = scoring.clamp(50 + Math.sin(now * 0.0035) * 16, 15, 92);
      }
      const extremePressure = phase === "grabbed" && (pressure > 78 || pressure < 25);
      const holding = phase === "grabbed" || phase === "cling";
      const targetAmp = baseAmp * (holding ? 1 : 0.7)
        + Math.min(1.1, smoothSpeed * 0.06)
        + (extremePressure ? 0.45 : 0);
      tremorAmp += (targetAmp - tremorAmp) * 0.08;

      const { tx, ty } = tremorOffset(now, tremorAmp);
      dispX = scoring.clamp(x + tx, 8, 92);
      dispY = scoring.clamp(y + ty, 14, 86);

      if (phase === "grabbed") {
        pieceX += (dispX - pieceX) * 0.4;
        pieceY += (dispY - pieceY) * 0.4;
        /* Surprise twist while crossing the transit corridor (rolled once per modal run). */
        if (!corridorRolled && rawX > 34 && rawX < 66) {
          corridorRolled = true;
          if (!eventFired && rollTwistEvent(partKey)) {
            triggerTwist();
          }
        }
      } else if (phase === "cling") {
        pieceX = dispX;
        pieceY = dispY;
      }

      render(now);
      rafId = requestAnimationFrame(tick);
    }

    render();
    rafId = requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------------- Minigame 4: Electrode Tap Align */
  function openTapAlignModal(step) {
    let phase = "x"; // x | y | tap
    let x = 25;
    let y = 50;
    let dispX = x;
    let dispY = y;
    let tapsLeft = 5;
    let rafId = 0;
    let lastTremor = { tx: 0, ty: 0 };
    const tremorAmp = baseTremorAmp("electrode");

    const backdrop = openModal(`
      <div class="modal-card wide-modal">
        <p class="eyebrow">${esc(t("modals.tap.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.tap.body"))}</p>
        <div class="tap-stage">
          <div class="tap-cap">
            <span class="tap-ring"></span>
            <span class="tap-cross-h"></span>
            <span class="tap-cross-v"></span>
            <div class="tap-electrode" data-tap-elec>
              ${visuals.renderPart("electrode", state.cellType, "modal")}
            </div>
          </div>
        </div>
        <div class="mini-status">
          <span>${esc(t("modals.tap.axis"))} <strong data-tap-axis>X</strong></span>
          <span>${esc(t("modals.tap.distance"))} <strong class="tabular" data-tap-dist>0px</strong></span>
          <span>${esc(t("modals.tap.locks"))} <strong class="tabular" data-tap-locks>0 / 2</strong></span>
          <span>${esc(t("modals.tap.tapsLeft"))} <strong class="tabular" data-tap-left>5</strong></span>
          <span class="tremor-chip${tremorAmp >= 1.5 ? " is-high" : ""}"><i class="tremor-wave" aria-hidden="true"></i>${esc(t("modals.tap.tremorLabel"))} <strong class="tabular" data-tap-tremor>±${tremorAmp.toFixed(1)}</strong></span>
        </div>
        <div class="tap-controls" data-tap-nudge hidden>
          <button class="tool-button" type="button" data-nudge="up">${esc(t("modals.tap.top"))}</button>
          <button class="tool-button" type="button" data-nudge="left">${esc(t("modals.tap.left"))}</button>
          <button class="tool-button" type="button" data-nudge="right">${esc(t("modals.tap.right"))}</button>
          <button class="tool-button" type="button" data-nudge="down">${esc(t("modals.tap.bottom"))}</button>
          <button class="tool-button" type="button" data-tap-realign>${esc(t("modals.tap.tapReset"))}</button>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-tap-restart>${esc(t("modals.tap.restart"))}</button>
          <button class="primary-button" type="button" data-tap-lock>${esc(t("modals.tap.lockX"))}</button>
          <button class="primary-button" type="button" data-tap-done disabled>${esc(t("modals.tap.done"))}</button>
        </div>
      </div>
    `, () => {
      cancelAnimationFrame(rafId);
    });

    const elecEl = backdrop.querySelector("[data-tap-elec]");
    const axisEl = backdrop.querySelector("[data-tap-axis]");
    const distEl = backdrop.querySelector("[data-tap-dist]");
    const locksEl = backdrop.querySelector("[data-tap-locks]");
    const leftEl = backdrop.querySelector("[data-tap-left]");
    const tremorEl = backdrop.querySelector("[data-tap-tremor]");
    const nudgeBox = backdrop.querySelector("[data-tap-nudge]");
    const lockBtn = backdrop.querySelector("[data-tap-lock]");
    const doneBtn = backdrop.querySelector("[data-tap-done]");

    function distPx() {
      return Math.round(Math.hypot((x - 50) * 1.4, (y - 50) * 1.4));
    }

    function render() {
      elecEl.style.left = `${dispX}%`;
      elecEl.style.top = `${dispY}%`;
      distEl.textContent = `${distPx()}px`;
      leftEl.textContent = `${tapsLeft}`;
      const liveTremor = Math.hypot(lastTremor.tx, lastTremor.ty);
      tremorEl.textContent = `±${Math.max(tremorAmp * 0.4, liveTremor).toFixed(1)}`;
      if (phase === "x") {
        axisEl.textContent = "X";
        locksEl.textContent = "0 / 2";
        lockBtn.textContent = t("modals.tap.lockX");
        lockBtn.hidden = false;
        nudgeBox.hidden = true;
        doneBtn.disabled = true;
      } else if (phase === "y") {
        axisEl.textContent = "Y";
        locksEl.textContent = "1 / 2";
        lockBtn.textContent = t("modals.tap.lockY");
        lockBtn.hidden = false;
        nudgeBox.hidden = true;
        doneBtn.disabled = true;
      } else {
        axisEl.textContent = t("modals.tap.axisDone");
        locksEl.textContent = "2 / 2";
        lockBtn.hidden = true;
        nudgeBox.hidden = false;
        doneBtn.disabled = false;
      }
    }

    lockBtn.addEventListener("click", () => {
      if (phase === "x") {
        phase = "y";
      } else if (phase === "y") {
        phase = "tap";
      }
      render();
    });

    backdrop.querySelectorAll("[data-nudge]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (tapsLeft <= 0) {
          return;
        }
        tapsLeft -= 1;
        const dir = btn.dataset.nudge;
        /* A gloved tap is never perfectly straight: the live tremor bends each nudge slightly. */
        const along = 3.5 + (dir === "up" || dir === "down" ? lastTremor.ty : lastTremor.tx) * 0.3;
        const sideX = lastTremor.tx * 0.5;
        const sideY = lastTremor.ty * 0.5;
        if (dir === "up") {
          y = scoring.clamp(y - along, 22, 78);
          x = scoring.clamp(x + sideX, 22, 78);
        }
        if (dir === "down") {
          y = scoring.clamp(y + along, 22, 78);
          x = scoring.clamp(x + sideX, 22, 78);
        }
        if (dir === "left") {
          x = scoring.clamp(x - along, 22, 78);
          y = scoring.clamp(y + sideY, 22, 78);
        }
        if (dir === "right") {
          x = scoring.clamp(x + along, 22, 78);
          y = scoring.clamp(y + sideY, 22, 78);
        }
        render();
      });
    });

    backdrop.querySelector("[data-tap-realign]").addEventListener("click", () => {
      phase = "x";
      tapsLeft = 5;
      render();
    });

    backdrop.querySelector("[data-tap-restart]").addEventListener("click", () => {
      phase = "x";
      x = 25;
      y = 50;
      tapsLeft = 5;
      render();
    });

    doneBtn.addEventListener("click", () => {
      const distance = distPx();
      const quality = scoring.clamp(Math.round(100 - distance * 1.15), 35, 100);
      if (quality < 74) {
        recordMistake("tap", { distance });
      }
      completeStep(step, quality, {
        offset: Math.round((x - 50) * 0.5),
        tapDistance: distance
      });
    });

    function tick(now) {
      lastTremor = tremorOffset(now, tremorAmp);
      const { tx, ty } = lastTremor;
      /* The moving axis carries the hand tremor into the locked value; the other axis only drifts visually. */
      if (phase === "x") {
        x = 50 + Math.sin(now * 0.0028) * 28 + tx * 0.6;
        dispX = x;
        dispY = y + ty * 0.4;
      } else if (phase === "y") {
        y = 50 + Math.sin(now * 0.0031) * 24 + ty * 0.6;
        dispX = x + tx * 0.4;
        dispY = y;
      } else {
        dispX = x + tx * 0.35;
        dispY = y + ty * 0.35;
      }
      render();
      rafId = requestAnimationFrame(tick);
    }

    render();
    rafId = requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------------- Minigame: Hexane tweezer cleaning */
  function openHexaneCleanModal(step) {
    /* Smudges sit on the two converging blades (top blade y≈36→47, bottom blade y≈64→53). */
    const SPOT_LAYOUT = [
      { x: 50, y: 41.5 },
      { x: 72, y: 45 },
      { x: 60, y: 57 },
      { x: 80, y: 54 }
    ];
    const WIPE_RADIUS = 6; // in stage-width % units (aspect corrected)
    const WIPE_START = { x: 24, y: 78 };

    let spots = [];
    let wetness = 0;
    let attemptedDryWipe = false;
    let dryWipeNow = false;
    let wx = WIPE_START.x;
    let wy = WIPE_START.y;
    let dragging = false;
    let splashTimer = 0;

    function freshSpots() {
      return SPOT_LAYOUT.map((pos) => ({ x: pos.x, y: pos.y, residue: 100, smear: 0 }));
    }
    spots = freshSpots();

    const spotHtml = SPOT_LAYOUT
      .map((pos, i) => `<span class="hx-spot" data-hx-spot="${i}" style="left:${pos.x}%;top:${pos.y}%"></span>`)
      .join("");

    const backdrop = openModal(`
      <div class="modal-card wide-modal hexane-modal">
        <p class="eyebrow">${esc(t("modals.hexane.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.hexane.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.hexane.keys"))}</p>
        <div class="hexane-stage" data-hx-stage tabindex="0" aria-label="${esc(t("modals.hexane.stage"))}">
          <svg class="hx-tweezer" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polygon class="hx-handle" points="4,38 15,32 15,68 4,62"></polygon>
            <polygon class="hx-blade" points="14,32 87,46 87,48.6 14,40"></polygon>
            <polygon class="hx-blade" points="14,68 87,54 87,51.4 14,60"></polygon>
          </svg>
          <span class="hx-tip-label">${esc(t("modals.hexane.tweezerTip"))}</span>
          ${spotHtml}
          <span class="hx-dry-hint" data-hx-dry hidden>${esc(t("modals.hexane.dryHint"))}</span>
          <div class="hx-wipe" data-hx-wipe>
            <span>${esc(t("modals.hexane.wipeLabel"))}</span>
          </div>
        </div>
        <div class="hexane-tools">
          <button class="tool-button hx-bottle-btn" type="button" data-hx-wet>
            <span class="hx-bottle-icon" aria-hidden="true"></span>${esc(t("modals.hexane.wetBtn"))}
          </button>
          <div class="hx-wet-meter" aria-hidden="true"><span data-hx-wet-fill></span></div>
        </div>
        <div class="mini-status">
          <span>${esc(t("modals.hexane.residueLeft"))} <strong class="tabular" data-hx-residue>100%</strong></span>
          <span>${esc(t("modals.hexane.wetness"))} <strong class="tabular" data-hx-wetness>0%</strong></span>
          <span>${esc(t("modals.hexane.cleanliness"))} <strong class="tabular" data-hx-clean>0%</strong></span>
          <span class="hx-clean-badge" data-hx-allclean hidden>${esc(t("modals.hexane.allClean"))}</span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-hx-reset>${esc(t("modals.hexane.reset"))}</button>
          <button class="primary-button" type="button" data-hx-done>${esc(t("modals.hexane.done"))}</button>
        </div>
      </div>
    `, () => {
      clearTimeout(splashTimer);
    });

    const stage = backdrop.querySelector("[data-hx-stage]");
    const wipeEl = backdrop.querySelector("[data-hx-wipe]");
    const spotEls = Array.from(backdrop.querySelectorAll("[data-hx-spot]"));
    const dryEl = backdrop.querySelector("[data-hx-dry]");
    const wetBtn = backdrop.querySelector("[data-hx-wet]");
    const wetFill = backdrop.querySelector("[data-hx-wet-fill]");
    const residueEl = backdrop.querySelector("[data-hx-residue]");
    const wetnessEl = backdrop.querySelector("[data-hx-wetness]");
    const cleanEl = backdrop.querySelector("[data-hx-clean]");
    const allCleanEl = backdrop.querySelector("[data-hx-allclean]");

    function avgResidue() {
      return scoring.average(spots.map((s) => s.residue));
    }

    function cleanliness() {
      const smear = scoring.average(spots.map((s) => s.smear));
      return scoring.clamp(100 - avgResidue() - smear * 0.25, 0, 100);
    }

    function render() {
      wipeEl.style.left = `${wx}%`;
      wipeEl.style.top = `${wy}%`;
      wipeEl.style.setProperty("--wet", (wetness / 100).toFixed(3));
      wipeEl.classList.toggle("is-wet", wetness >= 20);
      wipeEl.classList.toggle("is-dragging", dragging);
      spots.forEach((spot, i) => {
        const el = spotEls[i];
        el.style.setProperty("--residue", (spot.residue / 100).toFixed(3));
        el.style.setProperty("--smear", (spot.smear / 100).toFixed(3));
        el.classList.toggle("is-clean", spot.residue <= 2 && spot.smear <= 5);
      });
      const avg = avgResidue();
      residueEl.textContent = `${Math.round(avg)}%`;
      wetnessEl.textContent = `${Math.round(wetness)}%`;
      cleanEl.textContent = `${Math.round(cleanliness())}%`;
      wetFill.style.width = `${wetness}%`;
      allCleanEl.hidden = avg > 5;
      dryEl.hidden = !(dryWipeNow && wetness < 20);
    }

    function aspect() {
      const rect = stage.getBoundingClientRect();
      return rect.width > 0 ? rect.height / rect.width : 0.3;
    }

    /* Distance from a spot to the wipe's travel segment, in width-% units. */
    function segDistance(spot, ax, ay, bx, by, k) {
      const px = spot.x - ax;
      const py = (spot.y - ay) * k;
      const vx = bx - ax;
      const vy = (by - ay) * k;
      const len2 = vx * vx + vy * vy;
      const tt = len2 > 0 ? scoring.clamp((px * vx + py * vy) / len2, 0, 1) : 0;
      return Math.hypot(px - vx * tt, py - vy * tt);
    }

    function wipeAlong(ax, ay, bx, by) {
      const k = aspect();
      const d = Math.hypot(bx - ax, (by - ay) * k * 2.2);
      if (d < 0.3) {
        return;
      }
      const wet = wetness >= 20;
      let touched = false;
      spots.forEach((spot) => {
        if (segDistance(spot, ax, ay, bx, by, k) > WIPE_RADIUS) {
          return;
        }
        touched = true;
        if (wet) {
          spot.residue = scoring.clamp(spot.residue - d * 2.4 * (0.55 + wetness / 220), 0, 100);
          spot.smear = scoring.clamp(spot.smear - d * 1.6, 0, 100);
        } else {
          /* Dry Kimtech barely lifts Li — it just smears it along the blade. */
          spot.residue = scoring.clamp(spot.residue - d * 0.12, 0, 100);
          spot.smear = scoring.clamp(spot.smear + d * 0.9, 0, 100);
        }
      });
      if (touched && !wet) {
        attemptedDryWipe = true;
        dryWipeNow = true;
      }
      wetness = scoring.clamp(wetness - 0.18, 0, 100);
    }

    function moveWipeTo(nx, ny) {
      const tx = scoring.clamp(nx, 6, 94);
      const ty = scoring.clamp(ny, 12, 88);
      wipeAlong(wx, wy, tx, ty);
      wx = tx;
      wy = ty;
    }

    function toStageCoords(clientX, clientY) {
      const rect = stage.getBoundingClientRect();
      return {
        nx: ((clientX - rect.left) / Math.max(1, rect.width)) * 100,
        ny: ((clientY - rect.top) / Math.max(1, rect.height)) * 100
      };
    }

    function wetWipe() {
      wetness = 100;
      dryWipeNow = false;
      wipeEl.classList.remove("is-splash");
      void wipeEl.offsetWidth; // restart splash animation
      wipeEl.classList.add("is-splash");
      clearTimeout(splashTimer);
      splashTimer = setTimeout(() => wipeEl.classList.remove("is-splash"), 600);
      render();
    }

    stage.addEventListener("pointerdown", (e) => {
      stage.focus();
      dragging = true;
      const { nx, ny } = toStageCoords(e.clientX, e.clientY);
      /* Pick the pad up and place it at the pointer without counting the jump as a wipe. */
      wx = scoring.clamp(nx, 6, 94);
      wy = scoring.clamp(ny, 12, 88);
      try {
        stage.setPointerCapture(e.pointerId);
      } catch (err) {
        /* pointer capture unsupported */
      }
      render();
    });
    stage.addEventListener("pointermove", (e) => {
      if (!dragging) {
        return;
      }
      const { nx, ny } = toStageCoords(e.clientX, e.clientY);
      moveWipeTo(nx, ny);
      render();
    });
    const endDrag = () => {
      dragging = false;
      render();
    };
    stage.addEventListener("pointerup", endDrag);
    stage.addEventListener("pointercancel", endDrag);

    stage.addEventListener("keydown", (e) => {
      if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        const dx = e.key === "ArrowLeft" ? -3 : e.key === "ArrowRight" ? 3 : 0;
        const dy = e.key === "ArrowUp" ? -6 : e.key === "ArrowDown" ? 6 : 0;
        moveWipeTo(wx + dx, wy + dy);
        render();
      } else if (e.key === " " || e.key === "Spacebar") {
        /* Scrub in place: a short back-and-forth rub at the pad's current spot. */
        e.preventDefault();
        wipeAlong(wx - 1.5, wy, wx + 1.5, wy);
        wipeAlong(wx + 1.5, wy, wx - 1.5, wy);
        render();
      }
    });

    wetBtn.addEventListener("click", wetWipe);

    backdrop.querySelector("[data-hx-reset]").addEventListener("click", () => {
      spots = freshSpots();
      wetness = 0;
      dryWipeNow = false;
      wx = WIPE_START.x;
      wy = WIPE_START.y;
      dragging = false;
      render();
    });

    backdrop.querySelector("[data-hx-done]").addEventListener("click", () => {
      const avg = avgResidue();
      const clean = cleanliness();
      const quality = scoring.clamp(Math.round(clean - (attemptedDryWipe ? 12 : 0)), 0, 100);
      if (quality < 78 || attemptedDryWipe) {
        recordMistake("hexane", {
          step: step.title,
          residue: Math.round(avg),
          wetness: Math.round(wetness)
        });
      }
      completeStep(step, quality, {
        dryWipe: attemptedDryWipe,
        cleanliness: Math.round(clean),
        noLayer: true
      });
    });

    render();
  }

  /* ---------------------------------------------------------------- Minigame 5: Pipette Dosing (100 µL ±8) */
  function openDoseModal(step) {
    const target = step.targetUL || 100;
    const maxValue = 150;
    const bandMin = target - 8;
    const bandMax = target + 8;
    const targetBandLeft = (bandMin / maxValue) * 100;
    const targetBandWidth = ((bandMax - bandMin) / maxValue) * 100;

    let rafId = 0;
    let current = 0;
    let holding = false;
    let lastTime = performance.now();

    const backdrop = openModal(`
      <div class="modal-card wide-modal">
        <p class="eyebrow">${esc(t("modals.dose.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.dose.body", { target }))}</p>
        <p class="modal-keyhint">${esc(t("modals.dose.keys"))}</p>
        <div class="pipette-game">
          <div class="pipette-visual">
            <div class="pipette-body">
              <span class="pipette-plunger"></span>
              <span class="pipette-liquid" data-pipette-liquid></span>
              <span class="pipette-tip"></span>
            </div>
            <div class="pipette-drop" data-pipette-drop></div>
          </div>
          <div class="pipette-meter-block">
            <div class="pipette-meter" role="meter" aria-label="${esc(t("modals.dose.gauge"))}" aria-valuemin="0" aria-valuemax="${maxValue}" aria-valuenow="0">
              <span class="target-band" style="left:${targetBandLeft.toFixed(2)}%; width:${targetBandWidth.toFixed(2)}%"></span>
              <span class="pipette-fill" data-pipette-fill></span>
              <span class="pipette-marker" data-pipette-marker></span>
            </div>
            <div class="pipette-ticks tabular">
              <span style="left:0%">0</span>
              <span style="left:33.33%">50</span>
              <span class="is-target-tick" style="left:${((target / maxValue) * 100).toFixed(2)}%">${target}µL</span>
              <span style="left:100%">150</span>
            </div>
          </div>
          <div class="mini-status">
            <span>${esc(t("modals.dose.target"))} <strong class="tabular">${target}µL</strong></span>
            <span>${esc(t("modals.dose.current"))} <strong class="tabular" data-dose-current>0µL</strong></span>
            <span>${esc(t("modals.dose.error"))} <strong class="tabular" data-dose-error>${target}µL</strong></span>
          </div>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-dose-reset>${esc(t("modals.dose.reset"))}</button>
          <button class="primary-button dose-hold-button" type="button" data-dose-hold>${esc(t("modals.dose.hold"))}</button>
          <button class="primary-button" type="button" data-dose-done disabled>${esc(t("modals.dose.done"))}</button>
        </div>
      </div>
    `, () => {
      cancelAnimationFrame(rafId);
    });

    const liquid = backdrop.querySelector("[data-pipette-liquid]");
    const drop = backdrop.querySelector("[data-pipette-drop]");
    const meterEl = backdrop.querySelector(".pipette-meter");
    const fillEl = backdrop.querySelector("[data-pipette-fill]");
    const marker = backdrop.querySelector("[data-pipette-marker]");
    const currentLabel = backdrop.querySelector("[data-dose-current]");
    const errorLabel = backdrop.querySelector("[data-dose-error]");
    const holdBtn = backdrop.querySelector("[data-dose-hold]");
    const doneBtn = backdrop.querySelector("[data-dose-done]");

    function render(now) {
      const dt = Math.min(48, Math.max(0, now - lastTime));
      lastTime = now;
      if (holding) {
        current = scoring.clamp(current + dt * 0.055, 0, maxValue);
        if (current >= maxValue) {
          holding = false;
          holdBtn.classList.remove("is-holding");
        }
      }
      const percent = scoring.clamp((current / maxValue) * 100, 0, 100);
      liquid.style.height = `${16 + percent * 0.5}%`;
      fillEl.style.width = `${percent}%`;
      marker.style.left = `${percent}%`;
      meterEl.setAttribute("aria-valuenow", String(Math.round(current)));
      currentLabel.textContent = `${Math.round(current)}µL`;
      errorLabel.textContent = `${Math.round(Math.abs(current - target))}µL`;
      doneBtn.disabled = current <= 0;
      rafId = requestAnimationFrame(render);
    }

    const startHolding = () => {
      holding = true;
      lastTime = performance.now();
      drop.classList.remove("is-dropped");
      holdBtn.classList.add("is-holding");
    };
    const stopHolding = () => {
      holding = false;
      holdBtn.classList.remove("is-holding");
    };

    holdBtn.addEventListener("pointerdown", startHolding);
    holdBtn.addEventListener("pointerup", stopHolding);
    holdBtn.addEventListener("pointerleave", stopHolding);
    holdBtn.addEventListener("pointercancel", stopHolding);
    holdBtn.addEventListener("keydown", (e) => {
      if (e.key === " " && !holding) {
        e.preventDefault();
        startHolding();
      }
    });
    holdBtn.addEventListener("keyup", (e) => {
      if (e.key === " ") {
        stopHolding();
      }
    });

    backdrop.querySelector("[data-dose-reset]").addEventListener("click", () => {
      current = 0;
      stopHolding();
      lastTime = performance.now();
      drop.classList.remove("is-dropped");
    });

    doneBtn.addEventListener("click", () => {
      const actual = Math.round(current);
      const quality = scoring.doseQuality(actual, target);
      if (quality < 75) {
        recordMistake("dose", { step: step.title, target, actual });
      }
      completeStep(step, quality, { dose: actual, unit: "uL" });
    });

    rafId = requestAnimationFrame(render);
  }

  /* ---------------------------------------------------------------- Minigame 5b: Final 1–2 Drop Electrolyte */
  function openDropDoseModal(step) {
    let drops = 0;
    let hadOverflow = false;
    let rafId = 0;
    const timers = [];

    const backdrop = openModal(`
      <div class="modal-card wide-modal drop-dose-modal">
        <p class="eyebrow">${esc(t("modals.dropDose.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.dropDose.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.dropDose.keys"))}</p>
        ${renderMascotMini("normal", t("modals.dropDose.statusIdle"))}
        <div class="dropper-stage" data-drop-stage>
          <div class="dropper" data-dropper>
            <svg viewBox="0 0 40 130" aria-hidden="true">
              <rect x="10" y="2" width="20" height="30" rx="9" fill="#F43F5E" stroke="#0F172A" stroke-width="2.5"/>
              <path d="M12 32 H28 V92 L22 124 H18 L12 92 Z" fill="rgba(186,230,253,.55)" stroke="#0F172A" stroke-width="2.5" stroke-linejoin="round"/>
              <path d="M14 70 H26 V92 L21.5 118 H18.5 L14 92 Z" fill="#38BDF8" opacity=".75"/>
            </svg>
            <span class="dropper-tip-label">${esc(t("modals.dropDose.pipetteTipLabel"))}</span>
          </div>
          <span class="drop-bead" data-drop-bead hidden></span>
          <svg class="drop-cell" viewBox="0 0 220 120" aria-hidden="true">
            <ellipse cx="110" cy="72" rx="100" ry="40" fill="#CBD5E1" stroke="#0F172A" stroke-width="3"/>
            <ellipse cx="110" cy="66" rx="84" ry="32" fill="#1F2937" stroke="#0F172A" stroke-width="2.5"/>
            <ellipse cx="110" cy="66" rx="70" ry="26" fill="#94A3B8" stroke="#0F172A" stroke-width="2"/>
            <path d="M58 66 q13-14 26 0 t26 0 t26 0 t26 0" fill="none" stroke="#E2E8F0" stroke-width="4" stroke-linecap="round"/>
            <path d="M58 66 q13-14 26 0 t26 0 t26 0 t26 0" fill="none" stroke="#0F172A" stroke-width="1.2"/>
            <ellipse class="drop-pool" data-drop-pool cx="110" cy="66" rx="0" ry="0" fill="#38BDF8" opacity=".7"/>
          </svg>
          <span class="drop-ripple" data-drop-ripple aria-hidden="true"></span>
          <span class="drop-overflow-ring" data-drop-overflow hidden aria-hidden="true"></span>
        </div>
        <div class="mini-status">
          <span>${esc(t("modals.dropDose.target"))}</span>
          <span><strong class="tabular" data-drop-count>${esc(t("modals.dropDose.dropsCount", { n: 0 }))}</strong></span>
          <span data-drop-status>${esc(t("modals.dropDose.statusIdle"))}</span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-drop-btn>${esc(t("modals.dropDose.dropBtn"))}</button>
          <button class="secondary-button" type="button" data-drop-reset>${esc(t("modals.dropDose.resetBtn"))}</button>
          <button class="primary-button" type="button" data-drop-done disabled>${esc(t("modals.dropDose.doneBtn"))}</button>
        </div>
      </div>
    `, () => {
      cancelAnimationFrame(rafId);
      timers.forEach(clearTimeout);
    });

    const stage = backdrop.querySelector("[data-drop-stage]");
    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const dropper = backdrop.querySelector("[data-dropper]");
    const bead = backdrop.querySelector("[data-drop-bead]");
    const pool = backdrop.querySelector("[data-drop-pool]");
    const ripple = backdrop.querySelector("[data-drop-ripple]");
    const overflowRing = backdrop.querySelector("[data-drop-overflow]");
    const countEl = backdrop.querySelector("[data-drop-count]");
    const statusEl = backdrop.querySelector("[data-drop-status]");
    const doneBtn = backdrop.querySelector("[data-drop-done]");

    function statusKey() {
      return drops >= 3 ? "statusOverflow" : drops >= 1 ? "statusGood" : "statusIdle";
    }

    function render() {
      setText(countEl, t("modals.dropDose.dropsCount", { n: drops }));
      setText(statusEl, t(`modals.dropDose.${statusKey()}`));
      stage.classList.toggle("is-overflow", drops >= 3);
      overflowRing.hidden = drops < 3;
      const rx = drops === 0 ? 0 : Math.min(92, 14 + drops * 22);
      pool.setAttribute("rx", String(rx));
      pool.setAttribute("ry", String(Math.round(rx * 0.38)));
      doneBtn.disabled = drops < 1;
    }

    backdrop.querySelector("[data-drop-btn]").addEventListener("click", () => {
      drops += 1;
      if (drops >= 3) {
        hadOverflow = true;
      }
      bead.hidden = false;
      if (canAnimate(bead)) {
        bead.animate([
          { transform: "translate(-50%, 0) scale(0.6)", opacity: 1 },
          { transform: "translate(-50%, 90px) scale(1)", opacity: 1, offset: 0.85 },
          { transform: "translate(-50%, 96px) scale(1.4, 0.5)", opacity: 0 }
        ], { duration: 420, easing: "ease-in" });
      }
      timers.push(setTimeout(() => {
        bead.hidden = true;
        restartClass(ripple, "is-ripple", 600);
        render();
        if (drops >= 3) {
          shakeEl(overflowRing, "translate(-50%, -50%)");
          updateMascotMini(miniEl, "panic", t("mascot.dropOverflow"));
        } else {
          updateMascotMini(miniEl, "happy", t("modals.dropDose.statusGood"));
        }
      }, 400));
    });

    backdrop.querySelector("[data-drop-reset]").addEventListener("click", () => {
      drops = 0;
      updateMascotMini(miniEl, "normal", t("modals.dropDose.statusIdle"));
      render();
    });

    doneBtn.addEventListener("click", () => {
      const overflow = drops >= 3;
      const quality = scoring.clamp(scoring.dropDoseQuality(drops) - (hadOverflow && drops <= 2 ? 4 : 0), 0, 100);
      if (overflow) {
        recordMistake("dropOverflow", { drops });
        setMessage("messages.dropOverflow", { n: drops });
        setMascot("panic", "mascot.dropOverflow");
      } else {
        setMessage("messages.dropGood", { n: drops });
        setMascot("happy", "mascot.dropPerfect");
      }
      completeStep(step, quality, { drops, unit: "drops", overflow }, { keepMessage: true, keepMascot: true });
    });

    /* gentle hand tremor on the glass dropper */
    function tick(now) {
      dropper.style.translate = `${(Math.sin(now / 260) * 2.2).toFixed(2)}px ${(Math.cos(now / 410) * 1.4).toFixed(2)}px`;
      rafId = requestAnimationFrame(tick);
    }

    render();
    rafId = requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------------- Minigame 6: Manual Press Drag (3 strokes) */
  function openPressModal(step) {
    let seated = false;
    let topCapPopped = false;
    let pops = 0;
    let cellX = 18;
    let cellY = 30;
    let draggingCell = false;
    let lastCellPt = null;

    let handleY = 0; // 0..100
    let cycles = 0;
    let reachedBottom = false;
    let maxDepth = 0;
    let impact = 0;
    let deform = 0;
    let draggingPress = false;
    let lastPy = null;

    const backdrop = openModal(`
      <div class="modal-card wide-modal">
        <p class="eyebrow">${esc(t("modals.press.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.press.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.press.keys"))}</p>
        ${renderMascotMini("normal", t("modals.press.seatHint"))}

        <section class="press-phase" data-pr-phase="seat">
          <div class="press-phase-head">
            <strong>${esc(t("modals.press.phase1Title"))}</strong>
          </div>
          <div class="press-seat-stage" data-pr-seat-stage tabindex="0" aria-label="${esc(t("modals.press.phase1Title"))}">
            <div class="pr-die-slot" data-pr-die>
              <span class="pr-die-rim"></span>
              <span class="pr-die-center"></span>
            </div>
            <button class="pr-cell-stack" type="button" data-pr-cell style="left:18%; top:30%">
              <span class="pr-tweezer-arm" aria-hidden="true"></span>
              <span class="pr-cell-body">CR2032</span>
              <span class="pr-topcap-fly" data-pr-topcap>TOP</span>
            </button>
          </div>
          <div class="modal-actions">
            <button class="tool-button danger-trap" type="button" data-pr-recover hidden>${esc(t("modals.press.recoverCapBtn"))}</button>
          </div>
        </section>

        <section class="press-phase" data-pr-phase="crimp" hidden>
          <div class="press-phase-head">
            <strong>${esc(t("modals.press.phase2Title"))}</strong>
            <span class="pr-seated-pill" data-pr-seated-banner>${esc(t("modals.press.seatedStamp"))}</span>
          </div>
          <div class="press-stage" data-press-stage tabindex="0" aria-label="${esc(t("modals.press.stage"))}">
            <div class="press-stroke-pips" aria-hidden="true">
              ${[1, 2, 3].map((n) => `<span class="press-pip tabular" data-pr-pip="${n}">${n}</span>`).join("")}
            </div>
            <div class="press-lever" data-press-lever>
              <span class="press-grip"></span>
            </div>
            <div class="press-coin-cell" data-pr-coin></div>
          </div>
        </section>

        <div class="mini-status">
          <span>${esc(t("modals.press.popsLabel"))} <strong class="tabular" data-pr-pops>0</strong></span>
          <span>${esc(t("modals.press.cycles"))} <strong class="tabular" data-pr-cyc>0 / 3</strong></span>
          <span>${esc(t("modals.press.depth"))} <strong class="tabular" data-pr-dep>0</strong></span>
          <span>${esc(t("modals.press.impact"))} <strong class="tabular" data-pr-imp>0</strong></span>
          <span>${esc(t("modals.press.deform"))} <strong class="tabular" data-pr-def>0</strong></span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-pr-reset>${esc(t("modals.press.reset"))}</button>
          <button class="primary-button" type="button" data-pr-done disabled>${esc(t("modals.press.done"))}</button>
        </div>
      </div>
    `);

    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const phase1El = backdrop.querySelector('[data-pr-phase="seat"]');
    const phase2El = backdrop.querySelector('[data-pr-phase="crimp"]');
    const seatStage = backdrop.querySelector("[data-pr-seat-stage]");
    const cellEl = backdrop.querySelector("[data-pr-cell]");
    const topCapEl = backdrop.querySelector("[data-pr-topcap]");
    const recoverBtn = backdrop.querySelector("[data-pr-recover]");
    const stage = backdrop.querySelector("[data-press-stage]");
    const lever = backdrop.querySelector("[data-press-lever]");
    const coinEl = backdrop.querySelector("[data-pr-coin]");
    const popsEl = backdrop.querySelector("[data-pr-pops]");
    const cycEl = backdrop.querySelector("[data-pr-cyc]");
    const depEl = backdrop.querySelector("[data-pr-dep]");
    const impEl = backdrop.querySelector("[data-pr-imp]");
    const defEl = backdrop.querySelector("[data-pr-def]");
    const doneBtn = backdrop.querySelector("[data-pr-done]");

    function dieDistancePx() {
      const rect = seatStage.getBoundingClientRect();
      const w = rect.width || 440;
      const h = rect.height || 200;
      return Math.hypot(((cellX - 52) / 100) * w, ((cellY - 58) / 100) * h);
    }

    function render() {
      phase1El.hidden = seated;
      phase2El.hidden = !seated;
      cellEl.style.left = `${cellX}%`;
      cellEl.style.top = `${cellY}%`;
      cellEl.classList.toggle("is-popped", topCapPopped);
      topCapEl.classList.toggle("is-popped", topCapPopped);
      recoverBtn.hidden = !topCapPopped;

      lever.style.top = `${14 + handleY * 0.56}%`;
      if (coinEl) {
        const squash = 1 - Math.min(cycles, 3) * 0.08;
        coinEl.style.transform = `scaleY(${squash.toFixed(2)})`;
      }
      backdrop.querySelectorAll("[data-pr-pip]").forEach((pip) => {
        pip.classList.toggle("is-done", Number(pip.dataset.prPip) <= cycles);
      });
      setText(popsEl, `${pops}`);
      setText(cycEl, `${cycles} / 3`);
      setText(depEl, `${Math.round(maxDepth)}`);
      setText(impEl, `${Math.round(impact)}`);
      setText(defEl, `${Math.round(deform)}`);
      doneBtn.disabled = !seated || cycles < 3;
    }

    function popTopCap() {
      if (topCapPopped || seated) return;
      topCapPopped = true;
      draggingCell = false;
      pops += 1;
      cellX = scoring.clamp(cellX - 10, 14, 82);
      cellY = scoring.clamp(cellY - 8, 20, 76);
      shakeEl(seatStage);
      updateMascotMini(miniEl, "panic", t("modals.press.topCapPopWarn"));
      render();
    }

    function seatCellNow() {
      if (topCapPopped || seated) return;
      seated = true;
      draggingCell = false;
      cellX = 52;
      cellY = 58;
      updateMascotMini(miniEl, "happy", t("modals.press.seatedStamp"));
      render();
      stage.focus();
    }

    recoverBtn.addEventListener("click", () => {
      topCapPopped = false;
      bounceEl(cellEl);
      updateMascotMini(miniEl, "normal", t("modals.press.seatHint"));
      render();
    });

    cellEl.addEventListener("pointerdown", (e) => {
      if (seated || topCapPopped) return;
      e.preventDefault();
      seatStage.focus();
      draggingCell = true;
      lastCellPt = { x: e.clientX, y: e.clientY, t: performance.now() };
      try {
        seatStage.setPointerCapture(e.pointerId);
      } catch (err) {
        /* fallback when synthetic events lack pointer capture */
      }
    });

    seatStage.addEventListener("pointermove", (e) => {
      if (!draggingCell || seated || topCapPopped) return;
      const rect = seatStage.getBoundingClientRect();
      const now = performance.now();
      const dt = lastCellPt ? Math.max(8, now - lastCellPt.t) : 16;
      const distMove = lastCellPt ? Math.hypot(e.clientX - lastCellPt.x, e.clientY - lastCellPt.y) : 0;
      const speed = distMove / dt;
      lastCellPt = { x: e.clientX, y: e.clientY, t: now };
      cellX = scoring.clamp(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100, 10, 90);
      cellY = scoring.clamp(((e.clientY - rect.top) / Math.max(1, rect.height)) * 100, 14, 86);
      if (dieDistancePx() < 56 && speed > 0.72) {
        popTopCap();
        return;
      }
      render();
    });

    const endCellDrag = () => {
      if (!draggingCell) return;
      draggingCell = false;
      lastCellPt = null;
      if (seated || topCapPopped) return;
      const dist = dieDistancePx();
      if (dist <= 28) {
        seatCellNow();
      } else if (dist <= 64) {
        popTopCap();
      }
    };
    seatStage.addEventListener("pointerup", endCellDrag);
    seatStage.addEventListener("pointercancel", endCellDrag);

    seatStage.addEventListener("keydown", (e) => {
      if (seated) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); cellX = scoring.clamp(cellX - 6, 10, 90); render(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); cellX = scoring.clamp(cellX + 6, 10, 90); render(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); cellY = scoring.clamp(cellY - 6, 14, 86); render(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); cellY = scoring.clamp(cellY + 6, 14, 86); render(); }
      else if (e.key === "Enter") {
        e.preventDefault();
        if (topCapPopped) {
          topCapPopped = false;
          render();
        } else {
          seatCellNow();
        }
      }
    });

    function moveHandle(nextY, speed) {
      handleY = scoring.clamp(nextY, 0, 100);
      maxDepth = Math.max(maxDepth, handleY);
      if (speed > 34) {
        impact = scoring.clamp(impact + Math.round((speed - 28) * 0.4), 0, 100);
      }
      if (handleY > 95) {
        deform = scoring.clamp(deform + 3, 0, 100);
      }
      if (handleY >= 74) {
        reachedBottom = true;
      }
      if (reachedBottom && handleY <= 22) {
        reachedBottom = false;
        if (cycles < 3) {
          cycles += 1;
          bounceEl(coinEl);
        }
      }
      render();
    }

    stage.addEventListener("pointerdown", (e) => {
      if (!seated) return;
      e.preventDefault();
      stage.focus();
      draggingPress = true;
      lastPy = e.clientY;
      try {
        stage.setPointerCapture(e.pointerId);
      } catch (err) {
        /* ignore synthetic pointer events without capture id */
      }
    });
    stage.addEventListener("pointermove", (e) => {
      if (!draggingPress || !seated) return;
      const rect = stage.getBoundingClientRect();
      const nextPercent = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 114 - 7;
      const speed = lastPy == null ? 0 : Math.abs(e.clientY - lastPy);
      lastPy = e.clientY;
      moveHandle(nextPercent, speed);
    });
    const endPress = () => {
      draggingPress = false;
      lastPy = null;
    };
    stage.addEventListener("pointerup", endPress);
    stage.addEventListener("pointercancel", endPress);

    stage.addEventListener("keydown", (e) => {
      if (!seated) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveHandle(handleY + 25, 10);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        moveHandle(handleY - 25, 10);
      }
    });

    backdrop.querySelector("[data-pr-reset]").addEventListener("click", () => {
      seated = false;
      topCapPopped = false;
      cellX = 18;
      cellY = 30;
      handleY = 0;
      cycles = 0;
      reachedBottom = false;
      maxDepth = 0;
      impact = 0;
      deform = 0;
      updateMascotMini(miniEl, "normal", t("modals.press.seatHint"));
      render();
    });

    doneBtn.addEventListener("click", () => {
      const quality = scoring.clamp(Math.round(98 - pops * 10 - impact * 0.35 - deform * 0.45 - (cycles < 3 ? 18 : 0)), 40, 100);
      if (pops > 0) {
        recordMistake("topCapPop", { pops });
      }
      if (quality < 76) {
        recordMistake("press", {
          cycles,
          depth: Math.round(maxDepth),
          impact: Math.round(impact),
          deform: Math.round(deform)
        });
      }
      completeStep(step, quality, { cycles, maxDepth: Math.round(maxDepth), deform: Math.round(deform), pops, noLayer: true });
    });

    render();
  }

  /* ---------------------------------------------------------------- Step: Clean Crimper Press Die with Hexane */
  function openPressCleanModal(step) {
    const STAINS = [
      { id: 1, x: 40, y: 40 },
      { id: 2, x: 58, y: 38 },
      { id: 3, x: 42, y: 60 },
      { id: 4, x: 60, y: 58 }
    ];
    let wiper = null;

    const backdrop = openModal(`
      <div class="modal-card wide-modal glove-wipe-modal">
        <p class="eyebrow">${esc(t("modals.pressClean.eyebrow"))}</p>
        <h2>${esc(t("modals.pressClean.title"))}</h2>
        <p class="modal-desc">${esc(t("modals.pressClean.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.pressClean.keys"))}</p>
        ${renderMascotMini("normal", t("mascot.pressClean"))}
        <div class="press-clean-stage glove-wipe-stage" data-pc-stage>
          <svg class="wipe-scene" viewBox="0 0 400 220" aria-hidden="true" preserveAspectRatio="none">
            <rect x="0" y="0" width="400" height="220" fill="#E2E8F0"/>
            <rect x="44" y="146" width="312" height="44" rx="10" fill="#64748B" stroke="#2B1D0E" stroke-width="3"/>
            <circle cx="200" cy="110" r="68" fill="#94A3B8" stroke="#2B1D0E" stroke-width="3"/>
            <circle cx="200" cy="110" r="46" fill="#CBD5E1" stroke="#2B1D0E" stroke-width="2.5"/>
            <rect x="288" y="34" width="20" height="90" rx="8" fill="#475569" stroke="#2B1D0E" stroke-width="3"/>
            <circle cx="298" cy="30" r="14" fill="#DC2626" stroke="#2B1D0E" stroke-width="3"/>
          </svg>
          ${STAINS.map((s) => `
            <button class="wipe-stain" type="button" data-pc-stain="${s.id}" style="left:${s.x}%; top:${s.y}%" aria-label="electrolyte stain ${s.id}"></button>
          `).join("")}
        </div>
        <div class="mini-status">
          <span><strong class="tabular" data-pc-count></strong></span>
          <span>${esc(t("modals.pressClean.wetness"))} <strong class="tabular" data-pc-wet-val>0%</strong>
            <span class="wipe-wet-meter"><span class="wipe-wet-fill" data-pc-wet-fill style="width:0%"></span></span>
          </span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-pc-wet>${esc(t("modals.pressClean.wetBtn"))}</button>
          <button class="primary-button" type="button" data-pc-done disabled>${esc(t("modals.pressClean.doneBtn"))}</button>
        </div>
      </div>
    `, () => { if (wiper) wiper.destroy(); });

    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    wiper = bindSpotWiper({
      backdrop,
      stage: backdrop.querySelector("[data-pc-stage]"),
      miniEl,
      stainSelector: "pc-stain",
      wetBtn: backdrop.querySelector("[data-pc-wet]"),
      wetValEl: backdrop.querySelector("[data-pc-wet-val]"),
      wetFillEl: backdrop.querySelector("[data-pc-wet-fill]"),
      countEl: backdrop.querySelector("[data-pc-count]"),
      doneBtn: backdrop.querySelector("[data-pc-done]"),
      spots: STAINS,
      dryWarnKey: "modals.pressClean.dryWarn",
      allCleanKey: "modals.pressClean.allClean",
      countKey: "modals.pressClean.cleanCount",
      wetnessLabelKey: "modals.pressClean.wetness"
    });

    backdrop.querySelector("[data-pc-done]").addEventListener("click", () => {
      const snap = wiper.snapshot();
      const quality = snap.dryWipe ? 72 : 98;
      if (snap.dryWipe || snap.left > 0) {
        recordMistake("pressClean");
      }
      setMessage("messages.pressCleanDone");
      setMascot("happy", "mascot.pressClean");
      completeStep(step, quality, { noLayer: true, left: snap.left, wetness: Math.round(snap.wetness), dryWipe: snap.dryWipe }, { keepMessage: true, keepMascot: true });
    });
  }

  /* ---------------------------------------------------------------- Cleanup: Antechamber Waste Exit (door interlock) */
  function openExitPurgeModal(step) {
    const WASTE = ["liScrap", "usedKimtech", "deadTip", "electrodeScrap"];
    const loc = {};
    WASTE.forEach((k) => { loc[k] = "glovebox"; });
    let innerOpen = false;
    let outerOpen = false;
    let hadInterlock = false;
    let interlockRecorded = false;
    let pulledOut = false;
    const wasteName = (k) => t(`modals.exitPurge.scraps.${k}`);

    const backdrop = openModal(`
      <div class="modal-card wide-modal exit-purge-modal">
        <p class="eyebrow">${esc(t("modals.exitPurge.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.exitPurge.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.exitPurge.keys"))}</p>
        ${renderMascotMini("normal", t("modals.exitPurge.packHint"))}
        <div class="exit-stage" data-exit-stage>
          <div class="exit-zone is-glovebox">
            <strong>${esc(t("modals.exitPurge.gloveboxZone"))}</strong>
            <div class="exit-items" data-exit-zone="glovebox"></div>
          </div>
          <div class="exit-door is-inner" data-exit-door-inner aria-hidden="true"></div>
          <div class="exit-zone is-chamber">
            <strong>${esc(t("modals.exitPurge.chamberZone"))}</strong>
            <div class="exit-items" data-exit-zone="chamber"></div>
          </div>
          <div class="exit-door is-outer" data-exit-door-outer aria-hidden="true"></div>
          <div class="exit-zone is-hood">
            <strong>${esc(t("modals.exitPurge.hoodZone"))}</strong>
            <div class="exit-items" data-exit-zone="hood"></div>
          </div>
        </div>
        <div class="mini-status">
          <span><strong class="tabular" data-exit-count></strong></span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-exit-inner-toggle></button>
          <button class="tool-button" type="button" data-exit-outer-toggle></button>
          <button class="secondary-button" type="button" data-exit-pull disabled>${esc(t("modals.exitPurge.pullOutBtn"))}</button>
          <button class="primary-button" type="button" data-exit-done disabled>${esc(t("modals.exitPurge.doneBtn"))}</button>
        </div>
      </div>
    `);

    const stage = backdrop.querySelector("[data-exit-stage]");
    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const countEl = backdrop.querySelector("[data-exit-count]");
    const innerDoor = backdrop.querySelector("[data-exit-door-inner]");
    const outerDoor = backdrop.querySelector("[data-exit-door-outer]");
    const innerBtn = backdrop.querySelector("[data-exit-inner-toggle]");
    const outerBtn = backdrop.querySelector("[data-exit-outer-toggle]");
    const pullBtn = backdrop.querySelector("[data-exit-pull]");
    const doneBtn = backdrop.querySelector("[data-exit-done]");

    const inZone = (zone) => WASTE.filter((k) => loc[k] === zone);

    function render() {
      ["glovebox", "chamber", "hood"].forEach((zone) => {
        backdrop.querySelector(`[data-exit-zone="${zone}"]`).innerHTML = inZone(zone).map((k) => `
          <button class="exit-chip" type="button" data-exit-waste="${k}"${zone === "glovebox" ? "" : " disabled"}>${esc(wasteName(k))}</button>
        `).join("");
      });
      innerDoor.classList.toggle("is-open", innerOpen);
      outerDoor.classList.toggle("is-open", outerOpen);
      setText(innerBtn, t(innerOpen ? "modals.exitPurge.closeInnerBtn" : "modals.exitPurge.openInnerBtn"));
      setText(outerBtn, t(outerOpen ? "modals.exitPurge.closeOuterBtn" : "modals.exitPurge.openOuterBtn"));
      innerBtn.setAttribute("aria-pressed", String(innerOpen));
      outerBtn.setAttribute("aria-pressed", String(outerOpen));
      setText(countEl, t("modals.exitPurge.itemCount", { n: inZone("hood").length, total: WASTE.length }));
      pullBtn.disabled = pulledOut || !outerOpen || innerOpen || inZone("chamber").length < WASTE.length;
      doneBtn.disabled = !pulledOut;
    }

    function interlockViolation() {
      hadInterlock = true;
      shakeEl(stage);
      updateMascotMini(miniEl, "panic", t("modals.exitPurge.interlockWarn"));
      if (!interlockRecorded) {
        interlockRecorded = true;
        recordMistake("exitDoorInterlock");
        state.scores.moisture = scoring.clamp(state.scores.moisture - 8, 0, 100);
      }
    }

    stage.addEventListener("click", (e) => {
      const chip = e.target.closest("[data-exit-waste]");
      if (!chip || chip.disabled) {
        return;
      }
      if (!innerOpen || outerOpen) {
        shakeEl(chip);
        updateMascotMini(miniEl, "normal", t("modals.exitPurge.packHint"));
        return;
      }
      loc[chip.dataset.exitWaste] = "chamber";
      render();
    });

    innerBtn.addEventListener("click", () => {
      if (!innerOpen && outerOpen) {
        interlockViolation();
        return;
      }
      innerOpen = !innerOpen;
      render();
    });

    outerBtn.addEventListener("click", () => {
      if (!outerOpen && innerOpen) {
        interlockViolation();
        return;
      }
      outerOpen = !outerOpen;
      render();
    });

    pullBtn.addEventListener("click", () => {
      inZone("chamber").forEach((k) => { loc[k] = "hood"; });
      pulledOut = true;
      updateMascotMini(miniEl, hadInterlock ? "normal" : "happy", t("messages.exitPurgeDone"));
      render();
    });

    doneBtn.addEventListener("click", () => {
      const quality = hadInterlock ? 68 : 98;
      setMessage("messages.exitPurgeDone");
      setMascot(hadInterlock ? "normal" : "happy", "mascot.goodStep");
      completeStep(step, quality, { noLayer: true, hadInterlock }, { keepMessage: true, keepMascot: true });
    });

    render();
  }

  /* ---------------------------------------------------------------- Cleanup A: Foil Waste Bundle into Antechamber */
  function openFoilBundleOutModal(step) {
    const SCRAPS = ["liScrap", "usedKimtech", "deadTip", "electrodeScrap"];
    let gathered = [];
    let crumpled = false;
    let vialPacked = false;
    let innerOpen = false;
    let loadedBundle = false;
    let loadedVial = false;

    const backdrop = openModal(`
      <div class="modal-card wide-modal">
        <p class="eyebrow">${esc(t("modals.foilBundleOut.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.foilBundleOut.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.foilBundleOut.keys"))}</p>
        ${renderMascotMini("normal", t("mascot.foilBundle"))}
        <div class="foil-bundle-stage" data-fb-stage>
          <div class="fb-bench">
            <div class="fb-foil ${crumpled ? "is-crumpled" : ""}" data-fb-foil>
              <div class="fb-scrap-pool" data-fb-pool>
                ${SCRAPS.map((k) => `<button class="fb-scrap-chip" type="button" data-fb-scrap="${k}">${esc(t(`modals.exitPurge.scraps.${k}`))}</button>`).join("")}
              </div>
              <button class="fb-bundle-ball" type="button" data-fb-load hidden disabled>${esc(t("modals.foilBundleOut.loadChamberBtn"))}</button>
            </div>
            <div class="fb-vial-box" data-fb-vial>
              <span class="fb-vial-icon">💊 CR2032</span>
              <button class="fb-vial-load-btn" type="button" data-fb-load-vial hidden disabled>${esc(t("modals.foilBundleOut.loadVialBtn"))}</button>
            </div>
          </div>
          <div class="exit-door is-inner" data-fb-door aria-hidden="true"></div>
          <div class="fb-hatch" data-fb-chamber>
            <strong>${esc(t("modals.exitPurge.chamberZone"))}</strong>
            <div class="fb-hatch-slot" data-fb-slot></div>
          </div>
        </div>
        <div class="mini-status">
          <span data-fb-status>${esc(t("modals.foilBundleOut.gatherHint", { n: 0 }))}</span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-fb-crumple disabled>${esc(t("modals.foilBundleOut.crumpleBtn"))}</button>
          <button class="tool-button" type="button" data-fb-pack-vial>${esc(t("modals.foilBundleOut.vialPackBtn"))}</button>
          <button class="tool-button" type="button" data-fb-inner disabled>${esc(t("modals.foilBundleOut.openInnerBtn"))}</button>
          <button class="primary-button" type="button" data-fb-done disabled>${esc(t("modals.foilBundleOut.doneBtn"))}</button>
        </div>
      </div>
    `);

    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const foilEl = backdrop.querySelector("[data-fb-foil]");
    const poolEl = backdrop.querySelector("[data-fb-pool]");
    const vialBoxEl = backdrop.querySelector("[data-fb-vial]");
    const loadBtn = backdrop.querySelector("[data-fb-load]");
    const loadVialBtn = backdrop.querySelector("[data-fb-load-vial]");
    const doorEl = backdrop.querySelector("[data-fb-door]");
    const slotEl = backdrop.querySelector("[data-fb-slot]");
    const statusEl = backdrop.querySelector("[data-fb-status]");
    const crumpleBtn = backdrop.querySelector("[data-fb-crumple]");
    const packVialBtn = backdrop.querySelector("[data-fb-pack-vial]");
    const innerBtn = backdrop.querySelector("[data-fb-inner]");
    const doneBtn = backdrop.querySelector("[data-fb-done]");

    function render() {
      backdrop.querySelectorAll("[data-fb-scrap]").forEach((btn) => {
        const on = gathered.includes(btn.dataset.fbScrap);
        btn.classList.toggle("is-gathered", on);
        btn.disabled = on || crumpled;
      });
      foilEl.classList.toggle("is-crumpled", crumpled);
      poolEl.hidden = crumpled;
      vialBoxEl.classList.toggle("is-packed", vialPacked);
      vialBoxEl.hidden = loadedVial;
      packVialBtn.disabled = vialPacked;
      setText(packVialBtn, t(vialPacked ? "modals.foilBundleOut.vialPackedBadge" : "modals.foilBundleOut.vialPackBtn"));

      loadBtn.hidden = !crumpled || loadedBundle;
      loadBtn.disabled = !crumpled || !innerOpen || loadedBundle;
      loadVialBtn.hidden = !vialPacked || loadedVial;
      loadVialBtn.disabled = !vialPacked || !innerOpen || loadedVial;

      doorEl.classList.toggle("is-open", innerOpen);
      setText(innerBtn, t(innerOpen ? "modals.foilBundleOut.closeInnerBtn" : "modals.foilBundleOut.openInnerBtn"));
      innerBtn.disabled = !crumpled || !vialPacked;
      crumpleBtn.disabled = gathered.length < SCRAPS.length || crumpled;

      const slotPills = [];
      if (loadedBundle) slotPills.push(`<span class="fb-bundle-in">${esc(t("modals.foilBundleOut.bundledLabel"))} ✓</span>`);
      if (loadedVial) slotPills.push(`<span class="fb-bundle-in fb-vial-in">${esc(t("modals.foilBundleOut.vialPackedBadge"))}</span>`);
      slotEl.innerHTML = slotPills.join("");

      const allLoaded = loadedBundle && loadedVial;
      if (!crumpled) {
        setText(statusEl, t("modals.foilBundleOut.gatherHint", { n: gathered.length }));
      } else if (!vialPacked) {
        setText(statusEl, t("modals.foilBundleOut.vialNeedWarn"));
      } else if (!allLoaded) {
        setText(statusEl, t(innerOpen ? "modals.foilBundleOut.chamberNeedBoth" : "modals.foilBundleOut.bundledTip"));
      } else if (innerOpen) {
        setText(statusEl, t("modals.foilBundleOut.innerOpenWarn"));
      } else {
        setText(statusEl, t("modals.foilBundleOut.innerClosedCheck"));
      }
      doneBtn.disabled = !allLoaded || innerOpen;
    }

    backdrop.querySelectorAll("[data-fb-scrap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.fbScrap;
        if (!gathered.includes(key)) gathered.push(key);
        bounceEl(btn);
        render();
      });
    });

    crumpleBtn.addEventListener("click", () => {
      crumpled = true;
      bounceEl(foilEl);
      updateMascotMini(miniEl, "normal", t(vialPacked ? "modals.foilBundleOut.bundledTip" : "modals.foilBundleOut.vialNeedWarn"));
      render();
    });

    packVialBtn.addEventListener("click", () => {
      vialPacked = true;
      bounceEl(vialBoxEl);
      if (crumpled) {
        updateMascotMini(miniEl, "normal", t("modals.foilBundleOut.bundledTip"));
      }
      render();
    });

    innerBtn.addEventListener("click", () => {
      innerOpen = !innerOpen;
      render();
    });

    loadBtn.addEventListener("click", () => {
      if (!innerOpen) return;
      loadedBundle = true;
      if (loadedVial) {
        updateMascotMini(miniEl, "normal", t("modals.foilBundleOut.innerOpenWarn"));
      }
      render();
    });

    loadVialBtn.addEventListener("click", () => {
      if (!innerOpen) return;
      loadedVial = true;
      if (loadedBundle) {
        updateMascotMini(miniEl, "normal", t("modals.foilBundleOut.innerOpenWarn"));
      }
      render();
    });

    doneBtn.addEventListener("click", () => {
      setMessage("messages.foilBundleDone");
      setMascot("happy", "mascot.goodStep");
      completeStep(step, 98, { noLayer: true }, { keepMessage: true, keepMascot: true });
    });

    render();
  }

  /* ---------------------------------------------------------------- Cleanup B: Clean Plate + Inner Gloves with Hexane */
  function openInsideCleanModal(step) {
    const STAINS = [
      { id: 1, x: 24, y: 34 }, { id: 2, x: 32, y: 58 }, { id: 3, x: 52, y: 42 },
      { id: 4, x: 50, y: 68 }, { id: 5, x: 74, y: 36 }, { id: 6, x: 78, y: 60 }
    ];
    let plateStored = false;
    let wiper = null;

    const backdrop = openModal(`
      <div class="modal-card wide-modal glove-wipe-modal">
        <p class="eyebrow">${esc(t("modals.insideClean.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.insideClean.body"))}</p>
        ${renderMascotMini("normal", t("modals.insideClean.body"))}
        <div class="inside-clean-stage glove-wipe-stage" data-ic-stage>
          <svg class="wipe-scene" viewBox="0 0 400 240" aria-hidden="true" preserveAspectRatio="none">
            <rect x="0" y="158" width="400" height="82" rx="10" fill="#475569" stroke="#2B1D0E" stroke-width="3"/>
            <g fill="#1F2937" stroke="#2B1D0E" stroke-width="3" stroke-linejoin="round">
              <path d="M38 158 V74 q0-12 11-12 q10 0 10 12 V48 q0-11 10-11 q10 0 10 11 V42 q0-11 10-11 q10 0 10 11 V116 q0 22-16 42 Z"/>
              <path d="M362 158 V74 q0-12-11-12 q-10 0-10 12 V48 q0-11-10-11 q-10 0-10 11 V42 q0-11-10-11 q-10 0-10 11 V116 q0 22 16 42 Z"/>
            </g>
          </svg>
          <div class="ic-plate" data-ic-plate>Li Plate</div>
          ${STAINS.map((s) => `
            <button class="wipe-stain" type="button" data-ic-stain="${s.id}" style="left:${s.x}%; top:${s.y}%" aria-label="clean spot ${s.id}"></button>
          `).join("")}
        </div>
        <div class="mini-status">
          <span><strong class="tabular" data-ic-count></strong></span>
          <span>${esc(t("modals.gloveHexane.wetness"))} <strong class="tabular" data-ic-wet-val>0%</strong>
            <span class="wipe-wet-meter"><span class="wipe-wet-fill" data-ic-wet-fill style="width:0%"></span></span>
          </span>
          <span data-ic-plate-status></span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-ic-wet>${esc(t("modals.insideClean.wetBtn"))}</button>
          <button class="secondary-button" type="button" data-ic-store disabled>${esc(t("modals.insideClean.storePlateBtn"))}</button>
          <button class="primary-button" type="button" data-ic-done disabled>${esc(t("modals.insideClean.doneBtn"))}</button>
        </div>
      </div>
    `, () => { if (wiper) wiper.destroy(); });

    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const storeBtn = backdrop.querySelector("[data-ic-store]");
    const plateEl = backdrop.querySelector("[data-ic-plate]");
    const plateStatusEl = backdrop.querySelector("[data-ic-plate-status]");

    wiper = bindSpotWiper({
      backdrop,
      stage: backdrop.querySelector("[data-ic-stage]"),
      miniEl,
      stainSelector: "ic-stain",
      wetBtn: backdrop.querySelector("[data-ic-wet]"),
      wetValEl: backdrop.querySelector("[data-ic-wet-val]"),
      wetFillEl: backdrop.querySelector("[data-ic-wet-fill]"),
      countEl: backdrop.querySelector("[data-ic-count]"),
      doneBtn: backdrop.querySelector("[data-ic-done]"),
      spots: STAINS,
      dryWarnKey: "modals.insideClean.dryWarn",
      allCleanKey: "modals.gloveHexane.allClean",
      countKey: "modals.insideClean.cleanCount",
      wetnessLabelKey: "modals.gloveHexane.wetness",
      extraCanFinish: () => plateStored,
      onChange({ count, total }) {
        storeBtn.disabled = plateStored || count < total;
      }
    });

    storeBtn.addEventListener("click", () => {
      plateStored = true;
      plateEl.classList.add("is-stored");
      setText(plateStatusEl, t("modals.insideClean.plateStoredBadge"));
      updateMascotMini(miniEl, "happy", t("modals.insideClean.plateStoredBadge"));
      wiper.render();
    });

    backdrop.querySelector("[data-ic-done]").addEventListener("click", () => {
      const snap = wiper.snapshot();
      const quality = snap.dryWipe ? 74 : 98;
      if (snap.dryWipe) {
        recordMistake("insideClean", { left: snap.total - snap.count });
      }
      setMessage("messages.insideCleanDone");
      setMascot("happy", "mascot.wipeClean");
      completeStep(step, quality, { noLayer: true, dryWipe: snap.dryWipe }, { keepMessage: true, keepMascot: true });
    });
  }

  /* ---------------------------------------------------------------- Cleanup E: Exterior Glove Sweat Ethanol Wipe */
  function openGloveEthanolModal(step) {
    const SWEAT = [
      { id: 1, x: 24, y: 36 }, { id: 2, x: 34, y: 54 }, { id: 3, x: 28, y: 74 },
      { id: 4, x: 74, y: 38 }, { id: 5, x: 66, y: 56 }, { id: 6, x: 72, y: 76 }
    ];
    let wiper = null;

    const backdrop = openModal(`
      <div class="modal-card wide-modal glove-wipe-modal glove-ethanol-stage-wrap">
        <p class="eyebrow">${esc(t("modals.gloveEthanol.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.gloveEthanol.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.gloveEthanol.keys"))}</p>
        ${renderMascotMini("normal", t("mascot.ethanolClean"))}
        <div class="glove-wipe-stage glove-ethanol-stage" data-ge-stage>
          <svg class="wipe-scene" viewBox="0 0 400 240" aria-hidden="true" preserveAspectRatio="none">
            <rect x="0" y="0" width="400" height="240" rx="14" fill="#F0F9FF"/>
            <g fill="#27272A" stroke="#2B1D0E" stroke-width="3">
              <circle cx="115" cy="126" r="78" fill="#CBD5E1"/>
              <circle cx="115" cy="126" r="62" fill="#1F2937"/>
              <circle cx="285" cy="126" r="78" fill="#CBD5E1"/>
              <circle cx="285" cy="126" r="62" fill="#1F2937"/>
            </g>
            <text x="200" y="26" text-anchor="middle" font-size="12" font-weight="800" fill="#0284C7">EtOH 70% Exterior Glove Cuffs</text>
          </svg>
          ${SWEAT.map((s) => `
            <button class="wipe-stain ge-sweat-drop" type="button" data-ge-sweat="${s.id}" style="left:${s.x}%; top:${s.y}%" aria-label="${esc(t("modals.gloveEthanol.sweatLeft"))} ${s.id}"></button>
          `).join("")}
        </div>
        <div class="mini-status">
          <span><strong class="tabular" data-ge-count></strong></span>
          <span>${esc(t("modals.gloveEthanol.wetness"))} <strong class="tabular" data-ge-wet-val>0%</strong>
            <span class="wipe-wet-meter"><span class="wipe-wet-fill" data-ge-wet-fill style="width:0%"></span></span>
          </span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-ge-spray>${esc(t("modals.gloveEthanol.sprayBtn"))}</button>
          <button class="secondary-button" type="button" data-ge-reset>${esc(t("modals.gloveEthanol.resetBtn"))}</button>
          <button class="primary-button" type="button" data-ge-done disabled>${esc(t("modals.gloveEthanol.doneBtn"))}</button>
        </div>
      </div>
    `, () => { if (wiper) wiper.destroy(); });

    wiper = bindSpotWiper({
      backdrop,
      stage: backdrop.querySelector("[data-ge-stage]"),
      miniEl: backdrop.querySelector("[data-mascot-mini]"),
      stainSelector: "ge-sweat",
      wetBtn: backdrop.querySelector("[data-ge-spray]"),
      wetValEl: backdrop.querySelector("[data-ge-wet-val]"),
      wetFillEl: backdrop.querySelector("[data-ge-wet-fill]"),
      countEl: backdrop.querySelector("[data-ge-count]"),
      doneBtn: backdrop.querySelector("[data-ge-done]"),
      spots: SWEAT,
      dryWarnKey: "modals.gloveEthanol.dryWarn",
      allCleanKey: "modals.gloveEthanol.allClean",
      countKey: "modals.gloveEthanol.cleanCount",
      wetnessLabelKey: "modals.gloveEthanol.wetness"
    });

    backdrop.querySelector("[data-ge-reset]").addEventListener("click", () => {
      wiper.reset("mascot.ethanolClean");
    });

    backdrop.querySelector("[data-ge-done]").addEventListener("click", () => {
      const snap = wiper.snapshot();
      const quality = snap.dryWipe ? 76 : 99;
      if (snap.dryWipe) {
        recordMistake("gloveEthanol");
      }
      setMessage("messages.gloveEthanolDone");
      setMascot("happy", "mascot.ethanolClean");
      completeStep(step, quality, { noLayer: true, dryWipe: snap.dryWipe }, { keepMessage: true, keepMascot: true });
    });
  }

  /* ---------------------------------------------------------------- Minigame 7: Fume-Hood Outer-Door Foil-Bundle Killing */
  function openKillingModal(step) {
    let outerOpened = false;
    let bundlePulled = false;
    let scraps = [
      { id: 1, x: 24, y: 52, inBeaker: false }
    ];
    let quench = 0;
    let splash = 0;
    let draggingId = null;
    let holdingQuench = false;
    let rafId = 0;
    let sparkTimer = 0;
    let readyAnnounced = false;
    let lastTime = performance.now();

    const backdrop = openModal(`
      <div class="modal-card wide-modal">
        <p class="eyebrow">${esc(t("modals.kill.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.kill.bundleNote"))} ${esc(t("modals.kill.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.kill.keys"))}</p>
        ${renderMascotMini("normal", t("modals.kill.outerInterlockHint"))}
        <div class="kill-retrieval-bar">
          <button class="tool-button compact-btn" type="button" data-k-open-outer>${esc(t("modals.kill.openOuterFirstBtn"))}</button>
          <button class="tool-button compact-btn" type="button" data-k-takeout disabled>${esc(t("modals.kill.pullBundleBtn"))}</button>
          <span class="kill-vial-shelf" data-kill-vial-saved hidden>💊 ${esc(t("modals.kill.vialSavedLabel"))}</span>
        </div>
        <div class="kill-stage" data-kill-stage>
          <div class="kill-foil">${esc(t("modals.kill.foil"))}</div>
          <div class="kill-beaker">
            <span class="kill-liquid" data-kill-liquid></span>
            <span class="kill-bubbles" data-kill-bubbles>
              ${[1, 2, 3, 4, 5, 6].map((n) => `<i class="kill-bubble" style="--b:${n}"></i>`).join("")}
              <em>${esc(t("modals.kill.bubblesLabel"))}</em>
            </span>
            <span class="quench-ready-pill" data-kill-ready hidden>${esc(t("modals.kill.quenchReady"))}</span>
            <strong>${esc(t("modals.kill.beaker"))}</strong>
          </div>
          <span class="spark-flash" data-kill-spark hidden aria-hidden="true"></span>
          <button class="kill-chip kill-bundle-chip" type="button" data-scrap="1" style="left:24%; top:52%" hidden>
            ${esc(t("modals.kill.bundleChip"))}
          </button>
        </div>
        <div class="mini-status">
          <span>${esc(t("modals.kill.count"))} <strong class="tabular" data-k-cnt>0 / 1</strong></span>
          <span>${esc(t("modals.kill.quench"))} <strong class="tabular" data-k-q>0%</strong></span>
          <span>${esc(t("modals.kill.splash"))} <strong class="tabular" data-k-sp>0</strong></span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-k-hold disabled>${esc(t("modals.kill.hold"))}</button>
          <button class="tool-button danger-trap" type="button" data-k-water-trap>${esc(t("modals.kill.waterTrapBtn"))}</button>
          <button class="primary-button" type="button" data-k-done disabled>${esc(t("modals.kill.done"))}</button>
        </div>
      </div>
    `, () => {
      cancelAnimationFrame(rafId);
      clearTimeout(sparkTimer);
    });

    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const openOuterBtn = backdrop.querySelector("[data-k-open-outer]");
    const takeoutBtn = backdrop.querySelector("[data-k-takeout]");
    const vialSavedEl = backdrop.querySelector("[data-kill-vial-saved]");
    const bubblesEl = backdrop.querySelector("[data-kill-bubbles]");
    const readyEl = backdrop.querySelector("[data-kill-ready]");
    const sparkEl = backdrop.querySelector("[data-kill-spark]");
    const trapBtn = backdrop.querySelector("[data-k-water-trap]");
    const stage = backdrop.querySelector("[data-kill-stage]");
    const liquid = backdrop.querySelector("[data-kill-liquid]");
    const cntEl = backdrop.querySelector("[data-k-cnt]");
    const qEl = backdrop.querySelector("[data-k-q]");
    const spEl = backdrop.querySelector("[data-k-sp]");
    const holdBtn = backdrop.querySelector("[data-k-hold]");
    const doneBtn = backdrop.querySelector("[data-k-done]");

    function submergedCount() {
      return bundlePulled ? scraps.filter((s) => s.inBeaker).length : 0;
    }

    function render() {
      const chip = stage.querySelector('[data-scrap="1"]');
      if (chip) {
        chip.hidden = !bundlePulled;
        chip.style.left = `${scraps[0].x}%`;
        chip.style.top = `${scraps[0].y}%`;
        chip.classList.toggle("is-in-beaker", scraps[0].inBeaker);
      }
      openOuterBtn.disabled = outerOpened;
      takeoutBtn.disabled = !outerOpened || bundlePulled;
      if (vialSavedEl) {
        vialSavedEl.hidden = !bundlePulled;
      }
      const count = submergedCount();
      holdBtn.disabled = count === 0;
      liquid.style.height = `${38 + quench * 0.42}%`;
      cntEl.textContent = `${count} / ${scraps.length}`;
      qEl.textContent = `${Math.round(quench)}%`;
      spEl.textContent = `${Math.round(splash)}`;
      doneBtn.disabled = !bundlePulled || count < scraps.length || quench < 75;
      const ready = quench >= 80;
      readyEl.hidden = !ready;
      bubblesEl.classList.toggle("is-active", count > 0 && quench > 0 && !ready);
      bubblesEl.classList.toggle("is-calm", ready);
      if (ready && !readyAnnounced) {
        readyAnnounced = true;
        updateMascotMini(miniEl, "happy", t("modals.kill.quenchReady"));
      }
    }

    openOuterBtn.addEventListener("click", () => {
      outerOpened = true;
      bounceEl(takeoutBtn);
      render();
    });

    takeoutBtn.addEventListener("click", () => {
      bundlePulled = true;
      updateMascotMini(miniEl, "normal", t("mascot.waterTrap"));
      render();
    });

    trapBtn.addEventListener("click", () => {
      if (quench >= 80) {
        updateMascotMini(miniEl, "normal", t("modals.kill.waterTrapWarn"));
        return;
      }
      shakeEl(stage);
      sparkEl.hidden = false;
      restartClass(sparkEl, "is-flash", 650);
      clearTimeout(sparkTimer);
      sparkTimer = setTimeout(() => { sparkEl.hidden = true; }, 650);
      splash = scoring.clamp(splash + 28, 0, 100);
      updateMascotMini(miniEl, "panic", t("modals.kill.waterTrapWarn"));
      render();
    });

    stage.querySelectorAll("[data-scrap]").forEach((chip) => {
      const id = Number(chip.dataset.scrap);
      chip.addEventListener("pointerdown", () => {
        draggingId = id;
      });
      chip.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          const sc = scraps.find((s) => s.id === id);
          if (sc) {
            sc.x = 74;
            sc.y = 60;
            sc.inBeaker = true;
            render();
          }
        }
      });
    });

    stage.addEventListener("pointermove", (e) => {
      if (draggingId == null) {
        return;
      }
      const rect = stage.getBoundingClientRect();
      const sc = scraps.find((s) => s.id === draggingId);
      if (!sc) {
        return;
      }
      sc.x = scoring.clamp(((e.clientX - rect.left) / Math.max(1, rect.width)) * 100, 10, 88);
      sc.y = scoring.clamp(((e.clientY - rect.top) / Math.max(1, rect.height)) * 100, 18, 84);
      sc.inBeaker = sc.x >= 56;
      render();
    });

    const stopScrap = () => { draggingId = null; };
    stage.addEventListener("pointerup", stopScrap);
    stage.addEventListener("pointercancel", stopScrap);

    holdBtn.addEventListener("pointerdown", () => { holdingQuench = true; });
    holdBtn.addEventListener("pointerup", () => { holdingQuench = false; });
    holdBtn.addEventListener("pointerleave", () => { holdingQuench = false; });
    holdBtn.addEventListener("pointercancel", () => { holdingQuench = false; });
    holdBtn.addEventListener("keydown", (e) => {
      if (e.key === " ") {
        e.preventDefault();
        holdingQuench = true;
      }
    });
    holdBtn.addEventListener("keyup", (e) => {
      if (e.key === " ") {
        holdingQuench = false;
      }
    });

    doneBtn.addEventListener("click", () => {
      const count = submergedCount();
      const quality = scoring.clamp(Math.round(50 + quench * 0.5 - splash * 0.4), 35, 100);
      if (quality < 76) {
        recordMistake("kill", {
          submerged: count,
          total: scraps.length,
          quench: Math.round(quench),
          splash: Math.round(splash)
        });
      }
      completeStep(step, quality, { submerged: count, quench: Math.round(quench), noLayer: true });
    });

    function tick(now) {
      const dt = Math.min(48, Math.max(0, now - lastTime));
      lastTime = now;
      if (holdingQuench && submergedCount() > 0) {
        quench = scoring.clamp(quench + dt * 0.065, 0, 100);
        if (quench > 94) {
          splash = scoring.clamp(splash + dt * 0.025, 0, 100);
        }
        render();
      }
      rafId = requestAnimationFrame(tick);
    }

    render();
    rafId = requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------------- Cleanup: Glove & Bench Wipe */
  function openGloveWipeModal(step) {
    const STAINS = [
      { id: 1, x: 22, y: 30 }, { id: 2, x: 31, y: 52 }, { id: 3, x: 70, y: 34 },
      { id: 4, x: 18, y: 80 }, { id: 5, x: 52, y: 74 }, { id: 6, x: 82, y: 82 }
    ];
    const total = STAINS.length;
    let cleaned = STAINS.map(() => false);
    let wetness = 0;
    let dryWipe = false;
    let pointerDown = false;
    let rafId = 0;
    let lastTime = performance.now();
    const timers = [];

    const backdrop = openModal(`
      <div class="modal-card wide-modal glove-wipe-modal">
        <p class="eyebrow">${esc(t("modals.gloveWipe.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.gloveWipe.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.gloveWipe.keys"))}</p>
        ${renderMascotMini("normal", t("modals.gloveWipe.body"))}
        <div class="glove-wipe-stage" data-wipe-stage>
          <svg class="wipe-scene" viewBox="0 0 400 240" aria-hidden="true" preserveAspectRatio="none">
            <rect x="0" y="150" width="400" height="90" rx="10" fill="#334155" stroke="#0F172A" stroke-width="3"/>
            <path d="M0 170 H400 M0 195 H400 M0 220 H400" stroke="#475569" stroke-width="1.5"/>
            <g fill="#1F2937" stroke="#0F172A" stroke-width="3" stroke-linejoin="round">
              <path d="M40 150 V70 q0-14 12-14 q10 0 10 14 V40 q0-12 11-12 q11 0 11 12 V34 q0-12 11-12 q11 0 11 12 v8 q0-11 10-11 q10 0 10 11 V110 q0 24-18 40 Z"/>
              <path d="M360 150 V70 q0-14-12-14 q-10 0-10 14 V40 q0-12-11-12 q-11 0-11 12 V34 q0-12-11-12 q-11 0-11 12 v8 q0-11-10-11 q-10 0-10 11 V110 q0 24 18 40 Z"/>
            </g>
          </svg>
          ${STAINS.map((s) => `
            <button class="wipe-stain" type="button" data-wipe-stain="${s.id}" style="left:${s.x}%; top:${s.y}%" aria-label="${esc(t("modals.gloveWipe.stainsLeft"))} ${s.id}"></button>
          `).join("")}
        </div>
        <div class="mini-status">
          <span><strong class="tabular" data-wipe-count></strong></span>
          <span>${esc(t("modals.gloveWipe.wetness"))} <strong class="tabular" data-wipe-wet-val>0%</strong>
            <span class="wipe-wet-meter"><span class="wipe-wet-fill" data-wipe-wet-fill style="width:0%"></span></span>
          </span>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-wipe-wet>${esc(t("modals.gloveWipe.wetBtn"))}</button>
          <button class="secondary-button" type="button" data-wipe-reset>${esc(t("modals.gloveWipe.resetBtn"))}</button>
          <button class="primary-button" type="button" data-wipe-done disabled>${esc(t("modals.gloveWipe.doneBtn"))}</button>
        </div>
      </div>
    `, () => {
      cancelAnimationFrame(rafId);
      timers.forEach(clearTimeout);
      window.removeEventListener("pointerup", releasePointer);
    });

    const stage = backdrop.querySelector("[data-wipe-stage]");
    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const countEl = backdrop.querySelector("[data-wipe-count]");
    const wetValEl = backdrop.querySelector("[data-wipe-wet-val]");
    const wetFillEl = backdrop.querySelector("[data-wipe-wet-fill]");
    const doneBtn = backdrop.querySelector("[data-wipe-done]");

    function cleanedCount() {
      return cleaned.filter(Boolean).length;
    }

    function render() {
      STAINS.forEach((s, i) => {
        const btn = stage.querySelector(`[data-wipe-stain="${s.id}"]`);
        btn.classList.toggle("is-clean", cleaned[i]);
        btn.disabled = cleaned[i];
      });
      setText(countEl, t("modals.gloveWipe.cleanCount", { n: cleanedCount(), total }));
      setText(wetValEl, `${Math.round(wetness)}%`);
      wetFillEl.style.width = `${Math.round(wetness)}%`;
      doneBtn.disabled = cleanedCount() < total;
    }

    function sparkle(s) {
      const el = document.createElement("span");
      el.className = "wipe-sparkle";
      el.textContent = "✦";
      el.style.left = `${s.x}%`;
      el.style.top = `${s.y}%`;
      stage.appendChild(el);
      timers.push(setTimeout(() => el.remove(), 700));
    }

    function wipe(index) {
      if (cleaned[index]) {
        return;
      }
      const s = STAINS[index];
      const btn = stage.querySelector(`[data-wipe-stain="${s.id}"]`);
      if (wetness < 20) {
        dryWipe = true;
        shakeEl(btn, "translate(-50%, -50%)");
        updateMascotMini(miniEl, "panic", t("modals.gloveWipe.dryWarn"));
        return;
      }
      cleaned[index] = true;
      wetness = Math.max(0, wetness - 10);
      sparkle(s);
      if (cleanedCount() === total) {
        updateMascotMini(miniEl, "happy", t("modals.gloveWipe.allClean"));
      }
      render();
    }

    function releasePointer() {
      pointerDown = false;
    }
    window.addEventListener("pointerup", releasePointer);

    STAINS.forEach((s, i) => {
      const btn = stage.querySelector(`[data-wipe-stain="${s.id}"]`);
      btn.addEventListener("pointerdown", () => {
        pointerDown = true;
        wipe(i);
      });
      btn.addEventListener("pointerenter", () => {
        if (pointerDown) {
          wipe(i);
        }
      });
      /* keyboard (Enter/Space) produces a click with detail 0; pointer clicks are handled on pointerdown */
      btn.addEventListener("click", (e) => {
        if (e.detail === 0) {
          wipe(i);
        }
      });
    });
    stage.addEventListener("pointerdown", () => { pointerDown = true; });

    backdrop.querySelector("[data-wipe-wet]").addEventListener("click", () => {
      wetness = 100;
      updateMascotMini(miniEl, "normal", t("modals.gloveWipe.wetness") + " 100%");
      render();
    });

    backdrop.querySelector("[data-wipe-reset]").addEventListener("click", () => {
      cleaned = STAINS.map(() => false);
      wetness = 0;
      updateMascotMini(miniEl, "normal", t("modals.gloveWipe.body"));
      render();
    });

    doneBtn.addEventListener("click", () => {
      const count = cleanedCount();
      const quality = dryWipe ? 72 : 98;
      if (dryWipe) {
        recordMistake("gloveWipe", { left: total - count, wetness: Math.round(wetness) });
      }
      setMessage("messages.gloveWipeDone");
      setMascot("happy", "mascot.wipeClean");
      completeStep(step, quality, { noLayer: true, dryWipe, wetness: Math.round(wetness), cleaned: count }, { keepMessage: true, keepMascot: true });
    });

    /* Hexane slowly evaporates from the Kimtech (~4 %/s). */
    function tick(now) {
      const dt = Math.min(48, Math.max(0, now - lastTime));
      lastTime = now;
      if (wetness > 0) {
        wetness = Math.max(0, wetness - dt * 0.004);
        setText(wetValEl, `${Math.round(wetness)}%`);
        wetFillEl.style.width = `${Math.round(wetness)}%`;
      }
      rafId = requestAnimationFrame(tick);
    }

    render();
    rafId = requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------------- Cleanup: Antechamber Vacuum Hold */
  function openVacuumHoldModal(step) {
    let outerClosed = false;
    let pressure = 0;
    let pumping = false;
    let locked = false;
    let rafId = 0;
    let stampTimer = 0;
    let lastTime = performance.now();

    const backdrop = openModal(`
      <div class="modal-card wide-modal vacuum-hold-modal">
        <p class="eyebrow">${esc(t("modals.vacuumHold.eyebrow"))}</p>
        <h2>${esc(step.title)}</h2>
        <p class="modal-desc">${esc(t("modals.vacuumHold.body"))}</p>
        <p class="modal-keyhint">${esc(t("modals.vacuumHold.keys"))}</p>
        ${renderMascotMini("normal", t("modals.vacuumHold.vacuumTargetHint"))}
        <div class="vacuum-hold-stage" data-vac-stage>
          <div class="vac-doors">
            <span class="door-badge is-closed">${esc(t("modals.vacuumHold.innerStatusOk"))}</span>
            <button class="tool-button door-toggle is-open" type="button" data-vac-close-outer aria-pressed="false">${esc(t("modals.vacuumHold.outerOpenLabel"))}</button>
          </div>
          <div class="vac-gauge-wrap">
            ${renderPressureGauge()}
            <div class="lcd-readout">
              <span>${esc(t("modals.vacuumHold.pressureLabel"))}</span>
              <strong class="tabular" data-vac-pressure>${esc(formatMPa(0))}</strong>
              <small>${esc(t("modals.vacuumHold.vacuumTargetHint"))}</small>
            </div>
          </div>
          <div class="flash-stamp" data-vac-stamp hidden></div>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-vac-pump disabled>${esc(t("modals.vacuumHold.pumpBtn"))}</button>
          <button class="secondary-button" type="button" data-vac-lock aria-pressed="false" disabled>${esc(t("modals.vacuumHold.lockBtn"))}</button>
          <button class="primary-button" type="button" data-vac-done disabled>${esc(t("modals.vacuumHold.doneBtn"))}</button>
        </div>
      </div>
    `, () => {
      cancelAnimationFrame(rafId);
      clearTimeout(stampTimer);
    });

    const stage = backdrop.querySelector("[data-vac-stage]");
    const miniEl = backdrop.querySelector("[data-mascot-mini]");
    const gauge = backdrop.querySelector("[data-pressure-gauge]");
    const pressureEl = backdrop.querySelector("[data-vac-pressure]");
    const stampEl = backdrop.querySelector("[data-vac-stamp]");
    const outerBtn = backdrop.querySelector("[data-vac-close-outer]");
    const pumpBtn = backdrop.querySelector("[data-vac-pump]");
    const lockBtn = backdrop.querySelector("[data-vac-lock]");
    const doneBtn = backdrop.querySelector("[data-vac-done]");

    function render() {
      setGaugeNeedle(gauge, pressure);
      setText(pressureEl, formatMPa(pressure));
      pumpBtn.disabled = !outerClosed || locked;
      pumpBtn.classList.toggle("is-active", pumping);
      lockBtn.disabled = !outerClosed || pressure > -0.005;
      lockBtn.setAttribute("aria-pressed", String(locked));
      lockBtn.classList.toggle("is-active", locked);
      doneBtn.disabled = !locked;
    }

    function startPump() {
      if (!outerClosed) {
        shakeEl(stage);
        updateMascotMini(miniEl, "panic", t("modals.entryPurge.interlockErr"));
        return;
      }
      if (!locked) {
        pumping = true;
        render();
      }
    }

    function stopPump() {
      if (pumping) {
        pumping = false;
        render();
      }
    }

    outerBtn.addEventListener("click", () => {
      if (outerClosed) {
        return;
      }
      outerClosed = true;
      outerBtn.textContent = t("modals.vacuumHold.outerClosedLabel");
      outerBtn.classList.remove("is-open");
      outerBtn.classList.add("is-closed");
      outerBtn.setAttribute("aria-pressed", "true");
      outerBtn.disabled = true;
      bounceEl(outerBtn);
      render();
    });

    pumpBtn.addEventListener("pointerdown", startPump);
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => pumpBtn.addEventListener(ev, stopPump));
    pumpBtn.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        startPump();
      }
    });
    pumpBtn.addEventListener("keyup", (e) => {
      if (e.key === " " || e.key === "Enter") {
        stopPump();
      }
    });

    lockBtn.addEventListener("click", () => {
      locked = !locked;
      pumping = false;
      clearTimeout(stampTimer);
      stampEl.hidden = true;
      if (locked) {
        if (pressure <= -0.085) {
          stampTimer = popStamp(stampEl, t("modals.vacuumHold.holdDoneStamp"), 0);
          updateMascotMini(miniEl, "proud", t("mascot.vacuumDone"));
        } else {
          shakeEl(gauge);
          updateMascotMini(miniEl, "normal", t("modals.vacuumHold.vacuumTargetHint"));
        }
      }
      render();
    });

    doneBtn.addEventListener("click", () => {
      const quality = pressure <= -0.095 ? 100 : pressure <= -0.085 ? 88 : 65;
      if (quality < 80) {
        recordMistake("vacuumHold", { pressure: pressure.toFixed(2) });
      }
      setMessage("messages.vacuumHoldDone");
      setMascot("proud", "mascot.vacuumDone");
      completeStep(step, quality, { noLayer: true, pressure: Number(pressure.toFixed(2)) }, { keepMessage: true, keepMascot: true });
    });

    function tick(now) {
      const dt = Math.min(48, Math.max(0, now - lastTime));
      lastTime = now;
      if (pumping && !locked) {
        pressure = Math.max(-0.1, pressure - dt * 0.000085);
        render();
      }
      rafId = requestAnimationFrame(tick);
    }

    render();
    rafId = requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------------- Result Report & Charts */
  function renderMetric(label, value, score, subtitle, tone) {
    return `
      <div class="metric-card">
        <span class="metric-label">${esc(label)}</span>
        <strong class="metric-value tabular">${esc(value)}</strong>
        ${subtitle ? `<span class="metric-sub tabular">${esc(subtitle)}</span>` : ""}
        ${renderBar(score, tone || (score >= 80 ? "pass" : score >= 55 ? "warn" : "fail"))}
      </div>
    `;
  }

  function showResult() {
    state.screen = "result";
    const lang = i18n.getLang();
    state.result = scoring.calculateResults(state, data, lang);

    if (!state.resultSaved) {
      saveHistory();
      state.resultSaved = true;
    }

    const r = state.result;
    const cellLabel = data.cellTypes[state.cellType].shortLabel;
    const issueItems = state.mistakes.length
      ? state.mistakes.map((m) => {
          const item = formatMistake(m);
          return `<li><strong>${esc(item.title)}</strong><span>${esc(item.detail)}</span></li>`;
        }).join("")
      : `<li><strong>${esc(t("result.noIssues"))}</strong><span>${esc(t("result.noIssuesDetail"))}</span></li>`;

    const presetBadge = state.activePreset
      ? `<span class="tag-pill">${esc(t("result.presetTag", { preset: t(`presets.${state.activePreset}`) }))}</span>`
      : "";
    const autoBadge = state.autoCompletedCount > 0
      ? `<span class="tag-pill">${esc(t("result.autoNote", { n: state.autoCompletedCount }))}</span>`
      : "";

    const shortBanner = r.isShort
      ? `
        <div class="short-alert" role="alert">
          <strong>${esc(t("result.shortTitle"))}</strong>
          <span>${esc(t("result.shortBody", { ocv: r.ocv.toFixed(2) }))}</span>
        </div>
      `
      : "";

    const gradeLabel = r.grade === "Fail" ? t("grades.Fail") : r.grade;

    state.mascotMood = r.isShort ? "panic" : r.grade === "S" || r.grade === "A" ? "proud" : "happy";
    state.mascotKey = r.isShort ? "mascot.wrongOrder" : "mascot.vacuumDone";
    state.mascotVars = {};

    app.innerHTML = `
      ${renderStageHud("result")}
      <section class="result-layout">
        <div class="result-main card">
          <div class="result-top-row">
            <div>
              <p class="eyebrow">${esc(t("result.eyebrow"))}</p>
              <h2>${esc(t("result.title", { cell: cellLabel }))}</h2>
            </div>
            <div class="result-tags">
              ${presetBadge}
              ${autoBadge}
            </div>
          </div>

          ${renderMascotBanner("compact")}

          ${shortBanner}

          <div class="grade-panel grade-${r.grade.toLowerCase()}">
            <div>
              <span class="grade-caption">${esc(t("result.grade"))}</span>
              <strong class="grade-letter">${esc(gradeLabel)}</strong>
            </div>
            <p class="grade-score tabular">${esc(t("result.finalScore", { score: r.finalScore }))}</p>
          </div>

          <div class="metric-grid">
            ${renderMetric(t("result.metrics.ocv"), `${r.ocv.toFixed(2)} V`, r.ocvScore, "", r.isShort ? "fail" : null)}
            ${renderMetric(t("result.metrics.capacity"), `${r.simulatedCapacity} mAh/g`, r.capacityScore)}
            ${renderMetric(t("result.metrics.resistance"), `${r.resistance} Ω`, r.resistanceScore, t("result.metrics.resistanceSplit", { rs: r.rs, rct: r.rct }))}
            ${renderMetric(t("result.metrics.ce"), `${r.coulombicEfficiency}%`, r.ceScore)}
            ${renderMetric(t("result.metrics.retention"), `${r.retention}%`, r.retentionScore)}
          </div>

          <div class="charts-section">
            <h3 class="section-subhead">${esc(t("result.chartsTitle"))}</h3>
            <div class="charts-grid">
              <article class="chart-card">
                <div class="chart-head">
                  <h4>${esc(t("charts.voltage.title"))}</h4>
                  <p class="chart-caption">${esc(t(state.cellType === "anode" ? "charts.voltage.captionAnode" : "charts.voltage.captionCathode"))}</p>
                </div>
                ${charts.renderVoltageProfileSvg(r, state.cellType, lang)}
              </article>
              <article class="chart-card">
                <div class="chart-head">
                  <h4>${esc(t("charts.retention.title"))}</h4>
                  <p class="chart-caption">${esc(t("charts.retention.caption"))}</p>
                </div>
                ${charts.renderCycleRetentionSvg(r, lang)}
              </article>
              <article class="chart-card">
                <div class="chart-head">
                  <h4>${esc(t("charts.nyquist.title"))}</h4>
                  <p class="chart-caption">${esc(t("charts.nyquist.caption"))}</p>
                </div>
                ${charts.renderNyquistSvg(r, lang)}
              </article>
            </div>
          </div>

          <div class="feedback-block">
            <h3 class="section-subhead">${esc(t("result.feedback"))}</h3>
            <ul>${r.feedback.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>
          </div>

          <div class="result-actions">
            <button class="primary-button" type="button" data-retry>${esc(t("result.retry"))}</button>
            <button class="ghost-button" type="button" data-history-open>${esc(t("result.history"))}</button>
          </div>
        </div>

        <aside class="notebook-panel card">
          <div class="panel-title">
            <h2>${esc(t("result.deductions"))}</h2>
          </div>
          <ul class="issue-list">${issueItems}</ul>
          <div class="score-board result-scores">
            <h3 class="subpanel-heading">${esc(t("result.breakdown"))}</h3>
            ${Object.entries(state.scores).map(([k, val]) => renderScoreMeter(r.labels[k], val)).join("")}
          </div>
        </aside>
      </section>
    `;

    app.querySelector("[data-retry]").addEventListener("click", () => {
      const keepCell = state.cellType;
      const keepObj = state.objective;
      const keepMode = state.assemblyMode;
      state = createInitialState();
      state.cellType = keepCell;
      state.objective = keepObj;
      state.assemblyMode = keepMode;
      renderSetup();
    });

    app.querySelector("[data-history-open]").addEventListener("click", renderHistory);
  }

  /* ---------------------------------------------------------------- History */
  function readHistory() {
    try {
      return JSON.parse(localStorage.getItem(historyKey) || "[]");
    } catch (err) {
      return [];
    }
  }

  function saveHistory() {
    const history = readHistory();
    history.unshift({
      date: new Date().toLocaleString(i18n.getLang() === "en" ? "en-US" : "ko-KR"),
      cellType: state.cellType,
      cellLabel: data.cellTypes[state.cellType].shortLabel,
      mode: state.assemblyMode,
      modeLabel: getModeConfig().label,
      grade: state.result.grade,
      score: state.result.finalScore,
      ocv: state.result.ocv.toFixed(2),
      capacity: state.result.simulatedCapacity,
      resistance: state.result.resistance
    });
    localStorage.setItem(historyKey, JSON.stringify(history.slice(0, 15)));
  }

  function renderHistory() {
    const history = readHistory();
    const rows = history.length
      ? history.map((item) => `
          <tr>
            <td class="tabular">${esc(item.date)}</td>
            <td>${esc(item.cellType && data.cellTypes[item.cellType] ? data.cellTypes[item.cellType].shortLabel : (item.cellLabel || "-"))}</td>
            <td>${esc(item.mode && data.assemblyModes[item.mode] ? data.assemblyModes[item.mode].label : (item.modeLabel || "-"))}</td>
            <td><span class="grade-chip grade-${esc(String(item.grade).toLowerCase())}">${esc(item.grade === "Fail" ? t("grades.Fail") : item.grade)}</span></td>
            <td class="tabular">${esc(item.score)}</td>
            <td class="tabular">${esc(item.ocv != null ? `${item.ocv} V` : "—")}</td>
            <td class="tabular">${esc(item.capacity)} mAh/g</td>
            <td class="tabular">${esc(item.resistance)} Ω</td>
          </tr>
        `).join("")
      : `<tr><td colspan="8" class="empty-history">${esc(t("history.empty"))}</td></tr>`;

    const backdrop = openModal(`
      <div class="modal-card wide-modal history-modal">
        <p class="eyebrow">${esc(t("history.eyebrow"))}</p>
        <h2>${esc(t("history.title"))}</h2>
        <div class="history-table-wrap">
          <table class="history-table">
            <thead>
              <tr>
                <th>${esc(t("history.date"))}</th>
                <th>${esc(t("history.cellType"))}</th>
                <th>${esc(t("history.mode"))}</th>
                <th>${esc(t("history.grade"))}</th>
                <th>${esc(t("history.score"))}</th>
                <th>${esc(t("history.ocv"))}</th>
                <th>${esc(t("history.capacity"))}</th>
                <th>${esc(t("history.resistance"))}</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <div class="modal-actions">
          <button class="tool-button" type="button" data-history-clear ${history.length ? "" : "disabled"}>${esc(t("history.clear"))}</button>
          <button class="ghost-button" type="button" data-history-new>${esc(t("history.newRun"))}</button>
          <button class="primary-button" type="button" data-modal-close>${esc(t("history.close"))}</button>
        </div>
      </div>
    `);

    backdrop.querySelector("[data-history-clear]").addEventListener("click", () => {
      localStorage.removeItem(historyKey);
      renderHistory();
    });

    backdrop.querySelector("[data-history-new]").addEventListener("click", () => {
      closeModal();
      state = createInitialState();
      renderSetup();
    });
  }

  /* ---------------------------------------------------------------- Boot */
  bindGlobalControls();
  updateChromeText();
  renderSetup();
})();
