import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StagingDeploymentForm } from "./StagingDeploymentForm";
import { AuthRequestError } from "../auth/api";
import {
  type StagingClient,
  type StagingResult,
  type StagingTargets,
} from "./staging-api";
const target = {
  ref: { type: "environment" as const, id: "env_stage" },
  name: "Staging",
  key: "STAGE",
  classification: "staging" as const,
};
const result: StagingResult = {
  deployment: { type: "deployment", id: "dpl_one" },
  duplicate: false,
};
function setup(client: StagingClient, available = true) {
  const navigate = vi.fn(),
    expired = vi.fn();
  const props = {
    workspaceID: "wrk_main",
    ciRunID: "cir_build",
    available,
    navigate,
    onSessionExpired: expired,
    onUnavailable: vi.fn(),
    client,
  };
  const view = render(<StagingDeploymentForm {...props} />);
  return { ...view, navigate, expired, props };
}
async function fill() {
  fireEvent.click(
    screen.getByRole("button", { name: "记录 staging 部署结果" }),
  );
  await screen.findByRole("option", { name: "Staging（STAGE）" });
  fireEvent.change(screen.getByLabelText("目标环境"), {
    target: { value: "env_stage" },
  });
  fireEvent.change(screen.getByLabelText("部署结果"), {
    target: { value: "failed" },
  });
  fireEvent.change(screen.getByLabelText("完成时间"), {
    target: { value: "2026-01-01T12:00" },
  });
}
function client() {
  return {
    targets: vi.fn().mockResolvedValue({ items: [target], next_cursor: null }),
    record: vi.fn().mockResolvedValue(result),
  };
}
describe("staging recording", () => {
  it("requires explicit result and confirmation, resets confirmation on changes, navigates after success", async () => {
    const c = client(),
      { navigate } = setup(c);
    await fill();
    expect(
      (screen.getByRole("button", { name: "确认记录" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(screen.getByLabelText("部署结果"), {
      target: { value: "canceled" },
    });
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(
      false,
    );
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "确认记录" }));
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(
        "/workspaces/wrk_main/deployments/dpl_one",
      ),
    );
    expect(c.record.mock.calls[0]![2]).toMatchObject({
      status: "canceled",
      confirmed: true,
      started_at: null,
    });
  });
  it("freezes an uncertain operation across focus rechecks and reuses exact payload", async () => {
    const c = client();
    c.record.mockRejectedValueOnce(new AuthRequestError("未知结果"));
    const { rerender, props } = setup(c);
    await fill();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "确认记录" }));
    await screen.findByText("未知结果");
    expect(screen.queryByLabelText("部署结果")).toBeNull();
    rerender(<StagingDeploymentForm {...props} available={false} />);
    expect(screen.queryByRole("button", { name: "重试原请求" })).toBeNull();
    rerender(<StagingDeploymentForm {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "重试原请求" }));
    await waitFor(() => expect(c.record).toHaveBeenCalledTimes(2));
    expect(c.record.mock.calls[1]![2]).toEqual(c.record.mock.calls[0]![2]);
  });
  it.each([400, 403, 404, 409])(
    "rereads targets after a rejected first submission (%i) and requires a new confirmation",
    async (status) => {
      const c = client();
      const alternative = {
        ...target,
        name: "Other",
        ref: { ...target.ref, id: "env_other" },
      };
      c.targets
        .mockResolvedValueOnce({ items: [target], next_cursor: null })
        .mockResolvedValue({ items: [alternative], next_cursor: null });
      c.record.mockRejectedValueOnce(
        new AuthRequestError("无法记录这个目标", { status }),
      );
      const { props, navigate } = setup(c);
      await fill();
      fireEvent.click(screen.getByRole("checkbox"));
      fireEvent.click(screen.getByRole("button", { name: "确认记录" }));
      await screen.findByRole("option", { name: "Other（STAGE）" });
      expect(screen.getByRole("alert").textContent).toContain(
        "无法记录这个目标",
      );
      expect(
        screen.queryByRole("option", { name: "Staging（STAGE）" }),
      ).toBeNull();
      expect(screen.queryByRole("button", { name: "重试原请求" })).toBeNull();
      const environment = screen.getByLabelText<HTMLSelectElement>("目标环境");
      const confirm = screen.getByRole<HTMLInputElement>("checkbox");
      const submit = screen.getByRole<HTMLButtonElement>("button", {
        name: "确认记录",
      });
      expect(environment.value).toBe("");
      expect(screen.getByLabelText<HTMLSelectElement>("部署结果").value).toBe(
        "failed",
      );
      expect(screen.getByLabelText<HTMLInputElement>("完成时间").value).toBe(
        "2026-01-01T12:00",
      );
      expect(confirm.checked).toBe(false);
      expect(c.record).toHaveBeenCalledOnce();
      expect(props.onUnavailable).not.toHaveBeenCalled();
      fireEvent.change(environment, { target: { value: alternative.ref.id } });
      expect(submit.disabled).toBe(true);
      fireEvent.click(confirm);
      fireEvent.click(submit);
      await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
      expect(c.record.mock.calls[1]![2]).toMatchObject({
        environment_id: "env_other",
        status: "failed",
      });
      expect(c.record.mock.calls[1]![2].client_operation_id).not.toBe(
        c.record.mock.calls[0]![2].client_operation_id,
      );
    },
  );
  it("keeps the staging form after a CSRF-rejected first submission", async () => {
    const c = client();
    c.record.mockRejectedValueOnce(
      new AuthRequestError("安全校验失败，请刷新页面后重试。", {
        code: "csrf_failed",
        status: 403,
      }),
    );
    setup(c);
    await fill();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "确认记录" }));

    await screen.findByText("安全校验失败，请刷新页面后重试。");
    expect(screen.getByLabelText<HTMLSelectElement>("目标环境").value).toBe(
      "env_stage",
    );
    expect(screen.getByLabelText<HTMLSelectElement>("部署结果").value).toBe(
      "failed",
    );
    expect(screen.getByLabelText<HTMLInputElement>("完成时间").value).toBe(
      "2026-01-01T12:00",
    );
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(
      false,
    );
    expect(screen.queryByRole("button", { name: "重试原请求" })).toBeNull();
    expect(c.record).toHaveBeenCalledOnce();
  });
  it("keeps the original request after an exact retry is rejected while the source remains readable", async () => {
    const c = client();
    c.targets
      .mockResolvedValueOnce({ items: [target], next_cursor: null })
      .mockResolvedValue({ items: [], next_cursor: null });
    c.record
      .mockRejectedValueOnce(new AuthRequestError("未知结果", { status: 503 }))
      .mockRejectedValueOnce(
        new AuthRequestError("构建或环境不可用", { status: 404 }),
      );
    const { props, navigate } = setup(c);
    await fill();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "确认记录" }));
    await screen.findByText("未知结果");
    fireEvent.click(screen.getByRole("button", { name: "重试原请求" }));
    await screen.findByText(/先前提交的结果仍未确认/);
    expect(screen.queryByText("Staging（STAGE）")).toBeNull();
    expect(screen.queryByLabelText("目标环境")).toBeNull();
    expect(c.targets).toHaveBeenCalledTimes(2);
    expect(props.onUnavailable).not.toHaveBeenCalled();
    expect(c.record).toHaveBeenCalledTimes(2);
    const retry = screen.getByRole<HTMLButtonElement>("button", {
      name: "重试原请求",
    });
    await waitFor(() => expect(retry.disabled).toBe(false));
    fireEvent.click(retry);
    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    expect(c.record.mock.calls[1]![2]).toEqual(c.record.mock.calls[0]![2]);
    expect(c.record.mock.calls[2]![2]).toEqual(c.record.mock.calls[0]![2]);
  });
  it("blocks duplicate clicks during sending and expires sessions", async () => {
    const c = client();
    let reject!: (e: unknown) => void;
    c.record.mockImplementation(
      () =>
        new Promise((_, r) => {
          reject = r;
        }),
    );
    const { expired } = setup(c);
    await fill();
    fireEvent.click(screen.getByRole("checkbox"));
    const b = screen.getByRole("button", { name: "确认记录" });
    fireEvent.click(b);
    fireEvent.click(b);
    expect(c.record).toHaveBeenCalledOnce();
    await act(async () =>
      reject(new AuthRequestError("expired", { status: 401 })),
    );
    expect(expired).toHaveBeenCalledOnce();
  });
  it("clears the frozen staging request before reporting an expired session", async () => {
    const c = client();
    c.record.mockRejectedValueOnce(
      new AuthRequestError("会话已失效", { status: 401 }),
    );
    const { expired } = setup(c);
    await fill();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "确认记录" }));
    await waitFor(() => expect(expired).toHaveBeenCalledOnce());
    expect(screen.queryByText("Staging（STAGE）")).toBeNull();
    expect(screen.queryByRole("button", { name: "重试原请求" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "记录 staging 部署结果" }),
    ).toBeTruthy();
  });
  it("clears selection and confirmation while paging and handles revoked targets", async () => {
    const c = client();
    c.targets
      .mockResolvedValueOnce({ items: [target], next_cursor: "next" })
      .mockResolvedValue({ items: [], next_cursor: null });
    setup(c);
    await fill();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "下一页环境" }));
    await screen.findByText("当前没有可选的已授权 staging 环境。");
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(
      false,
    );
    expect(c.targets.mock.calls[1]![2]).toBe("next");
    expect(c.record).not.toHaveBeenCalled();
  });
  it("rereads the previous target page, clears confirmation, and follows the refreshed cursor", async () => {
    const middle = {
      ...target,
      ref: { ...target.ref, id: "env_middle" },
      name: "Middle",
    };
    const last = {
      ...target,
      ref: { ...target.ref, id: "env_last" },
      name: "Last",
    };
    let finishBack!: (page: StagingTargets) => void;
    const c = client();
    c.targets
      .mockResolvedValueOnce({ items: [target], next_cursor: "second" })
      .mockResolvedValueOnce({ items: [middle], next_cursor: "third" })
      .mockResolvedValueOnce({ items: [last], next_cursor: null })
      .mockImplementationOnce(
        () =>
          new Promise<StagingTargets>((resolve) => {
            finishBack = resolve;
          }),
      )
      .mockResolvedValueOnce({ items: [], next_cursor: null })
      .mockResolvedValueOnce({ items: [target], next_cursor: "second" })
      .mockResolvedValueOnce({ items: [middle], next_cursor: null })
      .mockResolvedValueOnce({ items: [target], next_cursor: null });
    setup(c);
    await fill();
    const targets = screen.getByLabelText<HTMLSelectElement>("目标环境");
    const confirm = screen.getByRole<HTMLInputElement>("checkbox");
    const submit = screen.getByRole<HTMLButtonElement>("button", {
      name: "确认记录",
    });
    const next = () =>
      fireEvent.click(screen.getByRole("button", { name: "下一页环境" }));
    const back = () =>
      fireEvent.click(screen.getByRole("button", { name: "上一页环境" }));
    expect(screen.queryByRole("button", { name: "上一页环境" })).toBeNull();
    next();
    await screen.findByRole("option", { name: "Middle（STAGE）" });
    next();
    await screen.findByRole("option", { name: "Last（STAGE）" });
    fireEvent.change(targets, { target: { value: last.ref.id } });
    fireEvent.click(confirm);
    expect(submit.disabled).toBe(false);

    back();
    expect(targets.value).toBe("");
    expect(targets.disabled).toBe(true);
    expect(confirm.checked).toBe(false);
    expect(submit.disabled).toBe(true);
    expect(screen.queryByRole("option", { name: "Last（STAGE）" })).toBeNull();
    await act(async () =>
      finishBack({ items: [last], next_cursor: "updated-third" }),
    );
    expect(
      screen.queryByRole("option", { name: "Middle（STAGE）" }),
    ).toBeNull();
    expect(targets.value).toBe("");
    expect(screen.getByLabelText<HTMLSelectElement>("部署结果").value).toBe(
      "failed",
    );
    expect(screen.getByLabelText<HTMLInputElement>("完成时间").value).toBe(
      "2026-01-01T12:00",
    );
    next();
    await screen.findByText("当前没有可选的已授权 staging 环境。");
    fireEvent.click(screen.getByRole("button", { name: "重新读取环境" }));
    await screen.findByRole("option", { name: "Staging（STAGE）" });
    expect(screen.queryByRole("button", { name: "上一页环境" })).toBeNull();
    next();
    await screen.findByRole("option", { name: "Middle（STAGE）" });
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    fireEvent.click(
      screen.getByRole("button", { name: "记录 staging 部署结果" }),
    );
    await screen.findByRole("option", { name: "Staging（STAGE）" });
    expect(screen.queryByRole("button", { name: "上一页环境" })).toBeNull();
    expect(c.targets.mock.calls.map((call) => call[2])).toEqual([
      undefined,
      "second",
      "third",
      "second",
      "updated-third",
      undefined,
      "second",
      undefined,
    ]);
    expect(c.record).not.toHaveBeenCalled();
  });
  it("does not offer actions for unavailable source and cancels stale reads", async () => {
    const c = client();
    const view = setup(c, false);
    expect(screen.queryByText("记录 staging 部署结果")).toBeNull();
    expect(c.targets).not.toHaveBeenCalled();
    view.rerender(<StagingDeploymentForm {...view.props} available />);
    await fill();
    view.rerender(<StagingDeploymentForm {...view.props} available={false} />);
    expect(screen.queryByLabelText("目标环境")).toBeNull();
  });
  it("shows load failure and allows retry without defaulting to success", async () => {
    const c = client();
    c.targets.mockRejectedValueOnce(
      new AuthRequestError("读取失败", { status: 503 }),
    );
    const { props } = setup(c);
    fireEvent.click(
      screen.getByRole("button", { name: "记录 staging 部署结果" }),
    );
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "重新读取环境" }));
    await screen.findByRole("option", { name: "Staging（STAGE）" });
    expect((screen.getByLabelText("部署结果") as HTMLSelectElement).value).toBe(
      "",
    );
    expect(props.onUnavailable).not.toHaveBeenCalled();
    expect(c.record).not.toHaveBeenCalled();
  });
  it("ignores a late write result after unmount", async () => {
    const c = client();
    let resolve!: (r: StagingResult) => void;
    c.record.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const { unmount, navigate } = setup(c);
    await fill();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "确认记录" }));
    unmount();
    await act(async () => resolve(result));
    expect(navigate).not.toHaveBeenCalled();
  });
});
