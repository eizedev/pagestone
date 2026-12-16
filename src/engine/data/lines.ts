// Counting lines, for the line numbers of errors. CRLF, LF and CR each end one line.

/** The number of line breaks from `from` up to `to` in text, counted without building a list. */
export function countLineBreaks(text: string, from = 0, to = text.length): number {
  let count = 0;
  for (let at = from; at < to; at += 1) {
    const code = text.charCodeAt(at);
    // a CR followed by an LF is one break, counted at the LF
    if (code === 10 || (code === 13 && text.charCodeAt(at + 1) !== 10)) count += 1;
  }
  return count;
}
