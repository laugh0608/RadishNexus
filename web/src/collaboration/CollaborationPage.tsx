import { usePage } from "../workspace/configuration-hooks";
import { PageReadError } from "../workspace/configuration-ui";
import { ThreadDelivery } from "./ThreadDelivery";
import { TicketCIRuns } from "./TicketCIRuns";
import { TicketClassificationPanel } from "./TicketClassificationPanel";
import { ticketTypeLabels } from "./ticket-classification-api";
import { requestStatus, useExecutionWrite } from "./execution-write";
import { ExecutionDiscussions, ExecutionReplies } from "./ExecutionPanels";
import { executionMessageLink } from "./execution-api";
import { useTicketDueDateActions } from "./TicketDueDateActions";
import { ticketDueDateLabel } from "./ticket-due-date";
import { useDecisionReviews } from "./DecisionReviews";
import { useDecisionSupersession } from "./DecisionSupersession";
import { useDecisionTicketCreation } from "./DecisionTicketCreation";
import { useDecisionActions } from "./DecisionActions";
import { useTicketPriorityActions } from "./TicketPriorityActions";
import { ticketPriorityLabels } from "./ticket-priority";
import { useTicketAssignmentActions } from "./TicketAssignmentActions";
import { ManagementPanel } from "../workspace/ManagementPanel";
import { ContextSourceNotice } from "../ContextSourceNotice";
import { projectDecisionsPath } from "../workspace/project-decisions-api";
import { useTicketStatusActions } from "./TicketStatusActions";
import { ticketStatusLabels } from "./ticket-status";
import { TicketComponents } from "./TicketComponents";
import { componentPagePath } from "./ticket-component-api";
import { projectTicketsPath } from "../workspace/project-tickets-api";
import { useTicketDocumentCreation } from "../document/useTicketDocumentCreation";
import { documentPath } from "../document/api";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { channelPagePath } from "../channel/api";
import {
  CollaborationRequestError,
  browserCollaborationClient,
  collaborationPagePath,
  newCollaborationOperationID,
  type CollaborationClient,
  type CollaborationEntityType,
  type CollaborationRelation,
  type CollaborationTimelineItem,
  type CollaborationView,
  type DecisionCurrent,
  type ThreadCurrent,
  type VisibleEntity,
  type ProposeDecisionOutcome,
  type CreateTicketOutcome,
} from "./api";

interface CollaborationPageProps {
  userID?: string;
  navigate?: (path: string) => void;
  workspaceID: string;
  entityType: CollaborationEntityType;
  entityID: string;
  client?: CollaborationClient;
  createOperationID?: () => string;
  onSessionExpired: () => void;
}

type PageState =
  | { status: "loading" }
  | { status: "error"; message: string; accessLost: boolean }
  | { status: "ready"; view: CollaborationView };

interface PendingProposal {
  id: string;
  question: string;
}

export function CollaborationPage(props: CollaborationPageProps) {
  return (
    <CollaborationPageContent
      key={`${props.workspaceID}/${props.entityType}/${props.entityID}`}
      {...props}
    />
  );
}

