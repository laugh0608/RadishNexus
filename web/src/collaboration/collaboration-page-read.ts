import { AuthRequestError } from "../auth/api";
import { configurationClient } from "../workspace/configuration-api";
import {
  CollaborationRequestError,
  type CollaborationClient,
  type CollaborationEntityType,
} from "./api";

export interface DecisionRevocations {
  decision: boolean;
  ticketCreation: boolean;
}

export async function readCollaborationPage(
  client: CollaborationClient,
  workspaceID: string,
  entityType: CollaborationEntityType,
  entityID: string,
  signal: AbortSignal,
  onDecisionAccess: (revoked: DecisionRevocations) => void,
) {
  const view = await client.loadView(
    workspaceID,
    entityType,
    entityID,
    signal,
    entityType === "ticket" ? "ticket-page" : "summary",
  );
  if (entityType === "thread") return { view, identity: null };

  // Only the authorized detail identifies the project, including on direct entry.
  signal.throwIfAborted();
  // Apply known revocations even if the following project read fails.
  if (entityType === "decision") {
    onDecisionAccess({
      decision: view.capabilities?.retryDecision !== true,
      ticketCreation: view.capabilities?.retryTicketCreation !== true,
    });
  }
  const projectID = view.current.project.id;
  try {
    const project = await configurationClient.read(
      workspaceID,
      "project",
      projectID,
      signal,
    );
    if (project.kind !== "project" || project.id !== projectID)
      throw new CollaborationRequestError("所属项目与返回的配置不一致。");
    return { view, identity: { entityType, project } };
  } catch (error) {
    if (!(error instanceof AuthRequestError)) throw error;
    const { status, code } = error;
    throw new CollaborationRequestError(
      status === 403 || status === 404
        ? "当前无法访问所属项目。"
        : "无法读取所属项目，请重试。",
      { status, code, cause: error },
    );
  }
}
