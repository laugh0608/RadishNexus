import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { ciRunTraceClient } from "../nexus-view/ci-run-trace-api";
import { mockPageProject, ticket } from "./collaboration-page";
import {
  deliveryConfigurationClient,
  type DeliveryObject,
} from "../workspace/delivery-configuration-api";
import { CollaborationPage } from "../collaboration/CollaborationPage";
import { browserCollaborationClient } from "../collaboration/api";
import { executionClient } from "../collaboration/execution-api";
import { ticketAssignmentClient } from "../collaboration/ticket-assignee-api";
import { ticketClassificationClient } from "../collaboration/ticket-classification-api";
import { ticketComponentClient } from "../collaboration/ticket-component-api";
import { ticketDueDateClient } from "../collaboration/ticket-due-date-api";
import { ticketPriorityClient } from "../collaboration/ticket-priority-api";

export function component(key: string): DeliveryObject {
  return {
    id: "cmp_" + key,
    kind: "component",
    key,
    name: "模块 " + key,
    category: "service",
    status: "active",
    ownerTeamID: null,
    canManage: false,
    canGrant: false,
    canRevoke: false,
    canLinkRepository: false,
  };
}
export const candidate = component("billing");
export function relations(canWrite = true) {
  return {
    canLink: canWrite,
    items: ["api", "worker"].map((key) => ({
      id: "cmp_" + key,
      target: component(key),
      linkID: "lnk_" + key,
      canUnlink: canWrite,
    })),
    nextCursor: null,
  };
}
export async function openTicket(
  builds?: Awaited<ReturnType<typeof ciRunTraceClient.ticketRuns>>,
) {
  mockPageProject();
  const empty = { items: [], nextCursor: null };
  const readOnly = { revision: 1, statusRevision: 1 };
  vi.spyOn(ticketAssignmentClient, "read").mockResolvedValue({
    ...readOnly,
    assignee: null,
    canAssign: false,
    projectRevision: "1",
  });
  vi.spyOn(ticketPriorityClient, "read").mockResolvedValue({
    ...readOnly,
    priority: "unset",
    canSetPriority: false,
  });
  vi.spyOn(ticketDueDateClient, "read").mockResolvedValue({
    ...readOnly,
    dueDate: null,
    canSetDueDate: false,
  });
  vi.spyOn(ticketClassificationClient, "read").mockResolvedValue({
    revision: 1,
    ticketType: "unset",
    labels: [],
    canSet: false,
  });
  vi.spyOn(executionClient, "list").mockResolvedValue({
    ...empty,
    canWrite: false,
  });
  const ticketRuns = vi.spyOn(ciRunTraceClient, "ticketRuns").mockResolvedValue(
    builds ?? {
      ...empty,
      canLink: true,
    },
  );
  const loadView = vi.fn().mockResolvedValue(ticket);
  const client = {
    ...browserCollaborationClient,
    loadView,
    loadRelations: vi.fn().mockResolvedValue(empty),
    loadTicketTimeline: vi.fn().mockResolvedValue(empty),
  };
  const candidates = vi
    .spyOn(deliveryConfigurationClient, "list")
    .mockResolvedValue({
      items: [candidate],
      nextCursor: "more-components",
    });
  const components = vi
    .spyOn(ticketComponentClient, "components")
    .mockResolvedValue(relations());
  const link = vi
    .spyOn(ticketComponentClient, "link")
    .mockResolvedValue("lnk_billing");
  const unlink = vi
    .spyOn(ticketComponentClient, "unlink")
    .mockResolvedValue("lnk_api");
  const expired = vi.fn();
  render(
    <CollaborationPage
      workspaceID="wrk_main"
      entityType="ticket"
      entityID={ticket.current.ref.id}
      client={client}
      onSessionExpired={expired}
    />,
  );
  await screen.findByLabelText("选择组件");
  return {
    ticketRuns,
    loadView,
    candidates,
    components,
    link,
    unlink,
    expired,
  };
}
