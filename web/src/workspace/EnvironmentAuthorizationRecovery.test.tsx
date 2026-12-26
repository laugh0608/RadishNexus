import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { ciRunTraceClient } from "../nexus-view/ci-run-trace-api";
import { configurationClient } from "./configuration-api";
import { StagingEnvironmentPage } from "./DeliveryConfigurationPanel";
import type {
  AuthorizationMember,
  DeliveryObject,
} from "./delivery-configuration-api";

const environment: DeliveryObject = {
  id: "env_stage",
  kind: "environment",
  key: "stage",
  name: "Staging",
  category: "staging",
  status: "active",
  ownerTeamID: "tem_main",
  canManage: true,
  canGrant: true,
  canRevoke: true,
  canLinkRepository: false,
};
const first: AuthorizationMember = {
  id: "usr_a",
  name: "同名",
  eligible: true,
  authorization: { id: "dpa_first", status: "active" },
};
const revoked: AuthorizationMember = {
  ...first,
  authorization: { id: "dpa_first", status: "revoked" },
};
const second: AuthorizationMember = {
  ...first,
  authorization: { id: "dpa_second", status: "active" },
};
const other: AuthorizationMember = {
  ...first,
  id: "usr_b",
  authorization: { id: "dpa_other", status: "active" },
};
const grant = "授予记录权",
  revoke = "撤销记录权",
  retry = "按原请求重试",
  abandon = "放弃本次待确认请求并刷新";
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const checkbox = () => screen.getByRole<HTMLInputElement>("checkbox");
const editor = () => screen.getByRole("region", { name: "单成员环境授权" });
const manager = () => screen.getByRole("region", { name: "环境授权管理" });
const rows = () =>
  within(manager()).getAllByRole("button", { name: "查看并配置授权" });
const refreshList = () =>
  fireEvent.click(
    within(manager()).getAllByRole("button", { name: "刷新" })[0],
  );
