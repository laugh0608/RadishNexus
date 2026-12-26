import { AuthRequestError, csrfTokenFromCookie } from "../auth/api";
import { object, requireID } from "../workspace/api";
import {
  parsePage,
  query,
  request,
  text,
} from "../workspace/configuration-api";

export type InitiativeStatus =
  "proposed" | "planned" | "active" | "completed" | "canceled";
export type InitiativeHealth = "on-track" | "at-risk" | "off-track" | "unknown";

export interface Initiative {
  id: string;
  title: string;
  summary: string;
  desiredOutcome: string | null;
  ownerUserID: string | null;
  ownerTeamID: string | null;
  status: InitiativeStatus;
  health: InitiativeHealth;
  startAt: string | null;
  targetAt: string | null;
  completedAt: string | null;
  revision?: number;
  canManage?: boolean;
}

export type InitiativeDetail = Initiative & {
  revision: number;
  canManage: boolean;
};

export interface InitiativeInput {
  title: string;
  summary: string;
  desiredOutcome: string | null;
  ownerUserID: string | null;
  ownerTeamID: string | null;
  status: InitiativeStatus;
  health: InitiativeHealth;
  startAt: string | null;
  targetAt: string | null;
  completedAt: string | null;
}

export const initiativeStatusLabels: Record<InitiativeStatus, string> = {
  proposed: "提议",
  planned: "已计划",
  active: "进行中",
  completed: "已完成",
  canceled: "已取消",
};
export const initiativeHealthLabels: Record<InitiativeHealth, string> = {
  "on-track": "按计划",
  "at-risk": "有风险",
  "off-track": "偏离计划",
  unknown: "未知",
};

const invalid = () =>
  new AuthRequestError(
    "Initiative 服务响应不符合当前契约，请刷新或联系管理员。",
  );
function optionalText(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || value.includes("\0")) throw invalid();
  return value;
}
function optionalID(value: unknown, prefix: string): string | null {
  return value === null ? null : requireID(value, prefix);
}
function optionalTime(value: unknown): string | null {
  if (value === null) return null;
  const result = text(value);
  if (Number.isNaN(Date.parse(result))) throw invalid();
  return result;
}
function parseInitiative(value: unknown, detail: boolean): Initiative {
  const keys = [
    "ref",
    "title",
    "summary",
    "desired_outcome",
    "owner_user_id",
    "owner_team_id",
    "status",
    "health",
    "start_at",
    "target_at",
    "completed_at",
    ...(detail ? ["revision", "capabilities"] : []),
  ];
  const row = object(value, keys);
  const ref = object(row.ref, ["type", "id"]);
  if (ref.type !== "initiative") throw invalid();
  if (
    typeof row.status !== "string" ||
    typeof row.health !== "string" ||
    !Object.hasOwn(initiativeStatusLabels, row.status) ||
    !Object.hasOwn(initiativeHealthLabels, row.health)
  )
    throw invalid();
  const capabilities = detail ? object(row.capabilities, ["manage"]) : null;
  if (capabilities && typeof capabilities.manage !== "boolean") throw invalid();
  const status = row.status as InitiativeStatus;
  const completedAt = optionalTime(row.completed_at);
  if ((status === "completed") !== (completedAt !== null)) throw invalid();
  return {
    id: requireID(ref.id, "ini_"),
    title: text(row.title),
    summary: optionalText(row.summary) ?? "",
    desiredOutcome: optionalText(row.desired_outcome),
    ownerUserID: optionalID(row.owner_user_id, "usr_"),
    ownerTeamID: optionalID(row.owner_team_id, "tem_"),
    status,
    health: row.health as InitiativeHealth,
    startAt: optionalTime(row.start_at),
    targetAt: optionalTime(row.target_at),
    completedAt,
    revision: typeof row.revision === "number" ? row.revision : undefined,
    canManage: capabilities ? (capabilities.manage as boolean) : undefined,
  };
}

function parseDetail(value: unknown, expectedID?: string): InitiativeDetail {
  const item = parseInitiative(value, true);
  if (
    (expectedID !== undefined && item.id !== expectedID) ||
    item.revision === undefined ||
    !Number.isSafeInteger(item.revision) ||
    item.revision < 1 ||
    item.canManage === undefined
  )
    throw invalid();
  return { ...item, revision: item.revision, canManage: item.canManage };
}

