import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, UserCog } from "lucide-react";
import {
  DEV_BYPASS,
  applyDevPersona,
  getActiveDevPersona,
  getLastVesselId,
  type DevPersonaUser,
  type DevVessel,
} from "@/lib/devPersona";

const displayName = (user: DevPersonaUser) =>
  user.name?.trim() || `${user.firstname || ""} ${user.lastname || ""}`.trim() || "Unnamed user";
const isVesselUser = (user: DevPersonaUser) => ["ship", "vessel"].includes(user.userType?.trim().toLowerCase() || "");

export default function DevPersonaSwitcher() {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = getActiveDevPersona();
  useEffect(() => {
    const closeOnOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setIsOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  const { data: users, isLoading, isError, refetch } = useQuery<DevPersonaUser[]>({
    queryKey: ["/api/dev/personas"],
    enabled: DEV_BYPASS && isOpen,
    staleTime: 60_000,
  });
  const userList = users ?? [];
  const lastVesselId = getLastVesselId();
  const groups = useMemo(() => ({
    office: userList.filter(user => !isVesselUser(user)).sort((a, b) => displayName(a).localeCompare(displayName(b))),
    vessel: userList.filter(isVesselUser).sort((a, b) => displayName(a).localeCompare(displayName(b))),
  }), [userList]);
  const selected = (user: DevPersonaUser, vessel?: DevVessel) =>
    active?.masterUserId === user.masterUserId &&
    (isVesselUser(user) ? active.vessel?.vesselId === vessel?.vesselId : !active.vessel);
  const select = (user: DevPersonaUser, vessel?: DevVessel) => {
    if (!Number.isInteger(user.masterUserId) || user.masterUserId <= 0 || !user.userUuid) return;
    const assigned = user.myVessels ?? [];
    if (isVesselUser(user) && (!vessel || !assigned.some(item => item.vesselId === vessel.vesselId))) return;
    applyDevPersona({
      personaKey: `user-${user.masterUserId}`,
      masterUserId: user.masterUserId,
      userUuid: user.userUuid,
      name: user.name,
      firstname: user.firstname,
      lastname: user.lastname,
      designation: user.designation,
      role: user.role,
      roleId: user.roleId,
      userType: user.userType,
      myVessels: assigned,
      vessel,
    });
  };
  const sortedVessels = (user: DevPersonaUser) =>
    [...(user.myVessels ?? [])].sort((a, b) =>
      a.vesselId === lastVesselId ? -1 : b.vesselId === lastVesselId ? 1 : a.vessel.localeCompare(b.vessel),
    );
  const triggerLabel = active
    ? `${active.name || active.role}${active.vessel ? ` · ${active.vessel.vessel}` : ""}`
    : "Select test identity";
  if (!DEV_BYPASS) return null;
  const disabledChoice = (testId: string, label: string, reason: string) => (
    <span tabIndex={0} title={reason} aria-label={reason} className="group/disabled relative inline-flex rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700">
      <button type="button" disabled title={reason} className="cursor-not-allowed rounded border border-gray-200 bg-gray-100 px-2 py-1 text-left text-[10px] text-gray-500" data-testid={testId}>{label}</button>
      <span role="tooltip" className="pointer-events-none absolute bottom-full left-0 z-20 mb-1 hidden max-w-[220px] rounded bg-gray-900 px-2 py-1 text-[10px] leading-snug text-white shadow group-hover/disabled:block group-focus/disabled:block">{reason}</span>
    </span>
  );
  const renderGroup = (label: string, people: DevPersonaUser[], vesselGroup: boolean) => (
    <section aria-label={`${label} users`} className="border-t border-amber-200 first:border-0">
      <h3 className="sticky top-0 z-10 bg-amber-100 px-3 py-2 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-900">{label}</h3>
      {!people.length && <p className="px-3 py-3 text-xs text-amber-900/70">No {label.toLowerCase()} users available.</p>}
      {people.map(user => {
        const canIdentify = Number.isInteger(user.masterUserId) && user.masterUserId > 0 && !!user.userUuid;
        const vessels = sortedVessels(user);
        const reason = !canIdentify ? "Missing canonical user identity" : vesselGroup && !vessels.length ? "No vessel assigned to this user." : "";
        const personSelected = active?.masterUserId === user.masterUserId;
        return <article key={user.masterUserId} className="border-t border-amber-100 first:border-0">
          <div className="flex items-start gap-2 px-3 py-2.5">
            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center text-amber-800">
              {personSelected ? <Check size={14} aria-label="Current selection" /> : null}
            </span>
            <div className="min-w-0 flex-1">
              <div className={`truncate text-xs font-semibold ${reason ? "text-gray-500" : "text-gray-800"}`}>{displayName(user)}</div>
              <div className="mt-0.5 truncate text-[10px] text-gray-600">{user.role || "Role unavailable"} · {user.designation || "No designation"}</div>
              {vesselGroup ? (
                vessels.length ? <div className="mt-2 flex flex-wrap gap-1.5">
                  {vessels.map(vessel => {
                    const current = selected(user, vessel);
                    return canIdentify ? <button
                        type="button"
                        key={vessel.vesselId}
                        onClick={() => select(user, vessel)}
                        title={`Use ${displayName(user)} on ${vessel.vessel}`}
                        aria-pressed={current}
                        className={`rounded border px-2 py-1 text-[10px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700 ${current ? "border-amber-700 bg-amber-200 font-semibold text-amber-950" : "border-amber-200 bg-white text-gray-700 hover:bg-amber-100"}`}
                        data-testid={`button-vessel-${user.masterUserId}-${vessel.vesselId}`}
                      >{vessel.vessel}</button>
                      : <span key={vessel.vesselId}>{disabledChoice(`button-vessel-${user.masterUserId}-${vessel.vesselId}`, vessel.vessel, reason)}</span>;
                  })}
                </div> : <div className="mt-2">{disabledChoice(`button-master-user-${user.masterUserId}`, "No vessel assigned to this user", reason)}</div>
              ) : (
                reason ? disabledChoice(`button-master-user-${user.masterUserId}`, "Use this identity", reason) : <button
                  type="button"
                  onClick={() => select(user)}
                  title={`Use ${displayName(user)}`}
                  aria-pressed={selected(user)}
                  className="mt-2 rounded border border-amber-200 bg-white px-2 py-1 text-[10px] text-gray-700 hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-700"
                  data-testid={`button-master-user-${user.masterUserId}`}
                >Use this identity</button>
              )}
            </div>
          </div>
        </article>;
      })}
    </section>
  );

  return (
    <div className="relative flex items-center" ref={ref}>
      <button
        type="button"
        className="relative rounded-full p-2 text-gray-600 transition-colors hover:bg-gray-200 hover:text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600"
        onClick={() => setIsOpen(!isOpen)}
        data-testid="button-dev-persona"
        aria-label="Dev persona switcher"
        aria-expanded={isOpen}
        aria-haspopup="true"
        aria-controls="dev-persona-menu"
        title={`Logged in as: ${triggerLabel} (development only)`}
      >
        <UserCog size={22} />
        {active && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500" data-testid="indicator-dev-persona-active" />}
      </button>
      {isOpen && <div id="dev-persona-menu" className="absolute right-0 top-[44px] z-[200] w-[min(360px,calc(100vw-1.5rem))] overflow-hidden rounded-md border border-amber-300 bg-amber-50 text-gray-800 shadow-lg" data-testid="dropdown-dev-persona" role="region" aria-label="Development identity choices">
        <header className="border-b border-amber-300 bg-amber-100/80 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-amber-900">
            <span>Development persona</span><ChevronDown size={14} />
          </div>
          <p className="mt-1 text-[11px] leading-snug text-amber-950">Development only — actions are recorded as the selected user.</p>
        </header>
        <div className="max-h-[min(72vh,600px)] overflow-y-auto">
          {isLoading && <div className="space-y-2 px-3 py-4" aria-live="polite"><div className="h-3 w-2/3 animate-pulse rounded bg-amber-200" /><div className="h-3 w-4/5 animate-pulse rounded bg-amber-100" /><div className="sr-only">Loading test identities…</div></div>}
          {isError && <div className="px-3 py-3 text-xs text-red-800" role="alert">Test identities could not be loaded. <button type="button" className="font-semibold underline" onClick={() => void refetch()}>Retry</button></div>}
          {!isLoading && !isError && <>
            {renderGroup("Office", groups.office, false)}
            {renderGroup("Vessel", groups.vessel, true)}
          </>}
        </div>
      </div>}
    </div>
  );
}
