//go:build integration

package postgres_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authn"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
	"github.com/laugh0608/RadishNexus/server/internal/platform/entityref"
)

func recordHistoryDeployment(t *testing.T, ctx context.Context, service *goldenpath.Service, actor authz.Principal, component, environment, key, status string, at time.Time) goldenpath.Deployment {
	t.Helper()
	run, err := service.RecordCompletedJenkinsRun(ctx, goldenpath.VerifiedJenkinsDelivery{
		WorkspaceID: actor.WorkspaceID, SourceID: "synthetic-history", DeliveryID: key, PayloadSHA256: strings.Repeat("a", 64),
	}, goldenpath.RecordCompletedCIRunInput{ComponentID: component, ExternalRunKey: key, Status: "succeeded", CompletedAt: at.Add(-time.Minute)})
	if err != nil {
		t.Fatal(err)
	}
	dep, err := service.RecordStagingDeployment(ctx, contextInvocation(actor), goldenpath.RecordStagingDeploymentInput{
		EnvironmentID: environment, CIRunID: run.CIRun.ID, Status: status, CompletedAt: at, ClientOperationID: key, Confirmed: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	return dep
}

func TestEnvironmentDeploymentHistoryHTTPS(t *testing.T) {
	f := contextDatabase(t)
	guest, member := f.invite(t, "history-member@example.test")
	owner := f.principal
	team := f.configure(t, owner, goldenpath.ConfigurationInput{Kind: "team.create", ScopeID: f.workspace, Name: "History team"}).Object.ID
	component := f.configure(t, owner, goldenpath.ConfigurationInput{Kind: "component.create", ScopeID: f.workspace, OwnerTeamID: team, Name: "Service", Key: "service", Delivery: &goldenpath.DeliveryConfigurationInput{Type: "service"}}).Object.ID
	createEnvironment := func(key string) string {
		id := f.configure(t, owner, goldenpath.ConfigurationInput{Kind: "environment.create", ScopeID: f.workspace, OwnerTeamID: team, Name: key, Key: key, Delivery: &goldenpath.DeliveryConfigurationInput{Classification: "staging"}}).Object.ID
		f.configure(t, owner, goldenpath.ConfigurationInput{Kind: "environment.authorization.grant", ScopeID: id, UserID: member.ID, Delivery: &goldenpath.DeliveryConfigurationInput{Confirmed: true}})
		return id
	}
	stage, other := createEnvironment("stage"), createEnvironment("other-stage")
	ws := "/api/v1/workspaces/" + f.workspace
	path := func(env string) string { return ws + "/environments/" + env + "/deployments" }
	s, _ := contextHTTPS(t, f, "")
	type row struct {
		Ref         entityref.Ref `json:"ref"`
		Run         entityref.Ref `json:"ci_run"`
		CompletedAt time.Time     `json:"completed_at"`
		Status      string        `json:"status"`
	}
	type page struct {
		Items []row   `json:"items"`
		Next  *string `json:"next_cursor"`
	}
	read := func(query string) page {
		t.Helper()
		raw := contextHTTPRead(t, s, guest, path(stage)+query, 200)
		// Other envelope metadata belongs to the shared HTTP transport.
		var wire struct {
			Data json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(raw, &wire); err != nil {
			t.Fatal(err)
		}
		dec := json.NewDecoder(bytes.NewReader(wire.Data))
		dec.DisallowUnknownFields()
		var result page
		if err := dec.Decode(&result); err != nil || result.Items == nil {
			t.Fatal(string(raw), err)
		}
		return result
	}
	if empty := read(""); len(empty.Items) != 0 || empty.Next != nil {
		t.Fatal(empty)
	}
	for _, suffix := range []string{"?limit=0", "?limit=51", "?after=bad", "?count=1"} {
		contextHTTPRead(t, s, guest, path(stage)+suffix, 400)
	}
	contextHTTPRead(t, s, authn.Session{}, path(stage), 401)
	contextHTTPRead(t, s, guest, path("env_missing"), 404)
	contextSQL(t, f, `INSERT INTO radishnexus.environments (id,workspace_id,key,name,classification,owner_team_id,status,created_by_kind,created_by_id) VALUES ('env_prod',$1,'prod','Production','production',$2,'active','user',$3)`, f.workspace, team, owner.ID)
	contextHTTPRead(t, s, guest, path("env_prod"), 404)
	contextHTTPRead(t, s, guest, strings.Replace(path(stage), f.workspace, "wrk_other", 1), 404)
	executionWriteHTTP(t, s, guest, "POST", path(stage), "{}", 405)
	at := time.Now().UTC().Truncate(time.Millisecond).Add(-time.Minute)
	old := recordHistoryDeployment(t, f.ctx, f.core, member, component, stage, "older", "failed", at.Add(-time.Millisecond))
	a := recordHistoryDeployment(t, f.ctx, f.core, member, component, stage, "tie-a", "succeeded", at)
	b := recordHistoryDeployment(t, f.ctx, f.core, member, component, stage, "tie-b", "canceled", at)
	if a.ID > b.ID {
		a, b = b, a
	}
	recordHistoryDeployment(t, f.ctx, f.core, member, component, other, "separate", "failed", at)
	assertRows := func(got page, want ...goldenpath.Deployment) {
		t.Helper()
		if len(got.Items) != len(want) {
			t.Fatalf("got %d rows, want %d", len(got.Items), len(want))
		}
		for i, d := range want {
			r := got.Items[i]
			if r.Ref != (entityref.Ref{Type: "deployment", ID: d.ID}) || r.Run != (entityref.Ref{Type: "ci-run", ID: d.CIRunID}) || r.Status != d.Status || !r.CompletedAt.Equal(d.CompletedAt) {
				t.Fatal("unexpected history row", r)
			}
		}
	}
	first := read("?limit=1")
	assertRows(first, a)
	if first.Next == nil {
		t.Fatal("missing cursor")
	}
	next := "?limit=2&after=" + url.QueryEscape(*first.Next)
	contextHTTPRead(t, s, guest, path(other)+next, 400)
	contextHTTPRead(t, s, f.owner, path(stage)+next, 400)
	contextHTTPRead(t, s, guest, ws+"/ci-runs/"+a.CIRunID+"/deployments"+next, 400)
	newer := recordHistoryDeployment(t, f.ctx, f.core, member, component, stage, "newer", "failed", at.Add(time.Second))
	grants, err := f.configuration.ListConfiguration(f.ctx, owner, goldenpath.ConfigurationQuery{Kind: "environment-authorization", ScopeID: stage, UserID: member.ID, Limit: 1})
	if err != nil || len(grants.Members) != 1 || grants.Members[0].Authorization == nil {
		t.Fatal("missing test grant", err)
	}
	f.configure(t, owner, goldenpath.ConfigurationInput{Kind: "environment.authorization.revoke", ScopeID: stage, UserID: member.ID, Delivery: &goldenpath.DeliveryConfigurationInput{Confirmed: true, ExpectedAuthorization: grants.Members[0].Authorization}})
	contextSQL(t, f, `UPDATE radishnexus.environments SET status='archived' WHERE workspace_id=$1 AND id=$2`, f.workspace, stage)
	before := contextCount(t, f, "domain_events")
	last := read(next)
	assertRows(last, b, old)
	if last.Next != nil {
		t.Fatal("cursor on exact final page")
	}
	assertRows(read(""), newer, a, b, old)
	contextHTTPRead(t, s, guest, ws+"/deployments/"+b.ID+"/nexus-view", 200)
	contextHTTPRead(t, s, guest, ws+"/ci-runs/"+b.CIRunID+"/nexus-view", 200)
	if before != contextCount(t, f, "domain_events") {
		t.Fatal("read emitted an event")
	}
	contextSQL(t, f, `UPDATE radishnexus.workspace_memberships SET status='suspended' WHERE workspace_id=$1 AND user_id=$2`, f.workspace, member.ID)
	denied := contextHTTPRead(t, s, guest, path(stage)+next, 404)
	if bytes.Contains(denied, []byte(b.ID)) || bytes.Contains(denied, []byte("next_cursor")) {
		t.Fatal("denial disclosed history")
	}
	contextHTTPRead(t, s, guest, ws+"/deployments/"+b.ID+"/nexus-view", 404)
	contextHTTPRead(t, s, guest, ws+"/ci-runs/"+b.CIRunID+"/nexus-view", 404)
}
