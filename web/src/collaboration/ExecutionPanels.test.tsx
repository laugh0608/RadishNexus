import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { MessageWorkButton, ExecutionDiscussions } from "./ExecutionPanels";
import { executionClient } from "./execution-api";
import { useExecutionWrite } from "./execution-write";
import { projectTicketsClient } from "../workspace/project-tickets-api";
import { browserDiscoveryClient } from "../workspace/api";
import * as threadDiscovery from "../channel/channel-threads-api";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const onSessionExpired = vi.fn();
const onSourceUnavailable = vi.fn();

function MessageHarness({
  revalidating = false,
  message = "msg_source",
}: {
  revalidating?: boolean;
  message?: string;
}) {
  const write = useExecutionWrite({ onSessionExpired });
  if (revalidating) return <p>正在核对页面权限</p>;
  return (
    <MessageWorkButton
      workspace="wrk_one"
      channel="chn_one"
      message={message}
      write={write}
      onSessionExpired={onSessionExpired}
      onSourceUnavailable={onSourceUnavailable}
    />
  );
}

const ticketPage = {
  items: [{ id: "tkt_first", title: "首页工单", canUnlink: false }],
  nextCursor: "second",
  canWrite: true,
};

it("retries only the failed message ticket page and uses the returned create capability", async () => {
  const list = vi
    .spyOn(executionClient, "list")
    .mockResolvedValueOnce(ticketPage)
    .mockRejectedValueOnce(new AuthRequestError("unavailable", { status: 503 }))
    .mockResolvedValueOnce({
      items: [{ id: "tkt_second", title: "第二页工单", canUnlink: false }],
      nextCursor: null,
      canWrite: false,
    });
  const create = vi.spyOn(executionClient, "create");
  render(<MessageHarness />);
  fireEvent.click(screen.getByRole("button", { name: "此消息的工单" }));
  await screen.findByLabelText("工单标题");
  fireEvent.click(screen.getByRole("button", { name: "下一页工单" }));
  const retry = await screen.findByRole("button", { name: "重试本页工单" });
  expect(screen.queryByRole("link", { name: "首页工单" })).toBeNull();
  expect(screen.queryByLabelText("工单标题")).toBeNull();
  fireEvent.click(retry);
  await screen.findByRole("link", { name: "第二页工单" });
  expect(
    list.mock.calls.map(([, target, after]) => [target.id, after]),
  ).toEqual([
    ["msg_source", undefined],
    ["msg_source", "second"],
    ["msg_source", "second"],
  ]);
  expect(screen.queryByLabelText("工单标题")).toBeNull();
  expect(create).not.toHaveBeenCalled();
});

it("offers only retry when the first message ticket page fails", async () => {
  const list = vi
    .spyOn(executionClient, "list")
    .mockRejectedValueOnce(new AuthRequestError("offline"))
    .mockResolvedValueOnce(ticketPage);
  render(<MessageHarness />);
  fireEvent.click(screen.getByRole("button", { name: "此消息的工单" }));
  const retry = await screen.findByRole("button", { name: "重试本页工单" });
  expect(screen.queryByRole("button", { name: "返回工单首页" })).toBeNull();
  fireEvent.click(retry);
  await screen.findByRole("link", { name: "首页工单" });
  expect(list.mock.calls.map((args) => args[2])).toEqual([
    undefined,
    undefined,
  ]);
});

