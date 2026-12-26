import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import {
  mockPageProject,
  thread,
  threadView,
} from "../test/collaboration-page";
import { configurationClient } from "../workspace/configuration-api";
import { browserCollaborationClient, CollaborationRequestError } from "./api";
import { CollaborationPage } from "./CollaborationPage";
import { executionClient } from "./execution-api";
import {
  threadDeliveryClient,
  type DeliveryTicket,
} from "./thread-delivery-api";

const first: DeliveryTicket = {
  id: "tkt_one",
  title: "同题工单",
  status: "open",
  origins: ["execution-discussion"],
};
const second: DeliveryTicket = {
  ...first,
  id: "tkt_two",
  origins: ["decision-origin"],
};
const run = {
  id: "cir_shared",
  status: "succeeded" as const,
  completedAt: thread.createdAt,
  component: { id: "cmp_service", name: "服务" },
};
const deployment = {
  id: "dpl_late",
  status: "failed" as const,
  completedAt: thread.createdAt,
  environment: { id: "env_late", name: "延迟环境" },
};
const page = <T,>(...items: T[]) => ({ items, nextCursor: null });
const lost = (status = 404) => new AuthRequestError("无法读取", { status });
const delivery = () =>
  within(screen.getByRole("region", { name: "执行与交付" }));
const question = () => screen.getByLabelText("Decision 问题");
const readDraft = () => expect(question()).toHaveProperty("value", "仅本地");
const click = async (name: RegExp, index = 0) => {
  const buttons = await delivery().findAllByRole("button", { name });
  fireEvent.click(buttons[index]!);
};
function expectHidden() {
  expect(screen.queryByText(thread.title)).toBeNull();
  expect(screen.queryByLabelText("Decision 问题")).toBeNull();
  expect(screen.queryByRole("region", { name: "执行与交付" })).toBeNull();
  expect(
    document.querySelector(
      "a[href*='tkt_'],a[href*='cir_'],a[href*='dpl_'],a[href*='env_']",
    ),
  ).toBeNull();
}

beforeEach(mockPageProject);
afterEach(() => vi.restoreAllMocks());

function mountThread() {
  const loadView = vi.fn().mockResolvedValue(threadView);
  const relations = vi.spyOn(executionClient, "list").mockResolvedValue({
    ...page({ ...first, canUnlink: false }),
    canWrite: false,
  });
  vi.spyOn(executionClient, "replies").mockResolvedValue({
    messages: [],
    olderCursor: null,
    canReply: true,
  });
  const tickets = vi
    .spyOn(threadDeliveryClient, "tickets")
    .mockResolvedValue(page(first, second));
  const builds = vi
    .spyOn(threadDeliveryClient, "runs")
    .mockResolvedValue(page(run));
  const deployments = vi
    .spyOn(threadDeliveryClient, "deployments")
    .mockResolvedValue(page(deployment));
  const onSessionExpired = vi.fn();
  render(
    <CollaborationPage
      workspaceID="wrk_main"
      entityType="thread"
      entityID={thread.ref.id}
      onSessionExpired={onSessionExpired}
      client={{
        ...browserCollaborationClient,
        loadView,
        loadRelations: vi.fn().mockResolvedValue(page()),
      }}
    />,
  );
  return {
    loadView,
    relations,
    tickets,
    builds,
    deployments,
    onSessionExpired,
  };
}

async function openThread() {
  const scope = mountThread();
  await screen.findByText(thread.title);
  fireEvent.change(question(), { target: { value: "仅本地" } });
  await delivery().findAllByRole("button", { name: /展开构建/ });
  return scope;
}

it("stops sibling reads while rechecking a lost deployment path, even if the project read fails", async () => {
  const { deployments, builds, loadView } = await openThread();
  await click(/展开构建/);
  await click(/展开构建/);
  let finish!: () => void;
  deployments
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(page(deployment));
        }),
    )
    .mockRejectedValueOnce(lost());
  await waitFor(() =>
    expect(
      delivery().getAllByRole("button", { name: /展开部署/ }),
    ).toHaveLength(2),
  );
  await click(/展开部署/, 1);
  const signal = deployments.mock.calls[0]![5];
  vi.mocked(configurationClient.read).mockRejectedValueOnce(lost(503));
  builds.mockRejectedValueOnce(lost(503));
  await click(/展开部署/);
  await screen.findByText("无法读取所属项目，请重试。");
  expectHidden();
  expect(signal.aborted).toBe(true);
  await act(async () => finish());
  expectHidden();
  expect(loadView).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
  await screen.findByText(thread.title);
  readDraft();
  expect(screen.queryByText(/延迟环境/)).toBeNull();
  expect(builds).toHaveBeenCalledTimes(2);
});

