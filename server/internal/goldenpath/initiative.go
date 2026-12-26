package goldenpath

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
	"github.com/laugh0608/RadishNexus/server/internal/platform/entityref"
)

const (
	InitiativeCreateCommandKind = "initiative.create"
	InitiativeUpdateCommandKind = "initiative.update"
	InitiativeStatusCommandKind = "initiative.status"
	InitiativeProposed          = "proposed"
	InitiativePlanned           = "planned"
	InitiativeActive            = "active"
	InitiativeCompleted         = "completed"
	InitiativeCanceled          = "canceled"
	InitiativeHealthOnTrack     = "on-track"
	InitiativeHealthAtRisk      = "at-risk"
	InitiativeHealthOffTrack    = "off-track"
	InitiativeHealthUnknown     = "unknown"
)

type Initiative struct {
	ID             string
	WorkspaceID    string
	Title          string
	Summary        string
	DesiredOutcome string
	OwnerUserID    string
	OwnerTeamID    string
	Status         string
	Health         string
	StartAt        *time.Time
	TargetAt       *time.Time
	CompletedAt    *time.Time
	Revision       int
	CreatedBy      string
	CreatedAt      time.Time
	UpdatedAt      time.Time
	CanManage      bool
}

type InitiativeInput struct {
	InitiativeID      string
	ClientOperationID string
	BaseRevision      int
	Title             string
	Summary           string
	DesiredOutcome    string
	OwnerUserID       string
	OwnerTeamID       string
	Status            string
	Health            string
	StartAt           *time.Time
	TargetAt          *time.Time
	CompletedAt       *time.Time
}

type InitiativeCommand struct {
	Invocation
	Kind              string
	InitiativeID      string
	ClientOperationID string
	BaseRevision      int
	Title             string
	Summary           string
	DesiredOutcome    string
	OwnerUserID       string
	OwnerTeamID       string
	Status            string
	Health            string
	StartAt           *time.Time
	TargetAt          *time.Time
	CompletedAt       *time.Time
	PayloadSHA256     string
	EventID           string
	AuditID           string
	OccurredAt        time.Time
}

type InitiativeResult struct {
	Initiative      Initiative
	Created         bool
	AppliedRevision int
}

type InitiativePage struct {
	Items  []Initiative
	NextID string
}

type InitiativeRevisionConflict struct{ CurrentRevision int }

func (e *InitiativeRevisionConflict) Error() string { return "Initiative base revision is stale" }
func (e *InitiativeRevisionConflict) Unwrap() error { return authz.ErrConflict }

type InitiativeStore interface {
	WriteInitiative(context.Context, InitiativeCommand) (InitiativeResult, error)
	ReadInitiative(context.Context, authz.Principal, string) (Initiative, error)
	ListInitiatives(context.Context, authz.Principal, DiscoveryPageInput) (InitiativePage, error)
}

type InitiativeService struct {
	store InitiativeStore
	ids   IDGenerator
	clock Clock
}

func NewInitiativeService(store InitiativeStore, ids IDGenerator, clock Clock) *InitiativeService {
	return &InitiativeService{store: store, ids: ids, clock: clock}
}

