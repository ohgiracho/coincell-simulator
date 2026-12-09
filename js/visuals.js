(function () {
  /* ------------------------------------------------------------------ */
  /* CR2032 coin-cell visuals                                            */
  /*   renderPart(partKey, cellType, variant)  -> 140×100 icon SVG       */
  /*   renderLayer(partKey, cellType, label, offset) -> legacy stack row */
  /*   renderCrossSection(layers, cellType, options) -> figure HTML      */
  /* ------------------------------------------------------------------ */

  const INK = "#27272A";
  const STEEL_DARK = "#3F474E";
  const STEEL = "#AEB6BD";
  const STEEL_LIGHT = "#E4E8EB";
  const COBALT = "#2563EB";
  const TEAL = "#14B8A6";
  const AMBER = "#D97706";
  const RED = "#DC2626";

  let uid = 0;

  function nextId(prefix) {
    uid += 1;
    return `${prefix}-${uid}`;
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;"
    })[c]);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function n1(value) {
    return Number(value).toFixed(1);
  }

  /* ================================================================== */
  /* 1. Part icons (viewBox 0 0 140 100)                                 */
  /* ================================================================== */

  function iconSvg(partKey, variant, body) {
    const v = variant || "tray";
    return `<svg class="part-svg part-svg-${partKey} part-svg-${v}" viewBox="0 0 140 100" aria-hidden="true" focusable="false">${body}</svg>`;
  }

  function steelDefs(id) {
    return `<defs>
      <linearGradient id="${id}-steel" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#7C858C"/>
        <stop offset="0.35" stop-color="#F4F6F7"/>
        <stop offset="0.7" stop-color="#B3BCC2"/>
        <stop offset="1" stop-color="#5E676E"/>
      </linearGradient>
      <radialGradient id="${id}-well" cx="48%" cy="40%" r="60%">
        <stop offset="0" stop-color="#F8FAFB"/>
        <stop offset="0.6" stop-color="#CBD2D6"/>
        <stop offset="1" stop-color="#6B757C"/>
      </radialGradient>
    </defs>`;
  }

  /* Lithium-metal sheen (warm silver / champagne, as freshly rolled Li looks under box lighting). */
  function liDefs(id) {
    return `<defs>
      <linearGradient id="${id}-li" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#CFC6AE"/>
        <stop offset="0.38" stop-color="#F6F1E2"/>
        <stop offset="0.72" stop-color="#D8CFB8"/>
        <stop offset="1" stop-color="#A99F86"/>
      </linearGradient>
    </defs>`;
  }

  function shadow(cy, rx, ry) {
    return `<ellipse cx="70" cy="${cy}" rx="${rx}" ry="${ry}" fill="#18181B" opacity="0.12"/>`;
  }

  /* ---- Comic sticker-art helpers (v3 cleanup icons + mascot) ---- */
  const COMIC_INK = "#2B1D0E";
  const MINT = "#22C59E";
  const SUN = "#FFD84D";
  const TANGERINE = "#FF7A1A";
  const GLOVE = "#3F3F46";

  /* Angle in degrees measured clockwise from 12 o'clock. */
  function polar(cx, cy, r, deg) {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + r * Math.sin(rad), y: cy - r * Math.cos(rad) };
  }

  function arcPath(cx, cy, r, a0, a1) {
    const s = polar(cx, cy, r, a0);
    const e = polar(cx, cy, r, a1);
    return `M${n1(s.x)} ${n1(s.y)}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${n1(e.x)} ${n1(e.y)}`;
  }

  function starPath(cx, cy, outer, inner, points) {
    const n = points || 5;
    const pts = [];
    for (let i = 0; i < n * 2; i += 1) {
      const p = polar(cx, cy, i % 2 === 0 ? outer : inner, (180 / n) * i);
      pts.push(`${n1(p.x)} ${n1(p.y)}`);
    }
    return `M${pts.join("L")}Z`;
  }

  function sparkle(cx, cy, r, fill) {
    return `<path d="${starPath(cx, cy, r, r * 0.34, 4)}" fill="${fill}" stroke="${COMIC_INK}" stroke-width="1.5" stroke-linejoin="round"/>`;
  }

  /* Chunky butyl glovebox glove (local box ≈ -3..38 × 4..58). */
  function comicGlove(transform) {
    return `<g transform="${transform}" fill="${GLOVE}" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round">
      <rect x="8" y="8" width="7.5" height="24" rx="3.75"/>
      <rect x="15.5" y="4" width="7.5" height="26" rx="3.75"/>
      <rect x="23" y="6" width="7.5" height="24" rx="3.75"/>
      <rect x="30.5" y="12" width="7" height="20" rx="3.5"/>
      <rect x="-1" y="26" width="8.5" height="18" rx="4.25" transform="rotate(-32 3 35)"/>
      <rect x="6" y="22" width="32" height="24" rx="8"/>
      <rect x="8" y="44" width="28" height="14" rx="3" fill="#27272A"/>
      <path d="M12 28q5-3 10 0" fill="none" stroke="#71717A" stroke-width="2" stroke-linecap="round"/>
      <path d="M11 49h22" fill="none" stroke="#52525B" stroke-width="1.5"/>
    </g>`;
  }

  function renderPart(partKey, cellType, variant) {
    const id = nextId(`pv-${partKey}`);
    const isAnode = cellType === "anode";

    switch (partKey) {
      case "bottomCap":
        return iconSvg(partKey, variant, `${steelDefs(id)}
          ${shadow(62, 54, 18)}
          <path d="M14 46v10c0 15 25 25 56 25s56-10 56-25V46" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="2"/>
          <ellipse cx="70" cy="46" rx="56" ry="25" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="2"/>
          <ellipse cx="70" cy="47" rx="46" ry="19" fill="url(#${id}-well)" stroke="#8A949A" stroke-width="1.5"/>
          <ellipse cx="62" cy="43" rx="20" ry="6" fill="#FFFFFF" opacity="0.55"/>`);

      case "topCap":
        return iconSvg(partKey, variant, `${steelDefs(id)}
          ${shadow(64, 50, 16)}
          <path d="M22 44v12c0 13 21 22 48 22s48-9 48-22V44" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="2"/>
          <ellipse cx="70" cy="44" rx="48" ry="21" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="2"/>
          <ellipse cx="70" cy="42" rx="30" ry="12" fill="#F1F4F5" stroke="#9AA3A9" stroke-width="1.2"/>
          <path d="M70 34v16M62 42h16" stroke="${STEEL_DARK}" stroke-width="3" stroke-linecap="round"/>`);

      case "electrode": {
        const foil = isAnode ? "#B45309" : "#94A3B8";
        const coat = isAnode ? "#18181B" : "#27272A";
        return iconSvg(partKey, variant, `
          ${shadow(62, 46, 15)}
          <path d="M24 48v6c0 11 21 19 46 19s46-8 46-19v-6" fill="${foil}" stroke="#3F3F46" stroke-width="1.5"/>
          <ellipse cx="70" cy="48" rx="46" ry="18" fill="${coat}" stroke="#3F3F46" stroke-width="1.5"/>
          <g fill="#71717A" opacity="0.55">
            <circle cx="50" cy="44" r="1.6"/><circle cx="64" cy="51" r="1.3"/><circle cx="82" cy="45" r="1.5"/>
            <circle cx="92" cy="52" r="1.2"/><circle cx="58" cy="40" r="1.1"/><circle cx="76" cy="55" r="1.2"/>
          </g>
          <ellipse cx="62" cy="44" rx="18" ry="5" fill="#FFFFFF" opacity="0.08"/>`);
      }

      case "electrolyte":
        return iconSvg(partKey, variant, `
          <rect x="44" y="8" width="26" height="9" rx="3" fill="#52525B"/>
          <rect x="52" y="16" width="10" height="8" fill="#71717A"/>
          <rect x="48" y="23" width="18" height="38" rx="5" fill="#F4F4F5" stroke="#52525B" stroke-width="2"/>
          <rect x="51" y="40" width="12" height="18" rx="3" fill="${COBALT}" opacity="0.75"/>
          <path d="M53 61h8l-3 24h-2z" fill="#E4E4E7" stroke="#52525B" stroke-width="1.5"/>
          <path d="M96 40c-8 11-13 19-13 27a13 13 0 0 0 26 0c0-8-5-16-13-27z" fill="${TEAL}" fill-opacity="0.85" stroke="#0F766E" stroke-width="2"/>
          <path d="M89 68a7 7 0 0 0 7 7" fill="none" stroke="#CCFBF1" stroke-width="2.5" stroke-linecap="round"/>`);

      case "separator":
        return iconSvg(partKey, variant, `
          <defs><pattern id="${id}-pore" width="7" height="5" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="0.9" fill="#94A3B8" opacity="0.55"/>
          </pattern></defs>
          ${shadow(60, 52, 15)}
          <ellipse cx="70" cy="50" rx="56" ry="22" fill="#FAFAFA" stroke="#A1A1AA" stroke-width="1.5"/>
          <ellipse cx="70" cy="50" rx="56" ry="22" fill="url(#${id}-pore)"/>
          <ellipse cx="70" cy="50" rx="40" ry="14" fill="none" stroke="#E4E4E7" stroke-width="1.5"/>`);

      case "largeGlassFilter":
      case "smallGlassFilter": {
        const small = partKey === "smallGlassFilter";
        const rx = small ? 42 : 54;
        const ry = small ? 17 : 22;
        const fill = small ? "#F7F3E8" : "#F1F5F9";
        const tag = small ? "16Φ" : "18Φ";
        return iconSvg(partKey, variant, `
          <defs><pattern id="${id}-fiber" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(28)">
            <path d="M0 3h10M0 8h10" stroke="#94A3B8" stroke-width="0.7" opacity="0.6"/>
          </pattern></defs>
          ${shadow(62, rx - 2, ry - 6)}
          <path d="M${70 - rx} 48v7c0 ${ry * 0.6} ${rx * 0.45} ${ry} ${rx} ${ry}s${rx} ${-ry * 0.4} ${rx} ${-ry}v-7" fill="#E2E8F0" stroke="#94A3B8" stroke-width="1.5"/>
          <ellipse cx="70" cy="48" rx="${rx}" ry="${ry}" fill="${fill}" stroke="#94A3B8" stroke-width="1.5"/>
          <ellipse cx="70" cy="48" rx="${rx}" ry="${ry}" fill="url(#${id}-fiber)"/>
          <text x="70" y="52" text-anchor="middle" font-size="12" font-weight="700" fill="#475569" font-family="inherit">${tag}</text>`);
      }

      case "gasket":
        return iconSvg(partKey, variant, `
          ${shadow(62, 54, 16)}
          <path d="M70 26c31 0 54 10 54 22v8c0 12-23 22-54 22s-54-10-54-22v-8c0-12 23-22 54-22zm0 10c-22 0-38 6-38 12s16 12 38 12 38-6 38-12-16-12-38-12z"
            fill="#E2E8F0" fill-opacity="0.85" stroke="#64748B" stroke-width="1.5" fill-rule="evenodd"/>
          <ellipse cx="70" cy="48" rx="46" ry="17" fill="none" stroke="#94A3B8" stroke-width="1.2" stroke-dasharray="3 3"/>
          <path d="M20 52c8 14 92 14 100 0" fill="none" stroke="#FFFFFF" stroke-width="2" opacity="0.7"/>`);

      case "lithiumAttach":
        /* Rolled Li metal covers the full spacer face edge-to-edge (same rx/ry as the disk). */
        return iconSvg(partKey, variant, `${steelDefs(id)}${liDefs(id)}
          ${shadow(70, 52, 14)}
          <path d="M20 60v6c0 11 22 19 50 19s50-8 50-19v-6" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="1.5"/>
          <ellipse cx="70" cy="60" rx="50" ry="19" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="1.5"/>
          <ellipse cx="70" cy="58" rx="50" ry="19" fill="url(#${id}-li)" stroke="#8B8370" stroke-width="1.2"/>
          <ellipse cx="70" cy="58" rx="47.5" ry="17" fill="none" stroke="#FFFFFF" stroke-width="1" opacity="0.55"/>
          <path d="M36 58c11 5 22-3 34 2s22 3 34-2" fill="none" stroke="#FFFFFF" stroke-width="1.4" opacity="0.75"/>
          <rect x="30" y="14" width="80" height="14" rx="7" fill="#52525B"/>
          <rect x="36" y="17" width="68" height="8" rx="4" fill="#A1A1AA"/>
          <path d="M70 28v10" stroke="#52525B" stroke-width="3" stroke-linecap="round"/>
          <path d="M48 38l-6 6M92 38l6 6" stroke="${COBALT}" stroke-width="2" stroke-linecap="round"/>`);

      case "lithiumDisk":
        /* Spacer disk (steel, top) with the Li layer underneath covering the full disk radius. */
        return iconSvg(partKey, variant, `${steelDefs(id)}${liDefs(id)}
          ${shadow(68, 52, 15)}
          <path d="M18 50v7c0 12 23 20 52 20s52-8 52-20v-7" fill="url(#${id}-li)" stroke="#8B8370" stroke-width="1.2"/>
          <path d="M19.5 58c4 10 25 17 50.5 17s46.5-7 50.5-17" fill="none" stroke="#FFFFFF" stroke-width="1" opacity="0.6"/>
          <path d="M18 44v6c0 12 23 20 52 20s52-8 52-20v-6" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="1.5"/>
          <ellipse cx="70" cy="44" rx="52" ry="20" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="1.5"/>
          <text x="70" y="48" text-anchor="middle" font-size="11" font-weight="700" fill="#3F3F46" font-family="inherit">Li ↓</text>`);

      case "hexaneClean":
        /* PE wash bottle (hexane) with angled spout + folded Kimtech wipe and a clean sparkle cue. */
        return iconSvg(partKey, variant, `
          ${shadow(88, 54, 6)}
          <path d="M39 30V19c0-4 2-6 6-6h3l17 6" fill="none" stroke="#64748B" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M65 19l3 1.2" stroke="#334155" stroke-width="3" stroke-linecap="round"/>
          <circle cx="71" cy="22" r="1.4" fill="${TEAL}" opacity="0.85"/>
          <rect x="32" y="28" width="15" height="8" rx="2" fill="#475569"/>
          <path d="M26 44c0-5 4-8 9-8h9c5 0 9 3 9 8v38c0 4-3 6-7 6H33c-4 0-7-2-7-6z" fill="#F8FAFC" fill-opacity="0.92" stroke="#64748B" stroke-width="2"/>
          <path d="M28 60h23v21c0 3-2 5-5 5H33c-3 0-5-2-5-5z" fill="#BAE6FD" fill-opacity="0.7"/>
          <rect x="30" y="47" width="19" height="9" rx="1.5" fill="#FFFFFF" stroke="#94A3B8" stroke-width="0.8"/>
          <text x="39.5" y="54" text-anchor="middle" font-size="6.5" font-weight="700" fill="#334155" font-family="inherit">HEX</text>
          <path d="M30 64v16" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
          <path d="M70 58l30-10 26 10-30 12z" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M70 58v20l26 10V70z" fill="#F1F5F9" stroke="#94A3B8" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M96 70v18l30-10V58z" fill="#E2E8F0" stroke="#94A3B8" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M83 53l26 10" stroke="#CBD5E1" stroke-width="1" stroke-dasharray="2 2"/>
          <path d="M78 66c4 2 8 3 12 4" stroke="#7DD3FC" stroke-width="2" stroke-linecap="round" opacity="0.8"/>
          <path d="M114 24l2.2 6.3 6.3 2.2-6.3 2.2-2.2 6.3-2.2-6.3-6.3-2.2 6.3-2.2z" fill="${TEAL}"/>
          <path d="M100 36l1.2 3.3 3.3 1.2-3.3 1.2-1.2 3.3-1.2-3.3-3.3-1.2 3.3-1.2z" fill="${COBALT}" opacity="0.8"/>
          <circle cx="124" cy="44" r="1.6" fill="${TEAL}" opacity="0.7"/>`);

      case "spring":
        return iconSvg(partKey, variant, `${steelDefs(id)}
          ${shadow(64, 50, 14)}
          <ellipse cx="70" cy="50" rx="50" ry="19" fill="none" stroke="url(#${id}-steel)" stroke-width="9"/>
          <ellipse cx="70" cy="50" rx="50" ry="19" fill="none" stroke="${STEEL_DARK}" stroke-width="1.2"/>
          <ellipse cx="70" cy="50" rx="41" ry="14" fill="none" stroke="${STEEL_DARK}" stroke-width="1.2"/>
          <path d="M20 50c8-8 16 8 25 0s17 8 25 0 17 8 25 0 17 8 25 0" fill="none" stroke="#FFFFFF" stroke-width="1.6" opacity="0.8"/>`);

      case "press":
        return iconSvg(partKey, variant, `${steelDefs(id)}
          <rect x="38" y="6" width="64" height="20" rx="3" fill="#52525B" stroke="#27272A" stroke-width="1.5"/>
          <rect x="62" y="26" width="16" height="14" fill="#71717A"/>
          <path d="M40 40h60v10H86l-4 8H58l-4-8H40z" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="1.5"/>
          <path d="M44 74v4c0 6 12 10 26 10s26-4 26-10v-4" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="1.5"/>
          <ellipse cx="70" cy="74" rx="26" ry="9" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="1.5"/>
          <path d="M70 58v8M66 62l4 4 4-4" fill="none" stroke="${COBALT}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`);

      case "pressClean":
        return iconSvg(partKey, variant, `${steelDefs(id)}
          <ellipse cx="64" cy="90" rx="46" ry="5" fill="#18181B" opacity="0.12"/>
          <path d="M32 62v6c0 8 15 13 32 13s32-5 32-13v-6" fill="url(#${id}-steel)" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <ellipse cx="64" cy="62" rx="32" ry="11" fill="url(#${id}-steel)" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <circle cx="52" cy="60" r="3.4" fill="#38BDF8" stroke="${COMIC_INK}" stroke-width="1.3"/>
          <circle cx="72" cy="64" r="3" fill="#38BDF8" stroke="${COMIC_INK}" stroke-width="1.3"/>
          <path d="M72 34l28-10 22 10-28 12z" fill="#FFFFFF" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M72 34v12l22 10V46z" fill="#F1F5F9" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M94 46v10l28-12V34z" fill="#E2E8F0" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M84 41c4 2 8 3 12 3" stroke="#7DD3FC" stroke-width="2.5" stroke-linecap="round"/>
          ${sparkle(34, 34, 7.5, SUN)}
          ${sparkle(114, 16, 6, MINT)}`);

      case "wasteKill":
        return iconSvg(partKey, variant, `
          <path d="M40 12h60l-6 72c-1 6-47 6-48 0z" fill="#F8FAFC" stroke="#64748B" stroke-width="2"/>
          <path d="M44 46c13 5 39-5 52 0l-3 36c-1 4-45 4-46 0z" fill="${TEAL}" fill-opacity="0.55"/>
          <ellipse cx="70" cy="46" rx="26" ry="4" fill="#CCFBF1" opacity="0.8"/>
          <g fill="#D4D4D8" stroke="#52525B" stroke-width="1.2">
            <rect x="54" y="58" width="12" height="6" rx="2" transform="rotate(-14 60 61)"/>
            <rect x="74" y="66" width="13" height="6" rx="2" transform="rotate(12 80 69)"/>
          </g>
          <g fill="#FFFFFF" opacity="0.85"><circle cx="62" cy="52" r="1.6"/><circle cx="80" cy="56" r="1.3"/><circle cx="70" cy="62" r="1.1"/></g>
          <path d="M44 24h52" stroke="#64748B" stroke-width="2.5" stroke-linecap="round"/>`);

      case "glovePutIn":
        return iconSvg(partKey, variant, `
          <ellipse cx="70" cy="93" rx="54" ry="4" fill="#18181B" opacity="0.12"/>
          ${comicGlove("translate(10 32)")}
          ${comicGlove("translate(130 32) scale(-1 1)")}
          <path d="M56 14v18h-8l12 13 12-13h-8V14z" fill="${TANGERINE}" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <circle cx="110" cy="24" r="14" fill="#FFFDF7" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <path d="M110 24l7-6" stroke="#DC2626" stroke-width="2.4" stroke-linecap="round"/>
          <circle cx="110" cy="24" r="2.2" fill="${COMIC_INK}"/>
          <text x="110" y="34" text-anchor="middle" font-size="6" font-weight="800" fill="${COMIC_INK}" font-family="inherit">mbar</text>`);

      case "gloveHexane":
        return iconSvg(partKey, variant, `
          <ellipse cx="70" cy="93" rx="54" ry="4" fill="#18181B" opacity="0.12"/>
          ${comicGlove("translate(12 30)")}
          <path d="M68 15V9h9" fill="none" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
          <rect x="62" y="14" width="12" height="7" rx="2" fill="#475569" stroke="${COMIC_INK}" stroke-width="2"/>
          <rect x="57" y="20" width="22" height="28" rx="6" fill="#BAE6FD" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <rect x="61" y="27" width="14" height="8" rx="1.5" fill="#FFFFFF" stroke="${COMIC_INK}" stroke-width="1.2"/>
          <text x="68" y="33.3" text-anchor="middle" font-size="6" font-weight="800" fill="${COMIC_INK}" font-family="inherit">HEX</text>
          <path d="M74 62l26-10 22 10-26 12z" fill="#FFFFFF" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M74 62v12l22 10V74z" fill="#F1F5F9" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M96 74v10l26-12V62z" fill="#E2E8F0" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          ${sparkle(106, 22, 8, SUN)}
          ${sparkle(116, 44, 5, MINT)}`);

      case "chamberUnload":
        return iconSvg(partKey, variant, `
          <ellipse cx="70" cy="92" rx="54" ry="4" fill="#18181B" opacity="0.12"/>
          <rect x="14" y="22" width="44" height="58" rx="7" fill="#CBD5E1" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <rect x="20" y="28" width="32" height="46" rx="4" fill="#F1F5F9" stroke="${COMIC_INK}" stroke-width="2"/>
          <path d="M58 22l12-6v70l-12-6z" fill="#64748B" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <rect x="76" y="42" width="48" height="28" rx="6" fill="#FEF3C7" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <rect x="82" y="34" width="16" height="16" rx="4" fill="#FDE68A" stroke="${COMIC_INK}" stroke-width="2"/>
          <rect x="85" y="30" width="10" height="5" rx="2" fill="#F59E0B" stroke="${COMIC_INK}" stroke-width="1.5"/>
          <path d="M44 56h28m-8-7l8 7-8 7" fill="none" stroke="${MINT}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
          ${sparkle(114, 24, 7, SUN)}`);

      case "benchSetup":
        return iconSvg(partKey, variant, `
          <ellipse cx="70" cy="92" rx="58" ry="4" fill="#18181B" opacity="0.12"/>
          <path d="M10 66l24-30h72l24 30z" fill="#E2E8F0" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M10 66h120v12H10z" fill="#CBD5E1" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M24 58l14-14M52 60l10-18M94 42l14 16" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" opacity="0.85"/>
          <rect x="44" y="34" width="52" height="24" rx="4" fill="#FFFDF7" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <text x="70" y="50" text-anchor="middle" font-size="9" font-weight="800" fill="${COMIC_INK}" font-family="inherit">Li Plate</text>
          ${sparkle(106, 20, 7, SUN)}
          ${sparkle(28, 26, 5, MINT)}`);

      case "metalRollPunch":
        return iconSvg(partKey, variant, `${liDefs(id)}
          <ellipse cx="70" cy="92" rx="54" ry="4" fill="#18181B" opacity="0.12"/>
          <rect x="20" y="32" width="100" height="52" rx="10" fill="#E0F2FE" fill-opacity="0.7" stroke="${COMIC_INK}" stroke-width="2.5" stroke-dasharray="4 3"/>
          <rect x="34" y="48" width="72" height="22" rx="4" fill="url(#${id}-li)" stroke="${COMIC_INK}" stroke-width="2"/>
          <circle cx="88" cy="59" r="8" fill="#FFFDF7" stroke="${COMIC_INK}" stroke-width="2"/>
          <rect x="36" y="14" width="52" height="14" rx="7" fill="#52525B" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <path d="M62 28v18" stroke="${COMIC_INK}" stroke-width="3" stroke-linecap="round"/>
          <path d="M88 16v28" stroke="${TANGERINE}" stroke-width="4" stroke-linecap="round"/>
          <path d="M83 39l5 6 5-6" fill="none" stroke="${COMIC_INK}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`);

      case "insideClean":
        return iconSvg(partKey, variant, `
          <ellipse cx="70" cy="92" rx="54" ry="4" fill="#18181B" opacity="0.12"/>
          <rect x="16" y="56" width="54" height="26" rx="4" fill="#FFFDF7" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <text x="43" y="72.5" text-anchor="middle" font-size="8.5" font-weight="800" fill="${COMIC_INK}" font-family="inherit">Li Plate</text>
          <path d="M82 28V20h8" fill="none" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linecap="round"/>
          <rect x="76" y="27" width="12" height="7" rx="2" fill="#475569" stroke="${COMIC_INK}" stroke-width="2"/>
          <rect x="71" y="33" width="22" height="28" rx="6" fill="#BAE6FD" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <text x="82" y="50" text-anchor="middle" font-size="6.5" font-weight="800" fill="${COMIC_INK}" font-family="inherit">HEX</text>
          ${comicGlove("translate(84 40) scale(0.85)")}
          ${sparkle(30, 32, 8, SUN)}
          ${sparkle(56, 40, 5.5, MINT)}`);

      case "gloveTakeOut":
        return iconSvg(partKey, variant, `
          <ellipse cx="70" cy="93" rx="54" ry="4" fill="#18181B" opacity="0.12"/>
          ${comicGlove("translate(10 34)")}
          ${comicGlove("translate(130 34) scale(-1 1)")}
          <path d="M62 44V26h-8l12-13 12 13h-8v18z" fill="#38BDF8" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <rect x="94" y="12" width="34" height="18" rx="9" fill="${MINT}" stroke="${COMIC_INK}" stroke-width="2.2"/>
          <text x="111" y="24" text-anchor="middle" font-size="8.5" font-weight="800" fill="#FFFFFF" font-family="inherit">Ar+</text>`);

      case "gloveEthanol":
        return iconSvg(partKey, variant, `
          <ellipse cx="70" cy="93" rx="54" ry="4" fill="#18181B" opacity="0.12"/>
          ${comicGlove("translate(10 30)")}
          <path d="M64 16l-10-4v9l10-2" fill="#E0F2FE" stroke="${COMIC_INK}" stroke-width="2.2" stroke-linejoin="round"/>
          <rect x="62" y="13" width="14" height="8" rx="2" fill="${COBALT}" stroke="${COMIC_INK}" stroke-width="2"/>
          <rect x="57" y="21" width="24" height="36" rx="7" fill="#FFFFFF" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <rect x="60" y="31" width="18" height="12" rx="2" fill="#DBEAFE" stroke="${COMIC_INK}" stroke-width="1.4"/>
          <text x="69" y="39.5" text-anchor="middle" font-size="6.5" font-weight="800" fill="${COBALT}" font-family="inherit">EtOH</text>
          <path d="M88 52c0 6 4 10 8 10s8-4 8-10c0-4-8-14-8-14s-8 10-8 14z" fill="#38BDF8" stroke="${COMIC_INK}" stroke-width="2"/>
          ${sparkle(110, 24, 8, SUN)}
          ${sparkle(116, 48, 5.5, MINT)}`);

      case "antechaberOut":
        /* Antechamber pass-through hatch, hazard waste bag inside, exit arrow (comic sticker style). */
        return iconSvg(partKey, variant, `
          <ellipse cx="56" cy="94" rx="44" ry="4" fill="#18181B" opacity="0.12"/>
          <rect x="10" y="10" width="86" height="80" rx="14" fill="#CBD5E1" stroke="${COMIC_INK}" stroke-width="3"/>
          <g fill="#94A3B8" stroke="${COMIC_INK}" stroke-width="1.8">
            <rect x="5" y="32" width="7" height="11" rx="2"/>
            <rect x="5" y="58" width="7" height="11" rx="2"/>
          </g>
          <rect x="20" y="20" width="66" height="60" rx="9" fill="#94A3B8" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <rect x="24" y="24" width="58" height="52" rx="7" fill="#64748B" opacity="0.35"/>
          <g fill="#E2E8F0" stroke="${COMIC_INK}" stroke-width="1.5">
            <circle cx="16" cy="16" r="2.4"/><circle cx="90" cy="16" r="2.4"/>
            <circle cx="16" cy="84" r="2.4"/><circle cx="90" cy="84" r="2.4"/>
          </g>
          <path d="M43 35l-4-6M65 35l4-6" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linecap="round"/>
          <path d="M37 74c-4-14 1-27 9-32l-3-7h22l-3 7c8 5 13 18 9 32c-2 4-32 4-34 0z" fill="#FCA5A5" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M63 46c6 6 9 16 6.5 26" fill="none" stroke="#EF4444" stroke-width="4" stroke-linecap="round" opacity="0.8"/>
          <ellipse cx="54" cy="35" rx="6" ry="3" fill="#EF4444" stroke="${COMIC_INK}" stroke-width="2"/>
          <rect x="44" y="52" width="20" height="14" rx="2" fill="${SUN}" stroke="${COMIC_INK}" stroke-width="2"/>
          <path d="M54 54.5l6.5 10h-13z" fill="#EF4444" stroke="${COMIC_INK}" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M54 58v3" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/>
          <circle cx="54" cy="63.2" r="0.9" fill="#FFFFFF"/>
          <path d="M98 42h14V30l22 20-22 20V58H98z" fill="${TANGERINE}" stroke="${COMIC_INK}" stroke-width="3" stroke-linejoin="round"/>
          <path d="M101 46h12" stroke="#FFD8A8" stroke-width="2.5" stroke-linecap="round"/>`);

      case "gloveWipe":
        /* Pair of butyl gloves, hexane wash-bottle hint, folded Kimtech wipe + clean sparkles. */
        return iconSvg(partKey, variant, `
          <ellipse cx="70" cy="93" rx="58" ry="4" fill="#18181B" opacity="0.12"/>
          ${comicGlove("translate(7 30)")}
          ${comicGlove("translate(133 30) scale(-1 1)")}
          <path d="M70 14V8h10" fill="none" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
          <rect x="64" y="13" width="12" height="7" rx="2" fill="#475569" stroke="${COMIC_INK}" stroke-width="2"/>
          <rect x="59" y="19" width="22" height="27" rx="6" fill="#BAE6FD" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <rect x="63" y="26" width="14" height="8" rx="1.5" fill="#FFFFFF" stroke="${COMIC_INK}" stroke-width="1.2"/>
          <text x="70" y="32.3" text-anchor="middle" font-size="6" font-weight="800" fill="${COMIC_INK}" font-family="inherit">HEX</text>
          <path d="M62.5 37v5" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" opacity="0.85"/>
          <path d="M46 66l26-10 22 10-26 12z" fill="#FFFFFF" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M46 66v12l22 10V78z" fill="#F1F5F9" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M68 78v10l26-12V66z" fill="#E2E8F0" stroke="${COMIC_INK}" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M56 61l22 9" stroke="#CBD5E1" stroke-width="1.2" stroke-dasharray="2 2"/>
          <path d="M58 65c4 2 9 3 13 3" fill="none" stroke="#7DD3FC" stroke-width="3" stroke-linecap="round"/>
          ${sparkle(100, 14, 8, SUN)}
          ${sparkle(40, 16, 6, MINT)}
          ${sparkle(88, 48, 4.5, SUN)}
          ${sparkle(50, 48, 4, MINT)}`);

      case "chamberVacuum": {
        /* Analog vacuum gauge (0 → -0.10 MPa over -120°..100°), green target zone, locked valve wheel. */
        const gx = 52;
        const gy = 50;
        const ticks = [];
        for (let i = 0; i <= 10; i += 1) {
          const deg = -120 + i * 22;
          const major = i % 5 === 0;
          const a = polar(gx, gy, major ? 22 : 25, deg);
          const b = polar(gx, gy, 29, deg);
          ticks.push(`<path d="M${n1(a.x)} ${n1(a.y)}L${n1(b.x)} ${n1(b.y)}" stroke-width="${major ? 2.4 : 1.4}"/>`);
        }
        const tip = polar(gx, gy, 26, 100);
        const tail = polar(gx, gy, 7, 280);
        const zero = polar(gx, gy, 17, -120);
        const spokes = [0, 60, 120].map((deg) => {
          const p = polar(116, 60, 15, deg);
          const q = polar(116, 60, 15, deg + 180);
          return `M${n1(p.x)} ${n1(p.y)}L${n1(q.x)} ${n1(q.y)}`;
        }).join("");
        return iconSvg(partKey, variant, `
          <ellipse cx="70" cy="94" rx="56" ry="4" fill="#18181B" opacity="0.12"/>
          <rect x="84" y="54" width="20" height="12" rx="2" fill="#CBD5E1" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <circle cx="${gx}" cy="${gy}" r="40" fill="#94A3B8" stroke="${COMIC_INK}" stroke-width="3"/>
          <circle cx="${gx}" cy="${gy}" r="34" fill="#F8FAFC" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <path d="${arcPath(gx, gy, 29, 84, 114)}" fill="none" stroke="${MINT}" stroke-width="6"/>
          <path d="${arcPath(gx, gy, 29, -120, 100)}" fill="none" stroke="${COMIC_INK}" stroke-width="1.4"/>
          <g stroke="${COMIC_INK}" stroke-linecap="round">${ticks.join("")}</g>
          <text x="${n1(zero.x)}" y="${n1(zero.y + 2.5)}" text-anchor="middle" font-size="7" font-weight="800" fill="${COMIC_INK}" font-family="inherit">0</text>
          <text x="71" y="66" text-anchor="middle" font-size="7" font-weight="800" fill="#0F8A6C" font-family="inherit">-0.10</text>
          <text x="${gx}" y="78" text-anchor="middle" font-size="6.5" font-weight="700" fill="#475569" font-family="inherit">MPa</text>
          <path d="M${n1(tail.x)} ${n1(tail.y)}L${n1(tip.x)} ${n1(tip.y)}" stroke="${COMIC_INK}" stroke-width="6" stroke-linecap="round"/>
          <path d="M${n1(tail.x)} ${n1(tail.y)}L${n1(tip.x)} ${n1(tip.y)}" stroke="#EF4444" stroke-width="3" stroke-linecap="round"/>
          <circle cx="${gx}" cy="${gy}" r="5" fill="${COMIC_INK}"/>
          <circle cx="${gx}" cy="${gy}" r="2" fill="#94A3B8"/>
          <path d="M30 34a28 28 0 0 1 14-11" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" opacity="0.9"/>
          <circle cx="116" cy="60" r="15" fill="none" stroke="${COMIC_INK}" stroke-width="9.5"/>
          <circle cx="116" cy="60" r="15" fill="none" stroke="${TANGERINE}" stroke-width="5"/>
          <path d="${spokes}" stroke="${COMIC_INK}" stroke-width="5" stroke-linecap="round"/>
          <path d="${spokes}" stroke="${TANGERINE}" stroke-width="2.5" stroke-linecap="round"/>
          <circle cx="116" cy="60" r="5" fill="${TANGERINE}" stroke="${COMIC_INK}" stroke-width="2.2"/>
          <path d="M111 26v-5a7 7 0 0 1 14 0v5" fill="none" stroke="${COMIC_INK}" stroke-width="3"/>
          <rect x="108" y="25" width="20" height="14" rx="3" fill="${SUN}" stroke="${COMIC_INK}" stroke-width="2.5"/>
          <circle cx="118" cy="30.5" r="2" fill="${COMIC_INK}"/>
          <path d="M118 31v4" stroke="${COMIC_INK}" stroke-width="1.8" stroke-linecap="round"/>`);
      }

      default:
        return iconSvg(partKey, variant, `<circle cx="70" cy="50" r="28" fill="#E4E4E7" stroke="#71717A" stroke-width="2"/>`);
    }
  }

  /* ================================================================== */
  /* 1b. Lab-mentor mascot (viewBox 0 0 96 96, retro Flash sticker art)  */
  /*     renderMascot("normal" | "happy" | "panic" | "proud")           */
  /* ================================================================== */

  const MASCOT_MOODS = ["normal", "happy", "panic", "proud"];
  const MASCOT_BG = { normal: "#FFF4D6", happy: "#FFF1B8", panic: "#FFE1E1", proud: "#DDEBFF" };
  const SKIN = "#FFE0C2";

  /* Black glovebox glove centred at (x, y); thumbsUp switches to a fist with raised thumb. */
  function mascotGlove(x, y, rotate, options) {
    const opts = options || {};
    const flip = opts.mirror ? " scale(-1 1)" : "";
    const body = opts.thumbsUp
      ? `<rect x="-4" y="-18" width="7" height="15" rx="3.5"/>
         <rect x="-9" y="-7" width="17" height="14" rx="4.5"/>
         <path d="M-6.5 -2h10M-6.5 2.5h10" fill="none" stroke="#71717A" stroke-width="1.3" stroke-linecap="round"/>`
      : `<rect x="-8" y="-17" width="4.4" height="12" rx="2.2"/>
         <rect x="-3.6" y="-19" width="4.4" height="14" rx="2.2"/>
         <rect x="0.8" y="-18" width="4.4" height="13" rx="2.2"/>
         <rect x="5.2" y="-14" width="4" height="10" rx="2"/>
         <rect x="-14" y="-7" width="5" height="10" rx="2.5" transform="rotate(-38 -11.5 -2)"/>
         <rect x="-9" y="-9" width="19" height="15" rx="5"/>`;
    return `<g transform="translate(${x} ${y}) rotate(${rotate})${flip}" fill="${GLOVE}" stroke="${COMIC_INK}" stroke-width="2" stroke-linejoin="round">
      ${body}
      <rect x="-8" y="5" width="17" height="6" rx="1.5" fill="#27272A"/>
    </g>`;
  }

  /* White lab-coat sleeve from the shoulder to the glove cuff. */
  function mascotSleeve(sx, sy, cx, cy, ex, ey) {
    const d = `M${sx} ${sy}Q${cx} ${cy} ${ex} ${ey}`;
    return `<path d="${d}" fill="none" stroke="${COMIC_INK}" stroke-width="10" stroke-linecap="round"/>
      <path d="${d}" fill="none" stroke="#FFFFFF" stroke-width="5.5" stroke-linecap="round"/>`;
  }

  function mascotFace(mood) {
    const K = COMIC_INK;
    const cheeks = `<g fill="#FB7185" opacity="0.45"><ellipse cx="35" cy="50" rx="3.2" ry="2"/><ellipse cx="61" cy="50" rx="3.2" ry="2"/></g>`;
    switch (mood) {
      case "happy":
        return `${cheeks}
          <path d="M36 35.5q4-2.5 8 0M52 35.5q4-2.5 8 0" fill="none" stroke="${K}" stroke-width="2" stroke-linecap="round"/>
          <path d="M36.5 44q4-5.5 8 0M51.5 44q4-5.5 8 0" fill="none" stroke="${K}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M39.5 50Q48 50 56.5 50Q55.5 59 48 59Q40.5 59 39.5 50Z" fill="#9F1239" stroke="${K}" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M41.2 51h13.6" stroke="#FFFFFF" stroke-width="1.8"/>
          <path d="M44 57q4-3 8 0q-1.5 1.8-4 1.8t-4-1.8z" fill="#FB7185"/>`;
      case "panic":
        return `<path d="M35 37.5L44 34.5M61 37.5L52 34.5" fill="none" stroke="${K}" stroke-width="2" stroke-linecap="round"/>
          <circle cx="40.5" cy="43" r="4.6" fill="#FFFFFF" stroke="${K}" stroke-width="2"/>
          <circle cx="55.5" cy="43" r="4.6" fill="#FFFFFF" stroke="${K}" stroke-width="2"/>
          <circle cx="40.5" cy="43.5" r="1.6" fill="${K}"/>
          <circle cx="55.5" cy="43.5" r="1.6" fill="${K}"/>
          <ellipse cx="48" cy="54" rx="4.2" ry="5" fill="#7F1D1D" stroke="${K}" stroke-width="2.2"/>
          <path d="M45.2 57q2.8-2 5.6 0" fill="none" stroke="#FB7185" stroke-width="1.6" stroke-linecap="round"/>`;
      case "proud":
        return `${cheeks}
          <path d="M35 36q4.5-2.5 9-0.5M52 35.5q4.5-2 9 0.5" fill="none" stroke="${K}" stroke-width="2" stroke-linecap="round"/>
          <path d="M33.5 40.5L29 40M62.5 40.5L67 40M47 41h2" fill="none" stroke="${K}" stroke-width="2" stroke-linecap="round"/>
          <path d="M33.5 39.5h13.5v4.5a4 4 0 0 1-4 4h-5.5a4 4 0 0 1-4-4z" fill="#1F2937" stroke="${K}" stroke-width="2" stroke-linejoin="round"/>
          <path d="M49 39.5h13.5v4.5a4 4 0 0 1-4 4H53a4 4 0 0 1-4-4z" fill="#1F2937" stroke="${K}" stroke-width="2" stroke-linejoin="round"/>
          <path d="M36 43.5l3-2.5M51.5 43.5l3-2.5" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round"/>
          <path d="M41 50.5Q48 52 56 49Q54.5 56.5 48 56.5Q42.5 56.5 41 50.5Z" fill="#FFFFFF" stroke="${K}" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M42.5 52.6Q48 53.6 54.8 51.6" fill="none" stroke="${K}" stroke-width="1.1"/>`;
      default:
        return `${cheeks}
          <path d="M36 37.5q4-2 8 0M52 37.5q4-2 8 0" fill="none" stroke="${K}" stroke-width="2" stroke-linecap="round"/>
          <ellipse cx="40.5" cy="43" rx="2.6" ry="3.3" fill="${K}"/>
          <ellipse cx="55.5" cy="43" rx="2.6" ry="3.3" fill="${K}"/>
          <circle cx="41.4" cy="41.8" r="0.9" fill="#FFFFFF"/>
          <circle cx="56.4" cy="41.8" r="0.9" fill="#FFFFFF"/>
          <path d="M42 51q6 5 12 0" fill="none" stroke="${K}" stroke-width="2.4" stroke-linecap="round"/>`;
    }
  }

  function renderMascot(mood) {
    const m = MASCOT_MOODS.includes(mood) ? mood : "normal";
    const id = nextId("mascot");
    const K = COMIC_INK;
    const out = [];

    out.push(`<defs>
      <clipPath id="${id}-clip"><circle cx="48" cy="48" r="45"/></clipPath>
      <radialGradient id="${id}-alarm" cx="50%" cy="50%" r="50%">
        <stop offset="0.45" stop-color="#EF4444" stop-opacity="0"/>
        <stop offset="1" stop-color="#EF4444" stop-opacity="0.5"/>
      </radialGradient>
    </defs>`);
    out.push(`<circle cx="48" cy="48" r="45" fill="${MASCOT_BG[m]}"/>`);
    out.push(`<g clip-path="url(#${id}-clip)">`);

    /* Background burst: white rays for good moods, red alarm flash for panic. */
    if (m !== "normal") {
      const rays = [];
      for (let i = 0; i < 12; i += 1) {
        const a = polar(48, 48, 70, i * 30 - 6);
        const b = polar(48, 48, 70, i * 30 + 6);
        rays.push(`M48 48L${n1(a.x)} ${n1(a.y)}L${n1(b.x)} ${n1(b.y)}Z`);
      }
      const rayFill = m === "panic" ? "#EF4444" : "#FFFFFF";
      const rayOpacity = m === "panic" ? 0.16 : 0.55;
      out.push(`<path d="${rays.join("")}" fill="${rayFill}" opacity="${rayOpacity}"/>`);
    }
    if (m === "panic") {
      out.push(`<circle cx="48" cy="48" r="45" fill="url(#${id}-alarm)"/>`);
    }

    /* Neck, lab coat, blue collar + ID badge. */
    out.push(`<rect x="43" y="56" width="10" height="13" rx="3" fill="#F5C9A3" stroke="${K}" stroke-width="2.2"/>`);
    out.push(`<path d="M14 100C14 78 28 68 48 68S82 78 82 100Z" fill="#FFFFFF" stroke="${K}" stroke-width="2.5" stroke-linejoin="round"/>`);
    out.push(`<path d="M38 69L48 80L58 69L55 66H41Z" fill="#3B82F6" stroke="${K}" stroke-width="2" stroke-linejoin="round"/>`);
    out.push(`<path d="M38 69L44 90M58 69L52 90" fill="none" stroke="${K}" stroke-width="2" stroke-linecap="round"/>`);
    out.push(`<rect x="57" y="80" width="11" height="8" rx="1.8" fill="#3B82F6" stroke="${K}" stroke-width="1.8"/>`);
    out.push(`<path d="M59.5 84h6" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round"/>`);
    out.push(`</g>`);

    /* Head: ears, face, neat side-part hair, safety goggles pushed up on the forehead. */
    out.push(`<circle cx="28" cy="44" r="4.5" fill="${SKIN}" stroke="${K}" stroke-width="2.2"/>`);
    out.push(`<circle cx="68" cy="44" r="4.5" fill="${SKIN}" stroke="${K}" stroke-width="2.2"/>`);
    out.push(`<circle cx="48" cy="40" r="20" fill="${SKIN}" stroke="${K}" stroke-width="2.5"/>`);
    out.push(`<path d="M27.5 40C25 24 35 15 48 15C61 15 71 23 68.5 40C66 33 61 28.5 54 27.5C50 31 40 33 33 32C30 34 28.5 37 27.5 40Z" fill="#3B2A1F" stroke="${K}" stroke-width="2.5" stroke-linejoin="round"/>`);
    out.push(`<path d="M40 20q6-3 12-1" fill="none" stroke="#6B4F3A" stroke-width="2" stroke-linecap="round"/>`);
    out.push(`<path d="M28.5 30Q48 24 67.5 30" fill="none" stroke="#3B82F6" stroke-width="3.2" stroke-linecap="round"/>`);
    out.push(`<circle cx="40" cy="27" r="6" fill="#BAE6FD" fill-opacity="0.9" stroke="${K}" stroke-width="2.2"/>`);
    out.push(`<circle cx="56" cy="27" r="6" fill="#BAE6FD" fill-opacity="0.9" stroke="${K}" stroke-width="2.2"/>`);
    out.push(`<path d="M46 27h4" stroke="${K}" stroke-width="2.2"/>`);
    out.push(`<path d="M37 25.5q1.5-2 4-1.5M53 25.5q1.5-2 4-1.5" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round"/>`);
    out.push(mascotFace(m));

    /* Comic outline ring, then arms pop out over it like a sticker. */
    out.push(`<circle cx="48" cy="48" r="45" fill="none" stroke="${K}" stroke-width="2.5"/>`);

    if (m === "happy") {
      out.push(mascotSleeve(68, 80, 82, 74, 80, 60));
      out.push(mascotGlove(80, 50, 18));
      out.push(`<path d="M88 30q4 4 3 9M92 37q3 3 2 7" fill="none" stroke="${K}" stroke-width="2" stroke-linecap="round"/>`);
      out.push(sparkle(78, 16, 7, SUN));
      out.push(sparkle(15, 28, 4.5, SUN));
    } else if (m === "panic") {
      out.push(mascotSleeve(68, 80, 84, 72, 82, 56));
      out.push(mascotGlove(82, 46, 20));
      out.push(mascotSleeve(28, 80, 12, 72, 14, 58));
      out.push(mascotGlove(14, 48, -20, { mirror: true }));
      out.push(`<path d="M69 22Q64 29 66 32Q69 35 72 32Q74 29 69 22Z" fill="#38BDF8" stroke="${K}" stroke-width="1.6" stroke-linejoin="round"/>`);
      out.push(`<path d="M18 12l3 7M27 7l1 7M10 21l6 3" fill="none" stroke="#EF4444" stroke-width="3" stroke-linecap="round"/>`);
    } else if (m === "proud") {
      out.push(mascotSleeve(68, 80, 84, 76, 80, 64));
      out.push(mascotGlove(80, 55, -8, { thumbsUp: true }));
      out.push(`<path d="${starPath(30, 84, 6.5, 3, 5)}" fill="${SUN}" stroke="${K}" stroke-width="1.6" stroke-linejoin="round"/>`);
      out.push(sparkle(74, 28, 5.5, SUN));
      out.push(sparkle(17, 30, 4, "#FFFFFF"));
    } else {
      out.push(mascotSleeve(68, 80, 82, 78, 80, 70));
      out.push(mascotGlove(80, 61, 0));
    }

    return `<svg class="mascot-svg mascot-${m}" data-mood="${m}" viewBox="0 0 96 96" aria-hidden="true" focusable="false">${out.join("")}</svg>`;
  }

  /* Legacy single-row stack renderer (kept for compatibility). */
  function renderLayer(partKey, cellType, label, offset) {
    const dx = clamp(Number(offset) || 0, -40, 40);
    return `<div class="stack-layer stack-model-layer layer-${esc(partKey)}" style="--offset:${dx}px">
      ${renderPart(partKey, cellType, "stack")}
      <span>${esc(label)}</span>
    </div>`;
  }

  /* ================================================================== */
  /* 2. CR2032 cross-section schematic                                   */
  /* ================================================================== */

  /* Drawing space: 360 × 236. Ø20 mm can mapped to x 38..322 (≈14 u/mm).
     Vertical scale is exaggerated so thin layers stay legible. */
  const VB_W = 360;
  const VB_H = 236;
  const CX = 180;
  const FLOOR_TOP = 192;
  const CAN_BOTTOM = 199;
  const WALL_X = 41;            /* left wall centre line (stroke 6 → 38..44) */
  const RIM_Y = 104;

  /* PP gasket (CR2032 L/U profile), left side; right side is mirrored.
     Foot rests on the can floor, outer wall hugs the inner can wall, and the
     groove between outer wall and inner lip cradles the top-cap flange. */
  const GASKET = {
    outerX: 44.5,               /* flush with inner face of can wall (41 + 7.5/2 ≈ 44.75) */
    wallInnerX: 49,             /* outer wall thickness 4.5 */
    lipOuterX: 58,              /* groove 49..58 holds the cap flange (x 50.75..57.25) */
    lipInnerX: 62,              /* foot / step spans 44.5..62 */
    seatY: FLOOR_TOP - 18,      /* groove floor = flange seat */
    lipTopY: FLOOR_TOP - 28     /* inner insulating lip height */
  };

  const THICK = {
    foil: 2.5,
    coat: 7,
    separator: 3.5,
    largeGlassFilter: 10,
    smallGlassFilter: 8,
    liFoil: 5,
    spacer: 7,
    springFree: 18,
    springPressed: 9,
    capPlate: 5
  };

  const HALF_W = {
    electrode: 98,          /* Ø14 */
    separator: 133,         /* Ø19 */
    largeGlassFilter: 126,  /* Ø18 */
    smallGlassFilter: 112,  /* Ø16 */
    liFoil: 109,            /* Ø15.5 — rolled Li covers the full spacer face */
    spacer: 109,            /* Ø15.5 */
    spring: 104,
    cap: 126
  };

  const STACK_PARTS = ["electrode", "separator", "largeGlassFilter", "smallGlassFilter", "lithiumDisk", "spring"];
  const POROUS_PARTS = ["separator", "largeGlassFilter", "smallGlassFilter"];

  function shiftOf(layer) {
    const offset = Number(layer && layer.offset) || 0;
    return clamp(offset * 1.6, -18, 18);
  }

  /* Computes vertical positions for every placed component. */
  function computeLayout(layers, pressed) {
    const layout = {
      hasCan: false,
      items: [],
      wets: [],
      gasket: null,
      cap: null,
      springBase: null
    };
    let cursor = FLOOR_TOP;
    let lastSolid = null;

    layers.forEach((layer, index) => {
      const key = layer.partKey;
      const dx = shiftOf(layer);
      const quality = Number(layer.quality == null ? 100 : layer.quality);

      if (key === "bottomCap") {
        layout.hasCan = true;
        return;
      }
      if (key === "electrode") {
        const h = THICK.foil + THICK.coat;
        const item = { key, index, dx, quality, bottom: cursor, top: cursor - h };
        layout.items.push(item);
        lastSolid = item;
        cursor -= h;
        return;
      }
      if (POROUS_PARTS.includes(key)) {
        const h = THICK[key];
        const item = { key, index, dx, quality, bottom: cursor, top: cursor - h };
        layout.items.push(item);
        lastSolid = item;
        cursor -= h;
        return;
      }
      if (key === "gasket") {
        /* Seated flush on the can floor, independent of the stack height. */
        layout.gasket = { index, quality, base: FLOOR_TOP, seat: GASKET.seatY };
        return;
      }
      if (key === "lithiumDisk") {
        const h = THICK.liFoil + THICK.spacer;
        const item = { key, index, dx, quality, bottom: cursor, top: cursor - h };
        layout.items.push(item);
        lastSolid = item;
        cursor -= h;
        return;
      }
      if (key === "spring") {
        const h = pressed ? THICK.springPressed : THICK.springFree;
        const item = { key, index, dx, quality, bottom: cursor, top: cursor - h };
        layout.items.push(item);
        layout.springBase = cursor;
        lastSolid = item;
        cursor -= h;
        return;
      }
      if (key === "electrolyte") {
        /* Wetting overlays the most recent porous mat; after Li/spring it pools around the spring. */
        const target = lastSolid && POROUS_PARTS.includes(lastSolid.key) ? lastSolid : null;
        layout.wets.push({ index, quality, target, pool: !target, poolBase: cursor, dx: target ? target.dx : (lastSolid ? lastSolid.dx : 0) });
        return;
      }
      if (key === "topCap") {
        layout.cap = { index, quality, dx: 0 };
      }
    });

    layout.stackTop = cursor;
    if (layout.cap) {
      const plateBottom = layout.springBase != null ? cursor : cursor - (pressed ? 2 : 6);
      layout.cap.top = plateBottom - THICK.capPlate;
    }
    return layout;
  }

  function steelGradient(id) {
    return `<linearGradient id="${id}-steel" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="${STEEL_LIGHT}"/>
        <stop offset="0.45" stop-color="${STEEL}"/>
        <stop offset="1" stop-color="#7D868D"/>
      </linearGradient>
      <linearGradient id="${id}-steelH" x1="0" x2="1" y1="0" y2="0">
        <stop offset="0" stop-color="#8A939A"/>
        <stop offset="0.5" stop-color="${STEEL_LIGHT}"/>
        <stop offset="1" stop-color="#8A939A"/>
      </linearGradient>`;
  }

  function crossDefs(id) {
    return `<defs>
      ${steelGradient(id)}
      <pattern id="${id}-pore" width="6" height="3.5" patternUnits="userSpaceOnUse">
        <circle cx="1.5" cy="1.7" r="0.7" fill="#94A3B8"/>
      </pattern>
      <pattern id="${id}-fiber" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(32)">
        <path d="M0 2h8M0 6h8" stroke="#94A3B8" stroke-width="0.6" opacity="0.75"/>
      </pattern>
      <pattern id="${id}-coat" width="5" height="5" patternUnits="userSpaceOnUse">
        <circle cx="1.5" cy="1.5" r="0.6" fill="#71717A" opacity="0.7"/>
        <circle cx="4" cy="3.8" r="0.5" fill="#52525B" opacity="0.6"/>
      </pattern>
      <pattern id="${id}-li" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
        <path d="M0 3h6" stroke="#FFFFFF" stroke-width="0.8" opacity="0.7"/>
      </pattern>
      <pattern id="${id}-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <path d="M0 2.5h5" stroke="#52525B" stroke-width="0.8" opacity="0.55"/>
      </pattern>
      <linearGradient id="${id}-wet" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="${TEAL}" stop-opacity="0.55"/>
        <stop offset="1" stop-color="${COBALT}" stop-opacity="0.55"/>
      </linearGradient>
    </defs>`;
  }

  function rectFrom(cx, halfW, top, bottom) {
    return { x: cx - halfW, y: top, w: halfW * 2, h: Math.max(0.5, bottom - top) };
  }

  function drawElectrode(item, cellType, id) {
    const isAnode = cellType === "anode";
    const foil = isAnode ? "#B45309" : "#94A3B8";
    const coat = isAnode ? "#18181B" : "#27272A";
    const r = rectFrom(CX, HALF_W.electrode, item.top, item.bottom);
    const foilTop = item.bottom - THICK.foil;
    return `<g class="xs-layer xs-electrode" transform="translate(${n1(item.dx)} 0)">
      <rect x="${r.x}" y="${n1(foilTop)}" width="${r.w}" height="${THICK.foil}" fill="${foil}" stroke="#3F3F46" stroke-width="0.6"/>
      <rect x="${r.x}" y="${n1(item.top)}" width="${r.w}" height="${THICK.coat}" fill="${coat}" stroke="#3F3F46" stroke-width="0.6"/>
      <rect x="${r.x}" y="${n1(item.top)}" width="${r.w}" height="${THICK.coat}" fill="url(#${id}-coat)"/>
    </g>`;
  }

  function drawPorous(item, id) {
    const r = rectFrom(CX, HALF_W[item.key], item.top, item.bottom);
    if (item.key === "separator") {
      return `<g class="xs-layer xs-separator" transform="translate(${n1(item.dx)} 0)">
        <rect x="${r.x}" y="${n1(r.y)}" width="${r.w}" height="${n1(r.h)}" fill="#FAFAFA" stroke="#A1A1AA" stroke-width="0.7"/>
        <rect x="${r.x}" y="${n1(r.y)}" width="${r.w}" height="${n1(r.h)}" fill="url(#${id}-pore)" opacity="0.8"/>
      </g>`;
    }
    const fill = item.key === "smallGlassFilter" ? "#F7F3E8" : "#F1F5F9";
    return `<g class="xs-layer xs-${item.key}" transform="translate(${n1(item.dx)} 0)">
      <rect x="${r.x}" y="${n1(r.y)}" width="${r.w}" height="${n1(r.h)}" rx="1.2" fill="${fill}" stroke="#94A3B8" stroke-width="0.7"/>
      <rect x="${r.x}" y="${n1(r.y)}" width="${r.w}" height="${n1(r.h)}" rx="1.2" fill="url(#${id}-fiber)"/>
    </g>`;
  }

  function drawWetting(wet, layout, id) {
    const strength = clamp(Number(wet.quality) / 100, 0.35, 1);
    const opacity = (0.22 + 0.5 * strength).toFixed(2);
    if (wet.target) {
      const t = wet.target;
      const r = rectFrom(CX, HALF_W[t.key] - 2, t.top + 0.6, t.bottom - 0.6);
      return `<g class="xs-wet" transform="translate(${n1(t.dx)} 0)" opacity="${opacity}">
        <rect x="${r.x}" y="${n1(r.y)}" width="${r.w}" height="${n1(r.h)}" fill="url(#${id}-wet)"/>
        <path d="M${r.x + 6} ${n1(r.y)} q${(r.w - 12) / 2} -2.5 ${r.w - 12} 0" fill="none" stroke="${TEAL}" stroke-width="0.8"/>
      </g>`;
    }
    /* Final dose: a shallow pool between the spacer and the spring / cap. */
    const base = wet.poolBase;
    const depth = 3 + 4 * strength;
    const half = HALF_W.spacer - 6;
    return `<g class="xs-wet xs-wet-pool" opacity="${opacity}">
      <path d="M${CX - half} ${n1(base)} Q${CX} ${n1(base - depth * 1.6)} ${CX + half} ${n1(base)} Z" fill="url(#${id}-wet)"/>
      <circle cx="${CX - 40}" cy="${n1(base - depth)}" r="1.6" fill="${TEAL}"/>
      <circle cx="${CX + 52}" cy="${n1(base - depth * 0.8)}" r="1.3" fill="${TEAL}"/>
    </g>`;
  }

  function drawLithiumDisk(item, id) {
    const liTop = item.bottom - THICK.liFoil;
    const li = rectFrom(CX, HALF_W.liFoil, liTop, item.bottom);
    const sp = rectFrom(CX, HALF_W.spacer, item.top, liTop);
    return `<g class="xs-layer xs-lithiumDisk" transform="translate(${n1(item.dx)} 0)">
      <rect x="${li.x}" y="${n1(li.y)}" width="${li.w}" height="${n1(li.h)}" fill="#C9CDD4" stroke="#71717A" stroke-width="0.6"/>
      <rect x="${li.x}" y="${n1(li.y)}" width="${li.w}" height="${n1(li.h)}" fill="url(#${id}-li)"/>
      <rect x="${sp.x}" y="${n1(sp.y)}" width="${sp.w}" height="${n1(sp.h)}" fill="url(#${id}-steel)" stroke="${STEEL_DARK}" stroke-width="0.7"/>
    </g>`;
  }

  function springPath(item, amplitude) {
    const half = HALF_W.spring;
    const mid = (item.top + item.bottom) / 2;
    const waves = 6;
    const step = (half * 2) / (waves * 2);
    let d = `M${CX - half} ${n1(mid + amplitude)}`;
    for (let i = 0; i < waves * 2; i += 1) {
      const x0 = CX - half + step * i;
      const yTo = i % 2 === 0 ? mid - amplitude : mid + amplitude;
      d += ` C${n1(x0 + step * 0.5)} ${n1(i % 2 === 0 ? mid + amplitude : mid - amplitude)} ${n1(x0 + step * 0.5)} ${n1(yTo)} ${n1(x0 + step)} ${n1(yTo)}`;
    }
    return d;
  }

  function drawSpring(item, options, id) {
    const pressedAmp = (THICK.springPressed - 2.5) / 2;
    const freeAmp = (THICK.springFree - 2.5) / 2;
    const amp = options.pressed ? pressedAmp : freeAmp;
    const d = springPath(item, amp);
    let anim = "";
    if (options.pressed && options.animate) {
      /* Same command structure → smooth SMIL morph from free to compressed height. */
      const free = Object.assign({}, item, { top: item.bottom - THICK.springFree });
      anim = `<animate attributeName="d" dur="0.9s" begin="0s" fill="freeze" calcMode="spline" keySplines="0.4 0 0.2 1" keyTimes="0;1"
        from="${springPath(free, freeAmp)}" to="${d}"/>`;
    }
    return `<g class="xs-layer xs-spring" transform="translate(${n1(item.dx)} 0)">
      <path d="${d}" fill="none" stroke="${STEEL_DARK}" stroke-width="3.6" stroke-linecap="round">${anim}</path>
      <path d="${d}" fill="none" stroke="${STEEL_LIGHT}" stroke-width="1.6" stroke-linecap="round">${anim}</path>
    </g>`;
  }

  function mirror(x) {
    return VB_W - x;
  }

  /* L/U-profile gasket outline. base = can floor (FLOOR_TOP), top = outer-wall top. */
  function gasketSide(base, top, side) {
    const sx = (x) => (side === "left" ? x : mirror(x));
    const seat = base - (FLOOR_TOP - GASKET.seatY);
    const lipTop = base - (FLOOR_TOP - GASKET.lipTopY);
    const pts = [
      [GASKET.outerX, top],
      [GASKET.wallInnerX, top],
      [GASKET.wallInnerX, seat],
      [GASKET.lipOuterX, seat],
      [GASKET.lipOuterX, lipTop],
      [GASKET.lipInnerX, lipTop],
      [GASKET.lipInnerX, base],
      [GASKET.outerX, base]
    ];
    return `M${pts.map((p) => `${n1(sx(p[0]))} ${n1(p[1])}`).join(" L")} Z`;
  }

  function gasketTop(layout, options) {
    return options.pressed && layout.cap ? layout.cap.top - 2 : RIM_Y + 2;
  }

  function drawGasket(layout, options) {
    const g = layout.gasket;
    const top = gasketTop(layout, options);
    const paths = ["left", "right"].map((side) => `<path d="${gasketSide(g.base, top, side)}" fill="#E2E8F0" fill-opacity="0.9" stroke="#64748B" stroke-width="0.8" stroke-linejoin="round"/>`).join("");
    return `<g class="xs-layer xs-gasket">${paths}</g>`;
  }

  function canWallPath(side, pressed, capTop) {
    const x = side === "left" ? WALL_X : mirror(WALL_X);
    const inward = side === "left" ? 1 : -1;
    if (pressed && capTop != null) {
      const yBend = capTop + 4;
      const yLip = capTop - 2.5;
      return `M${x} ${CAN_BOTTOM - 3} L${x} ${n1(yBend)} Q${x} ${n1(yLip)} ${n1(x + inward * 16)} ${n1(yLip)}`;
    }
    /* Same command letters for SMIL morphing (degenerate curve = straight rim). */
    return `M${x} ${CAN_BOTTOM - 3} L${x} ${RIM_Y + 1} Q${x} ${RIM_Y} ${x} ${RIM_Y}`;
  }

  function drawCan(layout, options) {
    const pressed = Boolean(options.pressed && layout.cap);
    const capTop = layout.cap ? layout.cap.top : null;
    const walls = ["left", "right"].map((side) => {
      const d = canWallPath(side, pressed, capTop);
      const anim = pressed && options.animate
        ? `<animate attributeName="d" dur="0.9s" begin="0s" fill="freeze" calcMode="spline" keySplines="0.4 0 0.2 1" keyTimes="0;1" from="${canWallPath(side, false, null)}" to="${d}"/>`
        : "";
      return `<path d="${d}" fill="none" stroke="${STEEL_DARK}" stroke-width="7.5" stroke-linejoin="round">${anim}</path>
        <path d="${d}" fill="none" stroke="url(#${options.id}-steelH)" stroke-width="5" stroke-linejoin="round">${anim}</path>`;
    }).join("");
    return `<g class="xs-layer xs-bottomCap">
      <rect x="${WALL_X - 3.75}" y="${FLOOR_TOP}" width="${mirror(WALL_X) - WALL_X + 7.5}" height="${CAN_BOTTOM - FLOOR_TOP}" rx="2" fill="url(#${options.id}-steel)" stroke="${STEEL_DARK}" stroke-width="1.2"/>
      ${walls}
    </g>`;
  }

  function drawCap(layout, options) {
    const cap = layout.cap;
    /* With a gasket, the downward flange ends exactly on the groove floor (seat);
       butt line caps keep it from poking past the seat or the can floor. */
    const flangeBottom = layout.gasket ? layout.gasket.seat : cap.top + 26;
    const left = CX - HALF_W.cap;
    const right = CX + HALF_W.cap;
    const y = cap.top + THICK.capPlate / 2;
    const d = `M${left} ${n1(flangeBottom)} L${left} ${n1(y)} L${right} ${n1(y)} L${right} ${n1(flangeBottom)}`;
    const lift = options.pressed && options.animate
      ? `<animateTransform attributeName="transform" type="translate" dur="0.9s" begin="0s" fill="freeze" calcMode="spline" keySplines="0.4 0 0.2 1" keyTimes="0;1" from="0 -${THICK.springFree - THICK.springPressed}" to="0 0"/>`
      : "";
    return `<g class="xs-layer xs-topCap">${lift}
      <path d="${d}" fill="none" stroke="${STEEL_DARK}" stroke-width="6.5" stroke-linejoin="round"/>
      <path d="${d}" fill="none" stroke="url(#${options.id}-steelH)" stroke-width="4.2" stroke-linejoin="round"/>
    </g>`;
  }

  function drawDie(layout, options) {
    const capTop = layout.cap ? layout.cap.top : layout.stackTop - 8;
    const contact = capTop - 5;
    const raised = 34;
    const y = options.pressed ? contact : contact - raised;
    const anim = options.pressed && options.animate
      ? `<animateTransform attributeName="transform" type="translate" dur="0.9s" begin="0s" fill="freeze" calcMode="spline" keySplines="0.4 0 0.2 1" keyTimes="0;1" from="0 -${raised}" to="0 0"/>`
      : "";
    return `<g class="xs-die${options.pressed ? " is-pressed" : ""}">${anim}
      <rect x="22" y="${n1(y - 30)}" width="316" height="22" rx="3" fill="#3F3F46" stroke="#18181B" stroke-width="1"/>
      <rect x="22" y="${n1(y - 30)}" width="316" height="22" rx="3" fill="url(#${options.id}-hatch)"/>
      <path d="M30 ${n1(y - 8)} H330 V${n1(y - 2)} H318 Q316 ${n1(y + 6)} 306 ${n1(y + 6)} H54 Q44 ${n1(y + 6)} 42 ${n1(y - 2)} H30 Z"
        fill="url(#${options.id}-steel)" stroke="${STEEL_DARK}" stroke-width="1"/>
      <path d="M${CX} ${n1(y - 50)} v14 M${CX - 5} ${n1(y - 41)} l5 5 5 -5" fill="none" stroke="${options.pressed ? AMBER : COBALT}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    </g>`;
  }

  function drawGhost(layout, partKey) {
    const dash = `fill="none" stroke="${COBALT}" stroke-width="1" stroke-dasharray="4 3" opacity="0.85"`;
    const top = layout.stackTop;
    switch (partKey) {
      case "bottomCap":
        return `<path d="M${WALL_X} ${RIM_Y} V${CAN_BOTTOM} H${mirror(WALL_X)} V${RIM_Y}" ${dash}/>`;
      case "electrode":
        return `<rect x="${CX - HALF_W.electrode}" y="${n1(top - 9.5)}" width="${HALF_W.electrode * 2}" height="9.5" ${dash}/>`;
      case "separator":
      case "largeGlassFilter":
      case "smallGlassFilter":
        return `<rect x="${CX - HALF_W[partKey]}" y="${n1(top - THICK[partKey])}" width="${HALF_W[partKey] * 2}" height="${THICK[partKey]}" ${dash}/>`;
      case "lithiumDisk": {
        /* Spacer + Li underside, both at full Ø15.5 half-width. */
        const h = THICK.liFoil + THICK.spacer;
        const liTop = top - THICK.liFoil;
        return `<rect x="${CX - HALF_W.spacer}" y="${n1(top - h)}" width="${HALF_W.spacer * 2}" height="${h}" ${dash}/>
          <path d="M${CX - HALF_W.liFoil} ${n1(liTop)} H${CX + HALF_W.liFoil}" ${dash}/>`;
      }
      case "spring":
        return `<rect x="${CX - HALF_W.spring}" y="${n1(top - THICK.springFree)}" width="${HALF_W.spring * 2}" height="${THICK.springFree}" rx="4" ${dash}/>`;
      case "gasket":
        return `<path d="${gasketSide(FLOOR_TOP, RIM_Y + 2, "left")}" ${dash}/><path d="${gasketSide(FLOOR_TOP, RIM_Y + 2, "right")}" ${dash}/>`;
      case "topCap":
        return `<path d="M${CX - HALF_W.cap} ${n1(top - 2)} V${n1(top - 8)} H${CX + HALF_W.cap} V${n1(top - 2)}" ${dash}/>`;
      case "electrolyte":
        return `<path d="M${CX} ${n1(top - 26)} v14" stroke="${TEAL}" stroke-width="1.6" stroke-dasharray="2 2"/><circle cx="${CX}" cy="${n1(top - 8)}" r="2.6" fill="${TEAL}" opacity="0.8"/>`;
      default:
        return "";
    }
  }

  function defaultLabel(partKey, cellType) {
    const I18N = window.COIN_CELL_I18N;
    const DATA = window.COIN_CELL_DATA;
    if (!I18N) {
      return partKey;
    }
    const vars = DATA && typeof DATA.cellVars === "function" ? DATA.cellVars(cellType) : undefined;
    return I18N.t(`parts.${partKey}.layer`, vars);
  }

  function buildTags(layers, cellType, options, labelFor) {
    const tags = layers.map((layer, index) => {
      const quality = layer.quality == null ? null : Math.round(Number(layer.quality));
      const offset = Math.round(Number(layer.offset) || 0);
      const warn = quality != null && quality < 75;
      const meta = [];
      if (quality != null) {
        meta.push(`Q${quality}`);
      }
      if (offset !== 0 && layer.partKey !== "electrolyte") {
        meta.push(`Δx ${offset > 0 ? "+" : ""}${offset}`);
      }
      return `<li class="layer-tag layer-tag-${esc(layer.partKey)}${warn ? " is-warn" : ""}" data-part="${esc(layer.partKey)}">
        <span class="layer-tag-index">${index + 1}</span>
        <span class="layer-tag-label">${esc(labelFor(layer.partKey, layer))}</span>
        ${meta.length ? `<span class="layer-tag-meta">${esc(meta.join(" · "))}</span>` : ""}
      </li>`;
    });
    if (options.pressed) {
      tags.push(`<li class="layer-tag layer-tag-press is-done" data-part="press">
        <span class="layer-tag-index">✓</span>
        <span class="layer-tag-label">${esc(labelFor("press", null))}</span>
      </li>`);
    }
    return tags.length ? `<ol class="layer-tags" aria-label="${esc(options.tagsLabel || "")}">${tags.join("")}</ol>` : "";
  }

  /**
   * renderCrossSection(layers, cellType, options)
   *   layers  : [{ partKey, quality, offset }] in assembly order (bottom → top)
   *   options : { pressed, animate, showDie, ghostPartKey, title, emptyText,
   *               labelFor(partKey, layer), tagsLabel, hint }
   * Returns a <figure> containing the CAD-style SVG and a semantic layer-tag list.
   */
  function renderCrossSection(layers, cellType, options) {
    const opts = Object.assign({ pressed: false, animate: false, showDie: false }, options || {});
    const list = Array.isArray(layers) ? layers : [];
    const id = nextId("xs");
    opts.id = id;
    const labelFor = typeof opts.labelFor === "function" ? opts.labelFor : (key) => defaultLabel(key, cellType);
    const layout = computeLayout(list, opts.pressed);
    if (!layout.cap) {
      opts.pressed = false;
    }

    const parts = [];
    /* Centre axis + dimension annotation (CAD style). */
    parts.push(`<line class="xs-axis" x1="${CX}" x2="${CX}" y1="${RIM_Y - 14}" y2="${CAN_BOTTOM + 10}" stroke="#A1A1AA" stroke-width="0.7" stroke-dasharray="8 3 2 3"/>`);
    parts.push(`<g class="xs-dim" font-size="8.5" fill="#71717A" font-family="inherit">
      <path d="M${WALL_X - 3.75} ${CAN_BOTTOM + 12} H${mirror(WALL_X) + 3.75}" stroke="#A1A1AA" stroke-width="0.7"/>
      <path d="M${WALL_X - 3.75} ${CAN_BOTTOM + 8} v8 M${mirror(WALL_X) + 3.75} ${CAN_BOTTOM + 8} v8" stroke="#A1A1AA" stroke-width="0.7"/>
      <text x="${CX}" y="${CAN_BOTTOM + 24}" text-anchor="middle">Ø20.0 mm · CR2032</text>
    </g>`);

    if (!list.length) {
      parts.push(`<path d="M${WALL_X} ${RIM_Y} V${CAN_BOTTOM} H${mirror(WALL_X)} V${RIM_Y}" fill="none" stroke="#D4D4D8" stroke-width="1.2" stroke-dasharray="5 4"/>`);
      if (opts.emptyText) {
        parts.push(`<text x="${CX}" y="${(RIM_Y + FLOOR_TOP) / 2}" text-anchor="middle" font-size="11" fill="#71717A" font-family="inherit">${esc(opts.emptyText)}</text>`);
      }
    }

    /* Draw order: wetting under translucent parts, then solids, gasket, cap, can walls on top. */
    if (layout.hasCan) {
      parts.push(drawCan(layout, opts));
    }
    layout.items.forEach((item) => {
      if (item.key === "electrode") {
        parts.push(drawElectrode(item, cellType, id));
      } else if (POROUS_PARTS.includes(item.key)) {
        parts.push(drawPorous(item, id));
      } else if (item.key === "lithiumDisk") {
        parts.push(drawLithiumDisk(item, id));
      } else if (item.key === "spring") {
        parts.push(drawSpring(item, opts, id));
      }
    });
    layout.wets.forEach((wet) => parts.push(drawWetting(wet, layout, id)));
    if (layout.gasket) {
      parts.push(drawGasket(layout, opts));
    }
    if (layout.cap) {
      parts.push(drawCap(layout, opts));
    }
    if (opts.ghostPartKey && STACK_PARTS.concat(["bottomCap", "gasket", "topCap", "electrolyte"]).includes(opts.ghostPartKey)) {
      parts.push(`<g class="xs-ghost">${drawGhost(layout, opts.ghostPartKey)}</g>`);
    }
    if (opts.showDie || opts.pressed) {
      parts.push(drawDie(layout, opts));
    }

    /* Misalignment flags: thin red tick at the shifted edge of any offset solid. */
    layout.items.forEach((item) => {
      if (Math.abs(item.dx) >= 4 && HALF_W[item.key === "lithiumDisk" ? "spacer" : item.key]) {
        const half = HALF_W[item.key === "lithiumDisk" ? "spacer" : item.key];
        const edge = item.dx > 0 ? CX + half + item.dx : CX - half + item.dx;
        parts.push(`<path class="xs-flag" d="M${n1(edge)} ${n1(item.top - 3)} v${n1(item.bottom - item.top + 6)}" stroke="${RED}" stroke-width="1" stroke-dasharray="2 1.5"/>`);
      }
    });

    const title = opts.title || "CR2032 cross-section";
    const svg = `<svg class="xs-svg" viewBox="0 ${RIM_Y - 70} ${VB_W} ${VB_H}" role="img" aria-labelledby="${id}-title"
        preserveAspectRatio="xMidYMid meet" style="width:100%;height:auto;display:block;font-variant-numeric:tabular-nums">
      <title id="${id}-title">${esc(title)}</title>
      ${crossDefs(id)}
      ${parts.join("")}
    </svg>`;

    return `<figure class="cell-xsection${opts.pressed ? " is-pressed" : ""}" data-cell="${esc(cellType)}">
      ${svg}
      <figcaption class="xs-caption">
        ${opts.hint ? `<p class="xs-hint">${esc(opts.hint)}</p>` : ""}
        ${buildTags(list, cellType, opts, labelFor)}
      </figcaption>
    </figure>`;
  }

  window.COIN_CELL_VISUALS = {
    renderPart,
    renderLayer,
    renderCrossSection,
    renderMascot,
    /* Read-only geometry snapshot (for tests / layout checks). */
    geometry: Object.freeze({
      FLOOR_TOP,
      RIM_Y,
      HALF_W: Object.freeze(Object.assign({}, HALF_W)),
      GASKET: Object.freeze(Object.assign({}, GASKET)),
      computeLayout
    })
  };
})();
