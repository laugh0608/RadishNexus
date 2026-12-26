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
  acceptedDecision,
  decisionView,
  pageProject,
} from "../test/collaboration-page";
import { configurationClient } from "../workspace/configuration-api";
import { CollaborationPage } from "./CollaborationPage";
import { browserCollaborationClient, CollaborationRequestError } from "./api";

const east = pageProject("prj_east", "east");
const west = pageProject("prj_west", "west");
const view = (project = east) => ({
  ...decisionView,
  current: {
    ...decisionView.current,
    ref: { type: "decision" as const, id: "dec_" + project.key },
    project: { type: "project" as const, id: project.id },
  },
});

function setup() {
  const project = vi.spyOn(configurationClient, "read").mockResolvedValue(east);
  const client = {
    ...browserCollaborationClient,
    loadView: vi.fn().mockResolvedValue(view()),
    loadRelations: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    loadDecisionReviews: vi
      .fn()
      .mockResolvedValue({ items: [], nextAfter: null }),
  };
  const expired = vi.fn();
  const page = (id = "dec_east") => (
    <CollaborationPage
      workspaceID="wrk_main"
      entityType="decision"
      entityID={id}
      client={client}
      onSessionExpired={expired}
    />
  );
  return { project, client, page, expired };
}

const draft = () => screen.findByLabelText("明确结论");
const retry = () =>
  fireEvent.click(screen.getByRole("button", { name: "重新读取" }));

function expectCleared() {
  expect(screen.queryByText(decisionView.current.question)).toBeNull();
  expect(screen.queryByText(/服务改造|east|west/u)).toBeNull();
  expect(screen.queryByRole("link", { name: "查看项目决策" })).toBeNull();
  expect(screen.queryByRole("region", { name: "关联对象" })).toBeNull();
  expect(screen.queryByLabelText("明确结论")).toBeNull();
}

afterEach(() => vi.restoreAllMocks());

it("matches the returned project and ignores a late configuration after changing same-title decisions", async () => {
  const { page, client, project } = setup();
  const ui = render(page());
  fireEvent.change(await draft(), { target: { value: "东侧草稿" } });
  expect(screen.getByText(east.id).closest("dd")?.textContent).toContain(
    "服务改造 · east",
  );
  expect(project).toHaveBeenCalledWith(
    "wrk_main",
    "project",
    east.id,
    client.loadView.mock.calls[0]![3],
  );
  let finish!: (project: typeof east) => void;
  project.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  fireEvent.focus(window);
  await waitFor(() => expect(project).toHaveBeenCalledTimes(2));
  expectCleared();
  client.loadView.mockResolvedValueOnce(view(west));
  project.mockResolvedValueOnce({ ...west, status: "archived" });
  ui.rerender(page("dec_west"));
  expect(await draft()).toHaveProperty("value", "");
  expect(project.mock.calls[1]![3]!.aborted).toBe(true);
  await act(async () => finish(east));
  expect(screen.getByText(west.id).closest("dd")?.textContent).toContain(
    "服务改造 · west · 已归档",
  );
  expect(
    screen.getByRole("link", { name: "查看项目决策" }).getAttribute("href"),
  ).toBe("/workspaces/wrk_main/projects/prj_west/decisions");
  expect(screen.queryByText(east.id)).toBeNull();
});

it("does not start a project read for an obsolete decision", async () => {
  const { page, client, project } = setup();
  let finish!: (decision: ReturnType<typeof view>) => void;
  client.loadView
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce(view(west));
  project.mockResolvedValueOnce(west);
  const ui = render(page());
  ui.rerender(page("dec_west"));
  await screen.findByText(west.id);
  await act(async () => finish(view()));
  expect(project).toHaveBeenCalledOnce();
  expect(project.mock.calls[0]![2]).toBe(west.id);
});

it("cancels on pagehide and waits for persisted pageshow to check access again", async () => {
  const { page, client, project } = setup();
  render(page());
  fireEvent.change(await draft(), { target: { value: "旧草稿" } });
  await act(async () => {
    window.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: true }),
    );
  });
  expect(client.loadView).toHaveBeenCalledOnce();
  expect(client.loadView.mock.calls[0]![3].aborted).toBe(true);
  expectCleared();
  client.loadView.mockRejectedValueOnce(
    new CollaborationRequestError("决策不可读", { status: 404 }),
  );
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await screen.findByText("决策不可读");
  expect(project).toHaveBeenCalledOnce();
  expectCleared();
  retry();
  expect(await draft()).toHaveProperty("value", "");
});

it.each([401, 403, 404, 503])(
  "hides all detail on project %i and preserves drafts only for transient failures",
  async (status) => {
    const { page, project, expired } = setup();
    render(page());
    fireEvent.change(await draft(), { target: { value: "未提交草稿" } });
    project.mockRejectedValueOnce(
      new AuthRequestError("配置读取失败", { status }),
    );
    fireEvent.focus(window);
    await screen.findByRole("heading", { name: "无法读取这个协作对象" });
    expectCleared();
    expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    retry();
    expect(await draft()).toHaveProperty(
      "value",
      status === 503 ? "未提交草稿" : "",
    );
  },
);

