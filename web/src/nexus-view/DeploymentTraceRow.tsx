import { environmentPagePath } from "../workspace/delivery-configuration-api";
import { deploymentNexusViewPagePath } from "./api";
import {
  buildStatusLabels,
  type parseTraceDeployment,
} from "./ci-run-trace-api";

export function DeploymentTraceRow({
  workspace,
  deployment,
}: {
  workspace: string;
  deployment: ReturnType<typeof parseTraceDeployment>;
}) {
  const { id, environment, status, completedAt } = deployment;
  return (
    <>
      <a href={deploymentNexusViewPagePath(workspace, id)!}>部署 {id}</a>
      {" · "}
      <a href={environmentPagePath(workspace, environment.id)!}>
        {environment.name} · {environment.id}
      </a>
      {" · "}
      {buildStatusLabels[status]}
      {" · "}
      <time dateTime={completedAt}>
        {new Date(completedAt).toLocaleString()}
      </time>
    </>
  );
}
