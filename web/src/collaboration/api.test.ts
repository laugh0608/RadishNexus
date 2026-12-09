import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CollaborationRequestError,
  browserCollaborationClient,
  collaborationLocation,
  collaborationPagePath,
  parseCollaborationView,
} from "./api";

const csrfToken = "c".repeat(43);
const now = "2026-09-02T03:04:05.123Z";

const threadCurrent = {
  ref: { type: "thread", id: "thr_source" },
  project: { type: "project", id: "prj_main" },
  origin_channel: {
    ref: { type: "channel", id: "chn_main" },
    title: "Project Channel",
  },
  title: "Choose the collaboration boundary",
  visibility: "restricted",
  created_by: { kind: "user", id: "usr_contributor" },
  created_at: now,
  updated_at: now,
};

const proposedDecision = {
  decision_revision: 1,
  ref: { type: "decision", id: "dec_choice" },
  project: { type: "project", id: "prj_main" },
  question: "Adopt the collaboration boundary?",
  status: "proposed",
  outcome: null,
  rationale: null,
  rejection_reason: null,
  proposer: { kind: "user", id: "usr_contributor" },
  deciders: [],
  decided_at: null,
  created_at: now,
  updated_at: now,
};

const acceptedDecision = {
  ...proposedDecision,
  status: "accepted",
  decision_revision: 2,
  outcome: "Use the Session boundary.",
  rationale: "It preserves current authority.",
  deciders: [{ kind: "user", id: "usr_decider" }],
  decided_at: now,
};

const rejectedDecision = {
  ...proposedDecision,
  status: "rejected",
  decision_revision: 2,
  rejection_reason: "Reason",
  deciders: [{ kind: "user", id: "usr_decider" }],
  decided_at: now,
};

const ticketCurrent = {
  ref: { type: "ticket", id: "tkt_work" },
  project: { type: "project", id: "prj_main" },
  title: "Implement collaboration UI",
  status: "open",
  status_revision: 1,
  created_by: { kind: "user", id: "usr_contributor" },
  created_at: now,
  updated_at: now,
};

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "cookie");
});

