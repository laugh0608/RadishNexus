import { ContextSourceNotice } from "../ContextSourceNotice";
import { projectDecisionsPath } from "./project-decisions-api";
import { documentsPath } from "../document/api";
import { projectTicketsPath } from "./project-tickets-api";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AuthRequestError } from "../auth/api";
import { channelPagePath } from "../channel/api";
import type {
  DiscoveredProject,
  DiscoveryClient,
  DiscoveryItem,
  DiscoveryPage,
} from "./api";
import { ConfigurationLauncher } from "./ConfigurationPanel";
import { PageReadError } from "./configuration-ui";

type PageState<T extends DiscoveryItem> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; page: DiscoveryPage<T> };

export function ProjectBrowser({
  workspaceID,
  userID,
  initialProject,
  client,
  navigate,
  onSessionExpired,
  onWorkspaceUnavailable,
}: {
  workspaceID: string;
  userID: string;
  initialProject?: DiscoveredProject;
  client: DiscoveryClient;
  navigate: (path: string) => void;
  onSessionExpired: () => void;
  onWorkspaceUnavailable: () => void;
}) {
  const [selected, setSelected] = useState<DiscoveredProject | null>(
    initialProject ?? null,
  );
  const [generation, setGeneration] = useState(0);
  const clearSelection = useCallback(() => setSelected(null), []);
  const refresh = useCallback(() => {
    clearSelection();
    setGeneration((value) => value + 1);
  }, [clearSelection]);
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const onRestore = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", onRestore);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", onRestore);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);
  const loadProjects = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      client.projects(workspaceID, after, signal),
    [client, workspaceID],
  );

  return (
    <section className="project-browser" aria-label="项目与频道">
      <div className="discovery-heading">
        <div>
          <h2>项目与频道</h2>
          <p>选择项目，继续你的讨论与协作。</p>
        </div>
        <button type="button" onClick={refresh}>
          刷新项目列表
        </button>
      </div>
      <div className="discovery-columns" key={generation}>
        <DiscoveryList
          label="项目"
          load={loadProjects}
          onSessionExpired={onSessionExpired}
          onPageChange={clearSelection}
          onUnavailable={onWorkspaceUnavailable}
          renderItem={(item) => (
            <button
              type="button"
              aria-pressed={selected?.id === item.id}
              onClick={() => setSelected(item)}
            >
              <strong>
                {item.title} <span>· {item.key}</span>
              </strong>
              {item.status === "archived" ? (
                <span className="discovery-status">已归档</span>
              ) : null}
            </button>
          )}
        />
        {selected === null ? (
          <div className="discovery-placeholder">
            选择一个项目，查看可访问的频道。
          </div>
        ) : (
          <div>
            <ContextSourceNotice
              workspaceID={workspaceID}
              entityType="project"
              entityID={selected.id}
              onSessionExpired={onSessionExpired}
              onUnavailable={refresh}
            />
            <ConfigurationLauncher
              key={`config:${selected.id}`}
              workspaceID={workspaceID}
              userID={userID}
              kind="project"
              id={selected.id}
              onUnavailable={refresh}
              onSessionExpired={onSessionExpired}
              navigate={navigate}
            />
            <nav className="configuration-actions" aria-label="项目内容">
              <a href={documentsPath(workspaceID, selected.id)}>查看项目文档</a>
              <a href={projectTicketsPath(workspaceID, selected.id)}>
                查看项目工单
              </a>
              <a href={projectDecisionsPath(workspaceID, selected.id)}>
                查看项目决策
              </a>
            </nav>
            <ProjectChannels
              key={selected.id}
              workspaceID={workspaceID}
              userID={userID}
              project={selected}
              onUnavailable={refresh}
              client={client}
              navigate={navigate}
              onSessionExpired={onSessionExpired}
            />
          </div>
        )}
      </div>
    </section>
  );
}

