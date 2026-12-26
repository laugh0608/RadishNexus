import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ComponentPage } from "./ComponentPage";
import { RepositoryPage } from "./RepositoryPage";
import * as sourceRuns from "./repository-ci-runs-api";
import { AuthRequestError } from "../auth/api";
import { ciRunTraceClient } from "../nexus-view/ci-run-trace-api";
import { ticketComponentClient } from "../collaboration/ticket-component-api";
import {
  ComponentRepositories,
  RepositoryBrowser,
} from "./RepositoryConfigurationPanel";
import type { RepositoryObject } from "./repository-configuration-api";
import {
  deliveryConfigurationClient,
  type DeliveryObject,
} from "./delivery-configuration-api";

const repository: RepositoryObject = {
  id: "rep_source",
  kind: "repository",
  name: "Source",
  provider: "gitea",
  providerOrigin: "https://git.example.test",
  externalID: "123",
  webURL: "https://git.example.test/team/source",
  defaultBranch: "main",
};
const component: DeliveryObject = {
  id: "cmp_service",
  kind: "component",
  key: "service",
  name: "Service",
  category: "service",
  status: "active",
  ownerTeamID: "tem_main",
  canManage: true,
  canGrant: false,
  canRevoke: false,
  canLinkRepository: true,
};
function client() {
  return {
    list: vi.fn().mockResolvedValue({ items: [repository], nextCursor: null }),
    read: vi.fn().mockResolvedValue(repository),
    create: vi.fn().mockResolvedValue(repository),
    componentRepositories: vi
      .fn()
      .mockResolvedValue({ items: [], nextCursor: null }),
    repositoryComponents: vi
      .fn()
      .mockResolvedValue({ items: [], nextCursor: null }),
    link: vi.fn().mockResolvedValue("lnk_first"),
    unlink: vi.fn().mockResolvedValue("lnk_first"),
  };
}
function context(c = client()) {
  return {
    workspaceID: "wrk_main",
    workspaceName: "Main",
    isOwner: true,
    repositoryClient: c,
    onSessionExpired: vi.fn(),
    onUnavailable: vi.fn(),
    navigate: vi.fn(),
  };
}
afterEach(() => vi.restoreAllMocks());
it("retains a confirmed link request across a failed list read and retries its exact operation", async () => {
  const c = client();
  c.link.mockRejectedValueOnce(new AuthRequestError("结果未知"));
  render(<ComponentRepositories {...context(c)} component={component} />);
  fireEvent.change(await screen.findByLabelText("选择代码库"), {
    target: { value: repository.id },
  });
  expect(
    (screen.getByRole("button", { name: "确认关联" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "确认关联" }));
  await screen.findByText("结果未知");
  c.componentRepositories.mockRejectedValueOnce(
    new AuthRequestError("关联暂时无法读取", { status: 503 }),
  );
  fireEvent.focus(window);
  await screen.findByText("关联暂时无法读取");
  expect(screen.queryByRole("form", { name: "关联已有代码库" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重试本页关联代码库" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "重试原关联请求" }),
  );
  await waitFor(() => expect(c.link).toHaveBeenCalledTimes(2));
  expect(c.link.mock.calls[1]).toEqual(c.link.mock.calls[0]);
  expect(c.link.mock.calls[0]![2]).toMatchObject({
    repository_id: repository.id,
    confirmed: true,
  });
});
it("retains an exact unlink across a failed read and requires a fresh confirmation for a replacement link", async () => {
  const c = client();
  c.componentRepositories.mockResolvedValue({
    items: [
      {
        id: repository.id,
        linkID: "lnk_first",
        target: repository,
        canUnlink: true,
      },
    ],
    nextCursor: null,
  });
  c.unlink.mockRejectedValueOnce(new AuthRequestError("解除结果未知"));
  render(<ComponentRepositories {...context(c)} component={component} />);
  expect(
    (await screen.findByRole("link", { name: repositoryLabel })).getAttribute(
      "href",
    ),
  ).toBe("/workspaces/wrk_main/repositories/rep_source");
  fireEvent.click(await screen.findByRole("button", { name: "解除关联" }));
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  fireEvent.click(screen.getByRole("button", { name: "确认解除" }));
  await screen.findByText("解除结果未知");
  c.componentRepositories.mockResolvedValue({
    items: [
      {
        id: repository.id,
        linkID: "lnk_second",
        target: repository,
        canUnlink: true,
      },
    ],
    nextCursor: null,
  });
  c.componentRepositories.mockRejectedValueOnce(
    new AuthRequestError("关联暂时无法读取", { status: 503 }),
  );
  const panel = within(screen.getByRole("region", { name: "组件代码库" }));
  fireEvent.focus(window);
  await panel.findByText("关联暂时无法读取");
  expect(
    panel.queryByRole("form", {
      name: /解除.*Service · service.*Source · gitea/,
    }),
  ).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: "重试本页关联代码库" }));
  fireEvent.click(await panel.findByRole("button", { name: "重试原解除请求" }));
  await waitFor(() => expect(c.unlink).toHaveBeenCalledTimes(2));
  expect(c.unlink.mock.calls[1]).toEqual(c.unlink.mock.calls[0]);
  expect(c.unlink.mock.calls[1]![2]).toBe("lnk_first");

  await waitFor(() =>
    expect(panel.queryByRole("button", { name: "重试原解除请求" })).toBeNull(),
  );
  fireEvent.click(await panel.findByRole("button", { name: "解除关联" }));
  fireEvent.click(panel.getByLabelText("确认解除这一条关联"));
  c.componentRepositories.mockResolvedValue({
    items: [
      {
        id: repository.id,
        linkID: "lnk_third",
        target: repository,
        canUnlink: true,
      },
    ],
    nextCursor: null,
  });
  fireEvent.focus(window);
  await panel.findByRole("link", { name: repositoryLabel });
  expect(panel.queryByRole("button", { name: "确认解除" })).toBeNull();
  expect(c.unlink).toHaveBeenCalledTimes(2);
  fireEvent.click(panel.getByRole("button", { name: "解除关联" }));
  expect(
    panel.getByRole<HTMLButtonElement>("button", { name: "确认解除" }).disabled,
  ).toBe(true);
  fireEvent.click(panel.getByLabelText("确认解除这一条关联"));
  fireEvent.click(panel.getByRole("button", { name: "确认解除" }));
  await waitFor(() => expect(c.unlink).toHaveBeenCalledTimes(3));
  expect(c.unlink.mock.calls[2]![2]).toBe("lnk_third");
});

