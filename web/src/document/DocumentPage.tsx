import { ContextSourceNotice } from "../ContextSourceNotice";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  documentClient,
  documentAccessDenied,
  documentErrorMessage,
  documentsPath,
  DocumentError,
  format,
  type DocumentClient,
  type DocumentView,
  type HistoryItem,
  type Page,
  type Revision,
  type View,
  type WriteInput,
} from "./api";
import { useDraftGuard } from "./useDraftGuard";
import { MarkdownView } from "./MarkdownView";

function Source({ revision }: { revision: Revision }) {
  const [source, setSource] = useState(false);
  if (revision.view) return <MarkdownView view={revision.view} />;
  return (
    <div role="alert">
      <p>
        这个版本暂时无法安全展示：{revision.rendering_failure?.code}。原始
        Markdown 仍然保留。
      </p>
      <button type="button" onClick={() => setSource(!source)}>
        {source ? "收起源码" : "查看原始 Markdown"}
      </button>
      {source ? <pre>{revision.body_markdown}</pre> : null}
    </div>
  );
}
function DocumentSources({
  workspaceID,
  relations,
}: {
  workspaceID: string;
  relations: DocumentView["relations"];
}) {
  if (relations.length === 0)
    return <p className="document-help">暂无可见来源。</p>;
  return (
    <ul>
      {relations.map((r, i) => (
        <li key={i}>
          {r.visibility === "restricted" ? (
            "受限来源"
          ) : (
            <a
              href={`/workspaces/${encodeURIComponent(workspaceID)}/tickets/${encodeURIComponent(r.target.ref.id)}`}
            >
              {r.target.title}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

type HistoryPage = {
  cursors: readonly (string | undefined)[];
  page?: Page<HistoryItem>;
  error?: string;
};

const draftLabels = {
  clean: "编辑中",
  dirty: "未保存更改",
  pending: "保存待确认",
};

export function DocumentPage({
  workspaceID,
  documentID,
  client = documentClient,
  onSessionExpired,
}: {
  workspaceID: string;
  documentID: string;
  client?: DocumentClient;
  onSessionExpired: () => void;
}) {
  const [view, setView] = useState<DocumentView | null>(null),
    [title, setTitle] = useState(""),
    [body, setBody] = useState(""),
    [base, setBase] = useState(0),
    [editing, setEditing] = useState(false);
  const [failure, setFailure] = useState<{
    message: string;
    clearOnRead: boolean;
  } | null>(null);
  const error = failure?.message;
  const [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [denied, setDenied] = useState(false),
    [conflict, setConflict] = useState(false);
  const [preview, setPreview] = useState<View | null>(null),
    [history, setHistory] = useState<HistoryPage | null>(null),
    [selected, setSelected] = useState<Revision | null>(null);
  const [restoreConflictRevision, setRestoreConflictRevision] = useState<
    number | null
  >(null);
  const needsRestoreRead =
    restoreConflictRevision !== null &&
    (view?.current.revision ?? 0) < restoreConflictRevision;
  const [awaitingReadback, setAwaitingReadback] = useState(false);
  const showingPrevious = awaitingReadback || needsRestoreRead;
  const historyHead =
    history?.cursors.length === 1
      ? history.page?.items[0]?.revision
      : undefined;
  const [informationOpen, setInformationOpen] = useState(false);
  const [readOnlyReason, setReadOnlyReason] = useState("");
  const canWrite =
    view?.capabilities.write_document === true && !readOnlyReason;
  const informationButton = useRef<HTMLButtonElement>(null);
  const informationPanel = useRef<HTMLElement>(null);
  const readingScroll = useRef(0);
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const comparisonHeading = useRef<HTMLHeadingElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (informationOpen) informationPanel.current?.focus();
  }, [informationOpen]);
  useEffect(() => {
    if (history?.page) historyHeading.current?.focus();
  }, [history]);
  useEffect(() => {
    if (selected) comparisonHeading.current?.focus();
  }, [selected, restoreConflictRevision, needsRestoreRead]);
  useEffect(() => {
    if (editing) titleInput.current?.focus();
  }, [editing]);
  const closeInformation = () => {
    setInformationOpen(false);
    requestAnimationFrame(() => {
      informationButton.current?.focus({ preventScroll: true });
      window.scrollTo(0, readingScroll.current);
    });
  };
  const [pending, setPending] = useState<{
    kind: "save" | "restore";
    input: WriteInput;
  } | null>(null);
  const mounted = useRef(true),
    generation = useRef(0),
    knownRevision = useRef(0),
    busyRef = useRef(false),
    refreshAfterAction = useRef(false),
    previewRequest = useRef<AbortController | null>(null);
  const dirty =
    editing &&
    (title !== (view?.current.title ?? "") ||
      body !== (view?.current.body_markdown ?? ""));
  // A focus read can match the submitted text before its receipt arrives.
  const draftState =
    pending?.kind === "save" ? "pending" : dirty ? "dirty" : "clean";
  const draftRef = useRef<keyof typeof draftLabels>(draftState);
  useEffect(() => {
    draftRef.current = draftState;
  }, [draftState]);
  useDraftGuard(dirty || pending !== null);
  const clearDocument = useCallback((reason = "") => {
    generation.current++;
    // Keep the revision floor for this document even when access loss clears its content.
    setAwaitingReadback(false);
    previewRequest.current?.abort();
    draftRef.current = "clean";
    setInformationOpen(false);
    setNotice("");
    setView(null);
    setTitle("");
    setBody("");
    setBase(0);
    setEditing(false);
    setPreview(null);
    setHistory(null);
    setSelected(null);
    setRestoreConflictRevision(null);
    setPending(null);
    setConflict(false);
    setReadOnlyReason(reason);
  }, []);
  const fail = useCallback(
    (e: unknown, fromDocumentRead = false) => {
      if (!mounted.current) return;
      const accessLost = documentAccessDenied(e);
      setFailure({
        message: documentErrorMessage(e),
        clearOnRead: fromDocumentRead || accessLost,
      });
      if (accessLost) {
        clearDocument();
        setDenied(true);
        if (e instanceof DocumentError && e.status === 401) onSessionExpired();
      }
    },
    [clearDocument, onSessionExpired],
  );
  const baseRef = useRef(base);
  useEffect(() => {
    baseRef.current = base;
  }, [base]);
  const load = useCallback(
    (minimumRevision = 0) => {
      const ticket = ++generation.current;
      return Promise.resolve()
        .then(() => client.read(workspaceID, documentID))
        .then(
          (next) => {
            if (!mounted.current || ticket !== generation.current) return false;
            const required = Math.max(knownRevision.current, minimumRevision);
            if (next.current.revision < required) {
              if (!next.capabilities.write_document) clearDocument();
              fail(
                new DocumentError("当前正文版本落后，请重新读取最新版本。"),
                true,
              );
              return false;
            }
            knownRevision.current = next.current.revision;
            setAwaitingReadback(false);
            setView(next);
            setFailure((previous) => (previous?.clearOnRead ? null : previous));
            setDenied(false);
            if (!next.capabilities.write_document) {
              previewRequest.current?.abort();
              draftRef.current = "clean";
              setEditing(false);
              setPreview(null);
              setPending(null);
              setConflict(false);
              setFailure(null);
              setNotice("");
            }
            if (draftRef.current === "clean") {
              setTitle(next.current.title);
              setBody(next.current.body_markdown);
              setBase(next.current.revision);
            } else if (
              draftRef.current === "dirty" &&
              next.current.revision !== baseRef.current
            )
              setConflict(true);
            return true;
          },
          (e) => {
            if (ticket === generation.current) fail(e, true);
            return false;
          },
        );
    },
    [client, workspaceID, documentID, clearDocument, fail],
  );
  useEffect(() => {
    mounted.current = true;
    void load();
    const focus = () => {
      if (busyRef.current) refreshAfterAction.current = true;
      else void load();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) focus();
    };
    window.addEventListener("pageshow", restored);
    window.addEventListener("focus", focus);
    const visible = () => {
      if (document.visibilityState === "visible") focus();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      mounted.current = false;
      refreshAfterAction.current = false;
      window.removeEventListener("pageshow", restored);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [load]);
  const act = async (
    permission: "read" | "write",
    work: () => Promise<void>,
  ) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await work();
    } catch (e) {
      if (!mounted.current) return;
      if (
        permission === "write" &&
        e instanceof DocumentError &&
        e.status === 403 &&
        e.code !== "csrf_failed"
      ) {
        clearDocument(e.message);
        refreshAfterAction.current = false;
        await load();
      } else fail(e);
    } finally {
      busyRef.current = false;
      if (mounted.current) {
        setBusy(false);
        if (refreshAfterAction.current) {
          refreshAfterAction.current = false;
          void load();
        }
      }
    }
  };
  const write = async (kind: "save" | "restore") =>
    act("write", async () => {
      if (!view) return;
      const operation = pending ?? {
        kind,
        input:
          kind === "save"
            ? {
                client_operation_id: crypto.randomUUID(),
                base_revision: base,
                title,
                body_markdown: body,
                format_version: format,
              }
            : {
                client_operation_id: crypto.randomUUID(),
                base_revision: view.current.revision,
                restore_revision: selected!.revision,
                confirmed: true as const,
              },
      };
      setPending(operation);
      const ticket = ++generation.current;
      try {
        const result = await client[operation.kind](
          workspaceID,
          documentID,
          operation.input,
        );
        if (!mounted.current || ticket !== generation.current) return;
        setPending(null);
        setEditing(false);
        setConflict(false);
        setSelected(null);
        setRestoreConflictRevision(null);
        setHistory(null);
        setPreview(null);
        draftRef.current = "clean";
        // A replay can acknowledge a revision older than one already read on focus.
        knownRevision.current = Math.max(
          knownRevision.current,
          result.applied_revision,
        );
        setAwaitingReadback(true);
        setNotice(`本次操作已保存为版本 ${result.applied_revision}。`);
        await load();
      } catch (e) {
        if (!mounted.current || ticket !== generation.current) return;
        if (
          e instanceof DocumentError &&
          e.status !== undefined &&
          e.status < 500
        ) {
          setPending(null);
          if (e.status === 409) {
            if (operation.kind === "restore") {
              if (e.currentRevision === undefined) throw e;
              setNotice("");
              setRestoreConflictRevision(e.currentRevision);
              await load(e.currentRevision);
              return;
            }
            setConflict(true);
            await load();
          }
        }
        throw e;
      }
    });
  const loadHistory = (cursors: HistoryPage["cursors"] = [undefined]) =>
    act("read", async () => {
      const ticket = generation.current;
      setHistory({ cursors });
      setSelected(null);
      try {
        const page = await client.history(
          workspaceID,
          documentID,
          cursors.at(-1),
        );
        if (mounted.current && ticket === generation.current)
          setHistory({ cursors, page });
      } catch (e) {
        if (!mounted.current || ticket !== generation.current) return;
        if (documentAccessDenied(e)) throw e;
        setHistory({ cursors, error: documentErrorMessage(e) });
      }
    });
  const readHistory = (n: number) =>
    act("read", async () => {
      const ticket = generation.current;
      setSelected(null);
      const result = await client.revision(workspaceID, documentID, n);
      if (!mounted.current || ticket !== generation.current) return;
      const minimum = Math.max(
        n,
        historyHead ?? 0,
        view?.current.revision ?? 0,
        restoreConflictRevision ?? 0,
      );
      if (!(await load(minimum)) || !mounted.current) return;
      setInformationOpen(false);
      setRestoreConflictRevision(null);
      setSelected(result);
    });
  const getPreview = () =>
    act("write", async () => {
      if (!view) return;
      previewRequest.current?.abort();
      const controller = new AbortController();
      previewRequest.current = controller;
      try {
        const result = await client.preview(
          workspaceID,
          view.current.project.id,
          body,
          controller.signal,
        );
        if (mounted.current && !controller.signal.aborted) setPreview(result);
      } catch (e) {
        if (!controller.signal.aborted) throw e;
      }
    });
  const change = () => {
    previewRequest.current?.abort();
    setPreview(null);
    setNotice("");
  };
  const startEditing = () => {
    setInformationOpen(false);
    setEditing(true);
    setBase(view!.current.revision);
    setTitle(view!.current.title);
    setBody(view!.current.body_markdown);
  };
  const discardDraft = () => {
    if (!dirty || window.confirm("确定放弃未保存的草稿？")) {
      setEditing(false);
      setConflict(false);
      setTitle(view!.current.title);
      setBody(view!.current.body_markdown);
      setBase(view!.current.revision);
      setPreview(null);
    }
  };
  return (
    <main
      className={`document-workspace${informationOpen ? " document-workspace--information" : ""}`}
    >
      {view ? (
        <ContextSourceNotice
          workspaceID={workspaceID}
          entityType="document"
          entityID={documentID}
          onSessionExpired={onSessionExpired}
          onUnavailable={() =>
            fail(new DocumentError("当前无法访问这个文档。", 404))
          }
        />
      ) : null}
      <header className="document-toolbar">
        <nav aria-label="文档位置">
          <a href="/">工作区</a>
          {view ? (
            <>
              <span aria-hidden="true">/</span>
              <a href={documentsPath(workspaceID, view.current.project.id)}>
                项目文档
              </a>
            </>
          ) : null}
        </nav>
        {view ? (
          <div className="document-actions">
            {!editing ? (
              <button
                ref={informationButton}
                type="button"
                aria-expanded={informationOpen}
                aria-controls="document-information"
                onClick={() => {
                  if (informationOpen) closeInformation();
                  else {
                    readingScroll.current = window.scrollY;
                    setInformationOpen(true);
                  }
                }}
              >
                {informationOpen ? "收起信息" : "文档信息"}
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy || pending !== null}
              onClick={() => {
                if (informationOpen) setInformationOpen(false);
                void loadHistory();
              }}
            >
              版本历史
            </button>
            {editing ? (
              <>
                <button
                  type="button"
                  disabled={busy || pending !== null}
                  onClick={discardDraft}
                >
                  放弃草稿
                </button>
                <button
                  className="primary-button"
                  type="button"
                  disabled={
                    busy ||
                    conflict ||
                    !dirty ||
                    !title.trim() ||
                    pending !== null
                  }
                  onClick={() => void write("save")}
                >
                  保存新版本
                </button>
              </>
            ) : canWrite ? (
              <button
                className="primary-button"
                type="button"
                disabled={busy || pending !== null || awaitingReadback}
                onClick={startEditing}
              >
                编辑文档
              </button>
            ) : null}
          </div>
        ) : null}
      </header>
      {error ? (
        <p className="document-feedback document-feedback--error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="document-feedback" role="status">
          {notice}
        </p>
      ) : null}
      {awaitingReadback && !busy && (
        <p className="document-feedback" role="status">
          当前显示上次读取的正文。请先读取最新版本，再编辑或恢复。
        </p>
      )}
      {view && !canWrite ? (
        <p className="document-feedback" role="status">
          {readOnlyReason
            ? `${readOnlyReason} 本页已切换为只读。`
            : "当前文档为只读，可查看正文和版本历史。"}
        </p>
      ) : null}
      {!view ? (
        <section className="document-empty">
          <p className="section-kicker">Document</p>
          <h1>
            {denied
              ? "文档不可用"
              : error
                ? "文档暂时无法读取"
                : "正在读取文档"}
          </h1>
          <p>
            {denied
              ? "请返回工作区，查看当前可访问的内容。"
              : "读取成功后会显示文档及其当前版本。"}
          </p>
          <button type="button" disabled={busy} onClick={() => void load()}>
            重新读取
          </button>
        </section>
      ) : (
        <div className="document-content">
          <div
            className={`document-primary${editing ? " document-primary--editing" : ""}`}
          >
            {editing ? (
              <section className="document-editor" aria-label="编辑文档">
                <div className="document-metadata">
                  <span className="document-badge document-badge--warning">
                    {draftLabels[draftState]}
                  </span>
                  <span>基于版本 {base}</span>
                </div>
                <h1 className="visually-hidden">编辑文档</h1>
                <label className="document-title-input">
                  文档标题
                  <input
                    ref={titleInput}
                    disabled={busy || pending !== null}
                    value={title}
                    onChange={(e) => {
                      change();
                      setTitle(e.target.value);
                    }}
                  />
                </label>
                <div className="document-editor-tools">
                  <label htmlFor="document-markdown">Markdown 正文</label>
                  <button
                    type="button"
                    disabled={busy || pending !== null}
                    onClick={() => void getPreview()}
                  >
                    预览草稿
                  </button>
                </div>
                <textarea
                  id="document-markdown"
                  rows={16}
                  disabled={busy || pending !== null}
                  value={body}
                  onChange={(e) => {
                    change();
                    setBody(e.target.value);
                  }}
                  aria-describedby="draft-help"
                />
                <p className="document-help" id="draft-help">
                  草稿仅保留在当前页面，离开前请保存或放弃。支持基础
                  Markdown，图片、HTML、表格等扩展不受支持。
                </p>
                {preview ? (
                  <section className="document-panel" aria-label="草稿预览">
                    <h2>草稿预览</h2>
                    <MarkdownView view={preview} />
                  </section>
                ) : null}
                {conflict ? (
                  <section
                    className="document-panel document-conflict"
                    role="alert"
                  >
                    <h2>请比较最新版本与本地草稿</h2>
                    <p>
                      草稿仍保留在上方。当前版本 {view.current.revision}
                      ，草稿基于版本 {base}。请手动调整后确认重新应用。
                    </p>
                    <h3>{view.current.title}</h3>
                    <pre>{view.current.body_markdown}</pre>
                    <button
                      className="primary-button"
                      type="button"
                      disabled={busy || pending !== null}
                      onClick={() => {
                        setBase(view.current.revision);
                        setConflict(false);
                        setNotice("已选择以最新版本为基础，请确认草稿后保存。");
                      }}
                    >
                      基于最新版本重新应用草稿
                    </button>
                  </section>
                ) : null}
              </section>
            ) : (
              <article className="document-article">
                <header className="document-heading">
                  <h1>{view.current.title}</h1>
                  <div className="document-metadata">
                    <span className="document-badge">
                      {showingPrevious ? "上次读取 · " : ""}版本{" "}
                      {view.current.revision}
                    </span>
                    <span>
                      {view.current.created_by.id} 更新于{" "}
                      <time dateTime={view.current.created_at}>
                        {new Date(view.current.created_at).toLocaleString()}
                      </time>
                    </span>
                  </div>
                  {view.relations.length ? (
                    <div
                      className="document-source-links"
                      aria-label="文档来源"
                    >
                      {" "}
                      <DocumentSources
                        workspaceID={workspaceID}
                        relations={view.relations}
                      />
                    </div>
                  ) : null}
                </header>
                <Source key={view.current.revision} revision={view.current} />
              </article>
            )}
            {pending ? (
              <section
                className="document-panel document-conflict"
                role="alert"
              >
                <h2>提交结果尚未确认</h2>
                <p>
                  已保留原输入与操作标识，请重试原操作。确认结果前不能继续修改。
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void write(pending.kind)}
                >
                  重试原操作
                </button>
              </section>
            ) : null}
            {history ? (
              <section className="document-panel" aria-label="版本历史">
                <h2 ref={historyHeading} tabIndex={-1}>
                  版本历史
                </h2>
                {history.page ? (
                  <>
                    {historyHead !== undefined &&
                      historyHead > view.current.revision && (
                        <p className="document-help" role="status">
                          历史中已有版本 {historyHead}，当前显示版本{" "}
                          {view.current.revision}
                          。选择版本对比时会重新读取正文。
                        </p>
                      )}
                    {historyHead !== undefined &&
                      historyHead < view.current.revision && (
                        <div className="configuration-actions">
                          <span role="status">
                            正文已更新到版本 {view.current.revision}
                            ，历史列表仍从版本 {historyHead} 开始。
                          </span>
                          <button
                            type="button"
                            disabled={busy || pending !== null}
                            onClick={() => void loadHistory()}
                          >
                            刷新版本历史
                          </button>
                        </div>
                      )}
                    <ol>
                      {history.page.items.map((item) => (
                        <li key={item.revision}>
                          <button
                            type="button"
                            disabled={busy || pending !== null}
                            onClick={() => void readHistory(item.revision)}
                          >
                            版本 {item.revision} · {item.title}
                          </button>
                          <span>
                            {" "}
                            {item.created_by.id} ·{" "}
                            {new Date(item.created_at).toLocaleString()}
                            {item.restored_from_revision
                              ? ` · 恢复自版本 ${item.restored_from_revision}`
                              : ""}
                          </span>
                        </li>
                      ))}
                    </ol>
                    <nav
                      className="discovery-pagination"
                      aria-label="版本历史分页"
                    >
                      <button
                        type="button"
                        disabled={
                          busy ||
                          pending !== null ||
                          history.cursors.length === 1
                        }
                        onClick={() =>
                          void loadHistory(history.cursors.slice(0, -1))
                        }
                      >
                        较新版本
                      </button>
                      <span aria-live="polite">
                        第 {history.cursors.length} 页
                      </span>
                      <button
                        type="button"
                        disabled={
                          busy || pending !== null || !history.page.next_cursor
                        }
                        onClick={() => {
                          const after = history.page?.next_cursor;
                          if (after)
                            void loadHistory([...history.cursors, after]);
                        }}
                      >
                        更早版本
                      </button>
                    </nav>
                  </>
                ) : history.error !== undefined ? (
                  <>
                    <p role="alert">{history.error}</p>
                    <div className="configuration-actions">
                      <button
                        type="button"
                        disabled={busy || pending !== null}
                        onClick={() => void loadHistory(history.cursors)}
                      >
                        重试本页历史
                      </button>
                      {history.cursors.length > 1 && (
                        <button
                          type="button"
                          disabled={busy || pending !== null}
                          onClick={() => void loadHistory()}
                        >
                          返回最新历史
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <p role="status">正在读取版本历史…</p>
                )}
              </section>
            ) : null}
            {selected ? (
              <section className="document-panel" aria-label="历史版本">
                <h2 ref={comparisonHeading} tabIndex={-1}>
                  历史版本 {selected.revision} · {selected.title}
                </h2>
                {restoreConflictRevision !== null && canWrite && !pending && (
                  <p role="alert">
                    {needsRestoreRead
                      ? `恢复未执行。文档已有版本 ${restoreConflictRevision}，请先读取最新版本。`
                      : `恢复未执行。正文已更新到版本 ${view.current.revision}，请重新对比后再确认。`}
                  </p>
                )}
                <Source key={selected.revision} revision={selected} />
                <h3>
                  {showingPrevious ? "上次读取版本" : "当前版本"}{" "}
                  {view.current.revision} · {view.current.title}
                </h3>
                <Source
                  key={`current-${view.current.revision}`}
                  revision={view.current}
                />
                {canWrite ? (
                  <>
                    <p>
                      恢复会将所选历史内容追加为新版本，保留现有历史。未保存草稿需先保存或放弃。
                    </p>
                    <button
                      type="button"
                      disabled={
                        busy ||
                        showingPrevious ||
                        dirty ||
                        pending !== null ||
                        selected.view === null
                      }
                      onClick={() => {
                        if (
                          window.confirm(
                            `以当前版本 ${view.current.revision} 为基础，将版本 ${selected.revision} 的内容恢复为新版本？`,
                          )
                        )
                          void write("restore");
                      }}
                    >
                      确认恢复为新版本
                    </button>
                  </>
                ) : null}
              </section>
            ) : null}

            <footer className="document-reading-footer">
              <span>
                {showingPrevious ? "上次读取版本" : "当前已保存版本"}{" "}
                {view.current.revision}
              </span>
              <button
                type="button"
                disabled={busy || pending !== null}
                onClick={() => void load(restoreConflictRevision ?? 0)}
              >
                读取最新版本
              </button>
            </footer>
          </div>
          {informationOpen ? (
            <aside
              id="document-information"
              className="document-information"
              ref={informationPanel}
              tabIndex={-1}
              aria-label="文档信息"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  closeInformation();
                }
              }}
            >
              <div className="document-information-heading">
                <h2>文档信息</h2>
                <button type="button" onClick={closeInformation}>
                  返回阅读
                </button>
              </div>
              <h3 className="document-information-title">
                {view.current.title}
              </h3>
              <section>
                <h3>可见范围</h3>
                <p>Project 可读成员</p>
                <p className="document-help">引用不会授予额外权限。</p>
              </section>
              <section>
                <h3>来源 Ticket</h3>{" "}
                <DocumentSources
                  workspaceID={workspaceID}
                  relations={view.relations}
                />
              </section>
              <section>
                <h3>最近活动</h3>
                {view.timeline.length === 0 ? (
                  <p className="document-help">暂无可见活动。</p>
                ) : null}
                <ol>
                  {view.timeline.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        disabled={busy || pending !== null}
                        onClick={() => void readHistory(item.revision)}
                      >
                        版本 {item.revision} ·{" "}
                        {item.restored_from_revision
                          ? `恢复自版本 ${item.restored_from_revision}`
                          : item.activity_type === "document.created"
                            ? "创建"
                            : "保存"}
                      </button>{" "}
                      {item.imported ? "· 导入历史 " : ""}· {item.actor.id} ·{" "}
                      {new Date(item.occurred_at).toLocaleString()}
                    </li>
                  ))}
                </ol>
              </section>
            </aside>
          ) : null}
        </div>
      )}
    </main>
  );
}
