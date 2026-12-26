import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { ciRunTraceClient } from "../nexus-view/ci-run-trace-api";
import { ticket } from "../test/collaboration-page";
import { component, relations, openTicket } from "../test/ticket-relations";
import { CollaborationRequestError } from "./api";

const build = (key: string) => ({
  id: "cir_" + key,
  component: { id: "cmp_" + key, name: "网关服务" },
  status: "failed" as const,
  completedAt: "2026-10-15T06:40:00Z",
});
const page = (canLink = true, linkID = "lnk_original") => ({
  items: [{ ...build("west"), linkID, canUnlink: canLink }],
  canLink,
  nextCursor: null,
});
const panel = () => within(screen.getByRole("region", { name: "关联构建" }));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const find = (name: string | RegExp) => screen.findByRole("button", { name });
const retry = /^重试原操作/;
const failure = (status: number, code?: string) =>
  new AuthRequestError("读取失败", { status, code });
const focus = () => fireEvent.focus(window);
const transition = (event: string) =>
  fireEvent(window, new PageTransitionEvent(event, { persisted: true }));

afterEach(() => vi.restoreAllMocks());

async function open() {
  const view = await openTicket(page());
  view.candidates.mockResolvedValue({
    items: ["east", "west"].map((key) => ({
      ...component(key),
      name: "网关服务",
    })),
    nextCursor: null,
  });
  vi.spyOn(ciRunTraceClient, "candidates").mockResolvedValue({
    items: [build("east")],
    nextCursor: null,
  });
  const write = vi.spyOn(ciRunTraceClient, "write").mockResolvedValue();
  await find("选择构建");
  return { ...view, write };
}

async function confirm(linking: boolean) {
  if (linking) {
    fireEvent.click(button("选择构建"));
    fireEvent.click(await find("网关服务 · east"));
    fireEvent.click(await find("选择 cir_east"));
  } else fireEvent.click(button(/^解除关联/));
  const review = screen.getByRole("region", { name: "确认构建关联" });
  for (const value of [
    ticket.current.title,
    ticket.current.ref.id,
    ticket.current.project.id,
    linking ? "cir_east" : "cir_west",
    linking ? "cmp_east" : "cmp_west",
    "网关服务",
    "失败",
  ])
    expect(review.textContent).toContain(value);
  expect(review.querySelector("time")?.dateTime).toBe(
    build("east").completedAt,
  );
  if (!linking) expect(review.textContent).toContain("lnk_original");
  return button(linking ? "确认关联构建" : "确认解除构建");
}

async function loseReceipt(linking: boolean) {
  const view = await open();
  view.write.mockRejectedValueOnce(new TypeError("lost receipt"));
  fireEvent.click(await confirm(linking));
  await find(retry);
  expect(view.write.mock.calls[0]!.slice(0, 4)).toEqual([
    "wrk_main",
    ticket.current.ref.id,
    linking ? { run: "cir_east" } : { link: "lnk_original" },
    expect.stringMatching(/.+/),
  ]);
  return view;
}

function expectHidden() {
  expect(
    screen.queryByRole("heading", { name: ticket.current.title }),
  ).toBeNull();
  for (const name of ["涉及组件", "关联构建"])
    expect(screen.queryByRole("region", { name })).toBeNull();
  expect(screen.queryByRole("button", { name: retry })).toBeNull();
}

