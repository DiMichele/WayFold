/**
 * Regenerate the landing and workspace illustrations: node scripts/draw-relay-art.mjs
 * These are vector decorations, separate from the operational QR canvases.
 */
import { writeFile } from "node:fs/promises";
import QRCode from "qrcode";

const n = (value) => Number(value.toFixed(2));
const lerp = (a, b, t) => a + (b - a) * t;
let seed = 0x7ad31b;
const rnd = () => {
  seed = (1664525 * seed + 1013904223) >>> 0;
  return seed / 0x100000000;
};
const bright = "#e9fc48";
const core = "#f8ffae";
const green = "#9bbd26";
const blur = (id, radius) => `<filter id="${id}" x="-40%" y="-120%" width="180%" height="340%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${radius}"/></filter>`;
const draw = (width, height, defs, contents) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">\n<defs>${defs}</defs>\n${contents}\n</svg>\n`;
const save = (name, image) =>
  writeFile(new URL(`../shared/relay-${name}.svg`, import.meta.url), image);
const trace = (points) => points.map(([x, y], i) => `${i ? "L" : "M"}${n(x)} ${n(y)}`).join("");

// QR of the public homepage for the decorative, perspectival receiver.
const version = QRCode.create("https://transfer.wayfold.xyz/", { errorCorrectionLevel: "M" }).modules;
const unit = 5;
const span = version.size * unit;
const dots = Array.from({ length: version.size }, (_, y) =>
  Array.from({ length: version.size }, (_, x) => version.get(y, x) ? `M${x * unit} ${y * unit}h${unit}v${unit}h-${unit}z` : "").join(""),
).join("\n");
const corner = 18;
const pad = 14;
const edge = span + pad;
const corners = `M${-pad} ${corner}V${-pad + 7}q0-7 7-7H${corner}
M${span - corner} ${-pad}h${corner + pad - 7}q7 0 7 7V${corner}
M${edge} ${span - corner}v${corner + pad - 7}q0 7-7 7H${span - corner}
M${corner} ${edge}H${-pad + 7}q-7 0-7-7V${span - corner}`;

const rays = [];
for (let i = 0; i < 50; i++) {
  const y = lerp(18, 245, rnd());
  const start = lerp(-190, 595, rnd());
  const stop = lerp(850, 1010, rnd());
  const tip = lerp(146, 162, rnd());
  rays.push(`<path d="M${n(start)} ${n(y)}L${n(stop)} ${n(tip)}" fill="none" stroke="url(#ray)" stroke-width="${n(lerp(.45, 2.4, rnd()))}" opacity="${n(lerp(.1, .53, rnd()))}"/>`);
  const t = lerp(.28, .96, rnd());
  const size = lerp(2, 15, rnd()) * (1.1 - t * .6);
  const opacity = n(lerp(.18, .83, rnd()));
  // Keep the random sequence intact, but omit the square above the motto's "u".
  if (i !== 40) {
    rays.push(`<rect x="${n(lerp(start, stop, t))}" y="${n(lerp(y, tip, t))}" width="${n(size)}" height="${n(size)}" rx="${n(size / 9)}" fill="${i % 3 ? bright : core}" opacity="${opacity}"/>`);
  }
}

await save("hero", draw(1280, 248, `
  ${blur("aura", 13)}${blur("glow", 4.1)}
  <linearGradient id="ray"><stop stop-color="${green}" stop-opacity="0"/><stop offset=".58" stop-color="${green}" stop-opacity=".58"/><stop offset="1" stop-color="${core}"/></linearGradient>
  <linearGradient id="panel" x1="0" x2="1" y1="0" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#aac626" stop-opacity=".04"/><stop offset=".6" stop-color="#253818" stop-opacity=".23"/><stop offset="1" stop-color="${bright}" stop-opacity=".16"/></linearGradient>
  <linearGradient id="modules" x2="0" y2="1"><stop stop-color="${core}"/><stop offset="1" stop-color="#b0cc35"/></linearGradient>
  <radialGradient id="shine"><stop stop-color="#f8ffe1" stop-opacity=".85"/><stop offset=".24" stop-color="${bright}" stop-opacity=".62"/><stop offset="1" stop-color="${green}" stop-opacity="0"/></radialGradient>`,
  `<ellipse cx="1042" cy="220" rx="211" ry="22" fill="url(#shine)" opacity=".37"/>
  <path d="M225 229Q620 134 982 146L982 157Q620 192 225 238Z" fill="url(#ray)" filter="url(#aura)" opacity=".75"/>
  ${rays.join("\n")}
  <path d="M223 215L999 148 1052 150 1003 156Z" fill="url(#ray)" filter="url(#glow)" opacity=".8"/>
  <path d="M325 202L995 151" stroke="url(#ray)" stroke-width="2.1" fill="none"/>
  <ellipse cx="995" cy="151" rx="62" ry="16" fill="url(#shine)"/>
  <g transform="matrix(1.02,-.018,-.36,1.04,1005,35)">
    <rect x="${-pad}" y="${-pad}" width="${span + pad * 2}" height="${span + pad * 2}" rx="7" fill="url(#panel)" stroke="${green}" stroke-opacity=".38"/>
    <path d="${dots}" fill="${green}" opacity=".32" filter="url(#glow)"/>
    <path d="${dots}" fill="url(#modules)"/>
    <path d="${corners}" fill="none" stroke="${bright}" stroke-width="8" stroke-linecap="round" filter="url(#glow)"/>
    <path d="${corners}" fill="none" stroke="${core}" stroke-width="3.3" stroke-linecap="round"/>
  </g>`));

