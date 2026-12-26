import { useTicketRelationAccess } from "./useTicketRelationActions";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { type ExecutionWrite, requestStatus } from "./execution-write";
import { OperationStatus } from "./ExecutionPanels";
import { usePage } from "../workspace/configuration-hooks";
import {
  componentLabel,
  deliveryConfigurationClient,
} from "../workspace/delivery-configuration-api";
import {
  buildStatusLabels,
  ciRunTraceClient,
  type BuildCandidate,
  type TicketRun,
} from "../nexus-view/ci-run-trace-api";
import { ciRunPagePath } from "../nexus-view/ci-run-api";

type Scope = {
  workspace: string;
  ticket: string;
  onSessionExpired: () => void;
};

type TicketBuildProps = Scope & {
  ticketTitle: string;
  projectID: string;
  write: ExecutionWrite;
  onReadOnly: (recheck: boolean) => void;
  onUnavailable: () => void;
};

export function TicketCIRuns(props: TicketBuildProps) {
  const [history, setHistory] = useState(false);
  // Reset the current list to its first page even when a previous panel sent
  // the command. Keep the user's choice to show history across the refresh.
  return (
    <TicketBuildPanel
      key={props.write.revision}
      {...props}
      history={history}
      toggleHistory={() => setHistory((open) => !open)}
    />
  );
}

function TicketBuildPanel({
  ticketTitle,
  projectID,
  history,
  toggleHistory,
  onReadOnly,
  workspace,
  ticket,
  write,
  onSessionExpired,
  onUnavailable,
}: TicketBuildProps & { history: boolean; toggleHistory: () => void }) {
  const [picking, setPicking] = useState(false);
  const [returnRevision, setReturnRevision] = useState(0);
  const [review, setReview] = useState<{
    build: BuildCandidate;
    link?: string;
  } | null>(null);
  const closePicker = useCallback(() => {
    setPicking(false);
    setReview(null);
  }, []);
  const checkAccess = useTicketRelationAccess(onReadOnly);
  const clear = write.clear;
  const ticketUnavailable = useCallback(() => {
    closePicker();
    clear();
    onUnavailable();
  }, [closePicker, clear, onUnavailable]);
  const load = useCallback(
    async (after: string | undefined, signal: AbortSignal) => {
      try {
        const page = await ciRunTraceClient.ticketRuns(
          workspace,
          ticket,
          after,
          signal,
        );
        if (!signal.aborted) {
          checkAccess(page.canLink);
          if (!page.canLink) closePicker();
        }
        return page;
      } catch (error) {
        if (
          !signal.aborted &&
          [401, 403, 404].includes(requestStatus(error) ?? 0)
        )
          ticketUnavailable();
        throw error;
      }
    },
    [workspace, ticket, closePicker, checkAccess, ticketUnavailable],
  );
  const runs = usePage<
    TicketRun,
    Awaited<ReturnType<typeof ciRunTraceClient.ticketRuns>>
  >(load, onSessionExpired, { refreshKey: returnRevision });
  useEffect(() => {
    window.addEventListener("focus", closePicker);
    return () => window.removeEventListener("focus", closePicker);
  }, [closePicker]);
  const moveMainPage = (navigate: () => void) => {
    closePicker();
    navigate();
  };
  const returnFromReview = () => {
    setReview(null);
    if (picking) setReturnRevision((value) => value + 1);
  };
  const save = () => {
    if (!review || !runs.page?.canLink) return;
    const change = review.link
      ? { link: review.link }
      : { run: review.build.id };
    closePicker();
    write.start(
      `${review.link ? "解除构建关联" : "关联构建"} · ${review.build.id} · 工单 ${ticket}${review.link ? ` · 关联 ${review.link}` : ""}`,
      (operation, signal) =>
        ciRunTraceClient.write(workspace, ticket, change, operation, signal),
    );
  };
  const canEdit = runs.page?.canLink && !write.pending;
  return (
    <section
      className="collaboration-panel ticket-build-panel"
      aria-label="关联构建"
    >
      <h2>关联构建</h2>
      <TraceList
        state={{
          ...runs,
          next: () => moveMainPage(runs.next),
          previous: () => moveMainPage(runs.previous),
          refresh: () => moveMainPage(runs.refresh),
        }}
        retryPage={{ label: "重试本页关联构建", retry: runs.retry }}
        empty="该工单暂无可读的构建关联。"
        row={(run) => (
          <>
            <a href={ciRunPagePath(workspace, run.id)!}>{run.id}</a>
            <BuildDetails build={run} />
            {canEdit && run.canUnlink && (
              <button
                type="button"
                aria-label={`解除关联 ${run.id} · ${run.component.name} · ${run.component.id}`}
                onClick={() => {
                  setPicking(false);
                  setReview({ build: run, link: run.linkID });
                }}
              >
                解除关联
              </button>
            )}
          </>
        )}
      />
      {canEdit && !review && (
        <button
          type="button"
          aria-expanded={picking}
          onClick={() => setPicking((open) => !open)}
        >
          选择构建
        </button>
      )}
      {picking && (
        <div hidden={!canEdit || review !== null}>
          <BuildPicker
            workspace={workspace}
            refreshKey={returnRevision}
            onSessionExpired={onSessionExpired}
            onUnavailable={ticketUnavailable}
            onSelect={(build) => setReview({ build })}
          />
        </div>
      )}
      {canEdit && review && (
        <section aria-label="确认构建关联">
          <p>
            {review.link ? "确认解除" : "确认关联"} {review.build.id}
          </p>
          <p>
            工单「{ticketTitle}」 · {ticket} · 项目 {projectID}
          </p>
          <BuildDetails build={review.build} />
          {review.link && (
            <p>
              关联 ID <code>{review.link}</code>
            </p>
          )}
          <button type="button" onClick={save}>
            {review.link ? "确认解除构建" : "确认关联构建"}
          </button>
          <button type="button" onClick={returnFromReview}>
            返回
          </button>
        </section>
      )}
      {runs.page?.canLink ? <OperationStatus write={write} /> : null}
      {runs.page && (
        <button type="button" aria-expanded={history} onClick={toggleHistory}>
          构建关联历史
        </button>
      )}
      {runs.page && history && (
        <BuildHistory
          workspace={workspace}
          ticket={ticket}
          onSessionExpired={onSessionExpired}
          onUnavailable={ticketUnavailable}
        />
      )}
    </section>
  );
}

