import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { CIRunPage } from "./CIRunPage";
import { AuthRequestError } from "../auth/api";
import { succeededCIRunNexusViewFixture as data } from "./fixture";
import type { NexusViewData } from "./model";
import { ciRunTraceClient } from "./ci-run-trace-api";
import { stagingClient } from "./staging-api";
const noop = () => {};
afterEach(() => vi.restoreAllMocks());
describe("canonical CI Run", () => {
  it.each(["focus", "pageshow"])(
    "clears stale content before %s recheck and handles revocation",
    async (event) => {
      const load = vi
        .fn()
        .mockResolvedValueOnce(data)
        .mockRejectedValueOnce(
          new AuthRequestError("CI Run 不可用", { status: 404 }),
        );
      render(
        <CIRunPage
          workspaceID="wrk_main"
          ciRunID="cir_build"
          load={load}
          onSessionExpired={noop}
        />,
      );
      await screen.findByRole("heading", { name: "CI Run" });
      expect(
        screen
          .getByRole("link", { name: data.current.component.name })
          .getAttribute("href"),
      ).toBe("/workspaces/wrk_main/components/cmp_identity");
      if (event === "pageshow") {
        fireEvent(
          window,
          new PageTransitionEvent("pagehide", { persisted: true }),
        );
        expect(
          screen.queryByRole("link", { name: data.current.component.name }),
        ).toBeNull();
        fireEvent(
          window,
          new PageTransitionEvent("pageshow", { persisted: true }),
        );
      } else fireEvent(window, new Event("focus"));
      expect(screen.queryByRole("heading", { name: "CI Run" })).toBeNull();
      await screen.findByText("CI Run 不可用");
      expect(screen.queryByText(data.current.component.name)).toBeNull();
    },
  );
  it("ignores aborted responses when a newer refresh finishes and allows retry", async () => {
    let resolve!: (v: NexusViewData) => void;
    const load = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<NexusViewData>((r) => {
            resolve = r;
          }),
      )
      .mockRejectedValueOnce(new AuthRequestError("暂时失败"))
      .mockResolvedValue(data);
    render(
      <CIRunPage
        workspaceID="wrk_main"
        ciRunID="cir_build"
        load={load}
        onSessionExpired={noop}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "读取最新构建" }));
    await screen.findByText("暂时失败");
    await act(async () => resolve(data));
    expect(screen.queryByRole("heading", { name: "CI Run" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重新载入" }));
    await screen.findByRole("heading", { name: "CI Run" });
  });
  it("expires the session on 401", async () => {
    const expired = vi.fn();
    render(
      <CIRunPage
        workspaceID="wrk_main"
        ciRunID="cir_build"
        load={vi
          .fn()
          .mockRejectedValue(new AuthRequestError("expired", { status: 401 }))}
        onSessionExpired={expired}
      />,
    );
    await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  });
});

