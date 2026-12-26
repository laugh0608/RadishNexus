import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { ticket, ticketProject } from "../test/ticket-page";
import { projectTicketsClient } from "../workspace/project-tickets-api";
import { CollaborationPage } from "./CollaborationPage";
import { browserCollaborationClient, CollaborationRequestError } from "./api";

const east = ticketProject("prj_east", "east");
const west = ticketProject("prj_west", "west");
const view = (project = east) => ({
  ...ticket,
  current: {
    ...ticket.current,
    ref: { type: "ticket" as const, id: "tkt_" + project.key },
    project: { type: "project" as const, id: project.id },
  },
  sourceMessage: {
    channelID: "chn_source",
    messageID: "msg_one",
    threadID: null,
  },
});

function setup() {
  const loadView = vi.fn().mockResolvedValue(view());
  const project = vi
    .spyOn(projectTicketsClient, "project")
    .mockResolvedValue(east);
  const empty = { items: [], nextCursor: null };
  const client = {
    ...browserCollaborationClient,
    loadView,
    loadRelations: vi.fn().mockResolvedValue(empty),
    loadTicketTimeline: vi.fn().mockResolvedValue(empty),
  };
  const expired = vi.fn();
  const page = (id = "tkt_east") => (
    <CollaborationPage
      workspaceID="wrk_main"
      entityType="ticket"
      entityID={id}
      client={client}
      onSessionExpired={expired}
    />
  );
  return { project, loadView, client, page, expired };
}

function expectCleared() {
  expect(screen.queryByText(/服务改造|east|west|来源工单/u)).toBeNull();
  expect(screen.queryByRole("link", { name: "查看项目工单" })).toBeNull();
  expect(screen.queryByRole("link", { name: "打开原消息" })).toBeNull();
  expect(screen.queryByRole("region", { name: "关联对象" })).toBeNull();
  expect(screen.queryByLabelText("文档标题")).toBeNull();
}

async function expectProject(project: typeof east) {
  await screen.findByRole("heading", { name: "来源工单" });
  const meta = screen.getByText(project.id).closest("dd");
  expect(meta?.textContent).toContain("服务改造 · " + project.key);
  expect(
    screen.getByRole("link", { name: "查看项目工单" }).getAttribute("href"),
  ).toBe("/workspaces/wrk_main/projects/" + project.id + "/tickets");
  expect(screen.getByRole("link", { name: "打开原消息" })).toBeDefined();
}

afterEach(() => vi.restoreAllMocks());

it("clears on pagehide without rereading and reauthorizes the ticket on persisted pageshow", async () => {
  const { page, loadView, project } = setup();
  render(page());
  await screen.findByRole("heading", { name: "来源工单" });
  await act(async () => {
    window.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: true }),
    );
  });
  expect(loadView).toHaveBeenCalledOnce();
  expect(loadView.mock.calls[0]![3].aborted).toBe(true);
  expectCleared();
  loadView.mockRejectedValueOnce(
    new CollaborationRequestError("无权读取", { status: 404 }),
  );
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await screen.findByText("无权读取");
  expect(loadView).toHaveBeenCalledTimes(2);
  expect(project).toHaveBeenCalledOnce();
  expectCleared();
});

it("shows the current project and returns to its own list after switching same-title tickets", async () => {
  const { page, project, loadView } = setup();
  const ui = render(page());
  await expectProject(east);
  expect(project).toHaveBeenCalledWith(
    "wrk_main",
    east.id,
    loadView.mock.calls[0]![3],
  );
  let finish!: (value: typeof east) => void;
  project.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  fireEvent.focus(window);
  await waitFor(() => expect(project).toHaveBeenCalledTimes(2));
  const signal = project.mock.calls[1]![2]!;
  expectCleared();
  loadView.mockResolvedValueOnce(view(west));
  project.mockResolvedValueOnce({ ...west, status: "archived" });
  ui.rerender(page("tkt_west"));
  await expectProject(west);
  expect(screen.getByText(/已归档/u)).toBeDefined();
  expect(signal.aborted).toBe(true);
  await act(async () => finish(east));
  await expectProject(west);
  expect(screen.queryByText("east")).toBeNull();
});

it("never requests a project from a late ticket response after navigation", async () => {
  const { page, project, loadView } = setup();
  let finish!: (value: ReturnType<typeof view>) => void;
  loadView
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce(view(west));
  project.mockResolvedValueOnce(west);
  const ui = render(page());
  await waitFor(() => expect(loadView).toHaveBeenCalledOnce());
  ui.rerender(page("tkt_west"));
  await expectProject(west);
  await act(async () => finish(view()));
  expect(project).toHaveBeenCalledOnce();
  expect(project.mock.calls[0]![1]).toBe(west.id);
  await expectProject(west);
});

it.each([401, 403, 404, 503])(
  "clears the entire ticket when project reauthorization returns %i",
  async (status) => {
    const { page, project, expired, loadView } = setup();
    render(page());
    await expectProject(east);
    fireEvent.change(screen.getByLabelText("文档标题"), {
      target: { value: "未提交的设计" },
    });
    project.mockRejectedValueOnce(
      new AuthRequestError("项目读取失败", { status }),
    );
    fireEvent.focus(window);
    await screen.findByRole("heading", { name: "无法读取这个协作对象" });
    expectCleared();
    expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    if (status !== 401) {
      fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
      await expectProject(east);
      expect(screen.getByLabelText("文档标题")).toHaveProperty(
        "value",
        status === 503 ? "未提交的设计" : "",
      );
      expect(loadView).toHaveBeenCalledTimes(3);
      expect(project).toHaveBeenCalledTimes(3);
    }
  },
);

it("rejects mismatched project configuration before showing the ticket or starting child reads", async () => {
  const { page, project, client } = setup();
  project.mockResolvedValueOnce(west);
  render(page());
  await screen.findByRole("heading", { name: "无法读取这个协作对象" });
  expectCleared();
  expect(client.loadRelations).not.toHaveBeenCalled();
  expect(client.loadTicketTimeline).not.toHaveBeenCalled();
});