const temporary = new AuthRequestError("临时读取失败", { status: 503 });
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function setup(member = first) {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  vi.spyOn(ciRunTraceClient, "environmentDeployments").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  vi.spyOn(configurationClient, "members").mockResolvedValue({
    items: [first, other].map(({ name, id }) => ({
      id,
      name,
      eligible: true,
    })),
    nextCursor: null,
  });
  const data = { member };
  const client = {
    list: vi.fn(),
    create: vi.fn(),
    read: vi.fn().mockResolvedValue(environment),
    authorizations: vi.fn().mockImplementation(async () => ({
      items: [data.member, other],
      nextCursor: null,
    })),
    authorization: vi
      .fn()
      .mockImplementation(async (_w: string, _e: string, id: string) =>
        id === other.id ? other : data.member,
      ),
    changeAuthorization: vi
      .fn()
      .mockRejectedValue(new AuthRequestError("回执未知")),
  };
  render(
    <StagingEnvironmentPage
      client={client}
      environmentID={environment.id}
      workspaceID="wrk_main"
      workspaceName="主工作区"
      userID="usr_owner"
      isOwner
      onSessionExpired={vi.fn()}
    />,
  );
  fireEvent.click(
    (await screen.findAllByRole("button", { name: "查看并配置授权" }))[0],
  );
  await screen.findByRole("checkbox");
  return { client, data };
}
function confirmAction(action = revoke) {
  fireEvent.click(checkbox());
  click(action);
}
function restore() {
  fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
  fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
}
it.each(["pageshow", "visibility", "list", "reselect"])(
  "invalidates an old confirmation before %s can reuse it",
  async (mode) => {
    const { client, data } = await setup();
    fireEvent.click(checkbox());
    expect(button(revoke).disabled).toBe(false);
    data.member = second;
    if (mode === "pageshow") restore();
    if (mode === "visibility")
      fireEvent(document, new Event("visibilitychange"));
    if (mode === "list") refreshList();
    if (mode === "reselect") fireEvent.click(rows()[0]);
    await screen.findByRole("checkbox");
    expect(checkbox().checked).toBe(false);
    expect(button(revoke).disabled).toBe(true);
    expect(client.changeAuthorization).not.toHaveBeenCalled();
    confirmAction();
    await screen.findByRole("button", { name: retry });
    expect(
      client.changeAuthorization.mock.calls[0][4].expected_authorization,
    ).toEqual(second.authorization);
  },
);
it.each(["read", "authorizations"] as const)(
  "keeps interrupted and uncertain writes through %s failures",
  async (key) => {
    for (const busy of [true, false]) {
      const { client, data } = await setup();
      const write = deferred<void>();
      if (busy) client.changeAuthorization.mockReturnValueOnce(write.promise);
      confirmAction();
      if (!busy) await screen.findByRole("button", { name: retry });
      client[key].mockRejectedValueOnce(temporary);
      fireEvent.focus(window);
      await screen.findByText("临时读取失败");
      expect(screen.queryByRole("button", { name: retry })).toBeNull();
      if (busy)
        await act(async () => write.reject(new Error("迟到的未知回执")));
      data.member = second;
      fireEvent.focus(window);
      const action = await screen.findByRole<HTMLButtonElement>("button", {
        name: retry,
      });
      await waitFor(() => expect(action.disabled).toBe(false));
      expect(client.changeAuthorization).toHaveBeenCalledOnce();
      client.changeAuthorization.mockResolvedValueOnce(undefined);
      await act(async () => {
        fireEvent.click(action);
      });
      await screen.findByRole("checkbox");
      expect(client.changeAuthorization.mock.calls[1]).toEqual(
        client.changeAuthorization.mock.calls[0],
      );
      expect(checkbox().checked).toBe(false);
      confirmAction();
      expect(
        client.changeAuthorization.mock.calls[2][4].expected_authorization,
      ).toEqual(second.authorization);
      cleanup();
    }
  },
);
it("clears pending work permanently when management access is lost", async () => {
  const { client } = await setup();
  confirmAction();
  await screen.findByRole("button", { name: retry });
  client.read.mockResolvedValueOnce({
    ...environment,
    canManage: false,
    canGrant: false,
    canRevoke: false,
  });
  restore();
  await screen.findByText("授权管理由当前 Workspace owner 操作。");
  expect(screen.queryByRole("region", { name: "环境授权管理" })).toBeNull();
  fireEvent.focus(window);
  await screen.findByRole("region", { name: "环境授权管理" });
  expect(screen.queryByRole("button", { name: retry })).toBeNull();
  expect(screen.queryByRole("region", { name: "单成员环境授权" })).toBeNull();
  expect(client.changeAuthorization).toHaveBeenCalledOnce();
});

it.each(["busy", "unknown"])(
  "prevents both ways of changing members while a write is %s",
  async (mode) => {
    const { client } = await setup();
    const request = deferred<void>();
    if (mode === "busy")
      client.changeAuthorization.mockReturnValueOnce(request.promise);
    confirmAction();
    if (mode === "unknown") await screen.findByRole("button", { name: retry });
    const picker = screen.getByLabelText<HTMLSelectElement>("授予记录权的成员");
    expect(picker.disabled).toBe(true);
    expect(button("检查所选成员授权").disabled).toBe(true);
    expect(rows()[1].matches(":disabled")).toBe(true);
    fireEvent.click(rows()[1]);
    expect(editor().textContent).toContain(first.id);
    if (mode === "busy") await act(async () => request.reject(temporary));
    expect(client.changeAuthorization).toHaveBeenCalledOnce();
    click(abandon);
    await screen.findByRole("checkbox");
    expect(screen.queryByRole("button", { name: retry })).toBeNull();
    expect(picker.disabled).toBe(false);
    expect(editor().textContent).not.toMatch(/回执未知|临时读取失败/);
    fireEvent.click(rows()[1]);
    await screen.findByText("同名 · usr_b");
    expect(checkbox().checked).toBe(false);
  },
);

