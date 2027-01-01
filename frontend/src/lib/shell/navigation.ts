import {
  Activity,
  BellRing,
  Bot,
  LayoutDashboard,
  Scale,
  ScrollText,
  ShieldAlert,
  Users,
  Wrench,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { can, type OperatorRole } from "@/lib/auth/roles";

/** Sidebar sections, in display order. */
export const NAV_GROUPS = [
  { id: "monitor", label: "Monitor" },
  { id: "respond", label: "Respond" },
  { id: "configure", label: "Configure" },
  { id: "demo", label: "Demo" },
  { id: "settings", label: "Settings" },
] as const;

export type NavGroupId = (typeof NAV_GROUPS)[number]["id"];

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  group: NavGroupId;
}

/**
 * The single source of truth for console navigation: the sidebar, the mobile menu, breadcrumbs and
 * the command palette all derive from it. Every entry is a real, routable page. Nothing is shown as
 * "planned".
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { label: "Overview", href: "/", icon: LayoutDashboard, group: "monitor" },
  { label: "Activity", href: "/activity", icon: Activity, group: "monitor" },
  { label: "Reviews", href: "/reviews", icon: ShieldAlert, group: "respond" },
  { label: "Agents", href: "/agents", icon: Bot, group: "configure" },
  { label: "Tools", href: "/tools", icon: Wrench, group: "configure" },
  { label: "Policies", href: "/policies", icon: Scale, group: "configure" },
  { label: "Pipelines", href: "/pipeline", icon: Workflow, group: "demo" },
];

/** Settings pages (Phase L1). ADMIN only: they are left out of the navigation for other roles. */
export const SETTINGS_NAV_ITEMS: readonly NavItem[] = [
  { label: "Users", href: "/settings/users", icon: Users, group: "settings" },
  { label: "Alerts", href: "/settings/alerts", icon: BellRing, group: "settings" },
  { label: "Admin log", href: "/settings/admin-log", icon: ScrollText, group: "settings" },
];

/** Every page the console has, for breadcrumbs. */
const ALL_NAV_ITEMS: readonly NavItem[] = [...NAV_ITEMS, ...SETTINGS_NAV_ITEMS];

/** The navigation a role sees: every console page, plus Settings for ADMIN (and the admin key). */
export function navItemsForRole(role: OperatorRole | null): NavItem[] {
  return can(role, "manage") ? [...NAV_ITEMS, ...SETTINGS_NAV_ITEMS] : [...NAV_ITEMS];
}

export interface NavSection {
  id: NavGroupId;
  label: string;
  items: NavItem[];
}

/**
 * NAV_ITEMS arranged by NAV_GROUPS, keeping item order within a group. Groups with no items are
 * omitted, so an empty heading is never rendered.
 */
export function navSections(items: readonly NavItem[] = NAV_ITEMS): NavSection[] {
  return NAV_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    items: items.filter((item) => item.group === group.id),
  })).filter((section) => section.items.length > 0);
}

/** Short text for a count badge: nothing for zero or invalid counts, "99+" above 99. */
export function badgeCountLabel(count: number | undefined): string | null {
  if (count === undefined || !Number.isFinite(count) || count <= 0) return null;
  return count > 99 ? "99+" : String(Math.trunc(count));
}

/** "/" is active only on the overview itself; other items match their own path and sub-paths. */
export function isNavActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export interface Crumb {
  label: string;
  href?: string;
}

/** Breadcrumb trail for the header. Unknown paths fall back to the console root only. */
export function breadcrumbsFor(pathname: string): Crumb[] {
  const current = ALL_NAV_ITEMS.find((item) => isNavActive(pathname, item.href));
  if (!current || current.href === "/") {
    return [{ label: "Console" }, { label: current?.label ?? "Overview" }];
  }
  if (current.group === "settings") {
    return [{ label: "Console", href: "/" }, { label: "Settings" }, { label: current.label }];
  }
  return [{ label: "Console", href: "/" }, { label: current.label }];
}
