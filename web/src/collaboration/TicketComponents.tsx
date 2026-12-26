import { ticketStatusLabels } from "./ticket-status";
import { useCallback, useEffect, useState } from "react";
import { AuthRequestError } from "../auth/api";
import type { ConfigurationPage } from "../workspace/configuration-api";
import { useAction, usePage } from "../workspace/configuration-hooks";
import {
  Field,
  Feedback,
  PageControls,
  PageReadError,
} from "../workspace/configuration-ui";
import {
  deliveryConfigurationClient,
  type DeliveryObject,
} from "../workspace/delivery-configuration-api";
import { collaborationPagePath } from "./api";
import {
  componentPagePath,
  ticketComponentClient,
  type TicketComponentClient,
  type TicketComponentAssociation,
  type TicketSummary,
} from "./ticket-component-api";

interface Context {
  workspaceID: string;
  onSessionExpired: () => void;
  client?: TicketComponentClient;
}
export function TicketComponents(
  props: Context & {
    ticketID: string;
    ticketTitle: string;
    onChanged: () => void;
    onUnavailable: () => void;
  },
) {
  const { workspaceID, ticketID, onSessionExpired, onUnavailable } = props,
    client = props.client ?? ticketComponentClient;
  const [canLink, setCanLink] = useState(false);
  const [removing, setRemoving] =
    useState<TicketComponentAssociation<DeliveryObject> | null>(null);
  const load = useCallback(
    async (after: string | undefined, signal: AbortSignal) => {
      const page = await client.components(
        workspaceID,
        ticketID,
        after,
        signal,
      );
      if (!signal.aborted) {
        setCanLink(page.canLink);
        if (!page.canLink) setRemoving(null);
      }
      return page;
    },
    [client, workspaceID, ticketID],
  );
  const page = usePage(load, onSessionExpired, { onUnavailable });
  const pageCanLink = page.page?.canLink === true;
  const currentLink = page.page?.items.find((item) => item.id === removing?.id);
  const changed = () => {
    setRemoving(null);
    page.refresh();
    props.onChanged();
  };
  const writeUnavailable = () => {
    setCanLink(false);
    changed();
  };
  return (
    <section className="collaboration-panel" aria-label="涉及组件">
      <h2>涉及组件</h2>
      <p>登记此事项涉及的软件组件；关联不表示事项已构建或部署。</p>
      {!page.error && <PageControls page={page} />}
      {page.error ? (
        <PageReadError
          message={page.error}
          retryLabel="重试本页关联组件"
          onRetry={page.retry}
          onReturnToFirstPage={page.hasPrevious ? page.refresh : undefined}
        />
      ) : !page.page ? (
        <p role="status">正在读取组件关联…</p>
      ) : page.page.items.length === 0 ? (
        <p>尚未关联组件。</p>
      ) : (
        <ul className="configuration-members">
          {page.page.items.map((link) => (
            <li key={link.linkID}>
              <a href={componentPagePath(workspaceID, link.target.id)}>
                {link.target.name} · {link.target.key}
              </a>
              <span> · {link.target.status} </span>
              {link.canUnlink ? (
                <button type="button" onClick={() => setRemoving(link)}>
                  解除组件关联
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canLink ? (
        <LinkComponent
          {...props}
          client={client}
          pageCanLink={pageCanLink}
          onChanged={changed}
          onUnavailable={writeUnavailable}
        />
      ) : page.page ? (
        <p>当前仅可读取关联；新增或解除需要事项所属活跃项目的协作权限。</p>
      ) : null}
      {removing && canLink ? (
        <UnlinkComponent
          key={removing.linkID}
          {...props}
          client={client}
          linkID={removing.linkID}
          componentName={currentLink?.target.name ?? removing.target.name}
          pageReady={pageCanLink}
          currentLink={currentLink}
          onChanged={changed}
          onCancel={() => setRemoving(null)}
          onUnavailable={writeUnavailable}
        />
      ) : null}
    </section>
  );
}
function LinkComponent(
  props: Context & {
    client: TicketComponentClient;
    ticketID: string;
    ticketTitle: string;
    pageCanLink: boolean;
    onChanged: () => void;
    onUnavailable: () => void;
  },
) {
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      deliveryConfigurationClient.list(
        props.workspaceID,
        "component",
        after,
        signal,
      ),
    [props.workspaceID],
  );
  const candidates = usePage(load, props.onSessionExpired),
    action = useAction(props.onSessionExpired, props.onUnavailable);
  const [selected, setSelected] = useState<DeliveryObject | null>(null),
    [confirmed, setConfirmed] = useState(false);
  const canSubmit =
    props.pageCanLink &&
    !action.busy &&
    confirmed &&
    selected !== null &&
    (action.uncertain ||
      !!candidates.page?.items.some(
        (c) => c.id === selected.id && c.status !== "retired",
      ));
  if (!props.pageCanLink) return null;
  return (
    <form
      className="configuration-panel"
      aria-label="关联组件"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSubmit) return;
        void action.run(
          `ticket.component.link:${props.ticketID}`,
          { component_id: selected.id, confirmed: true },
          (body) => props.client.link(props.workspaceID, props.ticketID, body),
          () => {
            setSelected(null);
            setConfirmed(false);
            props.onChanged();
          },
        );
      }}
    >
      <h3>关联组件</h3>
      <fieldset disabled={action.busy || action.uncertain}>
        <PageControls page={candidates} />
        {candidates.error ? (
          <p role="alert">{candidates.error}</p>
        ) : !candidates.page ? (
          <p role="status">正在加载候选组件…</p>
        ) : candidates.page.items.length === 0 ? (
          <p>暂无组件，请先从工作台创建软件组件。</p>
        ) : (
          <Field label="选择组件">
            <select
              value={
                candidates.page.items.some((c) => c.id === selected?.id)
                  ? selected?.id
                  : ""
              }
              onChange={(e) => {
                setSelected(
                  candidates.page?.items.find((c) => c.id === e.target.value) ??
                    null,
                );
                setConfirmed(false);
              }}
            >
              <option value="">请选择</option>
              {candidates.page.items.map((c) => (
                <option
                  key={c.id}
                  value={c.id}
                  disabled={c.status === "retired"}
                >
                  {c.name} · {c.key} · {c.status}
                </option>
              ))}
            </select>
          </Field>
        )}
        {selected ? (
          <>
            <p>
              将事项「{props.ticketTitle}」关联到组件「{selected.name}」。
            </p>
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              确认关联这两个对象
            </label>
          </>
        ) : null}
      </fieldset>
      {action.uncertain ? (
        <p>结果尚未确认，已保留原请求。请重试以确认结果。</p>
      ) : null}
      <button type="submit" disabled={!canSubmit}>
        {action.uncertain ? "重试原关联请求" : "确认关联组件"}
      </button>
      <Feedback {...action} />
    </form>
  );
}
function UnlinkComponent(
  props: Context & {
    client: TicketComponentClient;
    ticketID: string;
    ticketTitle: string;
    componentName: string;
    linkID: string;
    pageReady: boolean;
    currentLink?: { linkID: string; canUnlink: boolean };
    reverseList?: {
      page?: ConfigurationPage<TicketComponentAssociation<TicketSummary>>;
      retry: () => void;
    };
    onChanged: () => void;
    onCancel: () => void;
    onUnavailable: () => void;
  },
) {
  const [confirmed, setConfirmed] = useState(false),
    action = useAction(props.onSessionExpired, props.onUnavailable);
  const {
    client,
    workspaceID,
    ticketID,
    onUnavailable,
    onSessionExpired,
    currentLink,
    pageReady,
    reverseList,
  } = props;
  const ticketPage = reverseList?.page;
  // An absent row cannot confirm a new unlink, but may already have been removed by this request.
  const needsTicketCheck = !!ticketPage && !currentLink && action.uncertain;
  const [checked, setChecked] = useState<{
    page: NonNullable<typeof ticketPage>;
    error?: string;
  }>();
  useEffect(() => {
    if (!needsTicketCheck || !ticketPage) return;
    const controller = new AbortController();
    void client
      .components(workspaceID, ticketID, undefined, controller.signal)
      .then(
        (page) => {
          if (controller.signal.aborted) return;
          if (!page.canLink) onUnavailable();
          else setChecked({ page: ticketPage });
        },
        (error) => {
          if (controller.signal.aborted) return;
          if (error instanceof AuthRequestError && error.status === 401)
            onSessionExpired();
          else if (
            error instanceof AuthRequestError &&
            (error.status === 403 || error.status === 404)
          )
            onUnavailable();
          else
            setChecked({
              page: ticketPage,
              error:
                error instanceof Error ? error.message : "无法核对事项权限。",
            });
        },
      );
    return () => controller.abort();
  }, [
    client,
    workspaceID,
    ticketID,
    onUnavailable,
    onSessionExpired,
    needsTicketCheck,
    ticketPage,
  ]);
  if (!pageReady || currentLink?.canUnlink === false) return null;
  if (!action.uncertain && currentLink?.linkID !== props.linkID) return null;
  if (needsTicketCheck && reverseList) {
    if (!checked || checked.page !== ticketPage)
      return <p role="status">正在核对事项操作权限…</p>;
    if (checked.error)
      return (
        <PageReadError
          message={checked.error}
          retryLabel="重试核对事项权限"
          onRetry={reverseList.retry}
        />
      );
  }
  return (
    <form
      aria-label="解除事项与组件关联"
      onSubmit={(e) => {
        e.preventDefault();
        if (!confirmed || action.busy) return;
        void action.run(
          `ticket.component.unlink:${props.ticketID}:${props.linkID}`,
          { confirmed: true },
          (body) =>
            props.client.unlink(
              props.workspaceID,
              props.ticketID,
              props.linkID,
              body,
            ),
          props.onChanged,
        );
      }}
    >
      <p>
        解除事项「{props.ticketTitle}」与组件「{props.componentName}
        」的这一条关联。两端对象和历史记录会保留。
      </p>
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={action.busy || action.uncertain}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        确认解除这一条关联
      </label>
      <button type="submit" disabled={action.busy || !confirmed}>
        {action.uncertain ? "重试原解除请求" : "确认解除"}
      </button>
      <button
        type="button"
        disabled={action.busy || action.uncertain}
        onClick={props.onCancel}
      >
        取消
      </button>
      <Feedback {...action} />
    </form>
  );
}
export function ComponentTickets(
  props: Context & {
    componentID: string;
    componentName: string;
    refreshKey?: number;
    onUnavailable: () => void;
  },
) {
  const { workspaceID, componentID, onSessionExpired, onUnavailable } = props,
    client = props.client ?? ticketComponentClient;
  const [removing, setRemoving] =
    useState<TicketComponentAssociation<TicketSummary> | null>(null);
  const load = useCallback(
    async (after: string | undefined, signal: AbortSignal) => {
      const page = await client.tickets(
        workspaceID,
        componentID,
        after,
        signal,
      );
      if (!signal.aborted) {
        setRemoving((selected) =>
          selected &&
          page.items.some((item) => item.id === selected.id && !item.canUnlink)
            ? null
            : selected,
        );
      }
      // A successful read starts a new permission check even if the rows are identical.
      return { ...page };
    },
    [client, workspaceID, componentID],
  );
  const page = usePage(load, onSessionExpired, {
    onUnavailable,
    refreshKey: props.refreshKey,
    refreshOnRestore: true,
  });
  const currentLink = page.page?.items.find((item) => item.id === removing?.id);
  const { refresh } = page;
  const closeAndRefresh = useCallback(() => {
    setRemoving(null);
    refresh();
  }, [refresh]);
  return (
    <section className="configuration-panel" aria-label="涉及此组件的事项">
      <h2>涉及此组件的事项</h2>
      <p>仅显示当前有权读取的事项。</p>
      {!page.error && <PageControls page={page} />}
      {page.error ? (
        <PageReadError
          message={page.error}
          retryLabel="重试本页关联事项"
          onRetry={page.retry}
          onReturnToFirstPage={page.hasPrevious ? page.refresh : undefined}
        />
      ) : !page.page ? (
        <p role="status">正在读取事项…</p>
      ) : page.page.items.length === 0 ? (
        <p>暂无可读的关联事项。</p>
      ) : (
        <ul className="configuration-members">
          {page.page.items.map((link) => (
            <li key={link.linkID}>
              <a
                href={
                  collaborationPagePath(
                    workspaceID,
                    "ticket",
                    link.target.id,
                  ) ?? undefined
                }
              >
                {link.target.title}
              </a>
              <span>
                {" · "}
                {ticketStatusLabels[link.target.status]} ·{" "}
                {link.target.projectID}{" "}
              </span>
              {link.canUnlink ? (
                <button type="button" onClick={() => setRemoving(link)}>
                  解除事项关联
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {removing ? (
        <UnlinkComponent
          {...props}
          key={removing.linkID}
          client={client}
          ticketID={removing.target.id}
          ticketTitle={currentLink?.target.title ?? removing.target.title}
          linkID={removing.linkID}
          pageReady={!!page.page}
          currentLink={currentLink}
          reverseList={{ page: page.page, retry: page.retry }}
          onCancel={() => setRemoving(null)}
          onChanged={closeAndRefresh}
          onUnavailable={closeAndRefresh}
        />
      ) : null}
    </section>
  );
}
