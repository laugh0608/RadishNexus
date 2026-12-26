import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { ciRunTraceClient } from "../nexus-view/ci-run-trace-api";
import { EnvironmentAuthorizationEditor } from "./EnvironmentAuthorizationEditor";
import {
  DeliveryConfigurationPanel,
  StagingEnvironmentPage,
} from "./DeliveryConfigurationPanel";
import { configurationClient } from "./configuration-api";
import type { DeliveryObject } from "./delivery-configuration-api";

const environment: DeliveryObject = {
  id: "env_stage",
  kind: "environment",
  key: "stage",
  name: "Stage",
  category: "staging",
  status: "active",
  ownerTeamID: "tem_main",
  canManage: true,
  canGrant: true,
  canRevoke: true,
  canLinkRepository: false,
};
function client() {
  return {
    list: vi.fn().mockResolvedValue({ items: [environment], nextCursor: null }),
    read: vi.fn().mockResolvedValue(environment),
    create: vi.fn().mockResolvedValue(environment),
    authorizations: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    authorization: vi.fn().mockResolvedValue({
      id: "usr_owner",
      name: "Owner",
      eligible: true,
      authorization: null,
    }),
    changeAuthorization: vi.fn().mockResolvedValue(undefined),
  };
}
function setupEditor(c = client()) {
  const props = {
    workspaceID: "wrk_main",
    workspaceName: "Main",
    environment,
    userID: "usr_owner",
    currentUserID: "usr_owner",
    client: c,
    onChanged: vi.fn(),
    onSessionExpired: vi.fn(),
    onUnavailable: vi.fn(),
  };
  return { ...render(<EnvironmentAuthorizationEditor {...props} />), props, c };
}
afterEach(() => vi.restoreAllMocks());
const component: DeliveryObject = {
  ...environment,
  kind: "component",
  id: "cmp_alpha",
  key: "alpha",
  name: "第一项",
  category: "service",
  canGrant: false,
  canManage: false,
  canRevoke: false,
};
function openDirectory(c: ReturnType<typeof client>, isOwner = false) {
  render(
    <DeliveryConfigurationPanel
      workspaceID="wrk_main"
      workspaceName="Main"
      userID={isOwner ? "usr_owner" : "usr_reader"}
      isOwner={isOwner}
      client={c}
      onSessionExpired={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "组件、环境与代码库" }));
}

it.each([
  { action: "重试本页组件", after: "next" },
  { action: "返回本层首页", after: undefined },
])(
  "recovers the member component directory via $action without accessing owner directories",
  async ({ action, after }) => {
    const c = client();
    const teams = vi.spyOn(configurationClient, "teams");
    const members = vi.spyOn(configurationClient, "members");
    c.list
      .mockResolvedValueOnce({ items: [component], nextCursor: "next" })
      .mockRejectedValueOnce(
        new AuthRequestError("暂时不可用", { status: 503 }),
      )
      .mockResolvedValueOnce({
        items: [{ ...component, id: "cmp_beta", name: "第二项", key: "beta" }],
        nextCursor: null,
      });
    openDirectory(c);
    await screen.findByRole("link", { name: "第一项 · alpha" });
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await screen.findByText("暂时不可用");
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: action }));
    const link = await screen.findByRole("link", { name: "第二项 · beta" });
    expect(link.getAttribute("href")).toBe(
      "/workspaces/wrk_main/components/cmp_beta",
    );
    expect(
      c.list.mock.calls.map(([ws, kind, cursor]) => [ws, kind, cursor]),
    ).toEqual([
      ["wrk_main", "component", undefined],
      ["wrk_main", "component", "next"],
      ["wrk_main", "component", after],
    ]);
    expect(screen.queryByRole("button", { name: "创建 Component" })).toBeNull();
    expect(teams).not.toHaveBeenCalled();
    expect(members).not.toHaveBeenCalled();
  },
);

