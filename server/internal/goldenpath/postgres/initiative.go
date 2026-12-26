package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
)

type initiativeCommandReceipt struct {
	payloadSHA256  string
	resultID       string
	resultRevision int
}

func claimInitiativeCommand(ctx context.Context, tx pgx.Tx, c goldenpath.InitiativeCommand, targetID string, resultRevision int) (initiativeCommandReceipt, bool, error) {
	result, err := tx.Exec(ctx, `
		INSERT INTO radishnexus.initiative_command_receipts (
			workspace_id,actor_id,command_kind,target_id,client_operation_id,
			payload_sha256,result_id,result_revision,event_id,audit_id,created_at
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
		ON CONFLICT (workspace_id,actor_id,command_kind,target_id,client_operation_id) DO NOTHING
	`, c.Principal.WorkspaceID, c.Principal.ID, c.Kind, targetID, c.ClientOperationID, c.PayloadSHA256, c.InitiativeID, resultRevision, c.EventID, c.AuditID, c.OccurredAt)
	if err != nil {
		return initiativeCommandReceipt{}, false, mapDatabaseError("claim Initiative command", err)
	}
	if result.RowsAffected() == 1 {
		return initiativeCommandReceipt{payloadSHA256: c.PayloadSHA256, resultID: c.InitiativeID, resultRevision: resultRevision}, false, nil
	}
	var receipt initiativeCommandReceipt
	err = tx.QueryRow(ctx, `SELECT payload_sha256,result_id,result_revision FROM radishnexus.initiative_command_receipts WHERE workspace_id=$1 AND actor_id=$2 AND command_kind=$3 AND target_id=$4 AND client_operation_id=$5`, c.Principal.WorkspaceID, c.Principal.ID, c.Kind, targetID, c.ClientOperationID).Scan(&receipt.payloadSHA256, &receipt.resultID, &receipt.resultRevision)
	if errors.Is(err, pgx.ErrNoRows) {
		return initiativeCommandReceipt{}, false, errors.New("concurrent Initiative receipt winner is missing")
	}
	if err != nil {
		return initiativeCommandReceipt{}, false, fmt.Errorf("load Initiative command receipt: %w", err)
	}
	if receipt.payloadSHA256 != c.PayloadSHA256 {
		return initiativeCommandReceipt{}, false, fmt.Errorf("Initiative command replay changed payload: %w", authz.ErrConflict)
	}
	return receipt, true, nil
}

func scanInitiative(row interface{ Scan(...any) error }) (initiative goldenpath.Initiative, err error) {
	err = row.Scan(&initiative.ID, &initiative.WorkspaceID, &initiative.Title, &initiative.Summary, &initiative.DesiredOutcome, &initiative.OwnerUserID, &initiative.OwnerTeamID, &initiative.Status, &initiative.Health, &initiative.StartAt, &initiative.TargetAt, &initiative.CompletedAt, &initiative.Revision, &initiative.CreatedBy, &initiative.CreatedAt, &initiative.UpdatedAt)
	return initiative, err
}

const initiativeColumns = `id,workspace_id,title,summary,desired_outcome,COALESCE(owner_user_id,''),COALESCE(owner_team_id,''),status,health,start_at,target_at,completed_at,revision,created_by,created_at,updated_at`

