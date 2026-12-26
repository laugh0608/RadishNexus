import { useCallback, useState } from "react";
import { useDetailRefresh, usePage } from "../workspace/configuration-hooks";
import { PageReadError } from "../workspace/configuration-ui";
import { DocumentIdentity } from "./DocumentIdentity";
import {
  readDocumentProject,
  documentClient,
  documentPath,
  type DocumentClient,
} from "./api";

interface Props {
  workspaceID: string;
  projectID: string;
  client?: DocumentClient;
  onSessionExpired: () => void;
}

export function DocumentList(props: Props) {
  const { revision, refresh, suspended } = useDetailRefresh(true);
  const [deniedRevision, setDeniedRevision] = useState<number>();
  const deny = useCallback(() => setDeniedRevision(revision), [revision]);
  return (
    <main className="document-layout document-list">
      <nav aria-label="文档位置">
        <a href="/">工作区</a>
      </nav>
      <h1>项目文档</h1>
      <p>从 Ticket 创建设计文档，在这里查找与继续编辑。</p>
      <button type="button" onClick={refresh}>
        刷新文档列表
      </button>
      {suspended ? null : deniedRevision === revision ? (
        <p role="alert">当前无法读取此项目的文档列表。</p>
      ) : (
        <DocumentListResults key={revision} {...props} onUnavailable={deny} />
      )}
    </main>
  );
}

function DocumentListResults({
  workspaceID,
  projectID,
  client = documentClient,
  onSessionExpired,
  onUnavailable,
}: Props & { onUnavailable: () => void }) {
  const load = useCallback(
    async (after: string | undefined, signal: AbortSignal) => {
      const page = await client.list(workspaceID, projectID, after, signal);
      const project = await readDocumentProject(workspaceID, projectID, signal);
      return { project, items: page.items, nextCursor: page.next_cursor };
    },
    [client, workspaceID, projectID],
  );
  const {
    page,
    error,
    refresh,
    retry,
    previous,
    next,
    hasPrevious,
    pageNumber,
  } = usePage(load, onSessionExpired, { refreshOnFocus: false, onUnavailable });
  return (
    <>
      {page && <DocumentIdentity project={page.project} />}
      {error ? (
        <PageReadError
          message={error}
          retryLabel="重试本页"
          onRetry={retry}
          onReturnToFirstPage={hasPrevious ? refresh : undefined}
        />
      ) : !page ? (
        <p role="status">正在加载文档…</p>
      ) : page.items.length === 0 ? (
        <p>
          {hasPrevious ? "本页没有可访问的文档。" : "当前没有可访问的文档。"}
        </p>
      ) : (
        <ul>
          {page.items.map((item) => (
            <li key={item.ref.id}>
              <a href={documentPath(workspaceID, item.ref.id)}>
                <span>{item.title}</span> <code>{item.ref.id}</code>
              </a>{" "}
              · 版本 {item.revision} ·{" "}
              <time dateTime={item.updated_at}>
                {new Date(item.updated_at).toLocaleString()}
              </time>
            </li>
          ))}
        </ul>
      )}
      <nav aria-label="文档分页" className="discovery-pagination">
        <button
          type="button"
          disabled={!page || !hasPrevious}
          onClick={previous}
        >
          上一页文档
        </button>
        <span aria-live="polite">第 {pageNumber} 页</span>
        <button type="button" disabled={!page?.nextCursor} onClick={next}>
          下一页文档
        </button>
      </nav>
    </>
  );
}
