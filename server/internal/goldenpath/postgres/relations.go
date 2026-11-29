package postgres

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
	"github.com/laugh0608/RadishNexus/server/internal/platform/entityref"
)

type relationFact struct {
	direction    string
	relationType string
	target       entityref.Ref
}

func (store *Store) ListRelations(
	ctx context.Context,
	principal authz.Principal,
	source entityref.Ref,
) (projections []goldenpath.RelationProjection, err error) {
	if err := principal.ValidateUser(); err != nil {
		return nil, err
	}

	tx, err := store.beginAdmission(ctx, principal, pgx.TxOptions{IsoLevel: pgx.RepeatableRead})
	if err != nil {
		return nil, fmt.Errorf("begin relation projection transaction: %w", err)
	}
	defer rollback(ctx, tx, &err)

	exists, canRead, err := entityAccess(ctx, tx, principal, source)
	if err != nil {
		return nil, err
	}
	if !exists || !canRead {
		return nil, authz.ErrNotFound
	}

	projections, err = listRelationProjections(ctx, tx, principal, source, false)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("commit relation projection transaction: %w", err)
	}
	return projections, nil
}

const outgoingRelationFacts = `
	SELECT 'outgoing' AS direction, relation_type, to_type AS target_type,
	       to_id AS target_id, created_at, id
	FROM radishnexus.entity_links
	WHERE workspace_id = $1 AND from_type = $2 AND from_id = $3 AND state = 'active'`

const incomingRelationFacts = `
	SELECT 'incoming', relation_type, from_type, from_id, created_at, id
	FROM radishnexus.entity_links
	WHERE workspace_id = $1 AND to_type = $2 AND to_id = $3 AND state = 'active'`

