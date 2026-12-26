import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import * as auth from "../auth/api";

const workspace = "/api/v1/workspaces/wrk_main";
const path = "/workspaces/wrk_main/environments/env_stage";
const environment = `/api/v1${path}`;
const grants = `${environment}/deployment-authorizations`;
const candidate = { id: "usr_target", display_name: "候选成员" };
const directories = {
  candidates: `${workspace}/members?limit=25`,
  grants: `${grants}?limit=25`,
};
const history = { name: "部署 dpl_history" };
const manager = { name: "环境授权管理" };
const retry = { name: "按原请求重试" };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const data = (value: unknown) => Response.json({ data: value });
const page = (item: unknown) => data({ items: [item], next_cursor: null });
const error = (status: number, code: string) =>
  Response.json(
    { error: { code, message: "拒绝请求", request_id: "req_test" } },
    { status },
  );
const detail = (manage: boolean) =>
  data({
    ref: { type: "environment", id: "env_stage" },
    key: "stage",
    name: "验收环境",
    owner_team_id: "tem_platform",
    classification: "staging",
    status: "active",
    capabilities: {
      can_manage_authorizations: manage,
      can_grant: manage,
      can_revoke: manage,
    },
  });

async function openEditor() {
  const logout = vi.fn();
  const writes: string[] = [];
  const reads: string[] = [];
  const server = {
    denied: "",
    status: 403,
    configuration: async () => detail(true),
    write: (): Response => {
      throw new TypeError("offline");
    },
  };
  vi.spyOn(auth, "csrfTokenFromCookie").mockReturnValue(crypto.randomUUID());
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      if (method !== "PUT" || url !== `${grants}/usr_target`)
        throw new Error("Unexpected write");
      writes.push(String(init?.body));
      return server.write();
    }
    reads.push(url);
    if (url === server.denied)
      return error(
        server.status,
        server.status === 403 ? "forbidden" : "not_found",
      );
    if (url === `${environment}/configuration`) return server.configuration();
    if (url === `${environment}/deployments?limit=25`)
      return page({
        ref: { type: "deployment", id: "dpl_history" },
        ci_run: { type: "ci-run", id: "cir_source" },
        completed_at: "2026-12-01T10:00:00Z",
        status: "succeeded",
      });
    if (url === directories.candidates) return page(candidate);
    if (url === directories.grants)
      return page({
        user: { id: "usr_prior", display_name: "已授权成员" },
        eligible: true,
        authorization: { id: "dpa_prior", status: "active" },
      });
    if (url === `${grants}/usr_target`)
      return data({ user: candidate, eligible: true, authorization: null });
    if (url === "/api/v1/auth/methods")
      return data({ local: true, radish: false, registration: false });
    throw new Error("Unexpected read");
  });
  render(
    <App
      pathname={path}
      setupClient={{ status: async () => "complete", complete: vi.fn() }}
      authClient={{
        resolveSession: async () => ({
          user: { id: "usr_owner", displayName: "管理员" },
          workspaces: [
            { id: "wrk_main", name: "主工作区", role: "owner" },
            { id: "wrk_other", name: "其他工作区", role: "member" },
          ],
          expiresAt: "2027-01-01T00:00:00Z",
        }),
        login: vi.fn(),
        logout,
      }}
    />,
  );
  await screen.findByRole("link", history);
  await screen.findByText(/已授权成员/);
  await screen.findByRole("option", { name: /候选成员/ });
  fireEvent.change(screen.getByLabelText("授予记录权的成员"), {
    target: { value: candidate.id },
  });
  fireEvent.click(screen.getByRole("button", { name: "检查所选成员授权" }));
  fireEvent.click(await screen.findByRole("checkbox"));
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(true);
  return { server, reads, writes, logout };
}

async function submit(retrying: boolean, status: number, code: string) {
  const view = await openEditor();
  const grant = { name: "授予记录权" };
  if (retrying) {
    fireEvent.click(screen.getByRole("button", grant));
    await screen.findByRole("button", retry);
  }
  view.server.write = () => error(status, code);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", retrying ? retry : grant));
  });
  expect(view.writes).toHaveLength(retrying ? 2 : 1);
  expect(new Set(view.writes).size).toBe(1);
  return view;
}

