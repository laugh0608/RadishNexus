import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { pageProject } from "../test/collaboration-page";
import { configurationClient } from "../workspace/configuration-api";
import {
  documentClient,
  DocumentError,
  type DocumentView,
  type HistoryItem,
  type Page,
  type Result,
} from "./api";
import { DocumentPage } from "./DocumentPage";

const project = pageProject("prj_east", "east");
const button = (name: string) => screen.getByRole("button", { name });
const hide = () =>
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
const resume = () =>
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function view(revision = 2, canWrite = true, owner = project): DocumentView {
  const text = "正文 " + revision;
  return {
    capabilities: { write_document: canWrite },
    current: {
      ref: { type: "document", id: "doc_" + owner.key },
      project: { type: "project", id: owner.id },
      title: "设计说明 " + revision,
      revision,
      body_markdown: text,
      format_version: "nexus-markdown-v1",
      created_by: { kind: "user", id: "usr_author" },
      created_at: "2026-12-01T00:00:00Z",
      restored_from_revision: null,
      view: {
        format: "nexus-markdown-view-v1",
        nodes: [{ kind: "paragraph", children: [{ kind: "text", text }] }],
      },
      rendering_failure: null,
    },
    relations: [
      {
        visibility: "readable",
        direction: "incoming",
        relation_type: "relates-to",
        target: {
          ref: { type: "ticket", id: "tkt_" + owner.key },
          title: "来源工单",
        },
      },
    ],
    timeline: [],
  };
}

const older = { items: [view(1).current], next_cursor: null };

function setup(owner = project) {
  const config = vi.spyOn(configurationClient, "read").mockResolvedValue(owner);
  const current = view(2, true, owner);
  const client = {
    ...documentClient,
    read: vi.fn<typeof documentClient.read>().mockResolvedValue(current),
    history: vi.fn<typeof documentClient.history>().mockResolvedValue(older),
    revision: vi
      .fn<typeof documentClient.revision>()
      .mockResolvedValue(view(1).current),
    preview: vi
      .fn<typeof documentClient.preview>()
      .mockResolvedValue(view(9).current.view!),
    save: vi
      .fn<typeof documentClient.save>()
      .mockRejectedValue(new DocumentError("回执丢失", 503)),
    restore: vi.fn<typeof documentClient.restore>(),
  };
  const expired = vi.fn();
  render(
    <DocumentPage
      workspaceID="wrk_main"
      documentID={current.current.ref.id}
      client={client}
      onSessionExpired={expired}
    />,
  );
  return { client, expired, config };
}

async function edit() {
  fireEvent.click(await screen.findByRole("button", { name: "编辑文档" }));
  fireEvent.change(screen.getByLabelText("Markdown 正文"), {
    target: { value: "未提交草稿" },
  });
}

function expectProtectedContentHidden() {
  expect(document.body.textContent).not.toMatch(
    /服务改造|prj_east|doc_east|来源工单|设计说明|正文 [129]|usr_author/u,
  );
  expect(screen.queryByLabelText("Markdown 正文")).toBeNull();
  expect(screen.queryByRole("region", { name: "版本历史" })).toBeNull();
  expect(screen.queryByRole("link", { name: "项目文档" })).toBeNull();
  expect(screen.queryByRole("button", { name: "重试原操作" })).toBeNull();
  expect(screen.queryByRole("button", { name: "编辑文档" })).toBeNull();
}

afterEach(() => vi.restoreAllMocks());

it.each(["east", "west"])(
  "keeps the %s project's identity and exact return paths across reading, information and editing",
  async (key) => {
    const owner = pageProject("prj_" + key, key);
    const { client, config } = setup(owner);
    const checkIdentity = () => {
      expect(screen.getByText(owner.name).closest("strong")?.textContent).toBe(
        "服务改造 · " + key,
      );
      expect(screen.getByText(owner.id)).toBeTruthy();
      expect(screen.getByText("doc_" + key)).toBeTruthy();
      expect(
        screen.getByRole("link", { name: "工作区" }).getAttribute("href"),
      ).toBe("/");
      expect(
        screen.getByRole("link", { name: "项目文档" }).getAttribute("href"),
      ).toBe("/workspaces/wrk_main/projects/" + owner.id + "/documents");
    };
    const checkSource = (count: number) => {
      const links = screen.getAllByRole("link", { name: "来源工单" });
      expect(links).toHaveLength(count);
      for (const link of links)
        expect(link.getAttribute("href")).toBe(
          "/workspaces/wrk_main/tickets/tkt_" + key,
        );
    };
    await screen.findByRole("heading", { name: "设计说明 2" });
    checkIdentity();
    checkSource(1);
    fireEvent.click(button("文档信息"));
    expect(
      screen.getByRole("complementary", { name: "文档信息" }),
    ).toBeTruthy();
    checkIdentity();
    checkSource(2);
    await edit();
    checkIdentity();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    expect(
      fireEvent.click(screen.getByRole("link", { name: "项目文档" })),
    ).toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByDisplayValue("未提交草稿")).toBeTruthy();
    expect(config).toHaveBeenCalledOnce();
    expect(config).toHaveBeenCalledWith(
      "wrk_main",
      "project",
      owner.id,
      client.read.mock.calls[0]![2],
    );
  },
);

