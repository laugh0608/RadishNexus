import { vi } from "vitest";
import type { CollaborationView, TicketCurrent } from "../collaboration/api";
import type { ProjectConfiguration } from "../workspace/configuration-api";
import { projectTicketsClient } from "../workspace/project-tickets-api";

export function ticketProject(id: string, key: string): ProjectConfiguration {
  return {
    kind: "project",
    id,
    name: "服务改造",
    key,
    status: "active",
    visibility: "restricted",
    canManage: false,
  };
}

export function mockTicketProject() {
  const read = vi
    .spyOn(projectTicketsClient, "project")
    .mockImplementation(async (_, id) => ticketProject(id, "MAIN"));
  return () => read.mockRestore();
}

export const ticket: CollaborationView<TicketCurrent> = {
  current: {
    ref: { type: "ticket", id: "tkt_one" },
    project: { type: "project", id: "prj_main" },
    createdBy: { kind: "user", id: "usr_contributor" },
    title: "来源工单",
    status: "open",
    statusRevision: 1,
    createdAt: "2026-09-02T03:04:05Z",
    updatedAt: "2026-09-02T03:04:05Z",
  },
  capabilities: { changeStatus: false, createDocument: true },
  relations: [],
  timeline: [],
};
