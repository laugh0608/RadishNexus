import { parsePage, query, request } from "../workspace/configuration-api";
import {
  parseTicketType,
  type ClassificationInput,
} from "./ticket-classification-api";
import { parseExecutionMessage } from "./execution-api";
import { parseTicketDueDate } from "./ticket-due-date";
import { parseTicketPriority, type TicketPriority } from "./ticket-priority";
import {
  parseTicketStatus,
  parseTicketStatusRevision,
  ticketStatusTargets,
  maxTicketStatusRevision,
  type TicketStatus,
} from "./ticket-status";
import { csrfTokenFromCookie } from "../auth/api";

export type CollaborationEntityType = "thread" | "decision" | "ticket";
export type ThreadVisibility = "project" | "restricted";
export type DecisionStatus =
  "proposed" | "accepted" | "rejected" | "superseded";

export interface EntityRef<T extends string = string> {
  type: T;
  id: string;
}

export interface UserActor {
  kind: "user";
  id: string;
}

export interface VisibleEntity<T extends string = string> {
  ref: EntityRef<T>;
  title: string;
}

export interface ThreadCurrent {
  ref: EntityRef<"thread">;
  project: EntityRef<"project">;
  originChannel: VisibleEntity<"channel"> | null;
  title: string;
  visibility: ThreadVisibility;
  createdBy: UserActor;
  createdAt: string;
  updatedAt: string;
}

export interface DecisionCurrent {
  decisionRevision: number;
  ref: EntityRef<"decision">;
  project: EntityRef<"project">;
  question: string;
  status: DecisionStatus;
  outcome: string | null;
  rationale: string | null;
  rejectionReason: string | null;
  proposer: UserActor;
  deciders: readonly UserActor[];
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TicketCurrent {
  ref: EntityRef<"ticket">;
  project: EntityRef<"project">;
  title: string;
  status: TicketStatus;
  statusRevision: number;
  createdBy: UserActor;
  createdAt: string;
  updatedAt: string;
}

export type CollaborationCurrent =
  ThreadCurrent | DecisionCurrent | TicketCurrent;

export type CollaborationRelation =
  | { visibility: "restricted" }
  | {
      visibility: "readable";
      direction: "outgoing" | "incoming";
      relationType:
        | "started-from"
        | "derived-from"
        | "implements"
        | "relates-to"
        | "affects"
        | "supersedes";
      supersession?: { reason: string; actor: UserActor; occurredAt: string };
      target: VisibleEntity;
    };

export type CollaborationSubject =
  | { visibility: "restricted" }
  | { visibility: "readable"; entity: VisibleEntity };

interface TimelineBase {
  imported?: true;
  id: string;
  actor: UserActor;
  occurredAt: string;
  subjects: readonly CollaborationSubject[];
}
export type CollaborationTimelineItem = TimelineBase &
  (
    | {
        activityType: "decision.superseded";
        supersession: {
          side: "superseded" | "replacement";
          fromRevision: number;
          toRevision: number;
        };
      }
    | {
        activityType: "ticket.classification-changed";
        classification: {
          from: ClassificationInput;
          to: ClassificationInput;
          names: ReadonlyMap<string, string>;
          fromRevision: number;
          toRevision: number;
        };
      }
    | {
        activityType: "ticket.due-date-changed";
        dueDate: {
          from: string | null;
          to: string | null;
          fromRevision: number;
          toRevision: number;
        };
      }
    | {
        activityType: "ticket.priority-changed";
        priority: {
          from: TicketPriority;
          to: TicketPriority;
          fromRevision: number;
          toRevision: number;
        };
      }
    | {
        activityType: "ticket.assignee-changed";
        assignment: {
          fromUserID: string | null;
          toUserID: string | null;
          fromRevision: number;
          toRevision: number;
        };
      }
    | {
        activityType: "ticket.status-changed";
        fromStatus: TicketStatus;
        toStatus: TicketStatus;
        fromRevision: number;
        toRevision: number;
      }
    | {
        activityType:
          | "decision.proposed"
          | "decision.accepted"
          | "decision.rejected"
          | "ticket.created";
        status: "proposed" | "accepted" | "rejected" | "open";
      }
    | {
        activityType:
          | "ticket.component-linked"
          | "ticket.component-unlinked"
          | "ticket.discussion-linked"
          | "ticket.discussion-unlinked";
        relationState: "active" | "removed";
      }
  );

export interface CollaborationView<
  T extends CollaborationCurrent = CollaborationCurrent,
> {
  current: T;
  sourceMessage?: ReturnType<typeof parseExecutionMessage> | null;
  capabilities?:
    | {
        changeStatus: boolean;
        createDocument?: boolean;
        accept?: never;
        reject?: never;
        createTicket?: never;
        supersede?: never;
        retryDecision?: never;
        review?: never;
        retryTicketCreation?: never;
      }
    | {
        accept: boolean;
        reject: boolean;
        createTicket: boolean;
        supersede: boolean;
        retryDecision: boolean;
        review: boolean;
        retryTicketCreation: boolean;
        changeStatus?: never;
        createDocument?: never;
      };
  relations: readonly CollaborationRelation[];
  timeline: readonly CollaborationTimelineItem[];
}

export interface ProposeDecisionInput {
  clientOperationID: string;
  question: string;
}

export interface ProposeDecisionOutcome {
  decision: DecisionCurrent;
  sourceThread: EntityRef<"thread">;
  created: boolean;
}

export interface AcceptDecisionInput {
  clientOperationID: string;
  outcome: string;
  rationale: string;
  confirmed: true;
}

export interface RejectDecisionInput {
  clientOperationID: string;
  rejectionReason: string;
  confirmed: true;
}

export interface SupersedeDecisionInput {
  clientOperationID: string;
  replacementDecisionID: string;
  baseDecisionRevision: number;
  baseReplacementRevision: number;
  supersessionReason: string;
  confirmed: true;
}
export interface SupersedeDecisionOutcome {
  superseded: EntityRef<"decision">;
  replacement: EntityRef<"decision">;
  relation: EntityRef<"entity-link">;
  supersessionReason: string;
  fromRevision: number;
  toRevision: number;
  replacementFromRevision: number;
  replacementToRevision: number;
  occurredAt: string;
}
export interface CreateTicketInput {
  classification?: ClassificationInput;
  clientOperationID: string;
  title: string;
}

export interface CreateTicketOutcome {
  ticket: TicketCurrent;
  sourceDecision: EntityRef<"decision">;
  created: boolean;
}

export interface ChangeTicketStatusInput {
  clientOperationID: string;
  baseStatusRevision: number;
  toStatus: TicketStatus;
  confirmed: true;
}
export interface TicketStatusOutcome {
  ticket: EntityRef<"ticket">;
  appliedStatus: TicketStatus;
  appliedStatusRevision: number;
}
export type ReviewConclusion = "still_applicable" | "reconsider";

export interface ReviewDecisionInput {
  clientOperationID: string;
  baseDecisionRevision: number;
  conclusion: ReviewConclusion;
  reason: string;
  additionalEvidence: EntityRef<"thread"> | null;
  confirmed: true;
}

export interface DecisionReview {
  eventID: string;
  decisionRevision: number;
  conclusion: ReviewConclusion;
  reason: string;
  actor: UserActor;
  occurredAt: string;
  originalEvidence: readonly EntityRef<"thread">[];
  additionalEvidence: EntityRef<"thread"> | null;
  imported: boolean;
}

export interface DecisionReviewPage {
  items: readonly DecisionReview[];
  nextAfter: string | null;
}

type CollaborationReadMode = "full" | "summary" | "ticket-page";
const ticketViewInclude = "due_date,execution_context,classification";

export interface CollaborationClient {
  reviewDecision(
    workspaceID: string,
    decisionID: string,
    input: ReviewDecisionInput,
    signal?: AbortSignal,
  ): Promise<DecisionReview>;
  loadDecisionReviews(
    workspaceID: string,
    decisionID: string,
    after: string | null,
    signal?: AbortSignal,
  ): Promise<DecisionReviewPage>;
  supersedeDecision(
    workspaceID: string,
    decisionID: string,
    input: SupersedeDecisionInput,
    signal?: AbortSignal,
  ): Promise<SupersedeDecisionOutcome>;
  changeTicketStatus(
    workspaceID: string,
    ticketID: string,
    input: ChangeTicketStatusInput,
    signal?: AbortSignal,
  ): Promise<TicketStatusOutcome>;