const gradients = `
  ${blur("g", 5)}${blur("h", 13)}
  <linearGradient id="line"><stop stop-color="${green}" stop-opacity="0"/><stop offset=".27" stop-color="${green}" stop-opacity=".64"/><stop offset=".55" stop-color="${core}"/><stop offset=".84" stop-color="${bright}" stop-opacity=".68"/><stop offset="1" stop-color="${green}" stop-opacity="0"/></linearGradient>
  <linearGradient id="flare"><stop stop-color="${green}" stop-opacity="0"/><stop offset=".49" stop-color="${core}"/><stop offset=".69" stop-color="${bright}" stop-opacity=".7"/><stop offset="1" stop-color="${green}" stop-opacity="0"/></linearGradient>`;
const wave = (i) => trace(Array.from({ length: 61 }, (_, j) => {
  const t = j / 60;
  const y = 71 + Math.sin(t * 9.2 + i * .38) * (18 + 5 * Math.sin(i)) * Math.sin(t * Math.PI) +
    Math.sin(t * 18 + i * .57) * 5 + Math.cos(i * .6) * 5;
  return [t * 480, y];
}));
const ribbon = (i) => {
  const points = Array.from({ length: 61 }, (_, j) => {
    const t = j / 60;
    return [t * 480, 71 + Math.sin(t * 9.1 + i * .78) * 18 * Math.sin(t * Math.PI)];
  });
  return trace(points) + points.toReversed().map(([x, y], j) => `L${n(x)} ${n(y + 17 * Math.sin(j * Math.PI / 60))}`).join("") + "Z";
};
await save("file", draw(480, 144, gradients,
  `<g fill="url(#line)"><path d="${ribbon(0)}" opacity=".27"/><path d="${ribbon(2)}" opacity=".24"/><path d="${ribbon(4)}" opacity=".16"/></g>
<path d="${wave(2)}" fill="none" stroke="url(#line)" stroke-width="9" filter="url(#g)" opacity=".8"/>
<g fill="none" stroke="url(#line)">${Array.from({ length: 16 }, (_, i) =>
    `<path d="${wave(i)}" stroke-width="${i % 5 === 2 ? 1.65 : .7}" opacity="${i % 5 === 2 ? .91 : .34}"/>`).join("\n")}</g>`));

// Explicit paths keep the emissive arrowheads crisp at high zoom.
const outbound = "M57 56H405m-8-8 8 8-8 8";
const inbound = "M423 88H75m8-8-8 8 8 8";
const diodeBeam = "M38 72H431m-23-18 23 18-23 18";
const diodeEnvelope = "M36 49Q163 51 228 68Q299 61 408 43L431 72 408 101Q299 83 228 76Q163 93 36 95Z";
await save("diode", draw(480, 144, `
  ${blur("bloom", 6)}
  <linearGradient id="beam" gradientUnits="userSpaceOnUse" x1="38" x2="431" y1="72" y2="72"><stop stop-color="${green}" stop-opacity="0"/><stop offset=".22" stop-color="${bright}" stop-opacity=".7"/><stop offset=".48" stop-color="${core}"/><stop offset=".72" stop-color="${bright}" stop-opacity=".94"/><stop offset="1" stop-color="${core}"/></linearGradient>
  <linearGradient id="envelope" gradientUnits="userSpaceOnUse" x1="36" x2="431" y1="72" y2="72"><stop stop-color="${green}" stop-opacity="0"/><stop offset=".49" stop-color="${bright}" stop-opacity=".32"/><stop offset=".82" stop-color="${green}" stop-opacity=".23"/><stop offset="1" stop-color="${green}" stop-opacity="0"/></linearGradient>`,
  `<path d="${diodeEnvelope}" fill="url(#envelope)" filter="url(#bloom)"/>
   <path d="${diodeEnvelope}" fill="url(#envelope)"/>
   <g fill="none" stroke="url(#beam)" stroke-linecap="round" stroke-linejoin="round">
     <path d="M36 49Q161 51 228 72Q309 60 404 43M36 95Q161 93 228 72Q309 84 404 101" stroke-width="1.25" opacity=".38"/>
     <path d="${diodeBeam}" stroke-width="10" opacity=".68" filter="url(#bloom)"/>
     <path d="${diodeBeam}" stroke-width="3.6"/>
   </g>
   <circle cx="228" cy="72" r="4" fill="${core}"/>`));

