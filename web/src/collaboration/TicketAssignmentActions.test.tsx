import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { useTicketAssignmentActions } from "./TicketAssignmentActions";
import { type TicketAssignmentClient } from "./ticket-assignee-api";

const assignment = {
  assignee: null,
  revision: 1,
  statusRevision: 1,
  canAssign: true,
  projectRevision: "7",
};
const candidates = {
  items: [
    {
      id: "usr_me",
      displayName: "成员甲",
      lifecycleRevision: "9223372036854775807",
    },
  ],
  nextCursor: null,
  projectRevision: "7",
  selfID: "usr_me",
};
function client(): TicketAssignmentClient {
  return {
    read: vi.fn().mockResolvedValue(assignment),
    candidates: vi.fn().mockResolvedValue(candidates),
    set: vi.fn().mockResolvedValue({ revision: 2, assigneeID: "usr_me" }),
  };
}
const fixed = {
  workspaceID: "wrk_one",
  ticketID: "tkt_one",
  enabled: true,
  ready: true,
  versionKey: "first",
  unavailable: false,
  onRefresh: vi.fn(),
  onUnavailable: vi.fn(),
  onSessionExpired: vi.fn(),
  createOperationID: () => "assignment-operation",
};
function Harness(
  props: Partial<typeof fixed> & { client: TicketAssignmentClient },
) {
  return useTicketAssignmentActions({ ...fixed, ...props });
}
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { resolve, promise };
}

