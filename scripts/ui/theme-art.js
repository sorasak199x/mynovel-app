// Original line art. Each theme has one full illustration, a little face for
// tool headers, and a small, single-colour mark for controls and dates.
const tint = "var(--tint-art)";
const paper = "var(--panel)";
const ink = "currentColor";
const path = (d, fill = "none") => `<path d="${d}" fill="${fill}"/>`;
const solid = (d, fill = ink) => `<path d="${d}" fill="${fill}" stroke="none"/>`;
const dot = (x, y, r, fill = ink) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="none"/>`;
const cheeks = (x, y, gap, size = 4) =>
  `<path d="M${x} ${y}h${size}m${gap - size} 0h${size}" stroke="var(--blush)" stroke-width="${size}" fill="none"/>`;
const paws = path("M6 44h85") + [28,69].map(x => `<ellipse cx="${x}" cy="44" rx="7" ry="5.5" fill="${paper}"/>`).join("");
const sparkle = "M12 0Q13 10 23 12Q13 14 12 24Q10 14 1 12Q10 10 12 0Z";
const star = (x,y,scale) => `<g transform="translate(${x} ${y}) scale(${scale})">${solid(sparkle)}</g>`;
const drop = "M12 1C10 5 4 11 4 15a8 8 0 0 0 16 0C20 11 14 5 12 1Z";
const rain = (x,y) => `<g transform="translate(${x} ${y}) rotate(18) scale(.45)">${path(drop,tint)}</g>`;
const shoots = "M3 22Q6 9 17 4M8 13Q7 7 2 5q-2 6 6 8Zm3-3Q12 1 22 1q-2 8-11 9ZM6 16q9-8 17 0Q14 21 6 16Z";
const sprig = (x,y,scale,angle) => `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})">${path(shoots,tint)}</g>`;
const flake = "M12 1v22M2 6l20 12M2 18 22 6M9 3l3 3 3-3M9 21l3-3 3 3M3 10l4-1-1-4m12 14-1-4 4-1M3 14l4 1-1 4M18 5l-1 4 4 1";
const snow = (x,y,scale) => `<g transform="translate(${x} ${y}) scale(${scale})">${path(flake)}</g>`;
const eyes = (x,y,gap) => dot(x,y,2.3) + dot(x+gap,y,2.3);
const whiskers = path("M44 34q3 4 5-1 3 4 6 0");
const openBook = path("M53 91q29-6 54 7 23-14 55-7v30q-29-6-55 5-26-11-54-5Z",tint)
  + path("M58 84q26-4 49 8 22-13 50-8v31q-28-4-50 7-19-10-49-7ZM107 93v28",paper)
  + path("M66 94q16-1 27 4m-27 4q14-1 23 3m33-7q13-6 26-5m-22 12q11-5 22-4")
  + solid("M135 110v19l5-4 5 4v-20Z");
