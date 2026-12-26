import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { mockPageProject } from "../test/collaboration-page";
import { DocumentPage } from "./DocumentPage";
import {
  documentClient,
  DocumentError,
  parseView,
  type DocumentClient,
  type DocumentView,
  type HistoryItem,
  type Page,
} from "./api";
import { MarkdownView } from "./MarkdownView";
beforeEach(() => mockPageProject());
const view = (revision = 1, canWrite = true): DocumentView => ({
  capabilities: { write_document: canWrite },
  current: {
    ref: { type: "document", id: "doc_test" },
    project: { type: "project", id: "prj_test" },
    revision,
    title: `标题 ${revision}`,
    body_markdown: `正文 ${revision}`,
    format_version: "nexus-markdown-v1",
    created_by: { kind: "user", id: "usr_test" },
    created_at: "2026-09-26T01:00:00Z",
    restored_from_revision: null,
    view: {
      format: "nexus-markdown-view-v1",
      nodes: [
        {
          kind: "paragraph",
          children: [{ kind: "text", text: `正文 ${revision}` }],
        },
      ],
    },
    rendering_failure: null,
  },
  relations: [],
  timeline: [],
});
function mockClient(): DocumentClient {
  return {
    ...documentClient,
    read: vi.fn().mockResolvedValue(view()),
    save: vi.fn().mockResolvedValue({
      ref: { type: "document", id: "doc_test" },
      applied_revision: 2,
    }),
    history: vi.fn().mockResolvedValue({ items: [], next_cursor: null }),
  };
}
const noop = () => {};
async function edit() {
  fireEvent.click(await screen.findByRole("button", { name: "编辑文档" }));
  fireEvent.change(screen.getByLabelText("Markdown 正文"), {
    target: { value: "本地草稿😀" },
  });
}
describe("Document editing", () => {
  it("keeps draft on conflict and requires explicit reapplication", async () => {
    const client = mockClient();
    vi.mocked(client.save).mockRejectedValueOnce(
      new DocumentError("冲突", 409, 2),
    );
    vi.mocked(client.read)
      .mockResolvedValueOnce(view())
      .mockResolvedValue(view(2));
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={noop}
      />,
    );
    await edit();
    fireEvent.click(screen.getByRole("button", { name: "保存新版本" }));
    await screen.findByText("请比较最新版本与本地草稿");
    expect(
      (screen.getByLabelText("Markdown 正文") as HTMLTextAreaElement).value,
    ).toBe("本地草稿😀");
    expect(client.save).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole("button", { name: "基于最新版本重新应用草稿" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "保存新版本" }));
    await waitFor(() => expect(client.save).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(client.save).mock.calls;
    expect(calls[0]![2].base_revision).toBe(1);
    expect(calls[1]![2].base_revision).toBe(2);
    expect(calls[1]![2].client_operation_id).not.toBe(
      calls[0]![2].client_operation_id,
    );
  });
  it("retries uncertain commits with exactly the same input", async () => {
    const client = mockClient();
    vi.mocked(client.save).mockRejectedValueOnce(new DocumentError("网络中断"));
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={noop}
      />,
    );
    await edit();
    fireEvent.click(screen.getByRole("button", { name: "保存新版本" }));
    await screen.findByText("网络中断");
    await act(async () => {
      fireEvent(window, new Event("focus"));
    });
    expect(screen.getByText("网络中断")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "重试原操作" }));
    await waitFor(() => expect(client.save).toHaveBeenCalledTimes(2));
    expect(vi.mocked(client.save).mock.calls[0]![2]).toEqual(
      vi.mocked(client.save).mock.calls[1]![2],
    );
  });

  async function submitPendingDraft(client: DocumentClient) {
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={noop}
      />,
    );
    await edit();
    fireEvent.change(screen.getByLabelText("文档标题"), {
      target: { value: "接手人设计" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存新版本" }));
    return screen.findByRole("button", { name: "重试原操作" });
  }

  it("keeps the pending input and base when focus sees our save and then another author's revision", async () => {
    const client = mockClient();
    const own = view(2);
    own.current.title = "接手人设计";
    own.current.body_markdown = "本地草稿😀";
    vi.mocked(client.read)
      .mockResolvedValueOnce(view())
      .mockResolvedValueOnce(own)
      .mockResolvedValue(view(3));
    vi.mocked(client.save).mockRejectedValueOnce(new DocumentError("回执丢失"));
    await submitPendingDraft(client);
    for (const revision of [2, 3]) {
      fireEvent.focus(window);
      await screen.findByText(`当前已保存版本 ${revision}`);
      expect(screen.getByText("保存待确认")).toBeTruthy();
      expect(screen.getByLabelText("文档标题")).toHaveProperty(
        "value",
        own.current.title,
      );
      expect(screen.getByLabelText("Markdown 正文")).toHaveProperty(
        "value",
        own.current.body_markdown,
      );
      expect(screen.getByLabelText("Markdown 正文")).toHaveProperty(
        "disabled",
        true,
      );
      expect(screen.getByText("基于版本 1")).toBeTruthy();
      expect(screen.queryByText("请比较最新版本与本地草稿")).toBeNull();
      expect(client.save).toHaveBeenCalledOnce();
    }
    fireEvent.click(screen.getByRole("button", { name: "重试原操作" }));
    await screen.findByRole("heading", { name: "标题 3" });
    expect(screen.getByText("正文 3")).toBeTruthy();
    expect(screen.getByText("本次操作已保存为版本 2。")).toBeTruthy();
    expect(screen.queryByText(/正在读取当前版本/)).toBeNull();
    expect(screen.queryByText("提交结果尚未确认")).toBeNull();
    expect(client.save).toHaveBeenCalledTimes(2);
    expect(vi.mocked(client.save).mock.calls[1]).toEqual(
      vi.mocked(client.save).mock.calls[0],
    );
    expect(client.read).toHaveBeenCalledTimes(4);
  });

  it("shows a conflict only after a pending save is rejected against a newer revision", async () => {
    const client = mockClient();
    vi.mocked(client.read)
      .mockResolvedValueOnce(view())
      .mockResolvedValue(view(2));
    vi.mocked(client.save)
      .mockRejectedValueOnce(new DocumentError("结果未知", 503))
      .mockRejectedValueOnce(new DocumentError("冲突", 409, 2));
    await submitPendingDraft(client);
    fireEvent.focus(window);
    await screen.findByText("当前已保存版本 2");
    expect(screen.queryByText("请比较最新版本与本地草稿")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重试原操作" }));
    await screen.findByText("请比较最新版本与本地草稿");
    expect(screen.getByDisplayValue("本地草稿😀")).toHaveProperty(
      "disabled",
      false,
    );
    expect(screen.getByRole("button", { name: "保存新版本" })).toHaveProperty(
      "disabled",
      true,
    );
    expect(screen.queryByText("保存待确认")).toBeNull();
    expect(screen.queryByRole("button", { name: "重试原操作" })).toBeNull();
    expect(client.save).toHaveBeenCalledTimes(2);
  });

  it("keeps a confirmed receipt when the current read fails and recovers with a read alone", async () => {
    const client = mockClient();
    vi.mocked(client.read)
      .mockResolvedValueOnce(view())
      .mockRejectedValueOnce(new DocumentError("正文暂不可用", 503))
      .mockResolvedValue(view(3));
    vi.mocked(client.save).mockRejectedValueOnce(new DocumentError("回执丢失"));
    fireEvent.click(await submitPendingDraft(client));
    await screen.findByText("正文暂不可用");
    expect(screen.queryByText(/正在读取当前版本/)).toBeNull();
    expect(screen.getByText("本次操作已保存为版本 2。")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "重试原操作" })).toBeNull();
    expect(screen.getByText("上次读取版本 1")).toBeTruthy();
    expect(screen.queryByText("当前已保存版本 1")).toBeNull();
    expect(screen.getByRole("button", { name: "编辑文档" })).toHaveProperty(
      "disabled",
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "读取最新版本" }));
    await screen.findByText("正文 3");
    expect(screen.queryByText("正文暂不可用")).toBeNull();
    expect(screen.getByText("本次操作已保存为版本 2。")).toBeTruthy();
    expect(screen.getByRole("button", { name: "编辑文档" })).toHaveProperty(
      "disabled",
      false,
    );
    expect(client.save).toHaveBeenCalledTimes(2);
  });

  it("waits for the acknowledged save on focus and honors a downgrade during readback", async () => {
    const client = mockClient();
    vi.mocked(client.read)
      .mockResolvedValueOnce(view())
      .mockResolvedValueOnce(view())
      .mockResolvedValueOnce(view(2, false));
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={noop}
      />,
    );
    await edit();
    fireEvent.click(screen.getByRole("button", { name: "保存新版本" }));
    await screen.findByText(/当前正文版本落后/);
    expect(screen.getByText("上次读取版本 1")).toBeTruthy();
    fireEvent.focus(window);
    await screen.findByText("正文 2");
    expect(screen.getByText("当前已保存版本 2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "编辑文档" })).toBeNull();
    expect(screen.queryByText(/当前正文版本落后/)).toBeNull();
    expect(client.save).toHaveBeenCalledOnce();
  });

  it.each(["downgrade", "denial"])(
    "retains the save revision after a %s clears the page",
    async (reason) => {
      const client = mockClient();
      const read = vi.mocked(client.read).mockResolvedValueOnce(view());
      if (reason === "downgrade") read.mockResolvedValueOnce(view(1, false));
      else read.mockRejectedValueOnce(new DocumentError("当前无法访问", 404));
      read.mockResolvedValueOnce(view()).mockResolvedValue(view(2));
      render(
        <DocumentPage
          workspaceID="wrk_test"
          documentID="doc_test"
          client={client}
          onSessionExpired={noop}
        />,
      );
      await edit();
      fireEvent.click(screen.getByRole("button", { name: "保存新版本" }));
      const refresh = await screen.findByRole("button", { name: "重新读取" });
      expect(screen.queryByText("正文 1")).toBeNull();
      expect(screen.queryByDisplayValue("本地草稿😀")).toBeNull();
      await act(async () => {
        fireEvent.click(refresh);
      });
      expect(screen.queryByRole("button", { name: "编辑文档" })).toBeNull();
      expect(screen.getByText(/当前正文版本落后/)).toBeTruthy();
      fireEvent.click(refresh);
      await screen.findByText("正文 2");
      expect(screen.getByRole("button", { name: "编辑文档" })).toHaveProperty(
        "disabled",
        false,
      );
      expect(client.save).toHaveBeenCalledOnce();
    },
  );

  it("clears source, draft and history when access is revoked", async () => {
    const client = mockClient();
    vi.mocked(client.read)
      .mockResolvedValueOnce(view())
      .mockRejectedValue(new DocumentError("权限撤销", 404));
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={noop}
      />,
    );
    await edit();
    fireEvent.click(screen.getByRole("button", { name: "读取最新版本" }));
    await screen.findByText("文档不可用");
    expect(screen.queryByDisplayValue("本地草稿😀")).toBeNull();
    expect(screen.queryByText("正文 1")).toBeNull();
  });
  it("ignores out-of-order reads", async () => {
    const client = mockClient();
    let resolve!: (v: DocumentView) => void;
    vi.mocked(client.read)
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolve = r;
          }),
      )
      .mockResolvedValue(view(2));
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={noop}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
    await screen.findByRole("heading", { name: "标题 2" });
    await act(async () => resolve(view(1)));
    expect(screen.queryByRole("heading", { name: "标题 1" })).toBeNull();
  });
});
describe("document write refusal", () => {
  function open(client: DocumentClient, onSessionExpired = noop) {
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={onSessionExpired}
      />,
    );
  }
  const button = (name: string) => screen.getByRole("button", { name });

  it("opens read-only with history and comparisons available", async () => {
    const client = mockClient();
    vi.mocked(client.read).mockResolvedValue(view(3, false));
    client.history = vi
      .fn()
      .mockResolvedValue({ items: [view(1).current], next_cursor: null });
    client.revision = vi.fn().mockResolvedValue(view(1).current);
    open(client);
    await screen.findByText("正文 3");
    expect(screen.queryByRole("button", { name: "编辑文档" })).toBeNull();
    fireEvent.click(button("版本历史"));
    fireEvent.click(
      await screen.findByRole("button", { name: "版本 1 · 标题 1" }),
    );
    await screen.findByText("正文 1");
    expect(
      screen.queryByRole("button", { name: "确认恢复为新版本" }),
    ).toBeNull();
  });

  it("clears the draft, preview and uncertain save when focus reads a downgrade", async () => {
    const client = mockClient();
    vi.mocked(client.read)
      .mockResolvedValueOnce(view())
      .mockResolvedValueOnce(view(2, false))
      .mockResolvedValue(view(3));
    client.preview = vi.fn().mockResolvedValue(view(9).current.view);
    vi.mocked(client.save).mockRejectedValueOnce(
      new DocumentError("结果未确认", 503),
    );
    open(client);
    await edit();
    fireEvent.click(button("预览草稿"));
    await screen.findByText("正文 9");
    fireEvent.click(button("保存新版本"));
    await screen.findByRole("button", { name: "重试原操作" });
    fireEvent.focus(window);
    await screen.findByText("正文 2");
    expect(screen.queryByText("正文 9")).toBeNull();
    expect(screen.queryByRole("button", { name: "重试原操作" })).toBeNull();
    expect(screen.queryByLabelText("Markdown 正文")).toBeNull();
    fireEvent.focus(window);
    fireEvent.click(await screen.findByRole("button", { name: "编辑文档" }));
    expect(screen.getByLabelText("Markdown 正文")).toHaveProperty(
      "value",
      "正文 3",
    );
    expect(client.save).toHaveBeenCalledOnce();
  });

  it("requires the negotiated document boolean on current reads", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      for (const capabilities of [
        undefined,
        {},
        { write_document: "true" },
        { write_document: false, role: "viewer" },
      ]) {
        fetch.mockResolvedValueOnce(
          Response.json({ data: { ...view(), capabilities } }),
        );
        await expect(
          documentClient.read("wrk_test", "doc_test"),
        ).rejects.toThrow("响应不符合文档协议");
      }
      fetch.mockResolvedValueOnce(Response.json({ data: view(2, false) }));
      expect(
        (await documentClient.read("wrk_test", "doc_test")).capabilities
          .write_document,
      ).toBe(false);
      expect(fetch.mock.calls.at(-1)?.[0]).toBe(
        "/api/v1/workspaces/wrk_test/documents/doc_test/nexus-view?capabilities=document",
      );
    } finally {
      fetch.mockRestore();
    }
  });

  it("discards the draft, preview and pending save before rechecking access, then displays only the newly read revision", async () => {
    const client = mockClient();
    let finishRead!: (doc: DocumentView) => void;
    vi.mocked(client.read)
      .mockResolvedValueOnce(view())
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishRead = resolve;
        }),
      );
    client.preview = vi.fn().mockResolvedValue(view(9).current.view);
    vi.mocked(client.save)
      .mockRejectedValueOnce(new DocumentError("结果未确认", 503))
      .mockRejectedValueOnce(new DocumentError("文档操作被拒绝。", 403));
    open(client);
    await edit();
    fireEvent.click(button("预览草稿"));
    await screen.findByText("正文 9");
    fireEvent.click(button("保存新版本"));
    await screen.findByText("结果未确认");
    fireEvent.click(button("重试原操作"));
    await screen.findByRole("heading", { name: "正在读取文档" });
    expect(screen.queryByLabelText("Markdown 正文")).toBeNull();
    expect(screen.queryByText("正文 9")).toBeNull();
    expect(screen.queryByRole("link", { name: "项目文档" })).toBeNull();
    expect(screen.queryByRole("button", { name: "重试原操作" })).toBeNull();
    await act(async () => finishRead(view(2)));
    await screen.findByText("正文 2");
    expect(screen.getByText(/本页已切换为只读/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "编辑文档" })).toBeNull();
    expect(vi.mocked(client.save).mock.calls[1]).toEqual(
      vi.mocked(client.save).mock.calls[0],
    );
    expect(client.save).toHaveBeenCalledTimes(2);
  });

  it("keeps the editor and draft after a CSRF rejection", async () => {
    const client = mockClient();
    vi.mocked(client.save).mockRejectedValueOnce(
      new DocumentError(
        "安全校验失败，请重新登录。",
        403,
        undefined,
        "csrf_failed",
      ),
    );
    open(client);
    await edit();
    fireEvent.click(screen.getByRole("button", { name: "保存新版本" }));

    await screen.findByText("安全校验失败，请重新登录。");
    expect(screen.getByLabelText("Markdown 正文")).toHaveProperty(
      "value",
      "本地草稿😀",
    );
    expect(screen.queryByText(/本页已切换为只读/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "文档不可用" })).toBeNull();
    expect(
      (screen.getByRole("button", { name: "保存新版本" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("retries only the read after a failed recheck, keeping history available without restore", async () => {
    const client = mockClient();
    vi.mocked(client.read)
      .mockResolvedValueOnce(view())
      .mockRejectedValueOnce(new DocumentError("读取中断", 503))
      .mockResolvedValue(view(3));
    client.preview = vi
      .fn()
      .mockRejectedValueOnce(new DocumentError("文档操作被拒绝。", 403));
    client.history = vi
      .fn()
      .mockResolvedValue({ items: [view(2).current], next_cursor: null });
    client.revision = vi.fn().mockResolvedValue(view(2).current);
    client.restore = vi.fn();
    open(client);
    await edit();
    fireEvent.click(button("预览草稿"));
    await screen.findByRole("heading", { name: "文档暂时无法读取" });
    expect(screen.queryByText("正文 1")).toBeNull();
    expect(screen.queryByText(/本页已切换为只读/)).toBeNull();
    fireEvent.click(button("重新读取"));
    await screen.findByText("正文 3");
    expect(screen.queryByText("读取中断")).toBeNull();
    fireEvent.click(button("版本历史"));
    fireEvent.click(
      await screen.findByRole("button", { name: "版本 2 · 标题 2" }),
    );
    await screen.findByText("正文 2");
    expect(
      screen.queryByRole("button", { name: "确认恢复为新版本" }),
    ).toBeNull();
    expect(client.preview).toHaveBeenCalledTimes(1);
    expect(client.restore).not.toHaveBeenCalled();
    expect(client.save).not.toHaveBeenCalled();
  });

  it.each([401, 403, 404])(
    "clears the page when the authoritative read also fails with %i",
    async (status) => {
      const client = mockClient();
      const expired = vi.fn();
      vi.mocked(client.read)
        .mockResolvedValueOnce(view())
        .mockRejectedValueOnce(new DocumentError("当前无法访问", status));
      vi.mocked(client.save).mockRejectedValueOnce(
        new DocumentError("文档操作被拒绝。", 403),
      );
      open(client, expired);
      await edit();
      fireEvent.click(button("保存新版本"));
      await screen.findByRole("heading", { name: "文档不可用" });
      expect(screen.queryByText(/本页已切换为只读/)).toBeNull();
      expect(screen.queryByDisplayValue("本地草稿😀")).toBeNull();
      expect(screen.queryByText("正文 1")).toBeNull();
      expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
      expect(client.save).toHaveBeenCalledTimes(1);
    },
  );

  it("reports a CSRF rejection without inferring a project role", async () => {
    const cookie = vi
      .spyOn(document, "cookie", "get")
      .mockReturnValue("__Host-radishnexus-csrf=" + "x".repeat(43));
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json({ error: { code: "csrf_failed" } }, { status: 403 }),
      );
    try {
      await expect(
        documentClient.preview("wrk_test", "prj_test", "草稿"),
      ).rejects.toMatchObject({
        code: "csrf_failed",
        status: 403,
        message: "安全校验失败，请重新登录。",
      });
    } finally {
      fetch.mockRestore();
      cookie.mockRestore();
    }
  });
});
describe("safe display projection", () => {
  it("rejects extra props, unknown nodes, unsafe URLs and versions", () => {
    for (const node of [
      { kind: "script" },
      { kind: "paragraph", onClick: "bad" },
      { kind: "link", url: "javascript:alert(1)" },
      { kind: "link", url: "https://example.test/%0a" },
      { kind: "heading", level: 7 },
    ])
      expect(() =>
        parseView({ format: "nexus-markdown-view-v1", nodes: [node] }),
      ).toThrow();
    expect(() => parseView({ format: "unknown", nodes: [] })).toThrow();
  });
  it("renders text safely and only opens links on a click", () => {
    const projection = parseView({
      format: "nexus-markdown-view-v1",
      nodes: [
        {
          kind: "paragraph",
          children: [
            { kind: "text", text: "<img src=x onerror=alert(1)>" },
            {
              kind: "link",
              url: "https://example.test",
              children: [{ kind: "text", text: "外链" }],
            },
          ],
        },
      ],
    });
    const { container } = render(<MarkdownView view={projection} />);
    expect(container.querySelector("img")).toBeNull();
    const link = screen.getByRole("link", { name: "外链" });
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
  });
});

describe("Document workbench", () => {
  it("opens permission-filtered information and returns focus on Escape", async () => {
    const client = mockClient();
    const data = view();
    data.relations = [
      { visibility: "restricted" },
      {
        visibility: "readable",
        direction: "incoming",
        relation_type: "relates-to",
        target: {
          ref: { type: "ticket", id: "tkt_source" },
          title: "设计来源",
        },
      },
    ];
    vi.mocked(client.read).mockResolvedValue(data);
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={noop}
      />,
    );
    const toggle = await screen.findByRole("button", { name: "文档信息" });
    expect(
      screen.queryByRole("complementary", { name: "文档信息" }),
    ).toBeNull();
    expect(
      screen.getByRole("link", { name: "设计来源" }).getAttribute("href"),
    ).toBe("/workspaces/wrk_test/tickets/tkt_source");
    fireEvent.click(toggle);
    const info = screen.getByRole("complementary", { name: "文档信息" });
    expect(document.activeElement).toBe(info);
    expect(info.textContent).toContain("受限来源");
    fireEvent.keyDown(info, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(toggle));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    scroll.mockRestore();
  });

  it("clears an open information panel and source links on revocation", async () => {
    const client = mockClient();
    const data = view();
    data.relations = [
      {
        visibility: "readable",
        direction: "incoming",
        relation_type: "relates-to",
        target: {
          ref: { type: "ticket", id: "tkt_secret" },
          title: "来源标题待清除",
        },
      },
    ];
    vi.mocked(client.read)
      .mockResolvedValueOnce(data)
      .mockRejectedValue(new DocumentError("不可用", 404));
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={noop}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "文档信息" }));
    fireEvent(window, new Event("focus"));
    await screen.findByRole("heading", { name: "文档不可用" });
    expect(
      screen.queryByRole("complementary", { name: "文档信息" }),
    ).toBeNull();
    expect(screen.queryAllByText("来源标题待清除")).toHaveLength(0);
    expect(screen.queryByRole("link", { name: "项目文档" })).toBeNull();
  });

  it("preserves explicit history restore confirmation after layout changes", async () => {
    const client = mockClient();
    const data = view(2);
    vi.mocked(client.read).mockResolvedValue(data);
    client.history = vi
      .fn()
      .mockResolvedValue({ items: [view().current], next_cursor: null });
    client.revision = vi.fn().mockResolvedValue(view().current);
    client.restore = vi
      .fn()
      .mockResolvedValue({ ref: data.current.ref, applied_revision: 3 });
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={noop}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "版本历史" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "版本 1 · 标题 1" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "确认恢复为新版本" }),
    );
    expect(client.restore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认恢复为新版本" }));
    await waitFor(() =>
      expect(client.restore).toHaveBeenCalledWith(
        "wrk_test",
        "doc_test",
        expect.objectContaining({
          base_revision: 2,
          restore_revision: 1,
          confirmed: true,
        }),
      ),
    );
    confirm.mockRestore();
  });
});

