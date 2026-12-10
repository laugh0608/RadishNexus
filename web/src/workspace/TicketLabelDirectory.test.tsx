import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import {
  ticketClassificationClient,
  type LabelEntry,
} from "../collaboration/ticket-classification-api";
import { TicketLabelDirectory } from "./TicketLabelDirectory";

const first: LabelEntry = {
  id: "lbl_a",
  name: "首页标签",
  status: "active",
  revision: 1,
};
const second: LabelEntry = {
  id: "lbl_b",
  name: "续页标签",
  status: "active",
  revision: 1,
};
const failure = new AuthRequestError("目录读取中断", { status: 503 });
const firstPage = { items: [first], nextCursor: "second", canManage: true };
const secondPage = { items: [second], nextCursor: "third", canManage: true };
const readOnly = { items: [first], nextCursor: null, canManage: false };

function setup() {
  render(
    <TicketLabelDirectory
      workspace="wrk_main"
      project="prj_main"
      onSessionExpired={vi.fn()}
      onUnavailable={vi.fn()}
    />,
  );
}

function findButton(name: string) {
  return screen.findByRole("button", { name });
}

afterEach(() => vi.restoreAllMocks());

it("retries the original page or returns to the first page using current label state and permissions", async () => {
  const labels = vi
    .spyOn(ticketClassificationClient, "labels")
    .mockResolvedValueOnce(firstPage)
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce({
      ...secondPage,
      items: [
        { ...second, name: "归档后的名称", status: "archived", revision: 3 },
      ],
    })
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce(readOnly);
  const write = vi.spyOn(ticketClassificationClient, "writeLabel");
  setup();
  fireEvent.click(await findButton("下一页目录"));
  await screen.findByText("目录读取中断");
  expect(screen.queryByText(first.name)).toBeNull();
  fireEvent.click(await findButton("重试本页目录"));

  const row = await screen.findByText("归档后的名称（已归档）");
  expect(within(row).queryByRole("button", { name: "归档" })).toBeNull();
  fireEvent.click(await findButton("下一页目录"));
  fireEvent.click(await findButton("返回本层首页"));
  await screen.findByText(first.name);
  expect(screen.queryByRole("button", { name: "改名" })).toBeNull();
  expect(screen.queryByRole("button", { name: "确认创建标签" })).toBeNull();
  expect(screen.queryByRole("button", { name: "上一页目录" })).toBeNull();
  expect(
    labels.mock.calls.map(([, , status, after]) => [status, after]),
  ).toEqual([
    ["all", undefined],
    ["all", "second"],
    ["all", "second"],
    ["all", "third"],
    ["all", undefined],
  ]);
  expect(write).not.toHaveBeenCalled();
});

it("keeps an unknown rename available while directory reads fail and retries the exact original write", async () => {
  const labels = vi
    .spyOn(ticketClassificationClient, "labels")
    .mockResolvedValueOnce(firstPage)
    .mockResolvedValueOnce(secondPage)
    .mockRejectedValueOnce(failure)
    .mockRejectedValueOnce(failure)
    .mockResolvedValue({ items: [first], nextCursor: null, canManage: true });
  const write = vi
    .spyOn(ticketClassificationClient, "writeLabel")
    .mockRejectedValueOnce(new TypeError("lost response"))
    .mockResolvedValueOnce(undefined);
  setup();
  fireEvent.click(await findButton("下一页目录"));
  fireEvent.click(await findButton("改名"));
  fireEvent.change(screen.getByLabelText("将 续页标签 改名为"), {
    target: { value: "已更新的标签" },
  });
  fireEvent.click(await findButton("确认改名"));
  const retryWrite = "重试原操作 · 保存项目标签";
  await findButton(retryWrite);
  fireEvent.click(await findButton("下一页目录"));
  fireEvent.click(await findButton("重试本页目录"));
  await screen.findByText("目录读取中断");
  expect(write).toHaveBeenCalledOnce();
  fireEvent.click(await findButton(retryWrite));

  await screen.findByText("操作已确认。");
  await screen.findByText(first.name);
  expect(screen.queryByRole("button", { name: retryWrite })).toBeNull();
  expect(write).toHaveBeenCalledTimes(2);
  expect(write.mock.calls[1]!.slice(0, 4)).toEqual(
    write.mock.calls[0]!.slice(0, 4),
  );
  expect(labels.mock.calls.map((args) => args[3])).toEqual([
    undefined,
    "second",
    "third",
    "third",
    undefined,
  ]);
});

it("clears an unknown operation after first-page recovery confirms loss of label management rights", async () => {
  vi.spyOn(ticketClassificationClient, "labels")
    .mockResolvedValueOnce(firstPage)
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce(readOnly);
  const write = vi
    .spyOn(ticketClassificationClient, "writeLabel")
    .mockRejectedValueOnce(new TypeError("lost response"));
  setup();
  fireEvent.change(await screen.findByLabelText("新标签名称"), {
    target: { value: "待核验标签" },
  });
  fireEvent.click(await findButton("确认创建标签"));
  const retryWrite = "重试原操作 · 保存项目标签";
  await findButton(retryWrite);
  fireEvent.click(await findButton("下一页目录"));
  fireEvent.click(await findButton("返回本层首页"));

  await screen.findByText(first.name);
  expect(screen.queryByLabelText("新标签名称")).toBeNull();
  expect(screen.queryByRole("button", { name: retryWrite })).toBeNull();
  expect(write).toHaveBeenCalledOnce();
});
