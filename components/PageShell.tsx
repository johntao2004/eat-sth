"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

type PageShellProps = {
  className?: string;
  brandHref: string;
  brandLabel: string;
  topbarAction?: ReactNode;
  footerText?: string;
  showThirdFloaty?: boolean;
  children: ReactNode;
};

export function PageShell({
  className,
  brandHref,
  brandLabel,
  topbarAction,
  footerText,
  showThirdFloaty = false,
  children,
}: PageShellProps) {
  const pathname = usePathname();
  const isHome = pathname === "/";
  const isCalories = pathname === "/calories" || pathname.startsWith("/calories/");
  const isHistory = pathname === "/history" || pathname.startsWith("/history/");

  return (
    <main className={className ? `${className} has-mobile-tabbar` : "has-mobile-tabbar"}>
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />
      <div className="floaty floaty-one" aria-hidden="true">✦</div>
      <div className="floaty floaty-two" aria-hidden="true">●</div>
      {showThirdFloaty && <div className="floaty floaty-three" aria-hidden="true">✦</div>}

      <header className="topbar">
        <Link className="brand" href={brandHref} aria-label={brandLabel}>
          <span className="brand-mark" aria-hidden="true">✦</span>
          <span>就这个</span>
        </Link>

        <nav className="global-nav" aria-label="主功能切换">
          <Link
            className={`global-nav-link${isHome ? " is-active" : ""}`}
            href="/"
            aria-current={isHome ? "page" : undefined}
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 3l1.7 3.8L15.5 8.5l-3.8 1.7L10 14l-1.7-3.8L4.5 8.5l3.8-1.7L10 3z" />
              <path d="M15.5 14l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8.8-1.7z" />
            </svg>
            <span>帮我选</span>
          </Link>
          <Link
            className={`global-nav-link${isCalories ? " is-active" : ""}`}
            href="/calories"
            aria-current={isCalories ? "page" : undefined}
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3.5 7.2A1.7 1.7 0 0 1 5.2 5.5h1.5l1.1-1.5h4.4l1.1 1.5h1.5a1.7 1.7 0 0 1 1.7 1.7v7.6a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7V7.2Z" />
              <circle cx="10" cy="10.8" r="2.7" />
            </svg>
            <span>拍卡路里</span>
          </Link>
        </nav>

        <div className="topbar-right">
          {topbarAction}
        </div>
      </header>

      {children}

      {footerText && (
        <footer>
          <span aria-hidden="true">✦</span> {footerText} <span aria-hidden="true">✦</span>
        </footer>
      )}

      <nav className="mobile-tabbar" aria-label="底部导航">
        <Link
          className={`mobile-tabbar-item${isHome ? " is-active" : ""}`}
          href="/"
          aria-current={isHome ? "page" : undefined}
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 3l1.7 3.8L15.5 8.5l-3.8 1.7L10 14l-1.7-3.8L4.5 8.5l3.8-1.7L10 3z" />
            <path d="M15.5 14l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8.8-1.7z" />
          </svg>
          <span>帮我选</span>
        </Link>
        <Link
          className={`mobile-tabbar-item${isCalories ? " is-active" : ""}`}
          href="/calories"
          aria-current={isCalories ? "page" : undefined}
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3.5 7.2A1.7 1.7 0 0 1 5.2 5.5h1.5l1.1-1.5h4.4l1.1 1.5h1.5a1.7 1.7 0 0 1 1.7 1.7v7.6a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7V7.2Z" />
            <circle cx="10" cy="10.8" r="2.7" />
          </svg>
          <span>拍卡路里</span>
        </Link>
        <Link
          className={`mobile-tabbar-item${isHistory ? " is-active" : ""}`}
          href="/history"
          aria-current={isHistory ? "page" : undefined}
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="10" cy="10" r="6.8" />
            <path d="M10 6.5V10l2.4 1.6" />
          </svg>
          <span>历史</span>
        </Link>
      </nav>
    </main>
  );
}
