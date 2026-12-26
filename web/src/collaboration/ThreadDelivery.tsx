import { useCallback, useState } from "react";
import { DeploymentTraceRow } from "../nexus-view/DeploymentTraceRow";
import { ciRunPagePath } from "../nexus-view/ci-run-api";
import {
  buildStatusLabels,
  type BuildCandidate,
} from "../nexus-view/ci-run-trace-api";
import { usePage } from "../workspace/configuration-hooks";
import { collaborationPagePath } from "./api";
import {
  threadDeliveryClient,
  deliveryOriginLabels,
  type DeliveryTicket,
} from "./thread-delivery-api";
import { componentPagePath } from "./ticket-component-api";
import { ticketStatusLabels } from "./ticket-status";
import { TraceList } from "./TicketCIRuns";

type ThreadScope = {
  workspace: string;
  thread: string;
  onSessionExpired: () => void;
  onRecheck: (ticket?: string) => void;
};

type TicketScope = ThreadScope & { ticket: string };

export function ThreadDelivery({
  workspace,
  thread,
  onSessionExpired,
  onUnavailable,
  onRecheck,
  buildsFor,
}: ThreadScope & { onUnavailable: () => void; buildsFor?: string }) {
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      threadDeliveryClient.tickets(workspace, thread, after, signal),
    [workspace, thread],
  );
  const tickets = usePage(load, onSessionExpired, {
    refreshOnFocus: false,
    onUnavailable,
  });
  const [reopen, setReopen] = useState(buildsFor);
  // Reopen only on the initial page of the verified Thread.
  const next = () => {
    setReopen(undefined);
    tickets.next();
  };
  return (
    <section className="collaboration-panel" aria-label="执行与交付">
      <h2>执行与交付</h2>
      {tickets.page && (
        <button type="button" onClick={() => onRecheck()}>
          重新读取执行与交付
        </button>
      )}
      <TraceList
        state={{ ...tickets, next }}
        retryPage={{ label: "重试本页交付工单", retry: tickets.retry }}
        empty="当前讨论暂无可读的交付工单。"
        row={(item) => (
          <DeliveryTicketRow
            workspace={workspace}
            thread={thread}
            item={item}
            onSessionExpired={onSessionExpired}
            onRecheck={onRecheck}
            reopen={item.id === reopen}
          />
        )}
      />
    </section>
  );
}

function DeliveryTicketRow({
  item,
  reopen,
  ...scope
}: ThreadScope & { item: DeliveryTicket; reopen: boolean }) {
  const [expanded, setExpanded] = useState(reopen);
  const action = expanded ? "收起构建" : "展开构建";
  return (
    <>
      <a href={collaborationPagePath(scope.workspace, "ticket", item.id)!}>
        {item.title} · <code>{item.id}</code>
      </a>
      <p>
        {ticketStatusLabels[item.status]} ·{" "}
        {item.origins.map((origin) => deliveryOriginLabels[origin]).join("、")}
      </p>
      <button
        type="button"
        aria-label={`${action} · ${item.id}`}
        aria-expanded={expanded}
        onClick={() => setExpanded((visible) => !visible)}
      >
        {action}
      </button>
      {expanded && (
        <DeliveryRuns {...scope} ticket={item.id} title={item.title} />
      )}
    </>
  );
}

function DeliveryRuns({
  workspace,
  thread,
  ticket,
  title,
  onSessionExpired,
  onRecheck,
}: TicketScope & { title: string }) {
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      threadDeliveryClient.runs(workspace, thread, ticket, after, signal),
    [workspace, thread, ticket],
  );
  const runs = usePage(load, onSessionExpired, {
    refreshOnFocus: false,
    onUnavailable: onRecheck,
  });
  return (
    <section aria-label={`${title} · ${ticket} 的构建`}>
      <TraceList
        state={runs}
        retryPage={{ label: "重试本页构建", retry: runs.retry }}
        empty="该工单暂无可读的构建关联。"
        row={(run) => (
          <DeliveryRunRow
            workspace={workspace}
            thread={thread}
            ticket={ticket}
            run={run}
            onSessionExpired={onSessionExpired}
            onRecheck={onRecheck}
          />
        )}
      />
    </section>
  );
}

function DeliveryRunRow({
  run,
  ...scope
}: TicketScope & { run: BuildCandidate }) {
  const [expanded, setExpanded] = useState(false);
  const action = expanded ? "收起部署" : "展开部署";
  return (
    <>
      <a href={ciRunPagePath(scope.workspace, run.id)!}>{run.id}</a>
      <p>
        <a href={componentPagePath(scope.workspace, run.component.id)}>
          {run.component.name} · <code>{run.component.id}</code>
        </a>
        {" · "}
        {buildStatusLabels[run.status]} ·{" "}
        <time dateTime={run.completedAt}>
          {new Date(run.completedAt).toLocaleString()}
        </time>
      </p>
      <button
        type="button"
        aria-label={`${action} · ${scope.ticket} · ${run.id}`}
        aria-expanded={expanded}
        onClick={() => setExpanded((visible) => !visible)}
      >
        {action}
      </button>
      {expanded && <DeliveryDeployments {...scope} run={run.id} />}
    </>
  );
}

function DeliveryDeployments({
  workspace,
  thread,
  ticket,
  run,
  onSessionExpired,
  onRecheck,
}: TicketScope & { run: string }) {
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      threadDeliveryClient.deployments(
        workspace,
        thread,
        ticket,
        run,
        after,
        signal,
      ),
    [workspace, thread, ticket, run],
  );
  // A missing link and lost project access both return 404. Recheck the
  // Thread first, then reopen builds only for a freshly readable Ticket.
  const recheck = useCallback(() => onRecheck(ticket), [onRecheck, ticket]);
  const deployments = usePage(load, onSessionExpired, {
    refreshOnFocus: false,
    onUnavailable: recheck,
  });
  return (
    <section aria-label={`${ticket} · ${run} 的部署`}>
      <TraceList
        state={deployments}
        retryPage={{ label: "重试本页部署", retry: deployments.retry }}
        empty="该构建暂无可读的部署记录。"
        row={(deployment) => (
          <DeploymentTraceRow workspace={workspace} deployment={deployment} />
        )}
      />
    </section>
  );
}
