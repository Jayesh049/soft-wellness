"use client";

/**
 * Settings: your account details with the way into Edit profile, the look of this area (the
 * three themes) and your password, in three layouts chosen by the theme:
 *   Nordic Morning — a header, then hairline modules: Account, Appearance, Password.
 *   Deep Harbor    — a list pane of the three sections beside a detail pane for the chosen one.
 *   Sage Journal   — a page header, the account and password cards side by side, then the look.
 * Same data and actions as the Soft Wellness version: GET /settings each time the section opens
 * (a name on file is also handed to the Medical Hub journal), the password form posts through
 * setOrChangePassword with the same checks and messages, and a failed load offers Retry.
 */
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { setOrChangePassword } from "../../../lib/platform-client";
import { platformApi } from "../platform-api";
import { PT_THEMES, usePtTheme, type PtThemeId } from "../pt/theme";
import { PtIcon, type PtIconName } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import { personInitials } from "../pt/format";
import { PtView, SageSprig } from "./common";

export type SettingsViewProps = {
  active: boolean;
  onToast: (m: string, t?: string) => void;
  onProfile: () => void;
};

type SettingsData = {
  name?: string;
  email?: string;
  passwordSet?: boolean;
  hasGoogle?: boolean;
  phone?: string | null;
  createdAt?: string | null;
};

type SectionKey = "account" | "appearance" | "password";
type PwKey = "current" | "next" | "confirm";

const PW_HINT = "Use at least 8 characters with a mix of letters, numbers, and symbols.";

/**
 * Each theme has its own shell, so a theme switch remounts this section. These two survive it:
 * the Deep Harbor section on show, and a request to put focus back on the theme just picked.
 */
const carry: { section: SectionKey; focusTheme: PtThemeId | null } = { section: "account", focusTheme: null };
const LOOK_NOTE = "Saved in this browser. The Medical Hub keeps its own look.";

/* ═══════════════════════ the model every layout reads ═══════════════════════ */

