package httptransport

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
)

type initiativeHTTPApplication struct {
	query goldenpath.DiscoveryPageInput
	item  goldenpath.Initiative
	page  goldenpath.InitiativePage
	input goldenpath.InitiativeInput
	kind  string
	calls int
	err   error
}

func (a *initiativeHTTPApplication) WriteInitiative(_ context.Context, _ goldenpath.Invocation, kind string, input goldenpath.InitiativeInput) (goldenpath.InitiativeResult, error) {
	a.calls++
	a.kind, a.input = kind, input
	return goldenpath.InitiativeResult{Initiative: a.item, Created: kind == "initiative.create"}, a.err
}
func (a *initiativeHTTPApplication) ReadInitiative(context.Context, authz.Principal, string) (goldenpath.Initiative, error) {
	a.calls++
	return a.item, a.err
}
func (a *initiativeHTTPApplication) ListInitiatives(_ context.Context, _ authz.Principal, in goldenpath.DiscoveryPageInput) (goldenpath.InitiativePage, error) {
	a.calls++
	a.query = in
	return a.page, a.err
}

func initiativeHTTPHandler(t *testing.T, app *initiativeHTTPApplication) http.Handler {
	t.Helper()
	policy, err := NewBrowserSessionPolicy("https://nexus.example.test")
	if err != nil {
		t.Fatal(err)
	}
	proxy, err := NewTrustedProxyPolicy("10.0.0.0/8")
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	RegisterInitiativeRoutes(mux, NewInitiativeHandler(validMessagingSessions(), app, policy, proxy))
	return WithRequestID(mux)
}

func TestInitiativeEditAndStatusBoundaries(t *testing.T) {
	const path = "/api/v1/workspaces/wrk_main/initiatives/ini_first"
	const edit = `{"client_operation_id":"op-edit","base_revision":2,"title":"Goal","summary":"",
		"desired_outcome":null,"owner_user_id":null,"owner_team_id":null,"status":"planned",
		"health":"unknown","start_at":null,"target_at":"2030-01-18T08:30:00Z","completed_at":null}`
	app := &initiativeHTTPApplication{item: goldenpath.Initiative{
		ID: "ini_first", WorkspaceID: "wrk_main", Title: "Goal", Status: goldenpath.InitiativePlanned,
		Revision: 3, Health: goldenpath.InitiativeHealthUnknown, CanManage: true,
	}}
	handler := initiativeHTTPHandler(t, app)
	check := func(req *http.Request, want, calls int) {
		t.Helper()
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != want || app.calls != calls {
			t.Fatalf("%s %s: status %d, calls %d, want %d and %d", req.Method, req.URL.Path, rec.Code, app.calls, want, calls)
		}
	}
	wrongOrigin := messagingWriteRequest(http.MethodPatch, path, edit)
	wrongOrigin.Header.Set("Origin", "https://other.example.test")
	check(wrongOrigin, http.StatusForbidden, 0)
	check(messagingWriteRequest(http.MethodPatch, path, strings.Replace(edit, "00Z", "00.000Z", 1)), http.StatusBadRequest, 0)
	check(messagingWriteRequest(http.MethodPost, path+"/status", edit), http.StatusBadRequest, 0)
	check(messagingWriteRequest(http.MethodPatch, path, edit), http.StatusOK, 1)
	if app.kind != goldenpath.InitiativeUpdateCommandKind || app.input.InitiativeID != app.item.ID ||
		app.input.BaseRevision != 2 || app.input.TargetAt == nil || app.input.TargetAt.Format(time.RFC3339Nano) != "2030-01-18T08:30:00Z" {
		t.Fatal("metadata edit lost the target, version or canonical time")
	}
	app.err = &goldenpath.InitiativeRevisionConflict{CurrentRevision: 3}
	check(messagingWriteRequest(http.MethodPatch, path, edit), http.StatusConflict, 2)
	app.err = authz.ErrForbidden
	check(messagingWriteRequest(http.MethodPost, path+"/status",
		`{"client_operation_id":"op-move","base_revision":3,"status":"active"}`), http.StatusForbidden, 3)
	app.err = authz.ErrNotFound
	check(messagingRequest(http.MethodGet, path, ""), http.StatusNotFound, 4)
}