it.each([401, 404, 503])(
  "protects an edited document when the project recheck returns %i",
  async (status) => {
    const { client, config, expired } = setup();
    await edit();
    const lookup = deferred<typeof project>();
    config.mockReturnValueOnce(lookup.promise);
    fireEvent.focus(window);
    await waitFor(() => expect(config).toHaveBeenCalledTimes(2));
    expectProtectedContentHidden();
    await act(async () =>
      lookup.reject(new AuthRequestError("项目配置读取失败", { status })),
    );
    expectProtectedContentHidden();
    expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    if (status === 401) return;
    if (status === 404) expect(screen.getByText("文档不可用")).toBeTruthy();
    else expect(screen.getByRole("alert").textContent).toBe("项目配置读取失败");
    fireEvent.click(button("重新读取"));
    if (status === 404) {
      fireEvent.click(await screen.findByRole("button", { name: "编辑文档" }));
      expect(screen.getByLabelText("Markdown 正文")).toHaveProperty(
        "value",
        "正文 2",
      );
    } else expect(await screen.findByDisplayValue("未提交草稿")).toBeTruthy();
    expect(screen.getByText(project.id)).toBeTruthy();
    expect(client.save).not.toHaveBeenCalled();
  },
);

it("does not revive a draft if the detail confirmed read-only before configuration failed", async () => {
  const { client, config } = setup();
  await edit();
  client.read
    .mockResolvedValueOnce(view(3, false))
    .mockResolvedValue(view(4, true));
  config.mockRejectedValueOnce(
    new AuthRequestError("配置读取中断", { status: 503 }),
  );
  fireEvent.focus(window);
  await screen.findByText("配置读取中断");
  expectProtectedContentHidden();
  fireEvent.click(button("重新读取"));
  fireEvent.click(await screen.findByRole("button", { name: "编辑文档" }));
  expect(screen.getByLabelText("Markdown 正文")).toHaveProperty(
    "value",
    "正文 4",
  );
});

it("rejects mismatched project configuration and a history revision from a different project", async () => {
  const { config, client } = setup();
  const other = pageProject("prj_west", "west");
  config.mockResolvedValueOnce(other);
  await screen.findByText(/项目配置与文档所属项目不一致/u);
  expectProtectedContentHidden();
  expect(screen.queryByText(other.id)).toBeNull();
  fireEvent.click(button("重新读取"));
  await screen.findByText("正文 2");
  const old = view(1).current;
  old.project.id = other.id;
  client.revision.mockResolvedValueOnce(old);
  fireEvent.click(button("版本历史"));
  fireEvent.click(
    await screen.findByRole("button", { name: "版本 1 · 设计说明 1" }),
  );
  await screen.findByText("历史版本所属项目与当前文档不一致。");
  expect(screen.queryByText("正文 1")).toBeNull();
  expect(screen.queryByText("确认恢复为新版本")).toBeNull();
  expect(client.restore).not.toHaveBeenCalled();
  expect(client.read).toHaveBeenCalledTimes(2);
});

it("ignores a late project configuration after pagehide and a newer denied document read", async () => {
  const { client, config } = setup();
  const lookup = deferred<typeof project>();
  config.mockReturnValueOnce(lookup.promise);
  await waitFor(() => expect(config).toHaveBeenCalledOnce());
  expectProtectedContentHidden();
  hide();
  expect(config.mock.calls[0]![3]?.aborted).toBe(true);
  client.read.mockRejectedValueOnce(new DocumentError("读权已撤销", 404));
  resume();
  await screen.findByText("文档不可用");
  await act(async () => lookup.resolve(project));
  expectProtectedContentHidden();
  expect(screen.getByText("文档不可用")).toBeTruthy();
  expect(config).toHaveBeenCalledOnce();
});

