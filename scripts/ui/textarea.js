document.addEventListener("keydown", event => {
  const textarea = event.target;
  if (
    !(textarea instanceof HTMLTextAreaElement) ||
    textarea.closest(".lexicon,#spelling-batch-dialog,#phrase-entry-dialog") ||
    textarea.dataset.characterField ||
    textarea.dataset.treatmentEpisodeKey === "title" ||
    textarea.dataset.eventKey === "title" ||
    event.key !== "Tab" ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey
  )
    return;
  event.preventDefault();
  const value = textarea.value;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  if (start === end) {
    if (!event.shiftKey) {
      textarea.setRangeText("\t", start, end, "end");
    } else {
      const lineStart = value.lastIndexOf("\n", start - 1) + 1;
      const beforeCaret = value.slice(lineStart, start);
      const indentation = beforeCaret.match(/(\t| {1,4})$/)?.[0];
      if (!indentation) return;
      textarea.setRangeText("", start - indentation.length, start, "end");
    }
  } else {
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const selectionEndsAtLineStart = value[end - 1] === "\n";
    const selectedEnd = selectionEndsAtLineStart ? end - 1 : end;
    const nextNewline = value.indexOf("\n", selectedEnd);
    const lineEnd = nextNewline < 0 ? value.length : nextNewline;
    const lines = value.slice(lineStart, lineEnd).split("\n");
    const replacement = lines
      .map(line => {
        if (!event.shiftKey) return `\t${line}`;
        return line.replace(/^(?:\t| {1,4})/, "");
      })
      .join("\n");
    textarea.setRangeText(replacement, lineStart, lineEnd, "select");
  }
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
});
