import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { CIRunPage } from "./CIRunPage";
import { ciRunTraceClient } from "./ci-run-trace-api";
import { succeededCIRunNexusViewFixture as build } from "./fixture";
import { stagingClient, type StagingResult } from "./staging-api";

const first = {
  ref: { type: "environment", id: "env_a" },
  name: "测试环境",
  key: "A",
  classification: "staging",
} as const;
const second = { ...first, ref: { ...first.ref, id: "env_b" }, key: "B" };
const receipt: StagingResult = {
  deployment: { type: "deployment", id: "dpl_success" },
  duplicate: false,
};
const entry = "记录 staging 部署结果",
  refresh = "读取最新构建",
  retry = "重试原请求",
  submit = "确认记录";
const button = (name: string) =>
  screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const checkbox = () => screen.getByRole<HTMLInputElement>("checkbox");
const field = (name: string) =>
  screen.getByLabelText<HTMLInputElement | HTMLSelectElement>(name);
const csrf = new AuthRequestError("安全校验失败", {
  status: 403,
  code: "csrf_failed",
});

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  vi.spyOn(ciRunTraceClient, "deployments").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
  vi.spyOn(ciRunTraceClient, "runTickets").mockResolvedValue({
    items: [],
    nextCursor: null,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function draft(page = 1) {
  const load = vi.fn().mockResolvedValue(build);
  const targets = vi
    .spyOn(stagingClient, "targets")
    .mockImplementation(async (_, __, after) =>
      after
        ? { items: [second], next_cursor: null }
        : { items: [first], next_cursor: "page2" },
    );
  const record = vi
    .spyOn(stagingClient, "record")
    .mockRejectedValue(new AuthRequestError("回执未知"));
  const navigate = vi.fn(),
    expired = vi.fn();
  render(
    <CIRunPage
      workspaceID="wrk_main"
      ciRunID="cir_build"
      load={load}
      navigate={navigate}
      onSessionExpired={expired}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: entry }));
  await screen.findByRole("option", { name: "测试环境（A）" });
  if (page === 2) {
    click("下一页环境");
    await screen.findByRole("option", { name: "测试环境（B）" });
  }
  for (const [label, value] of [
    ["目标环境", page === 1 ? "env_a" : "env_b"],
    ["部署结果", "failed"],
    ["开始时间（可选）", "2026-01-01T11:00"],
    ["完成时间", "2026-01-01T12:00"],
  ])
    fireEvent.change(field(label), { target: { value } });
  fireEvent.click(checkbox());
  expect(button(submit).disabled).toBe(false);
  return { load, targets, record, navigate, expired };
}

function expectUnconfirmedDraft() {
  expect(field("目标环境").value).toBe("");
  expect(field("部署结果").value).toBe("failed");
  expect(field("开始时间（可选）").value).toBe("2026-01-01T11:00");
  expect(field("完成时间").value).toBe("2026-01-01T12:00");
  expect(checkbox().checked).toBe(false);
  expect(button(submit).disabled).toBe(true);
}

async function recoverBlank() {
  click(refresh);
  await screen.findByRole("heading", { name: "CI Run" });
  expect(screen.queryByRole("button", { name: retry })).toBeNull();
  expect(screen.queryByLabelText("部署结果")).toBeNull();
  click(entry);
  await screen.findByRole("option", { name: "测试环境（A）" });
  for (const label of ["目标环境", "部署结果", "开始时间（可选）", "完成时间"])
    expect(field(label).value).toBe("");
  expect(checkbox().checked).toBe(false);
  expect(button(submit).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "上一页环境" })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
}

it.each([403, 404])(
  "drops the draft, cursor and confirmation across build denial %i and regrant",
  async (status) => {
    const { load, targets, record, expired } = await draft(2);
    load.mockRejectedValueOnce(new AuthRequestError("构建不可用", { status }));
    fireEvent.focus(window);
    await screen.findByText("构建不可用");
    expect(screen.queryByLabelText("部署结果")).toBeNull();
    await recoverBlank();
    expect(targets.mock.calls.map((call) => call[2])).toEqual([
      undefined,
      "page2",
      undefined,
    ]);
    expect(record).not.toHaveBeenCalled();
    expect(expired).not.toHaveBeenCalled();
  },
);