func listRelationProjections(
	ctx context.Context,
	tx pgx.Tx,
	principal authz.Principal,
	source entityref.Ref,
	summary bool,
) ([]goldenpath.RelationProjection, error) {
	factsSQL := outgoingRelationFacts + `
		AND relation_type <> 'tracks-build'
		AND NOT (from_type='ticket' AND ((relation_type='started-from' AND to_type='message') OR (relation_type='relates-to' AND to_type='thread')))
		UNION ALL` + incomingRelationFacts + `
		AND (($2 = 'thread' AND from_type = 'decision' AND relation_type = 'derived-from')
		  OR ($2 = 'decision' AND ((from_type = 'ticket' AND relation_type = 'implements') OR (from_type='decision' AND relation_type='supersedes')))
		  OR ($2 = 'document' AND from_type = 'ticket' AND relation_type = 'relates-to')
		  OR ($2 = 'repository' AND from_type = 'component' AND relation_type = 'source-repository')
		  OR ($2 = 'component' AND from_type = 'ticket' AND relation_type = 'affects'))`
	if summary {
		switch source.Type {
		case "thread":
			factsSQL = outgoingRelationFacts + ` AND relation_type='started-from' AND to_type='message'`
		case "decision":
			factsSQL = outgoingRelationFacts + ` AND relation_type IN ('derived-from','supersedes')
				UNION ALL` + incomingRelationFacts + ` AND from_type='decision' AND relation_type='supersedes'`
		case "ticket":
			factsSQL = outgoingRelationFacts + ` AND relation_type='implements' AND to_type='decision'`
		default:
			return nil, authz.ErrInvalid
		}
	}
	rows, err := tx.Query(ctx, `
		SELECT direction, relation_type, target_type, target_id
		FROM (`+factsSQL+`) AS relations
		ORDER BY CASE direction WHEN 'outgoing' THEN 0 ELSE 1 END, created_at, id
	`, principal.WorkspaceID, source.Type, source.ID)
	if err != nil {
		return nil, fmt.Errorf("list relation facts: %w", err)
	}
	var facts []relationFact
	for rows.Next() {
		var fact relationFact
		if err := rows.Scan(&fact.direction, &fact.relationType, &fact.target.Type, &fact.target.ID); err != nil {
			rows.Close()
			return nil, fmt.Errorf("scan relation fact: %w", err)
		}
		facts = append(facts, fact)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, fmt.Errorf("iterate relation facts: %w", err)
	}
	rows.Close()

	projections := make([]goldenpath.RelationProjection, 0, len(facts))
	for _, fact := range facts {
		targetExists, targetReadable, err := entityAccess(ctx, tx, principal, fact.target)
		if err != nil {
			return nil, err
		}
		if !targetExists {
			continue
		}
		if !targetReadable {
			// Incoming links are discoveries from another object, not evidence
			// asserted by the current one. Even a placeholder would leak existence.
			if fact.direction == "incoming" {
				continue
			}
			projections = append(projections, goldenpath.RelationProjection{
				State: goldenpath.ProjectionRestricted,
			})
			continue
		}

		title, err := entityTitle(ctx, tx, principal.WorkspaceID, fact.target)
		if err != nil {
			return nil, err
		}
		var supersession *goldenpath.SupersessionProjection
		if fact.relationType == "supersedes" {
			var p goldenpath.SupersessionProjection
			err = tx.QueryRow(ctx, `SELECT l.metadata->>'supersession_reason',COALESCE(m.source_actor_id,l.created_by_id),l.created_at FROM radishnexus.entity_links l LEFT JOIN radishnexus.context_import_mappings m ON m.workspace_id=l.workspace_id AND m.kind='entity-link' AND m.target_id=l.id WHERE l.workspace_id=$1 AND l.relation_type='supersedes' AND l.from_id=$2 AND l.to_id=$3`, principal.WorkspaceID, func() string {
				if fact.direction == "outgoing" {
					return source.ID
				}
				return fact.target.ID
			}(), func() string {
				if fact.direction == "outgoing" {
					return fact.target.ID
				}
				return source.ID
			}()).Scan(&p.Reason, &p.Actor.ID, &p.OccurredAt)
			if err != nil {
				return nil, fmt.Errorf("read supersession relation facts: %w", err)
			}
			p.Actor.Kind = "user"
			supersession = &p
		}
		projections = append(projections, goldenpath.RelationProjection{
			Supersession: supersession,
			State:        goldenpath.ProjectionVisible,
			Direction:    fact.direction,
			RelationType: fact.relationType,
			Target:       fact.target,
			Title:        title,
		})
	}
	return projections, nil
}