it.each([401, 403, 404, "read-only", "offline"] as const)(
  "prevents a pending save retry from overtaking a focus check (%s)",
  async (result) => {
    const { client, expired } = setup();
    const access = deferred<DocumentView>();
    await edit();
    fireEvent.click(button("版本历史"));
    await screen.findByText("版本 1 · 设计说明 1");
    fireEvent.click(button("预览草稿"));
    await screen.findByText("正文 9");
    fireEvent.click(button("保存新版本"));
    await screen.findByText("回执丢失");
    expect(button("重试原操作")).toHaveProperty("disabled", false);

    client.read.mockReturnValueOnce(access.promise);
    fireEvent.focus(window);
    await waitFor(() => expect(client.read).toHaveBeenCalledTimes(2));
    expectProtectedContentHidden();
    await act(async () => {
      if (result === "read-only") access.resolve(view(3, false));
      else if (result === "offline")
        access.reject(new DocumentError("读取中断", 503));
      else access.reject(new DocumentError("访问已撤销", result));
    });
    expect(client.save).toHaveBeenCalledOnce();
    expect(expired).toHaveBeenCalledTimes(result === 401 ? 1 : 0);
    if (result === "offline") {
      expectProtectedContentHidden();
      fireEvent.click(button("重新读取"));
      const retry = await screen.findByRole("button", { name: "重试原操作" });
      expect(screen.getByDisplayValue("未提交草稿")).toHaveProperty(
        "disabled",
        true,
      );
      expect(client.save).toHaveBeenCalledOnce();
      fireEvent.click(retry);
      await waitFor(() => expect(client.save).toHaveBeenCalledTimes(2));
      expect(client.save.mock.calls[1]).toEqual(client.save.mock.calls[0]);
      return;
    }
    if (result === "read-only") {
      await screen.findByText("正文 3");
      expect(screen.queryByText("正文 9")).toBeNull();
      expect(screen.queryByText("重试原操作")).toBeNull();
      expect(screen.queryByLabelText("Markdown 正文")).toBeNull();
      expect(screen.queryByText("编辑文档")).toBeNull();
    } else {
      expectProtectedContentHidden();
      if (result === 401) return;
      expect(screen.getByText("文档不可用")).toBeTruthy();
    }
    client.read.mockResolvedValue(view(4));
    fireEvent.focus(window);
    fireEvent.click(await screen.findByRole("button", { name: "编辑文档" }));
    expect(screen.getByLabelText("Markdown 正文")).toHaveProperty(
      "value",
      "正文 4",
    );
    expect(client.save).toHaveBeenCalledOnce();
  },
);

it("discards late history during a restored page's access check and then clears a denied document", async () => {
  const { client } = setup();
  const history = deferred<Page<HistoryItem>>();
  const access = deferred<DocumentView>();
  await screen.findByText("来源工单");
  client.history.mockReturnValueOnce(history.promise);
  client.read.mockReturnValueOnce(access.promise);
  fireEvent.click(button("版本历史"));
  hide();
  expectProtectedContentHidden();
  expect(client.history.mock.calls[0]![3]?.aborted).toBe(true);
  expect(client.read).toHaveBeenCalledOnce();
  resume();
  await act(async () => history.resolve(older));
  await waitFor(() => expect(client.read).toHaveBeenCalledTimes(2));
  expectProtectedContentHidden();
  await act(async () => access.reject(new DocumentError("访问已撤销", 404)));
  await screen.findByText("文档不可用");
  expectProtectedContentHidden();
});

it("keeps the dirty draft private until a restored page confirms write access", async () => {
  const { client } = setup();
  const access = deferred<DocumentView>();
  await edit();
  client.read.mockReturnValueOnce(access.promise);
  hide();
  expectProtectedContentHidden();
  resume();
  await waitFor(() => expect(client.read).toHaveBeenCalledTimes(2));
  expectProtectedContentHidden();
  await act(async () => access.resolve(view()));
  expect(await screen.findByDisplayValue("未提交草稿")).toHaveProperty(
    "disabled",
    false,
  );
  expect(button("保存新版本")).toHaveProperty("disabled", false);
  expect(client.save).not.toHaveBeenCalled();
});

