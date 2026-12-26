import { useState } from "react";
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
import type { BuildCandidate } from "../nexus-view/ci-run-trace-api";
import { ThreadDelivery } from "./ThreadDelivery";
import {
  threadDeliveryClient,
  type DeliveryTicket,
} from "./thread-delivery-api";

const ticket: DeliveryTicket = {
  id: "tkt_first",
  title: "First delivery",
  status: "open",
  origins: ["message-origin", "execution-discussion"],
};
const other = { ...ticket, id: "tkt_second", title: "Second delivery" };
const run: BuildCandidate = {
  id: "cir_first",
  status: "succeeded",
  completedAt: "2026-11-15T01:02:03Z",
  component: { id: "cmp_service", name: "Synthetic service" },
};
const deployment = {
  id: "dpl_first",
  status: "failed" as const,
  completedAt: run.completedAt,
  environment: { id: "env_first", name: "Staging A" },
};
const page = <T,>(items: T[], nextCursor: string | null = null) => ({
  items,
  nextCursor,
});

function renderDelivery() {
  return render(<DeliveryHarness />);
}

function DeliveryHarness() {
  const [check, setCheck] = useState<{ ticket?: string }>({});
  return (
    <ThreadDelivery
      key={check.ticket}
      buildsFor={check.ticket}
      onRecheck={(ticket) => setCheck({ ticket })}
      workspace="wrk_test"
      thread="thr_test"
      onUnavailable={vi.fn()}
      onSessionExpired={vi.fn()}
    />
  );
}

afterEach(() => vi.restoreAllMocks());

it("keeps same-name environment and deployment destinations distinct in thread delivery", async () => {
  const otherDeployment = {
    ...deployment,
    id: "dpl_second",
    environment: { ...deployment.environment, id: "env_second" },
  };
  vi.spyOn(threadDeliveryClient, "tickets").mockResolvedValue(page([ticket]));
  vi.spyOn(threadDeliveryClient, "runs").mockResolvedValue(page([run]));
  vi.spyOn(threadDeliveryClient, "deployments").mockResolvedValue(
    page([deployment, otherDeployment]),
  );
  renderDelivery();
  for (const name of [
    "展开构建 · tkt_first",
    "展开部署 · tkt_first · cir_first",
  ])
    fireEvent.click(await screen.findByRole("button", { name }));
  const stage = within(
    screen.getByRole("region", { name: "tkt_first · cir_first 的部署" }),
  );
  const rows = await stage.findAllByRole("listitem");
  expect(rows).toHaveLength(2);
  for (const [index, item] of [deployment, otherDeployment].entries()) {
    const links = within(rows[index]!);
    expect(
      links.getByRole("link", { name: "部署 " + item.id }).getAttribute("href"),
    ).toBe("/workspaces/wrk_test/deployments/" + item.id);
    expect(
      links
        .getByRole("link", { name: "Staging A · " + item.environment.id })
        .getAttribute("href"),
    ).toBe("/workspaces/wrk_test/environments/" + item.environment.id);
  }
});
it("retries the failed Ticket, build and deployment pages without navigating their parents", async () => {
  const unavailable = new AuthRequestError("暂时无法读取", { status: 503 });
  const tickets = vi
    .spyOn(threadDeliveryClient, "tickets")
    .mockResolvedValueOnce(page([ticket], "ticket-next"))
    .mockRejectedValueOnce(unavailable)
    .mockResolvedValueOnce(page([other]));
  const builds = vi
    .spyOn(threadDeliveryClient, "runs")
    .mockResolvedValueOnce(page([{ ...run, id: "cir_earlier" }], "run-next"))
    .mockRejectedValueOnce(unavailable)
    .mockResolvedValueOnce(page([run]));
  const deployments = vi
    .spyOn(threadDeliveryClient, "deployments")
    .mockResolvedValueOnce(page([deployment], "deployment-next"))
    .mockRejectedValueOnce(unavailable)
    .mockResolvedValueOnce(page([]))
    .mockResolvedValueOnce(page([deployment], "deployment-next"))
    .mockRejectedValueOnce(unavailable)
    .mockResolvedValueOnce(page([deployment]));
  async function click(scope: HTMLElement, name: string) {
    fireEvent.click(await within(scope).findByRole("button", { name }));
  }
  renderDelivery();
  const root = screen.getByRole("region", { name: "执行与交付" });
  await click(root, "下一页");
  await click(root, "重试本页交付工单");
  await screen.findByRole("link", { name: "Second delivery · tkt_second" });
  await click(root, "展开构建 · tkt_second");
  const runsPanel = screen.getByRole("region", {
    name: "Second delivery · tkt_second 的构建",
  });
  await click(runsPanel, "下一页");
  await click(runsPanel, "重试本页构建");
  await within(runsPanel).findByRole("link", { name: run.id });
  await click(runsPanel, "展开部署 · tkt_second · cir_first");
  const deploymentsPanel = screen.getByRole("region", {
    name: "tkt_second · cir_first 的部署",
  });
  await click(deploymentsPanel, "下一页");
  await click(deploymentsPanel, "重试本页部署");
  await within(deploymentsPanel).findByText("该构建暂无可读的部署记录。");
  expect(screen.queryByRole("link", { name: "部署 dpl_first" })).toBeNull();
  await click(deploymentsPanel, "上一页");
  await click(deploymentsPanel, "下一页");
  await click(deploymentsPanel, "返回本层首页");
  await within(deploymentsPanel).findByRole("link", {
    name: "部署 dpl_first",
  });
  expect(tickets.mock.calls.map((call) => call[2])).toEqual([
    undefined,
    "ticket-next",
    "ticket-next",
  ]);
  expect(builds.mock.calls.map((call) => [call[2], call[3]])).toEqual([
    [other.id, undefined],
    [other.id, "run-next"],
    [other.id, "run-next"],
  ]);
  expect(deployments.mock.calls.map((call) => call.slice(2, 5))).toEqual(
    [
      undefined,
      "deployment-next",
      "deployment-next",
      undefined,
      "deployment-next",
      undefined,
    ].map((after) => [other.id, run.id, after]),
  );
});