it("retries the same component repository page without reloading its builds or tickets", async () => {
  const c = client();
  const second = { ...repository, id: "rep_second", name: "Second" };
  const firstRow = {
    id: repository.id,
    linkID: "lnk_first",
    target: repository,
    canUnlink: false,
  };
  const secondRow = {
    id: second.id,
    linkID: "lnk_second",
    target: second,
    canUnlink: false,
  };
  const first = { items: [firstRow], nextCursor: "repository-next" };
  const temporary = new AuthRequestError("关联暂时无法读取", { status: 503 });
  c.componentRepositories
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockResolvedValueOnce({ items: [secondRow], nextCursor: null })
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockRejectedValueOnce(new AuthRequestError("无权读取", { status: 404 }));
  const read = vi.spyOn(deliveryConfigurationClient, "read").mockResolvedValue({
    ...component,
    canManage: false,
    canLinkRepository: false,
  });
  const run = {
    id: "cir_first",
    status: "succeeded" as const,
    completedAt: "2026-12-09T00:00:00Z",
    component,
  };
  const runs = vi
    .spyOn(ciRunTraceClient, "candidates")
    .mockResolvedValueOnce({ items: [run], nextCursor: "build-next" })
    .mockResolvedValueOnce({
      items: [{ ...run, id: "cir_second" }],
      nextCursor: null,
    });
  const ticket = {
    id: "tkt_first",
    title: "First Ticket",
    projectID: "prj_main",
    status: "open" as const,
  };
  const ticketRow = {
    id: ticket.id,
    target: ticket,
    linkID: "lnk_ticket_first",
    canUnlink: false,
  };
  const tickets = vi
    .spyOn(ticketComponentClient, "tickets")
    .mockResolvedValueOnce({ items: [ticketRow], nextCursor: "ticket-next" })
    .mockResolvedValueOnce({
      items: [
        {
          ...ticketRow,
          id: "tkt_second",
          target: { ...ticket, id: "tkt_second", title: "Second Ticket" },
        },
      ],
      nextCursor: null,
    });
  render(
    <ComponentPage
      {...context(c)}
      isOwner={false}
      userID="usr_reader"
      componentID={component.id}
    />,
  );
  const panel = within(
    await screen.findByRole("region", { name: "组件代码库" }),
  );
  const buildPanel = within(screen.getByRole("region", { name: "组件构建" }));
  const ticketPanel = within(
    screen.getByRole("region", { name: "涉及此组件的事项" }),
  );
  await buildPanel.findByRole("link", { name: "cir_first" });
  await ticketPanel.findByRole("link", {
    name: "First Ticket · tkt_first · prj_main",
  });
  fireEvent.click(buildPanel.getByRole("button", { name: "下一页" }));
  fireEvent.click(ticketPanel.getByRole("button", { name: "下一页" }));
  await buildPanel.findByRole("link", { name: "cir_second" });
  await ticketPanel.findByRole("link", {
    name: "Second Ticket · tkt_second · prj_main",
  });
  const failSecond = async () => {
    fireEvent.click(panel.getByRole("button", { name: "下一页" }));
    await panel.findByText("关联暂时无法读取");
  };
  const retry = async () =>
    fireEvent.click(
      await panel.findByRole("button", { name: "重试本页关联代码库" }),
    );

  await failSecond();
  await retry();
  await panel.findByRole("link", {
    name: "Second · gitea · https://git.example.test · 123",
  });
  expect(buildPanel.getByRole("link", { name: "cir_second" })).toBeTruthy();
  expect(
    ticketPanel.getByRole("link", {
      name: "Second Ticket · tkt_second · prj_main",
    }),
  ).toBeTruthy();
  fireEvent.click(panel.getByRole("button", { name: "上一页" }));
  await panel.findByRole("link", { name: repositoryLabel });
  await failSecond();
  fireEvent.click(panel.getByRole("button", { name: "返回本层首页" }));
  await panel.findByRole("link", { name: repositoryLabel });
  expect(runs.mock.calls.map(([, , after]) => after)).toEqual([
    undefined,
    "build-next",
  ]);
  expect(tickets.mock.calls.map(([, , after]) => after)).toEqual([
    undefined,
    "ticket-next",
  ]);

  await failSecond();
  await retry();
  await screen.findByText("当前组件不可读取，请检查工作区与访问权限。");
  expect(screen.queryByRole("region", { name: "组件代码库" })).toBeNull();
  expect(screen.queryByRole("region", { name: "组件构建" })).toBeNull();
  expect(screen.queryByRole("region", { name: "涉及此组件的事项" })).toBeNull();
  expect(read).toHaveBeenCalledOnce();
  expect(
    c.componentRepositories.mock.calls.map(([, , after]) => after),
  ).toEqual([
    undefined,
    "repository-next",
    "repository-next",
    undefined,
    "repository-next",
    undefined,
    "repository-next",
    "repository-next",
  ]);
  expect(c.link).not.toHaveBeenCalled();
  expect(c.unlink).not.toHaveBeenCalled();
});
it("opens the created repository only after an exact retry confirms the mapping", async () => {
  const c = client();
  c.create.mockRejectedValueOnce(new AuthRequestError("创建结果未知"));
  const props = context(c);
  render(<RepositoryBrowser {...props} />);
  expect(
    (await screen.findByRole("link", { name: repositoryLabel })).getAttribute(
      "href",
    ),
  ).toBe("/workspaces/wrk_main/repositories/rep_source");
  expect(c.read).not.toHaveBeenCalled();
  fireEvent.click(
    await screen.findByRole("button", { name: "创建 Repository" }),
  );
  for (const [label, value] of [
    ["代码库名称", "Source"],
    ["代码托管服务", "gitea"],
    ["服务地址（HTTPS origin）", repository.providerOrigin],
    ["外部稳定 ID", "123"],
    ["仓库浏览地址", repository.webURL],
    ["默认分支", "main"],
  ]) {
    fireEvent.change(screen.getByLabelText(label!), { target: { value } });
  }
  fireEvent.click(screen.getByRole("button", { name: "创建映射" }));
  await screen.findByText("创建结果未知");
  expect(
    screen.getByLabelText("代码库名称").closest("fieldset")!.disabled,
  ).toBe(true);
  expect(props.navigate).not.toHaveBeenCalled();
  fireEvent.focus(window);
  fireEvent.click(
    await screen.findByRole("button", { name: "重试原创建请求" }),
  );
  await waitFor(() =>
    expect(props.navigate).toHaveBeenCalledExactlyOnceWith(
      "/workspaces/wrk_main/repositories/rep_source",
    ),
  );
  expect(c.create.mock.calls[1]).toEqual(c.create.mock.calls[0]);
  c.list.mockRejectedValue(new AuthRequestError("无权读取", { status: 404 }));
  fireEvent.focus(window);
  await screen.findByText("无权读取");
  expect(screen.queryByRole("link")).toBeNull();
});
it("uses read-only member capabilities and discards late detail responses", async () => {
  const c = client(),
    props = context(c);
  c.repositoryComponents.mockResolvedValue({
    items: [
      {
        id: component.id,
        linkID: "lnk_first",
        target: { ...component, canManage: false, canLinkRepository: false },
        canUnlink: false,
      },
    ],
    nextCursor: null,
  });
  vi.spyOn(sourceRuns, "loadRepositoryCIRuns").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  const result = render(
    <RepositoryPage {...props} isOwner={false} repositoryID={repository.id} />,
  );
  const link = await screen.findByRole("link", { name: "打开外部仓库 ↗" });
  expect(link.getAttribute("href")).toBe(repository.webURL);
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
  expect(
    (
      await screen.findByRole("link", { name: "Service · service" })
    ).getAttribute("href"),
  ).toBe("/workspaces/wrk_main/components/cmp_service");
  expect(screen.queryByRole("button", { name: "解除关联" })).toBeNull();
  expect(screen.queryByRole("button", { name: "创建 Repository" })).toBeNull();
  let resolve!: (r: RepositoryObject) => void;
  c.read.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  fireEvent.click(screen.getByRole("button", { name: "刷新代码库详情" }));
  const signal = c.read.mock.calls.at(-1)![2] as AbortSignal;
  result.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => resolve({ ...repository, name: "Late" }));
  expect(screen.queryByText("Late")).toBeNull();
});