const themes = {
  // A fox sheltering beneath a leaf.
  original: {
    mark: drop,
    face: path("M20 40Q12 35 13 28l5 1Q14 19 17 5q14 1 23 11 10-3 19 0Q68 6 81 5q3 14-1 24l6-1q0 10-11 15H25Z",tint)
      + path("M17 29q18-4 32 8 13-13 32-8l4 1q-3 14-21 14H34q-17-1-20-15Z",paper)
      + solid("M23 13l9 6-8 2Zm52 0-9 6 8 2ZM44 33h10l-5 5Z") + eyes(36,28,26) + cheeks(27,35,39) + paws,
    scene: path("M19 122h172m7 0h8M50 121q4-8 0-14m2 9 6-5")
      + rain(16,55) + rain(41,27) + rain(177,31) + rain(195,61)
      + path("M30 92Q71 6 136 24q-18 52-106 68Z",tint)
      + path("M22 103Q64 51 135 24M54 71l1-11m20-4 24 1M97 41l1-10")
      + path("M90 104Q112 66 140 75q25 5 19 38l-49 5Z",tint)
      + path("M112 116C142 111 157 103 158 84q1-16 15-24c-2 19 18 25 10 45q-7 21-63 17Z",tint)
      + path("M158 86q-1-18 15-26c-2 14 10 23 11 32l-10-6 1 7-8-9-4 5Z",paper)
      + path("M64 92q-3-19 1-30 14 2 24 11 8-2 17 0 13-13 24-14 3 14-1 32l8-2q-4 22-37 27-29 0-42-25Z",tint)
      + path("M58 91q25-1 39 12 13-13 40-14-5 24-40 28-32-5-39-26Z",paper)
      + solid("M70 71l9 6-8 4Zm54-3-10 8 9 4ZM92 99h10q-5 10-10 0")
      + path("M74 86q6 7 12 0m24-1q6 7 12-1")
      + cheeks(71,100,47)
      + path("M89 113c-10-2-13 9-4 9h6c6-1 6-7 2-9m10 0c-6 2-5 9 2 9h7c7-1 5-10-5-10",paper),
  },
  // An owl studying the night sky.
  midnight: {
    mark: sparkle,
    face: path("M19 43Q11 32 19 16l-3-10q9 0 16 7 16-6 33 0 7-7 16-7l-3 11q8 15 0 26Z",tint)
      + path("M49 29a14 13 0 1 0-28 0 14 13 0 0 0 28 0a14 13 0 1 0 28 0 14 13 0 0 0-28 0",paper)
      + eyes(36,29,26) + solid("M44 33l5 6 5-6-5-3Z") + cheeks(28,35,38) + paws,
    scene: star(9,66,.74) + star(42,14,.65) + star(156,46,.52) + star(190,53,.88)
      + path("M183 13c-23 4-24 31 1 32q9 0 14-10-20 7-15-22Z",tint)
      + path("M69 90Q54 67 66 44l-6-18q12-1 25 10 22-9 43-1 13-10 24-9l-6 18q15 23-1 50Z",tint)
      + path("M106 64a20 20 0 1 0-40 0 20 20 0 1 0 40 0a20 20 0 1 0 40 0 20 20 0 1 0-40 0",paper)
      + dot(88,63,6) + dot(124,63,6) + dot(90,61,2,paper) + dot(126,61,2,paper)
      + solid("M99 71l7-4 7 4-7 8Z") + cheeks(78,73,52)
      + path("M32 122h43m71 0h34m-158 0h3m162 0h8") + openBook
      + path("M65 77q-11 1-15 21c-2 15 21-1 20-12m77-9q11 1 15 21c2 15-21-1-20-12",tint),
  },
  // A whale with a tiny paper boat.
  amber: {
    mark: "M1 10q5-3 11 2 6-5 11-2-7 1-11 8Q8 11 1 10Z",
    face: path("M16 43Q18 16 48 16q27 0 32 27Z",tint) + path("M49 13Q45 3 38 8m11 5q3-13 13-8")
      + eyes(34,32,29) + whiskers + cheeks(26,38,42) + path("M2 43q8-4 16 0t16 0t16 0t16 0t16 0t14 0"),
    scene: path("M15 113q11 8 22 0t22 0t22 0t22 0t22 0t22 0t22 0t22 0t16 0M45 129q9-5 18 0t18 0m47-3q9-5 18 0t18 0")
      + path("M43 114C22 75 59 42 90 50c32 5 40 39 60 37 13-1 13-15 12-22q-25-7-20-27 22-1 27 17 10-19 31-10-7 21-26 21-1 32-23 49Z",tint)
      + path("M38 94Q73 82 101 115l-14 2q-7 2-17-4-10 8-20 0l-7 1Q39 105 38 94Z",paper)
      + path("M95 95c-4 22 24 18 15-1",tint) + eyes(49,80,30) + path("M58 86q6 6 12 0")
      + cheeks(43,88,36) + path("M69 42Q53 31 61 26c6-4 12 7 12 15q7-23 16-16 5 6-10 14",tint)
      + path("M100 41l39 10-14 7-17-4Zm7 1 15-11 8 16m-8-16-3 14",paper)
      + dot(25,74,4,tint) + dot(37,54,2.4) + dot(186,91,5,tint),
  },
  // A penguin in a knitted scarf.
  paper: {
    mark: "M9 0h6v7l6-4 3 5-6 4 6 4-3 5-6-4v7H9v-7l-6 4-3-5 6-4-6-4 3-5 6 4Z",
    face: path("M18 44Q19 6 49 6t31 38Z",tint)
      + path("M25 44c-4-25 13-35 24-22 12-13 29-3 24 22Z",paper)
      + eyes(37,30,24) + cheeks(30,36,34) + solid("M44 34l5-3 6 3-6 5Z") + paws,
    scene: snow(19,47,.85) + snow(156,24,1.05) + snow(182,76,.66)
      + dot(52,24,3,tint) + dot(151,56,3,tint) + dot(197,39,2)
      + path("M20 122q32-9 56 0h60q43-9 64 0m-154 7h22m84-1h15")
      + path("M73 62c-2-60 71-61 67 1 6 29 16 55-33 55S70 86 73 62Z",tint)
      + path("M80 63c-4-24 13-39 26-25 15-14 31 2 27 25Zm4 48q-1-40 23-40t23 40q-19 13-46 0Z",paper)
      + eyes(94,48,25) + cheeks(84,55,41) + solid("M100 53l6-4 7 4-7 6Z")
      + path("M74 70c-19 1-27 26-19 27q7 2 21-15m65-9q23-1 20-19-11-1-23 9",tint)
      + path("M76 61q31 7 61 0c8-2 9 13 2 14q-28 7-65 0c-7-2-5-16 2-14ZM121 77l15-1 7 23-16 4Z",tint)
      + path("M82 64l-1 10m11-9-1 10m11-9v9m10-9 1 9m10-9 1 8m8-10 1 9m-7 19 13-3m-10 14 1 5m4-6 1 5m4-6 2 4")
      + path("M97 114c-11-6-26 9-12 9h14c6 0 4-7-2-9Zm18 0c11-6 26 9 12 9h-14c-6 0-4-7 2-9Z",paper),
  },
  // A rabbit watching fireflies.
  ink: {
    mark: "M12 0Q23 8 22 15A10 9 0 0 1 2 15Q2 8 7 6L8 12Q13 8 12 0Z",
    face: path("M23 44Q18 29 35 23C21-4 43-6 45 21h8C55-7 77-4 63 23q17 6 12 21Z",paper)
      + path("M37 11l3 8m21-8-3 8") + eyes(36,32,26) + cheeks(28,38,38) + whiskers + paws,
    scene: star(18,48,.73) + star(135,18,.68) + star(183,40,.7)
      + path("M26 124h166m-153 0-7-12m8 10q1-8 6-11m135 12q0-6 6-11")
      + path("M73 78c-22 21-14 46 1 46h46c13-2 8-30-4-45",tint)
      + path("M72 93q-25-7-19-30 2-11 16-17C40 5 75-6 84 42l12-1c7-48 41-39 17 3 24 5 27 36 2 46-10 4-31 6-43 3Z",paper)
      + path("M68 23q5 7 8 17m37-18q-5 8-8 17") + eyes(86,66,27) + cheeks(75,73,41)
      + path("M96 71q3 4 5 0 3 4 6-1M105 94q18-4 23 5c2 6-7 8-16 6",paper)
      + path("M62 112c-23 0-13-23-1-16m30 26c-3-11 12-11 15 0",paper)
      + path("M141 87q-3-27 12-27t12 27m-29-2h34v6h-34Zm3 6q-12 16 0 27h28q12-13 0-27Zm-2 27h32v6h-32Z",tint)
      + star(145,96,.68) + dot(36,93,2.6) + dot(165,51,3) + dot(193,78,2),
  },
  sakura: {
    mark: "M12 22 3 13C-5 4 6-2 12 6c6-8 17-2 9 7Z",
    face: `<g fill="var(--panel)" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round">
  <path d="M18 44q-3-10 2-17Q19 6 23 6q3-1 15 10 9-3 19-1Q69 3 72 4q4 1 4 22 6 9 3 18"/>
  <path fill="var(--tint-art)" stroke="none" d="m25 22 1-10 7 6Zm37-5 8-7 1 11Z"/>
  <path fill="none" d="M34 31v2m27-3v2m-18 3q3 4 5-1 3 4 6 0M20 36l-9-2m67 1 9-3M6 44h85"/>
  <path stroke="var(--blush)" stroke-width="4" d="M28 37h4m31-1h4"/>
  <ellipse cx="28" cy="44" rx="7" ry="5.5"/><ellipse cx="69" cy="44" rx="7" ry="5.5"/>
</g>`,
    scene: `<!-- Two books and a sleeping reading companion. -->
<g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
  <path opacity=".35" d="M12 126h193"/>
  <path fill="var(--tint-art)" d="M169 106H39c-15 0-15 20 0 20h130z"/>
  <path fill="var(--panel)" d="M170 110H42c-9 0-9 12 0 12h128q-4-6 0-12Z"/>
  <path d="M132 116h26m-113 0h13" opacity=".4"/>
  <path fill="var(--accent)" d="M67 115v19l6-5 6 5v-19Z" stroke="none"/>
  <path fill="var(--tint-art)" d="M47 88h126c13 0 13 18 0 18H47Z"/>
  <path fill="var(--panel)" d="M46 92h118c8 0 8 10 0 10H46q4-5 0-10Z"/>
  <path fill="var(--panel)" d="M81 69q10-36 50-36c28 0 43 17 43 39q0 16-25 16H87Z"/>
  <path stroke="var(--tint-art)" stroke-width="7" d="m123 38 2 8m10-8 1 11m10-8-1 7"/>
  <path fill="var(--tint-art)" d="M164 67c12-1 24 7 21 20-3 14-25 13-37 7-9-4-17-5-25-4-12 1-13-12-2-14 21-4 26 9 45 7 6-1 6-7-1-7"/>
  <path d="M145 80q-5 3-5 10m16-6q-4 4-3 11" opacity=".55"/>
  <path fill="var(--panel)" d="M40 61q-3-18 0-25 2-5 18 8 12-4 24-1 12-15 16-13 4 3 6 23c13 25-3 35-31 35-25 0-44-6-33-27Z"/>
  <path fill="var(--tint-art)" stroke="none" d="M44 52l-1-11 9 6Zm44-7 7-9 3 14Z"/>
  <path stroke="var(--tint-art)" stroke-width="5" d="m64 46 1 4m7-5 1 7m6-6 1 4"/>
  <path d="M51 65q5 6 10-1m21-2q6 6 10-1m-25 9q3 4 6-1 4 4 7-1m-9-2 2 1 1-1M29 67l13 2m-12 7 12-2m58-10 12-4m-11 10 11-1"/>
  <path stroke="var(--blush)" stroke-width="4" d="m50 73 5-1m36-3 5-1"/>
  <path fill="var(--panel)" d="M50 82c-9 0-11 13 0 13 12 0 10-12 4-12m37-1c-11 0-13 13-1 13 11 0 10-12 4-12"/>
  <path stroke="var(--accent)" d="m22 48 7-1-6 8 8-1m-23-20 11-2-8 13 11-2"/>
</g>
<path fill="var(--accent)" d="M178 15q1 10 10 11-9 1-10 11-1-10-10-11 9-1 10-11Zm16 23q1 6 6 7-5 1-6 7-1-6-6-7 5-1 6-7Z"/>`,
  },
  // A panda reading in the bamboo grove.
  bamboo: {
    mark: shoots,
    face: path("M20 25C4 8 26-1 35 15m29 0C75-1 94 10 78 25Z",tint)
      + path("M19 44Q12 12 49 12t30 32Z",paper)
      + solid("M28 33c5-15 18-7 12 0-6 9-14 7-12 0Zm41 0c-5-15-18-7-12 0 6 9 14 7 12 0Z")
      + dot(35,30,1.9,paper) + dot(62,30,1.9,paper) + whiskers + cheeks(25,39,43) + paws,
    scene: sprig(148,43,1.72,-14) + sprig(76,73,1.35,102)
      + path("M31 120h36m78 0h43m-16 0q13-30-13-51m-3 16q13-5 22 6-17 4-22-6Z",tint)
      + path("M62 55C40 27 69 8 86 33m40 0c17-24 49-6 24 22Z",tint)
      + path("M65 86C47 47 77 27 106 27c31 0 62 23 42 60l-12 10H80Z",paper)
      + solid("M75 66c5-23 27-19 20-3-9 16-23 16-20 3Zm62 0c-5-23-27-19-20-3 9 16 23 16 20 3Z")
      + dot(86,60,3,paper) + dot(126,60,3,paper) + cheeks(70,77,66)
      + solid("M101 67h11l-6 5Z") + path("M99 73q4 5 7 0 4 5 8-1") + openBook
      + path("M48 85c5-6 21 7 18 15s-26 0-18-15Zm118 0c-5-6-21 7-18 15s26 0 18-15Z",tint),
  },
};