it("pages each level independently and aborts a pending deployment retry when the Ticket page changes", async () => {
  const tickets = vi
    .spyOn(threadDeliveryClient, "tickets")
    .mockResolvedValueOnce(page([ticket], "ticket-next"))
    .mockResolvedValueOnce(page([other]));
  const builds = vi
    .spyOn(threadDeliveryClient, "runs")
    .mockResolvedValueOnce(page([{ ...run, id: "cir_earlier" }], "run-next"))
    .mockResolvedValueOnce(page([run]));
  type Deployments = Awaited<
    ReturnType<typeof threadDeliveryClient.deployments>
  >;
  let settle: (value: Deployments) => void = () => {};
  const pending = new Promise<Deployments>((resolve) => {
    settle = resolve;
  });
  const deployments = vi
    .spyOn(threadDeliveryClient, "deployments")
    .mockResolvedValueOnce(page([deployment], "deployment-next"))
    .mockRejectedValueOnce(new AuthRequestError("读取中断", { status: 503 }))
    .mockReturnValueOnce(pending);
  renderDelivery();
  fireEvent.click(
    await screen.findByRole("button", { name: "展开构建 · tkt_first" }),
  );
  const runsPanel = await screen.findByRole("region", {
    name: "First delivery · tkt_first 的构建",
  });
  fireEvent.click(
    await within(runsPanel).findByRole("button", { name: "下一页" }),
  );
  await within(runsPanel).findByRole("link", { name: "cir_first" });
  expect(builds.mock.calls[1]!.slice(0, 4)).toEqual([
    "wrk_test",
    "thr_test",
    ticket.id,
    "run-next",
  ]);
  expect(tickets).toHaveBeenCalledTimes(1);
  expect(deployments).not.toHaveBeenCalled();
  fireEvent.click(
    within(runsPanel).getByRole("button", {
      name: "展开部署 · tkt_first · cir_first",
    }),
  );
  const deploymentPanel = await within(runsPanel).findByRole("region", {
    name: "tkt_first · cir_first 的部署",
  });
  fireEvent.click(
    await within(deploymentPanel).findByRole("button", { name: "下一页" }),
  );
  fireEvent.click(
    await within(deploymentPanel).findByRole("button", {
      name: "重试本页部署",
    }),
  );
  await waitFor(() => expect(deployments).toHaveBeenCalledTimes(3));
  expect(deployments.mock.calls[2]!.slice(0, 5)).toEqual([
    "wrk_test",
    "thr_test",
    ticket.id,
    run.id,
    "deployment-next",
  ]);
  expect(builds).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));
  await screen.findByRole("link", { name: "Second delivery · tkt_second" });
  expect(tickets.mock.calls[1]![2]).toBe("ticket-next");
  expect(deployments.mock.calls[2]![5].aborted).toBe(true);
  await act(async () =>
    settle(
      page([
        {
          id: "dpl_stale",
          status: "succeeded",
          completedAt: run.completedAt,
          environment: { id: "env_stale", name: "Stale staging" },
        },
      ]),
    ),
  );
  expect(screen.queryByText("Stale staging")).toBeNull();
  expect(screen.queryByRole("region", { name: /的构建/ })).toBeNull();
});

