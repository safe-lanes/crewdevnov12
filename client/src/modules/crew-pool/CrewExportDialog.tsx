import React, { useEffect, useMemo, useState } from 'react';
import { saveAs } from 'file-saver';
import { Loader2, Search as SearchIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useToast } from '@/hooks/use-toast';
import { crewPoolApiV2 } from './api/crewPoolApiV2';
import {
    EXPORT_FIELDS, BLANK_RANK, ExportFieldKey, ExportFormat,
    buildExportRecords, buildTextExport, buildExcelExport, exportFileName,
} from './utils/crewExport';

interface CrewExportDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    crewRows: any[];
    rankOrder: string[];
    getVesselName: (id: string) => string | undefined;
}

const rankOf = (row: any): string => (row.presentRank || '').trim() || BLANK_RANK;
const fullName = (row: any): string =>
    [row.firstName, row.middleName, row.familyName].map(p => (p ?? '').trim()).filter(Boolean).join(' ');

export function CrewExportDialog({ open, onOpenChange, crewRows, rankOrder, getVesselName }: CrewExportDialogProps) {
    const { toast } = useToast();
    const [selectedRanks, setSelectedRanks] = useState<Set<string>>(new Set());
    const [selectedCrew, setSelectedCrew] = useState<Set<string>>(new Set());
    const [selectedFields, setSelectedFields] = useState<Set<ExportFieldKey>>(new Set());
    const [exportFormat, setExportFormat] = useState<ExportFormat>('xlsx');
    const [search, setSearch] = useState('');
    const [isExporting, setIsExporting] = useState(false);

    const ranks = useMemo(() => {
        const counts = new Map<string, number>();
        crewRows.forEach(r => counts.set(rankOf(r), (counts.get(rankOf(r)) || 0) + 1));
        const pos = (name: string) => {
            if (name === BLANK_RANK) return Number.MAX_SAFE_INTEGER;
            const i = rankOrder.indexOf(name);
            return i === -1 ? rankOrder.length : i;
        };
        return Array.from(counts.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => pos(a.name) - pos(b.name) || a.name.localeCompare(b.name));
    }, [crewRows, rankOrder]);

    // Every opening starts from the crew on screen, everything ticked, Excel chosen.
    useEffect(() => {
        if (!open) return;
        setSelectedRanks(new Set(crewRows.map(rankOf)));
        setSelectedCrew(new Set(crewRows.map(r => r.crewUuid)));
        setSelectedFields(new Set(EXPORT_FIELDS.map(f => f.key)));
        setExportFormat('xlsx');
        setSearch('');
        setIsExporting(false);
    }, [open, crewRows]);

    const crewInRanks = useMemo(() => crewRows.filter(r => selectedRanks.has(rankOf(r))), [crewRows, selectedRanks]);
    const visibleCrew = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return crewInRanks;
        return crewInRanks.filter(r => `${r.employeeId || ''} ${fullName(r)}`.toLowerCase().includes(q));
    }, [crewInRanks, search]);
    const chosenCrew = useMemo(() => crewInRanks.filter(r => selectedCrew.has(r.crewUuid)), [crewInRanks, selectedCrew]);

    // Sections unlock top to bottom.
    const crewEnabled = selectedRanks.size > 0;
    const detailsEnabled = crewEnabled && chosenCrew.length > 0;
    const fileTypeEnabled = detailsEnabled && selectedFields.size > 0;
    const exportEnabled = fileTypeEnabled && !!exportFormat && !isExporting;

    const updateSet = <T,>(prev: Set<T>, items: T[], add: boolean) => {
        const next = new Set(prev);
        items.forEach(i => (add ? next.add(i) : next.delete(i)));
        return next;
    };
    const toggleRank = (rank: string, add: boolean) => {
        setSelectedRanks(prev => updateSet(prev, [rank], add));
        setSelectedCrew(prev => updateSet(prev, crewRows.filter(r => rankOf(r) === rank).map(r => r.crewUuid), add));
    };
    const setAllRanks = (add: boolean) => {
        setSelectedRanks(add ? new Set(ranks.map(r => r.name)) : new Set());
        setSelectedCrew(add ? new Set(crewRows.map(r => r.crewUuid)) : new Set());
    };
    const setVisibleCrew = (add: boolean) =>
        setSelectedCrew(prev => updateSet(prev, visibleCrew.map(r => r.crewUuid), add));

    const handleExport = async () => {
        if (!exportEnabled) return;
        setIsExporting(true);
        try {
            const response = await crewPoolApiV2.getCrewExportDetails(chosenCrew.map(r => r.crewUuid));
            const fields = EXPORT_FIELDS.filter(f => selectedFields.has(f.key));
            const records = buildExportRecords(chosenCrew, response?.data || [], fields, getVesselName);
            const blob = exportFormat === 'xlsx'
                ? await buildExcelExport(records)
                : new Blob([buildTextExport(records)], { type: 'text/plain;charset=utf-8' });
            saveAs(blob, exportFileName(exportFormat));
            onOpenChange(false);
        } catch (error) {
            console.error('Crew export failed', error);
            toast({ title: 'Export failed', description: 'The file could not be created. Please try again.', variant: 'destructive' });
        } finally {
            setIsExporting(false);
        }
    };

    const sectionClass = (enabled: boolean) => `rounded-md border border-[#e1e8ed] p-3 ${enabled ? '' : 'opacity-50'}`;
    const smallBtn = 'h-7 text-[11px] px-2';

    return (
        <Dialog open={open} onOpenChange={(next) => { if (!isExporting) onOpenChange(next); }}>
            <DialogContent className="max-w-5xl w-[95vw] h-[min(90vh,920px)] max-h-[90vh] overflow-y-auto grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr_auto]" data-testid="dialog-crew-export">
                <DialogHeader>
                    <DialogTitle className="text-lg font-semibold text-[#2c3e50]">Export Crew Details</DialogTitle>
                    <p className="text-xs text-[#8798ad]" data-testid="text-export-source-count">
                        Showing {crewRows.length} crew from your current filters
                    </p>
                </DialogHeader>

                <div className="space-y-3 text-xs">
                    {/* 1. Ranks */}
                    <section className={sectionClass(true)}>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                            <span className="font-semibold text-[#2c3e50]">1. Ranks</span>
                            <div className="flex gap-2">
                                <Button type="button" variant="outline" className={smallBtn} disabled={ranks.length === 0} onClick={() => setAllRanks(true)} data-testid="button-export-ranks-select-all">Select All</Button>
                                <Button type="button" variant="outline" className={smallBtn} disabled={ranks.length === 0} onClick={() => setAllRanks(false)} data-testid="button-export-ranks-deselect-all">Deselect All</Button>
                            </div>
                        </div>
                        {ranks.length === 0 ? (
                            <p className="text-[#8798ad]" data-testid="text-export-no-crew">No crew match the current filters.</p>
                        ) : (
                            <div className="flex flex-wrap gap-x-4 gap-y-2">
                                {ranks.map(rank => (
                                    <label key={rank.name} className="flex items-center gap-2 cursor-pointer">
                                        <Checkbox checked={selectedRanks.has(rank.name)} onCheckedChange={c => toggleRank(rank.name, c === true)} data-testid={`checkbox-export-rank-${rank.name}`} />
                                        <span>{rank.name} ({rank.count})</span>
                                    </label>
                                ))}
                            </div>
                        )}
                    </section>

                    {/* 2. Crew */}
                    <section className={sectionClass(crewEnabled)} aria-disabled={!crewEnabled}>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                            <span className="font-semibold text-[#2c3e50]">2. Crew</span>
                            <div className="flex flex-wrap items-center gap-2">
                                <div className="relative w-44">
                                    <Input placeholder="Search name / ID" className="h-7 pl-8 text-xs" value={search} disabled={!crewEnabled} onChange={e => setSearch(e.target.value)} data-testid="input-export-crew-search" />
                                    <SearchIcon className="w-3.5 h-3.5 absolute left-2.5 top-2 text-[#8798ad]" />
                                </div>
                                <Button type="button" variant="outline" className={smallBtn} disabled={!crewEnabled || visibleCrew.length === 0} onClick={() => setVisibleCrew(true)} data-testid="button-export-crew-select-all">Select All</Button>
                                <Button type="button" variant="outline" className={smallBtn} disabled={!crewEnabled || visibleCrew.length === 0} onClick={() => setVisibleCrew(false)} data-testid="button-export-crew-deselect-all">Deselect All</Button>
                            </div>
                        </div>
                        <div className="max-h-48 overflow-y-auto rounded border border-[#e1e8ed]">
                            {visibleCrew.map(row => (
                                <label key={row.crewUuid} className="flex items-center gap-2 px-2 py-1 border-b border-[#f1f4f6] last:border-b-0 cursor-pointer">
                                    <Checkbox disabled={!crewEnabled} checked={selectedCrew.has(row.crewUuid)} onCheckedChange={c => setSelectedCrew(prev => updateSet(prev, [row.crewUuid], c === true))} data-testid={`checkbox-export-crew-${row.crewUuid}`} />
                                    <span className="w-16 shrink-0">{row.employeeId}</span>
                                    <span className="flex-1 truncate">{fullName(row)}</span>
                                    <span className="w-28 shrink-0 truncate text-[#8798ad]">{row.presentRank}</span>
                                </label>
                            ))}
                            {crewEnabled && visibleCrew.length === 0 && <p className="p-2 text-[#8798ad]">No crew found.</p>}
                        </div>
                        <p className="mt-1 text-right text-[#8798ad]" data-testid="text-export-crew-count">{chosenCrew.length} of {crewInRanks.length} crew selected</p>
                    </section>

                    {/* 3. Details */}
                    <section className={sectionClass(detailsEnabled)} aria-disabled={!detailsEnabled}>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                            <span className="font-semibold text-[#2c3e50]">3. Details to include</span>
                            <div className="flex gap-2">
                                <Button type="button" variant="outline" className={smallBtn} disabled={!detailsEnabled} onClick={() => setSelectedFields(new Set(EXPORT_FIELDS.map(f => f.key)))} data-testid="button-export-fields-select-all">Select All</Button>
                                <Button type="button" variant="outline" className={smallBtn} disabled={!detailsEnabled} onClick={() => setSelectedFields(new Set())} data-testid="button-export-fields-deselect-all">Deselect All</Button>
                            </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                            {EXPORT_FIELDS.map(field => (
                                <label key={field.key} className="flex items-center gap-2 cursor-pointer">
                                    <Checkbox disabled={!detailsEnabled} checked={selectedFields.has(field.key)} onCheckedChange={c => setSelectedFields(prev => updateSet(prev, [field.key], c === true))} data-testid={`checkbox-export-field-${field.key}`} />
                                    <span>{field.label}</span>
                                </label>
                            ))}
                        </div>
                        <p className="mt-1 text-right text-[#8798ad]" data-testid="text-export-field-count">{selectedFields.size} of {EXPORT_FIELDS.length} selected</p>
                    </section>

                    {/* 4. File type */}
                    <section className={sectionClass(fileTypeEnabled)} aria-disabled={!fileTypeEnabled}>
                        <span className="font-semibold text-[#2c3e50] block mb-2">4. File type</span>
                        <RadioGroup value={exportFormat} onValueChange={v => setExportFormat(v as ExportFormat)} disabled={!fileTypeEnabled} className="flex flex-wrap gap-6">
                            <label className="flex items-center gap-2 cursor-pointer"><RadioGroupItem value="xlsx" data-testid="radio-export-xlsx" />Excel (.xlsx)</label>
                            <label className="flex items-center gap-2 cursor-pointer"><RadioGroupItem value="txt" data-testid="radio-export-txt" />Text (.txt)</label>
                        </RadioGroup>
                    </section>
                </div>

                <DialogFooter className="gap-2">
                    <Button type="button" variant="outline" className="h-8 text-[11px]" disabled={isExporting} onClick={() => onOpenChange(false)} data-testid="button-export-cancel">Cancel</Button>
                    <Button type="button" className="h-8 bg-[#16569e] hover:bg-[#0d4a8f] text-[11px]" disabled={!exportEnabled} onClick={handleExport} data-testid="button-export-confirm">
                        {isExporting && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                        Export
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
