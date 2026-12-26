//go:build integration

package postgres_test

import (
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	goldenpostgres "github.com/laugh0608/RadishNexus/server/internal/goldenpath/postgres"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
	"github.com/laugh0608/RadishNexus/server/internal/testsupport/pgfault"
)

func TestInitiativeLostCreateAndCurrentAuthority(t *testing.T) {
	f := contextDatabase(t)
	nextOwner, member := f.invite(t, "initiative.member@example.test")
	s := goldenpath.NewInitiativeService(f.store, goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	owner := contextInvocation(f.principal)
	create := goldenpath.InitiativeInput{ClientOperationID: "create", Title: "First goal", OwnerUserID: member.ID}

	// Drop a real COMMIT acknowledgement. Discover the committed ID through the
	// normal member list rather than using a result the original caller never saw.
	config := f.pool.Config().Copy()
	proxy, finish := pgfault.LoseCommit(t, config.ConnConfig)
	config.ConnConfig, config.MaxConns = proxy, 1
	faulty, err := pgxpool.NewWithConfig(f.ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	lost := goldenpath.NewInitiativeService(goldenpostgres.New(faulty), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	_, err = lost.WriteInitiative(f.ctx, owner, goldenpath.InitiativeCreateCommandKind, create)
	faulty.Close()
	finish()
	if err == nil {
		t.Fatal("lost create acknowledgement reported success")
	}

	query := goldenpath.DiscoveryPageInput{Limit: 1}
	page, err := s.ListInitiatives(f.ctx, member, query)
	if err != nil || len(page.Items) != 1 || page.NextID != "" || page.Items[0].CanManage {
		t.Fatalf("member cannot discover exactly one read-only goal: %v", err)
	}
	id := page.Items[0].ID
	current, err := s.ReadInitiative(f.ctx, member, id)
	if err != nil || current.CanManage || current.OwnerUserID != member.ID || current.Revision != 1 {
		t.Fatalf("assigned owner must remain read-only without Workspace ownership: %v", err)
	}
	update := goldenpath.InitiativeInput{
		InitiativeID: id, BaseRevision: 1, ClientOperationID: "edit",
		Title: "Intervening change", OwnerUserID: member.ID,
	}
	if _, err := s.WriteInitiative(f.ctx, contextInvocation(member), goldenpath.InitiativeUpdateCommandKind, update); !errors.Is(err, authz.ErrForbidden) {
		t.Fatalf("member edited a goal: %v", err)
	}
	edited, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeUpdateCommandKind, update)
	if err != nil || edited.AppliedRevision != 2 || !edited.Initiative.CanManage {
		t.Fatalf("intervening owner edit: %v", err)
	}
	replay, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeCreateCommandKind, create)
	if err != nil || replay.Created || replay.AppliedRevision != 1 || replay.Initiative.ID != id ||
		replay.Initiative.Revision != 2 || replay.Initiative.Title != update.Title {
		t.Fatalf("replay must retain original applied revision and read current goal: %+v %v", replay, err)
	}
	changed := create
	changed.Title = "Wrong payload"
	if _, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeCreateCommandKind, changed); !errors.Is(err, authz.ErrConflict) {
		t.Fatalf("changed create replay: %v", err)
	}
	update.ClientOperationID = "stale"
	_, err = s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeUpdateCommandKind, update)
	var stale *goldenpath.InitiativeRevisionConflict
	if !errors.As(err, &stale) || stale.CurrentRevision != 2 {
		t.Fatalf("stale edit: %v", err)
	}
	assertInitiativeHistory(t, f, id, 2)

	transfer := goldenpath.NewOwnerTransferService(f.store, goldenpath.CryptoIDGenerator{})
	_, err = transfer.Transfer(f.ctx, owner, f.owner.Token, goldenpath.OwnerTransferInput{
		ClientOperationID: "00000000-0000-4000-8000-000000000017", TargetUserID: member.ID,
		ExpectedActorRoleRevision: "1", ExpectedTargetRoleRevision: "1", Confirmed: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if result, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeCreateCommandKind, create); !errors.Is(err, authz.ErrForbidden) || result.Initiative.ID != "" {
		t.Fatalf("former owner replayed a privileged receipt: %v", err)
	}
	m := membershipFixture{contextFixture: f, management: goldenpath.NewManagementService(f.store, goldenpath.CryptoIDGenerator{})}
	m.mustChange(t, nextOwner, proposal("workspace", f.workspace, "suspend", f.principal.ID, ""))
	if _, err := s.ListInitiatives(f.ctx, f.principal, query); !errors.Is(err, authz.ErrNotFound) {
		t.Fatalf("suspended actor listed goals: %v", err)
	}
	if _, err := s.ReadInitiative(f.ctx, f.principal, id); !errors.Is(err, authz.ErrNotFound) {
		t.Fatalf("suspended actor read goal: %v", err)
	}
	if _, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeCreateCommandKind, create); !errors.Is(err, authz.ErrNotFound) {
		t.Fatalf("suspended actor replayed a receipt: %v", err)
	}
	assertInitiativeHistory(t, f, id, 2)
}

