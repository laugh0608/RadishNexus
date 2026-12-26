import { AuthRequestError } from "../auth/api";
import { configurationClient } from "../workspace/configuration-api";

export type ChannelIdentity = Awaited<ReturnType<typeof readChannelIdentity>>;

export async function readChannelIdentity(
  workspaceID: string,
  channelID: string,
  signal: AbortSignal,
) {
  const channel = await configurationClient.read(
    workspaceID,
    "channel",
    channelID,
    signal,
  );
  signal.throwIfAborted();
  if (channel.kind !== "channel" || channel.id !== channelID)
    throw new AuthRequestError("频道配置与当前频道不一致，请重新读取。");
  const project = await configurationClient.read(
    workspaceID,
    "project",
    channel.projectID,
    signal,
  );
  if (project.kind !== "project" || project.id !== channel.projectID)
    throw new AuthRequestError("项目配置与频道所属项目不一致，请重新读取。");
  return { channel, project };
}
