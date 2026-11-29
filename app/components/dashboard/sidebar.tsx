"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/(app)/dashboard/actions";
import {
  IconConnect,
  IconDesk,
  IconLive,
  IconSettings,
  IconSignOut,
  IconStore,
} from "./icons";

const ITEMS = [
  { href: "/dashboard", label: "Desk", Icon: IconDesk },
  { href: "/live", label: "Live", Icon: IconLive },
  { href: "/link", label: "Connect", Icon: IconConnect },
  { href: "/marketplace", label: "Market", Icon: IconStore },
  { href: "/settings", label: "Settings", Icon: IconSettings },
];

/** Persistent left rail. Icon-only when narrow, labelled from `md` up. */
export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="sticky top-0 z-40 flex h-screen w-16 shrink-0 flex-col border-r border-neutral-200 bg-neutral-50 px-2 py-5 md:w-60 md:px-3">
      <Link href="/" className="mb-6 px-2 font-display text-lg font-semibold tracking-tight text-neutral-900">
        <span className="md:hidden">k</span>
        <span className="hidden md:inline">kivyr</span>
      </Link>

      <nav className="flex flex-1 flex-col gap-0.5">
        {ITEMS.map(({ href, label, Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 rounded-md px-2.5 py-2 text-sm transition-colors ${
                active
                  ? "bg-neutral-100 text-neutral-900"
                  : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
              }`}
            >
              <Icon className={`size-5 shrink-0 ${active ? "text-accent" : ""}`} />
              <span className="hidden md:inline">{label}</span>
            </Link>
          );
        })}
      </nav>

      <form action={signOut}>
        <button
          type="submit"
          className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-sm text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
        >
          <IconSignOut className="size-5 shrink-0" />
          <span className="hidden md:inline">Sign out</span>
        </button>
      </form>
    </aside>
  );
}
