import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../App";
import * as auth from "../auth/api";
import * as ciRun from "./ci-run-api";
import { ciRunTraceClient } from "./ci-run-trace-api";
import { succeededCIRunNexusViewFixture as build } from "./fixture";

const path = "/workspaces/wrk_main/ci-runs/cir_01K3RADISHNEXUS";
const target = {
  ref: { type: "environment", id: "env_private" },
  name: "验收环境",
  key: "stage",
  classification: "staging",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Denial = "build" | "targets" | "record" | "retry" | "recheck";

async function openForm(denial: Denial, code: string) {
  const logout = vi.fn();
  const retry = denial === "retry" || denial === "recheck";
  // Only the initial build is preloaded. Denials pass through the HTTP clients.
  vi.spyOn(ciRun, "loadCIRun").mockResolvedValueOnce(build);
  vi.spyOn(ciRunTraceClient, "runTickets").mockResolvedValue({
    items: [
      {
        id: "tkt_private",
        title: "内部工单",
        projectID: "prj_private",
        status: "open",
      },
    ],
    nextCursor: null,
  });
  vi.spyOn(ciRunTraceClient, "deployments").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  vi.spyOn(auth, "csrfTokenFromCookie").mockReturnValue(crypto.randomUUID());
  const calls: string[] = [];
  const refused = () => Response.json({ error: { code } }, { status: 403 });
  vi.stubGlobal("fetch", async (url: string, options?: RequestInit) => {
    const request = `${options?.method ?? "GET"} ${url}`;
    calls.push(request);
    if (request === `GET /api/v1${path}/nexus-view`) return refused();
    if (request === `GET /api/v1${path}/staging-targets`) {
      if ((denial === "targets" || denial === "recheck") && calls.length > 1)
        return refused();
      return Response.json({ data: { items: [target], next_cursor: null } });
    }
    if (request === `POST /api/v1${path}/staging-deployments`) {
      if (retry && calls.length === 2) throw new TypeError("offline");
      if (denial === "recheck")
        return Response.json({ error: { code: "not_found" } }, { status: 404 });
      return refused();
    }
    throw new Error("Unexpected request");
  });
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
  await screen.findByRole("link", { name: /内部工单/ });
  const button = (name: string) => screen.getByRole("button", { name });
  fireEvent.click(button("记录 staging 部署结果"));
  await screen.findByRole("option", { name: "验收环境（stage）" });
  for (const [label, value] of [
    ["目标环境", "env_private"],
    ["部署结果", "failed"],
    ["完成时间", "2026-01-01T12:00"],
  ] as const)
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  if (denial === "build") fireEvent.click(button("读取最新构建"));
  else if (denial === "targets") fireEvent.click(button("重新读取环境"));
  else {
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(button("确认记录"));
    if (retry)
      fireEvent.click(
        await screen.findByRole("button", { name: "重试原请求" }),
      );
  }
  return { calls, logout };
}

it.each(["build", "targets", "record", "retry", "recheck"] as const)(
  "requires reauthentication only for the current workspace after a %s denial",
  async (denial) => {
    const { calls, logout } = await openForm(
      denial,
      "workspace_authentication_required",
    );
    await screen.findByRole("heading", { name: "此工作区需要重新认证" });
    expect(screen.getByRole("button", { name: "退出登录" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "返回工作区选择" })).toBeTruthy();
    expect(logout).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "CI Run" })).toBeNull();
    expect(screen.queryByRole("region", { name: "关联工单" })).toBeNull();
    expect(screen.queryByLabelText("目标环境")).toBeNull();
    expect(screen.queryByDisplayValue("2026-01-01T12:00")).toBeNull();
    expect(document.body.textContent).not.toMatch(
      /内部工单|验收环境|重试原请求|记录 staging 部署结果/,
    );
    expect(calls.filter((call) => call.startsWith("POST "))).toHaveLength(
      denial === "retry" || denial === "recheck"
        ? 2
        : denial === "record"
          ? 1
          : 0,
    );
  },
);

it.each(["targets", "record"] as const)(
  "keeps the readable build on ordinary %s permission denial",
  async (denial) => {
    const { logout } = await openForm(denial, "forbidden");
    await screen.findByText(/当前没有记录该环境的权限/);
    expect(screen.getByRole("heading", { name: "CI Run" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /内部工单/ })).toBeTruthy();
    expect(screen.queryByText("此工作区需要重新认证")).toBeNull();
    expect(logout).not.toHaveBeenCalled();
  },
);
