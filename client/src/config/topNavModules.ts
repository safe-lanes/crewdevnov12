/**
 * Single source of truth for top-level navigation module order.
 * Both the application top navigation bar (HeaderComponent) and the Access Control
 * grid read from this list so module ordering stays aligned automatically.
 */
export interface TopNavModuleDef {
  label: string;
  href: string;
  menuName: string;
}

export const TOP_NAV_MODULES: readonly TopNavModuleDef[] = [
  { label: "My Files", href: "/my-files", menuName: "My Files" },
  { label: "Dashboard", href: "/dashboard", menuName: "Dashboard" },
  { label: "Recruitment", href: "/recruitment", menuName: "Recruitment" },
  { label: "Crew Pool", href: "/crew-pool", menuName: "Crew Pool" },
  { label: "Vessel", href: "/vessel", menuName: "Vessel" },
  { label: "Rotation", href: "/rotation", menuName: "Rotation" },
  { label: "Promotions", href: "/promotions", menuName: "Promotions" },
  { label: "Appraisals", href: "/", menuName: "Crewing" },
  { label: "Drugs Alcohol", href: "/drugs-alcohol", menuName: "Drugs Alcohol" },
  { label: "Rest Hours", href: "/rest-hours", menuName: "Rest Hours" },
  { label: "Training & Ret.", href: "/training-retention", menuName: "Training & Ret." },
  { label: "Reports", href: "/reports", menuName: "Reports" },
  { label: "Account", href: "/accounts", menuName: "Account" },
  { label: "Admin", href: "/admin", menuName: "Admin" },
];
