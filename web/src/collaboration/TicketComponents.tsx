import { useTicketRelationAccess } from "./useTicketRelationActions";
import { ticketStatusLabels } from "./ticket-status";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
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
  componentLabel,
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

type Removal = { kind: "unlink"; linkID: string; component: DeliveryObject };
export type TicketComponentTarget =
  { kind: "link"; component: DeliveryObject } | Removal;
type TicketComponentAction = ReturnType<
  typeof useAction<TicketComponentTarget>
>;

function ticketLabel(title: string, id: string, projectID: string) {
  return [title, id, projectID].join(" · ");
}
interface Context {
  workspaceID: string;
  onSessionExpired: () => void;
  client?: TicketComponentClient;
}
export function TicketComponents(
  props: Context & {
    action: TicketComponentAction;
    onReadOnly: (recheck: boolean) => void;
    ticketID: string;
    ticketTitle: string;
    projectID: string;
    onChanged: () => void;
    onUnavailable: () => void;
  },
) {
  const { workspaceID, ticketID, onSessionExpired, onUnavailable } = props,
    client = props.client ?? ticketComponentClient;
  const { action } = props;
  const checkAccess = useTicketRelationAccess(props.onReadOnly);
  const { clear } = action;
  const [selection, setSelection] = useState<Removal | null>(null);
  const load = useCallback(
    async (after: string | undefined, signal: AbortSignal) => {
      const page = await client.components(
        workspaceID,
        ticketID,
        after,
        signal,
      );
      if (!signal.aborted) {
        checkAccess(page.canLink);
        if (!page.canLink) setSelection(null);
      }
      return page;
    },
    [client, workspaceID, ticketID, checkAccess],
  );
  const page = usePage(load, onSessionExpired, { onUnavailable });
  const canLink = page.page?.canLink === true;
  const removing = action.target?.kind === "unlink" ? action.target : selection;
  const currentLink = page.page?.items.find(
    (item) => item.id === removing?.component.id,
  );
  const changed = () => {
    setSelection(null);
    page.refresh();
    props.onChanged();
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
                {componentLabel(link.target)}
              </a>
              <span> · {link.target.status} </span>
              {link.canUnlink ? (
                <button
                  type="button"
                  aria-label={`解除组件关联 ${componentLabel(link.target)}`}
                  disabled={!!action.target}
                  onClick={() => {
                    clear();
                    setSelection({
                      kind: "unlink",
                      linkID: link.linkID,
                      component: link.target,
                    });
                  }}
                >
                  解除组件关联
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canLink && !removing ? (
        <LinkComponent {...props} client={client} onChanged={changed} />
      ) : page.page && !canLink ? (
        <p>当前仅可读取关联；新增或解除需要事项所属活跃项目的协作权限。</p>
      ) : null}
      {removing && canLink && action.target?.kind !== "link" ? (
        <UnlinkComponent
          key={removing.linkID}
          {...props}
          client={client}
          linkID={removing.linkID}
          component={currentLink?.target ?? removing.component}
          pageReady={canLink}
          currentLink={currentLink}
          onChanged={changed}
          onCancel={() => {
            clear();
            setSelection(null);
          }}
        />
      ) : null}
    </section>
  );
}
function LinkComponent(
  props: Context & {
    client: TicketComponentClient;
    action: TicketComponentAction;
    ticketID: string;
    ticketTitle: string;
    projectID: string;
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
  const candidates = usePage(load, props.onSessionExpired, {
    onUnavailable: props.onUnavailable,
  });
  const { action } = props;
  const frozen =
    action.target?.kind === "link" ? action.target.component : null;
  const [choice, setChoice] = useState<DeliveryObject | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const current = candidates.page?.items.find(
    (c) => c.id === (frozen ?? choice)?.id,
  );
  if (
    choice &&
    candidates.page &&
    !frozen &&
    (!current || current.status === "retired")
  ) {
    setChoice(null);
    setConfirmed(false);
  }
  if (frozen && !candidates.page)
    return candidates.error ? (
      <PageReadError
        message={candidates.error}
        retryLabel="重试本页候选组件"
        onRetry={candidates.retry}
      />
    ) : (
      <p role="status">正在核对候选组件…</p>
    );
  if (frozen && action.uncertain && current?.status === "retired")
    return (
      <div>
        <p role="status">
          组件「{componentLabel(current)}
          」已退休，不能重试原关联。请查看涉及组件列表核对当前关系。
        </p>
        <button
          type="button"
          disabled={action.busy}
          onClick={() => {
            action.clear();
            setChoice(null);
            setConfirmed(false);
          }}
        >
          结束本次核对
        </button>
      </div>
    );
  const selected = frozen ?? current;
  const canSubmit =
    !action.busy &&
    !!candidates.page &&
    !!selected &&
    current?.status !== "retired" &&
    (!!frozen || (confirmed && !action.target));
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
            setChoice(null);
            setConfirmed(false);
            props.onChanged();
          },
          { kind: "link", component: selected },
        );
      }}
    >
      <h3>关联组件</h3>
      {candidates.error && (
        <button type="button" disabled={action.busy} onClick={candidates.retry}>
          重试本页候选组件
        </button>
      )}
      <fieldset disabled={!!action.target}>
        {!candidates.error && <PageControls page={candidates} />}
        {candidates.error ? (
          <p role="alert">{candidates.error}</p>
        ) : !candidates.page ? (
          <p role="status">正在加载候选组件…</p>
        ) : candidates.page.items.length === 0 ? (
          <p>暂无组件，请先从工作台创建软件组件。</p>
        ) : (
          <Field label="选择组件">
            <select
              value={current?.id ?? ""}
              onChange={(e) => {
                setChoice(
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
                  {componentLabel(c)} · {c.status}
                </option>
              ))}
            </select>
          </Field>
        )}
        {selected ? (
          <>
            <p>
              将事项「
              {ticketLabel(props.ticketTitle, props.ticketID, props.projectID)}
              」关联到组件「{componentLabel(selected)}」。
            </p>
            <label>
              <input
                type="checkbox"
                checked={!!frozen || confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              确认关联这两个对象
            </label>
          </>
        ) : null}
      </fieldset>
      {frozen && action.uncertain ? (
        <p>结果尚未确认，已保留原请求。请重试以确认结果。</p>
      ) : null}
      <button type="submit" disabled={!canSubmit}>
        {frozen && action.uncertain ? "重试原关联请求" : "确认关联组件"}
      </button>
      <Feedback {...action} />
    </form>
  );
}
function UnlinkComponent(
  props: Context & {
    client: TicketComponentClient;
    action: TicketComponentAction;
    ticketID: string;
    ticketTitle: string;
    projectID: string;
    component: DeliveryObject;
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
  const [confirmed, setConfirmed] = useState(false);
  const { action, onCancel } = props;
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
  const sameLink = currentLink?.linkID === props.linkID;
  // A filtered or replaced row can never restore an unsubmitted confirmation.
  useLayoutEffect(() => {
    if (
      pageReady &&
      (currentLink?.canUnlink === false || (!action.target && !sameLink))
    )
      onCancel();
  }, [pageReady, action.target, sameLink, currentLink, onCancel]);
  // An absent row cannot confirm a new unlink, but may already have been removed by this request.
  const needsTicketCheck = !!ticketPage && !currentLink && !!action.target;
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
  if (!action.uncertain && !sameLink) return null;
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
        if ((!confirmed && !action.uncertain) || action.busy) return;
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
          { kind: "unlink", linkID: props.linkID, component: props.component },
        );
      }}
    >
      <p>
        解除事项「
        {ticketLabel(props.ticketTitle, props.ticketID, props.projectID)}
        」与组件「{componentLabel(props.component)}
        」的这一条关联。两端对象和历史记录会保留。
      </p>
      <label>
        <input
          type="checkbox"
          checked={!!action.target || confirmed}
          disabled={action.busy || action.uncertain}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        确认解除这一条关联
      </label>
      <button
        type="submit"
        disabled={action.busy || (!confirmed && !action.uncertain)}
      >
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
    component: DeliveryObject;
    refreshKey?: number;
    onUnavailable: () => void;
  },
) {
  const {
      workspaceID,
      component: { id: componentID },
      onSessionExpired,
      onUnavailable,
    } = props,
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
  const action = useAction<TicketComponentTarget>(
    onSessionExpired,
    closeAndRefresh,
    closeAndRefresh,
  );
  const { clear } = action;
  const revokeTicket = useCallback(() => {
    clear();
    closeAndRefresh();
  }, [clear, closeAndRefresh]);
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
                {ticketLabel(
                  link.target.title,
                  link.target.id,
                  link.target.projectID,
                )}
              </a>
              <span> · {ticketStatusLabels[link.target.status]} </span>
              {link.canUnlink ? (
                <button
                  type="button"
                  aria-label={`解除事项关联 ${ticketLabel(link.target.title, link.target.id, link.target.projectID)}`}
                  disabled={!!action.target}
                  onClick={() => {
                    clear();
                    setRemoving(link);
                  }}
                >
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
          action={action}
          client={client}
          ticketID={removing.target.id}
          ticketTitle={currentLink?.target.title ?? removing.target.title}
          projectID={removing.target.projectID}
          linkID={removing.linkID}
          pageReady={!!page.page}
          currentLink={currentLink}
          reverseList={{ page: page.page, retry: page.retry }}
          onCancel={() => {
            clear();
            setRemoving(null);
          }}
          onChanged={closeAndRefresh}
          onUnavailable={revokeTicket}
        />
      ) : null}
    </section>
  );
}
