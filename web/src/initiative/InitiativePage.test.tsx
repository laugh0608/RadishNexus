import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InitiativeListPage } from "./InitiativeListPage";
import { InitiativePage } from "./InitiativePage";

const fetchMock = vi.fn<typeof fetch>();
const expired = vi.fn();
const url = "/api/v1/workspaces/wrk_main/initiatives";
const detailURL = url + "/ini_first";
const goal = {
  ref: { type: "initiative", id: "ini_first" },
  title: "交付稳定性",
  summary: "初始摘要",
  desired_outcome: "可重复交付",
  owner_user_id: "usr_owner",
  owner_team_id: "tem_platform",
  status: "proposed",
  health: "on-track",
  start_at: "2026-12-26T00:12:23.456789Z",
  target_at: null,
  completed_at: null,
};

function detail(revision: number, changes: Record<string, unknown> = {}) {
  return Response.json({
    data: { ...goal, revision, capabilities: { manage: true }, ...changes },
  });
}

function rejected(status: number, code: string) {
  return Response.json(
    { error: { code, message: "rejected", request_id: "req_test" } },
    { status },
  );
}

function body(index: number) {
  return JSON.parse(String(fetchMock.mock.calls[index]?.[1]?.body));
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

function open() {
  return render(
    <InitiativePage
      workspaceID="wrk_main"
      initiativeID="ini_first"
      onSessionExpired={expired}
    />,
  );
}

async function createForm() {
  fetchMock.mockResolvedValueOnce(
    Response.json({ data: { items: [], next_cursor: null } }),
  );
  render(
    <InitiativeListPage
      workspaceID="wrk_main"
      isOwner
      onSessionExpired={expired}
    />,
  );
  await screen.findByText("当前工作区还没有 Initiative。");
  click("创建 Initiative");
  fireEvent.change(screen.getByLabelText("标题"), {
    target: { value: "发布准备" },
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  expired.mockReset();
  vi.spyOn(document, "cookie", "get").mockReturnValue(
    "__Host-radishnexus-csrf=" + "c".repeat(43),
  );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Initiative owner commands", () => {
  it("keeps an acknowledged creation discoverable beyond page one until access is lost", async () => {
    await createForm();
    const items = Array.from({ length: 25 }, (_, i) => ({
      ...goal,
      ref: { type: "initiative", id: "ini_" + (100 + i) },
      title: "较早的目标 " + i,
    }));
    fetchMock
      .mockResolvedValueOnce(detail(1, { title: "发布准备" }))
      .mockResolvedValueOnce(
        Response.json({ data: { items, next_cursor: "page2" } }),
      )
      .mockResolvedValueOnce(
        Response.json({ data: { items: [goal], next_cursor: null } }),
      )
      .mockResolvedValueOnce(rejected(404, "not_found"));
    click("保存");
    const name = "打开刚创建的 Initiative";
    const link = await screen.findByRole("link", { name });
    expect(link.getAttribute("href")).toBe(
      "/workspaces/wrk_main/initiatives/ini_first",
    );
    click("下一页");
    await screen.findByRole("link", { name: goal.title });
    expect(screen.queryByRole("link", { name })).toBeNull();
    click("刷新");
    await screen.findByRole("alert");
    expect(screen.queryByText(/创建请求已确认/)).toBeNull();
    expect(screen.queryByRole("link", { name: goal.title })).toBeNull();
  });

  it("loads named choices on demand, retries the same page and sends only the selected IDs", async () => {
    await createForm();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const directory = "/api/v1/workspaces/wrk_main";
    const first = Array.from({ length: 25 }, (_, index) => ({
      id: "usr_" + (100 + index),
      display_name: "同名成员",
    }));
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ data: { items: first, next_cursor: "page2" } }),
      )
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(
        Response.json({
          data: {
            items: [{ id: "usr_125", display_name: "同名成员" }],
            next_cursor: null,
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          data: {
            items: [{ id: "tem_dev", name: "开发团队" }],
            next_cursor: null,
          },
        }),
      )
      .mockResolvedValueOnce(detail(1))
      .mockResolvedValueOnce(
        Response.json({ data: { items: [goal], next_cursor: null } }),
      );
    click("选择负责人");
    const picker = within(screen.getByRole("group", { name: "负责人" }));
    await picker.findByRole("button", { name: "同名成员 usr_100" });
    fireEvent.click(picker.getByRole("button", { name: "下一页" }));
    fireEvent.click(
      await picker.findByRole("button", { name: "重试本页负责人" }),
    );
    fireEvent.click(
      await picker.findByRole("button", { name: "同名成员 usr_125" }),
    );
    expect(picker.queryByRole("button", { name: "下一页" })).toBeNull();
    click("选择责任团队");
    fireEvent.click(
      await screen.findByRole("button", { name: "开发团队 tem_dev" }),
    );
    click("保存");
    await screen.findByRole("link", { name: goal.title });
    expect(fetchMock.mock.calls.slice(1, 5).map(([path]) => path)).toEqual([
      directory + "/members?limit=25",
      directory + "/members?limit=25&after=page2",
      directory + "/members?limit=25&after=page2",
      directory + "/teams?limit=25",
    ]);
    expect(body(5)).toMatchObject({
      owner_user_id: "usr_125",
      owner_team_id: "tem_dev",
    });
    expect(JSON.stringify(body(5))).not.toMatch(/同名成员|开发团队/);
  });

  it("can clear an existing assignment without loading either directory", async () => {
    const cleared = { owner_user_id: null, owner_team_id: null };
    fetchMock
      .mockResolvedValueOnce(detail(1))
      .mockResolvedValueOnce(detail(2, cleared))
      .mockResolvedValueOnce(detail(2, cleared));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "清除负责人" }));
    click("清除责任团队");
    click("保存");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(body(1)).toMatchObject({ base_revision: 1, ...cleared });
  });

  it.each([401, 403, 404])(
    "removes the editor after a directory denial with %i",
    async (status) => {
      fetchMock
        .mockResolvedValueOnce(detail(1))
        .mockResolvedValueOnce(rejected(status, "unavailable"))
        .mockResolvedValueOnce(detail(1, { capabilities: { manage: false } }));
      open();
      fireEvent.change(await screen.findByLabelText("标题"), {
        target: { value: "目标草稿" },
      });
      click("选择责任团队");
      if (status === 401) {
        await screen.findByText("会话已失效，请重新登录。");
        expect(screen.queryByText(goal.title)).toBeNull();
      } else {
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
        await screen.findByRole("heading", { name: goal.title });
      }
      expect(screen.queryByDisplayValue("目标草稿")).toBeNull();
      expect(screen.queryByRole("group", { name: "责任团队" })).toBeNull();
      expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    },
  );

  it("unlocks a rejected replay after a conflict without blindly resubmitting", async () => {
    fetchMock
      .mockResolvedValueOnce(detail(1))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(rejected(409, "conflict"))
      .mockResolvedValueOnce(detail(2, { title: "新版本" }));
    open();
    fireEvent.change(await screen.findByLabelText("标题"), {
      target: { value: "原草稿" },
    });
    click("保存");
    fireEvent.click(await screen.findByRole("button", { name: "重试原请求" }));
    await screen.findByRole("heading", { name: "新版本" });
    expect(body(2)).toEqual(body(1));
    expect(screen.queryByRole("button", { name: "重试原请求" })).toBeNull();
    expect(screen.getByDisplayValue("原草稿")).toBeTruthy();
    click("已核对，继续编辑草稿");
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "保存" }).disabled,
    ).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("uses the current revision for consecutive status changes and preserves status during metadata edits", async () => {
    const completed = {
      status: "completed",
      completed_at: "2026-12-26T01:02:03.012345Z",
    };
    fetchMock.mockResolvedValueOnce(detail(1));
    open();
    for (const [index, change] of [
      { status: "planned" },
      { status: "active" },
      completed,
    ].entries()) {
      fetchMock
        .mockResolvedValueOnce(detail(index + 2, change))
        .mockResolvedValueOnce(detail(index + 2, change));
      const next = await screen.findByLabelText<HTMLSelectElement>("下一状态");
      expect(next.value).toBe(change.status);
      click("提交状态流转");
      const writeIndex = index * 2 + 1;
      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledTimes(writeIndex + 2),
      );
      expect(fetchMock.mock.calls[writeIndex]?.[0]).toBe(detailURL + "/status");
      expect(body(writeIndex)).toEqual({
        client_operation_id: expect.any(String),
        base_revision: index + 1,
        status: change.status,
      });
    }
    await screen.findByText("当前状态为终态，不能继续流转。");
    expect(screen.queryByLabelText("下一状态")).toBeNull();
    expect(screen.queryByLabelText("完成时间")).toBeNull();
    fireEvent.change(screen.getByLabelText("摘要"), {
      target: { value: "复盘" },
    });
    const newGoal = { ...completed, summary: "已确认复盘" };
    fetchMock
      .mockResolvedValueOnce(detail(5, newGoal))
      .mockResolvedValueOnce(detail(5, newGoal));
    click("保存");
    await screen.findByText("已确认复盘", { selector: "dd" });
    expect(fetchMock.mock.calls[7]?.[1]?.method).toBe("PATCH");
    expect(body(7)).toMatchObject({
      base_revision: 4,
      summary: "复盘",
      start_at: goal.start_at,
      ...completed,
    });
    expect(screen.getByLabelText<HTMLTextAreaElement>("摘要").value).toBe(
      "已确认复盘",
    );
  });

  it("requires a read at least as new as the acknowledged revision before allowing the next write", async () => {
    let release!: (response: Response) => void;
    fetchMock
      .mockResolvedValueOnce(detail(1))
      .mockResolvedValueOnce(detail(2))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      )
      .mockResolvedValueOnce(detail(3, { title: "交错修改" }));
    open();
    fireEvent.change(await screen.findByLabelText("标题"), {
      target: { value: "本次修改" },
    });
    click("保存");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(screen.queryByLabelText("标题")).toBeNull();
    expect(screen.queryByLabelText("下一状态")).toBeNull();
    await act(async () => release(detail(1)));
    await screen.findByText("尚未读到最新版本，请重试。");
    expect(screen.queryByLabelText("标题")).toBeNull();
    click("重试 Initiative");
    expect((await screen.findByLabelText<HTMLInputElement>("标题")).value).toBe(
      "交错修改",
    );
  });

  it("rechecks after a conflict, retaining only edited fields until the owner confirms", async () => {
    const latest = { status: "planned", summary: "他人摘要" };
    fetchMock
      .mockResolvedValueOnce(detail(1))
      .mockResolvedValueOnce(rejected(409, "conflict"))
      .mockResolvedValueOnce(detail(2, latest))
      .mockResolvedValueOnce(detail(3, latest))
      .mockResolvedValueOnce(detail(3, { ...latest, title: "原稿" }));
    open();
    fireEvent.change(await screen.findByLabelText("标题"), {
      target: { value: "原稿" },
    });
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "提交状态流转" })
        .disabled,
    ).toBe(true);
    click("保存");
    await screen.findByRole("button", { name: "已核对，继续编辑草稿" });
    expect(screen.getByLabelText<HTMLInputElement>("标题").value).toBe("原稿");
    expect(screen.getByLabelText<HTMLTextAreaElement>("摘要").value).toBe(
      "他人摘要",
    );
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "保存" }).disabled,
    ).toBe(true);
    click("已核对，继续编辑草稿");
    click("保存");
    await screen.findByRole("heading", { name: "原稿" });
    expect(body(3)).toMatchObject({
      title: "原稿",
      base_revision: 2,
      ...latest,
    });
    expect(body(3).client_operation_id).not.toBe(body(1).client_operation_id);
  });

  it("retries the exact status command after a lost response and an intervening refresh", async () => {
    fetchMock
      .mockResolvedValueOnce(detail(1))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(detail(3, { status: "active" }))
      .mockResolvedValueOnce(detail(3, { status: "active" }))
      .mockResolvedValueOnce(
        detail(3, { status: "active", title: "当前目标" }),
      );
    open();
    fireEvent.click(
      await screen.findByRole("button", { name: "提交状态流转" }),
    );
    await screen.findByRole("button", { name: "重试原请求" });
    fireEvent(window, new Event("focus"));
    await screen.findByRole("button", { name: "重试原请求" });
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "保存" }).disabled,
    ).toBe(true);
    click("重试原请求");
    await screen.findByRole("heading", { name: "当前目标" });
    expect(body(3)).toEqual(body(1));
    expect(body(3)).toMatchObject({ base_revision: 1, status: "planned" });
    expect(screen.getByLabelText<HTMLSelectElement>("下一状态").value).toBe(
      "completed",
    );
  });

  it("keeps an uncertain create through CSRF rejection and sends whole-second UTC timestamps", async () => {
    await createForm();
    const input = "2030-12-31T16:20";
    fireEvent.change(screen.getByLabelText("目标时间"), {
      target: { value: input },
    });
    fetchMock
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(rejected(403, "csrf_failed"))
      .mockResolvedValueOnce(detail(1, { title: "发布准备" }))
      .mockResolvedValueOnce(
        Response.json({
          data: { items: [{ ...goal, title: "发布准备" }], next_cursor: null },
        }),
      );
    click("保存");
    await screen.findByRole("button", { name: "重试原请求" });
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "收起创建表单" })
        .disabled,
    ).toBe(true);
    click("重试原请求");
    await screen.findByText(/安全校验失败/);
    expect(screen.getByLabelText<HTMLInputElement>("标题").value).toBe(
      "发布准备",
    );
    expect(expired).not.toHaveBeenCalled();
    click("重试原请求");
    await screen.findByRole("link", { name: "发布准备" });
    expect(body(1).target_at).toBe(
      new Date(input).toISOString().slice(0, 19) + "Z",
    );
    expect(body(2)).toEqual(body(1));
    expect(body(3)).toEqual(body(1));
    expect(fetchMock.mock.calls[3]?.[0]).toBe(url);
    expect(screen.queryByLabelText("标题")).toBeNull();
  });

  it("preserves a draft when the CSRF cookie is missing without a server 401", async () => {
    await createForm();
    vi.spyOn(document, "cookie", "get").mockReturnValue("");
    click("保存");
    await screen.findByText(/安全校验失败/);
    expect(screen.getByLabelText<HTMLInputElement>("标题").value).toBe(
      "发布准备",
    );
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(expired).not.toHaveBeenCalled();
  });
});