func TestInitiativeStateAndAtomicProjection(t *testing.T) {
	f := contextDatabase(t)
	s := goldenpath.NewInitiativeService(f.store, goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	owner := contextInvocation(f.principal)
	created, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeCreateCommandKind, goldenpath.InitiativeInput{
		ClientOperationID: "create", Title: "Readiness",
	})
	if err != nil || !created.Created || created.AppliedRevision != 1 {
		t.Fatalf("create goal: %v", err)
	}
	id := created.Initiative.ID
	activate := goldenpath.InitiativeInput{InitiativeID: id, BaseRevision: 1, ClientOperationID: "start", Status: goldenpath.InitiativeActive}
	if _, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeStatusCommandKind, activate); !errors.Is(err, authz.ErrInvalid) {
		t.Fatalf("activated without an outcome and responsible parties: %v", err)
	}
	team := f.configure(t, f.principal, goldenpath.ConfigurationInput{Kind: "team.create", ScopeID: f.workspace, Name: "Platform"})
	metadata := goldenpath.InitiativeInput{
		InitiativeID: id, ClientOperationID: "prepare", BaseRevision: 1,
		Title: "Readiness", DesiredOutcome: "Release ready", OwnerUserID: f.principal.ID, OwnerTeamID: team.Object.ID,
		Status: goldenpath.InitiativeProposed, Health: goldenpath.InitiativeHealthOnTrack,
	}
	update := metadata
	update.Status = goldenpath.InitiativeActive
	if _, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeUpdateCommandKind, update); !errors.Is(err, authz.ErrConflict) {
		t.Fatalf("metadata edit changed state: %v", err)
	}
	if _, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeUpdateCommandKind, metadata); err != nil {
		t.Fatal(err)
	}
	activate.BaseRevision = 2
	contextSQL(t, f, `CREATE FUNCTION public.reject_initiative_activity() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'isolated projection failure'; END $$;
		CREATE TRIGGER reject_initiative_activity BEFORE INSERT ON radishnexus.activity_items
		FOR EACH ROW EXECUTE FUNCTION public.reject_initiative_activity()`)
	if _, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeStatusCommandKind, activate); err == nil {
		t.Fatal("reported success on failed projection")
	}
	contextSQL(t, f, `DROP TRIGGER reject_initiative_activity ON radishnexus.activity_items`)
	assertInitiativeHistory(t, f, id, 2)

	active, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeStatusCommandKind, activate)
	if err != nil || active.Initiative.Status != activate.Status || active.Initiative.OwnerTeamID != team.Object.ID ||
		active.Initiative.DesiredOutcome != metadata.DesiredOutcome || active.AppliedRevision != 3 {
		t.Fatalf("status command lost metadata: %+v %v", active, err)
	}
	complete := goldenpath.InitiativeInput{InitiativeID: id, BaseRevision: 3, ClientOperationID: "finish", Status: goldenpath.InitiativeCompleted}
	done, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeStatusCommandKind, complete)
	if err != nil || done.Initiative.CompletedAt == nil || done.AppliedRevision != 4 {
		t.Fatalf("complete goal: %+v %v", done, err)
	}
	for _, status := range []string{goldenpath.InitiativeCompleted, goldenpath.InitiativeActive} {
		invalid := goldenpath.InitiativeInput{InitiativeID: id, BaseRevision: 4, ClientOperationID: "invalid-" + status, Status: status}
		if _, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeStatusCommandKind, invalid); !errors.Is(err, authz.ErrConflict) {
			t.Fatalf("terminal state accepted new transition to %s: %v", status, err)
		}
	}
	metadata.BaseRevision, metadata.ClientOperationID = 4, "clarify"
	metadata.Status = goldenpath.InitiativeCompleted
	metadata.Summary = "Final notes"
	changedTime := done.Initiative.CompletedAt.Add(time.Minute)
	metadata.CompletedAt = &changedTime
	if _, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeUpdateCommandKind, metadata); !errors.Is(err, authz.ErrConflict) {
		t.Fatalf("metadata rewrote completion time: %v", err)
	}
	metadata.CompletedAt = done.Initiative.CompletedAt
	if _, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeUpdateCommandKind, metadata); err != nil {
		t.Fatal(err)
	}
	replayed, err := s.WriteInitiative(f.ctx, owner, goldenpath.InitiativeStatusCommandKind, complete)
	if err != nil || replayed.AppliedRevision != 4 || replayed.Initiative.Revision != 5 || replayed.Initiative.Summary != metadata.Summary ||
		replayed.Initiative.CompletedAt == nil || !replayed.Initiative.CompletedAt.Equal(*done.Initiative.CompletedAt) {
		t.Fatalf("completion replay lost current state or original completion time: %+v %v", replayed, err)
	}
	assertInitiativeHistory(t, f, id, 5)
	if _, err := f.store.RebuildActivityProjection(f.ctx); err != nil {
		t.Fatal(err)
	}
	assertInitiativeHistory(t, f, id, 5)
}

