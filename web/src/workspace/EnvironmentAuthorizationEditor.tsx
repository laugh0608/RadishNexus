import { useEffect, useRef, useState } from "react";
import { AuthRequestError } from "../auth/api";
import type {
  AuthorizationMember,
  DeliveryConfigurationClient,
  DeliveryObject,
} from "./delivery-configuration-api";

type AuthorizationOperation = {
  method: "PUT" | "DELETE";
  body: {
    client_operation_id: string;
    expected_authorization: AuthorizationMember["authorization"];
    confirmed: true;
  };
};

export function EnvironmentAuthorizationEditor({
  workspaceID,
  workspaceName,
  environment,
  userID,
  currentUserID,
  available,
  onPendingChange,
  onObserved,
  client,
  onChanged,
  onSessionExpired,
  onUnavailable,
}: {
  workspaceID: string;
  workspaceName: string;
  environment: DeliveryObject;
  userID: string;
  currentUserID: string;
  // The manager sequences the environment and directory reads. A standalone editor handles focus itself.
  available?: boolean;
  onPendingChange?: (pending: boolean) => void;
  onObserved?: (member: AuthorizationMember | null) => void;
  client: DeliveryConfigurationClient;
  onChanged: () => void;
  onSessionExpired: () => void;
  onUnavailable: () => void;
}) {
  const [member, setMember] = useState<AuthorizationMember | null>(null);
  const [revision, setRevision] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [readError, setReadError] = useState("");
  const [pending, setPending] = useState<AuthorizationOperation | null>(null);
  const pendingRef = useRef(pending);
  const busyRef = useRef(false);
  const alive = useRef(true);
  const reader = useRef<AbortController | null>(null);
  function setOperation(operation: AuthorizationOperation | null) {
    pendingRef.current = operation;
    setPending(operation);
    onPendingChange?.(operation !== null);
  }
  function refreshAuthorization() {
    setRevision((v) => v + 1);
    onChanged();
  }
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      reader.current?.abort();
    };
  }, []);
  useEffect(() => {
    const load = () => {
      reader.current?.abort();
      setMember(null);
      onObserved?.(null);
      setReadError("");
      setConfirmed(false);
      if (available === false) return;
      const controller = new AbortController();
      reader.current = controller;
      void client
        .authorization(workspaceID, environment.id, userID, controller.signal)
        .then(
          (value) => {
            if (controller.signal.aborted) return;
            setMember(value);
            onObserved?.(value);
          },
          (error) => {
            if (controller.signal.aborted) return;
            if (error instanceof AuthRequestError && error.status === 401) {
              pendingRef.current = null;
              setMember(null);
              setConfirmed(false);
              setMessage(null);
              setPending(null);
              onPendingChange?.(false);
              onSessionExpired();
            } else if (
              error instanceof AuthRequestError &&
              (error.status === 403 || error.status === 404)
            )
              onUnavailable();
            else
              setReadError(
                error instanceof Error
                  ? error.message
                  : "无法读取当前授权，请刷新。",
              );
          },
        );
    };
    load();
    const focus = () => {
      if (!pendingRef.current) load();
    };
    if (available === undefined) window.addEventListener("focus", focus);
    return () => {
      reader.current?.abort();
      window.removeEventListener("focus", focus);
    };
  }, [
    client,
    workspaceID,
    environment.id,
    available,
    onObserved,
    onPendingChange,
    userID,
    revision,
    onSessionExpired,
    onUnavailable,
  ]);
  const canApply = (method: AuthorizationOperation["method"]) =>
    method === "PUT"
      ? environment.canGrant && !!member?.eligible
      : environment.canRevoke;
  const send = async (operation: AuthorizationOperation) => {
    if (
      busyRef.current ||
      available === false ||
      !member ||
      !canApply(operation.method)
    )
      return;
    const retry = pendingRef.current !== null;
    busyRef.current = true;
    setBusy(true);
    setMessage(null);
    reader.current?.abort();
    setOperation(operation);
    setConfirmed(false);
    try {
      await client.changeAuthorization(
        workspaceID,
        environment.id,
        userID,
        operation.method,
        operation.body,
      );
      if (!alive.current) return;
      setOperation(null);
      setMessage("原请求已处理。");
      refreshAuthorization();
    } catch (error) {
      if (!alive.current) return;
      if (error instanceof AuthRequestError && error.status === 401) {
        setOperation(null);
        setMember(null);
        setMessage(null);
        onSessionExpired();
        return;
      }
      if (
        error instanceof AuthRequestError &&
        error.status === 403 &&
        error.code === "csrf_failed"
      ) {
        if (!retry) setOperation(null);
        setMessage(
          retry
            ? "本次重试未通过安全校验，先前的结果仍未确认。"
            : "安全校验失败，请核对登录状态后重新确认。",
        );
        return;
      }
      if (
        error instanceof AuthRequestError &&
        (error.status === 403 || error.status === 404)
      ) {
        onUnavailable();
        return;
      }
      if (
        error instanceof AuthRequestError &&
        error.status !== undefined &&
        error.status < 500
      ) {
        if (!retry) setOperation(null);
        refreshAuthorization();
      }
      setMessage(
        error instanceof Error
          ? error.message
          : "结果尚未确认，请按原请求重试。",
      );
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const begin = (method: "PUT" | "DELETE") => {
    if (!confirmed || !member || pendingRef.current) return;
    void send({
      method,
      body: {
        client_operation_id: crypto.randomUUID(),
        expected_authorization: member.authorization,
        confirmed: true,
      },
    });
  };
  if (available === false) return null;
  return (
    <section className="configuration-panel" aria-label="单成员环境授权">
      <h4>确认环境记录权</h4>
      <p>
        {workspaceName} · {environment.name}（{environment.key} / staging）
      </p>
      {member ? (
        <>
          <p>
            {member.name} · {member.id}
            {member.id === currentUserID ? " · 你本人" : ""}
          </p>
          <p>
            当前授权：
            {member.authorization?.status === "active"
              ? "已授予"
              : member.authorization?.status === "revoked"
                ? "已撤销"
                : "尚未授予"}
            。{!member.eligible ? "该成员当前不可被授予权限。" : ""}
          </p>
          {member.authorization && <p>授权 ID：{member.authorization.id}</p>}
          <p>
            授予允许此成员记录外部已完成的 staging
            部署结果。撤销将阻止后续记录，保留已有部署历史的读取。
          </p>
          <fieldset disabled={busy || pending !== null}>
            <label className="configuration-checkbox">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              我已确认目标环境、成员与授权影响
            </label>
            <div className="configuration-actions">
              <button
                type="button"
                disabled={
                  !confirmed ||
                  !environment.canGrant ||
                  !member.eligible ||
                  member.authorization?.status === "active"
                }
                onClick={() => begin("PUT")}
              >
                授予记录权
              </button>
              <button
                type="button"
                disabled={
                  !confirmed ||
                  !environment.canRevoke ||
                  member.authorization?.status !== "active"
                }
                onClick={() => begin("DELETE")}
              >
                撤销记录权
              </button>
            </div>
          </fieldset>
        </>
      ) : readError ? (
        <p role="alert">{readError}</p>
      ) : (
        <p role="status">正在读取当前授权…</p>
      )}
      {pending && !busy ? (
        <div>
          <p>
            原请求：{pending.method === "PUT" ? "授予记录权" : "撤销记录权"} ·{" "}
            {userID} · 原授权 {pending.body.expected_authorization?.id ?? "无"}
          </p>
          {member && !canApply(pending.method) && (
            <p>
              {pending.method === "PUT"
                ? "当前环境或成员不可重试授予，请核对最新授权。"
                : "当前不可重试撤销，请核对最新授权。"}
            </p>
          )}
          <p role="alert">
            结果尚未确认，原请求可能已经写入。重试会使用同一请求。放弃仅清除本地待确认请求。
          </p>
          <div className="configuration-actions">
            <button
              type="button"
              disabled={!member || !canApply(pending.method)}
              onClick={() => void send(pending)}
            >
              按原请求重试
            </button>
            <button
              type="button"
              onClick={() => {
                setOperation(null);
                setMessage(null);
                refreshAuthorization();
              }}
            >
              放弃本次待确认请求并刷新
            </button>
          </div>
        </div>
      ) : null}
      <p role="status">{busy ? "正在处理授权…" : message}</p>
      {!busy ? (
        <button
          type="button"
          onClick={() => {
            setMessage(null);
            refreshAuthorization();
          }}
        >
          重新读取授权
        </button>
      ) : null}
    </section>
  );
}
