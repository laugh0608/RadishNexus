import { describe, expect, it, vi } from "vitest";
import {
  initiativeClient,
  initiativeLocation,
  initiativePagePath,
  initiativePath,
} from "./api";

const row = (overrides: Record<string, unknown> = {}) => ({
  ref: { type: "initiative", id: "ini_first" },
  title: "Launch program",
  summary: "Summary",
  desired_outcome: "Outcome",
  owner_user_id: "usr_owner",
  owner_team_id: "tem_platform",
  status: "planned",
  health: "on-track",
  start_at: null,
  target_at: "2030-01-01T00:00:00Z",
  completed_at: null,
  ...overrides,
});

describe("initiative api", () => {
  it("parses workspace list and keeps cursor contract", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ data: { items: [row()], next_cursor: null } }),
        ),
    );
    try {
      const page = await initiativeClient.list("wrk_main");
      expect(page.items[0]?.id).toBe("ini_first");
      expect(page.items[0]?.desiredOutcome).toBe("Outcome");
      expect(fetch).toHaveBeenCalledWith(
        "/api/v1/workspaces/wrk_main/initiatives?limit=25",
        expect.objectContaining({ method: "GET", credentials: "same-origin" }),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("maps stable initiative routes", () => {
    expect(initiativePath("wrk_main")).toBe("/workspaces/wrk_main/initiatives");
    expect(initiativePagePath("wrk_main", "ini_first")).toBe(
      "/workspaces/wrk_main/initiatives/ini_first",
    );
    expect(initiativeLocation("/workspaces/wrk_main/initiatives")).toEqual({
      workspaceID: "wrk_main",
      initiativeID: null,
    });
    expect(
      initiativeLocation("/workspaces/wrk_main/initiatives/ini_first"),
    ).toEqual({ workspaceID: "wrk_main", initiativeID: "ini_first" });
    expect(
      initiativeLocation("/workspaces/wrk_main/initiatives/ini_first/extra"),
    ).toBeNull();
  });
});