function useSettingsModel({ active, onToast, onProfile }: SettingsViewProps) {
  const uid = "set" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const { theme, setTheme } = usePtTheme();

  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [memberSince, setMemberSince] = useState("");
  /** null = not loaded yet — never assume a password exists before the API answers. */
  const [passwordSet, setPasswordSet] = useState<boolean | null>(null);
  const [hasGoogle, setHasGoogle] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [shown, setShown] = useState<Record<PwKey, boolean>>({ current: false, next: false, confirm: false });
  const [pwBusy, setPwBusy] = useState(false);

  /** Deep Harbor shows one section at a time. */
  const [section, setSectionState] = useState<SectionKey>(() => carry.section);
  const setSection = (k: SectionKey) => {
    carry.section = k;
    setSectionState(k);
  };

  const reload = useCallback(async () => {
    setLoadError(null);
    try {
      const d = await platformApi<{ settings: SettingsData }>("/settings");
      setName(d.settings.name ?? "");
      if (d.settings.name?.trim()) {
        const { syncJournalProfileName } = await import("../../../lib/use-health-journal-session");
        syncJournalProfileName(d.settings.name);
      }
      setEmail(d.settings.email ?? "");
      setPhone(d.settings.phone ?? "");
      setMemberSince(
        d.settings.createdAt
          ? new Date(d.settings.createdAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })
          : ""
      );
      const hasPw = d.settings.passwordSet === true;
      setPasswordSet(hasPw);
      setHasGoogle(Boolean(d.settings.hasGoogle));
      if (!hasPw) setCurrentPassword("");
    } catch (e) {
      setLoadError((e as Error).message || "Could not load settings");
      setPasswordSet(null);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- marks the settings as loading as this effect fetches them each time the section is shown
    setLoaded(false);
    void reload();
  }, [active, reload]);

  /**
   * Email/password accounts change their password with the current one. Google-linked accounts
   * confirm with a recent sign-in instead (older ones carry a random password nobody knows), so
   * only password-only accounts are asked for it.
   */
  const changing = passwordSet === true && !hasGoogle;

  const savePassword = async () => {
    if (passwordSet === null && !hasGoogle) return;
    if (newPassword.length < 8) {
      onToast("New password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      onToast("New password and confirmation do not match");
      return;
    }
    // Without the current password the server accepts a sign-in from the last 10 minutes.
    const needsCurrent = changing;
    if (needsCurrent && !currentPassword.trim()) {
      onToast("Enter your current password");
      return;
    }
    setPwBusy(true);
    try {
      const res = await setOrChangePassword({
        newPassword,
        ...(needsCurrent ? { currentPassword } : {}),
      });
      setPasswordSet(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onToast(res.message || (needsCurrent ? "Password updated" : "Password set"), "success");
      await reload();
    } catch (e) {
      onToast((e as Error).message || "Could not update password");
    } finally {
      setPwBusy(false);
    }
  };

  const submitPassword = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pwBusy) return;
    void savePassword();
  };

  const pick = (k: SectionKey) => {
    setSection(k);
    // When the panes stack (phones), bring the chosen section into view.
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 860px)").matches) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      requestAnimationFrame(() =>
        document.getElementById(`${uid}-detail`)?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" })
      );
    }
  };

  const pickTheme = (id: PtThemeId) => {
    if (id === theme) return;
    carry.focusTheme = id;
    setSection("appearance");
    setTheme(id);
  };

  const pw: Record<PwKey, { value: string; set: (v: string) => void }> = {
    current: { value: currentPassword, set: setCurrentPassword },
    next: { value: newPassword, set: setNewPassword },
    confirm: { value: confirmPassword, set: setConfirmPassword },
  };

  return {
    uid,
    theme,
    loaded,
    loadError,
    reload,
    name,
    email,
    phone,
    memberSince,
    initials: personInitials(name || email || "?"),
    passwordSet,
    hasGoogle,
    changing,
    pwTitle: changing ? "Change password" : "Set a password",
    pwSub: changing
      ? "Enter your current password, then choose a new one."
      : hasGoogle
        ? "You signed up with Google. Set a password here so you can also sign in with email. For your safety this works within 10 minutes of signing in."
        : "Create a strong password to keep your account secure.",
    pwLine:
      passwordSet === null && !hasGoogle
        ? "—"
        : changing
          ? "Change your password"
          : hasGoogle
            ? "Signed in with Google"
            : "No password yet",
    pw,
    shown,
    toggleShown: (k: PwKey) => setShown((s) => ({ ...s, [k]: !s[k] })),
    pwBusy,
    pwDisabled: pwBusy || (passwordSet === null && !hasGoogle),
    submitPassword,
    onProfile,
    section,
    pick,
    pickTheme,
  };
}

type M = ReturnType<typeof useSettingsModel>;

export function SettingsView(props: SettingsViewProps) {
  const m = useSettingsModel(props);
  return (
    <PtView active={props.active} label="Settings" className={`pt-settings pt-settings--${m.theme}`}>
      {m.theme === "harbor" ? <HarborSettings m={m} /> : m.theme === "sage" ? <SageSettings m={m} /> : <NordicSettings m={m} />}
    </PtView>
  );
}

/* ═══════════════════════ shared pieces ═══════════════════════ */

function LoadError({ m }: { m: M }) {
  if (!m.loadError) return null;
  return (
    <div className="set-error" role="alert">
      <PtIcon name="alert" size={17} />
      <span>{m.loadError}</span>
      <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={() => void m.reload()}>
        Retry
      </button>
    </div>
  );
}

function Loading() {
  return (
    <p className="set-loading" role="status">
      <span className="set-spin" aria-hidden />
      Loading settings…
    </p>
  );
}

const ACCOUNT_ROWS: { k: "name" | "email" | "phone" | "memberSince"; label: string; icon: PtIconName }[] = [
  { k: "name", label: "Full name", icon: "user" },
  { k: "email", label: "Email address", icon: "mail" },
  { k: "phone", label: "Phone number", icon: "phone" },
  { k: "memberSince", label: "Member since", icon: "calendar" },
];

