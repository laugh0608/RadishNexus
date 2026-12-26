import type { ProjectConfiguration } from "../workspace/configuration-api";
import { ConfigurationName } from "../workspace/configuration-ui";

export function DocumentIdentity({
  project,
  documentID,
}: {
  project: ProjectConfiguration;
  documentID?: string;
}) {
  return (
    <div className="document-identity">
      <strong>
        <ConfigurationName object={project} />
        {project.status === "archived" && " · 已归档"}
      </strong>
      <code>{project.id}</code>
      {documentID && <code>{documentID}</code>}
    </div>
  );
}
