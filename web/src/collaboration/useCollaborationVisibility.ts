import { useEffect, type RefObject } from "react";
import type { CollaborationEntityType } from "./api";

export function useCollaborationVisibility(
  entityType: CollaborationEntityType,
  suspended: RefObject<boolean>,
  clearView: () => void,
  relationChanged: () => void,
) {
  useEffect(() => {
    const pause = () => {
      suspended.current = true;
      clearView();
    };
    const visible = () => {
      if (document.visibilityState === "visible") {
        suspended.current = false;
        relationChanged();
      } else if (entityType === "ticket" || entityType === "thread") pause();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) visible();
    };
    window.addEventListener("focus", relationChanged);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", restored);
    window.addEventListener("popstate", relationChanged);
    window.addEventListener("pagehide", pause);
    return () => {
      window.removeEventListener("focus", relationChanged);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("popstate", relationChanged);
      window.removeEventListener("pagehide", pause);
    };
  }, [clearView, entityType, relationChanged, suspended]);
}
