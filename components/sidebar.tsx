"use client";

import Link from "@/components/link";
import { useState } from "react";
import { Avatar } from "./avatar";
import { Logo } from "./logo";
import { Icon, type IconName } from "./icons";

export type Role = "ADMIN" | "TECH" | "REQUESTER";
export type Counts = { overdue: number; mine: number; pendingRequests: number; lowStock: number; unread: number };
export type PageLink = { href: string; title: string };

type Badge = { count: number; tone: "red" | "amber"; title: string };
type NavItem = { href: string; label: string; icon: IconName; badge?: Badge; paths?: string[] };

export function navGroups(counts: Counts, role: Role): NavItem[][] {
  if (role === "REQUESTER") {
    return [
      [
        { href: "/", label: "Home", icon: "home" },
        { href: "/requests", label: "My requests", icon: "inbox" },
      ],
    ];
  }
  return [
    [
      { href: "/", label: "Dashboard", icon: "pie" },
      { href: "/work-orders", label: "Work orders", icon: "clipboard", badge: { count: counts.overdue, tone: "red", title: "overdue" }, paths: ["/work-orders", "/history"] },
      { href: "/requests", label: "Requests", icon: "inbox", badge: { count: counts.pendingRequests, tone: "amber", title: "waiting for review" } },
      { href: "/pm", label: "PM schedules", icon: "repeat", paths: ["/pm", "/tasks", "/checklists"] },
      { href: "/assets", label: "Equipment", icon: "cube", paths: ["/assets", "/locations"] },
      { href: "/parts", label: "Parts", icon: "box", badge: { count: counts.lowStock, tone: "amber", title: "low or out of stock" } },
      { href: "/contacts", label: "Contacts", icon: "phone" },
    ],
    [
      { href: "/reports", label: "Reports", icon: "chart" },
      ...(role === "ADMIN" ? [{ href: "/people", label: "People", icon: "users" as const }] : []),
    ],
  ];
}

const inSection = (item: NavItem, path: string) =>
  item.href === "/" ? path === "/" : (item.paths ?? [item.href]).some((p) => path === p || path.startsWith(`${p}/`));

/** The left sidebar: the sections, then favourites and recent pages, with you at the bottom. */
export function Sidebar({
  role,
  counts,
  pathname,
  favorites,
  recent,
  user,
  signOutAction,
  onClose,
}: {
  role: Role;
  counts: Counts;
  pathname: string;
  favorites: PageLink[];
  recent: PageLink[];
  user: { id: string; name: string; email: string };
  signOutAction: () => Promise<void>;
  /** Shown in the phone drawer. */
  onClose?: () => void;
}) {
  const groups = navGroups(counts, role);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-4 pt-5 pb-4">
        <Link href="/" className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-sm font-medium text-ink">
          <Logo />
          <span className="truncate">PM System</span>
        </Link>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close menu" className="btn-ghost">
            <Icon name="close" />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-4 pb-4" aria-label="Main">
        <div className="space-y-5" data-tour="nav">
          {groups.map((items) => (
            <ul key={items[0].href} className="space-y-0.5">
              {items.map((item) => {
                const here = inSection(item, pathname);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={here ? "page" : undefined}
                      className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors max-md:min-h-11 pointer-coarse:min-h-11 ${here ? "bg-accent-200/70 font-medium text-accent-800" : "text-ink hover:bg-neutral-900/5 active:bg-neutral-900/10"}`}
                    >
                      <Icon name={item.icon} />
                      <span className="flex-1 truncate">{item.label}</span>
                      {item.badge && item.badge.count > 0 && (
                        <span
                          title={`${item.badge.count} ${item.badge.title}`}
                          className={`min-w-5 rounded-md px-1.5 text-center text-xs leading-5 font-medium ${
                            item.badge.tone === "red" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {item.badge.count}
                          <span className="sr-only"> {item.badge.title}</span>
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ))}
        </div>
        {role !== "REQUESTER" && <QuickLinks favorites={favorites} recent={recent} />}
      </nav>

      <div className="flex items-center gap-2 border-t border-neutral-200 px-5 py-4">
        <Avatar name={user.name} seed={user.id} className="size-7 text-[11px]" />
        <Link href="/account" onClick={onClose} className="min-w-0 flex-1 rounded-md text-sm hover:text-accent-800" title="Your account and password">
          <div className="truncate text-ink">{user.name}</div>
          <div className="truncate text-xs text-neutral-500" title={user.email}>
            {user.email}
          </div>
        </Link>
        <form action={signOutAction}>
          <button type="submit" className="btn-ghost text-neutral-500" aria-label="Sign out" title="Sign out">
            <Icon name="logout" className="size-[18px]" />
          </button>
        </form>
      </div>
    </div>
  );
}

/** "Favorites · Recent": pages you starred, and the records you opened last. */
function QuickLinks({ favorites, recent }: { favorites: PageLink[]; recent: PageLink[] }) {
  const [tab, setTab] = useState<"favorites" | "recent">("favorites");
  const list = tab === "favorites" ? favorites : recent;
  return (
    <div data-tour="quick" className="border-t border-neutral-200 pt-4">
      <div className="mb-1 flex gap-4 px-2 text-sm" role="tablist" aria-label="Quick links">
        {(["favorites", "recent"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className="tab"
          >
            {t === "favorites" ? "Favorites" : "Recent"}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="px-2 py-1 text-xs text-neutral-500">
          {tab === "favorites" ? "Use the star at the top of a page to keep it here." : "Work orders and equipment you open show up here."}
        </p>
      ) : (
        <ul className="space-y-0.5" role="tabpanel">
          {list.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink transition-colors max-md:min-h-11 pointer-coarse:min-h-11 hover:bg-neutral-900/5 active:bg-neutral-900/10" title={l.title}>
                <span className="size-1.5 shrink-0 rounded-full bg-neutral-300" aria-hidden="true" />
                <span className="truncate">{l.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