it("clears protected repository fields before reporting an expired Session", async () => {
  const c = client();
  const props = context(c);
  render(<RepositoryPage {...props} repositoryID={repository.id} />);
  await screen.findByRole("link", { name: "打开外部仓库 ↗" });
  c.read.mockRejectedValueOnce(
    new AuthRequestError("会话已失效", { status: 401 }),
  );

  fireEvent.click(screen.getByRole("button", { name: "刷新代码库详情" }));
  await waitFor(() => expect(props.onSessionExpired).toHaveBeenCalledOnce());
  expect(screen.queryByText(repository.name)).toBeNull();
  expect(screen.queryByRole("link", { name: "打开外部仓库 ↗" })).toBeNull();
});

it("hides repository details on pagehide and clears them if restored access is denied", async () => {
  const c = client();
  vi.spyOn(sourceRuns, "loadRepositoryCIRuns").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  render(<RepositoryPage {...context(c)} repositoryID={repository.id} />);
  await screen.findByRole("link", { name: "打开外部仓库 ↗" });
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  expect(screen.queryByRole("link", { name: "打开外部仓库 ↗" })).toBeNull();
  c.read.mockRejectedValueOnce(
    new AuthRequestError("无权读取", { status: 404 }),
  );
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await screen.findByText("当前代码库不可读取，请检查工作区与访问权限。");
  expect(screen.queryByText(repository.name)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重新读取代码库" }));
  await screen.findByRole("link", { name: "打开外部仓库 ↗" });
});

it("clears the repository when its component list denies the next page", async () => {
  const c = client();
  c.repositoryComponents
    .mockResolvedValueOnce({
      items: [
        {
          id: component.id,
          linkID: "lnk_first",
          target: component,
          canUnlink: false,
        },
      ],
      nextCursor: "page2",
    })
    .mockRejectedValueOnce(new AuthRequestError("无权读取", { status: 404 }));
  vi.spyOn(sourceRuns, "loadRepositoryCIRuns").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  render(<RepositoryPage {...context(c)} repositoryID={repository.id} />);
  await screen.findByRole("link", { name: "Service · service" });
  fireEvent.click(
    within(screen.getByRole("region", { name: "使用此仓库的组件" })).getByRole(
      "button",
      { name: "下一页" },
    ),
  );
  await screen.findByText("当前代码库不可读取，请检查工作区与访问权限。");
  expect(screen.queryByRole("link", { name: "打开外部仓库 ↗" })).toBeNull();
});

it("retries the same repository build page with matching revisions and clears revoked access", async () => {
  const c = client();
  const firstRun = {
    id: "cir_first",
    status: "succeeded" as const,
    completedAt: "2026-11-29T00:00:00Z",
    revision: { algorithm: "sha1" as const, oid: "a".repeat(40) },
  };
  const secondRun = {
    ...firstRun,
    id: "cir_second",
    revision: { ...firstRun.revision, oid: "b".repeat(40) },
  };
  const first = { items: [firstRun], nextCursor: "checkout-next" };
  const temporary = new AuthRequestError("来源构建暂时无法读取", {
    status: 503,
  });
  const runs = vi
    .spyOn(sourceRuns, "loadRepositoryCIRuns")
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockResolvedValueOnce({ items: [secondRun], nextCursor: null })
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockRejectedValueOnce(new AuthRequestError("无权读取", { status: 404 }));
  render(
    <RepositoryPage
      {...context(c)}
      isOwner={false}
      repositoryID={repository.id}
    />,
  );
  const panel = within(await screen.findByRole("region", { name: "来源构建" }));
  const failSecondPage = async () => {
    fireEvent.click(await panel.findByRole("button", { name: "下一页" }));
    expect((await panel.findByRole("alert")).textContent).toContain(
      "来源构建暂时无法读取",
    );
  };
  const retryPage = async () =>
    fireEvent.click(
      await panel.findByRole("button", { name: "重试本页来源构建" }),
    );

  await panel.findByText(firstRun.revision.oid);
  await failSecondPage();
  expect(panel.queryByText(firstRun.revision.oid)).toBeNull();
  expect(screen.getByRole("link", { name: "打开外部仓库 ↗" })).toBeTruthy();
  await retryPage();
  const row = within(await panel.findByRole("listitem"));
  expect(row.getByText(secondRun.revision.oid)).toBeTruthy();
  expect(
    row.getByRole("link", { name: "查看构建 cir_second" }).getAttribute("href"),
  ).toBe("/workspaces/wrk_main/ci-runs/cir_second");

  fireEvent.click(panel.getByRole("button", { name: "上一页" }));
  await panel.findByText(firstRun.revision.oid);
  await failSecondPage();
  fireEvent.click(panel.getByRole("button", { name: "返回本层首页" }));
  await panel.findByText(firstRun.revision.oid);
  expect(
    panel.getByRole<HTMLButtonElement>("button", { name: "上一页" }).disabled,
  ).toBe(true);

  await failSecondPage();
  await retryPage();
  await screen.findByText("当前代码库不可读取，请检查工作区与访问权限。");
  expect(screen.queryByRole("region", { name: "来源构建" })).toBeNull();
  expect(screen.queryByRole("link", { name: "打开外部仓库 ↗" })).toBeNull();
  expect(screen.queryByText(secondRun.revision.oid)).toBeNull();
  expect(c.read).toHaveBeenCalledOnce();
  expect(c.repositoryComponents).toHaveBeenCalledOnce();
  expect(runs.mock.calls.map(([, , after]) => after)).toEqual([
    undefined,
    "checkout-next",
    "checkout-next",
    undefined,
    "checkout-next",
    undefined,
    "checkout-next",
    "checkout-next",
  ]);
});

it("recovers the related component page without moving the source build list and clears denied access", async () => {
  const c = client();
  const firstRow = {
    id: component.id,
    linkID: "lnk_first",
    target: component,
    canUnlink: false,
  };
  const secondRow = {
    id: "cmp_second",
    linkID: "lnk_second",
    target: { ...component, id: "cmp_second", name: "Second", key: "second" },
    canUnlink: false,
  };
  const first = { items: [firstRow], nextCursor: "component-next" };
  const temporary = new AuthRequestError("组件列表暂时无法读取", {
    status: 503,
  });
  c.repositoryComponents
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockResolvedValueOnce({ items: [secondRow], nextCursor: null })
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockRejectedValueOnce(new AuthRequestError("无权读取", { status: 404 }));
  const sourceRun = {
    id: "cir_first",
    status: "succeeded" as const,
    completedAt: "2026-11-29T00:00:00Z",
    revision: { algorithm: "sha1" as const, oid: "a".repeat(40) },
  };
  const runs = vi
    .spyOn(sourceRuns, "loadRepositoryCIRuns")
    .mockResolvedValueOnce({ items: [sourceRun], nextCursor: "build-next" })
    .mockResolvedValueOnce({
      items: [{ ...sourceRun, id: "cir_second" }],
      nextCursor: null,
    });
  render(
    <RepositoryPage
      {...context(c)}
      isOwner={false}
      repositoryID={repository.id}
    />,
  );
  const panel = within(
    await screen.findByRole("region", { name: "使用此仓库的组件" }),
  );
  const builds = within(screen.getByRole("region", { name: "来源构建" }));
  await builds.findByRole("link", { name: "查看构建 cir_first" });
  fireEvent.click(builds.getByRole("button", { name: "下一页" }));
  await builds.findByRole("link", { name: "查看构建 cir_second" });
  const failSecondPage = async () => {
    fireEvent.click(panel.getByRole("button", { name: "下一页" }));
    await panel.findByText("组件列表暂时无法读取");
  };
  const retry = async () =>
    fireEvent.click(
      await panel.findByRole("button", { name: "重试本页关联组件" }),
    );
  await failSecondPage();
  expect(
    builds.getByRole("link", { name: "查看构建 cir_second" }),
  ).toBeTruthy();
  await retry();
  expect(
    (await panel.findByRole("link", { name: "Second · second" })).getAttribute(
      "href",
    ),
  ).toBe("/workspaces/wrk_main/components/cmp_second");
  expect(runs.mock.calls.map(([, , after]) => after)).toEqual([
    undefined,
    "build-next",
  ]);
  fireEvent.click(panel.getByRole("button", { name: "上一页" }));
  await panel.findByRole("link", { name: "Service · service" });
  await failSecondPage();
  fireEvent.click(panel.getByRole("button", { name: "返回本层首页" }));
  await panel.findByRole("link", { name: "Service · service" });

  await failSecondPage();
  await retry();
  await screen.findByText("当前代码库不可读取，请检查工作区与访问权限。");
  expect(screen.queryByRole("region", { name: "使用此仓库的组件" })).toBeNull();
  expect(screen.queryByRole("region", { name: "来源构建" })).toBeNull();
  expect(c.repositoryComponents.mock.calls.map(([, , after]) => after)).toEqual(
    [
      undefined,
      "component-next",
      "component-next",
      undefined,
      "component-next",
      undefined,
      "component-next",
      "component-next",
    ],
  );
  expect(c.unlink).not.toHaveBeenCalled();
});

it("preserves the exact submitted unlink through a failed read and requires fresh confirmation for a new link", async () => {
  const c = client();
  const row = {
    id: component.id,
    linkID: "lnk_first",
    target: component,
    canUnlink: true,
  };
  c.repositoryComponents.mockResolvedValue({ items: [row], nextCursor: null });
  c.unlink.mockRejectedValueOnce(new AuthRequestError("解除结果未知"));
  vi.spyOn(sourceRuns, "loadRepositoryCIRuns").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  render(<RepositoryPage {...context(c)} repositoryID={repository.id} />);
  const panel = within(
    await screen.findByRole("region", { name: "使用此仓库的组件" }),
  );
  const openUnlink = async () =>
    fireEvent.click(await panel.findByRole("button", { name: "解除关联" }));
  await openUnlink();
  fireEvent.click(panel.getByLabelText("确认解除这一条关联"));
  fireEvent.click(panel.getByRole("button", { name: "确认解除" }));
  await panel.findByText("解除结果未知");

  const refreshWithReplacement = async (linkID: string) => {
    c.repositoryComponents
      .mockRejectedValueOnce(
        new AuthRequestError("组件列表暂时无法读取", { status: 503 }),
      )
      .mockResolvedValue({ items: [{ ...row, linkID }], nextCursor: null });
    fireEvent.click(panel.getByRole("button", { name: "刷新" }));
    await panel.findByText("组件列表暂时无法读取");
    expect(panel.queryByRole("form")).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "重试本页关联组件" }));
    await panel.findByRole("link", { name: "Service · service" });
  };
  await refreshWithReplacement("lnk_second");
  expect(c.unlink).toHaveBeenCalledOnce();
  fireEvent.click(await panel.findByRole("button", { name: "重试原解除请求" }));
  await waitFor(() =>
    expect(panel.queryByRole("button", { name: "重试原解除请求" })).toBeNull(),
  );
  await panel.findByRole("link", { name: "Service · service" });
  expect(c.unlink.mock.calls[1]).toEqual(c.unlink.mock.calls[0]);
  expect(c.unlink.mock.calls[1]![2]).toBe("lnk_first");

  await openUnlink();
  fireEvent.click(panel.getByLabelText("确认解除这一条关联"));
  await refreshWithReplacement("lnk_third");
  expect(panel.queryByRole("button", { name: "确认解除" })).toBeNull();
  expect(c.unlink).toHaveBeenCalledTimes(2);
  await openUnlink();
  expect(
    panel.getByRole<HTMLButtonElement>("button", { name: "确认解除" }).disabled,
  ).toBe(true);
  fireEvent.click(panel.getByLabelText("确认解除这一条关联"));
  fireEvent.click(panel.getByRole("button", { name: "确认解除" }));
  await waitFor(() => expect(c.unlink).toHaveBeenCalledTimes(3));
  expect(c.unlink.mock.calls[2]![2]).toBe("lnk_third");
});

