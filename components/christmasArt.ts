/**
 * Dibujos de la animación navideña (2026-12-22, pedido del usuario: «que no sean simples, quiero
 * que sean profesionales»): árbol, muñeco de nieve y Papá Noel en su trineo con renos. Son SVG
 * hechos a mano (degradados, sombras y brillos) para que no dependan de internet ni de licencias.
 * Las partes que se mueven llevan una clase `xa-…`; la animación vive en `index.css`.
 *
 * Son textos fijos, sin datos del usuario: se insertan como SVG tal cual.
 */

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Estrella de cinco puntas centrada en (cx, cy). */
const starPoints = (cx: number, cy: number, outer: number, inner: number) =>
  Array.from({ length: 10 }, (_, i) => {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${r1(cx + radius * Math.cos(angle))},${r1(cy + radius * Math.sin(angle))}`;
  }).join(" ");

/** Un piso del árbol: lados algo cóncavos y el borde de abajo en ondas, como ramas que cuelgan. */
const tierPath = (cx: number, top: number, bottom: number, w: number) => {
  const h = bottom - top;
  const n = Math.max(4, Math.round((w * 2) / 26));
  const step = (w * 2) / n;
  let d = `M${cx},${top} Q${r1(cx - w * 0.42)},${r1(top + h * 0.62)} ${r1(cx - w)},${bottom}`;
  for (let i = 0; i < n; i++) {
    const x0 = cx - w + step * i;
    d += ` Q${r1(x0 + step / 2)},${r1(bottom + 11)} ${r1(x0 + step)},${bottom}`;
  }
  d += ` Q${r1(cx + w * 0.42)},${r1(top + h * 0.62)} ${cx},${top}Z`;
  return d;
};

/** Nieve sobre las puntas de un piso: solo el borde de las ondas. */
const tierSnow = (cx: number, bottom: number, w: number) => {
  const n = Math.max(4, Math.round((w * 2) / 26));
  const step = (w * 2) / n;
  let d = "";
  for (let i = 0; i < n; i++) {
    if (i % 3 === 2) continue;
    const x0 = cx - w + step * i;
    d += `M${r1(x0 + 2)},${bottom - 1} Q${r1(x0 + step / 2)},${r1(bottom + 8)} ${r1(x0 + step - 2)},${bottom - 1} `;
  }
  return d;
};

/** Agujas: trazos cortos más oscuros que salen del tronco hacia afuera. */
const tierNeedles = (cx: number, top: number, bottom: number, w: number) => {
  const h = bottom - top;
  let d = "";
  for (let side = -1; side <= 1; side += 2) {
    for (let k = 1; k <= 3; k++) {
      const y = top + h * (0.3 + k * 0.18);
      const reach = w * (0.25 + k * 0.17);
      d += `M${cx + side * 4},${r1(y - 10)} Q${r1(cx + side * reach * 0.5)},${r1(y - 4)} ${r1(cx + side * reach)},${r1(y + 6)} `;
    }
  }
  return d;
};

const ORNAMENTS: Array<[number, number, number, string]> = [
  [108, 96, 6.5, "red"], [150, 102, 6, "gold"],
  [94, 146, 7.5, "blue"], [132, 140, 7, "red"], [166, 150, 7, "gold"],
  [78, 198, 8, "gold"], [118, 192, 8, "blue"], [158, 200, 8, "red"], [194, 194, 7, "silver"],
  [64, 252, 8.5, "red"], [104, 246, 8.5, "silver"], [146, 254, 9, "gold"], [186, 248, 8.5, "blue"], [214, 256, 7.5, "red"],
];

const LIGHTS: Array<[number, number, string]> = [
  [122, 70, "#ffd166"], [140, 80, "#ef476f"], [102, 82, "#06d6a0"],
  [86, 124, "#ffd166"], [114, 120, "#4cc9f0"], [150, 124, "#ef476f"], [176, 130, "#06d6a0"],
  [70, 176, "#ef476f"], [98, 172, "#ffd166"], [140, 170, "#4cc9f0"], [178, 176, "#ffd166"], [206, 176, "#ef476f"],
  [54, 232, "#4cc9f0"], [84, 226, "#ef476f"], [126, 222, "#06d6a0"], [168, 226, "#ffd166"], [200, 226, "#4cc9f0"], [228, 234, "#ef476f"],
];

const ornamentGradients = `
  <radialGradient id="xa-orn-red" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#ff8a80"/><stop offset=".45" stop-color="#e53935"/><stop offset="1" stop-color="#7f1010"/></radialGradient>
  <radialGradient id="xa-orn-gold" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#fff59d"/><stop offset=".45" stop-color="#fbc02d"/><stop offset="1" stop-color="#9a6a00"/></radialGradient>
  <radialGradient id="xa-orn-blue" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#9be7ff"/><stop offset=".45" stop-color="#1e88e5"/><stop offset="1" stop-color="#0b3d7a"/></radialGradient>
  <radialGradient id="xa-orn-silver" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#cfd8dc"/><stop offset="1" stop-color="#607d8b"/></radialGradient>`;

const glowFilter = (id: string, blur: number) =>
  `<filter id="${id}" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="${blur}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;

/** Arbolito con adornos, luces que titilan, estrella y regalos. viewBox 260 × 330. */
export const treeSvg = (): string => {
  const cx = 130;
  const tiers: Array<[number, number, number]> = [
    [150, 268, 124],
    [108, 216, 100],
    [70, 162, 76],
    [38, 110, 52],
  ];
  const garlands = tiers.slice(0, 3).map(([top, bottom, w]) => {
    const h = bottom - top;
    const y0 = r1(top + h * 0.5);
    return `M${r1(cx - w * 0.62)},${y0} Q${cx},${r1(top + h * 0.98)} ${r1(cx + w * 0.62)},${r1(y0 - 6)}`;
  });
  return `<svg viewBox="0 0 260 330" xmlns="http://www.w3.org/2000/svg" class="xa-tree">
  <defs>
    <linearGradient id="xa-leaf" x1="0" x2="1"><stop offset="0" stop-color="#1d6b2c"/><stop offset=".42" stop-color="#3fa34d"/><stop offset=".6" stop-color="#2e8a3c"/><stop offset="1" stop-color="#124d1e"/></linearGradient>
    <linearGradient id="xa-leaf-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#03210b" stop-opacity=".38"/></linearGradient>
    <linearGradient id="xa-trunk" x1="0" x2="1"><stop offset="0" stop-color="#4e2f1f"/><stop offset=".5" stop-color="#7a4a30"/><stop offset="1" stop-color="#3b2216"/></linearGradient>
    <radialGradient id="xa-ground" cx=".5" cy=".35" r=".7"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c9d9ee"/></radialGradient>
    <linearGradient id="xa-star" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff8c4"/><stop offset=".5" stop-color="#ffd54f"/><stop offset="1" stop-color="#f29f05"/></linearGradient>
    <radialGradient id="xa-star-halo"><stop offset="0" stop-color="#fff3b0" stop-opacity=".95"/><stop offset=".4" stop-color="#ffd54f" stop-opacity=".45"/><stop offset="1" stop-color="#ffd54f" stop-opacity="0"/></radialGradient>
    <linearGradient id="xa-bead" x1="0" x2="1"><stop offset="0" stop-color="#ffe082"/><stop offset="1" stop-color="#d4a017"/></linearGradient>
    <linearGradient id="xa-gift-red" x1="0" x2="1"><stop offset="0" stop-color="#b71c1c"/><stop offset=".6" stop-color="#e53935"/><stop offset="1" stop-color="#c62828"/></linearGradient>
    <linearGradient id="xa-gift-blue" x1="0" x2="1"><stop offset="0" stop-color="#0d47a1"/><stop offset=".6" stop-color="#1e88e5"/><stop offset="1" stop-color="#1565c0"/></linearGradient>
    <linearGradient id="xa-gift-green" x1="0" x2="1"><stop offset="0" stop-color="#1b5e20"/><stop offset=".6" stop-color="#43a047"/><stop offset="1" stop-color="#2e7d32"/></linearGradient>
    ${ornamentGradients}
    ${glowFilter("xa-glow", 2.4)}
    ${glowFilter("xa-glow-big", 5)}
  </defs>
  <ellipse cx="130" cy="304" rx="124" ry="20" fill="url(#xa-ground)"/>
  <ellipse cx="130" cy="300" rx="70" ry="7" fill="#9fb4d1" opacity=".45"/>
  <rect x="116" y="262" width="28" height="40" rx="4" fill="url(#xa-trunk)"/>
  ${tiers
    .map(
      ([top, bottom, w]) => `
  <path d="${tierPath(cx, top, bottom, w)}" fill="url(#xa-leaf)"/>
  <path d="${tierPath(cx, top, bottom, w)}" fill="url(#xa-leaf-shade)"/>
  <path d="${tierNeedles(cx, top, bottom, w)}" fill="none" stroke="#0f3f18" stroke-width="2.2" stroke-linecap="round" opacity=".45"/>
  <path d="${tierNeedles(cx, top + 3, bottom - 3, w * 0.9)}" fill="none" stroke="#7fd08a" stroke-width="1.3" stroke-linecap="round" opacity=".35"/>
  <path d="${tierSnow(cx, bottom, w)}" fill="none" stroke="#f4f8ff" stroke-width="6" stroke-linecap="round" opacity=".92"/>`,
    )
    .join("")}
  ${garlands
    .map(
      (d) => `
  <path d="${d}" fill="none" stroke="#b8860b" stroke-width="1.4" opacity=".7"/>
  <path d="${d}" fill="none" stroke="url(#xa-bead)" stroke-width="5" stroke-linecap="round" stroke-dasharray="0 7.5"/>`,
    )
    .join("")}
  ${ORNAMENTS.map(
    ([x, y, r, c], i) => `
  <g class="xa-orn" style="animation-delay:${(i * 0.17).toFixed(2)}s; transform-origin:${x}px ${y - r - 4}px">
    <line x1="${x}" y1="${y - r - 5}" x2="${x}" y2="${y - r - 1}" stroke="#d4a017" stroke-width="1.2"/>
    <rect x="${x - 2.6}" y="${y - r - 2.4}" width="5.2" height="3.2" rx="1" fill="#e0b43a"/>
    <circle cx="${x}" cy="${y}" r="${r}" fill="url(#xa-orn-${c})"/>
    <ellipse cx="${r1(x - r * 0.35)}" cy="${r1(y - r * 0.4)}" rx="${r1(r * 0.32)}" ry="${r1(r * 0.2)}" fill="#fff" opacity=".75" transform="rotate(-30 ${r1(x - r * 0.35)} ${r1(y - r * 0.4)})"/>
  </g>`,
  ).join("")}
  ${LIGHTS.map(
    ([x, y, c], i) =>
      `<circle class="xa-light" cx="${x}" cy="${y}" r="3.4" fill="${c}" filter="url(#xa-glow)" style="animation-delay:${((i * 0.37) % 1.6).toFixed(2)}s"/>`,
  ).join("\n  ")}
  <circle class="xa-star-halo" cx="130" cy="34" r="34" fill="url(#xa-star-halo)"/>
  <polygon class="xa-star" points="${starPoints(130, 34, 22, 9.5)}" fill="url(#xa-star)" stroke="#e08a00" stroke-width="1.4" stroke-linejoin="round" filter="url(#xa-glow-big)"/>
  <polygon points="${starPoints(127, 31, 7, 3)}" fill="#fffde7" opacity=".9"/>
  <g>
    <rect x="34" y="270" width="50" height="38" rx="3" fill="url(#xa-gift-red)"/>
    <rect x="30" y="262" width="58" height="11" rx="3" fill="#ef5350"/>
    <rect x="54" y="262" width="10" height="46" fill="#ffd54f"/>
    <path d="M59,262 C46,246 36,254 46,262 Z M59,262 C72,246 82,254 72,262 Z" fill="#ffca28" stroke="#d4a017" stroke-width="1"/>
    <rect x="180" y="278" width="44" height="30" rx="3" fill="url(#xa-gift-blue)"/>
    <rect x="176" y="271" width="52" height="10" rx="3" fill="#42a5f5"/>
    <rect x="197" y="271" width="9" height="37" fill="#eceff1"/>
    <path d="M201,271 C190,258 182,264 190,271 Z M201,271 C212,258 220,264 212,271 Z" fill="#ffffff" stroke="#b0bec5" stroke-width="1"/>
    <rect x="150" y="290" width="30" height="20" rx="2.5" fill="url(#xa-gift-green)"/>
    <rect x="147" y="285" width="36" height="7" rx="2" fill="#66bb6a"/>
    <rect x="161" y="285" width="7" height="25" fill="#ef5350"/>
  </g>
</svg>`;
};

/** Muñeco de nieve con sombrero, bufanda y un brazo que saluda. viewBox 230 × 300. */
export const snowmanSvg = (): string => `<svg viewBox="0 0 230 300" xmlns="http://www.w3.org/2000/svg" class="xa-snowman">
  <defs>
    <radialGradient id="xa-snow-ball" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#f1f6fc"/><stop offset=".85" stop-color="#d3e1f1"/><stop offset="1" stop-color="#b5c9e2"/></radialGradient>
    <radialGradient id="xa-coal" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#6b6b6b"/><stop offset=".5" stop-color="#2b2b2b"/><stop offset="1" stop-color="#0a0a0a"/></radialGradient>
    <linearGradient id="xa-carrot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb74d"/><stop offset=".5" stop-color="#fb8c00"/><stop offset="1" stop-color="#d84315"/></linearGradient>
    <linearGradient id="xa-scarf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ef5350"/><stop offset="1" stop-color="#b71c1c"/></linearGradient>
    <linearGradient id="xa-hat" x1="0" x2="1"><stop offset="0" stop-color="#121212"/><stop offset=".35" stop-color="#3d3d3d"/><stop offset=".55" stop-color="#1f1f1f"/><stop offset="1" stop-color="#050505"/></linearGradient>
    <radialGradient id="xa-cheek"><stop offset="0" stop-color="#ff8a9b" stop-opacity=".7"/><stop offset="1" stop-color="#ff8a9b" stop-opacity="0"/></radialGradient>
    <radialGradient id="xa-snow-ground" cx=".5" cy=".4" r=".7"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c9d9ee"/></radialGradient>
  </defs>
  <ellipse cx="115" cy="282" rx="104" ry="16" fill="url(#xa-snow-ground)"/>
  <ellipse cx="118" cy="279" rx="62" ry="7" fill="#8fa6c6" opacity=".45"/>
  <g class="xa-arm-left">
    <path d="M62,148 L22,122" stroke="#5d4037" stroke-width="5" stroke-linecap="round"/>
    <path d="M34,130 L24,112 M28,126 L14,124" stroke="#5d4037" stroke-width="3.2" stroke-linecap="round"/>
  </g>
  <g class="xa-arm-wave" style="transform-origin:160px 146px">
    <path d="M160,146 L204,104" stroke="#5d4037" stroke-width="5" stroke-linecap="round"/>
    <path d="M196,112 L198,92 M200,108 L216,102" stroke="#5d4037" stroke-width="3.2" stroke-linecap="round"/>
  </g>
  <circle cx="115" cy="222" r="60" fill="url(#xa-snow-ball)"/>
  <path d="M60,238 Q115,290 170,238" fill="none" stroke="#a9bfdc" stroke-width="3" opacity=".35"/>
  <ellipse cx="117" cy="178" rx="38" ry="9" fill="#8fa6c6" opacity=".4"/>
  <circle cx="115" cy="140" r="45" fill="url(#xa-snow-ball)"/>
  <ellipse cx="117" cy="106" rx="28" ry="7" fill="#8fa6c6" opacity=".4"/>
  <circle cx="115" cy="76" r="33" fill="url(#xa-snow-ball)"/>
  <circle cx="115" cy="124" r="5" fill="url(#xa-coal)"/>
  <circle cx="115" cy="146" r="5.4" fill="url(#xa-coal)"/>
  <circle cx="115" cy="168" r="5.8" fill="url(#xa-coal)"/>
  <circle cx="115" cy="206" r="6.4" fill="url(#xa-coal)"/>
  <circle cx="115" cy="230" r="6.6" fill="url(#xa-coal)"/>
  <g class="xa-scarf">
    <path d="M80,100 Q115,118 150,100 L152,112 Q115,132 78,112 Z" fill="url(#xa-scarf)"/>
    <path d="M92,108 L96,120 M108,112 L110,125 M124,112 L122,125 M140,107 L136,120" stroke="#ffffff" stroke-width="4" opacity=".85"/>
    <g class="xa-scarf-tail" style="transform-origin:140px 112px">
      <path d="M134,112 L150,112 L160,162 L142,166 Z" fill="url(#xa-scarf)"/>
      <path d="M140,126 L153,124 M144,142 L157,140" stroke="#ffffff" stroke-width="4" opacity=".85"/>
      <path d="M144,166 L143,174 M148,165 L148,173 M152,164 L153,172 M156,163 L158,171" stroke="#c62828" stroke-width="2.2" stroke-linecap="round"/>
    </g>
  </g>
  <ellipse cx="101" cy="84" rx="9" ry="6" fill="url(#xa-cheek)"/>
  <ellipse cx="133" cy="84" rx="9" ry="6" fill="url(#xa-cheek)"/>
  <g class="xa-eyes">
    <circle cx="104" cy="70" r="4.6" fill="url(#xa-coal)"/>
    <circle cx="127" cy="70" r="4.6" fill="url(#xa-coal)"/>
    <circle cx="102.6" cy="68.4" r="1.4" fill="#fff"/>
    <circle cx="125.6" cy="68.4" r="1.4" fill="#fff"/>
  </g>
  <path d="M114,78 L158,86 L114,88 Z" fill="url(#xa-carrot)"/>
  <path d="M124,81 L126,87 M134,83 L135,87 M144,85 L145,87" stroke="#bf360c" stroke-width="1.2" opacity=".7"/>
  ${[[99, 92], [106, 96.5], [115, 98], [124, 96.5], [131, 92]]
    .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.4" fill="url(#xa-coal)"/>`)
    .join("")}
  <g class="xa-hat" style="transform-origin:115px 50px">
    <ellipse cx="115" cy="49" rx="40" ry="8" fill="url(#xa-hat)"/>
    <path d="M90,48 L93,6 Q115,0 137,6 L140,48 Q115,54 90,48 Z" fill="url(#xa-hat)"/>
    <ellipse cx="115" cy="6" rx="22" ry="4.5" fill="#2a2a2a"/>
    <path d="M91,36 Q115,42 139,36 L139.6,45 Q115,51 90.4,45 Z" fill="#c62828"/>
    <path d="M124,40 C130,30 140,32 138,40 C132,38 128,42 124,40 Z" fill="#2e7d32"/>
    <path d="M124,40 C128,30 120,26 116,34 C120,36 120,40 124,40 Z" fill="#388e3c"/>
    <circle cx="124" cy="40" r="3" fill="#e53935"/><circle cx="128.5" cy="42" r="2.6" fill="#d32f2f"/><circle cx="123" cy="44.5" r="2.4" fill="#b71c1c"/>
    <path d="M100,10 L101,44" stroke="#ffffff" stroke-width="2" opacity=".12"/>
  </g>
</svg>`;

/** Un reno galopando hacia la derecha. Coordenadas propias de 0 a 130. */
const reindeer = (x: number, y: number, rudolph: boolean, delay: string) => `
  <g transform="translate(${x} ${y})">
  <g class="xa-deer" style="animation-delay:${delay}">
    <path d="M26,58 Q16,72 6,86" stroke="#4a2c17" stroke-width="7" stroke-linecap="round" fill="none"/>
    <path d="M34,60 Q26,76 14,92" stroke="#6b4226" stroke-width="7" stroke-linecap="round" fill="none"/>
    <path d="M4,86 L8,92 M12,92 L16,96" stroke="#2b1a10" stroke-width="7" stroke-linecap="round"/>
    <path d="M76,60 Q92,68 98,58" stroke="#4a2c17" stroke-width="7" stroke-linecap="round" fill="none"/>
    <path d="M70,62 Q80,78 92,84" stroke="#6b4226" stroke-width="7" stroke-linecap="round" fill="none"/>
    <path d="M98,56 L102,52 M92,84 L98,86" stroke="#2b1a10" stroke-width="7" stroke-linecap="round"/>
    <path d="M14,46 Q8,40 14,36 Q20,40 18,46 Z" fill="#f5f0e6"/>
    <ellipse cx="50" cy="52" rx="36" ry="18" fill="url(#xa-deer-body)" transform="rotate(-8 50 52)"/>
    <ellipse cx="50" cy="61" rx="25" ry="7" fill="#e3c59c" opacity=".85" transform="rotate(-8 50 61)"/>
    <path d="M70,50 Q78,30 88,14 L102,22 Q92,38 86,56 Z" fill="url(#xa-deer-body)"/>
    <path d="M86,40 Q92,30 98,22" stroke="#e3c59c" stroke-width="4" stroke-linecap="round" opacity=".7"/>
    <path d="M90,8 Q84,-6 72,-12 M84,-2 Q78,-2 74,-6 M80,-8 Q80,-16 76,-22" stroke="url(#xa-antler)" stroke-width="3.4" stroke-linecap="round" fill="none"/>
    <path d="M98,6 Q102,-10 96,-22 M100,-6 Q108,-10 110,-16 M98,-14 Q92,-18 90,-24" stroke="url(#xa-antler)" stroke-width="3.4" stroke-linecap="round" fill="none"/>
    <path d="M86,10 Q76,4 74,12 Q80,14 86,14 Z" fill="#7a4a2a"/>
    <ellipse cx="99" cy="18" rx="14" ry="10" fill="url(#xa-deer-body)" transform="rotate(16 99 18)"/>
    <ellipse cx="111" cy="25" rx="9" ry="6.5" fill="#c79a6b" transform="rotate(16 111 25)"/>
    <circle cx="100" cy="13" r="2.4" fill="#1a1a1a"/><circle cx="99.2" cy="12.2" r=".8" fill="#fff"/>
    ${
      rudolph
        ? `<circle class="xa-nose" cx="119" cy="27" r="5.6" fill="url(#xa-red-nose)" filter="url(#xa-nose-glow)"/>`
        : `<circle cx="118.5" cy="27" r="3.6" fill="#2b1a10"/>`
    }
    <path d="M70,40 Q74,52 72,66" stroke="#c62828" stroke-width="6" fill="none" stroke-linecap="round"/>
    <circle cx="73" cy="46" r="3.4" fill="url(#xa-bell)"/><circle cx="74" cy="56" r="3.4" fill="url(#xa-bell)"/><circle cx="73" cy="64" r="3" fill="url(#xa-bell)"/>
    <path d="M30,38 Q48,34 70,40" stroke="#c62828" stroke-width="4" fill="none"/>
  </g>
  </g>`;

/** Papá Noel en su trineo, con dos renos (el de adelante con la nariz roja). viewBox 560 × 230. */
export const santaSleighSvg = (): string => `<svg viewBox="0 0 560 230" xmlns="http://www.w3.org/2000/svg" class="xa-santa">
  <defs>
    <linearGradient id="xa-sleigh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ef5350"/><stop offset=".5" stop-color="#c62828"/><stop offset="1" stop-color="#7f1010"/></linearGradient>
    <linearGradient id="xa-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".5" stop-color="#f6c445"/><stop offset="1" stop-color="#b8860b"/></linearGradient>
    <linearGradient id="xa-suit" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f44336"/><stop offset=".6" stop-color="#c62828"/><stop offset="1" stop-color="#8e1414"/></linearGradient>
    <radialGradient id="xa-fur" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#f2f4f7"/><stop offset="1" stop-color="#c9d3df"/></radialGradient>
    <radialGradient id="xa-skin" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#ffe0cc"/><stop offset=".7" stop-color="#f6c1a1"/><stop offset="1" stop-color="#d9967a"/></radialGradient>
    <linearGradient id="xa-sack" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a1887f"/><stop offset=".5" stop-color="#8d6e63"/><stop offset="1" stop-color="#5d4037"/></linearGradient>
    <linearGradient id="xa-deer-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a86d42"/><stop offset=".6" stop-color="#8a5530"/><stop offset="1" stop-color="#5e3719"/></linearGradient>
    <linearGradient id="xa-antler" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#8d6e63"/><stop offset="1" stop-color="#d7c2a8"/></linearGradient>
    <radialGradient id="xa-red-nose" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ffcdd2"/><stop offset=".4" stop-color="#ff1744"/><stop offset="1" stop-color="#b0001e"/></radialGradient>
    <radialGradient id="xa-bell" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fffde7"/><stop offset=".5" stop-color="#fbc02d"/><stop offset="1" stop-color="#a0700a"/></radialGradient>
    ${glowFilter("xa-nose-glow", 3.2)}
    ${ornamentGradients}
  </defs>
  <path d="M180,150 C230,146 250,120 300,112 M206,150 C260,148 300,128 420,112" stroke="#f5deb3" stroke-width="1.6" fill="none" opacity=".85"/>
  ${reindeer(272, 70, false, "-.25s")}
  ${reindeer(400, 58, true, "0s")}
  <g class="xa-sleigh">
    <path d="M24,200 L186,200 Q222,200 222,170 Q222,152 206,156" stroke="url(#xa-gold)" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M58,170 L52,200 M110,172 L110,200 M162,170 L168,200" stroke="url(#xa-gold)" stroke-width="4" stroke-linecap="round"/>
    <path d="M42,70 Q30,58 44,48 Q60,40 64,62 Q66,74 60,84 L70,174 Q40,176 36,150 Z" fill="#c9a0dc" opacity="0"/>
    <g>
      <path d="M46,110 Q30,70 62,56 Q92,44 112,70 Q122,96 104,118 Z" fill="url(#xa-sack)"/>
      <path d="M58,70 Q72,80 66,100 M86,62 Q96,80 92,104" stroke="#4e342e" stroke-width="1.5" fill="none" opacity=".5"/>
      <rect x="58" y="40" width="26" height="24" rx="2" fill="#1e88e5" transform="rotate(-12 71 52)"/>
      <rect x="68" y="38" width="6" height="26" fill="#ffd54f" transform="rotate(-12 71 52)"/>
      <rect x="84" y="46" width="22" height="20" rx="2" fill="#43a047" transform="rotate(10 95 56)"/>
      <rect x="92" y="44" width="5" height="22" fill="#ef5350" transform="rotate(10 95 56)"/>
      <circle cx="78" cy="40" r="5" fill="url(#xa-orn-gold)"/>
    </g>
    <g class="xa-santa-body">
      <path d="M118,128 Q114,84 140,74 Q168,66 182,92 Q192,112 186,128 Z" fill="url(#xa-suit)"/>
      <path d="M148,74 Q144,100 150,128" stroke="url(#xa-fur)" stroke-width="10" fill="none"/>
      <rect x="120" y="112" width="66" height="10" rx="3" fill="#1b1b1b"/>
      <rect x="143" y="109" width="16" height="16" rx="3" fill="none" stroke="url(#xa-gold)" stroke-width="3.4"/>
      <path d="M128,96 Q140,112 166,108" stroke="url(#xa-suit)" stroke-width="13" stroke-linecap="round" fill="none"/>
      <circle cx="170" cy="108" r="7" fill="#1b1b1b"/>
      <path d="M170,108 C196,112 230,126 280,118" stroke="#f5deb3" stroke-width="1.8" fill="none"/>
      <g class="xa-wave" style="transform-origin:178px 88px">
        <path d="M176,90 Q196,74 204,50" stroke="url(#xa-suit)" stroke-width="13" stroke-linecap="round" fill="none"/>
        <ellipse cx="204" cy="50" rx="9" ry="5" fill="url(#xa-fur)" transform="rotate(-62 204 50)"/>
        <path d="M200,44 Q198,30 206,26 Q214,26 214,38 L216,30 Q222,30 220,40 Q218,48 208,48 Z" fill="#fafafa" stroke="#cfd8dc" stroke-width="1"/>
      </g>
      <circle cx="152" cy="54" r="18" fill="url(#xa-skin)"/>
      <path d="M130,56 Q128,92 152,96 Q178,92 174,56 Q166,70 152,70 Q138,70 130,56 Z" fill="url(#xa-fur)"/>
      <path d="M136,74 Q142,86 150,84 M156,84 Q164,86 168,74" stroke="#d5dde6" stroke-width="1.4" fill="none"/>
      <path d="M140,62 Q146,58 152,63 Q158,58 164,62 Q160,68 152,66 Q144,68 140,62 Z" fill="#ffffff" stroke="#d5dde6" stroke-width=".8"/>
      <circle cx="152" cy="58" r="4.4" fill="#ee9a85"/>
      <circle cx="151" cy="56.6" r="1.3" fill="#fff" opacity=".7"/>
      <path d="M142,49 Q145,46 148,49 M156,49 Q159,46 162,49" stroke="#3e2723" stroke-width="2" stroke-linecap="round" fill="none"/>
      <path d="M140,44 Q145,41 149,43 M155,43 Q159,41 164,44" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" fill="none"/>
      <ellipse cx="139" cy="57" rx="5" ry="3.5" fill="#ff8a80" opacity=".45"/>
      <ellipse cx="165" cy="57" rx="5" ry="3.5" fill="#ff8a80" opacity=".45"/>
      <g class="xa-santa-hat" style="transform-origin:152px 40px">
        <path d="M134,40 Q140,14 166,18 Q176,22 170,40 Z" fill="url(#xa-suit)"/>
        <path d="M150,20 Q130,12 118,30" stroke="url(#xa-suit)" stroke-width="10" stroke-linecap="round" fill="none"/>
        <circle cx="116" cy="34" r="7" fill="url(#xa-fur)"/>
        <rect x="131" y="36" width="42" height="10" rx="5" fill="url(#xa-fur)"/>
      </g>
    </g>
    <path d="M30,108 Q16,108 18,124 L22,160 Q26,182 56,184 L178,184 Q206,184 214,160 L224,128 Q228,118 218,116 Q210,116 206,126 L196,140 L118,140 L56,136 L50,110 Q46,104 30,108 Z" fill="url(#xa-sleigh)"/>
    <path d="M30,108 Q16,108 18,124 L22,160 Q26,182 56,184 L178,184 Q206,184 214,160 L224,128 Q228,118 218,116 Q210,116 206,126 L196,140 L118,140 L56,136 L50,110 Q46,104 30,108 Z" fill="none" stroke="url(#xa-gold)" stroke-width="3"/>
    <path d="M70,160 Q84,146 98,160 Q112,174 126,160 Q140,146 154,160 Q168,174 182,160" stroke="url(#xa-gold)" stroke-width="2.6" fill="none"/>
    <circle cx="32" cy="118" r="5" fill="url(#xa-gold)"/>
    <circle cx="216" cy="124" r="5" fill="url(#xa-gold)"/>
    <path d="M36,150 Q40,170 60,174" stroke="#ffffff" stroke-width="3" opacity=".18" fill="none"/>
  </g>
</svg>`;
