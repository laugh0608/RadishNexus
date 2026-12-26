import { ManagementPanel } from "./ManagementPanel";
import { OwnerTransferPanel } from "./OwnerTransferPanel";
import { ciRunPagePath } from "../nexus-view/ci-run-api";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AuthRequestError, type SessionContext } from "../auth/api";
import { channelPagePath } from "../channel/api";
import {
  collaborationPagePath,
  type CollaborationEntityType,
} from "../collaboration/api";
import { deploymentNexusViewPagePath } from "../nexus-view/api";
import type { DiscoveryClient } from "./api";
import { DeliveryConfigurationPanel } from "./DeliveryConfigurationPanel";
import { ProjectBrowser } from "./ProjectBrowser";
import { myTicketsPath } from "./my-tickets-api";
import { FoundationCreate } from "./ConfigurationPanel";
import type { ProjectConfiguration } from "./configuration-api";
import { TeamDirectory } from "./TeamDirectory";
import { PageReadError } from "./configuration-ui";
import { initiativePath } from "../initiative/api";

type SessionRefresh = (mode?: "require-current") => Promise<void>;

export function WorkspaceHome({
  session,
  navigate,
  client,
  onSessionExpired,
  onSessionRefresh,
}: {
  client: DiscoveryClient;
  onSessionRefresh: SessionRefresh;
  onSessionExpired: () => void;
  session: SessionContext;
  navigate: (path: string) => void;
}) {
  const [selectedWorkspaceID, setWorkspaceID] = useState(
    session.workspaces[0]?.id ?? "",
  );
  const workspace =
    session.workspaces.find((w) => w.id === selectedWorkspaceID) ??
    session.workspaces[0];
  const workspaceID = workspace?.id ?? "";
  const [deniedIDs, setDeniedIDs] = useState<string[]>([]);
  const [createdProject, setCreatedProject] = useState<{
    workspaceID: string;
    project: ProjectConfiguration;
    generation: number;
  } | null>(null);

  // A Workspace list denial invalidates sibling panels, even if the next
  // session probe fails. An individual project's denial stays in ProjectBrowser.
  const denyWorkspace = useCallback(() => {
    setCreatedProject(null);
    setDeniedIDs((ids) =>
      ids.includes(workspaceID) ? ids : [...ids, workspaceID],
    );
  }, [workspaceID]);

  return (
    <main className="shell-home workspace-home">
      <section className="shell-welcome" aria-labelledby="shell-home-title">
        <p className="section-kicker">Current workspace context</p>
        <h1 id="shell-home-title">欢迎回来，{session.user.displayName}</h1>
        <p>从工作区中的项目开始，查看频道并继续协作。</p>
      </section>
      <section
        className="workspace-launcher"
        aria-labelledby="deployment-launcher-title"
      >
        <div>
          <p className="section-kicker">Workspace</p>
          <h2 id="deployment-launcher-title">进入当前工作上下文</h2>
          <p>选择工作区后，可浏览项目、阶段目标和软件组件。</p>
        </div>
        <label className="workspace-selector">
          <span>Workspace</span>
          <select
            disabled={session.workspaces.length === 0}
            onChange={(event) => {
              setCreatedProject(null);
              setWorkspaceID(event.target.value);
            }}
            required
            value={workspaceID}
          >
            {session.workspaces.map((workspace) => (
              <option key={workspace.id} value={workspace.id}>
                {workspace.name} · {workspace.role}
                {workspace.requiresAuthentication ? " · 需重新认证" : ""}
              </option>
            ))}
          </select>
        </label>
        {!workspace ? (
          <p>你还没有加入工作区。请在“账户与邀请”中接受邀请。</p>
        ) : workspace.requiresAuthentication ? (
          <div>
            <p role="status">
              此工作区的旧会话已失效。请重新认证；其他工作区仍可继续使用。
            </p>
            <button type="button" onClick={() => navigate("/account")}>
              前往账户重新认证
            </button>
          </div>
        ) : deniedIDs.includes(workspaceID) ? (
          <WorkspaceUnavailable
            key={workspaceID}
            onSessionRefresh={onSessionRefresh}
            onSessionExpired={onSessionExpired}
            onRetry={() =>
              setDeniedIDs((ids) => ids.filter((id) => id !== workspaceID))
            }
          />
        ) : (
          <>
            <a href={myTicketsPath(workspaceID)}>我的工单</a>
            <a href={initiativePath(workspaceID)}>Initiative</a>
            <ManagementPanel
              key={`membership:${workspaceID}`}
              scope={{
                workspace: workspaceID,
                kind: "workspace",
                id: workspaceID,
              }}
              userID={session.user.id}
              onSessionExpired={onSessionExpired}
              onChanged={onSessionRefresh}
              onLeft={() => navigate("/")}
            />
            <OwnerTransferPanel
              key={`owner:${session.user.id}:${workspaceID}`}
              workspaceID={workspaceID}
              userID={session.user.id}
              onSessionExpired={onSessionExpired}
              onChanged={onSessionRefresh}
            />
            {workspace.role === "owner" ? (
              <FoundationCreate
                key={`create:${workspaceID}`}
                workspaceID={workspaceID}
                userID={session.user.id}
                onCreated={(project) =>
                  setCreatedProject((previous) => ({
                    workspaceID,
                    project,
                    generation: (previous?.generation ?? 0) + 1,
                  }))
                }
                onSessionExpired={onSessionExpired}
              />
            ) : null}
            <DeliveryConfigurationPanel
              key={`delivery:${workspaceID}:${workspace.role}`}
              workspaceID={workspaceID}
              workspaceName={workspace.name}
              onWorkspaceUnavailable={denyWorkspace}
              userID={session.user.id}
              isOwner={workspace.role === "owner"}
              onSessionExpired={onSessionExpired}
            />
            {workspace.role === "owner" ? (
              <TeamDirectory
                key={`teams:${workspaceID}`}
                workspaceID={workspaceID}
                onSessionExpired={onSessionExpired}
              />
            ) : null}
            <ProjectBrowser
              onWorkspaceUnavailable={denyWorkspace}
              key={`${workspaceID}:${createdProject?.generation ?? 0}`}
              workspaceID={workspaceID}
              userID={session.user.id}
              initialProject={
                createdProject?.workspaceID === workspaceID
                  ? {
                      id: createdProject.project.id,
                      title: createdProject.project.name,
                      key: createdProject.project.key,
                      status: createdProject.project.status,
                    }
                  : undefined
              }
              client={client}
              navigate={navigate}
              onSessionExpired={onSessionExpired}
            />
            <KnownObjectLaunchers
              key={workspaceID}
              workspaceID={workspaceID}
              navigate={navigate}
            />
          </>
        )}
      </section>
    </main>
  );
}

