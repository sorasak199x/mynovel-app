// Small inline illustrations inherit the current workspace palette.
const paths = {
  pen: "M14.5 5.5l4 4M4 20l4.5-1L20 7.5a2.8 2.8 0 0 0-4-4L4.5 15z",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5",
  plus: "M5 12h14M12 5v14",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2",
  link: "M9.5 14.5l5-5m-4-3L12 5a5 5 0 1 1 7 7l-1.5 1.5m-4 4L12 19a5 5 0 0 1-7-7l1.5-1.5",
  notes: "M5 3h14a1 1 0 0 1 1 1v11l-6 6H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM14 21v-6h6M8 8h8M8 12h4",
  more: "M5 12h.1M12 12h.1M19 12h.1",
  trash: "M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7",
  close: "M6 6l12 12M6 18 18 6",
  feather: "M3 21 15 9m-2 8H7V11l6-6a5 5 0 0 1 7 7l-2 2h-4l2 1z",
};
export function icon(name) {
  return `<svg class="story-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="${name === "more" ? 4 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

// The first two ridges recede into the page colour. Keep the sky clear on the
// left for the title, even when it wraps to multiple lines.
export const landscape = `<svg class="story-landscape" viewBox="0 0 560 180" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
  <defs>
    <linearGradient id="story-sky" x2="0" y2="1">
      <stop stop-color="var(--sky)"/><stop offset=".7" stop-color="var(--mist)"/><stop offset="1" stop-color="var(--ridge)"/>
    </linearGradient>
    <radialGradient id="story-halo"><stop stop-color="#ffedb1" stop-opacity=".36"/><stop offset="1" stop-color="#ffedb1" stop-opacity="0"/></radialGradient>
    <path id="story-fir" d="M0 0l-3 12 1.8-.8L-6 22l3.5-2L-8 31l4-1.4-6 12 9-2v6h2v-6l9 2-6-12 4 1.4-5.5-11L6 22 1.2 11.2 3 12Z"/>
  </defs>
  <path fill="url(#story-sky)" d="M0 0h560v180H0z"/>
  <circle cx="397" cy="69" r="106" fill="url(#story-halo)"/>
  <circle cx="397" cy="69" r="25" fill="#fff1c9"/>
  <g fill="none" stroke="#fff1c9" stroke-width=".75" opacity=".54">
    <path d="M325 74h66m-29 3h42m-8 7h57m-18-3h57m-174-39h-73m180-8h43m-7 4h34M270 78h66m112-21h35"/>
    <path d="m361 26 1 3 3 1-3 1-1 3-1-3-3-1 3-1zM500 54v5m-2-2.5h4M276 60v5m-2-2.5h4"/>
  </g>
  <path fill="var(--ridge)" opacity=".48" d="m0 107 106-29 45 19 40-6 36 5 49-15 15 3 27-8 29 12 10-3 30 9 17-4 25 3 30-10 15 2 38-12 48 13v94H0z"/>
  <path fill="var(--ridge)" opacity=".78" d="m0 115 67-18 55 9 52-38 20 9 33 2 48 26 8-1 25 7 28-9 21-2 28 6 13-3 16 3 36-12 18-1 35-14 26-4 31-9v114H0z"/>
  <path d="M0 121q48-13 86-7l40-22 19-3 29 11 13-4 50 13 20 1 18 7 54 7H0ZM395 124l40-12 21-1 35-18 19-1 50-19v53Z" fill="var(--pine)" opacity=".64"/>
  <path d="M0 123h560v57H0z" fill="var(--mist)" opacity=".76"/>
  <g stroke="#fff2c8" opacity=".6" stroke-linecap="round">
    <path d="M359 125h62m-41 3h35m-43 3h30m-17 4h29m-44 4h34m-20 4h17m-37 3h22m-57-14h24m-34 8h23m84-9h22M285 127h36"/>
    <path stroke-width="2" d="M382 132h30m-20 5h10m-22 4h24m-15 6h13"/>
  </g>
  <g fill="none" stroke="var(--pine)" stroke-width="1.5" stroke-linecap="round">
    <path d="M315 58q7-1 10 4 2-6 9-7m-33-9q5 0 7 3 1-5 6-6m22 6q5 0 7 3 1-4 6-5"/>
  </g>
  <g fill="var(--pine)">
    <path d="M0 90 97 71l66 26 53 8 44 18 22 4 14 6 46 6-36 3-28 7-24 31H0zM560 94l-53 22-19 11-33 9 38 2 8 3-54 7-43 5-27 9-50 7-38 11h271z"/>
    ${[[216,82,.7],[232,100,.5],[247,104,.6],[266,113,.4],[276,117,.33],[488,113,.42],[501,103,.5],[515,78,1.05],[535,61,1.4],[555,46,2],[453,129,.44],[464,117,.7],[479,91,1.5],[499,110,.9],[522,113,1.3]].map(([x,y,s]) => `<use href="#story-fir" transform="translate(${x} ${y}) scale(${s})"/>`).join("")}
  </g>
  <path fill="var(--forest)" d="m0 103 145-7 72 31 22 3 32 17 40 9 56 15 30-3 51-11 49-4 63-28v55H0Z"/>
  <g fill="var(--forest)">
    ${[[180,39,2],[197,82,1.5],[216,96,1.15],[237,102,1.3],[253,125,.8],[285,135,.62],[310,145,.41],[420,145,.7],[439,145,.52],[462,127,.8],[517,77,2.3],[547,21,3.2]].map(([x,y,s]) => `<use href="#story-fir" transform="translate(${x} ${y}) scale(${s})"/>`).join("")}
  </g>
</svg>`;
