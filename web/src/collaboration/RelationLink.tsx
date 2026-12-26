import { channelPagePath } from "../channel/api";
import { documentPath } from "../document/api";
import { collaborationPagePath, type CollaborationRelation } from "./api";
import { executionMessageLink } from "./execution-api";
import { componentPagePath } from "./ticket-component-api";

export function RelationLink({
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
        ? `打开关联组件 ${relation.target.title} · ${target.id}`
        : target.type === "document"
          ? "打开关联文档"
          : relation.direction === "incoming"
            ? "打开后续对象"
            : "打开来源对象"}
    </a>
  );
}
