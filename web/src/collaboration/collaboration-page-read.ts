import { AuthRequestError } from "../auth/api";
import { projectTicketsClient } from "../workspace/project-tickets-api";
import {
  CollaborationRequestError,
  type CollaborationClient,
  type CollaborationEntityType,
} from "./api";

export async function readCollaborationPage(
  client: CollaborationClient,
  workspaceID: string,
  entityType: CollaborationEntityType,
  entityID: string,
  signal: AbortSignal,
) {
  const view = await client.loadView(
    workspaceID,
    entityType,
    entityID,
    signal,
    entityType === "ticket" ? "ticket-page" : "summary",
  );
  if (entityType !== "ticket") return { view, ticketProject: null };

  // Only the authorized ticket identifies the project, including on direct entry.
  signal.throwIfAborted();
  const projectID = view.current.project.id;
  try {
    const ticketProject = await projectTicketsClient.project(
      workspaceID,
      projectID,
      signal,
    );
    if (ticketProject.kind !== "project" || ticketProject.id !== projectID)
      throw new CollaborationRequestError("工单所属项目与返回的配置不一致。");
    return { view, ticketProject };
  } catch (error) {
    if (!(error instanceof AuthRequestError)) throw error;
    const { status, code } = error;
    throw new CollaborationRequestError(
      status === 403 || status === 404
        ? "当前无法访问工单所属项目。"
        : "无法读取工单所属项目，请重试。",
      { status, code, cause: error },
    );
  }
}
