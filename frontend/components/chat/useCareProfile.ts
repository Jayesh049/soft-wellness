"use client";

import { useCallback, useEffect, useState } from "react";
import { isSignedInHint } from "../../lib/platform-client";
import { platformApi, type ProfileData } from "../platform/platform-api";
import { guestDailyTips, guestUseTip } from "../../lib/care-education-tips";

export type CardUser = { id: string; name: string; email: string; createdAt?: string };

export type TipTone = "sun" | "heart" | "leaf" | "move" | "drop";
export type TipIconKind = "droplet" | "sun" | "heart" | "leaf" | "walk";

export type TipCard = {
  id: string;
  icon: TipIconKind;
  tone: TipTone;
  title: string;
  body: string;
  tag: string;
};

type ApiTip = { id: string; title: string; body: string; tag: string; icon: string; tone: string };

export const EMPTY_HEALTH: ProfileData = {
  name: "",
  age: null,
  bloodGroup: "",
  city: "",
  languages: "",
  medications: "",
  conditions: [],
  allergies: [],
  gender: "",
  dob: "",
  phone: ""
};

function tipIcon(kind: string): TipIconKind {
  if (kind === "sun" || kind === "heart" || kind === "leaf" || kind === "walk" || kind === "droplet") return kind;
  return "leaf";
}

function tipTone(tone: string): TipTone {
  if (tone === "sun" || tone === "heart" || tone === "leaf" || tone === "move" || tone === "drop") return tone;
  return "leaf";
}

export function mapApiTip(t: ApiTip): TipCard {
  return { id: t.id, title: t.title, body: t.body, tag: t.tag, icon: tipIcon(t.icon), tone: tipTone(t.tone) };
}

/**
 * Health card + daily tips for the chat side panel. Same endpoints and payloads as the
 * previous chat: GET/PUT /api/platform/profile, GET /care-tips/daily, POST /care-tips/use,
 * with the guest tip deck when signed out or when the API is unavailable.
 */
export function useCareProfile() {
  const [authed, setAuthed] = useState(false);
  const [health, setHealth] = useState<ProfileData>(EMPTY_HEALTH);
  const [cardUser, setCardUser] = useState<CardUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [tips, setTips] = useState<TipCard[]>(() => guestDailyTips(4).map(mapApiTip));

  useEffect(() => {
    let cancelled = false;
    if (!isSignedInHint()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the sign-in hint is in browser storage (read after mount); signed in, this effect fetches /profile
      setAuthed(false);
      setLoading(false);
      setTips(guestDailyTips(4).map(mapApiTip));
      return;
    }
    setAuthed(true);
    void platformApi<{ profile?: ProfileData; user?: CardUser }>("/profile")
      .then((d) => {
        if (cancelled) return;
        const p = d.profile ?? {};
        setHealth({
          ...EMPTY_HEALTH,
          ...p,
          conditions: Array.isArray(p.conditions) ? p.conditions : [],
          allergies: Array.isArray(p.allergies) ? p.allergies : []
        });
        if (d.user) setCardUser(d.user);
      })
      .catch(() => {
        if (!cancelled) setAuthed(false);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    void platformApi<{ tips?: ApiTip[] }>("/care-tips/daily?limit=4")
      .then((d) => {
        if (cancelled || !d.tips?.length) return;
        setTips(d.tips.map(mapApiTip));
      })
      .catch(() => {
        if (!cancelled) setTips(guestDailyTips(4).map(mapApiTip));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Returns true when the profile was saved. */
  const save = useCallback(async (): Promise<boolean> => {
    if (!isSignedInHint()) {
      setMessage({ kind: "error", text: "Sign in on Platform to save." });
      return false;
    }
    setSaving(true);
    setMessage(null);
    try {
      await platformApi("/profile", {
        method: "PUT",
        body: JSON.stringify({
          name: health.name,
          age: health.age ?? undefined,
          bloodGroup: health.bloodGroup,
          city: health.city,
          languages: health.languages,
          medications: health.medications,
          conditions: (health.conditions ?? []).join(", "),
          allergies: (health.allergies ?? []).join(", "),
          gender: health.gender,
          dob: health.dob,
          phone: health.phone
        })
      });
      setMessage({ kind: "ok", text: "Profile updated" });
      return true;
    } catch (e) {
      setMessage({ kind: "error", text: (e as Error).message || "Save failed" });
      return false;
    } finally {
      setSaving(false);
    }
  }, [health]);

  /** Swap a tip the user asked about for a fresh one (server deck when signed in, guest deck otherwise). */
  const consumeTip = useCallback(
    async (tip: TipCard) => {
      const visibleIds = tips.map((t) => t.id);
      if (isSignedInHint()) {
        try {
          const data = await platformApi<{ replacement?: ApiTip | null }>("/care-tips/use", {
            method: "POST",
            body: JSON.stringify({ tipId: tip.id, visibleIds })
          });
          if (data.replacement) {
            const next = mapApiTip(data.replacement);
            setTips((prev) => prev.map((t) => (t.id === tip.id ? next : t)));
          } else {
            setTips((prev) => prev.filter((t) => t.id !== tip.id));
          }
          return;
        } catch {
          /* fall through to guest */
        }
      }
      const replacement = guestUseTip(tip.id, visibleIds);
      if (replacement) {
        setTips((prev) => prev.map((t) => (t.id === tip.id ? mapApiTip(replacement) : t)));
      } else {
        setTips((prev) => prev.filter((t) => t.id !== tip.id));
      }
    },
    [tips]
  );

  return { authed, health, setHealth, cardUser, loading, saving, message, setMessage, save, tips, consumeTip };
}
