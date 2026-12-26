import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../App";

const path = "/workspaces/wrk_main/deployments/dpl_release";
const environment = {
  ref: { type: "environment", id: "env_east" },
  title: "东区环境",
};
const run = { ref: { type: "ci-run", id: "cir_source" }, title: "CI Run" };
const time = "2026-12-01T10:00:00Z";
const deployment = () =>
  Response.json({
    data: {
      current: {
        ref: { type: "deployment", id: "dpl_release" },
        status: "succeeded",
        started_at: null,
        completed_at: time,
        recorded_at: time,
        environment,
        ci_run: run,
      },
      relations: [
        { visibility: "readable", relation_type: "deploys", target: run },
      ],
      timeline: [
        {
          id: "evt_recorded",
          activity_type: "deployment.recorded",
          actor: { kind: "user", id: "usr_author" },
          occurred_at: time,
          status: "succeeded",
          subjects: [environment, run].map((entity) => ({
            visibility: "readable",
            entity,
          })),
        },
      ],
    },
  });
const denied = (status: number, code = "forbidden") =>
  Response.json(
    { error: { code, message: "拒绝请求", request_id: "req_demo" } },
    { status },
  );
const reauthenticate = () => denied(403, "workspace_authentication_required");
const restore = () =>
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
const hide = () =>
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mount(first: Response | Promise<Response> = deployment()) {
  const read = vi
    .fn<(signal?: AbortSignal | null) => Promise<Response>>()
    .mockImplementationOnce(async () => first)
    .mockImplementation(async () => deployment());
  vi.stubGlobal("fetch", async (url: string, options?: RequestInit) => {
    if (url === "/api/v1/auth/methods")
      return Response.json({
        data: { local: true, radish: false, registration: false },
      });
    if (url !== `/api/v1${path}/nexus-view` || options?.method !== "GET")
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

function expectCleared() {
  expect(document.body.textContent).not.toMatch(
    /东区环境|env_east|cir_source|dpl_release|usr_author|部署成功/,
  );
  expect(
    document.querySelector('a[href*="/ci-runs/"], a[href*="/environments/"]'),
  ).toBeNull();
}

it.each(["focus", "visibilitychange", "pageshow"])(
  "clears the full deployment while checking access on %s and recovers after a failed read",
  async (event) => {
    const { read } = mount();
    await screen.findByText("部署成功");
    read.mockResolvedValueOnce(denied(503, "unavailable"));
    if (event === "focus") fireEvent.focus(window);
    else if (event === "pageshow") {
      hide();
      expectCleared();
      restore();
    } else {
      const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      fireEvent(document, new Event("visibilitychange"));
      expectCleared();
      hidden.mockReturnValue(false);
      fireEvent(document, new Event("visibilitychange"));
    }
    expectCleared();
    fireEvent.click(await screen.findByRole("button", { name: "重新载入" }));
    await screen.findByText("部署成功");
    expect(read).toHaveBeenCalledTimes(3);
  },
);

it.each([401, 403, 404])(
  "clears a previously readable deployment on %i",
  async (status) => {
    const { read } = mount();
    await screen.findByText("部署成功");
    read.mockResolvedValueOnce(
      denied(
        status,
        status === 401
          ? "unauthenticated"
          : status === 404
            ? "not_found"
            : "forbidden",
      ),
    );
    restore();
    expectCleared();
    if (status === 401)
      await screen.findByRole("heading", { name: "登录 RadishNexus" });
    else {
      await screen.findByRole("button", { name: "重新载入" });
      expect(screen.getByRole("button", { name: "退出登录" })).toBeTruthy();
    }
    expectCleared();
  },
);

it("handles a workspace authentication requirement without ending the global session", async () => {
  const { logout } = mount(reauthenticate());
  await screen.findByRole("heading", { name: "此工作区需要重新认证" });
  expect(screen.getByRole("button", { name: "返回工作区选择" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "退出登录" })).toBeTruthy();
  expect(logout).not.toHaveBeenCalled();
  expectCleared();
});

it.each(["success", "reauthentication"])(
  "ignores late %s from a hidden page",
  async (late) => {
    let finish!: (response: Response) => void;
    const { read } = mount(
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
    );
    await screen.findByRole("link", { name: "主工作区 切换" });
    hide();
    expect(read.mock.calls[0]?.[0]?.aborted).toBe(true);
    const lost = late === "success";
    if (lost) read.mockResolvedValueOnce(denied(404, "not_found"));
    restore();
    if (lost) await screen.findByRole("button", { name: "重新载入" });
    else await screen.findByText("部署成功");
    await act(async () => finish(lost ? deployment() : reauthenticate()));
    if (lost) expectCleared();
    else expect(screen.getByText("部署成功")).toBeTruthy();
  },
);
