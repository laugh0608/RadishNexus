import { useCallback, useEffect, useRef, useState } from "react";
import { AuthRequestError } from "../auth/api";
import type { ConfigurationPage } from "./configuration-api";

export function useAction<Target = undefined>(
  onSessionExpired: () => void,
  onUnavailable?: () => void,
  onWriteDenied?: () => void,
) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [target, setTarget] = useState<Target>();
  const pending = useRef<symbol | null>(null);
  const alive = useRef(true);
  const retry = useRef<{ signature: string; id: string } | null>(null);
  // Invalidating a permission scope must also discard any late completion.
  const clear = useCallback(() => {
    pending.current = null;
    retry.current = null;
    setTarget(undefined);
    setBusy(false);
    setUncertain(false);
    setMessage(null);
  }, []);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = async <T>(
    kind: string,
    payload: Record<string, unknown>,
    call: (body: Record<string, unknown>) => Promise<T>,
    done: (result: T) => void,
    subject?: Target,
  ) => {
    if (pending.current) return;
    const signature = JSON.stringify({ kind, payload });
    if (target !== undefined && retry.current?.signature !== signature) return;
    if (retry.current?.signature !== signature)
      retry.current = { signature, id: crypto.randomUUID() };
    const attempt = Symbol();
    pending.current = attempt;
    setTarget(() => subject);
    setBusy(true);
    setMessage(null);
    try {
      const result = await call({
        ...payload,
        client_operation_id: retry.current.id,
      });
      if (pending.current !== attempt) return;
      retry.current = null;
      if (alive.current) {
        setTarget(undefined);
        setUncertain(false);
        setMessage("已保存。");
        done(result);
      }
    } catch (error) {
      if (!alive.current || pending.current !== attempt) return;
      if (
        onWriteDenied &&
        error instanceof AuthRequestError &&
        error.status === 403 &&
        error.code === "csrf_failed"
      ) {
        // Refusing this attempt says nothing about a previous lost receipt.
        if (!uncertain) {
          retry.current = null;
          setTarget(undefined);
        }
        setMessage("安全校验失败，请核对登录状态后重试。");
        return;
      }
      setUncertain(
        !(
          error instanceof AuthRequestError &&
          error.status !== undefined &&
          error.status < 500
        ),
      );
      if (error instanceof AuthRequestError && error.status === 401) {
        clear();
        onSessionExpired();
        return;
      }
      if (
        error instanceof AuthRequestError &&
        error.status !== undefined &&
        error.status < 500
      ) {
        retry.current = null;
        setTarget(undefined);
      }
      if (
        onWriteDenied &&
        error instanceof AuthRequestError &&
        error.status === 403
      )
        onWriteDenied();
      else if (
        error instanceof AuthRequestError &&
        (error.status === 403 || error.status === 404)
      )
        onUnavailable?.();
      setMessage(
        error instanceof Error ? error.message : "操作未完成，请重试。",
      );
    } finally {
      if (pending.current === attempt) {
        pending.current = null;
        if (alive.current) setBusy(false);
      }
    }
  };
  return { busy, message, uncertain, run, target, clear };
}
export function usePage<
  T,
  Page extends ConfigurationPage<T> = ConfigurationPage<T>,
>(
  load: (after: string | undefined, signal: AbortSignal) => Promise<Page>,
  onSessionExpired: () => void,
  {
    enabled = true,
    refreshOnFocus = true,
    refreshKey,
    restartOnCursorConflict = false,
    refreshOnRestore = false,
    onUnavailable,
  }: {
    enabled?: boolean;
    refreshOnFocus?: boolean;
    refreshKey?: number;
    restartOnCursorConflict?: boolean;
    refreshOnRestore?: boolean;
    onUnavailable?: () => void;
  } = {},
) {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    page?: Page;
    error?: string;
    loader?: typeof load;
    cursor?: string;
    revision?: number;
    refreshKey?: number;
  }>({});
  const cursor = cursors[cursors.length - 1];
  const refresh = useCallback(() => {
    setState({});
    setCursors([undefined]);
    setRevision((v) => v + 1);
  }, []);
  const retry = useCallback(() => setRevision((v) => v + 1), []);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void load(cursor, controller.signal).then(
      (page) => {
        if (!controller.signal.aborted)
          setState({ page, loader: load, cursor, revision, refreshKey });
      },
      (error) => {
        if (controller.signal.aborted) return;
        if (error instanceof AuthRequestError && error.status === 401) {
          setState({});
          onSessionExpired();
          return;
        }
        if (
          error instanceof AuthRequestError &&
          (error.status === 403 || error.status === 404)
        )
          onUnavailable?.();
        if (
          restartOnCursorConflict &&
          cursor &&
          error instanceof AuthRequestError &&
          error.status === 409
        ) {
          refresh();
          return;
        }
        setState({
          error: error instanceof Error ? error.message : "无法加载配置。",
          loader: load,
          refreshKey,
          cursor,
          revision,
        });
      },
    );
    return () => controller.abort();
  }, [
    enabled,
    load,
    cursor,
    revision,
    refreshKey,
    onSessionExpired,
    onUnavailable,
    refresh,
    restartOnCursorConflict,
  ]);
  useEffect(() => {
    if (!refreshOnFocus) return;
    const focus = () => refresh();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [refresh, refreshOnFocus]);
  useEffect(() => {
    if (!refreshOnRestore) return;
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("pageshow", restored);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("pageshow", restored);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh, refreshOnRestore]);
  const current =
    enabled &&
    state.loader === load &&
    state.cursor === cursor &&
    state.refreshKey === refreshKey &&
    state.revision === revision
      ? state
      : {};
  return {
    ...current,
    refresh,
    retry,
    next: () => {
      if (current.page?.nextCursor) {
        setState({});
        setCursors((v) => [...v, current.page!.nextCursor!]);
      }
    },
    previous: () => {
      setState({});
      setCursors((v) => v.slice(0, -1));
    },
    pageNumber: cursors.length,
    hasPrevious: cursors.length > 1,
  };
}

export function useDetailRefresh(standalone: boolean) {
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((r) => r + 1), []);
  const [suspended, setSuspended] = useState(false);
  useEffect(() => {
    window.addEventListener("focus", refresh);
    if (!standalone) return () => window.removeEventListener("focus", refresh);
    const pause = () => setSuspended(true);
    const resume = () => {
      setSuspended(false);
      refresh();
    };
    const visibility = () => (document.hidden ? pause() : resume());
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) resume();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", pause);
    window.addEventListener("pageshow", restored);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", pause);
      window.removeEventListener("pageshow", restored);
    };
  }, [standalone, refresh]);
  return { revision, refresh, suspended };
}
