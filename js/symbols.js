// Symbol library. Every symbol is defined in grid units (1 unit = G world px)
// with connection points on integer grid coordinates, so everything snaps.

export const G = 20;

export const COLORS = {
  ink: '#1d2125',
  paper: '#fbfbf8',
  boxFill: '#ffffff',
  accent: '#2563eb',
  accentSoft: 'rgba(37, 99, 235, 0.16)',
  accentFaint: 'rgba(37, 99, 235, 0.07)',
  muted: '#5f6670',
  grid: '#d8d8d0',
  gridMajor: '#bdbdb3',
};

const FF = `"Segoe UI", Inter, system-ui, -apple-system, sans-serif`;
export const FONT_FAMILY = FF;
export const FONTS = {
  comp: { weight: 600, size: 12 },
  pin: { weight: 600, size: 10 },
  func: { weight: 500, size: 11 },
  wire: { weight: 500, size: 11 },
};
export const fontCss = (f, scale = 1) => `${f.weight} ${f.size * scale}px ${FF}`;

// Standard wire color abbreviations.
export const WIRE_COLORS = [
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
export const colorHex = (code) => WIRE_COLORS.find((c) => c[0] === code)?.[2] ?? null;

const mctx = document.createElement('canvas').getContext('2d');
export function measure(text, font) {
  mctx.font = fontCss(font);
  return mctx.measureText(text || '').width;
}

// ---------- drawing helpers (local grid frame) ----------
const PI = Math.PI;
const TAU = PI * 2;
const S = (c, f) => { c.beginPath(); f(c); c.stroke(); };
const F = (c, f) => { c.beginPath(); f(c); c.fill(); };
const L = (c, ...p) => { c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); };
const O = (c, x, y, r) => { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); };
function dash(c, f) { c.save(); c.setLineDash([0.2, 0.15]); c.lineWidth *= 0.8; S(c, f); c.restore(); }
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
const pin = (id, x, y, label = '', lax = x, lay = y - 0.55) => ({ id, x, y, label, la: { x: lax, y: lay } });
const twoPins = (len, labels = ['', '']) => [pin('1', 0, 0, labels[0], 0.5, -0.55), pin('2', len, 0, labels[1], len - 0.5, -0.55)];
const sym = (pins, bounds, draw, extra = {}) => ({
  pins, bounds, draw,
  center: extra.center ?? { x: Math.round((bounds.x0 + bounds.x1) / 2), y: 0 },
  rotatable: extra.rotatable ?? true,
  texts: extra.texts,
  box: extra.box,
  labelAt: extra.labelAt,
});