function CollaborationPageContent({
  userID,
  navigate,
  workspaceID,
  entityType,
  entityID,
  client = browserCollaborationClient,
  createOperationID = newCollaborationOperationID,
  onSessionExpired,
}: CollaborationPageProps) {
  const [reloadKey, setReloadKey] = useState(0);
  const [relationsRevision, setRelationsRevision] = useState(0);
  const [state, setState] = useState<PageState>({ status: "loading" });
  const [question, setQuestion] = useState("");
  const [pendingProposal, setPendingProposal] =
    useState<PendingProposal | null>(null);
  const [proposalResult, setProposalResult] =
    useState<ProposeDecisionOutcome | null>(null);
  const [ticketResult, setTicketResult] = useState<CreateTicketOutcome | null>(
    null,
  );
  const [submitting, setSubmitting] = useState<
    "proposal" | "acceptance" | "ticket" | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const activeRead = useRef<AbortController | null>(null);
  const clearProtectedState = useCallback(() => {
    activeRead.current?.abort();
    setState({
      status: "error",
      message: "登录已失效，请重新登录。",
      accessLost: true,
    });
    setQuestion("");
    setPendingProposal(null);
    setProposalResult(null);
    setTicketResult(null);
    setSubmitting(null);
    setActionError(null);
    setActionNotice(null);
  }, []);
  const expireSession = useCallback(() => {
    clearProtectedState();
    onSessionExpired();
  }, [clearProtectedState, onSessionExpired]);

  useEffect(() => {
    const controller = new AbortController();
    activeRead.current = controller;
    void client
      .loadView(
        workspaceID,
        entityType,
        entityID,
        controller.signal,
        entityType === "ticket" ? "ticket-page" : "summary",
      )
      .then(
        (view) => {
          if (!controller.signal.aborted) {
            setState({ status: "ready", view });
          }
        },
        (error: unknown) => {
          if (controller.signal.aborted) {
            return;
          }
          if (isExpiredSession(error)) {
            setState({
              status: "error",
              message: "登录已失效，请重新登录。",
              accessLost: true,
            });
            expireSession();
            return;
          }
          const status =
            error instanceof CollaborationRequestError
              ? error.status
              : undefined;
          setState({
            status: "error",
            message: collaborationError(error),
            accessLost: status === 403 || status === 404,
          });
        },
      );
    return () => controller.abort();
  }, [client, entityID, entityType, expireSession, reloadKey, workspaceID]);

  const relationChanged = useCallback(() => {
    activeRead.current?.abort();
    setState({ status: "loading" });
    setReloadKey((k) => k + 1);
  }, []);
  const relationUnavailable = useCallback(() => {
    activeRead.current?.abort();
    setState({
      status: "error",
      message: "当前权限已变化，请重新读取。",
      accessLost: true,
    });
  }, []);
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === "visible") relationChanged();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) relationChanged();
    };
    window.addEventListener("focus", relationChanged);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", restored);
    window.addEventListener("popstate", relationChanged);
    window.addEventListener("pagehide", relationChanged);
    return () => {
      window.removeEventListener("focus", relationChanged);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("popstate", relationChanged);
      window.removeEventListener("pagehide", relationChanged);
    };
  }, [relationChanged]);
  const decisionActions = useDecisionActions({
    workspaceID,
    decisionID: entityID,
    current:
      state.status === "ready" && isDecisionCurrent(state.view.current)
        ? state.view.current
        : undefined,
    canDecide:
      state.status === "ready" && state.view.capabilities?.accept === true,
    canRetry:
      state.status === "ready" &&
      state.view.capabilities?.retryDecision === true,
    unavailable: state.status === "error",
    client,
    createOperationID,
    onRefresh: relationChanged,
    onUnavailable: relationUnavailable,
    onSessionExpired: expireSession,
  });
  const decisionCurrent =
    state.status === "ready" && isDecisionCurrent(state.view.current)
      ? state.view.current
      : undefined;
  const decisionReviews = useDecisionReviews({
    workspaceID,
    current: decisionCurrent,
    originalEvidenceIDs:
      decisionCurrent && state.status === "ready"
        ? state.view.relations.flatMap((relation) =>
            relation.visibility === "readable" &&
            relation.direction === "outgoing" &&
            relation.relationType === "derived-from"
              ? [relation.target.ref.id]
              : [],
          )
        : [],
    canReview:
      state.status === "ready" && state.view.capabilities?.review === true,
    canRetry:
      state.status === "ready" &&
      state.view.capabilities?.retryDecision === true,
    unavailable: entityType === "decision" && state.status === "error",
    client,
    createOperationID,
    onRefresh: relationChanged,
    onUnavailable: relationUnavailable,
    onSessionExpired: expireSession,
  });
  const decisionTicketCreation = useDecisionTicketCreation({
    workspaceID,
    current: decisionCurrent,
    canCreate:
      state.status === "ready" &&
      state.view.capabilities?.createTicket === true,
    canRetry:
      state.status === "ready" &&
      state.view.capabilities?.retryTicketCreation === true,
    unavailable: state.status === "error",
    client,
    createOperationID,
    onRefresh: relationChanged,
    onUnavailable: relationUnavailable,
    onSessionExpired: expireSession,
    onCreated: setTicketResult,
  });
  const decisionSupersession = useDecisionSupersession({
    workspaceID,
    current: decisionCurrent,
    canSupersede:
      state.status === "ready" && state.view.capabilities?.supersede === true,
    canRetry:
      state.status === "ready" &&
      state.view.capabilities?.retryDecision === true,
    unavailable: state.status === "error",
    client,
    createOperationID,
    onRefresh: relationChanged,
    onUnavailable: relationUnavailable,
    onSessionExpired: expireSession,
  });
  const ticketStatusActions = useTicketStatusActions({
    workspaceID,
    ticketID: entityID,
    client,
    createOperationID,
    current:
      state.status === "ready" && "statusRevision" in state.view.current
        ? state.view.current
        : undefined,
    canChange:
      state.status === "ready" &&
      state.view.capabilities?.changeStatus === true,
    unavailable: state.status === "error",
    onRefresh: relationChanged,
    onUnavailable: relationUnavailable,
    onSessionExpired: expireSession,
  });
  const documentCreation = useTicketDocumentCreation({
    workspaceID,
    ticketID: entityID,
    projectID:
      entityType === "ticket" && state.status === "ready"
        ? state.view.current.project.id
        : undefined,
    canCreate:
      state.status === "ready"
        ? state.view.capabilities?.createDocument === true
        : undefined,
    accessLost: state.status === "error" && state.accessLost,
    onRecheck: relationChanged,
    onCreated: () => setRelationsRevision((revision) => revision + 1),
    onUnavailable: relationUnavailable,
    onSessionExpired: expireSession,
  });
  const ticketAssignmentActions = useTicketAssignmentActions({
    workspaceID,
    ticketID: entityID,
    enabled: entityType === "ticket",
    ready: state.status === "ready",
    versionKey: state.status === "ready" ? state.view.current.updatedAt : "",
    unavailable: state.status === "error",
    onRefresh: relationChanged,
    onUnavailable: relationUnavailable,
    onSessionExpired: expireSession,
    createOperationID,
  });
  const ticketPriorityActions = useTicketPriorityActions({
    workspaceID,
    ticketID: entityID,
    enabled: entityType === "ticket",
    ready: state.status === "ready",
    versionKey: state.status === "ready" ? state.view.current.updatedAt : "",
    unavailable: state.status === "error",
    onRefresh: relationChanged,
    onUnavailable: relationUnavailable,
    onSessionExpired: expireSession,
    createOperationID,
  });
  const ticketDueDateActions = useTicketDueDateActions({
    workspaceID,
    ticketID: entityID,
    enabled: entityType === "ticket",
    ready: state.status === "ready",
    versionKey: state.status === "ready" ? state.view.current.updatedAt : "",
    unavailable: state.status === "error",
    onRefresh: relationChanged,
    onUnavailable: relationUnavailable,
    onSessionExpired: expireSession,
    createOperationID,
  });
  const revokeVisibleState = (error: unknown): boolean => {
    if (isExpiredSession(error)) {
      expireSession();
      return true;
    }
    if (error instanceof CollaborationRequestError && error.status === 404) {
      setQuestion("");
      setPendingProposal(null);
      setProposalResult(null);
      setTicketResult(null);
      setState({
        status: "error",
        message: error.userMessage,
        accessLost: true,
      });
      return true;
    }
    if (
      error instanceof CollaborationRequestError &&
      (error.status === 403 || error.status === 409)
    ) {
      // A known rejection cannot be retried as the same command. Keep the
      // question draft, reread the current object and generate a new operation
      // ID if the user submits again.
      setPendingProposal(null);
      setActionError(error.userMessage);
      relationChanged();
      return true;
    }
    return false;
  };

  const proposeDecision = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (entityType !== "thread" || state.status !== "ready") {
      return;
    }
    setSubmitting("proposal");
    setActionError(null);
    setActionNotice(null);
    let operation = pendingProposal;
    if (operation === null || operation.question !== question) {
      try {
        operation = { id: createOperationID(), question };
        setPendingProposal(operation);
      } catch (error) {
        setActionError(collaborationError(error));
        setSubmitting(null);
        return;
      }
    }
    try {
      const result = await client.proposeDecision(workspaceID, entityID, {
        clientOperationID: operation.id,
        question: operation.question,
      });
      setProposalResult(result);
      setQuestion("");
      setPendingProposal(null);
      setActionNotice(
        result.created
          ? "Proposed Decision 已创建，并保留当前 Thread 作为 evidence。"
          : "已确认此前重试创建的同一 Decision。",
      );
    } catch (error) {
      if (!revokeVisibleState(error)) {
        setActionError(collaborationError(error));
      }
    } finally {
      setSubmitting(null);
    }
  };

  const discussionWrite = useExecutionWrite({
    onSessionExpired: expireSession,
  });
  const replyWrite = useExecutionWrite({ onSessionExpired: expireSession });
  const messageWrite = useExecutionWrite({ onSessionExpired: expireSession });
  const clearMessage = messageWrite.clear;
  const clearDiscussion = discussionWrite.clear;
  const clearReply = replyWrite.clear;
  useEffect(() => {
    if (state.status === "error") {
      clearDiscussion();
      clearReply();
      clearMessage();
    }
  }, [state.status, clearDiscussion, clearReply, clearMessage]);

  if (state.status === "loading") {
    return (
      <main className="collaboration-layout" aria-busy="true">
        <section className="collaboration-state-panel">
          <p className="section-kicker">Canonical collaboration</p>
          <h1>正在读取协作对象</h1>
          <p role="status">
            正在按当前 Session、Project 与 evidence 权限重新解析。
          </p>
        </section>
      </main>
    );
  }

  if (state.status === "error") {
    return (
      <main className="collaboration-layout">
        <section className="collaboration-state-panel">
          <p className="section-kicker">Collaboration unavailable</p>
          <h1>无法读取这个协作对象</h1>
          <p role="alert">{state.message}</p>
          <button
            className="primary-button"
            onClick={() => {
              setState({ status: "loading" });
              setActionError(null);
              setActionNotice(null);
              setReloadKey((key) => key + 1);
            }}
            type="button"
          >
            重新读取
          </button>
        </section>
      </main>
    );
  }

  const { current, relations, timeline, sourceMessage } = state.view;
  const sourceHref = sourceMessage
    ? executionMessageLink(workspaceID, sourceMessage)
    : null;
  const discussionKind =
    entityType === "ticket"
      ? "ticket"
      : isThreadCurrent(current) && current.originChannel !== null
        ? "thread"
        : null;
  return (
    <main className="collaboration-layout">
      <ContextSourceNotice
        workspaceID={workspaceID}
        entityType={entityType}
        entityID={entityID}
        onSessionExpired={expireSession}
        onUnavailable={() =>
          setState({
            status: "error",
            message: "当前无法访问这个协作对象。",
            accessLost: true,
          })
        }
      />
      {userID &&
      isThreadCurrent(current) &&
      current.visibility === "restricted" ? (
        <ManagementPanel
          scope={{ workspace: workspaceID, kind: "thread", id: entityID }}
          userID={userID}
          onSessionExpired={expireSession}
          onChanged={() => setReloadKey((k) => k + 1)}
          onLeft={() => navigate?.("/")}
        />
      ) : null}
      <section
        className="collaboration-hero"
        aria-labelledby="collaboration-title"
      >
        <div>
          <p className="section-kicker">Canonical {current.ref.type}</p>
          <h1 id="collaboration-title">{currentTitle(current)}</h1>
          <p>{currentSummary(state.view)}</p>
        </div>
        <div className="collaboration-identity">
          <span>{current.ref.type}</span>
          <code>
            entity://{current.ref.type}/{current.ref.id}
          </code>
          <strong>{currentStatus(current)}</strong>
        </div>
        <dl className="collaboration-meta">
          <div>
            <dt>Project</dt>
            <dd>
              <code>{current.project.id}</code>
              {current.ref.type === "decision" ? (
                <a href={projectDecisionsPath(workspaceID, current.project.id)}>
                  查看项目决策
                </a>
              ) : null}
              {entityType === "ticket" ? (
                <a href={projectTicketsPath(workspaceID, current.project.id)}>
                  查看项目工单
                </a>
              ) : null}
            </dd>
          </div>
          <div>
            <dt>Created by</dt>
            <dd>
              <code>{currentActor(current)}</code>
            </dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd>
              <time dateTime={current.createdAt}>
                {formatTimestamp(current.createdAt)}
              </time>
            </dd>
          </div>
          <div>
            <dt>Updated</dt>
            <dd>
              <time dateTime={current.updatedAt}>
                {formatTimestamp(current.updatedAt)}
              </time>
            </dd>
          </div>
        </dl>
      </section>

      <section className="collaboration-columns">
        <div className="collaboration-context">
          {sourceHref && (
            <p>
              <a href={sourceHref}>打开原消息</a>
            </p>
          )}
          {discussionKind && (
            <ExecutionDiscussions
              workspace={workspaceID}
              kind={discussionKind}
              id={entityID}
              project={current.project.id}
              onSessionExpired={expireSession}
              write={discussionWrite}
              onChanged={relationChanged}
              onUnavailable={relationUnavailable}
            />
          )}
          {isThreadCurrent(current) && current.originChannel && (
            <ExecutionReplies
              workspace={workspaceID}
              channel={current.originChannel.ref.id}
              thread={entityID}
              onSessionExpired={expireSession}
              write={replyWrite}
              messageWrite={messageWrite}
              onChanged={relationChanged}
            />
          )}
          {isThreadCurrent(current) && (
            <ThreadDelivery
              workspace={workspaceID}
              thread={entityID}
              onSessionExpired={expireSession}
              onUnavailable={relationUnavailable}
            />
          )}
          {entityType === "ticket" && (
            <TicketCIRuns
              key={`${workspaceID}/${entityID}`}
              workspace={workspaceID}
              ticket={entityID}
              onSessionExpired={expireSession}
              onUnavailable={relationUnavailable}
            />
          )}
          {entityType === "ticket" ? (
            <TicketComponents
              workspaceID={workspaceID}
              ticketID={entityID}
              ticketTitle={"title" in current ? current.title : ""}
              onSessionExpired={expireSession}
              onChanged={relationChanged}
              onUnavailable={relationUnavailable}
            />
          ) : null}
          <section
            className="collaboration-panel"
            aria-labelledby="relations-title"
          >
            <div className="channel-section-heading">
              <div>
                <p className="section-kicker">Structured context</p>
                <h2 id="relations-title">来源与后续结果</h2>
              </div>
            </div>
            {relations.length > 0 && (
              <RelationList
                workspaceID={workspaceID}
                relations={relations}
                originChannelID={
                  isThreadCurrent(current)
                    ? current.originChannel?.ref.id
                    : undefined
                }
              />
            )}
            <PagedRelationList
              client={client}
              refreshKey={relationsRevision}
              workspaceID={workspaceID}
              entityType={entityType}
              entityID={entityID}
              onSessionExpired={expireSession}
              onUnavailable={relationUnavailable}
            />
          </section>
          <section
            className="collaboration-panel"
            aria-labelledby="timeline-title"
          >
            <div className="channel-section-heading">
              <div>
                <p className="section-kicker">Permission-filtered history</p>
                <h2 id="timeline-title">Activity</h2>
              </div>
              {entityType !== "ticket" && (
                <span className="panel-count">{timeline.length}</span>
              )}
            </div>
            {entityType === "ticket" ? (
              <TicketHistory
                client={client}
                sourceMessage={sourceMessage}
                workspaceID={workspaceID}
                ticketID={entityID}
                onSessionExpired={expireSession}
                onUnavailable={relationUnavailable}
              />
            ) : (
              <TimelineList workspaceID={workspaceID} timeline={timeline} />
            )}
          </section>
          {entityType === "decision" ? decisionReviews.history : null}
        </div>

        <aside
          className="collaboration-actions"
          aria-labelledby="actions-title"
        >
          <p className="section-kicker">Authoritative action</p>
          <h2 id="actions-title">推进协作</h2>
          <p>
            {entityType === "ticket"
              ? "状态操作会重新检查当前项目权限；结果未知时可重试原操作。"
              : "写入会由服务端重新检查当前角色与 evidence；网络失败可保持表单后安全重试。"}
          </p>
          {isThreadCurrent(current) ? (
            <form onSubmit={(event) => void proposeDecision(event)}>
              <label>
                <span>Decision 问题</span>
                <textarea
                  disabled={submitting !== null}
                  onChange={(event) => {
                    const value = event.target.value;
                    setQuestion(value);
                    setActionNotice(null);
                    if (pendingProposal?.question !== value) {
                      setPendingProposal(null);
                    }
                  }}
                  placeholder="这个 Thread 需要确认什么决定？"
                  required
                  rows={5}
                  value={question}
                />
              </label>
              <button
                className="primary-button"
                disabled={submitting !== null || question.trim() === ""}
                type="submit"
              >
                {submitting === "proposal"
                  ? "正在提案…"
                  : "创建 Proposed Decision"}
              </button>
            </form>
          ) : isDecisionCurrent(current) ? (
            <>
              {decisionActions}
              {(current.status === "accepted" ||
                current.status === "superseded") && (
                <div className="accepted-decision">
                  <span>
                    {current.status === "superseded"
                      ? "原接受结论 · 已被替代"
                      : "已确认结论"}
                  </span>
                  <strong>{current.outcome}</strong>
                  <p>{current.rationale}</p>
                </div>
              )}
              {decisionTicketCreation}
              {decisionSupersession}
              {decisionReviews.action}
            </>
          ) : (
            <div className="collaboration-complete">
              <strong>Ticket 已进入执行上下文</strong>
              {ticketStatusActions}
              {ticketAssignmentActions}
              {ticketPriorityActions}
              {ticketDueDateActions}
              <TicketClassificationPanel
                key={entityID}
                workspace={workspaceID}
                project={current.project.id}
                ticket={entityID}
                onSessionExpired={expireSession}
                onUnavailable={relationUnavailable}
                onChanged={relationChanged}
              />
              {documentCreation}
            </div>
          )}
          {actionError === null ? null : (
            <p className="inline-error" role="alert">
              {actionError}
            </p>
          )}
          {actionNotice === null ? null : (
            <p className="inline-notice" role="status">
              {actionNotice}
            </p>
          )}
          {proposalResult === null ? null : (
            <CreatedObjectLink
              created={proposalResult.created}
              href={collaborationPagePath(
                workspaceID,
                "decision",
                proposalResult.decision.ref.id,
              )}
              id={proposalResult.decision.ref.id}
              label="Decision"
              title={proposalResult.decision.question}
            />
          )}
          {ticketResult === null ? null : (
            <CreatedObjectLink
              created={ticketResult.created}
              href={collaborationPagePath(
                workspaceID,
                "ticket",
                ticketResult.ticket.ref.id,
              )}
              id={ticketResult.ticket.ref.id}
              label="Ticket"
              title={ticketResult.ticket.title}
            />
          )}
        </aside>
      </section>
    </main>
  );
}