func entityAccess(
	ctx context.Context,
	tx pgx.Tx,
	principal authz.Principal,
	ref entityref.Ref,
) (exists bool, canRead bool, err error) {
	switch ref.Type {
	case "ticket-label":
		var project string
		err := tx.QueryRow(ctx, `SELECT project_id FROM radishnexus.ticket_labels WHERE workspace_id=$1 AND id=$2`, principal.WorkspaceID, ref.ID).Scan(&project)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, false, nil
		}
		if err != nil {
			return false, false, err
		}
		_, readable, err := readProjectAccess(ctx, tx, principal, project)
		return true, readable, err
	case "document":
		project, err := projectEntityScope(ctx, tx, principal, "document", ref.ID)
		if errors.Is(err, authz.ErrNotFound) {
			return false, false, nil
		}
		if err != nil {
			return false, false, err
		}
		_, err = documentProject(ctx, tx, principal, project, false)
		if errors.Is(err, authz.ErrNotFound) {
			return true, false, nil
		}
		return true, err == nil, err
	case "channel":
		_, err := readableChannel(ctx, tx, principal, ref.ID)
		if errors.Is(err, authz.ErrNotFound) {
			exists, lookupErr := entityExists(
				ctx,
				tx,
				"radishnexus.channels",
				principal.WorkspaceID,
				ref.ID,
			)
			if lookupErr != nil {
				return false, false, fmt.Errorf("check restricted Channel existence: %w", lookupErr)
			}
			return exists, false, nil
		}
		if err != nil {
			return false, false, err
		}
		return true, true, nil
	case "message":
		_, err := readableMessage(ctx, tx, principal, ref.ID)
		if errors.Is(err, authz.ErrNotFound) {
			exists, lookupErr := entityExists(
				ctx,
				tx,
				"radishnexus.messages",
				principal.WorkspaceID,
				ref.ID,
			)
			if lookupErr != nil {
				return false, false, fmt.Errorf("check restricted Message existence: %w", lookupErr)
			}
			return exists, false, nil
		}
		if err != nil {
			return false, false, err
		}
		return true, true, nil
	case "thread":
		_, _, err := readableThread(ctx, tx, principal, ref.ID)
		if errors.Is(err, authz.ErrNotFound) {
			var targetExists bool
			lookupErr := tx.QueryRow(ctx, `
				SELECT EXISTS (
					SELECT 1 FROM radishnexus.threads
					WHERE workspace_id = $1 AND id = $2
				)
			`, principal.WorkspaceID, ref.ID).Scan(&targetExists)
			if lookupErr != nil {
				return false, false, fmt.Errorf("check restricted Thread existence: %w", lookupErr)
			}
			return targetExists, false, nil
		}
		if err != nil {
			return false, false, err
		}
		return true, true, nil
	case "decision", "ticket":
		var projectID string
		table := "radishnexus.decisions"
		if ref.Type == "ticket" {
			table = "radishnexus.tickets"
		}
		query := "SELECT governing_project_id FROM " + table + " WHERE workspace_id = $1 AND id = $2 FOR SHARE"
		err := tx.QueryRow(ctx, query, principal.WorkspaceID, ref.ID).Scan(&projectID)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, false, nil
		}
		if err != nil {
			return false, false, fmt.Errorf("load %s access facts: %w", ref.Type, err)
		}
		_, readable, err := readProjectAccess(ctx, tx, principal, projectID)
		return true, readable, err
	case "project":
		_, readable, err := readProjectAccess(ctx, tx, principal, ref.ID)
		if err != nil {
			return false, false, err
		}
		var exists bool
		err = tx.QueryRow(ctx, `
			SELECT EXISTS (
				SELECT 1 FROM radishnexus.projects
				WHERE workspace_id = $1 AND id = $2
			)
		`, principal.WorkspaceID, ref.ID).Scan(&exists)
		return exists, readable, err
	case "repository":
		exists, err := entityExists(ctx, tx, "radishnexus.repositories", principal.WorkspaceID, ref.ID)
		if err != nil || !exists {
			return exists, false, err
		}
		_, err = configurationActor(ctx, tx, principal)
		if errors.Is(err, authz.ErrNotFound) {
			return true, false, nil
		}
		return true, err == nil, err
	case "component":
		var exists bool
		err := tx.QueryRow(ctx, `
			SELECT EXISTS (
				SELECT 1 FROM radishnexus.components
				WHERE workspace_id = $1 AND id = $2
			)
		`, principal.WorkspaceID, ref.ID).Scan(&exists)
		if err != nil {
			return false, false, fmt.Errorf("check Component existence: %w", err)
		}
		if !exists {
			return false, false, nil
		}
		readable, err := activeWorkspaceMember(ctx, tx, principal)
		return true, readable, err
	case "environment":
		var exists bool
		err := tx.QueryRow(ctx, `
			SELECT EXISTS (
				SELECT 1 FROM radishnexus.environments
				WHERE workspace_id = $1 AND id = $2
			)
		`, principal.WorkspaceID, ref.ID).Scan(&exists)
		if err != nil {
			return false, false, fmt.Errorf("check Environment existence: %w", err)
		}
		if !exists {
			return false, false, nil
		}
		readable, err := activeWorkspaceMember(ctx, tx, principal)
		return true, readable, err
	case "ci-run":
		var componentID string
		err := tx.QueryRow(ctx, `
			SELECT component_id
			FROM radishnexus.ci_runs
			WHERE workspace_id = $1 AND id = $2
			FOR SHARE
		`, principal.WorkspaceID, ref.ID).Scan(&componentID)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, false, nil
		}
		if err != nil {
			return false, false, fmt.Errorf("load CI Run access facts: %w", err)
		}
		componentExists, componentReadable, err := entityAccess(
			ctx,
			tx,
			principal,
			entityref.Ref{Type: "component", ID: componentID},
		)
		if err != nil {
			return false, false, err
		}
		if !componentExists {
			return false, false, fmt.Errorf("CI Run %s references a missing Component", ref.ID)
		}
		return true, componentReadable, nil
	case "deployment":
		var environmentID string
		var ciRunID string
		err := tx.QueryRow(ctx, `
			SELECT environment_id, ci_run_id
			FROM radishnexus.deployments
			WHERE workspace_id = $1 AND id = $2
			FOR SHARE
		`, principal.WorkspaceID, ref.ID).Scan(&environmentID, &ciRunID)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, false, nil
		}
		if err != nil {
			return false, false, fmt.Errorf("load Deployment access facts: %w", err)
		}
		for _, subject := range []entityref.Ref{
			{Type: "environment", ID: environmentID},
			{Type: "ci-run", ID: ciRunID},
		} {
			subjectExists, subjectReadable, err := entityAccess(ctx, tx, principal, subject)
			if err != nil {
				return false, false, err
			}
			if !subjectExists {
				return false, false, fmt.Errorf(
					"Deployment %s references a missing %s",
					ref.ID,
					subject.Type,
				)
			}
			if !subjectReadable {
				return true, false, nil
			}
		}
		return true, true, nil
	default:
		return false, false, nil
	}
}

