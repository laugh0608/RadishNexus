import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InitiativeListPage } from "./InitiativeListPage";

const response = () =>
  Response.json({
    data: {
      items: [
        {
          ref: { type: "initiative", id: "ini_first" },
          title: "交付稳定性",
          summary: "收敛发布风险",
          desired_outcome: "可重复交付",
          owner_user_id: "usr_owner",
          owner_team_id: "tem_platform",
          status: "active",
          health: "on-track",
          start_at: null,
          target_at: null,
          completed_at: null,
        },
      ],
      next_cursor: null,
    },
  });

describe("InitiativeListPage", () => {
  it("renders a readable Initiative and owner create entry", async () => {
    const fetchMock = vi.fn().mockResolvedValue(response());
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(
        <InitiativeListPage
          workspaceID="wrk_main"
          isOwner
          onSessionExpired={vi.fn()}
        />,
      );
      expect(
        (await screen.findByRole("link", { name: "交付稳定性" })).getAttribute(
          "href",
        ),
      ).toBe("/workspaces/wrk_main/initiatives/ini_first");
      expect(screen.getByText("进行中")).toBeDefined();
      fireEvent.click(screen.getByRole("button", { name: "创建 Initiative" }));
      expect(
        screen.getByRole("heading", { name: "创建 Initiative" }),
      ).toBeDefined();
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/workspaces/wrk_main/initiatives?limit=25",
        expect.objectContaining({ method: "GET" }),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps the current page recoverable after a read failure", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(
        <InitiativeListPage
          workspaceID="wrk_main"
          isOwner={false}
          onSessionExpired={vi.fn()}
        />,
      );
      expect(await screen.findByRole("alert")).toBeDefined();
      fireEvent.click(
        screen.getByRole("button", { name: "重试 Initiative 列表" }),
      );
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