it("rechecks the parent after a deployment retry loses its path", async () => {
  vi.spyOn(threadDeliveryClient, "tickets").mockResolvedValue(page([ticket]));
  const builds = vi
    .spyOn(threadDeliveryClient, "runs")
    .mockResolvedValueOnce(page([run]))
    .mockResolvedValueOnce(page([]));
  const deployments = vi
    .spyOn(threadDeliveryClient, "deployments")
    .mockResolvedValueOnce(page([deployment], "deployment-next"))
    .mockRejectedValueOnce(new AuthRequestError("读取中断", { status: 503 }))
    .mockRejectedValueOnce(new AuthRequestError("已失去路径", { status: 404 }));
  renderDelivery();
  fireEvent.click(
    await screen.findByRole("button", { name: "展开构建 · tkt_first" }),
  );
  fireEvent.click(
    await screen.findByRole("button", {
      name: "展开部署 · tkt_first · cir_first",
    }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "下一页" }));
  fireEvent.click(await screen.findByRole("button", { name: "重试本页部署" }));
  await screen.findByText("该工单暂无可读的构建关联。");
  expect(deployments.mock.calls[2]![4]).toBe("deployment-next");
  expect(builds).toHaveBeenCalledTimes(2);
  expect(builds.mock.calls[1]![3]).toBeUndefined();
  expect(screen.queryByRole("link", { name: "cir_first" })).toBeNull();
  expect(
    screen.getByRole("link", { name: "First delivery · tkt_first" }),
  ).toBeTruthy();
});

it("distinguishes equal titles, equal component names and the same run under two Tickets", async () => {
  const twin = { ...ticket, id: other.id };
  const secondRun = {
    ...run,
    id: "cir_second",
    component: { ...run.component, id: "cmp_other" },
  };
  vi.spyOn(threadDeliveryClient, "tickets").mockResolvedValue(
    page([ticket, twin]),
  );
  vi.spyOn(threadDeliveryClient, "runs").mockResolvedValue(
    page([run, secondRun]),
  );
  const deps = vi
    .spyOn(threadDeliveryClient, "deployments")
    .mockResolvedValue(page([deployment]));
  renderDelivery();
  for (const item of [ticket, twin]) {
    const title = item.title + " · " + item.id;
    const link = await screen.findByRole("link", { name: title });
    expect(link.textContent).toBe(title);
    expect(link).toHaveProperty(
      "pathname",
      "/workspaces/wrk_test/tickets/" + item.id,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "展开构建 · " + item.id }),
    );
    const builds = within(
      screen.getByRole("region", { name: title + " 的构建" }),
    );
    for (const build of [run, secondRun]) {
      const { name, id } = build.component;
      const component = await builds.findByRole("link", {
        name: name + " · " + id,
      });
      expect(component).toHaveProperty(
        "pathname",
        "/workspaces/wrk_test/components/" + id,
      );
      expect(component.textContent).toBe(name + " · " + id);
      expect(builds.getByRole("link", { name: build.id })).toHaveProperty(
        "pathname",
        "/workspaces/wrk_test/ci-runs/" + build.id,
      );
    }
    const source = item.id + " · " + run.id;
    fireEvent.click(
      screen.getByRole("button", { name: "展开部署 · " + source }),
    );
    const panel = screen.getByRole("region", { name: source + " 的部署" });
    await within(panel).findByRole("link", { name: "部署 " + deployment.id });
    expect(
      screen.getByRole("button", { name: "收起部署 · " + source }),
    ).toBeTruthy();
  }
  expect(deps.mock.calls.map((c) => c.slice(2, 4))).toEqual([
    [ticket.id, run.id],
    [twin.id, run.id],
  ]);
  fireEvent.click(
    screen.getByRole("button", { name: "收起构建 · " + ticket.id }),
  );
  expect(
    screen.queryByRole("region", { name: "tkt_first · cir_first 的部署" }),
  ).toBeNull();
  expect(
    screen.getByRole("region", { name: "tkt_second · cir_first 的部署" }),
  ).toBeTruthy();
});
