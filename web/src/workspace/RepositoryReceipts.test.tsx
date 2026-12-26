import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthRequestError } from "../auth/api";
import { ticketComponentClient } from "../collaboration/ticket-component-api";
import { ciRunTraceClient } from "../nexus-view/ci-run-trace-api";
import { ComponentPage } from "./ComponentPage";
import { RepositoryPage } from "./RepositoryPage";
import {
  deliveryConfigurationClient,
  type DeliveryObject,
} from "./delivery-configuration-api";
import * as sourceRuns from "./repository-ci-runs-api";
import type { RepositoryObject } from "./repository-configuration-api";

const component: DeliveryObject = {
  id: "cmp_service",
  kind: "component",
  name: "Payments",
  key: "payments",
  category: "service",
  status: "active",
  ownerTeamID: null,
  canManage: true,
  canGrant: false,
  canRevoke: false,
  canLinkRepository: true,
};
const repository: RepositoryObject = {
  id: "rep_source",
  kind: "repository",
  name: "Ledger",
  provider: "gitea",
  providerOrigin: "https://git.example.test",
  externalID: "123",
  webURL: "https://git.example.test/team/ledger",
  defaultBranch: "main",
};
const operations = [
  "component link",
  "component unlink",
  "repository unlink",
] as const;
const linkID = "lnk_original";
const empty = { items: [], nextCursor: null };
const button = (name: string) => screen.getByRole("button", { name });
const findButton = (name: string) => screen.findByRole("button", { name });

afterEach(() => vi.restoreAllMocks());

async function prepare(operation: (typeof operations)[number]) {
  const linking = operation === "component link";
  const fromRepository = operation === "repository unlink";
  const row = { linkID, canUnlink: true };
  const client = {
    create: vi.fn(),
    read: vi.fn().mockResolvedValue(repository),
    list: vi.fn().mockResolvedValue({ items: [repository], nextCursor: null }),
    componentRepositories: vi.fn().mockResolvedValue({
      items: linking ? [] : [{ ...row, id: repository.id, target: repository }],
      nextCursor: null,
    }),
    repositoryComponents: vi.fn().mockResolvedValue({
      items: [{ ...row, id: component.id, target: component }],
      nextCursor: null,
    }),
    link: vi.fn().mockResolvedValue(linkID),
    unlink: vi.fn().mockResolvedValue(linkID),
  };
  const readComponent = vi
    .spyOn(deliveryConfigurationClient, "read")
    .mockResolvedValue(component);
  vi.spyOn(ciRunTraceClient, "candidates").mockResolvedValue(empty);
  vi.spyOn(ticketComponentClient, "tickets").mockResolvedValue(empty);
  vi.spyOn(sourceRuns, "loadRepositoryCIRuns").mockResolvedValue(empty);
  const props = {
    workspaceID: "wrk_main",
    workspaceName: "Main",
    isOwner: true,
    onSessionExpired: vi.fn(),
    repositoryClient: client,
  };
  render(
    fromRepository ? (
      <RepositoryPage {...props} repositoryID={repository.id} />
    ) : (
      <ComponentPage {...props} componentID={component.id} userID="usr_owner" />
    ),
  );
  if (linking) {
    fireEvent.change(await screen.findByLabelText("选择代码库"), {
      target: { value: repository.id },
    });
    fireEvent.click(screen.getByLabelText("确认关联这两个对象"));
  } else {
    fireEvent.click(await findButton("解除关联"));
    fireEvent.click(screen.getByLabelText("确认解除这一条关联"));
  }
  const write = linking ? client.link : client.unlink;
  const retry = linking ? "重试原关联请求" : "重试原解除请求";
  const submit = () =>
    fireEvent.click(button(linking ? "确认关联" : "确认解除"));
  return {
    write,
    retry,
    submit,
    read: fromRepository ? client.read : readComponent,
    refresh: fromRepository ? "刷新代码库详情" : "刷新对象配置",
    reopen: fromRepository ? "重新读取代码库" : "重新读取组件",
    name: fromRepository ? /Ledger/ : /Payments/,
    expired: props.onSessionExpired,
    downgrade() {
      const member = {
        ...component,
        canManage: false,
        canLinkRepository: false,
      };
      readComponent.mockResolvedValue(member);
      client.componentRepositories.mockResolvedValue({
        items: linking
          ? []
          : [
              {
                linkID,
                canUnlink: false,
                id: repository.id,
                target: repository,
              },
            ],
        nextCursor: null,
      });
      client.repositoryComponents.mockResolvedValue({
        items: [{ linkID, canUnlink: false, id: member.id, target: member }],
        nextCursor: null,
      });
    },
    async loseReceipt() {
      write.mockRejectedValueOnce(new AuthRequestError("结果未知"));
      submit();
      await findButton(retry);
      expect(write).toHaveBeenCalledOnce();
      const first = structuredClone(write.mock.calls[0]);
      expect(first).toEqual([
        props.workspaceID,
        component.id,
        ...(linking ? [] : [linkID]),
        {
          client_operation_id: expect.stringMatching(/.+/),
          confirmed: true,
          ...(linking ? { repository_id: repository.id } : {}),
        },
      ]);
      return first;
    },
  };
}

