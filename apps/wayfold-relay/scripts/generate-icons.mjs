/**
 * App icon: a lime tile, a QR finder and a one-way beam.
 * Readable at favicon size. Run: node scripts/generate-icons.mjs
 */
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "../public/icons");
const LIME = [220, 237, 62];
const INK = [5, 15, 18];

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#dced3e"/>
  <path fill="#050f12" d="M128 176h160v160H128zM168 216h80v80h-80zM192 240h32v32h-32zM308 236h64v40h-64zM360 176l92 80-92 80z"/>
</svg>
`;
writeFileSync(join(out, "icon.svg"), svg);

function crc32(data) {
  let c = ~0;
  for (const byte of data) {
    c ^= byte;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function png(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    rgba.copy(raw, row + 1, y * width * 4, (y + 1) * width * 4);
  }
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const wrap = Buffer.alloc(12 + data.length);
    wrap.writeUInt32BE(data.length, 0);
    body.copy(wrap, 4);
    wrap.writeUInt32BE(crc32(body), wrap.length - 4);
    return wrap;
  };
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function sample(px, py, x0, y0, scale) {
  const shapes = [
    [128, 176, 160, 160],
    [308, 236, 64, 40],
  ];
  const holes = [[168, 216, 80, 80]];
  const cores = [[192, 240, 32, 32]];
  const arrow = [[360, 176], [452, 256], [360, 336]];
  const inside = (rect) => {
    const x = x0 + rect[0] * scale;
    const y = y0 + rect[1] * scale;
    return px >= x && py >= y && px < x + rect[2] * scale && py < y + rect[3] * scale;
  };
  const points = arrow.map(([x, y]) => [x0 + x * scale, y0 + y * scale]);
  const cross = (a, b) => (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
  const ab = cross(points[0], points[1]);
  const bc = cross(points[1], points[2]);
  const ca = cross(points[2], points[0]);
  const inArrow = (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0);
  let ink = shapes.some(inside) || inArrow;
  if (holes.some(inside)) ink = false;
  if (cores.some(inside)) ink = true;
  return ink;
}

function paint(size, { pad }) {
  const pixels = Buffer.alloc(size * size * 4);
  const samples = 4;
  const inset = size * pad;
  const x0 = inset;
  const y0 = inset;
  const scale = (size - inset * 2) / 512;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let ink = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          if (sample(x + (sx + 0.5) / samples, y + (sy + 0.5) / samples, x0, y0, scale)) ink++;
        }
      }
      const mix = ink / (samples * samples);
      const i = (y * size + x) * 4;
      pixels[i] = Math.round(LIME[0] * (1 - mix) + INK[0] * mix);
      pixels[i + 1] = Math.round(LIME[1] * (1 - mix) + INK[1] * mix);
      pixels[i + 2] = Math.round(LIME[2] * (1 - mix) + INK[2] * mix);
      pixels[i + 3] = 255;
    }
  }
  return png(size, size, pixels);
}

const files = [
  ["icon-512.png", 512, { pad: 0.06 }],
  ["icon-192.png", 192, { pad: 0.06 }],
  ["apple-touch-icon.png", 180, { pad: 0.06 }],
  ["favicon-32.png", 32, { pad: 0.04 }],
  ["favicon-16.png", 16, { pad: 0.02 }],
  ["icon.png", 64, { pad: 0.06 }],
  ["icon-master.png", 512, { pad: 0.06 }],
  ["icon-maskable-512.png", 512, { pad: 0.18 }],
  ["icon-maskable-192.png", 192, { pad: 0.18 }],
];
for (const [name, size, options] of files) writeFileSync(join(out, name), paint(size, options));
writeFileSync(join(out, "../favicon.ico"), paint(32, { pad: 0.04 }));
console.log("icons ok →", out);
