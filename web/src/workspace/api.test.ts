import { afterEach, describe, expect, it, vi } from "vitest";
import { browserDiscoveryClient } from "./api";

const item = {
  ref: { type: "project", id: "prj_main" },
  title: "Project",
  status: "active",
};
const project = { ...item, key: "MAIN" };
function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
afterEach(() => vi.unstubAllGlobals());

describe("discovery API contract", () => {
  it("requests keys only for Projects, including later pages", async () => {
    const fetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        response({
          data: {
            items: [
              project,
              {
                ...project,
                ref: { type: "project", id: "prj_other" },
                key: "other",
              },
            ],
            next_cursor: null,
          },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetch);
    for (const after of [undefined, "next_page"]) {
      const result = await browserDiscoveryClient.projects("wrk_main", after);
      expect(result.items).toEqual([
        { id: "prj_main", title: "Project", key: "MAIN", status: "active" },
        { id: "prj_other", title: "Project", key: "other", status: "active" },
      ]);
      const url = new URL(fetch.mock.calls.at(-1)![0], "https://localhost");
      expect(url.pathname).toBe("/api/v1/workspaces/wrk_main/projects");
      expect(url.searchParams.getAll("include")).toEqual(["key"]);
      expect(url.searchParams.get("after")).toBe(after ?? null);
      expect(url.searchParams.get("limit")).toBe("25");
    }
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("rejects a missing or invalid Project key and any key on a Channel", async () => {
    for (const row of [
      item,
      ...[null, false, "", " ", "a\0b"].map((key) => ({ ...item, key })),
    ]) {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            response({ data: { items: [row], next_cursor: null } }),
          ),
      );
      await expect(
        browserDiscoveryClient.projects("wrk_main"),
      ).rejects.toMatchObject({ userMessage: expect.stringContaining("契约") });
    }
    const channel = { ...project, ref: { type: "channel", id: "chn_one" } };
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          response({ data: { items: [channel], next_cursor: null } }),
        ),
    );
    await expect(
      browserDiscoveryClient.channels("wrk_main", "prj_main"),
    ).rejects.toMatchObject({ userMessage: expect.stringContaining("契约") });
  });

  it("uses same-origin no-store requests and canonical Channel scope", async () => {
    const fetch = vi.fn().mockResolvedValue(
      response({
        data: {
          items: [{ ...item, ref: { type: "channel", id: "chn_main" } }],
          next_cursor: null,
        },
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const controller = new AbortController();
    expect(
      await browserDiscoveryClient.channels(
        "wrk_main",
        "prj_main",
        "opaque_cursor",
        controller.signal,
      ),
    ).toEqual({
      items: [{ id: "chn_main", title: "Project", status: "active" }],
      nextCursor: null,
    });
    expect(fetch).toHaveBeenCalledWith(
      "/api/v1/workspaces/wrk_main/projects/prj_main/channels?limit=25&after=opaque_cursor",
      expect.objectContaining({
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      }),
    );
  });
  it("rejects mismatched references, hidden metadata, duplicates and invalid pagination", async () => {
    for (const data of [
      {
        items: [{ ...project, ref: { type: "channel", id: "chn_wrong" } }],
        next_cursor: null,
      },
      { items: [project, project], next_cursor: null },
      {
        items: [{ ...project, owner_email: "private@example.test" }],
        next_cursor: null,
      },
      { items: [{ ...project, title: "" }], next_cursor: null },
      { items: [{ ...project, status: "unknown" }], next_cursor: null },
      { items: [project], next_cursor: "opaque_cursor" },
      { items: [], next_cursor: "https://example.test/" },
      { items: [], next_cursor: null, hidden_count: 5 },
      { items: null, next_cursor: null },
    ]) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ data })));
      await expect(
        browserDiscoveryClient.projects("wrk_main"),
      ).rejects.toMatchObject({ userMessage: expect.stringContaining("契约") });
    }
  });
  it("accepts full pages with an opaque next cursor", async () => {
    const items = Array.from({ length: 25 }, (_, index) => ({
      ...item,
      key: `key-${index}`,
      ref: { type: "project", id: `prj_${index}` },
    }));
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          response({ data: { items, next_cursor: "next_page" } }),
        ),
    );
    expect((await browserDiscoveryClient.projects("wrk_main")).nextCursor).toBe(
      "next_page",
    );
    await expect(
      browserDiscoveryClient.projects("wrk_main", "next_page"),
    ).rejects.toMatchObject({ userMessage: expect.stringContaining("契约") });
  });
  it("preserves authentication failures and refuses unsafe location input", async () => {
    const fetch = vi.fn().mockResolvedValue(response({}, 401));
    vi.stubGlobal("fetch", fetch);
    await expect(
      browserDiscoveryClient.projects("wrk_main"),
    ).rejects.toMatchObject({ status: 401 });
    fetch.mockClear();
    expect(() => browserDiscoveryClient.projects("wrk_../other")).toThrow();
    expect(() =>
      browserDiscoveryClient.channels("wrk_main", "prj_/bad"),
    ).toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});
