import { useCallback, useEffect, useState } from "react";
import type { MessageTicketDraft } from "../collaboration/ExecutionPanels";
import type { ChannelMessage, ThreadVisibility } from "./api";
import type { ChannelPageState } from "./state";

type Source = Pick<ChannelMessage, "id" | "createdAt">;
type ThreadDraft = {
  source: Source;
  title: string;
  visibility: ThreadVisibility;
};
type TicketDraft = { source: Source; value: MessageTicketDraft };

// ADR-0018 returns the visible suffix in ascending (UTC timestamp, ID) order.
// Compare all fractional digits, including instants within the same millisecond.
function covers(source: Source, oldest: Source) {
  const time = (date: string) =>
    date.slice(0, 19) + date.slice(20, -1).padEnd(9, "0");
  const a = time(source.createdAt);
  const b = time(oldest.createdAt);
  return a > b || (a === b && source.id >= oldest.id);
}

export function useChannelDrafts(
  state: ChannelPageState,
  pendingTarget: string | undefined,
  clearPending: () => void,
) {
  const [threadDraft, setThreadDraft] = useState<ThreadDraft | null>(null);
  const [tickets, setTickets] = useState<ReadonlyMap<string, TicketDraft>>(
    () => new Map(),
  );
  const clearDrafts = useCallback(() => {
    setThreadDraft(null);
    setTickets(new Map());
  }, []);
  const forgetSource = useCallback(
    (id: string) => {
      setThreadDraft((current) => (current?.source.id === id ? null : current));
      setTickets(
        (current) =>
          new Map([...current].filter(([, draft]) => draft.source.id !== id)),
      );
      if (pendingTarget === id) clearPending();
    },
    [pendingTarget, clearPending],
  );

  useEffect(() => {
    if (state.status !== "ready" || (!threadDraft && !tickets.size)) return;
    const first = state.messages[0];
    const visible = new Set(state.messages.map((message) => message.id));
    const check = (source: Source) => {
      if (
        !visible.has(source.id) &&
        (state.olderCursor === null || (first && covers(source, first)))
      ) {
        forgetSource(source.id);
      }
    };
    if (threadDraft) check(threadDraft.source);
    for (const draft of tickets.values()) check(draft.source);
  }, [state, threadDraft, tickets, forgetSource]);

  function ticketEditor({ id, createdAt }: Source, located = false) {
    // A location card and the history can display the same message at once.
    const key = located ? `location/${id}` : id;
    return {
      value: tickets.get(key)?.value,
      update(value?: MessageTicketDraft) {
        setTickets((current) => {
          const next = new Map(current);
          if (value) next.set(key, { source: { id, createdAt }, value });
          else next.delete(key);
          return next;
        });
      },
    };
  }
  return {
    threadDraft,
    setThreadDraft,
    ticketEditor,
    clearDrafts,
    forgetSource,
  };
}
