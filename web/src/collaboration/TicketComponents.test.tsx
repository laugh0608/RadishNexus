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
import { ComponentPage } from "../workspace/ComponentPage";
import {
  deliveryConfigurationClient,
  type DeliveryObject,
} from "../workspace/delivery-configuration-api";
import {
  repositoryConfigurationClient,
  type RepositoryObject,
} from "../workspace/repository-configuration-api";
import { useAction } from "../workspace/configuration-hooks";
import {
  ComponentTickets,
  TicketComponents as TicketPanel,
  type TicketComponentTarget,
} from "./TicketComponents";
import { ticketComponentClient } from "./ticket-component-api";

const component: DeliveryObject = {
  id: "cmp_service",
  kind: "component",
  key: "service",
  name: "Service",
  category: "service",
  status: "active",
  ownerTeamID: "tem_main",
  canManage: false,
  canGrant: false,
  canRevoke: false,
  canLinkRepository: false,
};
const link = {
  id: component.id,
  linkID: "lnk_first",
  target: component,
  canUnlink: true,
};
const ticket = {
  id: "tkt_work",
  linkID: "lnk_first",
  target: {
    id: "tkt_work",
    title: "Private work",
    projectID: "prj_main",
    status: "open" as const,
  },
  canUnlink: true,
};
function client() {
  return {
    components: vi
      .fn()
      .mockResolvedValue({ items: [link], nextCursor: null, canLink: true }),
    tickets: vi.fn().mockResolvedValue({
      items: [ticket],
      nextCursor: null,
    }),
    link: vi.fn().mockResolvedValue("lnk_first"),
    unlink: vi.fn().mockResolvedValue("lnk_first"),
  };
}
function context(c = client()) {
  vi.spyOn(deliveryConfigurationClient, "list").mockResolvedValue({
    items: [
      component,
      { ...component, id: "cmp_retired", name: "Retired", status: "retired" },
    ],
    nextCursor: null,
  });
  return {
    workspaceID: "wrk_main",
    ticketID: "tkt_work",
    ticketTitle: "Work",
    projectID: "prj_main",
    client: c,
    onSessionExpired: vi.fn(),
    onChanged: vi.fn(),
    onUnavailable: vi.fn(),
  };
}
function TicketComponents(props: ReturnType<typeof context>) {
  const action = useAction<TicketComponentTarget>(
    props.onSessionExpired,
    props.onUnavailable,
    props.onChanged,
  );
  return <TicketPanel {...props} action={action} onReadOnly={action.clear} />;
}
afterEach(() => vi.restoreAllMocks());
it("uses stable Component links, excludes retired choices and retries the exact link across a failed read", async () => {
  const c = client(),
    props = context(c);
  c.link.mockRejectedValueOnce(new AuthRequestError("结果未知"));
  render(<TicketComponents {...props} />);
  expect(
    (
      await screen.findByRole("link", { name: "Service · service" })
    ).getAttribute("href"),
  ).toBe("/workspaces/wrk_main/components/cmp_service");
  expect(
    (
      (await screen.findByRole("option", {
        name: "Retired · service · retired",
      })) as HTMLOptionElement
    ).disabled,
  ).toBe(true);
  fireEvent.change(screen.getByLabelText("选择组件"), {
    target: { value: component.id },
  });
  expect(
    (screen.getByRole("button", { name: "确认关联组件" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByLabelText("确认关联这两个对象"));
  fireEvent.click(screen.getByRole("button", { name: "确认关联组件" }));
  await screen.findByText("结果未知");
  expect(screen.getByLabelText("选择组件").closest("fieldset")!.disabled).toBe(
    true,
  );
  c.components.mockRejectedValueOnce(
    new AuthRequestError("列表暂时不可读取", { status: 503 }),
  );
  fireEvent.focus(window);
  await screen.findByText("列表暂时不可读取");
  expect(screen.queryByRole("form", { name: "关联组件" })).toBeNull();
  expect(screen.queryByRole("button", { name: "返回本层首页" })).toBeNull();
  expect(c.link).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "重试本页关联组件" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "重试原关联请求" }),
  );
  await waitFor(() => expect(c.link).toHaveBeenCalledTimes(2));
  expect(c.link.mock.calls[1]).toEqual(c.link.mock.calls[0]);
  expect(c.link.mock.calls[0]![2]).toMatchObject({
    component_id: component.id,
    confirmed: true,
  });
  expect(props.onChanged).toHaveBeenCalledOnce();
});
it("holds the original submitted unlink through a read failure and a reconnected generation", async () => {
  const c = client();
  c.unlink.mockRejectedValueOnce(new AuthRequestError("解除结果未知"));
  render(<TicketComponents {...context(c)} />);
  fireEvent.click(
    await screen.findByRole("button", {
      name: "解除组件关联 Service · service",
    }),
  );
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  fireEvent.click(screen.getByRole("button", { name: "确认解除" }));
  await screen.findByText("解除结果未知");
  c.components.mockRejectedValueOnce(
    new AuthRequestError("列表暂时不可读取", { status: 503 }),
  );
  c.components.mockResolvedValue({
    items: [{ ...link, linkID: "lnk_second" }],
    nextCursor: null,
    canLink: true,
  });
  fireEvent.focus(window);
  await screen.findByText("列表暂时不可读取");
  expect(screen.queryByRole("form", { name: "解除事项与组件关联" })).toBeNull();
  expect(c.unlink).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "重试本页关联组件" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "重试原解除请求" }),
  );
  await waitFor(() => expect(c.unlink).toHaveBeenCalledTimes(2));
  expect(c.unlink.mock.calls[1]).toEqual(c.unlink.mock.calls[0]);
  expect(c.unlink.mock.calls[1]![2]).toBe("lnk_first");
});
it("requires a new confirmation for an unsubmitted replacement link on the Ticket", async () => {
  const c = client();
  render(<TicketComponents {...context(c)} />);
  fireEvent.click(
    await screen.findByRole("button", {
      name: "解除组件关联 Service · service",
    }),
  );
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  c.components.mockResolvedValue({
    items: [{ ...link, linkID: "lnk_second" }],
    nextCursor: null,
    canLink: true,
  });
  fireEvent.focus(window);
  await screen.findByRole("link", { name: "Service · service" });
  expect(screen.queryByRole("form", { name: "解除事项与组件关联" })).toBeNull();
  expect(c.unlink).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "解除组件关联 Service · service" }),
  );
  const submit = screen.getByRole("button", {
    name: "确认解除",
  }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  fireEvent.click(submit);
  await waitFor(() => expect(c.unlink).toHaveBeenCalledOnce());
  expect(c.unlink.mock.calls[0]![2]).toBe("lnk_second");
});
it("closes write forms after losing contribute access while retaining readable context", async () => {
  const c = client();
  render(<TicketComponents {...context(c)} />);
  fireEvent.change(await screen.findByLabelText("选择组件"), {
    target: { value: component.id },
  });
  c.components.mockResolvedValue({
    items: [{ ...link, canUnlink: false }],
    nextCursor: null,
    canLink: false,
  });
  fireEvent.focus(window);
  await waitFor(() =>
    expect(screen.queryByRole("form", { name: "关联组件" })).toBeNull(),
  );
  expect(screen.getByRole("link", { name: "Service · service" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^解除组件关联/ })).toBeNull();
});
it("clears inaccessible reverse targets including a pending unlink form", async () => {
  const c = client(),
    props = context(c);
  render(<ComponentTickets {...props} component={component} />);
  fireEvent.click(
    await screen.findByRole("button", {
      name: "解除事项关联 Private work · tkt_work · prj_main",
    }),
  );
  expect(screen.getByRole("form")).toBeTruthy();
  c.tickets.mockResolvedValue({ items: [], nextCursor: null });
  c.components.mockRejectedValue(
    new AuthRequestError("不可读取", { status: 404 }),
  );
  fireEvent.focus(window);
  await waitFor(() => expect(screen.queryByText(/Private work/)).toBeNull());
  expect(screen.queryByRole("form")).toBeNull();
});
it("retains the exact submitted reverse unlink across list failures and checks current Ticket access", async () => {
  const c = client();
  const temporary = new AuthRequestError("读取暂时失败", { status: 503 });
  c.unlink.mockRejectedValueOnce(new AuthRequestError("解除结果未知"));
  render(<ComponentTickets {...context(c)} component={component} />);
  fireEvent.click(
    await screen.findByRole("button", {
      name: "解除事项关联 Private work · tkt_work · prj_main",
    }),
  );
  const form = within(screen.getByRole("form"));
  expect(
    (form.getByRole("button", { name: "确认解除" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(form.getByLabelText("确认解除这一条关联"));
  fireEvent.click(form.getByRole("button", { name: "确认解除" }));
  await form.findByText("解除结果未知");

  c.tickets.mockRejectedValueOnce(temporary);
  c.tickets.mockResolvedValue({ items: [], nextCursor: null });
  c.components.mockRejectedValueOnce(temporary);
  c.components.mockResolvedValue({
    items: [],
    canLink: true,
    nextCursor: null,
  });
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  await screen.findByText("读取暂时失败");
  expect(screen.queryByRole("form")).toBeNull();
  expect(screen.queryByText(/Private work/)).toBeNull();
  expect(screen.queryByRole("button", { name: "返回本层首页" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重试本页关联事项" }));
  await screen.findByText("读取暂时失败");
  expect(screen.queryByRole("form")).toBeNull();
  expect(c.unlink).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "重试核对事项权限" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "重试原解除请求" }),
  );
  await waitFor(() => expect(c.unlink).toHaveBeenCalledTimes(2));
  expect(c.unlink.mock.calls[1]).toEqual(c.unlink.mock.calls[0]);
  expect(c.unlink.mock.calls[1]![2]).toBe("lnk_first");
});
it("requires fresh confirmation for a replacement reverse link and discards a request after write access is lost", async () => {
  const c = client();
  const replacement = { ...ticket, linkID: "lnk_replacement" };
  c.unlink.mockRejectedValueOnce(new AuthRequestError("解除结果未知"));
  render(<ComponentTickets {...context(c)} component={component} />);
  fireEvent.click(
    await screen.findByRole("button", {
      name: "解除事项关联 Private work · tkt_work · prj_main",
    }),
  );
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  c.tickets.mockResolvedValue({ items: [replacement], nextCursor: null });
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  await screen.findByRole("link", {
    name: "Private work · tkt_work · prj_main",
  });
  expect(screen.queryByRole("form")).toBeNull();
  expect(c.unlink).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", {
      name: "解除事项关联 Private work · tkt_work · prj_main",
    }),
  );
  expect(
    (screen.getByRole("button", { name: "确认解除" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  fireEvent.click(screen.getByRole("button", { name: "确认解除" }));
  await screen.findByText("解除结果未知");
  expect(c.unlink.mock.calls[0]![2]).toBe(replacement.linkID);

  c.tickets.mockResolvedValue({
    items: [{ ...replacement, canUnlink: false }],
    nextCursor: null,
  });
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  await screen.findByRole("link", {
    name: "Private work · tkt_work · prj_main",
  });
  expect(screen.queryByRole("form")).toBeNull();
  expect(screen.queryByRole("button", { name: /^解除事项关联/ })).toBeNull();
  c.tickets.mockResolvedValue({ items: [replacement], nextCursor: null });
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  fireEvent.click(
    await screen.findByRole("button", {
      name: "解除事项关联 Private work · tkt_work · prj_main",
    }),
  );
  expect(screen.queryByRole("button", { name: "重试原解除请求" })).toBeNull();
  expect(c.unlink).toHaveBeenCalledOnce();
});
it("clears the pending reverse unlink when its absent Ticket is no longer readable", async () => {
  const c = client();
  const props = context(c);
  c.unlink.mockRejectedValueOnce(new AuthRequestError("解除结果未知"));
  render(<ComponentTickets {...props} component={component} />);
  fireEvent.click(
    await screen.findByRole("button", {
      name: "解除事项关联 Private work · tkt_work · prj_main",
    }),
  );
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  fireEvent.click(screen.getByRole("button", { name: "确认解除" }));
  await screen.findByText("解除结果未知");
  c.tickets.mockResolvedValue({ items: [], nextCursor: null });
  c.components.mockRejectedValue(
    new AuthRequestError("事项不可读取", { status: 404 }),
  );
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  await waitFor(() => expect(c.tickets).toHaveBeenCalledTimes(3));
  expect(screen.queryByText(/Private work/)).toBeNull();
  expect(screen.queryByRole("form")).toBeNull();
  expect(props.onUnavailable).not.toHaveBeenCalled();
  expect(c.unlink).toHaveBeenCalledOnce();
});
it("recovers the component Ticket page independently and clears the component if retry loses read access", async () => {
  vi.spyOn(deliveryConfigurationClient, "read").mockResolvedValue(component);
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
  const repository: RepositoryObject = {
    id: "rep_first",
    kind: "repository",
    name: "First Repository",
    provider: "gitea",
    providerOrigin: "https://source.example.test",
    externalID: "first",
    webURL: "https://source.example.test/test/first",
    defaultBranch: "main",
  };
  const repositories = vi
    .spyOn(repositoryConfigurationClient, "componentRepositories")
    .mockResolvedValueOnce({
      items: [
        {
          id: repository.id,
          linkID: "lnk_repo_first",
          target: repository,
          canUnlink: false,
        },
      ],
      nextCursor: "repository-next",
    })
    .mockResolvedValueOnce({
      items: [
        {
          id: "rep_second",
          linkID: "lnk_repo_second",
          target: {
            ...repository,
            id: "rep_second",
            name: "Second Repository",
          },
          canUnlink: false,
        },
      ],
      nextCursor: null,
    });
  const first = { items: [ticket], nextCursor: "ticket-next" };
  const second = {
    items: [
      {
        ...ticket,
        id: "tkt_second",
        linkID: "lnk_second",
        target: { ...ticket.target, id: "tkt_second", title: "Second Ticket" },
      },
    ],
    nextCursor: null,
  };
  const temporary = new AuthRequestError("事项暂时无法读取", { status: 503 });
  const tickets = vi
    .spyOn(ticketComponentClient, "tickets")
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockResolvedValueOnce(second)
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(temporary)
    .mockRejectedValueOnce(new AuthRequestError("无权读取", { status: 404 }));
  render(
    <ComponentPage
      workspaceID="wrk_main"
      workspaceName="Fixture Workspace"
      componentID={component.id}
      userID="usr_reader"
      isOwner={false}
      onSessionExpired={vi.fn()}
    />,
  );
  const panel = within(
    await screen.findByRole("region", { name: "涉及此组件的事项" }),
  );
  const builds = within(screen.getByRole("region", { name: "组件构建" }));
  const repos = within(screen.getByRole("region", { name: "组件代码库" }));
  await builds.findByRole("link", { name: "cir_first" });
  await repos.findByRole("link", { name: /^First Repository/ });
  fireEvent.click(builds.getByRole("button", { name: "下一页" }));
  fireEvent.click(repos.getByRole("button", { name: "下一页" }));
  await builds.findByRole("link", { name: "cir_second" });
  await repos.findByRole("link", { name: /^Second Repository/ });
  const fail = async () => {
    await panel.findByRole("link", {
      name: "Private work · tkt_work · prj_main",
    });
    fireEvent.click(panel.getByRole("button", { name: "下一页" }));
    await panel.findByText("事项暂时无法读取");
    expect(panel.queryByRole("link")).toBeNull();
  };
  const retry = () =>
    fireEvent.click(panel.getByRole("button", { name: "重试本页关联事项" }));

  await fail();
  retry();
  await panel.findByRole("link", {
    name: "Second Ticket · tkt_second · prj_main",
  });
  fireEvent.click(panel.getByRole("button", { name: "上一页" }));
  await fail();
  fireEvent.click(panel.getByRole("button", { name: "返回本层首页" }));
  await panel.findByRole("link", {
    name: "Private work · tkt_work · prj_main",
  });
  expect(builds.getByRole("link", { name: "cir_second" })).toBeTruthy();
  expect(repos.getByRole("link", { name: /^Second Repository/ })).toBeTruthy();
  expect(runs.mock.calls.map(([, , after]) => after)).toEqual([
    undefined,
    "build-next",
  ]);
  expect(repositories.mock.calls.map(([, , after]) => after)).toEqual([
    undefined,
    "repository-next",
  ]);

  await fail();
  retry();
  await screen.findByText("当前组件不可读取，请检查工作区与访问权限。");
  for (const name of ["涉及此组件的事项", "组件构建", "组件代码库"])
    expect(screen.queryByRole("region", { name })).toBeNull();
  expect(tickets.mock.calls.map(([, , after]) => after)).toEqual([
    undefined,
    "ticket-next",
    "ticket-next",
    undefined,
    "ticket-next",
    undefined,
    "ticket-next",
    "ticket-next",
  ]);
});
it("notifies the parent on lost Ticket read access and ignores responses after unmount", async () => {
  const c = client(),
    props = context(c);
  const ui = render(<TicketComponents {...props} />);
  await screen.findByLabelText("选择组件");
  c.components.mockRejectedValueOnce(
    new AuthRequestError("不可读取", { status: 404 }),
  );
  fireEvent.focus(window);
  await waitFor(() => expect(props.onUnavailable).toHaveBeenCalled());
  expect(screen.queryByRole("link")).toBeNull();
  let resolve!: (value: unknown) => void;
  c.components.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  fireEvent.focus(window);
  const signal = c.components.mock.calls.at(-1)![3] as AbortSignal;
  ui.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () =>
    resolve({ items: [link], canLink: true, nextCursor: null }),
  );
  expect(screen.queryByText("Service")).toBeNull();
});

const other = {
  ...ticket,
  id: "tkt_other",
  linkID: "lnk_other",
  target: {
    ...ticket.target,
    id: "tkt_other",
    projectID: "prj_other",
    title: "Other work",
  },
};
function renderReverse() {
  const c = client();
  c.tickets.mockResolvedValue({ items: [ticket, other], nextCursor: null });
  render(<ComponentTickets {...context(c)} component={component} />);
  return c;
}
it("discards a checked but unsent unlink when a Project disappears, even if the same link returns", async () => {
  const c = renderReverse();
  fireEvent.click(
    (await screen.findAllByRole("button", { name: /^解除事项关联/ }))[0],
  );
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  c.tickets.mockResolvedValueOnce({ items: [other], nextCursor: null });
  fireEvent.focus(window);
  await screen.findByRole("link", { name: /Other work/ });
  expect(screen.queryByText(/Private work/)).toBeNull();
  expect(screen.queryByRole("form")).toBeNull();
  fireEvent.focus(window);
  await screen.findByRole("link", { name: /Private work/ });
  expect(screen.queryByRole("form")).toBeNull();
  fireEvent.click(screen.getAllByRole("button", { name: /^解除事项关联/ })[0]);
  expect(screen.getByLabelText("确认解除这一条关联")).toHaveProperty(
    "checked",
    false,
  );
  expect(c.unlink).not.toHaveBeenCalled();
});
it("keeps the reverse command locked through an in-flight read, lost receipt and a refused CSRF check", async () => {
  const c = renderReverse();
  let reject!: (error: Error) => void;
  c.unlink
    .mockImplementationOnce(
      () =>
        new Promise((_, fail) => {
          reject = fail;
        }),
    )
    .mockRejectedValueOnce(
      new AuthRequestError("校验失败", { status: 403, code: "csrf_failed" }),
    );
  const buttons = () =>
    screen.getAllByRole("button", { name: /^解除事项关联/ });
  await screen.findByRole("link", { name: /Private work/ });
  fireEvent.click(buttons()[0]);
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  fireEvent.click(screen.getByRole("button", { name: "确认解除" }));
  expect(buttons()[1]).toHaveProperty("disabled", true);
  fireEvent.click(buttons()[1]);
  fireEvent.focus(window);
  await screen.findByRole("link", { name: /Other work/ });
  await act(async () => reject(new AuthRequestError("解除结果未知")));
  await screen.findByText("解除结果未知");
  expect(buttons()[1]).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "重试原解除请求" }));
  await screen.findByText(/安全校验失败/);
  expect(c.unlink).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "重试原解除请求" }));
  await waitFor(() => expect(c.unlink).toHaveBeenCalledTimes(3));
  expect(c.unlink.mock.calls).toEqual(Array(3).fill(c.unlink.mock.calls[0]));
  expect(c.unlink.mock.calls[0].slice(0, 3)).toEqual([
    "wrk_main",
    ticket.id,
    ticket.linkID,
  ]);
});

