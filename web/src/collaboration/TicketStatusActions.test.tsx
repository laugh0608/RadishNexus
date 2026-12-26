import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockPageProject } from "../test/collaboration-page";
import { AuthRequestError } from "../auth/api";
import { CollaborationPage } from "./CollaborationPage";
import {
  CollaborationRequestError,
  type CollaborationClient,
  type CollaborationView,
  type TicketCurrent,
} from "./api";
vi.mock("./TicketComponents", () => ({ TicketComponents: () => null }));
vi.mock("../document/useTicketDocumentCreation", () => ({
  useTicketDocumentCreation: () => null,
}));
beforeEach(mockPageProject);

const current: TicketCurrent = {
  ref: { type: "ticket", id: "tkt_one" },
  project: { type: "project", id: "prj_one" },
  title: "执行事项",
  status: "open",
  statusRevision: 1,
  createdBy: { kind: "user", id: "usr_one" },
  createdAt: "2026-10-13T01:00:00Z",
  updatedAt: "2026-10-13T01:00:00Z",
};
function view(
  status: TicketCurrent["status"] = "open",
  statusRevision = 1,
  changeStatus = true,
): CollaborationView {
  return {
    current: { ...current, status, statusRevision },
    capabilities: { changeStatus },
    relations: [],
    timeline: [],
  };
}
function setup(
  change = vi.fn(),
  load = vi.fn().mockResolvedValue(view()),
  loadTicketTimeline = vi
    .fn<CollaborationClient["loadTicketTimeline"]>()
    .mockResolvedValue({ items: [], nextCursor: null }),
) {
  const client: CollaborationClient = {
    reviewDecision: vi.fn(),
    loadDecisionReviews: vi
      .fn()
      .mockResolvedValue({ items: [], nextAfter: null }),
    loadView: load,
    loadTicketTimeline,
    loadRelations: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    changeTicketStatus: change,
    proposeDecision: vi.fn(),
    acceptDecision: vi.fn(),
    rejectDecision: vi.fn(),
    supersedeDecision: vi.fn(),
    createTicket: vi.fn(),
  };
  const expired = vi.fn(),
    id = vi.fn().mockReturnValue("web:status-one");
  const ui = render(
    <CollaborationPage
      workspaceID="wrk_main"
      entityType="ticket"
      entityID="tkt_one"
      client={client}
      createOperationID={id}
      onSessionExpired={expired}
    />,
  );
  return { client, load, change, expired, id, ...ui };
}
async function button(name: string) {
  return screen.findByRole("button", { name });
}
describe("Ticket status actions", () => {
  it("requires explicit confirmation and reloads authoritative current after applied result", async () => {
    const change = vi.fn().mockResolvedValue({
      ticket: current.ref,
      appliedStatus: "done",
      appliedStatusRevision: 2,
    });
    const load = vi
      .fn()
      .mockResolvedValueOnce(view())
      .mockResolvedValue(view("open", 3));
    setup(change, load);
    fireEvent.click(await button("标记完成"));
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(await button("确认标记完成"));
    expect(await screen.findByText("当前：待开始 · 状态版本 3")).toBeDefined();
    expect(screen.getByText(/已确认原操作：已完成（版本 2）/)).toBeDefined();
    expect(change).toHaveBeenCalledWith(
      "wrk_main",
      "tkt_one",
      {
        clientOperationID: "web:status-one",
        baseStatusRevision: 1,
        toStatus: "done",
        confirmed: true,
      },
      expect.any(AbortSignal),
    );
  });
  it("retains unknown payload through refresh and never infers own success from matching state", async () => {
    const change = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("connection lost"))
      .mockResolvedValue({
        ticket: current.ref,
        appliedStatus: "in-progress",
        appliedStatusRevision: 2,
      });
    const load = vi
      .fn()
      .mockResolvedValueOnce(view())
      .mockResolvedValue(view("in-progress", 2));
    const { id } = setup(change, load);
    fireEvent.click(await button("开始处理"));
    await button("重试原状态操作");
    fireEvent.click(await button("刷新工单状态"));
    expect(await screen.findByText("当前：处理中 · 状态版本 2")).toBeDefined();
    expect(screen.queryByRole("button", { name: "标记完成" })).toBeNull();
    fireEvent.click(await button("重试原状态操作"));
    await waitFor(() => expect(change).toHaveBeenCalledTimes(2));
    expect(change.mock.calls[0][2]).toEqual(change.mock.calls[1][2]);
    expect(id).toHaveBeenCalledOnce();
  });
  it("clears stale confirmation on conflict and permits a fresh selection only after read", async () => {
    const change = vi
      .fn()
      .mockRejectedValue(
        new CollaborationRequestError("conflict", { status: 409 }),
      );
    setup(
      change,
      vi.fn().mockResolvedValueOnce(view()).mockResolvedValue(view("done", 2)),
    );
    fireEvent.click(await button("开始处理"));
    await button("重新打开");
    expect(screen.getByText(/本次未应用/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "重试原状态操作" })).toBeNull();
    fireEvent.click(await button("重新打开"));
    expect(change).toHaveBeenCalledOnce();
    await button("确认重新打开");
  });
  it("hides writes after permission downgrade and removes uncertain commands", async () => {
    const change = vi.fn().mockRejectedValue(new TypeError("lost"));
    setup(
      change,
      vi
        .fn()
        .mockResolvedValueOnce(view())
        .mockResolvedValue(view("open", 1, false)),
    );
    fireEvent.click(await button("开始处理"));
    await button("重试原状态操作");
    fireEvent.focus(window);
    expect(await screen.findByText(/当前工单只读/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "重试原状态操作" })).toBeNull();
  });
  it.each([401, 404])(
    "clears readable content and commands on %s",
    async (status) => {
      const { expired } = setup(
        vi
          .fn()
          .mockRejectedValue(
            new CollaborationRequestError("unavailable", { status }),
          ),
      );
      fireEvent.click(await button("开始处理"));
      expect(await screen.findByRole("alert")).toBeDefined();
      expect(screen.queryByText("执行事项")).toBeNull();
      expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    },
  );
  it("aborts an in-flight action on refresh and ignores its late success", async () => {
    let finish!: (value: unknown) => void;
    const change = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    setup(
      change,
      vi
        .fn()
        .mockResolvedValueOnce(view())
        .mockResolvedValue(view("canceled", 2)),
    );
    fireEvent.click(await button("开始处理"));
    fireEvent.click(await button("刷新工单状态"));
    expect(await screen.findByText("当前：已取消 · 状态版本 2")).toBeDefined();
    expect(change.mock.calls[0][3].aborted).toBe(true);
    await act(async () =>
      finish({
        ticket: current.ref,
        appliedStatus: "in-progress",
        appliedStatusRevision: 2,
      }),
    );
    expect(screen.queryByText(/已确认原操作/)).toBeNull();
    await button("重试原状态操作");
  });
  it("revalidates on restored history and clears the old confirmation", async () => {
    const { load } = setup();
    fireEvent.click(await button("取消工单"));
    await button("确认取消工单");
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    await button("取消工单");
    expect(load).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "确认取消工单" })).toBeNull();
  });
});

