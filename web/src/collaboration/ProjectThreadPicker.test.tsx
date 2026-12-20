import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import * as threads from "../channel/channel-threads-api";
import { browserDiscoveryClient } from "../workspace/api";
import { ProjectThreadPicker } from "./ProjectThreadPicker";

const firstChannel = {
  id: "chn_one",
  title: "频道一",
  status: "active",
} as const;
const otherChannel = {
  id: "chn_two",
  title: "频道二",
  status: "active",
} as const;
function setup(purpose: "execution" | "review" = "review") {
  const props = {
    workspaceID: "wrk_one",
    projectID: "prj_one",
    purpose,
    disabledThreadIDs: ["thr_original"],
    onSelect: vi.fn(),
    onUnavailable: vi.fn(),
    onSessionExpired: vi.fn(),
  };
  render(<ProjectThreadPicker {...props} />);
  return props;
}
const button = (name: string) => screen.findByRole("button", { name });
afterEach(() => vi.restoreAllMocks());

it("scopes both cursors to the current list and discards a late page after changing channels", async () => {
  const channels = vi
    .spyOn(browserDiscoveryClient, "channels")
    .mockResolvedValueOnce({
      items: [firstChannel],
      nextCursor: "channels_next",
    })
    .mockResolvedValueOnce({ items: [otherChannel], nextCursor: null })
    .mockResolvedValue({ items: [firstChannel], nextCursor: null });
  let finish!: (
    value: Awaited<ReturnType<typeof threads.listChannelThreads>>,
  ) => void;
  const read = vi
    .spyOn(threads, "listChannelThreads")
    .mockResolvedValueOnce({
      items: [{ id: "thr_original", title: "既有来源" }],
      nextCursor: "threads_next",
    })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue({
      items: [{ id: "thr_visible", title: "可选讨论" }],
      nextCursor: null,
    });
  const props = setup();
  fireEvent.click(await button("下一页"));
  fireEvent.click(await button("频道二"));
  expect(await button("既有来源（原讨论）")).toHaveProperty("disabled", true);
  expect(channels.mock.calls[1]?.slice(0, 3)).toEqual([
    "wrk_one",
    "prj_one",
    "channels_next",
  ]);
  expect(read.mock.calls[0]?.slice(0, 3)).toEqual([
    "wrk_one",
    "chn_two",
    undefined,
  ]);
  fireEvent.click(await button("下一页"));
  const oldPage = read.mock.lastCall!;
  expect(oldPage.slice(0, 3)).toEqual(["wrk_one", "chn_two", "threads_next"]);
  fireEvent.click(await button("更换频道"));
  fireEvent.click(await button("频道一"));
  expect(oldPage[3]?.aborted).toBe(true);
  await act(async () =>
    finish({
      items: [{ id: "thr_late", title: "旧频道标题" }],
      nextCursor: null,
    }),
  );
  expect(screen.queryByText("旧频道标题")).toBeNull();
  expect(read.mock.lastCall?.slice(0, 3)).toEqual([
    "wrk_one",
    "chn_one",
    undefined,
  ]);
  fireEvent.click(await button("可选讨论"));
  expect(props.onSelect).toHaveBeenCalledExactlyOnceWith({
    id: "thr_visible",
    title: "可选讨论",
  });
});

