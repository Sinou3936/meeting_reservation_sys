"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, children }: { href: "/" | "/chat" | "/my" | "/approvals"; children: React.ReactNode }) {
  const active = usePathname() === href;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-11 items-center border-b-2 px-2 sm:px-3 ${active ? "border-signal font-semibold" : "border-transparent text-muted hover:text-ink"}`}
    >
      {children}
    </Link>
  );
}