it("returns from a failed message ticket page with the draft and fresh links", async () => {
  const list = vi
    .spyOn(executionClient, "list")
    .mockResolvedValueOnce(ticketPage)
    .mockRejectedValueOnce(new AuthRequestError("offline"))
    .mockRejectedValueOnce(new AuthRequestError("offline"))
    .mockResolvedValueOnce({
      ...ticketPage,
      items: [{ id: "tkt_now", title: "当前工单", canUnlink: false }],
    });
  const create = vi.spyOn(executionClient, "create");
  render(<MessageHarness />);
  fireEvent.click(screen.getByRole("button", { name: "此消息的工单" }));
  fireEvent.change(await screen.findByLabelText("工单标题"), {
    target: { value: "待核对的缺陷" },
  });
  fireEvent.change(screen.getByLabelText("工单类型"), {
    target: { value: "defect" },
  });
  fireEvent.click(screen.getByRole("button", { name: "下一页工单" }));
  fireEvent.click(await screen.findByRole("button", { name: "重试本页工单" }));
  fireEvent.click(await screen.findByRole("button", { name: "返回工单首页" }));

  const link = await screen.findByRole("link", { name: "当前工单" });
  expect(link.getAttribute("href")).toBe("/workspaces/wrk_one/tickets/tkt_now");
  expect(screen.queryByRole("link", { name: "首页工单" })).toBeNull();
  expect(screen.queryByRole("button", { name: "返回工单首页" })).toBeNull();
  expect(screen.getByLabelText("工单标题")).toHaveProperty(
    "value",
    "待核对的缺陷",
  );
  expect(screen.getByLabelText("工单类型")).toHaveProperty("value", "defect");
  expect(list.mock.calls.map((args) => args[2])).toEqual([
    undefined,
    "second",
    "second",
    undefined,
  ]);
  expect(create).not.toHaveBeenCalled();
});

it("forgets the creation result and draft if returning to the first page loses source access", async () => {
  onSourceUnavailable.mockClear();
  const list = vi
    .spyOn(executionClient, "list")
    .mockResolvedValueOnce(ticketPage)
    .mockResolvedValueOnce(ticketPage)
    .mockRejectedValueOnce(new AuthRequestError("offline"))
    .mockRejectedValueOnce(new AuthRequestError("denied", { status: 404 }))
    .mockResolvedValueOnce(ticketPage);
  const create = vi
    .spyOn(executionClient, "create")
    .mockResolvedValue("tkt_new");
  render(<MessageHarness />);
  fireEvent.click(screen.getByRole("button", { name: "此消息的工单" }));
  fireEvent.change(await screen.findByLabelText("工单标题"), {
    target: { value: "已提交的工单" },
  });
  fireEvent.click(screen.getByRole("button", { name: "创建工单" }));
  fireEvent.click(screen.getByRole("button", { name: "确认创建工单" }));
  await screen.findByRole("link", { name: "打开新工单" });
  fireEvent.change(screen.getByLabelText("工单标题"), {
    target: { value: "未提交的消息草稿" },
  });
  fireEvent.change(screen.getByLabelText("工单类型"), {
    target: { value: "task" },
  });
  fireEvent.click(screen.getByRole("button", { name: "创建工单" }));
  fireEvent.click(screen.getByRole("button", { name: "下一页工单" }));
  fireEvent.click(await screen.findByRole("button", { name: "返回工单首页" }));
  await waitFor(() => expect(onSourceUnavailable).toHaveBeenCalledOnce());
  expect(list.mock.lastCall?.[2]).toBeUndefined();
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByText(/未提交的消息草稿/u)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重试本页工单" }));
  expect(await screen.findByLabelText("工单标题")).toHaveProperty("value", "");
  expect(screen.getByLabelText("工单类型")).toHaveProperty("value", "unset");
  expect(screen.queryByRole("link", { name: "打开新工单" })).toBeNull();
  expect(create).toHaveBeenCalledOnce();
});

