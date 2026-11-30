import { useState, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronRight, UserCog } from "lucide-react";
import {
  DEV_BYPASS,
  applyDevPersona,
  getActiveDevPersona,
  getDevPersonaMasterUserId,
  getLastVesselId,
  type DevPersonaUser,
  type DevVessel,
} from "@/lib/devPersona";

type PersonaGroup = "office" | "vessel";

// Persona definitions. `roleName` must match `assignedRole` in the
// access-control roles master — ruids are resolved at runtime, never
// hardcoded, and never substituted: if the role name is not found, the
// persona is disabled with a warning (fail-loud).
const PERSONAS: Array<{
  key: string;
  label: string;
  roleName: string;
  ship: boolean;
  group?: PersonaGroup;
}> = [
  { key: "sail-admin", label: "Sail Admin", roleName: "Sail Admin", ship: false },
  { key: "admin", label: "Admin", roleName: "Admin", ship: false },
  { key: "user", label: "User", roleName: "User", ship: false },
  { key: "crewing-executive", label: "Crewing Executive", roleName: "Crewing Executive", ship: false, group: "office" },
  { key: "crewing-manager", label: "Crewing Manager", roleName: "Crewing Manager", ship: false, group: "office" },
  { key: "dpa", label: "DPA", roleName: "DPA", ship: false, group: "office" },
  { key: "marine-superintendent", label: "Marine Superintendent", roleName: "Marine Superintendent", ship: false, group: "office" },
  { key: "technical-superintendent", label: "Technical Superintendent", roleName: "Technical Superintendent", ship: false, group: "office" },
  { key: "vessel-admin", label: "Vessel Admin", roleName: "Vessel Admin", ship: true, group: "vessel" },
  { key: "vessel-user", label: "Vessel User", roleName: "Vessel User", ship: true, group: "vessel" },
];