describe("Ticket history paging", () => {
  const empty = { items: [], nextCursor: null };
  const more = { items: [], nextCursor: "older" };
  function threePageHistory() {
    return vi
      .fn<CollaborationClient["loadTicketTimeline"]>()
      .mockResolvedValueOnce(more)
      .mockResolvedValueOnce({ items: [], nextCursor: "oldest" })
      .mockResolvedValueOnce(empty);
  }
  async function returnFromThirdPage() {
    fireEvent.click(await button("查看更早的历史"));
    fireEvent.click(await button("查看更早的历史"));
    fireEvent.click(await button("较新一页"));
  }
  it("restarts a stale newer-page cursor once and keeps a first-page failure local", async () => {
    const loadHistory = threePageHistory()
      .mockRejectedValueOnce(new AuthRequestError("stale", { status: 409 }))
      .mockRejectedValueOnce(new AuthRequestError("conflict", { status: 409 }))
      .mockResolvedValueOnce(empty);
    const { load } = setup(undefined, undefined, loadHistory);
    await returnFromThirdPage();
    const retry = await button("重新读取历史");
    expect(screen.queryByRole("button", { name: "返回最新历史" })).toBeNull();
    fireEvent.click(retry);
    await screen.findByText(/当前尚无已投影 Activity/);
    expect(loadHistory.mock.calls.map((args) => args[2])).toEqual([
      undefined,
      "older",
      "oldest",
      "older",
      undefined,
      undefined,
    ]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(await button("标记完成")).toBeDefined();
  });

  it("retries the failed newer page without discarding the cursor or reloading detail", async () => {
    const history = threePageHistory()
      .mockRejectedValueOnce(
        new AuthRequestError("unavailable", { status: 503 }),
      )
      .mockResolvedValueOnce(empty);
    const { load } = setup(undefined, undefined, history);
    await returnFromThirdPage();
    fireEvent.click(await button("重新读取历史"));
    await button("返回最新历史");
    expect(history.mock.calls.map((args) => args[2])).toEqual([
      undefined,
      "older",
      "oldest",
      "older",
      "older",
    ]);
    expect(load).toHaveBeenCalledTimes(1);
  });
  it("can return to the latest history directly from a failed page and read the current source", async () => {
    const history = threePageHistory()
      .mockRejectedValueOnce(
        new AuthRequestError("unavailable", { status: 503 }),
      )
      .mockResolvedValueOnce({
        nextCursor: null,
        items: [
          {
            id: "evt_new_discussion",
            activityType: "ticket.discussion-linked",
            relationState: "active",
            actor: current.createdBy,
            occurredAt: current.updatedAt,
            subjects: [
              {
                visibility: "readable",
                entity: {
                  ref: { type: "thread", id: "thr_current" },
                  title: "最新执行讨论",
                },
              },
            ],
          },
        ],
      });
    const { load, change } = setup(undefined, undefined, history);
    await returnFromThirdPage();
    await screen.findByText("工单历史读取失败。");
    expect(screen.queryByRole("button", { name: "较新一页" })).toBeNull();
    fireEvent.click(await button("返回最新历史"));

    const source = await screen.findByRole("link", {
      name: "打开讨论 最新执行讨论",
    });
    expect(source.getAttribute("href")).toBe(
      "/workspaces/wrk_main/threads/thr_current",
    );
    expect(screen.queryByRole("button", { name: "返回最新历史" })).toBeNull();
    expect(history.mock.calls.map((args) => args[2])).toEqual([
      undefined,
      "older",
      "oldest",
      "older",
      undefined,
    ]);
    expect(load).toHaveBeenCalledOnce();
    expect(change).not.toHaveBeenCalled();
  });
  it("clears the Ticket and history if access is lost when returning from a failed page", async () => {
    const history = threePageHistory()
      .mockRejectedValueOnce(
        new AuthRequestError("unavailable", { status: 503 }),
      )
      .mockRejectedValueOnce(
        new AuthRequestError("not found", { status: 404 }),
      );
    const { expired } = setup(undefined, undefined, history);
    await returnFromThirdPage();
    await screen.findByText("工单历史读取失败。");
    fireEvent.click(await button("返回最新历史"));

    await screen.findByRole("heading", { name: "无法读取这个协作对象" });
    expect(screen.queryByRole("heading", { name: current.title })).toBeNull();
    expect(screen.queryByRole("region", { name: "Activity" })).toBeNull();
    expect(screen.queryByRole("button", { name: "标记完成" })).toBeNull();
    expect(history.mock.calls.at(-1)?.[2]).toBeUndefined();
    expect(expired).not.toHaveBeenCalled();
  });
  it.each([401, 403, 404])(
    "clears protected details after a %d response on the way back",
    async (status) => {
      const loadHistory = threePageHistory().mockRejectedValueOnce(
        new AuthRequestError("unavailable", { status }),
      );
      const { expired } = setup(undefined, undefined, loadHistory);
      await returnFromThirdPage();
      await screen.findByRole("heading", { name: "无法读取这个协作对象" });
      expect(screen.queryByRole("button", { name: "标记完成" })).toBeNull();
      expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    },
  );
  it("discards a newer page that arrives after switching Tickets", async () => {
    type HistoryPage = Awaited<
      ReturnType<CollaborationClient["loadTicketTimeline"]>
    >;
    let finish!: (page: HistoryPage) => void;
    const loadHistory = threePageHistory()
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce(empty);
    const { client, expired, rerender } = setup(
      undefined,
      undefined,
      loadHistory,
    );
    await returnFromThirdPage();
    await waitFor(() => expect(loadHistory).toHaveBeenCalledTimes(4));
    rerender(
      <CollaborationPage
        workspaceID="wrk_main"
        entityType="ticket"
        entityID="tkt_other"
        client={client}
        onSessionExpired={expired}
      />,
    );
    await waitFor(() => expect(loadHistory).toHaveBeenCalledTimes(5));
    expect(loadHistory.mock.calls[3]![3].aborted).toBe(true);
    await act(async () =>
      finish({
        nextCursor: "older",
        items: [
          {
            id: "evt_old_source",
            activityType: "ticket.created",
            status: "open",
            actor: current.createdBy,
            occurredAt: current.createdAt,
            subjects: [
              {
                visibility: "readable",
                entity: {
                  ref: { type: "decision", id: "dec_old" },
                  title: "旧工单来源",
                },
              },
            ],
          },
        ],
      }),
    );
    expect(screen.queryByText("ticket.created")).toBeNull();
    expect(screen.queryByRole("link", { name: /旧工单来源/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "查看更早的历史" })).toBeNull();
  });
});