describe("Collaboration API adapter", () => {
  it("recognizes only canonical collaboration page locations", () => {
    expect(
      collaborationLocation("/workspaces/wrk_main/threads/thr_source"),
    ).toEqual({
      workspaceID: "wrk_main",
      entityType: "thread",
      entityID: "thr_source",
    });
    expect(
      collaborationLocation("/workspaces/wrk_main/decisions/dec_choice/"),
    ).toEqual({
      workspaceID: "wrk_main",
      entityType: "decision",
      entityID: "dec_choice",
    });
    expect(
      collaborationLocation("/workspaces/wrk_main/threads/not-a-thread"),
    ).toBeNull();
    expect(
      collaborationLocation(
        "/workspaces/wrk_main/decisions/dec_choice/settings",
      ),
    ).toBeNull();
    expect(collaborationPagePath("wrk_main", "ticket", "tkt_work")).toBe(
      "/workspaces/wrk_main/tickets/tkt_work",
    );
    expect(collaborationPagePath("wrong", "ticket", "tkt_work")).toBeNull();
  });

  it("accepts exactly one opaque source for a channel-origin Thread", () => {
    const restricted = { visibility: "restricted" };
    const parse = (relations: unknown[], current: unknown = threadCurrent) =>
      parseCollaborationView(
        { data: { current, relations, timeline: [] } },
        "thread",
        "thr_source",
      );
    expect(parse([restricted]).relations).toEqual([restricted]);
    for (const relations of [
      [],
      [restricted, restricted],
      [{ ...restricted, target: { type: "message", id: "msg_secret" } }],
    ]) {
      expect(() => parse(relations)).toThrow();
    }
    expect(() =>
      parse([restricted], { ...threadCurrent, origin_channel: null }),
    ).toThrow();
  });

  it("loads a messaging-origin Thread without accepting Message body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        data: {
          current: threadCurrent,
          relations: [
            {
              visibility: "readable",
              direction: "outgoing",
              relation_type: "started-from",
              target: {
                ref: { type: "message", id: "msg_source" },
                title: "Message",
              },
            },
          ],
          timeline: [],
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const view = await browserCollaborationClient.loadView(
      "wrk_main",
      "thread",
      "thr_source",
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/workspaces/wrk_main/threads/thr_source/nexus-view",
      expect.objectContaining({
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      }),
    );
    expect(view.current).toMatchObject({
      ref: { type: "thread", id: "thr_source" },
      originChannel: { title: "Project Channel" },
    });
    expect(JSON.stringify(view)).not.toMatch(/body|client_operation|receipt/iu);
  });

  it("proposes a Decision with CSRF and distinguishes creation from retry", async () => {
    setCSRFCookie();
    const payload = {
      data: {
        decision: proposedDecision,
        source_thread: { type: "thread", id: "thr_source" },
      },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(payload, 201))
      .mockResolvedValueOnce(jsonResponse(payload, 200));
    vi.stubGlobal("fetch", fetchMock);
    const input = {
      clientOperationID: "web:stable-proposal",
      question: "Adopt the collaboration boundary?",
    };

    const created = await browserCollaborationClient.proposeDecision(
      "wrk_main",
      "thr_source",
      input,
    );
    const retried = await browserCollaborationClient.proposeDecision(
      "wrk_main",
      "thr_source",
      input,
    );

    expect(created.created).toBe(true);
    expect(retried.created).toBe(false);
    expect(created.decision.ref.id).toBe("dec_choice");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/workspaces/wrk_main/threads/thr_source/decisions",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: expect.objectContaining({ "X-CSRF-Token": csrfToken }),
        body: JSON.stringify({
          client_operation_id: "web:stable-proposal",
          question: "Adopt the collaboration boundary?",
        }),
      }),
    );
  });

  it("requires explicit acceptance and creates a structured Ticket", async () => {
    setCSRFCookie();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: acceptedDecision }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            data: {
              ticket: ticketCurrent,
              source_decision: { type: "decision", id: "dec_choice" },
            },
          },
          201,
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      browserCollaborationClient.acceptDecision("wrk_main", "dec_choice", {
        clientOperationID: "web:accept",
        outcome: "Use the Session boundary.",
        rationale: "It preserves current authority.",
        confirmed: false as true,
      }),
    ).rejects.toMatchObject({ code: "invalid", status: 400 });

    const decision = await browserCollaborationClient.acceptDecision(
      "wrk_main",
      "dec_choice",
      {
        clientOperationID: "web:accept",
        outcome: "Use the Session boundary.",
        rationale: "It preserves current authority.",
        confirmed: true,
      },
    );
    const ticket = await browserCollaborationClient.createTicket(
      "wrk_main",
      "dec_choice",
      {
        clientOperationID: "web:ticket",
        title: "Implement collaboration UI",
      },
    );

    expect(decision.status).toBe("accepted");
    expect(ticket).toMatchObject({
      created: true,
      ticket: { ref: { id: "tkt_work" } },
      sourceDecision: { id: "dec_choice" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed reasons locally and preserves normalized rejection retries", async () => {
    setCSRFCookie();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const reason of [
      "",
      " \n\u0085",
      "bad\0",
      "bad\ud800",
      "bad\udc00",
      "x".repeat(32769),
    ]) {
      await expect(
        browserCollaborationClient.rejectDecision("wrk_main", "dec_choice", {
          clientOperationID: "web:reject",
          rejectionReason: reason,
          confirmed: true,
        }),
      ).rejects.toMatchObject({ code: "invalid", status: 400 });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    for (const [raw, normalized] of [
      ["\u0085 Reason 🥕 \u0085", "Reason 🥕"],
      ["\ufeff", "\ufeff"],
    ]) {
      fetchMock.mockResolvedValueOnce(
        jsonResponse({
          data: { ...rejectedDecision, rejection_reason: normalized },
        }),
      );
      const result = await browserCollaborationClient.rejectDecision(
        "wrk_main",
        "dec_choice",
        {
          clientOperationID: "web:reject",
          rejectionReason: raw,
          confirmed: true,
        },
      );
      expect(result.rejectionReason).toBe(normalized);
      expect(JSON.parse(fetchMock.mock.lastCall![1].body)).toEqual({
        client_operation_id: "web:reject",
        rejection_reason: raw,
        confirmed: true,
      });
    }
  });

  it("reads rejected Decisions with opaque evidence and rejects incompatible capabilities", () => {
    const parse = (current: unknown, capabilities: unknown) =>
      parseCollaborationView(
        {
          data: {
            current,
            capabilities,
            relations: [{ visibility: "restricted" }],
            timeline: [],
          },
        },
        "decision",
        "dec_choice",
      );
    const capabilities = {
      accept: false,
      reject: false,
      create_ticket: false,
      supersede: false,
      retry_decision: false,
      review: false,
      retry_ticket_creation: false,
    };
    expect(parse(rejectedDecision, capabilities).current).toMatchObject({
      status: "rejected",
      decisionRevision: 2,
      rejectionReason: "Reason",
    });
    for (const invalid of [
      { ...rejectedDecision, rejection_reason: null },
      { ...rejectedDecision, rejection_reason: "bad\ud800" },
      { ...rejectedDecision, outcome: "Cannot accept too" },
      { ...rejectedDecision, status: "superseded" },
      { ...rejectedDecision, deciders: [] },
    ])
      expect(() => parse(invalid, capabilities)).toThrow();
    for (const invalid of [
      { ...capabilities, accept: true, reject: true },
      { ...capabilities, create_ticket: true },
      { accept: false, reject: false },
    ])
      expect(() => parse(rejectedDecision, invalid)).toThrow();
  });

  it("preserves microsecond supersession history and independent replay capabilities", () => {
    const current = {
      ...acceptedDecision,
      status: "superseded",
      decision_revision: 3,
      updated_at: "2026-09-02T03:04:05.123001Z",
    };
    const capabilities = {
      accept: false,
      reject: false,
      create_ticket: false,
      supersede: false,
      retry_decision: true,
      review: false,
      retry_ticket_creation: true,
    };
    const relation = {
      visibility: "readable",
      direction: "incoming",
      relation_type: "supersedes",
      target: {
        ref: { type: "decision", id: "dec_new" },
        title: "New conclusion",
      },
      supersession: {
        reason: "Reviewed replacement",
        actor: { kind: "user", id: "usr_decider" },
        occurred_at: current.updated_at,
      },
    };
    const timeline = {
      id: "evt_supersession",
      activity_type: "decision.superseded",
      actor: { kind: "user", id: "usr_decider" },
      occurred_at: current.updated_at,
      subjects: [{ visibility: "restricted" }],
      supersession: { side: "superseded", from_revision: 2, to_revision: 3 },
    };
    const parse = (
      item: unknown,
      caps = capabilities,
      event: unknown = timeline,
    ) =>
      parseCollaborationView(
        {
          data: {
            current: item,
            capabilities: caps,
            relations: [{ visibility: "restricted" }, relation],
            timeline: [event],
          },
        },
        "decision",
        "dec_choice",
      );
    expect(parse(current)).toMatchObject({
      current: {
        status: "superseded",
        decisionRevision: 3,
        outcome: acceptedDecision.outcome,
      },
      capabilities: { retryDecision: true, retryTicketCreation: true },
      timeline: [
        {
          supersession: { side: "superseded", fromRevision: 2, toRevision: 3 },
        },
      ],
    });
    expect(() => parse({ ...current, updated_at: now })).toThrow();
    expect(() =>
      parse(current, { ...capabilities, create_ticket: true }),
    ).toThrow();
    expect(() =>
      parse(current, capabilities, {
        ...timeline,
        supersession: { side: "superseded", from_revision: 2, to_revision: 4 },
      }),
    ).toThrow();
    // Legacy proposed objects may have a later valid updated_at without a decision.
    expect(
      parseCollaborationView(
        {
          data: {
            current: { ...proposedDecision, updated_at: current.updated_at },
            capabilities: {
              accept: false,
              reject: false,
              create_ticket: false,
              supersede: false,
              retry_decision: false,
              review: false,
              retry_ticket_creation: false,
            },
            relations: [{ visibility: "restricted" }],
            timeline: [],
          },
        },
        "decision",
        "dec_choice",
      ).current,
    ).toMatchObject({ decisionRevision: 1 });
  });

  it("sends the exact paired operation and rejects a mismatched supersession receipt", async () => {
    setCSRFCookie();
    const input = {
      clientOperationID: "web:supersession",
      replacementDecisionID: "dec_new",
      baseDecisionRevision: 2,
      baseReplacementRevision: 2,
      supersessionReason: "  Reviewed replacement  ",
      confirmed: true as const,
    };
    const data = {
      superseded: { type: "decision", id: "dec_choice" },
      replacement: { type: "decision", id: "dec_new" },
      relation: { type: "entity-link", id: "lnk_supersession" },
      supersession_reason: "Reviewed replacement",
      from_revision: 2,
      to_revision: 3,
      replacement_from_revision: 2,
      replacement_to_revision: 3,
      occurred_at: now,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data }))
      .mockResolvedValueOnce(
        jsonResponse({ data: { ...data, replacement_to_revision: 4 } }),
      );
    vi.stubGlobal("fetch", fetchMock);
    expect(
      await browserCollaborationClient.supersedeDecision(
        "wrk_main",
        "dec_choice",
        input,
      ),
    ).toMatchObject({
      fromRevision: 2,
      toRevision: 3,
      supersessionReason: "Reviewed replacement",
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/workspaces/wrk_main/decisions/dec_choice/supersession",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "X-CSRF-Token": csrfToken }),
        body: JSON.stringify({
          client_operation_id: input.clientOperationID,
          replacement_decision_id: input.replacementDecisionID,
          base_decision_revision: 2,
          base_replacement_revision: 2,
          supersession_reason: input.supersessionReason,
          confirmed: true,
        }),
      }),
    );
    await expect(
      browserCollaborationClient.supersedeDecision(
        "wrk_main",
        "dec_choice",
        input,
      ),
    ).rejects.toMatchObject({
      userMessage: "服务返回的替代结果不符合当前契约。",
    });
  });

  it("accepts incoming results and rejects direction, source and duplicate drift", () => {
    const incoming = {
      visibility: "readable",
      direction: "incoming",
      relation_type: "implements",
      target: { ref: { type: "ticket", id: "tkt_result" }, title: "Result" },
    };
    const parse = (relations: unknown[]) =>
      parseCollaborationView(
        {
          data: {
            current: proposedDecision,
            capabilities: {
              accept: true,
              reject: true,
              create_ticket: false,
              supersede: false,
              retry_decision: true,
              review: false,
              retry_ticket_creation: false,
            },
            relations,
            timeline: [],
          },
        },
        "decision",
        "dec_choice",
      );
    expect(
      parse([{ visibility: "restricted" }, incoming]).relations[1],
    ).toMatchObject({
      direction: "incoming",
      target: { ref: { id: "tkt_result" } },
    });
    for (const invalid of [
      { ...incoming, direction: undefined },
      { ...incoming, direction: "outgoing" },
      { ...incoming, relation_type: "derived-from" },
      {
        ...incoming,
        target: { ref: { type: "thread", id: "thr_wrong" }, title: "Wrong" },
      },
      { visibility: "restricted", direction: "incoming" },
    ])
      expect(() => parse([{ visibility: "restricted" }, invalid])).toThrow();
    expect(() => parse([incoming])).toThrow(/source relation/iu);
    expect(() =>
      parse([{ visibility: "restricted" }, incoming, incoming]),
    ).toThrow(/duplicate/iu);
  });

  it("keeps restricted evidence opaque and rejects leaked or extra fields", () => {
    const safe = {
      data: {
        current: proposedDecision,
        capabilities: {
          accept: true,
          reject: true,
          create_ticket: false,
          supersede: false,
          retry_decision: true,
          review: false,
          retry_ticket_creation: false,
        },
        relations: [{ visibility: "restricted" }],
        timeline: [
          {
            id: "evt_proposed",
            activity_type: "decision.proposed",
            actor: { kind: "user", id: "usr_contributor" },
            occurred_at: now,
            status: "proposed",
            subjects: [{ visibility: "restricted" }],
          },
        ],
      },
    };
    const parsed = parseCollaborationView(safe, "decision", "dec_choice");
    expect(parsed.relations).toEqual([{ visibility: "restricted" }]);
    expect(JSON.stringify(parsed.relations)).not.toMatch(
      /type|id|title|time/iu,
    );

    expect(() =>
      parseCollaborationView(
        {
          data: {
            ...safe.data,
            relations: [
              {
                visibility: "restricted",
                target: { type: "thread", id: "thr_private" },
              },
            ],
          },
        },
        "decision",
        "dec_choice",
      ),
    ).toThrow(/unexpected/iu);
    expect(() =>
      parseCollaborationView(
        {
          data: {
            ...safe.data,
            current: { ...proposedDecision, receipt: "must-not-enter" },
          },
        },
        "decision",
        "dec_choice",
      ),
    ).toThrow(/unexpected/iu);
  });

  it("maps revoked access and refuses writes without CSRF", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: "not_found", message: "must be ignored" } },
            404,
          ),
        ),
    );
    await expect(
      browserCollaborationClient.loadView("wrk_main", "decision", "dec_choice"),
    ).rejects.toMatchObject({
      code: "not_found",
      status: 404,
      userMessage: "该协作对象不存在，或你已没有读取它的权限。",
    } satisfies Partial<CollaborationRequestError>);

    await expect(
      browserCollaborationClient.createTicket("wrk_main", "dec_choice", {
        clientOperationID: "web:ticket",
        title: "Implement collaboration UI",
      }),
    ).rejects.toMatchObject({ code: "csrf_failed", status: 403 });
  });
});

