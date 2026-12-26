import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../App";

const path = "/workspaces/wrk_main/threads/thr_east";
const denied = (status: number, code: string) =>
  Response.json(
    { error: { code, message: "拒绝读取", request_id: "req_demo" } },
    { status },
  );
const reauthenticate = () => denied(403, "workspace_authentication_required");

afterEach(() => vi.unstubAllGlobals());

function mount(first: Response | Promise<Response>) {
  const read = vi
    .fn<(signal?: AbortSignal | null) => Promise<Response>>()
    .mockImplementationOnce(async () => first)
    .mockImplementation(async () => reauthenticate());
  vi.stubGlobal("fetch", async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/auth/methods")
      return Response.json({
        data: { local: true, radish: false, registration: false },
      });
    if (
      url !== `/api/v1${path}/nexus-view?relations=summary` ||
      options?.method !== "GET"
    )
      throw new Error("Unexpected request");
    return read(options.signal);
  });
  const logout = vi.fn();
  render(
    <App
      pathname={path}
      setupClient={{ status: async () => "complete", complete: vi.fn() }}
      authClient={{
        resolveSession: async () => ({
          user: { id: "usr_member", displayName: "成员" },
          workspaces: [
            { id: "wrk_main", name: "主工作区", role: "member" },
            { id: "wrk_other", name: "其他工作区", role: "member" },
          ],
          expiresAt: "2027-01-01T00:00:00Z",
        }),
        login: vi.fn(),
        logout,
      }}
    />,
  );
  return { read, logout };
}

it.each([
  [403, "forbidden"],
  [404, "not_found"],
  [503, "workspace_authentication_required"],
] as const)(
  "keeps %i on the thread and handles explicit workspace reauthentication on retry",
  async (status, code) => {
    const { read, logout } = mount(denied(status, code));
    fireEvent.click(await screen.findByRole("button", { name: "重新读取" }));
    await screen.findByRole("heading", { name: "此工作区需要重新认证" });
    expect(screen.getByRole("button", { name: "账户与重新认证" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "返回工作区选择" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "退出登录" })).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(2);
    expect(logout).not.toHaveBeenCalled();
  },
);

it("returns to login on a thread 401", async () => {
  const { read } = mount(denied(401, "unauthenticated"));
  await screen.findByRole("heading", { name: "登录 RadishNexus" });
  expect(read).toHaveBeenCalledTimes(1);
});

it("ignores a late workspace challenge from an aborted thread request", async () => {
  let finish!: (response: Response) => void;
  const { read } = mount(
    new Promise<Response>((resolve) => {
      finish = resolve;
    }),
  );
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  read.mockResolvedValueOnce(denied(404, "not_found"));
  fireEvent.focus(window);
  await screen.findByRole("button", { name: "重新读取" });
  expect(read.mock.calls[0]?.[0]?.aborted).toBe(true);
  await act(async () => finish(reauthenticate()));
  expect(screen.getByRole("button", { name: "重新读取" })).toBeTruthy();
});