func loadInitiative(ctx context.Context, tx pgx.Tx, workspaceID, id string, lock bool) (goldenpath.Initiative, error) {
	query := `SELECT ` + initiativeColumns + ` FROM radishnexus.initiatives WHERE workspace_id=$1 AND id=$2`
	if lock {
		query += ` FOR UPDATE`
	}
	initiative, err := scanInitiative(tx.QueryRow(ctx, query, workspaceID, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return goldenpath.Initiative{}, authz.ErrNotFound
	}
	if err != nil {
		return goldenpath.Initiative{}, fmt.Errorf("load Initiative: %w", err)
	}
	return initiative, nil
}

func activeInitiativeOwner(ctx context.Context, tx pgx.Tx, workspaceID, userID string) error {
	var active bool
	err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM radishnexus.user_accounts a JOIN radishnexus.workspace_memberships m ON m.user_id=a.user_id WHERE a.user_id=$1 AND a.status='active' AND m.workspace_id=$2 AND m.status='active')`, userID, workspaceID).Scan(&active)
	if err != nil {
		return err
	}
	if !active {
		return authz.ErrNotFound
	}
	return nil
}

func initiativeTeam(ctx context.Context, tx pgx.Tx, workspaceID, teamID string) error {
	var exists bool
	err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM radishnexus.teams WHERE workspace_id=$1 AND id=$2)`, workspaceID, teamID).Scan(&exists)
	if err != nil {
		return err
	}
	if !exists {
		return authz.ErrNotFound
	}
	return nil
}

func initiativeTransitionAllowed(from, to string) bool {
	switch from {
	case goldenpath.InitiativeProposed:
		return to == goldenpath.InitiativePlanned || to == goldenpath.InitiativeActive || to == goldenpath.InitiativeCanceled
	case goldenpath.InitiativePlanned:
		return to == goldenpath.InitiativeActive || to == goldenpath.InitiativeCompleted || to == goldenpath.InitiativeCanceled
	case goldenpath.InitiativeActive:
		return to == goldenpath.InitiativeCompleted || to == goldenpath.InitiativeCanceled
	default:
		return false
	}
}

func initiativeJSON(value goldenpath.Initiative) ([]byte, error) {
	return json.Marshal(struct {
		ID, WorkspaceID, Title, Summary, DesiredOutcome, OwnerUserID, OwnerTeamID, Status, Health string
		StartAt, TargetAt, CompletedAt                                                            *time.Time
		Revision                                                                                  int
	}{value.ID, value.WorkspaceID, value.Title, value.Summary, value.DesiredOutcome, value.OwnerUserID, value.OwnerTeamID, value.Status, value.Health, value.StartAt, value.TargetAt, value.CompletedAt, value.Revision})
}

