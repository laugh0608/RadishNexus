package httptransport

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
	"github.com/laugh0608/RadishNexus/server/internal/platform/entityref"
)

const initiativeBasePattern = "/api/v1/workspaces/{workspace_id}/initiatives"

type InitiativeApplication interface {
	WriteInitiative(context.Context, goldenpath.Invocation, string, goldenpath.InitiativeInput) (goldenpath.InitiativeResult, error)
	ReadInitiative(context.Context, authz.Principal, string) (goldenpath.Initiative, error)
	ListInitiatives(context.Context, authz.Principal, goldenpath.DiscoveryPageInput) (goldenpath.InitiativePage, error)
}

type InitiativeHandler struct {
	sessions MessagingSessionService
	app      InitiativeApplication
	session  BrowserSessionPolicy
	proxy    TrustedProxyPolicy
}

func RegisterInitiativeRoutes(mux *http.ServeMux, handler http.Handler) {
	mux.Handle(initiativeBasePattern, handler)
	mux.Handle(initiativeBasePattern+"/{initiative_id}", handler)
	mux.Handle(initiativeBasePattern+"/{initiative_id}/status", handler)
}

func NewInitiativeHandler(sessions MessagingSessionService, app InitiativeApplication, session BrowserSessionPolicy, proxy TrustedProxyPolicy) http.Handler {
	h := &InitiativeHandler{sessions: sessions, app: app, session: session, proxy: proxy}
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+initiativeBasePattern, h.list)
	mux.HandleFunc("GET "+initiativeBasePattern+"/{initiative_id}", h.read)
	mux.HandleFunc("POST "+initiativeBasePattern, h.create)
	mux.HandleFunc("PATCH "+initiativeBasePattern+"/{initiative_id}", h.update)
	mux.HandleFunc("POST "+initiativeBasePattern+"/{initiative_id}/status", h.status)
	mux.HandleFunc(initiativeBasePattern, func(w http.ResponseWriter, r *http.Request) { h.methodNotAllowed(w, r, "GET, POST") })
	mux.HandleFunc(initiativeBasePattern+"/{initiative_id}", func(w http.ResponseWriter, r *http.Request) { h.methodNotAllowed(w, r, "GET, PATCH") })
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { writeIdentityError(w, r, authz.ErrNotFound) })
	return privateNoStore(mux)
}

type initiativeListDTO struct {
	Ref            entityRefDTO `json:"ref"`
	Title          string       `json:"title"`
	Summary        string       `json:"summary"`
	DesiredOutcome *string      `json:"desired_outcome"`
	OwnerUserID    *string      `json:"owner_user_id"`
	OwnerTeamID    *string      `json:"owner_team_id"`
	Status         string       `json:"status"`
	Health         string       `json:"health"`
	StartAt        *string      `json:"start_at"`
	TargetAt       *string      `json:"target_at"`
	CompletedAt    *string      `json:"completed_at"`
}

type initiativeDetailDTO struct {
	Ref            entityRefDTO    `json:"ref"`
	Title          string          `json:"title"`
	Summary        string          `json:"summary"`
	DesiredOutcome *string         `json:"desired_outcome"`
	OwnerUserID    *string         `json:"owner_user_id"`
	OwnerTeamID    *string         `json:"owner_team_id"`
	Status         string          `json:"status"`
	Health         string          `json:"health"`
	StartAt        *string         `json:"start_at"`
	TargetAt       *string         `json:"target_at"`
	CompletedAt    *string         `json:"completed_at"`
	Revision       int             `json:"revision"`
	Capabilities   map[string]bool `json:"capabilities"`
}

func initiativeNullableString(value string) *string {
	if value == "" {
		return nil
	}
	return &value
}

func initiativeTime(value *time.Time) *string {
	if value == nil {
		return nil
	}
	formatted := publicTime(*value)
	return &formatted
}

func publicInitiativeList(value goldenpath.Initiative) initiativeListDTO {
	return initiativeListDTO{
		Ref: entityRefDTO{Type: "initiative", ID: value.ID}, Title: value.Title, Summary: value.Summary,
		DesiredOutcome: initiativeNullableString(value.DesiredOutcome), OwnerUserID: initiativeNullableString(value.OwnerUserID), OwnerTeamID: initiativeNullableString(value.OwnerTeamID),
		Status: value.Status, Health: value.Health, StartAt: initiativeTime(value.StartAt), TargetAt: initiativeTime(value.TargetAt), CompletedAt: initiativeTime(value.CompletedAt),
	}
}

func publicInitiativeDetail(value goldenpath.Initiative, canManage bool) initiativeDetailDTO {
	row := publicInitiativeList(value)
	return initiativeDetailDTO{Ref: row.Ref, Title: row.Title, Summary: row.Summary, DesiredOutcome: row.DesiredOutcome, OwnerUserID: row.OwnerUserID, OwnerTeamID: row.OwnerTeamID, Status: row.Status, Health: row.Health, StartAt: row.StartAt, TargetAt: row.TargetAt, CompletedAt: row.CompletedAt, Revision: value.Revision, Capabilities: map[string]bool{"manage": canManage}}
}

