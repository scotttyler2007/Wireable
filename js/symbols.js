// Symbol library. Every symbol is defined in grid units (1 unit = G world px)
// with connection points on integer grid coordinates, so everything snaps.

const G = 20;

const COLORS = {
  ink: '#1d2125',
  paper: '#fbfbf8',
  boxFill: '#ffffff',
  accent: '#2563eb',
  // a highlight's tint (REV-201; REV-220: every hover and selection, as a label's halo), and the
  // marquee's fill
  accentSoft: 'rgba(37, 99, 235, 0.3)',
  accentFaint: 'rgba(37, 99, 235, 0.14)',
  muted: '#5f6670',
  danger: '#c8423b',
  version: '#8a9099',
  pinText: '#4a5058',
  casing: '#2b2f33', // the dark edge of a colored wire or a cable's band
  ghost: '#1d2125', // a wire or cable being drawn, whatever color it will get
  grid: '#d8d8d0',
  gridMajor: '#bdbdb3',
};

const FF = `"Segoe UI", Inter, system-ui, -apple-system, sans-serif`;
const FONTS = {
  comp: { weight: 600, size: 12 },
  // a box's own labels (pin numbers, functions, connector, group and sub-group names) are one size (REV-154)
  pin: { weight: 600, size: 11 },
  func: { weight: 500, size: 11 },
  wire: { weight: 500, size: 11 },
  cable: { weight: 600, size: 11 },
  ver: { weight: 500, size: 9 },
  conn: { weight: 700, size: 11 },
  grip: { weight: 600, size: 11 },
  sub: { weight: 500, size: 11 },
};
const TEXT_SIZE = 12; // a text label's size (px) until one is set
const fontCss = (f, scale = 1) => `${f.weight} ${f.size * scale}px ${FF}`;

// Standard wire color abbreviations.
const WIRE_COLORS = [
  ['BLK', 'Black', '#1f1f1f'],
  ['BRN', 'Brown', '#7a4a24'],
  ['RED', 'Red', '#d7263d'],
  ['ORN', 'Orange', '#f28c28'],
  ['YEL', 'Yellow', '#f5d000'],
  ['GRN', 'Green', '#2f9e44'],
  ['BLU', 'Blue', '#1c64d8'],
  ['VIO', 'Violet', '#8b3fd9'],
  ['GRY', 'Gray', '#8d8f94'],
  ['WHT', 'White', '#ffffff'],
  ['PNK', 'Pink', '#f28cb8'],
  ['TAN', 'Tan', '#d2b48c'],
];
const colorHex = (code) => WIRE_COLORS.find((c) => c[0] === code)?.[2] ?? null;

const mctx = document.createElement('canvas').getContext('2d');
function measure(text, font) {
  mctx.font = fontCss(font);
  return mctx.measureText(text || '').width;
}
// How far the drawn letters reach above and below the baseline (not the font's whole line box).
function measureInk(text, font) {
  mctx.font = fontCss(font);
  const m = mctx.measureText(text || 'M');
  return { asc: m.actualBoundingBoxAscent || 0, desc: m.actualBoundingBoxDescent || 0 };
}

// ---------- drawing helpers (local grid frame) ----------
const PI = Math.PI;
const TAU = PI * 2;
const S = (c, f) => { c.beginPath(); f(c); c.stroke(); };
const F = (c, f) => { c.beginPath(); f(c); c.fill(); };
const L = (c, ...p) => { c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); };
const O = (c, x, y, r) => { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); };
// Stroke or fill with a temporary style; the context's own style is restored afterwards.
function styled(c, style, draw) { c.save(); style(c); draw(); c.restore(); }
const dash = (c, f) => styled(c, (c) => { c.setLineDash([0.2, 0.15]); c.lineWidth *= 0.8; }, () => S(c, f));
const thick = (c, k, f) => styled(c, (c) => { c.lineWidth *= k; }, () => S(c, f));
const fillWith = (c, color, f) => styled(c, (c) => { c.fillStyle = color; }, () => F(c, f));
function arrowTo(c, x1, y1, x2, y2, h = 0.24) {
  const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l;
  const bx = x2 - ux * h, by = y2 - uy * h, w = h * 0.5;
  S(c, (c) => L(c, x1, y1, bx, by));
  F(c, (c) => { c.moveTo(x2, y2); c.lineTo(bx - uy * w, by + ux * w); c.lineTo(bx + uy * w, by - ux * w); c.closePath(); });
}
function zig(c, x0, x1, a = 0.3, n = 6) {
  const d = (x1 - x0) / n;
  c.moveTo(x0, 0);
  for (let i = 0; i < n; i++) c.lineTo(x0 + d * (i + 0.5), i % 2 ? a : -a);
  c.lineTo(x1, 0);
}

// A connection point. `la` = label anchor (local), text is always drawn upright.
const pin = (id, x, y, label = '', lax = x, lay = y - 0.45) => ({ id, x, y, label, la: { x: lax, y: lay } });
const twoPins = (len, labels = ['', '']) => [pin('1', 0, 0, labels[0], 0.5, -0.45), pin('2', len, 0, labels[1], len - 0.5, -0.45)];
const sym = (pins, bounds, draw, extra = {}) => ({
  pins, bounds, draw,
  center: extra.center ?? { x: Math.round((bounds.x0 + bounds.x1) / 2), y: 0 },
  rotatable: extra.rotatable ?? true,
  texts: extra.texts,
  box: extra.box,
  labelAt: extra.labelAt,
  glyphs: extra.glyphs,
  under: extra.under, // optional layer drawn beneath wires (wires then cross over it)
  resize: extra.resize, // edges that drag to resize it (js/notes.js; a text block's width, REV-170)
});

// A boxed area in symbol colour with paper fill, so it hides any line beneath it.
function solid(c, f) {
  fillWith(c, COLORS.boxFill, f);
  S(c, f);
}
// A lamp's bulb: a circle of radius LAMP_R with a short ray off each diagonal, out to the corners of
// its bounding square. Its light color's letter goes inside (lampGlyphs).
const LAMP_R = 0.4;
function lampBulb(c, cx, cy) {
  const k = LAMP_R * Math.SQRT1_2;
  O(c, cx, cy, LAMP_R);
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) L(c, cx + sx * LAMP_R, cy + sy * LAMP_R, cx + sx * k, cy + sy * k);
}
const lampGlyphs = (cx, light) => { const s = lightLetter(light); return s ? [{ x: cx, y: 0, s, size: 0.42 }] : undefined; };
// Switch contacts, shared by switches and relays: the common lead and pivot at row y, then one
// contact (single throw, lever open upwards) or two (double throw, lever resting on the lower one).
// A switch's contacts and its lever (REV-421: in its position, `pos`). Single throw: 0 open, 1
// closed. Double throw: 0 to NC (below), 1 off (centre), 2 to NO (above).
function spstContact(c, y, pos = 0) {
  L(c, 0, y, 0.92, y); O(c, 1, y, 0.08);
  O(c, 2, y, 0.08); L(c, 2.08, y, 3, y);
  if (pos) L(c, 1.08, y, 1.92, y); else L(c, 1.06, y - 0.05, 1.95, y - 0.62);
}
function spdtContact(c, y, pos = 0) {
  L(c, 0, y, 0.92, y); O(c, 1, y, 0.08);
  O(c, 2, y - 1, 0.08); O(c, 2, y + 1, 0.08);
  L(c, 2.08, y - 1, 3, y - 1); L(c, 2.08, y + 1, 3, y + 1);
  if (pos === 1) L(c, 1.08, y, 1.9, y);
  else if (pos === 2) L(c, 1.06, y - 0.06, 1.93, y - 0.9);
  else L(c, 1.06, y + 0.06, 1.93, y + 0.9);
}
// where a lever crosses x = 1.5, for the dashed link between poles
const leverMid = (t, pos) => (t === 1 ? (pos ? 0 : -0.32) : [0.48, 0, -0.48][pos] ?? 0.48);