it.each(["execution", "review"] as const)(
  "recovers the two current pages independently in the %s picker",
  async (purpose) => {
    const first = { items: [firstChannel], nextCursor: "channels_next" };
    const second = { items: [otherChannel], nextCursor: null };
    const temporary = new AuthRequestError("候选列表暂时不可读", {
      status: 503,
    });
    const channels = vi
      .spyOn(browserDiscoveryClient, "channels")
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(temporary)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(temporary)
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);
    const original = { id: "thr_original", title: "既有讨论" };
    const visible = { id: "thr_visible", title: "可选讨论" };
    const latest = { items: [original], nextCursor: "threads_next" };
    const earlier = { items: [visible], nextCursor: null };
    const read = vi
      .spyOn(threads, "listChannelThreads")
      .mockResolvedValueOnce(latest)
      .mockRejectedValueOnce(temporary)
      .mockResolvedValueOnce(earlier)
      .mockResolvedValueOnce(latest)
      .mockRejectedValueOnce(temporary)
      .mockResolvedValueOnce(latest)
      .mockResolvedValueOnce(earlier);
    const props = setup(purpose);
    const failNext = async () => {
      fireEvent.click(await button("下一页"));
      await screen.findByText("候选列表暂时不可读");
      expect(
        screen.queryByRole("button", { name: /频道一|既有讨论/ }),
      ).toBeNull();
    };
    await failNext();
    fireEvent.click(await button("重试本页频道"));
    await button("频道二");
    fireEvent.click(await button("上一页"));
    await button("频道一");
    await failNext();
    fireEvent.click(await button("返回本层首页"));
    await button("频道一");
    fireEvent.click(await button("下一页"));
    const choice = await button("频道二");
    expect(read).not.toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();
    fireEvent.click(choice);
    const excluded =
      purpose === "review" ? "既有讨论（原讨论）" : "既有讨论（已关联）";
    expect(await button(excluded)).toHaveProperty("disabled", true);
    await failNext();
    fireEvent.click(await button("重试本页讨论"));
    await button("可选讨论");
    fireEvent.click(await button("上一页"));
    await button(excluded);
    await failNext();
    fireEvent.click(await button("返回本层首页"));
    expect(await button(excluded)).toHaveProperty("disabled", true);
    fireEvent.click(await button("下一页"));
    const target = await button("可选讨论");
    expect(props.onSelect).not.toHaveBeenCalled();
    const cursors = (next: string) => [
      undefined,
      next,
      next,
      undefined,
      next,
      undefined,
      next,
    ];
    expect(channels.mock.calls.map((call) => call.slice(0, 3))).toEqual(
      cursors("channels_next").map((cursor) => ["wrk_one", "prj_one", cursor]),
    );
    expect(read.mock.calls.map((call) => call.slice(0, 3))).toEqual(
      cursors("threads_next").map((cursor) => ["wrk_one", "chn_two", cursor]),
    );
    fireEvent.click(target);
    expect(props.onSelect).toHaveBeenCalledExactlyOnceWith(visible);
  },
);

it("rereads the channel directory on channel loss, and propagates project loss", async () => {
  const denied = new AuthRequestError("不可读取", { status: 404 });
  const channels = vi
    .spyOn(browserDiscoveryClient, "channels")
    .mockResolvedValueOnce({ items: [firstChannel], nextCursor: null })
    .mockRejectedValue(denied);
  const read = vi
    .spyOn(threads, "listChannelThreads")
    .mockResolvedValueOnce({
      items: [{ id: "thr_visible", title: "可选讨论" }],
      nextCursor: "threads_next",
    })
    .mockRejectedValueOnce(
      new AuthRequestError("讨论暂时不可读", { status: 503 }),
    )
    .mockRejectedValueOnce(denied);
  const props = setup();
  fireEvent.click(await button("频道一"));
  fireEvent.click(await button("下一页"));
  await screen.findByText("讨论暂时不可读");
  expect(props.onUnavailable).not.toHaveBeenCalled();
  fireEvent.click(await button("重试本页讨论"));
  await waitFor(() => expect(props.onUnavailable).toHaveBeenCalledOnce());
  expect(read.mock.calls.map(([, , after]) => after)).toEqual([
    undefined,
    "threads_next",
    "threads_next",
  ]);
  expect(channels).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("频道一")).toBeNull();
  expect(props.onSelect).not.toHaveBeenCalled();
});

it("treats forbidden discussion pages as channel loss", async () => {
  const channels = vi
    .spyOn(browserDiscoveryClient, "channels")
    .mockResolvedValue({ items: [firstChannel], nextCursor: null });
  vi.spyOn(threads, "listChannelThreads").mockRejectedValueOnce(
    new AuthRequestError("不可读取", { status: 403 }),
  );
  const props = setup();
  fireEvent.click(await button("频道一"));
  await screen.findByText("频道已不可访问，请重新选择。");
  expect(props.onUnavailable).not.toHaveBeenCalled();
  expect(screen.queryByText("可选讨论")).toBeNull();
  expect(channels).toHaveBeenCalledTimes(2);
});
