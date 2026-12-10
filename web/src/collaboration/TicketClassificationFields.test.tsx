import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { TicketClassificationFields } from "./TicketClassificationFields";
import {
  emptyClassification,
  ticketClassificationClient,
} from "./ticket-classification-api";

const onSessionExpired = vi.fn();
const onUnavailable = vi.fn();

function Editor() {
  const [value, setValue] = useState(emptyClassification);
  return (
    <TicketClassificationFields
      workspace="wrk_main"
      project="prj_main"
      onSessionExpired={onSessionExpired}
      onUnavailable={onUnavailable}
      value={value}
      onChange={setValue}
    />
  );
}

afterEach(() => vi.restoreAllMocks());

it("recovers an active-label page without losing selections on other pages", async () => {
  const first = {
    items: [
      { id: "lbl_a", name: "首页标签", status: "active" as const, revision: 1 },
    ],
    nextCursor: "second",
    canManage: false,
  };
  const second = {
    ...first,
    items: [
      {
        id: "lbl_b",
        name: "第二页标签",
        status: "active" as const,
        revision: 1,
      },
    ],
    nextCursor: "third",
  };
  const failure = new AuthRequestError("标签读取中断", { status: 503 });
  const labels = vi
    .spyOn(ticketClassificationClient, "labels")
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce(second)
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce(first);
  render(<Editor />);
  fireEvent.click(screen.getByRole("button", { name: "项目标签" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: "首页标签" }));
  fireEvent.click(screen.getByRole("button", { name: "下一页标签" }));
  await screen.findByText("标签读取中断");
  expect(screen.getByText("已选 1 个标签")).toBeTruthy();
  expect(screen.queryByRole("checkbox", { name: "首页标签" })).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "重试本页标签" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: "第二页标签" }));
  fireEvent.click(screen.getByRole("button", { name: "下一页标签" }));
  fireEvent.click(await screen.findByRole("button", { name: "返回本层首页" }));

  expect(
    await screen.findByRole("checkbox", { name: "首页标签" }),
  ).toHaveProperty("checked", true);
  expect(screen.getByText("已选 2 个标签")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "上一页标签" })).toBeNull();
  expect(
    labels.mock.calls.map(([, , status, cursor]) => [status, cursor]),
  ).toEqual([
    ["active", undefined],
    ["active", "second"],
    ["active", "second"],
    ["active", "third"],
    ["active", undefined],
  ]);
});
