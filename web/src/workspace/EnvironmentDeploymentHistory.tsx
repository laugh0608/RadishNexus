import { useCallback } from "react";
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
  checked,
  refreshKey,
  onSessionExpired,
  onUnavailable,
}: {
  workspace: string;
  environment: string;
  checked: boolean;
  refreshKey: number;
  onSessionExpired: () => void;
  onUnavailable: () => void;
}) {
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      ciRunTraceClient.environmentDeployments(
        workspace,
        environment,
        after,
        signal,
      ),
    [workspace, environment],
  );
  // The parent checks the environment first. Keep the cursor for a fresh
  // read on return, reserving the first-page reset for an explicit refresh.
  const page = usePage(load, onSessionExpired, {
    onUnavailable,
    enabled: checked,
    refreshKey,
    refreshOnFocus: false,
  });
  return (
    <section aria-label="部署历史">
      <h5>部署历史</h5>
      {!page.error && (
        <button type="button" onClick={page.refresh}>
          刷新部署历史
        </button>
      )}
      <TraceList
        state={page}
        retryPage={{ label: "重试本页部署历史", retry: page.retry }}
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
