CREATE TABLE radishnexus.initiatives (
    id text PRIMARY KEY,
    workspace_id text NOT NULL REFERENCES radishnexus.workspaces(id),
    title text NOT NULL,
    summary text NOT NULL DEFAULT '',
    desired_outcome text NOT NULL DEFAULT '',
    owner_user_id text,
    owner_team_id text,
    status text NOT NULL DEFAULT 'proposed',
    health text NOT NULL DEFAULT 'unknown',
    start_at timestamptz,
    target_at timestamptz,
    completed_at timestamptz,
    revision integer NOT NULL DEFAULT 1,
    created_by text NOT NULL REFERENCES radishnexus.users(id),
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    UNIQUE (workspace_id, id),
    FOREIGN KEY (workspace_id, owner_user_id)
        REFERENCES radishnexus.workspace_memberships(workspace_id, user_id),
    FOREIGN KEY (workspace_id, owner_team_id)
        REFERENCES radishnexus.teams(workspace_id, id),
    CONSTRAINT initiatives_id_format CHECK (radishnexus.valid_entity_id('initiative', id)),
    CONSTRAINT initiatives_status CHECK (status IN ('proposed', 'planned', 'active', 'completed', 'canceled')),
    CONSTRAINT initiatives_health CHECK (health IN ('on-track', 'at-risk', 'off-track', 'unknown')),
    CONSTRAINT initiatives_revision CHECK (revision > 0),
    CONSTRAINT initiatives_dates CHECK (start_at IS NULL OR target_at IS NULL OR start_at <= target_at),
    CONSTRAINT initiatives_active_fields CHECK (
        status <> 'active' OR (
            desired_outcome <> '' AND owner_user_id IS NOT NULL AND owner_team_id IS NOT NULL
        )
    ),
    CONSTRAINT initiatives_completed_at CHECK (
        (status = 'completed' AND completed_at IS NOT NULL)
        OR (status <> 'completed' AND completed_at IS NULL)
    )
);

CREATE INDEX initiatives_workspace_page
    ON radishnexus.initiatives (workspace_id, id);

CREATE TABLE radishnexus.initiative_audit (
    id text PRIMARY KEY CHECK (id LIKE 'aud_%'),
    workspace_id text NOT NULL REFERENCES radishnexus.workspaces(id),
    actor_id text NOT NULL REFERENCES radishnexus.users(id),
    initiative_id text NOT NULL,
    command_kind text NOT NULL CHECK (command_kind IN ('initiative.create', 'initiative.update', 'initiative.status')),
    before_state jsonb NOT NULL,
    after_state jsonb NOT NULL,
    request_id text NOT NULL,
    occurred_at timestamptz NOT NULL,
    FOREIGN KEY (workspace_id, initiative_id)
        REFERENCES radishnexus.initiatives(workspace_id, id),
    UNIQUE (workspace_id, id),
    CONSTRAINT initiative_audit_before_object CHECK (jsonb_typeof(before_state) = 'object'),
    CONSTRAINT initiative_audit_after_object CHECK (jsonb_typeof(after_state) = 'object')
);

CREATE TABLE radishnexus.initiative_command_receipts (
    workspace_id text NOT NULL REFERENCES radishnexus.workspaces(id),
    actor_id text NOT NULL REFERENCES radishnexus.users(id),
    command_kind text NOT NULL CHECK (command_kind IN ('initiative.create', 'initiative.update', 'initiative.status')),
    target_id text NOT NULL,
    client_operation_id text NOT NULL CHECK (
        octet_length(client_operation_id) BETWEEN 1 AND 128
        AND octet_length(client_operation_id) = char_length(client_operation_id)
        AND client_operation_id ~ '^[!-~]+$'
    ),
    payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
    result_id text NOT NULL,
    result_revision integer NOT NULL CHECK (result_revision > 0),
    event_id text NOT NULL,
    audit_id text NOT NULL,
    created_at timestamptz NOT NULL,
    PRIMARY KEY (workspace_id, actor_id, command_kind, target_id, client_operation_id),
    FOREIGN KEY (workspace_id, result_id) REFERENCES radishnexus.initiatives(workspace_id, id) DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (workspace_id, event_id) REFERENCES radishnexus.domain_events(workspace_id, event_id) DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (workspace_id, audit_id) REFERENCES radishnexus.initiative_audit(workspace_id, id) DEFERRABLE INITIALLY DEFERRED
);

CREATE FUNCTION radishnexus.prevent_initiative_evidence_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Initiative audit and receipts are immutable' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER initiative_audit_immutable
BEFORE UPDATE OR DELETE ON radishnexus.initiative_audit
FOR EACH ROW EXECUTE FUNCTION radishnexus.prevent_initiative_evidence_mutation();

CREATE TRIGGER initiative_receipts_immutable
BEFORE UPDATE OR DELETE ON radishnexus.initiative_command_receipts
FOR EACH ROW EXECUTE FUNCTION radishnexus.prevent_initiative_evidence_mutation();

---- create above / drop below ----
-- Forward-only; restore the pre-upgrade backup to an empty target to roll back.
