import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import {
  browserChannelMessageClient,
  ChannelRequestError,
} from "../channel/api";
import {
  pageProject,
  proposedDecision,
  thread,
  threadView,
} from "../test/collaboration-page";
import { configurationClient } from "../workspace/configuration-api";
import { CollaborationPage } from "./CollaborationPage";
import { browserCollaborationClient, CollaborationRequestError } from "./api";
import { executionClient } from "./execution-api";
import { threadDeliveryClient } from "./thread-delivery-api";

const east = pageProject("prj_east", "east");
const west = pageProject("prj_west", "west");
const view = (project = east) => ({
  ...threadView,
  current: {
    ...thread,
    ref: { type: "thread" as const, id: "thr_" + project.key },
    project: { type: "project" as const, id: project.id },
    originChannel: {
      ref: { type: "channel" as const, id: "chn_" + project.key },
      title: "项目频道",
    },
  },
});
const outcome = {
  decision: proposedDecision,
  sourceThread: view().current.ref,
  created: true,
};

function setup() {
  const empty = { items: [], nextCursor: null };
  const project = vi.spyOn(configurationClient, "read").mockResolvedValue(east);
  const replies = vi.spyOn(executionClient, "replies").mockResolvedValue({
    messages: [],
    olderCursor: "thr_east.cursor",
    canReply: true,
  });
  const located = vi.spyOn(executionClient, "message").mockResolvedValue({
    id: "msg_here",
    threadID: "thr_east",
    channelID: "chn_east",
    authorID: "usr_author",
    body: "旧定位回复",
    createdAt: thread.createdAt,
  });
  vi.spyOn(executionClient, "list").mockResolvedValue({
    ...empty,
    canWrite: false,
  });
  vi.spyOn(threadDeliveryClient, "tickets").mockResolvedValue(empty);
  const client = {
    ...browserCollaborationClient,
    loadView: vi.fn().mockResolvedValue(view()),
    loadRelations: vi.fn().mockResolvedValue(empty),
    proposeDecision: vi.fn().mockResolvedValue(outcome),
  };
  const expired = vi.fn(),
    operation = vi.fn().mockReturnValue("web:original");
  const page = (id = "thr_east") => (
    <CollaborationPage
      workspaceID="wrk_main"
      entityID={id}
      entityType="thread"
      client={client}
      createOperationID={operation}
      onSessionExpired={expired}
    />
  );
  return { page, project, client, expired, operation, replies, located };
}

const initialURL = window.location.href;
afterEach(() => {
  vi.restoreAllMocks();
  history.replaceState(null, "", initialURL);
});
const question = () => screen.findByLabelText("Decision 问题");
const draft = async () =>
  fireEvent.change(await question(), { target: { value: "私有草稿" } });
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const submit = () => click("创建 Proposed Decision");
const retry = () => click("重新读取");
const source = () => screen.queryByRole("link", { name: "打开原消息" });

function cleared() {
  expect(screen.queryByText(thread.title)).toBeNull();
  expect(
    screen.queryByText(/服务改造|prj_east|prj_west|msg_source|旧定位回复/u),
  ).toBeNull();
  expect(screen.queryByLabelText("Decision 问题")).toBeNull();
  expect(screen.queryByRole("region", { name: "讨论回复" })).toBeNull();
  expect(source()).toBeNull();
}
async function denied() {
  await screen.findByRole("heading", { name: "无法读取这个协作对象" });
  cleared();
}

it("switches same-title threads without mixing projects, source paths or late configuration", async () => {
  const { page, project, client, located } = setup();
  const ui = render(page());
  await draft();
  expect(screen.getByText(east.id).closest("dd")?.textContent).toContain(
    "服务改造 · east",
  );
  expect(project).toHaveBeenCalledWith(
    "wrk_main",
    "project",
    east.id,
    client.loadView.mock.calls[0]![3],
  );
  expect(source()?.getAttribute("href")).toBe(
    "/workspaces/wrk_main/channels/chn_east?message=msg_source",
  );
  let finish!: (value: typeof east) => void;
  project.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  fireEvent.focus(window);
  await waitFor(() => expect(project).toHaveBeenCalledTimes(2));
  cleared();
  client.loadView.mockResolvedValueOnce(view(west));
  project.mockResolvedValueOnce({ ...west, status: "archived" });
  ui.rerender(page("thr_west"));
  expect(await question()).toHaveProperty("value", "");
  expect(project.mock.calls[1]![3]?.aborted).toBe(true);
  await act(async () => finish(east));
  const meta = screen.getByText(west.id).closest("dd");
  expect(meta?.textContent).toContain("服务改造 · west · 已归档");
  expect(meta?.querySelector("a")).toBeNull();
  expect(source()?.getAttribute("href")).toBe(
    "/workspaces/wrk_main/channels/chn_west?message=msg_source",
  );
  expect(located).not.toHaveBeenCalled();
});