// Letters/signs inside a symbol stay upright however the part is rotated or mirrored.
// Call with ctx in the symbol's local frame; `unit` = screen px per grid unit (for crisp text).
function drawGlyphs(c, sym, rot = 0, mir = false, unit = G) {
  if (!sym.glyphs) return;
  for (const g of sym.glyphs) {
    c.save();
    c.translate(g.x, g.y);
    if (mir) c.scale(-1, 1);
    c.rotate(-rot * Math.PI / 2);
    c.scale(1 / unit, 1 / unit);
    c.font = `700 ${g.size * unit}px ${FF}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    // `dy` offsets in the upright frame, so stacked marks stay stacked when the part is rotated.
    c.fillText(g.s, 0, ((g.dy || 0) + g.size * 0.04) * unit);
    c.restore();
  }
}

// ---------- symbol builders ----------
// A terminal strip's or block's poles (REV-432): one row each, a grid apart, the outline half a grid
// out from the points. A block's two points per pole are joined by a lead (they're one conductor);
// each pole's number sits above its row, between a block's points or off a strip point's top right.
const TERM_R = 0.25;
function terminalRows(n, xs) {
  const x0 = xs[0] - 0.5, x1 = xs[xs.length - 1] + 0.5, top = -0.5, bottom = n - 0.5;
  const pins = [];
  for (let i = 0; i < n; i++) {
    xs.forEach((x, k) => pins.push(pin(xs.length > 1 ? `${i + 1}${'AB'[k]}` : `${i + 1}`, x, i, '')));
  }
  const nx = xs.length > 1 ? (xs[0] + xs[xs.length - 1]) / 2 : xs[0] + 0.33;
  const glyphs = [...Array(n).keys()].map((i) => ({ x: nx, y: i - 0.25, s: String(i + 1), size: 0.3 })); // clear of the rounded top (REV-436)
  return sym(pins, { x0, y0: top, x1, y1: bottom }, (c) => S(c, (c) => {
    rrect(c, x0, top, x1 - x0, bottom - top, TERM_R); // rounded corners (REV-433)
    for (let i = 0; i < n - 1; i++) L(c, x0, i + 0.5, x1, i + 0.5);
    if (xs.length > 1) for (let i = 0; i < n; i++) L(c, xs[0], i, xs[xs.length - 1], i);
  }), { center: { x: Math.round((xs[0] + xs[xs.length - 1]) / 2), y: Math.round((n - 1) / 2) }, glyphs });
}

const BUILDERS = {
  resistor: (p) => sym(twoPins(3), { x0: 0, y0: p.variable ? -0.7 : -0.4, x1: 3, y1: p.variable ? 0.7 : 0.4 }, (c) => {
    S(c, (c) => { L(c, 0, 0, 0.75, 0); zig(c, 0.75, 2.25); L(c, 2.25, 0, 3, 0); });
    if (p.variable) arrowTo(c, 0.95, 0.6, 2.1, -0.62);
  }),

  pot: () => sym([pin('1', 0, 0, '', 0.5, -0.45), pin('2', 4, 0, '', 3.5, -0.45), pin('W', 2, -2, '', 2.55, -1.6)],
    { x0: 0, y0: -2, x1: 4, y1: 0.4 }, (c) => {
      S(c, (c) => { L(c, 0, 0, 1.25, 0); zig(c, 1.25, 2.75); L(c, 2.75, 0, 4, 0); });
      arrowTo(c, 2, -2, 2, -0.36);
    }),

  cap: (p) => sym(twoPins(2), { x0: 0, y0: -0.6, x1: 2, y1: 0.6 }, (c) => {
    if (!p.polar) {
      S(c, (c) => { L(c, 0, 0, 0.85, 0); L(c, 0.85, -0.5, 0.85, 0.5); L(c, 1.15, -0.5, 1.15, 0.5); L(c, 1.15, 0, 2, 0); });
    } else {
      S(c, (c) => {
        L(c, 0, 0, 0.8, 0); L(c, 0.8, -0.5, 0.8, 0.5);
        c.moveTo(1.7 + 0.6 * Math.cos(PI - 0.98), 0.6 * Math.sin(PI - 0.98));
        c.arc(1.7, 0, 0.6, PI - 0.98, PI + 0.98);
        L(c, 1.1, 0, 2, 0);
        L(c, 0.36, -0.66, 0.6, -0.66); L(c, 0.48, -0.78, 0.48, -0.54);
      });
    }
  }),

  inductor: () => sym(twoPins(3), { x0: 0, y0: -0.35, x1: 3, y1: 0.15 }, (c) => S(c, (c) => {
    L(c, 0, 0, 0.75, 0);
    for (let i = 0; i < 4; i++) c.arc(0.9375 + i * 0.375, 0, 0.1875, PI, 0);
    L(c, 2.25, 0, 3, 0);
  })),

  diode: (p) => sym(twoPins(3), { x0: 0, y0: p.led ? -0.95 : -0.45, x1: 3, y1: 0.45 }, (c) => {
    S(c, (c) => {
      L(c, 0, 0, 1.2, 0); L(c, 1.8, 0, 3, 0);
      if (p.zener) L(c, 1.66, -0.45, 1.8, -0.35, 1.8, 0.35, 1.94, 0.45);
      else if (p.schottky) L(c, 1.66, -0.24, 1.66, -0.35, 1.8, -0.35, 1.8, 0.35, 1.94, 0.35, 1.94, 0.24);
      else L(c, 1.8, -0.35, 1.8, 0.35);
    });
    F(c, (c) => { c.moveTo(1.2, -0.35); c.lineTo(1.8, 0); c.lineTo(1.2, 0.35); c.closePath(); });
    if (p.led) { arrowTo(c, 1.45, -0.42, 1.8, -0.85, 0.18); arrowTo(c, 1.75, -0.32, 2.1, -0.75, 0.18); }
  }),

  fuse: () => sym(twoPins(3), { x0: 0, y0: -0.45, x1: 3, y1: 0.45 }, (c) => S(c, (c) => {
    L(c, 0, 0, 0.8, 0);
    c.arc(1.15, 0, 0.35, PI, 0);
    c.arc(1.85, 0, 0.35, PI, 0, true);
    L(c, 2.2, 0, 3, 0);
  })),

  breaker: (p) => sym(twoPins(3), { x0: 0, y0: p.pull ? -1.05 : -0.6, x1: 3, y1: 0.2 }, (c) => S(c, (c) => {
    L(c, 0, 0, 0.9, 0); O(c, 1, 0, 0.1); O(c, 2, 0, 0.1); L(c, 2.1, 0, 3, 0);
    c.moveTo(0.98, -0.14); c.quadraticCurveTo(1.5, -0.86, 2.02, -0.14);
    if (p.pull) { L(c, 1.5, -0.5, 1.5, -0.95); L(c, 1.25, -0.95, 1.75, -0.95); }
  })),

  battery: (p) => {
    // the leads either side are at least 0.9 long, so the + and − marks over them clear the plates (REV-436)
    const n = p.n || 1, gw = (n - 1) * 0.4 + 0.15, len = Math.max(2, Math.ceil(gw + 1.8)), x0 = (len - gw) / 2;
    return sym(twoPins(len, ['+', '−']), { x0: 0, y0: -0.6, x1: len, y1: 0.6 }, (c) => S(c, (c) => {
      L(c, 0, 0, x0, 0);
      for (let i = 0; i < n; i++) {
        const x = x0 + i * 0.4;
        L(c, x, -0.55, x, 0.55);
        L(c, x + 0.15, -0.25, x + 0.15, 0.25);
      }
      L(c, x0 + gw, 0, len, 0);
    }));
  },

  // Lamp: a circle with four short rays at the diagonals (as in the push to test lamp), the light
  // color's letter inside when one is set.
  lamp: (p) => (p.n === 2
    // Dual filament: each filament's input numbered (1, 2) on the left, the shared return (C) on
    // the right. Input 1 goes into the bulb's side, input 2 up into its bottom.
    ? sym([pin('1', 0, 0, '1', 0.4, -0.45), pin('2', 0, 1, '2', 0.4, 0.55), pin('C', 3, 0, '', 2.5, -0.45)],
      { x0: 0, y0: -0.55, x1: 3, y1: 1.3 }, (c) => S(c, (c) => {
        L(c, 0, 0, 1.5 - LAMP_R, 0); lampBulb(c, 1.5, 0); L(c, 1.5 + LAMP_R, 0, 3, 0);
        L(c, 0, 1, 1.5, 1, 1.5, LAMP_R);
      }), { glyphs: lampGlyphs(1.5, p.light) })
    : sym(twoPins(3), { x0: 0, y0: -0.55, x1: 3, y1: 0.55 }, (c) => S(c, (c) => {
      L(c, 0, 0, 1.5 - LAMP_R, 0); lampBulb(c, 1.5, 0); L(c, 1.5 + LAMP_R, 0, 3, 0);
    }), { glyphs: lampGlyphs(1.5, p.light) })),

  // Push to test lamp (annunciator), from reference/push to test lamp.svg: the signal (1) reaches the
  // lamp through a normally closed push contact; the test pin (T) through a normally open one below
  // it. The two contacts are linked (dashed): pressing the lens opens the signal path and closes the
  // test path. The lamp, with rays round it, returns to 2.
  pttlamp: (p) => sym([pin('1', 0, 0, '', 0.3, -0.45), pin('T', 0, 1, 'T', 0.3, 0.55), pin('2', 5, 0, '', 4.7, -0.45)],
    { x0: 0, y0: -0.6, x1: 5, y1: 1.3 }, (c) => {
      S(c, (c) => {
        // normally closed contact on the signal: the bar under the contacts, the button stem through it
        L(c, 0, 0, 0.625, 0); O(c, 0.75, 0, 0.125); O(c, 1.75, 0, 0.125);
        L(c, 0.75, 0.15, 1.75, 0.15); L(c, 1.25, -0.125, 1.25, 0.125);
        L(c, 1.875, 0, 3.35, 0);
        // normally open contact from the test pin, its bar above the contacts, out to the signal side
        L(c, 0, 1, 0.625, 1); O(c, 0.75, 1, 0.125); O(c, 1.75, 1, 0.125);
        L(c, 0.75, 0.75, 1.75, 0.75);
        L(c, 1.875, 1, 2.5, 1, 2.5, 0);
        // the lamp and its rays
        lampBulb(c, 3.75, 0);
        L(c, 3.75 + LAMP_R, 0, 5, 0);
      });
      dash(c, (c) => L(c, 1.25, 0.125, 1.25, 0.75)); // the contacts move together
    }, { glyphs: lampGlyphs(3.75, p.light) }),

  motor: (p) => p.brushed
    // Brushed DC motor: brush blocks sit behind the armature circle, half of each showing.
    ? sym(twoPins(3), { x0: 0, y0: -0.6, x1: 3, y1: 0.6 }, (c) => {
      S(c, (c) => { L(c, 0, 0, 0.69, 0); L(c, 2.31, 0, 3, 0); });
      solid(c, (c) => c.rect(0.69, -0.28, 0.61, 0.56));
      solid(c, (c) => c.rect(1.7, -0.28, 0.61, 0.56));
      solid(c, (c) => O(c, 1.5, 0, 0.55));
    })
    : sym(twoPins(3), { x0: 0, y0: -0.6, x1: 3, y1: 0.6 }, (c) => S(c, (c) => {
      L(c, 0, 0, 0.95, 0); O(c, 1.5, 0, 0.55); L(c, 2.05, 0, 3, 0);
    }), { glyphs: [{ x: 1.5, y: 0, s: 'M', size: 0.62 }] }),

  // Fusible link: IEC-style fuse body on the wire.
  fuselink: () => sym(twoPins(3), { x0: 0, y0: -0.3, x1: 3, y1: 0.3 }, (c) => S(c, (c) => {
    L(c, 0, 0, 3, 0); c.rect(0.75, -0.2, 1.5, 0.4);
  })),

  // Current limiter (aviation): a tall body with a circled fuse wave in the middle.
  limiter: () => sym(twoPins(3), { x0: 0, y0: -0.5, x1: 3, y1: 0.5 }, (c) => {
    S(c, (c) => {
      L(c, 0, 0, 1.16, 0);
      c.arc(1.33, 0, 0.17, PI, 0);
      c.arc(1.67, 0, 0.17, PI, 0, true);
      L(c, 1.84, 0, 3, 0);
      c.rect(0.6, -0.45, 1.8, 0.9);
    });
    S(c, (c) => O(c, 1.5, 0, 0.38));
  }),

  // Rotary switch: contacts on an arc around the lever. Layers (its poles) stack vertically,
  // their levers joined by a dashed mechanical link like a multi-pole switch.
  rotary: (p) => {
    const n = p.n || 4, layers = p.layers || 1, m = Math.floor((n - 1) / 2), pitch = n + 1;
    const b = Math.max(m, n - 1 - m) + 0.5, a = 1.15;
    const arcX = (dy) => 1 + a * Math.sqrt(Math.max(0, 1 - (dy / b) ** 2));
    const pins = [];
    for (let l = 0; l < layers; l++) {
      const oy = l * pitch, pre = layers > 1 ? String.fromCharCode(65 + l) : '';
      pins.push(pin(`C${l}`, 0, oy + m, `${pre}C`, 0.45, oy + m - 0.45));
      for (let k = 0; k < n; k++) pins.push(pin(`${l}_${k + 1}`, 3, oy + k, `${pre}${k + 1}`, 2.62, oy + k - 0.42));
    }
    const at = Math.min(n - 1, p.pos || 0), x0 = arcX(at - m); // the contact the lever points at (REV-421)
    const lastTop = (layers - 1) * pitch;
    return sym(pins, { x0: 0, y0: -0.75, x1: 3, y1: lastTop + n - 1 + 0.25 }, (c) => {
      for (let l = 0; l < layers; l++) {
        const oy = l * pitch, py = oy + m;
        S(c, (c) => {
          L(c, 0, py, 0.92, py); O(c, 1, py, 0.08);
          for (let k = 0; k < n; k++) { const x = arcX(k - m); O(c, x, oy + k, 0.08); L(c, x + 0.08, oy + k, 3, oy + k); }
        });
        const dx = x0 - 1, dy = oy + at - py, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
        arrowTo(c, 1 + ux * 0.1, py + uy * 0.1, x0 - ux * 0.13, oy + at - uy * 0.13, 0.2);
      }
      if (layers > 1) {
        // join the levers nearer the pivot so the link stays clear of the contacts
        const t = 0.35, mx = 1 + (x0 - 1) * t, my = m + (at - m) * t;
        dash(c, (c) => L(c, mx, my, mx, lastTop + my));
      }
    }, { center: { x: 1, y: Math.round((lastTop + n - 1) / 2) } });
  },

  // Slide switch (REV-430): a row of contacts, one more than its throws, each led down to its
  // connection point, its number off the point's top right, clear of a wire's path (REV-431).
  // The slider is a bar with a short stem, bridging two neighbouring contacts;
  // each position moves it one contact along. Poles sit side by side, their sliders joined by a
  // dashed line, as on a multi-pole switch.
  slide: (p) => {
    const t = p.n || 2, np = p.layers || 1, pitch = t + 2, at = Math.min(t - 1, p.pos || 0), bar = -0.18, stem = -0.65;
    const pins = [];
    for (let l = 0; l < np; l++) {
      const ox = l * pitch, pre = np > 1 ? String.fromCharCode(65 + l) : '';
      for (let k = 0; k <= t; k++) pins.push(pin(`${l}_${k + 1}`, ox + k, 1, `${pre}${k + 1}`, ox + k + 0.5, 0.55)); // midway to the next lead (REV-436)
    }
    const last = (np - 1) * pitch;
    return sym(pins, { x0: -0.2, y0: stem - 0.1, x1: last + t + 0.2, y1: 1 }, (c) => {
      S(c, (c) => {
        for (let l = 0; l < np; l++) {
          const ox = l * pitch;
          for (let k = 0; k <= t; k++) { O(c, ox + k, 0, 0.08); L(c, ox + k, 0.08, ox + k, 1); }
          L(c, ox + at - 0.15, bar, ox + at + 1.15, bar); L(c, ox + at + 0.5, bar, ox + at + 0.5, stem);
        }
      });
      if (np > 1) dash(c, (c) => L(c, at + 0.5, stem, last + at + 0.5, stem));
    }, { center: { x: Math.round((last + t) / 2), y: 0 } });
  },

  // Audio jack: terminals on the left; the plug goes into the sleeve body on the right.
  // The tip contact ends in a hook, each ring in a peak, and the sleeve line climbs into the body.
  // n = conductors: 2 = TS (mono), 3 = TRS, 4 = TRRS.
  jack: (p) => {
    const n = p.n || 3;
    const names = n === 2 ? ['T', 'S'] : n === 3 ? ['T', 'R', 'S'] : ['T', 'R1', 'R2', 'S'];
    const pins = names.map((nm, i) => pin(nm, 0, i, nm, 0.85, i - 0.34));
    const yS = n - 1, r = 0.12, bodyBot = Math.max(0.4, n - 2 + 0.4);
    return sym(pins, { x0: -0.2, y0: -0.45, x1: 3, y1: yS + 0.2 }, (c) => {
      S(c, (c) => {
        L(c, r, 0, 1.9, 0, 2.2, 0.28); // tip
        for (let i = 1; i < n - 1; i++) L(c, r, i, 1.75, i, 2.0, i - 0.28, 2.25, i); // rings
        L(c, r, yS, 2.75, yS, 2.75, bodyBot); // sleeve
        c.rect(2.6, -0.4, 0.3, bodyBot + 0.4); // sleeve body
      });
    }, { center: { x: 1, y: Math.round(yS / 2) } });
  },

  // Solenoid / coil actuator, drawn like a relay coil.
  solenoid: () => sym(twoPins(3), { x0: 0, y0: -0.45, x1: 3, y1: 0.45 }, (c) => S(c, (c) => {
    L(c, 0, 0, 0.9, 0); c.rect(0.9, -0.4, 1.2, 0.8); L(c, 0.9, 0.4, 2.1, -0.4); L(c, 2.1, 0, 3, 0);
  })),

  buzzer: () => sym(twoPins(3), { x0: 0, y0: -0.9, x1: 3, y1: 0.1 }, (c) => S(c, (c) => {
    L(c, 0, 0, 1.15, 0, 1.15, -0.2); L(c, 3, 0, 1.85, 0, 1.85, -0.2);
    L(c, 0.85, -0.2, 2.15, -0.2);
    c.moveTo(2.15, -0.2); c.arc(1.5, -0.2, 0.65, 0, PI, true);
  })),

  // Horn / speaker: both leads enter the driver from the left.
  horn: () => sym([pin('1', 0, 0, '', 0.5, -0.45), pin('2', 0, 1, '', 0.5, 0.55)], { x0: 0, y0: -0.5, x1: 1.9, y1: 1.5 }, (c) => S(c, (c) => {
    L(c, 0, 0, 1, 0); L(c, 0, 1, 1, 1);
    c.rect(1, -0.1, 0.35, 1.2);
    L(c, 1.35, -0.1, 1.85, -0.45, 1.85, 1.45, 1.35, 1.1);
  }), { center: { x: 1, y: 0 } }),

  // Temperature probe (REV-330): both leads enter a sheath from the left; its far end is the tip.
  // Resistive: a sensing element across the leads, with the slash of a temperature-dependent
  // resistor. Thermocouple (tc): the + and − leads meet at a junction near the tip.
  probe: (p) => sym([pin('1', 0, 0, p.tc ? '+' : '', 0.5, -0.45), pin('2', 0, 1, p.tc ? '−' : '', 0.5, 0.55)], { x0: 0, y0: -0.5, x1: 3.6, y1: 1.5 }, (c) => {
    fillWith(c, COLORS.boxFill, (c) => rrect(c, 1, -0.4, 2.5, 1.8, 0.45));
    S(c, (c) => rrect(c, 1, -0.4, 2.5, 1.8, 0.45));
    if (p.tc) {
      S(c, (c) => { L(c, 0, 0, 1.6, 0, 2.8, 0.5); L(c, 0, 1, 1.6, 1, 2.8, 0.5); });
      F(c, (c) => O(c, 2.8, 0.5, 0.11));
    } else S(c, (c) => {
      L(c, 0, 0, 2.05, 0, 2.05, 0.22); L(c, 0, 1, 2.05, 1, 2.05, 0.78);
      c.rect(1.88, 0.22, 0.34, 0.56);
      L(c, 1.55, 0.78, 1.7, 0.78, 2.55, 0.22); // the slash, with its foot
    });
  }, { center: { x: 1, y: 0 } }),

  // Alternator drawn as seen from the rear: case, pulley, and terminal studs placed around it.
  // The case sits under the wires; the studs sit on top so wires end at them.
  altrear: (p) => {
    const layouts = {
      3: [['BAT', 0, -2, 'BAT'], ['FLD1', -2, 1, 'FLD'], ['FLD2', 2, 1, 'FLD'], ['GND', 0, 2, 'GND']],
      6: [['A+', 0, -2, 'A+'], ['FLD', -2, 1, 'FLD'], ['STA', 2, 1, 'STA'], ['GND', 0, 2, 'GND']],
      9: [['B+', 0, -2, 'B+'], ['D+', -2, -1, 'D+'], ['DF', -2, 1, 'DF'], ['W', 2, 1, 'W'], ['D-', 0, 2, 'D−']],
    }[p.type];
    // labels sit inward from each stud, toward the pulley
    const pins = layouts.map(([id, x, y, label]) => pin(id, x, y, label, x * 0.62, y * 0.62));
    return sym(pins, { x0: -3, y0: -3, x1: 3, y1: 3 }, (c) => {
      for (const p of pins) solid(c, (c) => O(c, p.x, p.y, 0.2));
    }, {
      center: { x: 0, y: 0 },
      under: (c) => {
        fillWith(c, COLORS.boxFill, (c) => O(c, 0, 0, 2.9));
        thick(c, 1.3, (c) => O(c, 0, 0, 2.9));
        S(c, (c) => { O(c, 0, 0, 0.72); O(c, 0, 0, 0.5); O(c, 0, 0, 0.16); });
      },
    });
  },

  // Power sources: a circle on the line. Pin 1 (left / top when rotated) is positive.
  source: (p) => {
    const glyphs = {
      dc: [{ x: 1.24, y: 0, s: '+', size: 0.6 }, { x: 1.76, y: 0, s: '−', size: 0.6 }],
      gen: [{ x: 1.5, y: 0, s: 'G', size: 0.62 }],
      alt: [{ x: 1.5, y: 0, dy: -0.12, s: 'G', size: 0.5 }, { x: 1.5, y: 0, dy: 0.24, s: '~', size: 0.5 }],
    }[p.type];
    return sym(twoPins(3), { x0: 0, y0: -0.65, x1: 3, y1: 0.65 }, (c) => {
      S(c, (c) => {
        L(c, 0, 0, 0.9, 0); O(c, 1.5, 0, 0.6); L(c, 2.1, 0, 3, 0);
        if (p.type === 'ac') { c.moveTo(1.12, 0); c.quadraticCurveTo(1.31, -0.48, 1.5, 0); c.quadraticCurveTo(1.69, 0.48, 1.88, 0); }
      });
      if (p.type === 'current') arrowTo(c, 1.12, 0, 1.92, 0, 0.22);
    }, { glyphs });
  },

  ground: (p) => sym([pin('1', 0, 0, '', 0.5, -0.4)], { x0: -0.55, y0: 0, x1: 0.55, y1: 1.05 }, (c) => S(c, (c) => {
    L(c, 0, 0, 0, 0.6); L(c, -0.5, 0.6, 0.5, 0.6);
    if (p.chassis) { for (const x of [-0.5, 0, 0.5]) L(c, x, 0.6, x - 0.25, 0.95); }
    else { L(c, -0.32, 0.8, 0.32, 0.8); L(c, -0.14, 1.0, 0.14, 1.0); }
  }), { center: { x: 0, y: 0 } }),

  node: () => sym([pin('1', 0, 0, '', 0.5, -0.5)], { x0: -0.25, y0: -0.25, x1: 0.25, y1: 0.25 },
    (c) => F(c, (c) => O(c, 0, 0, 0.16)), { center: { x: 0, y: 0 } }),

  terminal: () => sym([pin('1', 0, 0, '', 0.55, -0.45)], { x0: -0.3, y0: -0.3, x1: 0.3, y1: 0.3 }, (c) => {
    fillWith(c, COLORS.paper, (c) => O(c, 0, 0, 0.2));
    S(c, (c) => O(c, 0, 0, 0.2));
  }, { center: { x: 0, y: 0 } }),

  // A free text label (REV-105): its lines, lined up left, centred or right among themselves
  // (REV-106), bold and/or italic (REV-107), with an optional filled, rounded frame (REV-108, REV-112).
  // No connection points. Its box is a whole number of grid steps each way, just big enough for the
  // text and its padding, its top-left corner on the part's point; the text block is centred in it,
  // vertically on the capitals (REV-118). Drawn in screen pixels so small sizes stay crisp; it turns
  // with the part like any symbol. Its color comes from the part (REV-111).
  // Its width can be set (comp.w, grid units, REV-170): dragging its right edge, as a notes block's;
  // the text then wraps inside it and the block grows downward. With none, it fits its text.
  text: (p) => {
    const size = p.size > 0 ? p.size : TEXT_SIZE;
    const css = `${p.italic ? 'italic ' : ''}${p.bold ? 700 : 500} ${size}px ${FF}`;
    const padX = p.frame ? 8 : 3, padY = p.frame ? 6 : 3;
    const fixW = p.w > 0 ? p.w : 0;
    const lines = fixW ? wrapText(String(p.text ?? 'Text'), css, fixW * G - 2 * padX) : String(p.text ?? 'Text').split('\n');
    mctx.font = css;
    const ws = lines.map((t) => mctx.measureText(t).width);
    const capH = mctx.measureText('H').actualBoundingBoxAscent || size * 0.7;
    const lh = size * 1.25, textH = (lines.length - 1) * lh + capH;
    const W = fixW || Math.max(1, Math.ceil((Math.max(G * 0.5, ...ws) + 2 * padX) / G)), H = Math.max(1, Math.ceil((textH + 2 * padY) / G));
    // wrapped, the lines sit inside the padding; fitted, the block of text is centred
    const maxW = fixW ? W * G - 2 * padX : Math.max(G * 0.5, ...ws);
    const al = p.align === 'center' ? 0.5 : p.align === 'right' ? 1 : 0;
    const left = (W * G - maxW) / 2, top = (H * G - textH) / 2 + capH;
    return sym([], { x0: 0, y0: 0, x1: W, y1: H }, (c) => {
      if (p.frame) { c.save(); c.lineWidth = 1.5 / G; roundRect(c, 0, 0, W, H, 0.3); c.fillStyle = COLORS.boxFill; c.fill(); c.stroke(); c.restore(); }
      c.save(); c.scale(1 / G, 1 / G);
      c.font = css; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
      lines.forEach((t, i) => c.fillText(t, left + (maxW - ws[i]) * al, top + i * lh));
      c.restore();
    }, { center: { x: 0, y: 0 }, resize: { x: true, y: false, minW: 2 } });
  },

  // Terminal strip and terminal block: a rectangle with its connection points inside, one pole per
  // cell (cells two grid steps tall, split by horizontal lines), the pole number above its point(s).
  // A strip has one point per pole; a block has two side by side, one for each wire.
  tstrip: (p) => terminalRows(p.n || 2, [0]),
  tblock: (p) => terminalRows(p.n || 2, [0, 1]), // a pole's two points side by side, no gap

  switch: (p) => {
    const t = p.t || 1, np = p.p || 1, pitch = t === 1 ? 2 : 3;
    const pins = [], mids = [];
    for (let k = 0; k < np; k++) {
      const oy = k * pitch, s = np > 1 ? String(k + 1) : '';
      if (t === 1) pins.push(pin(`A${k}`, 0, oy, '', 0.5, oy - 0.45), pin(`B${k}`, 3, oy, '', 2.5, oy - 0.45));
      else pins.push(pin(`C${k}`, 0, oy, 'C' + s, 0.45, oy - 0.5), pin(`NO${k}`, 3, oy - 1, 'NO' + s, 2.6, oy - 1.5), pin(`NC${k}`, 3, oy + 1, 'NC' + s, 2.6, oy + 0.5));
      mids.push(oy + leverMid(t, p.pos || 0));
    }
    const last = (np - 1) * pitch;
    const bounds = t === 1 ? { x0: 0, y0: -0.75, x1: 3, y1: last + 0.2 } : { x0: 0, y0: -1.2, x1: 3, y1: last + 1.2 };
    return sym(pins, bounds, (c) => {
      const contact = t === 1 ? spstContact : spdtContact;
      S(c, (c) => { for (let k = 0; k < np; k++) contact(c, k * pitch, p.pos || 0); });
      if (np > 1) dash(c, (c) => L(c, 1.5, mids[0], 1.5, mids[np - 1]));
    }, { center: { x: 1, y: Math.round(last / 2) } });
  },

  // Momentary (push button) switch, with the switch family's throws and poles (REV-47). Single throw:
  // two contacts bridged by a bar, above them when normally open, under them when normally closed.
  // Double throw: the common feeds a normally closed contact (row 0, its bar under it) and a normally
  // open one (row 1, its bar above it); one stem moves both bars, as in the push to test lamp. The
  // button sits on the first pole; further poles are linked to it by a dashed line, as on a switch.
  push: (p) => {
    const t = p.t || 1, np = p.p || 1, pitch = t === 1 ? 2 : 3, one = t === 1 && np === 1;
    const pins = [], bars = [];
    for (let k = 0; k < np; k++) {
      const oy = k * pitch, s = np > 1 ? String(k + 1) : '';
      if (one) pins.push(...twoPins(3));
      else if (t === 1) pins.push(pin(`A${k}`, 0, oy, '', 0.5, oy - 0.45), pin(`B${k}`, 3, oy, '', 2.5, oy - 0.45));
      // double throw (REV-429): each contact has its own pair of points, the same on both sides; the
      // top left point keeps the old common's id, so a wire on it stays
      else pins.push(pin(`C${k}`, 0, oy, 'NC' + s, 0.4, oy - 0.5), pin(`NC${k}`, 3, oy, 'NC' + s, 2.6, oy - 0.5), pin(`CO${k}`, 0, oy + 1, 'NO' + s, 0.4, oy + 1.5), pin(`NO${k}`, 3, oy + 1, 'NO' + s, 2.6, oy + 1.5));
      // where this pole's moving bar(s) are: [top, bottom]
      // pressed (REV-421): the bars move down, onto the normally open contacts and off the closed ones
      const down = !!p.pos;
      bars.push(t === 2 ? (down ? [oy + 0.42, oy + 0.88] : [oy + 0.14, oy + 0.65]) : p.nc ? (down ? [oy + 0.45, oy + 0.45] : [oy + 0.14, oy + 0.14]) : (down ? [oy - 0.12, oy - 0.12] : [oy - 0.35, oy - 0.35]));
    }
    const rest = t === 1 && !p.nc ? -0.85 : -0.6, last = (np - 1) * pitch, top = rest + (p.pos ? 0.25 : 0);
    const bounds = { x0: 0, y0: rest - 0.1, x1: 3, y1: last + (t === 2 ? 1.6 : 0.25) };
    const contact = (c, y) => { L(c, 0, y, 0.92, y); O(c, 1, y, 0.08); O(c, 2, y, 0.08); L(c, 2.08, y, 3, y); };
    return sym(pins, bounds, (c) => {
      S(c, (c) => {
        for (let k = 0; k < np; k++) {
          const oy = k * pitch, [b0, b1] = bars[k];
          contact(c, oy);
          if (t === 2) contact(c, oy + 1);
          L(c, 0.8, b0, 2.2, b0);
          if (b1 !== b0) { L(c, 0.8, b1, 2.2, b1); L(c, 1.5, b0, 1.5, b1); }
        }
        // the button, on the first pole
        L(c, 1.5, bars[0][0], 1.5, top); L(c, 1.25, top, 1.75, top);
      });
      if (np > 1) dash(c, (c) => L(c, 1.5, bars[0][1], 1.5, bars[np - 1][0]));
    }, one ? {} : { center: { x: 1, y: Math.round(last / 2) } });
  },

  relay: (p) => {
    const dt = (p.n || 5) === 5, cy = dt ? 3 : 2;
    const pins = dt
      ? [pin('30', 0, 0, '30', 0.45, -0.5), pin('87', 3, -1, '87', 2.6, -1.5), pin('87a', 3, 1, '87a', 2.6, 0.5)]
      : [pin('30', 0, 0, '30', 0.5, -0.45), pin('87', 3, 0, '87', 2.5, -0.45)];
    pins.push(pin('86', 0, cy, '86', 0.45, cy - 0.5), pin('85', 3, cy, '85', 2.55, cy - 0.5));
    const mid = dt ? 0.48 : -0.32;
    return sym(pins, { x0: 0, y0: dt ? -1.2 : -0.75, x1: 3, y1: cy + 0.45 }, (c) => {
      S(c, (c) => {
        (dt ? spdtContact : spstContact)(c, 0);
        L(c, 0, cy, 1, cy); c.rect(1, cy - 0.4, 1, 0.8); L(c, 1, cy + 0.4, 2, cy - 0.4); L(c, 2, cy, 3, cy);
      });
      dash(c, (c) => L(c, 1.5, mid, 1.5, cy - 0.4));
    }, { center: { x: 1, y: 1 } });
  },
};

function buildSymbol(kind, params = {}) {
  return BUILDERS[kind](params);
}

// The black box (LRU): sized automatically from its pins and their labels.
// Local frame: box left edge at x=0, top at y=0. Pin rows sit at y = row + 1.
// Pin direction arrows (grid units): length and half-width of the head, and the gap an output's
// point leaves for the pin's connection mark (its radius, in world px, over the grid).
const ARROW_LEN = 0.42, ARROW_HALF = 0.19, PIN_TIP_GAP = 4 / G;
// A configured pin's mark, after its chosen function (LRU-28).
const CFG_MARK = 'cfg';
// Sub-group bars sit inside the box, just clear of its outline (LRU-37, REV-12, REV-88); with any
// on the box, the function texts move in to make room. Link marks sit on the leaders outside the
// outline (LRU-43, REV-13), LINK_X from it, inside the middle of the connector's outline (REV-92).
// Every side's leaders keep the room the marks take (LINK_ROOM, by the box, free of pin names),
// marks or not, so a pin's number never moves when a link is made.
const SUB_BAR_X = 0.3, TEXT_IN = 0.35, TEXT_IN_SUBS = 0.65, LINK_X = 0.9, LINK_W = 0.13;
const LINK_ROOM = LINK_X + LINK_W + 0.2;
// Which way a direction's arrow points: in (towards the box), out, or both.
const DIR_ARROWS = { in: ['in'], pwrin: ['in'], out: ['out'], pwrout: ['out'], bidir: ['in', 'out'] };
// The corner radius of a box's and a connector's outline (grid units).
const BOX_R = 0.15;
// A connector outline's outside corners (away from the box) are rounded more, as connectors are
// drawn (REV-222); its corners on the box keep BOX_R.
const CONN_OUT_R = 0.5;
// A plug and receptacle pair (REV-226, js/mates.js) is drawn as a box with no body: its two
// connectors share a side, the mating face, and each pin has a leader from its tip to that face with
// its number above, as an LRU connector's (REV-234). The receptacle's outline is square, the plug's
// rounded. Each half is at least MATE_MIN_W wide, in whole grid steps, wide enough for its name and
// its pin numbers; the pair's own label doesn't widen it.
const MATE_MIN_W = 2;
// A rounded rectangle, as a sub-path. r is one radius or [top-left, top-right, bottom-right,
// bottom-left]. A context without roundRect still gets the same rounded corners, drawn with arcs,
// so every output (screen, PNG, PDF, print) looks the same (REV-224).
// A connector outline's corner radii (REV-316: the fill, the stroke and the hover's white keep
// to the same corners). An LRU's: rounded outside, the box's radius where it meets the box. An
// inline connector's plug: rounded on its outer corners only; its jack square.
const connR = (o) => { const R = Math.min(CONN_OUT_R, (o.bottom - o.top) / 2, (o.x1 - o.x0) / 2); return o.side === 'L' ? [R, BOX_R, BOX_R, R] : [BOX_R, R, R, BOX_R]; };
const mateR = (o) => { if (o.conn !== MATE_HALVES.plug.conn) return 0; const r = Math.min(CONN_OUT_R, (o.bottom - o.top) / 2, (o.x1 - o.x0) / 2); return [0, r, r, 0]; };
function rrect(c, x, y, w, h, r) {
  if (c.roundRect) { c.roundRect(x, y, w, h, r); return; }
  const rs = Array.isArray(r) ? r : [r, r, r, r];
  const k = (v) => Math.max(0, Math.min(v || 0, Math.abs(w) / 2, Math.abs(h) / 2));
  const [a, b, d, e] = rs.map(k);
  c.moveTo(x + a, y);
  c.lineTo(x + w - b, y); if (b) c.arcTo(x + w, y, x + w, y + b, b);
  c.lineTo(x + w, y + h - d); if (d) c.arcTo(x + w, y + h, x + w - d, y + h, d);
  c.lineTo(x + e, y + h); if (e) c.arcTo(x, y + h, x, y + h - e, e);
  c.lineTo(x, y + a); if (a) c.arcTo(x, y, x + a, y, a);
  c.closePath();
}
function buildBox(comp) {
  const pins = comp.pins || [];
  const conns = comp.conns || [];
  const groups = comp.groups || [];
  const lay = boxLayout({ ...comp, pins, conns, groups });
  const shown = pins.filter((p) => lay.rows.has(p.id));
  const connName = (id) => conns.find((g) => g.id === id)?.name || '';
  const widest = (texts, font) => texts.reduce((m, t) => Math.max(m, measure(t || '', font)), 0);
  const onSide = (side) => shown.filter((p) => p.side === side);
  // each side's leaders are long enough for its pin names, the room link marks take by the box
  // (always kept, REV-92) and its connector names; and twice as long as the marks reach, so they
  // stay inside the middle of the connector's outline
  const room = () => LINK_ROOM;
  const nameW = { L: widest(onSide('L').map((p) => p.label), FONTS.pin), R: widest(onSide('R').map((p) => p.label), FONTS.pin) };
  const leadLen = (side) => {
    const conns = widest(lay.heads.filter((h) => h.side === side).map((h) => connName(h.conn)), FONTS.conn);
    return Math.max(Math.ceil(2 * (LINK_X + LINK_W) + 0.2), Math.ceil(Math.max((nameW[side] + 10) / G + room(side), (conns + 10) / G)));
  };
  const mateLen = (side) => {
    const conns = widest(lay.heads.filter((h) => h.side === side).map((h) => connName(h.conn)), FONTS.conn);
    return Math.max(MATE_MIN_W, Math.ceil((conns + 12) / G), Math.ceil((nameW[side] + 12) / G));
  };
  const LL = comp.mate ? mateLen('L') : leadLen('L'), RL = comp.mate ? mateLen('R') : leadLen('R');
  // a configured pin shows its chosen function, and a mark saying so
  const funcText = (p) => p.cfg || p.func || '';
  const funcW = (p) => measure(funcText(p), FONTS.func) + (p.cfg ? measure(CFG_MARK, FONTS.ver) + 5 : 0);
  const subbed = shown.some((p) => p.sub);
  const tin = subbed ? TEXT_IN_SUBS : TEXT_IN;
  const byRow = (side) => onSide(side).sort((a, b) => lay.rows.get(a.id) - lay.rows.get(b.id));
  // Each group's runs: its visible pins in one connector (or among the pins in none), one after another.
  // While the box is being edited, each run has a handle to drag it by: the group's name, small,
  // inside the box in the free row above the run (a blank row, or the connector's name row), then
  // the names of the run's sub-groups, each a handle of its own.
  const runs = [];
  for (const side of ['L', 'R']) {
    let run = null;
    for (const p of byRow(side)) {
      const g = p.group && groups.some((x) => x.id === p.group) ? p.group : null, r = lay.rows.get(p.id);
      // blank rows inside a group (REV-264) don't start a new run: one name per group (REV-266)
      if (run && g === run.group && (p.conn || null) === run.conn) {
        run.last = r;
        if (p.sub && !run.subs.includes(p.sub)) run.subs.push(p.sub);
        continue;
      }
      run = g ? { group: g, side, conn: p.conn || null, first: r, last: r, pin: p.id, subs: p.sub ? [p.sub] : [] } : null;
      if (run) runs.push(run);
    }
  }
  let fl = onSide('L').reduce((m, p) => Math.max(m, funcW(p)), 0), fr = onSide('R').reduce((m, p) => Math.max(m, funcW(p)), 0);
  // A count of the pins hidden for any reason (hide unused, a hidden group, sub-group or connector)
  // stays on the box, small and subdued, in a row of its own at the bottom (LRU-76).
  // an inline connector counts a hidden row once, not once for each half (REV-345)
  const hiddenN = comp.mate ? (comp.mate.hid || []).length : lay.hiddenCount;
  const noteW = hiddenN ? measure(`+${hiddenN} hidden`, FONTS.sub) + 12 : 0;
  // Group and sub-group headers (REV-10, REV-104): a group's name sits in the free row above its
  // run, by the box's edge, clear of the sub-group bars. A sub-group's name sits in line with its
  // pins' function texts, just past the longest of them (further into the box), centred on the
  // sub-group's rows. (REV-91 had it by the edge, on the group's row or between two pins.)
  const GRIP_IN = 0.5, SUB_GAP = 8, SUB_NAME_H = 0.22;
  const groupName = (r) => groups.find((x) => x.id === r.group)?.name || 'group';
  const subName = (r, sid) => (groups.find((x) => x.id === r.group)?.subs || []).find((s) => s.id === sid)?.name || 'sub-group';
  const subPins = (r, sid) => byRow(r.side).filter((p) => p.sub === sid && p.group === r.group && (p.conn || null) === r.conn);
  // where a sub-group's name starts, out from its pins' texts (px), and its width
  const subAt = (r, sid) => subPins(r, sid).reduce((m, p) => Math.max(m, funcW(p)), 0) + SUB_GAP;
  // how far in each side's names reach: a group's name; a sub-group's widens its side's texts
  const span = { L: 0, R: 0 };
  for (const r of runs) {
    span[r.side] = Math.max(span[r.side], GRIP_IN + measure(groupName(r), FONTS.grip) / G);
    for (const sid of r.subs) {
      const w = subAt(r, sid) + measure(subName(r, sid), FONTS.sub);
      if (r.side === 'L') fl = Math.max(fl, w); else fr = Math.max(fr, w);
    }
  }
  const mate = !!comp.mate;
  const inner = mate ? 0 : Math.max(4, Math.ceil(noteW / G), Math.ceil(span.L + span.R + 0.5),
    Math.ceil((fl + fr + (fl && fr ? 24 : 0) + 16 + (subbed ? 2 * (tin - TEXT_IN) * G : 0)) / G));
  for (const r of runs) {
    const name = groupName(r);
    const y = r.first; // centred in the free row above its run: its hit area meets the first pin's, never overlaps it (REV-154)
    const gw = measure(name, FONTS.grip) / G;
    const x0 = r.side === 'L' ? GRIP_IN : inner - GRIP_IN - gw;
    const subs = r.subs.map((sid) => {
      const sname = subName(r, sid);
      const w = measure(sname, FONTS.sub) / G;
      const rows = subPins(r, sid).map((p) => lay.rows.get(p.id));
      const sy = (Math.min(...rows) + Math.max(...rows)) / 2 + 1; // centred on its pins (texts sit at row + 1)
      const off = subAt(r, sid) / G;
      const sx = r.side === 'L' ? tin + off : inner - tin - off - w;
      return { id: sid, name: sname, x0: sx, x1: sx + w, y: sy, y0: sy - SUB_NAME_H, y1: sy + SUB_NAME_H };
    });
    r.handle = { name, x0, x1: x0 + gw, y, y0: y - 0.28, y1: y + 0.28, subs };
  }
  const maxRow = Math.max(-1, lay.used.L - 1, lay.used.R - 1);
  const H = Math.max(2, maxRow + 2) + (hiddenN ? 1 : 0);
  // A pin with no name and no function is a space: it holds its row but draws no leader and has no
  // connection point (unless a wire is already on it, which keeps it a pin).
  const wired = comp.id != null ? boxWiredPins(comp) : new Set();
  const spins = shown.map((p) => {
    const y = lay.rows.get(p.id) + 1;
    const blank = !p.label && !funcText(p) && !wired.has(p.id);
    const dir = DIR_ARROWS[p.dir] ? p.dir : null;
    // the number sits in a column measured from the pin tips, the connector's outer outline, so a
    // long connector name that widens the outline doesn't pull it in (REV-92)
    const col = (nameW[p.side] / 2 + 5) / G;
    const [x, lax] = p.side === 'L' ? [-LL, -LL + col] : [inner + RL, inner + RL - col];
    return { id: p.id, x, y, label: p.label || '', la: { x: lax, y: y - 0.35 }, side: p.side, blank, dir };
  });
  const spinOf = new Map(spins.map((p) => [p.id, p]));
  const texts = shown.map((p) => ({
    pin: p.id, text: funcText(p), cfg: !!p.cfg, x: p.side === 'L' ? tin : inner - tin, y: lay.rows.get(p.id) + 1, align: p.side === 'L' ? 'left' : 'right',
  }));
  // Sub-group bars: one thin rounded bar per sub-group's run of drawn pins, in its group's color,
  // between the box's outline and the function texts.
  const bars = [];
  for (const side of ['L', 'R']) {
    let bar = null;
    for (const p of byRow(side)) {
      const r = lay.rows.get(p.id);
      if (bar && p.sub === bar.sub && r === bar.last + 1) { bar.last = r; continue; }
      bar = p.sub ? { sub: p.sub, side, first: r, last: r, color: subColorHex(comp, p.sub) || groupColorHex(groups.find((g) => g.id === p.group)?.color) } : null; // its shade (REV-193)
      if (bar) bars.push(bar);
    }
  }
  // Link marks: a small capsule around the linked pins' leaders on one side of the box. A shield's
  // is dashed, with a line on to its drain pin; a TX/RX's is dotted.
  const links = [];
  for (const l of comp.links || []) {
    for (const side of ['L', 'R']) {
      const sig = l.pins.map((id) => spinOf.get(id)).filter((p) => p && p.side === side && !p.blank).map((p) => p.y);
      const d = l.shield ? spinOf.get(l.shield) : null;
      const drain = d && d.side === side && !d.blank ? d.y : null;
      if (l.kind === 'shield' ? !sig.length : sig.length < 2) continue;
      links.push({ kind: l.kind, side, y0: Math.min(...sig), y1: Math.max(...sig), drain });
    }
  }
  // a connector: a solid outline from the box's edge out to the pin tips, its name on the top edge
  const outlines = lay.heads.map((h) => {
    const top = h.row + 1, bottom = h.last > h.row ? h.last + 1.5 : top + 0.5;
    const [x0, x1] = h.side === 'L' ? [-LL, 0] : [inner, inner + RL];
    return { conn: h.conn, side: h.side, x0, x1, top, bottom };
  });
  const connLabels = outlines.map((o) => ({
    conn: o.conn, side: o.side, text: connName(o.conn), x: (o.x0 + o.x1) / 2, y: o.top - 0.35,
  }));
  return {
    pins: spins,
    bounds: { x0: -LL, y0: 0, x1: inner + RL, y1: H },
    center: { x: 0, y: 0 },
    rotatable: mate, // a pair turns and mirrors like any part; an LRU doesn't turn
    texts,
    connLabels,
    labelAt: { x: inner / 2, y: 0 },
    box: { LL, RL, inner, H, maxRow, lay, outlines, runs, bars, links,
      // an inline connector's count is centred under its drawn halves, as its name is over them,
      // and sits just under their outline (REV-345)
      hiddenNote: !hiddenN ? null : mate && outlines.length
        ? { text: `+${hiddenN} hidden`, x: (Math.min(...outlines.map((o) => o.x0)) + Math.max(...outlines.map((o) => o.x1))) / 2, y: Math.max(...outlines.map((o) => o.bottom)) + 10 / G }
        : { text: `+${hiddenN} hidden`, x: inner / 2, y: H - 0.5 } },
    draw: (c) => {
      // the box and its connector outlines have slightly rounded corners; the leaders meet the
      // straight part of each edge, well clear of the corners
      // an LRU's connector outlines are filled white like the box (REV-313), under the box so its
      // edge stays on top where they meet
      if (!mate) {
        fillWith(c, COLORS.boxFill, (c) => { for (const o of outlines) rrect(c, o.x0, o.top, o.x1 - o.x0, o.bottom - o.top, connR(o)); });
        fillWith(c, COLORS.boxFill, (c) => rrect(c, 0, 0, inner, H, BOX_R));
        thick(c, 1.3, (c) => rrect(c, 0, 0, inner, H, BOX_R));
      }
      // connector outlines: clearly lighter than the leaders, so a pin never reads as part of the
      // frame. A pair's halves are the part's body, in the box's weight, sharing their mating face:
      // the receptacle square, the plug rounded on its outer corners only, square on the shared
      // face (REV-234, REV-235).
      if (mate) fillWith(c, COLORS.boxFill, (c) => { for (const o of outlines) rrect(c, o.x0, o.top, o.x1 - o.x0, o.bottom - o.top, mateR(o)); });
      thick(c, mate ? 1.3 : 0.55, (c) => {
        for (const o of outlines) rrect(c, o.x0, o.top, o.x1 - o.x0, o.bottom - o.top, mate ? mateR(o) : connR(o));
      });
      S(c, (c) => { for (const p of spins) { if (p.blank) continue; if (p.side === 'L') L(c, p.x, p.y, 0, p.y); else L(c, inner, p.y, p.x, p.y); } });
      // Direction arrows on the leaders: an input points in, its point on the box's outline; an
      // output points out, its point on the rim of the pin's connection mark; a bidirectional pin
      // has both. Ground and passive pins have none.
      for (const p of spins) {
        if (mate || p.blank || !p.dir) continue; // a pair's pins have no direction arrows (REV-234)
        const outward = p.side === 'L' ? -1 : 1, edge = p.side === 'L' ? 0 : inner;
        for (const way of DIR_ARROWS[p.dir]) {
          const tipX = way === 'in' ? edge : p.x - outward * PIN_TIP_GAP;
          const aim = way === 'in' ? -outward : outward, baseX = tipX - aim * ARROW_LEN;
          c.save(); c.lineWidth *= 0.8;
          const tri = (c) => { L(c, tipX, p.y, baseX, p.y - ARROW_HALF, baseX, p.y + ARROW_HALF); c.closePath(); };
          F(c, tri); S(c, tri);
          c.restore();
        }
      }
      // sub-group bars, in the group's color (the box's own ink when the group has none)
      for (const b of bars) {
        c.save();
        if (b.color) c.strokeStyle = b.color;
        c.lineWidth = 3 / G; c.lineCap = 'round';
        const x = b.side === 'L' ? SUB_BAR_X : inner - SUB_BAR_X;
        c.beginPath(); c.moveTo(x, b.first + 1 - 0.32); c.lineTo(x, b.last + 1 + 0.32); c.stroke();
        c.restore();
      }
      // link marks
      for (const m of links) {
        const x = m.side === 'L' ? -LINK_X : inner + LINK_X, w = LINK_W, y0 = m.y0 - 0.3, h = m.y1 - m.y0 + 0.6;
        c.save(); c.lineWidth = 1.1 / G; c.lineCap = 'round'; c.lineJoin = 'round';
        if (m.kind === 'shield') c.setLineDash([2.5 / G, 2.5 / G]);
        else if (m.kind === 'txrx') c.setLineDash([0.01, 3 / G]);
        c.beginPath();
        if (c.roundRect) c.roundRect(x - w, y0, 2 * w, h, w); else c.rect(x - w, y0, 2 * w, h);
        c.stroke();
        if (m.drain != null && (m.drain < y0 || m.drain > y0 + h)) {
          // a shield's line runs on from its capsule to the drain pin's leader
          c.beginPath(); c.moveTo(x, m.drain > m.y1 ? y0 + h : y0); c.lineTo(x, m.drain); c.stroke();
        }
        c.restore();
      }
    },
  };
}