  loadView(
    workspaceID: string,
    entityType: CollaborationEntityType,
    entityID: string,
    signal?: AbortSignal,
    mode?: CollaborationReadMode,
  ): Promise<CollaborationView>;
  loadTicketTimeline(
    workspaceID: string,
    ticketID: string,
    after: string | undefined,
    signal: AbortSignal,
  ): Promise<{
    items: readonly CollaborationTimelineItem[];
    nextCursor: string | null;
  }>;
  loadRelations(
    workspaceID: string,
    entityType: CollaborationEntityType,
    entityID: string,
    after: string | undefined,
    signal: AbortSignal,
  ): Promise<{
    items: readonly { id: string; relation: CollaborationRelation }[];
    nextCursor: string | null;
  }>;
  proposeDecision(
    workspaceID: string,
    threadID: string,
    input: ProposeDecisionInput,
    signal?: AbortSignal,
  ): Promise<ProposeDecisionOutcome>;
  rejectDecision(
    workspaceID: string,
    decisionID: string,
    input: RejectDecisionInput,
    signal?: AbortSignal,
  ): Promise<DecisionCurrent>;
  acceptDecision(
    workspaceID: string,
    decisionID: string,
    input: AcceptDecisionInput,
    signal?: AbortSignal,
  ): Promise<DecisionCurrent>;
  createTicket(
    workspaceID: string,
    decisionID: string,
    input: CreateTicketInput,
    signal?: AbortSignal,
  ): Promise<CreateTicketOutcome>;
}

export interface CollaborationLocation {
  workspaceID: string;
  entityType: CollaborationEntityType;
  entityID: string;
}

export class CollaborationRequestError extends Error {
  readonly code?: string;
  readonly status?: number;
  readonly userMessage: string;