it("discards late thread responses on pagehide, then reauthorizes on pageshow", async () => {
  const { page, client, project } = setup();
  render(page());
  await draft();
  let finish!: (value: ReturnType<typeof view>) => void;
  client.loadView.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  fireEvent.focus(window);
  await waitFor(() => expect(client.loadView).toHaveBeenCalledTimes(2));
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  await act(async () => finish(view()));
  expect(client.loadView).toHaveBeenCalledTimes(2);
  expect(client.loadView.mock.calls[1]![3].aborted).toBe(true);
  expect(project).toHaveBeenCalledOnce();
  cleared();
  client.loadView.mockRejectedValueOnce(
    new CollaborationRequestError("不可读", { status: 404 }),
  );
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await denied();
  expect(project).toHaveBeenCalledOnce();
  retry();
  expect(await question()).toHaveProperty("value", "");
});

it("never shows the thread or reads replies for a mismatched project", async () => {
  const { page, project, replies, client } = setup();
  project.mockResolvedValueOnce(west);
  render(page());
  await denied();
  expect(replies).not.toHaveBeenCalled();
  expect(client.loadRelations).not.toHaveBeenCalled();
});

it.each([401, 403, 404, 503])(
  "hides a thread after project %i and keeps a draft only on transient failure",
  async (status) => {
    const { page, project, expired } = setup();
    render(page());
    await draft();
    project.mockRejectedValueOnce(
      new AuthRequestError("配置读取失败", { status }),
    );
    fireEvent.focus(window);
    await denied();
    expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    retry();
    expect(await question()).toHaveProperty(
      "value",
      status === 503 ? "私有草稿" : "",
    );
  },
);

it.each([401, 403, 404])(
  "clears the parent, location card and drafts when older replies return %i",
  async (status) => {
    history.replaceState(null, "", "?message=msg_here");
    const { page, replies, expired } = setup();
    render(page());
    await draft();
    await screen.findByText("旧定位回复");
    fireEvent.change(screen.getByLabelText("回复正文"), {
      target: { value: "回复草稿" },
    });
    replies.mockRejectedValueOnce(new AuthRequestError("无权读取", { status }));
    click("读取更早回复");
    await denied();
    expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    retry();
    expect(await question()).toHaveProperty("value", "");
    expect(await screen.findByLabelText("回复正文")).toHaveProperty(
      "value",
      "",
    );
  },
);

it("keeps the readable thread when only an individual message is unavailable", async () => {
  history.replaceState(null, "", "?message=msg_here");
  const { page, located } = setup();
  located.mockRejectedValueOnce(
    new AuthRequestError("无权读取", { status: 404 }),
  );
  render(page());
  await screen.findByText("当前内容无法读取，请刷新后重试。");
  expect(await question()).toBeDefined();
  expect(source()).toBeTruthy();
  expect(screen.queryByText("旧定位回复")).toBeNull();
});

it("forgets completed proposal links after the thread becomes unreadable", async () => {
  const { page, client } = setup();
  render(page());
  await draft();
  submit();
  await screen.findByRole("link", { name: "打开 canonical Decision" });
  client.loadView.mockRejectedValueOnce(
    new CollaborationRequestError("不可读", { status: 404 }),
  );
  fireEvent.focus(window);
  await denied();
  retry();
  await question();
  expect(
    screen.queryByRole("link", { name: "打开 canonical Decision" }),
  ).toBeNull();
  expect(screen.queryByText(proposedDecision.question)).toBeNull();
});

