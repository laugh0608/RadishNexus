import { useCallback, useState, type FormEvent } from "react";
import { usePage } from "../workspace/configuration-hooks";
import { PageControls, PageReadError } from "../workspace/configuration-ui";
import {
  initiativeClient,
  initiativePagePath,
  initiativeStatusLabels,
  initiativeHealthLabels,
  type Initiative,
  type InitiativeHealth,
  type InitiativeInput,
  type InitiativeStatus,
} from "./api";
import { useAction } from "../workspace/configuration-hooks";

export function InitiativeListPage({
  workspaceID,
  isOwner,
  onSessionExpired,
}: {
  workspaceID: string;
  isOwner: boolean;
  onSessionExpired: () => void;
}) {
  const [created, setCreated] = useState(0);
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      initiativeClient.list(workspaceID, after, signal),
    [workspaceID],
  );
  const page = usePage(load, onSessionExpired, {
    refreshKey: created,
    restartOnCursorConflict: true,
  });
  const [showCreate, setShowCreate] = useState(false);
  return (
    <main
      className="configuration-panel initiative-list"
      aria-label="Initiative 列表"
    >
      <a href="/">返回工作台</a>
      <div className="discovery-heading">
        <div>
          <p className="section-kicker">Workspace goals</p>
          <h1>Initiative</h1>
          <p>查看当前工作区的阶段目标和健康度。</p>
        </div>
        <PageControls page={page} />
      </div>
      {isOwner ? (
        <button
          type="button"
          className="primary-button"
          onClick={() => setShowCreate((v) => !v)}
        >
          {showCreate ? "收起创建表单" : "创建 Initiative"}
        </button>
      ) : null}
      {showCreate ? (
        <InitiativeForm
          onSessionExpired={onSessionExpired}
          workspaceID={workspaceID}
          onSaved={() => {
            setShowCreate(false);
            setCreated((v) => v + 1);
          }}
        />
      ) : null}
      {page.error ? (
        <PageReadError
          message={page.error}
          retryLabel={
            page.hasPrevious ? "重试本页 Initiative" : "重试 Initiative 列表"
          }
          onRetry={page.retry}
          onReturnToFirstPage={page.hasPrevious ? page.refresh : undefined}
        />
      ) : !page.page ? (
        <p role="status">正在加载 Initiative…</p>
      ) : page.page.items.length === 0 ? (
        <p>当前工作区还没有 Initiative。</p>
      ) : (
        <ul className="configuration-members initiative-items">
          {page.page.items.map((initiative) => (
            <li key={initiative.id}>
              <a href={initiativePagePath(workspaceID, initiative.id)}>
                <strong>{initiative.title}</strong>
              </a>
              <span>{initiativeStatusLabels[initiative.status]}</span>
              <span>{initiativeHealthLabels[initiative.health]}</span>
              <code>{initiative.id}</code>
              {initiative.summary ? <p>{initiative.summary}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

export function InitiativeForm({
  workspaceID,
  onSessionExpired,
  onSaved,
  initial,
  revision,
}: {
  workspaceID: string;
  onSessionExpired: () => void;
  onSaved: (initiative: Initiative) => void;
  initial?: Initiative;
  revision?: number;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [summary, setSummary] = useState(initial?.summary ?? "");
  const [desiredOutcome, setDesiredOutcome] = useState(
    initial?.desiredOutcome ?? "",
  );
  const [ownerUserID, setOwnerUserID] = useState(initial?.ownerUserID ?? "");
  const [ownerTeamID, setOwnerTeamID] = useState(initial?.ownerTeamID ?? "");
  const [status, setStatus] = useState<InitiativeStatus>(
    initial?.status ?? "proposed",
  );
  const [health, setHealth] = useState<InitiativeHealth>(
    initial?.health ?? "unknown",
  );
  const [startAt, setStartAt] = useState(initial?.startAt ?? "");
  const [targetAt, setTargetAt] = useState(initial?.targetAt ?? "");
  const [completedAt, setCompletedAt] = useState(initial?.completedAt ?? "");
  const action = useAction(onSessionExpired);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input: InitiativeInput = {
      title: title.trim(),
      summary: summary.trim(),
      desiredOutcome: desiredOutcome.trim() || null,
      ownerUserID: ownerUserID.trim() || null,
      ownerTeamID: ownerTeamID.trim() || null,
      status,
      health,
      startAt: startAt || null,
      targetAt: targetAt || null,
      completedAt: status === "completed" ? completedAt || null : null,
    };
    void action.run(
      initial ? "initiative.update" : "initiative.create",
      (initial ? { ...input, base_revision: revision } : input) as Record<
        string,
        unknown
      >,
      (body) =>
        initial
          ? initiativeClient.update(
              workspaceID,
              initial.id,
              revision ?? 0,
              body as unknown as InitiativeInput & {
                client_operation_id: string;
              },
            )
          : initiativeClient.create(
              workspaceID,
              body as unknown as InitiativeInput & {
                client_operation_id: string;
              },
            ),
      onSaved,
    );
  };
  return (
    <form
      className="configuration-form initiative-form"
      onSubmit={(event) => void submit(event)}
    >
      <h2>{initial ? "编辑 Initiative" : "创建 Initiative"}</h2>
      <label>
        <span>标题</span>
        <input
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label>
        <span>摘要</span>
        <textarea
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
        />
      </label>
      <label>
        <span>期望结果</span>
        <textarea
          value={desiredOutcome}
          onChange={(e) => setDesiredOutcome(e.target.value)}
        />
      </label>
      <label>
        <span>负责人用户 ID</span>
        <input
          placeholder="usr_…"
          value={ownerUserID}
          onChange={(e) => setOwnerUserID(e.target.value)}
        />
      </label>
      <label>
        <span>责任团队 ID</span>
        <input
          placeholder="tem_…"
          value={ownerTeamID}
          onChange={(e) => setOwnerTeamID(e.target.value)}
        />
      </label>
      {initial ? null : (
        <label>
          <span>状态</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as InitiativeStatus)}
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
          value={health}
          onChange={(e) => setHealth(e.target.value as InitiativeHealth)}
        >
          {Object.entries(initiativeHealthLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>开始时间</span>
        <input
          type="datetime-local"
          value={startAt ? toLocalInput(startAt) : ""}
          onChange={(e) =>
            setStartAt(
              e.target.value ? new Date(e.target.value).toISOString() : "",
            )
          }
        />
      </label>
      <label>
        <span>目标时间</span>
        <input
          type="datetime-local"
          value={targetAt ? toLocalInput(targetAt) : ""}
          onChange={(e) =>
            setTargetAt(
              e.target.value ? new Date(e.target.value).toISOString() : "",
            )
          }
        />
      </label>
      {status === "completed" ? (
        <label>
          <span>完成时间</span>
          <input
            type="datetime-local"
            value={completedAt ? toLocalInput(completedAt) : ""}
            onChange={(e) =>
              setCompletedAt(
                e.target.value ? new Date(e.target.value).toISOString() : "",
              )
            }
            required
          />
        </label>
      ) : null}
      {action.message ? (
        <p role={action.uncertain ? "alert" : "status"}>{action.message}</p>
      ) : null}
      <button className="primary-button" disabled={action.busy} type="submit">
        {action.busy ? "正在保存…" : "保存"}
      </button>
    </form>
  );
}

const initiativeStatusTransitions: Record<
  InitiativeStatus,
  InitiativeStatus[]
> = {
  proposed: ["planned", "active", "canceled"],
  planned: ["active", "completed", "canceled"],
  active: ["completed", "canceled"],
  completed: [],
  canceled: [],
};

export function InitiativeStatusForm({
  workspaceID,
  initiativeID,
  revision,
  currentStatus,
  onSessionExpired,
  onSaved,
}: {
  workspaceID: string;
  initiativeID: string;
  revision: number;
  currentStatus: InitiativeStatus;
  onSessionExpired: () => void;
  onSaved: (initiative: Initiative) => void;
}) {
  const options = initiativeStatusTransitions[currentStatus];
  const [status, setStatus] = useState<InitiativeStatus>(
    options[0] ?? currentStatus,
  );
  const action = useAction(onSessionExpired);
  if (options.length === 0) return <p>当前状态为终态，不能继续流转。</p>;
  return (
    <form
      className="configuration-form initiative-status-form"
      onSubmit={(event) => {
        event.preventDefault();
        void action.run(
          "initiative.status",
          { base_revision: revision, status },
          (body) =>
            initiativeClient.status(
              workspaceID,
              initiativeID,
              revision,
              body.status as InitiativeStatus,
              body.client_operation_id as string,
            ),
          onSaved,
        );
      }}
    >
      <h2>状态流转</h2>
      <label>
        <span>下一状态</span>
        <select
          value={status}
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
      {action.message ? (
        <p role={action.uncertain ? "alert" : "status"}>{action.message}</p>
      ) : null}
      <button className="secondary-button" disabled={action.busy} type="submit">
        {action.busy ? "正在流转…" : "提交状态流转"}
      </button>
    </form>
  );
}

function toLocalInput(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "";
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