it("retains a draft across a failed decision read but forgets it on loss of evidence", async () => {
  const { page, client } = setup();
  render(page());
  fireEvent.change(await draft(), { target: { value: "草稿" } });
  client.loadView.mockRejectedValueOnce(
    new CollaborationRequestError("临时中断", { status: 503 }),
  );
  fireEvent.focus(window);
  await screen.findByText("临时中断");
  expectCleared();
  retry();
  expect(await draft()).toHaveProperty("value", "草稿");
  client.loadView.mockResolvedValueOnce({
    ...view(),
    capabilities: {
      ...decisionView.capabilities,
      accept: false,
      reject: false,
      retryDecision: false,
    },
  });
  fireEvent.focus(window);
  await screen.findByText(east.id);
  expect(screen.queryByLabelText("明确结论")).toBeNull();
  fireEvent.focus(window);
  expect(await draft()).toHaveProperty("value", "");
});

it("rejects mismatched project configuration before rendering a decision or starting child reads", async () => {
  const { page, client, project } = setup();
  project.mockResolvedValueOnce(west);
  render(page());
  await screen.findByRole("heading", { name: "无法读取这个协作对象" });
  expectCleared();
  expect(client.loadRelations).not.toHaveBeenCalled();
  expect(client.loadDecisionReviews).not.toHaveBeenCalled();
});

async function setupDrafts() {
  const { page, client, project } = setup();
  const proposal = view();
  const accepted = {
    ...proposal,
    current: {
      ...acceptedDecision,
      ref: proposal.current.ref,
      project: proposal.current.project,
    },
    capabilities: {
      accept: false,
      reject: false,
      review: true,
      supersede: false,
      retryDecision: true,
      createTicket: true,
      retryTicketCreation: true,
    },
  };
  client.loadView.mockResolvedValue(accepted);
  render(page());
  const review = () => screen.findByRole("button", { name: "记录人工复核" });
  fireEvent.click(await review());
  fireEvent.change(screen.getByLabelText("复核说明"), {
    target: { value: "复核草稿" },
  });
  fireEvent.change(screen.getByLabelText("Ticket 标题"), {
    target: { value: "工单草稿" },
  });
  return { client, project, accepted, review };
}

it("recovers review and ticket drafts after a 503, then clears each when its own capability is lost", async () => {
  const { client, project, accepted, review } = await setupDrafts();
  project.mockRejectedValueOnce(
    new AuthRequestError("临时中断", { status: 503 }),
  );
  fireEvent.focus(window);
  await screen.findByRole("heading", { name: "无法读取这个协作对象" });
  expect(screen.queryByLabelText("复核说明")).toBeNull();
  expect(screen.queryByLabelText("Ticket 标题")).toBeNull();
  retry();
  expect(await screen.findByLabelText("复核说明")).toHaveProperty(
    "value",
    "复核草稿",
  );
  expect(screen.getByLabelText("Ticket 标题")).toHaveProperty(
    "value",
    "工单草稿",
  );
  client.loadView.mockResolvedValueOnce({
    ...accepted,
    capabilities: {
      ...accepted.capabilities,
      review: false,
      retryDecision: false,
    },
  });
  fireEvent.focus(window);
  expect(await screen.findByLabelText("Ticket 标题")).toHaveProperty(
    "value",
    "工单草稿",
  );
  expect(screen.queryByLabelText("复核说明")).toBeNull();
  client.loadView.mockResolvedValueOnce({
    ...accepted,
    capabilities: {
      ...accepted.capabilities,
      createTicket: false,
      retryTicketCreation: false,
    },
  });
  fireEvent.focus(window);
  fireEvent.click(await review());
  expect(screen.getByLabelText("复核说明")).toHaveProperty("value", "");
  expect(screen.queryByLabelText("Ticket 标题")).toBeNull();
  fireEvent.focus(window);
  expect(await screen.findByLabelText("Ticket 标题")).toHaveProperty(
    "value",
    "",
  );
});

it.each(["retryDecision", "retryTicketCreation"] as const)(
  "honors revoked %s even if the following project request fails",
  async (capability) => {
    const { client, project, accepted, review } = await setupDrafts();
    const reviewLost = capability === "retryDecision";
    client.loadView.mockResolvedValueOnce({
      ...accepted,
      capabilities: {
        ...accepted.capabilities,
        review: !reviewLost,
        createTicket: reviewLost,
        [capability]: false,
      },
    });
    project.mockRejectedValueOnce(
      new AuthRequestError("临时中断", { status: 503 }),
    );
    fireEvent.focus(window);
    await screen.findByRole("heading", { name: "无法读取这个协作对象" });
    expectCleared();
    retry();
    expect(await screen.findByLabelText("Ticket 标题")).toHaveProperty(
      "value",
      reviewLost ? "工单草稿" : "",
    );
    if (reviewLost) fireEvent.click(await review());
    expect(screen.getByLabelText("复核说明")).toHaveProperty(
      "value",
      reviewLost ? "" : "复核草稿",
    );
  },
);