it.each(["denied", "writable"])(
  "rechecks after an in-flight save loses its receipt across page restoration (%s)",
  async (result) => {
    const { client } = setup();
    const save = deferred<Result>();
    const access = deferred<DocumentView>();
    await edit();
    client.save.mockReturnValueOnce(save.promise);
    client.read.mockReturnValueOnce(access.promise);
    fireEvent.click(button("保存新版本"));
    expect(client.save).toHaveBeenCalledOnce();
    const original = structuredClone(client.save.mock.calls[0]!);
    hide();
    expectProtectedContentHidden();
    resume();
    expectProtectedContentHidden();
    await act(async () => save.reject(new DocumentError("回执丢失")));
    await waitFor(() => expect(client.read).toHaveBeenCalledTimes(2));
    expectProtectedContentHidden();
    expect(client.save).toHaveBeenCalledOnce();
    if (result === "denied") {
      await act(async () => access.reject(new DocumentError("权限撤销", 404)));
      await screen.findByText("文档不可用");
      expectProtectedContentHidden();
      client.read.mockResolvedValue(view(4));
      fireEvent.click(button("重新读取"));
      await screen.findByText("正文 4");
      expect(screen.queryByText("重试原操作")).toBeNull();
      expect(client.save).toHaveBeenCalledOnce();
      return;
    }
    await act(async () => access.resolve(view(3)));
    const retry = await screen.findByRole("button", { name: "重试原操作" });
    expect(screen.getByDisplayValue("未提交草稿")).toHaveProperty(
      "disabled",
      true,
    );
    expect(client.save).toHaveBeenCalledOnce();
    fireEvent.click(retry);
    await screen.findByText("回执丢失");
    expect(client.save.mock.calls).toEqual([original, original]);
  },
);

it("keeps a denial after a save conflict and clears it on successful reread", async () => {
  const { client } = setup();
  await edit();
  client.save.mockRejectedValueOnce(new DocumentError("保存冲突", 409, 3));
  client.read
    .mockRejectedValueOnce(new DocumentError("权限撤销", 404))
    .mockResolvedValue(view(3));
  fireEvent.click(button("保存新版本"));
  await screen.findByText("文档不可用");
  expectProtectedContentHidden();
  expect(screen.getByRole("alert").textContent).toBe("权限撤销");
  fireEvent.click(button("重新读取"));
  await screen.findByText("正文 3");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText("重试原操作")).toBeNull();
  expect(client.save).toHaveBeenCalledOnce();
});

it("requires the version reported by a save conflict before allowing reapplication", async () => {
  const { client } = setup();
  await edit();
  client.save.mockRejectedValueOnce(new DocumentError("保存冲突", 409, 4));
  client.read
    .mockRejectedValueOnce(new DocumentError("重读失败", 503))
    .mockResolvedValueOnce(view(3))
    .mockResolvedValue(view(4));
  fireEvent.click(button("保存新版本"));
  for (const message of [
    "重读失败",
    "当前正文版本落后，请重新读取最新版本。",
  ]) {
    await screen.findByText(message);
    expect(screen.queryByText("基于最新版本重新应用草稿")).toBeNull();
    expect(button("保存新版本")).toHaveProperty("disabled", true);
    expect(screen.getByDisplayValue("未提交草稿")).toBeTruthy();
    fireEvent.click(button("读取最新版本"));
  }
  await screen.findByText("正文 4");
  fireEvent.click(button("基于最新版本重新应用草稿"));
  expect(screen.getByText("基于版本 4")).toBeTruthy();
  expect(button("保存新版本")).toHaveProperty("disabled", false);
  expect(client.save).toHaveBeenCalledOnce();
});

it.each(["文档标题", "Markdown 正文"])(
  "restores the selection of %s only after rechecking a writable draft",
  async (label) => {
    const { client } = setup();
    await edit();
    const field = () =>
      screen.getByLabelText<HTMLInputElement | HTMLTextAreaElement>(label);
    field().focus();
    field().setSelectionRange(1, 3, "backward");
    hide();
    expectProtectedContentHidden();
    resume();
    await screen.findByDisplayValue("未提交草稿");
    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe(1);
    expect(field().selectionEnd).toBe(3);
    expect(field().selectionDirection).toBe("backward");
    client.read.mockResolvedValueOnce(view(3, false));
    fireEvent.focus(window);
    await screen.findByText("正文 3");
    expect(screen.queryByDisplayValue("未提交草稿")).toBeNull();
  },
);