it.each([401, 403, 404])(
  "handles a %i on retry with no old links or draft",
  async (status) => {
    onSessionExpired.mockClear();
    onSourceUnavailable.mockClear();
    vi.spyOn(executionClient, "list")
      .mockResolvedValueOnce(ticketPage)
      .mockRejectedValueOnce(new AuthRequestError("offline"))
      .mockRejectedValueOnce(new AuthRequestError("denied", { status }))
      .mockResolvedValueOnce(ticketPage);
    render(<MessageHarness />);
    fireEvent.click(screen.getByRole("button", { name: "此消息的工单" }));
    fireEvent.change(await screen.findByLabelText("工单标题"), {
      target: { value: "原消息草稿" },
    });
    fireEvent.click(screen.getByRole("button", { name: "下一页工单" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "重试本页工单" }),
    );
    await waitFor(() =>
      expect(
        status === 401 ? onSessionExpired : onSourceUnavailable,
      ).toHaveBeenCalledOnce(),
    );
    expect(screen.queryByRole("link", { name: "首页工单" })).toBeNull();
    expect(screen.queryByLabelText("工单标题")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重试本页工单" }));
    expect(await screen.findByLabelText("工单标题")).toHaveProperty(
      "value",
      "",
    );
  },
);

it("starts at the first page for a different message and ignores the late retry", async () => {
  let finish!: (
    value: Awaited<ReturnType<typeof executionClient.list>>,
  ) => void;
  const list = vi
    .spyOn(executionClient, "list")
    .mockResolvedValueOnce(ticketPage)
    .mockRejectedValueOnce(new AuthRequestError("offline"))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce({ items: [], nextCursor: null, canWrite: true });
  const ui = render(<MessageHarness />);
  fireEvent.click(screen.getByRole("button", { name: "此消息的工单" }));
  fireEvent.change(await screen.findByLabelText("工单标题"), {
    target: { value: "第一条消息的标题" },
  });
  fireEvent.click(screen.getByRole("button", { name: "下一页工单" }));
  fireEvent.click(await screen.findByRole("button", { name: "重试本页工单" }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
  ui.rerender(<MessageHarness message="msg_other" />);
  await screen.findByText("此消息还没有可访问的工单。");
  expect(list.mock.calls[2]?.[3]?.aborted).toBe(true);
  expect(list.mock.lastCall?.slice(1, 3)).toEqual([
    { kind: "message", id: "msg_other", channel: "chn_one" },
    undefined,
  ]);
  await act(async () => finish(ticketPage));
  expect(screen.queryByRole("link", { name: "首页工单" })).toBeNull();
  expect(screen.getByLabelText("工单标题")).toHaveProperty("value", "");
});

it("confirms the title and retries the original operation after reauthorization", async () => {
  let committed = false;
  const list = vi
    .spyOn(executionClient, "list")
    .mockImplementation(async () => ({
      items: committed
        ? [{ id: "tkt_new", title: "Synthetic work", canUnlink: false }]
        : [],
      nextCursor: null,
      canWrite: true,
    }));
  const create = vi
    .spyOn(executionClient, "create")
    .mockRejectedValueOnce(new AuthRequestError("response lost"))
    .mockImplementationOnce(async () => {
      committed = true;
      return "tkt_new";
    });
  const view = render(<MessageHarness revalidating={false} />);
  expect(list).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "此消息的工单" }));
  fireEvent.change(await screen.findByLabelText("工单标题"), {
    target: { value: "Synthetic work" },
  });
  fireEvent.click(screen.getByRole("button", { name: "创建工单" }));
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认创建工单" }));
  await screen.findByText("结果尚未确认，可重试原操作。");
  view.rerender(<MessageHarness revalidating={true} />);
  expect(screen.queryByText("Synthetic work")).toBeNull();
  view.rerender(<MessageHarness revalidating={false} />);
  fireEvent.click(await screen.findByRole("button", { name: /重试原操作/u }));
  await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  expect(create.mock.calls[0]?.[3]).toEqual(create.mock.calls[1]?.[3]);
  expect(
    (await screen.findByRole("link", { name: "Synthetic work" })).getAttribute(
      "href",
    ),
  ).toBe("/workspaces/wrk_one/tickets/tkt_new");
});

function DiscussionHarness({
  kind = "thread",
  onUnavailable = onSourceUnavailable,
  onChanged = () => {},
}: {
  kind?: "thread" | "ticket";
  onUnavailable?: () => void;
  onChanged?: () => void;
}) {
  const write = useExecutionWrite({ onSessionExpired });
  return (
    <ExecutionDiscussions
      workspace="wrk_one"
      kind={kind}
      id={kind === "thread" ? "thr_one" : "tkt_selected"}
      project="prj_one"
      onSessionExpired={onSessionExpired}
      write={write}
      onChanged={onChanged}
      onUnavailable={onUnavailable}
    />
  );
}

function relationPage(
  title: string,
  nextCursor: string | null,
  canWrite = true,
) {
  return {
    items: [{ id: "target", title, linkID: "lnk_target", canUnlink: canWrite }],
    canWrite,
    nextCursor,
  };
}