describe("CI Run reverse trace", () => {
  const ticket = {
    id: "tkt_public",
    title: "检查构建结果",
    projectID: "prj_public",
    status: "open" as const,
  };
  const restricted = {
    ...ticket,
    id: "tkt_hidden",
    projectID: "prj_private",
  };
  const deployment = {
    id: "dpl_second",
    environment: { id: "env_two", name: "第二页环境" },
    status: "succeeded" as const,
    completedAt: "2026-12-06T00:00:00Z",
  };
  function open(onSessionExpired = noop) {
    return render(
      <CIRunPage
        workspaceID="wrk_main"
        ciRunID="cir_build"
        load={async () => data}
        onSessionExpired={onSessionExpired}
      />,
    );
  }
  it("separates deployment and environment links for identical names, times and outcomes", async () => {
    const twin = {
      ...deployment,
      id: "dpl_twin",
      environment: { ...deployment.environment, id: "env_twin" },
    };
    vi.spyOn(ciRunTraceClient, "runTickets").mockResolvedValue({
      items: [],
      nextCursor: null,
    });
    vi.spyOn(ciRunTraceClient, "deployments").mockResolvedValue({
      items: [deployment, twin],
      nextCursor: null,
    });
    open();
    const region = within(
      await screen.findByRole("region", { name: "已记录的 staging 部署" }),
    );
    const rows = await region.findAllByRole("listitem");
    expect(rows).toHaveLength(2);
    for (const [i, item] of [deployment, twin].entries()) {
      const scope = within(rows[i]!);
      const { id, name } = item.environment;
      expect(
        scope
          .getByRole("link", { name: "部署 " + item.id })
          .getAttribute("href"),
      ).toBe("/workspaces/wrk_main/deployments/" + item.id);
      expect(
        scope
          .getByRole("link", { name: name + " · " + id })
          .getAttribute("href"),
      ).toBe("/workspaces/wrk_main/environments/" + id);
      expect(rows[i]!.textContent).toContain(id);
      expect(rows[i]!.textContent).toContain(item.id);
      expect(rows[i]!.textContent).toContain("成功");
    }
  });
  it("keeps same-title tickets paired with their projects and updates both links on page retry", async () => {
    const offline = new AuthRequestError("暂时不可用", { status: 503 });
    const matches = [restricted, ticket, { ...ticket, id: "tkt_second" }];
    const first = {
      items: [{ ...ticket, id: "tkt_first", title: "首页工单" }],
      nextCursor: "tickets-next",
    };
    const tickets = vi
      .spyOn(ciRunTraceClient, "runTickets")
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce({ items: matches, nextCursor: null })
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(offline)
      .mockResolvedValueOnce({ items: [ticket], nextCursor: null });
    const deployments = vi
      .spyOn(ciRunTraceClient, "deployments")
      .mockResolvedValueOnce({
        items: [
          {
            ...deployment,
            id: "dpl_first",
            environment: { id: "env_one", name: "首页环境" },
          },
        ],
        nextCursor: "deployments-next",
      })
      .mockRejectedValueOnce(offline)
      .mockResolvedValueOnce({ items: [deployment], nextCursor: null });
    open();
    const work = within(
      await screen.findByRole("region", { name: "关联工单" }),
    );
    const staged = within(
      screen.getByRole("region", { name: "已记录的 staging 部署" }),
    );
    fireEvent.click(await work.findByRole("button", { name: "下一页" }));
    const rows = await work.findAllByRole("listitem");
    expect(rows).toHaveLength(matches.length);
    for (const [index, item] of matches.entries()) {
      const row = within(rows[index]!);
      const title = work.getByRole("link", {
        name: `${item.title} · ${item.id}（项目 ${item.projectID}）`,
      });
      expect(rows[index]!.contains(title)).toBe(true);
      expect(title.textContent).toBe(`${item.title} · ${item.id}`);
      expect(row.queryByRole("button")).toBeNull();
      expect(title.getAttribute("href")).toBe(
        `/workspaces/wrk_main/tickets/${item.id}`,
      );
      expect(
        row
          .getByRole("link", { name: `项目 ${item.projectID} 的工单` })
          .getAttribute("href"),
      ).toBe(`/workspaces/wrk_main/projects/${item.projectID}/tickets`);
    }
    fireEvent.click(await staged.findByRole("button", { name: "下一页" }));
    fireEvent.click(
      await staged.findByRole("button", { name: "重试本页部署" }),
    );
    await staged.findByRole("link", { name: "部署 dpl_second" });
    expect(work.getAllByRole("listitem")).toHaveLength(matches.length);
    fireEvent.click(work.getByRole("button", { name: "上一页" }));
    fireEvent.click(await work.findByRole("button", { name: "下一页" }));
    const retry = await work.findByRole("button", { name: "重试本页关联工单" });
    expect(work.queryByRole("link")).toBeNull();
    fireEvent.click(retry);
    await work.findByRole("link", { name: `项目 ${ticket.projectID} 的工单` });
    expect(
      work.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual([
      `/workspaces/wrk_main/tickets/${ticket.id}`,
      `/workspaces/wrk_main/projects/${ticket.projectID}/tickets`,
    ]);
    expect(staged.getByRole("link", { name: "部署 dpl_second" })).toBeTruthy();
    expect(tickets.mock.calls.map((c) => c[2])).toEqual([
      undefined,
      "tickets-next",
      undefined,
      "tickets-next",
      "tickets-next",
    ]);
    expect(deployments.mock.calls.map((c) => c[2])).toEqual([
      undefined,
      "deployments-next",
      "deployments-next",
    ]);
  });

  it("keeps only readable tickets after refocus even if an earlier page arrives late", async () => {
    type TicketPage = Awaited<ReturnType<typeof ciRunTraceClient.runTickets>>;
    let finish!: (page: TicketPage) => void;
    const pending = new Promise<TicketPage>((resolve) => {
      finish = resolve;
    });
    const tickets = vi
      .spyOn(ciRunTraceClient, "runTickets")
      .mockResolvedValueOnce({ items: [restricted], nextCursor: "next" })
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce({ items: [ticket], nextCursor: null });
    vi.spyOn(ciRunTraceClient, "deployments").mockResolvedValue({
      items: [],
      nextCursor: null,
    });
    open();
    const trace = () =>
      within(screen.getByRole("region", { name: "关联工单" }));
    await screen.findByRole("link", {
      name: `${restricted.title} · ${restricted.id}（项目 ${restricted.projectID}）`,
    });
    fireEvent.click(trace().getByRole("button", { name: "下一页" }));
    await waitFor(() => expect(tickets).toHaveBeenCalledTimes(2));
    const signal = tickets.mock.calls[1]![3];
    expect(signal.aborted).toBe(false);
    fireEvent.focus(window);
    expect(screen.queryByRole("region", { name: "关联工单" })).toBeNull();
    await screen.findByRole("link", {
      name: `${ticket.title} · ${ticket.id}（项目 ${ticket.projectID}）`,
    });
    expect(signal.aborted).toBe(true);
    await act(async () => finish({ items: [restricted], nextCursor: null }));
    expect(
      trace()
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual([
      "/workspaces/wrk_main/tickets/tkt_public",
      "/workspaces/wrk_main/projects/prj_public/tickets",
    ]);
    expect(document.body.textContent).not.toMatch(/tkt_hidden|prj_private/);
    expect(trace().queryByRole("button")).toBeNull();
  });

  it.each([401, 403, 404])(
    "clears the whole detail if a trace retry loses CI Run access (%i)",
    async (status) => {
      const offline = new AuthRequestError("暂时不可用", { status: 503 });
      const denied = new AuthRequestError("不可访问", { status });
      const tickets = vi
        .spyOn(ciRunTraceClient, "runTickets")
        .mockResolvedValue({
          items: [ticket],
          nextCursor: null,
        });
      const deployments = vi
        .spyOn(ciRunTraceClient, "deployments")
        .mockResolvedValue({
          items: [deployment],
          nextCursor: null,
        });
      const failed = status === 403 ? tickets : deployments;
      failed.mockRejectedValueOnce(offline).mockRejectedValueOnce(denied);
      const expired = vi.fn();
      open(expired);
      await screen.findByRole("link", {
        name:
          status === 403
            ? "部署 dpl_second"
            : `项目 ${ticket.projectID} 的工单`,
      });
      fireEvent.click(
        await screen.findByRole("button", {
          name: status === 403 ? "重试本页关联工单" : "重试本页部署",
        }),
      );
      await screen.findByRole("heading", { name: "上下文没有成功载入" });
      expect(
        screen.queryByRole("region", { name: "已记录的 staging 部署" }),
      ).toBeNull();
      expect(screen.queryByRole("region", { name: "关联工单" })).toBeNull();
      expect(screen.queryByRole("heading", { name: "CI Run" })).toBeNull();
      expect(
        screen.queryByRole("button", { name: "记录 staging 部署结果" }),
      ).toBeNull();
      expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    },
  );

  it("clears the build when a staging target page loses source access and discards late trace data", async () => {
    const target = {
      ref: { type: "environment" as const, id: "env_stage" },
      name: "登记环境",
      key: "STAGE",
      classification: "staging" as const,
    };
    const targets = vi
      .spyOn(stagingClient, "targets")
      .mockResolvedValueOnce({ items: [target], next_cursor: "next" })
      .mockResolvedValueOnce({ items: [target], next_cursor: null })
      .mockRejectedValueOnce(new AuthRequestError("不可访问", { status: 404 }))
      .mockResolvedValue({ items: [target], next_cursor: null });
    const record = vi.spyOn(stagingClient, "record");
    vi.spyOn(ciRunTraceClient, "runTickets").mockResolvedValue({
      items: [ticket],
      nextCursor: null,
    });
    type DeploymentPage = Awaited<
      ReturnType<typeof ciRunTraceClient.deployments>
    >;
    let finishTrace!: (page: DeploymentPage) => void;
    const deployments = vi
      .spyOn(ciRunTraceClient, "deployments")
      .mockResolvedValue({
        items: [deployment],
        nextCursor: "deployments-next",
      })
      .mockResolvedValueOnce({
        items: [deployment],
        nextCursor: "deployments-next",
      })
      .mockImplementationOnce(
        () =>
          new Promise<DeploymentPage>((resolve) => {
            finishTrace = resolve;
          }),
      );
    open();
    const staged = within(
      await screen.findByRole("region", { name: "已记录的 staging 部署" }),
    );
    expect(
      await staged.findByRole("link", { name: "部署 dpl_second" }),
    ).toBeTruthy();
    await screen.findByRole("link", {
      name: `${ticket.title} · ${ticket.id}（项目 ${ticket.projectID}）`,
    });
    fireEvent.click(await staged.findByRole("button", { name: "下一页" }));

    fireEvent.click(
      screen.getByRole("button", { name: "记录 staging 部署结果" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "下一页环境" }));
    await screen.findByRole("option", { name: "登记环境（STAGE）" });
    fireEvent.change(screen.getByLabelText("部署结果"), {
      target: { value: "failed" },
    });
    const traceSignal = deployments.mock.calls[1]?.[3];
    expect(traceSignal?.aborted).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "上一页环境" }));

    await screen.findByText("当前无法访问此构建，请重新读取。");
    expect(screen.queryByRole("heading", { name: "CI Run" })).toBeNull();
    expect(screen.queryByRole("region", { name: "关联工单" })).toBeNull();
    expect(
      screen.queryByRole("region", { name: "已记录的 staging 部署" }),
    ).toBeNull();
    expect(screen.queryByText("记录 staging 部署结果")).toBeNull();
    await waitFor(() => expect(traceSignal?.aborted).toBe(true));
    await act(async () =>
      finishTrace({ items: [deployment], nextCursor: null }),
    );
    expect(screen.queryByRole("link", { name: "部署 dpl_second" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "重新载入" }));
    await screen.findByRole("heading", { name: "CI Run" });
    fireEvent.click(
      screen.getByRole("button", { name: "记录 staging 部署结果" }),
    );
    await screen.findByRole("option", { name: "登记环境（STAGE）" });
    expect(screen.getByLabelText<HTMLSelectElement>("部署结果").value).toBe("");
    expect(targets.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "next",
      undefined,
      undefined,
    ]);
    expect(record).not.toHaveBeenCalled();
  });

  it("clears the build after a rejected staging submission also fails its source read", async () => {
    const target = {
      ref: { type: "environment" as const, id: "env_stage" },
      name: "登记环境",
      key: "STAGE",
      classification: "staging" as const,
    };
    const denied = new AuthRequestError("构建或环境不可用", { status: 404 });
    const targets = vi
      .spyOn(stagingClient, "targets")
      .mockResolvedValueOnce({ items: [target], next_cursor: null })
      .mockRejectedValueOnce(denied);
    const record = vi.spyOn(stagingClient, "record").mockRejectedValue(denied);
    vi.spyOn(ciRunTraceClient, "runTickets").mockResolvedValue({
      items: [ticket],
      nextCursor: null,
    });
    vi.spyOn(ciRunTraceClient, "deployments").mockResolvedValue({
      items: [deployment],
      nextCursor: null,
    });
    open();
    await screen.findByRole("link", { name: "部署 dpl_second" });
    fireEvent.click(
      screen.getByRole("button", { name: "记录 staging 部署结果" }),
    );
    await screen.findByRole("option", { name: "登记环境（STAGE）" });
    fireEvent.change(screen.getByLabelText("目标环境"), {
      target: { value: "env_stage" },
    });
    fireEvent.change(screen.getByLabelText("部署结果"), {
      target: { value: "failed" },
    });
    fireEvent.change(screen.getByLabelText("完成时间"), {
      target: { value: "2026-01-01T12:00" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "确认记录" }));

    await screen.findByText("当前无法访问此构建，请重新读取。");
    expect(screen.queryByRole("heading", { name: "CI Run" })).toBeNull();
    expect(screen.queryByRole("region", { name: "关联工单" })).toBeNull();
    expect(screen.queryByRole("link", { name: "部署 dpl_second" })).toBeNull();
    expect(screen.queryByText("记录 staging 部署结果")).toBeNull();
    expect(targets).toHaveBeenCalledTimes(2);
    expect(record).toHaveBeenCalledOnce();
  });
});
