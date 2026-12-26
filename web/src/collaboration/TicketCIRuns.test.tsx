import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ciRunTraceClient,
  type TicketRun,
} from "../nexus-view/ci-run-trace-api";
import { useExecutionWrite } from "./execution-write";
import { ComponentRunList, TicketCIRuns as BuildPanel } from "./TicketCIRuns";
import { AuthRequestError } from "../auth/api";
import {
  componentLabel,
  deliveryConfigurationClient,
  type DeliveryObject,
} from "../workspace/delivery-configuration-api";

function TicketCIRuns(
  props: Omit<
    React.ComponentProps<typeof BuildPanel>,
    "write" | "ticketTitle" | "projectID" | "onReadOnly"
  >,
) {
  const write = useExecutionWrite(props);
  return (
    <BuildPanel
      {...props}
      ticketTitle="核对构建"
      projectID="prj_main"
      write={write}
      onReadOnly={write.clear}
    />
  );
}

const run: TicketRun = {
  id: "cir_first",
  linkID: "lnk_first",
  canUnlink: true,
  status: "failed",
  completedAt: "2026-11-15T01:02:03Z",
  component: { id: "cmp_service", name: "Synthetic service" },
};
const component: DeliveryObject = {
  ...run.component,
  kind: "component",
  key: "service",
  ownerTeamID: "tem_main",
  category: "service",
  status: "active",
  canManage: false,
  canGrant: false,
  canRevoke: false,
  canLinkRepository: false,
};
const page = (items: TicketRun[], canLink = true) => ({
  items,
  nextCursor: null,
  canLink,
});

afterEach(() => vi.restoreAllMocks());

