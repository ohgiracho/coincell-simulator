(function () {
  const I18N = window.COIN_CELL_I18N;

  /* Warm Flash-report palette (harmonised with css/style.css tokens). */
  const INK = "#2B1D0E";
  const MUTED = "#6B5744";
  const GRID = "#EFE2C6";
  const AXIS = "#8B7355";
  const COBALT = "#2563EB";
  const AMBER = "#FF7A1A";
  const RED = "#E11D48";

  const W = 560;
  const H = 340;
  const M = { l: 62, r: 18, t: 20, b: 50 };
  const PW = W - M.l - M.r;
  const PH = H - M.t - M.b;

  let uid = 0;

  function tr(key, vars, lang) {
    return I18N ? I18N.t(key, vars, lang) : key;
  }

  function esc(value) {
    return String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[c]);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  /* Deterministic PRNG so the same result always draws the same trace. */
  function rng(seed) {
    let s = Math.abs(Math.floor(seed * 9301 + 49297)) % 233280 || 1;
    return function () {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
  }

  function niceStep(span, count) {
    const raw = span / Math.max(1, count);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    const nice = norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10;
    return nice * mag;
  }

  function niceMax(value, count) {
    const step = niceStep(value, count);
    return Math.ceil(value / step) * step;
  }

  function makeTicks(min, max, count) {
    const step = niceStep(max - min, count);
    const start = Math.ceil(min / step - 1e-9) * step;
    const ticks = [];
    for (let v = start; v <= max + step * 1e-6; v += step) {
      ticks.push(Number(v.toFixed(10)));
    }
    return { ticks, step };
  }

  function decimalsFor(step) {
    if (step >= 1) {
      return 0;
    }
    if (step >= 0.1) {
      return 1;
    }
    return 2;
  }

  function pathFrom(points, sx, sy) {
    return points
      .map((p, i) => `${i ? "L" : "M"}${sx(p[0]).toFixed(1)} ${sy(p[1]).toFixed(1)}`)
      .join(" ");
  }

  function frame(options) {
    uid += 1;
    const id = `ccchart-${uid}`;
    const { xMin, xMax, yMin, yMax } = options;
    const sx = (v) => M.l + ((v - xMin) / (xMax - xMin)) * PW;
    const sy = (v) => M.t + PH - ((v - yMin) / (yMax - yMin)) * PH;
    const xt = makeTicks(xMin, xMax, options.xCount || 6);
    const yt = makeTicks(yMin, yMax, options.yCount || 5);
    const xd = decimalsFor(xt.step);
    const yd = decimalsFor(yt.step);

    const grid = []
      .concat(xt.ticks.map((v) => `<line x1="${sx(v).toFixed(1)}" x2="${sx(v).toFixed(1)}" y1="${M.t}" y2="${M.t + PH}" stroke="${GRID}" stroke-width="1"/>`))
      .concat(yt.ticks.map((v) => `<line x1="${M.l}" x2="${M.l + PW}" y1="${sy(v).toFixed(1)}" y2="${sy(v).toFixed(1)}" stroke="${GRID}" stroke-width="1"/>`))
      .join("");

    const labels = []
      .concat(xt.ticks.map((v) => `
        <line x1="${sx(v).toFixed(1)}" x2="${sx(v).toFixed(1)}" y1="${M.t + PH}" y2="${M.t + PH + 4}" stroke="${AXIS}"/>
        <text x="${sx(v).toFixed(1)}" y="${M.t + PH + 17}" text-anchor="middle" font-size="11" fill="${MUTED}">${v.toFixed(xd)}</text>`))
      .concat(yt.ticks.map((v) => `
        <line x1="${M.l - 4}" x2="${M.l}" y1="${sy(v).toFixed(1)}" y2="${sy(v).toFixed(1)}" stroke="${AXIS}"/>
        <text x="${M.l - 8}" y="${(sy(v) + 3.5).toFixed(1)}" text-anchor="end" font-size="11" fill="${MUTED}">${v.toFixed(yd)}</text>`))
      .join("");

    const head = `
      <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="${id}-title" preserveAspectRatio="xMidYMid meet"
        style="font-family:inherit;font-variant-numeric:tabular-nums;width:100%;height:auto;display:block">
        <title id="${id}-title">${esc(options.title || "")}</title>
        <defs><clipPath id="${id}-clip"><rect x="${M.l}" y="${M.t}" width="${PW}" height="${PH}"/></clipPath></defs>
        <rect x="${M.l}" y="${M.t}" width="${PW}" height="${PH}" fill="#FFFFFF"/>
        <g>${grid}</g>
        <rect x="${M.l}" y="${M.t}" width="${PW}" height="${PH}" fill="none" stroke="${AXIS}" stroke-width="1"/>
        <g>${labels}</g>
        <text x="${M.l + PW / 2}" y="${H - 10}" text-anchor="middle" font-size="12" font-weight="600" fill="${INK}">${esc(options.xLabel)}</text>
        <text x="16" y="${M.t + PH / 2}" text-anchor="middle" font-size="12" font-weight="600" fill="${INK}" transform="rotate(-90 16 ${M.t + PH / 2})">${esc(options.yLabel)}</text>`;

    return {
      sx,
      sy,
      clip: `url(#${id}-clip)`,
      head,
      tail: "</svg>"
    };
  }

  function legend(items, corner) {
    const lineH = 18;
    const width = 14 + Math.max.apply(null, items.map((item) => String(item.label).length)) * 7 + 34;
    const boxW = clamp(width, 110, 240);
    const boxH = items.length * lineH + 10;
    const x = corner === "left" ? M.l + 10 : M.l + PW - boxW - 10;
    const y = corner === "bottom" ? M.t + PH - boxH - 10 : M.t + 10;
    const rows = items.map((item, i) => {
      const cy = y + 14 + i * lineH;
      const marker = item.marker
        ? `<circle cx="${x + 20}" cy="${cy}" r="3" fill="#FFFFFF" stroke="${item.color}" stroke-width="1.6"/>`
        : `<line x1="${x + 10}" x2="${x + 30}" y1="${cy}" y2="${cy}" stroke="${item.color}" stroke-width="2.2" ${item.dash ? `stroke-dasharray="${item.dash}"` : ""} stroke-linecap="round"/>`;
      return `${marker}<text x="${x + 38}" y="${cy + 4}" font-size="11.5" fill="${INK}">${esc(item.label)}</text>`;
    }).join("");
    return `<g><rect x="${x}" y="${y}" width="${boxW}" height="${boxH}" rx="6" fill="#FFFFFF" fill-opacity="0.94" stroke="${GRID}"/>${rows}</g>`;
  }

  function emptyState(lang) {
    return `
      <svg class="chart-svg is-empty" viewBox="0 0 ${W} ${H}" role="img" style="width:100%;height:auto;display:block;font-family:inherit">
        <rect x="${M.l}" y="${M.t}" width="${PW}" height="${PH}" fill="#FAFAFA" stroke="${GRID}" stroke-dasharray="4 4" rx="6"/>
        <text x="${M.l + PW / 2}" y="${M.t + PH / 2}" text-anchor="middle" font-size="13" fill="${MUTED}">${esc(tr("charts.empty", null, lang))}</text>
      </svg>`;
  }

  function shortBadge(text, x, y) {
    const w = Math.max(150, String(text).length * 7.2 + 24);
    return `<g><rect x="${x}" y="${y}" width="${w}" height="24" rx="6" fill="#FEF2F2" stroke="${RED}" stroke-opacity="0.35"/>
      <text x="${x + 12}" y="${y + 16}" font-size="11.5" font-weight="600" fill="${RED}">${esc(text)}</text></g>`;
  }

  /* ------------------------------------------------------------------ */
  /* 1. First-cycle voltage profile                                      */
  /* ------------------------------------------------------------------ */

  /* NCM vs Li/Li+ quasi-equilibrium curve, s = state of charge (0..1). */
  function ncmEq(s) {
    const x = clamp(s, 0, 1);
    return 3.62 + 0.55 * x + 0.13 * Math.pow(x, 4) - 0.25 * Math.exp(-x * 25);
  }

  /* Graphite vs Li/Li+ staging curve, y = lithiation fraction in LixC6. */
  function graphiteEq(y) {
    const v = clamp(y, 0, 1);
    const sig = (z) => 1 / (1 + Math.exp(-z));
    return 0.085 +
      0.035 * sig((0.5 - v) / 0.03) +
      0.07 * sig((0.22 - v) / 0.03) +
      0.6 * Math.exp(-30 * v) -
      0.08 * Math.exp((v - 1) * 25);
  }

  function cathodeProfile(result) {
    const N = 120;
    const qd = Math.max(1, result.simulatedCapacity);
    const ce = clamp(result.coulombicEfficiency / 100, 0.5, 0.999);
    const qc = qd / ce;
    const eta = 0.01 + 0.0011 * result.resistance;
    const charge = [];
    const discharge = [];
    for (let i = 0; i <= N; i += 1) {
      const f = i / N;
      charge.push([qc * f, Math.min(4.3, ncmEq(f) + eta)]);
    }
    for (let i = 0; i <= N; i += 1) {
      const f = i / N;
      const v = ncmEq(1 - 0.96 * f) - eta - 0.55 * Math.exp((f - 1) * 16);
      discharge.push([qd * f, Math.max(3.0, v)]);
      if (v <= 3.0) {
        break;
      }
    }
    const mid = qd * 0.5;
    const vc = Math.min(4.3, ncmEq(mid / qc) + eta);
    const vd = ncmEq(1 - 0.96 * 0.5) - eta - 0.55 * Math.exp(-8);
    return { charge, discharge, qMax: Math.max(qc, result.baseCapacity), yMin: 2.8, yMax: 4.5, mid, vc, vd };
  }

  function anodeProfile(result) {
    const N = 160;
    const qDelith = Math.max(1, result.simulatedCapacity);
    const ce = clamp(result.coulombicEfficiency / 100, 0.5, 0.999);
    const qLith = qDelith / ce;
    const qIrr = qLith - qDelith;
    const seiSpan = Math.max(qLith * 0.02, qIrr * 0.65);
    const eta = 0.005 + 0.0006 * result.resistance;
    const startV = graphiteEq(0) - eta;
    const lith = [];
    const delith = [];
    for (let i = 0; i <= N; i += 1) {
      const x = qLith * (i / N);
      let v;
      if (x < seiSpan) {
        const k = x / seiSpan;
        v = 0.95 - (0.95 - startV) * k;
      } else {
        const y = (x - seiSpan) / (qLith - seiSpan);
        v = graphiteEq(y) - eta;
      }
      v += (result.ocv - 0.95) * Math.exp(-x / (qLith * 0.01));
      lith.push([x, Math.max(0.005, v)]);
    }
    for (let i = 0; i <= N; i += 1) {
      const f = i / N;
      const v = graphiteEq(1 - 0.985 * f) + eta + 0.9 * Math.exp((f - 1) * 14);
      delith.push([qDelith * f, Math.min(1.5, v)]);
      if (v >= 1.5) {
        break;
      }
    }
    const mid = qDelith * 0.62;
    const yMid = (mid - seiSpan) / (qLith - seiSpan);
    const vd = graphiteEq(yMid) - eta;
    const vc = graphiteEq(1 - 0.985 * 0.62) + eta + 0.9 * Math.exp(-0.38 * 14);
    return { charge: delith, discharge: lith, qMax: Math.max(qLith, result.baseCapacity), yMin: 0, yMax: 1.6, mid, vc, vd };
  }

  function shortProfile(result, cellType) {
    const rand = rng(result.ocv * 1000 + result.simulatedCapacity);
    const ce = clamp(result.coulombicEfficiency / 100, 0.1, 0.9);
    const qd = Math.max(2, result.simulatedCapacity);
    const qc = Math.min(result.baseCapacity * 0.9, qd / ce);
    const charge = [];
    const discharge = [];
    const N = 140;
    for (let i = 0; i <= N; i += 1) {
      const f = i / N;
      const spike = rand() > 0.93 ? rand() * 0.35 : 0;
      const v = result.ocv + 0.18 * Math.sin(f * 22) * (1 - f * 0.4) + (rand() - 0.5) * 0.14 + spike;
      charge.push([qc * f, Math.max(0.02, v)]);
    }
    for (let i = 0; i <= 60; i += 1) {
      const f = i / 60;
      const v = result.ocv * Math.exp(-f * 3.2) + (rand() - 0.5) * 0.05;
      discharge.push([qd * f, Math.max(0.01, v)]);
    }
    const yMax = cellType === "anode" ? 1.6 : 4.5;
    return { charge, discharge, qMax: result.baseCapacity * 1.05, yMin: 0, yMax };
  }

  function renderVoltageProfileSvg(result, cellType, lang) {
    if (!result) {
      return emptyState(lang);
    }
    const isAnode = (cellType || result.cellType) === "anode";
    const profile = result.isShort
      ? shortProfile(result, isAnode ? "anode" : "cathode")
      : isAnode ? anodeProfile(result) : cathodeProfile(result);

    const xMax = niceMax(profile.qMax * 1.06, 6);
    const f = frame({
      xMin: 0,
      xMax,
      yMin: profile.yMin,
      yMax: profile.yMax,
      xLabel: tr("charts.voltage.x", null, lang),
      yLabel: tr("charts.voltage.y", null, lang),
      title: tr("charts.voltage.title", null, lang),
      yCount: isAnode ? 8 : 6
    });

    const chargeLabel = tr(isAnode ? "charts.voltage.delithiation" : "charts.voltage.charge", null, lang);
    const dischargeLabel = tr(isAnode ? "charts.voltage.lithiation" : "charts.voltage.discharge", null, lang);
    const primary = result.isShort ? RED : COBALT;
    const secondary = result.isShort ? AMBER : AMBER;

    let extras = "";
    if (result.isShort && !isAnode) {
      /* Shade the expected healthy window to make the collapse obvious. */
      extras += `<rect x="${M.l}" y="${f.sy(4.3).toFixed(1)}" width="${PW}" height="${(f.sy(3.0) - f.sy(4.3)).toFixed(1)}" fill="${COBALT}" fill-opacity="0.05"/>`;
      extras += `<text x="${M.l + 10}" y="${(f.sy(4.3) + 16).toFixed(1)}" font-size="11" fill="${MUTED}">3.0–4.3 V</text>`;
    }

    let annotation = "";
    if (!result.isShort && profile.mid != null) {
      const x = f.sx(profile.mid);
      const y1 = f.sy(profile.vc);
      const y2 = f.sy(profile.vd);
      const gap = Math.abs(profile.vc - profile.vd);
      annotation = `
        <line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${y1.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${INK}" stroke-width="1" stroke-dasharray="2 3"/>
        <line x1="${(x - 4).toFixed(1)}" x2="${(x + 4).toFixed(1)}" y1="${y1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${INK}"/>
        <line x1="${(x - 4).toFixed(1)}" x2="${(x + 4).toFixed(1)}" y1="${y2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${INK}"/>
        <text x="${(x + 8).toFixed(1)}" y="${((y1 + y2) / 2 + 4).toFixed(1)}" font-size="11" fill="${INK}">${esc(tr("charts.voltage.polarization", { v: gap.toFixed(isAnode ? 3 : 2) }, lang))}</text>`;
    }

    const series = `
      <g clip-path="${f.clip}">
        ${extras}
        <path d="${pathFrom(profile.charge, f.sx, f.sy)}" fill="none" stroke="${primary}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="${pathFrom(profile.discharge, f.sx, f.sy)}" fill="none" stroke="${secondary}" stroke-width="2.2" stroke-linejoin="round"/>
      </g>`;

    const badge = result.isShort ? shortBadge(tr("charts.shortNote", null, lang), M.l + 10, M.t + 10) : "";
    const leg = legend([
      { label: chargeLabel, color: primary },
      { label: dischargeLabel, color: secondary }
    ], isAnode && !result.isShort ? "right" : "right");

    return f.head + series + annotation + badge + leg + f.tail;
  }

  /* ------------------------------------------------------------------ */
  /* 2. 100-cycle capacity retention                                      */
  /* ------------------------------------------------------------------ */

  function retentionCurve(result) {
    const factors = result.factors || {};
    const moisture = factors.moisture == null ? 85 : factors.moisture;
    const contamination = factors.contamination == null ? 85 : factors.contamination;
    const press = factors.press == null ? 85 : factors.press;
    const fade = clamp(100 - result.retention, 0, 100);
    let early = 0.15 + ((100 - moisture) / 100) * 0.35;
    let accel = ((100 - press) / 100) * 0.5 + ((100 - contamination) / 100) * 0.3;
    if (result.isShort) {
      early = 0.82;
      accel = 0.08;
    }
    early = clamp(early, 0.05, 0.85);
    accel = clamp(accel, 0, 0.6);
    let linear = 1 - early - accel;
    if (linear < 0.1) {
      const scale = 0.9 / (early + accel);
      early *= scale;
      accel *= scale;
      linear = 0.1;
    }
    const tau = result.isShort ? 2.5 : 8;
    const norm = 1 - Math.exp(-99 / tau);
    const rand = rng(result.retention * 31 + result.resistance);
    const points = [];
    for (let n = 1; n <= 100; n += 1) {
      const u = (n - 1) / 99;
      const loss = fade * (early * (1 - Math.exp(-(n - 1) / tau)) / norm + linear * u + accel * Math.pow(u, 2.5));
      const noise = n === 1 ? 0 : (rand() - 0.5) * (result.isShort ? 1.6 : 0.45);
      points.push([n, clamp(100 - loss + noise, 0, 101)]);
    }
    points[points.length - 1][1] = result.retention;
    return points;
  }

  function renderCycleRetentionSvg(result, lang) {
    if (!result) {
      return emptyState(lang);
    }
    const points = retentionCurve(result);
    const minV = Math.min.apply(null, points.map((p) => p[1]));
    const yMin = result.isShort ? 0 : Math.min(70, Math.floor((minV - 4) / 5) * 5);
    const f = frame({
      xMin: 0,
      xMax: 100,
      yMin,
      yMax: 102,
      xLabel: tr("charts.retention.x", null, lang),
      yLabel: tr("charts.retention.y", null, lang),
      title: tr("charts.retention.title", null, lang),
      xCount: 5,
      yCount: 6
    });
    const color = result.isShort ? RED : COBALT;
    const eolY = f.sy(80);
    let eolMarker = "";
    const crossing = points.find((p) => p[1] < 80);
    if (crossing) {
      const cx = f.sx(crossing[0]);
      const cy = f.sy(crossing[1]);
      eolMarker = `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="#FFFFFF" stroke="${RED}" stroke-width="2"/>
        <text x="${(cx + 8).toFixed(1)}" y="${(cy + 16).toFixed(1)}" font-size="11" fill="${RED}">n = ${crossing[0]}</text>`;
    }
    const last = points[points.length - 1];
    const endLabel = `<text x="${(f.sx(last[0]) - 6).toFixed(1)}" y="${(f.sy(last[1]) - 8).toFixed(1)}" text-anchor="end" font-size="11" font-weight="600" fill="${color}">${last[1]}%</text>`;

    const body = `
      <line x1="${M.l}" x2="${M.l + PW}" y1="${eolY.toFixed(1)}" y2="${eolY.toFixed(1)}" stroke="${AMBER}" stroke-width="1.4" stroke-dasharray="6 5"/>
      <g clip-path="${f.clip}">
        <path d="${pathFrom(points, f.sx, f.sy)} L${f.sx(100).toFixed(1)} ${f.sy(yMin).toFixed(1)} L${f.sx(1).toFixed(1)} ${f.sy(yMin).toFixed(1)} Z" fill="${color}" fill-opacity="0.06"/>
        <path d="${pathFrom(points, f.sx, f.sy)}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round"/>
      </g>
      ${eolMarker}${endLabel}`;

    const badge = result.isShort ? shortBadge(tr("charts.shortNote", null, lang), M.l + 10, M.t + PH - 34) : "";
    const leg = legend([
      { label: tr("charts.retention.series", null, lang), color },
      { label: tr("charts.retention.eol", null, lang), color: AMBER, dash: "6 5" }
    ], "right");
    return f.head + body + badge + leg + f.tail;
  }

  /* ------------------------------------------------------------------ */
  /* 3. EIS Nyquist plot (Randles: Rs + CPE || (Rct + Warburg))           */
  /* ------------------------------------------------------------------ */

  const cx = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1]],
    inv: (a) => {
      const d = a[0] * a[0] + a[1] * a[1];
      return [a[0] / d, -a[1] / d];
    }
  };

  function nyquistPoints(result) {
    const factors = result.factors || {};
    const rs = result.rs;
    const rct = result.rct;
    const alpha = 0.82;
    const q = 2.2e-5;
    const sigma = 5 + (100 - (factors.electrolyte == null ? 85 : factors.electrolyte)) * 0.22 + (100 - (factors.moisture == null ? 85 : factors.moisture)) * 0.08;
    const points = [];
    for (let logF = 5; logF >= -2.0001; logF -= 1 / 10) {
      const w = 2 * Math.PI * Math.pow(10, logF);
      const cpe = [q * Math.pow(w, alpha) * Math.cos((alpha * Math.PI) / 2), q * Math.pow(w, alpha) * Math.sin((alpha * Math.PI) / 2)];
      const zw = [sigma / Math.sqrt(w), -sigma / Math.sqrt(w)];
      const branch = cx.inv(cx.add(cpe, cx.inv([rct + zw[0], zw[1]])));
      points.push([rs + branch[0], -branch[1]]);
    }
    return points;
  }

  function renderNyquistSvg(result, lang) {
    if (!result) {
      return emptyState(lang);
    }
    const aspect = PH / PW;

    if (result.isShort) {
      const rShort = result.shortResistance || 3;
      const rand = rng(rShort * 100);
      const pts = [];
      for (let i = 0; i < 36; i += 1) {
        pts.push([rShort + (rand() - 0.5) * 0.5, Math.abs((rand() - 0.5) * 0.35)]);
      }
      const xMax = niceMax(Math.max(12, rShort * 3), 6);
      const f = frame({
        xMin: 0,
        xMax,
        yMin: 0,
        yMax: Number((xMax * aspect).toFixed(2)),
        xLabel: tr("charts.nyquist.x", null, lang),
        yLabel: tr("charts.nyquist.y", null, lang),
        title: tr("charts.nyquist.title", null, lang)
      });
      const dots = pts.map((p) => `<circle cx="${f.sx(p[0]).toFixed(1)}" cy="${f.sy(p[1]).toFixed(1)}" r="2.6" fill="#FFFFFF" stroke="${RED}" stroke-width="1.4"/>`).join("");
      const label = `<text x="${(f.sx(rShort) + 8).toFixed(1)}" y="${(f.sy(0) - 14).toFixed(1)}" font-size="11" fill="${RED}">R ≈ ${rShort.toFixed(1)} Ω</text>`;
      const badge = shortBadge(tr("charts.shortNote", null, lang), M.l + 10, M.t + 10);
      const leg = legend([{ label: tr("charts.nyquist.shortSeries", null, lang), color: RED, marker: true }], "right");
      return f.head + `<g clip-path="${f.clip}">${dots}</g>` + label + badge + leg + f.tail;
    }

    const pts = nyquistPoints(result);
    const maxRe = Math.max.apply(null, pts.map((p) => p[0]));
    const maxIm = Math.max.apply(null, pts.map((p) => p[1]));
    /* Equal-aspect axes (Nyquist convention). */
    let xMax = niceMax(Math.max(maxRe * 1.06, (maxIm * 1.1) / aspect), 6);
    const yMax = Number((xMax * aspect).toFixed(2));
    const f = frame({
      xMin: 0,
      xMax,
      yMin: 0,
      yMax,
      xLabel: tr("charts.nyquist.x", null, lang),
      yLabel: tr("charts.nyquist.y", null, lang),
      title: tr("charts.nyquist.title", null, lang)
    });

    const markers = pts
      .filter((p, i) => i % 3 === 0)
      .map((p) => `<circle cx="${f.sx(p[0]).toFixed(1)}" cy="${f.sy(p[1]).toFixed(1)}" r="2.4" fill="#FFFFFF" stroke="${COBALT}" stroke-width="1.3"/>`)
      .join("");

    const x0 = f.sx(result.rs);
    const x1 = f.sx(result.rs + result.rct);
    const base = f.sy(0);
    const annotations = `
      <line x1="${x0.toFixed(1)}" x2="${x0.toFixed(1)}" y1="${base.toFixed(1)}" y2="${(base - 18).toFixed(1)}" stroke="${INK}" stroke-width="1"/>
      <line x1="${x1.toFixed(1)}" x2="${x1.toFixed(1)}" y1="${base.toFixed(1)}" y2="${(base - 18).toFixed(1)}" stroke="${INK}" stroke-width="1"/>
      <line x1="${x0.toFixed(1)}" x2="${x1.toFixed(1)}" y1="${(base - 12).toFixed(1)}" y2="${(base - 12).toFixed(1)}" stroke="${INK}" stroke-width="1" stroke-dasharray="2 3"/>
      <text x="${(x0 + 3).toFixed(1)}" y="${(base - 22).toFixed(1)}" font-size="11" fill="${INK}">R_s ${result.rs.toFixed(1)}</text>
      <text x="${((x0 + x1) / 2).toFixed(1)}" y="${(base - 16).toFixed(1)}" text-anchor="middle" font-size="11" fill="${AMBER}">R_ct ${result.rct.toFixed(1)} Ω</text>`;

    const body = `
      <g clip-path="${f.clip}">
        <path d="${pathFrom(pts, f.sx, f.sy)}" fill="none" stroke="${COBALT}" stroke-width="2" stroke-linejoin="round"/>
        ${markers}
      </g>
      ${annotations}`;

    const leg = legend([{ label: tr("charts.nyquist.series", null, lang), color: COBALT, marker: true }], "left");
    return f.head + body + leg + f.tail;
  }

  window.COIN_CELL_CHARTS = {
    renderVoltageProfileSvg,
    renderCycleRetentionSvg,
    renderNyquistSvg,
    _internals: { ncmEq, graphiteEq, nyquistPoints, retentionCurve }
  };
})();