it.each([403, 404])(
  "discards the draft if the Thread itself rejects the recheck (%i)",
  async (status) => {
    const { builds, loadView, onSessionExpired } = await openThread();
    builds.mockRejectedValueOnce(lost(status));
    loadView.mockRejectedValueOnce(
      new CollaborationRequestError("讨论已失权", { status }),
    );
    await click(/展开构建/);
    await screen.findByText("讨论已失权");
    expectHidden();
    expect(onSessionExpired).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
    await screen.findByText(thread.title);
    expect(question()).toHaveProperty("value", "");
  },
);

it("reopens only the verified Ticket's builds after a deployment link disappears", async () => {
  const { deployments, builds, tickets, loadView } = await openThread();
  await click(/展开构建/);
  deployments.mockRejectedValueOnce(lost());
  builds.mockResolvedValueOnce(page());
  await click(/展开部署/);
  await screen.findByText("该工单暂无可读的构建关联。");
  expect(loadView).toHaveBeenCalledTimes(2);
  expect(tickets).toHaveBeenCalledTimes(2);
  expect(builds.mock.calls.map((c) => c.slice(2, 4))).toEqual([
    [first.id, undefined],
    [first.id, undefined],
  ]);
  readDraft();
  expect(delivery().queryByText(run.id)).toBeNull();
  expect(deployments).toHaveBeenCalledTimes(1);
});

it.each([false, true])(
  "refreshes both panels after unlink and respects another origin (%s)",
  async (remaining) => {
    const { tickets, builds, relations } = await openThread();
    relations.mockResolvedValue({
      items: [],
      nextCursor: null,
      canWrite: false,
    });
    tickets.mockResolvedValue(
      remaining
        ? page<DeliveryTicket>(
            { ...first, origins: ["message-origin"] },
            second,
          )
        : page(second),
    );
    if (remaining) {
      // Another origin keeps the nested path readable, so it won't return 404.
      await click(/重新读取执行与交付/);
    } else {
      builds.mockRejectedValueOnce(lost());
      await click(/展开构建/);
    }
    await screen.findByText("当前没有可访问的关联。");
    await delivery().findAllByRole("link", { name: /同题工单/ });
    expect(
      document.querySelectorAll('a[href$="/tickets/tkt_one"]'),
    ).toHaveLength(remaining ? 1 : 0);
    expect(delivery().queryByText(/执行讨论/)).toBeNull();
    expect(document.querySelector('a[href$="/tickets/tkt_two"]')).toBeTruthy();
    readDraft();
  },
);

it.each(["重新读取执行与交付", "刷新关联"])(
  "rechecks the other panel on %s",
  async (name) => {
    const { relations, tickets } = await openThread();
    relations.mockResolvedValue({
      items: [],
      nextCursor: null,
      canWrite: false,
    });
    tickets.mockResolvedValue(page(second));
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() =>
      expect(
        document.querySelectorAll('a[href$="/tickets/tkt_one"]'),
      ).toHaveLength(0),
    );
    expect(await screen.findByText("当前没有可访问的关联。")).toBeTruthy();
    expect(
      await delivery().findByRole("link", { name: /同题工单/ }),
    ).toHaveProperty("pathname", "/workspaces/wrk_main/tickets/tkt_two");
    readDraft();
  },
);

it.each([true, false])(
  "pauses hidden Thread reads and restores only a verified draft (access %s)",
  async (allowed) => {
    const { deployments, loadView } = await openThread();
    const visible = vi.spyOn(document, "visibilityState", "get");
    let finish!: () => void;
    deployments.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(page(deployment));
        }),
    );
    await click(/展开构建/);
    await click(/展开部署/);
    visible.mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    expectHidden();
    expect(deployments.mock.calls[0]![5].aborted).toBe(true);
    fireEvent.focus(window);
    await act(async () => finish());
    expectHidden();
    expect(loadView).toHaveBeenCalledTimes(1);
    if (!allowed)
      loadView.mockRejectedValueOnce(
        new CollaborationRequestError("项目已失权", { status: 404 }),
      );
    visible.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));
    if (!allowed) {
      await screen.findByText("项目已失权");
      expectHidden();
      fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
    }
    await screen.findByText(thread.title);
    expect(question()).toHaveProperty("value", allowed ? "仅本地" : "");
    expect(screen.queryByText(/延迟环境/)).toBeNull();
  },
);

it("clears a nested 401 without retrying the Thread", async () => {
  const { deployments, loadView, onSessionExpired } = await openThread();
  deployments.mockRejectedValueOnce(lost(401));
  await click(/展开构建/);
  await click(/展开部署/);
  await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
  expectHidden();
  expect(loadView).toHaveBeenCalledTimes(1);
});

