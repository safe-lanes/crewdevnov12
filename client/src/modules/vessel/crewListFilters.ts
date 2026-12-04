export interface CrewListColumn {
  id: string;
  label: string;
  type?: 'values' | 'date';
  width?: string;
}

export type CrewListFilter =
  | { type: 'values'; values: string[] }
  | { type: 'date'; operator: 'equals' | 'before' | 'after' | 'between' | 'blank'; from: string; to: string };
export type CrewListFilters = Record<string, CrewListFilter>;

export function crewListColumns(archived: boolean, appraisal: boolean, handover: boolean): CrewListColumn[] {
  return [
    { id: 'number', label: 'S. No.', width: 'w-16' },
    { id: 'rank', label: 'Rank', type: 'values', width: 'w-28' },
    { id: 'name', label: 'Surname, Given Name', type: 'values' },
    { id: 'nationality', label: 'Nationality', type: 'values', width: 'w-28' },
    { id: 'manningAgent', label: 'Manning Agent', type: 'values', width: 'w-40' },
    { id: 'signedOn', label: 'Signed On', type: 'date', width: 'w-36' },
    ...(archived ? [
      { id: 'signedOff', label: 'Actual Sign Off Date', type: 'date' as const, width: 'w-40' },
      { id: 'travelEnd', label: 'Travel End Date', type: 'date' as const, width: 'w-40' },
    ] : [
      { id: 'relief', label: 'Relief Date', type: 'date' as const, width: 'w-36' },
      { id: 'plannedOff', label: 'Planned S/Off', type: 'date' as const, width: 'w-36' },
      { id: 'documents', label: 'Doc. Expiring (2m)/Expired', type: 'values' as const, width: 'w-48' },
      { id: 'medical', label: 'Medical Expiring', type: 'date' as const, width: 'w-40' },
    ]),
    ...(appraisal ? [{ id: 'appraisal', label: 'Appraisal', width: 'w-24' }] : []),
    ...(handover ? [{ id: 'handover', label: 'Handover', width: 'w-24' }] : []),
    { id: 'forms', label: 'Forms', width: 'w-24' },
    ...(!archived ? [{ id: 'view', label: 'View crew', width: 'w-16' }] : []),
  ];
}

/** Compare calendar dates rather than lexicographically sorting DD-MMM-YYYY labels. */
export function crewListDate(value: string): string {
  if (!value || value === '-') return '';
  const iso = /^(\d{4}-\d{2}-\d{2})(?:T.*)?$/.exec(value);
  if (iso) return iso[1];
  const formatted = /^(\d{2})-([A-Za-z]{3})-(\d{4})$/.exec(value);
  if (!formatted) return '';
  const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    .indexOf(formatted[2].toLowerCase()) + 1;
  return month ? `${formatted[3]}-${String(month).padStart(2, '0')}-${formatted[1]}` : '';
}

export function matchesCrewListFilters(
  filters: CrewListFilters,
  getValue: (column: string) => string,
): boolean {
  return Object.entries(filters).every(([column, filter]) => {
    const value = getValue(column).trim();
    if (filter.type === 'values') return filter.values.includes(value);
    const date = crewListDate(value);
    if (filter.operator === 'blank') return !date;
    if (!date || !filter.from) return false;
    switch (filter.operator) {
      case 'equals': return date === filter.from;
      case 'before': return date < filter.from;
      case 'after': return date > filter.from;
      case 'between': return !!filter.to && date >= filter.from && date <= filter.to;
    }
  });
}
