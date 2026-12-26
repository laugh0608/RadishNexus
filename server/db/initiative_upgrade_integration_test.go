//go:build integration

package db

import (
	"context"
	"errors"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestInitiativeUpgradeFrom031(t *testing.T) {
	conn, _ := upgradeFailureDatabase(t, 31)
	ctx := context.Background()
	upgradeSQL(t, conn, `
		INSERT INTO radishnexus.users(id, display_name) VALUES ('usr_owner','Owner');
		INSERT INTO radishnexus.workspaces(id, name) VALUES ('wrk_one','One'), ('wrk_two','Two');
		INSERT INTO radishnexus.initiatives(id, workspace_id, title, created_by, created_at, updated_at)
		VALUES ('ini_one','wrk_one','Existing goal','usr_owner',now(),now())`)
	before := upgradeHistory(t, conn)
	const insertEvent = `INSERT INTO radishnexus.domain_events(
		event_id, event_type, schema_version, workspace_id, actor_kind, actor_id, source_kind,
		primary_entity_type, primary_entity_id, correlation_id, payload, occurred_at)
		VALUES ('evt_goal','initiative.created',1,$1,'user','usr_owner','web','initiative',$2,'cor_goal','{}',now())`
	rejected := func(workspace, id string) {
		t.Helper()
		_, err := conn.Exec(ctx, insertEvent, workspace, id)
		var pgErr *pgconn.PgError
		if !errors.As(err, &pgErr) || pgErr.Code != "23514" || pgErr.Message != "domain event primary entity must exist in event Workspace" {
			t.Fatalf("expected event workspace constraint for %s/%s, got %v", workspace, id, err)
		}
	}
	rejected("wrk_one", "ini_one")
	if err := Migrate(ctx, conn); err != nil {
		t.Fatal(err)
	}
	requireUpgradePrefix(t, conn, latestUpgradeSequence(t))
	if upgradeHistoryThrough(t, conn, 31) != before {
		t.Fatal("migration changed the applied history through 031")
	}
	rejected("wrk_two", "ini_one")
	rejected("wrk_one", "ini_missing")
	upgradeSQL(t, conn, insertEvent, "wrk_one", "ini_one")
	var count int
	if err := conn.QueryRow(ctx, `SELECT count(*) FROM radishnexus.relation_types
		WHERE from_type = 'initiative' OR to_type = 'initiative'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("unexpected Initiative relation types: %d, %v", count, err)
	}
}