const secondComponent = { ...component, id: "cmp_alt", key: "alternate" };
it("identifies same-name candidates in the confirmation and freezes the selected key", async () => {
  const c = client(),
    props = context(c);
  c.components.mockResolvedValue({
    items: [],
    nextCursor: null,
    canLink: true,
  });
  c.link.mockRejectedValueOnce(new AuthRequestError("提交结果未知"));
  vi.mocked(deliveryConfigurationClient.list).mockResolvedValue({
    items: [component, secondComponent],
    nextCursor: null,
  });
  render(<TicketComponents {...props} />);
  const select = await screen.findByLabelText("选择组件");
  fireEvent.change(select, { target: { value: component.id } });
  expect(screen.getByText(/将事项/).textContent).toContain("Work · tkt_work");
  expect(screen.getByText(/将事项/).textContent).toContain("Service · service");
  fireEvent.click(screen.getByLabelText("确认关联这两个对象"));
  fireEvent.change(select, { target: { value: secondComponent.id } });
  expect(screen.getByLabelText("确认关联这两个对象")).toHaveProperty(
    "checked",
    false,
  );
  fireEvent.click(screen.getByLabelText("确认关联这两个对象"));
  fireEvent.click(screen.getByRole("button", { name: "确认关联组件" }));
  await screen.findByText("提交结果未知");
  expect(screen.getByText(/将事项/).textContent).toContain(
    "Service · alternate",
  );
  expect(c.link.mock.calls[0][2].component_id).toBe(secondComponent.id);
});
it.each([true, false])(
  "distinguishes identical titles and names in both links and unlink confirmations, reverse=%s",
  async (reverse) => {
    const c = client(),
      props = context(c);
    const twin = { ...other, target: { ...ticket.target, id: other.id } };
    c.tickets.mockResolvedValue({ items: [ticket, twin], nextCursor: null });
    c.components.mockResolvedValue({
      items: [
        link,
        {
          ...link,
          id: secondComponent.id,
          target: secondComponent,
          linkID: other.linkID,
        },
      ],
      nextCursor: null,
      canLink: true,
    });
    render(
      reverse ? (
        <ComponentTickets {...props} component={component} />
      ) : (
        <TicketComponents {...props} />
      ),
    );
    const paths = reverse
      ? ["tickets/tkt_work", "tickets/tkt_other"]
      : ["components/cmp_service", "components/cmp_alt"];
    const labels = reverse
      ? [
          "Private work · tkt_work · prj_main",
          "Private work · tkt_other · prj_main",
        ]
      : ["Service · service", "Service · alternate"];
    const button = reverse ? "解除事项关联" : "解除组件关联";
    for (const [n, label] of labels.entries()) {
      const a = await screen.findByRole("link", { name: label });
      expect(a.getAttribute("href")).toBe("/workspaces/wrk_main/" + paths[n]);
      const remove = screen.getByRole("button", { name: button + " " + label });
      fireEvent.click(remove);
      const form = screen.getByRole("form", { name: "解除事项与组件关联" });
      expect(form.textContent).toContain(label);
      expect(form.textContent).toContain(
        reverse ? "Service · service" : "Work · tkt_work",
      );
      expect(within(form).getByLabelText("确认解除这一条关联")).toHaveProperty(
        "checked",
        false,
      );
    }
    fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
    fireEvent.click(screen.getByRole("button", { name: "确认解除" }));
    await waitFor(() => expect(c.unlink).toHaveBeenCalledOnce());
    expect(c.unlink.mock.calls[0].slice(0, 3)).toEqual([
      "wrk_main",
      reverse ? other.id : ticket.id,
      other.linkID,
    ]);
  },
);
