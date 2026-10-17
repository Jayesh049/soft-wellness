"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

export function AuthTabs() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const onLogin = pathname === "/login";
  const onSignup = pathname === "/signup";
  const next = searchParams.get("next");

  const withNext = (href: string) => {
    if (!next) return href;
    return `${href}?next=${encodeURIComponent(next)}`;
  };

  return (
    <div className="auth-tabs">
      <Link
        href={withNext("/login")}
        className={`auth-tab${onLogin ? " on" : ""}`}
        aria-current={onLogin ? "page" : undefined}
      >
        Sign in
      </Link>
      <Link
        href={withNext("/signup")}
        className={`auth-tab${onSignup ? " on" : ""}`}
        aria-current={onSignup ? "page" : undefined}
      >
        Sign up
      </Link>
    </div>
  );
}
