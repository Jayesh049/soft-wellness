import Link from "next/link";

type Props = {
  title: string;
  detail?: string | null;
  hint?: string;
  homeHref?: string;
  homeLabel?: string;
};

/** Full-page status when a route is missing or the app cannot recover. */
export function SystemStatusScreen({
  title,
  detail,
  hint = "If this keeps happening, restart the API and frontend, then try again.",
  homeHref = "/platform",
  homeLabel = "Back to platform"
}: Props) {
  return (
    <main className="aa-system-status" role="alert">
      <div className="aa-system-status-card">
        <p className="aa-system-status-kicker">Agents Assemble</p>
        <h1>{title}</h1>
        {detail ? <p className="aa-system-status-detail">{detail}</p> : null}
        <p className="aa-system-status-hint">{hint}</p>
        <div className="aa-system-status-actions">
          <Link href={homeHref} className="aa-system-status-btn">
            {homeLabel}
          </Link>
          <Link href="/login" className="aa-system-status-link">
            Sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
