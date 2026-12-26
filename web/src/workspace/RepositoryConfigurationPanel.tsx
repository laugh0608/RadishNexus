import { componentPagePath } from "../collaboration/ticket-component-api";
import { repositoryPagePath } from "./repository-ci-runs-api";
import { RepositoryCIRuns } from "./RepositoryCIRuns";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  type FormEvent,
} from "react";
import { AuthRequestError } from "../auth/api";
import { useAction, usePage, useDetailRefresh } from "./configuration-hooks";
import {
  Field,
  Feedback,
  PageControls,
  PageReadError,
} from "./configuration-ui";
import type { DeliveryObject } from "./delivery-configuration-api";
import {
  repositoryConfigurationClient,
  type RepositoryConfigurationClient,
  type RepositoryObject,
  type RepositoryAssociation,
} from "./repository-configuration-api";

export interface RepositoryContext {
  workspaceID: string;
  workspaceName: string;
  isOwner: boolean;
  onSessionExpired: () => void;
  repositoryClient?: RepositoryConfigurationClient;
}

function repositoryLabel(r: RepositoryObject) {
  return [r.name, r.provider, r.providerOrigin, r.externalID].join(" · ");
}
function componentLabel(c: DeliveryObject) {
  return [c.name, c.key].join(" · ");
}

// A relationship can outlive the user's permission to remove it. Forget
// the choice, including its confirmation, even if the link ID stays the same.
function useRepositoryAccess<T>(
  isOwner: boolean,
  items: readonly RepositoryAssociation<T>[] | undefined,
  refreshDetail: () => void,
) {
  const [removing, setRemoving] = useState<RepositoryAssociation<T> | null>(
    null,
  );
  const [refused, setRefused] = useState(false);
  const onWriteDenied = () => {
    setRefused(true);
    refreshDetail();
  };
  const canManage =
    isOwner && !refused && !items?.some((item) => !item.canUnlink);
  if (!canManage && removing) setRemoving(null);
  const currentLink = items?.find((item) => item.id === removing?.id);
  return {
    canManage,
    refused,
    onWriteDenied,
    removing,
    setRemoving,
    currentLink,
  };
}

export function RepositoryBrowser(
  props: RepositoryContext & {
    navigate?: (path: string) => void;
  },
) {
  const {
    workspaceID,
    onSessionExpired,
    navigate = (path: string) => window.location.assign(path),
  } = props;
  const client = props.repositoryClient ?? repositoryConfigurationClient;
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      client.list(workspaceID, after, signal),
    [client, workspaceID],
  );
  const page = usePage(load, onSessionExpired, { refreshOnRestore: true });
  const [creating, setCreating] = useState(false);
  const refresh = page.refresh;
  const unavailable = useCallback(() => {
    setCreating(false);
    refresh();
  }, [refresh]);
  return (
    <section aria-label="代码库映射">
      <h3>代码库映射</h3>
      <p>工作区：{props.workspaceName}。映射信息对当前工作区的活跃成员可见。</p>
      <PageControls page={page} />
      {page.error ? (
        <p role="alert">{page.error}</p>
      ) : !page.page ? (
        <p role="status">正在加载代码库…</p>
      ) : page.page.items.length === 0 ? (
        <p>尚未建立代码库映射。</p>
      ) : (
        <ul className="configuration-members">
          {page.page.items.map((r) => (
            <li key={r.id}>
              <a href={repositoryPagePath(workspaceID, r.id)}>
                {repositoryLabel(r)}
              </a>
            </li>
          ))}
        </ul>
      )}
      {props.isOwner && !page.error ? (
        <button type="button" onClick={() => setCreating(!creating)}>
          {creating ? "关闭代码库表单" : "创建 Repository"}
        </button>
      ) : null}
      {creating && !page.error ? (
        <CreateRepository
          {...props}
          client={client}
          onUnavailable={unavailable}
          onCreated={(r) => {
            navigate(repositoryPagePath(workspaceID, r.id));
          }}
        />
      ) : null}
    </section>
  );
}