function setCSRFCookie(): void {
  Object.defineProperty(document, "cookie", {
    configurable: true,
    value: `__Host-radishnexus-csrf=${csrfToken}`,
  });
}

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "content-type" ? "application/json" : null,
    } as Headers,
    json: async () => payload,
  } as Response;
}

it("strictly parses all Ticket states, versions and status history", () => {
  const data = {
    current: { ...ticketCurrent, status_revision: 2 },
    capabilities: { change_status: true },
    relations: [
      {
        visibility: "readable",
        direction: "outgoing",
        relation_type: "implements",
        target: {
          ref: { type: "decision", id: "dec_source" },
          title: "Source",
        },
      },
    ],
    timeline: [
      {
        id: "evt_state",
        activity_type: "ticket.status-changed",
        actor: { kind: "user", id: "usr_member" },
        occurred_at: now,
        subjects: [],
        from_status: "open",
        to_status: "done",
        from_status_revision: 1,
        to_status_revision: 2,
      },
    ],
  };
  for (const status of ["open", "in-progress", "done", "canceled"])
    expect(
      parseCollaborationView(
        { data: { ...data, current: { ...data.current, status } } },
        "ticket",
        "tkt_work",
      ).current,
    ).toMatchObject({ status, statusRevision: 2 });
  for (const bad of [
    { ...data, current: { ...data.current, status_revision: 0 } },
    { ...data, current: { ...data.current, status_revision: 1.5 } },
    { ...data, current: { ...data.current, status_revision: 2147483648 } },
    { ...data, current: { ...data.current, status: "unknown" } },
    { ...data, capabilities: { change_status: "yes" } },
    { ...data, timeline: [{ ...data.timeline[0], to_status: "open" }] },
    { ...data, timeline: [{ ...data.timeline[0], to_status_revision: 3 }] },
    {
      ...data,
      timeline: [
        { ...data.timeline[0], subjects: [{ visibility: "restricted" }] },
      ],
    },
  ])
    expect(() =>
      parseCollaborationView({ data: bad }, "ticket", "tkt_work"),
    ).toThrow();
});
it("requires an explicit document capability for the Ticket page independently of the status limit", () => {
  const data = {
    current: { ...ticketCurrent, status_revision: 2147483647 },
    relations: [
      {
        visibility: "readable",
        direction: "outgoing",
        relation_type: "implements",
        target: {
          ref: { type: "decision", id: "dec_source" },
          title: "Source",
        },
      },
    ],
  };
  const parse = (capabilities: unknown) =>
    parseCollaborationView(
      { data: { ...data, capabilities } },
      "ticket",
      "tkt_work",
      "ticket-page",
    );
  for (const create_document of [true, false]) {
    expect(
      parse({ change_status: false, create_document }).capabilities,
    ).toEqual({ changeStatus: false, createDocument: create_document });
  }
  for (const capabilities of [
    { change_status: false },
    { change_status: false, create_document: "true" },
    { change_status: false, create_document: true, role: "admin" },
  ]) {
    expect(() => parse(capabilities)).toThrow();
  }
});

