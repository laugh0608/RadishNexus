import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CollaborationPage } from "./CollaborationPage";
import { AuthRequestError } from "../auth/api";
import { documentClient, DocumentError } from "../document/api";
import { ciRunTraceClient } from "../nexus-view/ci-run-trace-api";
import type { DeliveryObject } from "../workspace/delivery-configuration-api";
import { ticketComponentClient } from "./ticket-component-api";
import {
  CollaborationRequestError,
  type CollaborationClient,
  type CollaborationTimelineItem,
  type CollaborationView,
  type DecisionReview,
  type DecisionReviewPage,
  type DecisionCurrent,
  type ThreadCurrent,
  type TicketCurrent,
} from "./api";

const now = "2026-09-02T03:04:05Z";

const thread: ThreadCurrent = {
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

const proposedDecision: DecisionCurrent = {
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

const acceptedDecision: DecisionCurrent = {
  ...proposedDecision,
  status: "accepted",
  decisionRevision: 2,
  outcome: "Use the Session boundary.",
  rationale: "It preserves current authority.",
  deciders: [{ kind: "user", id: "usr_decider" }],
  decidedAt: now,
};

const threadView: CollaborationView<ThreadCurrent> = {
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

const decisionView: CollaborationView<DecisionCurrent> = {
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

const ticket: CollaborationView<TicketCurrent> = {
  current: {
    ref: { type: "ticket", id: "tkt_one" },
    project: thread.project,
    createdBy: thread.createdBy,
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

describe("CollaborationPage", () => {
  it.each([
    {
      sourceMessage: undefined,
      summary: "此工单由已接受的决策创建。",
    },
    {
      sourceMessage: {
        channelID: "chn_main",
        messageID: "msg_source",
        threadID: null,
      },
      summary: "此工单由消息创建。",
    },
    {
      sourceMessage: null,
      summary: "当前无权查看此工单的创建来源。",
    },
  ])(
    "describes only the visible ticket source: $summary",
    async ({ sourceMessage, summary }) => {
      renderPage(
        "ticket",
        ticket.current.ref.id,
        testClient({
          loadView: vi.fn().mockResolvedValue({ ...ticket, sourceMessage }),
        }),
      );
      await screen.findByText(summary);
      expect(screen.queryByRole("link", { name: "打开原消息" }) !== null).toBe(
        Boolean(sourceMessage),
      );
    },
  );

  it("requires a fresh evidence preview before confirmation and discards the draft if that access is lost", async () => {
    const accepted = {
      ...decisionView,
      current: acceptedDecision,
      capabilities: {
        accept: false,
        reject: false,
        createTicket: false,
        supersede: false,
        retryDecision: true,
        retryTicketCreation: false,
        review: true,
      },
    };
    let denyEvidence = false;
    const loadView: CollaborationClient["loadView"] = async (
      _workspace,
      kind,
    ) => {
      if (kind === "decision") return accepted;
      if (denyEvidence)
        throw new CollaborationRequestError("不可读", { status: 404 });
      return threadView;
    };
    const client = testClient({ loadView });
    renderPage("decision", acceptedDecision.ref.id, client);
    fireEvent.click(
      await screen.findByRole("button", { name: "记录人工复核" }),
    );
    const confirmation =
      screen.getByLabelText("确认按所示版本保存本次人工复核");
    fireEvent.change(screen.getByLabelText("复核说明"), {
      target: { value: "合成草稿" },
    });
    fireEvent.change(screen.getByLabelText("补充 Thread 链接（可选）"), {
      target: { value: "/workspaces/wrk_main/threads/thr_source" },
    });
    expect(confirmation).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "核对补充讨论" }));
    await screen.findByText("补充讨论 · Choose the collaboration boundary");
    fireEvent.click(confirmation);
    denyEvidence = true;
    fireEvent.click(screen.getByRole("button", { name: "核对补充讨论" }));
    await screen.findByText("无法重新读取补充证据。");
    await waitFor(() =>
      expect(client.loadDecisionReviews).toHaveBeenCalledTimes(2),
    );
    expect(screen.queryByText(/补充讨论 ·/)).toBeNull();
    expect(screen.queryByDisplayValue("合成草稿")).toBeNull();
    expect(screen.queryByRole("button", { name: "保存复核" })).toBeNull();
    expect(client.reviewDecision).not.toHaveBeenCalled();
  });
  async function supersedeAfterLostReviewResponse(withSupplement: boolean) {
    const accepted = {
      ...decisionView,
      current: acceptedDecision,
      capabilities: {
        accept: false,
        reject: false,
        createTicket: false,
        supersede: false,
        retryDecision: true,
        retryTicketCreation: false,
        review: true,
      },
    };
    const reviewDecision = vi
      .fn()
      .mockRejectedValueOnce(new CollaborationRequestError("连接中断"))
      .mockResolvedValue({});
    const loadEvidence = vi.fn().mockResolvedValue(threadView);
    let superseded = false;
    const loadView: CollaborationClient["loadView"] = async (_, kind) => {
      if (kind === "thread") return loadEvidence();
      if (!superseded) return accepted;
      return {
        ...accepted,
        current: {
          ...acceptedDecision,
          status: "superseded",
          decisionRevision: 3,
        },
        capabilities: { ...accepted.capabilities, review: false },
      };
    };
    const createOperationID = vi.fn(() => "web:review");
    renderPage(
      "decision",
      "dec_choice",
      testClient({ loadView, reviewDecision }),
      { createOperationID },
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "记录人工复核" }),
    );
    fireEvent.change(screen.getByLabelText("复核结论"), {
      target: { value: "reconsider" },
    });
    fireEvent.change(screen.getByLabelText("复核说明"), {
      target: { value: "需要重评新约束。" },
    });
    if (withSupplement) {
      fireEvent.change(screen.getByLabelText("补充 Thread 链接（可选）"), {
        target: { value: "/workspaces/wrk_main/threads/thr_source" },
      });
      fireEvent.click(screen.getByRole("button", { name: "核对补充讨论" }));
      await screen.findByText(`补充讨论 · ${thread.title}`);
    }
    fireEvent.click(screen.getByLabelText("确认按所示版本保存本次人工复核"));
    fireEvent.click(screen.getByRole("button", { name: "保存复核" }));
    await screen.findByText("复核结果暂未确认，可以重试原操作。");

    superseded = true;
    return { reviewDecision, loadEvidence, createOperationID };
  }

  it("retries an unknown review after its Decision is superseded", async () => {
    const { reviewDecision } = await supersedeAfterLostReviewResponse(false);
    fireEvent.focus(window);
    fireEvent.click(await screen.findByRole("button", { name: "重试原复核" }));
    await waitFor(() => expect(reviewDecision).toHaveBeenCalledTimes(2));
    const [first, retry] = reviewDecision.mock.calls;
    expect(first?.slice(0, 3)).toEqual(retry?.slice(0, 3));
    expect(retry?.[2]).toMatchObject({
      clientOperationID: "web:review",
      baseDecisionRevision: 2,
    });
    await screen.findByText("已确认复核记录。");
    expect(screen.queryByRole("button", { name: "记录人工复核" })).toBeNull();
  });

  it("waits for fresh evidence access before retrying the original review", async () => {
    const { reviewDecision, loadEvidence, createOperationID } =
      await supersedeAfterLostReviewResponse(true);
    let release!: () => void;
    loadEvidence.mockReturnValueOnce(
      new Promise((resolve) => {
        release = () => resolve(threadView);
      }),
    );
    fireEvent.focus(window);
    await screen.findByText("原接受结论 · 已被替代");
    const retry = screen.getByRole("button", { name: "重试原复核" });
    expect(retry).toHaveProperty("disabled", true);
    await act(async () => release());
    expect(retry).toHaveProperty("disabled", false);
    expect(reviewDecision).toHaveBeenCalledTimes(1);
    fireEvent.click(retry);
    await screen.findByText("已确认复核记录。");
    expect(reviewDecision).toHaveBeenCalledTimes(2);
    expect(createOperationID).toHaveBeenCalledOnce();
    const [first, second] = reviewDecision.mock.calls;
    expect(second?.slice(0, 3)).toEqual(first?.slice(0, 3));
    expect(second?.[2]).toMatchObject({
      clientOperationID: "web:review",
      baseDecisionRevision: 2,
      additionalEvidence: thread.ref,
    });
  });

  it("drops the pending review when the supplemental discussion becomes unreadable", async () => {
    const { reviewDecision, loadEvidence } =
      await supersedeAfterLostReviewResponse(true);
    loadEvidence.mockRejectedValueOnce(
      new CollaborationRequestError("不可读", { status: 404 }),
    );
    fireEvent.focus(window);
    await screen.findByText("无法重新读取补充证据。");
    await screen.findByText("原接受结论 · 已被替代");
    expect(screen.queryByRole("button", { name: "重试原复核" })).toBeNull();
    expect(screen.queryByText(/补充讨论 ·/)).toBeNull();
    expect(screen.queryByDisplayValue("需要重评新约束。")).toBeNull();
    expect(reviewDecision).toHaveBeenCalledTimes(1);
  });

  it("clears the pending review if access is revoked between the check and retry", async () => {
    const { reviewDecision } = await supersedeAfterLostReviewResponse(true);
    reviewDecision.mockRejectedValueOnce(
      new CollaborationRequestError("无权复核", { status: 403 }),
    );
    fireEvent.focus(window);
    await screen.findByText("原接受结论 · 已被替代");
    const retry = screen.getByRole("button", { name: "重试原复核" });
    await waitFor(() => expect(retry).toHaveProperty("disabled", false));
    fireEvent.click(retry);
    await screen.findByText("无权复核");
    await screen.findByText("原接受结论 · 已被替代");
    expect(screen.queryByRole("button", { name: "重试原复核" })).toBeNull();
    expect(screen.queryByText("已确认复核记录。")).toBeNull();
    expect(reviewDecision).toHaveBeenCalledTimes(2);
  });

  it("removes private review history when the refreshed read loses evidence access", async () => {
    const loadDecisionReviews = vi
      .fn()
      .mockResolvedValueOnce({
        nextAfter: null,
        items: [
          {
            eventID: "evt_private",
            decisionRevision: 2,
            conclusion: "still_applicable",
            reason: "私密复核说明",
            actor: { kind: "user", id: "usr_decider" },
            occurredAt: now,
            originalEvidence: [{ type: "thread", id: "thr_source" }],
            additionalEvidence: { type: "thread", id: "thr_private" },
            imported: false,
          },
        ],
      })
      .mockResolvedValue({ items: [], nextAfter: null });
    const loadView = vi.fn().mockImplementation(async () => ({
      ...decisionView,
      current: { ...acceptedDecision },
      capabilities: {
        accept: false,
        reject: false,
        createTicket: false,
        supersede: false,
        retryDecision: false,
        retryTicketCreation: false,
        review: false,
      },
    }));
    renderPage(
      "decision",
      "dec_choice",
      testClient({ loadView, loadDecisionReviews }),
    );
    await screen.findByText("私密复核说明");
    expect(screen.getByRole("link", { name: "补充讨论" })).toBeTruthy();
    fireEvent.focus(window);
    await screen.findByText("暂无可读复核记录。");
    expect(screen.queryByText("私密复核说明")).toBeNull();
    expect(screen.queryByRole("link", { name: "补充讨论" })).toBeNull();
  });

  describe("Decision review history navigation", () => {
    const record: DecisionReview = {
      eventID: "evt_extra",
      decisionRevision: 2,
      conclusion: "reconsider",
      reason: "补充讨论中的限制仍需核对",
      actor: thread.createdBy,
      occurredAt: now,
      originalEvidence: [thread.ref],
      additionalEvidence: { type: "thread", id: "thr_extra" },
      imported: false,
    };
    it("rereads the newer review page, retries its cursor and can leave an empty history page", async () => {
      const visible = {
        ...record,
        eventID: "evt_latest",
        reason: "最近一次复核",
        additionalEvidence: null,
      };
      const first = { items: [visible], nextAfter: "second" };
      const loadDecisionReviews = vi
        .fn<CollaborationClient["loadDecisionReviews"]>()
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce({ items: [record], nextAfter: "third" })
        .mockResolvedValueOnce({
          items: [{ ...visible, eventID: "evt_old", reason: "早期复核" }],
          nextAfter: null,
        })
        .mockRejectedValueOnce(
          new CollaborationRequestError("读取中断", { status: 503 }),
        )
        .mockResolvedValueOnce({ items: [], nextAfter: null })
        .mockResolvedValueOnce(first);
      renderPage(
        "decision",
        acceptedDecision.ref.id,
        testClient({
          loadView: vi
            .fn()
            .mockResolvedValue({ ...decisionView, current: acceptedDecision }),
          loadDecisionReviews,
        }),
      );
      const history = within(
        await screen.findByRole("region", { name: "复核历史" }),
      );
      await history.findByText(visible.reason);
      expect(history.queryByRole("button", { name: "较新一页" })).toBeNull();
      fireEvent.click(history.getByRole("button", { name: "查看更早的复核" }));
      await history.findByText(record.reason);
      expect(
        history.getByRole("link", { name: "补充讨论" }).getAttribute("href"),
      ).toBe("/workspaces/wrk_main/threads/thr_extra");
      fireEvent.click(history.getByRole("button", { name: "查看更早的复核" }));
      await history.findByText("早期复核");
      fireEvent.click(history.getByRole("button", { name: "较新一页" }));
      await history.findByRole("alert");
      expect(history.queryByText("早期复核")).toBeNull();
      fireEvent.click(history.getByRole("button", { name: "重试本页复核" }));
      await history.findByText("暂无可读复核记录。");
      expect(history.queryByText(record.reason)).toBeNull();
      expect(history.queryByRole("link")).toBeNull();
      expect(history.getByRole("button", { name: "较新一页" })).toBeTruthy();
      fireEvent.click(history.getByRole("button", { name: "返回最新复核" }));
      await history.findByText(visible.reason);
      expect(
        loadDecisionReviews.mock.calls.map(([, , after]) => after),
      ).toEqual([null, "second", "third", "second", "second", null]);
    });

    it("discards a late review read after a refresh that removes access to the Decision", async () => {
      let finishRead!: (page: DecisionReviewPage) => void;
      const loadDecisionReviews = vi
        .fn<CollaborationClient["loadDecisionReviews"]>()
        .mockResolvedValueOnce({ items: [record], nextAfter: "older" })
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishRead = resolve;
            }),
        );
      const loadView = vi
        .fn()
        .mockResolvedValueOnce({ ...decisionView, current: acceptedDecision })
        .mockRejectedValueOnce(
          new CollaborationRequestError("不可读", { status: 404 }),
        );
      renderPage(
        "decision",
        acceptedDecision.ref.id,
        testClient({ loadView, loadDecisionReviews }),
      );
      fireEvent.click(
        await screen.findByRole("button", { name: "查看更早的复核" }),
      );
      await waitFor(() => expect(loadDecisionReviews).toHaveBeenCalledTimes(2));
      fireEvent.focus(window);
      await screen.findByRole("heading", { name: "无法读取这个协作对象" });
      expect(loadDecisionReviews.mock.calls[1]?.[3]?.aborted).toBe(true);
      await act(async () => finishRead({ items: [record], nextAfter: null }));
      expect(screen.queryByText(record.reason)).toBeNull();
      expect(screen.queryByRole("link", { name: "补充讨论" })).toBeNull();
      expect(screen.queryByRole("region", { name: "复核历史" })).toBeNull();
      expect(screen.queryByText(acceptedDecision.question)).toBeNull();
    });
  });

  it("returns to the current Decision's own Project list homepage", async () => {
    renderPage(
      "decision",
      "dec_choice",
      testClient({
        loadView: vi.fn().mockResolvedValue({
          ...decisionView,
          current: {
            ...proposedDecision,
            project: { type: "project", id: "prj_actual" },
          },
        }),
      }),
    );
    expect(
      (await screen.findByRole("link", { name: "查看项目决策" })).getAttribute(
        "href",
      ),
    ).toBe("/workspaces/wrk_main/projects/prj_actual/decisions");
    expect(screen.queryByRole("link", { name: "查看项目工单" })).toBeNull();
  });

  it("opens an incoming Decision and drops old discoveries when re-entering", async () => {
    const loadView = vi
      .fn()
      .mockResolvedValueOnce({
        ...threadView,
        relations: [
          ...threadView.relations,
          {
            visibility: "readable",
            direction: "incoming",
            relationType: "derived-from",
            target: {
              ref: { type: "decision", id: "dec_choice" },
              title: "Follow-up decision",
            },
          },
        ],
      })
      .mockResolvedValueOnce(threadView);
    const page = renderPage("thread", "thr_source", testClient({ loadView }));
    expect(
      (await screen.findByRole("link", { name: "打开后续对象" })).getAttribute(
        "href",
      ),
    ).toBe("/workspaces/wrk_main/decisions/dec_choice");
    page.unmount();
    renderPage("thread", "thr_source", testClient({ loadView }));
    await waitFor(() => expect(loadView).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Follow-up decision")).toBeNull();
    expect(screen.queryByRole("link", { name: "打开后续对象" })).toBeNull();
  });

  it("keeps one operation ID across an ambiguous Decision proposal retry", async () => {
    const proposeDecision = vi
      .fn()
      .mockRejectedValueOnce(
        new CollaborationRequestError(
          "无法连接到 RadishNexus；保持表单不变后可安全重试。",
        ),
      )
      .mockResolvedValueOnce({
        decision: proposedDecision,
        sourceThread: { type: "thread", id: "thr_source" },
        created: false,
      });
    const createOperationID = vi.fn().mockReturnValue("web:stable-proposal");
    renderPage("thread", "thr_source", testClient({ proposeDecision }), {
      createOperationID,
    });

    expect(
      await screen.findByRole("heading", {
        name: "Choose the collaboration boundary",
      }),
    ).toBeDefined();
    expect(screen.getByText("Message")).toBeDefined();
    expect(screen.queryByText("Source Message body")).toBeNull();

    fireEvent.change(screen.getByLabelText("Decision 问题"), {
      target: { value: "Adopt the collaboration boundary?" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "创建 Proposed Decision" }),
    );
    expect(
      await screen.findByText(
        "无法连接到 RadishNexus；保持表单不变后可安全重试。",
      ),
    ).toBeDefined();

    fireEvent.click(
      screen.getByRole("button", { name: "创建 Proposed Decision" }),
    );
    expect(await screen.findByText("Decision 重试已确认")).toBeDefined();
    expect(
      screen
        .getByRole("link", { name: "打开 canonical Decision" })
        .getAttribute("href"),
    ).toBe("/workspaces/wrk_main/decisions/dec_choice");
    expect(createOperationID).toHaveBeenCalledOnce();
    expect(proposeDecision).toHaveBeenNthCalledWith(
      1,
      "wrk_main",
      "thr_source",
      {
        clientOperationID: "web:stable-proposal",
        question: "Adopt the collaboration boundary?",
      },
    );
    expect(proposeDecision).toHaveBeenNthCalledWith(
      2,
      "wrk_main",
      "thr_source",
      {
        clientOperationID: "web:stable-proposal",
        question: "Adopt the collaboration boundary?",
      },
    );
  });

  it.each([403, 409])(
    "rereads the current Thread after a known proposal rejection (%i) and generates a new operation on resubmit",
    async (status) => {
      const proposeDecision = vi
        .fn()
        .mockRejectedValueOnce(
          new CollaborationRequestError("当前权限或对象已变化。", { status }),
        )
        .mockResolvedValueOnce({
          decision: proposedDecision,
          sourceThread: { type: "thread", id: "thr_source" },
          created: true,
        });
      const loadView = vi.fn().mockResolvedValue(threadView);
      const createOperationID = vi
        .fn()
        .mockReturnValueOnce("web:proposal-first")
        .mockReturnValueOnce("web:proposal-second");
      renderPage(
        "thread",
        "thr_source",
        testClient({ loadView, proposeDecision }),
        { createOperationID },
      );
      await screen.findByRole("heading", {
        name: "Choose the collaboration boundary",
      });
      fireEvent.change(screen.getByLabelText("Decision 问题"), {
        target: { value: "Keep the draft after a known rejection?" },
      });
      fireEvent.click(
        screen.getByRole("button", { name: "创建 Proposed Decision" }),
      );
      await screen.findByText("当前权限或对象已变化。");
      await waitFor(() => expect(loadView).toHaveBeenCalledTimes(2));
      fireEvent.click(
        screen.getByRole("button", { name: "创建 Proposed Decision" }),
      );
      await screen.findByText(/Proposed Decision 已创建/);
      expect(createOperationID).toHaveBeenCalledTimes(2);
      expect(proposeDecision.mock.calls[0]?.[2]).toMatchObject({
        clientOperationID: "web:proposal-first",
      });
      expect(proposeDecision.mock.calls[1]?.[2]).toMatchObject({
        clientOperationID: "web:proposal-second",
      });
    },
  );

  it("requires explicit human confirmation before accepting a Decision", async () => {
    const acceptDecision = vi.fn().mockResolvedValue(acceptedDecision);
    const createTicket = vi.fn().mockResolvedValue({
      created: true,
      ticket: {
        ref: { type: "ticket", id: "tkt_work" },
        project: { type: "project", id: "prj_main" },
        title: "Implement collaboration UI",
        status: "open",
        statusRevision: 1,
        createdBy: { kind: "user", id: "usr_decider" },
        createdAt: now,
        updatedAt: now,
      },
      sourceDecision: { type: "decision", id: "dec_choice" },
    });
    const createOperationID = vi
      .fn()
      .mockReturnValueOnce("web:accept")
      .mockReturnValueOnce("web:ticket");
    renderPage(
      "decision",
      "dec_choice",
      testClient({
        loadView: vi
          .fn()
          .mockResolvedValueOnce(decisionView)
          .mockResolvedValue({
            ...decisionView,
            current: acceptedDecision,
            capabilities: {
              accept: false,
              reject: false,
              createTicket: true,
              supersede: false,
              retryDecision: true,
              review: false,
              retryTicketCreation: true,
            },
          }),
        acceptDecision,
        createTicket,
      }),
      { createOperationID },
    );

    expect(
      await screen.findByRole("heading", {
        name: "Adopt the collaboration boundary?",
      }),
    ).toBeDefined();
    expect(screen.getByText("受限 evidence")).toBeDefined();
    fireEvent.change(screen.getByLabelText("明确结论"), {
      target: { value: "Use the Session boundary." },
    });
    fireEvent.change(screen.getByLabelText("理由"), {
      target: { value: "It preserves current authority." },
    });
    expect(
      (
        screen.getByRole("button", {
          name: "接受 Decision",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.click(
      screen.getByLabelText("我正在以当前用户身份明确接受这个 Decision。"),
    );
    fireEvent.click(screen.getByRole("button", { name: "接受 Decision" }));

    expect(await screen.findByText("已确认结论")).toBeDefined();
    expect(screen.getByText("Use the Session boundary.")).toBeDefined();
    expect(acceptDecision).toHaveBeenCalledWith(
      "wrk_main",
      "dec_choice",
      {
        clientOperationID: "web:accept",
        outcome: "Use the Session boundary.",
        rationale: "It preserves current authority.",
        confirmed: true,
      },
      expect.any(AbortSignal),
    );

    fireEvent.change(screen.getByLabelText("Ticket 标题"), {
      target: { value: "Implement collaboration UI" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建 Ticket" }));
    expect(await screen.findByText("Ticket 已创建")).toBeDefined();
    expect(
      screen
        .getByRole("link", { name: "打开 canonical Ticket" })
        .getAttribute("href"),
    ).toBe("/workspaces/wrk_main/tickets/tkt_work");
  });

  it("preserves the exact rejected operation across an unknown result and focus refresh", async () => {
    const rejected: DecisionCurrent = {
      ...proposedDecision,
      status: "rejected",
      decisionRevision: 2,
      rejectionReason: "Reason kept",
      deciders: [{ kind: "user", id: "usr_decider" }],
      decidedAt: now,
    };
    let committed = false;
    const rejectDecision = vi
      .fn()
      .mockRejectedValueOnce(new CollaborationRequestError("unknown"))
      .mockImplementation(async () => {
        committed = true;
        return rejected;
      });
    const loadView = vi.fn().mockImplementation(async () =>
      committed
        ? {
            ...decisionView,
            current: rejected,
            capabilities: {
              accept: false,
              reject: false,
              createTicket: false,
              supersede: false,
              retryDecision: true,
              review: false,
              retryTicketCreation: false,
            },
          }
        : decisionView,
    );
    const id = vi.fn().mockReturnValue("web:rejection-stable");
    renderPage(
      "decision",
      "dec_choice",
      testClient({ loadView, rejectDecision }),
      { createOperationID: id },
    );
    fireEvent.click(await screen.findByLabelText("拒绝提案"));
    fireEvent.change(screen.getByLabelText(/拒绝理由/), {
      target: { value: "Reason kept" },
    });
    fireEvent.click(
      screen.getByLabelText("我正在以当前用户身份明确拒绝这个 Decision。"),
    );
    fireEvent.click(screen.getByRole("button", { name: "拒绝 Decision" }));
    await screen.findByRole("button", { name: "重试原决定操作" });
    expect(screen.queryByLabelText("拒绝提案")).toBeNull();
    fireEvent.focus(window);
    fireEvent.click(
      await screen.findByRole("button", { name: "重试原决定操作" }),
    );
    await screen.findByRole("heading", { name: "已拒绝" });
    expect(id).toHaveBeenCalledOnce();
    expect(rejectDecision).toHaveBeenCalledTimes(2);
    for (const call of rejectDecision.mock.calls)
      expect(call.slice(0, 3)).toEqual([
        "wrk_main",
        "dec_choice",
        {
          clientOperationID: "web:rejection-stable",
          rejectionReason: "Reason kept",
          confirmed: true,
        },
      ]);
    expect(screen.queryByRole("button", { name: "创建 Ticket" })).toBeNull();
  });

  it("clears a rejection confirmation when the reason changes or evidence is revoked", async () => {
    const loadView = vi
      .fn()
      .mockResolvedValueOnce(decisionView)
      .mockResolvedValue({
        ...decisionView,
        capabilities: {
          accept: false,
          reject: false,
          createTicket: false,
          supersede: false,
          retryDecision: false,
          review: false,
          retryTicketCreation: false,
        },
      });
    const rejectDecision = vi.fn();
    renderPage(
      "decision",
      "dec_choice",
      testClient({ loadView, rejectDecision }),
    );
    fireEvent.click(await screen.findByLabelText("拒绝提案"));
    fireEvent.change(screen.getByLabelText(/拒绝理由/), {
      target: { value: "First reason" },
    });
    fireEvent.click(
      screen.getByLabelText("我正在以当前用户身份明确拒绝这个 Decision。"),
    );
    fireEvent.change(screen.getByLabelText(/拒绝理由/), {
      target: { value: "Changed reason" },
    });
    expect(
      (
        screen.getByRole("button", {
          name: "拒绝 Decision",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.focus(window);
    await screen.findByText(/当前仅可读取提案/);
    expect(screen.queryByRole("button", { name: "拒绝 Decision" })).toBeNull();
    expect(screen.queryByDisplayValue("Changed reason")).toBeNull();
    expect(rejectDecision).not.toHaveBeenCalled();
  });

  it("removes the rendered object and drafts when a write proves access revoked", async () => {
    const proposeDecision = vi
      .fn()
      .mockRejectedValue(
        new CollaborationRequestError(
          "该协作对象不存在，或你已没有读取它的权限。",
          { code: "not_found", status: 404 },
        ),
      );
    renderPage("thread", "thr_source", testClient({ proposeDecision }));
    await screen.findByText("Choose the collaboration boundary");
    fireEvent.change(screen.getByLabelText("Decision 问题"), {
      target: { value: "Draft question" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "创建 Proposed Decision" }),
    );

    expect(
      await screen.findByRole("heading", { name: "无法读取这个协作对象" }),
    ).toBeDefined();
    expect(screen.queryByText("Choose the collaboration boundary")).toBeNull();
    expect(screen.queryByDisplayValue("Draft question")).toBeNull();
  });

  it("clears the rendered object and draft before returning to the shell when a write expires the Session", async () => {
    const onSessionExpired = vi.fn();
    const proposeDecision = vi.fn().mockRejectedValue(
      new CollaborationRequestError("当前会话已失效，请重新登录。", {
        code: "unauthenticated",
        status: 401,
      }),
    );
    render(
      <CollaborationPage
        client={testClient({ proposeDecision })}
        entityID="thr_source"
        entityType="thread"
        onSessionExpired={onSessionExpired}
        workspaceID="wrk_main"
      />,
    );
    await screen.findByText("Choose the collaboration boundary");
    fireEvent.change(screen.getByLabelText("Decision 问题"), {
      target: { value: "Draft question" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "创建 Proposed Decision" }),
    );

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce());
    expect(screen.queryByText("Choose the collaboration boundary")).toBeNull();
    expect(screen.queryByDisplayValue("Draft question")).toBeNull();
  });

  it("returns control to the shell when Session expires", async () => {
    const onSessionExpired = vi.fn();
    render(
      <CollaborationPage
        client={testClient({
          loadView: vi.fn().mockRejectedValue(
            new CollaborationRequestError("当前会话已失效，请重新登录。", {
              code: "unauthenticated",
              status: 401,
            }),
          ),
        })}
        entityID="dec_choice"
        entityType="decision"
        onSessionExpired={onSessionExpired}
        workspaceID="wrk_main"
      />,
    );
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce());
  });
});

it("restarts relations at the first page after a stale cursor while keeping the source", async () => {
  const row = (id: string, title: string) => ({
    id,
    relation: {
      visibility: "readable" as const,
      direction: "incoming" as const,
      relationType: "derived-from" as const,
      target: { ref: { type: "decision" as const, id }, title },
    },
  });
  const loadRelations = vi
    .fn<CollaborationClient["loadRelations"]>()
    .mockResolvedValueOnce({
      items: [row("dec_first", "Old related decision")],
      nextCursor: "next",
    })
    .mockRejectedValueOnce(new AuthRequestError("Changed", { status: 409 }))
    .mockResolvedValueOnce({
      items: [row("dec_second", "Current related decision")],
      nextCursor: null,
    });
  const client = testClient({ loadRelations });
  renderPage("thread", thread.ref.id, client);
  const found = await screen.findByRole("region", { name: "关联对象" });
  fireEvent.click(await within(found).findByRole("button", { name: "下一页" }));
  await within(found).findByText("Current related decision");
  expect(loadRelations.mock.calls.map((args) => args[3])).toEqual([
    undefined,
    "next",
    undefined,
  ]);
  expect(within(found).queryByText("Old related decision")).toBeNull();
  expect(within(found).queryByRole("button", { name: "上一页" })).toBeNull();
  expect(screen.getByText("entity://message/msg_source")).toBeTruthy();
  expect(client.loadView).toHaveBeenCalledTimes(1);
});

it("removes the source link when revalidation returns a restricted source and keeps the readable Thread", async () => {
  const client = testClient({
    loadView: vi
      .fn()
      .mockResolvedValueOnce(threadView)
      .mockResolvedValue({
        ...threadView,
        relations: [{ visibility: "restricted" }],
      }),
  });
  renderPage("thread", thread.ref.id, client);
  const link = await screen.findByRole("link", { name: "打开原消息" });
  expect(link.getAttribute("href")).toBe(
    "/workspaces/wrk_main/channels/chn_main?message=msg_source",
  );
  fireEvent.focus(window);
  await screen.findByText("受限 evidence");
  expect(screen.queryByRole("link", { name: "打开原消息" })).toBeNull();
  expect(screen.queryByText("entity://message/msg_source")).toBeNull();
  expect(screen.getByRole("heading", { name: thread.title })).toBeTruthy();
});

it("keeps the authoritative actions available while a relation request fails", async () => {
  const loadRelations = vi
    .fn<CollaborationClient["loadRelations"]>()
    .mockRejectedValueOnce(new AuthRequestError("Unavailable", { status: 503 }))
    .mockResolvedValueOnce({ items: [], nextCursor: null });
  const client = testClient({ loadRelations });
  renderPage("thread", thread.ref.id, client);
  const found = await screen.findByRole("region", { name: "关联对象" });
  const retry = await within(found).findByRole("button", {
    name: "重试本页关联",
  });
  expect(
    within(found).queryByRole("button", { name: "返回本层首页" }),
  ).toBeNull();
  expect(
    screen.getByRole("button", { name: "创建 Proposed Decision" }),
  ).toBeTruthy();
  fireEvent.click(retry);
  await within(found).findByText("当前对象没有可展示的关联对象。");
  expect(client.loadView).toHaveBeenCalledTimes(1);
});

it.each([
  {
    kind: "thread",
    view: threadView,
    relationType: "derived-from",
    direction: "incoming",
    target: proposedDecision.ref,
    label: "打开后续对象",
    path: "/workspaces/wrk_main/decisions/dec_choice",
  },
  {
    kind: "decision",
    view: decisionView,
    relationType: "implements",
    direction: "incoming",
    target: { type: "ticket", id: "tkt_one" },
    label: "打开后续对象",
    path: "/workspaces/wrk_main/tickets/tkt_one",
  },
  {
    kind: "ticket",
    view: ticket,
    relationType: "relates-to",
    direction: "outgoing",
    target: { type: "document", id: "doc_design" },
    label: "打开关联文档",
    path: "/workspaces/wrk_main/documents/doc_design",
  },
] as const)(
  "recovers the first page of $kind relations without reloading its detail",
  async ({ kind, view, relationType, direction, target, label, path }) => {
    const row = (title: string) => ({
      id: target.id,
      relation: {
        visibility: "readable" as const,
        relationType,
        direction,
        target: { ref: target, title },
      },
    });
    const loadRelations = vi
      .fn<CollaborationClient["loadRelations"]>()
      .mockResolvedValueOnce({ items: [row("旧关联标题")], nextCursor: "next" })
      .mockRejectedValueOnce(new AuthRequestError("读取中断", { status: 503 }))
      .mockResolvedValueOnce({
        items: [row("当前关联标题")],
        nextCursor: null,
      });
    const client = testClient({
      loadView: vi.fn().mockResolvedValue(view),
      loadRelations,
    });
    renderPage(kind, view.current.ref.id, client);
    const list = within(
      await screen.findByRole("region", { name: "关联对象" }),
    );
    fireEvent.click(await list.findByRole("button", { name: "下一页" }));
    const home = await list.findByRole("button", { name: "返回本层首页" });
    expect(list.queryByRole("link")).toBeNull();
    fireEvent.click(home);

    await list.findByText("当前关联标题");
    expect(list.getByRole("link", { name: label }).getAttribute("href")).toBe(
      path,
    );
    expect(list.queryByText("旧关联标题")).toBeNull();
    expect(list.queryByRole("button", { name: "上一页" })).toBeNull();
    expect(loadRelations.mock.calls.map((args) => args[3])).toEqual([
      undefined,
      "next",
      undefined,
    ]);
    expect(client.loadView).toHaveBeenCalledOnce();
  },
);

it("aborts a pending relation page on a Workspace and Thread switch", async () => {
  type Page = Awaited<ReturnType<CollaborationClient["loadRelations"]>>;
  let resolveOld: (value: Page) => void = () => {};
  const old = new Promise<Page>((resolve) => {
    resolveOld = resolve;
  });
  const loadRelations = vi
    .fn<CollaborationClient["loadRelations"]>()
    .mockReturnValueOnce(old)
    .mockResolvedValueOnce({ items: [], nextCursor: null });
  const client = testClient({ loadRelations });
  const onSessionExpired = vi.fn();
  const ui = render(
    <CollaborationPage
      workspaceID="wrk_main"
      entityType="thread"
      entityID={thread.ref.id}
      client={client}
      onSessionExpired={onSessionExpired}
    />,
  );
  await waitFor(() => expect(loadRelations).toHaveBeenCalledTimes(1));
  ui.rerender(
    <CollaborationPage
      workspaceID="wrk_second"
      entityType="thread"
      entityID="thr_second"
      client={client}
      onSessionExpired={onSessionExpired}
    />,
  );
  const region = await screen.findByRole("region", { name: "关联对象" });
  await within(region).findByText("当前对象没有可展示的关联对象。");
  expect(loadRelations.mock.calls[0]![4].aborted).toBe(true);
  expect(loadRelations.mock.calls[1]!.slice(0, 4)).toEqual([
    "wrk_second",
    "thread",
    "thr_second",
    undefined,
  ]);
  await act(async () =>
    resolveOld({
      items: [
        {
          id: "dec_old",
          relation: {
            visibility: "readable",
            direction: "incoming",
            relationType: "derived-from",
            target: {
              ref: { type: "decision", id: "dec_old" },
              title: "Stale old Workspace relation",
            },
          },
        },
      ],
      nextCursor: null,
    }),
  );
  expect(within(region).queryByText("Stale old Workspace relation")).toBeNull();
});

describe("Ticket component relation recovery", () => {
  afterEach(() => vi.restoreAllMocks());

  it("retries the same component page while leaving Activity and builds on their own pages", async () => {
    const component: DeliveryObject = {
      id: "cmp_first",
      kind: "component",
      key: "first",
      name: "First Component",
      category: "service",
      status: "active",
      ownerTeamID: "tem_main",
      canManage: false,
      canGrant: false,
      canRevoke: false,
      canLinkRepository: false,
    };
    const related = {
      id: component.id,
      target: component,
      linkID: "lnk_first",
      canUnlink: false,
    };
    const first = {
      items: [related],
      nextCursor: "component-next",
      canLink: false,
    };
    const second = {
      items: [
        {
          ...related,
          id: "cmp_second",
          target: {
            ...component,
            id: "cmp_second",
            key: "second",
            name: "Second Component",
          },
          linkID: "lnk_second",
        },
      ],
      nextCursor: null,
      canLink: false,
    };
    const temporary = new AuthRequestError("关联组件暂时不可读", {
      status: 503,
    });
    const components = vi
      .spyOn(ticketComponentClient, "components")
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(temporary)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(temporary)
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(temporary)
      .mockRejectedValueOnce(new AuthRequestError("不可读取", { status: 404 }));
    const run = {
      id: "cir_first",
      component,
      status: "succeeded" as const,
      completedAt: now,
      linkID: "lnk_run_first",
      canUnlink: false,
    };
    const runs = vi
      .spyOn(ciRunTraceClient, "ticketRuns")
      .mockResolvedValueOnce({
        items: [run],
        nextCursor: "build-next",
        canLink: false,
      })
      .mockResolvedValueOnce({
        items: [{ ...run, id: "cir_second", linkID: "lnk_run_second" }],
        nextCursor: null,
        canLink: false,
      });
    const created: CollaborationTimelineItem = {
      id: "evt_create",
      activityType: "ticket.created",
      status: "open",
      occurredAt: now,
      actor: thread.createdBy,
      subjects: [],
    };
    const timeline = vi
      .fn<CollaborationClient["loadTicketTimeline"]>()
      .mockResolvedValueOnce({
        items: [
          {
            id: "evt_priority",
            activityType: "ticket.priority-changed",
            priority: {
              from: "low",
              to: "high",
              fromRevision: 1,
              toRevision: 2,
            },
            occurredAt: now,
            actor: thread.createdBy,
            subjects: [],
          },
        ],
        nextCursor: "timeline-next",
      })
      .mockResolvedValueOnce({ items: [created], nextCursor: null });
    const loadView = vi.fn().mockResolvedValue(ticket);
    renderPage(
      "ticket",
      ticket.current.ref.id,
      testClient({ loadView, loadTicketTimeline: timeline }),
    );
    const panel = within(
      await screen.findByRole("region", { name: "涉及组件" }),
    );
    const history = within(screen.getByRole("region", { name: "Activity" }));
    const builds = within(screen.getByRole("region", { name: "关联构建" }));
    await builds.findByRole("link", { name: "cir_first" });
    await history.findByText("ticket.priority-changed");
    fireEvent.click(builds.getByRole("button", { name: "下一页" }));
    fireEvent.click(history.getByRole("button", { name: "查看更早的历史" }));
    await builds.findByRole("link", { name: "cir_second" });
    await history.findByText("ticket.created");
    const fail = async () => {
      await panel.findByRole("link", { name: "First Component · first" });
      fireEvent.click(panel.getByRole("button", { name: "下一页" }));
      await panel.findByText("关联组件暂时不可读");
      expect(panel.queryByRole("link")).toBeNull();
    };
    const retry = () =>
      fireEvent.click(panel.getByRole("button", { name: "重试本页关联组件" }));

    await fail();
    retry();
    await panel.findByRole("link", { name: "Second Component · second" });
    fireEvent.click(panel.getByRole("button", { name: "上一页" }));
    await fail();
    fireEvent.click(panel.getByRole("button", { name: "返回本层首页" }));
    await panel.findByRole("link", { name: "First Component · first" });
    expect(builds.getByRole("link", { name: "cir_second" })).toBeTruthy();
    expect(history.getByText("ticket.created")).toBeTruthy();
    expect(runs.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "build-next",
    ]);
    expect(timeline.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "timeline-next",
    ]);

    await fail();
    retry();
    await screen.findByRole("heading", { name: "无法读取这个协作对象" });
    for (const name of ["涉及组件", "Activity", "关联构建"])
      expect(screen.queryByRole("region", { name })).toBeNull();
    expect(
      screen.queryByRole("heading", { name: ticket.current.title }),
    ).toBeNull();
    expect(loadView).toHaveBeenCalledOnce();
    expect(components.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "component-next",
      "component-next",
      undefined,
      "component-next",
      undefined,
      "component-next",
      "component-next",
    ]);
  });
});

describe("Activity source navigation", () => {
  const activity = () =>
    within(screen.getByRole("region", { name: "Activity" }));

  it("links a Decision proposal to its discussion, and a supersession to its counterpart, only while readable", async () => {
    const proposed: CollaborationTimelineItem = {
      id: "evt_propose",
      occurredAt: now,
      actor: thread.createdBy,
      activityType: "decision.proposed",
      status: "proposed",
      subjects: [
        {
          visibility: "readable",
          entity: { ref: thread.ref, title: thread.title },
        },
      ],
    };
    const superseded: CollaborationTimelineItem = {
      id: "evt_supersede",
      occurredAt: now,
      actor: thread.createdBy,
      activityType: "decision.superseded",
      supersession: { side: "superseded", fromRevision: 2, toRevision: 3 },
      subjects: [
        {
          visibility: "readable",
          entity: { ref: { type: "decision", id: "dec_new" }, title: "新结论" },
        },
      ],
    };
    const view = {
      ...decisionView,
      current: {
        ...acceptedDecision,
        status: "superseded",
        decisionRevision: 3,
      },
      timeline: [proposed, superseded],
    };
    const loadView = vi
      .fn()
      .mockResolvedValueOnce(view)
      .mockResolvedValue({
        ...view,
        timeline: [
          { ...proposed, subjects: [{ visibility: "restricted" }] },
          superseded,
        ],
      });
    renderPage("decision", proposedDecision.ref.id, testClient({ loadView }));
    await screen.findByText("decision.proposed");
    expect(
      activity()
        .getByRole("link", { name: `打开讨论 ${thread.title}` })
        .getAttribute("href"),
    ).toBe("/workspaces/wrk_main/threads/thr_source");
    expect(
      activity()
        .getByRole("link", { name: "打开决策 新结论" })
        .getAttribute("href"),
    ).toBe("/workspaces/wrk_main/decisions/dec_new");
    fireEvent.focus(window);
    await screen.findByText("受限对象 1");
    expect(activity().queryByText(thread.title, { exact: false })).toBeNull();
    expect(activity().getAllByRole("link")).toHaveLength(1);
  });

  it("rereads newer ticket history pages with current source visibility and can return to the latest history", async () => {
    const created: CollaborationTimelineItem = {
      id: "evt_create",
      occurredAt: now,
      actor: thread.createdBy,
      activityType: "ticket.created",
      status: "open",
      subjects: [
        {
          visibility: "readable",
          entity: {
            ref: proposedDecision.ref,
            title: proposedDecision.question,
          },
        },
      ],
    };
    const unlinked: CollaborationTimelineItem = {
      id: "evt_unlink",
      occurredAt: now,
      actor: thread.createdBy,
      activityType: "ticket.discussion-unlinked",
      relationState: "removed",
      subjects: [
        {
          visibility: "readable",
          entity: { ref: thread.ref, title: thread.title },
        },
      ],
    };
    const priority: CollaborationTimelineItem = {
      id: "evt_priority",
      occurredAt: now,
      actor: thread.createdBy,
      activityType: "ticket.priority-changed",
      priority: { from: "low", to: "high", fromRevision: 1, toRevision: 2 },
      subjects: [],
    };
    const first = { items: [priority], nextCursor: "second" };
    const loadTicketTimeline = vi
      .fn<CollaborationClient["loadTicketTimeline"]>()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce({ items: [unlinked], nextCursor: "third" })
      .mockResolvedValueOnce({ items: [created], nextCursor: null })
      .mockResolvedValueOnce({ items: [created], nextCursor: null })
      .mockResolvedValueOnce(first)
      .mockResolvedValue({ items: [], nextCursor: null });
    renderPage(
      "ticket",
      ticket.current.ref.id,
      testClient({
        loadView: vi.fn().mockResolvedValue(ticket),
        loadTicketTimeline,
      }),
    );
    await screen.findByRole("heading", { name: ticket.current.title });
    const history = activity();
    await history.findByText("ticket.priority-changed");
    expect(history.queryByRole("button", { name: "较新一页" })).toBeNull();
    fireEvent.click(history.getByRole("button", { name: "查看更早的历史" }));
    expect(
      (
        await history.findByRole("link", { name: `打开讨论 ${thread.title}` })
      ).getAttribute("href"),
    ).toBe("/workspaces/wrk_main/threads/thr_source");
    expect(history.getByText(/已解除执行讨论/)).toBeTruthy();
    fireEvent.click(history.getByRole("button", { name: "查看更早的历史" }));
    expect(
      (
        await history.findByRole("link", {
          name: `打开决策 ${proposedDecision.question}`,
        })
      ).getAttribute("href"),
    ).toBe("/workspaces/wrk_main/decisions/dec_choice");
    expect(history.queryByText(thread.title, { exact: false })).toBeNull();
    expect(
      history.queryByRole("button", { name: "查看更早的历史" }),
    ).toBeNull();
    fireEvent.click(history.getByRole("button", { name: "较新一页" }));
    await history.findByText("ticket.created");
    expect(
      history.queryByRole("link", { name: `打开讨论 ${thread.title}` }),
    ).toBeNull();
    expect(history.queryByText("ticket.discussion-unlinked")).toBeNull();
    fireEvent.click(history.getByRole("button", { name: "返回最新历史" }));
    await history.findByText("ticket.priority-changed");
    expect(history.queryByRole("link")).toBeNull();
    expect(history.queryByRole("button", { name: "较新一页" })).toBeNull();
    expect(loadTicketTimeline.mock.calls.map((args) => args[2])).toEqual([
      undefined,
      "second",
      "third",
      "second",
      undefined,
    ]);
    fireEvent.focus(window);
    await screen.findByText(
      "当前尚无已投影 Activity；权威对象与来源关系仍由数据库保存。",
    );
    expect(activity().queryByRole("link")).toBeNull();
  });

  it.each([
    {
      sourceID: "msg_origin",
      threadID: null,
      readable: true,
      href: "/workspaces/wrk_main/channels/chn_team?message=msg_origin",
    },
    {
      sourceID: "msg_origin",
      threadID: "thr_reply",
      readable: true,
      href: "/workspaces/wrk_main/threads/thr_reply?message=msg_origin",
    },
    { sourceID: "msg_other", threadID: null, readable: true, href: null },
    { sourceID: null, threadID: null, readable: true, href: null },
    { sourceID: "msg_origin", threadID: null, readable: false, href: null },
  ])(
    "links only the readable creation message with a matching location ($sourceID, $threadID, $readable)",
    async ({ sourceID, threadID, readable, href }) => {
      const sourceMessage = sourceID
        ? { messageID: sourceID, channelID: "chn_team", threadID }
        : null;
      const subject = readable
        ? {
            visibility: "readable",
            entity: {
              ref: { type: "message", id: "msg_origin" },
              title: "Message",
            },
          }
        : { visibility: "restricted" };
      const loadTicketTimeline = vi.fn().mockResolvedValue({
        items: [
          {
            id: "evt_original",
            activityType: "ticket.created",
            occurredAt: now,
            actor: thread.createdBy,
            status: "open",
            subjects: [subject],
          },
        ],
        nextCursor: null,
      });
      renderPage(
        "ticket",
        ticket.current.ref.id,
        testClient({
          loadView: vi.fn().mockResolvedValue({ ...ticket, sourceMessage }),
          loadTicketTimeline,
        }),
      );
      await screen.findByText("ticket.created");
      if (href)
        expect(
          activity()
            .getByRole("link", { name: "打开原消息" })
            .getAttribute("href"),
        ).toBe(href);
      else {
        expect(activity().queryByRole("link")).toBeNull();
        expect(
          activity().getByText(readable ? "Message" : "受限对象 1"),
        ).toBeTruthy();
      }
    },
  );
});

describe("creating a document from a Ticket", () => {
  const relationPage = (title: string) => ({
    items: [
      {
        id: "rel_design",
        relation: {
          visibility: "readable" as const,
          direction: "outgoing" as const,
          relationType: "relates-to" as const,
          target: {
            ref: { type: "document" as const, id: "doc_design" },
            title,
          },
        },
      },
    ],
    nextCursor: null,
  });
  const button = (name: string) => screen.getByRole("button", { name });
  async function fillForm() {
    const form = await screen.findByRole("region", { name: "创建设计文档" });
    expect(within(form).getByText(/文档及全部历史对当前 Project/)).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("文档标题"), {
      target: { value: "合成设计" },
    });
    fireEvent.change(within(form).getByLabelText("Markdown 正文"), {
      target: { value: "合成正文" },
    });
  }
  afterEach(() => vi.restoreAllMocks());

  it("keeps the readable Ticket and document links on first read or downgrade, discarding a late preview", async () => {
    const readOnly = {
      ...ticket,
      capabilities: { changeStatus: false, createDocument: false },
    };
    const loadView = vi
      .fn()
      .mockResolvedValueOnce(readOnly)
      .mockResolvedValueOnce(ticket)
      .mockResolvedValueOnce(readOnly)
      .mockResolvedValue(ticket);
    let finishPreview!: (
      v: Awaited<ReturnType<typeof documentClient.preview>>,
    ) => void;
    const preview = vi.spyOn(documentClient, "preview").mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishPreview = resolve;
        }),
    );
    renderPage(
      "ticket",
      "tkt_one",
      testClient({
        loadView,
        loadRelations: vi.fn().mockResolvedValue(relationPage("已关联文档")),
      }),
    );
    await screen.findByText("已关联文档");
    expect(screen.queryByRole("region", { name: "创建设计文档" })).toBeNull();
    fireEvent.focus(window);
    await fillForm();
    fireEvent.click(button("预览文档"));
    fireEvent.focus(window);
    await screen.findByRole("link", { name: "打开关联文档" });
    expect(screen.queryByLabelText("Markdown 正文")).toBeNull();
    expect(preview.mock.calls[0]![3]!.aborted).toBe(true);
    await act(async () =>
      finishPreview({
        format: "nexus-markdown-view-v1",
        nodes: [
          {
            kind: "paragraph",
            children: [{ kind: "text", text: "迟到的预览" }],
          },
        ],
      }),
    );
    fireEvent.focus(window);
    expect(await screen.findByLabelText("文档标题")).toHaveProperty(
      "value",
      "",
    );
    expect(screen.getByLabelText("Markdown 正文")).toHaveProperty("value", "");
    expect(screen.queryByText("迟到的预览")).toBeNull();
  });

  it("forgets an uncertain creation when a fresh Ticket read confirms read-only access", async () => {
    const create = vi
      .spyOn(documentClient, "create")
      .mockRejectedValueOnce(new DocumentError("结果不明", 503));
    const loadView = vi
      .fn()
      .mockResolvedValueOnce(ticket)
      .mockResolvedValueOnce({
        ...ticket,
        capabilities: { changeStatus: false, createDocument: false },
      })
      .mockResolvedValue(ticket);
    renderPage("ticket", "tkt_one", testClient({ loadView }));
    await fillForm();
    fireEvent.click(button("创建设计文档"));
    await screen.findByRole("button", { name: "重试原创建操作" });
    fireEvent.focus(window);
    await screen.findByRole("heading", { name: "来源工单" });
    expect(screen.queryByRole("region", { name: "创建设计文档" })).toBeNull();
    fireEvent.focus(window);
    expect(await screen.findByLabelText("文档标题")).toHaveProperty(
      "value",
      "",
    );
    expect(screen.queryByRole("button", { name: "重试原创建操作" })).toBeNull();
    expect(create).toHaveBeenCalledOnce();
  });

  it("rereads the current relation page after creation and ignores its earlier response", async () => {
    const create = vi.spyOn(documentClient, "create").mockResolvedValue({
      ref: { type: "document", id: "doc_design" },
      applied_revision: 1,
    });
    let finishEarlier!: (page: ReturnType<typeof relationPage>) => void;
    const loadRelations = vi
      .fn<CollaborationClient["loadRelations"]>()
      .mockResolvedValueOnce({
        ...relationPage("第一页文档"),
        nextCursor: "second",
      })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishEarlier = resolve;
        }),
      )
      .mockResolvedValueOnce(relationPage("新文档的服务端标题"));
    const client = testClient({
      loadView: vi.fn().mockResolvedValue(ticket),
      loadRelations,
    });
    renderPage("ticket", "tkt_one", client);
    await fillForm();
    const list = within(
      await screen.findByRole("region", { name: "关联对象" }),
    );
    fireEvent.click(await list.findByRole("button", { name: "下一页" }));
    await waitFor(() => expect(loadRelations).toHaveBeenCalledTimes(2));
    fireEvent.click(button("创建设计文档"));
    await list.findByText("新文档的服务端标题");
    const result = screen.getByRole("link", { name: "打开设计文档" });
    expect(
      list.getByRole("link", { name: "打开关联文档" }).getAttribute("href"),
    ).toBe(result.getAttribute("href"));
    expect(loadRelations.mock.calls.map((call) => call[3])).toEqual([
      undefined,
      "second",
      "second",
    ]);
    expect(loadRelations.mock.calls[1]![4].aborted).toBe(true);
    await act(async () => finishEarlier(relationPage("过时标题")));
    expect(list.queryByText("过时标题")).toBeNull();
    expect(list.getByRole("button", { name: "上一页" })).toBeTruthy();
    expect(create).toHaveBeenCalledOnce();
    expect(client.loadView).toHaveBeenCalledOnce();
    expect(client.loadTicketTimeline).toHaveBeenCalledOnce();
    create.mockRejectedValueOnce(new DocumentError("本次创建结果未确认"));
    await fillForm();
    fireEvent.click(button("创建设计文档"));
    await screen.findByText("本次创建结果未确认");
    expect(screen.queryByRole("link", { name: "打开设计文档" })).toBeNull();
    expect(list.getByText("新文档的服务端标题")).toBeTruthy();
    expect(loadRelations).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["重试本页关联", "second"],
    ["返回本层首页", undefined],
  ] as const)(
    "clears a confirmed creation when %s loses access",
    async (recovery, cursor) => {
      const create = vi.spyOn(documentClient, "create").mockResolvedValue({
        ref: { type: "document", id: "doc_design" },
        applied_revision: 1,
      });
      const loadRelations = vi
        .fn()
        .mockResolvedValueOnce({
          ...relationPage("首页文档"),
          nextCursor: "second",
        })
        .mockResolvedValueOnce(relationPage("已有文档"))
        .mockRejectedValueOnce(
          new AuthRequestError("读取中断", { status: 503 }),
        )
        .mockRejectedValueOnce(
          new AuthRequestError("工单不可读", { status: 404 }),
        );
      renderPage(
        "ticket",
        "tkt_one",
        testClient({
          loadView: vi.fn().mockResolvedValue(ticket),
          loadRelations,
        }),
      );
      await fillForm();
      const list = within(screen.getByRole("region", { name: "关联对象" }));
      fireEvent.click(await list.findByRole("button", { name: "下一页" }));
      await list.findByText("已有文档");
      fireEvent.click(button("创建设计文档"));
      await screen.findByText("关联读取失败，请重新读取。");
      expect(screen.getByRole("link", { name: "打开设计文档" })).toBeTruthy();
      expect(screen.queryByText("已有文档")).toBeNull();
      fireEvent.click(button(recovery));
      await screen.findByRole("heading", { name: "无法读取这个协作对象" });
      expect(screen.queryByRole("link", { name: "打开设计文档" })).toBeNull();
      expect(screen.queryByRole("heading", { name: "来源工单" })).toBeNull();
      expect(screen.queryByRole("region", { name: "关联对象" })).toBeNull();
      expect(create).toHaveBeenCalledOnce();
      expect(loadRelations.mock.calls.map((call) => call[3])).toEqual([
        undefined,
        "second",
        "second",
        cursor,
      ]);
    },
  );

  it.each(["create", "preview"] as const)(
    "rechecks the source after refused %s and shows only newly authorized Ticket data",
    async (operation) => {
      const write = vi
        .spyOn(documentClient, operation)
        .mockRejectedValue(new DocumentError("文档操作被拒绝。", 403));
      let finish!: (value: CollaborationView) => void;
      const loadView = vi
        .fn()
        .mockResolvedValueOnce(ticket)
        .mockReturnValueOnce(
          new Promise((resolve) => {
            finish = resolve;
          }),
        );
      const loadRelations = vi
        .fn()
        .mockResolvedValueOnce(relationPage("旧关联标题"))
        .mockResolvedValueOnce(relationPage("最新关联标题"));
      renderPage("ticket", "tkt_one", testClient({ loadView, loadRelations }));
      await fillForm();
      await screen.findByText("旧关联标题");
      fireEvent.click(
        button(operation === "create" ? "创建设计文档" : "预览文档"),
      );
      await screen.findByRole("heading", { name: "正在读取协作对象" });
      expect(screen.queryByText("旧关联标题")).toBeNull();
      expect(screen.queryByDisplayValue("合成正文")).toBeNull();
      expect(screen.queryByRole("heading", { name: "来源工单" })).toBeNull();
      await act(async () =>
        finish({
          ...ticket,
          current: { ...ticket.current, title: "重新读取的工单" },
        }),
      );
      await screen.findByRole("heading", { name: "重新读取的工单" });
      await screen.findByText("最新关联标题");
      expect(screen.getByText(/文档表单已关闭/)).toBeTruthy();
      expect(screen.queryByLabelText("文档标题")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "重试原创建操作" }),
      ).toBeNull();
      expect(loadView.mock.calls[1]).toEqual([
        "wrk_main",
        "ticket",
        "tkt_one",
        expect.any(AbortSignal),
        "ticket-page",
      ]);
      expect(write).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["create", "preview"] as const)(
    "keeps the document form after a CSRF-rejected %s",
    async (operation) => {
      const write = vi
        .spyOn(documentClient, operation)
        .mockRejectedValue(
          new DocumentError(
            "安全校验失败，请重新登录。",
            403,
            undefined,
            "csrf_failed",
          ),
        );
      renderPage(
        "ticket",
        "tkt_one",
        testClient({ loadView: vi.fn().mockResolvedValue(ticket) }),
      );
      await fillForm();
      fireEvent.click(
        button(operation === "create" ? "创建设计文档" : "预览文档"),
      );

      await screen.findByText("安全校验失败，请重新登录。");
      const form = screen.getByRole("region", { name: "创建设计文档" });
      expect(within(form).getByLabelText("文档标题")).toHaveProperty(
        "value",
        "合成设计",
      );
      expect(within(form).getByLabelText("Markdown 正文")).toHaveProperty(
        "value",
        "合成正文",
      );
      expect(screen.queryByText(/文档表单已关闭/)).toBeNull();
      expect(write).toHaveBeenCalledOnce();
    },
  );

  it("keeps an unreadable Ticket empty and retries only its read after a temporary failure", async () => {
    const create = vi
      .spyOn(documentClient, "create")
      .mockRejectedValue(new DocumentError("文档不可用", 404));
    const loadView = vi
      .fn()
      .mockResolvedValueOnce(ticket)
      .mockRejectedValueOnce(
        new CollaborationRequestError("工单读取中断", { status: 503 }),
      )
      .mockRejectedValueOnce(
        new CollaborationRequestError("没有工单读权", { status: 404 }),
      );
    renderPage(
      "ticket",
      "tkt_one",
      testClient({
        loadView,
        loadRelations: vi.fn().mockResolvedValue(relationPage("已有文档")),
      }),
    );
    await fillForm();
    fireEvent.click(button("创建设计文档"));
    await screen.findByText("工单读取中断");
    fireEvent.click(button("重新读取"));
    await screen.findByText("没有工单读权");
    expect(screen.queryByText("已有文档")).toBeNull();
    expect(screen.queryByText("来源工单")).toBeNull();
    expect(screen.queryByText(/文档表单已关闭/)).toBeNull();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("preserves an uncertain create through a source refresh and retries only the original input", async () => {
    const create = vi
      .spyOn(documentClient, "create")
      .mockRejectedValueOnce(new DocumentError("结果不明"))
      .mockResolvedValueOnce({
        ref: { type: "document", id: "doc_design" },
        applied_revision: 1,
      });
    const loadView = vi.fn().mockResolvedValue(ticket);
    const loadRelations = vi
      .fn()
      .mockResolvedValueOnce({ items: [], nextCursor: null })
      .mockResolvedValue(relationPage("已创建的设计"));
    renderPage("ticket", "tkt_one", testClient({ loadView, loadRelations }));
    await fillForm();
    fireEvent.click(button("创建设计文档"));
    await screen.findByText("结果不明");
    expect(loadRelations).toHaveBeenCalledTimes(1);
    fireEvent.focus(window);
    await waitFor(() => expect(loadView).toHaveBeenCalledTimes(2));
    const retry = await screen.findByRole("button", { name: "重试原创建操作" });
    await screen.findByText("已创建的设计");
    expect(screen.getByLabelText("文档标题")).toHaveProperty("disabled", true);
    expect(create).toHaveBeenCalledTimes(1);
    fireEvent.click(retry);
    expect(
      (await screen.findByRole("link", { name: "打开设计文档" })).getAttribute(
        "href",
      ),
    ).toBe("/workspaces/wrk_main/documents/doc_design");
    await waitFor(() => expect(loadRelations).toHaveBeenCalledTimes(3));
    expect(
      await screen.findAllByRole("link", { name: "打开关联文档" }),
    ).toHaveLength(1);
    expect(create).toHaveBeenCalledTimes(2);
    expect(loadView).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]!.slice(0, 3)).toEqual(
      create.mock.calls[0]!.slice(0, 3),
    );
  });

  it("clears a pending creation on loss of source access and ignores its late success", async () => {
    let finish!: (
      value: Awaited<ReturnType<typeof documentClient.create>>,
    ) => void;
    const create = vi.spyOn(documentClient, "create").mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const loadView = vi
      .fn()
      .mockResolvedValueOnce(ticket)
      .mockRejectedValueOnce(
        new CollaborationRequestError("工单读权已撤销", { status: 403 }),
      )
      .mockResolvedValueOnce(ticket);
    renderPage("ticket", "tkt_one", testClient({ loadView }));
    await fillForm();
    fireEvent.click(button("创建设计文档"));
    const signal = create.mock.calls[0]![3]!;
    fireEvent.focus(window);
    await screen.findByText("工单读权已撤销");
    expect(signal.aborted).toBe(true);
    await act(async () =>
      finish({
        ref: { type: "document", id: "doc_stale" },
        applied_revision: 1,
      }),
    );
    fireEvent.click(button("重新读取"));
    expect(await screen.findByLabelText("文档标题")).toHaveProperty(
      "value",
      "",
    );
    expect(screen.queryByRole("link", { name: "打开设计文档" })).toBeNull();
    expect(screen.queryByRole("button", { name: "重试原创建操作" })).toBeNull();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("returns an expired preview session to login without reloading the Ticket", async () => {
    vi.spyOn(documentClient, "preview").mockRejectedValueOnce(
      new DocumentError("会话已失效。", 401),
    );
    const expired = vi.fn();
    const loadView = vi.fn().mockResolvedValue(ticket);
    render(
      <CollaborationPage
        workspaceID="wrk_main"
        entityType="ticket"
        entityID="tkt_one"
        client={testClient({ loadView })}
        onSessionExpired={expired}
      />,
    );
    await fillForm();
    fireEvent.click(button("预览文档"));
    await waitFor(() => expect(expired).toHaveBeenCalledOnce());
    expect(screen.queryByRole("heading", { name: "来源工单" })).toBeNull();
    expect(screen.queryByLabelText("Markdown 正文")).toBeNull();
    expect(loadView).toHaveBeenCalledTimes(1);
  });
});

function renderPage(
  entityType: "thread" | "decision" | "ticket",
  entityID: string,
  client: CollaborationClient,
  options: { createOperationID?: () => string } = {},
): ReturnType<typeof render> {
  return render(
    <CollaborationPage
      client={client}
      createOperationID={options.createOperationID}
      entityID={entityID}
      entityType={entityType}
      onSessionExpired={vi.fn()}
      workspaceID="wrk_main"
    />,
  );
}

function testClient(
  overrides: Partial<CollaborationClient> = {},
): CollaborationClient {
  return {
    reviewDecision: vi.fn(),
    loadDecisionReviews: vi
      .fn()
      .mockResolvedValue({ items: [], nextAfter: null }),
    changeTicketStatus: vi.fn(),
    loadView: vi.fn().mockResolvedValue(threadView),
    loadTicketTimeline: vi
      .fn()
      .mockResolvedValue({ items: [], nextCursor: null }),
    loadRelations: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    proposeDecision: vi.fn(),
    acceptDecision: vi.fn(),
    rejectDecision: vi.fn(),
    supersedeDecision: vi.fn(),
    createTicket: vi.fn(),
    ...overrides,
  };
}