function PagedRelationList({
  client,
  refreshKey,
  workspaceID,
  entityType,
  entityID,
  onSessionExpired,
  onUnavailable,
}: {
  client: CollaborationClient;
  refreshKey: number;
  workspaceID: string;
  entityType: CollaborationEntityType;
  entityID: string;
  onSessionExpired: () => void;
  onUnavailable: () => void;
}) {
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      client.loadRelations(workspaceID, entityType, entityID, after, signal),
    [client, workspaceID, entityType, entityID],
  );
  const { page, error, refresh, retry, next, previous, hasPrevious } = usePage(
    load,
    onSessionExpired,
    {
      refreshKey,
      onUnavailable,
      refreshOnFocus: false,
      restartOnCursorConflict: true,
    },
  );
  return (
    <section aria-label="关联对象">
      {error ? (
        <PageReadError
          message="关联读取失败，请重新读取。"
          retryLabel="重试本页关联"
          onRetry={retry}
          onReturnToFirstPage={hasPrevious ? refresh : undefined}
        />
      ) : page ? (
        <>
          <button type="button" onClick={refresh}>
            重新读取关联
          </button>
          {page.items.length > 0 && <p>本页 {page.items.length} 项关联</p>}
          <RelationList
            workspaceID={workspaceID}
            relations={page.items.map(({ relation }) => relation)}
          />
          {hasPrevious && (
            <button type="button" onClick={previous}>
              上一页
            </button>
          )}
          {page.nextCursor && (
            <button type="button" onClick={next}>
              下一页
            </button>
          )}
        </>
      ) : (
        <p role="status">正在读取关联…</p>
      )}
    </section>
  );
}

