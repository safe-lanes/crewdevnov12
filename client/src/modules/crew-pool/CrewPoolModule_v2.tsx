import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useSearch } from "wouter";
import { usePermissions } from '@/contexts/PermissionsContext';
import { NoAccessPage } from '@/components/ProtectedRoute';
import { useQueryClient } from '@tanstack/react-query';
import { FilterIcon, PlusIcon, EditIcon, Search as SearchIcon, Download as DownloadIcon } from 'lucide-react';
import { ColDef, GridReadyEvent, GridApi, ICellRendererParams } from 'ag-grid-community';
import { useViewport, getViewportConfig } from '@/hooks/useViewport';
import { format, parseISO, isValid } from 'date-fns';
import CrewPoolSideBar from './CrewPoolSideBar';
import MainLayout from '../../components/main/MainLayout';
import SectionTitleComponents from '@/components/Section/SectionTitleComponents';
import AgGridTable from '@/components/AgGrid/AgGridTable';
import AgGridTableActions from '@/components/AgGrid/AgGridTableActions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CrewInfoForm_v2 } from './CrewInfoForm_v2';
import { CrewExportDialog } from './CrewExportDialog';
import { useVesselLookup } from '@/hooks/useVesselLookup';
import { useCompanyRanks } from '@/hooks/useCompanyRanks';
import { useRankNormalization } from '@/hooks/useRankNormalization';
import { useNationalitiesV2, useVesselsV2, useCrewPoolsV2, useManningAgentsWithActiveCrewV2 } from '@/hooks/v2/useMasterDataV2';
import { useToast } from '@/hooks/use-toast';
import { useCrewListV2, useDeleteCrewV2, useTerminatedCrewListV2, useReactivatedCrewListV2 } from './hooks/useCrewPoolV2';
import { useMyPersonalPermissions } from './hooks/useMyPersonalPermissions';

const ReactivationReasonCell = ({ value }: { value?: string | null }) => (
    <TooltipProvider>
        <Tooltip>
            <TooltipTrigger asChild>
                <span className="block whitespace-pre-wrap break-words">{value || '—'}</span>
            </TooltipTrigger>
            {value && <TooltipContent side="right" align="start" className="max-w-xs whitespace-pre-wrap break-words text-xs">{value}</TooltipContent>}
        </Tooltip>
    </TooltipProvider>
);

const formatCompactDate = (value: any): string => {
    if (!value) return '';
    try {
        const date = typeof value === 'string' ? parseISO(value) : new Date(value);
        if (!isValid(date)) return value;
        return format(date, 'dd-MMM-yyyy');
    } catch {
        return value;
    }
};

const dateFilterComparator = (filterLocalDateAtMidnight: Date, cellValue: any): number => {
    if (!cellValue) return -1;
    const cellDate = typeof cellValue === 'string' ? parseISO(cellValue) : new Date(cellValue);
    if (!isValid(cellDate)) return -1;
    const cellDateOnly = new Date(cellDate.getFullYear(), cellDate.getMonth(), cellDate.getDate());
    const filterDate = new Date(filterLocalDateAtMidnight.getFullYear(), filterLocalDateAtMidnight.getMonth(), filterLocalDateAtMidnight.getDate());
    if (cellDateOnly < filterDate) return -1;
    if (cellDateOnly > filterDate) return 1;
    return 0;
};

const formatContractPeriod = (value: any): string => {
    if (!value && value !== 0) return '';
    // Handle pure numeric values (contractPeriodMonths is stored as a number)
    if (typeof value === 'number') {
        return `${value}M`;
    }
    const str = String(value).toLowerCase().trim();
    // Check if it's a numeric string
    if (/^\d+$/.test(str)) {
        return `${str}M`;
    }
    const monthMatch = str.match(/^(\d+)\s*(?:months?|mo?\.?)$/i);
    if (monthMatch) {
        return `${monthMatch[1]}M`;
    }
    const weekMatch = str.match(/^(\d+)\s*(?:weeks?|wk?\.?)$/i);
    if (weekMatch) {
        return `${weekMatch[1]}W`;
    }
    return value;
};