func entityExists(
	ctx context.Context,
	tx pgx.Tx,
	table string,
	workspaceID string,
	id string,
) (bool, error) {
	var exists bool
	query := "SELECT EXISTS (SELECT 1 FROM " + table + " WHERE workspace_id = $1 AND id = $2)"
	if err := tx.QueryRow(ctx, query, workspaceID, id).Scan(&exists); err != nil {
		return false, err
	}
	return exists, nil
}

func entityTitle(ctx context.Context, tx pgx.Tx, workspaceID string, ref entityref.Ref) (string, error) {
	var query string
	switch ref.Type {
	case "document":
		query = "SELECT r.title FROM radishnexus.documents d JOIN radishnexus.document_revisions r ON r.workspace_id=d.workspace_id AND r.document_id=d.id AND r.revision=d.current_revision WHERE d.workspace_id=$1 AND d.id=$2"
	case "thread", "ticket":
		query = "SELECT title FROM radishnexus." + ref.Type + "s WHERE workspace_id = $1 AND id = $2"
	case "decision":
		query = "SELECT question FROM radishnexus.decisions WHERE workspace_id = $1 AND id = $2"
	case "project":
		query = "SELECT name FROM radishnexus.projects WHERE workspace_id = $1 AND id = $2"
	case "channel":
		query = "SELECT name FROM radishnexus.channels WHERE workspace_id = $1 AND id = $2"
	case "message":
		// Relation projections must not turn Message bodies into ambient metadata.
		return "Message", nil
	case "component":
		query = "SELECT name FROM radishnexus.components WHERE workspace_id = $1 AND id = $2"
	case "repository":
		query = "SELECT name FROM radishnexus.repositories WHERE workspace_id = $1 AND id = $2"
	case "environment":
		query = "SELECT name FROM radishnexus.environments WHERE workspace_id = $1 AND id = $2"
	case "ci-run":
		return "CI Run", nil
	default:
		return "", fmt.Errorf("unsupported visible relation target type %q", ref.Type)
	}

	var title string
	if err := tx.QueryRow(ctx, query, workspaceID, ref.ID).Scan(&title); err != nil {
		return "", fmt.Errorf("load visible %s title: %w", ref.Type, err)
	}
	return title, nil
}
