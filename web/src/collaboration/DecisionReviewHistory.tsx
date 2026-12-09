import { useCallback } from "react";
import { usePage } from "../workspace/configuration-hooks";
import {
  CollaborationRequestError,
  collaborationPagePath,
  type CollaborationClient,
  type DecisionReview,
  type ReviewConclusion,
} from "./api";

const conclusionLabels: Record<ReviewConclusion, string> = {
  still_applicable: "仍适用",
  reconsider: "需重新评估",
};

export function DecisionReviewHistory({
  workspaceID,
  decisionID,
  client,
  onUnavailable,
  onSessionExpired,
}: {
  workspaceID: string;
  decisionID: string;
  client: CollaborationClient;
  onUnavailable: () => void;
  onSessionExpired: () => void;
}) {
  const load = useCallback(
    async (after: string | undefined, signal: AbortSignal) => {
      try {
        const { items, nextAfter } = await client.loadDecisionReviews(
          workspaceID,
          decisionID,
          after ?? null,
          signal,
        );
        return { items, nextCursor: nextAfter };
      } catch (cause) {
        if (!signal.aborted && cause instanceof CollaborationRequestError) {
          if (
            cause.status === 401 ||
            cause.status === 403 ||
            cause.status === 404
          )
            onUnavailable();
          if (cause.status === 401) onSessionExpired();
        }
        throw cause;
      }
    },
    [client, workspaceID, decisionID, onSessionExpired, onUnavailable],
  );
  const { page, error, next, previous, hasPrevious, refresh, retry } =
    usePage<DecisionReview>(load, onSessionExpired, { refreshOnFocus: false });
  return (
    <section className="collaboration-panel" aria-labelledby="decision-reviews">
      <h2 id="decision-reviews">复核历史</h2>
      {error ? (
        <>
          <p role="alert">无法读取复核历史，请重新读取。</p>
          <button type="button" onClick={retry}>
            重试本页复核
          </button>
        </>
      ) : !page ? (
        <p role="status">正在读取复核历史…</p>
      ) : page.items.length === 0 ? (
        <p>暂无可读复核记录。</p>
      ) : (
        <ol className="collaboration-timeline-list">
          {page.items.map((record) => (
            <li key={record.eventID}>
              <strong>
                {conclusionLabels[record.conclusion]} · 版本{" "}
                {record.decisionRevision}
              </strong>
              <p>{record.reason}</p>
              <p>
                <code>{record.actor.id}</code>
                {" · "}
                <time dateTime={record.occurredAt}>
                  {new Date(record.occurredAt).toLocaleString()}
                </time>
                {record.imported ? " · 导入历史" : ""}
              </p>
              <ul>
                {record.originalEvidence.map((ref) => (
                  <li key={ref.id}>
                    <a
                      href={
                        collaborationPagePath(workspaceID, "thread", ref.id) ??
                        undefined
                      }
                    >
                      原讨论
                    </a>
                  </li>
                ))}
                {record.additionalEvidence && (
                  <li>
                    <a
                      href={
                        collaborationPagePath(
                          workspaceID,
                          "thread",
                          record.additionalEvidence.id,
                        ) ?? undefined
                      }
                    >
                      补充讨论
                    </a>
                  </li>
                )}
              </ul>
            </li>
          ))}
        </ol>
      )}
      {page?.nextCursor && (
        <button type="button" onClick={next}>
          查看更早的复核
        </button>
      )}
      {page && hasPrevious && (
        <button type="button" onClick={previous}>
          较新一页
        </button>
      )}
      {(page || error) && hasPrevious && (
        <button type="button" onClick={refresh}>
          返回最新复核
        </button>
      )}
    </section>
  );
}
