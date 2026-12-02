import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format, isValid, parseISO } from "date-fns";
import { KeyRound, RefreshCw, Search as SearchIcon, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { usePermissions } from "@/contexts/PermissionsContext";
import { useCompanyRanks } from "@/hooks/useCompanyRanks";
import { useRankNormalization } from "@/hooks/useRankNormalization";
import {
  useCrewPoolsV2,
  useManningAgentsWithActiveCrewV2,
  useNationalitiesV2,
  useVesselsV2,
} from "@/hooks/v2/useMasterDataV2";
import { useCrewListV2 } from "@/modules/crew-pool/hooks/useCrewPoolV2";
import { buildCrewSailUserPayload, sailApi } from "@/lib/sailApi";
import type { CrewLoginStatus } from "@/types/sail";

/**
 * Admin > Crew Login (Common Login). Lists crew with their SAIL login state and
 * lets an admin send a temporary password. SAIL generates the password, emails
 * it and forces a change on next login; Crew never sees the password.
 */

const MENU_NAME = "Crew Login";
const CREW_EMAILS_KEY = "/api/v2/admin/crew-login/emails";
const LOGIN_STATUS_KEY = ["sail", "crew-login-status"];

type LoginState = "no-login" | "not-sent" | "pending-change" | "password-changed" | "unknown";

const LOGIN_STATE_LABEL: Record<LoginState, string> = {
  "no-login": "No SAIL Login",
  "not-sent": "Not Sent",
  "pending-change": "Sent - Change Pending",
  "password-changed": "Password Changed",
  unknown: "-",
};

const LOGIN_STATE_STYLE: Record<LoginState, string> = {
  "no-login": "bg-gray-100 text-gray-600",
  "not-sent": "bg-amber-50 text-amber-700",
  "pending-change": "bg-blue-50 text-blue-700",
  "password-changed": "bg-green-50 text-green-700",
  unknown: "text-gray-400",
};

const EMPTY_FILTERS = {
  search: "",
  vessel: "",
  rank: "",
  nationality: "",
  status: "",
  pool: "",
  manningAgent: "",
  loginState: "",
};

function formatSentAt(value: string | null | undefined): string {
  if (!value) return "-";
  const date = parseISO(value);
  return isValid(date) ? format(date, "dd-MMM-yyyy HH:mm") : "-";
}

function getLoginState(status: CrewLoginStatus | undefined, statusLoaded: boolean): LoginState {
  if (!statusLoaded) return "unknown";
  if (!status) return "no-login";
  if (!status.mustChangePassword) return "password-changed";
  return status.tempPasswordSentAt ? "pending-change" : "not-sent";
}

export default function CrewLoginPage() {
  const { toast } = useToast();
  const { canEdit, permissions } = usePermissions();
  const canSend = permissions.length === 0 || canEdit(MENU_NAME);

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [target, setTarget] = useState<{ empNo: string; name: string; email: string } | null>(null);
  const [createTarget, setCreateTarget] = useState<{
    empNo: string;
    name: string;
    firstName: string;
    familyName: string;
    email: string;
    rank: string;
  } | null>(null);

  // Same data and filter sources as the Crew Pool list.
  const { data: rawCrew = [], isLoading: crewLoading, error: crewError } = useCrewListV2();
  const { normalizeRank } = useRankNormalization();
  const { rankOptions, isLoading: ranksLoading } = useCompanyRanks();
  const { data: nationalitiesData, isLoading: nationalitiesLoading } = useNationalitiesV2();
  const { data: vesselsData, isLoading: vesselsLoading } = useVesselsV2();
  const { data: crewPools = [], isLoading: poolsLoading } = useCrewPoolsV2();
  const { data: manningAgentsData } = useManningAgentsWithActiveCrewV2();

  // Emails and SAIL login status change outside this page (crew created or edited,
  // passwords changed in SAIL), so always reload them when the page opens instead
  // of using the app's 2-minute cache.
  const { data: crewEmails = [], isFetching: emailsFetching } = useQuery<Array<{ crewUuid: string; email: string | null }>>({
    queryKey: [CREW_EMAILS_KEY],
    queryFn: async () => (await apiRequest("GET", CREW_EMAILS_KEY)).json(),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const {
    data: loginStatuses = [],
    isSuccess: statusLoaded,
    isError: statusError,
    error: statusErrorDetail,
    isFetching: statusFetching,
  } = useQuery<CrewLoginStatus[]>({
    queryKey: LOGIN_STATUS_KEY,
    queryFn: () => sailApi.getCrewLoginStatuses(),
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: [CREW_EMAILS_KEY] });
    queryClient.invalidateQueries({ queryKey: LOGIN_STATUS_KEY });
    queryClient.invalidateQueries({ queryKey: ["/api/v2/crew-pool", "crew", "list"] });
  };
  const isRefreshing = emailsFetching || statusFetching;

  const nationalityOptions = useMemo(
    () =>
      Array.isArray(nationalitiesData)
        ? (nationalitiesData as any[]).map((n) => n.nationality || n.name).filter(Boolean).sort()
        : [],
    [nationalitiesData],
  );
  const vesselOptions = useMemo(
    () =>
      Array.isArray(vesselsData)
        ? (vesselsData as any[])
            .filter((v) => (v.vessel || v.name) && (v.vesselUuid || v.uuid || v.id))
            .map((v) => ({ id: v.vesselUuid || v.uuid || v.id, name: v.vessel || v.name }))
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    [vesselsData],
  );
  const manningAgentOptions = useMemo(
    () =>
      Array.isArray(manningAgentsData)
        ? ((manningAgentsData as any[]).filter((a) => a.name && !a.isDeleted).map((a) => a.name).sort() as string[])
        : [],
    [manningAgentsData],
  );

  const emailByCrew = useMemo(
    () => new Map(crewEmails.map((e) => [e.crewUuid, e.email])),
    [crewEmails],
  );
  const statusByEmpNo = useMemo(
    () => new Map(loginStatuses.map((s) => [String(s.crewID).trim().toUpperCase(), s])),
    [loginStatuses],
  );

  const rows = useMemo(
    () =>
      (rawCrew as any[]).map((crew) => {
        const empNo = String(crew.empNo || crew.employeeId || "").trim();
        const status = empNo ? statusByEmpNo.get(empNo.toUpperCase()) : undefined;
        return {
          crewUuid: crew.crewUuid as string,
          empNo,
          name: [crew.firstName, crew.middleName, crew.familyName].filter(Boolean).join(" "),
          firstName: String(crew.firstName || "").trim(),
          familyName: String(crew.familyName || "").trim(),
          rank: normalizeRank(crew.presentRank || "") || crew.presentRank || "",          vessel: crew.presentVesselName || "",
          nationality: crew.nationality || "",
          crewStatus: crew.status || "",
          nextAvailability: crew.nextAvailability,
          pool: crew.crewPool || crew.crew_pool || "",
          manningAgent: crew.manningAgent || "",
          email: emailByCrew.get(crew.crewUuid) || status?.email || "",
          sailEmail: status?.email || "",
          loginState: getLoginState(status, statusLoaded),
          sentAt: status?.tempPasswordSentAt ?? null,
        };
      }),
    [rawCrew, statusByEmpNo, emailByCrew, statusLoaded, normalizeRank],
  );

  const filteredRows = useMemo(() => {
    const search = filters.search.trim().toLowerCase();
    return rows.filter((row) => {
      if (
        search &&
        !row.name.toLowerCase().includes(search) &&
        !row.empNo.toLowerCase().includes(search) &&
        !row.email.toLowerCase().includes(search)
      )
        return false;
      if (filters.vessel && row.vessel !== filters.vessel) return false;
      if (filters.rank && row.rank !== filters.rank) return false;
      if (filters.nationality && row.nationality !== filters.nationality) return false;
      // Same status rule as Crew Pool: "Available" = has a next availability date.
      if (filters.status === "Available" && !row.nextAvailability) return false;
      if (filters.status && filters.status !== "Available" && row.crewStatus !== filters.status) return false;
      if (filters.pool && row.pool !== filters.pool) return false;
      if (filters.manningAgent && row.manningAgent !== filters.manningAgent) return false;
      if (filters.loginState && row.loginState !== filters.loginState) return false;
      return true;
    });
  }, [rows, filters]);

  const sendMutation = useMutation({
    mutationFn: (empNo: string) => sailApi.sendCrewTemporaryPassword(empNo),
    onSuccess: (result, empNo) => {
      toast({
        title: "Temporary Password Sent",
        description: result?.message || `Temporary password sent for ${empNo}.`,
      });
      queryClient.invalidateQueries({ queryKey: LOGIN_STATUS_KEY });
    },
    onError: (error) => {
      toast({
        title: "Temporary Password Not Sent",
        description: error instanceof Error ? error.message : "Failed to send temporary password",
        variant: "destructive",
      });
      queryClient.invalidateQueries({ queryKey: LOGIN_STATUS_KEY });
    },
    onSettled: () => setTarget(null),
  });

  // Crew that existed before Common Login (or whose SAIL creation failed) have no
  // SAIL user yet. Same payload as Crew Pool / Recruitment creation: empNo is the
  // username, Vessel user, role / designation from the Present Rank. No email is
  // sent - the admin sends the temporary password afterwards.
  const createMutation = useMutation({
    mutationFn: (t: NonNullable<typeof createTarget>) =>
      sailApi.createUser(
        buildCrewSailUserPayload({
          empNo: t.empNo,
          firstName: t.firstName,
          lastName: t.familyName,
          email: t.email,
          rankName: t.rank,
        }),
      ),
    onSuccess: (_user, t) => {
      toast({
        title: "SAIL Login Created",
        description: `Login created with username ${t.empNo}. Use Send Temporary Password to email the password.`,
      });
      queryClient.invalidateQueries({ queryKey: LOGIN_STATUS_KEY });
    },
    onError: (error) => {
      toast({
        title: "SAIL Login Not Created",
        description: error instanceof Error ? error.message : "Failed to create SAIL login",
        variant: "destructive",
      });
      queryClient.invalidateQueries({ queryKey: LOGIN_STATUS_KEY });
    },
    onSettled: () => setCreateTarget(null),
  });

  const setFilter = (key: keyof typeof EMPTY_FILTERS) => (value: string) =>
    setFilters((prev) => ({ ...prev, [key]: value }));

  const selectClass = "h-8 text-xs text-[#0f172a] placeholder:text-[#8899ae] w-full";

  return (
    <div>
      <div className="mb-4 p-3 md:p-4 pl-0 bg-[#f7fafc] rounded-lg">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative shrink-0 w-48">
            <Input
              placeholder="Search Name / Emp No / Email..."
              className="h-8 pl-10 text-xs font-normal text-[#0f172a] placeholder:text-[#8899ae] w-full"
              value={filters.search}
              onChange={(e) => setFilter("search")(e.target.value)}
              data-testid="input-crew-login-search"
            />
            <SearchIcon className="w-4 h-4 absolute left-3 top-2 text-[#8798ad]" />
          </div>

          <div className="shrink-0 w-[120px]">
            <Select value={filters.vessel} onValueChange={setFilter("vessel")}>
              <SelectTrigger className={selectClass} data-testid="select-crew-login-vessel">
                <SelectValue placeholder="Vessel" />
              </SelectTrigger>
              <SelectContent className="max-h-[200px]">
                {vesselsLoading ? (
                  <SelectItem value="loading" disabled>Loading vessels...</SelectItem>
                ) : (
                  vesselOptions.map((v) => (
                    <SelectItem key={v.id} value={v.name}>{v.name}</SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="shrink-0 w-[110px]">
            <Select value={filters.rank} onValueChange={setFilter("rank")}>
              <SelectTrigger className={selectClass} data-testid="select-crew-login-rank">
                <SelectValue placeholder="Rank" />
              </SelectTrigger>
              <SelectContent className="max-h-[200px]">
                {ranksLoading ? (
                  <SelectItem value="loading" disabled>Loading ranks...</SelectItem>
                ) : (
                  rankOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="shrink-0 w-[120px]">
            <Select value={filters.nationality} onValueChange={setFilter("nationality")}>
              <SelectTrigger className={selectClass} data-testid="select-crew-login-nationality">
                <SelectValue placeholder="Nationality" />
              </SelectTrigger>
              <SelectContent className="max-h-[200px]">
                {nationalitiesLoading ? (
                  <SelectItem value="loading" disabled>Loading...</SelectItem>
                ) : (
                  nationalityOptions.map((n: string) => (
                    <SelectItem key={n} value={n}>{n}</SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="shrink-0 w-[110px]">
            <Select value={filters.status} onValueChange={setFilter("status")}>
              <SelectTrigger className={selectClass} data-testid="select-crew-login-status">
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

          <div className="shrink-0 w-[110px]">
            <Select value={filters.pool} onValueChange={setFilter("pool")}>
              <SelectTrigger className={selectClass} data-testid="select-crew-login-pool">
                <SelectValue placeholder="Pool" />
              </SelectTrigger>
              <SelectContent className="max-h-[200px]">
                {poolsLoading ? (
                  <SelectItem value="loading" disabled>Loading...</SelectItem>
                ) : (
                  (crewPools as any[]).map((p) => (
                    <SelectItem key={p.id || p.name} value={p.name}>{p.name}</SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="shrink-0 w-[130px]">
            <Select value={filters.manningAgent} onValueChange={setFilter("manningAgent")}>
              <SelectTrigger className={selectClass} data-testid="select-crew-login-manning-agent">
                <SelectValue placeholder="Manning Agent" />
              </SelectTrigger>
              <SelectContent className="max-h-[200px]">
                {manningAgentOptions.map((a) => (
                  <SelectItem key={a} value={a}>{a}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="shrink-0 w-[150px]">
            <Select value={filters.loginState} onValueChange={setFilter("loginState")}>
              <SelectTrigger className={selectClass} data-testid="select-crew-login-state">
                <SelectValue placeholder="Login Status" />
              </SelectTrigger>
              <SelectContent>
                {(["not-sent", "pending-change", "password-changed", "no-login"] as LoginState[]).map((s) => (
                  <SelectItem key={s} value={s}>{LOGIN_STATE_LABEL[s]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button
            variant="outline"
            className="h-8 text-[#8798ad] text-[11px] border-[#e1e8ed] px-3 shrink-0"
            onClick={() => setFilters(EMPTY_FILTERS)}
            data-testid="button-crew-login-clear"
          >
            Clear
          </Button>
          <Button
            variant="outline"
            className="h-8 text-[#16569e] text-[11px] border-[#e1e8ed] px-3 shrink-0"
            onClick={refreshAll}
            disabled={isRefreshing}
            data-testid="button-crew-login-refresh"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1 ${isRefreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {statusError && (
        <div className="mb-2 rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" data-testid="text-crew-login-status-error">
          Could not load SAIL login status: {statusErrorDetail instanceof Error ? statusErrorDetail.message : "unknown error"}
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          <div className="h-[500px] overflow-y-auto">
            <Table>
              <TableHeader className="sticky top-0 z-10">
                <TableRow className="bg-[#52baf3] hover:bg-[#52baf3]">
                  <TableHead className="text-xs text-white">Emp No</TableHead>
                  <TableHead className="text-xs text-white">Name</TableHead>
                  <TableHead className="text-xs text-white">Rank</TableHead>
                  <TableHead className="text-xs text-white">Vessel</TableHead>
                  <TableHead className="text-xs text-white">Status</TableHead>
                  <TableHead className="text-xs text-white">Email</TableHead>
                  <TableHead className="text-xs text-white">Login Status</TableHead>
                  <TableHead className="text-xs text-white">Last Sent</TableHead>
                  <TableHead className="text-xs text-white w-[190px]">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {crewLoading ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center text-xs py-6">Loading...</TableCell>
                  </TableRow>
                ) : crewError ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center text-xs py-6 text-red-600" data-testid="text-crew-login-crew-error">
                      Could not load crew: {crewError instanceof Error ? crewError.message : "unknown error"}
                      <div className="text-gray-500 mt-1">Your role needs View access to Crew Database (Admin &gt; Access Control).</div>
                    </TableCell>
                  </TableRow>
                ) : filteredRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-center text-xs py-6" data-testid="text-no-crew-logins">
                      No crew found
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredRows.map((row) => {
                    const isNoLogin = row.loginState === "no-login";
                    const disabledReason =
                      statusLoaded && !row.sailEmail ? "No email. Add it in the crew profile (B2)." : "";
                    // List every missing field (not just the first) so the admin knows
                    // exactly what to complete in the crew profile.
                    const missingFields = [
                      !row.empNo && "Emp No",
                      !row.firstName && "First Name (B1)",
                      !row.rank && "Present Rank (B1)",
                      !row.email && "Email (B2)",
                    ].filter(Boolean) as string[];
                    const createDisabledReason = missingFields.length
                      ? `Missing: ${missingFields.join(", ")}`
                      : "";
                    return (
                      <TableRow key={row.crewUuid} data-testid={`row-crew-login-${row.empNo}`}>
                        <TableCell className="text-xs">{row.empNo || "-"}</TableCell>
                        <TableCell className="text-xs">{row.name || "-"}</TableCell>
                        <TableCell className="text-xs">{row.rank || "-"}</TableCell>
                        <TableCell className="text-xs">{row.vessel || "-"}</TableCell>
                        <TableCell className="text-xs">{row.crewStatus || "-"}</TableCell>
                        <TableCell className="text-xs">{row.email || "-"}</TableCell>
                        <TableCell className="text-xs">
                          <span className={`rounded px-2 py-0.5 text-[11px] ${LOGIN_STATE_STYLE[row.loginState]}`}>
                            {LOGIN_STATE_LABEL[row.loginState]}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs">{formatSentAt(row.sentAt)}</TableCell>
                        <TableCell>
                          {canSend && isNoLogin && (
                            <span title={createDisabledReason || undefined} className="inline-block">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px] border-[#16569e] text-[#16569e] hover:bg-[#eef5fc]"
                                disabled={!!createDisabledReason || createMutation.isPending}
                                onClick={() =>
                                  setCreateTarget({
                                    empNo: row.empNo,
                                    name: row.name,
                                    firstName: row.firstName,
                                    familyName: row.familyName,
                                    email: row.email,
                                    rank: row.rank,
                                  })
                                }
                                data-testid={`button-create-sail-login-${row.empNo}`}
                              >
                                <UserPlus className="h-3.5 w-3.5 mr-1" />
                                Create Login
                              </Button>
                              {createDisabledReason && (
                                <div className="mt-0.5 text-[10px] leading-tight text-red-500" data-testid={`text-create-login-reason-${row.empNo}`}>
                                  {createDisabledReason}
                                </div>
                              )}
                            </span>
                          )}
                          {canSend && !isNoLogin && (
                            // A disabled button gets no mouse events, so the hover text
                            // sits on the wrapper and the reason is also shown below.
                            <span title={disabledReason || undefined} className="inline-block">
                              <Button
                                size="sm"
                                className="h-7 text-[11px] bg-[#16569e] hover:bg-[#0d4a8f] text-white"
                                disabled={!row.empNo || !!disabledReason || sendMutation.isPending}
                                onClick={() => setTarget({ empNo: row.empNo, name: row.name, email: row.sailEmail || row.email })}
                                data-testid={`button-send-temp-password-${row.empNo}`}
                              >
                                <KeyRound className="h-3.5 w-3.5 mr-1" />
                                Send Temporary Password
                              </Button>
                              {disabledReason && (
                                <div className="mt-0.5 text-[10px] leading-tight text-red-500" data-testid={`text-send-temp-password-reason-${row.empNo}`}>
                                  {disabledReason}
                                </div>
                              )}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      <div className="mt-2 text-xs text-gray-500" data-testid="text-crew-login-count">
        {filteredRows.length} of {rows.length} crew
      </div>

      <AlertDialog open={!!target} onOpenChange={(open) => { if (!open && !sendMutation.isPending) setTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send Temporary Password</AlertDialogTitle>
            <AlertDialogDescription>
              A new temporary password will be emailed to {target?.name} ({target?.empNo}) at{" "}
              <strong>{target?.email}</strong>. Any current password stops working and the
              crew member must change it at the next login.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={sendMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={sendMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (target) sendMutation.mutate(target.empNo);
              }}
              data-testid="button-confirm-send-temp-password"
            >
              {sendMutation.isPending ? "Sending..." : "Send"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!createTarget} onOpenChange={(open) => { if (!open && !createMutation.isPending) setCreateTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Create SAIL Login</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <div>A SAIL login (Vessel user) will be created for {createTarget?.name}:</div>
                <div className="rounded bg-gray-50 px-3 py-2 text-xs text-gray-700 space-y-0.5">
                  <div>Username: <strong>{createTarget?.empNo}</strong></div>
                  <div>Email: <strong>{createTarget?.email}</strong></div>
                  <div>Role / Designation: <strong>{createTarget?.rank}</strong></div>
                </div>
                <div>No email is sent now. Use Send Temporary Password afterwards to email the login password.</div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={createMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={createMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (createTarget) createMutation.mutate(createTarget);
              }}
              data-testid="button-confirm-create-sail-login"
            >
              {createMutation.isPending ? "Creating..." : "Create"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
