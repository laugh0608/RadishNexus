import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RepositoryPage } from "./RepositoryPage";
import * as sourceRuns from "./repository-ci-runs-api";
import { AuthRequestError } from "../auth/api";
import {
  ComponentRepositories,
  RepositoryBrowser,
} from "./RepositoryConfigurationPanel";
import type { RepositoryObject } from "./repository-configuration-api";
import type { DeliveryObject } from "./delivery-configuration-api";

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
it("retains a confirmed link request across focus refresh and retries its exact operation", async () => {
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
  fireEvent.focus(window);
  await waitFor(() => expect(c.componentRepositories).toHaveBeenCalledTimes(2));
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
it("retains the exact removed generation even if refresh shows a new relation", async () => {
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
    (await screen.findByRole("link", { name: "Source · gitea" })).getAttribute(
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
  fireEvent.focus(window);
  await waitFor(() => expect(c.componentRepositories).toHaveBeenCalledTimes(2));
  fireEvent.click(
    await screen.findByRole("button", { name: "重试原解除请求" }),
  );
  await waitFor(() => expect(c.unlink).toHaveBeenCalledTimes(2));
  expect(c.unlink.mock.calls[1]).toEqual(c.unlink.mock.calls[0]);
  expect(c.unlink.mock.calls[1]![2]).toBe("lnk_first");
});
it("opens the created repository only after an exact retry confirms the mapping", async () => {
  const c = client();
  c.create.mockRejectedValueOnce(new AuthRequestError("创建结果未知"));
  const props = context(c);
  render(<RepositoryBrowser {...props} />);
  expect(
    (await screen.findByRole("link", { name: "Source" })).getAttribute("href"),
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
