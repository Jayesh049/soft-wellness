"use client";

export function DeskNameplate({
  initials,
  name,
  specialty,
  hospital,
  leafSrc,
}: {
  initials: string;
  name: string;
  specialty: string;
  hospital?: string;
  leafSrc: string;
}) {
  return (
    <header className="sw-desk-nameplate sw-desk-nameplate-float">
      <div className="sw-desk-nameplate-pin" aria-hidden />
      <div className="sw-desk-nameplate-pin right" aria-hidden />
      <div className="sw-desk-nameplate-av">{initials}</div>
      <div className="sw-desk-nameplate-meta">
        <div className="sw-desk-nameplate-name">{name}</div>
        <div className="sw-desk-nameplate-sub">
          {specialty}
          {hospital ? ` · ${hospital}` : ""}
        </div>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={leafSrc} alt="" className="sw-desk-nameplate-leaf sw-desk-prop-photo" aria-hidden />
    </header>
  );
}
