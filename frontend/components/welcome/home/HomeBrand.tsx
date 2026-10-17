import Link from "next/link";
import { Icon } from "../../ds/icons";

/** Brand row for the home page: the theme's mark, name and a small uppercase line. */
export function HomeBrand({ sub, className }: { sub: string; className?: string }) {
  return (
    <Link href="/" className={className ? `sw-brand ${className}` : "sw-brand"} aria-label="Soft Wellness home">
      <span className="sw-brand__mark" aria-hidden>
        <Icon name="heart-pulse" size={20} strokeWidth={2} />
      </span>
      <span className="sw-brand__text">
        <span className="sw-brand__name">Soft Wellness</span>
        <span className="sw-brand__sub">{sub}</span>
      </span>
    </Link>
  );
}
