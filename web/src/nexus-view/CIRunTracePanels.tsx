import { useCallback } from "react";
import { TraceList } from "../collaboration/TicketCIRuns";
import { collaborationPagePath } from "../collaboration/api";
import { ticketStatusLabels } from "../collaboration/ticket-status";
import { usePage } from "../workspace/configuration-hooks";
import { projectTicketsPath } from "../workspace/project-tickets-api";
import { deploymentNexusViewPagePath } from "./api";
import { buildStatusLabels, ciRunTraceClient } from "./ci-run-trace-api";

export function CIRunTracePanels({
  workspace,
  run,
  onSessionExpired,
  onUnavailable,
}: {
  workspace: string;
  run: string;
  onSessionExpired: () => void;
  onUnavailable: () => void;
}) {
  const loadTickets = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      ciRunTraceClient.runTickets(workspace, run, after, signal),
    [workspace, run],
  );
  const loadDeployments = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      ciRunTraceClient.deployments(workspace, run, after, signal),
    [workspace, run],
  );
  const pageOptions = { onUnavailable, refreshOnFocus: false };
  const tickets = usePage(loadTickets, onSessionExpired, pageOptions);
  const deployments = usePage(loadDeployments, onSessionExpired, pageOptions);
  return (
    <>
      <section className="collaboration-panel" aria-label="关联工单">
        <h2>关联工单</h2>
        <TraceList
          state={tickets}
          retryPage={{ label: "重试本页关联工单", retry: tickets.retry }}
          empty="该构建暂无可读的关联工单。"
          row={(ticket) => (
            <>
              <a
                href={collaborationPagePath(workspace, "ticket", ticket.id)!}
                aria-label={`${ticket.title} · ${ticket.id}（项目 ${ticket.projectID}）`}
              >
                {ticket.title} · <code>{ticket.id}</code>
              </a>{" "}
              · {ticketStatusLabels[ticket.status]} ·{" "}
              <a href={projectTicketsPath(workspace, ticket.projectID)}>
                项目 {ticket.projectID} 的工单
              </a>
            </>
          )}
        />
      </section>
      <section
        className="collaboration-panel"
        aria-label="已记录的 staging 部署"
      >
        <h2>已记录的 staging 部署</h2>
        <TraceList
          state={deployments}
          retryPage={{ label: "重试本页部署", retry: deployments.retry }}
          empty="该构建暂无可读的 staging 部署记录。"
          row={(deployment) => (
            <>
              <a href={deploymentNexusViewPagePath(workspace, deployment.id)!}>
                {deployment.environment.name}
              </a>{" "}
              · {buildStatusLabels[deployment.status]} ·{" "}
              <time dateTime={deployment.completedAt}>
                {new Date(deployment.completedAt).toLocaleString()}
              </time>
            </>
          )}
        />
      </section>
    </>
  );
}
