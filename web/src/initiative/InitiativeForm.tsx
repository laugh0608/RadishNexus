import { useState, type FormEvent } from "react";
import { useDraftGuard } from "../document/useDraftGuard";
import {
  initiativeClient,
  initiativeHealthLabels,
  initiativeStatusLabels,
  type InitiativeDetail,
  type InitiativeHealth,
  type InitiativeInput,
  type InitiativeStatus,
} from "./api";
import { useInitiativeWrite, type WriteHandlers } from "./useInitiativeWrite";
import { InitiativeOwnerPicker } from "./InitiativeOwnerPicker";

const transitions: Record<InitiativeStatus, InitiativeStatus[]> = {
  proposed: ["planned", "active", "canceled"],
  planned: ["active", "completed", "canceled"],
  active: ["completed", "canceled"],
  completed: [],
  canceled: [],
};

const blank: InitiativeInput = {
  title: "",
  summary: "",
  desiredOutcome: null,
  ownerUserID: null,
  ownerTeamID: null,
  status: "proposed",
  health: "unknown",
  startAt: null,
  targetAt: null,
  completedAt: null,
};

type Draft = { revision?: number; fields: Partial<InitiativeInput> };

export function InitiativeForm({
  workspaceID,
  initial,
  onClose,
  ...handlers
}: WriteHandlers & {
  workspaceID: string;
  initial?: InitiativeDetail;
  onClose?: () => void;
}) {
  const [draft, setDraft] = useState<Draft>();
  const action = useInitiativeWrite(handlers);
  const locked = action.busy || !!action.retry;
  useDraftGuard(!!draft || locked);
  const changed = draft && draft.revision !== initial?.revision;
  const values = { ...(initial ?? blank), ...draft?.fields };
  const directory = {
    workspaceID,
    onSessionExpired: handlers.onSessionExpired,
    onUnavailable: handlers.onDenied,
  };

  function edit(fields: Partial<InitiativeInput>) {
    if (locked) return;
    setDraft((current) => ({
      revision: current?.revision ?? initial?.revision,
      fields: { ...current?.fields, ...fields },
    }));
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || changed) return;
    const input: InitiativeInput = {
      title: values.title.trim(),
      summary: values.summary.trim(),
      desiredOutcome: values.desiredOutcome?.trim() || null,
      ownerUserID: values.ownerUserID?.trim() || null,
      ownerTeamID: values.ownerTeamID?.trim() || null,
      status: values.status,
      health: values.health,
      startAt: values.startAt,
      targetAt: values.targetAt,
      completedAt: values.status === "completed" ? values.completedAt : null,
    };
    action.run((client_operation_id) =>
      initial
        ? initiativeClient.update(workspaceID, initial.id, initial.revision, {
            ...input,
            client_operation_id,
          })
        : initiativeClient.create(workspaceID, {
            ...input,
            client_operation_id,
          }),
    );
  }
  return (
    <>
      {onClose ? (
        <button
          type="button"
          disabled={locked}
          onClick={() => {
            if (
              !draft ||
              window.confirm("收起后将丢弃未保存的草稿，确定收起？")
            )
              onClose();
          }}
        >
          收起创建表单
        </button>
      ) : null}
      {initial ? (
        <InitiativeStatusForm
          key={initial.revision}
          current={initial.status}
          disabled={locked || !!draft}
          onSubmit={(status) =>
            action.run((id) =>
              initiativeClient.status(
                workspaceID,
                initial.id,
                initial.revision,
                status,
                id,
              ),
            )
          }
        />
      ) : null}
      {action.message ? <p role="alert">{action.message}</p> : null}
      {action.retry ? (
        <button type="button" disabled={action.busy} onClick={action.retry}>
          重试原请求
        </button>
      ) : null}
      {changed && !action.retry && initial ? (
        <div role="alert">
          <p>
            当前版本已变化。请核对上方最新内容与下方草稿，确认保留哪些修改。
          </p>
          <button
            type="button"
            disabled={locked}
            onClick={() => setDraft({ ...draft, revision: initial.revision })}
          >
            已核对，继续编辑草稿
          </button>
        </div>
      ) : null}
      <form className="configuration-form initiative-form" onSubmit={submit}>
        <h2>{initial ? "编辑 Initiative" : "创建 Initiative"}</h2>
        <fieldset disabled={locked}>
          <label>
            <span>标题</span>
            <input
              required
              value={values.title}
              onChange={(e) => edit({ title: e.target.value })}
            />
          </label>
          <label>
            <span>摘要</span>
            <textarea
              value={values.summary}
              onChange={(e) => edit({ summary: e.target.value })}
            />
          </label>
          <label>
            <span>期望结果</span>
            <textarea
              value={values.desiredOutcome ?? ""}
              onChange={(e) => edit({ desiredOutcome: e.target.value })}
            />
          </label>
          <InitiativeOwnerPicker
            {...directory}
            kind="member"
            value={values.ownerUserID}
            onChange={(ownerUserID) => edit({ ownerUserID })}
          />
          <InitiativeOwnerPicker
            {...directory}
            kind="team"
            value={values.ownerTeamID}
            onChange={(ownerTeamID) => edit({ ownerTeamID })}
          />
          {initial ? null : (
            <label>
              <span>状态</span>
              <select
                value={values.status}
                onChange={(e) =>
                  edit({ status: e.target.value as InitiativeStatus })
                }
              >
                {Object.entries(initiativeStatusLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <span>健康度</span>
            <select
              value={values.health}
              onChange={(e) =>
                edit({ health: e.target.value as InitiativeHealth })
              }
            >
              {Object.entries(initiativeHealthLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <DateField
            label="开始时间"
            value={values.startAt}
            onChange={(startAt) => edit({ startAt })}
          />
          <DateField
            label="目标时间"
            value={values.targetAt}
            onChange={(targetAt) => edit({ targetAt })}
          />
          {!initial && values.status === "completed" ? (
            <DateField
              label="完成时间"
              value={values.completedAt}
              onChange={(completedAt) => edit({ completedAt })}
              required
            />
          ) : null}
        </fieldset>
        <button
          className="primary-button"
          disabled={locked || changed}
          type="submit"
        >
          {action.busy ? "正在提交…" : "保存"}
        </button>
        {initial && draft && !locked ? (
          <>
            {transitions[initial.status].length > 0 ? (
              <p>请先保存或放弃编辑，再流转状态。</p>
            ) : null}
            <button type="button" onClick={() => setDraft(undefined)}>
              放弃编辑
            </button>
          </>
        ) : null}
      </form>
    </>
  );
}

function InitiativeStatusForm({
  current,
  disabled,
  onSubmit,
}: {
  current: InitiativeStatus;
  disabled: boolean;
  onSubmit: (status: InitiativeStatus) => void;
}) {
  const options = transitions[current];
  const [status, setStatus] = useState<InitiativeStatus>(options[0] ?? current);
  if (options.length === 0) return <p>当前状态为终态，不能继续流转。</p>;
  return (
    <form
      className="configuration-form initiative-status-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) onSubmit(status);
      }}
    >
      <h2>状态流转</h2>
      <label>
        <span>下一状态</span>
        <select
          value={status}
          disabled={disabled}
          onChange={(event) =>
            setStatus(event.target.value as InitiativeStatus)
          }
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {initiativeStatusLabels[option]}
            </option>
          ))}
        </select>
      </label>
      <button className="secondary-button" disabled={disabled} type="submit">
        提交状态流转
      </button>
    </form>
  );
}

function DateField({
  label,
  value,
  required,
  onChange,
}: {
  label: string;
  value: string | null;
  required?: boolean;
  onChange: (value: string | null) => void;
}) {
  return (
    <label>
      <span>{label}</span>
      <input
        type="datetime-local"
        required={required}
        value={value ? toLocalInput(value) : ""}
        onChange={(e) => {
          const input = e.target.value;
          // Go formats whole seconds without a fractional part. Untouched timestamps retain their full precision.
          onChange(
            input
              ? new Date(input).toISOString().replace(/\.000Z$/, "Z")
              : null,
          );
        }}
      />
    </label>
  );
}

function toLocalInput(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "";
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