it("ignores late proposal success across revocation, even after access returns", async () => {
  const { page, client, operation } = setup();
  let finish!: (value: typeof outcome) => void;
  client.proposeDecision.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  render(page());
  await draft();
  submit();
  client.loadView.mockRejectedValueOnce(
    new CollaborationRequestError("不可读", { status: 403 }),
  );
  fireEvent.focus(window);
  await denied();
  retry();
  expect(await question()).toHaveProperty("value", "");
  await draft();
  await act(async () => finish(outcome));
  expect(client.proposeDecision.mock.calls[0]![3].aborted).toBe(true);
  expect(
    screen.queryByRole("link", { name: "打开 canonical Decision" }),
  ).toBeNull();
  expect(await question()).toHaveProperty("value", "私有草稿");
  submit();
  await screen.findByRole("link", { name: "打开 canonical Decision" });
  expect(operation).toHaveBeenCalledTimes(2);
});

it("keeps the original operation on explicit retry after interrupted revalidation", async () => {
  const { page, client, operation } = setup();
  client.proposeDecision.mockReturnValueOnce(new Promise(() => {}));
  render(page());
  await draft();
  submit();
  fireEvent.focus(window);
  expect(await question()).toHaveProperty("value", "私有草稿");
  expect(client.proposeDecision.mock.calls[0]![3].aborted).toBe(true);
  expect(client.proposeDecision).toHaveBeenCalledOnce();
  submit();
  await screen.findByRole("link", { name: "打开 canonical Decision" });
  expect(operation).toHaveBeenCalledOnce();
  expect(client.proposeDecision.mock.calls[1]![2]).toEqual(
    client.proposeDecision.mock.calls[0]![2],
  );
});

const reply = () => screen.findByLabelText("回复正文");
const editReply = async () =>
  fireEvent.change(await reply(), { target: { value: "回复草稿" } });

it("restores reply text after focus and a transient failure only while still able to reply", async () => {
  const { page, project, replies } = setup();
  render(page());
  await editReply();
  fireEvent.focus(window);
  expect(await reply()).toHaveProperty("value", "回复草稿");
  project.mockRejectedValueOnce(
    new AuthRequestError("暂不可用", { status: 503 }),
  );
  fireEvent.focus(window);
  await denied();
  retry();
  expect(await reply()).toHaveProperty("value", "回复草稿");
  replies.mockResolvedValueOnce({
    messages: [],
    olderCursor: null,
    canReply: false,
  });
  click("刷新回复");
  await screen.findByText("当前还没有回复。");
  expect(screen.queryByLabelText("回复正文")).toBeNull();
  expect(source()).toBeTruthy();
  click("刷新回复");
  expect(await reply()).toHaveProperty("value", "");
});

it("retains an ambiguous reply operation across a transient failure, never across lost reply rights", async () => {
  const { page, project, replies } = setup();
  const send = vi
    .spyOn(browserChannelMessageClient, "createMessage")
    .mockRejectedValue(new ChannelRequestError("结果未知"));
  render(page());
  await editReply();
  click("发送回复");
  const pending = () =>
    screen.findByRole("button", { name: "重试原操作 · 发送回复" });
  await pending();
  project.mockRejectedValueOnce(
    new AuthRequestError("暂不可用", { status: 503 }),
  );
  fireEvent.focus(window);
  await denied();
  retry();
  fireEvent.click(await pending());
  await pending();
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0]![2]).toEqual(send.mock.calls[1]![2]);
  replies.mockResolvedValueOnce({
    messages: [],
    olderCursor: null,
    canReply: false,
  });
  click("刷新回复");
  await screen.findByText("当前还没有回复。");
  expect(
    screen.queryByRole("button", { name: "重试原操作 · 发送回复" }),
  ).toBeNull();
  click("刷新回复");
  expect(await reply()).toHaveProperty("value", "");
});

it("clears the detail if a reply submission proves this thread is inaccessible", async () => {
  const { page } = setup();
  vi.spyOn(browserChannelMessageClient, "createMessage").mockRejectedValue(
    new ChannelRequestError("讨论不可读", { status: 404 }),
  );
  render(page());
  await draft();
  await editReply();
  click("发送回复");
  await denied();
  retry();
  expect(await reply()).toHaveProperty("value", "");
  expect(await question()).toHaveProperty("value", "");
});