// ---------- symbol builders ----------
const BUILDERS = {
  resistor: (p) => sym(twoPins(3), { x0: 0, y0: p.variable ? -0.7 : -0.4, x1: 3, y1: p.variable ? 0.7 : 0.4 }, (c) => {
    S(c, (c) => { L(c, 0, 0, 0.75, 0); zig(c, 0.75, 2.25); L(c, 2.25, 0, 3, 0); });
    if (p.variable) arrowTo(c, 0.95, 0.6, 2.1, -0.62);
  }),

  pot: () => sym([pin('1', 0, 0, '', 0.5, -0.55), pin('2', 4, 0, '', 3.5, -0.55), pin('W', 2, -2, '', 2.55, -1.6)],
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
      if (p.zener) L(c, 1.66, -0.45, 1.8, -0.35, 1.8, 0.35, 1.94, 0.45); else L(c, 1.8, -0.35, 1.8, 0.35);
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
    const n = p.n || 1, gw = (n - 1) * 0.4 + 0.15, len = Math.max(2, Math.ceil(gw + 1.4)), x0 = (len - gw) / 2;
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

  lamp: () => sym(twoPins(3), { x0: 0, y0: -0.55, x1: 3, y1: 0.55 }, (c) => S(c, (c) => {
    const d = 0.354;
    L(c, 0, 0, 1, 0); O(c, 1.5, 0, 0.5); L(c, 1.5 - d, -d, 1.5 + d, d); L(c, 1.5 - d, d, 1.5 + d, -d); L(c, 2, 0, 3, 0);
  })),

  motor: () => sym(twoPins(3), { x0: 0, y0: -0.6, x1: 3, y1: 0.6 }, (c) => S(c, (c) => {
    L(c, 0, 0, 0.95, 0); O(c, 1.5, 0, 0.55); L(c, 2.05, 0, 3, 0);
    L(c, 1.27, 0.22, 1.27, -0.22, 1.5, 0.05, 1.73, -0.22, 1.73, 0.22);
  })),

  ground: (p) => sym([pin('1', 0, 0, '', 0.5, -0.4)], { x0: -0.55, y0: 0, x1: 0.55, y1: 1.05 }, (c) => S(c, (c) => {
    L(c, 0, 0, 0, 0.6); L(c, -0.5, 0.6, 0.5, 0.6);
    if (p.chassis) { for (const x of [-0.5, 0, 0.5]) L(c, x, 0.6, x - 0.25, 0.95); }
    else { L(c, -0.32, 0.8, 0.32, 0.8); L(c, -0.14, 1.0, 0.14, 1.0); }
  }), { center: { x: 0, y: 0 } }),

  node: () => sym([pin('1', 0, 0, '', 0.5, -0.5)], { x0: -0.25, y0: -0.25, x1: 0.25, y1: 0.25 },
    (c) => F(c, (c) => O(c, 0, 0, 0.16)), { center: { x: 0, y: 0 } }),

  terminal: () => sym([pin('1', 0, 0, '', 0.55, -0.55)], { x0: -0.3, y0: -0.3, x1: 0.3, y1: 0.3 }, (c) => {
    c.save(); c.fillStyle = COLORS.paper; F(c, (c) => O(c, 0, 0, 0.2)); c.restore();
    S(c, (c) => O(c, 0, 0, 0.2));
  }, { center: { x: 0, y: 0 } }),

  switch: (p) => {
    const t = p.t || 1, np = p.p || 1, pitch = t === 1 ? 2 : 3;
    const pins = [], mids = [];
    for (let k = 0; k < np; k++) {
      const oy = k * pitch, s = np > 1 ? String(k + 1) : '';
      if (t === 1) {
        pins.push(pin(`A${k}`, 0, oy, '', 0.5, oy - 0.55), pin(`B${k}`, 3, oy, '', 2.5, oy - 0.55));
        mids.push(oy - 0.32);
      } else {
        pins.push(pin(`C${k}`, 0, oy, 'C' + s, 0.45, oy - 0.5), pin(`NO${k}`, 3, oy - 1, 'NO' + s, 2.6, oy - 1.5), pin(`NC${k}`, 3, oy + 1, 'NC' + s, 2.6, oy + 0.5));
        mids.push(oy + 0.48);
      }
    }
    const last = (np - 1) * pitch;
    const bounds = t === 1 ? { x0: 0, y0: -0.75, x1: 3, y1: last + 0.2 } : { x0: 0, y0: -1.2, x1: 3, y1: last + 1.2 };
    return sym(pins, bounds, (c) => {
      S(c, (c) => {
        for (let k = 0; k < np; k++) {
          const oy = k * pitch;
          L(c, 0, oy, 0.92, oy); O(c, 1, oy, 0.08);
          if (t === 1) { O(c, 2, oy, 0.08); L(c, 2.08, oy, 3, oy); L(c, 1.06, oy - 0.05, 1.95, oy - 0.62); }
          else {
            O(c, 2, oy - 1, 0.08); O(c, 2, oy + 1, 0.08);
            L(c, 2.08, oy - 1, 3, oy - 1); L(c, 2.08, oy + 1, 3, oy + 1);
            L(c, 1.06, oy + 0.06, 1.93, oy + 0.9);
          }
        }
      });
      if (np > 1) dash(c, (c) => L(c, 1.5, mids[0], 1.5, mids[np - 1]));
    }, { center: { x: 1, y: Math.round(last / 2) } });
  },

  push: (p) => sym(twoPins(3), { x0: 0, y0: -0.95, x1: 3, y1: 0.25 }, (c) => S(c, (c) => {
    L(c, 0, 0, 0.92, 0); O(c, 1, 0, 0.08); O(c, 2, 0, 0.08); L(c, 2.08, 0, 3, 0);
    if (p.nc) { L(c, 0.8, 0.14, 2.2, 0.14); L(c, 1.5, 0.14, 1.5, -0.6); L(c, 1.25, -0.6, 1.75, -0.6); }
    else { L(c, 0.8, -0.35, 2.2, -0.35); L(c, 1.5, -0.35, 1.5, -0.85); L(c, 1.25, -0.85, 1.75, -0.85); }
  })),

  relay: (p) => {
    const dt = (p.n || 5) === 5, cy = dt ? 3 : 2;
    const pins = dt
      ? [pin('30', 0, 0, '30', 0.45, -0.5), pin('87', 3, -1, '87', 2.6, -1.5), pin('87a', 3, 1, '87a', 2.6, 0.5)]
      : [pin('30', 0, 0, '30', 0.5, -0.55), pin('87', 3, 0, '87', 2.5, -0.55)];
    pins.push(pin('86', 0, cy, '86', 0.45, cy - 0.5), pin('85', 3, cy, '85', 2.55, cy - 0.5));
    const mid = dt ? 0.48 : -0.32;
    return sym(pins, { x0: 0, y0: dt ? -1.2 : -0.75, x1: 3, y1: cy + 0.45 }, (c) => {
      S(c, (c) => {
        L(c, 0, 0, 0.92, 0); O(c, 1, 0, 0.08);
        if (dt) {
          O(c, 2, -1, 0.08); O(c, 2, 1, 0.08); L(c, 2.08, -1, 3, -1); L(c, 2.08, 1, 3, 1); L(c, 1.06, 0.06, 1.93, 0.9);
        } else {
          O(c, 2, 0, 0.08); L(c, 2.08, 0, 3, 0); L(c, 1.06, -0.05, 1.95, -0.62);
        }
        L(c, 0, cy, 1, cy); c.rect(1, cy - 0.4, 1, 0.8); L(c, 1, cy + 0.4, 2, cy - 0.4); L(c, 2, cy, 3, cy);
      });
      dash(c, (c) => L(c, 1.5, mid, 1.5, cy - 0.4));
    }, { center: { x: 1, y: 1 } });
  },
};

export function buildSymbol(kind, params = {}) {
  return BUILDERS[kind](params);
}

// The black box (LRU): sized automatically from its pins and their labels.
// Local frame: box left edge at x=0, top at y=0. Pin rows sit at y = row + 1.
export function buildBox(comp) {
  const pins = comp.pins || [];
  const left = pins.filter((p) => p.side === 'L');
  const right = pins.filter((p) => p.side === 'R');
  const mw = (arr, key, font) => arr.reduce((m, p) => Math.max(m, measure(p[key] || '', font)), 0);
  const LL = Math.max(1, Math.ceil((mw(left, 'label', FONTS.pin) + 10) / G));
  const RL = Math.max(1, Math.ceil((mw(right, 'label', FONTS.pin) + 10) / G));
  const fl = mw(left, 'func', FONTS.func), fr = mw(right, 'func', FONTS.func);
  const inner = Math.max(4, Math.ceil((fl + fr + (fl && fr ? 24 : 0) + 16) / G));
  const maxRow = pins.reduce((m, p) => Math.max(m, p.row), -1);
  const H = Math.max(2, maxRow + 2);
  const spins = pins.map((p) => {
    const y = p.row + 1;
    return p.side === 'L'
      ? { id: p.id, x: -LL, y, label: p.label || '', la: { x: -LL / 2, y: y - 0.4 }, side: 'L' }
      : { id: p.id, x: inner + RL, y, label: p.label || '', la: { x: inner + RL / 2, y: y - 0.4 }, side: 'R' };
  });
  const texts = pins.map((p) => ({
    pin: p.id, text: p.func || '', x: p.side === 'L' ? 0.35 : inner - 0.35, y: p.row + 1, align: p.side === 'L' ? 'left' : 'right',
  }));
  return {
    pins: spins,
    bounds: { x0: -LL, y0: 0, x1: inner + RL, y1: H },
    center: { x: 0, y: 0 },
    rotatable: false,
    texts,
    labelAt: { x: inner / 2, y: 0 },
    box: { LL, RL, inner, H, maxRow },
    draw: (c) => {
      c.save(); c.fillStyle = COLORS.boxFill; F(c, (c) => c.rect(0, 0, inner, H)); c.restore();
      c.save(); c.lineWidth *= 1.3; S(c, (c) => c.rect(0, 0, inner, H)); c.restore();
      S(c, (c) => { for (const p of spins) { if (p.side === 'L') L(c, p.x, p.y, 0, p.y); else L(c, inner, p.y, p.x, p.y); } });
    },
  };
}
