/**
 * Reads CSV text (RFC 4180): fields split by commas, a quoted field may hold commas, line breaks and
 * doubled quotes, lines end in LF or CRLF, and a leading byte order mark is dropped. Stops after
 * `maxRows` rows and says so, so a huge file is never read whole. A quote left open to the end of
 * the text is reported, since every row after it would otherwise be lost in one field.
 */
export function parseCsv(
  text: string,
  maxRows: number,
): { rows: string[][]; truncated: boolean; unclosedQuote: boolean } {
  const source = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const endRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = '';
  };
  while (i < source.length) {
    const ch = source.charAt(i);
    if (quoted) {
      if (ch === '"') {
        if (source.charAt(i + 1) === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else field += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      endRow();
      if (ch === '\r' && source.charAt(i + 1) === '\n') i += 1;
      if (rows.length > maxRows)
        return { rows: rows.slice(0, maxRows), truncated: true, unclosedQuote: false };
    } else field += ch;
    i += 1;
  }
  if (field !== '' || row.length > 0) endRow();
  return rows.length > maxRows
    ? { rows: rows.slice(0, maxRows), truncated: true, unclosedQuote: quoted }
    : { rows, truncated: false, unclosedQuote: quoted };
}
