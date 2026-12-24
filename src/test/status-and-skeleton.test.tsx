import { render, screen } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Badge, DataTable, Skeleton } from '../shared/ui/primitives.tsx';
import SalesStatusBadge from '../modules/sales/StatusBadge.jsx';
import { StatusPill } from '../modules/procurement/procurementShared.jsx';

const columns = [{ key: 'name', label: 'Ad' }, { key: 'total', label: 'Məbləğ' }];

describe('first-load placeholders', () => {
  it('shows placeholder rows under the real header while loading, not the empty text', () => {
    const { container } = render(<DataTable columns={columns} rows={[]} loading emptyText="Sifariş yoxdur" />);
    expect(screen.getByText('Məbləğ')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Yüklənir…');
    expect(container.querySelectorAll('.ui-skeleton-row')).toHaveLength(5);
    expect(screen.queryByText('Sifariş yoxdur')).toBeNull();
  });

  it('keeps rows on screen during a refresh and shows the empty text once loaded', () => {
    const { container, rerender } = render(<DataTable columns={columns} rows={[{ id: 1, name: 'A', total: 5 }]} loading />);
    expect(container.querySelector('.ui-skeleton-row')).toBeNull();
    rerender(<DataTable columns={columns} rows={[]} emptyText="Sifariş yoxdur" />);
    expect(screen.getByText('Sifariş yoxdur')).toBeTruthy();
  });

  it('announces what is loading', () => {
    render(<Skeleton page label="Hesabat yüklənir…" />);
    expect(screen.getByRole('status').textContent).toBe('Hesabat yüklənir…');
  });
});

describe('one status mark', () => {
  it('uses the shared badge in sales and procurement', () => {
    const { container } = render(<><SalesStatusBadge status="delivered" /><StatusPill status="cancelled" /><Badge tone="info">Yoldadır</Badge></>);
    expect([...container.children].map(node => node.className)).toEqual(['ui-badge ui-badge-success', 'ui-badge ui-badge-danger', 'ui-badge ui-badge-info']);
    expect(container.querySelector('[style]')).toBeNull();
  });

  it('keeps module copies of the status badge from coming back', () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? (name === 'test' ? [] : files(path)) : [path];
    });
    const copies = files('src').filter(path => /\.(css|jsx|tsx)$/.test(path)
      && /procurement-page-styles-badge|insights-page--s-badge|landed-status-badge/.test(readFileSync(path, 'utf8')));
    expect(copies).toEqual([]);
  });
});