func (h *InitiativeHandler) principal(w http.ResponseWriter, r *http.Request, write bool) (authz.Principal, bool) {
	p, err := authenticateWorkspaceRequest(r, r.PathValue("workspace_id"), write, h.sessions, h.session, h.proxy)
	if err != nil {
		writeIdentityError(w, r, err)
		return authz.Principal{}, false
	}
	return p, true
}

func (h *InitiativeHandler) list(w http.ResponseWriter, r *http.Request) {
	p, ok := h.principal(w, r, false)
	if !ok {
		return
	}
	scope := discoveryCursor{Version: 1, WorkspaceID: p.WorkspaceID, Kind: "initiative"}
	in, err := parseDiscoveryQuery(r.URL.RawQuery, scope)
	if err != nil {
		writeIdentityError(w, r, err)
		return
	}
	page, err := h.app.ListInitiatives(r.Context(), p, in)
	if err != nil {
		writeIdentityError(w, r, err)
		return
	}
	items := make([]initiativeListDTO, 0, len(page.Items))
	last := in.AfterID
	for _, value := range page.Items {
		if value.WorkspaceID != p.WorkspaceID || entityref.M0Registry().Validate(entityref.Ref{Type: "initiative", ID: value.ID}) != nil || value.ID <= last || !goldenpathValidInitiativeProjection(value) {
			writeIdentityError(w, r, errors.New("invalid Initiative list projection"))
			return
		}
		items = append(items, publicInitiativeList(value))
		last = value.ID
	}
	if len(items) > in.Limit || (page.NextID != "" && (len(items) != in.Limit || page.NextID != last)) {
		writeIdentityError(w, r, errors.New("invalid Initiative list cursor"))
		return
	}
	var next *string
	if page.NextID != "" {
		cursor := scope
		cursor.AfterID = page.NextID
		body, e := json.Marshal(cursor)
		if e != nil {
			writeIdentityError(w, r, e)
			return
		}
		encoded := base64.RawURLEncoding.EncodeToString(body)
		next = &encoded
	}
	writeIdentityJSON(w, r, http.StatusOK, map[string]any{"data": map[string]any{"items": items, "next_cursor": next}})
}

func (h *InitiativeHandler) read(w http.ResponseWriter, r *http.Request) {
	p, ok := h.principal(w, r, false)
	if !ok {
		return
	}
	if r.URL.RawQuery != "" || !validScopedID(r.PathValue("initiative_id"), "ini_") {
		writeIdentityError(w, r, authz.ErrInvalid)
		return
	}
	value, err := h.app.ReadInitiative(r.Context(), p, r.PathValue("initiative_id"))
	if err != nil {
		writeIdentityError(w, r, err)
		return
	}
	if value.WorkspaceID != p.WorkspaceID || value.ID != r.PathValue("initiative_id") || !goldenpathValidInitiativeProjection(value) {
		writeIdentityError(w, r, errors.New("invalid Initiative projection"))
		return
	}
	writeIdentityJSON(w, r, http.StatusOK, map[string]any{"data": publicInitiativeDetail(value, value.CanManage)})
}

func (h *InitiativeHandler) create(w http.ResponseWriter, r *http.Request) {
	p, ok := h.principal(w, r, true)
	if !ok {
		return
	}
	if r.URL.RawQuery != "" {
		writeIdentityError(w, r, authz.ErrInvalid)
		return
	}
	input, err := decodeInitiativeInput(w, r, false)
	if err != nil {
		writeIdentityError(w, r, err)
		return
	}
	result, err := h.app.WriteInitiative(r.Context(), webInvocation(p, r), "initiative.create", input)
	if err != nil {
		writeIdentityError(w, r, err)
		return
	}
	if result.Initiative.WorkspaceID != p.WorkspaceID || result.Initiative.ID == "" {
		writeIdentityError(w, r, errors.New("invalid Initiative application result"))
		return
	}
	writeIdentityJSON(w, r, http.StatusCreated, map[string]any{"data": publicInitiativeDetail(result.Initiative, result.Initiative.CanManage)})
}

func (h *InitiativeHandler) update(w http.ResponseWriter, r *http.Request) {
	p, ok := h.principal(w, r, true)
	if !ok {
		return
	}
	if r.URL.RawQuery != "" || !validScopedID(r.PathValue("initiative_id"), "ini_") {
		writeIdentityError(w, r, authz.ErrInvalid)
		return
	}
	input, err := decodeInitiativeInput(w, r, true)
	if err != nil {
		writeIdentityError(w, r, err)
		return
	}
	input.InitiativeID = r.PathValue("initiative_id")
	result, err := h.app.WriteInitiative(r.Context(), webInvocation(p, r), "initiative.update", input)
	if err != nil {
		writeIdentityError(w, r, err)
		return
	}
	if result.Initiative.WorkspaceID != p.WorkspaceID || result.Initiative.ID != input.InitiativeID {
		writeIdentityError(w, r, errors.New("invalid Initiative application result"))
		return
	}
	writeIdentityJSON(w, r, http.StatusOK, map[string]any{"data": publicInitiativeDetail(result.Initiative, result.Initiative.CanManage)})
}