function ProjectChannels({
  workspaceID,
  userID,
  project,
  client,
  navigate,
  onSessionExpired,
  onUnavailable,
}: {
  workspaceID: string;
  userID: string;
  project: DiscoveredProject;
  client: DiscoveryClient;
  navigate: (path: string) => void;
  onSessionExpired: () => void;
  onUnavailable: () => void;
}) {
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      client.channels(workspaceID, project.id, after, signal),
    [client, project.id, workspaceID],
  );
  return (
    <DiscoveryList
      label={`${project.title} · ${project.key} 的频道`}
      load={load}
      onSessionExpired={onSessionExpired}
      onUnavailable={onUnavailable}
      renderItem={(item) => (
        <div>
          <button
            type="button"
            onClick={() => {
              const path = channelPagePath(workspaceID, item.id);
              if (path !== null) navigate(path);
            }}
          >
            <strong>{item.title}</strong>
            {item.status === "archived" || project.status === "archived" ? (
              <span className="discovery-status">已归档 · 可浏览</span>
            ) : (
              <span>打开频道 →</span>
            )}
          </button>
          <ConfigurationLauncher
            workspaceID={workspaceID}
            userID={userID}
            kind="channel"
            id={item.id}
            onSessionExpired={onSessionExpired}
            navigate={navigate}
          />
        </div>
      )}
    />
  );
}

function DiscoveryList<T extends DiscoveryItem>({
  label,
  load,
  onSessionExpired,
  onPageChange,
  onUnavailable,
  renderItem,
}: {
  label: string;
  load: (
    after: string | undefined,
    signal: AbortSignal,
  ) => Promise<DiscoveryPage<T>>;
  onSessionExpired: () => void;
  onPageChange?: () => void;
  onUnavailable: () => void;
  renderItem: (item: T) => ReactNode;
}) {
  const [state, setState] = useState<PageState<T>>({ status: "loading" });
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [revision, setRevision] = useState(0);
  const activeRequest = useRef<AbortController | null>(null);
  const cursor = cursors[cursors.length - 1];
  const listName = label === "项目" ? "项目" : "频道";
  useEffect(() => {
    const controller = new AbortController();
    activeRequest.current = controller;
    void load(cursor, controller.signal).then(
      (page) => {
        if (!controller.signal.aborted) setState({ status: "ready", page });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof AuthRequestError && error.status === 401) {
          setState({ status: "loading" });
          onPageChange?.();
          onSessionExpired();
          return;
        }
        const unavailable =
          error instanceof AuthRequestError &&
          (error.status === 403 || error.status === 404);
        if (unavailable) {
          onUnavailable();
          return;
        }
        setState({
          status: "error",
          message:
            error instanceof AuthRequestError
              ? error.userMessage
              : "内容加载失败，请稍后重试。",
        });
      },
    );
    return () => controller.abort();
  }, [cursor, load, onPageChange, onSessionExpired, onUnavailable, revision]);
  const changePage = (next: (string | undefined)[]) => {
    activeRequest.current?.abort();
    setState({ status: "loading" });
    onPageChange?.();
    setCursors(next);
    setRevision((value) => value + 1);
  };
  const firstPage = () => changePage([undefined]);
  return (
    <section className="discovery-list" aria-label={label}>
      <h3>{label}</h3>
      {state.status === "loading" ? (
        <p role="status">正在加载{label}…</p>
      ) : state.status === "error" ? (
        <PageReadError
          message={state.message}
          retryLabel={`重试本页${listName}`}
          onRetry={() => changePage(cursors)}
          onReturnToFirstPage={cursors.length > 1 ? firstPage : undefined}
        />
      ) : (
        <>
          {state.page.items.length === 0 ? (
            <p className="discovery-empty">当前没有可访问的{listName}。</p>
          ) : (
            <ul>
              {state.page.items.map((item) => (
                <li key={item.id}>{renderItem(item)}</li>
              ))}
            </ul>
          )}
          <div className="discovery-pagination">
            <button
              type="button"
              disabled={cursors.length === 1}
              onClick={() => changePage(cursors.slice(0, -1))}
            >
              上一页{listName}
            </button>
            <span>第 {cursors.length} 页</span>
            <button
              type="button"
              disabled={state.page.nextCursor === null}
              onClick={() => {
                if (state.page.nextCursor !== null)
                  changePage([...cursors, state.page.nextCursor]);
              }}
            >
              下一页{listName}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
