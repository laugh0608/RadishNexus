import { projectDecisionsClient } from "./workspace/project-decisions-api";
import { browserIdentityClient } from "./auth/identity-api";
import type { SetupClient } from "./auth/setup-api";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { mockChannelIdentity } from "./test/channel-page";
import { mockPageProject } from "./test/collaboration-page";
import { projectTicketsClient } from "./workspace/project-tickets-api";
import {
  AuthRequestError,
  type AuthClient,
  type SessionContext,
} from "./auth/api";
import type { ChannelMessageClient } from "./channel/api";
import type { ChannelRealtimeClient } from "./channel/realtime";
import type {
  CollaborationClient,
  CollaborationView,
  ThreadCurrent,
} from "./collaboration/api";
import { DeploymentNexusViewLoadError } from "./nexus-view/api";
import { succeededDeploymentNexusViewFixture } from "./nexus-view/fixture";

const session: SessionContext = {
  user: { id: "usr_admin", displayName: "Radish Admin" },
  workspaces: [
    { id: "wrk_main", name: "Main Workspace", role: "owner" },
    { id: "wrk_docs", name: "Docs", role: "member" },
  ],
  expiresAt: "2026-08-31T02:24:31Z",
};

const threadView: CollaborationView<ThreadCurrent> = {
  current: {
    ref: { type: "thread", id: "thr_discussion" },
    project: { type: "project", id: "prj_main" },
    originChannel: null,
    title: "Canonical Thread",
    visibility: "project",
    createdBy: { kind: "user", id: "usr_admin" },
    createdAt: "2026-09-02T03:00:00Z",
    updatedAt: "2026-09-02T03:00:00Z",
  },
  relations: [],
  timeline: [],
};

describe("App prototype state controls", () => {
  it("keeps the representative states on an explicit non-product route", () => {
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/prototype/nexus-view"
      />,
    );

    expect(screen.getByText("部署成功")).toBeDefined();
    const failedButton = screen.getByRole("button", { name: "失败" });
    fireEvent.click(failedButton);
    expect(failedButton.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("部署失败")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "加载" }));
    expect(screen.getByRole("status")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "错误" }));
    fireEvent.click(screen.getByRole("button", { name: "重新载入" }));
    expect(screen.getByText("部署成功")).toBeDefined();
  });
});

function myTicketsResponse(
  title: string,
  {
    id = "tkt_work",
    nextCursor = null,
  }: { id?: string; nextCursor?: string | null } = {},
) {
  const item = (ticketID: string, title: string) => ({
    ref: { type: "ticket", id: ticketID },
    title,
    status: "in-progress",
    priority: "high",
    due_date: "2032-02-29",
    classification: { ticket_type: "unset", labels: [] },
    project: { id: "prj_main", name: "Current project", key: "MAIN" },
  });
  const items = [item(id, title)];
  if (nextCursor) {
    for (let i = 1; i < 25; i++) {
      const number = String(i).padStart(2, "0");
      items.push(item(`${id}_${number}`, `Additional ticket ${number}`));
    }
  }
  return Response.json({
    data: { items, next_cursor: nextCursor },
  });
}