it("rechecks both lists on detail refresh and retries only the original unlink", async () => {
  const c = client(),
    props = context(c);
  const row = {
    id: component.id,
    linkID: "lnk_first",
    target: component,
    canUnlink: true,
  };
  c.repositoryComponents.mockResolvedValue({ items: [row], nextCursor: null });
  c.unlink.mockRejectedValueOnce(new AuthRequestError("解除结果未知"));
  const runs = vi
    .spyOn(sourceRuns, "loadRepositoryCIRuns")
    .mockResolvedValue({ items: [], nextCursor: null });
  render(<RepositoryPage {...props} repositoryID={repository.id} />);
  fireEvent.click(await screen.findByRole("button", { name: "解除关联" }));
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  fireEvent.click(screen.getByRole("button", { name: "确认解除" }));
  await screen.findByText("解除结果未知");
  c.repositoryComponents.mockResolvedValue({
    items: [{ ...row, linkID: "lnk_second" }],
    nextCursor: null,
  });
  fireEvent.click(screen.getByRole("button", { name: "刷新代码库详情" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "重试原解除请求" }),
  );
  await waitFor(() => expect(c.unlink).toHaveBeenCalledTimes(2));
  expect(c.unlink.mock.calls[1]).toEqual(c.unlink.mock.calls[0]);
  expect(c.unlink.mock.calls[1]![2]).toBe("lnk_first");
  expect(runs).toHaveBeenCalledTimes(2);
  fireEvent.click(await screen.findByRole("button", { name: "解除关联" }));
  await screen.findByLabelText("确认解除这一条关联");
  c.repositoryComponents.mockResolvedValue({
    items: [{ ...row, linkID: "lnk_second", canUnlink: false }],
    nextCursor: null,
  });
  fireEvent.click(screen.getByRole("button", { name: "刷新代码库详情" }));
  await screen.findByRole("link", { name: "Service · service" });
  expect(screen.queryByRole("button", { name: "确认解除" })).toBeNull();
});

