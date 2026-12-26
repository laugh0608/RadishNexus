package httptransport

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authn"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
	"github.com/laugh0608/RadishNexus/server/internal/platform/entityref"
)

type fakeDiscoveryReader struct {
	page      goldenpath.DiscoveryPage
	err       error
	calls     int
	principal authz.Principal
	project   string
	input     goldenpath.DiscoveryPageInput
	kind      string
}

func (reader *fakeDiscoveryReader) ListProjects(_ context.Context, principal authz.Principal, input goldenpath.DiscoveryPageInput) (goldenpath.DiscoveryPage, error) {
	reader.calls++
	reader.principal = principal
	reader.input = input
	return reader.page, reader.err
}
func (reader *fakeDiscoveryReader) ListProjectChannels(ctx context.Context, principal authz.Principal, project string, input goldenpath.DiscoveryPageInput) (goldenpath.DiscoveryPage, error) {
	reader.project = project
	return reader.ListProjects(ctx, principal, input)
}

func (reader *fakeDiscoveryReader) ListProjectTickets(ctx context.Context, principal authz.Principal, project string, input goldenpath.DiscoveryPageInput) (goldenpath.DiscoveryPage, error) {
	reader.project = project
	return reader.ListProjects(ctx, principal, input)
}

func (reader *fakeDiscoveryReader) ListMyTickets(ctx context.Context, principal authz.Principal, input goldenpath.DiscoveryPageInput) (goldenpath.DiscoveryPage, error) {
	reader.kind = "my-tickets"
	return reader.ListProjects(ctx, principal, input)
}

func (reader *fakeDiscoveryReader) ListProjectDecisions(ctx context.Context, principal authz.Principal, project string, input goldenpath.DiscoveryPageInput) (goldenpath.DiscoveryPage, error) {
	reader.kind = "decision"
	reader.project = project
	return reader.ListProjects(ctx, principal, input)
}

func (reader *fakeDiscoveryReader) ListChannelThreads(ctx context.Context, principal authz.Principal, channel string, input goldenpath.DiscoveryPageInput) (goldenpath.DiscoveryPage, error) {
	reader.kind = "thread"
	reader.project = channel
	return reader.ListProjects(ctx, principal, input)
}

func discoveryHandlerForTest(t *testing.T, sessions WorkspaceSessionResolver, reader DiscoveryReader) http.Handler {
	t.Helper()
	session, err := NewBrowserSessionPolicy("https://nexus.example.test")
	if err != nil {
		t.Fatal(err)
	}
	proxy, err := NewTrustedProxyPolicy("10.0.0.0/8")
	if err != nil {
		t.Fatal(err)
	}
	return WithRequestID(NewDiscoveryHandler(sessions, reader, session, proxy))
}

