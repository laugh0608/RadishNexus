import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import * as ticketsAPI from "./my-tickets-api";
import { MyTicketsPage } from "./MyTicketsPage";

const ticket = {
  id: "tkt_first",
  title: "旧待办",
  status: "open" as const,
  priority: "normal" as const,
  dueDate: null,
  classification: { ticketType: "unset" as const, labels: [] },
  project: { id: "prj_main", name: "主项目" },
};

afterEach(() => vi.restoreAllMocks());

it("clears assigned tickets before reporting an expired Session", async () => {
  const expired = vi.fn();
  vi.spyOn(ticketsAPI, "readMyTickets")
    .mockResolvedValueOnce({ items: [ticket], nextCursor: null })
    .mockRejectedValueOnce(new AuthRequestError("过期", { status: 401 }));
  render(<MyTicketsPage workspaceID="wrk_main" onSessionExpired={expired} />);
  await screen.findByRole("link", { name: "旧待办" });
  fireEvent.click(screen.getByRole("button", { name: "刷新工单列表" }));
  await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  expect(screen.queryByRole("link", { name: "旧待办" })).toBeNull();
});