it.each(["pageshow", "visibilitychange"])(
  "hides component links while restoring with %s",
  async (event) => {
    const c = client();
    c.list
      .mockResolvedValueOnce({ items: [component], nextCursor: null })
      .mockResolvedValueOnce({ items: [], nextCursor: null });
    openDirectory(c);
    await screen.findByRole("link", { name: "第一项 · alpha" });
    if (event === "pageshow")
      fireEvent(
        window,
        new PageTransitionEvent("pageshow", { persisted: true }),
      );
    else fireEvent(document, new Event("visibilitychange"));
    expect(screen.queryByRole("link")).toBeNull();
    await screen.findByText("当前没有组件。");
    expect(c.list).toHaveBeenCalledTimes(2);
  },
);

it("preserves an owner draft across a transient directory outage", async () => {
  const c = client();
  c.list
    .mockResolvedValueOnce({ items: [component], nextCursor: null })
    .mockRejectedValueOnce(
      new AuthRequestError("列表暂时不可读", { status: 503 }),
    )
    .mockResolvedValueOnce({ items: [], nextCursor: null });
  vi.spyOn(configurationClient, "teams").mockResolvedValue({
    items: [{ id: "tem_team", name: "团队" }],
    nextCursor: null,
  });
  openDirectory(c, true);
  await screen.findByRole("link", { name: "第一项 · alpha" });
  fireEvent.click(screen.getByRole("button", { name: "创建 Component" }));
  await screen.findByRole("option", { name: "团队 · tem_team" });
  fireEvent.change(screen.getByLabelText("名称"), {
    target: { value: "草稿组件" },
  });
  fireEvent.click(screen.getAllByRole("button", { name: "刷新" })[0]!);
  await screen.findByText("列表暂时不可读");
  expect(screen.queryByRole("button", { name: "关闭创建表单" })).toBeNull();
  expect(screen.queryByRole("textbox", { name: "名称" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重试组件目录" }));
  await screen.findByText("当前没有组件。");
  expect(
    screen.getByRole<HTMLInputElement>("textbox", { name: "名称" }).value,
  ).toBe("草稿组件");
  expect(c.create).not.toHaveBeenCalled();
});

it("requires an explicit self grant, freezes an uncertain request and retries with the same identity", async () => {
  const c = client();
  c.changeAuthorization.mockRejectedValueOnce(new AuthRequestError("未知结果"));
  const { props } = setupEditor(c);
  await screen.findByText("Owner · usr_owner · 你本人");
  expect(
    (screen.getByRole("button", { name: "授予记录权" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "授予记录权" }));
  await screen.findByText("未知结果");
  expect(c.changeAuthorization.mock.calls[0]![4]).toMatchObject({
    expected_authorization: null,
    confirmed: true,
  });
  fireEvent.focus(window);
  expect(c.authorization).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "按原请求重试" }));
  await waitFor(() => expect(props.onChanged).toHaveBeenCalledTimes(1));
  expect(c.changeAuthorization.mock.calls[1]).toEqual(
    c.changeAuthorization.mock.calls[0],
  );
  expect(c.authorization).toHaveBeenCalledTimes(2);
});
it("prevents duplicate submissions and routes current permission failures to scope clearing", async () => {
  const c = client();
  let reject!: (value: unknown) => void;
  c.changeAuthorization.mockImplementation(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  const { props } = setupEditor(c);
  await screen.findByRole("checkbox");
  fireEvent.click(screen.getByRole("checkbox"));
  const button = screen.getByRole("button", { name: "授予记录权" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(c.changeAuthorization).toHaveBeenCalledTimes(1);
  await act(async () =>
    reject(new AuthRequestError("配置权已撤销", { status: 403 })),
  );
  expect(props.onUnavailable).toHaveBeenCalledOnce();
  expect(props.onChanged).not.toHaveBeenCalled();
});
it("clears a configuration page before reporting an expired Session", async () => {
  const c = client();
  const expired = vi.fn();
  c.list
    .mockResolvedValueOnce({ items: [], nextCursor: null })
    .mockResolvedValueOnce({ items: [environment], nextCursor: null })
    .mockRejectedValueOnce(new AuthRequestError("会话已失效", { status: 401 }));
  render(
    <DeliveryConfigurationPanel
      workspaceID="wrk_main"
      workspaceName="Main"
      userID="usr_owner"
      isOwner={false}
      client={c}
      onSessionExpired={expired}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "组件、环境与代码库" }));
  fireEvent.change(screen.getByLabelText("交付配置类型"), {
    target: { value: "environment" },
  });
  await screen.findByRole("link", { name: "Stage · stage" });
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  expect(screen.queryByRole("link", { name: "Stage · stage" })).toBeNull();
});
it("clears authorization details before reporting an expired Session", async () => {
  const c = client();
  const expired = vi.fn();
  c.authorization
    .mockResolvedValueOnce({
      id: "usr_owner",
      name: "Owner",
      eligible: true,
      authorization: null,
    })
    .mockRejectedValueOnce(new AuthRequestError("会话已失效", { status: 401 }));
  render(
    <EnvironmentAuthorizationEditor
      workspaceID="wrk_main"
      workspaceName="Main"
      environment={environment}
      userID="usr_owner"
      currentUserID="usr_owner"
      client={c}
      onChanged={vi.fn()}
      onSessionExpired={expired}
      onUnavailable={vi.fn()}
    />,
  );
  await screen.findByText("Owner · usr_owner · 你本人");
  fireEvent.focus(window);
  await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  expect(screen.queryByText("Owner · usr_owner · 你本人")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
});
it("drops an authorization request before reporting an expired Session", async () => {
  const c = client();
  const expired = vi.fn();
  c.changeAuthorization.mockRejectedValueOnce(
    new AuthRequestError("会话已失效", { status: 401 }),
  );
  render(
    <EnvironmentAuthorizationEditor
      workspaceID="wrk_main"
      workspaceName="Main"
      environment={environment}
      userID="usr_owner"
      currentUserID="usr_owner"
      client={c}
      onChanged={vi.fn()}
      onSessionExpired={expired}
      onUnavailable={vi.fn()}
    />,
  );
  await screen.findByRole("checkbox");
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "授予记录权" }));
  await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  expect(screen.queryByText("Owner · usr_owner · 你本人")).toBeNull();
  expect(screen.queryByRole("button", { name: "按原请求重试" })).toBeNull();
});
it("clears an environment detail before reporting an expired Session", async () => {
  const c = client();
  const expired = vi.fn();
  c.read
    .mockResolvedValueOnce(environment)
    .mockRejectedValueOnce(new AuthRequestError("会话已失效", { status: 401 }));
  render(
    <StagingEnvironmentPage
      workspaceID="wrk_main"
      workspaceName="Main"
      userID="usr_owner"
      isOwner
      environmentID={environment.id}
      client={c}
      onSessionExpired={expired}
    />,
  );
  await screen.findByRole("heading", { name: "Stage" });
  fireEvent.focus(window);
  await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  expect(screen.queryByRole("heading", { name: "Stage" })).toBeNull();
});
it("cleans an archived environment grant and retains the exact observed generation", async () => {
  const c = client();
  const observed = { id: "dpa_second", status: "active" };
  c.authorization.mockResolvedValue({
    id: "usr_owner",
    name: "Owner",
    eligible: false,
    authorization: observed,
  });
  render(
    <EnvironmentAuthorizationEditor
      workspaceID="wrk_main"
      workspaceName="Main"
      environment={{ ...environment, status: "archived", canGrant: false }}
      userID="usr_owner"
      currentUserID="usr_owner"
      client={c}
      onChanged={vi.fn()}
      onSessionExpired={vi.fn()}
      onUnavailable={vi.fn()}
    />,
  );
  await screen.findByRole("checkbox");
  fireEvent.click(screen.getByRole("checkbox"));
  expect(
    (screen.getByRole("button", { name: "授予记录权" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "撤销记录权" }));
  await waitFor(() => expect(c.changeAuthorization).toHaveBeenCalledOnce());
  expect(c.changeAuthorization.mock.calls[0]!.slice(0, 4)).toEqual([
    "wrk_main",
    "env_stage",
    "usr_owner",
    "DELETE",
  ]);
  expect(c.changeAuthorization.mock.calls[0]![4]).toMatchObject({
    expected_authorization: observed,
  });
});
it("does not load privileged directories for ordinary members", async () => {
  const c = client();
  const deployment = {
    id: "dpl_first",
    runID: "cir_first",
    status: "failed" as const,
    completedAt: "2026-11-29T00:00:00Z",
  };
  const history = vi
    .spyOn(ciRunTraceClient, "environmentDeployments")
    .mockResolvedValueOnce({ items: [deployment], nextCursor: "next" })
    .mockResolvedValueOnce({
      items: [{ ...deployment, id: "dpl_second" }],
      nextCursor: null,
    })
    .mockRejectedValueOnce(
      new AuthRequestError("当前环境不可读", { status: 404 }),
    );
  c.read.mockResolvedValue({
    ...environment,
    canManage: false,
    canGrant: false,
    canRevoke: false,
  });
  const members = vi.spyOn(configurationClient, "members");
  const reader = {
    workspaceID: "wrk_main",
    workspaceName: "Main",
    userID: "usr_reader",
    isOwner: false,
    client: c,
    onSessionExpired: vi.fn(),
  };
  const home = render(<DeliveryConfigurationPanel {...reader} />);
  fireEvent.click(screen.getByRole("button", { name: "组件、环境与代码库" }));
  fireEvent.change(screen.getByLabelText("交付配置类型"), {
    target: { value: "environment" },
  });
  expect(
    (await screen.findByRole("link", { name: "Stage · stage" })).getAttribute(
      "href",
    ),
  ).toBe("/workspaces/wrk_main/environments/env_stage");
  expect(c.read).not.toHaveBeenCalled();
  home.unmount();
  render(<StagingEnvironmentPage {...reader} environmentID="env_stage" />);
  await screen.findByText("授权管理由当前 Workspace owner 操作。");
  const panel = within(screen.getByRole("region", { name: "部署历史" }));
  expect(
    (await panel.findByRole("link", { name: "部署 dpl_first" })).getAttribute(
      "href",
    ),
  ).toBe("/workspaces/wrk_main/deployments/dpl_first");
  expect(
    panel
      .getByRole("link", { name: "来源构建 cir_first" })
      .getAttribute("href"),
  ).toBe("/workspaces/wrk_main/ci-runs/cir_first");
  fireEvent.click(panel.getByRole("button", { name: "下一页" }));
  expect(panel.queryByRole("link", { name: "部署 dpl_first" })).toBeNull();
  await panel.findByRole("link", { name: "部署 dpl_second" });
  expect(history.mock.calls[1]?.slice(0, 3)).toEqual([
    "wrk_main",
    "env_stage",
    "next",
  ]);
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  expect(panel.queryByRole("link", { name: "部署 dpl_second" })).toBeNull();
  await screen.findByText("当前环境不可读取。");
  expect(screen.queryByText("Stage")).toBeNull();
  expect(history.mock.calls[2]?.[2]).toBe("next");
  expect(c.authorizations).not.toHaveBeenCalled();
  expect(members).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("button", { name: "创建 staging Environment" }),
  ).toBeNull();
});
it.each(["focus", "visibilitychange", "pageshow"])(
  "rechecks the current history cursor after %s and a configuration failure",
  async (event) => {
    const c = client();
    const row = {
      id: "dpl_first",
      runID: "cir_first",
      status: "succeeded" as const,
      completedAt: "2026-12-25T16:00:00Z",
    };
    const first = { items: [row], nextCursor: "history-next" };
    const history = vi
      .spyOn(ciRunTraceClient, "environmentDeployments")
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce({
        items: [{ ...row, id: "dpl_old" }],
        nextCursor: null,
      })
      .mockResolvedValueOnce({
        items: [{ ...row, id: "dpl_current", runID: "cir_current" }],
        nextCursor: null,
      })
      .mockResolvedValueOnce(first);
    render(
      <StagingEnvironmentPage
        workspaceID="wrk_main"
        workspaceName="Main"
        userID="usr_reader"
        isOwner={false}
        environmentID="env_stage"
        client={c}
        onSessionExpired={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "下一页" }));
    await screen.findByRole("link", { name: "部署 dpl_old" });
    c.read.mockRejectedValueOnce(
      new AuthRequestError("环境暂不可用", { status: 503 }),
    );
    if (event === "focus") fireEvent.focus(window);
    else if (event === "visibilitychange")
      fireEvent(document, new Event("visibilitychange"));
    else
      fireEvent(
        window,
        new PageTransitionEvent("pageshow", { persisted: true }),
      );
    await screen.findByText("环境暂不可用");
    expect(history).toHaveBeenCalledTimes(2);
    expect(document.querySelector('a[href*="/deployments/"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "刷新对象配置" }));
    await screen.findByRole("link", { name: "部署 dpl_current" });
    expect(
      screen
        .getByRole("link", { name: "来源构建 cir_current" })
        .getAttribute("href"),
    ).toBe("/workspaces/wrk_main/ci-runs/cir_current");
    expect(screen.queryByText("部署 dpl_old")).toBeNull();
    expect(screen.getByRole("button", { name: "上一页" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "刷新部署历史" }));
    await screen.findByRole("link", { name: "部署 dpl_first" });
    expect(screen.queryByRole("button", { name: "上一页" })).toBeNull();
    expect(history.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "history-next",
      "history-next",
      undefined,
    ]);
  },
);
it("aborts the pending history on hide and discards a late result after losing access", async () => {
  const c = client();
  type HistoryPage = Awaited<
    ReturnType<typeof ciRunTraceClient.environmentDeployments>
  >;
  let finish!: (page: HistoryPage) => void;
  const late = new Promise<HistoryPage>((resolve) => {
    finish = resolve;
  });
  const history = vi
    .spyOn(ciRunTraceClient, "environmentDeployments")
    .mockReturnValueOnce(late);
  render(
    <StagingEnvironmentPage
      workspaceID="wrk_main"
      workspaceName="Main"
      userID="usr_reader"
      isOwner={false}
      environmentID="env_stage"
      client={c}
      onSessionExpired={vi.fn()}
    />,
  );
  await waitFor(() => expect(history).toHaveBeenCalledOnce());
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  expect(history.mock.calls[0]?.[3].aborted).toBe(true);
  c.read.mockRejectedValueOnce(
    new AuthRequestError("环境不可用", { status: 404 }),
  );
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await screen.findByText("当前环境不可读取。");
  await act(async () =>
    finish({
      items: [
        {
          id: "dpl_late",
          runID: "cir_late",
          status: "failed",
          completedAt: "2026-12-25T16:00:00Z",
        },
      ],
      nextCursor: null,
    }),
  );
  expect(history).toHaveBeenCalledOnce();
  expect(document.body.textContent).not.toMatch(/dpl_late|cir_late/);
});
it("retries the failed environment history page, returns home on request and clears revoked access", async () => {
  const c = client();
  const deployment = {
    id: "dpl_first",
    runID: "cir_first",
    status: "failed" as const,
    completedAt: "2026-11-29T00:00:00Z",
  };
  const first = { items: [deployment], nextCursor: "history-next" };
  const second = {
    items: [{ ...deployment, id: "dpl_second", runID: "cir_second" }],
    nextCursor: null,
  };
  const temporary = new AuthRequestError("读取历史暂时失败", { status: 503 });
  const history = vi
    .spyOn(ciRunTraceClient, "environmentDeployments")
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockResolvedValueOnce(second)
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockRejectedValueOnce(
      new AuthRequestError("当前环境不可读", { status: 404 }),
    );
  render(
    <StagingEnvironmentPage
      workspaceID="wrk_main"
      workspaceName="Main"
      userID="usr_reader"
      isOwner={false}
      environmentID="env_stage"
      client={c}
      onSessionExpired={vi.fn()}
    />,
  );
  const panel = within(await screen.findByRole("region", { name: "部署历史" }));
  const failSecondPage = async () => {
    fireEvent.click(await panel.findByRole("button", { name: "下一页" }));
    await panel.findByText("读取历史暂时失败");
  };
  const retryPage = async () =>
    fireEvent.click(
      await panel.findByRole("button", { name: "重试本页部署历史" }),
    );

  await failSecondPage();
  expect(screen.getByRole("heading", { name: "Stage" })).toBeTruthy();
  expect(panel.queryByRole("link", { name: "部署 dpl_first" })).toBeNull();
  expect(panel.queryByRole("button", { name: "刷新部署历史" })).toBeNull();
  await retryPage();
  expect(
    (await panel.findByRole("link", { name: "部署 dpl_second" })).getAttribute(
      "href",
    ),
  ).toBe("/workspaces/wrk_main/deployments/dpl_second");
  expect(
    panel
      .getByRole("link", { name: "来源构建 cir_second" })
      .getAttribute("href"),
  ).toBe("/workspaces/wrk_main/ci-runs/cir_second");
  fireEvent.click(panel.getByRole("button", { name: "上一页" }));
  await panel.findByRole("link", { name: "部署 dpl_first" });

  await failSecondPage();
  fireEvent.click(panel.getByRole("button", { name: "返回本层首页" }));
  await panel.findByRole("link", { name: "部署 dpl_first" });
  expect(panel.queryByRole("button", { name: "上一页" })).toBeNull();

  await failSecondPage();
  await retryPage();
  await screen.findByText("当前环境不可读取。");
  expect(screen.queryByRole("region", { name: "交付对象详情" })).toBeNull();
  expect(screen.queryByRole("region", { name: "部署历史" })).toBeNull();
  expect(
    screen.queryByRole("link", { name: "来源构建 cir_second" }),
  ).toBeNull();
  expect(c.read).toHaveBeenCalledOnce();
  expect(history.mock.calls.map(([, , after]) => after)).toEqual([
    undefined,
    "history-next",
    "history-next",
    undefined,
    "history-next",
    undefined,
    "history-next",
    "history-next",
  ]);
});
it("requires a readable staging configuration before showing history or owner controls on a direct visit", async () => {
  const c = client();
  const history = vi.spyOn(ciRunTraceClient, "environmentDeployments");
  c.read
    .mockResolvedValueOnce({
      ...environment,
      category: "production",
      name: "Other Environment",
    })
    .mockRejectedValueOnce(new AuthRequestError("missing", { status: 404 }));
  render(
    <StagingEnvironmentPage
      workspaceID="wrk_main"
      workspaceName="Main"
      userID="usr_owner"
      isOwner
      environmentID="env_wrong"
      client={c}
      onSessionExpired={vi.fn()}
    />,
  );
  await screen.findByText("当前环境不可读取。");
  fireEvent.click(screen.getByRole("button", { name: "重新读取环境" }));
  await screen.findByText("当前环境不可读取。");
  expect(c.read).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Other Environment")).toBeNull();
  expect(history).not.toHaveBeenCalled();
  expect(c.authorizations).not.toHaveBeenCalled();
});
it("preserves archived history and rechecks authorization controls on return", async () => {
  const c = client();
  const archived = { ...environment, status: "archived", canGrant: false };
  c.read.mockResolvedValueOnce(archived);
  let finish!: (value: DeliveryObject) => void;
  c.read.mockImplementationOnce(
    () =>
      new Promise<DeliveryObject>((resolve) => {
        finish = resolve;
      }),
  );
  vi.spyOn(ciRunTraceClient, "environmentDeployments").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  vi.spyOn(configurationClient, "members").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  render(
    <StagingEnvironmentPage
      workspaceID="wrk_main"
      workspaceName="Main"
      userID="usr_owner"
      isOwner
      environmentID="env_stage"
      client={c}
      onSessionExpired={vi.fn()}
    />,
  );
  await screen.findByRole("region", { name: "环境授权管理" });
  await screen.findByText("此环境暂无可读的部署记录。");
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  expect(screen.queryByRole("region", { name: "交付对象详情" })).toBeNull();
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  expect(screen.queryByRole("region", { name: "环境授权管理" })).toBeNull();
  await act(async () =>
    finish({ ...archived, canManage: false, canRevoke: false }),
  );
  await screen.findByRole("region", { name: "部署历史" });
  expect(screen.queryByRole("region", { name: "环境授权管理" })).toBeNull();
});
it("discards late authorization reads when the selected member is unmounted", async () => {
  const c = client();
  let resolve!: (value: unknown) => void;
  c.authorization.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const { unmount } = setupEditor(c);
  const signal = c.authorization.mock.calls[0]![3] as AbortSignal;
  unmount();
  expect(signal.aborted).toBe(true);
  await act(async () =>
    resolve({
      id: "usr_owner",
      name: "Old Member",
      eligible: true,
      authorization: null,
    }),
  );
  expect(screen.queryByText("Old Member")).toBeNull();
});
