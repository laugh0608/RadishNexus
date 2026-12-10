import { useCallback, useState } from "react";
import { AuthRequestError } from "../auth/api";
import { PageReadError } from "../workspace/configuration-ui";
import { projectTicketsClient } from "../workspace/project-tickets-api";
import { TicketTitleSearch } from "../workspace/TicketTitleSearch";
import { executionClient } from "./execution-api";
import { useExecutionRead } from "./useExecutionRead";

type CandidateQuery = { q?: string; after?: string; recheckThread?: boolean };

export function ProjectTicketPicker({
  workspace,
  project,
  thread,
  onSessionExpired,
  onUnavailable,
  onConfirm,
}: {
  workspace: string;
  project: string;
  thread: string;
  onSessionExpired: () => void;
  onUnavailable: () => void;
  onConfirm: (ticket: { id: string; title: string }) => void;
}) {
  const [draft, setDraft] = useState("");
  const [page, setPage] = useState<CandidateQuery>({});
  const [selectedID, setSelectedID] = useState<string>();
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (page.recheckThread) {
        const source = await executionClient.list(
          workspace,
          { kind: "thread", id: thread },
          undefined,
          signal,
        );
        signal.throwIfAborted();
        if (!source.canWrite) {
          throw new AuthRequestError("当前讨论无法关联工单。", { status: 403 });
        }
      }
      return projectTicketsClient.tickets(
        workspace,
        project,
        page.after,
        signal,
        {
          q: page.q,
        },
      );
    },
    [workspace, project, thread, page],
  );
  const { data, error } = useExecutionRead(
    load,
    onSessionExpired,
    true,
    (status) => {
      setSelectedID(undefined);
      if (status !== 401) onUnavailable();
    },
  );
  const changePage = (next: CandidateQuery) => {
    setSelectedID(undefined);
    setPage(next);
  };
  const selected = data?.items.find((ticket) => ticket.id === selectedID);
  return (
    <>
      <TicketTitleSearch
        value={draft}
        onChange={(value) => {
          setSelectedID(undefined);
          setDraft(value);
        }}
        onSearch={(q) => changePage({ q })}
      />
      {draft.trim() !== (page.q ?? "") ? (
        <p>提交查找后可选择工单。</p>
      ) : error ? (
        <PageReadError
          message={error}
          retryLabel="重试本页项目工单"
          onRetry={() => changePage({ ...page, recheckThread: true })}
          onReturnToFirstPage={
            page.after
              ? () => changePage({ q: page.q, recheckThread: true })
              : undefined
          }
        />
      ) : data ? (
        <>
          {data.items.length === 0 && (
            <p role="status">
              {page.q ? "没有匹配标题的工单。" : "当前没有可选的项目工单。"}
            </p>
          )}
          <ul>
            {data.items.map((ticket) => (
              <li key={ticket.id}>
                <button type="button" onClick={() => setSelectedID(ticket.id)}>
                  {ticket.title}
                </button>
              </li>
            ))}
          </ul>
          {data.nextCursor && (
            <button
              type="button"
              onClick={() => changePage({ q: page.q, after: data.nextCursor! })}
            >
              下一页项目工单
            </button>
          )}
          {page.after && (
            <button type="button" onClick={() => changePage({ q: page.q })}>
              返回项目工单首页
            </button>
          )}
          {selected && (
            <div>
              <p>确认关联“{selected.title}”？</p>
              <button type="button" onClick={() => onConfirm(selected)}>
                确认关联工单
              </button>
              <button type="button" onClick={() => setSelectedID(undefined)}>
                返回
              </button>
            </div>
          )}
        </>
      ) : (
        <p role="status">正在读取项目工单…</p>
      )}
    </>
  );
}
