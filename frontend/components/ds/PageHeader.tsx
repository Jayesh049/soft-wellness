import type { ReactNode } from "react";
import { GoldDust } from "./Ambient";

/** Page-level header: eyebrow · serif title · description · meta/actions. */
export function PageHeader({
  eyebrow,
  title,
  description,
  aside,
  media,
  serif = true,
  id
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
  media?: ReactNode;
  serif?: boolean;
  id?: string;
}) {
  return (
    <header className="ds-page-header">
      <GoldDust count={12} seed={11} className="ds-page-header__dust ds-when-dark" />
      <div className="ds-page-header__main">
        {media ? <div className="ds-page-header__media">{media}</div> : null}
        <div className="ds-page-header__text">
          {eyebrow ? <span className="ds-eyebrow ds-eyebrow--brand">{eyebrow}</span> : null}
          <h1 id={id} className={serif ? "ds-display" : "ds-h2"}>
            {title}
          </h1>
          {description ? <p className="ds-page-header__desc">{description}</p> : null}
        </div>
      </div>
      {aside ? <div className="ds-page-header__aside">{aside}</div> : null}
    </header>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  action,
  serif,
  as: Tag = "h2",
  id
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  serif?: boolean;
  as?: "h2" | "h3";
  id?: string;
}) {
  return (
    <div className="ds-section-header">
      <div className="ds-section-header__text">
        {eyebrow ? <span className="ds-eyebrow">{eyebrow}</span> : null}
        <Tag id={id} className={`${Tag === "h2" ? "ds-h3" : "ds-h4"}${serif ? " ds-serif ds-h2" : ""}`}>
          {title}
        </Tag>
        {description ? <p className="ds-section-header__desc">{description}</p> : null}
      </div>
      {action ? <div className="ds-row ds-row--wrap">{action}</div> : null}
    </div>
  );
}