it.each([
  ["thread", "tickets", "tkt"],
  ["ticket", "threads", "thr"],
] as const)(
  "distinguishes same-title %s targets in both links and unlink prompts",
  async (kind, path, prefix) => {
    const items = ["east", "west"].map((key) => ({
      id: `${prefix}_${key}`,
      title: "相同标题",
      linkID: `lnk_${key}`,
      canUnlink: true,
    }));
    vi.spyOn(executionClient, "list").mockResolvedValue({
      items,
      nextCursor: null,
      canWrite: true,
    });
    const unlink = vi.spyOn(executionClient, "discussion");
    render(<DiscussionHarness kind={kind} />);
    for (const { id } of items) {
      const name = `相同标题 · ${id}`;
      const link = await screen.findByRole("link", { name });
      expect(link.getAttribute("href")).toBe(
        `/workspaces/wrk_one/${path}/${id}`,
      );
      fireEvent.click(screen.getByRole("button", { name: `解除关联 ${name}` }));
      expect(screen.getByText(`确认解除“${name}”？`)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "返回" }));
    }
    expect(unlink).not.toHaveBeenCalled();
  },
);

it.each(["thread", "ticket"] as const)(
  "refreshes the whole thread or only the ticket relation list from %s",
  async (kind) => {
    const list = vi
      .spyOn(executionClient, "list")
      .mockResolvedValueOnce(relationPage("初始", null))
      .mockResolvedValueOnce(relationPage("更新", null));
    const changed = vi.fn();
    render(<DiscussionHarness kind={kind} onChanged={changed} />);
    fireEvent.click(await screen.findByRole("button", { name: "刷新关联" }));
    if (kind === "thread") {
      expect(changed).toHaveBeenCalledOnce();
      expect(list).toHaveBeenCalledOnce();
    } else {
      await screen.findByRole("link", { name: "更新 · target" });
      expect(changed).not.toHaveBeenCalled();
      expect(list).toHaveBeenCalledTimes(2);
    }
  },
);

it.each(["thread", "ticket"] as const)(
  "rereads previous %s relations and clears the pending unlink on navigation",
  async (kind) => {
    const list = vi
      .spyOn(executionClient, "list")
      .mockResolvedValueOnce(relationPage("首页", "second"))
      .mockResolvedValueOnce(relationPage("第二页", "third"))
      .mockResolvedValueOnce(relationPage("第三页", null))
      .mockResolvedValueOnce(relationPage("重读第二页", "new-third", false))
      .mockResolvedValueOnce(relationPage("更新后的第三页", null, false))
      .mockResolvedValueOnce(relationPage("重读首页", null, false));
    const write = vi.spyOn(executionClient, "discussion");
    render(<DiscussionHarness kind={kind} />);
    const button = (name: string) => screen.getByRole("button", { name });
    const row = (name: string) =>
      screen.findByRole("link", { name: name + " · target" });
    await row("首页");
    expect(screen.queryByRole("button", { name: "上一页关联" })).toBeNull();
    fireEvent.click(button("下一页关联"));
    await row("第二页");
    fireEvent.click(button("下一页关联"));
    await row("第三页");
    fireEvent.click(button("解除关联 第三页 · target"));
    expect(button("确认解除关联")).toBeTruthy();
    fireEvent.click(button("上一页关联"));
    expect(screen.queryByRole("button", { name: "确认解除关联" })).toBeNull();
    await row("重读第二页");
    expect(screen.queryByRole("button", { name: /^解除关联 / })).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: kind === "thread" ? "关联项目工单" : "关联已有讨论",
      }),
    ).toBeNull();
    fireEvent.click(button("下一页关联"));
    await row("更新后的第三页");
    fireEvent.click(button("返回关联首页"));
    await row("重读首页");
    expect(screen.queryByRole("button", { name: "上一页关联" })).toBeNull();
    expect(list.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "second",
      "third",
      "second",
      "new-third",
      undefined,
    ]);
    expect(write).not.toHaveBeenCalled();
  },
);

