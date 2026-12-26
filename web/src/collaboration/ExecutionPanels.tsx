import { TicketClassificationFields } from "./TicketClassificationFields";
import { ProjectThreadPicker } from "./ProjectThreadPicker";
import { ProjectTicketPicker } from "./ProjectTicketPicker";
import {
  type ClassificationInput,
  emptyClassification,
  initialClassification,
} from "./ticket-classification-api";
import { useCallback, useState, type ReactNode } from "react";
import { useExecutionRead } from "./useExecutionRead";
import { usePage } from "../workspace/configuration-hooks";
import { browserChannelMessageClient } from "../channel/api";
import { requestStatus, type ExecutionWrite } from "./execution-write";
import {
  executionClient,
  executionMessageLink,
  executionMessageLocation,
} from "./execution-api";

export function OperationStatus({
  write,
  target,
}: {
  write: ExecutionWrite;
  target?: string;
}) {
  return (
    <>
      {write.notice && <p role="status">{write.notice}</p>}
      {write.pending && write.pending.target === target && (
        <button type="button" disabled={write.busy} onClick={write.retry}>
          {write.busy ? "正在提交…" : `重试原操作 · ${write.pending.label}`}
        </button>
      )}
    </>
  );
}

function workPath(workspace: string, kind: "ticket" | "thread", id: string) {
  return `/workspaces/${encodeURIComponent(workspace)}/${kind}s/${encodeURIComponent(id)}`;
}

export type MessageTicketDraft = {
  title: string;
  classification: ClassificationInput;
};
type TicketEditor = {
  value?: MessageTicketDraft;
  update: (value?: MessageTicketDraft) => void;
};
const emptyTicket = { title: "", classification: emptyClassification };

type MessageWorkProps = {
  editor?: TicketEditor;
  workspace: string;
  channel: string;
  message: string;
  onSessionExpired: () => void;
  onSourceUnavailable: (id: string) => void;
  write: ExecutionWrite;
};

export function MessageWorkButton(props: MessageWorkProps) {
  const { workspace, channel, message, write } = props;
  const [open, setOpen] = useState(
    () => Boolean(props.editor?.value) || write.pending?.target === message,
  );
  const visible = open || write.pending?.target === message;
  return (
    <>
      <button
        type="button"
        className="text-button"
        aria-expanded={visible}
        disabled={write.pending?.target === message}
        onClick={() => {
          if (open) props.editor?.update();
          setOpen((value) => !value);
        }}
      >
        {visible ? "收起此消息的工单" : "此消息的工单"}
      </button>
      {visible && (
        <MessageWork key={`${workspace}/${channel}/${message}`} {...props} />
      )}
    </>
  );
}

