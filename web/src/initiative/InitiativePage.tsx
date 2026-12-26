import { useCallback, useEffect, useRef, useState } from "react";
import { AuthRequestError } from "../auth/api";
import { PageReadError } from "../workspace/configuration-ui";
import {
  initiativeClient,
  initiativeHealthLabels,
  initiativePath,
  initiativeStatusLabels,
  type InitiativeDetail,
} from "./api";
import { InitiativeForm } from "./InitiativeForm";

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
    status: "loading" | "ready" | "error" | "unavailable" | "expired";
    initiative?: InitiativeDetail;
    message?: string;
  }>({ status: "loading" });
  const [editorVersion, setEditorVersion] = useState(0);
  const currentRead = useRef<AbortController | null>(null);
  const minimumRevision = useRef(0);
  const expired = useRef(false);
  const expire = useCallback(() => {
    currentRead.current?.abort();
    expired.current = true;
    setState({ status: "expired" });
    onSessionExpired();
  }, [onSessionExpired]);

  const load = useCallback(
    (clear = false) => {
      if (expired.current) return;
      if (clear) setEditorVersion((v) => v + 1);
      currentRead.current?.abort();
      const controller = new AbortController();
      currentRead.current = controller;
      setState((previous) => ({
        status: "loading",
        initiative: clear ? undefined : previous.initiative,
      }));
      void initiativeClient
        .read(workspaceID, initiativeID, controller.signal)
        .then((initiative) => {
          if (controller.signal.aborted) return;
          if (initiative.revision < minimumRevision.current)
            throw new Error("尚未读到最新版本，请重试。");
          minimumRevision.current = initiative.revision;
          setState({ status: "ready", initiative });
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          if (error instanceof AuthRequestError) {
            if (error.status === 401) {
              expire();
              return;
            }
            if (error.status === 403 || error.status === 404) {
              setState({ status: "unavailable" });
              return;
            }
          }
          setState((previous) => ({
            status: "error",
            initiative: previous.initiative,
            message:
              error instanceof Error ? error.message : "无法加载 Initiative。",
          }));
        });
    },
    [initiativeID, expire, workspaceID],
  );
  const denyWrite = useCallback(
    (code?: 403 | 404) => {
      if (code === 404) {
        currentRead.current?.abort();
        setState({ status: "unavailable" });
      } else load(true);
    },
    [load],
  );
  useEffect(() => {
    const refresh = () => load();
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", restored);
    document.addEventListener("visibilitychange", visible);
    return () => {
      currentRead.current?.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", restored);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [load]);

  const { initiative, status } = state;
  return (
    <main
      className="configuration-panel initiative-detail"
      aria-label="Initiative 详情"
      aria-busy={status === "loading"}
    >
      <a href={initiativePath(workspaceID)}>返回 Initiative 列表</a>
      {status === "loading" ? <p role="status">正在加载 Initiative…</p> : null}
      {status === "expired" ? (
        <p role="alert">会话已失效，请重新登录。</p>
      ) : null}
      {status === "unavailable" ? (
        <>
          <p role="alert">当前 Initiative 不可读取，请检查工作区与访问权限。</p>
          <button type="button" onClick={() => load()}>
            重新读取
          </button>
        </>
      ) : null}
      {status === "error" ? (
        <PageReadError
          message={state.message ?? "无法加载 Initiative。"}
          retryLabel="重试 Initiative"
          onRetry={() => load()}
        />
      ) : null}
      {initiative && status === "ready" ? (
        <>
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
        </>
      ) : null}
      {initiative?.canManage ? (
        <div hidden={status !== "ready"}>
          <InitiativeForm
            key={editorVersion}
            workspaceID={workspaceID}
            initial={initiative}
            onSessionExpired={expire}
            onSaved={(result) => {
              minimumRevision.current = Math.max(
                minimumRevision.current,
                result.revision,
              );
              load(true);
            }}
            onDenied={denyWrite}
            onConflict={() => load()}
          />
        </div>
      ) : null}
    </main>
  );
}