describe("document activity revisions", () => {
  function activityClient() {
    const client = mockClient();
    const doc = view(8);
    doc.timeline = [
      {
        id: "activity_restored",
        activity_type: "document.revised",
        actor: { kind: "user", id: "usr_author" },
        occurred_at: doc.current.created_at,
        revision: 7,
        restored_from_revision: 2,
        subjects: [],
        imported: true,
      },
    ];
    vi.mocked(client.read).mockResolvedValue(doc);
    client.revision = vi.fn().mockResolvedValue(view(7).current);
    client.restore = vi.fn();
    return client;
  }
  const openActivity = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "文档信息" }));
    return screen.getByRole("button", { name: "版本 7 · 恢复自版本 2" });
  };

  it("reads the version produced by an imported restore and focuses its comparison", async () => {
    const client = activityClient();
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={noop}
      />,
    );
    const activity = await openActivity();
    expect(activity.closest("li")?.textContent).toContain("导入历史");
    vi.mocked(client.read).mockResolvedValue(view(9));
    fireEvent.click(activity);
    const heading = await screen.findByRole("heading", {
      name: "历史版本 7 · 标题 7",
    });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(
      screen.getByRole("heading", { name: "当前版本 9 · 标题 9" }),
    ).toBeTruthy();
    expect(screen.getByText("正文 7")).toBeTruthy();
    expect(
      screen.queryByRole("complementary", { name: "文档信息" }),
    ).toBeNull();
    expect(vi.mocked(client.revision).mock.calls).toEqual([
      ["wrk_test", "doc_test", 7, expect.any(AbortSignal)],
    ]);
    expect(client.history).not.toHaveBeenCalled();
    expect(client.restore).not.toHaveBeenCalled();
  });

  it("keeps the activity available to retry a transient failure and clears all content on denial", async () => {
    const client = activityClient();
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={noop}
      />,
    );
    fireEvent.click(await openActivity());
    await screen.findByText("正文 7");
    vi.mocked(client.revision)
      .mockRejectedValueOnce(new DocumentError("读取中断", 503))
      .mockRejectedValueOnce(new DocumentError("不可用", 404));
    const activity = await openActivity();
    fireEvent.click(activity);
    await screen.findByText("读取中断");
    expect(screen.queryByText("正文 7")).toBeNull();
    expect(screen.getByText("正文 8")).toBeTruthy();
    fireEvent.click(activity);
    await screen.findByRole("heading", { name: "文档不可用" });
    expect(screen.queryByText("正文 8")).toBeNull();
    expect(
      screen.queryByRole("complementary", { name: "文档信息" }),
    ).toBeNull();
    expect(screen.queryByRole("region", { name: "历史版本" })).toBeNull();
    expect(screen.queryByText(/usr_author/)).toBeNull();
    expect(client.restore).not.toHaveBeenCalled();
  });
});