it.each(["unknown", "success", "error"])(
  "discards %s write state when the main read loses access",
  async (outcome) => {
    const { load, record, navigate } = await draft();
    const write = deferred<StagingResult>();
    if (outcome !== "unknown") record.mockReturnValueOnce(write.promise);
    click(submit);
    if (outcome === "unknown") await screen.findByText("回执未知");
    load.mockRejectedValueOnce(
      new AuthRequestError("构建不可用", { status: 404 }),
    );
    click(refresh);
    await screen.findByText("构建不可用");
    await act(async () => {
      if (outcome === "success") write.resolve(receipt);
      if (outcome === "error") write.reject(new Error("迟到的错误"));
    });
    expect(navigate).not.toHaveBeenCalled();
    await recoverBlank();
    expect(record).toHaveBeenCalledOnce();
  },
);

it.each(["pagehide", "reading", "restored"])(
  "ignores a late receipt during %s and requires a manual exact retry",
  async (mode) => {
    const { load, record, navigate } = await draft();
    const write = deferred<StagingResult>(),
      read = deferred<typeof build>();
    record.mockReturnValueOnce(write.promise).mockResolvedValueOnce(receipt);
    click(submit);
    if (mode === "pagehide")
      fireEvent(
        window,
        new PageTransitionEvent("pagehide", { persisted: true }),
      );
    else {
      if (mode === "reading") load.mockReturnValueOnce(read.promise);
      fireEvent.focus(window);
    }
    if (mode === "restored")
      await screen.findByRole("heading", { name: "CI Run" });
    else expect(screen.queryByRole("heading", { name: "CI Run" })).toBeNull();
    await act(async () => write.resolve(receipt));
    expect(navigate).not.toHaveBeenCalled();
    if (mode === "pagehide")
      fireEvent(
        window,
        new PageTransitionEvent("pageshow", { persisted: true }),
      );
    if (mode === "reading") await act(async () => read.resolve(build));
    fireEvent.click(await screen.findByRole("button", { name: retry }));
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(record).toHaveBeenCalledTimes(2);
    expect(record.mock.calls[1][2]).toEqual(record.mock.calls[0][2]);
  },
);

it("preserves only draft facts through a temporary build read failure", async () => {
  const { load, targets, record } = await draft();
  load.mockRejectedValueOnce(
    new AuthRequestError("暂时无法读取", { status: 503 }),
  );
  click(refresh);
  await screen.findByText("暂时无法读取");
  targets.mockResolvedValue({ items: [], next_cursor: null });
  click(refresh);
  await screen.findByText("当前没有可选的已授权 staging 环境。");
  expectUnconfirmedDraft();
  expect(record).not.toHaveBeenCalled();
});

it.each(["重新读取环境", "下一页环境", "读取最新构建", "focus"])(
  "honors %s after a first CSRF failure",
  async (action) => {
    const { targets, record } = await draft();
    record.mockRejectedValueOnce(csrf);
    click(submit);
    await screen.findByText("安全校验失败");
    expect(field("目标环境").value).toBe("env_a");
    expect(checkbox().checked).toBe(false);
    fireEvent.click(checkbox());
    targets.mockResolvedValue({ items: [], next_cursor: null });
    if (action === "focus") fireEvent.focus(window);
    else click(action);
    await screen.findByText("当前没有可选的已授权 staging 环境。");
    expect(targets).toHaveBeenCalledTimes(2);
    expect(targets.mock.calls[1][2]).toBe(
      action === "下一页环境" ? "page2" : undefined,
    );
    expectUnconfirmedDraft();
    expect(record).toHaveBeenCalledOnce();
  },
);

it("does not reload targets on a draft edit after CSRF failure", async () => {
  const { targets, record } = await draft();
  record.mockRejectedValueOnce(csrf);
  click(submit);
  await screen.findByText("安全校验失败");
  fireEvent.change(field("部署结果"), { target: { value: "canceled" } });
  expect(targets).toHaveBeenCalledOnce();
  expect(field("目标环境").value).toBe("env_a");
  expect(checkbox().checked).toBe(false);
});

