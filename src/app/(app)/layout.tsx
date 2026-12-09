import { and, eq, gt, sql } from "drizzle-orm";
import { Bell, LogOut, Search } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { AppNav } from "@/components/app-nav";
import { MobileBar } from "@/components/mobile-bar";
import { MobileTabBar } from "@/components/mobile-tab-bar";
import { NeedsHumanAlert } from "@/components/needs-human-alert";
import { PwaUpdater } from "@/components/pwa";
import { Sidebar } from "@/components/sidebar";
import { LaunchSplash } from "@/components/launch-splash";
import { SplashScreen } from "@/components/splash-screen";
import { SIDEBAR_COOKIE } from "@/lib/sidebar-cookie";
import { LanguageIconButton, LanguageSwitch } from "@/components/language-switch";
import { ThemeIconButton, ThemeSwitch } from "@/components/theme-switch";
import { Avatar, LogoMark } from "@/components/ui";
import { logout } from "@/core/auth/actions";
import { requireUserAllowingPasswordChange } from "@/core/auth/dal";
import { db } from "@/db";
import { I18nProvider } from "@/lib/i18n/client";
import { getT } from "@/lib/i18n/server";
import { conversations } from "@/db/schema";
import { openOrderCount } from "@/core/orders/queries";

// Every page in this group requires a valid session. With Cache Components the session read
// must sit behind <Suspense>, so the guard wraps the whole shell.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <LaunchSplash />
      <Suspense fallback={<SplashScreen />}>
        <AuthShell>{children}</AuthShell>
      </Suspense>
    </>
  );
}

function Brand() {
  return (
    <span className="flex items-center gap-2.5 px-1">
      <LogoMark />
      <span className="text-[17px] font-bold tracking-tight">Saimum CRM</span>
    </span>
  );
}

async function AuthShell({ children }: { children: React.ReactNode }) {
  const user = await requireUserAllowingPasswordChange();
  const { locale, t } = await getT();
  // Whether the person shrank the side menu last time (kept in a cookie so there is no flash).
  const collapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed";

  // Open conversations with something unread: shown as a badge on the inbox link.
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(conversations)
    .where(and(eq(conversations.status, "open"), gt(conversations.unreadCount, 0)));

  // Unfinished orders (pending + in progress): a badge on the orders link.
  const ordersOpen = await openOrderCount(db);

  const userCard = (
    <div className="space-y-2.5 border-t border-border pt-3">
      {/* Who is signed in (opens the profile), with log out at the row's end. */}
      <div className="flex items-center gap-1 rounded-2xl bg-surface-2 p-1.5">
        <Link href="/settings/profile" title={t("আমার প্রোফাইল")} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-1 transition-colors hover:bg-surface">
          <Avatar name={user.name} size="sm" />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-semibold">{user.name}</span>
            <span className="block text-xs text-muted">{user.role === "admin" ? t("অ্যাডমিন") : t("এজেন্ট")}</span>
          </span>
        </Link>
        <form action={logout}>
          <button type="submit" aria-label={t("লগআউট")} title={t("লগআউট")} className="inline-flex size-10 items-center justify-center rounded-xl text-muted transition-colors hover:bg-danger-soft hover:text-danger">
            <LogOut aria-hidden className="size-[18px]" />
          </button>
        </form>
      </div>
      <div className="flex gap-2">
        <LanguageSwitch compact className="flex-1" />
        <ThemeSwitch compact className="flex-1" />
      </div>
    </div>
  );

  return (
    <I18nProvider locale={locale}>
    {/* Side insets: viewport-fit=cover lets the page run under a landscape notch.
        Pinned to the screen (fixed, not h-dvh): the document itself never scrolls, so a phone
        browser cannot slide the whole shell (and the bottom tab bar) away when a list reaches its
        end and the scroll chains to the page or the browser toolbar collapses. */}
    <div className="fixed inset-0 flex pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <Sidebar initialCollapsed={collapsed} brand={<Brand />} brandMini={<LogoMark />}>
        <AppNav role={user.role} inboxUnread={n} ordersOpen={ordersOpen} />
      </Sidebar>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="hidden h-16 shrink-0 items-center gap-3 border-b border-border bg-surface px-6 lg:flex">
          <form action="/inbox" role="search" className="relative w-full max-w-md">
            <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted" />
            <input
              type="search"
              name="q"
              maxLength={100}
              aria-label={t("কথোপকথন খুঁজুন")}
              placeholder={t("নাম, নম্বর বা মেসেজ")}
              className="block min-h-11 w-full rounded-xl border border-border bg-bg pl-10 pr-3 text-[15px] transition-colors placeholder:text-muted/70 hover:border-border-strong focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15"
            />
          </form>
          <div className="ml-auto flex items-center gap-1">
            <Link href="/inbox" aria-label={t("{n}টি অপঠিত কথোপকথন", { n })} title={t("{n}টি অপঠিত কথোপকথন", { n })} className="relative inline-flex size-11 items-center justify-center rounded-xl text-muted transition-colors hover:bg-surface-2 hover:text-fg">
              <Bell aria-hidden className="size-5" />
              {n > 0 && <span className="absolute right-1.5 top-1.5 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold leading-4 text-brand-fg">{n > 99 ? "99+" : n}</span>}
            </Link>
            <LanguageIconButton />
            <ThemeIconButton />
            <span className="mx-2 h-8 w-px bg-border" aria-hidden />
            <Link href="/settings/profile" title={t("আমার প্রোফাইল")} className="flex items-center gap-2.5 rounded-xl px-2 py-1 transition-colors hover:bg-surface-2">
              <Avatar name={user.name} size="sm" />
              <div className="min-w-0 leading-tight">
                <p className="max-w-40 truncate text-sm font-semibold">{user.name}</p>
                <p className="text-xs text-muted">{user.role === "admin" ? t("অ্যাডমিন") : t("এজেন্ট")}</p>
              </div>
            </Link>
            <form action={logout}>
              <button type="submit" aria-label={t("লগআউট")} title={t("লগআউট")} className="ml-1 inline-flex size-11 items-center justify-center rounded-xl text-muted transition-colors hover:bg-danger-soft hover:text-danger">
                <LogOut aria-hidden className="size-5" />
              </button>
            </form>
          </div>
        </header>
        <MobileBar brand={<Brand />} nav={<AppNav role={user.role} inboxUnread={n} ordersOpen={ordersOpen} />} footer={userCard} />
        <div className="scroll-thin page-glow min-h-0 flex-1 overflow-y-auto overscroll-y-contain">{children}</div>
        <MobileTabBar inboxUnread={n} ordersOpen={ordersOpen} />
      </div>
    </div>
    <PwaUpdater />
    <NeedsHumanAlert />
    </I18nProvider>
  );
}
