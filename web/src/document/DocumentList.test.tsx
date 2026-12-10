import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentList } from "./DocumentList";
import { documentClient, DocumentError, type ListItem, type Page } from "./api";

const item = (id: string, title: string): ListItem => ({
  ref: { type: "document", id },
  title,
  revision: 1,
  created_at: "2026-11-29T00:00:00Z",
  updated_at: "2026-11-29T00:00:00Z",
});
const first = { items: [item("doc_a", "甲")], next_cursor: "after_a" };
const second = { items: [item("doc_b", "乙")], next_cursor: "after_b" };
const last = { items: [item("doc_c", "丙")], next_cursor: null };
const button = (name: string) => screen.getByRole("button", { name });
const setup = (list: typeof documentClient.list) => {
  const onSessionExpired = vi.fn();
  render(
    <DocumentList
      workspaceID="wrk_one"
      projectID="prj_one"
      client={{ ...documentClient, list }}
      onSessionExpired={onSessionExpired}
    />,
  );
  return onSessionExpired;
};
afterEach(() => vi.unstubAllGlobals());

describe("project document list", () => {
  it("reads each visited page again in both directions and displays current metadata", async () => {
    const updated = { ...second.items[0]!, title: "乙（已修订）", revision: 2 };
    const list = vi
      .fn<typeof documentClient.list>()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce(last)
      .mockResolvedValueOnce({ ...second, items: [updated] })
      .mockResolvedValueOnce(first);
    setup(list);
    await screen.findByRole("link", { name: "甲" });
    expect(button("上一页文档").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("下一页文档"));
    await screen.findByRole("link", { name: "乙" });
    fireEvent.click(button("下一页文档"));
    await screen.findByRole("link", { name: "丙" });
    expect(button("下一页文档").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("上一页文档"));
    expect(screen.queryByText("丙")).toBeNull();
    expect(
      (await screen.findByRole("link", { name: updated.title })).getAttribute(
        "href",
      ),
    ).toBe("/workspaces/wrk_one/documents/doc_b");
    expect(screen.getByText("第 2 页")).toBeTruthy();
    fireEvent.click(button("上一页文档"));
    await screen.findByRole("link", { name: "甲" });
    expect(list.mock.calls.map(([, , cursor]) => cursor)).toEqual([
      undefined,
      "after_a",
      "after_b",
      "after_a",
      undefined,
    ]);
  });

  it("retries the failed cursor, permits leaving a now-empty page, and clears the error", async () => {
    const list = vi
      .fn<typeof documentClient.list>()
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(new DocumentError("连接中断"))
      .mockResolvedValueOnce({ items: [], next_cursor: null })
      .mockResolvedValueOnce(first);
    setup(list);
    await screen.findByText("甲");
    fireEvent.click(button("下一页文档"));
    await screen.findByRole("alert");
    expect(screen.queryByText("甲")).toBeNull();
    fireEvent.click(button("重试本页"));
    await screen.findByText("本页没有可访问的文档。");
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(button("上一页文档"));
    await screen.findByText("甲");
    expect(list.mock.calls.map(([, , cursor]) => cursor)).toEqual([
      undefined,
      "after_a",
      "after_a",
      undefined,
    ]);
  });

  it("returns directly to the first page after a later page fails", async () => {
    const updated = { ...first.items[0]!, title: "甲（已修订）", revision: 2 };
    const list = vi
      .fn<typeof documentClient.list>()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second)
      .mockRejectedValueOnce(new DocumentError("连接中断", 503))
      .mockResolvedValueOnce({ ...first, items: [updated] });
    setup(list);
    await screen.findByRole("link", { name: "甲" });
    fireEvent.click(button("下一页文档"));
    await screen.findByRole("link", { name: "乙" });
    fireEvent.click(button("下一页文档"));
    await screen.findByText("连接中断");
    expect(screen.queryByRole("link", { name: "乙" })).toBeNull();
    fireEvent.click(button("返回本层首页"));

    const link = await screen.findByRole("link", { name: updated.title });
    expect(link.getAttribute("href")).toBe(
      "/workspaces/wrk_one/documents/doc_a",
    );
    expect(screen.getByText("第 1 页")).toBeDefined();
    expect(list.mock.calls.map(([, , cursor]) => cursor)).toEqual([
      undefined,
      "after_a",
      "after_b",
      undefined,
    ]);
  });

  it("clears list controls when returning to the first page after Project access is revoked", async () => {
    const list = vi
      .fn<typeof documentClient.list>()
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(new DocumentError("连接中断", 503))
      .mockRejectedValueOnce(new DocumentError("不可访问", 404));
    setup(list);
    await screen.findByRole("link", { name: "甲" });
    fireEvent.click(button("下一页文档"));
    await screen.findByText("连接中断");
    fireEvent.click(button("返回本层首页"));

    await screen.findByText("当前无法读取此项目的文档列表。");
    expect(list.mock.calls.at(-1)?.[2]).toBeUndefined();
    expect(screen.queryByRole("link", { name: "甲" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "文档分页" })).toBeNull();
    expect(screen.queryByRole("button", { name: "重试本页" })).toBeNull();
    expect(screen.queryByRole("button", { name: "返回本层首页" })).toBeNull();
  });

  it.each([403, 404])(
    "discards the cursor history on a denied previous-page read (%i)",
    async (status) => {
      const list = vi
        .fn<typeof documentClient.list>()
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(second)
        .mockResolvedValueOnce(last)
        .mockRejectedValueOnce(new DocumentError("不可访问", status))
        .mockResolvedValueOnce(first);
      setup(list);
      await screen.findByText("甲");
      fireEvent.click(button("下一页文档"));
      await screen.findByText("乙");
      fireEvent.click(button("下一页文档"));
      await screen.findByText("丙");
      fireEvent.click(button("上一页文档"));
      await screen.findByText("当前无法读取此项目的文档列表。");
      expect(screen.queryByRole("navigation", { name: "文档分页" })).toBeNull();
      expect(screen.queryByText("丙")).toBeNull();
      expect(screen.queryByText("重试本页")).toBeNull();
      fireEvent.click(button("刷新文档列表"));
      await screen.findByText("甲");
      expect(list.mock.calls.at(-1)?.[2]).toBeUndefined();
      expect(button("上一页文档").hasAttribute("disabled")).toBe(true);
    },
  );

  it("drops an in-flight page on pagehide and checks access from the start on restoration", async () => {
    let resolve!: (p: Page<ListItem>) => void;
    const list = vi
      .fn<typeof documentClient.list>()
      .mockResolvedValueOnce(first)
      .mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      )
      .mockRejectedValueOnce(new DocumentError("访问已撤销", 404));
    setup(list);
    await screen.findByText("甲");
    fireEvent.click(button("下一页文档"));
    fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
    expect(list.mock.calls[1]![3]?.aborted).toBe(true);
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    await screen.findByRole("alert");
    await act(async () => resolve(second));
    expect(screen.queryByText("乙")).toBeNull();
    expect(list.mock.calls.at(-1)?.[2]).toBeUndefined();
  });

  it("handles session expiry even when a proxy returns no JSON body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 401 })),
    );
    const expired = setup(documentClient.list);
    await waitFor(() => expect(expired).toHaveBeenCalledOnce());
    expect(screen.queryByText("重试本页")).toBeNull();
  });
});