function CreateRepository(
  props: RepositoryContext & {
    client: RepositoryConfigurationClient;
    onUnavailable: () => void;
    onCreated: (r: RepositoryObject) => void;
  },
) {
  const action = useAction(props.onSessionExpired, props.onUnavailable);
  const [values, setValues] = useState({
    name: "",
    provider: "",
    provider_origin: "",
    external_id: "",
    web_url: "",
    default_branch: "",
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void action.run(
      "repository.create",
      values,
      (body) => props.client.create(props.workspaceID, body),
      props.onCreated,
    );
  };
  return (
    <form
      className="configuration-panel"
      aria-label="创建代码库映射"
      onSubmit={submit}
    >
      <h4>创建代码库映射</h4>
      <p>
        请核对外部仓库的稳定 ID
        和地址。创建后本批暂不支持修改映射信息；不会验证连接或授予外部代码访问权。
      </p>
      <fieldset disabled={action.busy || action.uncertain}>
        <Field label="代码库名称">
          <input
            required
            maxLength={120}
            value={values.name}
            onChange={(e) => setValues({ ...values, name: e.target.value })}
          />
        </Field>
        <Field label="代码托管服务">
          <select
            required
            value={values.provider}
            onChange={(e) => setValues({ ...values, provider: e.target.value })}
          >
            <option value="">请选择</option>
            <option value="github">GitHub</option>
            <option value="gitlab">GitLab</option>
            <option value="gitea">Gitea</option>
          </select>
        </Field>
        <Field label="服务地址（HTTPS origin）">
          <input
            required
            type="url"
            maxLength={512}
            placeholder="https://git.example.test"
            value={values.provider_origin}
            onChange={(e) =>
              setValues({ ...values, provider_origin: e.target.value })
            }
          />
        </Field>
        <p>
          服务地址只含主机和可选端口。同一地址下以不同路径区分的多个独立实例暂不支持。
        </p>
        <Field label="外部稳定 ID">
          <input
            required
            maxLength={255}
            value={values.external_id}
            onChange={(e) =>
              setValues({ ...values, external_id: e.target.value })
            }
          />
        </Field>
        <Field label="仓库浏览地址">
          <input
            required
            type="url"
            maxLength={2048}
            value={values.web_url}
            onChange={(e) => setValues({ ...values, web_url: e.target.value })}
          />
        </Field>
        <Field label="默认分支">
          <input
            required
            maxLength={255}
            value={values.default_branch}
            onChange={(e) =>
              setValues({ ...values, default_branch: e.target.value })
            }
          />
        </Field>
      </fieldset>
      {action.uncertain ? (
        <p>结果尚未确认，输入已保留。请重试原请求以确认结果。</p>
      ) : null}
      <button type="submit" disabled={action.busy}>
        {action.uncertain ? "重试原创建请求" : "创建映射"}
      </button>
      <Feedback {...action} />
    </form>
  );
}

export function RepositoryDetail(
  props: RepositoryContext & {
    id: string;
    client: RepositoryConfigurationClient;
    onUnavailable: () => void;
  },
) {
  const { workspaceID, id, client, onSessionExpired, onUnavailable } = props;
  const { revision, refresh, suspended } = useDetailRefresh(true);
  const [state, setState] = useState<{
    value?: RepositoryObject;
    error?: string;
    revision: number;
  }>({ revision: -1 });
  useEffect(() => {
    if (suspended) return;
    const controller = new AbortController();
    void client.read(workspaceID, id, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setState({ value, revision });
      },
      (e) => {
        if (controller.signal.aborted) return;
        if (e instanceof AuthRequestError && e.status === 401) {
          // Do not retain protected repository fields while the Session is
          // being cleared by the shell.
          setState({ revision });
          onSessionExpired();
        } else if (
          e instanceof AuthRequestError &&
          (e.status === 403 || e.status === 404)
        )
          onUnavailable();
        else
          setState((previous) => ({
            value: previous.value,
            error: e instanceof Error ? e.message : "无法读取代码库。",
            revision,
          }));
      },
    );
    return () => controller.abort();
  }, [
    workspaceID,
    id,
    client,
    revision,
    suspended,
    onSessionExpired,
    onUnavailable,
  ]);
  const value = state.value;
  const checking = suspended || state.revision !== revision;
  return (
    <section className="configuration-panel" aria-label="代码库详情">
      <button type="button" onClick={refresh}>
        刷新代码库详情
      </button>
      {(checking || !value || state.error) && (
        <p role={!checking && state.error ? "alert" : "status"}>
          {!checking && state.error ? state.error : "正在读取代码库…"}
        </p>
      )}
      {value && (
        <div hidden={checking || !!state.error}>
          <h4>{value.name}</h4>
          <p>
            {value.provider} · {value.providerOrigin} · {value.externalID}
          </p>
          <p>默认分支：{value.defaultBranch}（人工登记）</p>
          <a
            href={value.webURL}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            打开外部仓库 ↗
          </a>
          <RepositoryComponents
            {...props}
            repository={value}
            refreshDetail={refresh}
            refreshKey={revision}
          />
          <RepositoryCIRuns
            workspaceID={workspaceID}
            repositoryID={value.id}
            refreshKey={revision}
            onUnavailable={onUnavailable}
            onSessionExpired={onSessionExpired}
          />
        </div>
      )}
    </section>
  );
}