it("sends the immutable status command and validates its original applied receipt", async () => {
  Object.defineProperty(document, "cookie", {
    configurable: true,
    value: `__Host-radishnexus-csrf=${csrfToken}`,
  });
  const input = {
    clientOperationID: "web:status",
    baseStatusRevision: 3,
    toStatus: "done" as const,
    confirmed: true as const,
  };
  const data = {
    ticket: { type: "ticket", id: "tkt_work" },
    applied: true,
    applied_status: "done",
    applied_status_revision: 4,
  };
  const fetch = vi.fn().mockResolvedValue(jsonResponse({ data }));
  vi.stubGlobal("fetch", fetch);
  expect(
    await browserCollaborationClient.changeTicketStatus(
      "wrk_main",
      "tkt_work",
      input,
    ),
  ).toMatchObject({ appliedStatus: "done", appliedStatusRevision: 4 });
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
    client_operation_id: "web:status",
    base_status_revision: 3,
    to_status: "done",
    confirmed: true,
  });
  for (const bad of [
    { ...data, applied: false },
    { ...data, applied_status: "open" },
    { ...data, applied_status_revision: 5 },
    { ...data, event_id: "evt_internal" },
  ]) {
    fetch.mockResolvedValue(jsonResponse({ data: bad }));
    await expect(
      browserCollaborationClient.changeTicketStatus(
        "wrk_main",
        "tkt_work",
        input,
      ),
    ).rejects.toThrow(/契约/);
  }
});
it("returns current Ticket state on create retry but rejects non-open first creation", async () => {
  Object.defineProperty(document, "cookie", {
    configurable: true,
    value: `__Host-radishnexus-csrf=${csrfToken}`,
  });
  const data = {
    ticket: { ...ticketCurrent, status: "canceled", status_revision: 6 },
    source_decision: { type: "decision", id: "dec_choice" },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(jsonResponse({ data }, 200)),
  );
  expect(
    (
      await browserCollaborationClient.createTicket("wrk_main", "dec_choice", {
        clientOperationID: "web:create",
        title: ticketCurrent.title,
      })
    ).ticket,
  ).toMatchObject({ status: "canceled", statusRevision: 6 });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(jsonResponse({ data }, 201)),
  );
  await expect(
    browserCollaborationClient.createTicket("wrk_main", "dec_choice", {
      clientOperationID: "web:create",
      title: ticketCurrent.title,
    }),
  ).rejects.toThrow(/契约/);
});

