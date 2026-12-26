import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import {
  configurationClient,
  type ConfigurationPage,
} from "./configuration-api";
import { TeamDirectory } from "./TeamDirectory";

function page(
  items: { id: string; name: string }[],
  nextCursor: string | null = null,
): ConfigurationPage<{ id: string; name: string }> {
  return { items, nextCursor };
}

afterEach(() => vi.restoreAllMocks());

describe("TeamDirectory", () => {
  it("discovers owner teams and follows the stable page cursor", async () => {
    const teams = vi
      .spyOn(configurationClient, "teams")
      .mockResolvedValueOnce(
        page([{ id: "tem_alpha", name: "平台组" }], "team-next"),
      )
      .mockResolvedValueOnce(page([{ id: "tem_beta", name: "交付组" }]));
    render(<TeamDirectory workspaceID="wrk_main" onSessionExpired={vi.fn()} />);

    const directory = screen.getByRole("region", { name: "责任团队目录" });
    fireEvent.click(
      within(directory).getByRole("button", { name: "查看责任团队目录" }),
    );
    expect(await within(directory).findByText("平台组")).toBeDefined();
    fireEvent.click(within(directory).getByRole("button", { name: "下一页" }));
    expect(await within(directory).findByText("交付组")).toBeDefined();
    expect(teams.mock.calls.map(([, cursor]) => cursor)).toEqual([
      undefined,
      "team-next",
    ]);
  });

  it("keeps the current page recoverable after a read failure", async () => {
    const teams = vi
      .spyOn(configurationClient, "teams")
      .mockResolvedValueOnce(
        page([{ id: "tem_alpha", name: "平台组" }], "team-next"),
      )
      .mockRejectedValueOnce(
        new AuthRequestError("团队目录暂时不可用", { status: 503 }),
      )
      .mockResolvedValueOnce(page([{ id: "tem_beta", name: "交付组" }]));
    render(<TeamDirectory workspaceID="wrk_main" onSessionExpired={vi.fn()} />);

    const directory = screen.getByRole("region", { name: "责任团队目录" });
    fireEvent.click(
      within(directory).getByRole("button", { name: "查看责任团队目录" }),
    );
    await within(directory).findByText("平台组");
    fireEvent.click(within(directory).getByRole("button", { name: "下一页" }));
    fireEvent.click(
      await within(directory).findByRole("button", { name: "重试本页团队" }),
    );
    expect(await within(directory).findByText("交付组")).toBeDefined();
    expect(teams).toHaveBeenLastCalledWith(
      "wrk_main",
      "team-next",
      expect.any(AbortSignal),
    );
  });

  it("clears the page and reports an expired Session", async () => {
    const expired = vi.fn();
    vi.spyOn(configurationClient, "teams").mockRejectedValue(
      new AuthRequestError("会话已失效", { status: 401 }),
    );
    render(<TeamDirectory workspaceID="wrk_main" onSessionExpired={expired} />);

    fireEvent.click(screen.getByRole("button", { name: "查看责任团队目录" }));
    await waitFor(() => expect(expired).toHaveBeenCalledOnce());
    expect(screen.queryByText("平台组")).toBeNull();
  });
});