function MessageWork({
  editor,
  workspace,
  channel,
  message,
  onSessionExpired,
  onSourceUnavailable,
  write,
}: MessageWorkProps) {
  const sourceUnavailable = useCallback(
    () => onSourceUnavailable(message),
    [message, onSourceUnavailable],
  );
  const writeRevision = write.revision;
  const [after, setAfter] = useState<string>();
  const [reload, setReload] = useState(0);
  const [localDraft, setLocalDraft] = useState(emptyTicket);
  const { title, classification } = editor
    ? (editor.value ?? emptyTicket)
    : localDraft;
  const update = (value?: MessageTicketDraft) => {
    if (editor) editor.update(value);
    else setLocalDraft(value ?? emptyTicket);
  };
  const [review, setReview] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const load = useCallback(
    (signal: AbortSignal) => {
      void reload;
      void writeRevision;
      return executionClient.list(
        workspace,
        { kind: "message", channel, id: message },
        after,
        signal,
      );
    },
    [workspace, channel, message, after, reload, writeRevision],
  );
  const discardDraft = () => {
    if (write.pending?.target === message) write.clear();
    update();
    setReview(false);
  };
  const { data, error } = useExecutionRead(
    load,
    onSessionExpired,
    true,
    (status) => {
      discardDraft();
      setCreated(null);
      if (status !== 401) sourceUnavailable();
    },
    (page) => {
      if (editor && !page.canWrite) discardDraft();
    },
  );
  const returnToFirstPage = after && (
    <button type="button" onClick={() => setAfter(undefined)}>
      返回工单首页
    </button>
  );
  return (
    <section className="thread-form" aria-label="消息工单">
      {error ? (
        <>
          <p role="status">无法读取此消息的工单。</p>
          <button type="button" onClick={() => setReload((value) => value + 1)}>
            重试本页工单
          </button>
          {returnToFirstPage}
        </>
      ) : data ? (
        <>
          {data.items.length === 0 && <p>此消息还没有可访问的工单。</p>}
          <ul>
            {data.items.map((row) => (
              <li key={row.id}>
                <a href={workPath(workspace, "ticket", row.id)}>{row.title}</a>
              </li>
            ))}
          </ul>
          {data.nextCursor && (
            <button type="button" onClick={() => setAfter(data.nextCursor!)}>
              下一页工单
            </button>
          )}
          {returnToFirstPage}
          {data.canWrite &&
            !write.pending &&
            (review ? (
              <div>
                <p>确认创建“{title}”？标题会向当前 Project 成员显示。</p>
                <button
                  type="button"
                  onClick={() => {
                    write.start(
                      "从消息创建工单",
                      async (operationID, signal) => {
                        const ticket = await executionClient.create(
                          workspace,
                          channel,
                          message,
                          {
                            title,
                            classification:
                              initialClassification(classification),
                            client_operation_id: operationID,
                            confirmed: true,
                          },
                          signal,
                        );
                        if (signal.aborted) return;
                        setCreated(ticket);
                        setReview(false);
                        update();
                        setAfter(undefined);
                        setReload((value) => value + 1);
                      },
                      message,
                    );
                  }}
                >
                  确认创建工单
                </button>
                <button type="button" onClick={() => setReview(false)}>
                  返回编辑
                </button>
              </div>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (title.trim()) setReview(true);
                }}
              >
                <label>
                  工单标题
                  <input
                    value={title}
                    required
                    maxLength={200}
                    onChange={(event) =>
                      update({ title: event.target.value, classification })
                    }
                  />
                </label>
                <TicketClassificationFields
                  workspace={workspace}
                  channel={channel}
                  onSessionExpired={onSessionExpired}
                  onUnavailable={sourceUnavailable}
                  value={classification}
                  onChange={(value) => update({ title, classification: value })}
                />
                <button type="submit">创建工单</button>
              </form>
            ))}
          {created && (
            <a href={workPath(workspace, "ticket", created)}>打开新工单</a>
          )}
        </>
      ) : (
        <p role="status">正在读取工单…</p>
      )}
      {data?.canWrite && <OperationStatus write={write} target={message} />}
    </section>
  );
}

export function LocatedExecutionMessage({
  ticketEditor,
  onLocationDenied,
  unavailableID,
  workspace,
  channel,
  thread,
  renderDiscussion,
  onSessionExpired,
  onSourceUnavailable,
  write,
}: {
  workspace: string;
  channel: string;
  thread?: string;
  onLocationDenied?: (id: string) => void;
  unavailableID?: string;
  ticketEditor?: (source: { id: string; createdAt: string }) => TicketEditor;
  renderDiscussion?: (messageID: string) => ReactNode;
  onSourceUnavailable: () => void;
  write: ExecutionWrite;
  onSessionExpired: () => void;
}) {
  const messageID = executionMessageLocation(window.location.search);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const message = await executionClient.message(
        workspace,
        channel,
        messageID!,
        signal,
      );
      if (thread !== undefined && message.threadID !== thread)
        throw new TypeError("Wrong Thread");
      if (thread === undefined && message.threadID !== null) {
        // A Thread source relation identifies the channel and message. Only the
        // authorized message read identifies the reply's canonical parent.
        const path = executionMessageLink(workspace, {
          channelID: channel,
          messageID: message.id,
          threadID: message.threadID,
        });
        if (!path) throw new TypeError("Invalid reply location");
        if (!signal.aborted) window.location.replace(path);
        return null;
      }
      return message;
    },
    [workspace, channel, thread, messageID],
  );
  const { data, error } = useExecutionRead(
    load,
    onSessionExpired,
    messageID !== null && messageID !== unavailableID,
    (status) => {
      if (status !== 401 && messageID) onLocationDenied?.(messageID);
    },
  );
  if (messageID === null) return null;
  return (
    <section aria-label="原消息" className="message-card">
      {error || messageID === unavailableID ? (
        <p role="status">{error ?? "当前内容无法读取，请刷新后重试。"}</p>
      ) : data ? (
        <>
          <h3>原消息</h3>
          <time dateTime={data.createdAt}>
            {new Date(data.createdAt).toLocaleString()}
          </time>
          <p className="message-body">{data.body}</p>
          {renderDiscussion?.(data.id)}
          <MessageWorkButton
            editor={ticketEditor?.(data)}
            workspace={workspace}
            channel={channel}
            message={data.id}
            onSessionExpired={onSessionExpired}
            onSourceUnavailable={onSourceUnavailable}
            write={write}
          />
        </>
      ) : (
        <p role="status">正在定位消息…</p>
      )}
    </section>
  );
}