describe("authenticated Web Shell", () => {
  it("opens My Tickets, reauthorizes on return and discards a late response after switching Workspace", async () => {
    let resolveOld!: (value: Response) => void;
    const delayed = new Promise<Response>((resolve) => {
      resolveOld = resolve;
    });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(myTicketsResponse("Main ticket"))
      .mockResolvedValueOnce(new Response("{}", { status: 404 }))
      .mockReturnValueOnce(delayed)
      .mockResolvedValueOnce(myTicketsResponse("Docs ticket"));
    vi.stubGlobal("fetch", fetch);
    const view = (workspace: string) => (
      <App
        pathname={`/workspaces/${workspace}/my-tickets`}
        setupClient={establishedSetupClient}
        authClient={authClient}
      />
    );
    const authClient = testAuthClient();
    try {
      const { rerender } = render(view("wrk_main"));
      const ticket = await screen.findByRole("link", {
        name: "Main ticket · Current project · MAIN",
      });
      expect(ticket.getAttribute("href")).toBe(
        "/workspaces/wrk_main/tickets/tkt_work",
      );
      expect(screen.getByText(/处理中.*高.*2032-02-29/u)).toBeDefined();

      fireEvent(
        window,
        new PageTransitionEvent("pagehide", { persisted: true }),
      );
      expect(screen.queryByText(/Main ticket|Current project/u)).toBeNull();
      fireEvent(
        window,
        new PageTransitionEvent("pageshow", { persisted: true }),
      );
      expect((await screen.findByRole("alert")).textContent).toContain(
        "当前无法访问",
      );

      fireEvent.click(screen.getByRole("button", { name: "刷新工单列表" }));
      await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
      const previousSignal = fetch.mock.calls[2]?.[1]?.signal as AbortSignal;
      rerender(view("wrk_docs"));
      const docs = await screen.findByRole("link", {
        name: "Docs ticket · Current project · MAIN",
      });
      expect(docs.getAttribute("href")).toBe(
        "/workspaces/wrk_docs/tickets/tkt_work",
      );
      expect(fetch.mock.calls[3]?.[0]).toBe(
        "/api/v1/workspaces/wrk_docs/my-tickets?limit=25&include=due_date,classification,project_key",
      );
      await act(async () => resolveOld(myTicketsResponse("Late Main ticket")));
      expect(previousSignal.aborted).toBe(true);
      expect(
        screen.queryByRole("link", { name: /Late Main ticket/u }),
      ).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    { action: "重试本页工单", after: "next-page", pageNumber: 2 },
    { action: "返回本层首页", after: null, pageNumber: 1 },
  ])(
    "recovers My Tickets with $action after a later page fails",
    async ({ action, after, pageNumber }) => {
      const first = () =>
        myTicketsResponse("First ticket", { nextCursor: "next-page" });
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(first())
        .mockResolvedValueOnce(new Response(null, { status: 503 }))
        .mockResolvedValueOnce(
          after
            ? myTicketsResponse("Current ticket", { id: "tkt_later" })
            : first(),
        );
      vi.stubGlobal("fetch", fetch);
      try {
        render(
          <App
            pathname="/workspaces/wrk_main/my-tickets"
            setupClient={establishedSetupClient}
            authClient={testAuthClient()}
          />,
        );
        await screen.findByRole("link", {
          name: "First ticket · Current project · MAIN",
        });
        fireEvent.click(screen.getByRole("button", { name: "下一页" }));
        const recover = await screen.findByRole("button", { name: action });
        expect(screen.queryByText(/First ticket|Current project/u)).toBeNull();
        fireEvent.click(recover);

        await screen.findByRole("link", {
          name: after
            ? "Current ticket · Current project · MAIN"
            : "First ticket · Current project · MAIN",
        });
        expect(screen.getByText(`第 ${pageNumber} 页`)).toBeDefined();
        const requests = fetch.mock.calls.map(
          ([path]) => new URL(path, window.location.origin),
        );
        expect(requests.map((url) => url.pathname)).toEqual(
          Array(3).fill("/api/v1/workspaces/wrk_main/my-tickets"),
        );
        expect(requests.map((url) => url.searchParams.get("include"))).toEqual(
          Array(3).fill("due_date,classification,project_key"),
        );
        expect(requests.map((url) => url.searchParams.get("after"))).toEqual([
          null,
          "next-page",
          after,
        ]);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it.each([
    "/workspaces/wrk_main/projects/prj_main/decisions/new",
    "/workspaces/wrk_main/projects/prj_main/decisions/dec_choice",
    "/workspaces/wrk_main/projects/prj_main/decisions/configuration",
  ])(
    "keeps unknown nested Decision list routes unavailable: %s",
    async (pathname) => {
      const read = vi.spyOn(projectDecisionsClient, "decisions");
      try {
        render(
          <App
            pathname={pathname}
            setupClient={establishedSetupClient}
            authClient={testAuthClient()}
          />,
        );
        await screen.findByRole("heading", { name: "这个页面不存在" });
        expect(read).not.toHaveBeenCalled();
      } finally {
        read.mockRestore();
      }
    },
  );

  it("resumes a canonical Project Ticket list after login with Workspace context", async () => {
    const project = vi
      .spyOn(projectTicketsClient, "project")
      .mockResolvedValue({
        id: "prj_main",
        kind: "project",
        name: "Ticket project",
        key: "ticket-project",
        visibility: "workspace",
        status: "active",
        canManage: false,
      });
    const tickets = vi
      .spyOn(projectTicketsClient, "tickets")
      .mockResolvedValue({
        items: [
          {
            id: "tkt_work",
            title: "Existing work",
            status: "open",
            assignee: null,
            priority: "unset" as const,
            dueDate: null,
            classification: { ticketType: "unset" as const, labels: [] },
          },
        ],
        nextCursor: null,
      });
    try {
      render(
        <App
          pathname="/workspaces/wrk_main/projects/prj_main/tickets"
          setupClient={establishedSetupClient}
          authClient={testAuthClient({
            resolveSession: vi
              .fn()
              .mockRejectedValue(
                new AuthRequestError("expired", { status: 401 }),
              ),
          })}
        />,
      );
      await screen.findByRole("heading", { name: "登录 RadishNexus" });
      fireEvent.change(screen.getByLabelText("邮箱"), {
        target: { value: "admin@example.test" },
      });
      fireEvent.change(screen.getByLabelText("密码"), {
        target: { value: "synthetic test password" },
      });
      fireEvent.click(screen.getByRole("button", { name: "登录" }));
      expect(
        (
          await screen.findByRole("link", { name: "Existing work" })
        ).getAttribute("href"),
      ).toBe("/workspaces/wrk_main/tickets/tkt_work");
      expect(screen.getAllByText("Main Workspace").length).toBeGreaterThan(0);
      expect(project).toHaveBeenCalledWith(
        "wrk_main",
        "prj_main",
        expect.any(AbortSignal),
      );
    } finally {
      project.mockRestore();
      tickets.mockRestore();
    }
  });
  it("resumes a canonical Project Decision list after login with Workspace context", async () => {
    const project = vi
      .spyOn(projectDecisionsClient, "project")
      .mockResolvedValue({
        id: "prj_main",
        kind: "project",
        name: "Decision project",
        key: "decision-project",
        visibility: "workspace",
        status: "active",
        canManage: false,
      });
    const decisions = vi
      .spyOn(projectDecisionsClient, "decisions")
      .mockResolvedValue({
        items: [{ id: "dec_work", title: "Existing work", status: "proposed" }],
        nextCursor: null,
      });
    try {
      render(
        <App
          pathname="/workspaces/wrk_main/projects/prj_main/decisions"
          setupClient={establishedSetupClient}
          authClient={testAuthClient({
            resolveSession: vi
              .fn()
              .mockRejectedValue(
                new AuthRequestError("expired", { status: 401 }),
              ),
          })}
        />,
      );
      await screen.findByRole("heading", { name: "登录 RadishNexus" });
      fireEvent.change(screen.getByLabelText("邮箱"), {
        target: { value: "admin@example.test" },
      });
      fireEvent.change(screen.getByLabelText("密码"), {
        target: { value: "synthetic test password" },
      });
      fireEvent.click(screen.getByRole("button", { name: "登录" }));
      expect(
        (
          await screen.findByRole("link", { name: "Existing work" })
        ).getAttribute("href"),
      ).toBe("/workspaces/wrk_main/decisions/dec_work");
      expect(screen.getAllByText("Main Workspace").length).toBeGreaterThan(0);
      expect(project).toHaveBeenCalledWith(
        "wrk_main",
        "prj_main",
        expect.any(AbortSignal),
      );
    } finally {
      project.mockRestore();
      decisions.mockRestore();
    }
  });
  it("shows login for an unauthenticated Session and enters the selected Workspace", async () => {
    const navigate = vi.fn();
    const auth = testAuthClient({
      resolveSession: vi.fn().mockRejectedValue(
        new AuthRequestError("当前会话已失效，请重新登录。", {
          code: "unauthenticated",
          status: 401,
        }),
      ),
      login: vi.fn().mockResolvedValue(session),
    });
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/"
        authClient={auth}
        navigate={navigate}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "登录 RadishNexus" }),
    ).toBeDefined();
    fireEvent.change(screen.getByLabelText("邮箱"), {
      target: { value: "admin@example.test" },
    });
    fireEvent.change(screen.getByLabelText("密码"), {
      target: { value: "correct horse battery staple" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登录" }));

    expect(
      await screen.findByRole("heading", { name: "欢迎回来，Radish Admin" }),
    ).toBeDefined();
    expect(auth.login).toHaveBeenCalledWith(
      {
        email: "admin@example.test",
        password: "correct horse battery staple",
      },
      undefined,
    );

    fireEvent.change(screen.getByLabelText("Workspace"), {
      target: { value: "wrk_docs" },
    });
    fireEvent.click(screen.getByText("按 ID 打开对象"));
    fireEvent.change(screen.getByLabelText("Deployment ID"), {
      target: { value: "dpl_release_42" },
    });
    fireEvent.click(screen.getByRole("button", { name: "打开 Nexus View" }));
    expect(navigate).toHaveBeenCalledWith(
      "/workspaces/wrk_docs/deployments/dpl_release_42",
    );
  });

  it("does not send invalid object IDs into product navigation", async () => {
    const navigate = vi.fn();
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/"
        authClient={testAuthClient()}
        navigate={navigate}
      />,
    );
    await screen.findByRole("heading", { name: "欢迎回来，Radish Admin" });
    fireEvent.click(screen.getByText("按 ID 打开对象"));
    fireEvent.change(screen.getByLabelText("Deployment ID"), {
      target: { value: "not-a-deployment" },
    });
    fireEvent.click(screen.getByRole("button", { name: "打开 Nexus View" }));

    expect(screen.getByRole("alert").textContent).toContain("dpl_");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("opens only valid CI Run IDs in the selected Workspace", async () => {
    const navigate = vi.fn();
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/"
        authClient={testAuthClient()}
        navigate={navigate}
      />,
    );
    await screen.findByRole("heading", { name: "欢迎回来，Radish Admin" });
    fireEvent.change(screen.getByLabelText("Workspace"), {
      target: { value: "wrk_docs" },
    });
    fireEvent.click(screen.getByText("按 ID 打开对象"));
    fireEvent.change(screen.getByLabelText("CI Run ID"), {
      target: { value: "dpl_wrong" },
    });
    fireEvent.click(screen.getByRole("button", { name: "打开 CI Run" }));
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("cir_");
    fireEvent.change(screen.getByLabelText("CI Run ID"), {
      target: { value: "cir_build" },
    });
    fireEvent.click(screen.getByRole("button", { name: "打开 CI Run" }));
    expect(navigate).toHaveBeenCalledWith(
      "/workspaces/wrk_docs/ci-runs/cir_build",
    );
  });

  it("opens a known Channel from the selected Workspace", async () => {
    const navigate = vi.fn();
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/"
        authClient={testAuthClient()}
        navigate={navigate}
      />,
    );
    await screen.findByRole("heading", { name: "欢迎回来，Radish Admin" });
    fireEvent.change(screen.getByLabelText("Workspace"), {
      target: { value: "wrk_docs" },
    });
    fireEvent.click(screen.getByText("按 ID 打开对象"));
    fireEvent.change(screen.getByLabelText("Channel ID"), {
      target: { value: "chn_team" },
    });
    fireEvent.click(screen.getByRole("button", { name: "打开 Channel" }));

    expect(navigate).toHaveBeenCalledWith(
      "/workspaces/wrk_docs/channels/chn_team",
    );
  });

  it("opens a known collaboration object from the selected Workspace", async () => {
    const navigate = vi.fn();
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/"
        authClient={testAuthClient()}
        navigate={navigate}
      />,
    );
    await screen.findByRole("heading", { name: "欢迎回来，Radish Admin" });
    fireEvent.change(screen.getByLabelText("Workspace"), {
      target: { value: "wrk_docs" },
    });
    fireEvent.click(screen.getByText("按 ID 打开对象"));
    fireEvent.change(screen.getByLabelText("协作对象类型"), {
      target: { value: "thread" },
    });
    fireEvent.change(screen.getByLabelText("协作对象 ID"), {
      target: { value: "thr_discussion" },
    });
    fireEvent.click(screen.getByRole("button", { name: "打开协作对象" }));

    expect(navigate).toHaveBeenCalledWith(
      "/workspaces/wrk_docs/threads/thr_discussion",
    );
  });

  it("loads a canonical Channel only after Session bootstrap", async ({
    onTestFinished,
  }) => {
    onTestFinished(mockChannelIdentity());
    const channelClient = testChannelClient({
      listMessages: vi.fn().mockResolvedValue({
        messages: [
          {
            id: "msg_1",
            channelID: "chn_team",
            threadID: null,
            authorID: "usr_admin",
            body: "Canonical Channel body.",
            createdAt: "2026-09-01T03:00:00Z",
          },
        ],
        olderCursor: null,
      }),
    });
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/workspaces/wrk_main/channels/chn_team"
        authClient={testAuthClient()}
        channelClient={channelClient}
        channelRealtimeClient={testRealtimeClient()}
      />,
    );

    expect(await screen.findByText("Canonical Channel body.")).toBeDefined();
    expect(
      screen.getByRole("link", { name: "Main Workspace 切换" }),
    ).toBeDefined();
    expect(channelClient.listMessages).toHaveBeenCalledWith(
      "wrk_main",
      "chn_team",
      undefined,
      expect.any(AbortSignal),
    );
  });

  it("loads a canonical Deployment only after Session bootstrap", async () => {
    const loader = vi
      .fn()
      .mockResolvedValue(succeededDeploymentNexusViewFixture);
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/workspaces/wrk_main/deployments/dpl_release_42"
        authClient={testAuthClient()}
        loadDeployment={loader}
      />,
    );

    expect(await screen.findByText("部署成功")).toBeDefined();
    const current = succeededDeploymentNexusViewFixture.current;
    if (current.entityType !== "deployment")
      throw new Error("expected deployment fixture");
    expect(
      screen
        .getByRole("link", { name: current.environment.name })
        .getAttribute("href"),
    ).toBe("/workspaces/wrk_main/environments/env_staging");
    expect(
      screen
        .getByRole("link", { name: "查看来源 CI Run" })
        .getAttribute("href"),
    ).toBe(
      `/workspaces/wrk_main/ci-runs/${current.ciRun.entityRef.slice("entity://ci-run/".length)}`,
    );
    expect(
      screen.getByRole("link", { name: "Main Workspace 切换" }),
    ).toBeDefined();
    expect(screen.queryByLabelText("原型状态检视")).toBeNull();
    expect(loader).toHaveBeenCalledWith(
      "wrk_main",
      "dpl_release_42",
      expect.any(AbortSignal),
    );
  });

  it("loads a canonical collaboration object only after Session bootstrap", async ({
    onTestFinished,
  }) => {
    onTestFinished(mockPageProject());
    const collaborationClient = testCollaborationClient();
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/workspaces/wrk_main/threads/thr_discussion"
        authClient={testAuthClient()}
        collaborationClient={collaborationClient}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "Canonical Thread" }),
    ).toBeDefined();
    expect(
      screen.getByRole("link", { name: "Main Workspace 切换" }),
    ).toBeDefined();
    expect(screen.getByText("prj_main").closest("dd")?.textContent).toContain(
      "服务改造 · MAIN",
    );
    expect(screen.queryByRole("link", { name: "打开原消息" })).toBeNull();
    expect(collaborationClient.loadView).toHaveBeenCalledWith(
      "wrk_main",
      "thread",
      "thr_discussion",
      expect.any(AbortSignal),
      "summary",
    );
  });

  it("shows a safe Deployment failure and retries the same scoped read", async () => {
    const loader = vi
      .fn()
      .mockRejectedValueOnce(
        new DeploymentNexusViewLoadError(
          "该 Deployment 不存在，或你没有读取它的权限。",
          404,
        ),
      )
      .mockResolvedValueOnce(succeededDeploymentNexusViewFixture);
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/workspaces/wrk_main/deployments/dpl_release_42"
        authClient={testAuthClient()}
        loadDeployment={loader}
      />,
    );

    expect(
      await screen.findByText("该 Deployment 不存在，或你没有读取它的权限。"),
    ).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "重新载入" }));
    await waitFor(() => expect(loader).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("部署成功")).toBeDefined();
    const current = succeededDeploymentNexusViewFixture.current;
    if (current.entityType !== "deployment")
      throw new Error("expected deployment fixture");
    expect(
      screen
        .getByRole("link", { name: "查看来源 CI Run" })
        .getAttribute("href"),
    ).toBe(
      `/workspaces/wrk_main/ci-runs/${current.ciRun.entityRef.slice("entity://ci-run/".length)}`,
    );
  });

  it("returns to login when the business read reports an expired Session", async () => {
    const loader = vi
      .fn()
      .mockRejectedValue(
        new DeploymentNexusViewLoadError(
          "当前会话已失效，请重新登录后再试。",
          401,
        ),
      );
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/workspaces/wrk_main/deployments/dpl_release_42"
        authClient={testAuthClient()}
        loadDeployment={loader}
      />,
    );

    expect(
      await screen.findByRole("heading", { name: "登录 RadishNexus" }),
    ).toBeDefined();
  });

  it("logs out through the Session client without changing the current route", async () => {
    const auth = testAuthClient();
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/"
        authClient={auth}
      />,
    );
    await screen.findByRole("heading", { name: "欢迎回来，Radish Admin" });
    fireEvent.click(screen.getByRole("button", { name: "退出登录" }));

    expect(
      await screen.findByRole("heading", { name: "登录 RadishNexus" }),
    ).toBeDefined();
    expect(auth.logout).toHaveBeenCalledOnce();
  });

  it("keeps the Session visible when logout cannot prove CSRF", async () => {
    const auth = testAuthClient({
      logout: vi.fn().mockRejectedValue(
        new AuthRequestError("安全校验失败，请刷新页面后重试。", {
          code: "csrf_failed",
          status: 403,
        }),
      ),
    });
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/"
        authClient={auth}
      />,
    );
    await screen.findByRole("heading", { name: "欢迎回来，Radish Admin" });
    fireEvent.click(screen.getByRole("button", { name: "退出登录" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "安全校验失败",
    );
    expect(
      screen.getByRole("heading", { name: "欢迎回来，Radish Admin" }),
    ).toBeDefined();
  });
});

