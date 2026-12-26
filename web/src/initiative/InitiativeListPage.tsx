import { useCallback, useState } from "react";
import { usePage } from "../workspace/configuration-hooks";
import { PageControls, PageReadError } from "../workspace/configuration-ui";
import {
  initiativeClient,
  initiativePagePath,
  initiativeStatusLabels,
  initiativeHealthLabels,
} from "./api";
import { InitiativeForm } from "./InitiativeForm";

export function InitiativeListPage({
  workspaceID,
  isOwner,
  onSessionExpired,
}: {
  workspaceID: string;
  isOwner: boolean;
  onSessionExpired: () => void;
}) {
  const [showCreate, setShowCreate] = useState(false);
  const [createdID, setCreatedID] = useState<string>();
  const [denied, setDenied] = useState(false);
  const [expired, setExpired] = useState(false);
  const unavailable = useCallback(() => {
    setShowCreate(false);
    setCreatedID(undefined);
    setDenied(true);
  }, []);
  const expire = useCallback(() => {
    setExpired(true);
    onSessionExpired();
  }, [onSessionExpired]);
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      initiativeClient.list(workspaceID, after, signal),
    [workspaceID],
  );
  const page = usePage(load, expire, {
    onUnavailable: unavailable,
    refreshOnRestore: true,
    restartOnCursorConflict: true,
  });
  const { refresh } = page;
  const denyWrite = useCallback(() => {
    unavailable();
    refresh();
  }, [unavailable, refresh]);
  if (expired) return <p role="alert">会话已失效，请重新登录。</p>;
  return (
    <main
      className="configuration-panel initiative-list"
      aria-label="Initiative 列表"
    >
      <a href="/">返回工作台</a>
      <div className="discovery-heading">
        <div>
          <p className="section-kicker">Workspace goals</p>
          <h1>Initiative</h1>
          <p>查看当前工作区的阶段目标和健康度。</p>
        </div>
        <PageControls page={page} />
      </div>
      {isOwner && !denied ? (
        showCreate ? (
          <InitiativeForm
            onSessionExpired={expire}
            workspaceID={workspaceID}
            onClose={() => setShowCreate(false)}
            onDenied={denyWrite}
            onSaved={(item) => {
              setCreatedID(item.id);
              setShowCreate(false);
              page.refresh();
            }}
          />
        ) : (
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              setCreatedID(undefined);
              setShowCreate(true);
            }}
          >
            创建 Initiative
          </button>
        )
      ) : null}
      {isOwner && !denied && createdID ? (
        <p role="status">
          创建请求已确认。{" "}
          {page.page &&
          !page.page.items.some((item) => item.id === createdID) ? (
            <a href={initiativePagePath(workspaceID, createdID)}>
              打开刚创建的 Initiative
            </a>
          ) : null}
        </p>
      ) : null}
      {denied && isOwner && !page.error ? (
        <p role="alert">
          当前无法创建 Initiative，请重新确认工作区与访问权限。
        </p>
      ) : null}
      {page.error ? (
        <PageReadError
          message={page.error}
          retryLabel={
            page.hasPrevious ? "重试本页 Initiative" : "重试 Initiative 列表"
          }
          onRetry={page.retry}
          onReturnToFirstPage={page.hasPrevious ? page.refresh : undefined}
        />
      ) : !page.page ? (
        <p role="status">正在加载 Initiative…</p>
      ) : page.page.items.length === 0 ? (
        <p>当前工作区还没有 Initiative。</p>
      ) : (
        <ul className="configuration-members initiative-items">
          {page.page.items.map((initiative) => (
            <li key={initiative.id}>
              <a href={initiativePagePath(workspaceID, initiative.id)}>
                <strong>{initiative.title}</strong>
              </a>
              <span>{initiativeStatusLabels[initiative.status]}</span>
              <span>{initiativeHealthLabels[initiative.health]}</span>
              <code>{initiative.id}</code>
              {initiative.summary ? <p>{initiative.summary}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