it("reconciles list and editor after conflict and discard without overwriting the observed generation", async () => {
  const { client, data } = await setup();
  data.member = revoked;
  client.changeAuthorization.mockRejectedValueOnce(
    new AuthRequestError("授权已变化", { status: 409 }),
  );
  await act(async () => {
    confirmAction();
  });
  expect(client.authorizations).toHaveBeenCalledTimes(2);
  expect(within(manager()).getAllByRole("listitem")[0].textContent).toContain(
    "已撤销",
  );
  expect(editor().textContent).toContain("当前授权：已撤销");
  expect(checkbox().checked).toBe(false);
  confirmAction(grant);
  await screen.findByRole("button", { name: retry });
  expect(
    client.changeAuthorization.mock.calls[1][4].expected_authorization,
  ).toEqual(revoked.authorization);
  data.member = second;
  fireEvent.focus(window);
  await screen.findByText(/授权 ID：dpa_second/);
  expect(editor().textContent).toContain("当前授权：已授予");
  expect(editor().textContent).toContain("dpa_first");
  expect(editor().textContent).toContain("原请求：授予记录权");
  expect(client.changeAuthorization).toHaveBeenCalledTimes(2);
  click(retry);
  await screen.findByRole("button", { name: retry });
  expect(client.changeAuthorization.mock.calls[2]).toEqual(
    client.changeAuthorization.mock.calls[1],
  );
  click(abandon);
  await screen.findByRole("checkbox");
  expect(editor().textContent).not.toMatch(/dpa_first|回执未知/);
});

it.each(["grant", "revoke"])(
  "only allows revocation retries after archival (%s)",
  async (mode) => {
    const { client } = await setup(mode === "grant" ? revoked : first);
    confirmAction(mode === "grant" ? grant : revoke);
    await screen.findByRole("button", { name: retry });
    client.read.mockResolvedValue({
      ...environment,
      status: "archived",
      canGrant: false,
    });
    await act(async () => restore());
    const again = await screen.findByRole<HTMLButtonElement>("button", {
      name: retry,
    });
    expect(again.disabled).toBe(mode === "grant");
    fireEvent.click(again);
    if (mode === "grant") {
      expect(client.changeAuthorization).toHaveBeenCalledOnce();
      expect(editor().textContent).toContain("不可重试授予");
    } else {
      await screen.findByRole("button", { name: retry });
      expect(client.changeAuthorization.mock.calls[1]).toEqual(
        client.changeAuthorization.mock.calls[0],
      );
    }
  },
);

it("clears old errors and loading feedback after read recovery without replaying writes", async () => {
  const { client, data } = await setup();
  client.changeAuthorization.mockResolvedValueOnce(undefined);
  client.authorization.mockRejectedValueOnce(temporary);
  data.member = revoked;
  confirmAction();
  await screen.findByText("临时读取失败");
  expect(editor().textContent).not.toMatch(/正在读取|正在重新读取/);
  click("重新读取授权");
  await screen.findByRole("checkbox");
  expect(editor().textContent).not.toMatch(
    /临时读取失败|正在读取|正在重新读取/,
  );
  expect(editor().textContent).toContain("当前授权：已撤销");
  expect(client.changeAuthorization).toHaveBeenCalledOnce();
});

it("keeps only the frozen request until a single-member read recovers", async () => {
  const { client } = await setup();
  confirmAction();
  await screen.findByRole("button", { name: retry });
  client.authorization.mockRejectedValueOnce(temporary);
  fireEvent.focus(window);
  await screen.findByText("临时读取失败");
  expect(button(retry).disabled).toBe(true);
  click("重新读取授权");
  await waitFor(() => expect(button(retry).disabled).toBe(false));
  expect(client.changeAuthorization).toHaveBeenCalledOnce();
  click(retry);
  await screen.findByRole("button", { name: retry });
  expect(client.changeAuthorization.mock.calls[1]).toEqual(
    client.changeAuthorization.mock.calls[0],
  );
});

it("ignores a superseded single-member read and only confirms the new grant", async () => {
  const { client, data } = await setup();
  const old = deferred<AuthorizationMember>();
  client.authorization.mockReturnValueOnce(old.promise);
  click("重新读取授权");
  await waitFor(() => expect(client.authorization).toHaveBeenCalledTimes(2));
  data.member = second;
  refreshList();
  await screen.findByText(/授权 ID：dpa_second/);
  await act(async () => old.resolve(first));
  expect(client.authorization.mock.calls[1][3].aborted).toBe(true);
  expect(editor().textContent).not.toContain("dpa_first");
  expect(checkbox().checked).toBe(false);
  confirmAction();
  await screen.findByRole("button", { name: retry });
  expect(
    client.changeAuthorization.mock.calls[0][4].expected_authorization,
  ).toEqual(second.authorization);
});

