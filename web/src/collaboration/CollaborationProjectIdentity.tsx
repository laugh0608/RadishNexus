import type { ProjectConfiguration } from "../workspace/configuration-api";
import { ConfigurationName } from "../workspace/configuration-ui";
import { projectDecisionsPath } from "../workspace/project-decisions-api";
import { projectTicketsPath } from "../workspace/project-tickets-api";
import type { CollaborationEntityType } from "./api";

export function CollaborationProjectIdentity({
  workspaceID,
  entityType,
  project,
}: {
  workspaceID: string;
  entityType: CollaborationEntityType;
  project: ProjectConfiguration;
}) {
  return (
    <div>
      <dt>所属项目</dt>
      <dd className="collaboration-project-identity">
        <strong>
          <ConfigurationName object={project} />
          {project.status === "archived" && " · 已归档"}
        </strong>
        <code>{project.id}</code>
        {entityType === "decision" ? (
          <a href={projectDecisionsPath(workspaceID, project.id)}>
            查看项目决策
          </a>
        ) : entityType === "ticket" ? (
          <a href={projectTicketsPath(workspaceID, project.id)}>查看项目工单</a>
        ) : null}
      </dd>
    </div>
  );
}
