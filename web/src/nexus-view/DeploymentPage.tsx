import { useEffect, useState } from "react";
import { requireWorkspaceAuthentication } from "../auth/api";
import { useDetailRefresh } from "../workspace/configuration-hooks";
import {
  DeploymentNexusViewLoadError,
  type DeploymentNexusViewLoader,
} from "./api";
import { ciRunPagePath } from "./ci-run-api";
import { NexusView } from "./NexusView";
import type { NexusViewState } from "./model";

type DeploymentProps = {
  workspaceID: string;
  deploymentID: string;
  loadDeployment: DeploymentNexusViewLoader;
  onSessionExpired: () => void;
};

export function DeploymentPage(props: DeploymentProps) {
  const { revision, refresh, suspended } = useDetailRefresh(true);
  // Drop the previous read, including links and timeline, before rechecking access.
  if (suspended) return <NexusView state={{ status: "loading" }} />;
  return <DeploymentRead key={revision} {...props} onRetry={refresh} />;
}

function DeploymentRead({
  workspaceID,
  deploymentID,
  loadDeployment,
  onSessionExpired,
  onRetry,
}: DeploymentProps & { onRetry: () => void }) {
  const [state, setState] = useState<NexusViewState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    void loadDeployment(workspaceID, deploymentID, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", data });
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        if (
          error instanceof DeploymentNexusViewLoadError &&
          error.status === 401
        ) {
          onSessionExpired();
          return;
        }
        if (requireWorkspaceAuthentication(workspaceID, error)) return;
        setState({
          status: "error",
          message:
            error instanceof DeploymentNexusViewLoadError
              ? error.userMessage
              : "服务没有返回可用的 Nexus View，请稍后重试。",
        });
      },
    );
    return () => controller.abort();
  }, [deploymentID, loadDeployment, onSessionExpired, workspaceID]);

  const sourcePath =
    state.status === "ready" && state.data.current.entityType === "deployment"
      ? ciRunPagePath(
          workspaceID,
          state.data.current.ciRun.entityRef.slice("entity://ci-run/".length),
        )
      : null;
  return (
    <>
      {sourcePath ? (
        <nav className="document-toolbar" aria-label="交付来源">
          <a href="/">工作区</a>
          <a href={sourcePath}>查看来源 CI Run</a>
        </nav>
      ) : null}
      <NexusView state={state} workspaceID={workspaceID} onRetry={onRetry} />
    </>
  );
}