describe("Initiative access changes", () => {
  it("does not show either command to a read-only member", async () => {
    fetchMock.mockResolvedValueOnce(
      detail(1, { capabilities: { manage: false } }),
    );
    open();
    await screen.findByRole("heading", { name: goal.title });
    expect(screen.queryByLabelText("标题")).toBeNull();
    expect(screen.queryByLabelText("下一状态")).toBeNull();
  });

  it("rechecks the detail as read-only after a management denial", async () => {
    fetchMock
      .mockResolvedValueOnce(detail(1))
      .mockResolvedValueOnce(rejected(403, "forbidden"))
      .mockResolvedValueOnce(detail(1, { capabilities: { manage: false } }));
    open();
    fireEvent.change(await screen.findByLabelText("标题"), {
      target: { value: "原稿" },
    });
    click("保存");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    await screen.findByRole("heading", { name: goal.title });
    expect(screen.queryByLabelText("标题")).toBeNull();
    expect(screen.queryByLabelText("下一状态")).toBeNull();
    expect(expired).not.toHaveBeenCalled();
  });

  it.each([401, 404])(
    "clears the detail and discards the pending write after a %i on refresh",
    async (status) => {
      let finish!: (value: Response) => void;
      fetchMock
        .mockResolvedValueOnce(detail(1))
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finish = resolve;
            }),
        )
        .mockResolvedValueOnce(rejected(status, "unavailable"));
      open();
      fireEvent.change(await screen.findByLabelText("标题"), {
        target: { value: "本地草稿" },
      });
      click("保存");
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      fireEvent(window, new Event("focus"));
      await screen.findByRole("alert");
      expect(screen.queryByDisplayValue("本地草稿")).toBeNull();
      expect(screen.queryByText(goal.title)).toBeNull();
      expect(screen.queryByRole("button", { name: "重试原请求" })).toBeNull();
      await act(async () => finish(detail(2, { title: "迟到写入" })));
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(screen.queryByText("迟到写入")).toBeNull();
      expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    },
  );

  it.each([401, 404])(
    "forgets the current object on a %i after an uncertain write",
    async (status) => {
      fetchMock
        .mockResolvedValueOnce(detail(1))
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValueOnce(rejected(status, "unavailable"));
      open();
      fireEvent.change(await screen.findByLabelText("标题"), {
        target: { value: "本地草稿" },
      });
      click("保存");
      fireEvent.click(
        await screen.findByRole("button", { name: "重试原请求" }),
      );
      await waitFor(() => expect(screen.queryByText(goal.title)).toBeNull());
      expect(screen.queryByDisplayValue("本地草稿")).toBeNull();
      expect(screen.queryByRole("button", { name: "重试原请求" })).toBeNull();
      expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    },
  );

  it.each([401, 404])(
    "clears a creation draft when the list loses access with %i",
    async (status) => {
      await createForm();
      fetchMock.mockResolvedValueOnce(rejected(status, "unavailable"));
      click("刷新");
      await screen.findByRole("alert");
      expect(screen.queryByDisplayValue("发布准备")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "创建 Initiative" }),
      ).toBeNull();
      expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
    },
  );

  it.each([
    { revision: 0 },
    { ref: { type: "initiative", id: "ini_other" } },
    { health: "constructor" },
    { status: "toString" },
  ])("rejects an invalid current object %j", async (changes) => {
    fetchMock.mockResolvedValueOnce(detail(1, changes));
    open();
    await screen.findByRole("alert");
    expect(screen.queryByText(goal.title)).toBeNull();
    expect(screen.queryByLabelText("标题")).toBeNull();
  });
});
