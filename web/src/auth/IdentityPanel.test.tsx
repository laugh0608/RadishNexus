import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError, type SessionContext } from "./api";
import { IdentityPanel } from "./IdentityPanel";
import type { IdentityClient } from "./identity-api";

const session: SessionContext = {
  user: { id: "usr_owner", displayName: "Owner" },
  workspaces: [{ id: "wrk_main", name: "Main", role: "owner" }],
  expiresAt: "2026-12-21T00:00:00Z",
};
const account = {
  user: { id: "usr_owner", displayName: "Owner" },
  local: true,
  radishLinked: false,
  recentAuthentication: true,
};

function client(): IdentityClient {
  return {
    account: vi.fn().mockResolvedValue(account),
    methods: vi.fn().mockResolvedValue({
      local: true,
      radish: false,
      registration: false,
    }),
    start: vi.fn(),
    createInvitation: vi.fn().mockResolvedValue({
      id: "inv_first",
      token: "a".repeat(43),
      expiresAt: "2026-12-21T00:00:00Z",
    }),
    acceptInvitation: vi.fn(),
    unlink: vi.fn(),
  };
}

afterEach(() => vi.restoreAllMocks());

it("clears account and invitation state before reporting an expired Session", async () => {
  const c = client();
  const expired = vi.fn();
  render(
    <IdentityPanel
      client={c}
      session={session}
      navigate={vi.fn()}
      onSignedOut={expired}
      onSession={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Owner" });
  fireEvent.click(screen.getByRole("button", { name: "生成邀请码" }));
  await screen.findByDisplayValue("a".repeat(43));
  vi.mocked(c.createInvitation).mockRejectedValueOnce(
    new AuthRequestError("会话已失效", { status: 401 }),
  );
  fireEvent.click(screen.getByRole("button", { name: "生成邀请码" }));
  await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  expect(screen.queryByRole("heading", { name: "Owner" })).toBeNull();
  expect(screen.queryByDisplayValue("a".repeat(43))).toBeNull();
  expect(screen.queryByRole("button", { name: "生成邀请码" })).toBeNull();
});
