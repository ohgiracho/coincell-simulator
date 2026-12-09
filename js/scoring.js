(function () {
  const I18N = window.COIN_CELL_I18N;

  const clamp = function (value, min, max) {
    return Math.max(min, Math.min(max, value));
  };

  const average = function (values) {
    if (!values.length) {
      return 0;
    }
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  };

  const deficit = function (value) {
    return 100 - clamp(value, 0, 100);
  };

  const below = function (value, threshold) {
    return Math.max(0, threshold - value);
  };

  const round1 = function (value) {
    return Math.round(value * 10) / 10;
  };

  const createScores = function () {
    return {
      moisture: 88,
      alignment: 88,
      electrolyte: 88,
      stacking: 90,
      glassFilter: 90,
      lithium: 88,
      contact: 88,
      contamination: 88,
      press: 88
    };
  };

  const applyPrep = function (scores, prep, data) {
    const drying = data.prepOptions.drying.options[prep.drying];
    const glovebox = data.prepOptions.glovebox.options[prep.glovebox];

    scores.moisture = clamp(scores.moisture + drying.moisture + glovebox.moisture, 0, 100);
    scores.contamination = clamp(scores.contamination + drying.contamination + glovebox.contamination, 0, 100);

    return scores;
  };

  const qualityFromCenter = function (value, target, scale) {
    const gap = Math.abs(value - target);
    return clamp(Math.round(100 - gap * scale), 0, 100);
  };

  /* Pipette dose quality from µL error (target 100 µL; ±4 µL ≈ 100, ±20 µL ≈ 77). */
  const doseQuality = function (actual, target) {
    const gap = Math.abs(Number(actual) - Number(target));
    return clamp(Math.round(106 - gap * 1.45), 45, 100);
  };

  /* Final top-up before the top cap: 1–2 drops is ideal; 3+ drops overflow the gasket. */
  const dropDoseQuality = function (drops) {
    const n = Number(drops);
    if (n === 2) return 100;
    if (n === 1) return 98;
    if (n === 3) return 66;
    if (n >= 4) return 45;
    return 40;
  };

  const mutateScore = function (scores, key, delta) {
    scores[key] = clamp(scores[key] + delta, 0, 100);
  };

  const applyQuality = function (state, step, quality, detail) {
    const penalty = Math.round((100 - quality) / 5);
    const offset = Math.abs(Number((detail && detail.offset) || 0));
    const isFilter = step.partKey === "largeGlassFilter" || step.partKey === "smallGlassFilter";

    if (step.kind === "dose") {
      mutateScore(state.scores, "electrolyte", -penalty);
      mutateScore(state.scores, "contact", -Math.round(penalty / 2));
    }

    if (step.kind === "align" || step.kind === "tapAlign") {
      mutateScore(state.scores, "alignment", -penalty);
      mutateScore(state.scores, "contact", -Math.round(penalty / 2));
      if (step.partKey === "separator" || step.partKey === "lithiumDisk") {
        mutateScore(state.scores, "stacking", -Math.round(penalty / 2));
      }
      if (isFilter) {
        mutateScore(state.scores, "glassFilter", -penalty);
      }
    }

    if (step.kind === "tweezer") {
      mutateScore(state.scores, "stacking", -penalty);
      mutateScore(state.scores, "contamination", -Math.round(penalty / 2));
      mutateScore(state.scores, "contact", -Math.round(penalty / 3));
      if (isFilter) {
        mutateScore(state.scores, "glassFilter", -penalty);
      }
    }

    /* Lateral misplacement of any stacked layer degrades alignment directly. */
    if (offset > 0 && (step.kind === "tweezer" || step.kind === "tapAlign" || step.kind === "align")) {
      const weight = step.partKey === "separator" || step.partKey === "electrode" || step.partKey === "lithiumDisk" ? 1.1 : 0.6;
      mutateScore(state.scores, "alignment", -Math.round(offset * weight));
    }

    if (step.kind === "punch") {
      mutateScore(state.scores, "alignment", -Math.round(penalty * 0.8));
      mutateScore(state.scores, "contact", -Math.round(penalty / 2));
      mutateScore(state.scores, "contamination", -Math.round(penalty / 3));
    }

    if (step.kind === "attach") {
      mutateScore(state.scores, "lithium", -penalty);
      mutateScore(state.scores, "contact", -Math.round(penalty / 2));
    }

    if (step.kind === "press") {
      mutateScore(state.scores, "press", -penalty);
      mutateScore(state.scores, "contact", -Math.round(penalty / 2));
    }

    if (step.kind === "kill") {
      mutateScore(state.scores, "contamination", -penalty);
      mutateScore(state.scores, "lithium", -Math.round(penalty / 2));
    }

    /* Hexane + Kimtech tweezer cleaning. Poor wiping (low quality) leaves Li residue that
       transfers onto later parts; detail.dryWipe (wiped without hexane) adds a fixed penalty. */
    if (step.kind === "hexane") {
      const dryWipe = Boolean(detail && detail.dryWipe);
      const hexPenalty = penalty + (dryWipe ? 4 : 0);
      mutateScore(state.scores, "contamination", -hexPenalty);
      mutateScore(state.scores, "lithium", -Math.round(hexPenalty / 2));
      mutateScore(state.scores, "contact", -Math.round(hexPenalty / 2));
    }

    if (step.kind === "dropDose") {
      mutateScore(state.scores, "electrolyte", -penalty);
      mutateScore(state.scores, "contact", -Math.round(penalty / 2));
      if (detail && detail.overflow) {
        mutateScore(state.scores, "contamination", -6);
      }
    }

    /* Entry antechamber 4× Ar purge (applied after the entry modal). */
    if (step.kind === "purge") {
      mutateScore(state.scores, "moisture", -penalty);
      mutateScore(state.scores, "contamination", -Math.round(penalty * 0.7));
    }

    if (step.kind === "chamberUnload") {
      mutateScore(state.scores, "moisture", -Math.round(penalty * 0.6));
      mutateScore(state.scores, "contamination", -Math.round(penalty * 0.6));
    }

    if (step.kind === "exitPurge") {
      mutateScore(state.scores, "contamination", -penalty);
      mutateScore(state.scores, "moisture", -Math.round(penalty * 0.6));
    }

    if (step.kind === "gloveWipe") {
      const dryWipe = Boolean(detail && detail.dryWipe);
      const wipePenalty = penalty + (dryWipe ? 4 : 0);
      mutateScore(state.scores, "contamination", -wipePenalty);
      mutateScore(state.scores, "contact", -Math.round(wipePenalty / 2));
    }

    if (step.kind === "vacuumHold") {
      mutateScore(state.scores, "moisture", -penalty);
      mutateScore(state.scores, "contamination", -Math.round(penalty / 2));
    }

    if (step.kind === "glovePressure") {
      mutateScore(state.scores, "moisture", -penalty);
      mutateScore(state.scores, "contamination", -Math.round(penalty * 0.6));
    }

    if (step.kind === "gloveHexane" || step.kind === "benchSetup" || step.kind === "insideClean" || step.kind === "pressClean") {
      const dryWipe = Boolean(detail && detail.dryWipe);
      const wipePenalty = penalty + (dryWipe ? 4 : 0);
      mutateScore(state.scores, "contamination", -wipePenalty);
      mutateScore(state.scores, "contact", -Math.round(wipePenalty / 2));
    }

    if (step.kind === "metalRollPunch") {
      mutateScore(state.scores, "lithium", -penalty);
      mutateScore(state.scores, "contact", -Math.round(penalty / 2));
    }

    if (step.kind === "foilBundleOut") {
      mutateScore(state.scores, "contamination", -penalty);
      mutateScore(state.scores, "moisture", -Math.round(penalty * 0.6));
    }

    if (step.kind === "gloveEthanol") {
      mutateScore(state.scores, "contamination", -penalty);
    }
  };

  const gradeFromScore = function (score, failRisk, isShort) {
    if (isShort || failRisk >= 82 || score < 35) {
      return "Fail";
    }
    if (score >= 92) {
      return "S";
    }
    if (score >= 82) {
      return "A";
    }
    if (score >= 70) {
      return "B";
    }
    return "C";
  };

  const SCORE_KEYS = ["moisture", "alignment", "electrolyte", "stacking", "glassFilter", "lithium", "contact", "contamination", "press"];
  const R_MIN = 18;
  const R_MAX = 180;

  const calculateResults = function (state, data, lang) {
    const t = (key, vars) => (I18N ? I18N.t(key, vars, lang) : key);
    const cellType = data.cellTypes[state.cellType];
    const objective = data.objectives[state.objective] || data.objectives.balanced;
    const scores = state.scores;
    const flags = state.flags || {};
    const mistakeCount = (state.mistakes || []).length;
    const [ocvLo, ocvHi] = cellType.ocvRange;

    /* ---- Composite indices (objective-weighted, for the final score only) ---- */
    const processScore = average(SCORE_KEYS.map((key) => scores[key]));
    const stackScore = average([scores.alignment, scores.stacking, scores.glassFilter, scores.lithium, scores.contact, scores.press]);
    const capacityRaw = average([scores.electrolyte, scores.alignment, scores.moisture, scores.contact]);
    const resistanceRaw = average([scores.contact, scores.press, scores.lithium, scores.stacking]);
    const lifeRaw = average([scores.moisture, scores.contamination, scores.stacking, scores.press]);
    const capacityIndex = clamp(capacityRaw * objective.weights.capacity, 0, 100);
    const resistanceIndex = clamp(resistanceRaw * objective.weights.resistance, 0, 100);
    const lifeIndex = clamp(lifeRaw * objective.weights.life, 0, 100);

    const failRisk = clamp(
      mistakeCount * 6 +
        deficit(scores.stacking) * 0.2 +
        deficit(scores.alignment) * 0.14 +
        deficit(scores.moisture) * 0.12,
      0,
      100
    );

    const isShort = Boolean(
      scores.alignment < 35 ||
      scores.stacking < 40 ||
      failRisk >= 82 ||
      flags.separatorBreach
    );

    let finalScore = clamp(
      processScore * 0.45 + capacityIndex * 0.2 + resistanceIndex * 0.18 + lifeIndex * 0.17 - failRisk * 0.28,
      0,
      100
    );
    if (isShort) {
      finalScore = Math.min(finalScore, 30);
    }

    /* ---- Equivalent-circuit resistances (Ω) ----
       R_s : bulk electrolyte + contact (ohmic) — wetting, contact, moisture.
       R_ct: charge transfer at both interfaces — contact, crimp, Li surface,
             contamination, moisture (HF / LiF film growth). */
    const rs = clamp(
      4 +
        deficit(scores.electrolyte) * 0.1 +
        below(scores.electrolyte, 70) * 0.22 +
        deficit(scores.contact) * 0.05 +
        deficit(scores.moisture) * 0.04,
      4,
      28
    );
    const rct = clamp(
      14 +
        deficit(scores.contact) * 0.45 +
        deficit(scores.press) * 0.35 +
        deficit(scores.lithium) * 0.3 +
        deficit(scores.contamination) * 0.2 +
        deficit(scores.moisture) * 0.2 +
        below(scores.contact, 65) * 1.1 +
        below(scores.moisture, 70) * 0.8 +
        below(scores.press, 60) * 0.6 +
        mistakeCount * 1.2,
      14,
      180
    );
    const resistance = Math.round(rs + rct);

    /* ---- Healthy-cell electrochemistry ---- */
    const interfaceHealth = average([scores.moisture, scores.contamination, scores.contact, scores.lithium, scores.electrolyte]);
    let ocv = ocvLo + (ocvHi - ocvLo) * clamp((interfaceHealth - 55) / 40, -0.8, 1);

    /* Higher R_ct → earlier cutoff under CC load → lower accessible capacity. */
    const utilization = clamp(0.6 + (capacityRaw / 100) * 0.42 - Math.max(0, rct - 60) / 600, 0.4, 1.02);
    let simulatedCapacity = Math.round(cellType.baseCapacity * utilization);

    const ceBase = state.cellType === "anode" ? 82 : 80;
    const ceMax = state.cellType === "anode" ? 95 : 93.5;
    let coulombicEfficiency = clamp(
      ceBase + capacityRaw * 0.07 + scores.moisture * 0.03 - failRisk * 0.08 - below(scores.moisture, 70) * 0.12,
      55,
      ceMax
    );

    let retention = clamp(58 + lifeRaw * 0.4 - failRisk * 0.15 - below(scores.moisture, 70) * 0.25, 25, 98);

    /* ---- Internal short / fatal failure ---- */
    let shortCause = null;
    let shortResistance = null;
    if (isShort) {
      if (flags.separatorBreach || scores.stacking < 40) {
        shortCause = "separator";
      } else if (scores.alignment < 35) {
        shortCause = "alignment";
      } else if (scores.lithium < 45 || scores.contact < 40) {
        shortCause = "delamination";
      } else {
        shortCause = "cumulative";
      }
      const severity = clamp((average([scores.alignment, scores.stacking, scores.contact]) - 20) / 60, 0, 1);
      ocv = 0.18 + (0.75 - 0.18) * severity;
      simulatedCapacity = Math.round(6 + 26 * severity);
      coulombicEfficiency = 12 + 40 * severity;
      retention = 4 + 18 * severity;
      shortResistance = round1(1.5 + 4.5 * severity);
    }

    ocv = Number(ocv.toFixed(2));
    coulombicEfficiency = round1(coulombicEfficiency);
    retention = Math.round(retention);

    /* ---- Normalised 0–100 bar scores ---- */
    const capacityScore = clamp(Math.round((simulatedCapacity / cellType.baseCapacity) * 100), 0, 100);
    const resistanceScore = isShort ? 0 : clamp(Math.round(((R_MAX - resistance) / (R_MAX - R_MIN)) * 100), 0, 100);
    const ceScore = clamp(Math.round(((coulombicEfficiency - 50) / (95 - 50)) * 100), 0, 100);
    const ocvFloor = ocvLo - 0.4;
    const ocvScore = clamp(Math.round(((ocv - ocvFloor) / (ocvHi - ocvFloor)) * 100), 0, 100);
    const retentionScore = clamp(retention, 0, 100);

    /* ---- Localised feedback ---- */
    const labels = {};
    SCORE_KEYS.forEach((key) => {
      labels[key] = t(`scores.${key}`);
    });

    const ranked = SCORE_KEYS.map((key) => [key, scores[key]]).sort((a, b) => a[1] - b[1]);
    const weakPoints = ranked.slice(0, 2).map(([key]) => key);
    const strengths = ranked.slice(-2).reverse().map(([key]) => key);
    const feedback = [];

    if (isShort) {
      feedback.push(t(`feedback.short.${shortCause}`));
      weakPoints.forEach((key) => feedback.push(t("feedback.weak", { label: labels[key] })));
    } else {
      if (resistance <= 50 && ocv >= ocvLo) {
        feedback.push(t("feedback.healthy", { ocv: ocv.toFixed(2), r: resistance }));
      }
      if (resistance > 70) {
        feedback.push(t("feedback.highResistance", { r: resistance }));
      }
      if (rs > 10) {
        feedback.push(t("feedback.lowWetting", { rs: rs.toFixed(1) }));
      }
      if (scores.moisture < 65) {
        feedback.push(t("feedback.moisture"));
      }
      strengths.forEach((key) => feedback.push(t("feedback.strength", { label: labels[key] })));
      weakPoints.forEach((key) => feedback.push(t("feedback.weak", { label: labels[key] })));
    }

    const completed = state.completedStepIds || [];
    if (state.cellType === "anode" && completed.length && !completed.includes("small-filter")) {
      feedback.push(t("feedback.anodeSmallFilter"));
    }

    return {
      cellType: state.cellType,
      baseCapacity: cellType.baseCapacity,
      ocvRange: cellType.ocvRange.slice(),
      grade: gradeFromScore(finalScore, failRisk, isShort),
      finalScore: Math.round(finalScore),
      processScore: Math.round(processScore),
      stackScore: Math.round(stackScore),
      isShort,
      shortCause,
      shortResistance,
      ocv,
      ocvScore,
      simulatedCapacity,
      capacityScore,
      rs: round1(rs),
      rct: round1(rct),
      resistance,
      resistanceScore,
      coulombicEfficiency,
      ceScore,
      retention,
      retentionScore,
      failRisk: Math.round(failRisk),
      factors: {
        moisture: scores.moisture,
        contamination: scores.contamination,
        press: scores.press,
        electrolyte: scores.electrolyte,
        contact: scores.contact
      },
      feedback,
      labels
    };
  };

  window.COIN_CELL_SCORING = {
    clamp,
    average,
    createScores,
    applyPrep,
    qualityFromCenter,
    doseQuality,
    dropDoseQuality,
    applyQuality,
    calculateResults,
    SCORE_KEYS,
    R_MIN,
    R_MAX
  };
})();