function RelationList({
  workspaceID,
  relations,
  originChannelID,
}: {
  workspaceID: string;
  relations: readonly CollaborationRelation[];
  originChannelID?: string;
}) {
  if (relations.length === 0) {
    return (
      <p className="collaboration-empty">当前对象没有可展示的关联对象。</p>
    );
  }
  return (
    <ul className="collaboration-relation-list">
      {relations.map((relation, index) =>
        relation.visibility === "restricted" ? (
          <li className="collaboration-restricted" key={`restricted-${index}`}>
            <span aria-hidden="true">◇</span>
            <div>
              <strong>受限 evidence</strong>
              <p>
                当前权限只能确认存在一项来源，不会暴露类型、ID、标题或时间。
              </p>
            </div>
          </li>
        ) : (
          <li
            key={`${relation.direction}/${relation.relationType}/${relation.target.ref.id}`}
          >
            <span>
              {relation.target.ref.type === "document"
                ? "设计文档"
                : relation.direction === "incoming"
                  ? "后续结果"
                  : "来源"}{" "}
              · {relation.relationType}
            </span>
            <strong>{relation.target.title}</strong>
            {relation.supersession && (
              <div className="supersession-reason">
                <p>{relation.supersession.reason}</p>
                <p>
                  替代人：{relation.supersession.actor.id} ·{" "}
                  {formatTimestamp(relation.supersession.occurredAt)}
                </p>
              </div>
            )}
            <code>
              entity://{relation.target.ref.type}/{relation.target.ref.id}
            </code>
            <RelationLink
              workspaceID={workspaceID}
              relation={relation}
              originChannelID={originChannelID}
            />
          </li>
        ),
      )}
    </ul>
  );
}