it("only retries the failed builds after a fresh Thread and Ticket read", async () => {
  const { builds, deployments, loadView, tickets } = await openThread();
  await click(/展开构建/);
  deployments.mockRejectedValueOnce(lost());
  builds.mockRejectedValueOnce(lost(503));
  tickets.mockResolvedValue(page(first));
  await click(/展开部署/);
  await screen.findByRole("button", { name: "重试本页构建" });
  expect(loadView).toHaveBeenCalledTimes(2);
  expect(tickets).toHaveBeenCalledTimes(2);
  expect(delivery().queryByText(run.id)).toBeNull();
  expect(document.querySelector('a[href$="/tickets/tkt_two"]')).toBeNull();
  readDraft();
  await click(/重试本页构建/);
  await delivery().findByText(run.id);
  expect(builds.mock.calls.map((c) => c.slice(2, 4))).toEqual(
    Array(3).fill([first.id, undefined]),
  );
  expect(loadView).toHaveBeenCalledTimes(2);
  expect(deployments).toHaveBeenCalledTimes(1);
});

it("stops after a second path denial and does not keep expanding on return", async () => {
  const { builds, deployments, loadView, tickets } = await openThread();
  await click(/展开构建/);
  deployments.mockRejectedValueOnce(lost());
  builds.mockRejectedValue(lost());
  await click(/展开部署/);
  await waitFor(() => expect(tickets).toHaveBeenCalledTimes(3));
  await delivery().findByRole("button", { name: "展开构建 · tkt_one" });
  expect(loadView).toHaveBeenCalledTimes(3);
  expect(builds).toHaveBeenCalledTimes(2);
  expect(deployments).toHaveBeenCalledTimes(1);
  readDraft();
});

it("clears all Thread content when delivery Tickets reject the verified parent", async () => {
  const { tickets, deployments, builds } = await openThread();
  await click(/展开构建/);
  deployments.mockRejectedValueOnce(lost());
  tickets.mockRejectedValueOnce(lost());
  await click(/展开部署/);
  await screen.findByText("当前权限已变化，请重新读取。");
  expectHidden();
  expect(builds).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
  await screen.findByText(thread.title);
  expect(question()).toHaveProperty("value", "");
});

it("does not reopen builds on a later visit to the first page", async () => {
  const { tickets, deployments, builds } = await openThread();
  await click(/展开构建/);
  deployments.mockRejectedValueOnce(lost());
  tickets
    .mockResolvedValueOnce({ ...page(first), nextCursor: "second" })
    .mockResolvedValueOnce(page(second))
    .mockResolvedValue(page(first));
  await click(/展开部署/);
  await waitFor(() => expect(builds).toHaveBeenCalledTimes(2));
  await screen.findByRole("button", { name: "收起构建 · tkt_one" });
  await click(/下一页/);
  await screen.findByRole("button", { name: "展开构建 · tkt_two" });
  await click(/上一页/);
  await screen.findByRole("button", { name: "展开构建 · tkt_one" });
  expect(builds).toHaveBeenCalledTimes(2);
});

it("waits for visibility before the very first Thread read", async () => {
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("hidden");
  const { loadView, tickets } = mountThread();
  fireEvent.focus(window);
  expect(loadView).not.toHaveBeenCalled();
  expectHidden();
  visibility.mockReturnValue("visible");
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByRole("button", { name: "展开构建 · tkt_one" });
  expect(loadView).toHaveBeenCalledTimes(1);
  expect(tickets).toHaveBeenCalledTimes(1);
});

it.each([404, 503])(
  "keeps an unknown operation only across a transient Thread recheck (%i)",
  async (status) => {
    const { loadView, relations } = await openThread();
    const linked = {
      ...page({
        id: first.id,
        title: first.title,
        linkID: "lnk_one",
        canUnlink: true,
      }),
      canWrite: true,
    };
    relations.mockResolvedValue(linked);
    const command = vi
      .spyOn(executionClient, "discussion")
      .mockRejectedValueOnce(lost(503))
      .mockResolvedValue(undefined);
    await click(/重新读取执行与交付/);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "解除关联 同题工单 · tkt_one",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "确认解除关联" }));
    const retry = { name: "重试原操作 · 解除讨论关联" };
    await screen.findByRole("button", retry);
    loadView.mockRejectedValueOnce(
      new CollaborationRequestError("复查失败", { status }),
    );
    await click(/重新读取执行与交付/);
    await screen.findByText("复查失败");
    expectHidden();
    let finish!: () => void;
    relations.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(linked);
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
    const panel = await screen.findByRole("region", { name: "关联工单" });
    await within(panel).findByText("正在读取关联…");
    expect(screen.queryByRole("button", retry)).toBeNull();
    await act(async () => finish());
    expect(command).toHaveBeenCalledTimes(1);
    if (status === 404) {
      expect(screen.queryByRole("button", retry)).toBeNull();
      return;
    }
    fireEvent.click(await screen.findByRole("button", retry));
    await waitFor(() => expect(command).toHaveBeenCalledTimes(2));
    expect(command.mock.calls[0]!.slice(0, 5)).toEqual(
      command.mock.calls[1]!.slice(0, 5),
    );
  },
);
