import { CIRunTracePanels } from "./CIRunTracePanels";
import { StagingDeploymentForm } from "./StagingDeploymentForm";
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthRequestError, requireWorkspaceAuthentication } from "../auth/api";
import { loadCIRun, type CIRunLoader } from "./ci-run-api";
import { NexusView } from "./NexusView";
import type { NexusViewState } from "./model";

export function CIRunPage({
  workspaceID,
  ciRunID,
  onSessionExpired,
  load = loadCIRun,
  navigate = (path: string) => window.location.assign(path),
}: {
  workspaceID: string;
  ciRunID: string;
  onSessionExpired: () => void;
  load?: CIRunLoader;
  navigate?: (path: string) => void;
}) {
  const [state, setState] = useState<
    NexusViewState & { sourceSignal?: AbortSignal }
  >({ status: "loading" });
  const [requestKey, setRequestKey] = useState(0);
  const [stagingFormVersion, setStagingFormVersion] = useState(0);
  const activeRead = useRef<AbortController | undefined>(undefined);
  const clearProtectedState = useCallback((message: string) => {
    activeRead.current?.abort();
    setState({ status: "error", message });
    setStagingFormVersion((version) => version + 1);
  }, []);
  const expireSession = useCallback(() => {
    clearProtectedState("会话已失效，请重新登录。");
    onSessionExpired();
  }, [clearProtectedState, onSessionExpired]);
  const onUnavailable = useCallback(() => {
    clearProtectedState("当前无法访问此构建，请重新读取。");
  }, [clearProtectedState]);
  useEffect(() => {
    const forget = () => {
      activeRead.current?.abort();
      setState({ status: "loading" });
    };
    const refresh = () => {
      forget();
      const current = new AbortController();
      activeRead.current = current;
      void load(workspaceID, ciRunID, current.signal).then(
        (data) => {
          if (!current.signal.aborted)
            setState({ status: "ready", data, sourceSignal: current.signal });
        },
        (error: unknown) => {
          if (current.signal.aborted) return;
          if (error instanceof AuthRequestError && error.status === 401) {
            expireSession();
            return;
          }
          if (
            error instanceof AuthRequestError &&
            (error.status === 403 || error.status === 404)
          ) {
            clearProtectedState(error.userMessage);
            requireWorkspaceAuthentication(workspaceID, error);
            return;
          }
          setState({
            status: "error",
            message:
              error instanceof AuthRequestError
                ? error.userMessage
                : "CI Run 读取失败，请重试。",
          });
        },
      );
    };
    const visibility = () => (document.hidden ? forget() : refresh());
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", forget);
    window.addEventListener("pageshow", restored);
    return () => {
      activeRead.current?.abort();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", forget);
      window.removeEventListener("pageshow", restored);
    };
  }, [
    workspaceID,
    ciRunID,
    load,
    clearProtectedState,
    expireSession,
    requestKey,
  ]);
  return (
    <div className="ci-run-page">
      <header className="document-toolbar">
        <nav aria-label="构建位置">
          <a href="/">工作区</a>
          <span aria-hidden="true">/</span>
          <span>CI Run</span>
        </nav>
        <button type="button" onClick={() => setRequestKey((key) => key + 1)}>
          读取最新构建
        </button>
      </header>
      <StagingDeploymentForm
        key={`${workspaceID}/${ciRunID}/${stagingFormVersion}`}
        workspaceID={workspaceID}
        ciRunID={ciRunID}
        sourceSignal={state.sourceSignal}
        available={
          state.status === "ready" &&
          state.data.current.entityType === "ci-run" &&
          state.data.current.status === "succeeded"
        }
        navigate={navigate}
        onSessionExpired={expireSession}
        onUnavailable={onUnavailable}
      />
      <NexusView
        workspaceID={workspaceID}
        state={state}
        onRetry={() => setRequestKey((key) => key + 1)}
      />
      {state.status === "ready" && (
        <CIRunTracePanels
          key={`${workspaceID}/${ciRunID}`}
          workspace={workspaceID}
          run={ciRunID}
          onSessionExpired={expireSession}
          onUnavailable={onUnavailable}
        />
      )}
    </div>
  );
}