func (s *Store) WriteInitiative(ctx context.Context, c goldenpath.InitiativeCommand) (result goldenpath.InitiativeResult, err error) {
	if err = c.Principal.ValidateUser(); err != nil {
		return result, err
	}
	tx, err := s.beginWorkspaceAdmission(ctx, c.Principal, pgx.TxOptions{IsoLevel: pgx.ReadCommitted}, true)
	if err != nil {
		return result, err
	}
	defer rollback(ctx, tx, &err)
	owner, err := configurationActor(ctx, tx, c.Principal)
	if err != nil {
		return result, err
	}
	if !owner {
		return result, authz.ErrForbidden
	}
	targetID := c.InitiativeID
	if c.Kind == "initiative.create" {
		targetID = c.Principal.WorkspaceID
	}
	var before goldenpath.Initiative
	if c.Kind != "initiative.create" {
		before, err = loadInitiative(ctx, tx, c.Principal.WorkspaceID, c.InitiativeID, true)
		if err != nil {
			return result, err
		}
	}
	expectedRevision := 1
	if c.Kind != "initiative.create" {
		expectedRevision = before.Revision + 1
	}
	receipt, duplicate, err := claimInitiativeCommand(ctx, tx, c, targetID, expectedRevision)
	if err != nil {
		return result, err
	}
	if duplicate {
		result.Initiative, err = loadInitiative(ctx, tx, c.Principal.WorkspaceID, receipt.resultID, false)
		if err != nil {
			return result, err
		}
		result.Initiative.CanManage = owner
		result.AppliedRevision = receipt.resultRevision
		if err = tx.Commit(ctx); err != nil {
			return result, err
		}
		return result, nil
	}
	if c.Kind == "initiative.create" {
		if c.Status == "" {
			c.Status = goldenpath.InitiativeProposed
		}
		if c.Health == "" {
			c.Health = goldenpath.InitiativeHealthUnknown
		}
		if c.OwnerUserID != "" {
			if err = activeInitiativeOwner(ctx, tx, c.Principal.WorkspaceID, c.OwnerUserID); err != nil {
				return result, err
			}
		}
		if c.OwnerTeamID != "" {
			if err = initiativeTeam(ctx, tx, c.Principal.WorkspaceID, c.OwnerTeamID); err != nil {
				return result, err
			}
		}
		_, err = tx.Exec(ctx, `INSERT INTO radishnexus.initiatives(id,workspace_id,title,summary,desired_outcome,owner_user_id,owner_team_id,status,health,start_at,target_at,completed_at,revision,created_by,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,1,$13,$14,$14)`, c.InitiativeID, c.Principal.WorkspaceID, c.Title, c.Summary, c.DesiredOutcome, nullable(c.OwnerUserID), nullable(c.OwnerTeamID), c.Status, c.Health, c.StartAt, c.TargetAt, c.CompletedAt, c.Principal.ID, c.OccurredAt)
		if err != nil {
			return result, mapDatabaseError("insert Initiative", err)
		}
	} else {
		if c.BaseRevision != before.Revision {
			return result, &goldenpath.InitiativeRevisionConflict{CurrentRevision: before.Revision}
		}
		switch c.Kind {
		case goldenpath.InitiativeUpdateCommandKind:
			// Metadata must echo the stored state, including its completion time.
			if c.Status != before.Status || (c.CompletedAt == nil) != (before.CompletedAt == nil) ||
				(c.CompletedAt != nil && !c.CompletedAt.Equal(*before.CompletedAt)) {
				return result, authz.ErrConflict
			}
		case goldenpath.InitiativeStatusCommandKind:
			// Exact retries already returned the original receipt above.
			if !initiativeTransitionAllowed(before.Status, c.Status) {
				return result, authz.ErrConflict
			}
			c.Title, c.Summary, c.DesiredOutcome, c.OwnerUserID, c.OwnerTeamID, c.Health = before.Title, before.Summary, before.DesiredOutcome, before.OwnerUserID, before.OwnerTeamID, before.Health
			c.StartAt, c.TargetAt = before.StartAt, before.TargetAt
			if c.Status == goldenpath.InitiativeCompleted {
				completed := c.OccurredAt
				c.CompletedAt = &completed
			}
		default:
			return result, authz.ErrInvalid
		}
		if c.OwnerUserID != "" {
			if err = activeInitiativeOwner(ctx, tx, c.Principal.WorkspaceID, c.OwnerUserID); err != nil {
				return result, err
			}
		}
		if c.OwnerTeamID != "" {
			if err = initiativeTeam(ctx, tx, c.Principal.WorkspaceID, c.OwnerTeamID); err != nil {
				return result, err
			}
		}
		_, err = tx.Exec(ctx, `UPDATE radishnexus.initiatives SET title=$3,summary=$4,desired_outcome=$5,owner_user_id=$6,owner_team_id=$7,status=$8,health=$9,start_at=$10,target_at=$11,completed_at=$12,revision=revision+1,updated_at=$13 WHERE workspace_id=$1 AND id=$2`, c.Principal.WorkspaceID, c.InitiativeID, c.Title, c.Summary, c.DesiredOutcome, nullable(c.OwnerUserID), nullable(c.OwnerTeamID), c.Status, c.Health, c.StartAt, c.TargetAt, c.CompletedAt, c.OccurredAt)
		if err != nil {
			return result, mapDatabaseError("update Initiative", err)
		}
	}
	result.Initiative, err = loadInitiative(ctx, tx, c.Principal.WorkspaceID, c.InitiativeID, false)
	if err != nil {
		return result, err
	}
	result.Initiative.CanManage = owner
	result.AppliedRevision = result.Initiative.Revision
	after, err := initiativeJSON(result.Initiative)
	if err != nil {
		return result, fmt.Errorf("encode Initiative audit: %w", err)
	}
	beforeJSON := []byte(`{}`)
	if c.Kind != "initiative.create" {
		beforeJSON, err = initiativeJSON(before)
		if err != nil {
			return result, fmt.Errorf("encode Initiative audit: %w", err)
		}
	}
	if err = insertEvent(ctx, tx, eventRecord{
		ID: c.EventID, Type: initiativeEventType(c.Kind), WorkspaceID: c.Principal.WorkspaceID,
		ActorKind: "user", ActorID: c.Principal.ID, SourceKind: c.SourceKind, SourceID: c.SourceID,
		PrimaryType: "initiative", PrimaryID: c.InitiativeID, CorrelationID: c.CorrelationID,
		CausationID: c.CausationID, OccurredAt: c.OccurredAt,
		Payload: map[string]any{
			"status": result.Initiative.Status, "health": result.Initiative.Health, "revision": result.Initiative.Revision,
			"from_status": before.Status, "to_status": result.Initiative.Status,
		},
	}); err != nil {
		return result, err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO radishnexus.initiative_audit(id,workspace_id,actor_id,initiative_id,command_kind,before_state,after_state,request_id,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, c.AuditID, c.Principal.WorkspaceID, c.Principal.ID, c.InitiativeID, c.Kind, beforeJSON, after, c.CorrelationID, c.OccurredAt); err != nil {
		return result, mapDatabaseError("record Initiative audit", err)
	}
	if err = insertOutbox(ctx, tx, c.EventID); err != nil {
		return result, err
	}
	if err = tx.Commit(ctx); err != nil {
		return result, mapDatabaseError("commit Initiative", err)
	}
	result.Created = c.Kind == "initiative.create"
	return result, nil
}

func initiativeEventType(kind string) string {
	if kind == goldenpath.InitiativeCreateCommandKind {
		return "initiative.created"
	}
	if kind == goldenpath.InitiativeStatusCommandKind {
		return "initiative.status-changed"
	}
	return "initiative.updated"
}

func (s *Store) ReadInitiative(ctx context.Context, p authz.Principal, id string) (initiative goldenpath.Initiative, err error) {
	tx, err := s.beginWorkspaceAdmission(ctx, p, pgx.TxOptions{IsoLevel: pgx.RepeatableRead}, false)
	if err != nil {
		return initiative, err
	}
	defer rollback(ctx, tx, &err)
	owner, actorErr := configurationActor(ctx, tx, p)
	if actorErr != nil {
		return initiative, actorErr
	}
	initiative, err = loadInitiative(ctx, tx, p.WorkspaceID, id, false)
	if err != nil {
		return initiative, err
	}
	initiative.CanManage = owner
	err = tx.Commit(ctx)
	return initiative, err
}

func (s *Store) ListInitiatives(ctx context.Context, p authz.Principal, in goldenpath.DiscoveryPageInput) (page goldenpath.InitiativePage, err error) {
	tx, err := s.beginWorkspaceAdmission(ctx, p, pgx.TxOptions{IsoLevel: pgx.RepeatableRead}, false)
	if err != nil {
		return page, err
	}
	defer rollback(ctx, tx, &err)
	owner, actorErr := configurationActor(ctx, tx, p)
	if actorErr != nil {
		return page, actorErr
	}
	rows, err := tx.Query(ctx, `SELECT `+initiativeColumns+` FROM radishnexus.initiatives WHERE workspace_id=$1 AND id>$2 ORDER BY id LIMIT $3`, p.WorkspaceID, in.AfterID, in.Limit+1)
	if err != nil {
		return page, err
	}
	for rows.Next() {
		item, scanErr := scanInitiative(rows)
		if scanErr != nil {
			rows.Close()
			return page, scanErr
		}
		item.CanManage = owner
		page.Items = append(page.Items, item)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return page, err
	}
	rows.Close()
	if len(page.Items) > in.Limit {
		page.Items = page.Items[:in.Limit]
		page.NextID = page.Items[len(page.Items)-1].ID
	}
	err = tx.Commit(ctx)
	return page, err
}