  constructor(
    userMessage: string,
    options?: { code?: string; status?: number; cause?: unknown },
  ) {
    super(userMessage, { cause: options?.cause });
    this.name = "CollaborationRequestError";
    this.code = options?.code;
    this.status = options?.status;
    this.userMessage = userMessage;
  }
}

const entityPrefixes: Readonly<Record<string, string>> = {
  project: "prj_",
  channel: "chn_",
  message: "msg_",
  thread: "thr_",
  decision: "dec_",
  ticket: "tkt_",
  document: "doc_",
  component: "cmp_",
  "entity-link": "lnk_",
};

const pageSegments: Readonly<Record<CollaborationEntityType, string>> = {
  thread: "threads",
  decision: "decisions",
  ticket: "tickets",
};

const segmentTypes: Readonly<Record<string, CollaborationEntityType>> = {
  threads: "thread",
  decisions: "decision",
  tickets: "ticket",
};

export const browserCollaborationClient: CollaborationClient = {
  reviewDecision,
  loadDecisionReviews,
  changeTicketStatus,
  loadView,
  loadRelations,
  loadTicketTimeline,
  proposeDecision,
  acceptDecision,
  rejectDecision,
  supersedeDecision,
  createTicket,
};

export function collaborationLocation(
  pathname: string,
): CollaborationLocation | null {
  const match =
    /^\/workspaces\/([^/]+)\/(threads|decisions|tickets)\/([^/]+)\/?$/u.exec(
      pathname,
    );
  if (match === null) {
    return null;
  }
  try {
    const workspaceID = decodeURIComponent(match[1] ?? "");
    const entityType = segmentTypes[match[2] ?? ""];
    const entityID = decodeURIComponent(match[3] ?? "");
    if (
      entityType === undefined ||
      !validPathID(workspaceID, "wrk_") ||
      !validEntityID(entityType, entityID)
    ) {
      return null;
    }
    return { workspaceID, entityType, entityID };
  } catch {
    return null;
  }
}

export function collaborationPagePath(
  workspaceID: string,
  entityType: CollaborationEntityType,
  entityID: string,
): string | null {
  if (
    !validPathID(workspaceID, "wrk_") ||
    !validEntityID(entityType, entityID)
  ) {
    return null;
  }
  return `/workspaces/${encodeURIComponent(workspaceID)}/${pageSegments[entityType]}/${encodeURIComponent(entityID)}`;
}

export function newCollaborationOperationID(): string {
  if (typeof globalThis.crypto?.randomUUID !== "function") {
    throw new CollaborationRequestError(
      "当前浏览器无法生成安全的操作标识，请更新浏览器后重试。",
    );
  }
  return `web:${globalThis.crypto.randomUUID()}`;
}

async function loadView(
  workspaceID: string,
  entityType: CollaborationEntityType,
  entityID: string,
  signal?: AbortSignal,
  mode: CollaborationReadMode = "full",
): Promise<CollaborationView> {
  requireLocation(workspaceID, entityType, entityID);
  const parameters: string[] = [];
  if (entityType === "ticket") parameters.push(`include=${ticketViewInclude}`);
  if (mode !== "full") parameters.push("relations=summary");
  if (mode === "ticket-page") {
    if (entityType !== "ticket") throw new TypeError("Expected Ticket");
    parameters.push("timeline=separate", "capabilities=document");
  }
  const suffix = parameters.length ? `?${parameters.join("&")}` : "";
  const response = await collaborationFetch(
    `/api/v1/workspaces/${encodeURIComponent(workspaceID)}/${pageSegments[entityType]}/${encodeURIComponent(entityID)}/nexus-view${suffix}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      signal,
    },
  );
  if (response.status !== 200) {
    throw contractError("协作服务返回了意外的读取状态。", response.status);
  }
  const payload = await responseJSON(response, "协作 Nexus View");
  try {
    return parseCollaborationView(payload, entityType, entityID, mode);
  } catch (error) {
    throw contractError(
      "服务返回的协作对象不符合当前契约，请稍后重试。",
      response.status,
      error,
    );
  }
}

async function loadTicketTimeline(
  workspace: string,
  ticket: string,
  after: string | undefined,
  signal: AbortSignal,
) {
  requireLocation(workspace, "ticket", ticket);
  const data = await request(
    workspace,
    `/tickets/${encodeURIComponent(ticket)}/nexus-view/timeline${query(after)}&include=${ticketViewInclude}`,
    "GET",
    undefined,
    signal,
  );
  const seen = new Set<string>();
  return parsePage(
    data,
    (raw) => {
      const item = parseTimelineItem(raw, seen.size, "ticket");
      if (item.activityType === "ticket.created") {
        const source = item.subjects[0];
        if (
          item.subjects.length !== 1 ||
          !source ||
          (source.visibility === "readable" &&
            source.entity.ref.type !== "decision" &&
            source.entity.ref.type !== "message")
        )
          throw new TypeError("Invalid Ticket creation history source");
      }
      if (seen.has(item.id))
        throw new TypeError("Duplicate Ticket history event");
      seen.add(item.id);
      return item;
    },
    after,
    (previous, current) =>
      compareTimestamps(previous.occurredAt, current.occurredAt) >= 0,
  );
}

async function loadRelations(
  workspace: string,
  kind: CollaborationEntityType,
  id: string,
  after: string | undefined,
  signal: AbortSignal,
) {
  requireLocation(workspace, kind, id);
  const data = await request(
    workspace,
    `/${pageSegments[kind]}/${encodeURIComponent(id)}/nexus-view/relations${query(after)}`,
    "GET",
    undefined,
    signal,
  );
  const seen = new Set<string>();
  return parsePage(
    data,
    (value) => {
      const relation = parseRelation(value, seen.size, kind);
      if (relation.visibility !== "readable" || !isPagedRelation(relation))
        throw new TypeError("Unexpected paged Nexus View relation");
      const key = `${relation.target.ref.type}/${relation.target.ref.id}`;
      if (seen.has(key))
        throw new TypeError("Duplicate paged Nexus View relation");
      seen.add(key);
      return { id: key, relation };
    },
    after,
    // Ordering uses link timing and ID, which are internal to the server.
    () => true,
  );
}

function isPagedRelation(relation: CollaborationRelation): boolean {
  return (
    relation.visibility === "readable" &&
    ((relation.direction === "incoming" &&
      relation.relationType !== "supersedes") ||
      relation.relationType === "relates-to" ||
      relation.relationType === "affects")
  );
}

async function proposeDecision(
  workspaceID: string,
  threadID: string,
  input: ProposeDecisionInput,
  signal?: AbortSignal,
): Promise<ProposeDecisionOutcome> {
  requireLocation(workspaceID, "thread", threadID);
  requireOperation(input.clientOperationID, input.question, "Decision 问题");
  const response = await collaborationFetch(
    `/api/v1/workspaces/${encodeURIComponent(workspaceID)}/threads/${encodeURIComponent(threadID)}/decisions`,
    writeRequest(
      {
        client_operation_id: input.clientOperationID,
        question: input.question,
      },
      signal,
    ),
  );
  if (response.status !== 200 && response.status !== 201) {
    throw contractError("Decision 服务返回了意外的创建状态。", response.status);
  }
  const payload = await responseJSON(response, "Decision 提案");
  try {
    const envelope = exactRecord(payload, "response", ["data"]);
    const data = exactRecord(envelope.data, "response.data", [
      "decision",
      "source_thread",
    ]);
    const decision = parseDecisionCurrent(
      data.decision,
      "response.data.decision",
    );
    const sourceThread = parseRef(
      data.source_thread,
      "response.data.source_thread",
      "thread",
    );
    if (sourceThread.id !== threadID) {
      throw new TypeError("created Decision source does not match Thread");
    }
    return { decision, sourceThread, created: response.status === 201 };
  } catch (error) {
    throw contractError(
      "服务返回的 Decision 提案不符合当前契约，请稍后重试。",
      response.status,
      error,
    );
  }
}

function decisionReviewsPath(workspaceID: string, decisionID: string): string {
  requireLocation(workspaceID, "decision", decisionID);
  return `/api/v1/workspaces/${encodeURIComponent(workspaceID)}/decisions/${encodeURIComponent(decisionID)}/reviews`;
}

export function validReviewReason(value: string): boolean {
  return (
    new TextEncoder().encode(value).length <= 4096 &&
    validRejectionReason(value)
  );
}

async function reviewDecision(
  workspaceID: string,
  decisionID: string,
  input: ReviewDecisionInput,
  signal?: AbortSignal,
): Promise<DecisionReview> {
  const path = decisionReviewsPath(workspaceID, decisionID);
  if (
    !validOperationID(input.clientOperationID) ||
    input.confirmed !== true ||
    !validReviewReason(input.reason) ||
    (input.baseDecisionRevision !== 2 && input.baseDecisionRevision !== 3)
  ) {
    throw new CollaborationRequestError("请核对结论、复核说明与版本后确认。", {
      code: "invalid",
      status: 400,
    });
  }
  const response = await collaborationFetch(
    path,
    writeRequest(
      {
        client_operation_id: input.clientOperationID,
        base_decision_revision: input.baseDecisionRevision,
        conclusion: input.conclusion,
        reason: input.reason,
        additional_evidence: input.additionalEvidence,
        confirmed: true,
      },
      signal,
    ),
  );
  if (response.status !== 201 && response.status !== 200) {
    throw contractError("复核服务返回意外状态。", response.status);
  }
  const payload = await responseJSON(response, "Decision 复核");
  try {
    const { data } = exactRecord(payload, "response", ["data"]);
    const result = parseDecisionReview(data, decisionID);
    if (
      result.imported ||
      result.decisionRevision !== input.baseDecisionRevision ||
      result.conclusion !== input.conclusion ||
      result.reason !== trimRejectionReason(input.reason) ||
      result.additionalEvidence?.id !== input.additionalEvidence?.id
    )
      throw new TypeError("Unexpected review result");
    return result;
  } catch (error) {
    throw contractError(
      "无法核对复核结果，仍可重试原操作。",
      response.status,
      error,
    );
  }
}

async function loadDecisionReviews(
  workspaceID: string,
  decisionID: string,
  after: string | null,
  signal?: AbortSignal,
): Promise<DecisionReviewPage> {
  const query = after === null ? "" : `?after=${encodeURIComponent(after)}`;
  const response = await collaborationFetch(
    decisionReviewsPath(workspaceID, decisionID) + query,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      signal,
    },
  );
  const payload = await responseJSON(response, "Decision 复核历史");
  try {
    const envelope = exactRecord(payload, "response", ["data"]);
    const page = exactRecord(envelope.data, "response.data", [
      "items",
      "next_after",
    ]);
    if (
      !Array.isArray(page.items) ||
      page.items.length > 20 ||
      (page.next_after !== null &&
        (typeof page.next_after !== "string" ||
          !/^[A-Za-z0-9_-]{1,1024}$/u.test(page.next_after) ||
          page.next_after === after ||
          page.items.length !== 20))
    ) {
      throw new TypeError("Invalid review page");
    }
    const items = page.items.map((item: unknown) =>
      parseDecisionReview(item, decisionID),
    );
    if (new Set(items.map((item) => item.eventID)).size !== items.length) {
      throw new TypeError("Duplicate review event");
    }
    return { items, nextAfter: page.next_after };
  } catch (error) {
    throw contractError("无法解析复核历史。", response.status, error);
  }
}

function parseDecisionReview(
  value: unknown,
  decisionID: string,
): DecisionReview {
  const review = exactRecord(value, "review", [
    "event_id",
    "decision",
    "decision_revision",
    "trigger",
    "conclusion",
    "reason",
    "actor",
    "occurred_at",
    "original_evidence",
    "additional_evidence",
    "imported",
  ]);
  const reason = string(review.reason, "reason");
  if (
    parseRef(review.decision, "decision", "decision").id !== decisionID ||
    (review.decision_revision !== 2 && review.decision_revision !== 3) ||
    review.trigger !== "manual" ||
    (review.conclusion !== "still_applicable" &&
      review.conclusion !== "reconsider") ||
    !validReviewReason(reason) ||
    reason !== trimRejectionReason(reason) ||
    !Array.isArray(review.original_evidence) ||
    review.original_evidence.length === 0 ||
    typeof review.imported !== "boolean"
  )
    throw new TypeError("Invalid review facts");
  const originalEvidence = review.original_evidence.map((ref: unknown) =>
    parseRef(ref, "original_evidence", "thread"),
  );
  const additionalEvidence =
    review.additional_evidence === null
      ? null
      : parseRef(review.additional_evidence, "additional_evidence", "thread");
  if (originalEvidence.some((ref) => ref.id === additionalEvidence?.id)) {
    throw new TypeError("Duplicate review evidence");
  }
  return {
    eventID: scopedID(review.event_id, "event_id", "evt_"),
    decisionRevision: review.decision_revision,
    conclusion: review.conclusion,
    reason,
    actor: parseActor(review.actor, "actor"),
    occurredAt: timestamp(review.occurred_at, "occurred_at"),
    originalEvidence,
    additionalEvidence,
    imported: review.imported,
  };
}

async function supersedeDecision(
  workspaceID: string,
  decisionID: string,
  input: SupersedeDecisionInput,
  signal?: AbortSignal,
): Promise<SupersedeDecisionOutcome> {
  requireLocation(workspaceID, "decision", decisionID);
  requireLocation(workspaceID, "decision", input.replacementDecisionID);
  if (
    !validOperationID(input.clientOperationID) ||
    input.confirmed !== true ||
    !validRejectionReason(input.supersessionReason) ||
    !Number.isInteger(input.baseDecisionRevision) ||
    input.baseDecisionRevision < 1 ||
    input.baseDecisionRevision > 2147483647 ||
    !Number.isInteger(input.baseReplacementRevision) ||
    input.baseReplacementRevision < 1 ||
    input.baseReplacementRevision > 2147483647
  )
    throw new CollaborationRequestError("请核对双方版本并明确确认替代理由。", {
      code: "invalid",
      status: 400,
    });
  const response = await collaborationFetch(
    `/api/v1/workspaces/${encodeURIComponent(workspaceID)}/decisions/${encodeURIComponent(decisionID)}/supersession`,
    writeRequest(
      {
        client_operation_id: input.clientOperationID,
        replacement_decision_id: input.replacementDecisionID,
        base_decision_revision: input.baseDecisionRevision,
        base_replacement_revision: input.baseReplacementRevision,
        supersession_reason: input.supersessionReason,
        confirmed: true,
      },
      signal,
    ),
  );
  if (response.status !== 200)
    throw contractError("替代服务返回意外状态。", response.status);
  const payload = await responseJSON(response, "Decision 替代");
  try {
    const envelope = exactRecord(payload, "response", ["data"]),
      data = exactRecord(envelope.data, "response.data", [
        "superseded",
        "replacement",
        "relation",
        "supersession_reason",
        "from_revision",
        "to_revision",
        "replacement_from_revision",
        "replacement_to_revision",
        "occurred_at",
      ]);
    const result: SupersedeDecisionOutcome = {
      superseded: parseRef(data.superseded, "superseded", "decision"),
      replacement: parseRef(data.replacement, "replacement", "decision"),
      relation: parseRef(data.relation, "relation", "entity-link"),
      supersessionReason: string(
        data.supersession_reason,
        "supersession_reason",
      ),
      fromRevision: parseTicketStatusRevision(data.from_revision),
      toRevision: parseTicketStatusRevision(data.to_revision),
      replacementFromRevision: parseTicketStatusRevision(
        data.replacement_from_revision,
      ),
      replacementToRevision: parseTicketStatusRevision(
        data.replacement_to_revision,
      ),
      occurredAt: timestamp(data.occurred_at, "occurred_at"),
    };
    if (
      result.superseded.id !== decisionID ||
      result.replacement.id !== input.replacementDecisionID ||
      result.supersessionReason !==
        trimRejectionReason(input.supersessionReason) ||
      result.fromRevision !== input.baseDecisionRevision ||
      result.replacementFromRevision !== input.baseReplacementRevision ||
      result.toRevision !== result.fromRevision + 1 ||
      result.replacementToRevision !== result.replacementFromRevision + 1
    )
      throw new TypeError("Supersession result differs from original request");
    return result;
  } catch (error) {
    throw contractError(
      "服务返回的替代结果不符合当前契约。",
      response.status,
      error,
    );
  }
}

async function rejectDecision(
  workspaceID: string,
  decisionID: string,
  input: RejectDecisionInput,
  signal?: AbortSignal,
): Promise<DecisionCurrent> {
  requireLocation(workspaceID, "decision", decisionID);
  if (
    !validOperationID(input.clientOperationID) ||
    input.confirmed !== true ||
    !validRejectionReason(input.rejectionReason)
  )
    throw new CollaborationRequestError("请明确确认有效的拒绝理由。", {
      code: "invalid",
      status: 400,
    });
  const response = await collaborationFetch(
    `/api/v1/workspaces/${encodeURIComponent(workspaceID)}/decisions/${encodeURIComponent(decisionID)}/rejection`,
    writeRequest(
      {
        client_operation_id: input.clientOperationID,
        rejection_reason: input.rejectionReason,
        confirmed: true,
      },
      signal,
    ),
  );
  if (response.status !== 200)
    throw contractError("拒绝服务返回了意外状态。", response.status);
  const payload = await responseJSON(response, "Decision 拒绝");
  try {
    const envelope = exactRecord(payload, "response", ["data"]);
    const decision = parseDecisionCurrent(envelope.data, "response.data");
    if (
      decision.ref.id !== decisionID ||
      decision.status !== "rejected" ||
      decision.rejectionReason !== trimRejectionReason(input.rejectionReason)
    )
      throw new TypeError("rejected Decision does not match request");
    return decision;
  } catch (error) {
    throw contractError(
      "服务返回的拒绝结果不符合当前契约。",
      response.status,
      error,
    );
  }
}

async function acceptDecision(
  workspaceID: string,
  decisionID: string,
  input: AcceptDecisionInput,
  signal?: AbortSignal,
): Promise<DecisionCurrent> {
  requireLocation(workspaceID, "decision", decisionID);
  requireOperation(input.clientOperationID, input.outcome, "Decision 结论");
  requireText(input.rationale, "Decision 理由");
  if (input.confirmed !== true) {
    throw new CollaborationRequestError("接受 Decision 前必须明确人工确认。", {
      code: "invalid",
      status: 400,
    });
  }
  const response = await collaborationFetch(
    `/api/v1/workspaces/${encodeURIComponent(workspaceID)}/decisions/${encodeURIComponent(decisionID)}/acceptance`,
    writeRequest(
      {
        client_operation_id: input.clientOperationID,
        outcome: input.outcome,
        rationale: input.rationale,
        confirmed: true,
      },
      signal,
    ),
  );
  if (response.status !== 200) {
    throw contractError("Decision 服务返回了意外的确认状态。", response.status);
  }
  const payload = await responseJSON(response, "Decision acceptance");
  try {
    const envelope = exactRecord(payload, "response", ["data"]);
    const decision = parseDecisionCurrent(envelope.data, "response.data");
    if (
      decision.ref.id !== decisionID ||
      (decision.status !== "accepted" && decision.status !== "superseded")
    ) {
      throw new TypeError(
        "accepted Decision does not match requested Decision",
      );
    }
    return decision;
  } catch (error) {
    throw contractError(
      "服务返回的 Decision acceptance 不符合当前契约，请稍后重试。",
      response.status,
      error,
    );
  }
}

async function changeTicketStatus(
  workspaceID: string,
  ticketID: string,
  input: ChangeTicketStatusInput,
  signal?: AbortSignal,
): Promise<TicketStatusOutcome> {
  requireLocation(workspaceID, "ticket", ticketID);
  requireOperation(input.clientOperationID, input.toStatus, "目标状态");
  parseTicketStatus(input.toStatus);
  parseTicketStatusRevision(input.baseStatusRevision);
  if (input.confirmed !== true)
    throw new CollaborationRequestError("请明确确认状态操作。", {
      status: 400,
    });
  const response = await collaborationFetch(
    `/api/v1/workspaces/${encodeURIComponent(workspaceID)}/tickets/${encodeURIComponent(ticketID)}/status-transitions`,
    writeRequest(
      {
        client_operation_id: input.clientOperationID,
        base_status_revision: input.baseStatusRevision,
        to_status: input.toStatus,
        confirmed: true,
      },
      signal,
    ),
  );
  if (response.status !== 200)
    throw contractError("状态服务返回了意外结果。", response.status);
  const payload = await responseJSON(response, "Ticket 状态变更");
  try {
    const envelope = exactRecord(payload, "response", ["data"]);
    const data = exactRecord(envelope.data, "response.data", [
      "ticket",
      "applied",
      "applied_status",
      "applied_status_revision",
    ]);
    const ticket = parseRef(data.ticket, "response.data.ticket", "ticket"),
      appliedStatus = parseTicketStatus(data.applied_status),
      appliedStatusRevision = parseTicketStatusRevision(
        data.applied_status_revision,
      );
    if (
      ticket.id !== ticketID ||
      data.applied !== true ||
      appliedStatus !== input.toStatus ||
      appliedStatusRevision !== input.baseStatusRevision + 1
    )
      throw new TypeError("Ticket status result does not match request");
    return { ticket, appliedStatus, appliedStatusRevision };
  } catch (cause) {
    throw contractError(
      "状态结果不符合当前契约，请精确重试确认。",
      response.status,
      cause,
    );
  }
}

async function createTicket(
  workspaceID: string,
  decisionID: string,
  input: CreateTicketInput,
  signal?: AbortSignal,
): Promise<CreateTicketOutcome> {
  requireLocation(workspaceID, "decision", decisionID);
  requireOperation(input.clientOperationID, input.title, "Ticket 标题");
  const response = await collaborationFetch(
    `/api/v1/workspaces/${encodeURIComponent(workspaceID)}/decisions/${encodeURIComponent(decisionID)}/tickets`,
    writeRequest(
      {
        client_operation_id: input.clientOperationID,
        title: input.title,
        classification: input.classification,
      },
      signal,
    ),
  );
  if (response.status !== 200 && response.status !== 201) {
    throw contractError("Ticket 服务返回了意外的创建状态。", response.status);
  }
  const payload = await responseJSON(response, "Ticket 创建");
  try {
    const envelope = exactRecord(payload, "response", ["data"]);
    const data = exactRecord(envelope.data, "response.data", [
      "ticket",
      "source_decision",
    ]);
    const ticket = parseTicketCurrent(data.ticket, "response.data.ticket");
    const sourceDecision = parseRef(
      data.source_decision,
      "response.data.source_decision",
      "decision",
    );
    if (
      sourceDecision.id !== decisionID ||
      (response.status === 201 &&
        (ticket.status !== "open" || ticket.statusRevision !== 1))
    ) {
      throw new TypeError("created Ticket source does not match Decision");
    }
    return { ticket, sourceDecision, created: response.status === 201 };
  } catch (error) {
    throw contractError(
      "服务返回的 Ticket 创建结果不符合当前契约，请稍后重试。",
      response.status,
      error,
    );
  }
}

export function parseCollaborationView(
  payload: unknown,
  expectedType: CollaborationEntityType,
  expectedID: string,
  mode: CollaborationReadMode = "full",
): CollaborationView {
  if (mode === "ticket-page" && expectedType !== "ticket")
    throw new TypeError("Expected Ticket");
  const envelope = exactRecord(payload, "response", ["data"]);
  const fields = record(envelope.data, "response.data");
  const hasSource = expectedType === "ticket" && "source_message" in fields;
  const data = exactRecord(fields, "response.data", [
    "current",
    ...(hasSource ? ["source_message"] : []),
    "relations",
    ...(mode === "ticket-page" ? [] : ["timeline"]),
    ...(expectedType !== "thread" ? ["capabilities"] : []),
  ]);
  const current = parseCurrent(data.current, expectedType);
  if (current.ref.id !== expectedID) {
    throw new TypeError("Current object does not match requested object");
  }
  const relations = array(data.relations, "response.data.relations").map(
    (relation, index) => parseRelation(relation, index, expectedType),
  );
  if (mode !== "full" && relations.some(isPagedRelation))
    throw new TypeError("Unexpected paged relation in Nexus View summary");
  const timeline =
    mode === "ticket-page"
      ? []
      : array(data.timeline, "response.data.timeline").map((item, index) =>
          parseTimelineItem(item, index, expectedType),
        );
  const sourceMessage = hasSource
    ? data.source_message === null
      ? null
      : parseExecutionMessage(data.source_message)
    : undefined;
  validateViewShape(current, relations, timeline, sourceMessage);
  if (expectedType === "ticket") {
    const cap = exactRecord(data.capabilities, "response.data.capabilities", [
      "change_status",
      ...(mode === "ticket-page" ? ["create_document"] : []),
    ]);
    if (
      typeof cap.change_status !== "boolean" ||
      (mode === "ticket-page" && typeof cap.create_document !== "boolean") ||
      (cap.change_status &&
        "statusRevision" in current &&
        current.statusRevision === maxTicketStatusRevision)
    )
      throw new TypeError("Invalid Ticket capability");
    return {
      current,
      relations,
      timeline,
      capabilities: {
        changeStatus: cap.change_status,
        ...(typeof cap.create_document === "boolean"
          ? { createDocument: cap.create_document }
          : {}),
      },
      ...(hasSource ? { sourceMessage } : {}),
    };
  }
  if (expectedType === "decision") {
    const cap = exactRecord(data.capabilities, "response.data.capabilities", [
      "accept",
      "reject",
      "create_ticket",
      "supersede",
      "retry_decision",
      "review",
      "retry_ticket_creation",
    ]);
    if (
      typeof cap.accept !== "boolean" ||
      typeof cap.reject !== "boolean" ||
      typeof cap.create_ticket !== "boolean" ||
      typeof cap.supersede !== "boolean" ||
      typeof cap.retry_decision !== "boolean" ||
      typeof cap.review !== "boolean" ||
      typeof cap.retry_ticket_creation !== "boolean" ||
      cap.accept !== cap.reject ||
      !("status" in current) ||
      ((cap.accept || cap.reject) && current.status !== "proposed") ||
      ((cap.create_ticket || cap.review) && current.status !== "accepted") ||
      ((cap.accept || cap.reject || cap.supersede || cap.review) &&
        !cap.retry_decision) ||
      (cap.create_ticket && !cap.retry_ticket_creation) ||
      (cap.supersede &&
        (current.status !== "accepted" ||
          !("decisionRevision" in current) ||
          current.decisionRevision !== 2)) ||
      (cap.retry_ticket_creation &&
        current.status !== "accepted" &&
        current.status !== "superseded")
    )
      throw new TypeError("Invalid Decision capability");
    return {
      current,
      relations,
      timeline,
      capabilities: {
        accept: cap.accept,
        reject: cap.reject,
        createTicket: cap.create_ticket,
        supersede: cap.supersede,
        retryDecision: cap.retry_decision,
        review: cap.review,
        retryTicketCreation: cap.retry_ticket_creation,
      },
    };
  }
  return { current, relations, timeline };
}

function parseCurrent(
  value: unknown,
  expectedType: CollaborationEntityType,
): CollaborationCurrent {
  switch (expectedType) {
    case "thread":
      return parseThreadCurrent(value, "response.data.current");
    case "decision":
      return parseDecisionCurrent(value, "response.data.current");
    case "ticket":
      return parseTicketCurrent(value, "response.data.current");
  }
}

function parseThreadCurrent(value: unknown, path: string): ThreadCurrent {
  const current = exactRecord(value, path, [
    "ref",
    "project",
    "origin_channel",
    "title",
    "visibility",
    "created_by",
    "created_at",
    "updated_at",
  ]);
  const visibility = string(current.visibility, `${path}.visibility`);
  if (visibility !== "project" && visibility !== "restricted") {
    throw new TypeError(`${path}.visibility is invalid`);
  }
  return {
    ref: parseRef(current.ref, `${path}.ref`, "thread"),
    project: parseRef(current.project, `${path}.project`, "project"),
    originChannel:
      current.origin_channel === null
        ? null
        : parseVisibleEntity(
            current.origin_channel,
            `${path}.origin_channel`,
            "channel",
          ),
    title: nonEmptyText(current.title, `${path}.title`),
    visibility,
    createdBy: parseActor(current.created_by, `${path}.created_by`),
    createdAt: timestamp(current.created_at, `${path}.created_at`),
    updatedAt: timestamp(current.updated_at, `${path}.updated_at`),
  };
}

function parseDecisionCurrent(value: unknown, path: string): DecisionCurrent {
  const current = exactRecord(value, path, [
    "ref",
    "project",
    "question",
    "status",
    "outcome",
    "rationale",
    "rejection_reason",
    "decision_revision",
    "proposer",
    "deciders",
    "decided_at",
    "created_at",
    "updated_at",
  ]);
  const status = string(current.status, `${path}.status`);
  if (
    status !== "proposed" &&
    status !== "accepted" &&
    status !== "rejected" &&
    status !== "superseded"
  ) {
    throw new TypeError(`${path}.status is invalid`);
  }
  const outcome = nullableText(current.outcome, `${path}.outcome`);
  const rationale = nullableText(current.rationale, `${path}.rationale`);
  const rejectionReason =
    current.rejection_reason === null
      ? null
      : string(current.rejection_reason, `${path}.rejection_reason`);
  const deciders = array(current.deciders, `${path}.deciders`).map(
    (actor, index) => parseActor(actor, `${path}.deciders[${index}]`),
  );
  const decidedAt = nullableTimestamp(current.decided_at, `${path}.decided_at`);
  if (
    (status === "proposed" &&
      (rejectionReason !== null ||
        outcome !== null ||
        rationale !== null ||
        deciders.length !== 0 ||
        decidedAt !== null)) ||
    ((status === "accepted" || status === "superseded") &&
      (rejectionReason !== null ||
        outcome === null ||
        rationale === null ||
        deciders.length === 0 ||
        decidedAt === null)) ||
    (status === "rejected" &&
      (outcome !== null ||
        rationale !== null ||
        rejectionReason === null ||
        !validRejectionReason(rejectionReason) ||
        deciders.length !== 1 ||
        decidedAt === null))
  ) {
    throw new TypeError(`${path} acceptance fields do not match status`);
  }
  const decisionRevision = parseTicketStatusRevision(current.decision_revision);
  const createdAt = timestamp(current.created_at, `${path}.created_at`),
    updatedAt = timestamp(current.updated_at, `${path}.updated_at`);
  const same =
    updatedAt === decidedAt ||
    (decidedAt !== null && compareTimestamps(updatedAt, decidedAt) === 0);
  if (!(
    (status === "proposed" &&
      decisionRevision === 1 &&
      compareTimestamps(updatedAt, createdAt) >= 0) ||
    (status === "rejected" && decisionRevision === 2 && same) ||
    (status === "accepted" &&
      ((decisionRevision === 2 && same) ||
        (decisionRevision === 3 &&
          decidedAt !== null &&
          compareTimestamps(updatedAt, decidedAt) > 0))) ||
    (status === "superseded" &&
      (decisionRevision === 3 || decisionRevision === 4) &&
      decidedAt !== null &&
      compareTimestamps(updatedAt, decidedAt) > 0)
  ))
    throw new TypeError("Decision revision or time mismatch");
  return {
    decisionRevision,
    ref: parseRef(current.ref, `${path}.ref`, "decision"),
    project: parseRef(current.project, `${path}.project`, "project"),
    question: nonEmptyText(current.question, `${path}.question`),
    status,
    outcome,
    rationale,
    rejectionReason,
    proposer: parseActor(current.proposer, `${path}.proposer`),
    deciders,
    decidedAt,
    createdAt: timestamp(current.created_at, `${path}.created_at`),
    updatedAt: timestamp(current.updated_at, `${path}.updated_at`),
  };
}

function parseTicketCurrent(value: unknown, path: string): TicketCurrent {
  const current = exactRecord(value, path, [
    "ref",
    "project",
    "title",
    "status",
    "status_revision",
    "created_by",
    "created_at",
    "updated_at",
  ]);
  return {
    ref: parseRef(current.ref, `${path}.ref`, "ticket"),
    project: parseRef(current.project, `${path}.project`, "project"),
    title: nonEmptyText(current.title, `${path}.title`),
    status: parseTicketStatus(current.status),
    statusRevision: parseTicketStatusRevision(current.status_revision),
    createdBy: parseActor(current.created_by, `${path}.created_by`),
    createdAt: timestamp(current.created_at, `${path}.created_at`),
    updatedAt: timestamp(current.updated_at, `${path}.updated_at`),
  };
}

function parseRelation(
  value: unknown,
  index: number,
  expectedType: CollaborationEntityType,
): CollaborationRelation {
  const path = `response.data.relations[${index}]`;
  const relation = record(value, path);
  if (relation.visibility === "restricted") {
    exactKeys(relation, path, ["visibility"]);
    return { visibility: "restricted" };
  }
  exactKeys(relation, path, [
    "visibility",
    "direction",
    "relation_type",
    "target",
    ...(relation.relation_type === "supersedes" ? ["supersession"] : []),
  ]);
  if (relation.visibility !== "readable") {
    throw new TypeError(`${path}.visibility is invalid`);
  }
  const direction = relation.direction;
  if (direction !== "outgoing" && direction !== "incoming") {
    throw new TypeError(`${path}.direction is invalid`);
  }
  if (relation.relation_type === "supersedes") {
    if (expectedType !== "decision")
      throw new TypeError("Supersession only belongs to Decision");
    const sup = exactRecord(relation.supersession, `${path}.supersession`, [
      "reason",
      "actor",
      "occurred_at",
    ]);
    const reason = string(sup.reason, `${path}.supersession.reason`);
    if (!validRejectionReason(reason))
      throw new TypeError("Invalid supersession reason");
    return {
      visibility: "readable",
      direction,
      relationType: "supersedes",
      target: parseVisibleEntity(relation.target, `${path}.target`, "decision"),
      supersession: {
        reason,
        actor: parseActor(sup.actor, `${path}.supersession.actor`),
        occurredAt: timestamp(
          sup.occurred_at,
          `${path}.supersession.occurred_at`,
        ),
      },
    };
  }
  if (direction === "incoming" && expectedType === "ticket") {
    throw new TypeError(`${path} cannot be incoming for Ticket`);
  }
  if (
    expectedType === "ticket" &&
    direction === "outgoing" &&
    relation.relation_type === "relates-to"
  )
    return {
      visibility: "readable",
      direction,
      relationType: "relates-to",
      target: parseVisibleEntity(relation.target, `${path}.target`, "document"),
    };
  if (
    expectedType === "ticket" &&
    direction === "outgoing" &&
    relation.relation_type === "affects"
  )
    return {
      visibility: "readable",
      direction,
      relationType: "affects",
      target: parseVisibleEntity(
        relation.target,
        `${path}.target`,
        "component",
      ),
    };
  if (
    expectedType === "ticket" &&
    direction === "outgoing" &&
    relation.relation_type === "started-from"
  ) {
    return {
      visibility: "readable",
      direction,
      relationType: "started-from",
      target: parseVisibleEntity(relation.target, `${path}.target`, "message"),
    };
  }
  const expectedRelation =
    direction === "incoming"
      ? expectedType === "thread"
        ? "derived-from"
        : "implements"
      : expectedType === "thread"
        ? "started-from"
        : expectedType === "decision"
          ? "derived-from"
          : "implements";
  const expectedTarget =
    direction === "incoming"
      ? expectedType === "thread"
        ? "decision"
        : "ticket"
      : expectedType === "thread"
        ? "message"
        : expectedType === "decision"
          ? "thread"
          : "decision";
  if (relation.relation_type !== expectedRelation) {
    throw new TypeError(`${path}.relation_type is invalid`);
  }
  return {
    visibility: "readable",
    direction,
    relationType: expectedRelation,
    target: parseVisibleEntity(
      relation.target,
      `${path}.target`,
      expectedTarget,
    ),
  };
}

function parseTimelineItem(
  value: unknown,
  index: number,
  expectedType: CollaborationEntityType,
): CollaborationTimelineItem {
  const path = `response.data.timeline[${index}]`;
  const raw = record(value, path);
  if (raw.imported !== undefined && raw.imported !== true)
    throw new TypeError("Invalid import marker");
  const provenance = raw.imported === true ? { imported: true as const } : {};
  const nativeFields = { ...raw };
  delete nativeFields.imported;
  value = nativeFields;
  if (raw.activity_type === "decision.superseded") {
    const item = exactRecord(value, path, [
      "id",
      "activity_type",
      "actor",
      "occurred_at",
      "subjects",
      "supersession",
    ]);
    const sup = exactRecord(item.supersession, `${path}.supersession`, [
      "side",
      "from_revision",
      "to_revision",
    ]);
    const from = parseTicketStatusRevision(sup.from_revision),
      to = parseTicketStatusRevision(sup.to_revision);
    if (
      expectedType !== "decision" ||
      to !== from + 1 ||
      !(
        (sup.side === "superseded" && (from === 2 || from === 3)) ||
        (sup.side === "replacement" && from === 2)
      )
    )
      throw new TypeError("Invalid supersession Timeline");
    const subjects = array(item.subjects, `${path}.subjects`).map((v, i) =>
      parseSubject(v, `${path}.subjects[${i}]`),
    );
    if (
      subjects.length !== 1 ||
      subjects.some(
        (v) => v.visibility === "readable" && v.entity.ref.type !== "decision",
      )
    )
      throw new TypeError("Invalid supersession subject");
    return {
      ...provenance,
      id: scopedID(item.id, `${path}.id`, "evt_"),
      activityType: "decision.superseded",
      actor: parseActor(item.actor, `${path}.actor`),
      occurredAt: timestamp(item.occurred_at, `${path}.occurred_at`),
      subjects,
      supersession: { side: sup.side, fromRevision: from, toRevision: to },
    };
  }
  if (raw.activity_type === "ticket.classification-changed") {
    const item = exactRecord(value, path, [
      "id",
      "activity_type",
      "actor",
      "occurred_at",
      "subjects",
      "classification",
    ]);
    const change = exactRecord(item.classification, path, [
      "from",
      "to",
      "from_revision",
      "to_revision",
      "labels",
    ]);
    const selection = (value: unknown): ClassificationInput => {
      const row = exactRecord(value, path, ["ticket_type", "label_ids"]);
      if (!Array.isArray(row.label_ids))
        throw new TypeError("Invalid Ticket label IDs");
      const label_ids = row.label_ids.map((id) => scopedID(id, path, "lbl_"));
      if (label_ids.some((id, i) => i > 0 && id <= label_ids[i - 1]!))
        throw new TypeError("Invalid Ticket label order");
      return { ticket_type: parseTicketType(row.ticket_type), label_ids };
    };
    const from = selection(change.from);
    const to = selection(change.to);
    const ids = [...new Set([...from.label_ids, ...to.label_ids])].sort();
    const fromRevision = parseTicketStatusRevision(change.from_revision);
    const toRevision = parseTicketStatusRevision(change.to_revision);
    const subjects = array(item.subjects, path);
    if (
      expectedType !== "ticket" ||
      !Array.isArray(change.labels) ||
      change.labels.length !== ids.length ||
      subjects.length !== 0 ||
      toRevision !== fromRevision + 1 ||
      (from.ticket_type === to.ticket_type &&
        from.label_ids.join(",") === to.label_ids.join(","))
    )
      throw new TypeError("Invalid Ticket classification change");
    const names = new Map<string, string>();
    change.labels.forEach((value, i) => {
      const label = exactRecord(value, path, ["id", "name", "revision"]);
      const name = label.name;
      if (
        label.id !== ids[i] ||
        typeof name !== "string" ||
        name.trim() !== name ||
        !name ||
        [...name].length > 40 ||
        /[\p{Cc}\u2028\u2029]/u.test(name)
      )
        throw new TypeError("Invalid historical Ticket label");
      parseTicketStatusRevision(label.revision);
      names.set(ids[i]!, name);
    });
    return {
      ...provenance,
      id: scopedID(item.id, path, "evt_"),
      activityType: "ticket.classification-changed",
      actor: parseActor(item.actor, path),
      occurredAt: timestamp(item.occurred_at, path),
      subjects: [],
      classification: { from, to, names, fromRevision, toRevision },
    };
  }
  if (raw.activity_type === "ticket.due-date-changed") {
    const item = exactRecord(value, path, [
      "id",
      "activity_type",
      "actor",
      "occurred_at",
      "subjects",
      "due_date",
    ]);
    const p = exactRecord(item.due_date, `${path}.due_date`, [
      "from",
      "to",
      "from_revision",
      "to_revision",
    ]);
    const from = parseTicketDueDate(p.from),
      to = parseTicketDueDate(p.to),
      fromRevision = parseTicketStatusRevision(p.from_revision),
      toRevision = parseTicketStatusRevision(p.to_revision);
    if (
      expectedType !== "ticket" ||
      array(item.subjects, `${path}.subjects`).length !== 0 ||
      from === to ||
      toRevision !== fromRevision + 1
    )
      throw new TypeError("Invalid Ticket due date timeline");
    return {
      ...provenance,
      id: scopedID(item.id, `${path}.id`, "evt_"),
      activityType: "ticket.due-date-changed",
      actor: parseActor(item.actor, `${path}.actor`),
      occurredAt: timestamp(item.occurred_at, `${path}.occurred_at`),
      subjects: [],
      dueDate: { from, to, fromRevision, toRevision },
    };
  }
  if (raw.activity_type === "ticket.priority-changed") {
    const item = exactRecord(value, path, [
      "id",
      "activity_type",
      "actor",
      "occurred_at",
      "subjects",
      "priority",
    ]);
    const p = exactRecord(item.priority, `${path}.priority`, [
      "from",
      "to",
      "from_revision",
      "to_revision",
    ]);
    const from = parseTicketPriority(p.from),
      to = parseTicketPriority(p.to),
      fromRevision = parseTicketStatusRevision(p.from_revision),
      toRevision = parseTicketStatusRevision(p.to_revision);
    if (
      expectedType !== "ticket" ||
      array(item.subjects, `${path}.subjects`).length !== 0 ||
      from === to ||
      toRevision !== fromRevision + 1
    )
      throw new TypeError("Invalid Ticket priority timeline");
    return {
      ...provenance,
      id: scopedID(item.id, `${path}.id`, "evt_"),
      activityType: "ticket.priority-changed",
      actor: parseActor(item.actor, `${path}.actor`),
      occurredAt: timestamp(item.occurred_at, `${path}.occurred_at`),
      subjects: [],
      priority: { from, to, fromRevision, toRevision },
    };
  }
  if (raw.activity_type === "ticket.assignee-changed") {
    const item = exactRecord(value, path, [
      "id",
      "activity_type",
      "actor",
      "occurred_at",
      "subjects",
      "assignment",
    ]);
    const a = exactRecord(item.assignment, `${path}.assignment`, [
      "from_user_id",
      "to_user_id",
      "from_revision",
      "to_revision",
    ]);
    const fromUserID =
      a.from_user_id === null
        ? null
        : scopedID(a.from_user_id, "from_user_id", "usr_");
    const toUserID =
      a.to_user_id === null
        ? null
        : scopedID(a.to_user_id, "to_user_id", "usr_");
    const fromRevision = parseTicketStatusRevision(a.from_revision),
      toRevision = parseTicketStatusRevision(a.to_revision);
    if (
      expectedType !== "ticket" ||
      array(item.subjects, `${path}.subjects`).length !== 0 ||
      fromUserID === toUserID ||
      toRevision !== fromRevision + 1
    )
      throw new TypeError("Invalid Ticket assignment timeline");
    return {
      ...provenance,
      id: scopedID(item.id, `${path}.id`, "evt_"),
      activityType: "ticket.assignee-changed",
      actor: parseActor(item.actor, `${path}.actor`),
      occurredAt: timestamp(item.occurred_at, `${path}.occurred_at`),
      subjects: [],
      assignment: { fromUserID, toUserID, fromRevision, toRevision },
    };
  }
  if (raw.activity_type === "ticket.status-changed") {
    const item = exactRecord(value, path, [
      "id",
      "activity_type",
      "actor",
      "occurred_at",
      "subjects",
      "from_status",
      "to_status",
      "from_status_revision",
      "to_status_revision",
    ]);
    const fromStatus = parseTicketStatus(item.from_status),
      toStatus = parseTicketStatus(item.to_status);
    const fromRevision = parseTicketStatusRevision(item.from_status_revision),
      toRevision = parseTicketStatusRevision(item.to_status_revision);
    if (
      expectedType !== "ticket" ||
      array(item.subjects, `${path}.subjects`).length !== 0 ||
      toRevision !== fromRevision + 1 ||
      !ticketStatusTargets[fromStatus].includes(toStatus)
    )
      throw new TypeError("Invalid Ticket transition timeline");
    return {
      ...provenance,
      id: scopedID(item.id, `${path}.id`, "evt_"),
      activityType: "ticket.status-changed",
      actor: parseActor(item.actor, `${path}.actor`),
      occurredAt: timestamp(item.occurred_at, `${path}.occurred_at`),
      subjects: [],
      fromStatus,
      toStatus,
      fromRevision,
      toRevision,
    };
  }
  if (
    raw.activity_type === "ticket.component-linked" ||
    raw.activity_type === "ticket.component-unlinked" ||
    raw.activity_type === "ticket.discussion-linked" ||
    raw.activity_type === "ticket.discussion-unlinked"
  ) {
    const item = exactRecord(value, path, [
      "id",
      "activity_type",
      "actor",
      "occurred_at",
      "relation_state",
      "subjects",
    ]);
    const state = raw.activity_type.endsWith("-linked") ? "active" : "removed";
    const discussion = raw.activity_type.startsWith("ticket.discussion-");
    if (expectedType !== "ticket" || item.relation_state !== state)
      throw new TypeError(`${path} relation state is invalid`);
    const subjects = array(item.subjects, `${path}.subjects`).map(
      (subject, index) => parseSubject(subject, `${path}.subjects[${index}]`),
    );
    if (
      subjects.length !== 1 ||
      subjects.some((subject) =>
        discussion
          ? subject.visibility !== "readable" ||
            subject.entity.ref.type !== "thread"
          : subject.visibility === "readable" &&
            subject.entity.ref.type !== "component",
      )
    )
      throw new TypeError(`${path} relation subject is invalid`);
    return {
      ...provenance,
      id: scopedID(item.id, `${path}.id`, "evt_"),
      activityType: raw.activity_type,
      actor: parseActor(item.actor, `${path}.actor`),
      occurredAt: timestamp(item.occurred_at, `${path}.occurred_at`),
      relationState: state,
      subjects,
    };
  }
  const item = exactRecord(value, path, [
    "id",
    "activity_type",
    "actor",
    "occurred_at",
    "status",
    "subjects",
  ]);
  const activityType = string(item.activity_type, `${path}.activity_type`);
  const status = string(item.status, `${path}.status`);
  const valid =
    expectedType === "decision"
      ? (activityType === "decision.proposed" && status === "proposed") ||
        (activityType === "decision.accepted" && status === "accepted") ||
        (activityType === "decision.rejected" && status === "rejected")
      : expectedType === "ticket"
        ? activityType === "ticket.created" && status === "open"
        : false;
  if (!valid) {
    throw new TypeError(`${path} does not match ${expectedType} Timeline`);
  }
  return {
    ...provenance,
    id: scopedID(item.id, `${path}.id`, "evt_"),
    activityType: activityType as
      | "decision.proposed"
      | "decision.accepted"
      | "decision.rejected"
      | "ticket.created",
    actor: parseActor(item.actor, `${path}.actor`),
    occurredAt: timestamp(item.occurred_at, `${path}.occurred_at`),
    status: status as "proposed" | "accepted" | "open",
    subjects: array(item.subjects, `${path}.subjects`).map(
      (subject, subjectIndex) =>
        parseSubject(subject, `${path}.subjects[${subjectIndex}]`),
    ),
  };
}

function parseSubject(value: unknown, path: string): CollaborationSubject {
  const subject = record(value, path);
  if (subject.visibility === "restricted") {
    exactKeys(subject, path, ["visibility"]);
    return { visibility: "restricted" };
  }
  exactKeys(subject, path, ["visibility", "entity"]);
  if (subject.visibility !== "readable") {
    throw new TypeError(`${path}.visibility is invalid`);
  }
  return {
    visibility: "readable",
    entity: parseVisibleEntity(subject.entity, `${path}.entity`),
  };
}

function validateViewShape(
  current: CollaborationCurrent,
  relations: readonly CollaborationRelation[],
  timeline: readonly CollaborationTimelineItem[],
  sourceMessage?: ReturnType<typeof parseExecutionMessage> | null,
): void {
  const seenIncoming = new Set<string>();
  for (const relation of relations) {
    if (
      relation.visibility === "readable" &&
      relation.direction === "incoming"
    ) {
      const key = `${relation.target.ref.type}/${relation.target.ref.id}`;
      if (seenIncoming.has(key))
        throw new TypeError("Duplicate incoming relation");
      seenIncoming.add(key);
    }
  }
  const hasRestricted = relations.some(
    (relation) => relation.visibility === "restricted",
  );
  relations = relations.filter(
    (relation) =>
      (relation.visibility === "restricted" && current.ref.type !== "ticket") ||
      (relation.visibility === "readable" &&
        relation.direction === "outgoing" &&
        relation.relationType !== "relates-to" &&
        relation.relationType !== "affects" &&
        relation.relationType !== "supersedes"),
  );
  if (isThreadCurrent(current)) {
    if (timeline.length !== 0) {
      throw new TypeError("Thread Timeline must be empty in this contract");
    }
    if (current.originChannel === null && relations.length !== 0) {
      throw new TypeError("project-origin Thread has an unexpected relation");
    }
    const source = relations[0];
    if (
      current.originChannel !== null &&
      (relations.length !== 1 ||
        !source ||
        (source.visibility === "readable" &&
          (source.relationType !== "started-from" ||
            source.target.title !== "Message")))
    ) {
      throw new TypeError("messaging-origin Thread is missing its safe source");
    }
    return;
  }
  if (current.ref.type === "ticket") {
    const source = relations[0];
    if (
      sourceMessage === null
        ? relations.length !== 0 || !hasRestricted
        : source?.visibility !== "readable" ||
          (sourceMessage
            ? source.relationType !== "started-from" ||
              source.target.ref.id !== sourceMessage.messageID
            : source.relationType !== "implements")
    ) {
      throw new TypeError("Invalid Ticket creation source");
    }
  }
  if (relations.length !== (sourceMessage === null ? 0 : 1)) {
    throw new TypeError(`${current.ref.type} must contain one source relation`);
  }
  if (
    current.ref.type === "decision" &&
    timeline.some(
      (item) =>
        item.activityType !== "decision.proposed" &&
        item.activityType !== "decision.accepted" &&
        item.activityType !== "decision.rejected" &&
        item.activityType !== "decision.superseded",
    )
  ) {
    throw new TypeError("Decision Timeline contains an unexpected item");
  }
  if (
    current.ref.type === "ticket" &&
    timeline.some(
      (item) =>
        item.activityType !== "ticket.created" &&
        item.activityType !== "ticket.component-linked" &&
        item.activityType !== "ticket.component-unlinked" &&
        item.activityType !== "ticket.status-changed" &&
        item.activityType !== "ticket.assignee-changed" &&
        item.activityType !== "ticket.priority-changed" &&
        item.activityType !== "ticket.due-date-changed" &&
        item.activityType !== "ticket.classification-changed" &&
        item.activityType !== "ticket.discussion-linked" &&
        item.activityType !== "ticket.discussion-unlinked",
    )
  ) {
    throw new TypeError("Ticket Timeline contains an unexpected item");
  }
}

function isThreadCurrent(
  current: CollaborationCurrent,
): current is ThreadCurrent {
  return current.ref.type === "thread";
}

function parseVisibleEntity<T extends string>(
  value: unknown,
  path: string,
  expectedType: T,
): VisibleEntity<T>;
function parseVisibleEntity(
  value: unknown,
  path: string,
  expectedType?: string,
): VisibleEntity;
function parseVisibleEntity(
  value: unknown,
  path: string,
  expectedType?: string,
): VisibleEntity {
  const entity = exactRecord(value, path, ["ref", "title"]);
  return {
    ref: parseRef(entity.ref, `${path}.ref`, expectedType),
    title: nonEmptyText(entity.title, `${path}.title`),
  };
}

function parseActor(value: unknown, path: string): UserActor {
  const actor = exactRecord(value, path, ["kind", "id"]);
  if (actor.kind !== "user") {
    throw new TypeError(`${path}.kind is invalid`);
  }
  return { kind: "user", id: scopedID(actor.id, `${path}.id`, "usr_") };
}

function parseRef<T extends string>(
  value: unknown,
  path: string,
  expectedType?: T,
): EntityRef<T> {
  const ref = exactRecord(value, path, ["type", "id"]);
  const type = string(ref.type, `${path}.type`);
  if (expectedType !== undefined && type !== expectedType) {
    throw new TypeError(`${path}.type is invalid`);
  }
  const prefix = entityPrefixes[type];
  if (prefix === undefined) {
    throw new TypeError(`${path}.type is unsupported`);
  }
  return {
    type: type as T,
    id: scopedID(ref.id, `${path}.id`, prefix),
  };
}

async function collaborationFetch(
  path: string,
  init: RequestInit,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new CollaborationRequestError(
      "无法连接到 RadishNexus；保持表单不变后可安全重试。",
      { cause: error },
    );
  }
  if (!response.ok) {
    throw await publicResponseError(response);
  }
  return response;
}

function writeRequest(payload: unknown, signal?: AbortSignal): RequestInit {
  const csrfToken = csrfTokenFromCookie(document.cookie);
  if (csrfToken === null) {
    throw new CollaborationRequestError("安全校验失败，请刷新页面后重试。", {
      code: "csrf_failed",
      status: 403,
    });
  }
  return {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json; charset=utf-8",
      "X-CSRF-Token": csrfToken,
    },
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify(payload),
    signal,
  };
}

async function responseJSON(
  response: Response,
  label: string,
): Promise<unknown> {
  const contentType = response.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw contractError(
      `${label}服务返回了无法识别的响应，请稍后重试。`,
      response.status,
    );
  }
  try {
    return await response.json();
  } catch (error) {
    throw contractError(
      `${label}服务返回了无法解析的响应，请稍后重试。`,
      response.status,
      error,
    );
  }
}

async function publicResponseError(
  response: Response,
): Promise<CollaborationRequestError> {
  let code: string | undefined;
  try {
    const payload = record(await response.json(), "error response");
    const error = record(payload.error, "error response.error");
    code = string(error.code, "error response.error.code");
  } catch {
    code = undefined;
  }
  return new CollaborationRequestError(
    collaborationErrorMessage(response.status, code),
    { code, status: response.status },
  );
}

function collaborationErrorMessage(status: number, code?: string): string {
  if (code === "unauthenticated" || status === 401) {
    return "当前会话已失效，请重新登录。";
  }
  if (code === "csrf_failed") {
    return "安全校验失败，请刷新页面后重试。";
  }
  if (
    code === "invalid_origin" ||
    code === "secure_transport_required" ||
    code === "invalid_proxy_chain"
  ) {
    return "当前站点的安全入口配置无效，请联系实例管理员。";
  }
  if (code === "forbidden" || status === 403) {
    return "当前角色不能执行该协作动作，或已无法读取全部 evidence。";
  }
  if (code === "not_found" || status === 404) {
    return "该协作对象不存在，或你已没有读取它的权限。";
  }
  if (code === "conflict" || status === 409) {
    return "该操作与当前状态或此前重试内容冲突，请重新读取后确认。";
  }
  if (code === "invalid" || status === 400 || status === 413) {
    return "请求内容不符合当前协作契约，请检查后重试。";
  }
  return "协作服务暂不可用，请稍后重试。";
}

function requireLocation(
  workspaceID: string,
  entityType: CollaborationEntityType,
  entityID: string,
): void {
  if (
    !validPathID(workspaceID, "wrk_") ||
    !validEntityID(entityType, entityID)
  ) {
    throw new CollaborationRequestError("协作对象地址无效，无法继续。", {
      code: "invalid",
      status: 400,
    });
  }
}

function requireOperation(
  operationID: string,
  value: string,
  label: string,
): void {
  if (!validOperationID(operationID)) {
    throw new CollaborationRequestError("操作标识无效，请刷新页面后重试。", {
      code: "invalid",
      status: 400,
    });
  }
  requireText(value, label);
}

function requireText(value: string, label: string): void {
  if (!validText(value)) {
    throw new CollaborationRequestError(`${label}不能为空或包含无效字符。`, {
      code: "invalid",
      status: 400,
    });
  }
}

function validEntityID(type: CollaborationEntityType, id: string): boolean {
  return validPathID(id, entityPrefixes[type] ?? "");
}

function validOperationID(value: string): boolean {
  return (
    value.length >= 1 && value.length <= 128 && /^[\x21-\x7e]+$/u.test(value)
  );
}

function validText(value: string): boolean {
  return value.trim() !== "" && !value.includes("\0") && wellFormed(value);
}

// Match Go strings.TrimSpace, including U+0085 and excluding U+FEFF.
function trimRejectionReason(value: string): string {
  return value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
}

export function validRejectionReason(value: string): boolean {
  return (
    trimRejectionReason(value) !== "" &&
    !value.includes("\0") &&
    wellFormed(value) &&
    new TextEncoder().encode(value).length <= 32768
  );
}

function wellFormed(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return false;
      }
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function validPathID(value: string, prefix: string): boolean {
  if (
    prefix === "" ||
    value.length <= prefix.length ||
    value.length > 128 ||
    !value.startsWith(prefix)
  ) {
    return false;
  }
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (
      codePoint <= 0x20 ||
      codePoint > 0x7f ||
      character === "/" ||
      character === "?" ||
      character === "#"
    ) {
      return false;
    }
  }
  return true;
}

function scopedID(value: unknown, path: string, prefix: string): string {
  const id = string(value, path);
  if (!validPathID(id, prefix)) {
    throw new TypeError(`${path} is invalid`);
  }
  return id;
}

function compareTimestamps(a: string, b: string): number {
  const instant = (v: string) =>
    BigInt(Date.parse(v)) * 1000000n +
    BigInt(
      (
        (/\.(\d+)(?:Z|[+-]\d\d:\d\d)$/u.exec(v)?.[1] ?? "").slice(3) + "000000"
      ).slice(0, 6),
    );
  const x = instant(a),
    y = instant(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
function timestamp(value: unknown, path: string): string {
  const result = string(value, path);
  if (
    !/^\d{4}-\d{2}-\d{2}T.*Z$/u.test(result) ||
    Number.isNaN(Date.parse(result))
  ) {
    throw new TypeError(`${path} is not a UTC RFC 3339 timestamp`);
  }
  return result;
}

function nullableTimestamp(value: unknown, path: string): string | null {
  return value === null ? null : timestamp(value, path);
}

function nullableText(value: unknown, path: string): string | null {
  return value === null ? null : nonEmptyText(value, path);
}

function nonEmptyText(value: unknown, path: string): string {
  const result = string(value, path);
  if (!validText(result)) {
    throw new TypeError(`${path} must be valid non-empty text`);
  }
  return result;
}

function exactRecord(
  value: unknown,
  path: string,
  keys: readonly string[],
): Record<string, unknown> {
  const result = record(value, path);
  exactKeys(result, path, keys);
  return result;
}

function exactKeys(
  value: Record<string, unknown>,
  path: string,
  keys: readonly string[],
): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    throw new TypeError(`${path} contains unexpected or missing fields`);
  }
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`${path} must be an array`);
  }
  return value;
}

function string(value: unknown, path: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`${path} must be a string`);
  }
  return value;
}

function contractError(
  message: string,
  status?: number,
  cause?: unknown,
): CollaborationRequestError {
  return new CollaborationRequestError(message, { status, cause });
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}
