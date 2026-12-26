import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { readMyTickets } from "./my-tickets-api";

const project = { id: "prj_auth", name: "服务改造" };
const ticket = {
  ref: { type: "ticket", id: "tkt_one" },
  title: "核对清单",
  status: "open",
  priority: "normal",
  due_date: null,
  classification: { ticket_type: "unset", labels: [] },
  project: { ...project, key: "AUTH" },
};

afterEach(() => vi.unstubAllGlobals());

it("reads the project key in the same scoped request on a later page", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(
      Response.json({ data: { items: [ticket], next_cursor: null } }),
    );
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  const page = await readMyTickets("wrk_main", "cursor", signal);
  expect(page.items[0]?.project).toEqual(ticket.project);
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith(
    "/api/v1/workspaces/wrk_main/my-tickets?limit=25&after=cursor&include=due_date,classification,project_key",
    expect.objectContaining({
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    }),
  );
});

it("rejects the entire page for missing, misplaced or invalid project fields", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const fields of [
    { project },
    { project, key: "AUTH" },
    { key: "AUTH" },
    { project: { ...ticket.project, private: true } },
    ...[null, 7, "", "  ", "bad\0key"].map((key) => ({
      project: { ...project, key },
    })),
  ]) {
    const row = {
      ...ticket,
      ref: { type: "ticket", id: "tkt_two" },
      ...fields,
    };
    fetch.mockResolvedValueOnce(
      Response.json({ data: { items: [ticket, row], next_cursor: null } }),
    );
    await expect(readMyTickets("wrk_main")).rejects.toBeInstanceOf(
      AuthRequestError,
    );
  }
});
