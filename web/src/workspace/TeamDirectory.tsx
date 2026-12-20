import { useCallback, useState } from "react";
import { configurationClient } from "./configuration-api";
import { usePage } from "./configuration-hooks";
import { PageControls, PageReadError } from "./configuration-ui";

export function TeamDirectory({
  workspaceID,
  onSessionExpired,
}: {
  workspaceID: string;
  onSessionExpired: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <section className="team-directory" aria-label="责任团队目录">
      <button
        type="button"
        className="secondary-button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "收起责任团队目录" : "查看责任团队目录"}
      </button>
      {open ? (
        <TeamDirectoryContent
          workspaceID={workspaceID}
          onSessionExpired={onSessionExpired}
        />
      ) : null}
    </section>
  );
}

function TeamDirectoryContent({
  workspaceID,
  onSessionExpired,
}: {
  workspaceID: string;
  onSessionExpired: () => void;
}) {
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      configurationClient.teams(workspaceID, after, signal),
    [workspaceID],
  );
  const page = usePage(load, onSessionExpired);

  return (
    <div>
      <div className="discovery-heading">
        <div>
          <p className="section-kicker">Workspace owner</p>
          <h2>责任团队目录</h2>
          <p>查看当前工作区用于项目、组件和环境归属的责任团队。</p>
        </div>
        <PageControls page={page} />
      </div>
      {page.error ? (
        <PageReadError
          message={page.error}
          retryLabel={page.hasPrevious ? "重试本页团队" : "重试团队目录"}
          onRetry={page.retry}
          onReturnToFirstPage={page.hasPrevious ? page.refresh : undefined}
        />
      ) : !page.page ? (
        <p role="status">正在加载责任团队…</p>
      ) : page.page.items.length === 0 ? (
        <p>当前工作区还没有责任团队。</p>
      ) : (
        <ul className="configuration-members">
          {page.page.items.map((team) => (
            <li key={team.id}>
              <strong>{team.name}</strong>
              <code>{team.id}</code>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
