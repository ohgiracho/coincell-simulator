(function () {
  const I18N = window.COIN_CELL_I18N;

  function tx(key, vars) {
    return I18N ? I18N.t(key, vars) : key;
  }

  function cellVars(cellType) {
    return {
      electrode: tx(`cells.${cellType}.electrode`),
      material: tx(`cells.${cellType}.material`)
    };
  }

  /* Defines read-only localized getters (e.g. label -> t(labelKey)). */
  function localize(target, fields, varsFn) {
    Object.keys(fields).forEach((prop) => {
      const keyProp = fields[prop];
      Object.defineProperty(target, prop, {
        enumerable: true,
        configurable: true,
        get() {
          return tx(target[keyProp], varsFn ? varsFn() : undefined);
        }
      });
    });
    return target;
  }

  /* ---------- Parts (defined once) ---------- */
  const partDefs = [
    ["glovePutIn", "layer-glove-put-in"],
    ["gloveHexane", "layer-glove-hexane"],
    ["chamberUnload", "layer-chamber-unload"],
    ["benchSetup", "layer-bench-setup"],
    ["metalRollPunch", "layer-metal-roll-punch"],
    ["bottomCap", "layer-bottom-cap"],
    ["electrode", "layer-electrode"],
    ["electrolyte", "layer-electrolyte"],
    ["hexaneClean", "layer-hexane-clean"],
    ["separator", "layer-separator"],
    ["largeGlassFilter", "layer-large-filter"],
    ["gasket", "layer-gasket"],
    ["smallGlassFilter", "layer-small-filter"],
    ["lithiumAttach", "layer-lithium-work"],
    ["lithiumDisk", "layer-lithium-disk"],
    ["spring", "layer-spring"],
    ["topCap", "layer-top-cap"],
    ["press", "layer-press"],
    ["pressClean", "layer-press-clean"],
    ["wasteKill", "layer-waste-kill"],
    ["antechaberOut", "layer-antechamber-out"],
    ["insideClean", "layer-inside-clean"],
    ["gloveTakeOut", "layer-glove-take-out"],
    ["gloveEthanol", "layer-glove-ethanol"],
    ["gloveWipe", "layer-glove-wipe"],
    ["chamberVacuum", "layer-chamber-vacuum"]
  ];

  const parts = {};
  partDefs.forEach(([key, className]) => {
    parts[key] = localize(
      {
        key,
        className,
        labelKey: `parts.${key}.label`,
        shortKey: `parts.${key}.short`,
        layerKey: `parts.${key}.layer`,
        descKey: `parts.${key}.desc`
      },
      { label: "labelKey", shortLabel: "shortKey", layerLabel: "layerKey", description: "descKey" }
    );
  });

  /* ---------- Objectives / modes / prep ---------- */
  const objectiveWeights = {
    balanced: { capacity: 1, resistance: 1, life: 1 },
    capacity: { capacity: 1.35, resistance: 0.85, life: 0.9 },
    resistance: { capacity: 0.9, resistance: 1.35, life: 0.95 },
    life: { capacity: 0.9, resistance: 0.95, life: 1.35 }
  };

  const objectives = {};
  Object.keys(objectiveWeights).forEach((key) => {
    objectives[key] = localize(
      {
        id: key,
        weights: objectiveWeights[key],
        labelKey: `objectives.${key}.label`,
        descKey: `objectives.${key}.desc`
      },
      { label: "labelKey", description: "descKey" }
    );
  });

  const assemblyModes = {};
  [
    { id: "easy", highlightParts: true, allowAutoStep: true, showStepNames: true, shuffleTray: false, labelKey: "modes.easy.label", descKey: "modes.easy.desc" },
    { id: "hard", highlightParts: false, allowAutoStep: false, showStepNames: false, shuffleTray: true, labelKey: "modes.hard.label", descKey: "modes.hard.desc" }
  ].forEach((mode) => {
    assemblyModes[mode.id] = localize(mode, { label: "labelKey", description: "descKey" });
  });
  /* Legacy ids from older saved history: non-enumerable so mode pickers only list easy/hard. */
  Object.defineProperty(assemblyModes, "guided", { value: assemblyModes.easy, enumerable: false });
  Object.defineProperty(assemblyModes, "blind", { value: assemblyModes.hard, enumerable: false });
  const DEFAULT_ASSEMBLY_MODE = "easy";

  const prepValues = {
    drying: {
      short: { moisture: -16, contamination: -6 },
      standard: { moisture: 0, contamination: 0 },
      long: { moisture: 4, contamination: 0 }
    },
    glovebox: {
      warning: { moisture: -12, contamination: -10 },
      stable: { moisture: 0, contamination: 0 },
      clean: { moisture: 3, contamination: 4 }
    }
  };

  const prepOptions = {};
  Object.keys(prepValues).forEach((group) => {
    const options = {};
    Object.keys(prepValues[group]).forEach((option) => {
      options[option] = localize(
        {
          id: option,
          moisture: prepValues[group][option].moisture,
          contamination: prepValues[group][option].contamination,
          labelKey: `prep.${group}.${option}.label`,
          hintKey: `prep.${group}.${option}.hint`
        },
        { label: "labelKey", hint: "hintKey" }
      );
    });
    prepOptions[group] = localize({ id: group, labelKey: `prep.${group}.label`, options }, { label: "labelKey" });
  });

  /* ---------- Lab SOP sequences (defined once) ---------- */
  function makeStep(cellType, id, partKey, kind, extra) {
    const step = Object.assign(
      {
        id,
        partKey,
        kind,
        cellType,
        titleKey: `steps.${id}.title`,
        instructionKey: `steps.${id}.instruction`,
        layerKey: `parts.${partKey}.layer`
      },
      extra || {}
    );
    return localize(step, { title: "titleKey", instruction: "instructionKey", layerName: "layerKey" }, () => cellVars(cellType));
  }

  const DOSE = { targetUL: 100, unit: "uL" };

  function buildSequence(cellType) {
    const s = (id, partKey, kind, extra) => makeStep(cellType, id, partKey, kind, extra);
    const front = [
      s("glove-put-in", "glovePutIn", "glovePressure", { dir: "in" }),
      s("glove-hexane-start", "gloveHexane", "gloveHexane"),
      s("chamber-unload", "chamberUnload", "chamberUnload"),
      s("bench-foil-plate", "benchSetup", "benchSetup"),
      s("metal-roll-punch", "metalRollPunch", "metalRollPunch"),
      s("lithium-attach", "lithiumAttach", "attach"),
      s("hexane-clean-1", "hexaneClean", "hexane"),
      s("bottom-cap", "bottomCap", "tweezer"),
      s("electrode", "electrode", "tapAlign"),
      s("separator", "separator", "tweezer"),
      s("electrolyte-separator", "electrolyte", "dose", DOSE),
      s("large-filter", "largeGlassFilter", "tweezer"),
      s("electrolyte-large-filter", "electrolyte", "dose", DOSE),
      s("gasket", "gasket", "tweezer")
    ];
    const anodeOnly = cellType === "anode"
      ? [
        s("small-filter", "smallGlassFilter", "tweezer"),
        s("electrolyte-small-filter", "electrolyte", "dose", DOSE)
      ]
      : [];
    const back = [
      s("lithium-disk", "lithiumDisk", "tweezer"),
      s("hexane-clean-2", "hexaneClean", "hexane"),
      s("spring", "spring", "tweezer"),
      s("electrolyte-final", "electrolyte", "dropDose", { targetDrops: [1, 2], unit: "drops" }),
      s("top-cap", "topCap", "tweezer"),
      s("press", "press", "press"),
      s("press-clean", "pressClean", "pressClean"),
      /* Real-lab post-crimping cleanup tail: foil bundle exit → inside plate/glove hexane → pull hands out → hood kill → exterior EtOH → chamber vacuum. */
      s("foil-bundle-out", "antechaberOut", "foilBundleOut"),
      s("inside-cleanup-hexane", "insideClean", "insideClean"),
      s("glove-take-out", "gloveTakeOut", "glovePressure", { dir: "out" }),
      s("waste-killing", "wasteKill", "kill"),
      s("glove-ethanol-sweat", "gloveEthanol", "gloveEthanol"),
      s("chamber-vacuum", "chamberVacuum", "vacuumHold")
    ];
    return front.concat(anodeOnly, back);
  }

  /* ---------- Cell types ---------- */
  const cellTypes = {};
  [
    {
      id: "cathode",
      accent: "#2563EB",
      baseCapacity: 172,
      ocvRange: [3.2, 3.42],
      voltageWindow: [3.0, 4.3],
      collector: "Al"
    },
    {
      id: "anode",
      accent: "#2563EB",
      baseCapacity: 345,
      ocvRange: [2.78, 3.05],
      voltageWindow: [0.005, 1.5],
      collector: "Cu"
    }
  ].forEach((cell) => {
    const entry = Object.assign(cell, {
      labelKey: `cells.${cell.id}.label`,
      shortKey: `cells.${cell.id}.short`,
      electrodeKey: `cells.${cell.id}.electrode`,
      materialKey: `cells.${cell.id}.material`,
      descKey: `cells.${cell.id}.desc`,
      sequence: buildSequence(cell.id)
    });
    cellTypes[cell.id] = localize(entry, {
      label: "labelKey",
      shortLabel: "shortKey",
      electrodeLabel: "electrodeKey",
      materialLabel: "materialKey",
      description: "descKey"
    });
  });

  /* ---------- Quick-simulation presets ---------- */
  const ALL_CHECKS = {
    dryElectrode: true,
    hexaneClean: true,
    driedKimtech: true,
    safeTools: true,
    wasteKilling: true,
    purgeCycles: 5
  };

  const presets = {
    standard: {
      id: "standard",
      labelKey: "presets.standard",
      prep: { drying: "standard", glovebox: "stable" },
      labPrep: Object.assign({}, ALL_CHECKS),
      punchQuality: 95,
      defaultQuality: 96,
      steps: {}
    },
    short: {
      id: "short",
      labelKey: "presets.short",
      prep: { drying: "standard", glovebox: "stable" },
      labPrep: Object.assign({}, ALL_CHECKS),
      punchQuality: 80,
      defaultQuality: 84,
      steps: {
        electrode: { quality: 46, detail: { offset: 10, offsetY: 6, tapDistance: 44 } },
        separator: { quality: 52, detail: { offset: 11, tweezerPressure: 92, wobble: 14, scratch: 9 } },
        "lithium-disk": { quality: 56, detail: { offset: -8, tweezerPressure: 88, wobble: 10, scratch: 6 } }
      }
    },
    wet: {
      id: "wet",
      labelKey: "presets.wet",
      prep: { drying: "short", glovebox: "warning" },
      labPrep: Object.assign({}, ALL_CHECKS, { driedKimtech: false, purgeCycles: 2 }),
      punchQuality: 90,
      defaultQuality: 90,
      steps: {}
    }
  };
  Object.keys(presets).forEach((key) => localize(presets[key], { label: "labelKey" }));

  /* ---------- Antechamber entry items (random shortage discovery) ---------- */
  const entryShortagePool = {
    requiredBase: ["punchedElectrode"],
    shortages: [
      "driedKimtech",
      "extraGasket",
      "extraSpacer",
      "extraSpring",
      "extraSeparator",
      "hexaneBottle",
      "spareDropper"
    ],
    decoys: ["spareBottomCap", "spareTopCap"],
    traps: ["wetTissue"]
  };

  window.COIN_CELL_DATA = {
    parts,
    objectives,
    prepOptions,
    cellTypes,
    assemblyModes,
    defaultAssemblyMode: DEFAULT_ASSEMBLY_MODE,
    presets,
    entryShortagePool,
    sopChecks: ["dryElectrode", "hexaneClean", "driedKimtech", "safeTools", "wasteKilling"],
    purgeRange: [4, 6],
    trayOrder: [
      "glovePutIn",
      "gloveHexane",
      "chamberUnload",
      "benchSetup",
      "metalRollPunch",
      "lithiumAttach",
      "bottomCap",
      "electrode",
      "electrolyte",
      "hexaneClean",
      "separator",
      "largeGlassFilter",
      "gasket",
      "smallGlassFilter",
      "lithiumDisk",
      "spring",
      "topCap",
      "press",
      "pressClean",
      "antechaberOut",
      "insideClean",
      "gloveTakeOut",
      "wasteKill",
      "gloveEthanol",
      "chamberVacuum"
    ],
    text: tx,
    cellVars
  };
})();
