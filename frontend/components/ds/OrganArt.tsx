import { mistOrganUrl, organArtUrl, type OrganArt as OrganName } from "../../lib/ds/disease-visuals";
import { Icon, type IconName } from "./icons";

/**
 * Theme-aware organ illustration: lake-blue line art in Still Water, luminous
 * gold art in Night Garden. Both images are lazy, so only the visible theme's
 * file is fetched. Organs without line art fall back to an icon medallion.
 */
export function OrganArt({
  organ,
  icon = "activity",
  size = 72,
  className
}: {
  organ: OrganName;
  icon?: IconName;
  size?: number;
  className?: string;
}) {
  const mist = mistOrganUrl(organ);
  return (
    <span className={`ds-organ${className ? ` ${className}` : ""}`} style={{ ["--organ" as string]: `${size}px` }} aria-hidden>
      {mist ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="ds-organ__mist ds-when-light" src={mist} alt="" width={size} height={size} loading="lazy" decoding="async" />
      ) : (
        <span className="ds-organ__fallback ds-when-light">
          <Icon name={icon} size={Math.round(size * 0.4)} />
        </span>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ds-organ__glow ds-when-dark" src={organArtUrl(organ)} alt="" width={size} height={size} loading="lazy" decoding="async" />
    </span>
  );
}