it("clears first confirmation but keeps readable details after a CSRF refusal", async () => {
  await submit(false, 403, "csrf_failed");
  expect(screen.getByRole("link", history)).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(false);
  expect(
    screen.getByRole("button", { name: "授予记录权" }).matches(":disabled"),
  ).toBe(true);
  expect(screen.queryByRole("button", retry)).toBeNull();
});

it("preserves the exact uncertain operation across a CSRF refusal on retry", async () => {
  const { writes } = await submit(true, 403, "csrf_failed");
  expect(screen.getByRole("link", history)).toBeTruthy();
  expect(JSON.parse(writes[0]!)).toEqual({
    client_operation_id: expect.any(String),
    expected_authorization: null,
    confirmed: true,
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", retry));
  });
  expect(writes).toEqual([writes[0], writes[0], writes[0]]);
});

describe.each(["first", "retry"])("%s authorization request", (attempt) => {
  it.each([
    [403, "workspace_authentication_required", "此工作区需要重新认证"],
    [401, "unauthorized", "登录 RadishNexus"],
  ] as const)(
    "clears the editor and history on %s",
    async (status, code, name) => {
      const { logout } = await submit(attempt === "retry", status, code);
      await screen.findByRole("heading", { name });
      expect(document.body.textContent).not.toMatch(
        /验收环境|候选成员|已授权成员|按原请求重试|dpl_history/,
      );
      expect(screen.queryByRole("region", manager)).toBeNull();
      expect(screen.queryByRole("checkbox")).toBeNull();
      if (status === 403) {
        expect(
          screen.getByRole("button", { name: "返回工作区选择" }),
        ).toBeTruthy();
        expect(screen.getByRole("button", { name: "退出登录" })).toBeTruthy();
        expect(logout).not.toHaveBeenCalled();
      } else
        expect(screen.queryByRole("button", { name: "退出登录" })).toBeNull();
    },
  );
});

describe.each(["candidates", "grants"] as const)(
  "manual %s refresh",
  (directory) => {
    it.each([403, 404])(
      "clears all management state on %s before checking detail access",
      async (status) => {
        const { server, reads, writes } = await openEditor();
        server.denied = directories[directory];
        server.status = status;
        let resolve!: (response: Response) => void;
        const recheck = new Promise<Response>((done) => {
          resolve = done;
        });
        server.configuration = () => recheck;
        const candidates = screen.getByRole("region", { name: "选择授权成员" });
        const refresh = within(screen.getByRole("region", manager))
          .getAllByRole("button", { name: "刷新" })
          .find(
            (button) =>
              candidates.contains(button) === (directory === "candidates"),
          );
        await act(async () => {
          fireEvent.click(refresh!);
        });
        expect(reads.filter((url) => url === server.denied)).toHaveLength(2);
        expect(screen.queryByRole("region", manager)).toBeNull();
        expect(document.body.textContent).not.toMatch(
          /候选成员|已授权成员|确认环境记录权/,
        );
        expect(
          reads.filter((url) => url === `${environment}/configuration`),
        ).toHaveLength(2);
        await act(async () => {
          resolve(status === 403 ? detail(false) : error(404, "not_found"));
        });
        expect(screen.queryByRole("region", manager)).toBeNull();
        server.denied = "";
        server.configuration = async () => detail(true);
        if (status === 403) {
          await screen.findByRole("link", history);
          fireEvent.focus(window);
        } else {
          expect(screen.queryByRole("link", history)).toBeNull();
          expect(screen.queryByText("验收环境")).toBeNull();
          fireEvent.click(screen.getByRole("button", { name: "重新读取环境" }));
        }
        await screen.findByRole("option", { name: /候选成员/ });
        await screen.findByText(/已授权成员/);
        expect(
          screen.getByLabelText<HTMLSelectElement>("授予记录权的成员").value,
        ).toBe("");
        expect(
          screen.queryByRole("region", { name: "单成员环境授权" }),
        ).toBeNull();
        expect(screen.queryByRole("checkbox")).toBeNull();
        expect(
          reads.filter((url) => url === `${grants}/usr_target`),
        ).toHaveLength(1);
        expect(writes).toHaveLength(0);
      },
    );
  },
);