it("retries a failed return at the same cursor and can go back from an empty page", async () => {
  const list = vi
    .spyOn(executionClient, "list")
    .mockResolvedValueOnce(relationPage("首页", "second"))
    .mockResolvedValueOnce(relationPage("曾经可见", "third"))
    .mockResolvedValueOnce(relationPage("第三页", null))
    .mockRejectedValueOnce(new AuthRequestError("unavailable", { status: 503 }))
    .mockResolvedValueOnce({ items: [], nextCursor: null, canWrite: false })
    .mockResolvedValueOnce(relationPage("最新首页", null));
  render(<DiscussionHarness />);
  const click = async (name: string) =>
    fireEvent.click(await screen.findByRole("button", { name }));
  await click("下一页关联");
  await click("下一页关联");
  await screen.findByRole("link", { name: "第三页 · target" });
  await click("上一页关联");
  await screen.findByText("关联工单读取失败，请重新读取。");
  expect(screen.queryByRole("link")).toBeNull();
  await click("重试本页关联工单");
  await screen.findByText("当前没有可访问的关联。");
  await click("上一页关联");
  await screen.findByRole("link", { name: "最新首页 · target" });
  expect(list.mock.calls.map(([, , after]) => after)).toEqual([
    undefined,
    "second",
    "third",
    "second",
    "second",
    undefined,
  ]);
});

