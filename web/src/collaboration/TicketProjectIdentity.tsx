import type { ProjectConfiguration } from "../workspace/configuration-api";
import { ConfigurationName } from "../workspace/configuration-ui";
import { projectTicketsPath } from "../workspace/project-tickets-api";

export function TicketProjectIdentity({
  workspaceID,
  project,
}: {
  workspaceID: string;
  project: ProjectConfiguration;
}) {
  return (
    <div>
      <dt>所属项目</dt>
      <dd className="ticket-project-identity">
        <strong>
          <ConfigurationName object={project} />
          {project.status === "archived" && " · 已归档"}
        </strong>
        <code>{project.id}</code>
        <a href={projectTicketsPath(workspaceID, project.id)}>查看项目工单</a>
      </dd>
    </div>
  );
}