function write(
  workspaceID: string,
  suffix: string,
  method: "POST" | "PATCH",
  body: Record<string, unknown>,
) {
  if (!csrfTokenFromCookie(document.cookie))
    throw new AuthRequestError("安全校验失败，请核对登录状态后重试。", {
      status: 403,
      code: "csrf_failed",
    });
  return request(workspaceID, suffix, method, body);
}

export function initiativePath(workspaceID: string) {
  requireID(workspaceID, "wrk_");
  return `/workspaces/${encodeURIComponent(workspaceID)}/initiatives`;
}
export function initiativePagePath(workspaceID: string, initiativeID: string) {
  requireID(workspaceID, "wrk_");
  requireID(initiativeID, "ini_");
  return `${initiativePath(workspaceID)}/${encodeURIComponent(initiativeID)}`;
}
export function initiativeLocation(pathname: string) {
  const detail = /^\/workspaces\/([^/]+)\/initiatives\/([^/]+)\/?$/u.exec(
    pathname,
  );
  if (detail) {
    try {
      return {
        workspaceID: requireID(decodeURIComponent(detail[1]!), "wrk_"),
        initiativeID: requireID(decodeURIComponent(detail[2]!), "ini_"),
      };
    } catch {
      return null;
    }
  }
  const list = /^\/workspaces\/([^/]+)\/initiatives\/?$/u.exec(pathname);
  if (!list) return null;
  try {
    return {
      workspaceID: requireID(decodeURIComponent(list[1]!), "wrk_"),
      initiativeID: null,
    };
  } catch {
    return null;
  }
}

export const initiativeClient = {
  async list(workspaceID: string, after?: string, signal?: AbortSignal) {
    return parsePage<Initiative>(
      await request(
        workspaceID,
        `/initiatives${query(after)}`,
        "GET",
        undefined,
        signal,
      ),
      (value) => parseInitiative(value, false),
      after,
    );
  },
  async read(workspaceID: string, initiativeID: string, signal?: AbortSignal) {
    requireID(initiativeID, "ini_");
    return parseDetail(
      await request(
        workspaceID,
        `/initiatives/${encodeURIComponent(initiativeID)}`,
        "GET",
        undefined,
        signal,
      ),
      initiativeID,
    );
  },
  async create(
    workspaceID: string,
    input: InitiativeInput & { client_operation_id: string },
  ) {
    return parseDetail(
      await write(workspaceID, "/initiatives", "POST", serialize(input)),
    );
  },
  async update(
    workspaceID: string,
    initiativeID: string,
    revision: number,
    input: InitiativeInput & { client_operation_id: string },
  ) {
    requireID(initiativeID, "ini_");
    return parseDetail(
      await write(
        workspaceID,
        `/initiatives/${encodeURIComponent(initiativeID)}`,
        "PATCH",
        serialize({ ...input, base_revision: revision }),
      ),
      initiativeID,
    );
  },
  async status(
    workspaceID: string,
    initiativeID: string,
    revision: number,
    status: InitiativeStatus,
    clientOperationID: string,
  ) {
    requireID(initiativeID, "ini_");
    return parseDetail(
      await write(
        workspaceID,
        `/initiatives/${encodeURIComponent(initiativeID)}/status`,
        "POST",
        {
          client_operation_id: clientOperationID,
          base_revision: revision,
          status,
        },
      ),
      initiativeID,
    );
  },
};
function serialize(
  input: InitiativeInput & {
    client_operation_id: string;
    base_revision?: number;
  },
) {
  return {
    client_operation_id: input.client_operation_id,
    ...(input.base_revision === undefined
      ? {}
      : { base_revision: input.base_revision }),
    title: input.title,
    summary: input.summary,
    desired_outcome: input.desiredOutcome,
    owner_user_id: input.ownerUserID,
    owner_team_id: input.ownerTeamID,
    status: input.status,
    health: input.health,
    start_at: input.startAt,
    target_at: input.targetAt,
    completed_at: input.completedAt,
  };
}
export type InitiativeClient = typeof initiativeClient;
