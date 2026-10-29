import { describe, it, expect } from 'vitest';
import {
  BOM,
  CRLF,
  csvFileName,
  csvHeaders,
  paiseToRupeesText,
  quoteField,
  textCell,
  toCsv,
  type CsvColumn,
} from '../lib/reports/csv';

/**
 * M6.1 B1 — CSV export (plan §5.1 R1, §6, Q6a): RFC 4180 quoting, a UTF-8
 * BOM, CRLF records, the formula-injection guard, and money as rupee text
 * built from integer paise plus the raw paise column.
 */

describe('paiseToRupeesText (integer arithmetic, exactly two decimals)', () => {
  it.each([
    [1010, '10.10'],
    [5, '0.05'],
    [0, '0.00'],
    [99, '0.99'],
    [100, '1.00'],
    [1999, '19.99'],
    [300000, '3000.00'],
    [123456789, '1234567.89'],
    [-250, '-2.50'],
    [-5, '-0.05'],
  ])('%i → %s', (paise, text) => {
    expect(paiseToRupeesText(paise)).toBe(text);
  });

  it('refuses anything that is not a whole number of paise', () => {
    expect(() => paiseToRupeesText(10.5)).toThrow();
    expect(() => paiseToRupeesText(NaN)).toThrow();
    expect(() => paiseToRupeesText(Number.MAX_SAFE_INTEGER + 2)).toThrow();
  });
});

describe('RFC 4180 quoting', () => {
  it('leaves a plain field alone', () => {
    expect(quoteField('Neem oil')).toBe('Neem oil');
  });

  it('quotes a comma, a quote, CR or LF, and doubles quotes', () => {
    expect(quoteField('Pune, MH')).toBe('"Pune, MH"');
    expect(quoteField('5" pot')).toBe('"5"" pot"');
    expect(quoteField('line1\nline2')).toBe('"line1\nline2"');
    expect(quoteField('a\r\nb')).toBe('"a\r\nb"');
  });

  it('keeps non-ASCII text as it is', () => {
    expect(textCell('कीटकनाशक')).toBe('कीटकनाशक');
  });

  it('null and undefined are empty cells', () => {
    expect(textCell(null)).toBe('');
    expect(textCell(undefined)).toBe('');
  });
});