describe.each(["link", "unlink"])("Ticket CI Run %s", (kind) => {
  const linking = kind === "link";
  it.each(["focus", "restore", "temporary failure"])(
    "keeps only the original command through %s and a CSRF refusal",
    async (mode) => {
      const view = await loseReceipt(linking);
      view.ticketRuns.mockResolvedValue(page(true, "lnk_relinked"));
      if (mode === "restore") {
        transition("pagehide");
        expectHidden();
        transition("pageshow");
      } else {
        if (mode === "temporary failure")
          view.loadView.mockRejectedValueOnce(
            new CollaborationRequestError("读取失败", { status: 503 }),
          );
        focus();
        if (mode === "temporary failure") {
          const read = await find("重新读取");
          expectHidden();
          fireEvent.click(read);
        }
      }
      const again = await find(retry);
      expect(again.textContent).toContain(ticket.current.ref.id);
      expect(again.textContent).toContain(linking ? "cir_east" : "cir_west");
      if (!linking) {
        expect(again.textContent).toContain("lnk_original");
        expect(again.textContent).not.toContain("lnk_relinked");
      }
      expect(view.write).toHaveBeenCalledOnce();
      expect(
        panel().queryByRole("button", { name: /选择构建|解除关联/ }),
      ).toBeNull();
      view.write.mockRejectedValueOnce(failure(403, "csrf_failed"));
      fireEvent.click(again);
      await screen.findByText(/安全校验失败/);
      expect(screen.queryByText(/操作未应用/)).toBeNull();
      fireEvent.click(await find(retry));
      await screen.findByText("操作已确认。");
      expect(view.write.mock.calls.map((call) => call.slice(0, 4))).toEqual(
        Array(3).fill(view.write.mock.calls[0]!.slice(0, 4)),
      );
    },
  );
  it("retains an in-flight request across a focus refresh and a later network failure", async () => {
    const view = await open();
    let fail!: (error: Error) => void;
    view.write.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    fireEvent.click(await confirm(linking));
    focus();
    expect(await find("正在提交…")).toHaveProperty("disabled", true);
    await act(async () => fail(new TypeError("lost")));
    fireEvent.click(await find(retry));
    await screen.findByText("操作已确认。");
    expect(view.write.mock.calls[1]!.slice(0, 4)).toEqual(
      view.write.mock.calls[0]!.slice(0, 4),
    );
  });
  it("closes the whole Ticket on write 404 without depending on another list read", async () => {
    const view = await open();
    view.write.mockRejectedValueOnce(failure(404));
    view.ticketRuns.mockRejectedValueOnce(failure(503));
    fireEvent.click(await confirm(linking));
    await find("重新读取");
    expectHidden();
    expect(view.ticketRuns).toHaveBeenCalledOnce();
    expect(view.expired).not.toHaveBeenCalled();
  });
  it("rechecks all controls on a project downgrade and discards sibling confirmation", async () => {
    const view = await open();
    const submit = await confirm(linking);
    fireEvent.click(
      screen.getAllByRole("button", { name: /^解除组件关联/ })[0]!,
    );
    fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
    expect(button("确认解除")).toHaveProperty("disabled", false);
    view.write.mockRejectedValueOnce(failure(403, "forbidden"));
    view.ticketRuns.mockResolvedValue(page(false));
    view.components.mockResolvedValue(relations(false));
    fireEvent.click(submit);
    await waitFor(() => expect(view.loadView).toHaveBeenCalledTimes(2));
    await screen.findByRole("link", { name: "cir_west" });
    await screen.findByRole("link", { name: /模块 api/ });
    expect(screen.queryByLabelText("确认解除这一条关联")).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: /选择构建|解除关联|解除组件关联|重试原操作/,
      }),
    ).toBeNull();
    expect(view.unlink).not.toHaveBeenCalled();
  });
  it.each(["project", "write", "session"])(
    "discards pending on %s loss even after regrant",
    async (loss) => {
      const view = await loseReceipt(linking);
      if (loss === "session") {
        view.write.mockRejectedValueOnce(failure(401));
        fireEvent.click(button(retry));
        await waitFor(() => expect(view.expired).toHaveBeenCalledOnce());
        expectHidden();
        return;
      }
      if (loss === "project")
        view.loadView.mockRejectedValueOnce(
          new CollaborationRequestError("不可读", { status: 404 }),
        );
      else view.ticketRuns.mockResolvedValueOnce(page(false));
      focus();
      if (loss === "project") {
        const read = await find("重新读取");
        expectHidden();
        fireEvent.click(read);
      } else {
        await screen.findByRole("link", { name: "cir_west" });
        expect(panel().queryByRole("button", { name: retry })).toBeNull();
        focus();
      }
      await find("选择构建");
      expect(panel().queryByRole("button", { name: retry })).toBeNull();
      expect(view.write).toHaveBeenCalledOnce();
    },
  );
});
it("distinguishes identical component names and terminal details before confirming a specific relation", async () => {
  const view = await open();
  const choices = vi
    .mocked(ciRunTraceClient.candidates)
    .mockImplementation(async (_ws, id) => ({
      items: [build(id === "cmp_east" ? "east" : "west")],
      nextCursor: null,
    }));
  view.ticketRuns.mockResolvedValue({
    ...page(),
    items: ["east", "west"].map((key) => ({
      ...build(key),
      linkID: "lnk_" + key,
      canUnlink: true,
    })),
  });
  focus();
  fireEvent.click(await find("选择构建"));
  for (const key of ["west", "east"]) {
    fireEvent.click(await find("网关服务 · " + key));
    expect(
      panel().getByRole("heading", { name: "网关服务 · " + key }),
    ).toBeTruthy();
    await find("选择 cir_" + key);
    fireEvent.click(button("更换组件"));
  }
  expect(choices.mock.calls.map(([, id]) => id)).toEqual([
    "cmp_west",
    "cmp_east",
  ]);
  for (const key of ["east", "west"]) {
    const row = panel().getByRole("link", { name: "cir_" + key });
    expect(row.getAttribute("href")).toBe(
      "/workspaces/wrk_main/ci-runs/cir_" + key,
    );
    expect(row.closest("li")?.textContent).toContain("cmp_" + key);
    fireEvent.click(button("解除关联 cir_" + key + " · 网关服务 · cmp_" + key));
    const review = screen.getByRole("region", { name: "确认构建关联" });
    expect(review.textContent).toContain("lnk_" + key);
    expect(review.textContent).toContain("cir_" + key);
    expect(review.textContent).toContain("cmp_" + key);
  }
  expect(view.write).not.toHaveBeenCalled();
  fireEvent.click(button("确认解除构建"));
  await screen.findByText("操作已确认。");
  expect(view.write.mock.calls[0]![2]).toEqual({ link: "lnk_west" });
});

