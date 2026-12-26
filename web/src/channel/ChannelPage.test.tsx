import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { channelIdentity, mockChannelIdentity } from "../test/channel-page";
import { configurationClient } from "../workspace/configuration-api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { executionClient } from "../collaboration/execution-api";
import { ChannelPage } from "./ChannelPage";
import {
  ChannelRequestError,
  type ChannelMessage,
  type ChannelMessageClient,
} from "./api";
import * as channelThreads from "./channel-threads-api";
import type {
  ChannelRealtimeClient,
  ChannelRealtimeConnection,
  ChannelRealtimeHandlers,
} from "./realtime";

const olderMessage: ChannelMessage = {
  id: "msg_older",
  channelID: "chn_main",
  threadID: null,
  authorID: "usr_author",
  body: "Older authoritative body.",
  createdAt: "2026-09-01T03:00:00Z",
};

const newerMessage: ChannelMessage = {
  id: "msg_newer",
  channelID: "chn_main",
  threadID: null,
  authorID: "usr_author",
  body: "Newer authoritative body.",
  createdAt: "2026-09-01T03:01:00Z",
};

describe("ChannelPage", () => {
  beforeEach(mockChannelIdentity);

  it("joins the channel and its own project after ready while buffering live messages", async () => {
    const realtime = new RealtimeHarness();
    const { channel, project } = channelIdentity();
    const pending = deferred<typeof project>();
    const read = vi
      .mocked(configurationClient.read)
      .mockResolvedValueOnce(channel)
      .mockReturnValueOnce(pending.promise);
    renderChannel(
      testClient({
        listMessages: vi
          .fn()
          .mockResolvedValue({ messages: [olderMessage], olderCursor: null }),
      }),
      { realtimeClient: realtime.client },
    );
    expect(read).not.toHaveBeenCalled();
    act(() => realtime.latest().onReady());
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(read).toHaveBeenNthCalledWith(
      1,
      "wrk_main",
      "channel",
      channel.id,
      expect.any(AbortSignal),
    );
    expect(read).toHaveBeenNthCalledWith(
      2,
      "wrk_main",
      "project",
      channel.projectID,
      read.mock.calls[0]![3],
    );
    act(() => realtime.latest().onMessageCreated(newerMessage));
    expect(screen.queryByText(channel.name)).toBeNull();
    expect(screen.queryByText(olderMessage.body)).toBeNull();
    expect(screen.queryByText(newerMessage.body)).toBeNull();
    await act(async () => pending.resolve(project));
    expect(
      await screen.findByRole("heading", { name: channel.name }),
    ).toBeDefined();
    for (const text of [
      project.name,
      project.key,
      project.id,
      olderMessage.body,
      newerMessage.body,
    ]) {
      expect(screen.getByText(text)).toBeDefined();
    }
    act(() => realtime.latest().onReady());
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("drops private replies on focus and keeps the independent channel draft", async () => {
    const client = testClient({
      listMessages: vi
        .fn()
        .mockResolvedValueOnce({
          messages: [{ ...newerMessage, threadID: "thr_parent" }],
          olderCursor: null,
        })
        .mockResolvedValueOnce({ messages: [olderMessage], olderCursor: null }),
    });
    renderChannel(client);
    await screen.findByText(newerMessage.body);
    fireEvent.change(screen.getByLabelText("正文"), {
      target: { value: "频道草稿" },
    });
    fireEvent.focus(window);
    expect(screen.queryByText(newerMessage.body)).toBeNull();
    expect(screen.queryByRole("link", { name: "打开所属讨论" })).toBeNull();
    await screen.findByText(olderMessage.body);
    expect(screen.getByDisplayValue("频道草稿")).toBeDefined();
    expect(configurationClient.read).toHaveBeenCalledTimes(4);
  });

  it.each([401, 403, 404, 503])(
    "handles project %s without exposing partial history or reusing revoked drafts",
    async (status) => {
      const onSessionExpired = vi.fn();
      const client = testClient({
        listMessages: vi
          .fn()
          .mockResolvedValue({ messages: [newerMessage], olderCursor: null }),
      });
      renderChannel(client, { onSessionExpired });
      await screen.findByText(newerMessage.body);
      fireEvent.change(screen.getByLabelText("正文"), {
        target: { value: "频道草稿" },
      });
      vi.mocked(configurationClient.read)
        .mockResolvedValueOnce(channelIdentity().channel)
        .mockRejectedValueOnce(new AuthRequestError("读取失败", { status }));
      fireEvent.focus(window);
      await screen.findByRole("heading", { name: "无法读取这个 Channel" });
      for (const text of [newerMessage.body, "west", "验收"])
        expect(screen.queryByText(text)).toBeNull();
      expect(onSessionExpired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
      fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
      await screen.findByText(newerMessage.body);
      expect((screen.getByLabelText("正文") as HTMLTextAreaElement).value).toBe(
        status === 503 ? "频道草稿" : "",
      );
    },
  );

  it.each(["channel", "project"])(
    "rejects a mismatched %s before showing history",
    async (kind) => {
      const read = vi.mocked(configurationClient.read);
      const { channel, project } = channelIdentity();
      if (kind === "channel")
        read.mockResolvedValueOnce({ ...channel, id: "chn_other" });
      else
        read
          .mockResolvedValueOnce(channel)
          .mockResolvedValueOnce({ ...project, id: "prj_other" });
      renderChannel(
        testClient({
          listMessages: vi
            .fn()
            .mockResolvedValue({ messages: [olderMessage], olderCursor: null }),
        }),
      );
      await screen.findByRole("heading", { name: "无法读取这个 Channel" });
      expect(screen.queryByText(olderMessage.body)).toBeNull();
      expect(screen.queryByText(project.name)).toBeNull();
      expect(read).toHaveBeenCalledTimes(kind === "channel" ? 1 : 2);
    },
  );

  it("closes the stream on a channel member panel 404 and ignores late events", async () => {
    const realtime = new RealtimeHarness();
    const client = testClient({
      listMessages: vi
        .fn()
        .mockResolvedValue({ messages: [newerMessage], olderCursor: null }),
    });
    renderChannel(client, {
      realtimeClient: realtime.client,
      userID: "usr_member",
    });
    const old = realtime.latest();
    act(() => old.onReady());
    fireEvent.change(await screen.findByLabelText("正文"), {
      target: { value: "频道草稿" },
    });
    vi.mocked(configurationClient.read).mockRejectedValueOnce(
      new AuthRequestError("不可访问", { status: 404 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "频道成员" }));
    await screen.findByRole("heading", { name: "无法读取这个 Channel" });
    expect(realtime.connections[0]?.close).toHaveBeenCalledOnce();
    act(() => {
      old.onMessageCreated(olderMessage);
      old.onResyncRequired();
    });
    expect(realtime.connections).toHaveLength(1);
    expect(screen.queryByText("west")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
    act(() => realtime.latest().onReady());
    expect(await screen.findByLabelText("正文")).toHaveProperty("value", "");
    expect(screen.queryByText(olderMessage.body)).toBeNull();
  });

  it("aborts a delayed channel read before requesting the project on resync", async () => {
    const realtime = new RealtimeHarness();
    const { channel } = channelIdentity();
    const pending = deferred<typeof channel>();
    const read = vi
      .mocked(configurationClient.read)
      .mockReturnValueOnce(pending.promise);
    renderChannel(testClient(), { realtimeClient: realtime.client });
    const previous = realtime.latest();
    act(() => previous.onReady());
    act(() => previous.onResyncRequired());
    expect(read.mock.calls[0]?.[3]?.aborted).toBe(true);
    act(() => realtime.latest().onReady());
    await screen.findByText("west");
    await act(async () => pending.resolve(channel));
    expect(read).toHaveBeenCalledTimes(3);
    act(() => previous.onMessageCreated(newerMessage));
    expect(screen.queryByText(newerMessage.body)).toBeNull();
  });

  it("retains drafts across pagination and drops the ticket draft if the source becomes read-only", async () => {
    const top = {
      ...olderMessage,
      createdAt: "2026-09-01T03:01:00Z",
    };
    const visible = { messages: [top], olderCursor: null };
    const newest = {
      messages: [{ ...newerMessage, createdAt: "2026-09-01T03:01:00.000001Z" }],
      olderCursor: "before",
    };
    const list = vi
      .spyOn(executionClient, "list")
      .mockResolvedValue({ items: [], canWrite: true, nextCursor: null });
    try {
      const client = testClient({
        listMessages: vi
          .fn()
          .mockResolvedValueOnce(visible)
          .mockResolvedValueOnce(newest)
          .mockResolvedValueOnce(visible)
          .mockResolvedValue(visible),
      });
      renderChannel(client);
      fireEvent.click(
        await screen.findByRole("button", { name: "从此消息发起 Thread" }),
      );
      fireEvent.change(screen.getByLabelText("Thread 标题"), {
        target: { value: "讨论草稿" },
      });
      fireEvent.click(screen.getByRole("button", { name: "此消息的工单" }));
      fireEvent.change(await screen.findByLabelText("工单标题"), {
        target: { value: "顶层工单草稿" },
      });
      fireEvent.change(screen.getByLabelText("工单类型"), {
        target: { value: "task" },
      });
      fireEvent.click(screen.getByRole("button", { name: "创建工单" }));
      fireEvent.focus(window);
      fireEvent.click(
        await screen.findByRole("button", { name: "读取更早消息" }),
      );
      await screen.findByDisplayValue("讨论草稿");
      await screen.findByDisplayValue("顶层工单草稿");
      expect(screen.getByLabelText("工单类型")).toHaveProperty("value", "task");
      expect(screen.queryByRole("button", { name: "确认创建工单" })).toBeNull();
      list.mockResolvedValue({ items: [], canWrite: false, nextCursor: null });
      fireEvent.focus(window);
      await screen.findByText("此消息还没有可访问的工单。");
      expect(screen.queryByLabelText("工单标题")).toBeNull();
      list.mockResolvedValue({ items: [], canWrite: true, nextCursor: null });
      fireEvent.focus(window);
      await screen.findByText(olderMessage.body);
      fireEvent.click(screen.getByRole("button", { name: "此消息的工单" }));
      expect(await screen.findByLabelText("工单标题")).toHaveProperty(
        "value",
        "",
      );
      expect(screen.getByLabelText("工单类型")).toHaveProperty(
        "value",
        "unset",
      );
    } finally {
      list.mockRestore();
    }
  });

  it("forgets a revoked reply's Thread title, including when the channel has more history", async () => {
    const visible = {
      messages: [{ ...newerMessage, threadID: "thr_private" }],
      olderCursor: "before",
    };
    const client = testClient({
      listMessages: vi
        .fn()
        .mockResolvedValueOnce(visible)
        .mockResolvedValueOnce({
          messages: [olderMessage],
          olderCursor: "before",
        })
        .mockResolvedValueOnce(visible),
    });
    renderChannel(client);
    fireEvent.click(
      await screen.findByRole("button", { name: "从此消息发起 Thread" }),
    );
    fireEvent.change(screen.getByLabelText("Thread 标题"), {
      target: { value: "私密标题" },
    });
    fireEvent.focus(window);
    await screen.findByText(olderMessage.body);
    fireEvent.focus(window);
    await screen.findByText(newerMessage.body);
    expect(screen.queryByDisplayValue("私密标题")).toBeNull();
  });

  it("rechecks history only once when location loses a reply already in that history", async () => {
    const initialURL = window.location.href;
    const single = vi
      .spyOn(executionClient, "message")
      .mockRejectedValue(new AuthRequestError("不可访问", { status: 404 }));
    try {
      history.replaceState(null, "", "?message=msg_newer");
      const client = testClient({
        listMessages: vi
          .fn()
          .mockResolvedValueOnce({
            messages: [{ ...newerMessage, threadID: "thr_private" }],
            olderCursor: null,
          })
          .mockResolvedValue({ messages: [olderMessage], olderCursor: null }),
      });
      renderChannel(client);
      await screen.findByText("当前内容无法读取，请刷新后重试。");
      expect(screen.queryByText(newerMessage.body)).toBeNull();
      expect(screen.queryByRole("link", { name: "打开所属讨论" })).toBeNull();
      await screen.findByText(olderMessage.body);
      expect(client.listMessages).toHaveBeenCalledTimes(2);
      expect(single).toHaveBeenCalledOnce();
    } finally {
      history.replaceState(null, "", initialURL);
      single.mockRestore();
    }
  });

  it("renders canonical history and prepends an older page", async () => {
    const client = testClient({
      listMessages: vi
        .fn()
        .mockResolvedValueOnce({
          messages: [newerMessage],
          olderCursor: "older_cursor",
        })
        .mockResolvedValueOnce({
          messages: [olderMessage],
          olderCursor: null,
        }),
    });
    renderChannel(client);

    expect(await screen.findByText("Newer authoritative body.")).toBeDefined();
    expect(screen.queryByRole("link", { name: "打开所属讨论" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "读取更早消息" }));

    expect(await screen.findByText("Older authoritative body.")).toBeDefined();
    expect(client.listMessages).toHaveBeenNthCalledWith(
      2,
      "wrk_main",
      "chn_main",
      "older_cursor",
      expect.any(AbortSignal),
    );
    const bodies = screen
      .getAllByText(/authoritative body\./u)
      .map((element) => element.textContent);
    expect(bodies).toEqual([
      "Older authoritative body.",
      "Newer authoritative body.",
    ]);
  });

  it.each([
    { action: "重试本页", after: "thread_cursor" },
    { action: "返回本层首页", after: undefined },
  ])(
    "recovers the discussion list with $action while preserving message history and draft",
    async ({ action, after }) => {
      const client = testClient({
        listMessages: vi
          .fn()
          .mockResolvedValueOnce({
            messages: [newerMessage],
            olderCursor: "older_cursor",
          })
          .mockResolvedValueOnce({
            messages: [olderMessage],
            olderCursor: null,
          }),
      });
      const list = vi
        .spyOn(channelThreads, "listChannelThreads")
        .mockResolvedValueOnce({
          items: [{ id: "thr_first", title: "首页讨论" }],
          nextCursor: "thread_cursor",
        })
        .mockRejectedValueOnce(new AuthRequestError("temporary failure"))
        .mockResolvedValueOnce({
          items: [{ id: "thr_visible", title: "当前可读讨论" }],
          nextCursor: null,
        });
      try {
        renderChannel(client);
        fireEvent.click(
          await screen.findByRole("button", { name: "读取更早消息" }),
        );
        const earlierMessage = await screen.findByText(olderMessage.body);
        fireEvent.change(screen.getByLabelText("正文"), {
          target: { value: "未发送草稿" },
        });
        const panel = within(screen.getByRole("region", { name: "频道讨论" }));
        fireEvent.click(panel.getByRole("button", { name: "频道讨论" }));
        await panel.findByRole("link", { name: "首页讨论" });
        fireEvent.click(panel.getByRole("button", { name: "下一页" }));

        const recover = await panel.findByRole("button", { name: action });
        expect(panel.queryByRole("link")).toBeNull();
        fireEvent.click(recover);

        await panel.findByRole("link", { name: "当前可读讨论" });
        expect(list.mock.calls.map((call) => call[2])).toEqual([
          undefined,
          "thread_cursor",
          after,
        ]);
        expect(screen.getByText(olderMessage.body)).toBe(earlierMessage);
        expect(screen.getByDisplayValue("未发送草稿")).toBeDefined();
        expect(client.listMessages).toHaveBeenCalledTimes(2);
        expect(client.createMessage).not.toHaveBeenCalled();
      } finally {
        list.mockRestore();
      }
    },
  );

  it("rechecks the channel when retrying a reply's ticket list loses access to that reply", async () => {
    const reply = { ...newerMessage, threadID: "thr_private" };
    const client = testClient({
      listMessages: vi
        .fn()
        .mockResolvedValueOnce({ messages: [reply], olderCursor: null })
        .mockResolvedValueOnce({ messages: [olderMessage], olderCursor: null }),
    });
    const list = vi
      .spyOn(executionClient, "list")
      .mockRejectedValueOnce(new AuthRequestError("offline"))
      .mockRejectedValueOnce(
        new AuthRequestError("unavailable", { status: 404 }),
      );
    try {
      renderChannel(client);
      fireEvent.click(
        await screen.findByRole("button", { name: "此消息的工单" }),
      );
      fireEvent.click(
        await screen.findByRole("button", { name: "重试本页工单" }),
      );
      await screen.findByText(olderMessage.body);
      expect(client.listMessages).toHaveBeenCalledTimes(2);
      expect(screen.queryByText(reply.body)).toBeNull();
      expect(screen.queryByRole("link", { name: "打开所属讨论" })).toBeNull();
      expect(screen.queryByRole("region", { name: "消息工单" })).toBeNull();
    } finally {
      list.mockRestore();
    }
  });

  it("shows an explicit empty state", async () => {
    renderChannel(testClient());
    expect(
      await screen.findByText("这个 Channel 还没有 Message"),
    ).toBeDefined();
  });

  it("keeps one idempotency key across an ambiguous send retry", async () => {
    const createMessage = vi
      .fn()
      .mockRejectedValueOnce(
        new ChannelRequestError("无法连接到 RadishNexus，请检查网络后重试。"),
      )
      .mockResolvedValueOnce({ message: newerMessage, created: false });
    const client = testClient({ createMessage });
    const createOperationID = vi.fn().mockReturnValue("web:stable-retry");
    renderChannel(client, { createOperationID });
    await screen.findByText("这个 Channel 还没有 Message");

    fireEvent.change(screen.getByLabelText("正文"), {
      target: { value: "Newer authoritative body." },
    });
    fireEvent.click(screen.getByRole("button", { name: "发送到 Channel" }));
    expect(
      await screen.findByText("无法连接到 RadishNexus，请检查网络后重试。"),
    ).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "发送到 Channel" }));
    expect(
      await screen.findByText("已确认此前重试写入的同一 Message。"),
    ).toBeDefined();
    expect(screen.getByText("Newer authoritative body.")).toBeDefined();
    expect(createOperationID).toHaveBeenCalledOnce();
    expect(createMessage).toHaveBeenNthCalledWith(1, "wrk_main", "chn_main", {
      clientOperationID: "web:stable-retry",
      body: "Newer authoritative body.",
    });
    expect(createMessage).toHaveBeenNthCalledWith(2, "wrk_main", "chn_main", {
      clientOperationID: "web:stable-retry",
      body: "Newer authoritative body.",
    });
  });

  it("creates a structured Thread source without copying Message body", async () => {
    const startThread = vi.fn().mockResolvedValue({
      id: "thr_created",
      channelID: "chn_main",
      sourceMessageID: "msg_newer",
      title: "Investigate latency",
      visibility: "restricted",
      createdAt: "2026-09-01T03:02:00Z",
    });
    renderChannel(
      testClient({
        listMessages: vi.fn().mockResolvedValue({
          messages: [newerMessage],
          olderCursor: null,
        }),
        startThread,
      }),
    );
    await screen.findByText("Newer authoritative body.");

    fireEvent.click(
      screen.getByRole("button", { name: "从此消息发起 Thread" }),
    );
    fireEvent.change(screen.getByLabelText("Thread 标题"), {
      target: { value: "Investigate latency" },
    });
    fireEvent.change(screen.getByLabelText("可见性"), {
      target: { value: "restricted" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建 Thread" }));

    expect(await screen.findByText("Thread 已创建")).toBeDefined();
    expect(screen.getByText("thr_created")).toBeDefined();
    expect(
      screen
        .getByRole("link", { name: "打开 canonical Thread" })
        .getAttribute("href"),
    ).toBe("/workspaces/wrk_main/threads/thr_created");
    expect(startThread).toHaveBeenCalledWith(
      "wrk_main",
      "chn_main",
      "msg_newer",
      { title: "Investigate latency", visibility: "restricted" },
      expect.any(AbortSignal),
    );
    expect(startThread.mock.calls[0]).not.toContain(
      "Newer authoritative body.",
    );
  });

  it("keeps a Thread draft when a canceled creation resolves late", async () => {
    const pending = deferred<{
      id: string;
      channelID: string;
      sourceMessageID: string;
      title: string;
      visibility: "project" | "restricted";
      createdAt: string;
    }>();
    const startThread = vi.fn().mockReturnValue(pending.promise);
    const client = testClient({
      listMessages: vi.fn().mockResolvedValue({
        messages: [newerMessage],
        olderCursor: null,
      }),
      startThread,
    });
    renderChannel(client);
    await screen.findByText("Newer authoritative body.");

    fireEvent.click(
      screen.getByRole("button", { name: "从此消息发起 Thread" }),
    );
    fireEvent.change(screen.getByLabelText("Thread 标题"), {
      target: { value: "Keep this draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建 Thread" }));
    const signal = startThread.mock.calls[0]?.[4] as AbortSignal;

    fireEvent.focus(window);
    expect(signal.aborted).toBe(true);
    await act(async () =>
      pending.resolve({
        id: "thr_late",
        channelID: "chn_main",
        sourceMessageID: "msg_newer",
        title: "Keep this draft",
        visibility: "project",
        createdAt: "2026-09-01T03:02:00Z",
      }),
    );

    expect(screen.getByDisplayValue("Keep this draft")).toBeDefined();
    expect(screen.queryByText("thr_late")).toBeNull();
  });

  it.each([
    new ChannelRequestError("结果未确认"),
    new ChannelRequestError("来源 Message 已有 Thread", { status: 409 }),
  ])(
    "reads back an existing Thread after an ambiguous creation",
    async (error) => {
      const startThread = vi.fn().mockRejectedValue(error);
      const getStartedThread = vi.fn().mockResolvedValue({
        id: "thr_confirmed",
        title: "已有讨论",
      });
      const client = testClient({
        listMessages: vi.fn().mockResolvedValue({
          messages: [newerMessage],
          olderCursor: null,
        }),
        startThread,
        getStartedThread,
      });
      renderChannel(client);
      await screen.findByText("Newer authoritative body.");
      fireEvent.click(
        screen.getByRole("button", { name: "从此消息发起 Thread" }),
      );
      fireEvent.change(screen.getByLabelText("Thread 标题"), {
        target: { value: "已有讨论" },
      });
      fireEvent.click(screen.getByRole("button", { name: "创建 Thread" }));

      await screen.findByText("已确认此前创建的同一 Thread");
      expect(screen.getByText("thr_confirmed")).toBeDefined();
      expect(screen.queryByRole("button", { name: "创建 Thread" })).toBeNull();
      expect(startThread).toHaveBeenCalledOnce();
      expect(getStartedThread).toHaveBeenCalledWith(
        "wrk_main",
        "chn_main",
        "msg_newer",
        expect.any(AbortSignal),
      );
    },
  );

  it("keeps the Thread draft when ambiguous readback finds no Thread", async () => {
    const startThread = vi
      .fn()
      .mockRejectedValue(new ChannelRequestError("结果未确认"));
    const client = testClient({
      listMessages: vi.fn().mockResolvedValue({
        messages: [newerMessage],
        olderCursor: null,
      }),
      startThread,
      getStartedThread: vi.fn().mockResolvedValue(null),
    });
    renderChannel(client);
    await screen.findByText("Newer authoritative body.");
    fireEvent.click(
      screen.getByRole("button", { name: "从此消息发起 Thread" }),
    );
    fireEvent.change(screen.getByLabelText("Thread 标题"), {
      target: { value: "保留此草稿" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建 Thread" }));

    await screen.findByText("Thread 创建结果尚未确认，请重试原操作。");
    expect(screen.getByDisplayValue("保留此草稿")).toBeDefined();
    expect(screen.getByRole("button", { name: "创建 Thread" })).toBeDefined();
  });

  it("reads on demand after remount and discards a late lookup after focus", async () => {
    const late = deferred<{ id: string; title: string }>();
    const getStartedThread = vi
      .fn()
      .mockResolvedValueOnce({ id: "thr_started", title: "Stored discussion" })
      .mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce(null);
    const client = testClient({
      listMessages: vi.fn().mockResolvedValue({
        messages: [{ ...newerMessage, threadID: "thr_parent" }],
        olderCursor: null,
      }),
      getStartedThread,
    });
    const first = renderChannel(client);
    await screen.findByText(newerMessage.body);
    first.unmount();
    renderChannel(client);
    const button = await screen.findByRole("button", {
      name: "查看此回复发起的讨论",
    });
    const parent = screen.getByRole("link", { name: "打开所属讨论" });
    expect(parent.getAttribute("href")).toBe(
      "/workspaces/wrk_main/threads/thr_parent",
    );
    expect(getStartedThread).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(await screen.findByText("Stored discussion")).toBeDefined();
    expect(
      screen
        .getByRole("link", { name: "打开此回复发起的讨论" })
        .getAttribute("href"),
    ).toBe("/workspaces/wrk_main/threads/thr_started");
    fireEvent.click(button);
    expect(screen.queryByText("Stored discussion")).toBeNull();
    fireEvent.focus(window);
    await act(async () =>
      late.resolve({ id: "thr_started", title: "Stale title" }),
    );
    expect(getStartedThread.mock.calls[1]?.[3].aborted).toBe(true);
    expect(screen.queryByText("Stale title")).toBeNull();
    expect(button.isConnected).toBe(false);
    fireEvent.click(
      await screen.findByRole("button", { name: "查看此回复发起的讨论" }),
    );
    expect(await screen.findByText("当前没有可打开的讨论。")).toBeDefined();
    expect(
      screen.queryByRole("link", { name: "打开此回复发起的讨论" }),
    ).toBeNull();
    expect(
      screen.getByRole("link", { name: "打开所属讨论" }).getAttribute("href"),
    ).toBe(parent.getAttribute("href"));
    expect(getStartedThread).toHaveBeenLastCalledWith(
      "wrk_main",
      "chn_main",
      "msg_newer",
      expect.any(AbortSignal),
    );
  });

  it("rereads Channel history when the lookup loses access to its source", async () => {
    const client = testClient({
      listMessages: vi
        .fn()
        .mockResolvedValueOnce({
          messages: [{ ...newerMessage, threadID: "thr_parent" }],
          olderCursor: null,
        })
        .mockResolvedValueOnce({ messages: [olderMessage], olderCursor: null }),
      getStartedThread: vi
        .fn()
        .mockRejectedValue(
          new ChannelRequestError("source unavailable", { status: 404 }),
        ),
    });
    renderChannel(client);
    fireEvent.change(await screen.findByLabelText("正文"), {
      target: { value: "频道草稿" },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "查看此回复发起的讨论" }),
    );
    expect(await screen.findByText(olderMessage.body)).toBeDefined();
    expect(screen.getByDisplayValue("频道草稿")).toBeDefined();
    expect(screen.queryByText(newerMessage.body)).toBeNull();
    expect(screen.queryByRole("link", { name: "打开所属讨论" })).toBeNull();
  });

  it("clears previously rendered bodies when a later request proves access revoked", async () => {
    const client = testClient({
      listMessages: vi
        .fn()
        .mockResolvedValueOnce({
          messages: [newerMessage],
          olderCursor: "older_cursor",
        })
        .mockRejectedValueOnce(
          new ChannelRequestError(
            "该 Channel 或来源 Message 不存在，或你已没有读取权限。",
            { code: "not_found", status: 404 },
          ),
        ),
    });
    renderChannel(client);
    await screen.findByText("Newer authoritative body.");
    fireEvent.click(screen.getByRole("button", { name: "读取更早消息" }));

    expect(
      await screen.findByRole("heading", { name: "无法读取这个 Channel" }),
    ).toBeDefined();
    expect(screen.queryByText("Newer authoritative body.")).toBeNull();
  });

  it("returns control to the shell when Session expires", async () => {
    const onSessionExpired = vi.fn();
    render(
      <ChannelPage
        channelID="chn_main"
        client={testClient({
          listMessages: vi.fn().mockRejectedValue(
            new ChannelRequestError("当前会话已失效，请重新登录。", {
              code: "unauthenticated",
              status: 401,
            }),
          ),
        })}
        onSessionExpired={onSessionExpired}
        realtimeClient={immediateRealtimeClient()}
        workspaceID="wrk_main"
      />,
    );
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce());
  });

  it("clears rendered history and drafts before returning to the shell when a later request expires", async () => {
    const onSessionExpired = vi.fn();
    const client = testClient({
      listMessages: vi
        .fn()
        .mockResolvedValueOnce({
          messages: [newerMessage],
          olderCursor: "older_cursor",
        })
        .mockRejectedValueOnce(
          new ChannelRequestError("当前会话已失效，请重新登录。", {
            code: "unauthenticated",
            status: 401,
          }),
        ),
    });
    render(
      <ChannelPage
        channelID="chn_main"
        client={client}
        onSessionExpired={onSessionExpired}
        realtimeClient={immediateRealtimeClient()}
        workspaceID="wrk_main"
      />,
    );
    await screen.findByText(newerMessage.body);
    fireEvent.change(screen.getByLabelText("正文"), {
      target: { value: "Unsubmitted secret draft." },
    });
    fireEvent.click(screen.getByRole("button", { name: "读取更早消息" }));

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce());
    expect(screen.queryByText(newerMessage.body)).toBeNull();
    expect(screen.queryByDisplayValue("Unsubmitted secret draft.")).toBeNull();
  });

  it("establishes ready before history and buffers an intervening Message", async () => {
    const history = deferred<{
      messages: readonly ChannelMessage[];
      olderCursor: string | null;
    }>();
    const client = testClient({
      listMessages: vi.fn().mockReturnValue(history.promise),
    });
    const realtime = new RealtimeHarness();
    renderChannel(client, { realtimeClient: realtime.client });

    expect(client.listMessages).not.toHaveBeenCalled();
    act(() => realtime.latest().onReady());
    expect(client.listMessages).toHaveBeenCalledOnce();
    act(() => realtime.latest().onMessageCreated(newerMessage));
    await act(async () =>
      history.resolve({ messages: [olderMessage], olderCursor: null }),
    );

    expect(await screen.findByText("Older authoritative body.")).toBeDefined();
    expect(screen.getByText("Newer authoritative body.")).toBeDefined();
  });

  it("fails closed when a Message arrives before ready", () => {
    const client = testClient();
    const realtime = new RealtimeHarness();
    renderChannel(client, { realtimeClient: realtime.client });

    act(() => realtime.latest().onMessageCreated(newerMessage));

    expect(
      screen.getByRole("heading", { name: "无法读取这个 Channel" }),
    ).toBeDefined();
    expect(
      screen.getByText(
        "服务返回的实时消息不符合当前契约，请重新读取 Channel。",
      ),
    ).toBeDefined();
    expect(client.listMessages).not.toHaveBeenCalled();
    expect(realtime.connections[0]?.close).toHaveBeenCalledOnce();
  });

  it("creates a fresh boundary and rereads canonical history after resync", async () => {
    const client = testClient({
      listMessages: vi
        .fn()
        .mockResolvedValueOnce({ messages: [olderMessage], olderCursor: null })
        .mockResolvedValueOnce({ messages: [newerMessage], olderCursor: null }),
    });
    const realtime = new RealtimeHarness();
    renderChannel(client, { realtimeClient: realtime.client });
    act(() => realtime.latest().onReady());
    expect(await screen.findByText("Older authoritative body.")).toBeDefined();

    act(() => realtime.latest().onResyncRequired());
    expect(screen.queryByText("Older authoritative body.")).toBeNull();
    expect(realtime.client.connect).toHaveBeenCalledTimes(2);
    act(() => realtime.latest().onReady());

    expect(await screen.findByText("Newer authoritative body.")).toBeDefined();
    expect(client.listMessages).toHaveBeenCalledTimes(2);
  });

  it("rechecks reply access on a persisted back navigation and ignores an older in-flight page", async () => {
    const previousPage = deferred<{
      messages: readonly ChannelMessage[];
      olderCursor: null;
    }>();
    const reply = { ...newerMessage, threadID: "thr_parent" };
    const client = testClient({
      listMessages: vi
        .fn()
        .mockResolvedValueOnce({
          messages: [reply],
          olderCursor: "older_cursor",
        })
        .mockReturnValueOnce(previousPage.promise)
        .mockResolvedValueOnce({ messages: [olderMessage], olderCursor: null }),
    });
    const realtime = new RealtimeHarness();
    renderChannel(client, { realtimeClient: realtime.client });
    act(() => realtime.latest().onReady());
    await screen.findByRole("link", { name: "打开所属讨论" });
    fireEvent.click(screen.getByRole("button", { name: "读取更早消息" }));
    const previous = realtime.latest();
    fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
    expect(screen.queryByText(reply.body)).toBeNull();
    expect(screen.queryByText("west")).toBeNull();
    expect(realtime.connections[0]?.close).toHaveBeenCalledOnce();
    act(() => previous.onResyncRequired());
    fireEvent.focus(window);
    expect(realtime.connections).toHaveLength(1);
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    expect(screen.queryByText(reply.body)).toBeNull();
    expect(screen.queryByRole("link", { name: "打开所属讨论" })).toBeNull();
    act(() => realtime.latest().onReady());
    await screen.findByText(olderMessage.body);
    await act(async () =>
      previousPage.resolve({ messages: [reply], olderCursor: null }),
    );
    expect(screen.queryByText(reply.body)).toBeNull();
    expect(screen.queryByRole("link", { name: "打开所属讨论" })).toBeNull();
    expect(client.getStartedThread).not.toHaveBeenCalled();
  });

  it("clears bodies and drafts immediately on access-revoked", async () => {
    const realtime = new RealtimeHarness();
    renderChannel(
      testClient({
        listMessages: vi.fn().mockResolvedValue({
          messages: [newerMessage],
          olderCursor: null,
        }),
      }),
      { realtimeClient: realtime.client },
    );
    act(() => realtime.latest().onReady());
    await screen.findByText("Newer authoritative body.");
    fireEvent.change(screen.getByLabelText("正文"), {
      target: { value: "Unsubmitted secret draft." },
    });

    act(() => realtime.latest().onAccessRevoked());

    expect(
      screen.getByRole("heading", { name: "无法读取这个 Channel" }),
    ).toBeDefined();
    expect(screen.queryByText("Newer authoritative body.")).toBeNull();
    expect(screen.queryByDisplayValue("Unsubmitted secret draft.")).toBeNull();
  });

  it("keeps native reconnection but returns to login when its Session probe is 401", async () => {
    const onSessionExpired = vi.fn();
    const probeSession = vi.fn().mockRejectedValue(
      new AuthRequestError("当前会话已失效，请重新登录。", {
        status: 401,
      }),
    );
    const realtime = new RealtimeHarness();
    render(
      <ChannelPage
        channelID="chn_main"
        client={testClient()}
        onSessionExpired={onSessionExpired}
        probeSession={probeSession}
        realtimeClient={realtime.client}
        workspaceID="wrk_main"
      />,
    );
    act(() => realtime.latest().onReady());
    await screen.findByText("这个 Channel 还没有 Message");

    act(() => realtime.latest().onConnectionError());

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce());
    expect(probeSession).toHaveBeenCalledOnce();
    expect(realtime.client.connect).toHaveBeenCalledOnce();
  });

  it("closes the realtime connection when the component unmounts", () => {
    const realtime = new RealtimeHarness();
    const view = renderChannel(testClient(), {
      realtimeClient: realtime.client,
    });

    view.unmount();

    expect(realtime.connections[0]?.close).toHaveBeenCalledOnce();
  });
});

function renderChannel(
  client: ChannelMessageClient,
  options: {
    userID?: string;
    onSessionExpired?: () => void;
    createOperationID?: () => string;
    realtimeClient?: ChannelRealtimeClient;
  } = {},
) {
  return render(
    <ChannelPage
      channelID="chn_main"
      client={client}
      userID={options.userID}
      createOperationID={options.createOperationID}
      onSessionExpired={options.onSessionExpired ?? vi.fn()}
      realtimeClient={options.realtimeClient ?? immediateRealtimeClient()}
      workspaceID="wrk_main"
    />,
  );
}

function testClient(
  overrides: Partial<ChannelMessageClient> = {},
): ChannelMessageClient {
  return {
    listMessages: vi.fn().mockResolvedValue({
      messages: [],
      olderCursor: null,
    }),
    createMessage: vi.fn(),
    startThread: vi.fn(),
    getStartedThread: vi.fn(),
    ...overrides,
  };
}

function immediateRealtimeClient(): ChannelRealtimeClient {
  return {
    connect: vi.fn((_workspaceID, _channelID, handlers) => {
      handlers.onReady();
      return { close: vi.fn() };
    }),
  };
}

class RealtimeHarness {
  readonly handlers: ChannelRealtimeHandlers[] = [];
  readonly connections: Array<
    ChannelRealtimeConnection & { close: ReturnType<typeof vi.fn> }
  > = [];
  readonly client: ChannelRealtimeClient = {
    connect: vi.fn((_workspaceID, _channelID, handlers) => {
      const connection = { close: vi.fn() };
      this.handlers.push(handlers);
      this.connections.push(connection);
      return connection;
    }),
  };

  latest(): ChannelRealtimeHandlers {
    const handlers = this.handlers.at(-1);
    if (handlers === undefined) {
      throw new Error("realtime connection was not established");
    }
    return handlers;
  }
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}