function AccountList({ m, icons = false, className = "" }: { m: M; icons?: boolean; className?: string }) {
  return (
    <dl className={`set-dl ${className}`.trim()}>
      {ACCOUNT_ROWS.map((r) => (
        <div key={r.k}>
          <dt>
            {icons ? (
              <span className="set-dl__ico" aria-hidden>
                <PtIcon name={r.icon} size={16} />
              </span>
            ) : null}
            {r.label}
          </dt>
          <dd>{m[r.k] || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function PwField({ m, k, label, autoComplete }: { m: M; k: PwKey; label: string; autoComplete: string }) {
  const id = `${m.uid}-pw-${k}`;
  const shown = m.shown[k];
  return (
    <div className="set-field">
      <label htmlFor={id}>{label}</label>
      <div className="set-pw">
        <span className="set-pw__lock" aria-hidden>
          <PtIcon name="lock" size={16} />
        </span>
        <input
          id={id}
          className="set-pw__input"
          type={shown ? "text" : "password"}
          name={`${m.uid}-${k}`}
          autoComplete={autoComplete}
          value={m.pw[k].value}
          onChange={(e) => m.pw[k].set(e.target.value)}
          minLength={8}
          aria-describedby={k === "next" ? `${m.uid}-pw-hint` : undefined}
        />
        <button
          type="button"
          className="set-eye"
          onClick={() => m.toggleShown(k)}
          aria-label={`${shown ? "Hide" : "Show"} ${label.toLowerCase()}`}
        >
          <PtIcon name={shown ? "eyeOff" : "eye"} size={17} />
        </button>
      </div>
    </div>
  );
}

/** The password fields, hint and button. Each layout draws its own heading and passes its id. */
function PasswordForm({ m, labelledBy, className = "" }: { m: M; labelledBy: string; className?: string }) {
  return (
    <form className={`set-pwform ${className}`.trim()} onSubmit={m.submitPassword} noValidate aria-labelledby={labelledBy}>
      {/* Lets password managers file the new password under the right account. */}
      <input type="email" name="username" autoComplete="username" value={m.email} readOnly hidden />
      {m.changing ? <PwField m={m} k="current" label="Current password" autoComplete="current-password" /> : null}
      <PwField m={m} k="next" label="New password" autoComplete="new-password" />
      <PwField m={m} k="confirm" label="Confirm password" autoComplete="new-password" />
      <p className="set-hint" id={`${m.uid}-pw-hint`}>
        <PtIcon name="info" size={15} />
        {PW_HINT}
      </p>
      <div className="set-pwform__actions">
        <button type="submit" className="pt-btn pt-btn--primary" disabled={m.pwDisabled}>
          {m.pwBusy ? "Saving…" : m.changing ? "Update password" : "Set password"}
        </button>
      </div>
    </form>
  );
}

/** A small drawing of each theme's layout, in its own colours (decorative). */
function ThemePreview({ id }: { id: PtThemeId }) {
  if (id === "harbor") {
    return (
      <svg className="set-prev" viewBox="0 0 148 92" aria-hidden focusable="false">
        <rect width="148" height="92" fill="#0F1E2C" />
        <rect width="18" height="92" fill="#08121B" />
        <rect x="5" y="7" width="8" height="8" rx="2.5" fill="#6EE7C8" />
        <rect x="6" y="24" width="6" height="2" rx="1" fill="#4A6178" />
        <rect x="6" y="32" width="6" height="2" rx="1" fill="#4A6178" />
        <rect x="6" y="40" width="6" height="2" rx="1" fill="#4A6178" />
        <rect x="6" y="48" width="6" height="2" rx="1" fill="#4A6178" />
        <rect x="18" width="46" height="92" fill="#0C1824" />
        <path d="M64 0V92" stroke="#1E3448" />
        <rect x="23" y="9" width="26" height="4" rx="2" fill="#E8F0F6" />
        <rect x="23" y="21" width="37" height="13" rx="3" fill="#13283A" stroke="#2A4560" strokeWidth="0.8" />
        <rect x="23" y="24" width="1.6" height="7" rx="0.8" fill="#6EE7C8" />
        <rect x="28" y="25" width="20" height="2" rx="1" fill="#E8F0F6" />
        <rect x="28" y="29" width="14" height="1.6" rx="0.8" fill="#A9BACB" />
        <rect x="28" y="40" width="22" height="2" rx="1" fill="#A9BACB" />
        <rect x="28" y="44" width="14" height="1.6" rx="0.8" fill="#4A6178" />
        <rect x="28" y="54" width="18" height="2" rx="1" fill="#A9BACB" />
        <rect x="28" y="58" width="12" height="1.6" rx="0.8" fill="#4A6178" />
        <path d="M64 16H148" stroke="#1E3448" />
        <rect x="70" y="7" width="28" height="2" rx="1" fill="#A9BACB" />
        <rect x="70" y="23" width="71" height="34" rx="5" fill="#13283A" stroke="#1E3448" strokeWidth="0.8" />
        <rect x="76" y="30" width="34" height="4" rx="2" fill="#E8F0F6" />
        <rect x="76" y="38" width="50" height="2" rx="1" fill="#A9BACB" />
        <rect x="76" y="46" width="22" height="6" rx="2" fill="#6EE7C8" />
        <rect x="70" y="63" width="34" height="21" rx="5" fill="#13283A" />
        <rect x="107" y="63" width="34" height="21" rx="5" fill="#13283A" />
        <rect x="75" y="69" width="16" height="2" rx="1" fill="#7CC4FF" />
        <rect x="75" y="74" width="22" height="2" rx="1" fill="#4A6178" />
        <rect x="112" y="69" width="14" height="2" rx="1" fill="#F2B65C" />
        <rect x="112" y="74" width="22" height="2" rx="1" fill="#4A6178" />
      </svg>
    );
  }
  if (id === "sage") {
    return (
      <svg className="set-prev" viewBox="0 0 148 92" aria-hidden focusable="false">
        <rect width="148" height="92" fill="#F3F5F1" />
        <rect width="34" height="92" fill="#FFFFFF" />
        <path d="M34 0V92" stroke="#DDE4DC" />
        <circle cx="17" cy="12" r="5" fill="#E3EBE2" />
        <rect x="8" y="21" width="18" height="2.4" rx="1.2" fill="#1F2A24" />
        <rect x="6" y="31" width="22" height="6" rx="3" fill="#E3EBE2" />
        <rect x="9" y="43" width="14" height="2" rx="1" fill="#7C8A80" />
        <rect x="9" y="50" width="16" height="2" rx="1" fill="#7C8A80" />
        <rect x="9" y="57" width="12" height="2" rx="1" fill="#7C8A80" />
        <rect x="34" width="114" height="14" fill="#FFFFFF" />
        <path d="M34 14H148" stroke="#DDE4DC" />
        <rect x="104" y="4" width="24" height="6" rx="3" fill="#3D5A4A" />
        <circle cx="138" cy="7" r="3" fill="#E3EBE2" />
        <circle cx="47" cy="25" r="5" fill="#E3EBE2" />
        <rect x="56" y="21" width="44" height="5" rx="1.5" fill="#1F2A24" />
        <rect x="56" y="29" width="34" height="2" rx="1" fill="#7C8A80" />
        <rect x="42" y="38" width="48" height="46" rx="7" fill="#FFFFFF" stroke="#DDE4DC" strokeWidth="0.8" />
        <rect x="96" y="38" width="44" height="46" rx="7" fill="#FFFFFF" stroke="#DDE4DC" strokeWidth="0.8" />
        <rect x="48" y="45" width="24" height="3" rx="1.5" fill="#1F2A24" />
        <rect x="48" y="52" width="34" height="2" rx="1" fill="#7C8A80" />
        <rect x="48" y="58" width="28" height="2" rx="1" fill="#7C8A80" />
        <rect x="48" y="71" width="22" height="6" rx="3" fill="#3D5A4A" />
        <rect x="102" y="45" width="20" height="3" rx="1.5" fill="#1F2A24" />
        <rect x="102" y="52" width="30" height="2" rx="1" fill="#7C8A80" />
        <path d="M120 82 C 124 74, 128 70, 134 60" fill="none" stroke="#7C9988" strokeWidth="1" strokeLinecap="round" />
        <path d="M126 72 C 121 72, 118 70, 117 66 C 122 66, 125 68, 126 72 Z" fill="none" stroke="#7C9988" strokeWidth="0.9" />
        <path d="M130 66 C 134 64, 137 64, 139 66 C 137 69, 133 69, 130 66 Z" fill="none" stroke="#7C9988" strokeWidth="0.9" />
      </svg>
    );
  }
  return (
    <svg className="set-prev" viewBox="0 0 148 92" aria-hidden focusable="false">
      <rect width="148" height="92" fill="#EEF1F2" />
      <rect x="10" y="9" width="24" height="4" rx="2" fill="#20262B" />
      <rect x="44" y="10" width="12" height="2" rx="1" fill="#7A858D" />
      <rect x="60" y="10" width="12" height="2" rx="1" fill="#7A858D" />
      <rect x="76" y="10" width="12" height="2" rx="1" fill="#7A858D" />
      <circle cx="136" cy="11" r="4" fill="none" stroke="#20262B" strokeWidth="1" />
      <path d="M0 22H148" stroke="#D3DADD" />
      <rect x="10" y="30" width="62" height="8" rx="1.5" fill="#20262B" />
      <rect x="10" y="42" width="40" height="2" rx="1" fill="#7A858D" />
      <rect x="112" y="33" width="26" height="8" rx="4" fill="#20262B" />
      <path d="M10 52H138" stroke="#D3DADD" />
      <path d="M51 52V86M94 52V86" stroke="#D3DADD" />
      <rect x="10" y="60" width="22" height="2" rx="1" fill="#20262B" />
      <rect x="10" y="66" width="30" height="2" rx="1" fill="#9AA4AB" />
      <rect x="10" y="72" width="26" height="2" rx="1" fill="#9AA4AB" />
      <rect x="58" y="60" width="22" height="2" rx="1" fill="#20262B" />
      <rect x="58" y="66" width="28" height="2" rx="1" fill="#9AA4AB" />
      <rect x="101" y="60" width="16" height="2" rx="1" fill="#B8873A" />
      <rect x="101" y="66" width="30" height="2" rx="1" fill="#9AA4AB" />
      <rect x="101" y="72" width="22" height="2" rx="1" fill="#9AA4AB" />
    </svg>
  );
}

/** The three themes as radio cards. Picking one switches the whole area at once. */
function ThemePicker({ m, labelledBy }: { m: M; labelledBy: string }) {
  const name = `${m.uid}-theme`;
  // After a switch the section is drawn by another layout; put focus back on the chosen theme.
  useEffect(() => {
    if (carry.focusTheme !== m.theme) return;
    carry.focusTheme = null;
    document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.focus();
  });
  return (
    <div className="set-themes" role="radiogroup" aria-labelledby={labelledBy}>
      {PT_THEMES.map((t) => {
        const on = m.theme === t.id;
        return (
          <label key={t.id} className="set-theme">
            <input
              type="radio"
              className="set-theme__radio"
              name={name}
              value={t.id}
              checked={on}
              onChange={() => m.pickTheme(t.id)}
            />
            <span className="set-theme__prev">
              <ThemePreview id={t.id} />
            </span>
            <span className="set-theme__foot">
              <span className="set-theme__text">
                <strong>{t.label}</strong>
                <span>{t.hint}</span>
              </span>
              {on ? <span className="pt-tag pt-tag--ok set-theme__on">In use</span> : null}
            </span>
          </label>
        );
      })}
    </div>
  );
}

/* ═══════════════════════ Nordic Morning ═══════════════════════ */

function NordicSettings({ m }: { m: M }) {
  const h = (k: string) => `${m.uid}-n-${k}`;
  return (
    <div className="ptn-wrap nset">
      <header className="nset-head">
        <p className="pt-kicker">Account</p>
        <h1 className="nset-title">Settings</h1>
        <p className="nset-sub">Your details, the look of this area and your password.</p>
      </header>
      <LoadError m={m} />

      <section className="nset-mod" aria-labelledby={h("acc")}>
        <h2 className="nset-mod__label" id={h("acc")}>
          Account
        </h2>
        <div className="nset-mod__body">
          {m.loaded ? (
            <>
              <AccountList m={m} className="nset-dl" />
              <button type="button" className="pt-btn pt-btn--ghost" onClick={m.onProfile}>
                <PtIcon name="pencil" size={16} />
                Edit profile
              </button>
            </>
          ) : (
            <Loading />
          )}
        </div>
      </section>

      <section className="nset-mod" aria-labelledby={h("look")}>
        <h2 className="nset-mod__label" id={h("look")}>
          Appearance
        </h2>
        <div className="nset-mod__body">
          <ThemePicker m={m} labelledBy={h("look")} />
          <p className="pt-note">{LOOK_NOTE}</p>
        </div>
      </section>

      <section className="nset-mod" aria-labelledby={h("pw")}>
        <h2 className="nset-mod__label" id={h("pw")}>
          Password
        </h2>
        <div className="nset-mod__body nset-pw">
          {m.loaded ? (
            <>
              <div className="nset-pw__head">
                <h3 id={h("pwtitle")}>{m.pwTitle}</h3>
                <p>{m.pwSub}</p>
              </div>
              <PasswordForm m={m} labelledBy={h("pwtitle")} />
            </>
          ) : (
            <span className="pt-skel set-skel" aria-hidden />
          )}
        </div>
      </section>
    </div>
  );
}

/* ═══════════════════════ Deep Harbor ═══════════════════════ */

const HARBOR_SECTIONS: { k: SectionKey; label: string; icon: PtIconName; tone: "info" | "ok" | "warn" }[] = [
  { k: "account", label: "Account", icon: "user", tone: "info" },
  { k: "appearance", label: "Appearance", icon: "palette", tone: "ok" },
  { k: "password", label: "Password", icon: "lock", tone: "warn" },
];

function HarborSettings({ m }: { m: M }) {
  const h = (k: string) => `${m.uid}-h-${k}`;
  const current = HARBOR_SECTIONS.find((s) => s.k === m.section) ?? HARBOR_SECTIONS[0]!;
  const line = (k: SectionKey) =>
    k === "account"
      ? m.loaded
        ? m.email || "Name, email and phone"
        : "Loading…"
      : k === "appearance"
        ? PT_THEMES.find((t) => t.id === m.theme)?.label ?? ""
        : m.loaded
          ? m.pwLine
          : "Loading…";
  return (
    <div className="pth-split hset">
      <div className="pth-list">
        <div className="pth-list__head">
          <p className="hset-kicker">Account</p>
          <h1 className="pt-h1">Settings</h1>
          <p className="hset-sub">Your details, the look of this area and your password.</p>
        </div>
        <div className="pth-group">
          <h2>Sections</h2>
          <ul className="pth-rows">
            {HARBOR_SECTIONS.map((s) => (
              <li key={s.k}>
                <button
                  type="button"
                  className="pth-row"
                  aria-current={m.section === s.k ? "true" : undefined}
                  onClick={() => m.pick(s.k)}
                >
                  <span className={`pth-ico pth-ico--${s.tone}`} aria-hidden>
                    <PtIcon name={s.icon} size={16} />
                  </span>
                  <span className="pth-row__body">
                    <span className="pth-row__top">
                      <strong>{s.label}</strong>
                    </span>
                    <span className="hset-row__sub">{line(s.k)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="pth-detail" id={`${m.uid}-detail`}>
        <PtBar crumbs={["Settings", current.label]} />
        <div className="pth-body hset-body">
          <LoadError m={m} />
          {m.section === "account" ? (
            <section className="pt-card hset-card" aria-labelledby={h("acc")}>
              {m.loaded ? (
                <>
                  <div className="hset-person">
                    <span className="pt-av pt-av--lg pt-av--accent" aria-hidden>
                      {m.initials}
                    </span>
                    <div>
                      <h2 id={h("acc")}>{m.name || "Your account"}</h2>
                      <span>{m.memberSince ? `Member since ${m.memberSince}` : "Account details"}</span>
                    </div>
                  </div>
                  <AccountList m={m} className="hset-dl" />
                  <div className="hset-actions">
                    <button type="button" className="pt-btn pt-btn--primary" onClick={m.onProfile}>
                      <PtIcon name="pencil" size={16} />
                      Edit profile
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h2 className="pt-sr" id={h("acc")}>
                    Account
                  </h2>
                  <Loading />
                </>
              )}
            </section>
          ) : m.section === "appearance" ? (
            <section className="pt-card hset-card" aria-labelledby={h("look")}>
              <div className="hset-cardhead">
                <span className="pth-ico pth-ico--ok" aria-hidden>
                  <PtIcon name="palette" size={16} />
                </span>
                <div>
                  <h2 id={h("look")}>Theme</h2>
                  <p>Each theme has its own layout as well as its own colours.</p>
                </div>
              </div>
              <ThemePicker m={m} labelledBy={h("look")} />
              <p className="pt-note hset-note">{LOOK_NOTE}</p>
            </section>
          ) : (
            <section className="pt-card hset-card" aria-labelledby={h("pw")}>
              <div className="hset-cardhead">
                <span className="pth-ico pth-ico--warn" aria-hidden>
                  <PtIcon name="shieldCheck" size={16} />
                </span>
                <div>
                  <h2 id={h("pw")}>{m.loaded ? m.pwTitle : "Password"}</h2>
                  {m.loaded ? <p>{m.pwSub}</p> : null}
                </div>
              </div>
              {m.loaded ? <PasswordForm m={m} labelledBy={h("pw")} className="hset-pwform" /> : <Loading />}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════ Sage Journal ═══════════════════════ */

function SageSettings({ m }: { m: M }) {
  const h = (k: string) => `${m.uid}-s-${k}`;
  return (
    <div className="sset">
      <header className="sset-head">
        <span className="sset-head__ico" aria-hidden>
          <PtIcon name="settings" size={22} strokeWidth={1.7} />
        </span>
        <div>
          <h1 className="sset-title">Settings</h1>
          <p className="sset-sub">Your details, your password and the look of your journal.</p>
        </div>
      </header>
      <LoadError m={m} />

      <div className="sset-grid">
        <section className="sset-card sset-card--account" aria-labelledby={h("acc")}>
          {m.loaded ? (
            <>
              <div className="sset-id">
                <span className="pt-av pt-av--xl" aria-hidden>
                  {m.initials}
                </span>
                <div>
                  <h2 className="sset-name" id={h("acc")}>
                    {m.name || "Your account"}
                  </h2>
                  <p className="sset-since">{m.memberSince ? `Member since ${m.memberSince}` : "Account details"}</p>
                </div>
              </div>
              <AccountList m={m} icons className="sset-dl" />
              <button type="button" className="pt-btn pt-btn--ghost sset-edit" onClick={m.onProfile}>
                <PtIcon name="pencil" size={15} />
                Edit profile
              </button>
              <SageSprig className="sset-sprig" />
            </>
          ) : (
            <>
              <h2 className="pt-sr" id={h("acc")}>
                Account
              </h2>
              <Loading />
            </>
          )}
        </section>

        <section className="sset-card" aria-labelledby={h("pw")}>
          <div className="sset-cardhead">
            <span className="sset-ico sset-ico--sage" aria-hidden>
              <PtIcon name="shieldCheck" size={20} />
            </span>
            <div>
              <h2 className="sset-cardtitle" id={h("pw")}>
                {m.loaded ? m.pwTitle : "Password"}
              </h2>
              {m.loaded ? <p className="sset-cardsub">{m.pwSub}</p> : null}
            </div>
          </div>
          {m.loaded ? <PasswordForm m={m} labelledBy={h("pw")} /> : <span className="pt-skel set-skel" aria-hidden />}
        </section>
      </div>

      <section className="sset-card sset-card--look" aria-labelledby={h("look")}>
        <div className="sset-cardhead">
          <span className="sset-ico sset-ico--butter" aria-hidden>
            <PtIcon name="palette" size={20} />
          </span>
          <div>
            <h2 className="sset-cardtitle" id={h("look")}>
              How it looks
            </h2>
            <p className="sset-cardsub">Pick the theme for Doctors &amp; Patients. Each one has its own layout.</p>
          </div>
        </div>
        <ThemePicker m={m} labelledBy={h("look")} />
        <p className="pt-note sset-note">{LOOK_NOTE}</p>
      </section>
    </div>
  );
}
