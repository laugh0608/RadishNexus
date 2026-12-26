import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { mockPageProject, pageProject } from "../test/collaboration-page";
import { configurationClient } from "../workspace/configuration-api";
import { DocumentList } from "./DocumentList";
import { documentClient, DocumentError, type ListItem, type Page } from "./api";

beforeEach(() => mockPageProject());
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
const setup = (list: typeof documentClient.list, projectID = "prj_one") => {
  const onSessionExpired = vi.fn();
  render(
    <DocumentList
      workspaceID="wrk_one"
      projectID={projectID}
      client={{ ...documentClient, list }}
      onSessionExpired={onSessionExpired}
    />,
  );
  return onSessionExpired;
};
afterEach(() => vi.unstubAllGlobals());

describe("project document list", () => {
  it.each(["east", "west"])(
    "identifies the %s project and gives same-title, same-version rows distinct links",
    async (key) => {
      const project = pageProject("prj_" + key, key);
      const read = vi
        .mocked(configurationClient.read)
        .mockResolvedValueOnce(project);
      const ids = ["doc_" + key + "_a", "doc_" + key + "_b"];
      const list = vi.fn<typeof documentClient.list>().mockResolvedValue({
        items: ids.map((id) => item(id, "设计说明")),
        next_cursor: null,
      });
      setup(list, project.id);
      await screen.findByText(project.id);
      expect(
        screen.getByText(project.name).closest("strong")?.textContent,
      ).toBe("服务改造 · " + key);
      expect(
        screen.getByRole("link", { name: "工作区" }).getAttribute("href"),
      ).toBe("/");
      for (const id of ids) {
        const link = screen.getByRole("link", { name: "设计说明 " + id });
        expect(link.textContent).toContain(id);
        expect(link.getAttribute("href")).toBe(
          "/workspaces/wrk_one/documents/" + id,
        );
      }
      expect(list).toHaveBeenCalledWith(
        "wrk_one",
        project.id,
        undefined,
        expect.any(AbortSignal),
      );
      expect(read).toHaveBeenCalledOnce();
      expect(read).toHaveBeenCalledWith(
        "wrk_one",
        "project",
        project.id,
        list.mock.calls[0]![3],
      );
    },
  );
  it.each([401, 404, 503])(
    "withholds both page and project on configuration failure during pagination (%i)",
    async (status) => {
      const list = vi
        .fn<typeof documentClient.list>()
        .mockResolvedValueOnce(first)
        .mockResolvedValue(second);
      const expired = setup(list);
      await screen.findByText("甲");
      expect(screen.getByText("prj_one")).toBeTruthy();
      vi.mocked(configurationClient.read).mockRejectedValueOnce(
        new AuthRequestError("无法读取项目配置", { status }),
      );
      fireEvent.click(button("下一页文档"));
      if (status === 401)
        await waitFor(() => expect(expired).toHaveBeenCalledOnce());
      else await screen.findByRole("alert");
      expect(document.body.textContent).not.toMatch(
        /甲|乙|doc_a|doc_b|服务改造|prj_one/u,
      );
      expect(expired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
      if (status === 503) {
        expect(screen.getByText("无法读取项目配置")).toBeTruthy();
        fireEvent.click(button("重试本页"));
        await screen.findByRole("link", { name: "乙 doc_b" });
        expect(screen.getByText("prj_one")).toBeTruthy();
        expect(list.mock.calls.map((call) => call[2])).toEqual([
          undefined,
          "after_a",
          "after_a",
        ]);
      } else {
        expect(screen.queryByText("重试本页")).toBeNull();
        if (status === 404)
          expect(
            screen.queryByRole("navigation", { name: "文档分页" }),
          ).toBeNull();
      }
    },
  );
  it("refuses another project's identity and only exposes a freshly verified list", async () => {
    vi.mocked(configurationClient.read).mockResolvedValueOnce(
      pageProject("prj_other", "other"),
    );
    const list = vi
      .fn<typeof documentClient.list>()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(last);
    setup(list);
    await screen.findByText(/项目配置与文档所属项目不一致/u);
    expect(document.body.textContent).not.toMatch(
      /甲|doc_a|服务改造|prj_other/u,
    );
    fireEvent.click(button("重试本页"));
    await screen.findByText("丙");
    expect(screen.getByText("prj_one")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(list).toHaveBeenCalledTimes(2);
  });
  it("aborts a delayed project lookup on pagehide and ignores it after a newer denial", async () => {
    const project = pageProject("prj_one", "east");
    let finish!: (p: typeof project) => void;
    const read = vi
      .mocked(configurationClient.read)
      .mockReturnValueOnce(
        new Promise((done) => {
          finish = done;
        }),
      )
      .mockRejectedValueOnce(
        new AuthRequestError("项目不可见", { status: 404 }),
      );
    const list = vi.fn<typeof documentClient.list>().mockResolvedValue(first);
    setup(list);
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(screen.queryByText("甲")).toBeNull();
    fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
    expect(read.mock.calls[0]![3]?.aborted).toBe(true);
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    await screen.findByText("当前无法读取此项目的文档列表。");
    await act(async () => finish(project));
    expect(document.body.textContent).not.toMatch(/甲|doc_a|服务改造|prj_one/u);
    expect(list).toHaveBeenCalledTimes(2);
  });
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
    await screen.findByRole("link", { name: "甲 doc_a" });
    expect(button("上一页文档").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("下一页文档"));
    await screen.findByRole("link", { name: "乙 doc_b" });
    fireEvent.click(button("下一页文档"));
    await screen.findByRole("link", { name: "丙 doc_c" });
    expect(button("下一页文档").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("上一页文档"));
    expect(screen.queryByText("丙")).toBeNull();
    expect(
      (
        await screen.findByRole("link", {
          name: updated.title + " " + updated.ref.id,
        })
      ).getAttribute("href"),
    ).toBe("/workspaces/wrk_one/documents/doc_b");
    expect(screen.getByText("第 2 页")).toBeTruthy();
    fireEvent.click(button("上一页文档"));
    await screen.findByRole("link", { name: "甲 doc_a" });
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
    await screen.findByRole("link", { name: "甲 doc_a" });
    fireEvent.click(button("下一页文档"));
    await screen.findByRole("link", { name: "乙 doc_b" });
    fireEvent.click(button("下一页文档"));
    await screen.findByText("连接中断");
    expect(screen.queryByRole("link", { name: "乙 doc_b" })).toBeNull();
    fireEvent.click(button("返回本层首页"));

    const link = await screen.findByRole("link", {
      name: updated.title + " " + updated.ref.id,
    });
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
    await screen.findByRole("link", { name: "甲 doc_a" });
    fireEvent.click(button("下一页文档"));
    await screen.findByText("连接中断");
    fireEvent.click(button("返回本层首页"));

    await screen.findByText("当前无法读取此项目的文档列表。");
    expect(list.mock.calls.at(-1)?.[2]).toBeUndefined();
    expect(screen.queryByRole("link", { name: "甲 doc_a" })).toBeNull();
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