function RepositoryComponents(
  props: RepositoryContext & {
    repository: RepositoryObject;
    refreshDetail: () => void;
    refreshKey: number;
    client: RepositoryConfigurationClient;
    onUnavailable: () => void;
  },
) {
  const { client, workspaceID, repository, onSessionExpired } = props;
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      client.repositoryComponents(workspaceID, repository.id, after, signal),
    [client, workspaceID, repository.id],
  );
  const page = usePage(load, onSessionExpired, {
    onUnavailable: props.onUnavailable,
    refreshKey: props.refreshKey,
  });
  const {
    canManage,
    refused,
    onWriteDenied,
    removing,
    setRemoving,
    currentLink,
  } = useRepositoryAccess(props.isOwner, page.page?.items, props.refreshDetail);
  return (
    <section aria-label="使用此仓库的组件">
      <h5>使用此仓库的组件</h5>
      {refused && (
        <p role="status">
          修改关联被拒绝。当前仅可查看，重新进入页面可核对最新权限。
        </p>
      )}
      {!page.error && <PageControls page={page} />}
      {page.error ? (
        <PageReadError
          message={page.error}
          retryLabel="重试本页关联组件"
          onRetry={page.retry}
          onReturnToFirstPage={page.hasPrevious ? page.refresh : undefined}
        />
      ) : !page.page ? (
        <p role="status">正在读取关联…</p>
      ) : page.page.items.length === 0 ? (
        <p>尚未关联组件。可从组件详情选择此仓库。</p>
      ) : (
        <ul className="configuration-members">
          {page.page.items.map((link) => (
            <li key={link.linkID}>
              <a
                id={link.linkID}
                href={componentPagePath(workspaceID, link.target.id)}
              >
                {componentLabel(link.target)}
              </a>
              {canManage && link.canUnlink ? (
                <button
                  type="button"
                  aria-describedby={link.linkID}
                  disabled={!!removing}
                  onClick={() => setRemoving(link)}
                >
                  解除关联
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {removing ? (
        <UnlinkRepository
          {...props}
          key={removing.linkID}
          componentID={removing.target.id}
          componentName={componentLabel(removing.target)}
          repositoryName={repositoryLabel(repository)}
          linkID={removing.linkID}
          onWriteDenied={onWriteDenied}
          pageReady={!!page.page}
          currentLink={currentLink}
          onCancel={() => setRemoving(null)}
          onChanged={() => {
            setRemoving(null);
            page.refresh();
          }}
        />
      ) : null}
    </section>
  );
}

export function ComponentRepositories(
  props: RepositoryContext & {
    component: DeliveryObject;
    onUnavailable: () => void;
    refreshDetail?: () => void;
    refreshKey?: number;
  },
) {
  const client = props.repositoryClient ?? repositoryConfigurationClient;
  const { workspaceID, component, onSessionExpired } = props;
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      client.componentRepositories(workspaceID, component.id, after, signal),
    [client, workspaceID, component.id],
  );
  const page = usePage(load, onSessionExpired, {
    onUnavailable: props.onUnavailable,
    refreshOnRestore: true,
    refreshKey: props.refreshKey,
  });
  const {
    canManage,
    refused,
    onWriteDenied,
    removing,
    setRemoving,
    currentLink,
  } = useRepositoryAccess(
    props.isOwner,
    page.page?.items,
    props.refreshDetail ?? page.refresh,
  );
  return (
    <section aria-label="组件代码库">
      <h5>关联代码库</h5>
      {refused && (
        <p role="status">
          修改关联被拒绝。当前仅可查看，重新进入页面可核对最新权限。
        </p>
      )}
      {!page.error && <PageControls page={page} />}
      {page.error ? (
        <PageReadError
          message={page.error}
          retryLabel="重试本页关联代码库"
          onRetry={page.retry}
          onReturnToFirstPage={page.hasPrevious ? page.refresh : undefined}
        />
      ) : !page.page ? (
        <p role="status">正在读取关联…</p>
      ) : (
        <>
          {page.page.items.length === 0 ? (
            <p>此组件尚未关联代码库。</p>
          ) : (
            <ul className="configuration-members">
              {page.page.items.map((link) => (
                <li key={link.linkID}>
                  <a
                    id={link.linkID}
                    href={repositoryPagePath(workspaceID, link.target.id)}
                  >
                    {repositoryLabel(link.target)}
                  </a>
                  {canManage && link.canUnlink ? (
                    <button
                      type="button"
                      aria-describedby={link.linkID}
                      disabled={!!removing}
                      onClick={() => setRemoving(link)}
                    >
                      解除关联
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {canManage && component.canLinkRepository ? (
        <LinkRepository
          {...props}
          client={client}
          onWriteDenied={onWriteDenied}
          pageReady={!!page.page}
          onChanged={page.refresh}
        />
      ) : !page.error ? (
        <p>新关联由工作区 owner 为 active 组件配置。</p>
      ) : null}
      {removing ? (
        <UnlinkRepository
          {...props}
          key={removing.linkID}
          client={client}
          componentID={component.id}
          componentName={componentLabel(component)}
          repositoryName={repositoryLabel(removing.target)}
          linkID={removing.linkID}
          onWriteDenied={onWriteDenied}
          pageReady={!!page.page}
          currentLink={currentLink}
          onCancel={() => setRemoving(null)}
          onChanged={() => {
            setRemoving(null);
            page.refresh();
          }}
        />
      ) : null}
    </section>
  );
}

function LinkRepository(
  props: RepositoryContext & {
    component: DeliveryObject;
    refreshKey?: number;
    client: RepositoryConfigurationClient;
    onWriteDenied: () => void;
    pageReady: boolean;
    onChanged: () => void;
    onUnavailable: () => void;
  },
) {
  const { client, workspaceID, onSessionExpired } = props;
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      client.list(workspaceID, after, signal),
    [client, workspaceID],
  );
  const candidates = usePage(load, onSessionExpired, {
    onUnavailable: props.onUnavailable,
    refreshOnRestore: true,
    refreshKey: props.refreshKey,
  });
  const [selected, setSelected] = useState<RepositoryObject | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const action = useAction(
    onSessionExpired,
    props.onUnavailable,
    props.onWriteDenied,
  );
  const current = candidates.page?.items.find((r) => r.id === selected?.id);
  if (
    candidates.page &&
    selected &&
    !current &&
    !action.busy &&
    !action.uncertain
  ) {
    setSelected(null);
    setConfirmed(false);
  }
  const canSubmit =
    !action.busy &&
    props.pageReady &&
    confirmed &&
    selected !== null &&
    !!candidates.page &&
    (action.uncertain || !!current);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    void action.run(
      `component.repository.link:${props.component.id}`,
      { repository_id: selected.id, confirmed: true },
      (body) => client.link(workspaceID, props.component.id, body),
      () => {
        setSelected(null);
        setConfirmed(false);
        props.onChanged();
      },
    );
  };
  if (!props.pageReady) return null;
  return (
    <form
      className="configuration-panel"
      aria-label="关联已有代码库"
      onSubmit={submit}
    >
      <h5>关联已有代码库</h5>
      {candidates.error && (
        <button type="button" disabled={action.busy} onClick={candidates.retry}>
          重试本页候选仓库
        </button>
      )}
      <fieldset disabled={action.busy || action.uncertain}>
        {!candidates.error && <PageControls page={candidates} />}
        {candidates.error ? (
          <p role="alert">{candidates.error}</p>
        ) : !candidates.page ? (
          <p role="status">正在加载候选仓库…</p>
        ) : candidates.page.items.length === 0 ? (
          <p>暂无候选仓库，请先在代码库配置中创建映射。</p>
        ) : (
          <Field label="选择代码库">
            <select
              value={current?.id ?? ""}
              onChange={(e) => {
                setSelected(
                  candidates.page?.items.find((r) => r.id === e.target.value) ??
                    null,
                );
                setConfirmed(false);
              }}
            >
              <option value="">请选择</option>
              {candidates.page.items.map((r) => (
                <option key={r.id} value={r.id}>
                  {repositoryLabel(r)}
                </option>
              ))}
            </select>
          </Field>
        )}
        {selected ? (
          <>
            <p>
              将「{componentLabel(props.component)}」关联到「
              {repositoryLabel(selected)}
              」。这只登记代码库关系，不创建构建或部署。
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
      {action.uncertain ? <p>结果尚未确认，请重试原关联请求。</p> : null}
      <button type="submit" disabled={!canSubmit}>
        {action.uncertain ? "重试原关联请求" : "确认关联"}
      </button>
      <Feedback {...action} />
    </form>
  );
}

function UnlinkRepository(
  props: RepositoryContext & {
    client: RepositoryConfigurationClient;
    componentID: string;
    componentName: string;
    repositoryName: string;
    linkID: string;
    onWriteDenied: () => void;
    pageReady: boolean;
    currentLink?: { linkID: string; canUnlink: boolean };
    onChanged: () => void;
    onCancel: () => void;
    onUnavailable: () => void;
  },
) {
  const [confirmed, setConfirmed] = useState(false);
  const action = useAction(
    props.onSessionExpired,
    props.onUnavailable,
    props.onWriteDenied,
  );
  // A new confirmation needs the current link. An uncertain retry keeps its original link ID.
  const canConfirm =
    props.currentLink?.canUnlink === true &&
    props.currentLink.linkID === props.linkID;
  const canRetry = props.currentLink?.canUnlink !== false;
  const { pageReady, onCancel } = props;
  // Release a replaced selection before its new row becomes interactive.
  useLayoutEffect(() => {
    if (pageReady && !action.busy && !action.uncertain && !canConfirm)
      onCancel();
  }, [pageReady, onCancel, action.busy, action.uncertain, canConfirm]);
  if (!props.pageReady || !(action.uncertain ? canRetry : canConfirm))
    return null;
  return (
    <form
      aria-label={`解除 ${props.componentName} 与 ${props.repositoryName} 的关联`}
      onSubmit={(e) => {
        e.preventDefault();
        if (!confirmed) return;
        void action.run(
          `component.repository.unlink:${props.componentID}:${props.linkID}`,
          { confirmed: true },
          (body) =>
            props.client.unlink(
              props.workspaceID,
              props.componentID,
              props.linkID,
              body,
            ),
          () => {
            setConfirmed(false);
            props.onChanged();
          },
        );
      }}
    >
      <p>
        解除「{props.componentName}」与「{props.repositoryName}
        」的当前关联。两端对象和历史来源会保留，可重新建立关联。
      </p>
      <label>
        <input
          type="checkbox"
          disabled={action.busy || action.uncertain}
          checked={confirmed}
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
