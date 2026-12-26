import { collaborationPagePath } from "../collaboration/api";
import {
  requestStatus,
  useExecutionWrite,
} from "../collaboration/execution-write";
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
import { ConfigurationName } from "../workspace/configuration-ui";
import { useChannelDrafts } from "./channel-drafts";
import { readChannelIdentity } from "./channel-identity";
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
  const reconnect = useRef<((unavailableID?: string) => void) | null>(null);
  const [unavailableID, setUnavailableID] = useState<string>();
  const [state, dispatch] = useReducer(channelPageReducer, {
    status: "connecting",
  });
  const [realtimeStatus, setRealtimeStatus] = useState<
    "connecting" | "live" | "reconnecting"
  >("connecting");
  const historyRead = useRef<AbortController | null>(null);
  const loseChannelAccess = useRef<((message: string) => void) | undefined>(
    undefined,
  );
  const reloadChannel = useCallback(() => reconnect.current?.(), []);
  const onChannelUnavailable = useCallback(
    () => loseChannelAccess.current?.("当前无法访问这个频道。"),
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

  const [threadSending, setThreadSending] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [discussion, setDiscussion] = useState<MessageDiscussion | null>(null);
  const discussionRequest = useRef<AbortController | null>(null);
  const forgetDiscussion = useCallback(() => {
    discussionRequest.current?.abort();
    setDiscussion(null);
    setThreadSending(false);
  }, []);

  const expireSession = useCallback(() => {
    loseChannelAccess.current?.("登录已失效，请重新登录。");
    onSessionExpired();
  }, [onSessionExpired]);

  const executionWrite = useExecutionWrite({ onSessionExpired: expireSession });
  const clearExecution = executionWrite.clear;
  const {
    threadDraft,
    setThreadDraft,
    ticketEditor,
    clearDrafts,
    forgetSource,
  } = useChannelDrafts(state, executionWrite.pending?.target, clearExecution);

  const onSourceUnavailable = useCallback(
    (id: string) => {
      forgetSource(id);
      reloadChannel();
    },
    [forgetSource, reloadChannel],
  );

  const clearInteractiveState = useCallback(() => {
    setMessageBody("");
    setMessageError(null);
    setMessageNotice(null);
    setPendingMessage(null);
    setMessageSending(false);
    clearDrafts();
    setThreadError(null);
    forgetDiscussion();
  }, [clearDrafts, forgetDiscussion]);

  useEffect(() => {
    let epoch = 0;
    let suspended = false;
    let loaded = false;
    let connection: ChannelRealtimeConnection | null = null;
    let failureProbeController: AbortController | null = null;

    const disconnect = () => {
      epoch++;
      loaded = false;
      connection?.close();
      connection = null;
      historyRead.current?.abort();
      failureProbeController?.abort();
      discussionRequest.current?.abort();
    };

    const fail = (message: string, revoked = false) => {
      disconnect();
      if (revoked) {
        clearInteractiveState();
        clearExecution();
      }
      dispatch({ type: "failed", message });
    };
    loseChannelAccess.current = (message) => fail(message, true);

    const connect = (deniedLocation?: string) => {
      disconnect();
      setUnavailableID(deniedLocation);
      const currentEpoch = epoch;
      let initialReadySeen = false;
      let failureProbedSinceReady = false;
      dispatch({ type: "connect" });
      setOlderLoading(false);
      setOlderError(null);
      setMessageSending(false);
      forgetDiscussion();
      setRealtimeStatus("connecting");

      try {
        connection = realtimeClient.connect(workspaceID, channelID, {
          onReady: () => {
            if (currentEpoch !== epoch) return;
            failureProbedSinceReady = false;
            setRealtimeStatus("live");
            if (initialReadySeen) return;
            initialReadySeen = true;
            dispatch({ type: "ready" });
            historyRead.current = new AbortController();
            const signal = historyRead.current.signal;
            // Keep buffering SSE until both the identity and the history are readable.
            void Promise.all([
              client.listMessages(workspaceID, channelID, undefined, signal),
              readChannelIdentity(workspaceID, channelID, signal),
            ]).then(
              ([page, identity]) => {
                if (signal.aborted) return;
                if (
                  deniedLocation &&
                  page.messages.some((message) => message.id === deniedLocation)
                ) {
                  fail("消息定位与频道历史不一致，请重新读取频道。");
                  return;
                }
                loaded = true;
                dispatch({ type: "history-loaded", page, identity });
              },
              (error: unknown) => {
                if (signal.aborted) return;
                if (requestStatus(error) === 401) expireSession();
                else fail(channelErrorMessage(error), isReadDenied(error));
              },
            );
          },
          onMessageCreated: (message) => {
            if (currentEpoch !== epoch) {
              return;
            }
            if (!initialReadySeen) {
              loseChannelAccess.current?.(
                "服务返回的实时消息不符合当前契约，请重新读取 Channel。",
              );
              return;
            }
            dispatch({ type: "message-created", message });
          },
          onResyncRequired: () => {
            if (currentEpoch === epoch) {
              connect();
            }
          },
          onAccessRevoked: () => {
            if (currentEpoch === epoch) {
              loseChannelAccess.current?.(
                "该 Channel 不存在，或你当前已没有读取权限。",
              );
            }
          },
          onConnectionError: () => {
            if (currentEpoch !== epoch || failureProbedSinceReady) {
              return;
            }
            failureProbedSinceReady = true;
            forgetDiscussion();
            setRealtimeStatus("reconnecting");
            failureProbeController?.abort();
            failureProbeController = new AbortController();
            const signal = failureProbeController.signal;
            void probeSession(signal)
              .then(() => {
                if (!signal.aborted)
                  return client.listMessages(
                    workspaceID,
                    channelID,
                    undefined,
                    signal,
                  );
              })
              .catch((error: unknown) => {
                if (signal.aborted || currentEpoch !== epoch) return;
                if (requestStatus(error) === 401) expireSession();
                else if (isReadDenied(error))
                  fail(channelErrorMessage(error), true);
              });
          },
          onContractError: (error) => {
            if (currentEpoch === epoch) {
              loseChannelAccess.current?.(error.userMessage);
            }
          },
        });
      } catch (error) {
        fail(channelErrorMessage(error));
      }
    };

    const recheck = () => {
      if (suspended) return;
      if (document.visibilityState !== "visible") {
        forgetDiscussion();
      } else if (loaded) {
        connect();
      }
    };
    const hide = () => {
      suspended = true;
      reconnect.current = null;
      disconnect();
      dispatch({ type: "connect" });
    };
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      suspended = false;
      reconnect.current = connect;
      connect();
    };
    reconnect.current = connect;
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    connect();
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
      reconnect.current = null;
      loseChannelAccess.current = undefined;
      disconnect();
    };
  }, [
    channelID,
    client,
    forgetDiscussion,
    expireSession,
    probeSession,
    realtimeClient,
    clearInteractiveState,
    clearExecution,
    workspaceID,
    userID,
  ]);

  const revokeVisibleState = (
    error: unknown,
    scope: "read" | "send" | { source: string },
  ): boolean => {
    const status = requestStatus(error);
    if (status === 401) {
      expireSession();
      return true;
    }
    if (status === 404 || (scope === "read" && status === 403)) {
      if (typeof scope === "object") {
        // A private reply may disappear while the channel remains readable.
        forgetDiscussion();
        forgetSource(scope.source);
        setThreadError(null);
        reloadChannel();
      } else {
        loseChannelAccess.current?.(channelErrorMessage(error));
      }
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
      if (!signal.aborted && !revokeVisibleState(error, "read")) {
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
      if (!readSignal?.aborted && !revokeVisibleState(error, "send")) {
        setMessageError(channelErrorMessage(error));
      }
    } finally {
      if (!readSignal?.aborted) setMessageSending(false);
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
    if (threadDraft?.source.id === messageID) setThreadDraft(null);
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
      if (!revokeVisibleState(error, { source: messageID })) {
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
        threadDraft.source.id,
        { title: threadDraft.title, visibility: threadDraft.visibility },
        signal,
      );
      if (signal.aborted) return;
      setThreadDraft(null);
      setDiscussion({
        messageID: threadDraft.source.id,
        status: "visible",
        created: true,
        thread,
      });
    } catch (error) {
      if (
        signal.aborted ||
        revokeVisibleState(error, { source: threadDraft.source.id })
      )
        return;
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
          threadDraft.source.id,
          signal,
        );
        if (signal.aborted) return;
        if (existing !== null) {
          setThreadDraft(null);
          setThreadError(null);
          setDiscussion({
            messageID: threadDraft.source.id,
            status: "visible",
            created: false,
            confirmed: true,
            thread: existing,
          });
        } else {
          setThreadError("Thread 创建结果尚未确认，请重试原操作。");
        }
      } catch (confirmationError) {
        if (
          signal.aborted ||
          revokeVisibleState(confirmationError, {
            source: threadDraft.source.id,
          })
        )
          return;
        setThreadError(channelErrorMessage(confirmationError));
      }
    } finally {
      if (!signal.aborted) setThreadSending(false);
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

  const { channel, project } = state.identity;
  return (
    <main className="channel-layout">
      <ContextSourceNotice
        workspaceID={workspaceID}
        entityType="channel"
        entityID={channelID}
        onSessionExpired={expireSession}
        onUnavailable={onChannelUnavailable}
      />
      {userID ? (
        <ConfigurationLauncher
          workspaceID={workspaceID}
          kind="channel"
          id={channelID}
          userID={userID}
          onSessionExpired={expireSession}
          onChanged={reloadChannel}
          onUnavailable={onChannelUnavailable}
          navigate={(path) => navigate?.(path)}
        />
      ) : null}
      <section className="channel-hero" aria-labelledby="channel-title">
        <div>
          <p className="section-kicker">Canonical Channel history</p>
          <h1 id="channel-title">{channel.name}</h1>
          {channel.status === "archived" && <p>频道已归档</p>}
          <p>
            所属项目{" "}
            <strong>
              <ConfigurationName object={project} />
            </strong>
            {project.status === "archived" && " · 已归档"}{" "}
            <code>{project.id}</code>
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
        onSessionExpired={expireSession}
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
            ticketEditor={(source) => ticketEditor(source, true)}
            unavailableID={unavailableID}
            onLocationDenied={(id) => {
              forgetSource(id);
              // The separate location read can lose access after history was read.
              // Recheck the conflicting list once, without repeating the denied lookup.
              if (state.messages.some((message) => message.id === id))
                reconnect.current?.(id);
            }}
            key={`${workspaceID}/${channelID}`}
            workspace={workspaceID}
            channel={channelID}
            renderDiscussion={renderDiscussion}
            onSessionExpired={expireSession}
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
                const editingThread = threadDraft?.source.id === message.id;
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
                        editor={ticketEditor(message)}
                        workspace={workspaceID}
                        channel={channelID}
                        message={message.id}
                        onSessionExpired={expireSession}
                        onSourceUnavailable={onSourceUnavailable}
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
                                    source: {
                                      id: message.id,
                                      createdAt: message.createdAt,
                                    },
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
  return error instanceof ChannelRequestError ||
    error instanceof AuthRequestError
    ? error.userMessage
    : "消息服务暂不可用，请稍后重试。";
}

function isReadDenied(error: unknown): boolean {
  const status = requestStatus(error);
  return status === 403 || status === 404;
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
