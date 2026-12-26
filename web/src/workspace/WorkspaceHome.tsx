import { ManagementPanel } from "./ManagementPanel";
import { OwnerTransferPanel } from "./OwnerTransferPanel";
import { ciRunPagePath } from "../nexus-view/ci-run-api";
import { useState, type FormEvent } from "react";
import type { SessionContext } from "../auth/api";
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
import type { ConfigurationObject } from "./configuration-api";
import { TeamDirectory } from "./TeamDirectory";
import { initiativePath } from "../initiative/api";

export function WorkspaceHome({
  session,
  navigate,
  client,
  onSessionExpired,
  onSessionRefresh = async () => {},
}: {
  client: DiscoveryClient;
  onSessionRefresh?: () => Promise<void>;
  onSessionExpired: () => void;
  session: SessionContext;
  navigate: (path: string) => void;
}) {
  const [selectedWorkspaceID, setWorkspaceID] = useState(
    session.workspaces[0]?.id ?? "",
  );
  const workspaceID = session.workspaces.some(
    (w) => w.id === selectedWorkspaceID,
  )
    ? selectedWorkspaceID
    : (session.workspaces[0]?.id ?? "");
  const [ciRunID, setCIRunID] = useState("");
  const [deploymentID, setDeploymentID] = useState("");
  const [channelID, setChannelID] = useState("");
  const [collaborationType, setCollaborationType] =
    useState<CollaborationEntityType>("thread");
  const [collaborationID, setCollaborationID] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [createdProject, setCreatedProject] = useState<{
    workspaceID: string;
    project: ConfigurationObject;
    generation: number;
  } | null>(null);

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
          <p>这里只展示你当前可访问的项目与频道。</p>
        </div>
        <label className="workspace-selector">
          <span>Workspace</span>
          <select
            disabled={session.workspaces.length === 0}
            onChange={(event) => setWorkspaceID(event.target.value)}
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
        {workspaceID === "" ? (
          <p>你还没有加入工作区。请在“账户与邀请”中接受邀请。</p>
        ) : session.workspaces.find((w) => w.id === workspaceID)
            ?.requiresAuthentication ? (
          <div>
            <p role="status">
              此工作区的旧会话已失效。请重新认证；其他工作区仍可继续使用。
            </p>
            <button type="button" onClick={() => navigate("/account")}>
              前往账户重新认证
            </button>
          </div>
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
            {session.workspaces.find(
              (workspace) => workspace.id === workspaceID,
            )?.role === "owner" ? (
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
              key={`delivery:${workspaceID}:${session.workspaces.find((w) => w.id === workspaceID)?.role}`}
              workspaceID={workspaceID}
              workspaceName={
                session.workspaces.find((w) => w.id === workspaceID)?.name ??
                workspaceID
              }
              userID={session.user.id}
              isOwner={
                session.workspaces.find((w) => w.id === workspaceID)?.role ===
                "owner"
              }
              onSessionExpired={onSessionExpired}
            />
            {session.workspaces.find(
              (workspace) => workspace.id === workspaceID,
            )?.role === "owner" ? (
              <TeamDirectory
                key={`teams:${workspaceID}`}
                workspaceID={workspaceID}
                onSessionExpired={onSessionExpired}
              />
            ) : null}
            <ProjectBrowser
              key={`${workspaceID}:${createdProject?.generation ?? 0}`}
              workspaceID={workspaceID}
              userID={session.user.id}
              initialProject={
                createdProject?.workspaceID === workspaceID
                  ? {
                      id: createdProject.project.id,
                      title: createdProject.project.name,
                      status: createdProject.project.status,
                    }
                  : undefined
              }
              client={client}
              navigate={navigate}
              onSessionExpired={onSessionExpired}
            />
          </>
        )}
        <details className="known-object-launchers">
          <summary>按 ID 打开对象</summary>
          <div className="resource-launchers">
            <form onSubmit={openChannel}>
              <p>Channel</p>
              <label>
                <span>Channel ID</span>
                <input
                  autoComplete="off"
                  disabled={session.workspaces.length === 0}
                  onChange={(event) => setChannelID(event.target.value)}
                  placeholder="chn_…"
                  required
                  value={channelID}
                />
              </label>
              <button
                className="primary-button"
                disabled={session.workspaces.length === 0}
                type="submit"
              >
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
                  disabled={session.workspaces.length === 0}
                  onChange={(event) => setCIRunID(event.target.value)}
                  placeholder="cir_…"
                  required
                  value={ciRunID}
                />
              </label>
              <button
                className="secondary-button"
                disabled={session.workspaces.length === 0}
                type="submit"
              >
                打开 CI Run
              </button>
            </form>
            <form onSubmit={openDeployment}>
              <p>Deployment</p>
              <label>
                <span>Deployment ID</span>
                <input
                  autoComplete="off"
                  disabled={session.workspaces.length === 0}
                  onChange={(event) => setDeploymentID(event.target.value)}
                  placeholder="dpl_…"
                  required
                  value={deploymentID}
                />
              </label>
              <button
                className="secondary-button"
                disabled={session.workspaces.length === 0}
                type="submit"
              >
                打开 Nexus View
              </button>
            </form>
            <form onSubmit={openCollaboration}>
              <p>Collaboration</p>
              <label>
                <span>协作对象类型</span>
                <select
                  disabled={session.workspaces.length === 0}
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
                  disabled={session.workspaces.length === 0}
                  onChange={(event) => setCollaborationID(event.target.value)}
                  placeholder="thr_… / dec_… / tkt_…"
                  required
                  value={collaborationID}
                />
              </label>
              <button
                className="secondary-button"
                disabled={session.workspaces.length === 0}
                type="submit"
              >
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
      </section>
    </main>
  );
}
