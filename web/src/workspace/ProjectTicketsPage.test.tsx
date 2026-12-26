import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { ticketClassificationClient } from "../collaboration/ticket-classification-api";
import { ProjectTicketsPage } from "./ProjectTicketsPage";
import type { ProjectTicketsClient } from "./project-tickets-api";

const project = {
  id: "prj_main",
  kind: "project" as const,
  name: "Private project",
  key: "MAIN",
  visibility: "restricted" as const,
  status: "active" as const,
  canManage: false,
};
const page = {
  items: [
    {
      id: "tkt_first",
      title: "First work",
      status: "open" as const,
      assignee: null,
      priority: "unset" as const,
      dueDate: "2032-02-29",
      classification: { ticketType: "unset" as const, labels: [] },
    },
  ],
  nextCursor: "next_page",
};
const props = {
  workspaceID: "wrk_main",
  projectID: "prj_main",
  onSessionExpired: vi.fn(),
};
function client(): ProjectTicketsClient {
  return {
    project: vi.fn().mockResolvedValue(project),
    tickets: vi.fn().mockResolvedValue(page),
  };
}
function pending<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("Project Tickets page", () => {
  afterEach(() => vi.restoreAllMocks());

  it("recovers archived-label filters and closes the chooser if retry reveals Project revocation", async () => {
    const active = {
      id: "lbl_a",
      name: "首页标签",
      status: "active" as const,
      revision: 1,
    };
    const archived = {
      id: "lbl_b",
      name: "历史标签",
      status: "archived" as const,
      revision: 2,
    };
    const failure = new AuthRequestError("标签读取中断", { status: 503 });
    const labels = vi
      .spyOn(ticketClassificationClient, "labels")
      .mockResolvedValueOnce({
        items: [active],
        nextCursor: "older",
        canManage: false,
      })
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce({
        items: [archived],
        nextCursor: "later",
        canManage: false,
      })
      .mockRejectedValueOnce(failure)
      .mockRejectedValueOnce(
        new AuthRequestError("项目不可访问", { status: 404 }),
      );
    const api = client();
    render(<ProjectTicketsPage {...props} client={api} />);
    await screen.findByText("First work");
    fireEvent.click(screen.getByRole("button", { name: "按标签筛选" }));
    fireEvent.click(await screen.findByRole("button", { name: "下一页标签" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "重试本页标签" }),
    );
    fireEvent.click(
      await screen.findByRole("checkbox", { name: "历史标签（已归档）" }),
    );
    await waitFor(() =>
      expect(api.tickets).toHaveBeenLastCalledWith(
        "wrk_main",
        "prj_main",
        undefined,
        expect.any(AbortSignal),
        { labels: archived.id },
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "下一页标签" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "返回本层首页" }),
    );

    await screen.findByText("该项目已不可访问，请返回工作台。");
    expect(screen.queryByText(project.name)).toBeNull();
    expect(screen.queryByRole("link", { name: "First work" })).toBeNull();
    expect(
      screen.queryByRole("group", { name: "按标签筛选（全部匹配）" }),
    ).toBeNull();
    expect(screen.queryByText("已选 1 个标签")).toBeNull();
    expect(
      labels.mock.calls.map(([, , status, cursor]) => [status, cursor]),
    ).toEqual([
      ["all", undefined],
      ["all", "older"],
      ["all", "older"],
      ["all", "later"],
      ["all", undefined],
    ]);
  });

  it("reads each board column with its own cursor and keeps shared filters when switching views", async () => {
    const api = client();
    vi.mocked(api.tickets).mockImplementation(
      async (_workspace, _project, after, _signal, filters) => {
        if (filters?.status === "in-progress")
          return {
            items: [
              {
                ...page.items[0]!,
                id: "tkt_progress",
                title: "Work underway",
                status: "in-progress",
              },
            ],
            nextCursor: null,
          };
        if (filters?.status === "open" && after)
          return {
            items: [
              { ...page.items[0]!, id: "tkt_later", title: "Next open ticket" },
            ],
            nextCursor: null,
          };
        if (filters?.status === "done" || filters?.status === "canceled")
          return { items: [], nextCursor: null };
        return page;
      },
    );
    render(<ProjectTicketsPage {...props} client={api} />);
    await screen.findByText("First work");
    fireEvent.change(screen.getByRole("combobox", { name: "状态" }), {
      target: { value: "active" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "负责人" }), {
      target: { value: "me" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "优先级" }), {
      target: { value: "high" },
    });
    fireEvent.click(screen.getByRole("button", { name: "状态看板" }));
    expect(screen.queryByRole("combobox", { name: "状态" })).toBeNull();
    const open = within(await screen.findByRole("region", { name: "待开始" }));
    const progress = within(screen.getByRole("region", { name: "处理中" }));
    expect(
      (await open.findByRole("link", { name: "First work" })).getAttribute(
        "href",
      ),
    ).toBe("/workspaces/wrk_main/tickets/tkt_first");
    expect(open.getByText("截止日期：2032-02-29")).toBeDefined();
    await progress.findByText("Work underway");
    for (const status of ["open", "in-progress", "done", "canceled"]) {
      expect(api.tickets).toHaveBeenCalledWith(
        "wrk_main",
        "prj_main",
        undefined,
        expect.any(AbortSignal),
        { status, assignee: "me", priority: "high" },
      );
    }
    const requests = vi.mocked(api.tickets).mock.calls.length;
    fireEvent.click(open.getByRole("button", { name: "下一页" }));
    await open.findByText("Next open ticket");
    expect(progress.getByText("Work underway")).toBeDefined();
    expect(api.tickets).toHaveBeenCalledTimes(requests + 1);
    expect(api.tickets).toHaveBeenLastCalledWith(
      "wrk_main",
      "prj_main",
      "next_page",
      expect.any(AbortSignal),
      { status: "open", assignee: "me", priority: "high" },
    );
    fireEvent.click(screen.getByRole("button", { name: "列表" }));
    await screen.findByText("First work");
    expect(api.tickets).toHaveBeenLastCalledWith(
      "wrk_main",
      "prj_main",
      undefined,
      expect.any(AbortSignal),
      { status: "active", assignee: "me", priority: "high" },
    );
  });

  it.each([
    { action: "重试本页待开始工单", after: "open-next", title: "Open second" },
    { action: "返回本层首页", after: undefined, title: "First work" },
  ])(
    "recovers only the failed board column with $action",
    async ({ action, after, title }) => {
      const api = client();
      let failOpen = true;
      const tickets = vi.mocked(api.tickets);
      tickets.mockImplementation(
        async (_workspace, _project, cursor, _signal, filters) => {
          const status = filters?.status;
          if (status === "open") {
            if (!cursor) return { ...page, nextCursor: "open-next" };
            if (failOpen) {
              failOpen = false;
              throw new AuthRequestError("temporary", { status: 503 });
            }
            return {
              items: [
                {
                  ...page.items[0]!,
                  id: "tkt_open_second",
                  title: "Open second",
                },
              ],
              nextCursor: null,
            };
          }
          if (status === "in-progress") {
            return {
              items: [
                {
                  ...page.items[0]!,
                  id: cursor ? "tkt_progress_second" : "tkt_progress_first",
                  title: cursor ? "Progress second" : "Progress first",
                  status: "in-progress",
                },
              ],
              nextCursor: cursor ? null : "progress-next",
            };
          }
          return status ? { items: [], nextCursor: null } : page;
        },
      );
      render(<ProjectTicketsPage {...props} client={api} />);
      await screen.findByText("First work");
      fireEvent.change(screen.getByRole("combobox", { name: "负责人" }), {
        target: { value: "unassigned" },
      });
      fireEvent.change(screen.getByRole("combobox", { name: "类型" }), {
        target: { value: "task" },
      });
      fireEvent.click(screen.getByRole("button", { name: "状态看板" }));
      const open = within(
        await screen.findByRole("region", { name: "待开始" }),
      );
      const progress = within(screen.getByRole("region", { name: "处理中" }));
      await progress.findByRole("link", { name: "Progress first" });
      fireEvent.click(progress.getByRole("button", { name: "下一页" }));
      const otherColumnItem = await progress.findByRole("link", {
        name: "Progress second",
      });
      await open.findByRole("link", { name: "First work" });
      fireEvent.click(open.getByRole("button", { name: "下一页" }));
      const recover = await open.findByRole("button", { name: action });
      expect(open.queryByRole("link")).toBeNull();
      const readsBefore = tickets.mock.calls.length;
      const projectReadsBefore = vi.mocked(api.project).mock.calls.length;
      fireEvent.click(recover);

      await open.findByRole("link", { name: title });
      expect(progress.getByRole("link", { name: "Progress second" })).toBe(
        otherColumnItem,
      );
      expect(tickets).toHaveBeenCalledTimes(readsBefore + 1);
      expect(api.project).toHaveBeenCalledTimes(projectReadsBefore);
      expect(tickets).toHaveBeenLastCalledWith(
        "wrk_main",
        "prj_main",
        after,
        expect.any(AbortSignal),
        { status: "open", assignee: "unassigned", type: "task" },
      );
    },
  );

  it("clears the entire board when retrying one column loses access and discards other pending results", async () => {
    const api = client();
    const late = pending<typeof page>();
    let failOpen = true;
    vi.mocked(api.tickets).mockImplementation(
      async (_workspace, _project, after, _signal, filters) => {
        if (filters?.status === "done") return late.promise;
        if (filters?.status === "open" && after) {
          if (failOpen) {
            failOpen = false;
            throw new AuthRequestError("temporary", { status: 503 });
          }
          throw new AuthRequestError("revoked", { status: 404 });
        }
        return filters?.status && filters.status !== "open"
          ? { items: [], nextCursor: null }
          : page;
      },
    );
    render(<ProjectTicketsPage {...props} client={api} />);
    await screen.findByText("First work");
    fireEvent.click(screen.getByRole("button", { name: "状态看板" }));
    const open = within(await screen.findByRole("region", { name: "待开始" }));
    fireEvent.click(await open.findByRole("button", { name: "下一页" }));
    fireEvent.click(
      await open.findByRole("button", { name: "重试本页待开始工单" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "该项目已不可访问",
    );
    expect(screen.queryByText(project.name)).toBeNull();
    expect(screen.queryByRole("region", { name: "已完成" })).toBeNull();
    const lateSignal = vi
      .mocked(api.tickets)
      .mock.calls.find((call) => call[4]?.status === "done")?.[3];
    await waitFor(() => expect(lateSignal?.aborted).toBe(true));
    await act(async () => late.resolve(page));
    expect(screen.queryByText("First work")).toBeNull();
  });

  it("opens details, pages and refreshes to the first page with current Project context", async () => {
    const api = client();
    vi.mocked(api.project).mockResolvedValue({
      ...project,
      status: "archived",
    });
    vi.mocked(api.tickets)
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce({
        items: [
          {
            id: "tkt_second",
            title: "Second work",
            status: "open",
            assignee: null,
            priority: "unset" as const,
            dueDate: "2032-02-29",
            classification: { ticketType: "unset" as const, labels: [] },
          },
        ],
        nextCursor: null,
      })
      .mockResolvedValue(page);
    render(<ProjectTicketsPage {...props} client={api} />);
    expect(
      (await screen.findByRole("link", { name: "First work" })).getAttribute(
        "href",
      ),
    ).toBe("/workspaces/wrk_main/tickets/tkt_first");
    expect(
      screen.getByRole("heading", { name: "Private project · MAIN" }),
    ).toBeDefined();
    expect(screen.getByText(/项目已归档/)).toBeDefined();
    expect(
      (screen.getByRole("button", { name: "上一页" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    expect(screen.queryByText("Private project")).toBeNull();
    expect(screen.queryByText("MAIN")).toBeNull();
    await screen.findByText("Second work");
    expect(api.tickets).toHaveBeenLastCalledWith(
      "wrk_main",
      "prj_main",
      "next_page",
      expect.any(AbortSignal),
      {},
    );
    expect(
      (screen.getByRole("button", { name: "下一页" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "上一页" }));
    await screen.findByText("First work");
    fireEvent.click(screen.getByRole("button", { name: "刷新当前筛选" }));
    await screen.findByText("First work");
    expect(api.tickets).toHaveBeenLastCalledWith(
      "wrk_main",
      "prj_main",
      undefined,
      expect.any(AbortSignal),
      {},
    );
  });
  it("shows an empty list and retries errors without keeping Project metadata", async () => {
    const api = client();
    vi.mocked(api.tickets)
      .mockResolvedValueOnce({ items: [], nextCursor: null })
      .mockRejectedValueOnce(
        new AuthRequestError("unavailable", { status: 404 }),
      )
      .mockResolvedValue(page);
    render(<ProjectTicketsPage {...props} client={api} />);
    await screen.findByText("当前条件下没有可显示的工单。");
    fireEvent.click(screen.getByRole("button", { name: "刷新当前筛选" }));
    await screen.findByRole("alert");
    expect(screen.queryByText(project.name)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重新读取工单" }));
    await screen.findByText("First work");
  });
  it.each([
    { action: "重试本页工单", after: "next_page", pageNumber: 2 },
    { action: "返回本层首页", after: undefined, pageNumber: 1 },
  ])(
    "keeps combined filters when recovering with $action",
    async ({ action, after, pageNumber }) => {
      const api = client();
      render(<ProjectTicketsPage {...props} client={api} />);
      await screen.findByText("First work");
      fireEvent.change(screen.getByRole("combobox", { name: "状态" }), {
        target: { value: "active" },
      });
      fireEvent.change(screen.getByRole("combobox", { name: "负责人" }), {
        target: { value: "unassigned" },
      });
      fireEvent.change(screen.getByRole("combobox", { name: "类型" }), {
        target: { value: "task" },
      });
      fireEvent.change(screen.getByRole("searchbox", { name: "工单标题" }), {
        target: { value: "work" },
      });
      fireEvent.click(screen.getByRole("button", { name: "查找工单" }));
      await screen.findByRole("link", { name: "First work" });

      const tickets = vi.mocked(api.tickets);
      tickets.mockRejectedValueOnce(
        new AuthRequestError("temporary", { status: 503 }),
      );
      fireEvent.click(screen.getByRole("button", { name: "下一页" }));
      const recover = await screen.findByRole("button", { name: action });
      expect(screen.queryByText(project.name)).toBeNull();
      expect(screen.queryByRole("link", { name: "First work" })).toBeNull();

      const filters = {
        status: "active",
        assignee: "unassigned",
        type: "task",
        q: "work",
      };
      expect(tickets.mock.calls.at(-1)?.[2]).toBe("next_page");
      expect(tickets.mock.calls.at(-1)?.[4]).toEqual(filters);
      fireEvent.click(recover);

      await screen.findByRole("link", { name: "First work" });
      expect(screen.getByText(`第 ${pageNumber} 页`)).toBeDefined();
      expect(screen.getByDisplayValue("work")).toBeDefined();
      const signal = tickets.mock.calls.at(-1)?.[3];
      expect(api.project).toHaveBeenLastCalledWith(
        "wrk_main",
        "prj_main",
        signal,
      );
      expect(tickets).toHaveBeenLastCalledWith(
        "wrk_main",
        "prj_main",
        after,
        signal,
        filters,
      );
    },
  );
  it("clears both reads when Project context fails and ignores late list results", async () => {
    const api = client();
    const late = pending<typeof page>();
    vi.mocked(api.project)
      .mockResolvedValueOnce(project)
      .mockRejectedValue(new AuthRequestError("revoked", { status: 404 }));
    vi.mocked(api.tickets)
      .mockResolvedValueOnce(page)
      .mockReturnValue(late.promise);
    render(<ProjectTicketsPage {...props} client={api} />);
    await screen.findByText("First work");
    fireEvent.click(screen.getByRole("button", { name: "刷新当前筛选" }));
    await screen.findByRole("alert");
    await act(async () => late.resolve(page));
    expect(screen.queryByText("First work")).toBeNull();
    expect(screen.queryByText(project.name)).toBeNull();
  });
  it("aborts old Project/Workspace responses and resets pagination", async () => {
    const api = client();
    const late = pending<typeof page>();
    vi.mocked(api.tickets)
      .mockReturnValueOnce(late.promise)
      .mockResolvedValue({
        items: [
          {
            id: "tkt_other",
            title: "Other work",
            status: "open",
            assignee: null,
            priority: "unset" as const,
            dueDate: "2032-02-29",
            classification: { ticketType: "unset" as const, labels: [] },
          },
        ],
        nextCursor: null,
      });
    const view = render(<ProjectTicketsPage {...props} client={api} />);
    vi.mocked(api.project).mockResolvedValue({
      ...project,
      id: "prj_other",
      key: "WEST",
    });
    view.rerender(
      <ProjectTicketsPage
        {...props}
        workspaceID="wrk_other"
        projectID="prj_other"
        client={api}
      />,
    );
    await screen.findByText("Other work");
    await act(async () => late.resolve(page));
    expect(screen.queryByText("First work")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Private project · WEST" }),
    ).toBeDefined();
    expect(screen.queryByText("MAIN")).toBeNull();
    expect(api.tickets).toHaveBeenLastCalledWith(
      "wrk_other",
      "prj_other",
      undefined,
      expect.any(AbortSignal),
      {},
    );
  });
  it.each(["focus", "visibilitychange", "pageshow", "popstate"])(
    "rechecks permission on %s and does not restore cached rows",
    async (eventName) => {
      const api = client();
      vi.mocked(api.tickets)
        .mockResolvedValueOnce(page)
        .mockRejectedValue(new AuthRequestError("revoked", { status: 404 }));
      render(<ProjectTicketsPage {...props} client={api} />);
      await screen.findByText("First work");
      act(() => {
        if (eventName === "visibilitychange")
          document.dispatchEvent(new Event(eventName));
        else if (eventName === "pageshow")
          window.dispatchEvent(
            new PageTransitionEvent(eventName, { persisted: true }),
          );
        else window.dispatchEvent(new Event(eventName));
      });
      await screen.findByRole("alert");
      expect(screen.queryByText("First work")).toBeNull();
      expect(screen.queryByText(project.name)).toBeNull();
    },
  );
  it("clears private data before reporting an expired Session", async () => {
    const api = client();
    const expired = vi.fn();
    vi.mocked(api.tickets)
      .mockResolvedValueOnce(page)
      .mockRejectedValue(new AuthRequestError("expired", { status: 401 }));
    render(
      <ProjectTicketsPage {...props} client={api} onSessionExpired={expired} />,
    );
    await screen.findByText("First work");
    fireEvent.click(screen.getByRole("button", { name: "刷新当前筛选" }));
    await waitFor(() => expect(expired).toHaveBeenCalledOnce());
    expect(screen.queryByText("First work")).toBeNull();
    expect(screen.queryByText(project.name)).toBeNull();
  });
  it("combines server filters, resets cursors, retains conditions on recovery and clears them on remount", async () => {
    const api = client();
    const view = render(<ProjectTicketsPage {...props} client={api} />);
    await screen.findByText("First work");
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await screen.findByText("第 2 页");
    fireEvent.change(screen.getByRole("combobox", { name: "状态" }), {
      target: { value: "active" },
    });
    await screen.findByText("第 1 页");
    fireEvent.change(screen.getByRole("combobox", { name: "负责人" }), {
      target: { value: "me" },
    });
    await screen.findByText("First work");
    fireEvent.change(screen.getByRole("combobox", { name: "优先级" }), {
      target: { value: "high" },
    });
    await screen.findByText("First work");
    const filters = { status: "active", assignee: "me", priority: "high" };
    expect(api.tickets).toHaveBeenLastCalledWith(
      "wrk_main",
      "prj_main",
      undefined,
      expect.any(AbortSignal),
      filters,
    );
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await screen.findByText("第 2 页");
    act(() =>
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true }),
      ),
    );
    await screen.findByText("第 1 页");
    expect(api.tickets).toHaveBeenLastCalledWith(
      "wrk_main",
      "prj_main",
      undefined,
      expect.any(AbortSignal),
      filters,
    );
    fireEvent.click(screen.getByRole("button", { name: "重置筛选" }));
    await screen.findByText("First work");
    expect(api.tickets).toHaveBeenLastCalledWith(
      "wrk_main",
      "prj_main",
      undefined,
      expect.any(AbortSignal),
      {},
    );
    fireEvent.change(screen.getByRole("combobox", { name: "优先级" }), {
      target: { value: "unset" },
    });
    await screen.findByText("First work");
    view.rerender(
      <ProjectTicketsPage
        {...props}
        workspaceID="wrk_other"
        projectID="prj_other"
        client={api}
      />,
    );
    await screen.findByText("First work");
    expect(
      (screen.getByRole("combobox", { name: "优先级" }) as HTMLSelectElement)
        .value,
    ).toBe("");
    expect(api.tickets).toHaveBeenLastCalledWith(
      "wrk_other",
      "prj_other",
      undefined,
      expect.any(AbortSignal),
      {},
    );
  });
  it("discards a late response from an old filter before showing empty matches", async () => {
    const api = client();
    const late = pending<typeof page>();
    vi.mocked(api.tickets)
      .mockResolvedValueOnce(page)
      .mockReturnValueOnce(late.promise)
      .mockResolvedValue({ items: [], nextCursor: null });
    render(<ProjectTicketsPage {...props} client={api} />);
    await screen.findByText("First work");
    fireEvent.change(screen.getByRole("combobox", { name: "优先级" }), {
      target: { value: "high" },
    });
    const signal = vi.mocked(api.tickets).mock.calls.at(-1)![3];
    fireEvent.change(screen.getByRole("combobox", { name: "优先级" }), {
      target: { value: "unset" },
    });
    expect(signal?.aborted).toBe(true);
    await screen.findByText("当前条件下没有可显示的工单。");
    await act(async () => late.resolve(page));
    expect(screen.queryByText("First work")).toBeNull();
  });
});