it.each([401, 403, 404])(
  "reports source denial (%i) on return and hides old relations",
  async (status) => {
    onSessionExpired.mockClear();
    const unavailable = vi.fn();
    vi.spyOn(executionClient, "list")
      .mockResolvedValueOnce(relationPage("原首页", "second"))
      .mockResolvedValueOnce(relationPage("待解除的关联", null))
      .mockRejectedValueOnce(new AuthRequestError("denied", { status }));
    const write = vi.spyOn(executionClient, "discussion");
    render(<DiscussionHarness onUnavailable={unavailable} />);
    fireEvent.click(await screen.findByRole("button", { name: "下一页关联" }));
    await screen.findByRole("link", { name: "待解除的关联 · target" });
    fireEvent.click(
      screen.getByRole("button", { name: "解除关联 待解除的关联 · target" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "上一页关联" }));
    await waitFor(() =>
      expect(
        status === 401 ? onSessionExpired : unavailable,
      ).toHaveBeenCalledOnce(),
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button", { name: "确认解除关联" })).toBeNull();
    expect(write).not.toHaveBeenCalled();
  },
);

it("uses Project discovery to link a work item and removes the exact relation", async () => {
  let linked = false;
  vi.spyOn(executionClient, "list").mockImplementation(async () => ({
    items: linked
      ? [
          {
            id: "tkt_selected",
            title: "Selectable work",
            linkID: "lnk_one",
            canUnlink: true,
          },
        ]
      : [],
    nextCursor: null,
    canWrite: true,
  }));
  vi.spyOn(projectTicketsClient, "tickets").mockResolvedValue({
    items: [projectTicket("tkt_selected", "Selectable work")],
    nextCursor: null,
  });
  const write = vi
    .spyOn(executionClient, "discussion")
    .mockImplementation(async (_workspace, _ticket, _thread, link) => {
      linked = link === undefined;
    });
  render(<DiscussionHarness />);
  fireEvent.click(await screen.findByRole("button", { name: "关联项目工单" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Selectable work" }),
  );
  expect(write).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认关联工单" }));
  const name = "Selectable work · tkt_selected";
  await screen.findByRole("link", { name });
  expect(write.mock.calls[0]?.slice(0, 4)).toEqual([
    "wrk_one",
    "tkt_selected",
    "thr_one",
    undefined,
  ]);
  fireEvent.click(screen.getByRole("button", { name: "解除关联 " + name }));
  fireEvent.click(screen.getByRole("button", { name: "确认解除关联" }));
  await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
  expect(write.mock.calls[1]?.[3]).toBe("lnk_one");
  await waitFor(() => expect(screen.queryByRole("link", { name })).toBeNull());
});

function projectTicket(id: string, title: string) {
  return {
    id,
    title,
    status: "open" as const,
    priority: "unset" as const,
    assignee: null,
    dueDate: null,
    classification: { ticketType: "unset" as const, labels: [] },
  };
}

it("recovers a failed candidate page under the submitted title and requires a new selection", async () => {
  const relations = vi.spyOn(executionClient, "list").mockResolvedValue({
    items: [],
    nextCursor: null,
    canWrite: true,
  });
  const first = projectTicket("tkt_first", "Title%_ first");
  const second = projectTicket("tkt_second", "Title%_ second");
  const current = projectTicket("tkt_current", "Title%_ current first page");
  const fail = new AuthRequestError("unavailable", { status: 503 });
  const tickets = vi
    .spyOn(projectTicketsClient, "tickets")
    .mockResolvedValueOnce({ items: [], nextCursor: null })
    .mockResolvedValueOnce({ items: [first], nextCursor: "second" })
    .mockRejectedValueOnce(fail)
    .mockResolvedValueOnce({ items: [second], nextCursor: "third" })
    .mockRejectedValueOnce(fail)
    .mockResolvedValueOnce({ items: [current], nextCursor: null });
  const link = vi
    .spyOn(executionClient, "discussion")
    .mockResolvedValue(undefined);
  render(<DiscussionHarness />);
  const click = async (name: string) =>
    fireEvent.click(await screen.findByRole("button", { name }));
  const confirmation = () =>
    screen.queryByRole("button", { name: "确认关联工单" });
  await click("关联项目工单");
  const input = screen.getByRole("searchbox", { name: "工单标题" });
  fireEvent.change(input, { target: { value: "  Title%_  " } });
  await click("查找工单");
  await click(first.title);
  await click("下一页项目工单");
  await click("重试本页项目工单");
  expect(confirmation()).toBeNull();
  await click(second.title);
  await click("下一页项目工单");
  await click("返回本层首页");

  await screen.findByRole("button", { name: current.title });
  expect(input).toHaveProperty("value", "  Title%_  ");
  expect(confirmation()).toBeNull();
  expect(relations).toHaveBeenCalledTimes(3);
  expect(
    tickets.mock.calls.map(([, , after, , filters]) => [filters?.q, after]),
  ).toEqual([
    [undefined, undefined],
    ["Title%_", undefined],
    ["Title%_", "second"],
    ["Title%_", "second"],
    ["Title%_", "third"],
    ["Title%_", undefined],
  ]);
  expect(link).not.toHaveBeenCalled();
  await click(current.title);
  await click("确认关联工单");
  expect(link).toHaveBeenCalledOnce();
  expect(link.mock.calls[0]?.slice(0, 4)).toEqual([
    "wrk_one",
    current.id,
    "thr_one",
    undefined,
  ]);
});

it.each(["thread", "project", "write permission"] as const)(
  "closes the candidate picker when recovery reveals loss of %s access",
  async (denied) => {
    const source = { items: [], nextCursor: null, canWrite: true };
    const relations = vi
      .spyOn(executionClient, "list")
      .mockResolvedValueOnce(source);
    if (denied === "thread") {
      relations.mockRejectedValueOnce(
        new AuthRequestError("denied", { status: 404 }),
      );
    } else {
      relations.mockResolvedValueOnce({
        ...source,
        canWrite: denied === "project",
      });
    }
    const target = projectTicket("tkt_before", "原候选工单");
    const tickets = vi
      .spyOn(projectTicketsClient, "tickets")
      .mockResolvedValueOnce({ items: [target], nextCursor: "next" })
      .mockRejectedValueOnce(
        new AuthRequestError("unavailable", { status: 503 }),
      )
      .mockRejectedValueOnce(new AuthRequestError("denied", { status: 404 }));
    const changed = vi.fn();
    const link = vi.spyOn(executionClient, "discussion");
    render(<DiscussionHarness onChanged={changed} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "关联项目工单" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: target.title }));
    fireEvent.click(screen.getByRole("button", { name: "下一页项目工单" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "重试本页项目工单" }),
    );

    await waitFor(() => expect(changed).toHaveBeenCalledOnce());
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "确认关联工单" })).toBeNull();
    expect(screen.queryByText(target.title)).toBeNull();
    expect(tickets).toHaveBeenCalledTimes(denied === "project" ? 3 : 2);
    expect(link).not.toHaveBeenCalled();
  },
);