function WorkspaceUnavailable({
  onSessionRefresh,
  onSessionExpired,
  onRetry,
}: {
  onSessionRefresh: SessionRefresh;
  onSessionExpired: () => void;
  onRetry: () => void;
}) {
  const [status, setStatus] = useState<"checking" | "checked" | "failed">(
    "checking",
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void onSessionRefresh("require-current").then(
      () => {
        if (active) setStatus("checked");
      },
      (error: unknown) => {
        // The shell already filters stale sessions. Expiry affects every workspace.
        if (error instanceof AuthRequestError && error.status === 401)
          onSessionExpired();
        else if (active) setStatus("failed");
      },
    );
    return () => {
      active = false;
    };
  }, [attempt, onSessionExpired, onSessionRefresh]);
  if (status === "failed") {
    return (
      <PageReadError
        message="无法核对工作区权限，内容已清空。"
        retryLabel="重新核对权限"
        onRetry={() => {
          setStatus("checking");
          setAttempt((v) => v + 1);
        }}
      />
    );
  }
  return (
    <div>
      <p role="alert">当前工作区已不可访问，内容已清空。</p>
      {status === "checking" ? (
        <p role="status">正在核对工作区权限…</p>
      ) : (
        <button type="button" onClick={onRetry}>
          重新加载工作区
        </button>
      )}
    </div>
  );
}

