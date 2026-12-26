import { useCallback, useLayoutEffect, useRef, useReducer } from "react";
import { useAction } from "../workspace/configuration-hooks";
import { useExecutionWrite } from "./execution-write";
import type { TicketComponentTarget } from "./TicketComponents";

// The keyed Ticket owns submitted commands while its panels recheck access.
// Only the mounted panels can offer retries, after reading current capabilities.
export function useTicketRelationActions(
  accessLost: boolean,
  onSessionExpired: () => void,
  onUnavailable: () => void,
  onWriteDenied: () => void,
) {
  const [denials, deny] = useReducer((count: number) => count + 1, 0);
  const componentAction = useAction<TicketComponentTarget>(
    onSessionExpired,
    onUnavailable,
    deny,
  );
  const buildWrite = useExecutionWrite({
    onSessionExpired,
    onUnavailable,
    onWriteDenied: deny,
  });
  const clearComponents = componentAction.clear;
  const clearBuilds = buildWrite.clear;
  const onReadOnly = useCallback(
    (recheck: boolean) => {
      clearComponents();
      clearBuilds();
      if (recheck) onWriteDenied();
    },
    [clearComponents, clearBuilds, onWriteDenied],
  );
  useLayoutEffect(() => {
    if (accessLost) onReadOnly(false);
  }, [accessLost, onReadOnly]);
  useLayoutEffect(() => {
    if (denials > 0) onReadOnly(true);
  }, [denials, onReadOnly]);
  return { componentAction, buildWrite, onReadOnly };
}

// Both associations require the same active Project and contributor role.
// A local downgrade also invalidates confirmations in the other panel. Initial
// read-only responses clear pending writes without restarting the parent read.
export function useTicketRelationAccess(
  onReadOnly: (recheck: boolean) => void,
) {
  const writable = useRef(false);
  return useCallback(
    (allowed: boolean) => {
      if (!allowed) onReadOnly(writable.current);
      writable.current = allowed;
    },
    [onReadOnly],
  );
}
