export const chapterWordXmlNamespace = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

export function chapterWordXmlChild(parent, name) {
  return (
    Array.from(parent?.children || []).find(
      child => child.namespaceURI === chapterWordXmlNamespace && child.localName === name
    ) || null
  );
}

export function chapterWordXmlChildren(parent, name) {
  return Array.from(parent?.children || []).filter(
    child => child.namespaceURI === chapterWordXmlNamespace && (!name || child.localName === name)
  );
}

export function chapterWordXmlAttr(element, name) {
  return element?.getAttributeNS(chapterWordXmlNamespace, name) || "";
}

export function chapterWordReadThemeFonts(themeXml) {
  const themeFonts = { major: {}, minor: {} };
  if (!themeXml) return themeFonts;
  const parser = new DOMParser();
  const xml = parser.parseFromString(themeXml, "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("อ่านฟอนต์ธีมในเอกสาร Word ไม่สำเร็จ");
  const drawingNamespace = "http://schemas.openxmlformats.org/drawingml/2006/main";
  const scheme = xml.getElementsByTagNameNS(drawingNamespace, "fontScheme")[0];
  ["major", "minor"].forEach(name => {
    const fontSet = Array.from(scheme?.children || []).find(element => element.localName === `${name}Font`);
    if (!fontSet) return;
    const typeface = localName => {
      const element = Array.from(fontSet.children).find(child => child.localName === localName);
      return element?.getAttribute("typeface") || "";
    };
    const scripts = Array.from(fontSet.children)
      .filter(element => element.localName === "font")
      .map(element => ({
        script: element.getAttribute("script") || "",
        typeface: element.getAttribute("typeface") || "",
      }))
      .filter(font => font.script && font.typeface);
    themeFonts[name] = {
      latin: typeface("latin"),
      eastAsia: typeface("ea"),
      cs: typeface("cs"),
      scripts,
    };
  });
  return themeFonts;
}

function chapterWordResolveThemeFont(themeFonts, token, slot) {
  const themeToken = String(token || "")
    .trim()
    .toLowerCase();
  const standardMatch = themeToken.match(/^(major|minor)(ascii|hansi|eastasia|bidi)$/);
  const shorthandMatch = themeToken.match(/^\+(mn|mj)-(lt|ea|cs)$/);
  const themeName = standardMatch?.[1] || (shorthandMatch ? (shorthandMatch[1] === "mn" ? "minor" : "major") : "");
  const themeSlot = standardMatch
    ? standardMatch[2] === "eastasia"
      ? "eastAsia"
      : standardMatch[2] === "bidi"
        ? "cs"
        : "latin"
    : shorthandMatch
      ? shorthandMatch[2] === "ea"
        ? "eastAsia"
        : shorthandMatch[2] === "cs"
          ? "cs"
          : "latin"
      : "";
  const fontSet = themeFonts?.[themeName];
  if (!fontSet || !themeSlot) return null;
  const family = fontSet[themeSlot];
  if (family) return family;
  if (
    (slot === "eastAsia" && themeSlot === "eastAsia") ||
    (themeSlot === "cs" && ["ascii", "hAnsi", "cs"].includes(slot))
  ) {
    const scripts = Object.fromEntries(fontSet.scripts.map(font => [font.script, font.typeface]));
    return Object.keys(scripts).length ? { scripts } : null;
  }
  return null;
}

function chapterWordRunFontSlots(runProperties, themeFonts) {
  const fonts = chapterWordXmlChild(runProperties, "rFonts");
  const slots = [
    { name: "ascii", attribute: "ascii", themeAttribute: "asciiTheme" },
    { name: "hAnsi", attribute: "hAnsi", themeAttribute: "hAnsiTheme" },
    { name: "eastAsia", attribute: "eastAsia", themeAttribute: "eastAsiaTheme" },
    { name: "cs", attribute: "cs", themeAttribute: "cstheme" },
  ];
  const result = {};
  slots.forEach(slot => {
    const direct = chapterWordXmlAttr(fonts, slot.attribute);
    const theme = chapterWordXmlAttr(fonts, slot.themeAttribute);
    const family =
      direct && !direct.startsWith("+")
        ? direct
        : chapterWordResolveThemeFont(themeFonts, direct.startsWith("+") ? direct : theme, slot.name);
    if (family) result[slot.name] = family;
  });
  return result;
}

function chapterWordFontFamilies(value) {
  const families =
    value && typeof value === "object" && !Array.isArray(value)
      ? [value.default]
      : Array.isArray(value)
        ? value
        : [value];
  return families
    .map(family => String(family || "").trim())
    .filter(family => family && family.length <= 100 && !family.startsWith("+"));
}

function chapterWordFirstFont(fontSlots) {
  for (const slot of ["hAnsi", "ascii", "eastAsia", "cs"]) {
    const family = chapterWordFontFamilies(fontSlots?.[slot])[0];
    if (family) return family;
  }
  return "";
}

function chapterWordCssFontFamily(fontSlots, preferredSlot, scriptCode) {
  const fallbacks = {
    ascii: ["ascii", "hAnsi", "eastAsia", "cs"],
    hAnsi: ["hAnsi", "ascii", "eastAsia", "cs"],
    eastAsia: ["eastAsia", "cs", "hAnsi", "ascii"],
    cs: ["cs", "eastAsia", "hAnsi", "ascii"],
  };
  const order = fallbacks[preferredSlot] || ["ascii", "hAnsi", "eastAsia", "cs"];
  const scriptFamily = chapterWordFontFamilies(fontSlots?.[preferredSlot]?.scripts?.[scriptCode])[0];
  const families = [
    ...new Set(
      [scriptFamily, ...order.flatMap(slot => chapterWordFontFamilies(fontSlots?.[slot]))].filter(Boolean)
    ),
  ];
  if (!families.length) return "";
  return families.map(family => `"${family.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(", ");
}

const chapterWordEastAsianScript =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}]/u;
const chapterWordComplexScript =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const chapterWordWesternScript = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/u;

function chapterWordThemeFontScriptForCharacter(
  character,
  eastAsiaLanguage,
  complexScriptLanguage,
  fontHint,
  complexScriptFontHint
) {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(character)) return "Jpan";
  if (/\p{Script=Hangul}/u.test(character)) return "Hang";
  if (/\p{Script=Bopomofo}/u.test(character)) return "Hant";
  if (/\p{Script=Han}/u.test(character)) {
    const language = String(eastAsiaLanguage || "").toLowerCase();
    if (language.startsWith("ja")) return "Jpan";
    if (language.startsWith("ko")) return "Hang";
    if (/^zh-(tw|hk|mo)/.test(language)) return "Hant";
    return "Hans";
  }
  if (
    chapterWordWesternScript.test(character) &&
    (fontHint === "cs" || complexScriptFontHint) &&
    String(complexScriptLanguage || eastAsiaLanguage || "")
      .toLowerCase()
      .startsWith("th")
  )
    return "Thai";
  if (/\p{Script=Thai}/u.test(character)) return "Thai";
  if (
    (fontHint === "cs" || complexScriptFontHint) &&
    /\p{Script=Common}/u.test(character) &&
    /[\p{P}\p{S}\p{N}]/u.test(character) &&
    String(complexScriptLanguage || "")
      .toLowerCase()
      .startsWith("th")
  )
    return "Thai";
  return null;
}

function chapterWordFontSlotForCharacter(character, fontHint, complexScriptFontHint) {
  if (chapterWordEastAsianScript.test(character)) return "eastAsia";
  if (
    (fontHint === "cs" || complexScriptFontHint) &&
    /\p{Script=Common}/u.test(character) &&
    /[\p{P}\p{S}\p{N}]/u.test(character)
  )
    return "cs";
  if (chapterWordComplexScript.test(character)) return "cs";
  const codePoint = character.codePointAt(0);
  if (codePoint < 128) return "ascii";
  if (chapterWordWesternScript.test(character)) return "hAnsi";
  return null;
}

export function chapterWordCreateScriptFontFragment(text, fontSlots, eastAsiaLanguage, scriptFormatting = {}) {
  const characters = Array.from(text);
  const slots = characters.map(character =>
    chapterWordFontSlotForCharacter(character, scriptFormatting.fontHint, scriptFormatting.complexScriptFontHint)
  );
  const scripts = characters.map(character =>
    chapterWordThemeFontScriptForCharacter(
      character,
      eastAsiaLanguage,
      scriptFormatting.complexScriptLanguage,
      scriptFormatting.fontHint,
      scriptFormatting.complexScriptFontHint
    )
  );
  for (let index = 0; index < slots.length; index++) {
    if (!slots[index] || (slots[index] === "eastAsia" && !scripts[index])) {
      let neighboringSlot = null;
      let neighboringScript = null;
      for (let distance = 1; distance < slots.length && !neighboringSlot; distance++) {
        const previous = index - distance;
        const next = index + distance;
        neighboringSlot = slots[previous] || slots[next] || null;
        neighboringScript = scripts[previous] || scripts[next] || null;
      }
      if (!slots[index]) slots[index] = neighboringSlot || "ascii";
      if (!scripts[index] && (slots[index] === "eastAsia" || slots[index] === "cs"))
        scripts[index] = neighboringScript;
    }
  }
  const fragment = document.createDocumentFragment();
  let start = 0;
  while (start < characters.length) {
    let end = start + 1;
    while (end < characters.length && slots[end] === slots[start] && scripts[end] === scripts[start]) end++;
    const segment = characters.slice(start, end).join("");
    const fontFamily = chapterWordCssFontFamily(fontSlots, slots[start], scripts[start]);
    if (fontFamily) {
      const fontSpan = document.createElement("span");
      fontSpan.className = "chapter-word-script-font";
      fontSpan.dataset.wordFontSlot = slots[start];
      fontSpan.style.fontFamily = fontFamily;
      if (slots[start] === "cs") {
        if (scriptFormatting.fontSizeCs) fontSpan.style.fontSize = scriptFormatting.fontSizeCs;
        if (scriptFormatting.fontWeightCs) fontSpan.style.fontWeight = scriptFormatting.fontWeightCs;
        if (scriptFormatting.fontStyleCs) fontSpan.style.fontStyle = scriptFormatting.fontStyleCs;
      }
      fontSpan.textContent = segment;
      fragment.append(fontSpan);
    } else fragment.append(document.createTextNode(segment));
    start = end;
  }
  return fragment;
}

export function chapterWordCreateEditableRunContents(
  text,
  fontSlots,
  eastAsiaLanguage,
  scriptFormatting = {},
  trailingCaretPlaceholder = false
) {
  const fragment = document.createDocumentFragment();
  const normalizedText = String(text || "").replace(/\r\n?/g, "\n");
  const lines = normalizedText.split("\n");
  lines.forEach((line, index) => {
    if (line)
      fragment.append(chapterWordCreateScriptFontFragment(line, fontSlots, eastAsiaLanguage, scriptFormatting));
    if (index < lines.length - 1) {
      const lineBreak = document.createElement("br");
      lineBreak.dataset.docxLineBreak = "";
      fragment.append(lineBreak);
    }
  });
  if (normalizedText.endsWith("\n")) {
    if (trailingCaretPlaceholder) fragment.append(chapterWordCreateCaretPlaceholder());
    else fragment.append(document.createTextNode(""));
  }
  return fragment;
}

export function chapterWordComplexScriptFormatting(formatting = {}) {
  return {
    fontSizeCs: formatting.fontSizeCs || "",
    fontWeightCs: formatting.fontWeightCs || "",
    fontStyleCs: formatting.fontStyleCs || "",
    fontHint: formatting.fontHint || "",
    complexScriptLanguage: formatting.complexScriptLanguage || "",
    complexScriptFontHint: formatting.complexScriptFontHint === true,
  };
}

export function chapterWordMergeRunFormatting(...parts) {
  const result = {};
  const fontSlots = {};
  parts.forEach(part => {
    if (!part) return;
    Object.entries(part).forEach(([name, value]) => {
      if (name !== "fontSlots") result[name] = value;
    });
    Object.assign(fontSlots, part.fontSlots || {});
  });
  if (Object.keys(fontSlots).length) {
    result.fontSlots = fontSlots;
    result.fontFamily = chapterWordFirstFont(fontSlots) || result.fontFamily;
  }
  return result;
}

export function chapterWordRunFormatting(runProperties, themeFonts) {
  const style = {};
  const fontSlots = chapterWordRunFontSlots(runProperties, themeFonts);
  if (Object.keys(fontSlots).length) {
    style.fontSlots = fontSlots;
    style.fontFamily = chapterWordFirstFont(fontSlots);
  }
  const language = chapterWordXmlChild(runProperties, "lang");
  const eastAsiaLanguage = chapterWordXmlAttr(language, "eastAsia") || chapterWordXmlAttr(language, "val");
  const complexScriptLanguage = chapterWordXmlAttr(language, "bidi");
  if (eastAsiaLanguage) style.eastAsiaLanguage = eastAsiaLanguage;
  if (complexScriptLanguage) style.complexScriptLanguage = complexScriptLanguage;
  const fonts = chapterWordXmlChild(runProperties, "rFonts");
  const fontHint = chapterWordXmlAttr(fonts, "hint").toLowerCase();
  const asciiFont = chapterWordXmlAttr(fonts, "ascii");
  const hAnsiFont = chapterWordXmlAttr(fonts, "hAnsi");
  const usesComplexTheme = token => {
    const themeToken = String(token || "")
      .trim()
      .toLowerCase();
    return /^(major|minor)bidi$/.test(themeToken) || /^\+(mn|mj)-cs$/.test(themeToken);
  };
  const asciiTheme = chapterWordXmlAttr(fonts, "asciiTheme");
  const hAnsiTheme = chapterWordXmlAttr(fonts, "hAnsiTheme");
  const asciiUsesComplexTheme = asciiFont
    ? asciiFont.startsWith("+") && usesComplexTheme(asciiFont)
    : usesComplexTheme(asciiTheme);
  const hAnsiUsesComplexTheme = hAnsiFont
    ? hAnsiFont.startsWith("+") && usesComplexTheme(hAnsiFont)
    : usesComplexTheme(hAnsiTheme);
  const complexScriptFontHint = fontHint === "cs" || asciiUsesComplexTheme || hAnsiUsesComplexTheme;
  if (fontHint) style.fontHint = fontHint;
  if (complexScriptFontHint) style.complexScriptFontHint = true;
  const size = Number(chapterWordXmlAttr(chapterWordXmlChild(runProperties, "sz"), "val"));
  if (Number.isFinite(size) && size >= 8 && size <= 400) style.fontSize = `${size / 2}pt`;
  const complexSize = Number(chapterWordXmlAttr(chapterWordXmlChild(runProperties, "szCs"), "val"));
  if (Number.isFinite(complexSize) && complexSize >= 8 && complexSize <= 400)
    style.fontSizeCs = `${complexSize / 2}pt`;
  const color = chapterWordXmlAttr(chapterWordXmlChild(runProperties, "color"), "val");
  if (/^[0-9a-f]{6}$/i.test(color)) style.color = `#${color}`;
  const hasFlag = name => {
    const element = chapterWordXmlChild(runProperties, name);
    if (!element) return null;
    const value = chapterWordXmlAttr(element, "val").toLowerCase();
    return value === "0" || value === "false" || value === "off" ? "off" : "on";
  };
  const bold = hasFlag("b");
  const italic = hasFlag("i");
  const complexBold = hasFlag("bCs");
  const complexItalic = hasFlag("iCs");
  const underline = chapterWordXmlChild(runProperties, "u");
  const strike = hasFlag("strike");
  if (bold) style.fontWeight = bold === "on" ? "bold" : "normal";
  if (italic) style.fontStyle = italic === "on" ? "italic" : "normal";
  if (complexBold) style.fontWeightCs = complexBold === "on" ? "bold" : "normal";
  if (complexItalic) style.fontStyleCs = complexItalic === "on" ? "italic" : "normal";
  const decorations = [];
  if (underline && chapterWordXmlAttr(underline, "val").toLowerCase() !== "none") decorations.push("underline");
  if (strike === "on") decorations.push("line-through");
  if (underline || strike) style.textDecoration = decorations.join(" ") || "none";
  return style;
}

export function chapterWordParagraphFormatting(paragraphProperties) {
  const style = {};
  const alignment = chapterWordXmlAttr(chapterWordXmlChild(paragraphProperties, "jc"), "val");
  if (alignment === "center") style.textAlign = "center";
  else if (alignment === "right" || alignment === "end") style.textAlign = "right";
  else if (alignment === "both" || alignment === "distribute") style.textAlign = "justify";
  else if (alignment === "left" || alignment === "start") style.textAlign = "left";
  const indent = chapterWordXmlChild(paragraphProperties, "ind");
  const twipsToPx = value => `${(Number(value) * 96) / 1440}px`;
  const left = chapterWordXmlAttr(indent, "left") || chapterWordXmlAttr(indent, "start");
  const right = chapterWordXmlAttr(indent, "right") || chapterWordXmlAttr(indent, "end");
  const first = chapterWordXmlAttr(indent, "firstLine");
  const hanging = chapterWordXmlAttr(indent, "hanging");
  if (left && Number.isFinite(Number(left))) style.marginLeft = twipsToPx(left);
  if (right && Number.isFinite(Number(right))) style.marginRight = twipsToPx(right);
  if (first && Number.isFinite(Number(first))) style.textIndent = twipsToPx(first);
  else if (hanging && Number.isFinite(Number(hanging))) style.textIndent = twipsToPx(-Number(hanging));
  const spacing = chapterWordXmlChild(paragraphProperties, "spacing");
  const before = chapterWordXmlAttr(spacing, "before");
  const after = chapterWordXmlAttr(spacing, "after");
  const line = chapterWordXmlAttr(spacing, "line");
  if (before !== "" && Number.isFinite(Number(before))) style.marginTop = twipsToPx(before);
  if (after !== "" && Number.isFinite(Number(after))) style.marginBottom = twipsToPx(after);
  if (line && Number.isFinite(Number(line))) {
    const rule = chapterWordXmlAttr(spacing, "lineRule");
    style.lineHeight = !rule || rule === "auto" ? String(Number(line) / 240) : twipsToPx(line);
  }
  return style;
}

export function chapterWordReadStyles(stylesXml, themeFonts = { major: {}, minor: {} }) {
  const empty = { defaults: {}, records: new Map(), themeFonts };
  if (!stylesXml) return empty;
  const parser = new DOMParser();
  const xml = parser.parseFromString(stylesXml, "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("อ่านรูปแบบในเอกสาร Word ไม่สำเร็จ");
  const documentDefaults = chapterWordXmlChild(xml.documentElement, "docDefaults");
  const defaults = chapterWordXmlChild(documentDefaults, "rPrDefault");
  const paragraphDefaults = chapterWordXmlChild(documentDefaults, "pPrDefault");
  const records = new Map();
  chapterWordXmlChildren(xml.documentElement, "style").forEach(style => {
    const id = chapterWordXmlAttr(style, "styleId");
    if (!id) return;
    const name = chapterWordXmlAttr(chapterWordXmlChild(style, "name"), "val");
    const basedOn = chapterWordXmlAttr(chapterWordXmlChild(style, "basedOn"), "val");
    const paragraphRunProperties = chapterWordXmlChild(chapterWordXmlChild(style, "pPr"), "rPr");
    records.set(id, {
      name,
      basedOn,
      type: chapterWordXmlAttr(style, "type"),
      isDefault: /^(1|true|on)$/i.test(chapterWordXmlAttr(style, "default")),
      run: chapterWordMergeRunFormatting(
        chapterWordRunFormatting(paragraphRunProperties, themeFonts),
        chapterWordRunFormatting(chapterWordXmlChild(style, "rPr"), themeFonts)
      ),
      paragraph: chapterWordParagraphFormatting(chapterWordXmlChild(style, "pPr")),
    });
  });
  const defaultParagraphStyleId =
    [...records].find(([, record]) => record.type === "paragraph" && record.isDefault)?.[0] || "";
  return {
    defaults: chapterWordMergeRunFormatting(
      chapterWordRunFormatting(
        chapterWordXmlChild(chapterWordXmlChild(paragraphDefaults, "pPr"), "rPr"),
        themeFonts
      ),
      chapterWordRunFormatting(chapterWordXmlChild(defaults, "rPr"), themeFonts)
    ),
    paragraphDefaults: chapterWordParagraphFormatting(chapterWordXmlChild(paragraphDefaults, "pPr")),
    defaultParagraphStyleId,
    records,
    themeFonts,
  };
}

export function chapterWordResolveStyle(styles, id, property, seen = new Set()) {
  if (!id || seen.has(id)) return {};
  seen.add(id);
  const record = styles.records.get(id);
  if (!record) return {};
  const inherited = chapterWordResolveStyle(styles, record.basedOn, property, seen);
  return property === "run"
    ? chapterWordMergeRunFormatting(inherited, record.run)
    : { ...inherited, ...record[property] };
}

export function chapterWordApplyRunFormatting(element, formatting) {
  const fontFamily = chapterWordCssFontFamily(formatting.fontSlots || {});
  if (fontFamily) element.style.fontFamily = fontFamily;
  else if (formatting.fontFamily) element.style.fontFamily = formatting.fontFamily;
  if (formatting.fontSize) element.style.fontSize = formatting.fontSize;
  if (formatting.color) {
    const hex = formatting.color.slice(1);
    const channels = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16));
    const luminance = (channels[0] * 299 + channels[1] * 587 + channels[2] * 114) / 1000;
    element.style.color = luminance < 100 ? "var(--text)" : formatting.color;
  }
  if (formatting.fontWeight) element.style.fontWeight = formatting.fontWeight;
  if (formatting.fontStyle) element.style.fontStyle = formatting.fontStyle;
  if (formatting.textDecoration) element.style.textDecoration = formatting.textDecoration;
}

export function chapterWordReadEditableRunText(root) {
  let value = "";
  const append = (node, isRoot = false) => {
    if (node.nodeType === Node.TEXT_NODE) {
      value += node.nodeValue || "";
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (
      node.dataset?.wordNonText !== undefined ||
      node.dataset?.docxCaretPlaceholder !== undefined ||
      node.getAttribute("contenteditable") === "false"
    )
      return;
    if (node.tagName === "BR") {
      value += "\n";
      return;
    }
    const isBlock = !isRoot && ["DIV", "P"].includes(node.tagName);
    if (isBlock && value && !value.endsWith("\n")) value += "\n";
    Array.from(node.childNodes).forEach(child => append(child));
    if (isBlock && node.nextSibling && value && !value.endsWith("\n")) value += "\n";
  };
  append(root, true);
  return value.replace(/\r\n?/g, "\n");
}

export function chapterWordCreateCaretPlaceholder() {
  const placeholder = document.createElement("br");
  placeholder.dataset.docxCaretPlaceholder = "";
  return placeholder;
}

function chapterWordHasEditableTextAfter(root, node) {
  if (!root || !node || (root !== node && !root.contains(node))) return true;
  if (root === node) return false;
  const range = document.createRange();
  range.selectNodeContents(root);
  range.setStartAfter(node);
  const remainder = document.createElement("span");
  remainder.append(range.cloneContents());
  return chapterWordReadEditableRunText(remainder).length > 0;
}

export function chapterWordNeedsTrailingCaretPlaceholder(run, text, target = run) {
  if (!String(text || "").endsWith("\n")) return false;
  const paragraph = run?.closest("p,h1,h2,h3");
  return Boolean(
    paragraph && !chapterWordHasEditableTextAfter(run, target) && !chapterWordHasEditableTextAfter(paragraph, run)
  );
}

export function chapterWordReplaceRunText(run, text) {
  const properties = chapterWordXmlChild(run, "rPr");
  Array.from(run.children).forEach(child => {
    if (child !== properties) run.removeChild(child);
  });
  const pieces = text.replace(/\r\n?/g, "\n").split(/([\n\t])/);
  pieces.forEach(piece => {
    if (!piece) return;
    if (piece === "\n" || piece === "\t") {
      const breakElement = document.createElementNS(
        chapterWordXmlNamespace,
        "w:" + (piece === "\n" ? "br" : "tab")
      );
      run.append(breakElement);
      return;
    }
    const textElement = document.createElementNS(chapterWordXmlNamespace, "w:t");
    textElement.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
    textElement.textContent = piece;
    run.append(textElement);
  });
  if (!pieces.some(Boolean)) {
    const textElement = document.createElementNS(chapterWordXmlNamespace, "w:t");
    textElement.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
    textElement.textContent = "";
    run.append(textElement);
  }
}

export function chapterWordRunProperties(run) {
  return chapterWordXmlChild(run, "rPr");
}