it("strictly parses native and imported priority history", () => {
  const event = {
    id: "evt_priority",
    activity_type: "ticket.priority-changed",
    actor: { kind: "user", id: "usr_member" },
    occurred_at: now,
    subjects: [],
    priority: { from: "unset", to: "normal", from_revision: 1, to_revision: 2 },
  };
  const data = {
    current: ticketCurrent,
    capabilities: { change_status: true },
    relations: [
      {
        visibility: "readable",
        direction: "outgoing",
        relation_type: "implements",
        target: {
          ref: { type: "decision", id: "dec_source" },
          title: "Source",
        },
      },
    ],
    timeline: [event],
  };
  for (const imported of [undefined, true]) {
    const v = parseCollaborationView(
      {
        data: {
          ...data,
          timeline: [{ ...event, ...(imported ? { imported } : {}) }],
        },
      },
      "ticket",
      "tkt_work",
    );
    expect(v.timeline[0]).toMatchObject({
      activityType: "ticket.priority-changed",
      priority: { from: "unset", to: "normal", fromRevision: 1, toRevision: 2 },
    });
  }
  for (const bad of [
    { ...event, priority: { ...event.priority, from: "normal" } },
    { ...event, priority: { ...event.priority, to: "p0" } },
    { ...event, priority: { ...event.priority, to_revision: 3 } },
    { ...event, priority: { ...event.priority, from: undefined } },
    { ...event, priority: { ...event.priority, private: "hidden" } },
    { ...event, subjects: [{ visibility: "restricted" }] },
  ]) {
    expect(() =>
      parseCollaborationView(
        { data: { ...data, timeline: [bad] } },
        "ticket",
        "tkt_work",
      ),
    ).toThrow();
  }
});