function detail(side: "component" | "repository" = "component") {
  const c = client();
  const props = context(c);
  const empty = { items: [], nextCursor: null };
  vi.spyOn(deliveryConfigurationClient, "read").mockResolvedValue(component);
  vi.spyOn(ciRunTraceClient, "candidates").mockResolvedValue(empty);
  vi.spyOn(ticketComponentClient, "tickets").mockResolvedValue(empty);
  vi.spyOn(sourceRuns, "loadRepositoryCIRuns").mockResolvedValue(empty);
  const links =
    side === "repository" ? c.repositoryComponents : c.componentRepositories;
  const target = side === "repository" ? component : repository;
  const row = { id: target.id, target, linkID: "lnk_main", canUnlink: true };
  links.mockResolvedValue({ items: [row], nextCursor: null });
  const draw = (owner = true) =>
    side === "repository" ? (
      <RepositoryPage {...props} isOwner={owner} repositoryID={repository.id} />
    ) : (
      <ComponentPage
        {...props}
        isOwner={owner}
        componentID={component.id}
        userID="usr_main"
      />
    );
  return { c, draw, links, row };
}
async function selectRepository() {
  fireEvent.change(await screen.findByLabelText("选择代码库"), {
    target: { value: repository.id },
  });
  fireEvent.click(screen.getByLabelText("确认关联这两个对象"));
}