function KnownObjectLaunchers({
  workspaceID,
  navigate,
}: {
  workspaceID: string;
  navigate: (path: string) => void;
}) {
  const [ciRunID, setCIRunID] = useState("");
  const [deploymentID, setDeploymentID] = useState("");
  const [channelID, setChannelID] = useState("");
  const [collaborationType, setCollaborationType] =
    useState<CollaborationEntityType>("thread");
  const [collaborationID, setCollaborationID] = useState("");
  const [error, setError] = useState<string | null>(null);
  const openDeployment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const path = deploymentNexusViewPagePath(workspaceID, deploymentID.trim());
    if (path === null) {
      setError("请选择 Workspace，并输入以 dpl_ 开头的有效 Deployment ID。");
      return;
    }
    setError(null);
    navigate(path);
  };

  const openChannel = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const path = channelPagePath(workspaceID, channelID.trim());
    if (path === null) {
      setError("请选择 Workspace，并输入以 chn_ 开头的有效 Channel ID。");
      return;
    }
    setError(null);
    navigate(path);
  };

  const openCollaboration = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const path = collaborationPagePath(
      workspaceID,
      collaborationType,
      collaborationID.trim(),
    );
    if (path === null) {
      setError(
        "请选择 Workspace、协作对象类型，并输入匹配 thr_ / dec_ / tkt_ 的稳定 ID。",
      );
      return;
    }
    setError(null);
    navigate(path);
  };

  return (
    <>
      <details className="known-object-launchers">
        <summary>按 ID 打开对象</summary>
        <div className="resource-launchers">
          <form onSubmit={openChannel}>
            <p>Channel</p>
            <label>
              <span>Channel ID</span>
              <input
                autoComplete="off"
                onChange={(event) => setChannelID(event.target.value)}
                placeholder="chn_…"
                required
                value={channelID}
              />
            </label>
            <button className="primary-button" type="submit">
              打开 Channel
            </button>
          </form>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const path = ciRunPagePath(workspaceID, ciRunID.trim());
              if (!path) {
                setError(
                  "请选择 Workspace，并输入以 cir_ 开头的有效 CI Run ID。",
                );
                return;
              }
              setError(null);
              navigate(path);
            }}
          >
            <p>CI Run</p>
            <label>
              <span>CI Run ID</span>
              <input
                autoComplete="off"
                onChange={(event) => setCIRunID(event.target.value)}
                placeholder="cir_…"
                required
                value={ciRunID}
              />
            </label>
            <button className="secondary-button" type="submit">
              打开 CI Run
            </button>
          </form>
          <form onSubmit={openDeployment}>
            <p>Deployment</p>
            <label>
              <span>Deployment ID</span>
              <input
                autoComplete="off"
                onChange={(event) => setDeploymentID(event.target.value)}
                placeholder="dpl_…"
                required
                value={deploymentID}
              />
            </label>
            <button className="secondary-button" type="submit">
              打开 Nexus View
            </button>
          </form>
          <form onSubmit={openCollaboration}>
            <p>Collaboration</p>
            <label>
              <span>协作对象类型</span>
              <select
                onChange={(event) =>
                  setCollaborationType(
                    event.target.value as CollaborationEntityType,
                  )
                }
                value={collaborationType}
              >
                <option value="thread">Thread</option>
                <option value="decision">Decision</option>
                <option value="ticket">Ticket</option>
              </select>
            </label>
            <label>
              <span>协作对象 ID</span>
              <input
                autoComplete="off"
                onChange={(event) => setCollaborationID(event.target.value)}
                placeholder="thr_… / dec_… / tkt_…"
                required
                value={collaborationID}
              />
            </label>
            <button className="secondary-button" type="submit">
              打开协作对象
            </button>
          </form>
        </div>
      </details>
      {error === null ? null : (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
