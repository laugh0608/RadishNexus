import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { ticket } from "../test/collaboration-page";
import { candidate, relations, openTicket } from "../test/ticket-relations";
import { CollaborationRequestError } from "./api";
const button = (name: string) => screen.getByRole("button", { name });
const findButton = (name: string) => screen.findByRole("button", { name });
const region = () => within(screen.getByRole("region", { name: "涉及组件" }));
const unlinkButtons = () =>
  region().queryAllByRole("button", { name: /^解除组件关联/ });
function expectHidden() {
  expect(
    screen.queryByRole("heading", { name: ticket.current.title }),
  ).toBeNull();
  expect(screen.queryByRole("region", { name: "涉及组件" })).toBeNull();
  expect(
    screen.queryByRole("button", { name: /^重试原(关联|解除)请求/ }),
  ).toBeNull();
  expect(screen.queryByLabelText("选择组件")).toBeNull();
}
afterEach(() => vi.restoreAllMocks());

function selectCandidate() {
  fireEvent.change(screen.getByLabelText("选择组件"), {
    target: { value: candidate.id },
  });
  fireEvent.click(screen.getByLabelText("确认关联这两个对象"));
}

async function loseReceipt(operation: "link" | "unlink") {
  const page = await openTicket();
  const write = page[operation];
  write.mockRejectedValueOnce(new AuthRequestError("提交结果未知"));
  const linking = operation === "link";
  if (linking) {
    selectCandidate();
    fireEvent.click(button("确认关联组件"));
  } else {
    fireEvent.click(unlinkButtons()[0]!);
    fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
    fireEvent.click(button("确认解除"));
  }
  const retry = linking ? "重试原关联请求" : "重试原解除请求";
  await findButton(retry);
  expect(write).toHaveBeenCalledOnce();
  const first = structuredClone(write.mock.calls[0]);
  expect(first).toEqual([
    "wrk_main",
    ticket.current.ref.id,
    ...(linking ? [] : ["lnk_api"]),
    {
      confirmed: true,
      client_operation_id: expect.stringMatching(/.+/),
      ...(linking ? { component_id: candidate.id } : {}),
    },
  ]);
  async function retryExactly(attempts = 1) {
    await waitFor(() =>
      expect(button(retry)).toHaveProperty("disabled", false),
    );
    expect(write).toHaveBeenCalledTimes(attempts);
    fireEvent.click(button(retry));
    await waitFor(() =>
      expect(write.mock.calls).toEqual(Array(attempts + 1).fill(first)),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: retry })).toBeNull(),
    );
    expect(page.expired).not.toHaveBeenCalled();
  }
  return { ...page, write, retry, retryExactly };
}

describe.each(["link", "unlink"] as const)(
  "ticket component %s on the full ticket page",
  (operation) => {
    it("keeps the original operation across a focus read that fails and a manual recovery", async () => {
      const page = await loseReceipt(operation);
      page.loadView.mockRejectedValueOnce(
        new CollaborationRequestError("临时失败", { status: 503 }),
      );
      fireEvent.focus(window);
      const reread = await findButton("重新读取");
      expectHidden();
      expect(page.write).toHaveBeenCalledOnce();
      fireEvent.click(reread);
      await screen.findByRole("heading", { name: ticket.current.title });
      await page.retryExactly();
    });

    it("hides on pagehide and lets the member retry only after a persisted return", async () => {
      const page = await loseReceipt(operation);
      fireEvent(
        window,
        new PageTransitionEvent("pagehide", { persisted: true }),
      );
      expectHidden();
      expect(page.loadView).toHaveBeenCalledOnce();
      let resume!: (view: typeof ticket) => void;
      page.loadView.mockReturnValueOnce(
        new Promise((resolve) => {
          resume = resolve;
        }),
      );
      fireEvent(
        window,
        new PageTransitionEvent("pageshow", { persisted: true }),
      );
      await waitFor(() => expect(page.loadView).toHaveBeenCalledTimes(2));
      expectHidden();
      await act(async () => resume(ticket));
      await page.retryExactly();
    });

    it("keeps the original input after a CSRF refusal on retry", async () => {
      const page = await loseReceipt(operation);
      page.write.mockRejectedValueOnce(
        new AuthRequestError("校验失败", { status: 403, code: "csrf_failed" }),
      );
      await act(async () => {
        fireEvent.click(button(page.retry));
      });
      await page.retryExactly(2);
    });

    it("discards pending input on ticket read denial, even after access returns", async () => {
      const page = await loseReceipt(operation);
      page.loadView.mockRejectedValueOnce(
        new CollaborationRequestError("不可访问", { status: 404 }),
      );
      fireEvent.focus(window);
      const reread = await findButton("重新读取");
      expectHidden();
      fireEvent.click(reread);
      expect(await screen.findByLabelText("选择组件")).toHaveProperty(
        "value",
        "",
      );
      expect(region().queryByRole("checkbox")).toBeNull();
      expect(region().queryByRole("button", { name: page.retry })).toBeNull();
      expect(page.write).toHaveBeenCalledOnce();
    });

    it("clears the operation on downgrade while preserving the readable ticket and links", async () => {
      const page = await loseReceipt(operation);
      page.components.mockResolvedValue(relations(false));
      fireEvent.focus(window);
      await screen.findByRole("link", { name: /模块 api/ });
      expect(
        screen.getByRole("heading", { name: ticket.current.title }),
      ).toBeTruthy();
      expect(region().queryByLabelText("选择组件")).toBeNull();
      expect(unlinkButtons()).toHaveLength(0);
      expect(region().queryByRole("button", { name: page.retry })).toBeNull();
      page.components.mockResolvedValue(relations());
      fireEvent.focus(window);
      expect(await screen.findByLabelText("选择组件")).toHaveProperty(
        "value",
        "",
      );
      expect(region().queryByRole("checkbox")).toBeNull();
      expect(region().queryByRole("button", { name: page.retry })).toBeNull();
      expect(page.write).toHaveBeenCalledOnce();
    });

    it("blocks a competing operation while the receipt is unknown", async () => {
      const page = await loseReceipt(operation);
      for (const action of unlinkButtons())
        expect(action.matches(":disabled")).toBe(true);
      const select = region().queryByLabelText("选择组件");
      if (select) expect(select.matches(":disabled")).toBe(true);
      await page.retryExactly();
      expect(
        operation === "link" ? page.unlink : page.link,
      ).not.toHaveBeenCalled();
    });
  },
);

