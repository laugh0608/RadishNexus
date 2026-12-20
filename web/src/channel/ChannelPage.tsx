import { collaborationPagePath } from "../collaboration/api";
import { useExecutionWrite } from "../collaboration/execution-write";
import {
  LocatedExecutionMessage,
  MessageWorkButton,
} from "../collaboration/ExecutionPanels";
import { ConfigurationLauncher } from "../workspace/ConfigurationPanel";
import { ContextSourceNotice } from "../ContextSourceNotice";
import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { AuthRequestError, browserAuthClient } from "../auth/api";
import {
  ChannelRequestError,
  browserChannelMessageClient,
  newClientOperationID,
  type ChannelMessageClient,
  type ReadableStartedThread,
  type ThreadVisibility,
} from "./api";
import {
  browserChannelRealtimeClient,
  type ChannelRealtimeClient,
  type ChannelRealtimeConnection,
} from "./realtime";
import { ChannelThreads } from "./ChannelThreads";
import { channelPageReducer } from "./state";

interface ChannelPageProps {
  userID?: string;
  navigate?: (path: string) => void;
  workspaceID: string;
  channelID: string;
  client?: ChannelMessageClient;
  realtimeClient?: ChannelRealtimeClient;
  probeSession?: (signal?: AbortSignal) => Promise<void>;
  createOperationID?: () => string;
  onSessionExpired: () => void;
}

interface PendingMessageOperation {
  body: string;
  id: string;
}

interface ThreadDraft {
  messageID: string;
  title: string;
  visibility: ThreadVisibility;
}

type MessageDiscussion =
  | { messageID: string; status: "loading" | "empty" }
  | { messageID: string; status: "error"; message: string }
  | {
      messageID: string;
      status: "visible";
      thread: ReadableStartedThread;
      created: boolean;
      confirmed?: boolean;
    };

