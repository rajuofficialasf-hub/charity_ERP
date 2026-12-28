import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv.js';

describe('CSV reading', () => {
  it('reads quoted fields with commas, quotes and line breaks inside', () => {
    const text = '\uFEFFName,Comment\r\n"Rahim, Abdur","said ""yes""\nthen left"\nKarim,\n';
    expect(parseCsv(text, 10)).toEqual({
      rows: [
        ['Name', 'Comment'],
        ['Rahim, Abdur', 'said "yes"\nthen left'],
        ['Karim', ''],
      ],
      truncated: false,
      unclosedQuote: false,
    });
  });

  it('reports a quote left open to the end', () => {
    expect(parseCsv('a,"b\nc,d\n', 10).unclosedQuote).toBe(true);
  });

  it('reads a last line without a line break', () => {
    expect(parseCsv('a,b\nc,d', 10).rows).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('stops at the row limit and says so', () => {
    expect(parseCsv('1\n2\n3\n4\n', 2)).toEqual({
      rows: [['1'], ['2']],
      truncated: true,
      unclosedQuote: false,
    });
  });
});