describe("Ticket assignment actions", () => {
  it("confirms self assignment and uses exact original operation after unknown result and refresh", async () => {
    const api = client();
    vi.mocked(api.set).mockRejectedValueOnce(new AuthRequestError("unknown"));
    const onRefresh = vi.fn();
    const view = render(<Harness client={api} onRefresh={onRefresh} />);
    fireEvent.click(await screen.findByRole("button", { name: "由我负责" }));
    expect(api.set).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认负责人" }));
    await screen.findByText(/操作结果尚未确认/);
    const first = vi.mocked(api.set).mock.calls[0]![2];
    expect(first).toMatchObject({
      client_operation_id: "assignment-operation",
      base_assignment_revision: 1,
      base_status_revision: 1,
      assignee_user_id: "usr_me",
      target_lifecycle_revision: "9223372036854775807",
      project_management_revision: "7",
      confirmed: true,
    });
    view.rerender(
      <Harness
        client={api}
        ready={false}
        versionKey=""
        onRefresh={onRefresh}
      />,
    );
    vi.mocked(api.read).mockResolvedValue({
      ...assignment,
      revision: 4,
      statusRevision: 2,
      canAssign: false,
    });
    view.rerender(
      <Harness client={api} versionKey="later" onRefresh={onRefresh} />,
    );
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "重试原负责人操作",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "重试原负责人操作" }));
    await waitFor(() => expect(api.set).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.set).mock.calls[1]![2]).toEqual(first);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
  it("keeps another member's intervening assignment after retrying the original receipt", async () => {
    const api = client();
    vi.mocked(api.set).mockRejectedValueOnce(new AuthRequestError("unknown"));
    const current = {
      ...assignment,
      revision: 3,
      assignee: {
        id: "usr_other",
        displayName: "成员乙",
        eligible: true,
        imported: false,
      },
    };
    const onRefresh = vi.fn();
    const view = render(<Harness client={api} onRefresh={onRefresh} />);
    fireEvent.click(await screen.findByRole("button", { name: "由我负责" }));
    fireEvent.click(screen.getByRole("button", { name: "确认负责人" }));
    await screen.findByText(/操作结果尚未确认/);
    const original = vi.mocked(api.set).mock.calls[0]![2];

    view.rerender(
      <Harness
        client={api}
        ready={false}
        versionKey=""
        onRefresh={onRefresh}
      />,
    );
    vi.mocked(api.read).mockResolvedValue(current);
    view.rerender(
      <Harness client={api} versionKey="intervening" onRefresh={onRefresh} />,
    );
    await screen.findByText("当前：成员乙");

    vi.mocked(api.set).mockResolvedValueOnce({
      revision: 2,
      assigneeID: "usr_me",
    });
    fireEvent.click(screen.getByRole("button", { name: "重试原负责人操作" }));
    await waitFor(() => expect(api.set).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.set).mock.calls[1]![2]).toEqual(original);
    expect(screen.getByText("当前：成员乙")).toBeTruthy();
    expect(
      await screen.findByText(/负责人操作已确认，下方以重新读取的当前结果为准/),
    ).toBeTruthy();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
  it("clears old confirmation after conflict and permits choosing again", async () => {
    const api = client();
    vi.mocked(api.set).mockRejectedValueOnce(
      new AuthRequestError("conflict", { status: 409 }),
    );
    const refresh = vi.fn();
    const view = render(<Harness client={api} onRefresh={refresh} />);
    fireEvent.click(await screen.findByRole("button", { name: "由我负责" }));
    fireEvent.click(screen.getByRole("button", { name: "确认负责人" }));
    await screen.findByText(/不会覆盖他人的修改/);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("button", { name: "重试原负责人操作" }),
    ).toBeNull();
    view.rerender(
      <Harness client={api} versionKey="next" onRefresh={refresh} />,
    );
    expect(
      await screen.findByRole("button", { name: "由我负责" }),
    ).toBeDefined();
  });
  it("clears the private assignment state before reporting an expired session", async () => {
    const api = client();
    const expired = vi.fn();
    vi.mocked(api.set).mockRejectedValueOnce(
      new AuthRequestError("会话已失效", { status: 401 }),
    );
    render(
      <Harness
        client={api}
        onSessionExpired={expired}
        onUnavailable={vi.fn()}
      />,
    );
    await screen.findByRole("option", { name: "成员甲" });
    fireEvent.click(screen.getByRole("button", { name: "由我负责" }));
    fireEvent.click(screen.getByRole("button", { name: "确认负责人" }));
    await waitFor(() => expect(expired).toHaveBeenCalledOnce());
    expect(screen.queryByRole("option", { name: "成员甲" })).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "重试原负责人操作" }),
    ).toBeNull();
  });
  it("shows historical responsibility, confirms clearing, and hides candidate data after losing access", async () => {
    const api = client();
    vi.mocked(api.read).mockResolvedValue({
      ...assignment,
      assignee: {
        id: "usr_history",
        displayName: "历史成员",
        eligible: false,
        imported: true,
      },
    });
    const view = render(<Harness client={api} />);
    await screen.findByText(/历史负责人，待重新分配/);
    fireEvent.click(screen.getByRole("button", { name: "清空负责人" }));
    fireEvent.click(screen.getByRole("button", { name: "确认负责人" }));
    await waitFor(() => expect(api.set).toHaveBeenCalled());
    expect(vi.mocked(api.set).mock.calls[0]![2]).toMatchObject({
      assignee_user_id: null,
      target_lifecycle_revision: "0",
    });
    view.rerender(<Harness client={api} unavailable={true} />);
    expect(screen.queryByText(/历史成员/)).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });
  it("does not accept a late next page after a scope refresh", async () => {
    const api = client();
    const first = { ...candidates, nextCursor: "more" };
    vi.mocked(api.candidates).mockResolvedValueOnce(first);
    const late = deferred<typeof candidates>();
    vi.mocked(api.candidates)
      .mockReturnValueOnce(late.promise)
      .mockResolvedValue({ ...candidates, items: [] });
    const view = render(<Harness client={api} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "加载更多候选成员" }),
    );
    const signal = vi.mocked(api.candidates).mock.calls[1]![3];
    view.rerender(<Harness client={api} versionKey="refresh" />);
    await screen.findByText("当前没有可分配成员。");
    expect(signal?.aborted).toBe(true);
    await act(async () =>
      late.resolve({
        ...candidates,
        items: [
          { id: "usr_z", displayName: "旧页成员", lifecycleRevision: "1" },
        ],
      }),
    );
    expect(screen.queryByText(/旧页成员/)).toBeNull();
  });
  it("does not offer candidates on a closed or read-only Ticket", async () => {
    const api = client();
    vi.mocked(api.read).mockResolvedValue({ ...assignment, canAssign: false });
    render(<Harness client={api} />);
    await screen.findByText(/当前不能变更负责人/);
    expect(api.candidates).not.toHaveBeenCalled();
  });
  it("retries a failed candidate page with the same cursor and clears the error after it loads", async () => {
    const api = client();
    const nextPage = {
      id: "usr_z",
      displayName: "后续候选",
      lifecycleRevision: "2",
    };
    const list = vi.mocked(api.candidates);
    list
      .mockResolvedValueOnce({ ...candidates, nextCursor: "next" })
      .mockRejectedValueOnce(
        new AuthRequestError("unavailable", { status: 503 }),
      )
      .mockResolvedValueOnce({ ...candidates, items: [nextPage] });
    render(<Harness client={api} />);
    await screen.findByRole("option", { name: "成员甲" });
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "usr_me" },
    });
    fireEvent.click(screen.getByRole("button", { name: "加载更多候选成员" }));
    await screen.findByText(/候选成员加载失败/);
    expect(screen.getByRole("combobox")).toHaveProperty("value", "usr_me");
    fireEvent.click(
      await screen.findByRole("button", { name: "重试加载候选成员" }),
    );

    await screen.findByRole("option", { name: nextPage.displayName });
    expect(screen.queryByText(/候选成员加载失败/)).toBeNull();
    expect(screen.getByRole("combobox")).toHaveProperty("value", "usr_me");
    expect(list.mock.calls.map((args) => args[2])).toEqual([
      undefined,
      "next",
      "next",
    ]);
    expect(api.read).toHaveBeenCalledOnce();
    expect(api.set).not.toHaveBeenCalled();
  });

  it("starts again at the first candidate page when a retry sees a new membership revision", async () => {
    const api = client();
    const currentPage = {
      ...candidates,
      projectRevision: "8",
      items: [{ id: "usr_z", displayName: "当前候选", lifecycleRevision: "1" }],
    };
    const list = vi.mocked(api.candidates);
    vi.mocked(api.read)
      .mockResolvedValueOnce(assignment)
      .mockResolvedValueOnce({ ...assignment, projectRevision: "8" });
    list
      .mockResolvedValueOnce({ ...candidates, nextCursor: "next" })
      .mockRejectedValueOnce(
        new AuthRequestError("unavailable", { status: 503 }),
      )
      .mockResolvedValueOnce(currentPage)
      .mockResolvedValueOnce(currentPage);
    render(<Harness client={api} />);
    await screen.findByRole("option", { name: "成员甲" });
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "usr_me" },
    });
    fireEvent.click(screen.getByRole("button", { name: "加载更多候选成员" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "重试加载候选成员" }),
    );

    await screen.findByRole("option", { name: "当前候选" });
    expect(screen.getByText("候选成员已变化，请重新选择。")).toBeTruthy();
    expect(screen.queryByRole("option", { name: "成员甲" })).toBeNull();
    expect(screen.getByRole("combobox")).toHaveProperty("value", "");
    expect(screen.queryByRole("button", { name: "确认负责人" })).toBeNull();
    expect(list.mock.calls.map((args) => args[2])).toEqual([
      undefined,
      "next",
      "next",
      undefined,
    ]);
    expect(api.set).not.toHaveBeenCalled();
  });

  it("keeps the readable assignee and removes the chooser after a denied candidate retry", async () => {
    const api = client();
    const list = vi.mocked(api.candidates);
    const assigned = {
      ...assignment,
      assignee: {
        id: "usr_owner",
        displayName: "当前负责人",
        eligible: true,
        imported: false,
      },
    };
    vi.mocked(api.read)
      .mockResolvedValueOnce(assigned)
      .mockResolvedValue({ ...assigned, canAssign: false });
    list
      .mockResolvedValueOnce({ ...candidates, nextCursor: "next" })
      .mockRejectedValueOnce(
        new AuthRequestError("unavailable", { status: 503 }),
      )
      .mockRejectedValueOnce(
        new AuthRequestError("forbidden", { status: 403 }),
      );
    const onRefresh = vi.fn();
    const view = render(<Harness client={api} onRefresh={onRefresh} />);
    fireEvent.click(
      await screen.findByRole("button", { name: "加载更多候选成员" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "重试加载候选成员" }),
    );
    await waitFor(() => expect(onRefresh).toHaveBeenCalledOnce());
    view.rerender(
      <Harness client={api} versionKey="role-changed" onRefresh={onRefresh} />,
    );

    await screen.findByText(/当前不能变更负责人/);
    expect(screen.getByText("当前：当前负责人")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: "确认负责人" })).toBeNull();
    expect(screen.queryByText(/候选成员加载失败/)).toBeNull();
    expect(list).toHaveBeenCalledTimes(3);
    expect(api.set).not.toHaveBeenCalled();
  });
  it("keeps cross-page identical names distinguishable in selection and confirmation", async () => {
    const api = client();
    const a = { id: "usr_a", displayName: "同名成员", lifecycleRevision: "1" };
    const z = { ...a, id: "usr_z" };
    vi.mocked(api.candidates)
      .mockResolvedValueOnce({ ...candidates, items: [a], nextCursor: "next" })
      .mockResolvedValueOnce({ ...candidates, items: [z] });
    render(<Harness client={api} />);
    fireEvent.change(await screen.findByRole("combobox"), {
      target: { value: a.id },
    });
    expect(screen.getByText(a.id, { selector: "code" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "加载更多候选成员" }));
    await screen.findByRole("option", { name: "同名成员 · usr_z" });
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe(
      a.id,
    );
    fireEvent.click(screen.getByRole("button", { name: "设置负责人" }));
    await screen.findByText(/确认将负责人.*同名成员 · usr_a/);
    fireEvent.click(screen.getByRole("button", { name: "确认负责人" }));
    await waitFor(() => expect(api.set).toHaveBeenCalled());
    expect(vi.mocked(api.set).mock.calls[0]![2].assignee_user_id).toBe(a.id);
  });
  it("clears pending scope and ignores an old write completing after Workspace switch", async () => {
    const api = client();
    const write = deferred<{ revision: number; assigneeID: string | null }>();
    vi.mocked(api.set).mockReturnValueOnce(write.promise);
    const refresh = vi.fn();
    const view = render(<Harness client={api} onRefresh={refresh} />);
    fireEvent.click(await screen.findByRole("button", { name: "由我负责" }));
    fireEvent.click(screen.getByRole("button", { name: "确认负责人" }));
    const signal = vi.mocked(api.set).mock.calls[0]![3];
    view.rerender(
      <Harness
        client={api}
        workspaceID="wrk_two"
        ticketID="tkt_two"
        onRefresh={refresh}
      />,
    );
    await screen.findByRole("button", { name: "由我负责" });
    expect(signal?.aborted).toBe(true);
    await act(async () => write.resolve({ revision: 2, assigneeID: "usr_me" }));
    expect(refresh).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "重试原负责人操作" }),
    ).toBeNull();
    expect(screen.queryByText(/负责人操作已确认/)).toBeNull();
  });
  it("clears a prepared confirmation during page reauthorization even when versions stay equal", async () => {
    const api = client();
    const view = render(<Harness client={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "由我负责" }));
    expect(screen.getByRole("button", { name: "确认负责人" })).toBeDefined();
    view.rerender(<Harness client={api} ready={false} versionKey="" />);
    expect(screen.queryByRole("button", { name: "确认负责人" })).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    view.rerender(<Harness client={api} />);
    await screen.findByRole("button", { name: "由我负责" });
    expect(api.set).not.toHaveBeenCalled();
  });
});
