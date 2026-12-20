import { arrowIcon } from "../ui/dom.js";
import { icon } from "./treatment-art.js";

const symbols = {
  orbit: "M2 12h3m4 0h6m4 0h3M5 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0m10 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 6V4m10 14v2",
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M7 3v4m10-4v4M3 10h18M8 14h2m3 0h2m-7 3h2",
  cast: "M11 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M1 20v-1a6.5 5 0 0 1 13 0v1m1-15a3.5 3.5 0 0 1 0 7m2 2a6 5 0 0 1 5 5v1",
  layers: "m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5",
};

export function timeIcon(name) {
  if (name === "left" || name === "right") return arrowIcon(name);
  if (!symbols[name]) return icon(name);
  return `<svg class="story-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${symbols[name]}"/></svg>`;
}

// Draw the dial once. Its twelve major divisions also carry the hour labels.
const divisions = Array.from({ length: 60 }, (_, i) => {
  const hour = i % 5 === 0;
  return `<g transform="rotate(${6 * i})">
    <path d="M0 -90v${hour ? 9 : 4}" stroke-width="${hour ? 1.6 : .8}"/>
    ${hour ? `<text y="-66" fill="currentColor" stroke="none" text-anchor="middle" font-family="Georgia,serif" font-size="11">${["XII","I","II","III","IV","V","VI","VII","VIII","IX","X","XI"][i / 5]}</text>` : ""}
  </g>`;
}).join("");

export const dial = `<svg class="chronicle-art" viewBox="0 0 520 170" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
  <defs>
    <radialGradient id="dial-glow"><stop stop-color="currentColor" stop-opacity=".23"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient>
    <path id="dial-star" d="M0-7 1-1 6 0 1 1 0 7-1 1-6 0-1-1Z"/>
  </defs>
  <circle cx="363" cy="106" r="154" fill="url(#dial-glow)"/>
  <g fill="none" stroke="currentColor" stroke-width=".8">
    <g opacity=".46">
      <path d="m42 66 57-29 35 47 44-53 49 12 46-38M94 166l40-82 42 28 51-69m-51 69 18 48m294 14-2-72 45-20"/>
      <ellipse cx="356" cy="101" rx="236" ry="62" transform="rotate(-19 356 101)"/>
      <ellipse cx="356" cy="101" rx="205" ry="88" transform="rotate(24 356 101)" stroke-dasharray="3 5"/>
    </g>
    <g transform="translate(363 106) rotate(-16)">
      <circle r="127" opacity=".45" stroke-dasharray="1 3"/>
      <circle r="119" opacity=".45"/>
      <circle r="101" stroke-width="1.6"/>
      <circle r="96"/>
      <circle r="78" opacity=".64"/>
      <circle r="59" opacity=".72"/>
      <circle r="54" opacity=".52" stroke-dasharray="2 4"/>
      ${divisions}
      <g fill="currentColor">
        <path transform="rotate(-46)" d="M-2 12 0-8-3-22 0-49 3-22 0-8 2 12Z"/>
        <path transform="rotate(70)" d="M-1 12 0-9-2-29 0-71 2-29 0-9 1 12Z"/>
        <circle r="4"/><circle r="8" fill="none"/>
        <circle cy="-119" r="4"/><circle cx="119" r="3"/><circle cx="-119" r="3"/>
      </g>
    </g>
  </g>
  <g fill="currentColor">
    <use href="#dial-star" x="178" y="31"/><use href="#dial-star" x="487" y="101"/>
    <use href="#dial-star" x="227" y="43"/><use href="#dial-star" x="148" y="152"/>
    <use href="#dial-star" x="269" y="126"/><use href="#dial-star" x="419" y="55"/>
    <circle cx="99" cy="37" r="2"/><circle cx="134" cy="84" r="2"/><circle cx="176" cy="112" r="2"/>
    ${Array.from({length:65}, (_,i) => `<circle cx="${(83*i)%519}" cy="${(i*i*19)%169}" r="${i%4 === 0 ? 1 : .6}"/>`).join("")}
  </g>
</svg>`;