func TestDiscoveryRoutesReturnOnlySafeItemsAndScopedPagination(t *testing.T) {
	for _, kind := range []string{"project", "channel", "ticket", "decision"} {
		t.Run(kind, func(t *testing.T) {
			project := ""
			path := "/api/v1/workspaces/wrk_main/projects"
			if kind != "project" {
				project = "prj_parent"
				path += "/prj_parent/" + kind + "s"
			}
			id := discoveryPrefix(kind) + "visible"
			status := "archived"
			if kind == "ticket" {
				status = "open"
			} else if kind == "decision" {
				status = "proposed"
			}
			reader := &fakeDiscoveryReader{page: goldenpath.DiscoveryPage{Items: []goldenpath.DiscoveryItem{{Ref: entityref.Ref{Type: kind, ID: id}, Title: "Visible title", Status: status}}, NextID: id}}
			if kind == "ticket" {
				reader.page.Items[0].Priority = "unset"
			}
			sessions := validMessagingSessions()
			handler := discoveryHandlerForTest(t, sessions, reader)
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, messagingRequest(http.MethodGet, path+"?limit=1", ""))
			if response.Code != 200 || response.Header().Get("Cache-Control") != "private, no-store" || response.Header().Get("Vary") != "Cookie" {
				t.Fatal(response.Code, response.Body.String(), response.Header())
			}
			var payload struct {
				Data discoveryPageDTO `json:"data"`
			}
			if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
			if len(payload.Data.Items) != 1 || payload.Data.NextCursor == nil || payload.Data.Items[0].Ref.ID != id || reader.project != project || reader.principal != (authz.Principal{Kind: authz.PrincipalUser, ID: "usr_reader", WorkspaceID: "wrk_main"}) || sessions.verifyCalls != 0 {
				t.Fatal(payload, reader, sessions)
			}
			scope := discoveryCursor{Version: 1, WorkspaceID: "wrk_main", Kind: kind, ProjectID: project}
			if kind == "ticket" {
				scope.Version = 2
				scope.ActorID = "usr_reader"
			}
			input, err := parseDiscoveryQuery("limit=1&after="+*payload.Data.NextCursor, scope)
			if err != nil || input.AfterID != id {
				t.Fatal(input, err)
			}
			for _, forbidden := range []string{"membership", "owner", "total", "summary", "password", "permission"} {
				if strings.Contains(response.Body.String(), forbidden) {
					t.Fatal("private metadata leaked")
				}
			}
			reader.page = goldenpath.DiscoveryPage{}
			response = httptest.NewRecorder()
			handler.ServeHTTP(response, messagingRequest(http.MethodGet, path+"?after="+*payload.Data.NextCursor, ""))
			if response.Code != 200 || !strings.Contains(response.Body.String(), `"items":[]`) {
				t.Fatal(response.Body.String())
			}
		})
	}
}