func (h *InitiativeHandler) status(w http.ResponseWriter, r *http.Request) {
	p, ok := h.principal(w, r, true)
	if !ok {
		return
	}
	if r.URL.RawQuery != "" || !validScopedID(r.PathValue("initiative_id"), "ini_") {
		writeIdentityError(w, r, authz.ErrInvalid)
		return
	}
	raw, err := decodeStrictObject(w, r, []string{"client_operation_id", "base_revision", "status"}, 8*1024)
	if err != nil {
		writeIdentityError(w, r, err)
		return
	}
	var input goldenpath.InitiativeInput
	if json.Unmarshal(raw["client_operation_id"], &input.ClientOperationID) != nil || json.Unmarshal(raw["base_revision"], &input.BaseRevision) != nil || json.Unmarshal(raw["status"], &input.Status) != nil {
		writeIdentityError(w, r, authz.ErrInvalid)
		return
	}
	input.InitiativeID = r.PathValue("initiative_id")
	result, err := h.app.WriteInitiative(r.Context(), webInvocation(p, r), "initiative.status", input)
	if err != nil {
		writeIdentityError(w, r, err)
		return
	}
	if result.Initiative.WorkspaceID != p.WorkspaceID || result.Initiative.ID != input.InitiativeID {
		writeIdentityError(w, r, errors.New("invalid Initiative status result"))
		return
	}
	writeIdentityJSON(w, r, http.StatusOK, map[string]any{"data": publicInitiativeDetail(result.Initiative, result.Initiative.CanManage)})
}

func decodeInitiativeInput(w http.ResponseWriter, r *http.Request, update bool) (goldenpath.InitiativeInput, error) {
	fields := []string{"client_operation_id", "title", "summary", "desired_outcome", "owner_user_id", "owner_team_id", "status", "health", "start_at", "target_at", "completed_at"}
	if update {
		fields = append(fields, "base_revision")
	}
	raw, err := decodeStrictObject(w, r, fields, 32*1024)
	if err != nil {
		return goldenpath.InitiativeInput{}, err
	}
	in := goldenpath.InitiativeInput{}
	if err = json.Unmarshal(raw["client_operation_id"], &in.ClientOperationID); err != nil {
		return in, authz.ErrInvalid
	}
	if update && json.Unmarshal(raw["base_revision"], &in.BaseRevision) != nil {
		return in, authz.ErrInvalid
	}
	for key, target := range map[string]*string{"title": &in.Title, "summary": &in.Summary, "status": &in.Status, "health": &in.Health} {
		if string(raw[key]) == "null" || json.Unmarshal(raw[key], target) != nil {
			return in, authz.ErrInvalid
		}
	}
	for key, target := range map[string]*string{"desired_outcome": &in.DesiredOutcome, "owner_user_id": &in.OwnerUserID, "owner_team_id": &in.OwnerTeamID} {
		if string(raw[key]) != "null" && json.Unmarshal(raw[key], target) != nil {
			return in, authz.ErrInvalid
		}
	}
	for key, target := range map[string]**time.Time{"start_at": &in.StartAt, "target_at": &in.TargetAt, "completed_at": &in.CompletedAt} {
		if string(raw[key]) == "null" {
			continue
		}
		var stamp string
		if json.Unmarshal(raw[key], &stamp) != nil {
			return in, authz.ErrInvalid
		}
		parsed, e := time.Parse(time.RFC3339Nano, stamp)
		if e != nil || parsed.IsZero() || stamp != parsed.UTC().Format(time.RFC3339Nano) {
			return in, authz.ErrInvalid
		}
		*target = &parsed
	}
	return in, nil
}

func goldenpathValidInitiativeProjection(value goldenpath.Initiative) bool {
	if !goldenpath.ValidInitiativeStatus(value.Status) || !goldenpath.ValidInitiativeHealth(value.Health) || value.Revision < 1 || value.Title == "" {
		return false
	}
	if value.Status == goldenpath.InitiativeActive && (value.DesiredOutcome == "" || value.OwnerUserID == "" || value.OwnerTeamID == "") {
		return false
	}
	return (value.Status == goldenpath.InitiativeCompleted) == (value.CompletedAt != nil)
}

func (h *InitiativeHandler) methodNotAllowed(w http.ResponseWriter, r *http.Request, allow string) {
	w.Header().Set("Allow", allow)
	writeIdentityError(w, r, ErrMethodNotAllowed)
}