function BuildPicker({
  workspace,
  refreshKey,
  onSessionExpired,
  onUnavailable,
  onSelect,
}: Omit<Scope, "ticket"> & {
  refreshKey: number;
  onUnavailable: () => void;
  onSelect: (build: BuildCandidate) => void;
}) {
  const [component, setComponent] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [componentUnavailable, setComponentUnavailable] = useState(false);
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      deliveryConfigurationClient.list(workspace, "component", after, signal),
    [workspace],
  );
  const components = usePage(load, onSessionExpired, { onUnavailable });
  const retryComponents = components.retry;
  const clearUnavailableComponent = useCallback(() => {
    setComponent(null);
    setComponentUnavailable(true);
    retryComponents();
  }, [retryComponents]);
  return component ? (
    <section aria-label="选择 CI Run">
      <h3>{component.label}</h3>
      <button type="button" onClick={() => setComponent(null)}>
        更换组件
      </button>
      <ComponentRunList
        key={component.id}
        workspace={workspace}
        component={component.id}
        refreshKey={refreshKey}
        onSessionExpired={onSessionExpired}
        onSelect={onSelect}
        onUnavailable={clearUnavailableComponent}
      />
    </section>
  ) : (
    <section aria-label="选择组件">
      <h3>选择组件</h3>
      {componentUnavailable && (
        <p role="status">原组件当前不可读取，请重新选择。</p>
      )}
      <TraceList
        state={components}
        retryPage={{ label: "重试本页候选组件", retry: components.retry }}
        empty="当前没有可读的组件。"
        row={(entry) => (
          <button
            type="button"
            onClick={() => {
              setComponentUnavailable(false);
              setComponent({ id: entry.id, label: componentLabel(entry) });
            }}
          >
            {componentLabel(entry)}
          </button>
        )}
      />
    </section>
  );
}