describe('formula-injection guard (text cells)', () => {
  it.each([
    ['=SUM(A1:A2)', "'=SUM(A1:A2)"],
    ['+91 98765 43210', "'+91 98765 43210"],
    ['-2+3', "'-2+3"],
    ['@cmd', "'@cmd"],
    ['\tTabbed', "'\tTabbed"],
  ])('%j → %j', (input, output) => {
    expect(textCell(input)).toBe(output);
  });

  it('a leading CR is guarded and then quoted', () => {
    expect(textCell('\r=1')).toBe('"\'\r=1"');
  });

  it('a guarded value that also needs quoting is guarded first, then quoted', () => {
    expect(textCell('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"');
  });

  it('an ordinary value is not touched, even with = later in it', () => {
    expect(textCell('a=b')).toBe('a=b');
    expect(textCell('Seed drill')).toBe('Seed drill');
  });
});

describe('toCsv', () => {
  type Row = { name: string; units: number; netPaise: number | null };
  const columns: CsvColumn<Row>[] = [
    { header: 'Product', value: (r) => r.name },
    { header: 'Units', kind: 'integer', value: (r) => r.units },
    { header: 'Net sales', kind: 'money', value: (r) => r.netPaise },
  ];

  it('starts with a UTF-8 BOM and ends every record with CRLF', () => {
    const csv = toCsv([{ name: 'Neem oil', units: 1, netPaise: 1010 }], columns);
    expect(csv.startsWith(BOM)).toBe(true);
    expect(BOM).toBe('﻿');
    expect(csv.endsWith(CRLF)).toBe(true);
    expect(csv.slice(1).split(CRLF)).toEqual([
      'Product,Units,Net sales (₹),Net sales (paise)',
      'Neem oil,1,10.10,1010',
      '',
    ]);
  });

  it('a money column appears twice: rupees and raw paise', () => {
    expect(csvHeaders(columns)).toEqual(['Product', 'Units', 'Net sales (₹)', 'Net sales (paise)']);
  });

  it('the whole file for a mixed table', () => {
    const csv = toCsv(
      [
        { name: 'Pune, MH', units: 2, netPaise: 5 },
        { name: '=cmd', units: 0, netPaise: 0 },
        { name: 'No sales', units: 0, netPaise: null },
      ],
      columns
    );
    expect(csv).toBe(
      BOM +
        'Product,Units,Net sales (₹),Net sales (paise)\r\n' +
        '"Pune, MH",2,0.05,5\r\n' +
        "'=cmd,0,0.00,0\r\n" +
        'No sales,0,,\r\n'
    );
  });

  it('numbers it produces are never formula-guarded, so a negative amount stays a number', () => {
    const csv = toCsv([{ name: 'Adjustment', units: -1, netPaise: -250 }], columns);
    expect(csv.slice(1).split(CRLF)[1]).toBe('Adjustment,-1,-2.50,-250');
  });

  it('an empty table is the header record only', () => {
    expect(toCsv([], columns)).toBe(BOM + 'Product,Units,Net sales (₹),Net sales (paise)\r\n');
  });

  it('refuses a fractional or textual value in an integer or money column', () => {
    expect(() => toCsv([{ name: 'x', units: 1.5, netPaise: 1 }], columns)).toThrow(/Units/);
    expect(() => toCsv([{ name: 'x', units: 1, netPaise: 10.5 }], columns)).toThrow(/Net sales/);
    const textMoney: CsvColumn<{ v: string }>[] = [{ header: 'Amount', kind: 'money', value: (r) => r.v }];
    expect(() => toCsv([{ v: '100' }], textMoney)).toThrow(/Amount/);
  });
});

describe('csvFileName', () => {
  const range = { from: '2026-09-01', to: '2026-09-30' };

  it('swaraj-<report>-<from>_<to>.csv', () => {
    expect(csvFileName('sales', range)).toBe('swaraj-sales-2026-09-01_2026-09-30.csv');
  });

  it('reduces the report name to a safe slug', () => {
    expect(csvFileName('Top Products / Units', range)).toBe('swaraj-top-products-units-2026-09-01_2026-09-30.csv');
    expect(csvFileName('***', range)).toBe('swaraj-report-2026-09-01_2026-09-30.csv');
  });
});

describe('the decimal kind (B5, D22 / B4 polish j)', () => {
  type Row = { metric: string; change: number | null };
  const columns: CsvColumn<Row>[] = [
    { header: 'Metric', value: (r) => r.metric },
    { header: 'Change (%)', kind: 'decimal', decimals: 1, value: (r) => r.change },
  ];

  it('writes fixed decimals and is never formula-guarded, so a negative stays a number', () => {
    const csv = toCsv(
      [
        { metric: 'Net sales', change: 12.345 },
        { metric: 'Orders', change: -12.5 },
        { metric: 'Units', change: 0 },
        { metric: 'AOV', change: null },
      ],
      columns
    );
    expect(csv.slice(1).split(CRLF)).toEqual(['Metric,Change (%)', 'Net sales,12.3', 'Orders,-12.5', 'Units,0.0', 'AOV,', '']);
  });

  it('a tiny negative that rounds to zero has no sign', () => {
    expect(toCsv([{ metric: 'x', change: -0.01 }], columns).slice(1).split(CRLF)[1]).toBe('x,0.0');
  });

  it('honours the places, default 1', () => {
    const two: CsvColumn<{ v: number }>[] = [{ header: 'V', kind: 'decimal', decimals: 2, value: (r) => r.v }];
    const one: CsvColumn<{ v: number }>[] = [{ header: 'V', kind: 'decimal', value: (r) => r.v }];
    expect(toCsv([{ v: 1.005 }], two).slice(1).split(CRLF)[1]).toMatch(/^1\.0[01]$/);
    expect(toCsv([{ v: 3 }], one).slice(1).split(CRLF)[1]).toBe('3.0');
  });

  it('refuses text, NaN and infinity', () => {
    const bad: CsvColumn<{ v: unknown }>[] = [{ header: 'Change (%)', kind: 'decimal', value: (r) => r.v as number }];
    expect(() => toCsv([{ v: '12' }], bad)).toThrow(/Change/);
    expect(() => toCsv([{ v: Number.NaN }], bad)).toThrow(/Change/);
    expect(() => toCsv([{ v: Number.POSITIVE_INFINITY }], bad)).toThrow(/Change/);
  });

  it('names and other text cells stay guarded', () => {
    expect(toCsv([{ metric: '-cmd', change: 1 }], columns).slice(1).split(CRLF)[1]).toBe("'-cmd,1.0");
  });
});