it("requests and strictly reads nullable Ticket due date history", async () => {
  const event = {
    id: "evt_due",
    activity_type: "ticket.due-date-changed",
    actor: { kind: "user", id: "usr_member" },
    occurred_at: now,
    subjects: [],
    imported: true,
    due_date: {
      from: "2032-02-29",
      to: null,
      from_revision: 2,
      to_revision: 3,
    },
  };
  const data = {
    current: ticketCurrent,
    capabilities: { change_status: true },
    relations: [
      {
        visibility: "readable",
        direction: "outgoing",
        relation_type: "implements",
        target: {
          ref: { type: "decision", id: "dec_source" },
          title: "Source",
        },
      },
    ],
    timeline: [event],
  };
  const fetch = vi.fn().mockResolvedValue(jsonResponse({ data }, 200));
  vi.stubGlobal("fetch", fetch);
  try {
    const result = await browserCollaborationClient.loadView(
      "wrk_main",
      "ticket",
      "tkt_work",
    );
    expect(fetch.mock.calls[0]?.[0]).toBe(
      "/api/v1/workspaces/wrk_main/tickets/tkt_work/nexus-view?include=due_date,execution_context,classification",
    );
    expect(result.timeline[0]).toMatchObject({
      activityType: "ticket.due-date-changed",
      imported: true,
      dueDate: { from: "2032-02-29", to: null, fromRevision: 2, toRevision: 3 },
    });
    for (const from of [undefined, "", "2031-02-29", "2032-02-29T00:00:00Z"]) {
      const invalid = { ...event, due_date: { ...event.due_date, from } };
      expect(() =>
        parseCollaborationView(
          { data: { ...data, timeline: [invalid] } },
          "ticket",
          "tkt_work",
        ),
      ).toThrow();
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it("requires the negotiated Ticket history shape and rejects malformed or duplicate history", async () => {
  const item = {
    id: "evt_created",
    activity_type: "ticket.created",
    occurred_at: "2026-11-23T04:00:00Z",
    actor: { kind: "user", id: "usr_one" },
    status: "open",
    subjects: [{ visibility: "restricted" }],
  };
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const load = () =>
    browserCollaborationClient.loadTicketTimeline(
      "wrk_main",
      "tkt_work",
      undefined,
      new AbortController().signal,
    );
  for (const items of [
    [{ ...item, subjects: [] }],
    [{ ...item, subjects: [{ visibility: "restricted", id: "msg_hidden" }] }],
    [item, item],
  ]) {
    fetch.mockResolvedValueOnce(
      jsonResponse({ data: { items, next_cursor: null } }),
    );
    await expect(load()).rejects.toThrow();
  }
  fetch.mockResolvedValueOnce(
    jsonResponse({ data: { items: [item], next_cursor: null } }),
  );
  expect((await load()).items[0]?.subjects).toEqual([
    { visibility: "restricted" },
  ]);
  expect(fetch.mock.calls[0]?.[0]).toContain(
    "/nexus-view/timeline?limit=25&include=due_date,execution_context,classification",
  );
});