it.each([403, 404])(
  "clears the component and old selection when repository candidates return %i",
  async (status) => {
    const { c, draw } = detail();
    c.list
      .mockResolvedValueOnce({ items: [repository], nextCursor: "next" })
      .mockRejectedValueOnce(new AuthRequestError("拒绝读取", { status }));
    render(draw());
    await selectRepository();
    const form = within(screen.getByRole("form", { name: "关联已有代码库" }));
    fireEvent.click(form.getByRole("button", { name: "下一页" }));
    await screen.findByText(/当前组件不可读取/);
    expect(document.body.textContent).not.toMatch(
      /Source|Service|确认关联|cmp_service|组件构建/,
    );
    fireEvent.click(screen.getByRole("button", { name: "重新读取组件" }));
    expect(
      (await screen.findByLabelText<HTMLSelectElement>("选择代码库")).value,
    ).toBe("");
    expect(c.link).not.toHaveBeenCalled();
  },
);

it("rechecks candidates on persisted return before allowing a pending retry", async () => {
  const { c, draw } = detail();
  c.link.mockRejectedValueOnce(new AuthRequestError("回执未知"));
  render(draw());
  await selectRepository();
  fireEvent.click(screen.getByRole("button", { name: "确认关联" }));
  await screen.findByText("回执未知");
  let reject!: (error: Error) => void;
  c.list.mockImplementationOnce(
    () =>
      new Promise((_, no) => {
        reject = no;
      }),
  );
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  await screen.findByText("正在加载候选仓库…");
  expect(
    screen.getByRole<HTMLButtonElement>("button", { name: "重试原关联请求" })
      .disabled,
  ).toBe(true);
  await act(async () => reject(new AuthRequestError("失权", { status: 404 })));
  await screen.findByText(/当前组件不可读取/);
  expect(screen.queryByText("重试原关联请求")).toBeNull();
  expect(c.link).toHaveBeenCalledOnce();
});