await save("network", draw(480, 144, `${gradients}
  <linearGradient id="go"><stop stop-color="${green}" stop-opacity="0"/><stop offset=".76" stop-color="${bright}"/><stop offset="1" stop-color="${core}"/></linearGradient>
  <linearGradient id="back" x1="1" x2="0"><stop stop-color="${green}" stop-opacity="0"/><stop offset=".76" stop-color="${bright}"/><stop offset="1" stop-color="${core}"/></linearGradient>`,
  `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><g filter="url(#g)" stroke-width="10" opacity=".72"><path d="${outbound}" stroke="url(#go)"/><path d="${inbound}" stroke="url(#back)"/></g>
   <g stroke-width="2.8"><path d="${outbound}" stroke="url(#go)"/><path d="${inbound}" stroke="url(#back)"/></g></g>`));

const rows = [];
for (let row = 0; row < 31; row++) {
  const t = row / 30;
  const points = Array.from({ length: 84 }, (_, i) => {
    const x = lerp(-30, 1310, i / 83);
    const y = 45 + t ** 1.46 * 163 + Math.sin(x / 120 - t * .9) * (25 + t * 9) +
      Math.cos(x / 250 + t * 2.2) * 13 + Math.sin(x / 55) * 3;
    return [x, y];
  });
  rows.push(`<path d="${trace(points)}" stroke-dasharray=".1 ${n(5 + t * 16)}" stroke-width="${n(.68 + t * 1.95)}" opacity="${n(.89 - t * .27)}"/>`);
}
await save("mesh", draw(1280, 178, `${blur("groundGlow", 9)}
  <linearGradient id="dots"><stop stop-color="#7e9920"/><stop offset=".22" stop-color="${bright}"/><stop offset=".44" stop-color="#638021"/><stop offset=".66" stop-color="${bright}"/><stop offset=".85" stop-color="#b9dd2e"/><stop offset="1" stop-color="#526a19"/></linearGradient>
  <linearGradient id="fade" x2="0" y2="1"><stop stop-color="white" stop-opacity=".06"/><stop offset=".23" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity=".15"/></linearGradient>
  <mask id="field"><rect width="1280" height="178" fill="url(#fade)"/></mask>`,
  `<path d="M0 47Q145 43 252 96T522 114Q675 86 812 52T1061 37Q1160 44 1280 83" fill="none" stroke="url(#dots)" stroke-width="4" opacity=".48" filter="url(#groundGlow)"/>
   <g fill="none" stroke="url(#dots)" stroke-linecap="round" mask="url(#field)">${rows.join("\n")}</g>`));

// Wide, shallow art for the mode titles. Unlike the artwork in the landing
// cards, these traces keep their arrows and beam readable at header height.
const headingDefs = `
  ${blur("bloom", 5)}
  <linearGradient id="track"><stop stop-color="${green}" stop-opacity="0"/><stop offset=".5" stop-color="${green}" stop-opacity=".4"/><stop offset="1" stop-color="${core}"/></linearGradient>
  <linearGradient id="spread"><stop stop-color="${bright}" stop-opacity=".26"/><stop offset=".38" stop-color="${bright}" stop-opacity=".57"/><stop offset="1" stop-color="${green}" stop-opacity="0"/></linearGradient>
  <linearGradient id="return" x1="1" x2="0"><stop stop-color="${green}" stop-opacity="0"/><stop offset=".5" stop-color="${bright}" stop-opacity=".7"/><stop offset="1" stop-color="${core}"/></linearGradient>`;
await save("heading-diode", draw(452, 80, headingDefs, `
  <path d="M206 40 444 9v62Z" fill="url(#spread)" filter="url(#bloom)"/>
  <path d="M207 40 444 10v60Z" fill="url(#spread)"/>
  <path d="M209 40 426 23v34Z" fill="url(#spread)" opacity=".72"/>
  <path d="M58 31 208 40M58 49l150-9" fill="none" stroke="url(#track)" stroke-width="1" opacity=".55"/>
  <path d="M28 40h181" stroke="url(#track)" stroke-width="8" filter="url(#bloom)"/>
  <path d="M12 40h199" stroke="url(#track)" stroke-width="2.8" stroke-linecap="round"/>
  <path d="M210 40h214" stroke="url(#spread)" stroke-width="2.5"/>
  <circle cx="210" cy="40" r="3" fill="${core}"/>`));

const topTrace = "M18 27H420m-12-10 12 10-12 10";
const bottomTrace = "M434 53H82m12-10L82 53l12 10";
await save("heading-network", draw(452, 80, headingDefs, `
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 40h423" stroke="${green}" opacity=".28" stroke-dasharray="2 8"/>
    <g filter="url(#bloom)" stroke-width="8" opacity=".55">
      <path d="${topTrace}" stroke="url(#track)"/>
      <path d="${bottomTrace}" stroke="url(#return)"/>
    </g>
    <g stroke-width="3">
      <path d="${topTrace}" stroke="url(#track)"/>
      <path d="${bottomTrace}" stroke="url(#return)"/>
    </g>
  </g>`));