// The same small pen, outline and clock drawings appear in the story shortcuts
// and tool menu. The shapes vary, while their meaning stays familiar.
const shortcuts = {
  original: [
    "M3 21 16 8M6 18C4 6 11 3 21 3q0 6-3 10l-5 1 2 2q-4 3-9 2Z",
    "M5 4h14v16H5ZM3 8h4m-4 4h4m-4 4h4m3-8h6m-6 4h4",
    "M3 21V11a9 9 0 1 1 18 0v10ZM12 7v5l4 2M7 21v-3m10 3v-3",
  ],
  midnight: [
    "M3 21 6 10l7-3 5 5-3 7ZM13 7l4-4 5 5-4 4M3 21l7-7M6 2v4M4 4h4",
    "M4 20V8C4 1 20 1 20 8v12ZM8 12h8m-8 4h5M12 6v3m-1.5-1.5h3",
    "M6 3h12M6 21h12M7 3v3c0 4 10 8 10 12v3M17 3v3c0 4-10 8-10 12v3M9 7h6m-6 11h6",
  ],
  amber: [
    "M4 14 16 2l5 5L9 19l-6 1Zm10-9 5 5m-6 11q3-3 5-1t4 0",
    "M3 4q4-2 9 1t9-1v15q-4 3-9 0t-9 0ZM7 9q5 0 7 2m-7 2q6 1 9 3",
    "M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9ZM8 16l2-6 6-2-2 6Z",
  ],
  paper: [
    "M6 4q0-2 2-2h5q2 0 2 2v12l-4.5 6L6 16Zm0 3h9M6 16h9m-4-8v7m7-4 4 0m-2-2v4",
    "M7 3h10q3 0 3 3v12q0 3-3 3H7q-3 0-3-3V6q0-3 3-3ZM8 8h8M8 12h8M8 16h4",
    "M7 3h10q4 0 4 4v10q0 4-4 4H7q-4 0-4-4V7q0-4 4-4ZM12 7v5l-3 3",
  ],
  ink: [
    "M8 16 17 3q1-2 3 0l1 1q2 1 0 3L10 18ZM7 16q-4 0-5 5 7 1 8-3M4 4v6M1 7h6",
    "M4 7a4 4 0 0 1 4-4h9a3 3 0 0 1 3 3v14H8q-4 0-4-3Zm0 10q0-3 4-3h12M9 9h6m-3-3v6",
    "M20 15A9 9 0 1 1 9 4a9 9 0 0 0 11 11ZM17 3v6m-3-3h6M9 11v3l2 2",
  ],
  bamboo: [
    "M9 15 18 2l4 4-12 11M9 15Q4 13 2 21q10 0 8-5M14 8l3 3M12 11l3 3",
    "M6 4h12v16H6ZM3 3v18m18-18v18M2 7h4m12 0h4M2 17h4m12 0h4M9 9h6m-6 4h4",
    "M5 5 12 2l7 3 3 7-3 7-7 3-7-3-3-7ZM12 7v5l4 2",
  ],
};
const shortcutIds = ["desk-pen","desk-treatment","desk-time"];
const defaultPaths = shortcutIds.map(id => document.getElementById(id)?.getAttribute("d"));