type DiscussionSelection = { id: string; title: string; link?: string };

export function ExecutionDiscussions({
  workspace,
  kind,
  id,
  project,
  onSessionExpired,
  write,
  onChanged,
  onUnavailable,
}: {
  workspace: string;
  kind: "thread" | "ticket";
  id: string;
  project: string;
  onSessionExpired: () => void;
  write: ExecutionWrite;
  onChanged: () => void;
  onUnavailable: () => void;
}) {
  const [choose, setChoose] = useState(false);
  const [selected, setSelected] = useState<DiscussionSelection | null>(null);
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      executionClient.list(workspace, { kind, id }, after, signal),
    [workspace, kind, id],
  );
  const {
    page: data,
    error,
    next,
    previous,
    hasPrevious,
    refresh,
    retry,
  } = usePage(load, onSessionExpired, {
    refreshKey: write.revision,
    refreshOnFocus: false,
    onUnavailable,
  });
  const targetKind = kind === "thread" ? "ticket" : "thread";
  const title = kind === "thread" ? "关联工单" : "执行讨论";
  const changeRelationPage = (navigate: () => void) => {
    setSelected(null);
    setChoose(false);
    navigate();
  };
  const confirm = (target: DiscussionSelection) => {
    setSelected(null);
    setChoose(false);
    write.start(
      target.link
        ? "解除讨论关联"
        : kind === "ticket"
          ? "关联执行讨论"
          : "关联工单",
      async (operationID, signal) => {
        try {
          await executionClient.discussion(
            workspace,
            kind === "ticket" ? id : target.id,
            kind === "ticket" ? target.id : id,
            target.link,
            { client_operation_id: operationID, confirmed: true },
            signal,
          );
        } catch (error) {
          const status = requestStatus(error);
          if (
            !signal.aborted &&
            (status === 403 || status === 404 || status === 409)
          )
            onChanged();
          throw error;
        }
        if (signal.aborted) return;
        changeRelationPage(refresh);
        onChanged();
      },
    );
  };
  return (
    <section className="collaboration-panel" aria-label={title}>
      <h2>{title}</h2>
      {error ? (
        <>
          <p role="status">{title}读取失败，请重新读取。</p>
          <button type="button" onClick={() => changeRelationPage(retry)}>
            重试本页{title}
          </button>
          {hasPrevious && (
            <button type="button" onClick={() => changeRelationPage(refresh)}>
              返回关联首页
            </button>
          )}
        </>
      ) : data ? (
        <>
          {data.items.length === 0 && <p>当前没有可访问的关联。</p>}
          <ul>
            {data.items.map((row) => (
              <li key={row.id}>
                <a href={workPath(workspace, targetKind, row.id)}>
                  {row.title} · <code>{row.id}</code>
                </a>
                {row.canUnlink && row.linkID && (
                  <button
                    type="button"
                    aria-label={`解除关联 ${row.title} · ${row.id}`}
                    disabled={!!write.pending}
                    onClick={() => {
                      setChoose(false);
                      setSelected({
                        id: row.id,
                        title: row.title,
                        link: row.linkID,
                      });
                    }}
                  >
                    解除关联
                  </button>
                )}
              </li>
            ))}
          </ul>
          {hasPrevious && (
            <button type="button" onClick={() => changeRelationPage(previous)}>
              上一页关联
            </button>
          )}
          {data.nextCursor && (
            <button type="button" onClick={() => changeRelationPage(next)}>
              下一页关联
            </button>
          )}
          {hasPrevious && (
            <button type="button" onClick={() => changeRelationPage(refresh)}>
              返回关联首页
            </button>
          )}
          {data.canWrite &&
            !write.pending &&
            (kind === "thread" || !selected) && (
              <button
                type="button"
                aria-expanded={choose}
                onClick={() => {
                  setSelected(null);
                  setChoose((value) => !value);
                }}
              >
                {kind === "thread"
                  ? choose
                    ? "收起工单选择"
                    : "关联项目工单"
                  : choose
                    ? "收起讨论选择"
                    : "关联已有讨论"}
              </button>
            )}
          {kind === "ticket" && choose && data.canWrite && !write.pending && (
            <ProjectThreadPicker
              workspaceID={workspace}
              projectID={project}
              purpose="execution"
              disabledThreadIDs={data.items.map((item) => item.id)}
              onSessionExpired={onSessionExpired}
              onUnavailable={onChanged}
              onSelect={(thread) => {
                setSelected(thread);
                setChoose(false);
              }}
            />
          )}
          {kind === "thread" && choose && data.canWrite && !write.pending && (
            <ProjectTicketPicker
              workspace={workspace}
              project={project}
              thread={id}
              onSessionExpired={onSessionExpired}
              onUnavailable={() => {
                setChoose(false);
                onChanged();
              }}
              onConfirm={confirm}
            />
          )}
          {selected &&
            kind === "ticket" &&
            !selected.link &&
            !write.pending &&
            data.canWrite && (
              <ConfirmExecutionThread
                key={selected.id}
                workspace={workspace}
                ticket={id}
                thread={selected}
                onSessionExpired={onSessionExpired}
                onConfirm={() => confirm(selected)}
                onBack={() => {
                  setSelected(null);
                  setChoose(true);
                }}
              />
            )}
          {selected?.link &&
            !write.pending &&
            data.items.some(
              (row) => row.linkID === selected.link && row.canUnlink,
            ) && (
              <div>
                <p>
                  确认解除“{selected.title} · {selected.id}”？
                </p>
                <button type="button" onClick={() => confirm(selected)}>
                  确认解除关联
                </button>
                <button type="button" onClick={() => setSelected(null)}>
                  返回
                </button>
              </div>
            )}
          <button
            type="button"
            onClick={() =>
              changeRelationPage(kind === "thread" ? onChanged : refresh)
            }
          >
            刷新关联
          </button>
        </>
      ) : (
        <p role="status">正在读取关联…</p>
      )}
      {data && <OperationStatus write={write} />}
    </section>
  );
}