function RelationLink({
  workspaceID,
  relation,
  originChannelID,
}: {
  workspaceID: string;
  originChannelID?: string;
  relation: Extract<CollaborationRelation, { visibility: "readable" }>;
}) {
  const target = relation.target.ref;
  if (
    originChannelID &&
    target.type === "message" &&
    relation.direction === "outgoing" &&
    relation.relationType === "started-from"
  ) {
    const href = executionMessageLink(workspaceID, {
      channelID: originChannelID,
      messageID: target.id,
      threadID: null,
    });
    return href && <a href={href}>打开原消息</a>;
  }
  const href =
    target.type === "component"
      ? componentPagePath(workspaceID, target.id)
      : target.type === "document"
        ? documentPath(workspaceID, target.id)
        : target.type === "channel"
          ? channelPagePath(workspaceID, target.id)
          : target.type === "thread" ||
              target.type === "decision" ||
              target.type === "ticket"
            ? collaborationPagePath(workspaceID, target.type, target.id)
            : null;
  return href === null ? null : (
    <a href={href}>
      {target.type === "component"
        ? "打开关联组件"
        : target.type === "document"
          ? "打开关联文档"
          : relation.direction === "incoming"
            ? "打开后续对象"
            : "打开来源对象"}
    </a>
  );
}