// Store the drawings once. Changing the shared references also updates tools
// rendered after a route change, without rebuilding the editor or moving focus.
const root = document.documentElement;
const artwork = Object.entries(themes).map(([theme, art]) => `
  <g id="scene-${theme}" stroke-width="2.4">${art.scene}</g>
  <g id="face-${theme}" stroke-width="2.1">${art.face}</g>
  <path id="mark-${theme}" stroke="none" fill="currentColor" d="${art.mark}"/>`).join("");
document.body.insertAdjacentHTML("afterbegin", `
  <svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
    <defs>
      <g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${artwork}</g>
      <use id="theme-scene" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>
      <use id="theme-face" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>
      <use id="theme-mark"/>
    </defs>
  </svg>`);

function updateArt() {
  const theme = Object.hasOwn(themes, root.dataset.theme) ? root.dataset.theme : "original";
  for (const id of ["scene", "face", "mark"]) {
    document.getElementById("theme-" + id).setAttribute("href", "#" + id + "-" + theme);
  }
  if (defaultPaths[0]) {
    const paths = shortcuts[theme] || defaultPaths;
    shortcutIds.forEach((id,i) => document.getElementById(id).setAttribute("d",paths[i]));
  }
  // The same silhouette also works at the small size of a calendar marker.
  const stamp = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${themes[theme].mark}"/></svg>`;
  root.style.setProperty("--stamp", `url("data:image/svg+xml,${encodeURIComponent(stamp)}")`);
}
updateArt();
new MutationObserver(updateArt).observe(root, { attributes:true, attributeFilter:["data-theme"] });