describe.each(operations)("%s", (operation) => {
  it("keeps the submitted operation private through a failed parent read and retries it explicitly", async () => {
    const page = await prepare(operation);
    const first = await page.loseReceipt();
    page.read.mockRejectedValueOnce(
      new AuthRequestError("暂不可用", { status: 503 }),
    );
    fireEvent.focus(window);
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: page.retry })).toBeNull();
    expect(screen.queryByRole("heading", { name: page.name })).toBeNull();
    fireEvent.click(button(page.refresh));
    const retry = await findButton(page.retry);
    expect(page.write).toHaveBeenCalledOnce();
    fireEvent.click(retry);
    await waitFor(() => expect(page.write.mock.calls).toEqual([first, first]));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: page.retry })).toBeNull(),
    );
  });

  it("keeps the original operation after a CSRF refusal on retry", async () => {
    const page = await prepare(operation);
    const first = await page.loseReceipt();
    page.write.mockRejectedValueOnce(
      new AuthRequestError("校验失败", { status: 403, code: "csrf_failed" }),
    );
    await act(async () => {
      fireEvent.click(button(page.retry));
    });
    expect(page.write.mock.calls).toEqual([first, first]);
    expect(page.expired).not.toHaveBeenCalled();
    const retry = await findButton(page.retry);
    expect(retry).toHaveProperty("disabled", false);
    fireEvent.click(retry);
    await waitFor(() =>
      expect(page.write.mock.calls).toEqual([first, first, first]),
    );
  });

  it("rechecks the source after losing write permission and keeps readable details", async () => {
    const page = await prepare(operation);
    const before = page.read.mock.calls.length;
    page.downgrade();
    page.write.mockRejectedValueOnce(
      new AuthRequestError("拒绝写入", { status: 403, code: "forbidden" }),
    );
    page.submit();
    await waitFor(() =>
      expect(page.read.mock.calls.length).toBeGreaterThan(before),
    );
    await screen.findByRole("heading", { name: page.name });
    const panel =
      operation === "repository unlink" ? "使用此仓库的组件" : "组件代码库";
    const relations = await screen.findByRole("region", { name: panel });
    if (operation !== "component link") {
      await within(relations).findByRole("link");
    }
    expect(screen.queryByRole("button", { name: "解除关联" })).toBeNull();
    expect(screen.queryByLabelText("选择代码库")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: page.retry })).toBeNull();
    expect(page.write).toHaveBeenCalledOnce();
    expect(page.expired).not.toHaveBeenCalled();
  });

  it("discards the submitted operation permanently on a denied parent read", async () => {
    const page = await prepare(operation);
    await page.loseReceipt();
    page.read.mockRejectedValueOnce(
      new AuthRequestError("不可访问", { status: 404 }),
    );
    fireEvent.focus(window);
    const reopen = await findButton(page.reopen);
    expect(document.body.textContent).not.toMatch(/Payments|Ledger|重试原/);
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(reopen);
    await screen.findByRole("heading", { name: page.name });
    if (operation === "component link") {
      expect(await screen.findByLabelText("选择代码库")).toHaveProperty(
        "value",
        "",
      );
    } else {
      await findButton("解除关联");
    }
    expect(screen.queryByRole("button", { name: page.retry })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(page.write).toHaveBeenCalledOnce();
    expect(page.expired).not.toHaveBeenCalled();
  });
});