it("clears a build retry when a local component refresh sees a project downgrade", async () => {
  const view = await loseReceipt(false);
  view.components.mockResolvedValue(relations(false));
  view.ticketRuns.mockResolvedValue(page(false));
  fireEvent.click(
    within(screen.getByRole("region", { name: "涉及组件" })).getAllByRole(
      "button",
      { name: "刷新" },
    )[0]!,
  );
  await screen.findByText(/当前仅可读取关联/);
  expect(panel().queryByRole("button", { name: retry })).toBeNull();
  view.components.mockResolvedValue(relations());
  view.ticketRuns.mockResolvedValue(page());
  focus();
  await find("选择构建");
  expect(panel().queryByRole("button", { name: retry })).toBeNull();
  expect(view.write).toHaveBeenCalledOnce();
});
it("discards a sibling confirmation when returning from the build picker reveals a downgrade", async () => {
  const view = await open();
  await confirm(true);
  fireEvent.click(screen.getAllByRole("button", { name: /^解除组件关联/ })[0]!);
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  view.components.mockResolvedValue(relations(false));
  view.ticketRuns.mockResolvedValue(page(false));
  fireEvent.click(panel().getByRole("button", { name: "返回" }));
  await screen.findByText(/当前仅可读取关联/);
  expect(screen.queryByLabelText("确认解除这一条关联")).toBeNull();
  expect(view.loadView).toHaveBeenCalledTimes(2);
  expect(view.write).not.toHaveBeenCalled();
});

it("aborts a command on history denial and ignores its late receipt after regrant", async () => {
  const view = await open();
  let finish!: () => void;
  view.write.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  vi.spyOn(ciRunTraceClient, "history")
    .mockRejectedValueOnce(failure(503))
    .mockRejectedValueOnce(failure(404));
  fireEvent.click(await confirm(false));
  fireEvent.click(button("构建关联历史"));
  fireEvent.click(await find("重试本页构建关联历史"));
  const read = await find("重新读取");
  expectHidden();
  expect(view.write.mock.calls[0]![4].aborted).toBe(true);
  fireEvent.click(read);
  await find("选择构建");
  await act(async () => finish());
  expect(screen.queryByText("操作已确认。")).toBeNull();
  expect(panel().queryByRole("button", { name: retry })).toBeNull();
  expect(view.write).toHaveBeenCalledOnce();
});