describe("document history pagination", () => {
  const page = (n: number, cursor: string | null): Page<HistoryItem> => ({
    items: [view(n).current],
    next_cursor: cursor,
  });
  const button = (name: string) => screen.getByRole("button", { name });
  async function open(client: DocumentClient, onExpired = noop) {
    render(
      <DocumentPage
        workspaceID="wrk_test"
        documentID="doc_test"
        client={client}
        onSessionExpired={onExpired}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "版本历史" }));
  }

  async function selectRestoreSource() {
    const client = mockClient();
    vi.mocked(client.read).mockResolvedValue(view(3));
    vi.mocked(client.history).mockResolvedValue(page(2, null));
    client.revision = vi.fn().mockResolvedValue(view(2).current);
    await open(client);
    fireEvent.click(
      await screen.findByRole("button", { name: "版本 2 · 标题 2" }),
    );
    await screen.findByRole("heading", { name: "当前版本 3 · 标题 3" });
    return client;
  }

  async function selectBeforeRestoreConflict() {
    const client = await selectRestoreSource();
    client.restore = vi
      .fn()
      .mockRejectedValueOnce(new DocumentError("旧基线", 409, 4));
    return client;
  }

  it("retries the original restoration and blocks stale edits and comparisons until a fresh read", async () => {
    const client = await selectRestoreSource();
    client.restore = vi
      .fn()
      .mockRejectedValueOnce(new DocumentError("恢复回执丢失"))
      .mockResolvedValue({ ref: view().current.ref, applied_revision: 4 });
    vi.mocked(client.read)
      .mockRejectedValueOnce(new DocumentError("最新正文暂不可用", 503))
      .mockResolvedValueOnce(view(3))
      .mockResolvedValue(view(5));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      fireEvent.click(button("确认恢复为新版本"));
      fireEvent.click(
        await screen.findByRole("button", { name: "重试原操作" }),
      );
      await screen.findByText("最新正文暂不可用");
      expect(screen.getByText("本次操作已保存为版本 4。")).toBeTruthy();
      expect(screen.getByText("上次读取版本 3")).toBeTruthy();
      expect(screen.getByText("正文 3")).toBeTruthy();
      expect(button("编辑文档")).toHaveProperty("disabled", true);
      expect(screen.queryByRole("button", { name: "重试原操作" })).toBeNull();
      fireEvent.click(button("版本历史"));
      fireEvent.click(
        await screen.findByRole("button", { name: "版本 2 · 标题 2" }),
      );
      await screen.findByText(/当前正文版本落后/);
      expect(
        screen.queryByRole("button", { name: "确认恢复为新版本" }),
      ).toBeNull();
      expect(button("编辑文档")).toHaveProperty("disabled", true);
      fireEvent.click(button("版本 2 · 标题 2"));
      await screen.findByRole("heading", { name: "当前版本 5 · 标题 5" });
      expect(button("确认恢复为新版本")).toHaveProperty("disabled", false);
      expect(button("编辑文档")).toHaveProperty("disabled", false);
      expect(screen.getByText("本次操作已保存为版本 4。")).toBeTruthy();
      const calls = vi.mocked(client.restore).mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls[0]![2]).toMatchObject({
        base_revision: 3,
        restore_revision: 2,
        confirmed: true,
      });
      expect(calls[1]).toEqual(calls[0]);
      expect(confirm).toHaveBeenCalledOnce();
    } finally {
      confirm.mockRestore();
    }
  });

  it("does not regress to the restored revision if focus already read a newer save", async () => {
    const client = await selectRestoreSource();
    client.restore = vi
      .fn()
      .mockRejectedValueOnce(new DocumentError("恢复回执丢失"))
      .mockResolvedValue({ ref: view().current.ref, applied_revision: 4 });
    vi.mocked(client.read)
      .mockResolvedValueOnce(view(5))
      .mockResolvedValueOnce(view(4))
      .mockResolvedValue(view(5));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      fireEvent.click(button("确认恢复为新版本"));
      await screen.findByRole("button", { name: "重试原操作" });
      fireEvent.focus(window);
      await screen.findByRole("heading", { name: "当前版本 5 · 标题 5" });
      fireEvent.click(screen.getByRole("button", { name: "重试原操作" }));
      await screen.findByText(/当前正文版本落后/);
      expect(screen.getByText("本次操作已保存为版本 4。")).toBeTruthy();
      expect(screen.getByText("上次读取版本 5")).toBeTruthy();
      expect(screen.queryByText("正文 4")).toBeNull();
      expect(button("编辑文档")).toHaveProperty("disabled", true);
      fireEvent.focus(window);
      await screen.findByText("当前已保存版本 5");
      expect(button("编辑文档")).toHaveProperty("disabled", false);
      expect(client.restore).toHaveBeenCalledTimes(2);
      expect(confirm).toHaveBeenCalledOnce();
    } finally {
      confirm.mockRestore();
    }
  });

  it("compares the selected source with the new head after a restore conflict and requires a fresh confirmation", async () => {
    const client = await selectBeforeRestoreConflict();
    vi.mocked(client.read)
      .mockResolvedValueOnce(view(4))
      .mockResolvedValue(view(5));
    vi.mocked(client.restore).mockResolvedValue({
      ref: view().current.ref,
      applied_revision: 5,
    });
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    try {
      fireEvent.click(button("确认恢复为新版本"));
      await screen.findByRole("heading", { name: "当前版本 4 · 标题 4" });
      expect(screen.getByText("正文 2")).toBeTruthy();
      expect(screen.getByText(/请重新对比后再确认/)).toBeTruthy();
      expect(screen.queryByText("旧基线")).toBeNull();
      fireEvent.click(button("编辑文档"));
      expect(screen.queryByText("请比较最新版本与本地草稿")).toBeNull();
      fireEvent.click(button("放弃草稿"));
      fireEvent.click(button("确认恢复为新版本"));
      expect(client.restore).toHaveBeenCalledOnce();
      fireEvent.click(button("确认恢复为新版本"));
      await screen.findByText("当前已保存版本 5");
      expect(confirm.mock.calls.map(([message]) => message)).toEqual([
        "以当前版本 3 为基础，将版本 2 的内容恢复为新版本？",
        "以当前版本 4 为基础，将版本 2 的内容恢复为新版本？",
        "以当前版本 4 为基础，将版本 2 的内容恢复为新版本？",
      ]);
      const calls = vi.mocked(client.restore).mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls[0]![2]).toMatchObject({
        base_revision: 3,
        restore_revision: 2,
        confirmed: true,
      });
      expect(calls[1]![2]).toMatchObject({
        base_revision: 4,
        restore_revision: 2,
        confirmed: true,
      });
      expect(calls[1]![2].client_operation_id).not.toBe(
        calls[0]![2].client_operation_id,
      );
      expect(screen.queryByText(/请重新对比后再确认/)).toBeNull();
    } finally {
      confirm.mockRestore();
    }
  });

  it("keeps the restore source but blocks reconfirmation through a failed or lagging read", async () => {
    const client = await selectBeforeRestoreConflict();
    vi.mocked(client.read)
      .mockRejectedValueOnce(new DocumentError("正文读取中断", 503))
      .mockResolvedValueOnce(view(3))
      .mockResolvedValue(view(5));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      fireEvent.click(button("确认恢复为新版本"));
      await screen.findByText("正文读取中断");
      expect(screen.queryByText("旧基线")).toBeNull();
      expect(screen.getByText("正文 2")).toBeTruthy();
      expect(button("确认恢复为新版本")).toHaveProperty("disabled", true);
      fireEvent.click(button("读取最新版本"));
      await screen.findByText(/当前正文版本落后/);
      fireEvent.click(button("确认恢复为新版本"));
      expect(confirm).toHaveBeenCalledOnce();
      fireEvent.click(button("读取最新版本"));
      await screen.findByRole("heading", { name: "当前版本 5 · 标题 5" });
      expect(screen.getByText("正文 2")).toBeTruthy();
      expect(button("确认恢复为新版本")).toHaveProperty("disabled", false);
      expect(client.restore).toHaveBeenCalledOnce();
      expect(client.revision).toHaveBeenCalledOnce();
    } finally {
      confirm.mockRestore();
    }
  });

  it("recovers a restore comparison as read-only on focus if write access is lost", async () => {
    const client = await selectBeforeRestoreConflict();
    vi.mocked(client.read)
      .mockRejectedValueOnce(new DocumentError("读取中断", 503))
      .mockResolvedValue(view(4, false));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      fireEvent.click(button("确认恢复为新版本"));
      await screen.findByText("读取中断");
      fireEvent.focus(window);
      await screen.findByRole("heading", { name: "当前版本 4 · 标题 4" });
      expect(screen.getByText("正文 2")).toBeTruthy();
      expect(screen.queryByText("读取中断")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "确认恢复为新版本" }),
      ).toBeNull();
      expect(screen.queryByText(/请重新对比后再确认/)).toBeNull();
      expect(client.restore).toHaveBeenCalledOnce();
    } finally {
      confirm.mockRestore();
    }
  });

  it("retains the denial when the post-conflict read loses access", async () => {
    const client = await selectBeforeRestoreConflict();
    vi.mocked(client.read).mockRejectedValueOnce(
      new DocumentError("文档访问已撤销", 404),
    );
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      fireEvent.click(button("确认恢复为新版本"));
      await screen.findByRole("heading", { name: "文档不可用" });
      expect(screen.getByText("文档访问已撤销")).toBeTruthy();
      expect(screen.queryByText("正文 2")).toBeNull();
      expect(screen.queryByRole("region", { name: "版本历史" })).toBeNull();
      expect(client.restore).toHaveBeenCalledOnce();
    } finally {
      confirm.mockRestore();
    }
  });

  it("compares against a fresh detail and honours a downgrade even when the history list is newer", async () => {
    const client = mockClient();
    vi.mocked(client.history).mockResolvedValue(page(2, null));
    client.revision = vi.fn().mockResolvedValue(view(2).current);
    await open(client);
    await screen.findByText(/历史中已有版本 2/);
    expect(client.read).toHaveBeenCalledOnce();
    await edit();
    vi.mocked(client.read).mockResolvedValue(view(2, false));
    fireEvent.click(button("版本 2 · 标题 2"));
    await screen.findByRole("heading", { name: "当前版本 2 · 标题 2" });
    expect(screen.queryByText(/历史中已有版本/)).toBeNull();
    expect(screen.queryByText("正文 1")).toBeNull();
    expect(screen.queryByDisplayValue("本地草稿😀")).toBeNull();
    expect(screen.queryByRole("button", { name: "编辑文档" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "确认恢复为新版本" }),
    ).toBeNull();
    expect(client.save).not.toHaveBeenCalled();
  });

  it("refreshes a stale first page explicitly without discarding a conflicting draft", async () => {
    const client = mockClient();
    vi.mocked(client.history)
      .mockResolvedValueOnce(page(1, null))
      .mockResolvedValueOnce(page(2, "older"));
    client.revision = vi.fn().mockResolvedValue(view().current);
    await open(client);
    await screen.findByText("第 1 页");
    await edit();
    vi.mocked(client.read).mockResolvedValue(view(2));
    fireEvent.click(button("版本 1 · 标题 1"));
    await screen.findByRole("heading", { name: "当前版本 2 · 标题 2" });
    expect(screen.getByText("请比较最新版本与本地草稿")).toBeTruthy();
    expect(button("确认恢复为新版本")).toHaveProperty("disabled", true);
    fireEvent.click(button("刷新版本历史"));
    await screen.findByRole("button", { name: "版本 2 · 标题 2" });
    expect(screen.queryByRole("button", { name: "刷新版本历史" })).toBeNull();
    expect(screen.queryByRole("region", { name: "历史版本" })).toBeNull();
    expect(screen.getByDisplayValue("本地草稿😀")).toBeTruthy();
    expect(button("保存新版本")).toHaveProperty("disabled", true);
    expect(client.read).toHaveBeenCalledTimes(2);
    expect(client.save).not.toHaveBeenCalled();
  });

  it("withholds comparison on failed detail reads and clears history when access is lost", async () => {
    const client = mockClient();
    vi.mocked(client.history).mockResolvedValue(page(2, null));
    client.revision = vi.fn().mockResolvedValue(view(2).current);
    await open(client);
    const row = await screen.findByRole("button", { name: "版本 2 · 标题 2" });
    vi.mocked(client.read)
      .mockRejectedValueOnce(new DocumentError("正文读取中断", 503))
      .mockResolvedValueOnce(view(1))
      .mockRejectedValueOnce(new DocumentError("不可用", 404));
    fireEvent.click(row);
    await screen.findByText("正文读取中断");
    expect(screen.queryByText("正文 2")).toBeNull();
    fireEvent.click(row);
    await screen.findByText(/当前正文版本落后/);
    expect(screen.queryByRole("region", { name: "历史版本" })).toBeNull();
    fireEvent.click(row);
    await screen.findByRole("heading", { name: "文档不可用" });
    expect(screen.queryByText("正文 1")).toBeNull();
    expect(screen.queryByText("正文 2")).toBeNull();
    expect(screen.queryByRole("region", { name: "版本历史" })).toBeNull();
  });

  it("clears a draft on a downgrade even if the detail trails the known history, then retries only the read", async () => {
    const client = mockClient();
    vi.mocked(client.history).mockResolvedValue({
      items: [view(2).current, view(1).current],
      next_cursor: null,
    });
    client.revision = vi.fn().mockResolvedValue(view(1).current);
    await open(client);
    await screen.findByText("第 1 页");
    await edit();
    vi.mocked(client.read)
      .mockResolvedValueOnce(view(1, false))
      .mockResolvedValue(view(2, false));
    fireEvent.click(button("版本 1 · 标题 1"));
    await screen.findByText(/当前正文版本落后/);
    expect(screen.queryByDisplayValue("本地草稿😀")).toBeNull();
    expect(screen.queryByRole("region", { name: "版本历史" })).toBeNull();
    fireEvent.click(button("重新读取"));
    await screen.findByText("正文 2");
    expect(screen.queryByText(/当前正文版本落后/)).toBeNull();
    expect(screen.queryByRole("button", { name: "编辑文档" })).toBeNull();
    expect(client.revision).toHaveBeenCalledOnce();
    expect(client.save).not.toHaveBeenCalled();
  });

  it("rereads the newer page, clears the prior comparison and retries only the confirmed restore", async () => {
    const client = mockClient();
    client.read = vi.fn().mockResolvedValue(view(3));
    client.history = vi
      .fn()
      .mockResolvedValueOnce(page(3, "older_2"))
      .mockResolvedValueOnce(page(2, "older_1"))
      .mockResolvedValueOnce(page(1, null))
      .mockResolvedValueOnce(page(2, "older_1"));
    client.revision = vi.fn(async (_w, _d, n) => view(n).current);
    client.restore = vi
      .fn()
      .mockRejectedValueOnce(new DocumentError("结果未知"))
      .mockResolvedValue({ ref: view().current.ref, applied_revision: 4 });
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    try {
      await open(client);
      await screen.findByText("第 1 页");
      expect(button("较新版本").hasAttribute("disabled")).toBe(true);
      fireEvent.click(button("更早版本"));
      await screen.findByText("第 2 页");
      expect(screen.queryByRole("button", { name: "刷新版本历史" })).toBeNull();
      fireEvent.click(button("更早版本"));
      await screen.findByText("第 3 页");
      expect(button("更早版本").hasAttribute("disabled")).toBe(true);
      fireEvent.click(button("版本 1 · 标题 1"));
      await screen.findByRole("region", { name: "历史版本" });
      fireEvent.click(button("较新版本"));
      expect(screen.queryByRole("region", { name: "历史版本" })).toBeNull();
      await screen.findByText("第 2 页");
      expect(
        vi.mocked(client.history).mock.calls.map((call) => call[2]),
      ).toEqual([undefined, "older_2", "older_1", "older_2"]);
      expect(client.restore).not.toHaveBeenCalled();
      fireEvent.click(button("版本 2 · 标题 2"));
      const restore = await screen.findByRole("button", {
        name: "确认恢复为新版本",
      });
      fireEvent.click(restore);
      expect(client.restore).not.toHaveBeenCalled();
      fireEvent.click(restore);
      await screen.findByText("结果未知");
      expect(confirm).toHaveBeenLastCalledWith(
        "以当前版本 3 为基础，将版本 2 的内容恢复为新版本？",
      );
      expect(button("较新版本").hasAttribute("disabled")).toBe(true);
      expect(button("更早版本").hasAttribute("disabled")).toBe(true);
      fireEvent.click(button("重试原操作"));
      await waitFor(() => expect(client.restore).toHaveBeenCalledTimes(2));
      const calls = vi.mocked(client.restore).mock.calls;
      expect(calls[0]).toEqual([
        "wrk_test",
        "doc_test",
        expect.objectContaining({
          base_revision: 3,
          restore_revision: 2,
          confirmed: true,
        }),
      ]);
      expect(calls[1]).toEqual(calls[0]);
    } finally {
      confirm.mockRestore();
    }
  });

  it("recovers the requested page after a transient error without losing its way back", async () => {
    const client = mockClient();
    client.history = vi
      .fn()
      .mockResolvedValueOnce(page(3, "older"))
      .mockRejectedValueOnce(new DocumentError("读取中断"))
      .mockResolvedValueOnce(page(2, null))
      .mockResolvedValueOnce(page(3, "older"));
    await open(client);
    fireEvent.click(await screen.findByRole("button", { name: "更早版本" }));
    await screen.findByRole("alert");
    fireEvent.click(button("重试本页历史"));
    await screen.findByText("第 2 页");
    expect(screen.queryByText("读取中断")).toBeNull();
    fireEvent.click(button("较新版本"));
    await screen.findByText("第 1 页");
    expect(vi.mocked(client.history).mock.calls.map((call) => call[2])).toEqual(
      [undefined, "older", "older", undefined],
    );
  });

  it("returns straight to the latest history from a failed older page and preserves the draft", async () => {
    const client = mockClient();
    client.read = vi.fn().mockResolvedValue(view(3));
    client.history = vi
      .fn()
      .mockResolvedValueOnce(page(3, "older_2"))
      .mockResolvedValueOnce(page(2, "older_1"))
      .mockRejectedValueOnce(new DocumentError("读取中断", 503))
      .mockResolvedValueOnce(page(4, "latest_3"));
    client.revision = vi.fn().mockResolvedValue(view(2).current);
    await open(client);
    await screen.findByText("第 1 页");
    await edit();
    fireEvent.click(button("更早版本"));
    fireEvent.click(
      await screen.findByRole("button", { name: "版本 2 · 标题 2" }),
    );
    await screen.findByRole("region", { name: "历史版本" });
    fireEvent.click(button("更早版本"));
    await screen.findByText("读取中断");
    expect(screen.queryByRole("region", { name: "历史版本" })).toBeNull();
    expect(client.read).toHaveBeenCalledTimes(2);
    fireEvent.click(button("返回最新历史"));

    await screen.findByRole("button", { name: "版本 4 · 标题 4" });
    expect(screen.getByText("第 1 页")).toBeDefined();
    expect(screen.getByDisplayValue("本地草稿😀")).toBeDefined();
    expect(screen.queryByText("读取中断")).toBeNull();
    expect(vi.mocked(client.history).mock.calls.map((call) => call[2])).toEqual(
      [undefined, "older_2", "older_1", undefined],
    );
    expect(client.read).toHaveBeenCalledTimes(2);
    expect(client.save).not.toHaveBeenCalled();
  });

  it("clears current content and the source Ticket when returning to latest history is denied", async () => {
    const client = mockClient();
    const data = view(3);
    data.relations = [
      {
        visibility: "readable",
        direction: "incoming",
        relation_type: "relates-to",
        target: {
          ref: { type: "ticket", id: "tkt_source" },
          title: "关联来源工单",
        },
      },
    ];
    vi.mocked(client.read).mockResolvedValue(data);
    vi.mocked(client.history)
      .mockResolvedValueOnce(page(3, "older_2"))
      .mockRejectedValueOnce(new DocumentError("读取中断", 503))
      .mockRejectedValueOnce(new DocumentError("失去读权", 404));
    await open(client);
    await screen.findByRole("link", { name: "关联来源工单" });
    fireEvent.click(await screen.findByRole("button", { name: "更早版本" }));
    await screen.findByText("读取中断");
    fireEvent.click(button("返回最新历史"));

    await screen.findByRole("heading", { name: "文档不可用" });
    expect(client.history).toHaveBeenLastCalledWith(
      "wrk_test",
      "doc_test",
      undefined,
      expect.any(AbortSignal),
    );
    expect(screen.queryByText("正文 3")).toBeNull();
    expect(screen.queryByRole("link", { name: "关联来源工单" })).toBeNull();
    expect(screen.queryByRole("link", { name: "项目文档" })).toBeNull();
    expect(screen.queryByRole("region", { name: "版本历史" })).toBeNull();
  });

  it.each([401, 403, 404])(
    "clears document and history on a denied page retry (%i)",
    async (status) => {
      const client = mockClient(),
        expired = vi.fn();
      client.history = vi
        .fn()
        .mockResolvedValueOnce(page(3, "older_2"))
        .mockResolvedValueOnce(page(2, "older_1"))
        .mockResolvedValueOnce(page(1, null))
        .mockRejectedValueOnce(new DocumentError("读取中断"))
        .mockRejectedValueOnce(new DocumentError("失去读权", status));
      await open(client, expired);
      fireEvent.click(await screen.findByRole("button", { name: "更早版本" }));
      await screen.findByText("第 2 页");
      fireEvent.click(button("更早版本"));
      await screen.findByText("第 3 页");
      fireEvent.click(button("较新版本"));
      await screen.findByText("读取中断");
      expect(
        screen.queryByRole("button", { name: "版本 1 · 标题 1" }),
      ).toBeNull();
      fireEvent.click(button("重试本页历史"));
      await screen.findByRole("heading", { name: "文档不可用" });
      expect(screen.queryByText("正文 1")).toBeNull();
      expect(screen.queryByRole("region", { name: "版本历史" })).toBeNull();
      expect(
        vi
          .mocked(client.history)
          .mock.calls.slice(-2)
          .map((call) => call[2]),
      ).toEqual(["older_2", "older_2"]);
      expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    },
  );

  it("rechecks access after restoration even if a history request was already in progress", async () => {
    const client = mockClient();
    let finish!: (data: Page<HistoryItem>) => void;
    client.history = vi.fn().mockImplementationOnce(
      () =>
        new Promise((done) => {
          finish = done;
        }),
    );
    client.read = vi
      .fn()
      .mockResolvedValueOnce(view())
      .mockRejectedValueOnce(new DocumentError("不可访问", 404));
    await open(client);
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    await act(async () => finish(page(1, null)));
    await screen.findByRole("heading", { name: "文档不可用" });
    expect(
      screen.queryByRole("button", { name: "版本 1 · 标题 1" }),
    ).toBeNull();
  });

  it("rejects a different document or revision before showing the comparison", async () => {
    const payload = view(2).current;
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      for (const value of [
        { ...payload, revision: 3 },
        { ...payload, ref: { type: "document", id: "doc_other" } },
      ]) {
        fetch.mockResolvedValueOnce(Response.json({ data: value }));
        await expect(
          documentClient.revision("wrk_test", "doc_test", 2),
        ).rejects.toThrow("响应不符合文档协议");
      }
      fetch.mockResolvedValueOnce(
        Response.json({
          data: {
            ...view(2),
            current: { ...payload, ref: { type: "document", id: "doc_other" } },
          },
        }),
      );
      await expect(documentClient.read("wrk_test", "doc_test")).rejects.toThrow(
        "响应不符合文档协议",
      );
    } finally {
      fetch.mockRestore();
    }
  });
});

describe("workbench draft navigation", () => {
  it("keeps skip links local while still protecting navigation away", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(
      <>
        <a href="#content">跳到内容</a>
        <a href="/account">离开文档</a>
        <div id="content">
          <DocumentPage
            workspaceID="wrk_test"
            documentID="doc_test"
            client={mockClient()}
            onSessionExpired={noop}
          />
        </div>
      </>,
    );
    await edit();
    fireEvent.click(screen.getByRole("link", { name: "跳到内容" }));
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "离开文档" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(
      (screen.getByLabelText("Markdown 正文") as HTMLTextAreaElement).value,
    ).toBe("本地草稿😀");
    confirm.mockRestore();
  });
});