function TicketHistory({
  client,
  workspaceID,
  ticketID,
  sourceMessage,
  onSessionExpired,
  onUnavailable,
}: {
  client: CollaborationClient;
  workspaceID: string;
  ticketID: string;
  sourceMessage: CollaborationView["sourceMessage"];
  onSessionExpired: () => void;
  onUnavailable: () => void;
}) {
  const load = useCallback(
    async (after: string | undefined, signal: AbortSignal) => {
      try {
        return await client.loadTicketTimeline(
          workspaceID,
          ticketID,
          after,
          signal,
        );
      } catch (error) {
        if (
          !signal.aborted &&
          [401, 403, 404].includes(requestStatus(error) ?? 0)
        )
          onUnavailable();
        throw error;
      }
    },
    [client, workspaceID, ticketID, onUnavailable],
  );
  const { page, error, next, previous, hasPrevious, refresh, retry } = usePage(
    load,
    onSessionExpired,
    { refreshOnFocus: false, restartOnCursorConflict: true },
  );
  return (
    <>
      {error ? (
        <>
          <p role="status">工单历史读取失败。</p>
          <button type="button" onClick={retry}>
            重新读取历史
          </button>
        </>
      ) : page ? (
        <TimelineList
          workspaceID={workspaceID}
          timeline={page.items}
          sourceMessage={sourceMessage}
        />
      ) : (
        <p role="status">正在读取工单历史…</p>
      )}
      {page && hasPrevious && (
        <button type="button" onClick={previous}>
          较新一页
        </button>
      )}
      {(page || error) && hasPrevious && (
        <button type="button" onClick={refresh}>
          返回最新历史
        </button>
      )}
      {page?.nextCursor && (
        <button type="button" onClick={next}>
          查看更早的历史
        </button>
      )}
    </>
  );
}

