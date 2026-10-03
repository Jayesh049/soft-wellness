"use client";

import { useEffect, useState } from "react";
import { platformApi } from "../platform-api";
import {
  localDailyDeskScene,
  type DailyDeskScenePayload,
} from "../../../lib/desk-props";

export function useDailyDeskScene(active: boolean): DailyDeskScenePayload {
  const [scene, setScene] = useState<DailyDeskScenePayload>(() => localDailyDeskScene());

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void (async () => {
      try {
        const data = await platformApi<{ scene?: DailyDeskScenePayload }>("/desk-props/daily");
        if (!cancelled && data.scene) setScene(data.scene);
      } catch {
        if (!cancelled) setScene(localDailyDeskScene());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  return scene;
}