it.each(["save", "restore"] as const)(
  "keeps the original %s after an uncertain result and a CSRF refusal on retry",
  async (kind) => {
    const { client } = setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const write = client[kind];
    write
      .mockRejectedValueOnce(new DocumentError("网络中断"))
      .mockRejectedValueOnce(
        new DocumentError("安全校验失败", 403, undefined, "csrf_failed"),
      )
      .mockResolvedValueOnce({ ref: view().current.ref, applied_revision: 3 });
    if (kind === "save") {
      await edit();
      fireEvent.click(button("保存新版本"));
    } else {
      fireEvent.click(await screen.findByRole("button", { name: "版本历史" }));
      fireEvent.click(
        await screen.findByRole("button", { name: "版本 1 · 设计说明 1" }),
      );
      fireEvent.click(
        await screen.findByRole("button", { name: "确认恢复为新版本" }),
      );
    }
    await screen.findByText("网络中断");
    const original = structuredClone(write.mock.calls[0]!);
    expect(original[2]).toMatchObject({
      base_revision: 2,
      client_operation_id: expect.any(String),
      ...(kind === "save"
        ? { title: "设计说明 2", body_markdown: "未提交草稿" }
        : { restore_revision: 1, confirmed: true }),
    });
    fireEvent.click(button("重试原操作"));
    await screen.findByText("安全校验失败");
    expect(write.mock.calls).toEqual([original, original]);
    expect(screen.getByText("提交结果尚未确认")).toBeTruthy();
    if (kind === "save") {
      expect(screen.getByDisplayValue("未提交草稿")).toHaveProperty(
        "disabled",
        true,
      );
      expect(button("保存新版本")).toHaveProperty("disabled", true);
    } else expect(button("确认恢复为新版本")).toHaveProperty("disabled", true);
    client.read.mockResolvedValue(view(3));
    fireEvent.click(button("重试原操作"));
    await screen.findByText("正文 3");
    expect(screen.queryByText("重试原操作")).toBeNull();
    expect(screen.queryByText("安全校验失败")).toBeNull();
    expect(write.mock.calls).toEqual([original, original, original]);
    expect(confirm).toHaveBeenCalledTimes(kind === "restore" ? 1 : 0);
  },
);

it("does not mix a previous identity with an unverified project on a manual refresh", async () => {
  const { config, client } = setup();
  await edit();
  config.mockRejectedValueOnce(
    new AuthRequestError("配置超时", { status: 503 }),
  );
  fireEvent.click(button("读取最新版本"));
  await screen.findByText("配置超时");
  expectProtectedContentHidden();
  fireEvent.click(button("重新读取"));
  await screen.findByDisplayValue("未提交草稿");
  expect(client.save).not.toHaveBeenCalled();
});

it("discards a pending preview on leaving even if it resolves after a fresh authorized read", async () => {
  const { client } = setup();
  const old = deferred<NonNullable<DocumentView["current"]["view"]>>();
  client.preview.mockReturnValueOnce(old.promise);
  await edit();
  fireEvent.click(button("预览草稿"));
  hide();
  expect(client.preview.mock.calls[0]![3]?.aborted).toBe(true);
  resume();
  await screen.findByDisplayValue("未提交草稿");
  await act(async () => old.resolve(view(9).current.view!));
  expect(screen.queryByText("正文 9")).toBeNull();
  expect(button("预览草稿")).toHaveProperty("disabled", false);
});

it("aborts a selected revision on hide and ignores it after a later denial", async () => {
  const { client } = setup();
  const old = deferred<DocumentView["current"]>();
  client.revision.mockReturnValueOnce(old.promise);
  fireEvent.click(await screen.findByRole("button", { name: "版本历史" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "版本 1 · 设计说明 1" }),
  );
  hide();
  expect(client.revision.mock.calls[0]![3]?.aborted).toBe(true);
  client.read.mockRejectedValueOnce(new DocumentError("访问撤销", 404));
  resume();
  await screen.findByText("文档不可用");
  await act(async () => old.resolve(view(1).current));
  expectProtectedContentHidden();
  expect(client.read).toHaveBeenCalledTimes(2);
});

it("requires another read after an archive races a writable detail; archived pages are read-only", async () => {
  const { client, config } = setup();
  await edit();
  config.mockResolvedValue({ ...project, status: "archived" });
  fireEvent.focus(window);
  await screen.findByText("项目已归档，请重新读取当前文档权限。");
  expectProtectedContentHidden();
  client.read.mockResolvedValue(view(3, false));
  fireEvent.click(button("重新读取"));
  await screen.findByText("正文 3");
  expect(screen.getByText("服务改造").closest("strong")?.textContent).toBe(
    "服务改造 · east · 已归档",
  );
  expect(screen.queryByText("编辑文档")).toBeNull();
  expect(client.save).not.toHaveBeenCalled();
});