function TimelineList({
  workspaceID,
  timeline,
  sourceMessage,
}: {
  workspaceID: string;
  timeline: readonly CollaborationTimelineItem[];
  sourceMessage?: CollaborationView["sourceMessage"];
}) {
  if (timeline.length === 0) {
    return (
      <p className="collaboration-empty">
        当前尚无已投影 Activity；权威对象与来源关系仍由数据库保存。
      </p>
    );
  }
  return (
    <ol className="collaboration-timeline-list">
      {timeline.map((item) => (
        <li key={item.id}>
          <time dateTime={item.occurredAt}>
            {formatTimestamp(item.occurredAt)}
          </time>
          <strong>
            {item.activityType}
            {item.imported ? " · 导入历史" : ""}
          </strong>
          <span>
            {item.actor.id} ·{" "}
            {"relationState" in item
              ? item.activityType.startsWith("ticket.discussion-")
                ? item.relationState === "active"
                  ? "已关联执行讨论"
                  : "已解除执行讨论"
                : item.relationState === "active"
                  ? "已关联组件"
                  : "已解除组件关联"
              : "fromStatus" in item
                ? `${ticketStatusLabels[item.fromStatus]} → ${ticketStatusLabels[item.toStatus]}（版本 ${item.fromRevision} → ${item.toRevision}）`
                : "assignment" in item
                  ? `${item.assignment.fromUserID ?? "未分配"} → ${item.assignment.toUserID ?? "未分配"}（负责人版本 ${item.assignment.fromRevision} → ${item.assignment.toRevision}）`
                  : "classification" in item
                    ? `分类 ${ticketTypeLabels[item.classification.from.ticket_type]}${item.classification.from.label_ids.map((id) => ` · ${item.classification.names.get(id)}`).join("")} → ${ticketTypeLabels[item.classification.to.ticket_type]}${item.classification.to.label_ids.map((id) => ` · ${item.classification.names.get(id)}`).join("")}`
                    : "dueDate" in item
                      ? `截止日期 ${ticketDueDateLabel(item.dueDate.from)} → ${ticketDueDateLabel(item.dueDate.to)}（版本 ${item.dueDate.fromRevision} → ${item.dueDate.toRevision}）`
                      : "priority" in item
                        ? `${ticketPriorityLabels[item.priority.from]} → ${ticketPriorityLabels[item.priority.to]}（优先级版本 ${item.priority.fromRevision} → ${item.priority.toRevision}）`
                        : "supersession" in item
                          ? `${item.supersession.side === "superseded" ? "已被替代" : "替代了旧结论"}（版本 ${item.supersession.fromRevision} → ${item.supersession.toRevision}）`
                          : item.status}
          </span>
          {item.subjects.map((subject, index) =>
            subject.visibility === "restricted" ? (
              <p key={index}>受限对象 {index + 1}</p>
            ) : (
              <p key={subject.entity.ref.id}>
                <ActivitySubject
                  workspaceID={workspaceID}
                  entity={subject.entity}
                  sourceMessage={
                    item.activityType === "ticket.created"
                      ? sourceMessage
                      : undefined
                  }
                />
              </p>
            ),
          )}
        </li>
      ))}
    </ol>
  );
}

