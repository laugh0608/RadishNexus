import { useLayoutEffect, useRef, useState } from "react";
import { AuthRequestError } from "../auth/api";
import type { InitiativeDetail } from "./api";

type Command = (operationID: string) => Promise<InitiativeDetail>;

export interface WriteHandlers {
  onSaved: (item: InitiativeDetail) => void;
  onSessionExpired: () => void;
  onDenied: (status?: 403 | 404) => void;
  onConflict?: () => void;
}

export function useInitiativeWrite(handlers: WriteHandlers) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // Keep the original revision and fields, even if a refresh returns a newer object.
  const [pending, setPending] = useState<{
    execute: () => Promise<InitiativeDetail>;
  }>();
  const inFlight = useRef(false);
  const alive = useRef(true);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function send(command: { execute: () => Promise<InitiativeDetail> }) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await command.execute();
      if (!alive.current) return;
      setPending(undefined);
      handlers.onSaved(result);
    } catch (error) {
      if (!alive.current) return;
      const status =
        error instanceof AuthRequestError ? error.status : undefined;
      if (status === 401) {
        setPending(undefined);
        handlers.onSessionExpired();
      } else if (
        error instanceof AuthRequestError &&
        error.code === "csrf_failed"
      ) {
        setMessage("安全校验失败，请核对登录状态后重试。");
      } else if (status === 403 || status === 404) {
        setPending(undefined);
        handlers.onDenied(status);
      } else if (status === undefined || status >= 500) {
        setPending(command);
        setMessage("提交结果尚未确认，请重试原请求。");
      } else {
        // A transient rejection on retry cannot disprove the original commit.
        if (status === 409 || status === 400) setPending(undefined);
        setMessage(
          error instanceof Error ? error.message : "提交失败，请重试。",
        );
        if (status === 409) handlers.onConflict?.();
      }
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function run(command: Command) {
    if (pending || inFlight.current) return;
    const operationID = crypto.randomUUID();
    void send({ execute: () => command(operationID) });
  }
  return {
    busy,
    message,
    run,
    retry: pending ? () => void send(pending) : undefined,
  };
}
