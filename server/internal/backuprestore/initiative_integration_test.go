//go:build integration

package backuprestore

import (
	"context"
	"reflect"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	goldenpostgres "github.com/laugh0608/RadishNexus/server/internal/goldenpath/postgres"
)

func seedBackupInitiative(t *testing.T, ctx context.Context, source *pgxpool.Pool, owner goldenpath.Invocation, teamID string) func(*pgxpool.Pool) {
	t.Helper()
	owner.CorrelationID = "backup-initiative"
	service := goldenpath.NewInitiativeService(goldenpostgres.New(source), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	create := goldenpath.InitiativeInput{
		ClientOperationID: "backup-initiative-create", Title: "验证目标恢复",
		Status: goldenpath.InitiativeProposed, Health: goldenpath.InitiativeHealthUnknown,
	}
	created, err := service.WriteInitiative(ctx, owner, goldenpath.InitiativeCreateCommandKind, create)
	if err != nil || !created.Created || created.AppliedRevision != 1 {
		t.Fatalf("create backup Initiative: created=%t revision=%d err=%v", created.Created, created.AppliedRevision, err)
	}
	edit := goldenpath.InitiativeInput{
		InitiativeID: created.Initiative.ID, ClientOperationID: "backup-initiative-edit", BaseRevision: 1,
		Title: create.Title, DesiredOutcome: "在空实例读回阶段目标和原始回执",
		OwnerUserID: "usr_contributor", OwnerTeamID: teamID,
		Status: goldenpath.InitiativeProposed, Health: goldenpath.InitiativeHealthOnTrack,
	}
	edited, err := service.WriteInitiative(ctx, owner, goldenpath.InitiativeUpdateCommandKind, edit)
	if err != nil || edited.AppliedRevision != 2 {
		t.Fatalf("edit backup Initiative: revision=%d err=%v", edited.AppliedRevision, err)
	}
	activate := goldenpath.InitiativeInput{
		InitiativeID: created.Initiative.ID, ClientOperationID: "backup-initiative-activate",
		BaseRevision: 2, Status: goldenpath.InitiativeActive,
	}
	active, err := service.WriteInitiative(ctx, owner, goldenpath.InitiativeStatusCommandKind, activate)
	if err != nil || active.AppliedRevision != 3 || active.Initiative.Status != goldenpath.InitiativeActive {
		t.Fatalf("activate backup Initiative: revision=%d status=%q err=%v", active.AppliedRevision, active.Initiative.Status, err)
	}
	assertInitiativeEvidence(t, ctx, source, active.Initiative.ID)

	return func(target *pgxpool.Pool) {
		t.Helper()
		assertInitiativeEvidence(t, ctx, target, active.Initiative.ID)
		restored := goldenpath.NewInitiativeService(goldenpostgres.New(target), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
		member := owner.Principal
		member.ID = edit.OwnerUserID
		current, err := restored.ReadInitiative(ctx, member, active.Initiative.ID)
		if err != nil || current.CanManage || current.Revision != 3 || current.Status != activate.Status ||
			current.OwnerTeamID != teamID || current.OwnerUserID != member.ID || current.DesiredOutcome != edit.DesiredOutcome {
			t.Fatalf("restored Initiative read by assigned member: revision=%d manage=%t err=%v", current.Revision, current.CanManage, err)
		}
		// Original receipts keep their own revisions, even when the readback is newer.
		before := snapshotIncludedTables(t, ctx, target)
		for _, command := range []struct {
			kind  string
			input goldenpath.InitiativeInput
		}{
			{goldenpath.InitiativeCreateCommandKind, create},
			{goldenpath.InitiativeUpdateCommandKind, edit},
			{goldenpath.InitiativeStatusCommandKind, activate},
		} {
			retry, err := restored.WriteInitiative(ctx, owner, command.kind, command.input)
			if err != nil || retry.Created || retry.AppliedRevision != command.input.BaseRevision+1 ||
				!reflect.DeepEqual(retry.Initiative, active.Initiative) {
				t.Fatalf("restored %s replay: created=%t revision=%d err=%v", command.kind, retry.Created, retry.AppliedRevision, err)
			}
		}
		if !reflect.DeepEqual(before, snapshotIncludedTables(t, ctx, target)) {
			t.Fatal("replaying restored Initiative receipts changed authoritative data")
		}
	}
}

func assertInitiativeEvidence(t *testing.T, ctx context.Context, pool *pgxpool.Pool, id string) {
	t.Helper()
	var events []string
	err := pool.QueryRow(ctx, `
		SELECT array_agg(a.activity_type ORDER BY r.result_revision)
		FROM radishnexus.initiative_command_receipts r
		JOIN radishnexus.initiative_audit u ON u.id = r.audit_id AND u.workspace_id = r.workspace_id
			AND u.initiative_id = r.result_id AND u.command_kind = r.command_kind AND u.actor_id = r.actor_id
		JOIN radishnexus.outbox_deliveries d ON d.event_id = r.event_id
			AND d.consumer = 'activity-projector' AND d.state = 'delivered'
		JOIN radishnexus.activity_items a ON a.event_id = r.event_id AND a.workspace_id = r.workspace_id
			AND a.target_type = 'initiative' AND a.target_id = r.result_id
			AND a.safe_facts->>'revision' = r.result_revision::text
		WHERE r.result_id = $1
	`, id).Scan(&events)
	want := []string{"initiative.created", "initiative.updated", "initiative.status-changed"}
	if err != nil || !slices.Equal(events, want) {
		t.Fatalf("Initiative receipts, audit, Outbox and Activity: got %v, want %v, err=%v", events, want, err)
	}
}
