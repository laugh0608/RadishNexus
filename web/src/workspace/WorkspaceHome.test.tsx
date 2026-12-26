import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuthRequestError, type SessionContext } from "../auth/api";
import type { DiscoveryClient, DiscoveryItem, DiscoveryPage } from "./api";
import { WorkspaceHome } from "./WorkspaceHome";
import { configurationClient } from "./configuration-api";
import { deliveryConfigurationClient } from "./delivery-configuration-api";

const session: SessionContext = {
  user: { id: "usr_reader", displayName: "Reader" },
  workspaces: [
    { id: "wrk_main", name: "Main", role: "member" },
    { id: "wrk_other", name: "Other", role: "member" },
  ],
  expiresAt: "2026-09-11T00:00:00Z",
};
const project = {
  id: "prj_main",
  title: "研发项目",
  key: "east",
  status: "active",
} as const;
const projectLabel = "研发项目 · east";
const channel: DiscoveryItem = {
  id: "chn_main",
  title: "日常讨论",
  status: "active",
};
function page<T extends DiscoveryItem>(
  items: T[],
  nextCursor: string | null = null,
): DiscoveryPage<T> {
  return { items, nextCursor };
}
function client(overrides: Partial<DiscoveryClient> = {}): DiscoveryClient {
  return {
    projects: vi.fn().mockResolvedValue(page([project])),
    channels: vi.fn().mockResolvedValue(page([channel])),
    ...overrides,
  };
}
function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("Workspace discovery", () => {
  it("distinguishes namesakes before selection and removes only the revoked Project after a configuration denial", async () => {
    const west = { ...project, id: "prj_west", key: "west" };
    const projects = vi
      .fn()
      .mockResolvedValueOnce(page([project, west]))
      .mockResolvedValue(page([project]));
    const api = client({ projects });
    const read = vi
      .spyOn(configurationClient, "read")
      .mockResolvedValueOnce({
        id: west.id,
        kind: "project",
        name: west.title,
        key: west.key,
        visibility: "workspace",
        status: "active",
        canManage: false,
      })
      .mockRejectedValueOnce(new AuthRequestError("不可访问", { status: 404 }));
    const refresh = vi.fn();
    try {
      render(
        <WorkspaceHome
          session={session}
          client={api}
          navigate={vi.fn()}
          onSessionExpired={vi.fn()}
          onSessionRefresh={refresh}
        />,
      );
      const eastButton = await screen.findByRole("button", {
        name: projectLabel,
      });
      const westButton = screen.getByRole("button", {
        name: "研发项目 · west",
      });
      expect(read).not.toHaveBeenCalled();
      expect(api.channels).not.toHaveBeenCalled();
      fireEvent.click(westButton);
      expect(westButton.getAttribute("aria-pressed")).toBe("true");
      expect(eastButton.getAttribute("aria-pressed")).toBe("false");
      await screen.findByRole("region", { name: "研发项目 · west 的频道" });
      expect(api.channels).toHaveBeenCalledWith(
        "wrk_main",
        west.id,
        undefined,
        expect.any(AbortSignal),
      );
      expect(
        screen.getByRole("link", { name: "查看项目工单" }).getAttribute("href"),
      ).toBe("/workspaces/wrk_main/projects/prj_west/tickets");
      fireEvent.click(screen.getByRole("button", { name: "项目配置" }));
      await screen.findByRole("heading", { name: "研发项目 · west" });
      expect(read).toHaveBeenCalledWith(
        "wrk_main",
        "project",
        west.id,
        expect.any(AbortSignal),
      );
      fireEvent.click(screen.getByRole("button", { name: "刷新配置" }));
      await waitFor(() => expect(projects).toHaveBeenCalledTimes(2));
      expect(screen.queryByText(/west/)).toBeNull();
      expect(screen.queryByRole("link", { name: "查看项目工单" })).toBeNull();
      expect(refresh).not.toHaveBeenCalled();
      fireEvent.click(
        await screen.findByRole("button", { name: projectLabel }),
      );
      expect(
        screen.getByRole("link", { name: "查看项目工单" }).getAttribute("href"),
      ).toBe("/workspaces/wrk_main/projects/prj_main/tickets");
    } finally {
      read.mockRestore();
    }
  });

  it("clears the selected project and its channel links before a persisted page recheck", async () => {
    const reload = pending<DiscoveryPage>();
    const projects = vi
      .fn()
      .mockResolvedValueOnce(page([project]))
      .mockReturnValueOnce(reload.promise);
    render(
      <WorkspaceHome
        session={session}
        client={client({ projects })}
        navigate={vi.fn()}
        onSessionExpired={vi.fn()}
        onSessionRefresh={async () => {}}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: projectLabel }));
    await screen.findByText(channel.title);
    fireEvent(
      window,
      new PageTransitionEvent("pageshow", { persisted: false }),
    );
    expect(projects).toHaveBeenCalledOnce();
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    expect(screen.queryByText(project.title)).toBeNull();
    expect(screen.queryByText(channel.title)).toBeNull();
    expect(screen.queryByRole("link", { name: "查看项目工单" })).toBeNull();
    await act(async () => reload.resolve(page([])));
    await screen.findByText("当前没有可访问的项目。");
  });

  it.each([403, 404])(
    "clears sibling entries on workspace directory denial (%i) before session refresh completes",
    async (status) => {
      const probe = pending<void>();
      const refresh = vi.fn().mockReturnValue(probe.promise);
      const expired = vi.fn();
      const list = vi
        .spyOn(deliveryConfigurationClient, "list")
        .mockRejectedValueOnce(new AuthRequestError("访问已撤销", { status }));
      const late = pending<DiscoveryPage>();
      const channels = vi.fn().mockReturnValueOnce(late.promise);
      try {
        const view = render(
          <WorkspaceHome
            session={session}
            client={client({ channels })}
            navigate={vi.fn()}
            onSessionExpired={expired}
            onSessionRefresh={refresh}
          />,
        );
        fireEvent.click(
          await screen.findByRole("button", { name: projectLabel }),
        );
        expect(
          screen.getByRole("link", { name: "Initiative" }).getAttribute("href"),
        ).toBe("/workspaces/wrk_main/initiatives");
        fireEvent.click(
          screen.getByRole("button", { name: "组件、环境与代码库" }),
        );
        await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
        expect(screen.queryByText(project.title)).toBeNull();
        expect(screen.queryByRole("link", { name: "查看项目工单" })).toBeNull();
        expect(screen.queryByRole("link", { name: "Initiative" })).toBeNull();
        expect(screen.queryByText("按 ID 打开对象")).toBeNull();
        expect(channels.mock.calls[0]?.[3].aborted).toBe(true);
        await act(async () => late.resolve(page([channel])));
        expect(screen.queryByText(channel.title)).toBeNull();
        await act(async () => probe.resolve());
        expect(expired).not.toHaveBeenCalled();
        expect(list).toHaveBeenCalledOnce();
        view.rerender(
          <WorkspaceHome
            session={{ ...session, workspaces: [session.workspaces[1]!] }}
            client={client({ projects: async () => page([]) })}
            navigate={vi.fn()}
            onSessionExpired={expired}
            onSessionRefresh={refresh}
          />,
        );
        await screen.findByText("当前没有可访问的项目。");
        expect(
          screen.getByRole("link", { name: "Initiative" }).getAttribute("href"),
        ).toBe("/workspaces/wrk_other/initiatives");
      } finally {
        list.mockRestore();
      }
    },
  );

  it("keeps entries hidden when the session check fails and handles expiry on retry", async () => {
    const projects = vi
      .fn()
      .mockRejectedValue(new AuthRequestError("访问已撤销", { status: 404 }));
    const refresh = vi
      .fn()
      .mockRejectedValueOnce(
        new AuthRequestError("暂时不可用", { status: 503 }),
      )
      .mockRejectedValueOnce(new AuthRequestError("过期", { status: 401 }));
    const expired = vi.fn();
    render(
      <WorkspaceHome
        session={session}
        client={client({ projects })}
        navigate={vi.fn()}
        onSessionExpired={expired}
        onSessionRefresh={refresh}
      />,
    );
    const retry = await screen.findByRole("button", { name: "重新核对权限" });
    expect(screen.getByRole("alert").textContent).toContain(
      "无法核对工作区权限",
    );
    expect(screen.queryByRole("link", { name: "Initiative" })).toBeNull();
    expect(screen.queryByText("按 ID 打开对象")).toBeNull();
    expect(expired).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await waitFor(() => expect(expired).toHaveBeenCalledOnce());
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(projects).toHaveBeenCalledOnce();
  });

  it("shows the owner-only responsibility team directory", async () => {
    vi.spyOn(configurationClient, "teams").mockResolvedValue({
      items: [{ id: "tem_main", name: "平台组" }],
      nextCursor: null,
    });
    render(
      <WorkspaceHome
        session={{
          ...session,
          workspaces: [{ id: "wrk_main", name: "Main", role: "owner" }],
        }}
        client={client()}
        navigate={vi.fn()}
        onSessionExpired={vi.fn()}
        onSessionRefresh={async () => {}}
      />,
    );

    const directory = await screen.findByRole("region", {
      name: "责任团队目录",
    });
    fireEvent.click(
      within(directory).getByRole("button", { name: "查看责任团队目录" }),
    );
    expect(await within(directory).findByText("平台组")).toBeDefined();
    expect(configurationClient.teams).toHaveBeenCalledWith(
      "wrk_main",
      undefined,
      expect.any(AbortSignal),
    );
  });

  it("opens a readable Channel without entering IDs", async () => {
    const navigate = vi.fn();
    const api = client();
    render(
      <WorkspaceHome
        session={session}
        client={api}
        navigate={navigate}
        onSessionExpired={vi.fn()}
        onSessionRefresh={async () => {}}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: projectLabel }));
    expect(
      screen.getByRole("link", { name: "查看项目工单" }).getAttribute("href"),
    ).toBe("/workspaces/wrk_main/projects/prj_main/tickets");
    expect(
      screen.getByRole("link", { name: "查看项目决策" }).getAttribute("href"),
    ).toBe("/workspaces/wrk_main/projects/prj_main/decisions");
    fireEvent.click(
      await screen.findByRole("button", { name: /日常讨论.*打开频道 →/u }),
    );
    expect(navigate).toHaveBeenCalledWith(
      "/workspaces/wrk_main/channels/chn_main",
    );
    expect(api.channels).toHaveBeenCalledWith(
      "wrk_main",
      "prj_main",
      undefined,
      expect.any(AbortSignal),
    );
  });

  it("clears the old workspace and ignores its late response", async () => {
    const late = pending<DiscoveryPage>();
    const projects = vi
      .fn()
      .mockReturnValueOnce(late.promise)
      .mockResolvedValue(
        page([
          { ...project, id: "prj_other", title: "另一个项目", key: "other" },
        ]),
      );
    render(
      <WorkspaceHome
        session={session}
        client={client({ projects })}
        navigate={vi.fn()}
        onSessionExpired={vi.fn()}
        onSessionRefresh={async () => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText("Channel ID"), {
      target: { value: channel.id },
    });
    fireEvent.change(screen.getByLabelText("Workspace"), {
      target: { value: "wrk_other" },
    });
    expect(screen.getByLabelText<HTMLInputElement>("Channel ID").value).toBe(
      "",
    );
    expect(
      screen.getByRole("link", { name: "我的工单" }).getAttribute("href"),
    ).toBe("/workspaces/wrk_other/my-tickets");
    expect(
      await screen.findByRole("button", { name: "另一个项目 · other" }),
    ).toBeDefined();
    await act(async () => late.resolve(page([project])));
    expect(screen.queryByRole("button", { name: projectLabel })).toBeNull();
    const firstSignal = projects.mock.calls[0]?.[2] as AbortSignal | undefined;
    expect(firstSignal?.aborted).toBe(true);
  });

  it("clears old channels when selecting another project", async () => {
    const late = pending<DiscoveryPage>();
    const channels = vi
      .fn()
      .mockReturnValueOnce(late.promise)
      .mockResolvedValue(page([{ ...channel, title: "另一个频道" }]));
    const api = client({
      projects: async () =>
        page([
          project,
          { ...project, id: "prj_other", title: "另一个项目", key: "other" },
        ]),
      channels,
    });
    render(
      <WorkspaceHome
        session={session}
        client={api}
        navigate={vi.fn()}
        onSessionExpired={vi.fn()}
        onSessionRefresh={async () => {}}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: projectLabel }));
    fireEvent.click(screen.getByRole("button", { name: "另一个项目 · other" }));
    await screen.findByRole("button", { name: /另一个频道.*打开频道 →/u });
    await act(async () => late.resolve(page([channel])));
    expect(screen.queryByText("日常讨论")).toBeNull();
  });

  it("clears project discovery before reporting an expired Session", async () => {
    const expired = vi.fn();
    const projects = vi
      .fn()
      .mockResolvedValueOnce(page([project]))
      .mockRejectedValueOnce(new AuthRequestError("过期", { status: 401 }));
    render(
      <WorkspaceHome
        session={session}
        client={client({ projects })}
        navigate={vi.fn()}
        onSessionExpired={expired}
        onSessionRefresh={async () => {}}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: projectLabel }));
    fireEvent.click(screen.getByRole("button", { name: "刷新项目列表" }));
    await waitFor(() => expect(expired).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: projectLabel })).toBeNull();
    expect(screen.queryByRole("link", { name: "查看项目工单" })).toBeNull();
  });

  it("replaces pages and re-fetches previous pages instead of keeping old results", async () => {
    const projects = vi
      .fn()
      .mockResolvedValueOnce(page([project], "opaque_cursor"))
      .mockResolvedValueOnce(
        page([
          { ...project, id: "prj_second", title: "第二页项目", key: "second" },
        ]),
      )
      .mockResolvedValue(page([]));
    render(
      <WorkspaceHome
        session={session}
        client={client({ projects })}
        navigate={vi.fn()}
        onSessionExpired={vi.fn()}
        onSessionRefresh={async () => {}}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: projectLabel }));
    await screen.findByText("日常讨论");
    fireEvent.click(screen.getByRole("button", { name: "下一页项目" }));
    expect(screen.queryByText("日常讨论")).toBeNull();
    expect(screen.queryByText("研发项目")).toBeNull();
    await screen.findByRole("button", { name: "第二页项目 · second" });
    expect(projects).toHaveBeenLastCalledWith(
      "wrk_main",
      "opaque_cursor",
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole("button", { name: "上一页项目" }));
    await screen.findByText("当前没有可访问的项目。");
    expect(screen.queryByText("研发项目")).toBeNull();
  });

  it("clears prior content before focus revalidation and shows failure honestly", async () => {
    const projects = vi
      .fn()
      .mockResolvedValueOnce(page([project]))
      .mockRejectedValue(new AuthRequestError("访问已撤销", { status: 404 }));
    render(
      <WorkspaceHome
        session={session}
        client={client({ projects })}
        navigate={vi.fn()}
        onSessionExpired={vi.fn()}
        onSessionRefresh={async () => {}}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: projectLabel }));
    await screen.findByText("日常讨论");
    fireEvent(window, new Event("focus"));
    expect(screen.queryByText("日常讨论")).toBeNull();
    expect(screen.queryByText("研发项目")).toBeNull();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "当前工作区已不可访问",
    );
    expect(screen.queryByRole("link", { name: "Initiative" })).toBeNull();
    projects.mockResolvedValue(page([]));
    fireEvent.click(
      await screen.findByRole("button", { name: "重新加载工作区" }),
    );
    await screen.findByText("当前没有可访问的项目。");
  });

  it.each([
    {
      action: "重试本页项目",
      after: "project-next",
      title: "第二页项目",
      pageNumber: 2,
    },
    {
      action: "返回本层首页",
      after: undefined,
      title: project.title,
      pageNumber: 1,
    },
  ])(
    "recovers the project directory with $action",
    async ({ action, after, title, pageNumber }) => {
      const first = page([project], "project-next");
      const projects = vi
        .fn()
        .mockResolvedValueOnce(first)
        .mockRejectedValueOnce(
          new AuthRequestError("暂时读取失败", { status: 503 }),
        )
        .mockResolvedValueOnce(
          after
            ? page([{ ...project, id: "prj_second", title, key: "second" }])
            : first,
        );
      const api = client({ projects });
      render(
        <WorkspaceHome
          session={session}
          client={api}
          navigate={vi.fn()}
          onSessionExpired={vi.fn()}
          onSessionRefresh={async () => {}}
        />,
      );
      fireEvent.click(
        await screen.findByRole("button", { name: projectLabel }),
      );
      await screen.findByText(channel.title);
      const directory = within(screen.getByRole("region", { name: "项目" }));
      fireEvent.click(directory.getByRole("button", { name: "下一页项目" }));
      const recover = await directory.findByRole("button", { name: action });
      expect(screen.queryByText(channel.title)).toBeNull();
      expect(directory.queryByText(project.title)).toBeNull();
      fireEvent.click(recover);

      await directory.findByRole("button", {
        name: after ? `${title} · second` : projectLabel,
      });
      expect(directory.getByText(`第 ${pageNumber} 页`)).toBeDefined();
      expect(projects.mock.calls.map(([, cursor]) => cursor)).toEqual([
        undefined,
        "project-next",
        after,
      ]);
      expect(api.channels).toHaveBeenCalledOnce();
      expect(screen.queryByRole("link", { name: "查看项目工单" })).toBeNull();
    },
  );

  it.each([
    {
      action: "重试本页频道",
      after: "channel-next",
      title: "第二页频道",
      pageNumber: 2,
    },
    {
      action: "返回本层首页",
      after: undefined,
      title: channel.title,
      pageNumber: 1,
    },
  ])(
    "recovers the channel directory with $action and retains the project",
    async ({ action, after, title, pageNumber }) => {
      const first = page([channel], "channel-next");
      const channels = vi
        .fn()
        .mockResolvedValueOnce(first)
        .mockRejectedValueOnce(
          new AuthRequestError("暂时读取失败", { status: 503 }),
        )
        .mockResolvedValueOnce(
          after ? page([{ ...channel, id: "chn_second", title }]) : first,
        );
      const api = client({ channels });
      render(
        <WorkspaceHome
          session={session}
          client={api}
          navigate={vi.fn()}
          onSessionExpired={vi.fn()}
          onSessionRefresh={async () => {}}
        />,
      );
      const selected = await screen.findByRole("button", {
        name: projectLabel,
      });
      fireEvent.click(selected);
      const directory = within(
        screen.getByRole("region", { name: `${projectLabel} 的频道` }),
      );
      await directory.findByText(channel.title);
      fireEvent.click(directory.getByRole("button", { name: "下一页频道" }));
      const recover = await directory.findByRole("button", { name: action });
      expect(directory.queryByText(channel.title)).toBeNull();
      expect(selected.getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(recover);

      await directory.findByText(title);
      expect(directory.getByText(`第 ${pageNumber} 页`)).toBeDefined();
      expect(
        channels.mock.calls.map(([, projectID, cursor]) => [projectID, cursor]),
      ).toEqual([
        [project.id, undefined],
        [project.id, "channel-next"],
        [project.id, after],
      ]);
      expect(api.projects).toHaveBeenCalledOnce();
      expect(selected.getAttribute("aria-pressed")).toBe("true");
    },
  );

  it("refreshes parent discovery if channel retry finds that project access was revoked", async () => {
    const projects = vi
      .fn()
      .mockResolvedValueOnce(page([project]))
      .mockResolvedValue(
        page([
          {
            ...project,
            id: "prj_other",
            title: "仍可访问的项目",
            key: "visible",
          },
        ]),
      );
    const channels = vi
      .fn()
      .mockResolvedValueOnce(page([channel], "channel-next"))
      .mockRejectedValueOnce(
        new AuthRequestError("暂时读取失败", { status: 503 }),
      )
      .mockRejectedValueOnce(new AuthRequestError("不可访问", { status: 404 }));
    render(
      <WorkspaceHome
        session={session}
        client={client({ projects, channels })}
        navigate={vi.fn()}
        onSessionExpired={vi.fn()}
        onSessionRefresh={async () => {}}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: projectLabel }));
    await screen.findByText(channel.title);
    fireEvent.click(screen.getByRole("button", { name: "下一页频道" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "重试本页频道" }),
    );
    await screen.findByRole("button", { name: "仍可访问的项目 · visible" });
    expect(channels.mock.calls.at(-1)?.[2]).toBe("channel-next");
    expect(projects.mock.calls.at(-1)?.[1]).toBeUndefined();
    expect(screen.queryByText("研发项目")).toBeNull();
    expect(
      screen.queryByRole("region", { name: `${projectLabel} 的频道` }),
    ).toBeNull();
    expect(screen.queryByRole("link", { name: "查看项目工单" })).toBeNull();
  });

  it("returns expired sessions to authentication", async () => {
    const expired = vi.fn();
    render(
      <WorkspaceHome
        session={session}
        client={client({
          projects: async () => {
            throw new AuthRequestError("过期", { status: 401 });
          },
        })}
        navigate={vi.fn()}
        onSessionExpired={expired}
        onSessionRefresh={async () => {}}
      />,
    );
    await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  });

  it("shows archived objects as readable and guides users without a workspace", async () => {
    const rendered = render(
      <WorkspaceHome
        session={session}
        client={client({
          projects: async () => page([{ ...project, status: "archived" }]),
        })}
        navigate={vi.fn()}
        onSessionExpired={vi.fn()}
        onSessionRefresh={async () => {}}
      />,
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /研发项目.*已归档/u }),
    );
    await screen.findByRole("button", { name: /日常讨论.*已归档 · 可浏览/u });
    rendered.unmount();
    const api = client();
    render(
      <WorkspaceHome
        session={{ ...session, workspaces: [] }}
        client={api}
        navigate={vi.fn()}
        onSessionExpired={vi.fn()}
        onSessionRefresh={async () => {}}
      />,
    );
    expect(
      screen.getByText("你还没有加入工作区。请在“账户与邀请”中接受邀请。"),
    ).toBeDefined();
    expect(api.projects).not.toHaveBeenCalled();
  });
});
