export const searchKey = text => text.trim().normalize("NFC").toLocaleLowerCase("th");

export function wordInitial(word) {
  // In Thai dictionaries a leading vowel belongs to the following consonant.
  const first = word.replace(/^[เแโใไ](?=[ก-ฮ])/, "")[0] || "";
  return /[ก-ฮa-z]/i.test(first) ? first.toUpperCase() : "#";
}

export function collectWords(text, entries) {
  const seen = new Set(entries.map(entry => searchKey(entry.correct)));
  const words = [];
  let repeated = 0, tooLong = 0;
  for (const line of text.split(/\r\n?|\n/)) {
    const separator = line.search(/[|\t]/);
    const word = (separator < 0 ? line : line.slice(0, separator)).trim().normalize("NFC");
    const meaning = separator < 0 ? "" : line.slice(separator + 1).trim();
    if (!word) continue;
    if (word.length > 80) {
      tooLong++;
      continue;
    }
    const key = searchKey(word);
    if (seen.has(key)) repeated++;
    else {
      seen.add(key);
      words.push({ correct: word, meaning });
    }
  }
  return { words, repeated, tooLong };
}

export function phraseMatches(category, entry, query) {
  if (!query) return true;
  const tags = entry.tags || [];
  if (query.startsWith("#") && query.length > 1)
    return tags.some(tag => searchKey(tag) === query.slice(1));
  return searchKey(`${category.name} ${entry.text} ${tags.join(" ")}`).includes(query);
}