export const CrewPoolModule_v2 = (): JSX.Element => {
    const { toast } = useToast();
    const [selectedCrewPoolPage, setSelectedCrewPoolPage] = useState("crew-database");
    const [showFilters, setShowFilters] = useState(true);
    const [gridApi, setGridApi] = useState<GridApi | null>(null);
    const [isCrewInfoFormOpen, setIsCrewInfoFormOpen] = useState(false);
    const [selectedCrewMember, setSelectedCrewMember] = useState<any | null>(null);
    const [isExportOpen, setIsExportOpen] = useState(false);
    const [exportRows, setExportRows] = useState<any[]>([]);
    const viewport = useViewport();
    const viewportConfig = getViewportConfig(viewport);
    
    
    // Vessel lookup hook for ID to name translation
    const { getVesselName } = useVesselLookup();
    
    // Company ranks hook for dynamic rank dropdown
    const { rankOptions, isLoading: ranksLoading } = useCompanyRanks();
    
    // Rank normalization hook to convert positions (e.g., "OS_1") to actual ranks (e.g., "OS")
    const { normalizeRank } = useRankNormalization();
    
    // External API hooks for master data with 5-minute cache and 2 retry attempts
    const { data: externalNationalitiesData, isLoading: nationalitiesLoading } = useNationalitiesV2();
    const { data: externalVesselsData, isLoading: vesselsLoading } = useVesselsV2();
    
    const nationalityMasterData = useMemo(() => {
        if (externalNationalitiesData && Array.isArray(externalNationalitiesData) && externalNationalitiesData.length > 0) {
            return externalNationalitiesData.map((n: any) => n.nationality || n.name).filter(Boolean).sort();
        }
        return [];
    }, [externalNationalitiesData]);
    
    const vesselMasterData = useMemo(() => {
        if (externalVesselsData && Array.isArray(externalVesselsData) && externalVesselsData.length > 0) {
            return externalVesselsData
                .filter((v: any) => (v.vessel || v.name) && (v.vesselUuid || v.uuid || v.id))
                .map((v: any) => ({ id: v.vesselUuid || v.uuid || v.id, name: v.vessel || v.name }))
                .sort((a: any, b: any) => a.name.localeCompare(b.name));
        }
        return [];
    }, [externalVesselsData]);
    
    const { canView, canCreate: grantCreate, canEdit: grantEdit, canDelete: grantDelete, userType, permissions, roleName, manningAgent: userManningAgent, isLoading: permissionsLoading } = usePermissions();
    const mayWrite = !permissionsLoading && !["ship", "vessel"].includes(String(userType).toLowerCase());
    const canCreate = useCallback((resource: string) => mayWrite && grantCreate(resource), [mayWrite, grantCreate]);
    const canEdit = useCallback((resource: string) => mayWrite && grantEdit(resource), [mayWrite, grantEdit]);
    const canDelete = useCallback((resource: string) => mayWrite && grantDelete(resource), [mayWrite, grantDelete]);
    const isManningAgentUser = roleName === 'Manning Agent' && !!userManningAgent;
    const allowedPages = useMemo(() => {
        const all = ["crew-database", "terminated"];
        if (permissions.length === 0) return all;
        const pageToMenu: Record<string, string> = { "crew-database": "Crew Database", "terminated": "Terminated" };
        return all.filter(p => canView(pageToMenu[p] || p));
    }, [permissions, canView]);

    const [filters, setFilters] = useState({
        searchName: "",
        vessel: "",
        rank: "",
        nationality: "",
        status: "",
        reliefDue: "",
        pool: "",
        manningAgent: ""
    });

    useEffect(() => {
        if (isManningAgentUser) {
            setFilters(prev => ({ ...prev, manningAgent: userManningAgent }));
        }
    }, [isManningAgentUser, userManningAgent]);
    
    // Fetch Crew Pool master data from V2 dedicated table
    const { data: crewPoolMasterData = [], isLoading: poolLoading } = useCrewPoolsV2();

    const { data: manningAgentsData } = useManningAgentsWithActiveCrewV2();

    // Fetch crew members from V2 API (returns legacy-formatted data via mapper)
    const { data: rawCrewData = [], isLoading: isCrewLoading, error: crewError } = useCrewListV2();
    const personalPermissionsQuery = useMyPersonalPermissions(true);
    const canViewPersonalList = personalPermissionsQuery.data?.effective.view === true &&
        !personalPermissionsQuery.isFetching && !personalPermissionsQuery.isError;

    // Normalize and filter crew data for AG Grid
    // - Converts positions (e.g., "OS_1") to actual ranks (e.g., "OS")
    // - Applies external filter state from dropdown controls
    const crewData = useMemo(() => {
        if (!rawCrewData || rawCrewData.length === 0) return [];
        
        // First normalize the rank data
        let data = rawCrewData.map((crew: any) => ({
            ...crew,
            dob: canViewPersonalList ? crew.dob : 'Restricted',
            age: canViewPersonalList ? crew.age : 'Restricted',
            presentRank: normalizeRank(crew.presentRank || '') || crew.presentRank
        }));
        
        // Apply external filters
        return data.filter((crew: any) => {
            const fullName = `${crew.firstName || ''} ${crew.middleName || ''} ${crew.familyName || ''}`.toLowerCase();
            const matchesName = filters.searchName === "" || fullName.includes(filters.searchName.toLowerCase());
            const matchesVessel = filters.vessel === "" || crew.presentVesselName === filters.vessel;
            const matchesRank = filters.rank === "" || crew.presentRank === filters.rank;
            const matchesNationality = filters.nationality === "" || crew.nationality === filters.nationality;
            // Status filter logic:
            // - "Available" filter shows crew who have a nextAvailability date set
            // - Other status filters match the crew.status field directly
            let matchesStatus = true;
            if (filters.status === "Available") {
                matchesStatus = !!crew.nextAvailability;
            } else if (filters.status !== "") {
                matchesStatus = crew.status === filters.status;
            }
            const matchesPool = filters.pool === "" || crew.crewPool === filters.pool || crew.crew_pool === filters.pool;
            const matchesManningAgent = filters.manningAgent === "" || crew.manningAgent === filters.manningAgent;
            
            // Relief due filter logic
            let matchesReliefDue = true;
            if (filters.reliefDue !== "") {
                const today = new Date();
                const reliefDate = crew.reliefDue ? new Date(crew.reliefDue) : null;
                
                if (!reliefDate) {
                    matchesReliefDue = false;
                } else if (filters.reliefDue === "overdue") {
                    matchesReliefDue = reliefDate < today;
                } else if (filters.reliefDue === "this-month") {
                    const thisMonthStart = new Date(today.getFullYear(), today.getMonth(), 1);
                    const thisMonthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
                    matchesReliefDue = reliefDate >= thisMonthStart && reliefDate <= thisMonthEnd;
                } else if (filters.reliefDue === "next-month") {
                    const nextMonthStart = new Date(today.getFullYear(), today.getMonth() + 1, 1);
                    const nextMonthEnd = new Date(today.getFullYear(), today.getMonth() + 2, 0);
                    matchesReliefDue = reliefDate >= nextMonthStart && reliefDate <= nextMonthEnd;
                }
            }
            
            return matchesName && matchesVessel && matchesRank && matchesNationality && matchesStatus && matchesReliefDue && matchesPool && matchesManningAgent;
        });
    }, [rawCrewData, normalizeRank, filters, canViewPersonalList]);

    const manningAgentOptions = useMemo(() => {
        if (!manningAgentsData || (manningAgentsData as any[]).length === 0) return [];
        return (manningAgentsData as any[])
            .filter((a: any) => a.name && !a.isDeleted)
            .map((a: any) => a.name)
            .sort() as string[];
    }, [manningAgentsData]);

    // Actions cell renderer for edit button
    const ActionsCellRenderer = useCallback((params: ICellRendererParams) => {
        const handleEditClick = () => {
            setSelectedCrewMember(params.data);
            setIsCrewInfoFormOpen(true);
        };

        if (permissions.length > 0 && !canEdit("Crew Database") && !canEdit("Terminated")) return null;

        return (
            <div className="flex items-center justify-center gap-1 h-full">
                <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 w-7 p-0 hover:bg-gray-100"
                    onClick={handleEditClick}
                    data-testid={`button-edit-${params.data.id}`}
                >
                    <EditIcon className="h-4 w-4 text-gray-600" />
                </Button>
            </div>
        );
    }, [permissions, canEdit]);

    // Column definitions with groups - responsive widths
    const columnDefs: ColDef[] = useMemo(() => [
        // Hidden updatedAt column for primary sorting (latest edited first)
        {
            field: 'updatedAt',
            hide: true,
            sortable: true,
            sort: 'desc',
            sortIndex: 0
        },
        // Standalone Crew ID column (pinned) - secondary sort by ascending
        {
            headerName: 'ID',
            field: 'employeeId',
            width: viewportConfig.isDesktopOrLaptop ? undefined : 80,
            minWidth: 80,
            cellStyle: { fontSize: '13px', color: '#4f5863' },
            filter: 'agTextColumnFilter',
            floatingFilter: viewportConfig.showFloatingFilters,
            sortable: true,
            sort: 'asc',
            sortIndex: 1,
            resizable: true,
            headerClass: 'ag-header-cell-text-wrap'
        },
        // General Particulars group (for remaining columns)
        {
            headerName: 'General Particulars of Seafarer',
            headerClass: 'center-group-header',
            children: [
                {
                    headerName: 'Full Name',
                    colId: 'fullName',
                    initialHide: false,
                    valueGetter: (params) =>
                        [
                            params.data?.firstName,
                            params.data?.middleName,
                            params.data?.familyName,
                        ]
                            .map((part) => (part ?? '').trim())
                            .filter(Boolean)
                            .join(' '),
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 160,
                    minWidth: 160,
                    cellStyle: { fontSize: '13px', color: '#4f5863' },
                    filter: 'agTextColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    headerClass: 'ag-header-cell-text-wrap'
                },
                {
                    headerName: 'First\nName',
                    field: 'firstName',
                    initialHide: true,
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 90,
                    minWidth: 90,
                    cellStyle: { fontSize: '13px', color: '#4f5863' },
                    filter: 'agTextColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    headerClass: 'ag-header-cell-text-wrap'
                },
                {
                    headerName: 'Middle\nName',
                    field: 'middleName',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 90,
                    minWidth: 90,
                    cellStyle: { fontSize: '13px', color: '#4f5863' },
                    filter: 'agTextColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    headerClass: 'ag-header-cell-text-wrap',
                    initialHide: true
                },
                {
                    headerName: 'Family\nName',
                    field: 'familyName',
                    initialHide: true,
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 95,
                    minWidth: 95,
                    cellStyle: { fontSize: '13px', color: '#4f5863' },
                    filter: 'agTextColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    headerClass: 'ag-header-cell-text-wrap'
                },
                {
                    headerName: 'DOB',
                    field: 'dob',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 90,
                    minWidth: 90,
                    cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' },
                    filter: 'agDateColumnFilter',
                    filterParams: { comparator: dateFilterComparator, includeBlanksInEquals: false, includeBlanksInLessThan: false, includeBlanksInGreaterThan: false, includeBlanksInRange: false },
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    wrapText: true,
                    autoHeight: true,
                    valueFormatter: (params: any) => params.value === 'Restricted' ? 'Restricted' : formatCompactDate(params.value)
                },
                {
                    headerName: 'Age',
                    field: 'age',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 50,
                    minWidth: 50,
                    cellStyle: { fontSize: '13px', color: '#4f5863' },
                    filter: 'agNumberColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    valueGetter: (params: any) => {
                        const val = params.data?.age;
                        if (val === 'Restricted') return 'Restricted';
                        if (val == null || val === '') return null;
                        const num = Number(val);
                        return isNaN(num) ? null : num;
                    }
                },
                {
                    headerName: 'Rank',
                    field: 'presentRank',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 100,
                    minWidth: 100,
                    cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' },
                    filter: 'agSetColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    wrapText: true,
                    autoHeight: true,
                    headerClass: 'ag-header-cell-text-wrap'
                },
                {
                    headerName: 'Nation',
                    field: 'nationality',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 85,
                    minWidth: 85,
                    cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' },
                    filter: 'agSetColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    wrapText: true,
                    autoHeight: true,
                    headerClass: 'ag-header-cell-text-wrap'
                },
                {
                    headerName: 'Status',
                    field: 'status',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 90,
                    minWidth: 90,
                    wrapText: true,
                    autoHeight: true,
                    cellRenderer: (params: any) => {
                        const status = params.value || 'Unknown';
                        let bgColor = '#e5e7eb';
                        let textColor = '#374151';
                        
                        if (status === 'On Board') {
                            bgColor = '#fed7aa';
                            textColor = '#9a3412';
                        } else if (status === 'On Leave') {
                            bgColor = '#bbf7d0';
                            textColor = '#166534';
                        } else if (status === 'Inactive') {
                            bgColor = '#e5e7eb';
                            textColor = '#4b5563';
                        } else if (
                            status === 'Terminated' ||
                            status === 'Terminated Employment' ||
                            status === 'Terminated Employment - NFR' ||
                            status === 'Terminated - NFR'
                        ) {
                            bgColor = '#ef4444';
                            textColor = '#ffffff';
                        }
                        
                        return (
                            <span 
                                style={{
                                    display: 'inline-block',
                                    padding: '4px 10px',
                                    borderRadius: '4px',
                                    fontSize: '11px',
                                    fontWeight: 500,
                                    backgroundColor: bgColor,
                                    color: textColor,
                                    lineHeight: '1.2',
                                    whiteSpace: 'normal'
                                }}
                            >
                                {status}
                            </span>
                        );
                    },
                    filter: 'agSetColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    headerClass: 'ag-header-cell-text-wrap'
                }
            ]
        },
        {
            headerName: 'Current Assignment',
            children: [
                {
                    headerName: 'Present\nVessel',
                    field: 'presentVessel',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 100,
                    minWidth: 100,
                    cellStyle: { fontSize: '13px', color: '#4f5863', whiteSpace: 'normal', lineHeight: '1.2' },
                    filter: 'agSetColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    wrapText: true,
                    autoHeight: true,
                    headerClass: 'ag-header-cell-text-wrap',
                    valueGetter: (params: any) => {
                        if (!params.data?.presentVessel) return null;
                        return getVesselName(params.data.presentVessel) || params.data.presentVessel;
                    }
                },
                {
                    headerName: 'Signed On',
                    field: 'signOnDate',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 90,
                    minWidth: 90,
                    cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' },
                    filter: 'agDateColumnFilter',
                    filterParams: { comparator: dateFilterComparator, includeBlanksInEquals: false, includeBlanksInLessThan: false, includeBlanksInGreaterThan: false, includeBlanksInRange: false },
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    wrapText: true,
                    autoHeight: true,
                    headerClass: 'ag-header-cell-text-wrap',
                    valueFormatter: (params: any) => formatCompactDate(params.value)
                },
                {
                    headerName: 'Cont.',
                    field: 'contractPeriodMonths',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 55,
                    minWidth: 55,
                    cellStyle: { fontSize: '13px', color: '#4f5863', textAlign: 'center', lineHeight: '1.2' },
                    filter: 'agTextColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    wrapText: true,
                    autoHeight: true,
                    headerClass: 'ag-header-cell-text-wrap',
                    valueFormatter: (params: any) => formatContractPeriod(params.value)
                },
                {
                    headerName: 'Relief\nDue',
                    field: 'reliefDue',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 90,
                    minWidth: 90,
                    cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' },
                    filter: 'agDateColumnFilter',
                    filterParams: { comparator: dateFilterComparator, includeBlanksInEquals: false, includeBlanksInLessThan: false, includeBlanksInGreaterThan: false, includeBlanksInRange: false },
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    wrapText: true,
                    autoHeight: true,
                    headerClass: 'ag-header-cell-text-wrap',
                    valueFormatter: (params: any) => formatCompactDate(params.value)
                },
                {
                    headerName: 'Next\nAvailable',
                    field: 'nextAvailability',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 90,
                    minWidth: 90,
                    cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' },
                    filter: 'agDateColumnFilter',
                    filterParams: { comparator: dateFilterComparator, includeBlanksInEquals: false, includeBlanksInLessThan: false, includeBlanksInGreaterThan: false, includeBlanksInRange: false },
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    wrapText: true,
                    autoHeight: true,
                    headerClass: 'ag-header-cell-text-wrap',
                    valueFormatter: (params: any) => formatCompactDate(params.value)
                }
            ]
        },
        {
            headerName: 'Previous Assignment',
            children: [
                {
                    headerName: 'Last\nVessel',
                    field: 'lastVessel',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 100,
                    minWidth: 100,
                    cellStyle: { fontSize: '13px', color: '#4f5863', whiteSpace: 'normal', lineHeight: '1.2' },
                    filter: 'agSetColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    wrapText: true,
                    autoHeight: true,
                    headerClass: 'ag-header-cell-text-wrap',
                    valueGetter: (params: any) => {
                        if (!params.data?.lastVessel) return null;
                        return getVesselName(params.data.lastVessel) || params.data.lastVessel;
                    }
                },
                {
                    headerName: 'S/O',
                    field: 'signOffDate',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 90,
                    minWidth: 90,
                    cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' },
                    filter: 'agDateColumnFilter',
                    filterParams: { comparator: dateFilterComparator, includeBlanksInEquals: false, includeBlanksInLessThan: false, includeBlanksInGreaterThan: false, includeBlanksInRange: false },
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    wrapText: true,
                    autoHeight: true,
                    headerClass: 'ag-header-cell-text-wrap',
                    valueFormatter: (params: any) => formatCompactDate(params.value)
                },
                {
                    headerName: 'Reason',
                    field: 'reason',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 130,
                    minWidth: 130,
                    cellStyle: { fontSize: '13px', color: '#4f5863', whiteSpace: 'normal', lineHeight: '1.2' },
                    filter: 'agSetColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    wrapText: true,
                    autoHeight: true,
                    valueGetter: (params: any) => {
                        const val = (params.data?.reason || '').trim();
                        return val || null;
                    }
                }
            ]
        },
        {
            headerName: '',
            field: 'actions',
            width: 45,
            minWidth: 45,
            maxWidth: 50,
            cellRenderer: ActionsCellRenderer,
            sortable: false,
            filter: false,
            cellClass: 'flex items-center justify-center',
            suppressHeaderMenuButton: true,
            suppressColumnsToolPanel: true
        }
    ], [ActionsCellRenderer, viewportConfig, getVesselName, normalizeRank]);

    // Grid ready handler - responsive logic is handled by AgGridTable component
    const onGridReady = useCallback((params: GridReadyEvent) => {
        setGridApi(params.api);
        // Note: responsive behavior is handled by AgGridTable component
    }, []);

    // Export starts from exactly the crew on screen: top filters + column filters, all pages, screen order.
    const openExportDialog = useCallback(() => {
        if (!gridApi || gridApi.isDestroyed()) return;
        const rows: any[] = [];
        gridApi.forEachNodeAfterFilterAndSort((node) => { if (node.data) rows.push(node.data); });
        setExportRows(rows);
        setIsExportOpen(true);
    }, [gridApi]);

    // Track whether the currently open Crew Info form was opened via the
    // dashboard drill-down deep-link. Held in a ref (not on the row object)
    // so it survives crew switching inside the form via onCrewMemberChange.
    const openedFromDeepLinkRef = useRef(false);

    // Handle closing crew info form. If the form was opened via dashboard
    // deep-link (?crew=<uuid>), we want closing to restore the dashboard
    // drill-down popup, so we walk back one history entry instead of just
    // dismissing the modal.
    const handleCloseCrewInfoForm = () => {
        const wasDeepLink = openedFromDeepLinkRef.current;
        openedFromDeepLinkRef.current = false;
        setIsCrewInfoFormOpen(false);
        setSelectedCrewMember(null);
        setDeepLinkSection(null);
        setDeepLinkDoc(null);
        setDeepLinkVisa(null);
        if (wasDeepLink && typeof window !== "undefined") {
            window.history.back();
        }
    };

    // Deep-link entry: dashboard's Crew Pool drill-down popup links to
    // /crew-pool?crew=<crewUuid>. Find the matching row once crew data has
    // loaded and open the Crew Info form, tagged so close can history.back()
    // back into the popup. Strip the query param so the URL stays clean.
    const [pendingCrewUuid, setPendingCrewUuid] = useState<string | null>(() => {
        if (typeof window === "undefined") return null;
        return new URLSearchParams(window.location.search).get("crew");
    });
    const [deepLinkSection, setDeepLinkSection] = useState<string | null>(null);
    const [deepLinkDoc, setDeepLinkDoc] = useState<string | null>(null);
    const [deepLinkVisa, setDeepLinkVisa] = useState<string | null>(null);

    // Live listener: if a notification is clicked while we're ALREADY on this
    // page, the URL changes without a page reload. useSearch() sees that change
    // and hands the crew uuid to the existing deep-link effect below.
    const searchString = useSearch();
    useEffect(() => {
        const crewParam = new URLSearchParams(searchString).get("crew");
        if (crewParam) setPendingCrewUuid(crewParam);
    }, [searchString]);

    useEffect(() => {
        if (!pendingCrewUuid) return;
        if (isCrewLoading) return;
        if (permissionsLoading) return;
        const found = (rawCrewData as any[]).find(
            (c) => c && c.crewUuid === pendingCrewUuid,
        );
        const isAllowed = permissions.length === 0 || allowedPages.includes("crew-database");
        if (found && isAllowed) {
            openedFromDeepLinkRef.current = true;
            setSelectedCrewMember(found);
            setIsCrewInfoFormOpen(true);
            if (typeof window !== "undefined") {
                setDeepLinkSection(new URLSearchParams(window.location.search).get("section"));
                setDeepLinkDoc(new URLSearchParams(window.location.search).get("doc"));
                setDeepLinkVisa(new URLSearchParams(window.location.search).get("visa"));
            }
        } else {
            toast({
                title: 'Cannot open crew record',
                description: 'This record is unavailable or outside your permitted vessels. Check the link or ask your administrator to check your access.',
                variant: 'destructive',
            });
        }
        setPendingCrewUuid(null);
        if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search);
            if (params.has("crew") || params.has("section") || params.has("doc") || params.has("visa")) {
                params.delete("crew");
                params.delete("section");
                params.delete("doc");
                params.delete("visa");
                const qs = params.toString();
                const newUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
                window.history.replaceState({}, "", newUrl);
            }
        }
    }, [pendingCrewUuid, isCrewLoading, permissionsLoading, rawCrewData, allowedPages, permissions.length, toast]);

    const getTitle = () => {
        switch (selectedCrewPoolPage) {
            case "crew-database":
                return "Crew Database";
            case "terminated":
                return "Crew - Terminated & NFR";
            default:
                return "Crew Database";
        }
    };

    const isPhone = viewport === 'phone';
    const isTablet = viewport === 'tablet';
    const isSmallScreen = isPhone || isTablet;

    const renderFiltersAndTable = () => {
        return (
            <>
                {/* Filters Section - Responsive */}
                {showFilters && (
                    <div className="mb-4 p-3 md:p-4 pl-0 bg-[#f7fafc] rounded-lg">
                        {/* Desktop/Laptop: Single row flex layout with all filters and buttons inline */}
                        {!isSmallScreen && (
                            <div className="flex flex-nowrap items-center gap-2">
                                <div className="relative shrink-0 w-40">
                                    <Input
                                        placeholder="Search Name..."
                                        className="h-8 pl-10 text-xs font-normal text-[#0f172a] placeholder:text-[#8899ae] w-full"
                                        value={filters.searchName}
                                        onChange={(e) => setFilters(prev => ({ ...prev, searchName: e.target.value }))}
                                        data-testid="input-search-name"
                                    />
                                    <SearchIcon className="w-4 h-4 absolute left-3 top-2 text-[#8798ad]" />
                                </div>

                                <div className="shrink-0 w-[110px]">
                                    <Select value={filters.vessel} onValueChange={(value) => setFilters(prev => ({ ...prev, vessel: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-vessel">
                                            <SelectValue placeholder="Vessel" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {vesselsLoading ? (
                                                <SelectItem value="loading" disabled>Loading vessels...</SelectItem>
                                            ) : (
                                                vesselMasterData.map(vessel => (
                                                    <SelectItem key={vessel.id} value={vessel.name} data-testid={`vessel-option-${vessel.id}`}>{vessel.name}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="shrink-0 w-[100px]">
                                    <Select value={filters.rank} onValueChange={(value) => setFilters(prev => ({ ...prev, rank: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-rank">
                                            <SelectValue placeholder="Rank" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {ranksLoading ? (
                                                <SelectItem value="loading" disabled>Loading ranks...</SelectItem>
                                            ) : (
                                                rankOptions.map(option => (
                                                    <SelectItem key={option.value} value={option.value} data-testid={`rank-option-${option.value}`}>{option.label}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="shrink-0 w-[110px]">
                                    <Select value={filters.nationality} onValueChange={(value) => setFilters(prev => ({ ...prev, nationality: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-nationality">
                                            <SelectValue placeholder="Nationality" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {nationalitiesLoading ? (
                                                <SelectItem value="loading" disabled>Loading...</SelectItem>
                                            ) : (
                                                nationalityMasterData.map(nationality => (
                                                    <SelectItem key={nationality} value={nationality} data-testid={`nationality-option-${nationality}`}>{nationality}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="shrink-0 w-[100px]">
                                    <Select value={filters.status} onValueChange={(value) => setFilters(prev => ({ ...prev, status: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-status">
                                            <SelectValue placeholder="Status" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="On Board">On Board</SelectItem>
                                            <SelectItem value="On Leave">On Leave</SelectItem>
                                            <SelectItem value="Available">Available</SelectItem>
                                            <SelectItem value="Inactive">Inactive</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="shrink-0 w-[100px]">
                                    <Select value={filters.reliefDue} onValueChange={(value) => setFilters(prev => ({ ...prev, reliefDue: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-relief-due">
                                            <SelectValue placeholder="Relief Due" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="overdue">Overdue</SelectItem>
                                            <SelectItem value="this-month">This Month</SelectItem>
                                            <SelectItem value="next-month">Next Month</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="shrink-0 w-[100px]">
                                    <Select value={filters.pool} onValueChange={(value) => setFilters(prev => ({ ...prev, pool: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-pool">
                                            <SelectValue placeholder="Pool" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {poolLoading ? (
                                                <SelectItem value="loading" disabled>Loading...</SelectItem>
                                            ) : (
                                                crewPoolMasterData.map((pool: any) => (
                                                    <SelectItem key={pool.id || pool.name} value={pool.name} data-testid={`pool-option-${pool.name}`}>{pool.name}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="min-w-[120px]">
                                    <Select value={filters.manningAgent} onValueChange={(value) => setFilters(prev => ({ ...prev, manningAgent: value }))} disabled={isManningAgentUser}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-manning-agent">
                                            <SelectValue placeholder="Manning Agent" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {manningAgentOptions.map((agent: string) => (
                                                <SelectItem key={agent} value={agent} data-testid={`manning-agent-option-${agent}`}>
                                                    {agent}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <Button className="h-8 bg-[#16569e] hover:bg-[#0d4a8f] text-[11px] px-4 shrink-0" data-testid="button-apply">
                                    Apply
                                </Button>

                                <Button 
                                    variant="outline" 
                                    className="h-8 text-[#8798ad] text-[11px] border-[#e1e8ed] px-3 shrink-0"
                                    onClick={() => setFilters(prev => ({ searchName: "", vessel: "", rank: "", nationality: "", status: "", reliefDue: "", pool: "", manningAgent: isManningAgentUser ? prev.manningAgent : "" }))}
                                    data-testid="button-clear"
                                >
                                    Clear
                                </Button>
                            </div>
                        )}

                        {/* Tablet: Grid layout with 3-4 columns */}
                        {isTablet && (
                            <div className="space-y-3">
                                <div className="grid grid-cols-3 lg:grid-cols-4 gap-3">
                                    <div className="relative w-full">
                                        <Input
                                            placeholder="Search Name..."
                                            className="h-8 pl-10 text-xs font-normal text-[#0f172a] placeholder:text-[#8899ae] w-full"
                                            value={filters.searchName}
                                            onChange={(e) => setFilters(prev => ({ ...prev, searchName: e.target.value }))}
                                            data-testid="input-search-name"
                                        />
                                        <SearchIcon className="w-4 h-4 absolute left-3 top-2 text-[#8798ad]" />
                                    </div>

                                    <Select value={filters.vessel} onValueChange={(value) => setFilters(prev => ({ ...prev, vessel: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-vessel">
                                            <SelectValue placeholder="Vessel" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {vesselsLoading ? (
                                                <SelectItem value="loading" disabled>Loading vessels...</SelectItem>
                                            ) : (
                                                vesselMasterData.map(vessel => (
                                                    <SelectItem key={vessel.id} value={vessel.name} data-testid={`vessel-option-${vessel.id}`}>{vessel.name}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>

                                    <Select value={filters.rank} onValueChange={(value) => setFilters(prev => ({ ...prev, rank: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-rank">
                                            <SelectValue placeholder="Rank" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {ranksLoading ? (
                                                <SelectItem value="loading" disabled>Loading ranks...</SelectItem>
                                            ) : (
                                                rankOptions.map(option => (
                                                    <SelectItem key={option.value} value={option.value} data-testid={`rank-option-${option.value}`}>{option.label}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>

                                    <Select value={filters.nationality} onValueChange={(value) => setFilters(prev => ({ ...prev, nationality: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-nationality">
                                            <SelectValue placeholder="Nationality" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {nationalitiesLoading ? (
                                                <SelectItem value="loading" disabled>Loading...</SelectItem>
                                            ) : (
                                                nationalityMasterData.map(nationality => (
                                                    <SelectItem key={nationality} value={nationality} data-testid={`nationality-option-${nationality}`}>{nationality}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>

                                    <Select value={filters.status} onValueChange={(value) => setFilters(prev => ({ ...prev, status: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-status">
                                            <SelectValue placeholder="Status" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="On Board">On Board</SelectItem>
                                            <SelectItem value="On Leave">On Leave</SelectItem>
                                            <SelectItem value="Available">Available</SelectItem>
                                            <SelectItem value="Inactive">Inactive</SelectItem>
                                        </SelectContent>
                                    </Select>

                                    <Select value={filters.reliefDue} onValueChange={(value) => setFilters(prev => ({ ...prev, reliefDue: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-relief-due">
                                            <SelectValue placeholder="Relief Due" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="overdue">Overdue</SelectItem>
                                            <SelectItem value="this-month">This Month</SelectItem>
                                            <SelectItem value="next-month">Next Month</SelectItem>
                                        </SelectContent>
                                    </Select>

                                    <Select value={filters.pool} onValueChange={(value) => setFilters(prev => ({ ...prev, pool: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-pool">
                                            <SelectValue placeholder="Pool" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {poolLoading ? (
                                                <SelectItem value="loading" disabled>Loading...</SelectItem>
                                            ) : (
                                                crewPoolMasterData.map((pool: any) => (
                                                    <SelectItem key={pool.id || pool.name} value={pool.name} data-testid={`pool-option-${pool.name}`}>{pool.name}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div>
                                    <Select value={filters.manningAgent} onValueChange={(value) => setFilters(prev => ({ ...prev, manningAgent: value }))} disabled={isManningAgentUser}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-manning-agent">
                                            <SelectValue placeholder="Manning Agent" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {manningAgentOptions.map((agent: string) => (
                                                <SelectItem key={agent} value={agent} data-testid={`manning-agent-option-${agent}`}>
                                                    {agent}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="flex gap-2">
                                    <Button className="h-8 bg-[#16569e] hover:bg-[#0d4a8f] text-[11px] w-20" data-testid="button-apply">
                                        Apply
                                    </Button>
                                    <Button 
                                        variant="outline" 
                                        className="h-8 text-[#8798ad] text-[11px] border-[#e1e8ed] w-16"
                                        onClick={() => setFilters(prev => ({ searchName: "", vessel: "", rank: "", nationality: "", status: "", reliefDue: "", pool: "", manningAgent: isManningAgentUser ? prev.manningAgent : "" }))}
                                        data-testid="button-clear"
                                    >
                                        Clear
                                    </Button>
                                </div>
                            </div>
                        )}

                        {/* Phone: 2-column grid layout */}
                        {isPhone && (
                            <div className="space-y-3">
                                <div className="grid grid-cols-2 gap-2">
                                    <div className="relative col-span-2">
                                        <Input
                                            placeholder="Search Name..."
                                            className="h-8 pl-10 text-xs font-normal text-[#0f172a] placeholder:text-[#8899ae] w-full"
                                            value={filters.searchName}
                                            onChange={(e) => setFilters(prev => ({ ...prev, searchName: e.target.value }))}
                                            data-testid="input-search-name"
                                        />
                                        <SearchIcon className="w-4 h-4 absolute left-3 top-2 text-[#8798ad]" />
                                    </div>

                                    <Select value={filters.vessel} onValueChange={(value) => setFilters(prev => ({ ...prev, vessel: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-vessel">
                                            <SelectValue placeholder="Vessel" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {vesselsLoading ? (
                                                <SelectItem value="loading" disabled>Loading vessels...</SelectItem>
                                            ) : (
                                                vesselMasterData.map(vessel => (
                                                    <SelectItem key={vessel.id} value={vessel.name} data-testid={`vessel-option-${vessel.id}`}>{vessel.name}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>

                                    <Select value={filters.rank} onValueChange={(value) => setFilters(prev => ({ ...prev, rank: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-rank">
                                            <SelectValue placeholder="Rank" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {ranksLoading ? (
                                                <SelectItem value="loading" disabled>Loading ranks...</SelectItem>
                                            ) : (
                                                rankOptions.map(option => (
                                                    <SelectItem key={option.value} value={option.value} data-testid={`rank-option-${option.value}`}>{option.label}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>

                                    <Select value={filters.nationality} onValueChange={(value) => setFilters(prev => ({ ...prev, nationality: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-nationality">
                                            <SelectValue placeholder="Nationality" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {nationalitiesLoading ? (
                                                <SelectItem value="loading" disabled>Loading...</SelectItem>
                                            ) : (
                                                nationalityMasterData.map(nationality => (
                                                    <SelectItem key={nationality} value={nationality} data-testid={`nationality-option-${nationality}`}>{nationality}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>

                                    <Select value={filters.status} onValueChange={(value) => setFilters(prev => ({ ...prev, status: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-status">
                                            <SelectValue placeholder="Status" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="On Board">On Board</SelectItem>
                                            <SelectItem value="On Leave">On Leave</SelectItem>
                                            <SelectItem value="Available">Available</SelectItem>
                                            <SelectItem value="Inactive">Inactive</SelectItem>
                                        </SelectContent>
                                    </Select>

                                    <Select value={filters.reliefDue} onValueChange={(value) => setFilters(prev => ({ ...prev, reliefDue: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-relief-due">
                                            <SelectValue placeholder="Relief Due" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="overdue">Overdue</SelectItem>
                                            <SelectItem value="this-month">This Month</SelectItem>
                                            <SelectItem value="next-month">Next Month</SelectItem>
                                        </SelectContent>
                                    </Select>

                                    <Select value={filters.pool} onValueChange={(value) => setFilters(prev => ({ ...prev, pool: value }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-pool">
                                            <SelectValue placeholder="Pool" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {poolLoading ? (
                                                <SelectItem value="loading" disabled>Loading...</SelectItem>
                                            ) : (
                                                crewPoolMasterData.map((pool: any) => (
                                                    <SelectItem key={pool.id || pool.name} value={pool.name} data-testid={`pool-option-${pool.name}`}>{pool.name}</SelectItem>
                                                ))
                                            )}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div>
                                    <Select value={filters.manningAgent} onValueChange={(value) => setFilters(prev => ({ ...prev, manningAgent: value }))} disabled={isManningAgentUser}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-manning-agent">
                                            <SelectValue placeholder="Manning Agent" />
                                        </SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {manningAgentOptions.map((agent: string) => (
                                                <SelectItem key={agent} value={agent} data-testid={`manning-agent-option-${agent}`}>
                                                    {agent}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div className="flex gap-2">
                                    <Button className="h-8 bg-[#16569e] hover:bg-[#0d4a8f] text-[11px] flex-1" data-testid="button-apply">
                                        Apply
                                    </Button>
                                    <Button 
                                        variant="outline" 
                                        className="h-8 text-[#8798ad] text-[11px] border-[#e1e8ed] flex-1"
                                        onClick={() => setFilters(prev => ({ searchName: "", vessel: "", rank: "", nationality: "", status: "", reliefDue: "", pool: "", manningAgent: isManningAgentUser ? prev.manningAgent : "" }))}
                                        data-testid="button-clear"
                                    >
                                        Clear
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* AG Grid Table */}
                <div className="flex flex-col flex-1">
                    {isCrewLoading ? (
                        <div className="flex items-center justify-center h-40">
                            <div className="text-gray-500">Loading crew members...</div>
                        </div>
                    ) : crewError ? (
                        <div className="flex items-center justify-center h-40">
                            <div className="text-red-500">Error loading crew members: {crewError.message}</div>
                        </div>
                    ) : (
                        <>
                            <AgGridTable
                                rowData={crewData}
                                columnDefs={columnDefs}
                                onGridReady={onGridReady}
                                width="100%"
                                enableExport={!isPhone}
                                enableSideBar={!isSmallScreen}
                                enableStatusBar={false}
                                enableRowGrouping={!isSmallScreen}
                                enablePivoting={!isSmallScreen}
                                enableAdvancedFilter={false}
                                rowSelection={false}
                                fillAvailableHeight={true}
                                bottomPadding={isPhone ? 10 : 80}
                                pagination={true}
                                paginationPageSize={500}
                            />
                            <div className="bg-white border-t border-gray-200 px-4 py-3 flex justify-between items-center" style={{ marginTop: '-1px' }}>
                                <div className="text-xs font-normal font-['Mulish',Helvetica] text-black">
                                    Rows: {crewData.length > 0 ? crewData.length : 0}
                                </div>
                                <div>
                                    <AgGridTableActions
                                        gridApi={gridApi}
                                        exportFilename="crew-pool"
                                        showExportButtons={true}
                                        showFilterButtons={true}
                                        showGroupButtons={true}
                                        showSelectionButtons={false}
                                    />
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </>
        );
    };

    // ============================================================
    // TERMINATED SCREEN — backed by real crew_terminations data.
    // ============================================================
    const { data: terminatedCrewData = [] } = useTerminatedCrewListV2();
    const [showReactivated, setShowReactivated] = useState(false);
    const reactivatedQuery = useReactivatedCrewListV2(selectedCrewPoolPage === 'terminated' && showReactivated);
    const realTerminatedRows = useMemo(() => {
        // Map raw termination category ("UT" | "BT" | "general") to the short
        // display token used in the Status badge; empty when no category.
        const catToken = (raw: any): string => {
            if (typeof raw !== 'string') return '';
            const v = raw.trim().toLowerCase();
            if (v === 'ut') return 'UT';
            if (v === 'bt') return 'BT';
            if (v === 'general') return 'Gen';
            return '';
        };
        return (showReactivated ? reactivatedQuery.data || [] : terminatedCrewData || []).map((c: any) => {
            const token = catToken(c.lastTerminationCategory);
            const base = token ? `Terminated(${token})` : 'Terminated';
            const statusLabel = c.notForHire ? `${base}-NFR` : base;
            return {
            id: c.crewUuid || c.id,
            employeeId: c.employeeId || c.empNo || '',
            firstName: c.firstName || '',
            middleName: c.middleName || '',
            familyName: c.familyName || '',
            dob: canViewPersonalList ? (c.dob || c.dateOfBirth || '') : 'Restricted',
            age: canViewPersonalList ? (c.age ?? null) : 'Restricted',
            presentRank: c.presentRank || '',
            nationality: c.nationality || '',
            lastVessel: c.lastVessel || '',
            signOffDate: c.signOffDate || '',
            terminationDate: c.lastTerminationDate || '',
            terminationInitiatedBy: c.terminationInitiatedBy || '',
            terminationReason: c.lastTerminationReason || '',
            notForHire: !!c.notForHire,
            crewPool: c.crewPool || '',
            manningAgent: c.manningAgent || '',
            status: showReactivated ? 'Reactivated' : statusLabel,
            reactivationDate: c.reactivation?.date || '',
            reactivatedByName: c.reactivation?.by || '',
            reactivationReason: c.reactivation?.reason || '',
            crewUuid: c.crewUuid,
            };
        });
    }, [terminatedCrewData, reactivatedQuery.data, showReactivated, canViewPersonalList]);

    const [terminatedFilters, setTerminatedFilters] = useState({
        searchName: "",
        vessel: "",
        rank: "",
        nationality: "",
        pool: "",
        manningAgent: "",
        terminationBy: "",
        nfr: "",
    });

    const [terminatedGridApi, setTerminatedGridApi] = useState<GridApi | null>(null);

    useEffect(() => {
        if (isManningAgentUser) {
            setTerminatedFilters(prev => ({ ...prev, manningAgent: userManningAgent }));
        }
    }, [isManningAgentUser, userManningAgent]);

    const terminatedRowData = useMemo(() => {
        return realTerminatedRows.filter((row: any) => {
            const fullName = `${row.firstName || ''} ${row.familyName || ''}`.toLowerCase();
            const matchesName = terminatedFilters.searchName === "" || fullName.includes(terminatedFilters.searchName.toLowerCase());
            const matchesVessel = terminatedFilters.vessel === "" || row.lastVessel === terminatedFilters.vessel;
            const matchesRank = terminatedFilters.rank === "" || row.presentRank === terminatedFilters.rank;
            const matchesNationality = terminatedFilters.nationality === "" || row.nationality === terminatedFilters.nationality;
            const matchesPool = terminatedFilters.pool === "" || row.crewPool === terminatedFilters.pool;
            const matchesManningAgent = terminatedFilters.manningAgent === "" || row.manningAgent === terminatedFilters.manningAgent;
            const matchesTerminationBy = terminatedFilters.terminationBy === "" || row.terminationInitiatedBy === terminatedFilters.terminationBy;
            let matchesNfr = true;
            if (terminatedFilters.nfr === "nfr-only") matchesNfr = !!row.notForHire;
            else if (terminatedFilters.nfr === "excluding-nfr") matchesNfr = !row.notForHire;
            return matchesName && matchesVessel && matchesRank && matchesNationality && matchesPool && matchesManningAgent && matchesTerminationBy && matchesNfr;
        });
    }, [realTerminatedRows, terminatedFilters]);

    const terminatedColumnDefs: ColDef[] = useMemo(() => [
        {
            headerName: 'ID', field: 'employeeId',
            width: viewportConfig.isDesktopOrLaptop ? undefined : 80, minWidth: 80,
            cellStyle: { fontSize: '13px', color: '#4f5863' },
            filter: 'agTextColumnFilter', floatingFilter: viewportConfig.showFloatingFilters,
            sortable: true, resizable: true, headerClass: 'ag-header-cell-text-wrap',
        },
        {
            headerName: 'General Particulars of Seafarer',
            headerClass: 'center-group-header',
            children: [
                {
                    headerName: 'Full Name',
                    colId: 'fullName',
                    initialHide: false,
                    valueGetter: (params) =>
                        [
                            params.data?.firstName,
                            params.data?.middleName,
                            params.data?.familyName,
                        ]
                            .map((part) => (part ?? '').trim())
                            .filter(Boolean)
                            .join(' '),
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 160,
                    minWidth: 160,
                    cellStyle: { fontSize: '13px', color: '#4f5863' },
                    filter: 'agTextColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    headerClass: 'ag-header-cell-text-wrap'
                },
                { headerName: 'First\nName', field: 'firstName', initialHide: true, width: viewportConfig.isDesktopOrLaptop ? undefined : 90, minWidth: 90, cellStyle: { fontSize: '13px', color: '#4f5863' }, filter: 'agTextColumnFilter', floatingFilter: viewportConfig.showFloatingFilters, sortable: true, resizable: true, headerClass: 'ag-header-cell-text-wrap' },
                {
                    headerName: 'Middle\nName',
                    field: 'middleName',
                    initialHide: true,
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 90,
                    minWidth: 90,
                    cellStyle: { fontSize: '13px', color: '#4f5863' },
                    filter: 'agTextColumnFilter',
                    floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true,
                    resizable: true,
                    headerClass: 'ag-header-cell-text-wrap'
                },
                { headerName: 'Family\nName', field: 'familyName', initialHide: true, width: viewportConfig.isDesktopOrLaptop ? undefined : 95, minWidth: 95, cellStyle: { fontSize: '13px', color: '#4f5863' }, filter: 'agTextColumnFilter', floatingFilter: viewportConfig.showFloatingFilters, sortable: true, resizable: true, headerClass: 'ag-header-cell-text-wrap' },
                { headerName: 'DOB', field: 'dob', width: viewportConfig.isDesktopOrLaptop ? undefined : 90, minWidth: 90, cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' }, filter: 'agDateColumnFilter', filterParams: { comparator: dateFilterComparator }, floatingFilter: viewportConfig.showFloatingFilters, sortable: true, resizable: true, wrapText: true, autoHeight: true, valueFormatter: (p: any) => p.value === 'Restricted' ? 'Restricted' : formatCompactDate(p.value) },
                { headerName: 'Age', field: 'age', width: viewportConfig.isDesktopOrLaptop ? undefined : 50, minWidth: 50, cellStyle: { fontSize: '13px', color: '#4f5863' }, filter: 'agNumberColumnFilter', floatingFilter: viewportConfig.showFloatingFilters, sortable: true, resizable: true, valueFormatter: (p: any) => p.value === 'Restricted' ? 'Restricted' : p.value },
                { headerName: 'Rank', field: 'presentRank', width: viewportConfig.isDesktopOrLaptop ? undefined : 100, minWidth: 100, cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' }, filter: 'agSetColumnFilter', floatingFilter: viewportConfig.showFloatingFilters, sortable: true, resizable: true, wrapText: true, autoHeight: true, headerClass: 'ag-header-cell-text-wrap' },
                { headerName: 'Nation', field: 'nationality', width: viewportConfig.isDesktopOrLaptop ? undefined : 85, minWidth: 85, cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' }, filter: 'agSetColumnFilter', floatingFilter: viewportConfig.showFloatingFilters, sortable: true, resizable: true, wrapText: true, autoHeight: true, headerClass: 'ag-header-cell-text-wrap' },
                {
                    headerName: 'Status', field: 'status',
                    width: viewportConfig.isDesktopOrLaptop ? undefined : 130, minWidth: 130,
                    wrapText: true, autoHeight: true,
                    cellRenderer: (params: any) => {
                        const label = params.data?.status || 'Terminated';
                        return (
                            <span style={{
                                display: 'inline-block', padding: '4px 10px', borderRadius: '4px',
                                fontSize: '11px', fontWeight: 600,
                                backgroundColor: showReactivated ? '#22c55e' : '#ef4444', color: '#ffffff',
                                lineHeight: '1.2', whiteSpace: 'normal',
                            }}>
                                {label}
                            </span>
                        );
                    },
                    filter: 'agSetColumnFilter', floatingFilter: viewportConfig.showFloatingFilters,
                    sortable: true, resizable: true, headerClass: 'ag-header-cell-text-wrap',
                },
            ],
        },
        {
            headerName: 'Previous Assignment',
            children: [
                { headerName: 'Last\nVessel', field: 'lastVessel', width: viewportConfig.isDesktopOrLaptop ? undefined : 100, minWidth: 100, cellStyle: { fontSize: '13px', color: '#4f5863', whiteSpace: 'normal', lineHeight: '1.2' }, filter: 'agSetColumnFilter', floatingFilter: viewportConfig.showFloatingFilters, sortable: true, resizable: true, wrapText: true, autoHeight: true, headerClass: 'ag-header-cell-text-wrap', valueGetter: (p: any) => { if (!p.data?.lastVessel) return null; return getVesselName(p.data.lastVessel) || p.data.lastVessel; } },
                { headerName: 'S/O', field: 'signOffDate', width: viewportConfig.isDesktopOrLaptop ? undefined : 90, minWidth: 90, cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' }, filter: 'agDateColumnFilter', filterParams: { comparator: dateFilterComparator }, floatingFilter: viewportConfig.showFloatingFilters, sortable: true, resizable: true, wrapText: true, autoHeight: true, headerClass: 'ag-header-cell-text-wrap', valueFormatter: (p: any) => formatCompactDate(p.value) },
            ],
        },
        {
            headerName: showReactivated ? 'Details of Reactivation' : 'Details of Termination',
            headerClass: 'center-group-header',
            children: [
                { headerName: 'Date', field: showReactivated ? 'reactivationDate' : 'terminationDate', width: viewportConfig.isDesktopOrLaptop ? undefined : 90, minWidth: 90, cellStyle: { fontSize: '13px', color: '#4f5863', lineHeight: '1.2' }, filter: 'agDateColumnFilter', filterParams: { comparator: dateFilterComparator }, floatingFilter: viewportConfig.showFloatingFilters, sortable: true, resizable: true, wrapText: true, autoHeight: true, headerClass: 'ag-header-cell-text-wrap', valueFormatter: (p: any) => formatCompactDate(p.value) || '—' },
                { headerName: 'By', field: showReactivated ? 'reactivatedByName' : 'terminationInitiatedBy', width: viewportConfig.isDesktopOrLaptop ? undefined : 130, minWidth: 130, cellStyle: { fontSize: '13px', color: '#4f5863', whiteSpace: 'normal', lineHeight: '1.2' }, filter: 'agSetColumnFilter', floatingFilter: viewportConfig.showFloatingFilters, sortable: true, resizable: true, wrapText: true, autoHeight: true, headerClass: 'ag-header-cell-text-wrap', valueFormatter: (p: any) => showReactivated ? p.value || '—' : (p.value === 'company' ? 'Company' : p.value === 'crew_member' ? 'Crew Member (resignation)' : p.value || '—') },
                { headerName: 'Reason', field: showReactivated ? 'reactivationReason' : 'terminationReason', cellRenderer: showReactivated ? ReactivationReasonCell : undefined, width: viewportConfig.isDesktopOrLaptop ? undefined : 140, minWidth: 140, cellStyle: { fontSize: '13px', color: '#4f5863', whiteSpace: 'normal', lineHeight: '1.2' }, filter: 'agSetColumnFilter', floatingFilter: viewportConfig.showFloatingFilters, sortable: true, resizable: true, wrapText: true, autoHeight: true, headerClass: 'ag-header-cell-text-wrap', valueFormatter: (p: any) => p.value || '—' },
            ],
        },
        {
            headerName: '', field: 'actions', width: 45, minWidth: 45, maxWidth: 50,
            cellRenderer: ActionsCellRenderer,
            sortable: false, filter: false,
            cellClass: 'flex items-center justify-center',
            suppressHeaderMenuButton: true, suppressColumnsToolPanel: true,
        },
    ], [ActionsCellRenderer, viewportConfig, getVesselName, showReactivated]);

    const onTerminatedGridReady = useCallback((params: GridReadyEvent) => {
        setTerminatedGridApi(params.api);
    }, []);

    const renderTerminatedFiltersAndTable = () => {
        const clearTerminated = () => setTerminatedFilters({ searchName: "", vessel: "", rank: "", nationality: "", pool: "", manningAgent: isManningAgentUser ? userManningAgent || "" : "", terminationBy: "", nfr: "" });
        return (
            <>
                {showReactivated && reactivatedQuery.isLoading && <p role="status">Loading reactivated crew...</p>}
                {showReactivated && reactivatedQuery.isError && <div role="alert" className="mb-3 text-red-600">
                    Unable to load reactivated crew.
                    <Button variant="outline" onClick={() => reactivatedQuery.refetch()}>Retry</Button>
                </div>}
                <div className="mb-4 flex flex-col gap-2 2xl:flex-row 2xl:items-center">
                {showFilters && (
                    <div className="min-w-0 flex-1 p-3 md:p-4 pl-0 bg-[#f7fafc] rounded-lg">
                        {!isSmallScreen && (
                            <div className="flex flex-nowrap items-center gap-2">
                                <div className="relative shrink-0 w-40">
                                    <Input placeholder="Search Name..." className="h-8 pl-10 text-xs font-normal text-[#0f172a] placeholder:text-[#8899ae] w-full" value={terminatedFilters.searchName} onChange={(e) => setTerminatedFilters(p => ({ ...p, searchName: e.target.value }))} data-testid="input-terminated-search-name" />
                                    <SearchIcon className="w-4 h-4 absolute left-3 top-2 text-[#8798ad]" />
                                </div>
                                <div className="shrink-0 w-[110px]">
                                    <Select value={terminatedFilters.vessel} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, vessel: v }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-terminated-vessel"><SelectValue placeholder="Vessel" /></SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {vesselsLoading ? <SelectItem value="loading" disabled>Loading vessels...</SelectItem> : vesselMasterData.map(v => (<SelectItem key={v.id} value={v.name}>{v.name}</SelectItem>))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="shrink-0 w-[100px]">
                                    <Select value={terminatedFilters.rank} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, rank: v }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-terminated-rank"><SelectValue placeholder="Rank" /></SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {ranksLoading ? <SelectItem value="loading" disabled>Loading ranks...</SelectItem> : rankOptions.map(o => (<SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="shrink-0 w-[110px]">
                                    <Select value={terminatedFilters.nationality} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, nationality: v }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-terminated-nationality"><SelectValue placeholder="Nationality" /></SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {nationalitiesLoading ? <SelectItem value="loading" disabled>Loading...</SelectItem> : nationalityMasterData.map(n => (<SelectItem key={n} value={n}>{n}</SelectItem>))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="shrink-0 w-[100px]">
                                    <Select value={terminatedFilters.pool} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, pool: v }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-terminated-pool"><SelectValue placeholder="Pool" /></SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {poolLoading ? <SelectItem value="loading" disabled>Loading...</SelectItem> : crewPoolMasterData.map((pool: any) => (<SelectItem key={pool.id || pool.name} value={pool.name}>{pool.name}</SelectItem>))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="min-w-[120px]">
                                    <Select value={terminatedFilters.manningAgent} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, manningAgent: v }))} disabled={isManningAgentUser}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-terminated-manning-agent"><SelectValue placeholder="Manning Agent" /></SelectTrigger>
                                        <SelectContent className="max-h-[200px]">
                                            {manningAgentOptions.map((a: string) => (<SelectItem key={a} value={a}>{a}</SelectItem>))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="shrink-0 w-[140px]">
                                    <Select value={terminatedFilters.terminationBy} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, terminationBy: v }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-terminated-by"><SelectValue placeholder="Termination By" /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="company">Company</SelectItem>
                                            <SelectItem value="crew_member">Crew Member (resignation)</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="shrink-0 w-[110px]">
                                    <Select value={terminatedFilters.nfr} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, nfr: v }))}>
                                        <SelectTrigger className="h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full" data-testid="select-terminated-nfr"><SelectValue placeholder="All / NFR" /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="nfr-only">NFR Only</SelectItem>
                                            <SelectItem value="excluding-nfr">Excluding NFR</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <Button className="h-8 bg-[#16569e] hover:bg-[#0d4a8f] text-[11px] px-4 shrink-0" data-testid="button-terminated-apply">Apply</Button>
                                <Button variant="outline" className="h-8 text-[#8798ad] text-[11px] border-[#e1e8ed] px-3 shrink-0" onClick={clearTerminated} data-testid="button-terminated-clear">Clear</Button>
                            </div>
                        )}
                        {isSmallScreen && (
                            <div className="space-y-3">
                                <div className={isPhone ? "grid grid-cols-2 gap-2" : "grid grid-cols-3 lg:grid-cols-4 gap-3"}>
                                    <div className={`relative ${isPhone ? 'col-span-2' : ''}`}>
                                        <Input placeholder="Search Name..." className="h-8 pl-10 text-xs font-normal text-[#0f172a] placeholder:text-[#8899ae] w-full" value={terminatedFilters.searchName} onChange={(e) => setTerminatedFilters(p => ({ ...p, searchName: e.target.value }))} data-testid="input-terminated-search-name" />
                                        <SearchIcon className="w-4 h-4 absolute left-3 top-2 text-[#8798ad]" />
                                    </div>
                                    <Select value={terminatedFilters.vessel} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, vessel: v }))}>
                                        <SelectTrigger className="h-8 text-xs w-full"><SelectValue placeholder="Vessel" /></SelectTrigger>
                                        <SelectContent className="max-h-[200px]">{vesselMasterData.map(v => (<SelectItem key={v.id} value={v.name}>{v.name}</SelectItem>))}</SelectContent>
                                    </Select>
                                    <Select value={terminatedFilters.rank} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, rank: v }))}>
                                        <SelectTrigger className="h-8 text-xs w-full"><SelectValue placeholder="Rank" /></SelectTrigger>
                                        <SelectContent className="max-h-[200px]">{rankOptions.map(o => (<SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>))}</SelectContent>
                                    </Select>
                                    <Select value={terminatedFilters.nationality} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, nationality: v }))}>
                                        <SelectTrigger className="h-8 text-xs w-full"><SelectValue placeholder="Nationality" /></SelectTrigger>
                                        <SelectContent className="max-h-[200px]">{nationalityMasterData.map(n => (<SelectItem key={n} value={n}>{n}</SelectItem>))}</SelectContent>
                                    </Select>
                                    <Select value={terminatedFilters.pool} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, pool: v }))}>
                                        <SelectTrigger className="h-8 text-xs w-full"><SelectValue placeholder="Pool" /></SelectTrigger>
                                        <SelectContent className="max-h-[200px]">{crewPoolMasterData.map((pool: any) => (<SelectItem key={pool.id || pool.name} value={pool.name}>{pool.name}</SelectItem>))}</SelectContent>
                                    </Select>
                                    <Select value={terminatedFilters.terminationBy} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, terminationBy: v }))}>
                                        <SelectTrigger className="h-8 text-xs w-full"><SelectValue placeholder="Termination By" /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="company">Company</SelectItem>
                                            <SelectItem value="crew_member">Crew Member (resignation)</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <Select value={terminatedFilters.nfr} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, nfr: v }))}>
                                        <SelectTrigger className="h-8 text-xs w-full"><SelectValue placeholder="All / NFR" /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="nfr-only">NFR Only</SelectItem>
                                            <SelectItem value="excluding-nfr">Excluding NFR</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div>
                                    <Select value={terminatedFilters.manningAgent} onValueChange={(v) => setTerminatedFilters(p => ({ ...p, manningAgent: v }))} disabled={isManningAgentUser}>
                                        <SelectTrigger className="h-8 text-xs w-full"><SelectValue placeholder="Manning Agent" /></SelectTrigger>
                                        <SelectContent className="max-h-[200px]">{manningAgentOptions.map((a: string) => (<SelectItem key={a} value={a}>{a}</SelectItem>))}</SelectContent>
                                    </Select>
                                </div>
                                <div className="flex gap-2">
                                    <Button className="h-8 bg-[#16569e] hover:bg-[#0d4a8f] text-[11px] flex-1" data-testid="button-terminated-apply">Apply</Button>
                                    <Button variant="outline" className="h-8 text-[#8798ad] text-[11px] border-[#e1e8ed] flex-1" onClick={clearTerminated} data-testid="button-terminated-clear">Clear</Button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
                    <div className="ml-auto shrink-0">
                        <div className="flex items-center gap-2 border border-gray-300 rounded-md px-3 py-2 bg-white">
                            <Checkbox
                                id="show-reactivated-crew"
                                checked={showReactivated}
                                onCheckedChange={(checked) => setShowReactivated(checked === true)}
                                data-testid="toggle-show-reactivated"
                            />
                            <label
                                htmlFor="show-reactivated-crew"
                                className="text-sm text-gray-700 cursor-pointer select-none"
                            >
                                Show Reactivated
                            </label>
                        </div>
                    </div>
                </div>
                <div className="flex flex-col flex-1">
                    <AgGridTable
                        rowData={terminatedRowData}
                        columnDefs={terminatedColumnDefs}
                        onGridReady={onTerminatedGridReady}
                        width="100%"
                        enableExport={!isPhone}
                        enableSideBar={!isSmallScreen}
                        enableStatusBar={false}
                        enableRowGrouping={!isSmallScreen}
                        enablePivoting={!isSmallScreen}
                        enableAdvancedFilter={false}
                        rowSelection={false}
                        fillAvailableHeight={true}
                        bottomPadding={isPhone ? 10 : 80}
                    />
                    <div className="bg-white border-t border-gray-200 px-4 py-3 flex justify-between items-center" style={{ marginTop: '-1px' }}>
                        <div className="text-xs font-normal font-['Mulish',Helvetica] text-black" data-testid="text-terminated-rows">
                            Rows: {terminatedRowData.length}
                        </div>
                        <div>
                            <AgGridTableActions
                                gridApi={terminatedGridApi}
                                exportFilename="crew-terminated"
                                showExportButtons={true}
                                showFilterButtons={true}
                                showGroupButtons={true}
                                showSelectionButtons={false}
                            />
                        </div>
                    </div>
                </div>
            </>
        );
    };

    const renderContent = () => {
        if (permissions.length > 0 && !allowedPages.includes(selectedCrewPoolPage)) {
            const pageToMenu: Record<string, string> = { "crew-database": "Crew Database", "terminated": "Terminated" };
            return <NoAccessPage menuName={pageToMenu[selectedCrewPoolPage] || "Crew Pool"} />;
        }
        if (selectedCrewPoolPage === "crew-database") {
            return renderFiltersAndTable();
        }

        if (selectedCrewPoolPage === "terminated") {
            return <div className="flex flex-col flex-1" data-testid="page-terminated">{renderTerminatedFiltersAndTable()}</div>;
        }

        return (
            <div className="p-6 text-center text-gray-600" data-testid="default-content">
                <div className="mt-20">
                    <p>Select a page from the sidebar</p>
                </div>
            </div>
        );
    };

    return (
        <div data-testid="crew-pool-container">
            <CrewPoolSideBar 
                selectedCrewPoolPage={selectedCrewPoolPage}
                setSelectedCrewPoolPage={setSelectedCrewPoolPage}
                allowedPages={allowedPages}
            />
            <MainLayout hasSidebar={true}>
                <SectionTitleComponents title={getTitle()}>
                    <div className="flex items-center gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-2 bg-white dark:bg-gray-800 text-[#0f172a] dark:text-white border-gray-300 dark:border-gray-600"
                            onClick={() => setShowFilters(!showFilters)}
                            data-testid="button-filters"
                        >
                            <FilterIcon className="h-4 w-4" />
                            Filters
                        </Button>
                        {selectedCrewPoolPage === "crew-database" && (permissions.length === 0 || canView("Crew Database")) && (
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-2 bg-white dark:bg-gray-800 text-[#0f172a] dark:text-white border-gray-300 dark:border-gray-600"
                            onClick={openExportDialog}
                            disabled={!gridApi || isCrewLoading}
                            data-testid="button-export-crew"
                        >
                            <DownloadIcon className="h-4 w-4" />
                            Export
                        </Button>
                        )}
                        {selectedCrewPoolPage === "crew-database" && (permissions.length === 0 || canCreate("Crew Database")) && (
                        <>
                        <Button
                            variant="default"
                            size="sm"
                            className="h-8 text-xs bg-[#5dc86f] hover:bg-[#218838] text-white font-medium shadow-sm"
                            onClick={() => {
                                setSelectedCrewMember(null);
                                setIsCrewInfoFormOpen(true);
                            }}
                            data-testid="button-new-crew"
                        >
                            <PlusIcon className="h-3.5 w-3.5 mr-1.5" />
                            New Crew
                        </Button>
                        </>
                        )}

                    </div>
                </SectionTitleComponents>
                {renderContent()}
            </MainLayout>
            
            {/* Crew Info Form Dialog - V2 */}
            <CrewInfoForm_v2
                isOpen={isCrewInfoFormOpen}
                onClose={handleCloseCrewInfoForm}
                crewMember={selectedCrewMember}
                onCrewMemberChange={(newCrewMember) => setSelectedCrewMember(newCrewMember)}
                initialSection={deepLinkSection}
                highlightDocUuid={deepLinkDoc}
                highlightVisaUuid={deepLinkVisa}
            />

            <CrewExportDialog
                open={isExportOpen}
                onOpenChange={setIsExportOpen}
                crewRows={exportRows}
                rankOrder={rankOptions.map(o => o.value)}
                getVesselName={getVesselName}
            />


        </div>
    );
};
