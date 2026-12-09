import { useLayoutEffect, useRef, useState } from "react";
import {
  documentAccessDenied,
  documentClient,
  DocumentError,
  documentErrorMessage,
  documentPath,
  format,
  type View,
  type WriteInput,
} from "./api";
import { MarkdownView } from "./MarkdownView";
import { useDraftGuard } from "./useDraftGuard";

export function useTicketDocumentCreation({
  workspaceID,
  ticketID,
  projectID,
  onSessionExpired,
  accessLost,
  canCreate,
  onRecheck,
  onCreated,
  onUnavailable,
}: {
  workspaceID: string;
  ticketID: string;
  projectID?: string;
  onSessionExpired: () => void;
  accessLost: boolean;
  canCreate: boolean | undefined;
  onRecheck: () => void;
  onCreated: () => void;
  onUnavailable: () => void;
}) {
  const [title, setTitle] = useState(""),
    [body, setBody] = useState(""),
    [preview, setPreview] = useState<View | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState<WriteInput | null>(null),
    [created, setCreated] = useState<string | null>(null),
    [refusal, setRefusal] = useState("");
  const active = useRef<AbortController | null>(null);
  const clearForm = (createdID: string | null = null) => {
    setTitle("");
    setBody("");
    setPreview(null);
    setPending(null);
    setCreated(createdID);
    setError("");
  };
  const unavailable = accessLost || canCreate === false;
  const [wasUnavailable, setWasUnavailable] = useState(unavailable);
  if (wasUnavailable !== unavailable) {
    setWasUnavailable(unavailable);
    if (unavailable) {
      clearForm();
      if (accessLost) setRefusal("");
      setBusy(false);
    }
  }
  useLayoutEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [unavailable],
  );
  useDraftGuard(title !== "" || body !== "" || pending !== null);
  const run = async (create: boolean) => {
    if (!projectID || !canCreate || active.current || refusal) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    try {
      if (create) {
        const input = pending ?? {
          client_operation_id: crypto.randomUUID(),
          title,
          body_markdown: body,
          format_version: format,
        };
        setCreated(null);
        setPending(input);
        const result = await documentClient.create(
          workspaceID,
          ticketID,
          input,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        clearForm(result.ref.id);
        onCreated();
      } else {
        const view = await documentClient.preview(
          workspaceID,
          projectID,
          body,
          controller.signal,
        );
        if (!controller.signal.aborted) setPreview(view);
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      if (documentAccessDenied(e)) {
        clearForm();
        if (e.status === 401) {
          onUnavailable();
          onSessionExpired();
        } else {
          setRefusal(documentErrorMessage(e));
          onRecheck();
        }
      } else {
        setError(documentErrorMessage(e));
        if (
          e instanceof DocumentError &&
          e.status !== undefined &&
          e.status < 500
        )
          setPending(null);
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  };
  if (!projectID || (!canCreate && !refusal)) return null;
  return (
    <section aria-label="创建设计文档">
      <h3>创建设计文档</h3>
      {refusal ? (
        <p role="status">{refusal} 文档表单已关闭，仍可查看工单和可见关联。</p>
      ) : (
        <>
          <p>
            文档及全部历史对当前 Project
            的可读成员开放。请确认填写内容适合此范围。
          </p>
          <p>草稿仅在当前页面保留，刷新或退出后丢失。</p>
          <label>
            文档标题
            <input
              value={title}
              disabled={busy || pending !== null}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Markdown 正文
            <textarea
              rows={8}
              value={body}
              disabled={busy || pending !== null}
              onChange={(e) => {
                setBody(e.target.value);
                setPreview(null);
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy || pending !== null}
            onClick={() => void run(false)}
          >
            预览文档
          </button>
          <button
            type="button"
            disabled={busy || !title.trim()}
            onClick={() => void run(true)}
          >
            {pending ? "重试原创建操作" : "创建设计文档"}
          </button>
        </>
      )}
      {error ? <p role="alert">{error}</p> : null}
      {preview ? <MarkdownView view={preview} /> : null}
      {created ? (
        <p role="status">
          文档已创建。
          <a href={documentPath(workspaceID, created)}>打开设计文档</a>
        </p>
      ) : null}
    </section>
  );
}