it.each(["component", "repository"] as const)(
  "forgets a checked %s removal when the same link loses permission",
  async (side) => {
    const { links, draw, row, c } = detail(side);
    render(draw());
    fireEvent.click(await screen.findByRole("button", { name: "解除关联" }));
    fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
    links.mockResolvedValueOnce({
      items: [{ ...row, canUnlink: false }],
      nextCursor: null,
    });
    const panel = within(
      screen.getByRole("region", {
        name: side === "component" ? "组件代码库" : "使用此仓库的组件",
      }),
    );
    const refresh = () =>
      fireEvent.click(panel.getAllByRole("button", { name: "刷新" })[0]!);
    refresh();
    await panel.findByRole("link");
    expect(panel.queryByLabelText("确认解除这一条关联")).toBeNull();
    refresh();
    await panel.findByRole("link");
    expect(panel.queryByLabelText("确认解除这一条关联")).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "解除关联" }));
    expect(
      panel.getByRole<HTMLButtonElement>("button", { name: "确认解除" })
        .disabled,
    ).toBe(true);
    expect(c.unlink).not.toHaveBeenCalled();
  },
);

it.each(["component", "repository"] as const)(
  "honors a later session downgrade on %s despite older owner capabilities",
  async (side) => {
    const { draw } = detail(side);
    const result = render(draw());
    if (side === "component") await selectRepository();
    fireEvent.click(await screen.findByRole("button", { name: "解除关联" }));
    fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
    result.rerender(draw(false));
    expect(screen.queryByText("解除关联")).toBeNull();
    expect(screen.queryByText("确认解除")).toBeNull();
    expect(screen.queryByText("确认关联")).toBeNull();
    result.rerender(draw(true));
    expect(screen.queryByLabelText("确认解除这一条关联")).toBeNull();
    if (side === "component")
      expect(
        (await screen.findByLabelText<HTMLSelectElement>("选择代码库")).value,
      ).toBe("");
  },
);

const otherRepository = { ...repository, id: "rep_other", externalID: "456" };
const otherProvider = {
  ...repository,
  id: "rep_gitlab",
  provider: "gitlab" as const,
};
const otherComponent = { ...component, id: "cmp_billing", key: "billing" };
const repositoryLabel = "Source · gitea · https://git.example.test · 123";
const otherLabel = "Source · gitea · https://git.example.test · 456";
function association<T extends { id: string }>(target: T) {
  return { id: target.id, linkID: "lnk_" + target.id, target, canUnlink: true };
}

it("distinguishes same-name repository links in the directory by accessible name", async () => {
  const c = client();
  c.list.mockResolvedValue({
    items: [repository, otherRepository],
    nextCursor: null,
  });
  render(<RepositoryBrowser {...context(c)} />);
  for (const [label, id] of [
    [repositoryLabel, repository.id],
    [otherLabel, otherRepository.id],
  ] as const) {
    const link = await screen.findByRole("link", { name: label });
    expect(link.getAttribute("href")).toBe(
      "/workspaces/wrk_main/repositories/" + id,
    );
  }
});

it("identifies both ends of the component link and removal, including a provider-only difference", async () => {
  const { c, draw } = detail();
  c.componentRepositories.mockResolvedValue({
    items: [association(repository), association(otherRepository)],
    nextCursor: null,
  });
  c.list.mockResolvedValue({
    items: [repository, otherProvider],
    nextCursor: null,
  });
  render(draw());
  const label = "Source · gitlab · https://git.example.test · 123";
  const option = await screen.findByRole("option", { name: label });
  expect(option.getAttribute("value")).toBe(otherProvider.id);
  expect(
    screen.getByRole("option", { name: repositoryLabel }).getAttribute("value"),
  ).toBe(repository.id);
  fireEvent.change(screen.getByLabelText("选择代码库"), {
    target: { value: otherProvider.id },
  });
  const form = screen.getByRole("form", { name: "关联已有代码库" });
  expect(form.querySelector("p")?.textContent).toContain("Service · service");
  expect(form.querySelector("p")?.textContent).toContain(label);
  const link = screen.getByRole("link", { name: otherLabel });
  expect(link.getAttribute("href")).toBe(
    "/workspaces/wrk_main/repositories/rep_other",
  );
  fireEvent.click(
    within(link.closest("li")!).getByRole("button", { name: "解除关联" }),
  );
  const removal = screen.getByRole("form", { name: /解除.*Service · service/ });
  expect(removal.textContent).toContain(otherLabel);
  expect(removal.textContent).toContain("Service · service");
  expect(c.link).not.toHaveBeenCalled();
  expect(c.unlink).not.toHaveBeenCalled();
});