it.each([403, 404])(
  "clears the full ticket and unsubmitted selection if component candidates return %i",
  async (status) => {
    const page = await openTicket();
    selectCandidate();
    page.candidates.mockRejectedValueOnce(
      new AuthRequestError("拒绝读取", { status }),
    );
    const form = within(screen.getByRole("form", { name: "关联组件" }));
    fireEvent.click(form.getByRole("button", { name: "下一页" }));
    const reread = await findButton("重新读取");
    expectHidden();
    expect(document.body.textContent).not.toMatch(
      /来源工单|模块 billing|模块 api|确认关联这两个对象/,
    );
    fireEvent.click(reread);
    expect(await screen.findByLabelText("选择组件")).toHaveProperty(
      "value",
      "",
    );
    expect(region().queryByRole("checkbox")).toBeNull();
    expect(page.link).not.toHaveBeenCalled();
    expect(page.expired).not.toHaveBeenCalled();
  },
);

it("waits for a new candidate read and forgets the frozen component if the directory is denied", async () => {
  const page = await loseReceipt("link");
  page.candidates
    .mockRejectedValueOnce(
      new AuthRequestError("目录暂不可读", { status: 503 }),
    )
    .mockRejectedValueOnce(
      new AuthRequestError("目录无权读取", { status: 404 }),
    );
  fireEvent.focus(window);
  const retry = await findButton("重试本页候选组件");
  expect(region().queryByRole("button", { name: page.retry })).toBeNull();
  expect(page.link).toHaveBeenCalledOnce();
  fireEvent.click(retry);
  const reread = await findButton("重新读取");
  expectHidden();
  fireEvent.click(reread);
  expect(await screen.findByLabelText("选择组件")).toHaveProperty("value", "");
  expect(region().queryByRole("checkbox")).toBeNull();
  expect(page.link).toHaveBeenCalledOnce();
});

it("ignores a late receipt after revocation and leaves a newer command intact", async () => {
  const page = await openTicket();
  let finish!: (linkID: string) => void;
  page.link.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  selectCandidate();
  fireEvent.click(button("确认关联组件"));
  expect(unlinkButtons()[0]).toHaveProperty("disabled", true);
  page.components.mockResolvedValueOnce(relations(false));
  fireEvent.focus(window);
  await screen.findByText(/当前仅可读取关联/);
  fireEvent.focus(window);
  await screen.findByLabelText("选择组件");
  page.unlink.mockRejectedValueOnce(new AuthRequestError("解除结果待确认"));
  fireEvent.click(unlinkButtons()[1]);
  fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  fireEvent.click(button("确认解除"));
  await findButton("重试原解除请求");
  await act(async () => finish("lnk_billing"));
  expect(page.loadView).toHaveBeenCalledTimes(3);
  fireEvent.click(button("重试原解除请求"));
  await waitFor(() => expect(page.unlink).toHaveBeenCalledTimes(2));
  expect(page.unlink.mock.calls[1]).toEqual(page.unlink.mock.calls[0]);
  expect(page.link).toHaveBeenCalledOnce();
});

it.each(["success", "denied"])(
  "keeps a hidden Ticket closed when its in-flight command returns %s",
  async (result) => {
    const page = await openTicket();
    let finish!: () => void;
    page.link.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          finish = () =>
            result === "success"
              ? resolve("lnk_billing")
              : reject(new AuthRequestError("失去写权", { status: 403 }));
        }),
    );
    selectCandidate();
    fireEvent.click(button("确认关联组件"));
    fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
    expectHidden();
    await act(async () => finish());
    expect(page.loadView).toHaveBeenCalledOnce();
    expectHidden();
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    await screen.findByLabelText("选择组件");
    expect(page.loadView).toHaveBeenCalledTimes(2);
    expect(page.link).toHaveBeenCalledOnce();
    expect(region().queryByRole("checkbox")).toBeNull();
  },
);
it("does not trap the panel or retry a link after its component retires", async () => {
  const page = await loseReceipt("link");
  page.candidates.mockResolvedValue({
    items: [{ ...candidate, status: "retired" }],
    nextCursor: null,
  });
  fireEvent.focus(window);
  const release = await findButton("结束本次核对");
  expect(region().queryByRole("button", { name: page.retry })).toBeNull();
  fireEvent.click(release);
  expect(await screen.findByLabelText("选择组件")).toHaveProperty("value", "");
  expect(unlinkButtons()[0]).toHaveProperty("disabled", false);
  expect(page.link).toHaveBeenCalledOnce();
});