it("scopes candidate pages to the submitted title and discards selection on edits and navigation", async () => {
  vi.spyOn(executionClient, "list").mockResolvedValue({
    items: [],
    nextCursor: null,
    canWrite: true,
  });
  const first = projectTicket("tkt_first", "查找%_一");
  const second = projectTicket("tkt_second", "查找%_二");
  const tickets = vi
    .spyOn(projectTicketsClient, "tickets")
    .mockImplementation(
      async (_workspace, _project, after, _signal, filters) => {
        if (filters?.q === "无匹配") return { items: [], nextCursor: null };
        return after
          ? { items: [second], nextCursor: null }
          : { items: [first], nextCursor: "more" };
      },
    );
  const link = vi.spyOn(executionClient, "discussion");
  render(<DiscussionHarness />);
  fireEvent.click(await screen.findByRole("button", { name: "关联项目工单" }));
  fireEvent.click(await screen.findByRole("button", { name: first.title }));
  const search = screen.getByRole("searchbox", { name: "工单标题" });
  const submit = screen.getByRole("button", { name: "查找工单" });
  const confirm = () => screen.queryByRole("button", { name: "确认关联工单" });
  fireEvent.change(search, { target: { value: "🧅".repeat(81) } });
  expect(submit).toHaveProperty("disabled", true);
  expect(confirm()).toBeNull();
  fireEvent.change(search, { target: { value: "  查找%_  " } });
  expect(tickets).toHaveBeenCalledTimes(1);
  fireEvent.click(submit);
  fireEvent.click(await screen.findByRole("button", { name: first.title }));
  fireEvent.click(screen.getByRole("button", { name: "下一页项目工单" }));
  fireEvent.click(await screen.findByRole("button", { name: second.title }));
  fireEvent.click(screen.getByRole("button", { name: "返回项目工单首页" }));
  await screen.findByRole("button", { name: first.title });
  expect(confirm()).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "下一页项目工单" }));
  fireEvent.click(await screen.findByRole("button", { name: second.title }));
  fireEvent.change(search, { target: { value: "无匹配" } });
  fireEvent.click(submit);
  await screen.findByText("没有匹配标题的工单。");
  expect(confirm()).toBeNull();
  expect(screen.queryByText(second.title)).toBeNull();
  fireEvent.change(search, { target: { value: "   " } });
  fireEvent.click(submit);
  await screen.findByRole("button", { name: first.title });
  expect(
    tickets.mock.calls.map(([, , after, , filters]) => [filters?.q, after]),
  ).toEqual([
    [undefined, undefined],
    ["查找%_", undefined],
    ["查找%_", "more"],
    ["查找%_", undefined],
    ["查找%_", "more"],
    ["无匹配", undefined],
    [undefined, undefined],
  ]);
  expect(link).not.toHaveBeenCalled();
});

it("ignores a late candidate response and rechecks the relation when confirmation loses write permission", async () => {
  let canWrite = true;
  vi.spyOn(executionClient, "list").mockImplementation(async () => ({
    items: [],
    nextCursor: null,
    canWrite,
  }));
  type Page = Awaited<ReturnType<typeof projectTicketsClient.tickets>>;
  let finish!: (page: Page) => void;
  const ticket = projectTicket("tkt_found", "当前查询结果");
  const tickets = vi
    .spyOn(projectTicketsClient, "tickets")
    .mockResolvedValueOnce({ items: [], nextCursor: null })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({ items: [ticket], nextCursor: null });
  const link = vi
    .spyOn(executionClient, "discussion")
    .mockImplementation(async () => {
      canWrite = false;
      throw new AuthRequestError("denied", { status: 403 });
    });
  render(<DiscussionHarness />);
  fireEvent.click(await screen.findByRole("button", { name: "关联项目工单" }));
  await screen.findByText("当前没有可选的项目工单。");
  const input = screen.getByRole("searchbox", { name: "工单标题" });
  const submit = screen.getByRole("button", { name: "查找工单" });
  fireEvent.change(input, { target: { value: "旧查询" } });
  fireEvent.click(submit);
  fireEvent.change(input, { target: { value: "当前" } });
  fireEvent.click(submit);
  fireEvent.click(await screen.findByRole("button", { name: ticket.title }));
  expect(tickets.mock.calls[1]?.[3]?.aborted).toBe(true);
  await act(async () =>
    finish({
      items: [projectTicket("tkt_old", "旧查询结果")],
      nextCursor: null,
    }),
  );
  expect(screen.queryByText("旧查询结果")).toBeNull();
  expect(link).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认关联工单" }));
  await screen.findByText("操作未应用，请刷新并核对当前权限或关系。");
  expect(link).toHaveBeenCalledTimes(1);
  expect(link.mock.calls[0]?.slice(0, 5)).toEqual([
    "wrk_one",
    ticket.id,
    "thr_one",
    undefined,
    { confirmed: true, client_operation_id: expect.any(String) },
  ]);
  expect(screen.queryByText(ticket.title)).toBeNull();
  expect(screen.queryByRole("button", { name: "关联项目工单" })).toBeNull();
});