it("routes to distinct same-name components and confirms the exact reverse mapping", async () => {
  const { c, draw } = detail("repository");
  c.repositoryComponents.mockResolvedValue({
    items: [association(component), association(otherComponent)],
    nextCursor: null,
  });
  render(draw());
  const billing = await screen.findByRole("link", {
    name: "Service · billing",
  });
  expect(billing.getAttribute("href")).toBe(
    "/workspaces/wrk_main/components/cmp_billing",
  );
  expect(
    screen
      .getByRole("link", { name: "Service · service" })
      .getAttribute("href"),
  ).toBe("/workspaces/wrk_main/components/cmp_service");
  expect(
    screen.getByRole("link", { name: "返回工作台" }).getAttribute("href"),
  ).toBe("/");
  fireEvent.click(
    within(billing.closest("li")!).getByRole("button", { name: "解除关联" }),
  );
  const form = screen.getByRole("form", { name: /解除.*Service · billing/ });
  expect(form.textContent).toContain(repositoryLabel);
  expect(form.textContent).toContain("Service · billing");
  expect(c.unlink).not.toHaveBeenCalled();
});

it("freezes an uncertain link through candidate failure and retries only after a successful read", async () => {
  const { c, draw } = detail();
  c.link.mockRejectedValueOnce(new AuthRequestError("回执未知"));
  render(draw());
  await selectRepository();
  fireEvent.click(screen.getByRole("button", { name: "确认关联" }));
  await screen.findByText("回执未知");
  const input = structuredClone(c.link.mock.calls[0]);
  c.list.mockRejectedValueOnce(
    new AuthRequestError("临时失败", { status: 503 }),
  );
  fireEvent.focus(window);
  const reread = await screen.findByRole("button", {
    name: "重试本页候选仓库",
  });
  const retry = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: "重试原关联请求" });
  expect(retry().disabled).toBe(true);
  fireEvent.click(reread);
  await waitFor(() => expect(retry().disabled).toBe(false));
  expect(c.link).toHaveBeenCalledOnce();
  fireEvent.click(retry());
  await waitFor(() => expect(c.link.mock.calls).toEqual([input, input]));
});

it("clears an unsent confirmation when a different candidate page replaces the selection", async () => {
  const { c, draw } = detail();
  c.list
    .mockResolvedValueOnce({ items: [repository], nextCursor: "next" })
    .mockResolvedValueOnce({ items: [otherRepository], nextCursor: null });
  render(draw());
  await selectRepository();
  const form = within(screen.getByRole("form", { name: "关联已有代码库" }));
  fireEvent.click(form.getByRole("button", { name: "下一页" }));
  await form.findByRole("option", { name: otherLabel });
  expect(form.queryByRole("checkbox")).toBeNull();
  fireEvent.click(form.getByRole("button", { name: "上一页" }));
  await form.findByRole("option", { name: repositoryLabel });
  expect(form.getByLabelText<HTMLSelectElement>("选择代码库").value).toBe("");
  expect(c.link).not.toHaveBeenCalled();
});

it("rechecks independent component lists on retrying a failed parent read without losing the pending repository request", async () => {
  const { c, draw } = detail();
  const tickets = vi.mocked(ticketComponentClient.tickets);
  const builds = vi.mocked(ciRunTraceClient.candidates);
  tickets.mockResolvedValue({
    items: [
      {
        id: "tkt_prior",
        linkID: "lnk_prior",
        target: {
          id: "tkt_prior",
          title: "Old project ticket",
          projectID: "prj_prior",
          status: "open",
        },
        canUnlink: false,
      },
    ],
    nextCursor: null,
  });
  c.link.mockRejectedValueOnce(new AuthRequestError("回执未知"));
  render(draw());
  await screen.findByRole("link", {
    name: "Old project ticket · tkt_prior · prj_prior",
  });
  await selectRepository();
  fireEvent.click(screen.getByRole("button", { name: "确认关联" }));
  await screen.findByText("回执未知");
  const request = structuredClone(c.link.mock.calls[0]);
  vi.mocked(deliveryConfigurationClient.read).mockRejectedValueOnce(
    new AuthRequestError("暂不可用", { status: 503 }),
  );
  fireEvent.focus(window);
  await screen.findByRole("alert");
  expect(tickets).toHaveBeenCalledTimes(2);
  expect(
    screen.queryByRole("link", {
      name: "Old project ticket · tkt_prior · prj_prior",
    }),
  ).toBeNull();
  let finish!: (page: { items: never[]; nextCursor: null }) => void;
  tickets.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  fireEvent.click(screen.getByRole("button", { name: "刷新对象配置" }));
  const retry = await screen.findByRole("button", { name: "重试原关联请求" });
  expect(
    screen.queryByRole("link", {
      name: "Old project ticket · tkt_prior · prj_prior",
    }),
  ).toBeNull();
  expect(tickets).toHaveBeenCalledTimes(3);
  expect(builds).toHaveBeenCalledTimes(3);
  await act(async () => finish({ items: [], nextCursor: null }));
  await screen.findByText("暂无可读的关联事项。");
  expect(screen.queryByText(/Old project ticket/)).toBeNull();
  fireEvent.click(retry);
  await waitFor(() => expect(c.link.mock.calls).toEqual([request, request]));
});