func TestInitiativeHTTPBoundaryAndCursor(t *testing.T) {
	stamp := time.Date(2026, 12, 20, 1, 2, 3, 0, time.UTC)
	item := goldenpath.Initiative{ID: "ini_first", WorkspaceID: "wrk_main", Title: "First", Summary: "Summary", DesiredOutcome: "Outcome", OwnerUserID: "usr_reader", OwnerTeamID: "tem_main", Status: goldenpath.InitiativeProposed, Health: goldenpath.InitiativeHealthUnknown, Revision: 1, CreatedAt: stamp, UpdatedAt: stamp, CanManage: true}
	app := &initiativeHTTPApplication{item: item, page: goldenpath.InitiativePage{Items: []goldenpath.Initiative{item}, NextID: item.ID}}
	h := initiativeHTTPHandler(t, app)
	listPath := "/api/v1/workspaces/wrk_main/initiatives"
	r := httptest.NewRecorder()
	h.ServeHTTP(r, messagingRequest("GET", listPath+"?limit=1", ""))
	if r.Code != http.StatusOK || !strings.Contains(r.Body.String(), `"type":"initiative"`) || app.calls != 1 {
		t.Fatal(r.Code, r.Body.String(), app.calls)
	}
	app.page = goldenpath.InitiativePage{}
	var first struct {
		Data struct {
			Next string `json:"next_cursor"`
		} `json:"data"`
	}
	if err := json.Unmarshal(r.Body.Bytes(), &first); err != nil || first.Data.Next == "" {
		t.Fatalf("expected Initiative continuation, got %v", err)
	}
	r = httptest.NewRecorder()
	h.ServeHTTP(r, messagingRequest("GET", listPath+"?limit=1&after="+first.Data.Next, ""))
	if r.Code != http.StatusOK || app.calls != 2 || app.query.AfterID != item.ID {
		t.Fatalf("own continuation failed: status %d, calls %d, after %q", r.Code, app.calls, app.query.AfterID)
	}
	for _, scope := range []discoveryCursor{
		{Version: 1, WorkspaceID: "wrk_other", Kind: "initiative"},
		{Version: 1, WorkspaceID: "wrk_main", Kind: "channel"},
	} {
		if _, err := parseDiscoveryQuery("after="+first.Data.Next, scope); !errors.Is(err, authz.ErrInvalid) {
			t.Fatalf("unexpected cross-scope cursor result: %v", err)
		}
	}
	r = httptest.NewRecorder()
	h.ServeHTTP(r, messagingRequest("GET", listPath+"?after=bad", ""))
	if r.Code != http.StatusBadRequest || app.calls != 2 {
		t.Fatal("invalid cursor", r.Code, app.calls)
	}
	app.calls = 0
	detailPath := listPath + "/ini_first"
	r = httptest.NewRecorder()
	h.ServeHTTP(r, messagingRequest("GET", detailPath, ""))
	if r.Code != http.StatusOK || !strings.Contains(r.Body.String(), `"manage":true`) || app.calls != 1 {
		t.Fatal("detail", r.Code, r.Body.String(), app.calls)
	}
	good := `{"client_operation_id":"op-1","title":"First","summary":"Summary","desired_outcome":"Outcome","owner_user_id":"usr_reader","owner_team_id":"tem_main","status":"proposed","health":"unknown","start_at":null,"target_at":null,"completed_at":null}`
	r = httptest.NewRecorder()
	h.ServeHTTP(r, messagingWriteRequest("POST", listPath, good))
	if r.Code != http.StatusCreated || app.kind != "initiative.create" || app.input.ClientOperationID != "op-1" {
		t.Fatal("create", r.Code, r.Body.String())
	}
	for _, bad := range []string{
		strings.Replace(good, `"title":"First",`, "", 1),
		strings.Replace(good, `"status":"proposed"`, `"status":null`, 1),
		good[:len(good)-1] + `,"extra":true}`,
	} {
		r = httptest.NewRecorder()
		h.ServeHTTP(r, messagingWriteRequest("POST", listPath, bad))
		if r.Code != http.StatusBadRequest || app.calls != 2 {
			t.Fatal("invalid create reached application", r.Code, app.calls)
		}
	}
	write := messagingWriteRequest("POST", listPath, good)
	write.Header.Del("X-CSRF-Token")
	r = httptest.NewRecorder()
	h.ServeHTTP(r, write)
	if r.Code != http.StatusForbidden || app.calls != 2 {
		t.Fatal("csrf", r.Code, app.calls)
	}
	app.item.Status = goldenpath.InitiativePlanned
	r = httptest.NewRecorder()
	h.ServeHTTP(r, messagingWriteRequest("POST", detailPath+"/status", `{"client_operation_id":"status-1","base_revision":1,"status":"planned"}`))
	if r.Code != http.StatusOK || app.kind != "initiative.status" || app.input.Status != "planned" {
		t.Fatal("status", r.Code, r.Body.String())
	}
	app.err = errors.New("private database detail")
	r = httptest.NewRecorder()
	h.ServeHTTP(r, messagingRequest("GET", detailPath, ""))
	if r.Code != http.StatusInternalServerError || strings.Contains(r.Body.String(), "private database detail") {
		t.Fatal("error mapping", r.Code, r.Body.String())
	}
}
