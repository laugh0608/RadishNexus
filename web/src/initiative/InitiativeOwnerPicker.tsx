import { useCallback, useState } from "react";
import { configurationClient } from "../workspace/configuration-api";
import { usePage } from "../workspace/configuration-hooks";
import { PageControls, PageReadError } from "../workspace/configuration-ui";

type Choice = { id: string; name: string };
type Directory = {
  workspaceID: string;
  kind: "member" | "team";
  onSessionExpired: () => void;
  onUnavailable: () => void;
};

export function InitiativeOwnerPicker({
  value,
  onChange,
  ...directory
}: Directory & {
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [selection, setSelection] = useState<Choice>();
  const label = directory.kind === "member" ? "负责人" : "责任团队";
  function choose(item?: Choice) {
    setSelection(item);
    onChange(item?.id ?? null);
    setExpanded(false);
  }
  return (
    <div role="group" aria-label={label}>
      <strong>{label}</strong>{" "}
      {selection?.id === value ? selection.name + " " : null}
      {value ? <code>{value}</code> : "未指定"}
      <div className="configuration-actions">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "收起" : "选择"}
          {label}
        </button>
        {value ? (
          <button type="button" onClick={() => choose()}>
            清除{label}
          </button>
        ) : null}
      </div>
      {expanded ? (
        <Choices {...directory} label={label} onChoose={choose} />
      ) : null}
    </div>
  );
}

function Choices({
  workspaceID,
  kind,
  label,
  onChoose,
  onSessionExpired,
  onUnavailable,
}: Directory & { label: string; onChoose: (item: Choice) => void }) {
  const load = useCallback(
    (after: string | undefined, signal: AbortSignal) =>
      kind === "member"
        ? configurationClient.members(
            workspaceID,
            "workspace",
            workspaceID,
            after,
            signal,
          )
        : configurationClient.teams(workspaceID, after, signal),
    [workspaceID, kind],
  );
  const page = usePage<Choice>(load, onSessionExpired, {
    onUnavailable,
    refreshOnRestore: true,
    restartOnCursorConflict: true,
  });
  if (page.error)
    return (
      <PageReadError
        message={page.error}
        retryLabel={`重试本页${label}`}
        onRetry={page.retry}
        onReturnToFirstPage={page.hasPrevious ? page.refresh : undefined}
      />
    );
  if (!page.page) return <p role="status">正在读取{label}…</p>;
  return (
    <>
      <PageControls page={page} />
      {page.page.items.length === 0 ? (
        <p>本页没有可选{label}。</p>
      ) : (
        <ul className="configuration-members">
          {page.page.items.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => onChoose(item)}>
                {item.name} <code>{item.id}</code>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