export function ComponentRunList({
  workspace,
  component,
  refreshKey,
  onSessionExpired,
  onSelect,
  onUnavailable,
}: Omit<Scope, "ticket"> & {
  component: string;
  refreshKey?: number;
  onSelect?: (build: BuildCandidate) => void;
  onUnavailable?: () => void;
}) {
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      ciRunTraceClient.candidates(workspace, component, after, signal),
    [workspace, component],
  );
  const runs = usePage(load, onSessionExpired, {
    refreshKey,
    onUnavailable,
    refreshOnRestore: true,
  });
  return (
    <>
      {!onSelect && !runs.error && (
        <button type="button" onClick={runs.refresh}>
          刷新构建列表
        </button>
      )}
      <TraceList
        state={runs}
        retryPage={{ label: "重试本页构建", retry: runs.retry }}
        empty={
          onSelect ? "该组件暂无可选构建。" : "该组件暂无可读的已完成构建。"
        }
        row={(run) => (
          <>
            {onSelect ? (
              <button type="button" onClick={() => onSelect(run)}>
                选择 {run.id}
              </button>
            ) : (
              <a href={ciRunPagePath(workspace, run.id)!}>{run.id}</a>
            )}
            <BuildDetails build={run} showComponent={!!onSelect} />
          </>
        )}
      />
    </>
  );
}

function BuildHistory({
  workspace,
  ticket,
  onSessionExpired,
  onUnavailable,
}: Scope & { onUnavailable: () => void }) {
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      ciRunTraceClient.history(workspace, ticket, after, signal),
    [workspace, ticket],
  );
  const history = usePage(load, onSessionExpired, { onUnavailable });
  return (
    <section aria-label="构建关联历史">
      <TraceList
        state={history}
        retryPage={{ label: "重试本页构建关联历史", retry: history.retry }}
        empty="该工单暂无可读的构建关联历史。"
        row={(event) => (
          <>
            {event.state === "active" ? "关联" : "解除"}{" "}
            <a href={ciRunPagePath(workspace, event.runID)!}>{event.runID}</a>{" "}
            <time dateTime={event.at}>
              {new Date(event.at).toLocaleString()}
            </time>{" "}
            <span>{event.actor}</span>
            <div>
              关联 ID <code>{event.linkID}</code>
            </div>
          </>
        )}
      />
    </section>
  );
}

function BuildDetails({
  build,
  showComponent = true,
}: {
  build: BuildCandidate;
  showComponent?: boolean;
}) {
  return (
    <p>
      {showComponent && `${build.component.name} · ${build.component.id} · `}
      {buildStatusLabels[build.status]} ·{" "}
      <time dateTime={build.completedAt}>
        {new Date(build.completedAt).toLocaleString()}
      </time>
    </p>
  );
}

export function TraceList<T extends { id: string }>({
  state,
  empty,
  row,
  retryPage,
}: {
  state: {
    page?: { items: readonly T[]; nextCursor: string | null };
    error?: string;
    hasPrevious: boolean;
    previous: () => void;
    next: () => void;
    refresh: () => void;
  };
  empty: string;
  row: (item: T) => ReactNode;
  retryPage?: { label: string; retry: () => void };
}) {
  if (state.error)
    return (
      <>
        <p role="status">{state.error}</p>
        {retryPage && (
          <button type="button" onClick={retryPage.retry}>
            {retryPage.label}
          </button>
        )}
        {(!retryPage || state.hasPrevious) && (
          <button type="button" onClick={state.refresh}>
            {retryPage ? "返回本层首页" : "重新读取"}
          </button>
        )}
      </>
    );
  if (!state.page) return <p role="status">正在读取…</p>;
  return (
    <>
      {state.page.items.length ? (
        <ul className="configuration-list">
          {state.page.items.map((item) => (
            <li key={item.id}>{row(item)}</li>
          ))}
        </ul>
      ) : (
        <p>{empty}</p>
      )}
      {state.hasPrevious && (
        <button type="button" onClick={state.previous}>
          上一页
        </button>
      )}
      {state.page.nextCursor && (
        <button type="button" onClick={state.next}>
          下一页
        </button>
      )}
    </>
  );
}