func (s *InitiativeService) WriteInitiative(ctx context.Context, inv Invocation, kind string, in InitiativeInput) (InitiativeResult, error) {
	if err := validateInvocation(inv); err != nil {
		return InitiativeResult{}, err
	}
	if !ValidConfigurationID(inv.Principal.WorkspaceID, "wrk_") || !ValidConfigurationID(inv.Principal.ID, "usr_") {
		return InitiativeResult{}, authz.ErrInvalid
	}
	if kind != "initiative.create" && kind != "initiative.update" && kind != "initiative.status" {
		return InitiativeResult{}, authz.ErrInvalid
	}
	if !validClientOperationID(in.ClientOperationID) {
		return InitiativeResult{}, authz.ErrInvalid
	}
	if kind == "initiative.create" {
		if in.InitiativeID != "" || in.BaseRevision != 0 {
			return InitiativeResult{}, authz.ErrInvalid
		}
	} else if entityref.M0Registry().Validate(entityref.Ref{Type: "initiative", ID: in.InitiativeID}) != nil || in.BaseRevision < 1 {
		return InitiativeResult{}, authz.ErrInvalid
	}
	if kind == "initiative.status" {
		if !validInitiativeStatus(in.Status) || in.Title != "" || in.Summary != "" || in.DesiredOutcome != "" || in.OwnerUserID != "" || in.OwnerTeamID != "" || in.Health != "" || in.StartAt != nil || in.TargetAt != nil || in.CompletedAt != nil {
			return InitiativeResult{}, authz.ErrInvalid
		}
	} else {
		var err error
		if in.Title, err = normalizeInitiativeText(in.Title, 200, true); err != nil {
			return InitiativeResult{}, err
		}
		if in.Summary, err = normalizeInitiativeText(in.Summary, 4000, false); err != nil {
			return InitiativeResult{}, err
		}
		if in.DesiredOutcome, err = normalizeInitiativeText(in.DesiredOutcome, 4000, false); err != nil {
			return InitiativeResult{}, err
		}
		if in.OwnerUserID != "" && !ValidConfigurationID(in.OwnerUserID, "usr_") {
			return InitiativeResult{}, authz.ErrInvalid
		}
		if in.OwnerTeamID != "" && !ValidConfigurationID(in.OwnerTeamID, "tem_") {
			return InitiativeResult{}, authz.ErrInvalid
		}
		if in.Status == "" {
			in.Status = InitiativeProposed
		}
		if in.Health == "" {
			in.Health = InitiativeHealthUnknown
		}
		if !validInitiativeStatus(in.Status) || !validInitiativeHealth(in.Health) || !validInitiativeDates(in.Status, in.DesiredOutcome, in.OwnerUserID, in.OwnerTeamID, in.StartAt, in.TargetAt, in.CompletedAt) {
			return InitiativeResult{}, authz.ErrInvalid
		}
	}
	body := struct {
		Kind, InitiativeID, Title, Summary, DesiredOutcome, OwnerUserID, OwnerTeamID, Status, Health string
		BaseRevision                                                                                 int
		StartAt, TargetAt, CompletedAt                                                               *time.Time
	}{kind, in.InitiativeID, in.Title, in.Summary, in.DesiredOutcome, in.OwnerUserID, in.OwnerTeamID, in.Status, in.Health, in.BaseRevision, in.StartAt, in.TargetAt, in.CompletedAt}
	command := InitiativeCommand{Invocation: inv, Kind: kind, InitiativeID: in.InitiativeID, ClientOperationID: in.ClientOperationID, BaseRevision: in.BaseRevision, Title: in.Title, Summary: in.Summary, DesiredOutcome: in.DesiredOutcome, OwnerUserID: in.OwnerUserID, OwnerTeamID: in.OwnerTeamID, Status: in.Status, Health: in.Health, StartAt: in.StartAt, TargetAt: in.TargetAt, CompletedAt: in.CompletedAt, PayloadSHA256: collaborationPayloadDigest(body), OccurredAt: s.clock.Now().UTC()}
	var err error
	if kind == "initiative.create" {
		command.InitiativeID, err = s.ids.NewID("ini_")
		if err != nil {
			return InitiativeResult{}, fmt.Errorf("generate Initiative ID: %w", err)
		}
	}
	command.EventID, err = s.ids.NewID("evt_")
	if err != nil {
		return InitiativeResult{}, fmt.Errorf("generate Initiative event ID: %w", err)
	}
	command.AuditID, err = s.ids.NewID("aud_")
	if err != nil {
		return InitiativeResult{}, fmt.Errorf("generate Initiative audit ID: %w", err)
	}
	return s.store.WriteInitiative(ctx, command)
}

func (s *InitiativeService) ReadInitiative(ctx context.Context, p authz.Principal, id string) (Initiative, error) {
	if err := p.ValidateUser(); err != nil {
		return Initiative{}, err
	}
	if entityref.M0Registry().Validate(entityref.Ref{Type: "initiative", ID: id}) != nil {
		return Initiative{}, authz.ErrInvalid
	}
	return s.store.ReadInitiative(ctx, p, id)
}

func (s *InitiativeService) ListInitiatives(ctx context.Context, p authz.Principal, in DiscoveryPageInput) (InitiativePage, error) {
	if err := p.ValidateUser(); err != nil {
		return InitiativePage{}, err
	}
	if in.Limit < 1 || in.Limit > MaxDiscoveryPageSize || in.DecisionStatus != "" || in.IncludeDueDate || in.IncludeClassification || in.TicketFilters != (TicketFilters{}) {
		return InitiativePage{}, authz.ErrInvalid
	}
	if in.AfterID != "" && entityref.M0Registry().Validate(entityref.Ref{Type: "initiative", ID: in.AfterID}) != nil {
		return InitiativePage{}, authz.ErrInvalid
	}
	return s.store.ListInitiatives(ctx, p, in)
}

func validInitiativeStatus(status string) bool {
	return status == InitiativeProposed || status == InitiativePlanned || status == InitiativeActive || status == InitiativeCompleted || status == InitiativeCanceled
}

func ValidInitiativeStatus(status string) bool { return validInitiativeStatus(status) }
func validInitiativeHealth(health string) bool {
	return health == InitiativeHealthOnTrack || health == InitiativeHealthAtRisk || health == InitiativeHealthOffTrack || health == InitiativeHealthUnknown
}

func ValidInitiativeHealth(health string) bool { return validInitiativeHealth(health) }
func validInitiativeDates(status, desiredOutcome, ownerUserID, ownerTeamID string, startAt, targetAt, completedAt *time.Time) bool {
	if startAt != nil && targetAt != nil && startAt.After(*targetAt) {
		return false
	}
	if status == InitiativeActive && (strings.TrimSpace(desiredOutcome) == "" || ownerUserID == "" || ownerTeamID == "") {
		return false
	}
	if status == InitiativeCompleted {
		return completedAt != nil
	}
	return completedAt == nil
}
func normalizeInitiativeText(raw string, maxRunes int, required bool) (string, error) {
	if !utf8.ValidString(raw) || strings.ContainsRune(raw, '\x00') || strings.ContainsAny(raw, "\u2028\u2029") || strings.ContainsFunc(raw, unicode.IsControl) {
		return "", authz.ErrInvalid
	}
	normalized := strings.TrimSpace(raw)
	if required && normalized == "" {
		return "", authz.ErrInvalid
	}
	if utf8.RuneCountInString(normalized) > maxRunes {
		return "", authz.ErrInvalid
	}
	return normalized, nil
}
