import { vi } from "vitest";
import type {
  CollaborationView,
  TicketCurrent,
  ThreadCurrent,
  DecisionCurrent,
} from "../collaboration/api";
import {
  configurationClient,
  type ProjectConfiguration,
} from "../workspace/configuration-api";

export function pageProject(id: string, key: string): ProjectConfiguration {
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

export function mockPageProject() {
  const read = vi
    .spyOn(configurationClient, "read")
    .mockImplementation(async (_, _kind, id) => pageProject(id, "MAIN"));
  return () => read.mockRestore();
}

const now = "2026-09-02T03:04:05Z";

export const thread: ThreadCurrent = {
  ref: { type: "thread", id: "thr_source" },
  project: { type: "project", id: "prj_main" },
  originChannel: {
    ref: { type: "channel", id: "chn_main" },
    title: "Project Channel",
  },
  title: "Choose the collaboration boundary",
  visibility: "restricted",
  createdBy: { kind: "user", id: "usr_contributor" },
  createdAt: now,
  updatedAt: now,
};

export const threadView: CollaborationView<ThreadCurrent> = {
  current: thread,
  relations: [
    {
      visibility: "readable",
      direction: "outgoing",
      relationType: "started-from",
      target: {
        ref: { type: "message", id: "msg_source" },
        title: "Message",
      },
    },
  ],
  timeline: [],
};

export const ticket: CollaborationView<TicketCurrent> = {
  current: {
    ref: { type: "ticket", id: "tkt_one" },
    project: { type: "project", id: "prj_main" },
    createdBy: { kind: "user", id: "usr_contributor" },
    title: "来源工单",
    status: "open",
    statusRevision: 1,
    createdAt: now,
    updatedAt: now,
  },
  capabilities: { changeStatus: false, createDocument: true },
  relations: [],
  timeline: [],
};

export const proposedDecision: DecisionCurrent = {
  decisionRevision: 1,
  ref: { type: "decision", id: "dec_choice" },
  project: { type: "project", id: "prj_main" },
  question: "Adopt the collaboration boundary?",
  status: "proposed",
  outcome: null,
  rationale: null,
  rejectionReason: null,
  proposer: { kind: "user", id: "usr_contributor" },
  deciders: [],
  decidedAt: null,
  createdAt: now,
  updatedAt: now,
};

export const acceptedDecision: DecisionCurrent = {
  ...proposedDecision,
  status: "accepted",
  decisionRevision: 2,
  outcome: "Use the Session boundary.",
  rationale: "It preserves current authority.",
  deciders: [{ kind: "user", id: "usr_decider" }],
  decidedAt: now,
};

export const decisionView: CollaborationView<DecisionCurrent> = {
  current: proposedDecision,
  capabilities: {
    accept: true,
    reject: true,
    createTicket: false,
    supersede: false,
    retryDecision: true,
    review: false,
    retryTicketCreation: false,
  },
  relations: [{ visibility: "restricted" }],
  timeline: [],
};
