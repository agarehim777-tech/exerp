import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { columnEmphasis } from '../shared/ui/columnEmphasis.ts';
import { DataTable, SimpleTable } from '../shared/ui/primitives.tsx';
import { DataTable as ProcurementTable } from '../modules/procurement/procurementShared.jsx';

const of = (...labels: string[]) => columnEmphasis(labels.map(label => ({ label })));

describe('table hierarchy', () => {
  it('leads with one name and one amount; dates and codes step back', () => {
    expect(of('№', 'Növ', 'Tarix', 'Müştəri', 'Məhsul', 'Məbləğ', 'Status')).toEqual(['quiet', 'quiet', 'quiet', 'key', undefined, 'key', undefined]);
    expect(of('Kod', 'Ad', 'Tip')).toEqual(['quiet', 'key', 'quiet']);
  });

  it('keeps only one bold amount among several', () => {
    const columns = [{ label: '№' }, { label: 'Müştəri' }, ...['Ümumi məbləğ', 'Ödənilib', 'Qalıq borc'].map(label => ({ label, align: 'right' }))];
    expect(columnEmphasis(columns)).toEqual(['quiet', 'key', 'key', 'plain', 'plain']);
  });

  it('lets a page choose the amount that matters there', () => {
    const columns = [{ label: 'Müştəri' }, { label: 'Məbləğ', align: 'right' }, { label: 'Qalıq', align: 'right', emphasis: 'key' as const }];
    expect(columnEmphasis(columns)).toEqual(['key', 'plain', 'key']);
  });

  it('leaves tables without a name column as they were', () => {
    expect(of('Tarix', 'Məzənnə', 'Mənbə')).toEqual([undefined, undefined, undefined]);
    expect(columnEmphasis([{ label: <b>Müştəri</b> }])).toEqual([undefined]);
  });

  it('marks cells in the shared and procurement tables, not the headers', () => {
    render(<>
      <DataTable columns={[{ key: 'date', label: 'Tarix' }, { key: 'name', label: 'Müştəri' }]} rows={[{ id: 1, date: '01.12', name: 'A' }]} />
      <SimpleTable columns={['Məhsul', 'Məbləğ']} rows={[['Ayran', '12,00']]} />
      <ProcurementTable columns={['PO', 'Təchizatçı', 'Dəyər', 'Ödənilib']} rows={[['PO-1', 'B', '50,00', '20,00']]} empty="" />
    </>);
    const cell = (text: string) => screen.getByText(text).className;
    expect(cell('01.12')).toBe('is-quiet');
    expect(cell('A')).toBe('is-key');
    expect(cell('12,00')).toBe('is-numeric is-key');
    expect(cell('PO-1')).toContain('is-plain');
    expect(cell('50,00')).toContain('is-numeric is-key');
    expect(cell('20,00')).toContain('is-numeric is-plain');
    expect(cell('Müştəri')).toBe('');
  });
});