function testAuthClient(overrides: Partial<AuthClient> = {}): AuthClient {
  return {
    resolveSession: vi.fn().mockResolvedValue(session),
    login: vi.fn().mockResolvedValue(session),
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function testChannelClient(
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

function testRealtimeClient(): ChannelRealtimeClient {
  return {
    connect: vi.fn((_workspaceID, _channelID, handlers) => {
      handlers.onReady();
      return { close: vi.fn() };
    }),
  };
}

function testCollaborationClient(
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

vi.mock("./auth/identity-api", async (importOriginal) => {
  const original = await importOriginal<typeof import("./auth/identity-api")>();
  return {
    ...original,
    browserIdentityClient: {
      ...original.browserIdentityClient,
      methods: async () => ({
        local: true,
        radish: false,
        registration: false,
      }),
    },
  };
});

vi.mock("./workspace/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("./workspace/api")>();
  return {
    ...original,
    browserDiscoveryClient: {
      projects: async () => ({ items: [], nextCursor: null }),
      channels: async () => ({ items: [], nextCursor: null }),
    },
  };
});

const establishedSetupClient: SetupClient = {
  status: async () => "complete",
  complete: async () => {
    throw new Error("unexpected setup");
  },
};

async function startDeniedWorkspaceCheck() {
  let resolve!: (value: SessionContext) => void;
  let reject!: (error: Error) => void;
  const check = new Promise<SessionContext>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  const resolveSession = vi
    .fn()
    .mockResolvedValueOnce(session)
    .mockReturnValueOnce(check);
  const projects = vi
    .fn()
    .mockRejectedValueOnce(new AuthRequestError("访问已撤销", { status: 404 }))
    .mockResolvedValue({ items: [], nextCursor: null });
  render(
    <App
      setupClient={establishedSetupClient}
      pathname="/"
      authClient={testAuthClient({ resolveSession })}
      discoveryClient={{ projects, channels: vi.fn() }}
    />,
  );
  await screen.findByText("正在核对工作区权限…");
  await waitFor(() => expect(resolveSession).toHaveBeenCalledTimes(2));
  return { resolveSession, projects, resolve, reject };
}

it("does not reopen a denied Workspace on a superseded session response", async () => {
  const { resolveSession, projects, resolve } =
    await startDeniedWorkspaceCheck();
  resolveSession.mockRejectedValueOnce(
    new AuthRequestError("暂时不可用", { status: 503 }),
  );
  fireEvent.focus(window);
  expect(resolveSession).toHaveBeenCalledTimes(3);
  await act(async () => resolve(session));
  expect(screen.queryByRole("button", { name: "重新加载工作区" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Initiative" })).toBeNull();
  expect(projects).toHaveBeenCalledOnce();
  resolveSession.mockResolvedValueOnce({
    ...session,
    workspaces: session.workspaces.map((workspace) => ({
      ...workspace,
      role: "member",
    })),
  });
  fireEvent.click(screen.getByRole("button", { name: "重新核对权限" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "重新加载工作区" }),
  );
  await screen.findByText("当前没有可访问的项目。");
  expect(screen.queryByRole("button", { name: "查看责任团队目录" })).toBeNull();
  expect(projects).toHaveBeenCalledTimes(2);
});

it("honors the current session check's 401 even after switching Workspaces", async () => {
  const { reject } = await startDeniedWorkspaceCheck();
  fireEvent.change(screen.getByRole("combobox", { name: "Workspace" }), {
    target: { value: "wrk_docs" },
  });
  await screen.findByText("当前没有可访问的项目。");
  await act(async () => reject(new AuthRequestError("过期", { status: 401 })));
  await screen.findByRole("heading", { name: "登录 RadishNexus" });
  expect(screen.queryByRole("link", { name: "Initiative" })).toBeNull();
});

it("keeps the newest observed role when older focus refreshes resolve later", async () => {
  let older!: (s: SessionContext) => void;
  let newer!: (s: SessionContext) => void;
  const resolve = vi
    .fn()
    .mockResolvedValueOnce(session)
    .mockImplementationOnce(
      () =>
        new Promise<SessionContext>((r) => {
          older = r;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise<SessionContext>((r) => {
          newer = r;
        }),
    );
  render(
    <App
      setupClient={establishedSetupClient}
      pathname="/"
      authClient={testAuthClient({ resolveSession: resolve })}
    />,
  );
  await screen.findByRole("heading", { name: "欢迎回来，Radish Admin" });
  fireEvent.focus(window);
  fireEvent(window, new Event("pageshow"));
  const memberSession: SessionContext = {
    ...session,
    workspaces: session.workspaces.map((w) => ({ ...w, role: "member" })),
  };
  await act(async () => newer(memberSession));
  expect(
    screen.getByRole("option", { name: "Main Workspace · member" }),
  ).toBeTruthy();
  await act(async () => older(session));
  expect(
    screen.queryByRole("option", { name: "Main Workspace · owner" }),
  ).toBeNull();
  expect(
    screen.getByRole("option", { name: "Main Workspace · member" }),
  ).toBeTruthy();
});

it.each(["response", "expired"])(
  "keeps Workspace reauthentication required after a late focus %s",
  async (outcome) => {
    let older!: (s: SessionContext) => void;
    let fail!: (e: Error) => void;
    const resolve = vi
      .fn()
      .mockResolvedValueOnce(session)
      .mockImplementationOnce(
        () =>
          new Promise<SessionContext>((yes, no) => {
            older = yes;
            fail = no;
          }),
      );
    render(
      <App
        setupClient={establishedSetupClient}
        pathname="/workspaces/wrk_main/channels/chn_main"
        authClient={testAuthClient({ resolveSession: resolve })}
        channelClient={testChannelClient()}
        channelRealtimeClient={testRealtimeClient()}
      />,
    );
    await screen.findByRole("button", { name: "退出登录" });
    fireEvent.focus(window);
    fireEvent(
      window,
      new CustomEvent("radishnexus-workspace-authentication", {
        detail: "wrk_main",
      }),
    );
    await screen.findByRole("heading", { name: "此工作区需要重新认证" });
    await act(async () => {
      if (outcome === "response") older(session);
      else fail(new AuthRequestError("expired", { status: 401 }));
    });
    expect(
      screen.getByRole("heading", { name: "此工作区需要重新认证" }),
    ).toBeDefined();
    expect(
      screen.queryByRole("heading", { name: "登录 RadishNexus" }),
    ).toBeNull();
  },
);

it("does not overwrite a fresh login with an earlier focus response", async () => {
  let older!: (s: SessionContext) => void;
  const resolve = vi
    .fn()
    .mockResolvedValueOnce(session)
    .mockImplementationOnce(
      () =>
        new Promise<SessionContext>((yes) => {
          older = yes;
        }),
    );
  const fresh = {
    ...session,
    user: { ...session.user, displayName: "Fresh account" },
  };
  render(
    <App
      setupClient={establishedSetupClient}
      pathname="/account"
      authClient={testAuthClient({
        resolveSession: resolve,
        login: vi.fn().mockResolvedValue(fresh),
      })}
      identityClient={{
        ...browserIdentityClient,
        account: async () => ({
          user: session.user,
          local: true,
          radishLinked: false,
          recentAuthentication: true,
        }),
      }}
    />,
  );
  await screen.findByRole("button", { name: "重新认证" });
  fireEvent.focus(window);
  fireEvent.change(screen.getByLabelText("账户邮箱"), {
    target: { value: "synthetic@example.test" },
  });
  fireEvent.change(screen.getByLabelText("账户密码"), {
    target: { value: "synthetic fixture password" },
  });
  fireEvent.click(screen.getByRole("button", { name: "重新认证" }));
  await screen.findAllByText("Fresh account");
  await act(async () => older(session));
  expect(screen.getAllByText("Fresh account")).toHaveLength(2);
});
