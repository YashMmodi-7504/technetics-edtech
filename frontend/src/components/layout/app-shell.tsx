"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Check, ChevronDown, Lock, LogOut, Menu, Settings } from "lucide-react";
import { cn } from "cn";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { HeaderBrand, SidebarBrand } from "@/components/shared/brand";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { MeOut } from "@/lib/api/types";
import { humanize } from "@/lib/format";
import { useSignOut } from "@/lib/hooks/use-sign-out";
import type { Portal } from "@/lib/routes";
import { PORTAL_META, useNavSections, type NavSection } from "./nav";

/** `touch`: the mobile drawer uses 44 px rows (comfortable tap targets); the desktop sidebar keeps 40 px. */
function SidebarNav({ sections, onNavigate, touch = false }: { sections: NavSection[]; onNavigate?: () => void; touch?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1 px-3 py-4">
      {sections.map((section, si) => (
        <div key={si} className={cn("space-y-1", si > 0 && "mt-3 border-t border-border/70 pt-4")}>
          {section.heading ? (
            <p className="text-eyebrow px-3 pb-1 text-text-subtle">{section.heading}</p>
          ) : null}
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;
              const link = (
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    touch ? "min-h-11" : "min-h-10",
                    "group relative flex items-center gap-3 rounded-[10px] px-3 py-2 text-[13.5px] font-medium text-foreground/75 transition-colors duration-150 hover:bg-surface-subtle hover:text-foreground",
                    active && "bg-primary-soft/60 font-semibold text-primary hover:bg-primary-soft/60 hover:text-primary",
                  )}
                >
                  {active ? <span aria-hidden="true" className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-primary" /> : null}
                  <Icon
                    aria-hidden="true"
                    className={cn("size-[18px] shrink-0 transition-colors", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")}
                  />
                  <span className="flex-1">{item.label}</span>
                  {item.done && !item.locked ? (
                    <>
                      <span className="flex size-4 items-center justify-center rounded-full bg-mint text-mint-strong">
                        <Check aria-hidden="true" className="size-3" strokeWidth={3} />
                      </span>
                      <span className="sr-only">(completed)</span>
                    </>
                  ) : null}
                  {item.locked ? (
                    <>
                      <Lock aria-hidden="true" className="size-3.5 text-muted-foreground" />
                      <span className="sr-only">(locked{item.lockedReason ? `: ${item.lockedReason}` : ""})</span>
                    </>
                  ) : null}
                  {item.count ? (
                    <span className="rounded-full bg-primary px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white">
                      {item.count}
                      <span className="sr-only"> pending</span>
                    </span>
                  ) : null}
                </Link>
              );
              return (
                <li key={item.href}>
                  {item.locked && item.lockedReason ? (
                    <Tooltip>
                      <TooltipTrigger asChild>{link}</TooltipTrigger>
                      <TooltipContent side="right">{item.lockedReason}</TooltipContent>
                    </Tooltip>
                  ) : (
                    link
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Brand({ portal }: { portal: Portal }) {
  return <SidebarBrand portalName={PORTAL_META[portal].name} />;
}

export function UserAvatar({ name, size = "sm" }: { name: string; size?: "sm" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-soft to-surface-tint font-semibold text-primary ring-1 ring-primary/15",
        size === "lg" ? "size-11 text-sm" : "size-8 text-xs",
      )}
    >
      {initials(name)}
    </span>
  );
}

/** Account menu: who is signed in, a link to Settings, and a clearly separated, confirmed sign-out. */
function UserMenu({ me, portal }: { me: MeOut; portal: Portal }) {
  const { signOut, pending } = useSignOut();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const RoleIcon = PORTAL_META[portal].icon;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="group h-11 gap-2.5 rounded-full py-1 pr-2.5 pl-1 hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-primary/40 data-[state=open]:bg-surface-subtle sm:pr-3"
            aria-label={`Account menu for ${me.full_name}`}
          >
            <UserAvatar name={me.full_name} />
            <span className="hidden min-w-0 flex-col items-start text-left leading-tight sm:flex">
              <span className="max-w-40 truncate text-sm font-semibold text-foreground">{me.full_name}</span>
              <span className="text-[11px] font-medium text-muted-foreground">{humanize(me.role)}</span>
            </span>
            <ChevronDown
              aria-hidden="true"
              className="size-4 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180"
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="w-[min(18rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-border/80 p-0 shadow-[0_16px_40px_-12px_rgba(11,27,52,0.22)] ring-0"
        >
          <DropdownMenuLabel className="flex items-center gap-3 bg-gradient-to-br from-surface-tint to-white px-4 py-4 font-normal">
            <UserAvatar name={me.full_name} size="lg" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-foreground" title={me.full_name}>
                {me.full_name}
              </span>
              <span className="block truncate text-xs text-muted-foreground" title={me.email}>
                {me.email}
              </span>
              <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-primary/20 bg-white px-2 py-0.5 text-[11px] font-semibold text-primary">
                <RoleIcon aria-hidden="true" className="size-3" />
                {humanize(me.role)}
              </span>
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator className="m-0" />
          <div className="p-1.5">
            <DropdownMenuItem asChild className="min-h-10 gap-2.5 rounded-lg px-2.5 text-[13.5px] font-medium focus:bg-surface-tint focus:text-primary">
              <Link href={`/${portal}/settings`}>
                <Settings aria-hidden="true" className="text-muted-foreground" /> Account settings
              </Link>
            </DropdownMenuItem>
          </div>
          <DropdownMenuSeparator className="m-0" />
          <div className="p-1.5">
            <DropdownMenuItem
              variant="destructive"
              className="min-h-10 gap-2.5 rounded-lg px-2.5 text-[13.5px] font-medium"
              disabled={pending}
              onSelect={() => setConfirmOpen(true)}
            >
              <LogOut aria-hidden="true" /> {pending ? "Signing out…" : "Sign out"}
            </DropdownMenuItem>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Sign out of Technetics?"
        description={<p>You&apos;ll be signed out on this device. Your profile and progress stay saved.</p>}
        confirmLabel="Sign out"
        destructive
        pending={pending}
        onConfirm={signOut}
      />
    </>
  );
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      // Letters and digits only, so a name like "[TEST] Asha" gives "TA", never "[A".
      .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?"
  );
}

/**
 * `me` is null while `GET /me` is still loading: the shell and the page still render (so the page is
 * part of the static shell and navigations into it can be instant); the account menu and the
 * notification bell appear once the signed-in user is known.
 */
export function AppShell({ portal, me, children }: { portal: Portal; me: MeOut | null; children: ReactNode }) {
  const sections = useNavSections(portal, me);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-surface-subtle">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r bg-sidebar shadow-[1px_0_0_rgba(12,26,51,0.02)] lg:flex">
        <Brand portal={portal} />
        <div className="flex-1 overflow-y-auto">
          <SidebarNav sections={sections} />
        </div>
      </aside>
      {/* The Sheet root also wraps the header, so the menu button is its SheetTrigger: focus returns to it
          when the drawer closes (Escape, the close button or a link). */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 bg-sidebar p-0">
          <SheetHeader className="p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <Brand portal={portal} />
          </SheetHeader>
          {/* min-h-0 + flex-1: the list scrolls inside the drawer on short screens (it is a flex child). */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <SidebarNav sections={sections} onNavigate={() => setMobileOpen(false)} touch />
          </div>
        </SheetContent>
        <div className="lg:pl-64">
          <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b bg-white/95 px-3 backdrop-blur sm:px-6">
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="max-lg:size-11 lg:hidden" aria-label="Open navigation">
                <Menu aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <div className="min-w-0 lg:hidden">
              <HeaderBrand />
            </div>
            <div className="flex-1" />
            {me && portal === "student" ? <NotificationBell /> : null}
            {me ? (
              <UserMenu me={me} portal={portal} />
            ) : (
              <span aria-hidden="true" className="mx-2 size-8 animate-pulse rounded-full bg-surface-subtle" />
            )}
          </header>
          <main id="main" className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            {children}
          </main>
        </div>
      </Sheet>
    </div>
  );
}
