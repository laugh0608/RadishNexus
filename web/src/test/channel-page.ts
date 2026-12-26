import { vi } from "vitest";
import { configurationClient } from "../workspace/configuration-api";
import { pageProject } from "./collaboration-page";

export function channelIdentity(id = "chn_main") {
  return {
    channel: {
      kind: "channel",
      id,
      name: "验收",
      status: "active",
      visibility: "project",
      projectID: "prj_west",
      canManage: false,
    },
    project: pageProject("prj_west", "west"),
  } as const;
}

export function mockChannelIdentity() {
  const read = vi
    .spyOn(configurationClient, "read")
    .mockImplementation(async (_, kind, id) => channelIdentity(id)[kind]);
  return () => read.mockRestore();
}
