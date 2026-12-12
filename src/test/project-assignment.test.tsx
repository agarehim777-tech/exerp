import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ProjectAssignment } from '../modules/projects/ProjectAssignment';

const save = vi.hoisted(() => vi.fn());
vi.mock('../modules/projects/projectRepository', () => ({ saveProjectAssignment: save }));
vi.mock('../modules/projects/useProjectCatalog', () => ({ useProjectCatalog: () => ({
  projects: [{ id: 'P1', name: 'Sərgi' }, { id: 'P2', name: 'Ofis' }],
  loading: false, error: false, refresh: vi.fn(),
}) }));

it('saves the selected project and passes the previous assignment for conflict protection', async () => {
  save.mockResolvedValueOnce('P2');
  const onSaved = vi.fn();
  render(<ProjectAssignment tenantId="T" kind="sale" recordId="S" projectId="P1" onSaved={onSaved} />);
  expect(screen.getByRole('button', { name: 'Saxla' })).toBeDisabled();
  fireEvent.change(screen.getByRole('combobox', { name: 'Layihə' }), { target: { value: 'P2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Saxla' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith('P2'));
  expect(save).toHaveBeenCalledWith('T', 'sale', 'S', 'P2', 'P1');
});
