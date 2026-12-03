import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { BASE, getJson } from "./SyncParts";

// The sync pages are separate pages (as in the Technical project); this bar moves between them.
// Provisioning is added here in its own phase. Fleet overview is for the office only.
export interface SyncNavItem {
  path: string;
  label: string;
  testId: string;
  officeOnly?: true;
}

export const SYNC_NAV_ITEMS: SyncNavItem[] = [
  { path: "/sync", label: "Dashboard", testId: "nav-sync-dashboard" },
  { path: "/sync/conflicts", label: "Conflict review", testId: "nav-sync-conflicts" },
  { path: "/sync/fleet", label: "Fleet overview", testId: "nav-sync-fleet", officeOnly: true },
  { path: "/sync/provisioning", label: "Provisioning", testId: "nav-sync-provisioning" },
];

// The items a role may see. While the role is not known yet, office-only items stay hidden.
export function navItemsFor(role: "ship" | "shore" | undefined): SyncNavItem[] {
  return SYNC_NAV_ITEMS.filter((i) => !i.officeOnly || role === "shore");
}

export function SyncSubNav() {
  const [location] = useLocation();
  // Same query as the dashboard, so the role is shared and fetched once.
  const status = useQuery<{ role: "ship" | "shore" }>({
    queryKey: [BASE, "/status"], queryFn: () => getJson<{ role: "ship" | "shore" }>("/status", {}), retry: false, refetchInterval: 60_000,
  });
  return (
    <nav className="flex flex-wrap gap-1 border-b" data-testid="sync-subnav" aria-label="Sync pages">
      {navItemsFor(status.data?.role).map((item) => {
        const active = location === item.path;
        return (
          <Link
            key={item.path} href={item.path} data-testid={item.testId} aria-current={active ? "page" : undefined}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${active ? "border-[#16569e] text-[#16569e]" : "border-transparent text-gray-600 hover:text-gray-900"}`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
