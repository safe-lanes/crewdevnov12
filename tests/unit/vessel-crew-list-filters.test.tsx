import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { crewListColumns, crewListDate, matchesCrewListFilters } from '../../client/src/modules/vessel/crewListFilters';
import { CrewListColumnsMenu, CrewListFilterHeader } from '../../client/src/modules/vessel/components/CrewListTableControls';

afterEach(cleanup);

describe('crew-list filter matching', () => {
  const rows = [
    { name: 'Alpha', nationality: 'Indian', manningAgent: 'Agent A', signedOn: '01-Dec-2026' },
    { name: 'Beta', nationality: 'Indian', manningAgent: 'Agent B', signedOn: '15-Nov-2026' },
    { name: 'Gamma', nationality: 'British', manningAgent: '', signedOn: '' },
  ];
  const filtered = (filters: Parameters<typeof matchesCrewListFilters>[0]) =>
    rows.filter(row => matchesCrewListFilters(filters, id => row[id as keyof typeof row] || ''));

  it('preserves original row order and data with no filters', () => {
    expect(filtered({})).toEqual(rows);
    expect(rows[0].name).toBe('Alpha');
  });

  it('combines independent column filters with AND and selected values with OR', () => {
    expect(filtered({
      nationality: { type: 'values', values: ['Indian', 'British'] },
      manningAgent: { type: 'values', values: ['Agent B'] },
    }).map(row => row.name)).toEqual(['Beta']);
  });

  it('supports blanks, deselect-all, and filters with no matches', () => {
    expect(filtered({ manningAgent: { type: 'values', values: [''] } })[0].name).toBe('Gamma');
    expect(filtered({ nationality: { type: 'values', values: [] } })).toEqual([]);
    expect(filtered({ nationality: { type: 'values', values: ['missing'] } })).toEqual([]);
  });

  it('normalizes both API dates and displayed dates without UTC conversion', () => {
    expect(crewListDate('01-Dec-2026')).toBe('2026-12-01');
    expect(crewListDate('2026-12-01T00:00:00Z')).toBe('2026-12-01');
    expect(crewListDate('-')).toBe('');
    expect(crewListDate('')).toBe('');
  });

  it.each([
    ['equals', '2026-12-01', '', ['Alpha']],
    ['before', '2026-12-01', '', ['Beta']],
    ['after', '2026-11-15', '', ['Alpha']],
    ['between', '2026-11-15', '2026-12-01', ['Alpha', 'Beta']],
    ['blank', '', '', ['Gamma']],
  ] as const)('supports the %s date condition', (operator, from, to, expected) => {
    expect(filtered({ signedOn: { type: 'date', operator, from, to } }).map(row => row.name)).toEqual(expected);
  });

  it('defines aligned current and archived column sets without unauthorized action columns', () => {
    expect(crewListColumns(false, false, false).find(column => column.id === 'documents')?.type).toBeUndefined();
    const current = crewListColumns(false, false, false).map(column => column.id);
    const archived = crewListColumns(true, true, true).map(column => column.id);
    expect(current).toContain('manningAgent');
    expect(current).toContain('relief');
    expect(current).not.toContain('appraisal');
    expect(archived).toContain('manningAgent');
    expect(archived).toContain('signedOff');
    expect(archived).not.toContain('relief');
    expect(archived).not.toContain('view');
  });
});

function openPopover(label: string) {
  fireEvent.click(screen.getByRole('button', { name: label }));
}

describe('crew-list table controls', () => {
  it('shows Manning Agent unchecked by default and allows revealing it', () => {
    const toggle = vi.fn();
    render(<CrewListColumnsMenu columns={crewListColumns(false, false, false)}
      hidden={['manningAgent']} onToggle={toggle} />);
    openPopover('Columns');
    const agent = screen.getByRole('checkbox', { name: 'Manning Agent' });
    expect(agent.getAttribute('aria-checked')).toBe('false');
    expect(agent.className).toContain('data-[state=checked]:bg-[#2196f3]');
    fireEvent.click(agent);
    expect(toggle).toHaveBeenCalledWith('manningAgent');
  });

  it('prevents hiding the last visible column', () => {
    render(<CrewListColumnsMenu columns={[{ id: 'name', label: 'Name' }]}
      hidden={[]} onToggle={vi.fn()} />);
    openPopover('Columns');
    expect(screen.getByRole('checkbox', { name: 'Name' }).hasAttribute('disabled')).toBe(true);
  });

  it('searches values, applies a checkbox selection, and marks active filters', () => {
    const onChange = vi.fn();
    render(<table><thead><tr><CrewListFilterHeader
      column={{ id: 'nationality', label: 'Nationality', type: 'values' }}
      values={['Indian', 'British', 'Indian', '']}
      filter={{ type: 'values', values: ['Indian', 'British'] }}
      onChange={onChange} /></tr></thead></table>);
    expect(screen.getByRole('button', { name: 'Filter Nationality' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Filter Nationality' }).className).toContain('[&_svg]:size-3');
    openPopover('Filter Nationality');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ind' } });
    expect(screen.queryByRole('checkbox', { name: 'British' })).toBeNull();
    expect(screen.getAllByRole('checkbox', { name: 'Indian' })).toHaveLength(1);
    expect(screen.getByRole('checkbox', { name: 'Indian' }).className).toContain('data-[state=checked]:bg-[#2196f3]');
    expect(screen.getByRole('button', { name: 'Apply' }).className).toContain('bg-[#2196f3]');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'British' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onChange).toHaveBeenCalledWith({ type: 'values', values: ['Indian'] });
  });

  it('can clear an individual filter without applying a draft', () => {
    const onChange = vi.fn();
    render(<table><thead><tr><CrewListFilterHeader column={{ id: 'rank', label: 'Rank', type: 'values' }}
      values={['Master']} onChange={onChange} /></tr></thead></table>);
    openPopover('Filter Rank');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenCalledWith();
  });

  it('requires valid dates and rejects reversed date ranges', () => {
    const onChange = vi.fn();
    render(<table><thead><tr><CrewListFilterHeader
      column={{ id: 'signedOn', label: 'Signed On', type: 'date' }}
      values={[]} onChange={onChange} /></tr></thead></table>);
    openPopover('Filter Signed On');
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Apply' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'between' } });
    fireEvent.change(screen.getByLabelText('Signed On from date'), { target: { value: '2026-12-03' } });
    fireEvent.change(screen.getByLabelText('Signed On to date'), { target: { value: '2026-12-01' } });
    expect(within(dialog).getByRole('button', { name: 'Apply' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('Signed On to date'), { target: { value: '2026-12-04' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    expect(onChange).toHaveBeenCalledWith({
      type: 'date', operator: 'between', from: '2026-12-03', to: '2026-12-04',
    });
  });
});