it("rechecks the grant after an uncertain retry conflicts without changing the command", async () => {
  const { client, data } = await setup();
  confirmAction();
  await screen.findByRole("button", { name: retry });
  data.member = second;
  client.changeAuthorization.mockRejectedValueOnce(
    new AuthRequestError("授权冲突", { status: 409 }),
  );
  click(retry);
  await screen.findByText(/授权 ID：dpa_second/);
  expect(editor().textContent).toContain("dpa_first");
  expect(editor().textContent).toContain("授权冲突");
  expect(client.changeAuthorization).toHaveBeenCalledTimes(2);
  client.changeAuthorization.mockResolvedValueOnce(undefined);
  await act(async () => {
    click(retry);
  });
  const calls = client.changeAuthorization.mock.calls;
  expect(calls[2]).toEqual(calls[0]);
  expect(calls[1]).toEqual(calls[0]);
  expect(editor().textContent).not.toMatch(/dpa_first|授权冲突|按原请求重试/);
  expect(checkbox().checked).toBe(false);
  expect(client.authorizations).toHaveBeenCalledTimes(3);
});

it.each(["success", "error"])(
  "ignores late %s after an authorization directory denial",
  async (mode) => {
    const { client } = await setup();
    const old = deferred<void>();
    client.changeAuthorization.mockReturnValueOnce(old.promise);
    confirmAction();
    client.authorizations.mockRejectedValueOnce(
      new AuthRequestError("已失权", { status: 403 }),
    );
    refreshList();
    await screen.findByRole("button", { name: "重新核对授权管理" });
    expect(screen.queryByRole("region", { name: "环境授权管理" })).toBeNull();
    click("重新核对授权管理");
    await screen.findByText(/同名 · usr_a · 已授予/);
    await act(async () => {
      if (mode === "success") old.resolve(undefined);
      else old.reject(temporary);
    });
    expect(screen.queryByRole("button", { name: retry })).toBeNull();
    expect(screen.queryByRole("region", { name: "单成员环境授权" })).toBeNull();
    expect(client.changeAuthorization).toHaveBeenCalledOnce();
    expect(client.authorizations).toHaveBeenCalledTimes(3);
  },
);

it("rereads the active generation before accepting a new revocation after a regrant", async () => {
  const { client, data } = await setup();
  for (const [action, next] of [
    [revoke, revoked],
    [grant, second],
    [
      revoke,
      {
        ...second,
        authorization: { id: "dpa_second", status: "revoked" as const },
      },
    ],
  ] as const) {
    expect(checkbox().checked).toBe(false);
    expect(button(action).disabled).toBe(true);
    client.changeAuthorization.mockImplementationOnce(async () => {
      data.member = next;
    });
    await act(async () => {
      confirmAction(action);
    });
    expect(editor().textContent).toContain(next.authorization!.id);
  }
  const calls = client.changeAuthorization.mock.calls;
  expect(calls.map((c) => [c[3], c[4].expected_authorization])).toEqual([
    ["DELETE", first.authorization],
    ["PUT", revoked.authorization],
    ["DELETE", second.authorization],
  ]);
  expect(new Set(calls.map((c) => c[4].client_operation_id)).size).toBe(3);
});

it("waits for an authorized environment before rereading either directory or enabling a retry", async () => {
  const { client } = await setup();
  confirmAction();
  await screen.findByRole("button", { name: retry });
  client.read.mockRejectedValueOnce(temporary);
  fireEvent.focus(window);
  await screen.findByText("临时读取失败");
  expect(client.authorizations).toHaveBeenCalledOnce();
  expect(configurationClient.members).toHaveBeenCalledOnce();
  const directory = deferred<{
    items: AuthorizationMember[];
    nextCursor: null;
  }>();
  client.authorizations.mockReturnValueOnce(directory.promise);
  click("刷新对象配置");
  await waitFor(() => expect(client.authorizations).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("button", { name: retry })).toBeNull();
  expect(client.authorization).toHaveBeenCalledOnce();
  await act(async () =>
    directory.resolve({ items: [first, other], nextCursor: null }),
  );
  expect(button(retry).disabled).toBe(false);
  expect(client.authorization).toHaveBeenCalledTimes(2);
  expect(client.changeAuthorization).toHaveBeenCalledOnce();
});