it.each(["readable", "denied"])(
  "blocks all write retries until the missing source is rechecked as %s",
  async (outcome) => {
    const { record, targets, navigate } = await draft();
    const denied = new AuthRequestError("构建或环境不可用", { status: 404 });
    record
      .mockRejectedValueOnce(new Error("回执未知"))
      .mockRejectedValueOnce(denied)
      .mockResolvedValueOnce(receipt);
    const check = deferred<{ items: []; next_cursor: null }>();
    targets
      .mockRejectedValueOnce(
        new AuthRequestError("读取暂时失败", { status: 503 }),
      )
      .mockReturnValueOnce(check.promise);
    click(submit);
    fireEvent.click(await screen.findByRole("button", { name: retry }));
    await screen.findByText(/读取暂时失败/);
    expect(button(retry).disabled).toBe(true);
    expect(screen.queryByText("测试环境（A）")).toBeNull();
    click(retry);
    click("重新核对来源构建");
    expect(button(retry).disabled).toBe(true);
    expect(targets).toHaveBeenCalledTimes(3);
    expect(record).toHaveBeenCalledTimes(2);
    if (outcome === "denied") {
      await act(async () => check.reject(denied));
      await screen.findByText("当前无法访问此构建，请重新读取。");
      await recoverBlank();
      expect(record).toHaveBeenCalledTimes(2);
      expect(navigate).not.toHaveBeenCalled();
      return;
    }
    await act(async () => check.resolve({ items: [], next_cursor: null }));
    expect(screen.queryByText(/读取暂时失败/)).toBeNull();
    expect(record).toHaveBeenCalledTimes(2);
    expect(button(retry).disabled).toBe(false);
    click(retry);
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(record.mock.calls[2][2]).toEqual(record.mock.calls[0][2]);
  },
);

it.each(["csrf_failed", "forbidden"])(
  "keeps frozen target identity only for CSRF rejection on retry (%s)",
  async (code) => {
    const { record, targets, navigate } = await draft();
    record
      .mockRejectedValueOnce(new Error("回执未知"))
      .mockRejectedValueOnce(
        new AuthRequestError("请求被拒绝", { status: 403, code }),
      )
      .mockResolvedValueOnce(receipt);
    click(submit);
    fireEvent.click(await screen.findByRole("button", { name: retry }));
    await screen.findByText(/先前提交的结果仍未确认/);
    expect(!!screen.queryByText("测试环境（A）")).toBe(code === "csrf_failed");
    if (code === "csrf_failed")
      expect(screen.getByRole("alert").textContent).toContain(
        "本次重试未通过安全校验",
      );
    expect(targets).toHaveBeenCalledOnce();
    expect(record).toHaveBeenCalledTimes(2);
    click(retry);
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(record.mock.calls[2][2]).toEqual(record.mock.calls[0][2]);
  },
);

it("does not let an interrupted write expire a renewed view or release its in-flight retry", async () => {
  const { record, navigate, expired } = await draft();
  const previous = deferred<StagingResult>(),
    current = deferred<StagingResult>();
  record
    .mockReturnValueOnce(previous.promise)
    .mockReturnValueOnce(current.promise);
  click(submit);
  fireEvent.focus(window);
  fireEvent.click(await screen.findByRole("button", { name: retry }));
  expect(record.mock.calls[0][3]?.aborted).toBe(true);
  expect(record.mock.calls[1][3]?.aborted).toBe(false);
  expect(record.mock.calls[1][2]).toEqual(record.mock.calls[0][2]);
  await act(async () =>
    previous.reject(new AuthRequestError("会话已失效", { status: 401 })),
  );
  expect(expired).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: retry })).toBeNull();
  expect(screen.getByText("正在记录，请稍候。")).toBeTruthy();
  await act(async () => current.resolve(receipt));
  expect(navigate).toHaveBeenCalledOnce();
});
