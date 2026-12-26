-- The deferred event check must resolve the Initiative inserted in the same transaction.
-- No Initiative relation types are registered by this migration.
CREATE OR REPLACE FUNCTION radishnexus.entity_workspace(entity_type text, entity_id text)
RETURNS text LANGUAGE plpgsql STABLE SET search_path = radishnexus, pg_temp AS $$
DECLARE resolved_workspace text;
BEGIN
    CASE entity_type
        WHEN 'initiative' THEN SELECT workspace_id INTO resolved_workspace FROM initiatives WHERE id=entity_id;
        WHEN 'project' THEN SELECT workspace_id INTO resolved_workspace FROM projects WHERE id=entity_id;
        WHEN 'component' THEN SELECT workspace_id INTO resolved_workspace FROM components WHERE id=entity_id;
        WHEN 'repository' THEN SELECT workspace_id INTO resolved_workspace FROM repositories WHERE id=entity_id;
        WHEN 'environment' THEN SELECT workspace_id INTO resolved_workspace FROM environments WHERE id=entity_id;
        WHEN 'channel' THEN SELECT workspace_id INTO resolved_workspace FROM channels WHERE id=entity_id;
        WHEN 'message' THEN SELECT workspace_id INTO resolved_workspace FROM messages WHERE id=entity_id;
        WHEN 'thread' THEN SELECT workspace_id INTO resolved_workspace FROM threads WHERE id=entity_id;
        WHEN 'decision' THEN SELECT workspace_id INTO resolved_workspace FROM decisions WHERE id=entity_id;
        WHEN 'document' THEN SELECT workspace_id INTO resolved_workspace FROM documents WHERE id=entity_id;
        WHEN 'ticket' THEN SELECT workspace_id INTO resolved_workspace FROM tickets WHERE id=entity_id;
        WHEN 'ticket-label' THEN SELECT workspace_id INTO resolved_workspace FROM ticket_labels WHERE id=entity_id;
        WHEN 'ci-run' THEN SELECT workspace_id INTO resolved_workspace FROM ci_runs WHERE id=entity_id;
        WHEN 'deployment' THEN SELECT workspace_id INTO resolved_workspace FROM deployments WHERE id=entity_id;
        ELSE RETURN NULL;
    END CASE;
    RETURN resolved_workspace;
END;
$$;
