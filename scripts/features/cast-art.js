import { arrowIcon, escapeHTML } from "../ui/dom.js";
import { icon } from "./treatment-art.js";

const paths = {
  person:"M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0",
  group:"M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 20a7 6 0 0 1 14 0M16 5a3 3 0 1 1 0 6m2 3a5 5 0 0 1 4 5",
  grid:"M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  map:"M12 7v5M5 17v-5h14v5M9 2h6v5H9zM2 17h6v5H2zM16 17h6v5h-6z",
  tag:"M3 3h8l10 10-8 8L3 11ZM7 7h.6",
  palette:"M12 3a9 9 0 1 0 0 18c2 0 2-2 1-4s0-3 2-3h3c5 0 4-11-6-11ZM7 10h1m3-3h1m4 2h1m-9 6h1",
};

export function castIcon(name) {
  if (name === "next" || name === "back") return arrowIcon(name === "next" ? "right" : "left");
  return Object.hasOwn(paths, name)
    ? `<svg class="story-icon" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="none" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
    : icon(name);
}

export const emblems = {
  initial:"อักษรย่อ", moth:"ผีเสื้อ", fox:"จิ้งจอก", lotus:"บัว", feather:"ขนนก", moon:"จันทร์",
  koi:"ปลาคาร์ป", star:"ดาว", bird:"นก", leaf:"ใบไม้",
};

const halfWing = `<path fill="currentColor" fill-opacity=".28" d="M31 31C21 14 4 10 4 14Q6 30 16 34C4 38 11 54 24 47L21 57Q31 51 31 34Z"/>
  <path d="M30 33 7 17m21 16L9 26m19 9-13-1m13 4-12 7m9 1 4-9"/>
  <circle cx="16" cy="25" r="3.2" fill="currentColor"/><circle cx="18" cy="40" r="2"/>`;
const marks = {
  moth: `${halfWing}<g transform="translate(64) scale(-1 1)">${halfWing}</g><path d="M32 28q-2-11-9-16m9 16q2-11 9-16"/><ellipse cx="32" cy="35" rx="2" ry="12" fill="currentColor"/>`,
  fox: '<path fill="currentColor" fill-opacity=".22" d="M8 7 23 20Q32 16 41 20L56 7 53 29 57 39 43 45 32 57 21 45 7 39 11 29Z"/><path d="m13 18 8 7-6 1Zm38 0-8 7 6 1ZM17 30q12 4 15 20 3-16 15-20M21 36l5 3m17-3-5 3m-9 11h6l-3 4Z"/>',
  lotus: '<path fill="currentColor" fill-opacity=".18" d="M32 49Q12 34 32 8 52 34 32 49ZM32 49Q7 52 5 30q20 0 27 19ZM32 49q25 3 27-19-20 0-27 19Z"/><path d="M14 31 13 17q8 3 11 8m26 6 1-14q-8 3-11 8M32 49V30M14 54h36"/>',
  feather:'<path fill="currentColor" fill-opacity=".2" d="M16 48C7 28 29 8 55 7L51 24 39 30 49 29C45 45 33 50 16 48Z"/><path d="M7 57 44 20M20 44V32m6 6 11-1"/>',
  moon:'<path fill="currentColor" fill-opacity=".35" d="M29 8A24 24 0 1 0 55 40 21 21 0 0 1 29 8Z"/><path d="m44 9 2 10 9 2-9 2-2 10-2-10-9-2 9-2Z"/>',
  koi:'<path fill="currentColor" fill-opacity=".23" d="M47 6Q52 31 22 43L19 55l-3-8-11-1 12-6Q19 10 47 6Z"/><path d="M24 20q6 7 18 6M18 30 8 34l10 2m12 5-1 9 9-17m-18 8 8-10"/><circle cx="39" cy="15" r="1.6"/>',
  star:'<path fill="currentColor" fill-opacity=".26" d="m32 3 5 23 22 6-22 6-5 23-5-23-22-6 22-6Z"/><path d="m12 12 10 10m30-10L42 22M12 52l10-10m30 10L42 42"/><circle cx="32" cy="32" r="4"/>',
  bird:'<path fill="currentColor" fill-opacity=".22" d="M5 10q22 4 30 17l9-6 14 6-10 3q-5 15-20 12L8 54l8-13-10-4 16-3Q11 25 5 10Z"/><path d="M18 21q6 7 16 11M20 42l10-5"/>',
  leaf:'<path fill="currentColor" fill-opacity=".25" d="M16 47Q-3 18 54 9q-1 52-38 38Z"/><path d="M8 57 43 20M19 44l18-5M27 34l2-10m2 6 10-1"/>',
};

export function emblem(person) {
  const mark = person.emblem;
  if (!Object.hasOwn(marks,mark)) {
    const initial = Array.from(String(person.name || "").trim())[0];
    return `<span class="cast-initial" aria-hidden="true">${escapeHTML(initial || "?")}</span>`;
  }
  return `<svg class="cast-mark" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${marks[mark]}</svg>`;
}

// Botanical engraving in the profile header. The leaf and flower shapes are
// shared within a single illustration. The gallery uses only the small seals.
const leaf = `<path fill="currentColor" fill-opacity=".17" d="M0 0Q-15-22 10-67C11-46 27-26 0 0Z"/>
  <path d="M0 0Q10-28 10-64M3-14l-6-13m8 5 8-15M7-31l-5-10m6 3 5-9"/>`;
const petal = `<path d="M0 0C-15-12-25-48-8-58Q-3-61 1-56C11-64 24-50 14-26Q9-7 0 0Z" fill="var(--cast-bloom)" fill-opacity=".81"/>
  <path d="M0 0Q-10-25-7-53M1-3Q7-35 2-49M3-7Q13-32 12-42M-3-8Q-15-40-11-46" opacity=".57"/>`;
const flower = Array.from({length:7},(_,i)=>`<g transform="rotate(${i*51.43}) scale(${1-i%3*.06})">${petal}</g>`).join("");
const pollen = Array.from({length:17},(_,i)=>`<circle r="${1+i%3*.42}" fill="currentColor" transform="rotate(${i*21.2}) translate(0 -${7+i%4*1.7})"/>`).join("");

export const flora = `<svg class="cast-flora" viewBox="0 0 580 178" preserveAspectRatio="xMaxYMid slice" fill="none" aria-hidden="true">
  <defs><g id="cast-leaf">${leaf}</g><g id="cast-flower">${flower}<circle r="7" fill="currentColor"/>${pollen}</g></defs>
  <g stroke="currentColor" stroke-width=".9">
    <circle cx="391" cy="99" r="133" opacity=".36"/><circle cx="391" cy="99" r="127" opacity=".46" stroke-dasharray="1 4"/>
    <path d="M60 167Q302 135 452 0M237 172Q303 154 336 78M389 189Q520 175 576 17M347 61Q417 25 552 46"/>
    ${[[164,146,-46,1.2],[221,129,-36,1],[225,130,100,.82],[262,116,9,1],[284,101,78,1],[303,130,49,.96],[315,115,-38,.71],[362,61,-45,.9],[349,59,-18,.86],[386,46,45,.92],[486,38,88,.9],[438,174,44,.74],[466,162,95,.85],[498,132,22,1.17],[527,110,60,.96],[538,90,-33,1.1],[555,74,-4,.76],[419,152,-60,1.1],[323,163,95,1]].map(([x,y,r,s])=>`<use href="#cast-leaf" transform="translate(${x} ${y}) rotate(${r}) scale(${s})"/>`).join("")}
    <use href="#cast-flower" transform="translate(347 65) rotate(10) scale(.66)"/>
    <use href="#cast-flower" transform="translate(425 117) rotate(-10) scale(1.07)"/>
    <use href="#cast-flower" transform="translate(541 174) rotate(24) scale(.69)"/>
    <path d="m266 21 2 8 7 2-7 2-2 8-2-8-7-2 7-2Zm213 38 1 6 6 1-6 1-1 6-1-6-6-1 6-1Zm-150 81 2 7 7 2-7 2-2 7-2-7-7-2 7-2Z" fill="currentColor"/>
    ${Array.from({length:34},(_,i)=>`<circle cx="${(i*73)%398 + 181}" cy="${(i*i*37)%177}" r="${i%3 === 0 ? 1.7 : .7}" fill="currentColor"/>`).join("")}
  </g>
</svg>`;