// Navigation icons keep their action silhouettes when the theme changes.
const navSymbols = {
  "library-link": "M3 5h5v15H3zM11 4v16M14 6l4-1 4 14-4 1z",
  overview: "M2 11 12 3l10 8M5 9v11h14V9",
  characters: "M15 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM8 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm14 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM10 8l-4 7m8-7 4 7M8 18h8",
  "character-info": "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21q0-7 8-7t8 7Z",
  worldbuilding: "M12 7Q7 4 2 6v14q5-2 10 1 5-3 10-1V6q-5-2-10 1v14M6 9v5l2-2 1 1V9",
  maps: "M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3Zm7-3v15m6-12v15",
  treatment: "#desk-treatment",
  timeline: "#desk-time",
  chapters: "#desk-pen",
  vocabulary: "M6 20h14V3H6Q3 3 3 6v12q0-2 3-2h14M8 12l3-6 3 6M9 10h4",
  phrases: "M10 5Q2 6 3 17h7v-7H7q0-2 3-3Zm11 0q-8 1-7 12h7v-7h-3q0-2 3-3Z",
  assistant: "M3 20l1-5C-1 5 10 1 17 5c8 4 4 15-5 14l-4-1Z",
  "appearance-open": "M4 7h8m4 0h4M4 17h4m4 0h8M17 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM13 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
};
for (const slot of document.querySelectorAll(".nav button .nav-icon")) {
  const button = slot.closest("button");
  const name = button.dataset.page || button.id;
  if (!Object.hasOwn(navSymbols, name)) continue;
  const badge = name === "overview" || name === "assistant"
    ? `<use href="#theme-mark" transform="translate(8 ${name === "overview" ? 10 : 7}) scale(.34)"/>` : "";
  slot.setAttribute("aria-hidden", "true");
  const glyph = navSymbols[name];
  const icon = glyph.startsWith("#") ? `<use href="${glyph}"/>` : path(glyph);
  slot.innerHTML = `<svg viewBox="0 0 24 24" class="desk-icon">${icon}${badge}</svg>`;
}
