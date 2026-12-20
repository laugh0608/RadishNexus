import { useCallback, useEffect, useState } from "react";
import { AuthRequestError } from "../auth/api";
import { PageReadError } from "../workspace/configuration-ui";
import {
  initiativeClient,
  initiativeHealthLabels,
  initiativePath,
  initiativeStatusLabels,
  type Initiative,
} from "./api";
import { InitiativeForm, InitiativeStatusForm } from "./InitiativeListPage";

export function InitiativePage({
  workspaceID,
  initiativeID,
  onSessionExpired,
}: {
  workspaceID: string;
  initiativeID: string;
  onSessionExpired: () => void;
}) {
  const [state, setState] = useState<{
    status: "loading" | "ready" | "error" | "unavailable";
    initiative?: Initiative;
    message?: string;
  }>({ status: "loading" });
  const [revision, setRevision] = useState(0);
  const load = useCallback(() => {
    const controller = new AbortController();
    void initiativeClient
      .read(workspaceID, initiativeID, controller.signal)
      .then(
        (initiative) => {
          if (!controller.signal.aborted)
            setState({ status: "ready", initiative });
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          if (error instanceof AuthRequestError && error.status === 401) {
            onSessionExpired();
            return;
          }
          if (error instanceof AuthRequestError && error.status === 404) {
            setState({ status: "unavailable" });
            return;
          }
          setState({
            status: "error",
            message:
              error instanceof Error ? error.message : "无法加载 Initiative。",
          });
        },
      );
    return () => controller.abort();
  }, [initiativeID, onSessionExpired, workspaceID]);
  useEffect(() => load(), [load, revision]);
  if (state.status === "loading")
    return (
      <main className="configuration-panel" aria-busy="true">
        <a href={initiativePath(workspaceID)}>返回 Initiative 列表</a>
        <p role="status">正在加载 Initiative…</p>
      </main>
    );
  if (state.status === "unavailable")
    return (
      <main className="configuration-panel">
        <a href={initiativePath(workspaceID)}>返回 Initiative 列表</a>
        <p role="alert">当前 Initiative 不可读取，请检查工作区与访问权限。</p>
        <button type="button" onClick={() => setRevision((v) => v + 1)}>
          重新读取
        </button>
      </main>
    );
  if (state.status === "error")
    return (
      <main className="configuration-panel">
        <a href={initiativePath(workspaceID)}>返回 Initiative 列表</a>
        <PageReadError
          message={state.message ?? "无法加载 Initiative。"}
          retryLabel="重试 Initiative"
          onRetry={() => setRevision((v) => v + 1)}
        />
      </main>
    );
  const initiative = state.initiative!;
  return (
    <main
      className="configuration-panel initiative-detail"
      aria-label="Initiative 详情"
    >
      <a href={initiativePath(workspaceID)}>返回 Initiative 列表</a>
      <p className="section-kicker">Workspace goal</p>
      <h1>{initiative.title}</h1>
      <p>
        <strong>状态</strong> {initiativeStatusLabels[initiative.status]} ·{" "}
        <strong>健康度</strong> {initiativeHealthLabels[initiative.health]}
      </p>
      <dl>
        <dt>摘要</dt>
        <dd>{initiative.summary || "暂无摘要"}</dd>
        <dt>期望结果</dt>
        <dd>{initiative.desiredOutcome || "暂无期望结果"}</dd>
        <dt>负责人</dt>
        <dd>{initiative.ownerUserID ?? "未指定"}</dd>
        <dt>责任团队</dt>
        <dd>{initiative.ownerTeamID ?? "未指定"}</dd>
        <dt>开始时间</dt>
        <dd>{initiative.startAt ?? "未指定"}</dd>
        <dt>目标时间</dt>
        <dd>{initiative.targetAt ?? "未指定"}</dd>
        <dt>完成时间</dt>
        <dd>{initiative.completedAt ?? "未完成"}</dd>
      </dl>
      {initiative.canManage ? (
        <>
          <InitiativeStatusForm
            workspaceID={workspaceID}
            initiativeID={initiative.id}
            revision={initiative.revision ?? 0}
            currentStatus={initiative.status}
            onSessionExpired={onSessionExpired}
            onSaved={() => setRevision((v) => v + 1)}
          />
          <InitiativeForm
            workspaceID={workspaceID}
            onSessionExpired={onSessionExpired}
            initial={initiative}
            revision={initiative.revision}
            onSaved={() => setRevision((v) => v + 1)}
          />
        </>
      ) : null}
    </main>
  );
}