function ConfirmExecutionThread({
  workspace,
  ticket,
  thread,
  onSessionExpired,
  onConfirm,
  onBack,
}: {
  workspace: string;
  ticket: string;
  thread: { id: string; title: string };
  onSessionExpired: () => void;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const load = useCallback(
    (signal: AbortSignal) =>
      executionClient.list(
        workspace,
        { kind: "thread", id: thread.id },
        undefined,
        signal,
      ),
    [workspace, thread.id],
  );
  const { data, error } = useExecutionRead(load, onSessionExpired);
  return (
    <div>
      {error ? (
        <p role="alert">无法读取所选讨论，请重新选择。</p>
      ) : !data ? (
        <p role="status">正在核对讨论…</p>
      ) : data.items.some((row) => row.id === ticket) ? (
        <p>该讨论已关联本工单。</p>
      ) : !data.canWrite ? (
        <p>当前无法新增这条讨论关联。</p>
      ) : (
        <>
          <p>确认关联“{thread.title}”？</p>
          <button type="button" onClick={onConfirm}>
            确认关联讨论
          </button>
        </>
      )}
      <button type="button" onClick={onBack}>
        重新选择讨论
      </button>
    </div>
  );
}

export function ExecutionReplies({
  workspace,
  channel,
  thread,
  body,
  setBody,
  onSessionExpired,
  write,
  messageWrite,
  onChanged,
  onUnavailable,
}: {
  workspace: string;
  channel: string;
  thread: string;
  body: string;
  setBody: (body: string) => void;
  onSessionExpired: () => void;
  write: ExecutionWrite;
  messageWrite: ExecutionWrite;
  onChanged: () => void;
  onUnavailable: () => void;
}) {
  const [before, setBefore] = useState<string>();
  const [reload, setReload] = useState(0);
  const clearReply = write.clear;
  const load = useCallback(
    async (signal: AbortSignal) => {
      void reload;
      const page = await executionClient.replies(
        workspace,
        thread,
        channel,
        before,
        signal,
      );
      if (!signal.aborted && !page.canReply) {
        clearReply();
        setBody("");
      }
      return page;
    },
    [workspace, thread, channel, before, reload, clearReply, setBody],
  );
  const { data, error } = useExecutionRead(
    load,
    onSessionExpired,
    true,
    (status) => {
      clearReply();
      messageWrite.clear();
      setBody("");
      if (status !== 401) onUnavailable();
    },
  );
  return (
    <section className="collaboration-panel" aria-label="讨论回复">
      <h2>讨论回复</h2>
      <LocatedExecutionMessage
        workspace={workspace}
        channel={channel}
        thread={thread}
        onSessionExpired={onSessionExpired}
        onSourceUnavailable={onChanged}
        write={messageWrite}
      />
      {error ? (
        <p role="status">{error}</p>
      ) : data ? (
        <>
          {data.messages.length === 0 && <p>当前还没有回复。</p>}
          <ol className="message-list">
            {data.messages.map((message) => (
              <li className="message-card" key={message.id}>
                <strong>{message.authorID}</strong>{" "}
                <time dateTime={message.createdAt}>
                  {new Date(message.createdAt).toLocaleString()}
                </time>
                <p className="message-body">{message.body}</p>
                <MessageWorkButton
                  workspace={workspace}
                  channel={channel}
                  message={message.id}
                  onSessionExpired={onSessionExpired}
                  onSourceUnavailable={onChanged}
                  write={messageWrite}
                />
              </li>
            ))}
          </ol>
          {data.olderCursor && (
            <button type="button" onClick={() => setBefore(data.olderCursor!)}>
              读取更早回复
            </button>
          )}
          {before && (
            <button type="button" onClick={() => setBefore(undefined)}>
              返回最新回复
            </button>
          )}
          {data.canReply && !write.pending && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!body.trim()) return;
                write.start("发送回复", async (operationID, signal) => {
                  const out = await browserChannelMessageClient.createMessage(
                    workspace,
                    channel,
                    { threadID: thread, body, clientOperationID: operationID },
                    signal,
                  );
                  if (out.message.threadID !== thread)
                    throw new TypeError("Unexpected reply receipt");
                  if (signal.aborted) return;
                  setBody("");
                  setBefore(undefined);
                  setReload((value) => value + 1);
                  onChanged();
                });
              }}
            >
              <label>
                回复正文
                <textarea
                  value={body}
                  required
                  onChange={(event) => setBody(event.target.value)}
                />
              </label>
              <button type="submit">发送回复</button>
            </form>
          )}
          <button type="button" onClick={() => setReload((value) => value + 1)}>
            刷新回复
          </button>
        </>
      ) : (
        <p role="status">正在读取回复…</p>
      )}
      {data?.canReply && <OperationStatus write={write} />}
    </section>
  );
}