func assertInitiativeHistory(t *testing.T, f *contextFixture, id string, revision int) {
	t.Helper()
	for table, want := range map[string]int{"initiatives": 1, "initiative_command_receipts": revision, "initiative_audit": revision} {
		if n := contextCount(t, f, table); n != want {
			t.Fatalf("%s count = %d, want %d", table, n, want)
		}
	}
	var current, events, deliveries, activities, linked int
	err := f.pool.QueryRow(f.ctx, `
		SELECT (SELECT revision FROM radishnexus.initiatives WHERE id=$1),
			(SELECT count(*) FROM radishnexus.domain_events WHERE primary_entity_type='initiative'),
			(SELECT count(*) FROM radishnexus.outbox_deliveries o JOIN radishnexus.domain_events e USING(event_id)
				WHERE e.primary_entity_type='initiative'),
			(SELECT count(*) FROM radishnexus.activity_items WHERE target_type='initiative'),
			count(DISTINCT r.result_revision)
		FROM radishnexus.initiative_command_receipts r
		JOIN radishnexus.initiative_audit a ON a.id=r.audit_id AND a.initiative_id=r.result_id AND a.command_kind=r.command_kind
		JOIN radishnexus.domain_events e ON e.event_id=r.event_id AND e.primary_entity_id=r.result_id
		JOIN radishnexus.outbox_deliveries o ON o.event_id=e.event_id AND o.consumer='activity-projector'
		JOIN radishnexus.activity_items i ON i.event_id=e.event_id AND i.target_id=r.result_id AND i.activity_type=e.event_type
		WHERE r.result_id=$1 AND r.result_revision BETWEEN 1 AND $2 AND o.state='delivered' AND o.attempt_count=1
			AND e.payload->>'revision'=r.result_revision::text AND i.safe_facts->>'revision'=r.result_revision::text
			AND i.safe_facts->>'status'=e.payload->>'status'
	`, id, revision).Scan(&current, &events, &deliveries, &activities, &linked)
	if err != nil || current != revision || events != revision || deliveries != revision || activities != revision || linked != revision {
		t.Fatalf("want %d, got revision/events/deliveries/activities/linked = %d/%d/%d/%d/%d: %v", revision, current, events, deliveries, activities, linked, err)
	}
}
