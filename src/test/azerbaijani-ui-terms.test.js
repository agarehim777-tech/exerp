import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { navItems } from '../data.js';
import { pageMeta } from '../config/page-meta.js';

// Screens speak Azerbaijani: no PO / GRN / SKU / P&L / ROI / export in menu names, page titles, subtitles or
// header buttons; each menu item is named like the page it opens; Mühasibat's main button creates a journal
// entry and exporting is a secondary button; page subtitles meet the 4.5:1 contrast minimum.
const ABBREVIATIONS = /(?<![A-Za-z])(PO|GRN|SKU|P&L|ROI|[Ee]xport|cash flow)(?![A-Za-z])/;

it('uses Azerbaijani terms in menu names and page headers', () => {
  for (const item of navItems) expect(item.label, item.id).not.toMatch(ABBREVIATIONS);
  for (const [id, meta] of Object.entries(pageMeta)) {
    for (const text of [meta.title, meta.subtitle, meta.action].filter(Boolean)) expect(text, id).not.toMatch(ABBREVIATIONS);
  }
});

it('names every menu item like the page it opens', () => {
  for (const item of navItems) expect(pageMeta[item.id]?.title, item.id).toBe(item.label);
});

it('makes a new journal entry the main action of Mühasibat and keeps the export secondary', () => {
  expect(pageMeta.accounting.action).toBeUndefined();
  const page = readFileSync('src/modules/accounting/AccountingPage.jsx', 'utf8');
  expect(page).toContain('<PageAction><Button onClick={() => setShowForm(!showForm)}>{showForm ? "Bağla" : "+ Yeni yazılış"}</Button></PageAction>');
  expect(page).toContain('<Button variant="secondary" onClick={onExportJournal}>Jurnalı ixrac et</Button>');
});

it('keeps page subtitles readable', () => {
  const hex = readFileSync('src/styles/components.css', 'utf8').match(/\.main \.page-header p \{[^}]*color: (#[0-9a-f]{6})/)[1];
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  expect(ratio(hex, '#eef3f1')).toBeGreaterThanOrEqual(4.5);
});