export default function DevPersonaSwitcher() {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const active = getActiveDevPersona();

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const {
    data: users,
    isLoading: usersLoading,
    isError: usersError,
    refetch: refetchUsers,
  } = useQuery<DevPersonaUser[]>({
    queryKey: ["/api/dev/personas"],
    enabled: DEV_BYPASS && isOpen,
    staleTime: 60 * 1000,
  });

  if (!DEV_BYPASS) return null;

  const userList = users ?? [];
  const findUser = (masterUserId: number | undefined, roleName?: string) =>
    masterUserId
      ? userList.find(
          (user) =>
            user.masterUserId === masterUserId &&
            (!roleName || user.role === roleName),
        )
      : undefined;

  const selectPersona = (persona: (typeof PERSONAS)[number], vessel?: DevVessel) => {
    const masterUserId = getDevPersonaMasterUserId(persona.key);
    const user = findUser(masterUserId, persona.roleName);
    if (!user) return;
    const assignedVessels = user.myVessels ?? [];
    if (vessel && !assignedVessels.some((assigned) => assigned.vesselId === vessel.vesselId)) return;
    applyDevPersona({
      personaKey: persona.key,
      masterUserId: user.masterUserId,
      userUuid: user.userUuid,
      name: user.name,
      firstname: user.firstname,
      lastname: user.lastname,
      designation: user.designation,
      role: user.role,
      roleId: user.roleId,
      userType: user.userType,
      myVessels: assignedVessels,
      vessel,
    });
  };

  const selectUser = (user: DevPersonaUser) => {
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
      myVessels: user.myVessels,
    });
  };
  const selectUserWithVessel = (user: DevPersonaUser, vessel: DevVessel) => {
    if (!(user.myVessels ?? []).some((assigned) => assigned.vesselId === vessel.vesselId)) return;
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
      myVessels: user.myVessels ?? [],
      vessel,
    });
  };

  const lastVesselId = getLastVesselId();
  const sortedVessels = (user: DevPersonaUser) =>
    [...(user.myVessels ?? [])].sort((a, b) =>
      a.vesselId === lastVesselId ? -1 : b.vesselId === lastVesselId ? 1 : 0,
    );
  const isShipUser = (user: DevPersonaUser) => user.userType.trim().toLowerCase() === "ship";

  const triggerLabel = active
    ? `${active.name || active.role}${active.vessel ? ` · ${active.vessel.vessel}` : ""}`
    : "Sail Admin";
  const officePersonas = PERSONAS.filter((persona) => persona.group === "office");
  const directPersonas = PERSONAS.filter((persona) => !persona.group);
  const roleGroups = Object.entries(
    userList.reduce<Record<string, DevPersonaUser[]>>((groups, user) => {
      (groups[user.role] ??= []).push(user);
      return groups;
    }, {}),
  ).sort(([a], [b]) => a.localeCompare(b));
  const isSelected = (masterUserId: number) => active?.masterUserId === masterUserId;
  const personaUser = (persona: (typeof PERSONAS)[number]) =>
    findUser(getDevPersonaMasterUserId(persona.key), persona.roleName);

  return (
    <div className="relative flex items-center" ref={ref}>
      <button
        className="relative p-2 text-gray-600 hover:text-gray-900 focus:outline-none rounded-full hover:bg-gray-200 transition-colors"
        onClick={() => setIsOpen(!isOpen)}
        data-testid="button-dev-persona"
        aria-label="Dev persona switcher"
        aria-expanded={isOpen}
        aria-haspopup="true"
        aria-controls="dev-persona-menu"
        title={`Logged in as: ${triggerLabel} (dev)`}
      >
        <UserCog size={22} />
        {active && (
          <span
            className="absolute top-1.5 right-1.5 w-2 h-2 bg-amber-500 rounded-full"
            data-testid="indicator-dev-persona-active"
          />
        )}
      </button>

      {isOpen && (
        <div
          id="dev-persona-menu"
          className="absolute right-0 top-[44px] z-[200] w-[min(340px,calc(100vw-1.5rem))] overflow-hidden rounded-md border border-amber-200 bg-amber-50 text-gray-800 shadow-lg"
          data-testid="dropdown-dev-persona"
          role="region"
          aria-label="Development persona choices"
        >
          <div className="border-b border-amber-200 bg-amber-100/80 px-3 py-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
              Dev persona · bypass mode
            </div>
            <p className="mt-1 text-[11px] leading-snug text-amber-900">
              Development only — actions are recorded as the selected user.
            </p>
          </div>
          <div className="max-h-[min(70vh,560px)] overflow-y-auto py-1">
            <div className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-amber-800">
              Role shortcuts
            </div>
            {directPersonas.map((persona) => {
              const user = personaUser(persona);
              const fixtureMissing = !getDevPersonaMasterUserId(persona.key);
              const roleMismatch = !fixtureMissing && !usersLoading && !usersError && !user;
              const loading = usersLoading;
              return (
                <button
                  key={persona.key}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
                  onClick={() => selectPersona(persona)}
                  disabled={!user || loading}
                  aria-pressed={!!user && isSelected(user.masterUserId)}
                  data-testid={`button-persona-${persona.key}`}
                >
                  {user && isSelected(user.masterUserId) ? <Check size={14} className="text-amber-700" /> : <span className="w-[14px]" />}
                  <span className="flex min-w-0 flex-col items-start">
                    <span>{persona.label}</span>
                    {loading && <span className="text-[10px] text-gray-500">Loading matching master user…</span>}
                    {fixtureMissing && <span className="text-[10px] text-red-700">No master user configured</span>}
                    {roleMismatch && <span className="text-[10px] text-red-700">Matching role user not found</span>}
                  </span>
                </button>
              );
            })}

            <details className="group border-t border-amber-200">
              <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-medium hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600 [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2">
                  {officePersonas.some((persona) => {
                    const user = personaUser(persona);
                    return !!user && isSelected(user.masterUserId);
                  }) ? <Check size={14} className="text-amber-700" /> : <span className="w-[14px]" />}
                  Office quick choices
                </span>
                <ChevronRight size={14} className="transition-transform group-open:rotate-90" />
              </summary>
              <div className="border-l-2 border-amber-300 ml-4">
                {officePersonas.map((persona) => {
                  const user = personaUser(persona);
                  return (
                    <button
                      key={persona.key}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600 disabled:opacity-50"
                      onClick={() => selectPersona(persona)}
                      disabled={!user || usersLoading}
                      aria-pressed={!!user && isSelected(user.masterUserId)}
                      data-testid={`button-persona-${persona.key}`}
                    >
                      {user && isSelected(user.masterUserId) ? <Check size={12} className="text-amber-700" /> : <span className="w-3" />}
                      <span>{persona.label}</span>
                      {!usersLoading && !user && <span className="text-[10px] text-red-700">matching master user unavailable</span>}
                    </button>
                  );
                })}
              </div>
            </details>

            <details className="group border-t border-amber-200">
              <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-medium hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600 [&::-webkit-details-marker]:hidden">
                <span>Vessel quick choices</span>
                <ChevronRight size={14} className="transition-transform group-open:rotate-90" />
              </summary>
              {PERSONAS.filter((persona) => persona.group === "vessel").map((persona) => {
                const user = personaUser(persona);
                const assignedVessels = user ? sortedVessels(user) : [];
                const unassigned = !!user && assignedVessels.length === 0;
                return (
                  <details key={persona.key} className="group/role border-t border-amber-100">
                    <summary title={unassigned ? "No vessel assigned to this user." : undefined} className="flex cursor-pointer list-none items-center justify-between px-4 py-2 text-xs hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600 [&::-webkit-details-marker]:hidden">
                      <span className="flex items-center gap-2">
                        {user && isSelected(user.masterUserId) ? <Check size={12} className="text-amber-700" /> : <span className="w-3" />}
                        {persona.label}
                        {!usersLoading && !user && <span className="text-[10px] text-red-700">user unavailable</span>}
                      </span>
                      <ChevronRight size={12} className="transition-transform group-open/role:rotate-90" />
                    </summary>
                    {user && (
                      <div className="border-l-2 border-amber-300 ml-6" data-testid={`list-vessels-${persona.key}`}>
                        {unassigned && (
                          <button
                            type="button"
                            disabled
                            title="No vessel assigned to this user."
                            className="w-full cursor-not-allowed px-3 py-2 text-left text-xs text-gray-500"
                          >
                            No vessel assigned to this user
                          </button>
                        )}
                        {assignedVessels.map((v) => {
                          const selected = isSelected(user.masterUserId) && active?.vessel?.vesselId === v.vesselId;
                          return (
                            <button
                              key={v.vesselId}
                              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600"
                              onClick={() => selectPersona(persona, v)}
                              aria-pressed={selected}
                              data-testid={`button-vessel-${v.vesselId}`}
                            >
                              {selected ? <Check size={12} className="text-amber-700" /> : <span className="w-3" />}
                              {v.vessel}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </details>
                );
              })}
              {userList.filter(isShipUser).map((user) => {
                const assignedVessels = sortedVessels(user);
                const userLabel = user.name || `${user.firstname} ${user.lastname}`.trim() || user.role;
                const unassigned = assignedVessels.length === 0;
                return (
                  <details key={`ship-user-${user.masterUserId}`} className="group/ship-user border-t border-amber-100">
                    <summary title={unassigned ? "No vessel assigned to this user." : undefined} className="flex cursor-pointer list-none items-center justify-between px-4 py-2 text-xs hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600 [&::-webkit-details-marker]:hidden">
                      <span className="min-w-0 truncate">
                        {userLabel}
                        <span className="ml-1 text-[10px] text-gray-500">· {user.role}</span>
                      </span>
                      <ChevronRight size={12} className="shrink-0 transition-transform group-open/ship-user:rotate-90" />
                    </summary>
                    <div className="border-l-2 border-amber-300 ml-6" data-testid={`list-vessels-user-${user.masterUserId}`}>
                      {unassigned ? (
                        <button
                          type="button"
                          disabled
                          title="No vessel assigned to this user."
                          className="w-full cursor-not-allowed px-3 py-2 text-left text-xs text-gray-500"
                          data-testid={`button-unassigned-ship-user-${user.masterUserId}`}
                        >
                          No vessel assigned to this user
                        </button>
                      ) : assignedVessels.map((vessel) => {
                        const selected = isSelected(user.masterUserId) && active?.vessel?.vesselId === vessel.vesselId;
                        return (
                          <button
                            key={vessel.vesselId}
                            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600"
                            onClick={() => selectUserWithVessel(user, vessel)}
                            aria-pressed={selected}
                            data-testid={`button-vessel-${user.masterUserId}-${vessel.vesselId}`}
                          >
                            {selected ? <Check size={12} className="text-amber-700" /> : <span className="w-3" />}
                            {vessel.vessel}
                          </button>
                        );
                      })}
                    </div>
                  </details>
                );
              })}
            </details>

            <details className="group border-t border-amber-200" open>
              <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-medium hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600 [&::-webkit-details-marker]:hidden">
                <span>All master users</span>
                <ChevronRight size={14} className="transition-transform group-open:rotate-90" />
              </summary>
              <div className="border-t border-amber-100">
                {usersLoading && (
                  <div className="space-y-2 px-3 py-3" aria-live="polite">
                    <div className="h-2 w-2/3 animate-pulse rounded bg-amber-200" />
                    <div className="h-2 w-4/5 animate-pulse rounded bg-amber-100" />
                    <div className="h-2 w-1/2 animate-pulse rounded bg-amber-100" />
                    <span className="sr-only">Loading master users…</span>
                  </div>
                )}
                {usersError && (
                  <div className="px-3 py-3 text-xs text-red-700" role="alert">
                    Master users could not be loaded.
                    <button className="ml-1 font-medium underline" onClick={() => void refetchUsers()}>Retry</button>
                  </div>
                )}
                {!usersLoading && !usersError && userList.length === 0 && (
                  <div className="px-3 py-3 text-xs text-gray-600">No master users available.</div>
                )}
                {!usersLoading && !usersError && roleGroups.map(([role, roleUsers]) => (
                  <details key={role} className="group/actual border-t border-amber-100">
                    <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2 text-xs font-medium text-gray-700 hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600 [&::-webkit-details-marker]:hidden">
                      <span>{role} <span className="font-normal text-gray-500">({roleUsers.length})</span></span>
                      <ChevronRight size={12} className="transition-transform group-open/actual:rotate-90" />
                    </summary>
                    <div className="border-l-2 border-amber-300 ml-5">
                      {roleUsers.map((user) => {
                        const selected = isSelected(user.masterUserId);
                        return (
                          <button
                            key={user.masterUserId}
                            className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
                            onClick={() => selectUser(user)}
                            disabled={isShipUser(user) && (user.myVessels?.length ?? 0) === 0}
                            title={isShipUser(user) && (user.myVessels?.length ?? 0) === 0 ? "No vessel assigned to this user." : undefined}
                            aria-pressed={selected}
                            data-testid={`button-master-user-${user.masterUserId}`}
                          >
                            {selected ? <Check size={12} className="mt-0.5 shrink-0 text-amber-700" /> : <span className="mt-0.5 w-3 shrink-0" />}
                            <span className="min-w-0">
                              <span className="block truncate text-xs font-medium text-gray-800">{user.name || `${user.firstname} ${user.lastname}`.trim()}</span>
                              <span className="block truncate text-[10px] text-gray-500">{user.designation || "No designation"} · {user.userType}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </details>
                ))}
              </div>
            </details>
          </div>
        </div>
      )}
    </div>
  );
}
