import { useCallback, useEffect } from "react";
import { AuthRequestError } from "../auth/api";
import { TraceList } from "../collaboration/TicketCIRuns";
import { deploymentNexusViewPagePath } from "../nexus-view/api";
import { ciRunPagePath } from "../nexus-view/ci-run-api";
import {
  buildStatusLabels,
  ciRunTraceClient,
} from "../nexus-view/ci-run-trace-api";
import { usePage } from "./configuration-hooks";

export function EnvironmentDeploymentHistory({
  workspace,
  environment,
  onSessionExpired,
  onUnavailable,
}: {
  workspace: string;
  environment: string;
  onSessionExpired: () => void;
  onUnavailable: () => void;
}) {
  const load = useCallback(
    async (after: string | undefined, signal: AbortSignal) => {
      try {
        return await ciRunTraceClient.environmentDeployments(
          workspace,
          environment,
          after,
          signal,
        );
      } catch (error) {
        if (
          !signal.aborted &&
          error instanceof AuthRequestError &&
          (error.status === 403 || error.status === 404)
        )
          onUnavailable();
        throw error;
      }
    },
    [workspace, environment, onUnavailable],
  );
  const page = usePage(load, onSessionExpired);
  const refresh = page.refresh;
  useEffect(() => {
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
  }, [refresh]);
  return (
    <section aria-label="部署历史">
      <h5>部署历史</h5>
      <button type="button" onClick={refresh}>
        刷新部署历史
      </button>
      <TraceList
        state={page}
        empty="此环境暂无可读的部署记录。"
        row={(item) => (
          <>
            <time dateTime={item.completedAt}>
              {new Date(item.completedAt).toLocaleString()}
            </time>
            {" · "}
            {buildStatusLabels[item.status]}
            {" · "}
            <a href={deploymentNexusViewPagePath(workspace, item.id)!}>
              部署 {item.id}
            </a>
            {" · "}
            <a href={ciRunPagePath(workspace, item.runID)!}>
              来源构建 {item.runID}
            </a>
          </>
        )}
      />
    </section>
  );
}