export function ChannelPage({
  userID,
  navigate,
  workspaceID,
  channelID,
  client = browserChannelMessageClient,
  realtimeClient = browserChannelRealtimeClient,
  probeSession = probeBrowserSession,
  createOperationID = newClientOperationID,
  onSessionExpired,
}: ChannelPageProps) {
  const [reloadKey, setReloadKey] = useState(0);
  const [state, dispatch] = useReducer(channelPageReducer, {
    status: "connecting",
  });
  const [realtimeStatus, setRealtimeStatus] = useState<
    "connecting" | "live" | "reconnecting"
  >("connecting");
  const historyRead = useRef<AbortController | null>(null);
  const loseChannelAccess = useRef<(() => void) | undefined>(undefined);
  const reloadChannel = useCallback(() => {
    dispatch({ type: "connect" });
    setReloadKey((key) => key + 1);
  }, []);
  const onChannelUnavailable = useCallback(
    () => loseChannelAccess.current?.(),
    [],
  );
  const [olderLoading, setOlderLoading] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);
  const [messageBody, setMessageBody] = useState("");
  const [messageSending, setMessageSending] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [messageNotice, setMessageNotice] = useState<string | null>(null);
  const [pendingMessage, setPendingMessage] =
    useState<PendingMessageOperation | null>(null);
  const [threadDraft, setThreadDraft] = useState<ThreadDraft | null>(null);
  const [threadSending, setThreadSending] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [discussion, setDiscussion] = useState<MessageDiscussion | null>(null);
  const discussionRequest = useRef<AbortController | null>(null);
  const forgetDiscussion = useCallback(() => {
    discussionRequest.current?.abort();
    setDiscussion(null);
  }, []);

  const clearInteractiveState = useCallback(() => {
    setMessageBody("");
    setMessageError(null);
    setMessageNotice(null);
    setPendingMessage(null);
    setMessageSending(false);
    setThreadDraft(null);
    setThreadSending(false);
    setThreadError(null);
    forgetDiscussion();
  }, [forgetDiscussion]);

  const clearProtectedState = useCallback(() => {
    historyRead.current?.abort();
    setOlderLoading(false);
    setOlderError(null);
    clearInteractiveState();
    dispatch({ type: "connect" });
  }, [clearInteractiveState]);

  useEffect(() => {
    window.addEventListener("focus", forgetDiscussion);
    window.addEventListener("pagehide", forgetDiscussion);
    document.addEventListener("visibilitychange", forgetDiscussion);
    return () => {
      window.removeEventListener("focus", forgetDiscussion);
      window.removeEventListener("pagehide", forgetDiscussion);
      document.removeEventListener("visibilitychange", forgetDiscussion);
    };
  }, [forgetDiscussion]);

  const executionWrite = useExecutionWrite({ onSessionExpired });
  const clearExecution = executionWrite.clear;
  useEffect(() => {
    if (state.status === "error") clearExecution();
  }, [state.status, clearExecution]);

  useEffect(() => {
    let disposed = false;
    let epoch = 0;
    let connection: ChannelRealtimeConnection | null = null;
    let failureProbeController: AbortController | null = null;

    const loseAccess = (message: string) => {
      epoch++;
      connection?.close();
      historyRead.current?.abort();
      failureProbeController?.abort();
      clearInteractiveState();
      dispatch({ type: "failed", message });
    };
    loseChannelAccess.current = () => loseAccess("当前无法访问这个频道。");
    const expireSession = () => {
      epoch++;
      connection?.close();
      historyRead.current?.abort();
      failureProbeController?.abort();
      clearInteractiveState();
      onSessionExpired();
    };

    const connect = () => {
      const currentEpoch = ++epoch;
      let initialReadySeen = false;
      let failureProbedSinceReady = false;
      connection?.close();
      historyRead.current?.abort();
      failureProbeController?.abort();
      dispatch({ type: "connect" });
      setOlderLoading(false);
      setOlderError(null);
      forgetDiscussion();
      setRealtimeStatus("connecting");

      try {
        connection = realtimeClient.connect(workspaceID, channelID, {
          onReady: () => {
            if (disposed || currentEpoch !== epoch) {
              return;
            }
            failureProbedSinceReady = false;
            setRealtimeStatus("live");
            if (initialReadySeen) {
              return;
            }
            initialReadySeen = true;
            dispatch({ type: "ready" });
            historyRead.current = new AbortController();
            const signal = historyRead.current.signal;
            void client
              .listMessages(workspaceID, channelID, undefined, signal)
              .then(
                (page) => {
                  if (!disposed && currentEpoch === epoch && !signal.aborted) {
                    dispatch({ type: "history-loaded", page });
                  }
                },
                (error: unknown) => {
                  if (disposed || currentEpoch !== epoch || signal.aborted) {
                    return;
                  }
                  if (isExpiredSession(error)) {
                    expireSession();
                    return;
                  }
                  if (isMissingChannel(error)) {
                    loseAccess(channelErrorMessage(error));
                    return;
                  }
                  dispatch({
                    type: "failed",
                    message: channelErrorMessage(error),
                  });
                  connection?.close();
                },
              );
          },
          onMessageCreated: (message) => {
            if (disposed || currentEpoch !== epoch) {
              return;
            }
            if (!initialReadySeen) {
              loseAccess(
                "服务返回的实时消息不符合当前契约，请重新读取 Channel。",
              );
              return;
            }
            dispatch({ type: "message-created", message });
          },
          onResyncRequired: () => {
            if (!disposed && currentEpoch === epoch) {
              connect();
            }
          },
          onAccessRevoked: () => {
            if (!disposed && currentEpoch === epoch) {
              loseAccess("该 Channel 不存在，或你当前已没有读取权限。");
            }
          },
          onConnectionError: () => {
            if (disposed || currentEpoch !== epoch || failureProbedSinceReady) {
              return;
            }
            failureProbedSinceReady = true;
            forgetDiscussion();
            setRealtimeStatus("reconnecting");
            failureProbeController = new AbortController();
            const signal = failureProbeController.signal;
            void probeSession(signal).then(
              () =>
                client
                  .listMessages(workspaceID, channelID, undefined, signal)
                  .then(
                    () => undefined,
                    (error: unknown) => {
                      if (
                        signal.aborted ||
                        disposed ||
                        currentEpoch !== epoch
                      ) {
                        return;
                      }
                      if (isExpiredSession(error)) {
                        expireSession();
                      } else if (isMissingChannel(error)) {
                        loseAccess(channelErrorMessage(error));
                      }
                    },
                  ),
              (error: unknown) => {
                if (signal.aborted || disposed || currentEpoch !== epoch) {
                  return;
                }
                if (isExpiredSession(error)) {
                  expireSession();
                }
              },
            );
          },
          onContractError: (error) => {
            if (!disposed && currentEpoch === epoch) {
              loseAccess(error.userMessage);
            }
          },
        });
      } catch (error) {
        dispatch({ type: "failed", message: channelErrorMessage(error) });
      }
    };

    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) connect();
    };
    window.addEventListener("pageshow", restore);
    connect();
    return () => {
      window.removeEventListener("pageshow", restore);
      disposed = true;
      loseChannelAccess.current = undefined;
      epoch += 1;
      discussionRequest.current?.abort();
      connection?.close();
      historyRead.current?.abort();
      failureProbeController?.abort();
    };
  }, [
    channelID,
    client,
    forgetDiscussion,
    onSessionExpired,
    probeSession,
    realtimeClient,
    reloadKey,
    clearInteractiveState,
    workspaceID,
    userID,
  ]);

  const revokeVisibleState = (error: unknown): boolean => {
    if (isExpiredSession(error)) {
      clearProtectedState();
      onSessionExpired();
      return true;
    }
    if (error instanceof ChannelRequestError && error.status === 404) {
      setMessageBody("");
      setMessageError(null);
      setMessageNotice(null);
      setPendingMessage(null);
      setThreadDraft(null);
      setThreadError(null);
      forgetDiscussion();
      dispatch({ type: "failed", message: error.userMessage });
      return true;
    }
    return false;
  };

  const loadOlder = async () => {
    const signal = historyRead.current?.signal;
    if (
      state.status !== "ready" ||
      state.olderCursor === null ||
      !signal ||
      signal.aborted
    ) {
      return;
    }
    setOlderLoading(true);
    setOlderError(null);
    try {
      const page = await client.listMessages(
        workspaceID,
        channelID,
        state.olderCursor,
        signal,
      );
      if (!signal.aborted) dispatch({ type: "older-loaded", page });
    } catch (error) {
      if (!signal.aborted && !revokeVisibleState(error)) {
        setOlderError(channelErrorMessage(error));
      }
    } finally {
      if (!signal.aborted) setOlderLoading(false);
    }
  };

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (state.status !== "ready") {
      return;
    }
    const readSignal = historyRead.current?.signal;
    setMessageSending(true);
    setMessageError(null);
    setMessageNotice(null);
    let operation = pendingMessage;
    if (operation === null || operation.body !== messageBody) {
      try {
        operation = { body: messageBody, id: createOperationID() };
        setPendingMessage(operation);
      } catch (error) {
        setMessageError(channelErrorMessage(error));
        setMessageSending(false);
        return;
      }
    }
    try {
      const outcome = await client.createMessage(workspaceID, channelID, {
        clientOperationID: operation.id,
        body: operation.body,
      });
      if (readSignal?.aborted) return;
      dispatch({ type: "message-created", message: outcome.message });
      setMessageBody("");
      setPendingMessage(null);
      setMessageNotice(
        outcome.created
          ? "Message 已发送并进入 Channel 历史。"
          : "已确认此前重试写入的同一 Message。",
      );
    } catch (error) {
      if (!readSignal?.aborted && !revokeVisibleState(error)) {
        setMessageError(channelErrorMessage(error));
      }
    } finally {
      setMessageSending(false);
    }
  };

  const beginDiscussionRequest = () => {
    discussionRequest.current?.abort();
    const request = new AbortController();
    discussionRequest.current = request;
    return request.signal;
  };

  const viewDiscussion = async (messageID: string) => {
    const signal = beginDiscussionRequest();
    setThreadDraft(null);
    setDiscussion({ messageID, status: "loading" });
    try {
      const thread = await client.getStartedThread(
        workspaceID,
        channelID,
        messageID,
        signal,
      );
      if (!signal.aborted)
        setDiscussion(
          thread === null
            ? { messageID, status: "empty" }
            : { messageID, status: "visible", thread, created: false },
        );
    } catch (error) {
      if (signal.aborted) return;
      if (revokeVisibleState(error)) {
        if (isMissingChannel(error)) setReloadKey((key) => key + 1);
      } else {
        setDiscussion({
          messageID,
          status: "error",
          message: channelErrorMessage(error),
        });
      }
    }
  };

  const startThread = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (state.status !== "ready" || threadDraft === null) {
      return;
    }
    setThreadSending(true);
    setThreadError(null);
    const signal = beginDiscussionRequest();
    try {
      const thread = await client.startThread(
        workspaceID,
        channelID,
        threadDraft.messageID,
        { title: threadDraft.title, visibility: threadDraft.visibility },
        signal,
      );
      if (signal.aborted) return;
      setThreadDraft(null);
      setDiscussion({
        messageID: threadDraft.messageID,
        status: "visible",
        created: true,
        thread,
      });
    } catch (error) {
      if (signal.aborted || revokeVisibleState(error)) return;
      const status =
        error instanceof ChannelRequestError ? error.status : undefined;
      const mayHaveCommitted =
        status === undefined ||
        status === 409 ||
        (status >= 200 && status < 300);
      if (!mayHaveCommitted) {
        setThreadError(channelErrorMessage(error));
        return;
      }
      try {
        const existing = await client.getStartedThread(
          workspaceID,
          channelID,
          threadDraft.messageID,
          signal,
        );
        if (signal.aborted) return;
        if (existing !== null) {
          setThreadDraft(null);
          setThreadError(null);
          setDiscussion({
            messageID: threadDraft.messageID,
            status: "visible",
            created: false,
            confirmed: true,
            thread: existing,
          });
        } else {
          setThreadError("Thread 创建结果尚未确认，请重试原操作。");
        }
      } catch (confirmationError) {
        if (signal.aborted || revokeVisibleState(confirmationError)) return;
        setThreadError(channelErrorMessage(confirmationError));
      }
    } finally {
      setThreadSending(false);
    }
  };

  const renderDiscussion = (
    messageID: string,
    parentThreadID: string | null = null,
  ) => {
    const result = discussion?.messageID === messageID ? discussion : null;
    const parentPath =
      parentThreadID === null
        ? null
        : collaborationPagePath(workspaceID, "thread", parentThreadID);
    const lookupLabel =
      parentThreadID === null ? "查看讨论" : "查看此回复发起的讨论";
    return (
      <>
        {parentPath !== null && (
          <p className="message-thread-ref">
            <a href={parentPath}>打开所属讨论</a> ·{" "}
            <code>{parentThreadID}</code>
          </p>
        )}
        <button
          className="text-button"
          type="button"
          disabled={threadSending || result?.status === "loading"}
          onClick={() => void viewDiscussion(messageID)}
        >
          {result?.status === "loading" ? "正在读取讨论…" : lookupLabel}
        </button>
        {result?.status === "empty" && (
          <p role="status">当前没有可打开的讨论。</p>
        )}
        {result?.status === "error" && (
          <p className="inline-error" role="alert">
            {result.message}
          </p>
        )}
        {result?.status === "visible" && (
          <div className="thread-result" role="status">
            {result.created && <span>Thread 已创建</span>}
            {result.confirmed && <span>已确认此前创建的同一 Thread</span>}
            <strong>{result.thread.title}</strong>
            <code>{result.thread.id}</code>
            <a
              href={
                collaborationPagePath(
                  workspaceID,
                  "thread",
                  result.thread.id,
                ) ?? undefined
              }
            >
              {parentThreadID === null
                ? "打开 canonical Thread"
                : "打开此回复发起的讨论"}
            </a>
          </div>
        )}
      </>
    );
  };

  if (state.status === "connecting" || state.status === "loading-history") {
    return (
      <main className="channel-layout" aria-busy="true">
        <section className="channel-state-panel">
          <p className="section-kicker">Canonical Channel history</p>
          <h1>正在读取 Channel</h1>
          <p role="status">
            {state.status === "connecting"
              ? "正在先建立实时边界，避免读取历史时遗漏新消息。"
              : "实时边界已建立，正在按当前权限读取 canonical history。"}
          </p>
        </section>
      </main>
    );
  }

  if (state.status === "error") {
    return (
      <main className="channel-layout">
        <section className="channel-state-panel">
          <p className="section-kicker">Channel unavailable</p>
          <h1>无法读取这个 Channel</h1>
          <p role="alert">{state.message}</p>
          <button
            className="primary-button"
            onClick={reloadChannel}
            type="button"
          >
            重新读取
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="channel-layout">
      <ContextSourceNotice
        workspaceID={workspaceID}
        entityType="channel"
        entityID={channelID}
        onSessionExpired={onSessionExpired}
        onUnavailable={() =>
          dispatch({ type: "failed", message: "当前无法访问这个频道。" })
        }
      />
      {userID ? (
        <ConfigurationLauncher
          workspaceID={workspaceID}
          kind="channel"
          id={channelID}
          userID={userID}
          onSessionExpired={onSessionExpired}
          onChanged={() => setReloadKey((k) => k + 1)}
          navigate={(path) => navigate?.(path)}
        />
      ) : null}
      <section className="channel-hero" aria-labelledby="channel-title">
        <div>
          <p className="section-kicker">Canonical Channel history</p>
          <h1 id="channel-title">Channel 消息</h1>
          <p>
            这里展示按当前权限读取的消息历史；翻页和写入都会重新确认访问权限。
          </p>
        </div>
        <div className="channel-identity">
          <span>Channel</span>
          <code>entity://channel/{channelID}</code>
          <small>{state.messages.length} 条已载入</small>
          <small
            className={`realtime-status realtime-status--${realtimeStatus}`}
          >
            {realtimeStatus === "live"
              ? "实时增量已连接"
              : realtimeStatus === "reconnecting"
                ? "实时增量正在自动重连"
                : "正在建立实时增量"}
          </small>
        </div>
      </section>

      <ChannelThreads
        key={JSON.stringify([workspaceID, channelID, userID])}
        workspaceID={workspaceID}
        channelID={channelID}
        onUnavailable={onChannelUnavailable}
        onSessionExpired={onSessionExpired}
      />

      <section className="channel-workspace">
        <div
          className="message-history"
          aria-labelledby="message-history-title"
        >
          <div className="channel-section-heading">
            <div>
              <p className="section-kicker">History</p>
              <h2 id="message-history-title">消息历史</h2>
            </div>
            {state.olderCursor === null ? null : (
              <button
                className="secondary-button"
                disabled={olderLoading || messageSending || threadSending}
                onClick={() => void loadOlder()}
                type="button"
              >
                {olderLoading ? "正在读取…" : "读取更早消息"}
              </button>
            )}
          </div>
          {olderError === null ? null : (
            <p className="inline-error" role="alert">
              {olderError}
            </p>
          )}
          <LocatedExecutionMessage
            key={`${workspaceID}/${channelID}`}
            workspace={workspaceID}
            channel={channelID}
            renderDiscussion={renderDiscussion}
            onSessionExpired={onSessionExpired}
            onSourceUnavailable={reloadChannel}
            write={executionWrite}
          />
          {state.messages.length === 0 ? (
            <div className="channel-empty">
              <strong>这个 Channel 还没有 Message</strong>
              <p>发送第一条正文后，它会成为可追溯的权威讨论记录。</p>
            </div>
          ) : (
            <ol className="message-list">
              {state.messages.map((message) => {
                const result =
                  discussion?.messageID === message.id ? discussion : null;
                const editingThread = threadDraft?.messageID === message.id;
                return (
                  <li key={`${workspaceID}/${channelID}/${message.id}`}>
                    <article className="message-card">
                      <header>
                        <div>
                          <strong>{message.authorID}</strong>
                          <time dateTime={message.createdAt}>
                            {formatTimestamp(message.createdAt)}
                          </time>
                        </div>
                        <code>{message.id}</code>
                      </header>
                      <p className="message-body">{message.body}</p>
                      <MessageWorkButton
                        workspace={workspaceID}
                        channel={channelID}
                        message={message.id}
                        onSessionExpired={onSessionExpired}
                        onSourceUnavailable={reloadChannel}
                        write={executionWrite}
                      />
                      {renderDiscussion(message.id, message.threadID)}
                      {result?.status !== "visible" ? (
                        <button
                          className="text-button"
                          disabled={
                            threadSending || messageSending || olderLoading
                          }
                          onClick={() => {
                            forgetDiscussion();
                            setThreadError(null);
                            setThreadDraft(
                              editingThread
                                ? null
                                : {
                                    messageID: message.id,
                                    title: "",
                                    visibility: "project",
                                  },
                            );
                          }}
                          type="button"
                        >
                          {editingThread
                            ? "取消发起 Thread"
                            : "从此消息发起 Thread"}
                        </button>
                      ) : null}
                      {editingThread && threadDraft !== null ? (
                        <form
                          className="thread-form"
                          onSubmit={(event) => void startThread(event)}
                        >
                          <label>
                            <span>Thread 标题</span>
                            <input
                              disabled={threadSending}
                              onChange={(event) =>
                                setThreadDraft({
                                  ...threadDraft,
                                  title: event.target.value,
                                })
                              }
                              required
                              value={threadDraft.title}
                            />
                          </label>
                          <label>
                            <span>可见性</span>
                            <select
                              disabled={threadSending}
                              onChange={(event) =>
                                setThreadDraft({
                                  ...threadDraft,
                                  visibility: event.target
                                    .value as ThreadVisibility,
                                })
                              }
                              value={threadDraft.visibility}
                            >
                              <option value="project">Project</option>
                              <option value="restricted">Restricted</option>
                            </select>
                          </label>
                          {threadDraft.visibility === "restricted" ? (
                            <p>
                              创建后仅你获得此私密 Thread
                              的初始成员与局部管理身份；
                              其他人须具备父级访问权限后，由有权管理者明确加入。
                            </p>
                          ) : null}
                          {threadError === null ? null : (
                            <p className="inline-error" role="alert">
                              {threadError}
                            </p>
                          )}
                          <button
                            className="secondary-button"
                            disabled={
                              threadSending ||
                              messageSending ||
                              olderLoading ||
                              threadDraft.title.trim() === ""
                            }
                            type="submit"
                          >
                            {threadSending ? "正在创建…" : "创建 Thread"}
                          </button>
                        </form>
                      ) : null}
                    </article>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <aside className="message-composer" aria-labelledby="composer-title">
          <p className="section-kicker">Authoritative write</p>
          <h2 id="composer-title">发送 Message</h2>
          <p>网络中断后可直接重试；页面会复用同一次发送标识，避免重复消息。</p>
          <form onSubmit={(event) => void sendMessage(event)}>
            <label>
              <span>正文</span>
              <textarea
                disabled={messageSending}
                onChange={(event) => {
                  const body = event.target.value;
                  setMessageBody(body);
                  setMessageNotice(null);
                  if (pendingMessage?.body !== body) {
                    setPendingMessage(null);
                  }
                }}
                placeholder="记录一条不可变的讨论事实…"
                required
                rows={6}
                value={messageBody}
              />
            </label>
            {messageError === null ? null : (
              <p className="inline-error" role="alert">
                {messageError}
              </p>
            )}
            {messageNotice === null ? null : (
              <p className="inline-notice" role="status">
                {messageNotice}
              </p>
            )}
            <button
              className="primary-button"
              disabled={
                messageSending ||
                threadSending ||
                olderLoading ||
                messageBody.trim() === ""
              }
              type="submit"
            >
              {messageSending ? "正在发送…" : "发送到 Channel"}
            </button>
          </form>
        </aside>
      </section>
    </main>
  );
}

function channelErrorMessage(error: unknown): string {
  return error instanceof ChannelRequestError
    ? error.userMessage
    : "消息服务暂不可用，请稍后重试。";
}

function isExpiredSession(error: unknown): boolean {
  return (
    (error instanceof ChannelRequestError ||
      error instanceof AuthRequestError) &&
    error.status === 401
  );
}

function isMissingChannel(error: unknown): boolean {
  return error instanceof ChannelRequestError && error.status === 404;
}

async function probeBrowserSession(signal?: AbortSignal): Promise<void> {
  await browserAuthClient.resolveSession(signal);
}

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(value));
}
