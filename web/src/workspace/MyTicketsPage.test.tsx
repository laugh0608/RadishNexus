import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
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
  project: { id: "prj_east", name: "服务改造", key: "east" },
};

afterEach(() => vi.restoreAllMocks());

it("distinguishes identical titles and discards late results after losing one project", async () => {
  const west = {
    ...ticket,
    id: "tkt_second",
    project: { ...ticket.project, id: "prj_west", key: "west" },
  };
  const both = { items: [ticket, west], nextCursor: null };
  let resolveOld!: (page: typeof both) => void;
  const late = new Promise<typeof both>((resolve) => {
    resolveOld = resolve;
  });
  const read = vi
    .spyOn(ticketsAPI, "readMyTickets")
    .mockResolvedValueOnce(both)
    .mockReturnValueOnce(late)
    .mockResolvedValueOnce({ items: [ticket], nextCursor: null })
    .mockRejectedValueOnce(new AuthRequestError("失权", { status: 404 }));
  render(<MyTicketsPage workspaceID="wrk_main" onSessionExpired={vi.fn()} />);
  const eastLink = { name: "旧待办 · 服务改造 · east" };
  const westLink = { name: "旧待办 · 服务改造 · west" };
  expect((await screen.findByRole("link", eastLink)).getAttribute("href")).toBe(
    "/workspaces/wrk_main/tickets/tkt_first",
  );
  expect(screen.getByRole("link", westLink).getAttribute("href")).toBe(
    "/workspaces/wrk_main/tickets/tkt_second",
  );
  expect(screen.getByText(eastLink.name)).toBeDefined();
  expect(screen.getByText(westLink.name)).toBeDefined();

  const refresh = screen.getByRole("button", { name: "刷新工单列表" });
  fireEvent.click(refresh);
  expect(screen.queryByText(/服务改造/u)).toBeNull();
  const signal = read.mock.calls[1]![2]!;
  fireEvent.focus(window);
  await screen.findByRole("link", eastLink);
  expect(signal.aborted).toBe(true);
  await act(async () => resolveOld(both));
  expect(screen.getByRole("link", eastLink)).toBeDefined();
  expect(screen.queryByRole("link", westLink)).toBeNull();
  expect(screen.queryByText(/west/u)).toBeNull();

  fireEvent.click(refresh);
  await screen.findByRole("alert");
  expect(screen.queryByRole("list")).toBeNull();
  expect(screen.queryByText(/服务改造|east|west/u)).toBeNull();
  expect(screen.queryByRole("navigation", { name: "我的工单分页" })).toBeNull();
});

it("clears assigned tickets before reporting an expired Session", async () => {
  const expired = vi.fn();
  vi.spyOn(ticketsAPI, "readMyTickets")
    .mockResolvedValueOnce({ items: [ticket], nextCursor: null })
    .mockRejectedValueOnce(new AuthRequestError("过期", { status: 401 }));
  render(<MyTicketsPage workspaceID="wrk_main" onSessionExpired={expired} />);
  await screen.findByRole("link", { name: "旧待办 · 服务改造 · east" });
  fireEvent.click(screen.getByRole("button", { name: "刷新工单列表" }));
  await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  expect(screen.queryByText(/旧待办|服务改造|east/u)).toBeNull();
});