func TestDiscoveryProjectKeyOnlyOnExplicitProjectListRequests(t *testing.T) {
	const workspace = "/api/v1/workspaces/wrk_main"
	const projects = workspace + "/projects"
	reader := &fakeDiscoveryReader{}
	handler := discoveryHandlerForTest(t, validMessagingSessions(), reader)
	get := func(path string, status int) *httptest.ResponseRecorder {
		t.Helper()
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, messagingRequest(http.MethodGet, path, ""))
		if response.Code != status {
			t.Fatalf("%s: got %d, want %d: %s", path, response.Code, status, response.Body.String())
		}
		return response
	}
	for _, path := range []string{
		projects + "?include=", projects + "?include=key&include=key",
		projects + "?include=key,classification", projects + "?include=due_date", projects + "?include=Key",
		projects + "/prj_main/channels?include=key", projects + "/prj_main/tickets?include=key",
		projects + "/prj_main/decisions?include=key", workspace + "/my-tickets?include=key",
		workspace + "/channels/chn_main/threads?include=key",
	} {
		get(path, http.StatusBadRequest)
	}
	if reader.calls != 0 {
		t.Fatal("invalid include reached discovery reader")
	}
	row := goldenpath.DiscoveryItem{Ref: entityref.Ref{Type: "project", ID: "prj_auth"}, Title: "Authentication", Status: "active"}
	reader.page = goldenpath.DiscoveryPage{Items: []goldenpath.DiscoveryItem{row}, NextID: row.Ref.ID}
	page := func(query string) string {
		t.Helper()
		w := get(projects+"?limit=1"+query, http.StatusOK)
		var body struct {
			Data struct {
				Items []map[string]json.RawMessage `json:"items"`
				Next  string                       `json:"next_cursor"`
			} `json:"data"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || len(body.Data.Items) != 1 || body.Data.Next == "" {
			t.Fatal(w.Body.String(), err)
		}
		item := body.Data.Items[0]
		if string(item["ref"]) != `{"type":"project","id":"prj_auth"}` || string(item["title"]) != `"Authentication"` || string(item["status"]) != `"active"` {
			t.Fatal(w.Body.String())
		}
		if query == "" {
			if reader.input.IncludeProjectKey || len(item) != 3 {
				t.Fatal("default shape changed", w.Body.String())
			}
		} else if !reader.input.IncludeProjectKey || len(item) != 4 || string(item["key"]) != `"AUTH"` {
			t.Fatal("missing project key", w.Body.String())
		}
		return body.Data.Next
	}
	cursor := page("")
	key := "AUTH"
	reader.page.Items[0].ProjectKey = &key
	if page("&include=key") != cursor {
		t.Fatal("optional projection changed the project cursor")
	}
	reader.page = goldenpath.DiscoveryPage{}
	get(projects+"?include=key&after="+cursor, http.StatusOK)
	if !reader.input.IncludeProjectKey || reader.input.AfterID != row.Ref.ID {
		t.Fatal(reader.input)
	}
}

func TestDiscoveryValidatesProjectKeyProjection(t *testing.T) {
	row := goldenpath.DiscoveryItem{Ref: entityref.Ref{Type: "project", ID: "prj_auth"}, Title: "Authentication", Status: "archived"}
	page := goldenpath.DiscoveryPage{Items: []goldenpath.DiscoveryItem{row}}
	input := goldenpath.DiscoveryPageInput{Limit: 1, IncludeProjectKey: true}
	scope := discoveryCursor{Version: 1, WorkspaceID: "wrk_main", Kind: "project"}
	if _, err := publicDiscoveryPage(page, input, scope); err == nil {
		t.Fatal("missing project key accepted")
	}
	for _, key := range []string{"", "   ", "AUTH\x00", "\xff"} {
		page.Items[0].ProjectKey = &key
		if _, err := publicDiscoveryPage(page, input, scope); err == nil {
			t.Fatal("invalid project key accepted", key)
		}
	}
	key := "AUTH"
	page.Items[0].ProjectKey = &key
	input.IncludeProjectKey = false
	if _, err := publicDiscoveryPage(page, input, scope); err == nil {
		t.Fatal("unexpected project key accepted")
	}
	page.Items[0].Ref = entityref.Ref{Type: "channel", ID: "chn_main"}
	scope.Kind = "channel"
	if _, err := publicDiscoveryPage(page, input, scope); err == nil {
		t.Fatal("project key accepted on channel")
	}
}

func TestMyTicketsIncludesProjectKeyOnlyInProject(t *testing.T) {
	const path = "/api/v1/workspaces/wrk_main/my-tickets"
	reader := &fakeDiscoveryReader{}
	handler := discoveryHandlerForTest(t, validMessagingSessions(), reader)
	for _, tc := range []struct {
		query                    string
		due, classification, key bool
	}{
		{"", false, false, false},
		{"?include=due_date", true, false, false},
		{"?include=classification", false, true, false},
		{"?include=due_date,classification", true, true, false},
		{"?include=project_key", false, false, true},
		{"?include=due_date,project_key", true, false, true},
		{"?include=classification,project_key", false, true, true},
		{"?include=due_date,classification,project_key", true, true, true},
	} {
		t.Run("GET"+tc.query, func(t *testing.T) {
			project := &goldenpath.DiscoveryProject{ID: "prj_auth", Name: "Authentication"}
			wantProject := `{"id":"prj_auth","name":"Authentication"}`
			if tc.key {
				key := "AUTH"
				project.Key = &key
				wantProject = `{"id":"prj_auth","name":"Authentication","key":"AUTH"}`
			}
			reader.page.Items = []goldenpath.DiscoveryItem{{
				Ref: entityref.Ref{Type: "ticket", ID: "tkt_first"}, Title: "Fix", Status: "open", Priority: "unset", Project: project,
				Classification: &goldenpath.TicketClassificationSummary{Type: "unset", Labels: []goldenpath.TicketLabel{}},
			}}
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, messagingRequest(http.MethodGet, path+tc.query, ""))
			want := goldenpath.DiscoveryPageInput{Limit: 25, IncludeDueDate: tc.due, IncludeClassification: tc.classification, IncludeProjectKey: tc.key}
			if w.Code != http.StatusOK || reader.kind != "my-tickets" || reader.input != want {
				t.Fatal(w.Code, w.Body.String(), reader.input)
			}
			var payload struct {
				Data struct{ Items []map[string]json.RawMessage }
			}
			if err := json.Unmarshal(w.Body.Bytes(), &payload); err != nil || len(payload.Data.Items) != 1 {
				t.Fatal(err, w.Body.String())
			}
			item := payload.Data.Items[0]
			if string(item["project"]) != wantProject || item["key"] != nil || item["project_key"] != nil ||
				(item["due_date"] != nil) != tc.due || (item["classification"] != nil) != tc.classification {
				t.Fatal("incorrect My Tickets projection", w.Body.String())
			}
		})
	}
}

func TestMyTicketsRejectsInvalidProjectKeyIncludes(t *testing.T) {
	const base = "/api/v1/workspaces/wrk_main"
	const mine = base + "/my-tickets?include="
	reader := &fakeDiscoveryReader{}
	handler := discoveryHandlerForTest(t, validMessagingSessions(), reader)
	for _, path := range []string{
		mine + "project_key&include=project_key", mine + "project_key,project_key", mine + "project_key,",
		mine + "project_key,due_date", mine + "due_date,project_key,classification", mine + "classification,due_date,project_key",
		mine + "project_key,unknown", mine + "Project_Key", mine + "key", mine + "due_date,,project_key",
		base + "/projects?include=project_key", base + "/projects/prj_main/tickets?include=project_key",
		base + "/projects/prj_main/tickets?include=due_date,classification,project_key",
		base + "/projects/prj_main/decisions?include=project_key", base + "/projects/prj_main/channels?include=project_key",
		base + "/channels/chn_main/threads?include=project_key",
	} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, messagingRequest(http.MethodGet, path, ""))
		if w.Code != http.StatusBadRequest || reader.calls != 0 {
			t.Fatal(path, w.Code, reader.calls)
		}
	}
}

func TestMyTicketsValidatesProjectKeyProjection(t *testing.T) {
	project := &goldenpath.DiscoveryProject{ID: "prj_auth", Name: "Authentication"}
	page := goldenpath.DiscoveryPage{Items: []goldenpath.DiscoveryItem{{
		Ref: entityref.Ref{Type: "ticket", ID: "tkt_first"}, Title: "Fix", Status: "open", Priority: "unset", Project: project,
	}}}
	input := goldenpath.DiscoveryPageInput{Limit: 1, IncludeProjectKey: true}
	scope := discoveryCursor{Version: 1, WorkspaceID: "wrk_main", ActorID: "usr_reader", Kind: "my-tickets"}
	if _, err := publicDiscoveryPage(page, input, scope); err == nil {
		t.Fatal("missing nested project key accepted")
	}
	for _, key := range []string{"", "   ", "AUTH\x00", "\xff"} {
		project.Key = &key
		if _, err := publicDiscoveryPage(page, input, scope); err == nil {
			t.Fatal("invalid nested project key accepted", key)
		}
	}
	key := "AUTH"
	project.Key = &key
	page.Items[0].ProjectKey = &key
	if _, err := publicDiscoveryPage(page, input, scope); err == nil {
		t.Fatal("unexpected top-level key accepted")
	}
	page.Items[0].ProjectKey = nil
	input.IncludeProjectKey = false
	if _, err := publicDiscoveryPage(page, input, scope); err == nil {
		t.Fatal("unexpected nested project key accepted")
	}
}

func TestDiscoveryRejectsAmbiguousQueriesAndCrossScopeCursors(t *testing.T) {
	scope := discoveryCursor{Version: 1, WorkspaceID: "wrk_main", Kind: "channel", ProjectID: "prj_parent"}
	queries := []string{"limit=0", "limit=51", "limit=01", "limit=+1", "limit=1&limit=2", "limit=", "after=", "after=bad", "after=a&after=b", "unknown=1", "limit=%zz", "limit=1;after=x"}
	encode := func(cursor discoveryCursor) string {
		body, _ := json.Marshal(cursor)
		return base64.RawURLEncoding.EncodeToString(body)
	}
	for _, mutate := range []func(*discoveryCursor){func(c *discoveryCursor) { c.Version = 2 }, func(c *discoveryCursor) { c.WorkspaceID = "wrk_other" }, func(c *discoveryCursor) { c.ProjectID = "prj_other" }, func(c *discoveryCursor) { c.Kind = "project" }, func(c *discoveryCursor) { c.AfterID = "prj_wrong" }} {
		cursor := scope
		cursor.AfterID = "chn_last"
		mutate(&cursor)
		queries = append(queries, "after="+encode(cursor))
	}
	queries = append(queries, "after="+base64.RawURLEncoding.EncodeToString([]byte(`{"v":1,"v":1,"workspace_id":"wrk_main","kind":"channel","project_id":"prj_parent","after_id":"chn_last"}`)))
	for _, query := range queries {
		reader := &fakeDiscoveryReader{}
		response := httptest.NewRecorder()
		discoveryHandlerForTest(t, validMessagingSessions(), reader).ServeHTTP(response, messagingRequest(http.MethodGet, "/api/v1/workspaces/wrk_main/projects/prj_parent/channels?"+query, ""))
		if response.Code != 400 || reader.calls != 0 {
			t.Fatalf("query %q: %d %s calls=%d", query, response.Code, response.Body.String(), reader.calls)
		}
	}
}

func TestDiscoveryEnforcesTransportAndCurrentMembership(t *testing.T) {
	for _, test := range []struct {
		name       string
		change     func(*http.Request)
		resolveErr error
		status     int
	}{
		{"anonymous", func(r *http.Request) { r.Header.Del("Cookie") }, nil, 401},
		{"wrong host", func(r *http.Request) { r.Host = "other.example.test" }, nil, 400},
		{"insecure untrusted forwarding", func(r *http.Request) {
			r.TLS = nil
			r.Header.Set("X-Forwarded-Proto", "https")
			r.Header.Set("X-Forwarded-For", "127.0.0.1")
		}, nil, 400},
		{"expired", func(*http.Request) {}, authn.ErrInvalidSession, 401},
		{"membership revoked", func(*http.Request) {}, authz.ErrForbidden, 404},
		{"wrong method", func(r *http.Request) { r.Method = http.MethodPost }, nil, 405},
		{"head", func(r *http.Request) { r.Method = http.MethodHead }, nil, 405},
	} {
		t.Run(test.name, func(t *testing.T) {
			sessions := validMessagingSessions()
			sessions.resolveErr = test.resolveErr
			reader := &fakeDiscoveryReader{}
			request := messagingRequest(http.MethodGet, "/api/v1/workspaces/wrk_main/projects", "")
			test.change(request)
			response := httptest.NewRecorder()
			discoveryHandlerForTest(t, sessions, reader).ServeHTTP(response, request)
			if response.Code != test.status || reader.calls != 0 {
				t.Fatal(response.Code, response.Body.String(), reader.calls)
			}
		})
	}
	reader := &fakeDiscoveryReader{err: errors.New("private database error")}
	response := httptest.NewRecorder()
	discoveryHandlerForTest(t, validMessagingSessions(), reader).ServeHTTP(response, messagingRequest(http.MethodGet, "/api/v1/workspaces/wrk_main/projects", ""))
	if response.Code != 500 || strings.Contains(response.Body.String(), "private database error") {
		t.Fatal(response.Code, response.Body.String())
	}
}

func TestDiscoveryRejectsMalformedApplicationPages(t *testing.T) {
	item := goldenpath.DiscoveryItem{Ref: entityref.Ref{Type: "project", ID: "prj_visible"}, Title: "Visible", Status: "active"}
	for _, page := range []goldenpath.DiscoveryPage{
		{Items: []goldenpath.DiscoveryItem{item, item}},
		{Items: []goldenpath.DiscoveryItem{item}, NextID: "prj_hidden"},
		{NextID: "prj_hidden"},
		{Items: []goldenpath.DiscoveryItem{{Ref: entityref.Ref{Type: "channel", ID: "chn_wrong"}, Title: "Wrong", Status: "active"}}},
	} {
		if _, err := publicDiscoveryPage(page, goldenpath.DiscoveryPageInput{Limit: 2}, discoveryCursor{Version: 1, WorkspaceID: "wrk_main", Kind: "project"}); err == nil {
			t.Fatal("invalid page accepted", page)
		}
	}
}

func TestChannelThreadDiscoveryContract(t *testing.T) {
	const path = "/api/v1/workspaces/wrk_main/channels/chn_main/threads"
	row := goldenpath.DiscoveryItem{Ref: entityref.Ref{Type: "thread", ID: "thr_one"}, Title: "可读讨论"}
	reader := &fakeDiscoveryReader{page: goldenpath.DiscoveryPage{Items: []goldenpath.DiscoveryItem{row}, NextID: row.Ref.ID}}
	handler := discoveryHandlerForTest(t, validMessagingSessions(), reader)
	request := func(method, path string, status int) *httptest.ResponseRecorder {
		t.Helper()
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, messagingRequest(method, path, ""))
		if w.Code != status || w.Header().Get("Cache-Control") != "private, no-store" {
			t.Fatal(w.Code, w.Body.String(), w.Header())
		}
		return w
	}
	response := request("GET", path+"?limit=1", 200)
	var got struct {
		Data struct {
			Items []json.RawMessage `json:"items"`
			Next  string            `json:"next_cursor"`
		} `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Data.Items) != 1 || string(got.Data.Items[0]) != `{"ref":{"type":"thread","id":"thr_one"},"title":"可读讨论"}` || got.Data.Next == "" || reader.kind != "thread" || reader.project != "chn_main" {
		t.Fatal(response.Body.String(), reader)
	}
	reader.page = goldenpath.DiscoveryPage{}
	if body := request("GET", path+"?after="+got.Data.Next, 200).Body.String(); strings.TrimSpace(body) != `{"data":{"items":[],"next_cursor":null}}` || reader.input.AfterID != "thr_one" || reader.input.Limit != 25 {
		t.Fatal(body, reader.input)
	}
	for _, q := range []string{"limit=51", "after=no", "include=due_date", "q=filter", "limit=1&limit=2"} {
		request("GET", path+"?"+q, 400)
	}
	request("GET", strings.Replace(path, "chn_main", "chn_other", 1)+"?after="+got.Data.Next, 400)
	for _, scope := range []discoveryCursor{
		{Version: 1, WorkspaceID: "wrk_main", ActorID: "usr_other", Kind: "thread", ChannelID: "chn_main"},
		{Version: 1, WorkspaceID: "wrk_other", ActorID: "usr_reader", Kind: "thread", ChannelID: "chn_main"},
		{Version: 1, WorkspaceID: "wrk_main", ActorID: "usr_reader", Kind: "ticket-execution", ChannelID: "chn_main"},
	} {
		if _, err := parseDiscoveryQuery("after="+got.Data.Next, scope); !errors.Is(err, authz.ErrInvalid) {
			t.Fatal(scope, err)
		}
	}
	for _, method := range []string{"POST", "HEAD", "PUT"} {
		if request(method, path, 405).Header().Get("Allow") != "GET" {
			t.Fatal(method)
		}
	}
	reader.page = goldenpath.DiscoveryPage{Items: []goldenpath.DiscoveryItem{row}}
	request("GET", path+"?after="+got.Data.Next, 500) // app repeated the boundary
	reader.err = authz.ErrNotFound
	request("GET", path, 404)
	reader.err = authz.ErrUnauthenticated
	request("GET", path, 401)
}