describe("Ticket build trace", () => {
  it("retries the same component build page without write controls and rechecks access on restore", async () => {
    const load = vi
      .spyOn(ciRunTraceClient, "candidates")
      .mockResolvedValueOnce({ items: [run], nextCursor: "next" })
      .mockRejectedValueOnce(
        new AuthRequestError("构建列表暂时不可用", { status: 503 }),
      )
      .mockResolvedValueOnce({
        items: [{ ...run, id: "cir_second", status: "canceled" }],
        nextCursor: null,
      })
      .mockResolvedValueOnce({ items: [run], nextCursor: "next" })
      .mockRejectedValueOnce(
        new AuthRequestError("组件不可读", { status: 404 }),
      );
    const deny = vi.fn();
    render(
      <ComponentRunList
        workspace="wrk_test"
        component="cmp_service"
        onUnavailable={deny}
        onSessionExpired={vi.fn()}
      />,
    );
    expect(
      (await screen.findByRole("link", { name: "cir_first" })).getAttribute(
        "href",
      ),
    ).toBe("/workspaces/wrk_test/ci-runs/cir_first");
    expect(screen.queryByRole("button", { name: /选择|关联/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    expect(screen.queryByRole("link", { name: "cir_first" })).toBeNull();
    await screen.findByText("构建列表暂时不可用");
    fireEvent.click(screen.getByRole("button", { name: "重试本页构建" }));
    await screen.findByRole("link", { name: "cir_second" });
    expect(screen.getByText(/已取消/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "上一页" }));
    await screen.findByRole("link", { name: "cir_first" });
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    await waitFor(() => expect(deny).toHaveBeenCalledOnce());
    expect(screen.queryByRole("link")).toBeNull();
    expect(
      load.mock.calls.map(([ws, component, after]) => [ws, component, after]),
    ).toEqual(
      [undefined, "next", "next", undefined, undefined].map((after) => [
        "wrk_test",
        "cmp_service",
        after,
      ]),
    );
  });
  it("retries a failed candidate page without selecting or writing until the user confirms", async () => {
    const second = { ...run, id: "cir_second" };
    const candidates = vi
      .spyOn(ciRunTraceClient, "candidates")
      .mockResolvedValueOnce({ items: [run], nextCursor: "next" })
      .mockRejectedValueOnce(
        new AuthRequestError("构建列表暂时不可用", { status: 503 }),
      )
      .mockResolvedValueOnce({ items: [second], nextCursor: null });
    vi.spyOn(deliveryConfigurationClient, "list").mockResolvedValue({
      items: [component],
      nextCursor: null,
    });
    vi.spyOn(ciRunTraceClient, "ticketRuns").mockResolvedValue(page([]));
    const write = vi.spyOn(ciRunTraceClient, "write").mockResolvedValue();
    render(
      <TicketCIRuns
        workspace="wrk_test"
        ticket="tkt_first"
        onUnavailable={vi.fn()}
        onSessionExpired={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "选择构建" }));
    fireEvent.click(
      await screen.findByRole("button", { name: componentLabel(component) }),
    );
    const picker = within(screen.getByRole("region", { name: "选择 CI Run" }));
    await picker.findByRole("button", { name: "选择 cir_first" });
    fireEvent.click(picker.getByRole("button", { name: "下一页" }));
    await picker.findByText("构建列表暂时不可用");
    fireEvent.click(picker.getByRole("button", { name: "重试本页构建" }));
    const select = await picker.findByRole("button", {
      name: "选择 cir_second",
    });
    expect(screen.queryByRole("region", { name: "确认构建关联" })).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(picker.queryByRole("link")).toBeNull();

    fireEvent.click(select);
    expect(await screen.findByText("确认关联 cir_second")).toBeTruthy();
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认关联构建" }));
    await screen.findByText("操作已确认。");
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]!.slice(0, 3)).toEqual([
      "wrk_test",
      "tkt_first",
      { run: second.id },
    ]);
    expect(candidates.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "next",
      "next",
    ]);
  });
  it("recovers the same component candidate page and writes only the explicitly confirmed build", async () => {
    const second = { ...component, id: "cmp_second", name: "Second Component" };
    const candidate = { ...run, component: second, id: "cir_candidate" };
    const first = { items: [component], nextCursor: "more-components" };
    const later = { items: [second], nextCursor: null };
    const temporary = new AuthRequestError("候选组件暂时不可读", {
      status: 503,
    });
    const components = vi
      .spyOn(deliveryConfigurationClient, "list")
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(temporary)
      .mockResolvedValueOnce(later)
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(temporary)
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(later);
    const runs = vi
      .spyOn(ciRunTraceClient, "ticketRuns")
      .mockResolvedValueOnce({ ...page([run]), nextCursor: "more-builds" })
      .mockResolvedValueOnce(
        page([{ ...run, id: "cir_second", linkID: "lnk_second" }]),
      )
      .mockResolvedValue(page([candidate]));
    const candidates = vi
      .spyOn(ciRunTraceClient, "candidates")
      .mockResolvedValue({ items: [candidate], nextCursor: null });
    const write = vi.spyOn(ciRunTraceClient, "write").mockResolvedValue();
    render(
      <TicketCIRuns
        workspace="wrk_test"
        ticket="tkt_first"
        onSessionExpired={vi.fn()}
        onUnavailable={vi.fn()}
      />,
    );
    await screen.findByRole("link", { name: run.id });
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await screen.findByRole("link", { name: "cir_second" });
    fireEvent.click(screen.getByRole("button", { name: "选择构建" }));
    const picker = within(screen.getByRole("region", { name: "选择组件" }));
    const failNext = async () => {
      await picker.findByRole("button", { name: componentLabel(component) });
      fireEvent.click(picker.getByRole("button", { name: "下一页" }));
      await picker.findByText("候选组件暂时不可读");
      expect(
        picker.queryByRole("button", { name: componentLabel(component) }),
      ).toBeNull();
    };
    await failNext();
    fireEvent.click(picker.getByRole("button", { name: "重试本页候选组件" }));
    await picker.findByRole("button", { name: componentLabel(second) });
    fireEvent.click(picker.getByRole("button", { name: "上一页" }));
    await failNext();
    fireEvent.click(picker.getByRole("button", { name: "返回本层首页" }));
    await picker.findByRole("button", { name: componentLabel(component) });
    fireEvent.click(picker.getByRole("button", { name: "下一页" }));
    const chooseComponent = await picker.findByRole("button", {
      name: componentLabel(second),
    });
    expect(screen.getByRole("link", { name: "cir_second" })).toBeTruthy();
    expect(runs.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "more-builds",
    ]);
    expect(components.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "more-components",
      "more-components",
      undefined,
      "more-components",
      undefined,
      "more-components",
    ]);
    expect(candidates).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();

    fireEvent.click(chooseComponent);
    fireEvent.click(
      await screen.findByRole("button", { name: "选择 cir_candidate" }),
    );
    expect(candidates.mock.calls[0]!.slice(0, 3)).toEqual([
      "wrk_test",
      second.id,
      undefined,
    ]);
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认关联构建" }));
    await screen.findByText("操作已确认。");
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]!.slice(0, 3)).toEqual([
      "wrk_test",
      "tkt_first",
      { run: candidate.id },
    ]);
  });
  it("reports workspace access loss when retrying the component candidates", async () => {
    vi.spyOn(ciRunTraceClient, "ticketRuns").mockResolvedValue(page([run]));
    const directory = vi
      .spyOn(deliveryConfigurationClient, "list")
      .mockResolvedValueOnce({
        items: [component],
        nextCursor: "more-components",
      })
      .mockRejectedValueOnce(
        new AuthRequestError("候选组件暂时不可读", { status: 503 }),
      )
      .mockRejectedValueOnce(
        new AuthRequestError("工作区不可读取", { status: 404 }),
      );
    const write = vi.spyOn(ciRunTraceClient, "write").mockResolvedValue();
    const unavailable = vi.fn();
    render(
      <TicketCIRuns
        workspace="wrk_test"
        ticket="tkt_first"
        onSessionExpired={vi.fn()}
        onUnavailable={unavailable}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "选择构建" }));
    const picker = within(screen.getByRole("region", { name: "选择组件" }));
    await picker.findByRole("button", { name: componentLabel(component) });
    fireEvent.click(picker.getByRole("button", { name: "下一页" }));
    await picker.findByText("候选组件暂时不可读");
    expect(unavailable).not.toHaveBeenCalled();
    fireEvent.click(picker.getByRole("button", { name: "重试本页候选组件" }));
    await waitFor(() => expect(unavailable).toHaveBeenCalledOnce());
    expect(
      picker.queryByRole("button", { name: componentLabel(component) }),
    ).toBeNull();
    expect(directory.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "more-components",
      "more-components",
    ]);
    expect(write).not.toHaveBeenCalled();
  });

  it("returns from association confirmation to the same component and page before selecting a different build", async () => {
    const mainSecond = page([
      { ...run, id: "cir_linked", linkID: "lnk_second" },
    ]);
    let confirmAccess!: (value: typeof mainSecond) => void;
    const runs = vi
      .spyOn(ciRunTraceClient, "ticketRuns")
      .mockResolvedValueOnce({ ...page([]), nextCursor: "related-next" })
      .mockResolvedValueOnce(mainSecond)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          confirmAccess = resolve;
        }),
      )
      .mockResolvedValue(mainSecond);
    const directory = vi
      .spyOn(deliveryConfigurationClient, "list")
      .mockResolvedValue({ items: [component], nextCursor: null });
    const old = { ...run, id: "cir_old_choice" };
    const replacement = { ...run, id: "cir_new_choice" };
    const candidates = vi
      .spyOn(ciRunTraceClient, "candidates")
      .mockResolvedValueOnce({ items: [run], nextCursor: "candidate-next" })
      .mockResolvedValueOnce({ items: [old], nextCursor: null })
      .mockRejectedValueOnce(
        new AuthRequestError("构建暂时不可读", { status: 503 }),
      )
      .mockResolvedValueOnce({ items: [replacement], nextCursor: null });
    const write = vi.spyOn(ciRunTraceClient, "write").mockResolvedValue();
    render(
      <TicketCIRuns
        workspace="wrk_test"
        ticket="tkt_first"
        onSessionExpired={vi.fn()}
        onUnavailable={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "下一页" }));
    await screen.findByRole("link", { name: "cir_linked" });
    fireEvent.click(screen.getByRole("button", { name: "选择构建" }));
    fireEvent.click(
      await screen.findByRole("button", { name: componentLabel(component) }),
    );
    const picker = within(screen.getByRole("region", { name: "选择 CI Run" }));
    await picker.findByRole("button", { name: "选择 cir_first" });
    fireEvent.click(picker.getByRole("button", { name: "下一页" }));
    fireEvent.click(
      await picker.findByRole("button", { name: "选择 cir_old_choice" }),
    );
    const review = within(screen.getByRole("region", { name: "确认构建关联" }));
    expect(review.getByText("确认关联 cir_old_choice")).toBeTruthy();

    fireEvent.click(review.getByRole("button", { name: "返回" }));
    expect(screen.queryByRole("region", { name: "确认构建关联" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "选择 cir_old_choice" }),
    ).toBeNull();
    expect(write).not.toHaveBeenCalled();
    await waitFor(() => expect(runs).toHaveBeenCalledTimes(3));
    await act(async () => confirmAccess(mainSecond));
    await picker.findByText("构建暂时不可读");
    fireEvent.click(picker.getByRole("button", { name: "重试本页构建" }));
    const nextChoice = await picker.findByRole("button", {
      name: "选择 cir_new_choice",
    });
    expect(directory).toHaveBeenCalledOnce();
    expect(runs.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "related-next",
      "related-next",
    ]);
    expect(candidates.mock.calls.map(([, id, after]) => [id, after])).toEqual([
      [component.id, undefined],
      [component.id, "candidate-next"],
      [component.id, "candidate-next"],
      [component.id, "candidate-next"],
    ]);
    expect(screen.getByRole("link", { name: "cir_linked" })).toBeTruthy();
    fireEvent.click(nextChoice);
    expect(screen.getByText("确认关联 cir_new_choice")).toBeTruthy();
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认关联构建" }));
    await screen.findByText("操作已确认。");
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]!.slice(0, 3)).toEqual([
      "wrk_test",
      "tkt_first",
      { run: replacement.id },
    ]);
  });

  it("closes association editing if returning to build candidates finds the Ticket has become read-only", async () => {
    const runs = vi
      .spyOn(ciRunTraceClient, "ticketRuns")
      .mockResolvedValueOnce(page([]))
      .mockResolvedValueOnce(page([{ ...run, canUnlink: false }], false));
    vi.spyOn(deliveryConfigurationClient, "list").mockResolvedValue({
      items: [component],
      nextCursor: null,
    });
    const candidates = vi
      .spyOn(ciRunTraceClient, "candidates")
      .mockResolvedValueOnce({ items: [run], nextCursor: null })
      .mockImplementation(() => new Promise(() => {}));
    const write = vi.spyOn(ciRunTraceClient, "write").mockResolvedValue();
    const unavailable = vi.fn();
    render(
      <TicketCIRuns
        workspace="wrk_test"
        ticket="tkt_first"
        onSessionExpired={vi.fn()}
        onUnavailable={unavailable}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "选择构建" }));
    fireEvent.click(
      await screen.findByRole("button", { name: componentLabel(component) }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "选择 cir_first" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "返回" }));
    await screen.findByRole("link", { name: "cir_first" });
    expect(runs).toHaveBeenCalledTimes(2);
    expect(candidates.mock.calls[1]![3].aborted).toBe(true);
    expect(screen.queryByRole("region", { name: "选择 CI Run" })).toBeNull();
    expect(screen.queryByRole("button", { name: "选择构建" })).toBeNull();
    expect(screen.queryByRole("button", { name: "确认关联构建" })).toBeNull();
    expect(unavailable).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("clears a denied component on return and reads the component directory again", async () => {
    vi.spyOn(ciRunTraceClient, "ticketRuns").mockResolvedValue(page([run]));
    const remaining = {
      ...component,
      id: "cmp_other",
      name: "Other Component",
    };
    const directory = vi
      .spyOn(deliveryConfigurationClient, "list")
      .mockResolvedValueOnce({
        items: [component, remaining],
        nextCursor: null,
      })
      .mockResolvedValueOnce({ items: [remaining], nextCursor: null });
    vi.spyOn(ciRunTraceClient, "candidates")
      .mockResolvedValueOnce({ items: [run], nextCursor: null })
      .mockRejectedValueOnce(
        new AuthRequestError("原组件不可读取", { status: 404 }),
      );
    const unavailable = vi.fn();
    render(
      <TicketCIRuns
        workspace="wrk_test"
        ticket="tkt_first"
        onSessionExpired={vi.fn()}
        onUnavailable={unavailable}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "选择构建" }));
    fireEvent.click(
      await screen.findByRole("button", { name: componentLabel(component) }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "选择 cir_first" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "返回" }));
    await screen.findByText("原组件当前不可读取，请重新选择。");
    await screen.findByRole("button", { name: componentLabel(remaining) });
    expect(
      screen.queryByRole("button", { name: componentLabel(component) }),
    ).toBeNull();
    expect(screen.queryByRole("region", { name: "选择 CI Run" })).toBeNull();
    expect(screen.getByRole("link", { name: run.id })).toBeTruthy();
    expect(directory).toHaveBeenCalledTimes(2);
    expect(unavailable).not.toHaveBeenCalled();
  });

  it("drops an outstanding return read and its selection when switching Tickets", async () => {
    vi.spyOn(ciRunTraceClient, "ticketRuns").mockResolvedValue(page([]));
    vi.spyOn(deliveryConfigurationClient, "list").mockResolvedValue({
      items: [component],
      nextCursor: null,
    });
    let finish!: (value: { items: TicketRun[]; nextCursor: null }) => void;
    const candidates = vi
      .spyOn(ciRunTraceClient, "candidates")
      .mockResolvedValueOnce({ items: [run], nextCursor: null })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
    const write = vi.spyOn(ciRunTraceClient, "write").mockResolvedValue();
    const props = {
      workspace: "wrk_test",
      onSessionExpired: vi.fn(),
      onUnavailable: vi.fn(),
    };
    const view = render(
      <TicketCIRuns key="tkt_first" ticket="tkt_first" {...props} />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "选择构建" }));
    fireEvent.click(
      await screen.findByRole("button", { name: componentLabel(component) }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "选择 cir_first" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "返回" }));
    await waitFor(() => expect(candidates).toHaveBeenCalledTimes(2));
    view.rerender(
      <TicketCIRuns key="tkt_second" ticket="tkt_second" {...props} />,
    );
    expect(candidates.mock.calls[1]![3].aborted).toBe(true);
    await act(async () => finish({ items: [run], nextCursor: null }));
    await screen.findByRole("button", { name: "选择构建" });
    expect(screen.queryByRole("button", { name: "选择 cir_first" })).toBeNull();
    expect(screen.queryByRole("region", { name: "确认构建关联" })).toBeNull();
    expect(write).not.toHaveBeenCalled();
  });
  it("discards unconfirmed unlinks in both paging directions and writes only the reselected link", async () => {
    const second = { ...run, id: "cir_second", linkID: "lnk_second" };
    const first = { ...page([run]), nextCursor: "next" };
    const load = vi
      .spyOn(ciRunTraceClient, "ticketRuns")
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(
        new AuthRequestError("关联构建暂时不可用", { status: 503 }),
      )
      .mockResolvedValueOnce(page([second]))
      .mockResolvedValue(first);
    const write = vi.spyOn(ciRunTraceClient, "write").mockResolvedValue();
    render(
      <TicketCIRuns
        workspace="wrk_test"
        ticket="tkt_first"
        onSessionExpired={vi.fn()}
        onUnavailable={vi.fn()}
      />,
    );
    const select = async (id: string) => {
      await screen.findByRole("link", { name: id });
      fireEvent.click(
        screen.getByRole("button", {
          name: `解除关联 ${id} · Synthetic service · cmp_service`,
        }),
      );
      expect(screen.getByText(`确认解除 ${id}`)).toBeTruthy();
    };
    await select(run.id);
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await screen.findByText("关联构建暂时不可用");
    expect(screen.queryByRole("region", { name: "确认构建关联" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重试本页关联构建" }));
    await screen.findByRole("link", { name: second.id });
    expect(screen.queryByRole("region", { name: "确认构建关联" })).toBeNull();
    await select(second.id);
    fireEvent.click(screen.getByRole("button", { name: "上一页" }));
    await screen.findByRole("link", { name: run.id });
    expect(screen.queryByRole("region", { name: "确认构建关联" })).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(load.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "next",
      "next",
      undefined,
    ]);

    await select(run.id);
    fireEvent.click(screen.getByRole("button", { name: "确认解除构建" }));
    await screen.findByText("操作已确认。");
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]!.slice(0, 3)).toEqual([
      "wrk_test",
      "tkt_first",
      { link: run.linkID },
    ]);
  });

  it("retries an uncertain unlink after a failed page read with the same operation and exact link", async () => {
    const load = vi
      .spyOn(ciRunTraceClient, "ticketRuns")
      .mockResolvedValueOnce({ ...page([run]), nextCursor: "next" })
      .mockRejectedValueOnce(
        new AuthRequestError("关联构建暂时不可用", { status: 503 }),
      )
      .mockResolvedValueOnce(
        page([{ ...run, id: "cir_second", linkID: "lnk_second" }]),
      )
      .mockImplementation(async (_workspace, _ticket, after) =>
        page(after ? [] : [{ ...run, id: "cir_kept", linkID: "lnk_kept" }]),
      );
    const write = vi
      .spyOn(ciRunTraceClient, "write")
      .mockRejectedValueOnce(new TypeError("unknown result"))
      .mockResolvedValueOnce(undefined);
    render(
      <TicketCIRuns
        workspace="wrk_test"
        ticket="tkt_first"
        onSessionExpired={vi.fn()}
        onUnavailable={vi.fn()}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /^解除关联 cir_first / }),
    );
    fireEvent.click(screen.getByRole("button", { name: "确认解除构建" }));
    const retryName =
      "重试原操作 · 解除构建关联 · cir_first · 工单 tkt_first · 关联 lnk_first";
    await screen.findByRole("button", { name: retryName });
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await screen.findByText("关联构建暂时不可用");
    expect(screen.queryByRole("button", { name: retryName })).toBeNull();
    expect(write).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "重试本页关联构建" }));
    await screen.findByRole("link", { name: "cir_second" });
    expect(write).toHaveBeenCalledTimes(1);
    fireEvent.click(await screen.findByRole("button", { name: retryName }));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    const [first, retry] = write.mock.calls;
    expect(first!.slice(0, 4)).toEqual([
      "wrk_test",
      "tkt_first",
      { link: "lnk_first" },
      expect.any(String),
    ]);
    expect(retry!.slice(0, 4)).toEqual(first!.slice(0, 4));
    await screen.findByRole("link", { name: "cir_kept" });
    expect(load.mock.calls.at(-1)![2]).toBeUndefined();
    expect(screen.queryByRole("button", { name: "上一页" })).toBeNull();
    expect(screen.queryByRole("button", { name: retryName })).toBeNull();
  });

  it("can return to the first build page, discards a pending retry on write loss and reports a denied read", async () => {
    const first = { ...page([run]), nextCursor: "next" };
    const readonly = {
      ...page([{ ...run, canUnlink: false }], false),
      nextCursor: "next",
    };
    const temporary = new AuthRequestError("关联构建暂时不可用", {
      status: 503,
    });
    const load = vi
      .spyOn(ciRunTraceClient, "ticketRuns")
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(temporary)
      .mockResolvedValueOnce(readonly)
      .mockRejectedValueOnce(temporary)
      .mockResolvedValueOnce(
        page([{ ...run, id: "cir_second", linkID: "lnk_second" }]),
      )
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(temporary)
      .mockRejectedValueOnce(
        new AuthRequestError("工单不可读", { status: 404 }),
      );
    const write = vi
      .spyOn(ciRunTraceClient, "write")
      .mockRejectedValueOnce(new TypeError("unknown result"));
    const unavailable = vi.fn();
    render(
      <TicketCIRuns
        workspace="wrk_test"
        ticket="tkt_first"
        onSessionExpired={vi.fn()}
        onUnavailable={unavailable}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /^解除关联 cir_first / }),
    );
    fireEvent.click(screen.getByRole("button", { name: "确认解除构建" }));
    await screen.findByText("结果尚未确认，可重试原操作。");
    const failNextPage = async () => {
      fireEvent.click(screen.getByRole("button", { name: "下一页" }));
      await screen.findByText("关联构建暂时不可用");
      expect(screen.queryByRole("link", { name: run.id })).toBeNull();
      expect(screen.queryByRole("button", { name: /重试原操作/ })).toBeNull();
    };
    await failNextPage();
    fireEvent.click(screen.getByRole("button", { name: "返回本层首页" }));
    await screen.findByRole("link", { name: run.id });
    expect(screen.queryByRole("button", { name: "选择构建" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /^解除关联 cir_first / }),
    ).toBeNull();
    await failNextPage();
    fireEvent.click(screen.getByRole("button", { name: "重试本页关联构建" }));
    await screen.findByRole("link", { name: "cir_second" });
    expect(screen.getByRole("button", { name: "选择构建" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /重试原操作/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "上一页" }));
    await screen.findByRole("link", { name: run.id });
    await failNextPage();
    fireEvent.click(screen.getByRole("button", { name: "重试本页关联构建" }));
    await waitFor(() => expect(unavailable).toHaveBeenCalledOnce());
    expect(screen.queryByRole("link")).toBeNull();
    expect(write).toHaveBeenCalledTimes(1);
    expect(load.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "next",
      undefined,
      "next",
      "next",
      undefined,
      "next",
      "next",
    ]);
  });

  it("recovers build history without moving the main list and pairs the original link across pages", async () => {
    const original = {
      id: "evt_original",
      runID: run.id,
      linkID: "lnk_original",
      state: "active" as const,
      at: "2026-12-06T01:00:00Z",
      actor: "usr_contributor",
    };
    const removed = {
      ...original,
      id: "evt_removed",
      state: "removed" as const,
      at: "2026-12-06T02:00:00Z",
    };
    const relinked = {
      ...original,
      id: "evt_relinked",
      linkID: "lnk_new",
      at: "2026-12-06T03:00:00Z",
    };
    const runs = vi
      .spyOn(ciRunTraceClient, "ticketRuns")
      .mockResolvedValueOnce({
        ...page([{ ...run, linkID: relinked.linkID }]),
        nextCursor: "more-builds",
      })
      .mockResolvedValueOnce(
        page([{ ...run, id: "cir_second", linkID: "lnk_second" }]),
      );
    const head = { items: [relinked, removed], nextCursor: "earlier" };
    const transient = new AuthRequestError("构建历史暂时不可读", {
      status: 503,
    });
    const read = vi
      .spyOn(ciRunTraceClient, "history")
      .mockResolvedValueOnce(head)
      .mockRejectedValueOnce(transient)
      .mockResolvedValueOnce({ items: [original], nextCursor: null })
      .mockResolvedValueOnce(head)
      .mockRejectedValueOnce(transient)
      .mockResolvedValueOnce(head);
    const write = vi.spyOn(ciRunTraceClient, "write").mockResolvedValue();
    render(
      <TicketCIRuns
        workspace="wrk_test"
        ticket="tkt_first"
        onSessionExpired={vi.fn()}
        onUnavailable={vi.fn()}
      />,
    );
    await screen.findByRole("link", { name: run.id });
    fireEvent.click(screen.getByRole("button", { name: "下一页" }));
    await screen.findByRole("link", { name: "cir_second" });
    fireEvent.click(
      await screen.findByRole("button", { name: "构建关联历史" }),
    );
    const history = within(
      screen.getByRole("region", { name: "构建关联历史" }),
    );
    const [newRow, removedRow] = await history.findAllByRole("listitem");
    expect(newRow!.textContent).toContain(`关联 ${run.id}`);
    expect(within(newRow!).getByText(relinked.linkID)).toBeTruthy();
    expect(removedRow!.textContent).toContain(`解除 ${run.id}`);
    expect(within(removedRow!).getByText(original.linkID)).toBeTruthy();

    const failEarlier = async () => {
      fireEvent.click(history.getByRole("button", { name: "下一页" }));
      await history.findByText("构建历史暂时不可读");
      expect(history.queryByRole("listitem")).toBeNull();
    };
    await failEarlier();
    fireEvent.click(
      history.getByRole("button", { name: "重试本页构建关联历史" }),
    );
    const originalRow = await history.findByRole("listitem");
    expect(originalRow.textContent).toContain(`关联 ${run.id}`);
    expect(within(originalRow).getByText(original.linkID)).toBeTruthy();
    expect(history.queryByText(relinked.linkID)).toBeNull();
    fireEvent.click(history.getByRole("button", { name: "上一页" }));
    await history.findByText(relinked.linkID);
    await failEarlier();
    fireEvent.click(history.getByRole("button", { name: "返回本层首页" }));
    await history.findByText(relinked.linkID);
    expect(screen.getByRole("link", { name: "cir_second" })).toBeTruthy();
    expect(runs.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      "more-builds",
    ]);
    expect(read.mock.calls.map((call) => call[2])).toEqual([
      undefined,
      "earlier",
      "earlier",
      undefined,
      "earlier",
      undefined,
    ]);
    expect(write).not.toHaveBeenCalled();
  });

  it("reports lost Ticket access on a history retry during an uncertain write", async () => {
    vi.spyOn(ciRunTraceClient, "ticketRuns").mockResolvedValue(page([run]));
    const write = vi
      .spyOn(ciRunTraceClient, "write")
      .mockRejectedValue(new TypeError("unknown result"));
    const read = vi
      .spyOn(ciRunTraceClient, "history")
      .mockRejectedValueOnce(
        new AuthRequestError("构建历史暂时不可读", { status: 503 }),
      )
      .mockRejectedValueOnce(
        new AuthRequestError("工单不可读", { status: 404 }),
      );
    const unavailable = vi.fn();
    render(
      <TicketCIRuns
        workspace="wrk_test"
        ticket="tkt_first"
        onSessionExpired={vi.fn()}
        onUnavailable={unavailable}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /^解除关联 cir_first / }),
    );
    fireEvent.click(screen.getByRole("button", { name: "确认解除构建" }));
    await screen.findByText("结果尚未确认，可重试原操作。");
    fireEvent.click(screen.getByRole("button", { name: "构建关联历史" }));
    const history = within(
      screen.getByRole("region", { name: "构建关联历史" }),
    );
    await history.findByText("构建历史暂时不可读");
    expect(history.queryByRole("button", { name: "返回本层首页" })).toBeNull();
    fireEvent.click(
      history.getByRole("button", { name: "重试本页构建关联历史" }),
    );
    await waitFor(() => expect(unavailable).toHaveBeenCalledOnce());
    expect(history.queryByRole("listitem")).toBeNull();
    expect(screen.queryByRole("button", { name: /重试原操作/ })).toBeNull();
    expect(read.mock.calls.map(([, , after]) => after)).toEqual([
      undefined,
      undefined,
    ]);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("drops late data after switching Tickets and hides actions for a read-only page", async () => {
    let resolveFirst: (value: ReturnType<typeof page>) => void = () => {};
    const stale = new Promise<ReturnType<typeof page>>((resolve) => {
      resolveFirst = resolve;
    });
    const load = vi
      .spyOn(ciRunTraceClient, "ticketRuns")
      .mockReturnValueOnce(stale)
      .mockResolvedValueOnce(
        page([{ ...run, id: "cir_second", canUnlink: false }], false),
      );
    const expired = vi.fn();
    const unavailable = vi.fn();
    const view = render(
      <TicketCIRuns
        key="first"
        workspace="wrk_test"
        ticket="tkt_first"
        onSessionExpired={expired}
        onUnavailable={unavailable}
      />,
    );
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    view.rerender(
      <TicketCIRuns
        key="second"
        workspace="wrk_test"
        ticket="tkt_second"
        onSessionExpired={expired}
        onUnavailable={unavailable}
      />,
    );
    expect(
      await screen.findByRole("link", { name: "cir_second" }),
    ).toBeTruthy();
    expect(load.mock.calls[0]![3].aborted).toBe(true);
    await act(async () => resolveFirst(page([run])));
    expect(screen.queryByRole("link", { name: "cir_first" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /选择构建|解除关联/ }),
    ).toBeNull();
  });
});
