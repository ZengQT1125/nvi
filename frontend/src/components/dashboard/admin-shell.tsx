"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Cpu,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  ScrollText,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Terminal,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";

const THEME_STORAGE_KEY = "app-shell-theme";
const THEME_EVENT = "app-shell-theme-change";

function subscribeTheme(callback: () => void) {
  window.addEventListener(THEME_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(THEME_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function getThemeSnapshot(): "light" | "dark" {
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark" || attr === "light") return attr;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function getServerThemeSnapshot(): "light" | "dark" {
  return "light";
}

const navItems = [
  { label: "总览", href: "/admin", icon: LayoutDashboard },
  { label: "API 密钥", href: "/admin/keys", icon: KeyRound },
  { label: "自定义 API Key", href: "/admin/master-keys", icon: ShieldCheck },
  { label: "用量统计", href: "/admin/usage", icon: BarChart3 },
  { label: "调用日志", href: "/admin/logs", icon: ScrollText },
  { label: "接口调试", href: "/admin/debug", icon: Terminal },
  { label: "系统设置", href: "/admin/system", icon: SlidersHorizontal },
] as const;

function isActivePath(pathname: string, href: string) {
  if (href === "/admin") {
    return pathname === "/admin";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

function getPageTitle(pathname: string) {
  const matched = navItems.find((item) => isActivePath(pathname, item.href));
  return matched?.label ?? "管理后台";
}

export default function AdminShell({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const pathname = usePathname();
  const router = useRouter();
  const [version, setVersion] = useState<string | null>(null);
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/version", { cache: "no-store" })
      .then((res) => res.json().catch(() => null))
      .then((data) => {
        if (!cancelled && data?.version) {
          setVersion(data.version);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {}
    window.dispatchEvent(new Event(THEME_EVENT));
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const pageTitle = getPageTitle(pathname);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="min-h-0">
        <div className="mb-6 flex items-center gap-3 px-2 py-1.5">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[15px] border border-[var(--glass-border)] bg-gradient-to-br from-[#007aff]/20 to-[#5856d6]/15 text-[var(--primary)] shadow-[var(--glass-shadow-sm)]">
            <Cpu className="h-5 w-5" strokeWidth={1.9} />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
              NVIDIA API 网关
            </div>
            <div className="text-[11px] text-[var(--text-tertiary)]">管理控制台</div>
          </div>
        </div>

        <nav className="space-y-1.5">
          {navItems.map(({ label, href, icon: Icon }) => {
            const active = isActivePath(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "flex h-10 items-center gap-3 rounded-[15px] px-3.5 text-[13.5px] font-medium transition-all duration-150",
                  active
                    ? "bg-[var(--bg-selected)] text-[var(--primary)] shadow-[inset_0_1px_0_var(--glass-specular)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
                )}
              >
                <Icon
                  className={cn("h-4 w-4 shrink-0", active ? "text-[var(--primary)]" : "text-[var(--text-tertiary)]")}
                  strokeWidth={1.85}
                />
                <span className="truncate">{label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="ios-glass-soft flex items-center justify-between gap-2 rounded-[16px] px-3.5 py-2.5">
        <span className="font-mono text-xs font-medium text-[var(--text-secondary)]">{version || "v4.8.0"}</span>
        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
        >
          <LogOut className="h-3.5 w-3.5" strokeWidth={1.8} />
          <span>{loggingOut ? "退出中" : "退出"}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden p-2.5 text-[var(--text-primary)] md:gap-4 md:p-4">
      <aside className="ios-glass hidden w-[252px] shrink-0 overflow-hidden rounded-[26px] md:block">
        {sidebarContent}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex p-3 md:hidden">
          <div className="fixed inset-0 bg-black/30 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="ios-glass relative z-10 w-[264px] max-w-[82vw] overflow-hidden rounded-[26px]">
            <button
              type="button"
              aria-label="关闭菜单"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 grid h-8 w-8 cursor-pointer place-items-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col gap-3.5 overflow-hidden">
        <header className="ios-glass flex h-15 shrink-0 items-center justify-between rounded-[22px] px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="打开菜单"
              onClick={() => setMobileOpen(true)}
              className="grid h-9 w-9 cursor-pointer place-items-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] md:hidden"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <h1 className="truncate text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">{pageTitle}</h1>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-2 rounded-full border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-1 text-xs font-medium text-[var(--status-success-text)] backdrop-blur-md">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
              </span>
              在线
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="切换深浅色主题"
              title={theme === "dark" ? "切换浅色模式" : "切换深色模式"}
              className="grid h-9 w-9 cursor-pointer place-items-center rounded-full border border-[var(--glass-border)] bg-[var(--glass-surface-strong)] text-[var(--text-secondary)] shadow-[var(--glass-shadow-sm)] backdrop-blur-md transition-all hover:scale-105 hover:text-[var(--text-primary)]"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" strokeWidth={1.85} /> : <Moon className="h-4 w-4" strokeWidth={1.85} />}
            </button>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto rounded-[24px] pr-0.5">
          <div className="mx-auto w-full max-w-[1440px] pb-4">{children}</div>
        </main>
      </div>
    </div>
  );
}
