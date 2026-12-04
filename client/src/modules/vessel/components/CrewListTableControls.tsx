import { useState } from 'react';
import { Columns3, Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TableHead } from '@/components/ui/table';
import type { CrewListColumn, CrewListFilter } from '../crewListFilters';

export function CrewListColumnsMenu({ columns, hidden, onToggle }: {
  columns: CrewListColumn[];
  hidden: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 gap-2" data-testid="crew-list-columns">
          <Columns3 className="h-4 w-4" />Columns
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <p className="mb-3 text-sm font-semibold">Columns</p>
        <div className="max-h-80 space-y-3 overflow-auto">
          {columns.map(column => (
            <label key={column.id} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={!hidden.includes(column.id)}
                disabled={!hidden.includes(column.id) && columns.filter(c => !hidden.includes(c.id)).length === 1}
                onCheckedChange={() => onToggle(column.id)}
                data-testid={`crew-column-${column.id}`}
              />
              {column.label}
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function CrewListFilterHeader({ column, values, filter, onChange }: {
  column: CrewListColumn;
  values: string[];
  filter?: CrewListFilter;
  onChange: (value?: CrewListFilter) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [date, setDate] = useState<Extract<CrewListFilter, { type: 'date' }>>({
    type: 'date', operator: 'equals', from: '', to: '',
  });
  const options = Array.from(new Set(values.map(value => value.trim())))
    .sort((a, b) => a.localeCompare(b));
  const matchingOptions = options.filter(value => (value || '(Blanks)').toLowerCase().includes(search.toLowerCase()));
  const dateValid = date.operator === 'blank' || (!!date.from
    && (date.operator !== 'between' || (!!date.to && date.to >= date.from)));

  return (
    <TableHead
      className={`text-white text-xs font-normal sticky top-0 z-30 bg-[#52baf3] ${column.width || 'min-w-44'}`}
      data-testid={column.id === 'forms' ? 'crew-list-forms-header' : `crew-header-${column.id}`}
    >
      <div className="flex items-center justify-between gap-1">
        <span>{column.id === 'view' ? <span className="sr-only">{column.label}</span> : column.label}</span>
        {column.type && (
          <Popover open={open} onOpenChange={next => {
            if (next) {
              setSearch('');
              setSelected(filter?.type === 'values' ? [...filter.values] : options);
              setDate(filter?.type === 'date' ? { ...filter } : {
                type: 'date', operator: 'equals', from: '', to: '',
              });
            }
            setOpen(next);
          }}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost" size="icon"
                className={`h-7 w-7 shrink-0 hover:bg-white/20 hover:text-white ${filter ? 'bg-[#16569e] text-white' : 'text-white'}`}
                aria-label={`Filter ${column.label}`}
                aria-pressed={!!filter}
                data-testid={`crew-filter-${column.id}`}
              >
                <Filter className="h-3.5 w-3.5" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 space-y-3">
              <p className="text-sm font-semibold">{column.label} filter</p>
              {column.type === 'date' ? (
                <>
                  <select
                    className="h-9 w-full rounded border px-2 text-sm"
                    aria-label={`${column.label} date condition`}
                    value={date.operator}
                    onChange={event => setDate({ ...date, operator: event.target.value as typeof date.operator })}
                  >
                    <option value="equals">Equals</option>
                    <option value="before">Before</option>
                    <option value="after">After</option>
                    <option value="between">Between (inclusive)</option>
                    <option value="blank">Blank</option>
                  </select>
                  {date.operator !== 'blank' && (
                    <Input type="date" aria-label={`${column.label} from date`} value={date.from}
                      onChange={event => setDate({ ...date, from: event.target.value })} />
                  )}
                  {date.operator === 'between' && (
                    <Input type="date" aria-label={`${column.label} to date`} value={date.to}
                      min={date.from} onChange={event => setDate({ ...date, to: event.target.value })} />
                  )}
                </>
              ) : (
                <>
                  <Input placeholder="Search values..." aria-label={`Search ${column.label} values`}
                    value={search} onChange={event => setSearch(event.target.value)} />
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={matchingOptions.length > 0 && matchingOptions.every(value => selected.includes(value))}
                      onCheckedChange={checked => setSelected(checked
                        ? Array.from(new Set([...selected, ...matchingOptions]))
                        : selected.filter(value => !matchingOptions.includes(value)))}
                    />
                    {search ? 'Select all search results' : 'Select all'}
                  </label>
                  <div className="max-h-56 space-y-2 overflow-auto border-y py-2">
                    {matchingOptions.length === 0 && <p className="text-xs text-muted-foreground">No matching values</p>}
                    {matchingOptions.map(value => (
                      <label key={value} className="flex items-center gap-2 text-sm">
                        <Checkbox checked={selected.includes(value)}
                          onCheckedChange={checked => setSelected(checked
                            ? [...selected, value] : selected.filter(item => item !== value))} />
                        <span className="break-words">{value || '(Blanks)'}</span>
                      </label>
                    ))}
                  </div>
                </>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => { onChange(); setOpen(false); }}>Clear</Button>
                <Button size="sm" disabled={column.type === 'date' && !dateValid} onClick={() => {
                  onChange(column.type === 'date' ? date : (
                    options.every(value => selected.includes(value)) ? undefined : { type: 'values', values: selected }
                  ));
                  setOpen(false);
                }}>Apply</Button>
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>
    </TableHead>
  );
}