function threadDirectory() {
  vi.spyOn(browserDiscoveryClient, "channels").mockResolvedValue({
    items: [
      { id: "chn_one", title: "活跃频道", status: "active" },
      { id: "chn_archived", title: "归档频道", status: "archived" },
    ],
    nextCursor: null,
  });
  vi.spyOn(threadDiscovery, "listChannelThreads").mockResolvedValue({
    items: [
      { id: "thr_existing", title: "已有讨论" },
      { id: "thr_one", title: "候选讨论" },
    ],
    nextCursor: null,
  });
}

async function chooseThread() {
  fireEvent.click(await screen.findByRole("button", { name: "关联已有讨论" }));
  expect(
    await screen.findByRole("button", { name: "归档频道（已归档）" }),
  ).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "活跃频道" }));
  fireEvent.click(await screen.findByRole("button", { name: "候选讨论" }));
}

it("confirms the two endpoints from the Ticket and retries the exact command after a lost reply", async () => {
  threadDirectory();
  vi.spyOn(executionClient, "list").mockImplementation(
    async (_workspace, target) => ({
      items:
        target.kind === "ticket"
          ? [
              {
                id: "thr_existing",
                title: "已有讨论",
                linkID: "lnk_existing",
                canUnlink: true,
              },
            ]
          : [],
      canWrite: true,
      nextCursor: null,
    }),
  );
  const link = vi
    .spyOn(executionClient, "discussion")
    .mockRejectedValueOnce(new AuthRequestError("lost reply"))
    .mockResolvedValue(undefined);
  render(<DiscussionHarness kind="ticket" />);
  fireEvent.click(await screen.findByRole("button", { name: "关联已有讨论" }));
  fireEvent.click(await screen.findByRole("button", { name: "活跃频道" }));
  expect(
    await screen.findByRole("button", { name: "已有讨论（已关联）" }),
  ).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "候选讨论" }));
  const confirm = await screen.findByRole("button", { name: "确认关联讨论" });
  expect(link).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  fireEvent.click(
    await screen.findByRole("button", { name: "重试原操作 · 关联执行讨论" }),
  );
  await screen.findByText("操作已确认。");
  expect(link).toHaveBeenCalledTimes(2);
  expect(link.mock.calls[0]!.slice(0, 4)).toEqual([
    "wrk_one",
    "tkt_selected",
    "thr_one",
    undefined,
  ]);
  expect(link.mock.calls[1]!.slice(0, 5)).toEqual(
    link.mock.calls[0]!.slice(0, 5),
  );
});

it.each(["denied", "duplicate", "archived"] as const)(
  "blocks confirmation when the selected Thread read reports %s",
  async (scenario) => {
    threadDirectory();
    vi.spyOn(executionClient, "list").mockImplementation(
      async (_workspace, target) => {
        if (target.kind === "thread" && scenario === "denied")
          throw new AuthRequestError("不可访问", { status: 404 });
        return {
          items:
            target.kind === "thread" && scenario === "duplicate"
              ? [
                  {
                    id: "tkt_selected",
                    title: "工单",
                    canUnlink: true,
                    linkID: "lnk_one",
                  },
                ]
              : [],
          nextCursor: null,
          canWrite: target.kind === "ticket" || scenario !== "archived",
        };
      },
    );
    const link = vi.spyOn(executionClient, "discussion");
    render(<DiscussionHarness kind="ticket" />);
    await chooseThread();
    await screen.findByText(
      {
        denied: "无法读取所选讨论，请重新选择。",
        duplicate: "该讨论已关联本工单。",
        archived: "当前无法新增这条讨论关联。",
      }[scenario],
    );
    expect(screen.queryByText(/候选讨论/)).toBeNull();
    expect(screen.queryByRole("button", { name: "确认关联讨论" })).toBeNull();
    expect(link).not.toHaveBeenCalled();
  },
);