function ActivitySubject({
  workspaceID,
  entity: { ref, title },
  sourceMessage,
}: {
  workspaceID: string;
  entity: VisibleEntity;
  sourceMessage?: CollaborationView["sourceMessage"];
}) {
  if (ref.type === "message" && sourceMessage?.messageID === ref.id) {
    const href = executionMessageLink(workspaceID, sourceMessage);
    if (href) return <a href={href}>打开原消息</a>;
  }
  if (ref.type === "component") {
    return (
      <a href={componentPagePath(workspaceID, ref.id)}>打开组件 {title}</a>
    );
  }
  if (ref.type === "thread" || ref.type === "decision") {
    const href = collaborationPagePath(workspaceID, ref.type, ref.id);
    if (href)
      return (
        <a href={href}>
          打开{ref.type === "thread" ? "讨论" : "决策"} {title}
        </a>
      );
  }
  return title;
}

function CreatedObjectLink({
  href,
  label,
  title,
  id,
  created,
}: {
  href: string | null;
  label: string;
  title: string;
  id: string;
  created: boolean;
}) {
  return (
    <div className="created-object" role="status">
      <span>{created ? `${label} 已创建` : `${label} 重试已确认`}</span>
      <strong>{title}</strong>
      <code>{id}</code>
      {href === null ? null : <a href={href}>打开 canonical {label}</a>}
    </div>
  );
}

function currentTitle(current: CollaborationView["current"]): string {
  return isDecisionCurrent(current) ? current.question : current.title;
}

function currentStatus(current: CollaborationView["current"]): string {
  return isThreadCurrent(current)
    ? current.visibility
    : "statusRevision" in current
      ? ticketStatusLabels[current.status]
      : current.status;
}

function currentActor(current: CollaborationView["current"]): string {
  return isDecisionCurrent(current)
    ? current.proposer.id
    : current.createdBy.id;
}

function currentSummary({ current, sourceMessage }: CollaborationView): string {
  if (isThreadCurrent(current)) {
    return current.originChannel === null
      ? "这是 Project 内的权威讨论上下文，可继续形成 Proposed Decision。"
      : `由 ${current.originChannel.title} 中的一条 Message 发起；页面不复制 Source Message 正文。`;
  }
  if (isDecisionCurrent(current)) {
    return current.status === "proposed"
      ? "这是待人工确认的 Decision 草案；自动摘要不能替代接受动作。"
      : current.status === "superseded"
        ? "这个结论已被替代；原接受事实与已有执行来源保持可追溯。"
        : current.status === "accepted"
          ? "这个 Decision 已由明确用户确认，可继续形成实施 Ticket。"
          : "这个提案已被明确拒绝；理由、决定主体和原始来源保留。";
  }
  if (sourceMessage === null) return "当前无权查看此工单的创建来源。";
  return sourceMessage ? "此工单由消息创建。" : "此工单由已接受的决策创建。";
}

function isThreadCurrent(
  current: CollaborationView["current"],
): current is ThreadCurrent {
  return current.ref.type === "thread";
}

function isDecisionCurrent(
  current: CollaborationView["current"],
): current is DecisionCurrent {
  return current.ref.type === "decision";
}

function collaborationError(error: unknown): string {
  return error instanceof CollaborationRequestError
    ? error.userMessage
    : "协作服务暂不可用，请稍后重试。";
}

function isExpiredSession(error: unknown): boolean {
  return error instanceof CollaborationRequestError && error.status === 401;
}

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(value));
}
