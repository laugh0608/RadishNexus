package goldenpath

import (
	"context"
	"fmt"
	cp "github.com/laugh0608/RadishNexus/server/internal/contextpackage"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
	"github.com/laugh0608/RadishNexus/server/internal/platform/entityref"
)

const MaxDiscoveryPageSize = 50

type TicketFilters struct {
	Status              string
	Assignee            string
	Priority            string
	Type, Labels, Title string
}

func (f TicketFilters) Valid() bool {
	return (f.Status == "" || f.Status == "active" || ValidTicketStatus(f.Status)) && (f.Assignee == "" || f.Assignee == "me" || f.Assignee == "unassigned") && (f.Priority == "" || ValidTicketPriority(f.Priority)) && (f.Type == "" || cp.ValidTicketType(f.Type)) && validTicketFilterLabels(f.Labels) && (f.Title == "" || validTicketTitleQuery(f.Title))
}

func ValidDecisionStatus(status string) bool {
	return status == "proposed" || status == "accepted" || status == "rejected" || status == "superseded"
}

type DiscoveryPageInput struct {
	DecisionStatus        string
	IncludeProjectKey     bool
	IncludeDueDate        bool
	IncludeClassification bool

	TicketFilters TicketFilters
	AfterID       string
	Limit         int
}

type DiscoveryItem struct {
	ProjectKey     *string
	Classification *TicketClassificationSummary
	DueDate        *string
	Priority       string
	Assignee       *TicketAssignee
	Ref            entityref.Ref
	Title          string
	Status         string
	Project        *DiscoveryProject
}

type DiscoveryProject struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type DiscoveryPage struct {
	Items  []DiscoveryItem
	NextID string
}

type DiscoveryStore interface {
	ListProjects(context.Context, authz.Principal, DiscoveryPageInput) (DiscoveryPage, error)
	ListProjectChannels(context.Context, authz.Principal, string, DiscoveryPageInput) (DiscoveryPage, error)
	ListChannelThreads(context.Context, authz.Principal, string, DiscoveryPageInput) (DiscoveryPage, error)
	ListProjectTickets(context.Context, authz.Principal, string, DiscoveryPageInput) (DiscoveryPage, error)
	ListMyTickets(context.Context, authz.Principal, DiscoveryPageInput) (DiscoveryPage, error)
	ListProjectDecisions(context.Context, authz.Principal, string, DiscoveryPageInput) (DiscoveryPage, error)
}

type DiscoveryService struct{ store DiscoveryStore }

func NewDiscoveryService(store DiscoveryStore) *DiscoveryService {
	return &DiscoveryService{store: store}
}

func (service *DiscoveryService) ListProjects(ctx context.Context, principal authz.Principal, input DiscoveryPageInput) (DiscoveryPage, error) {
	if err := validateDiscoveryInput(principal, "project", input); err != nil {
		return DiscoveryPage{}, err
	}
	return service.store.ListProjects(ctx, principal, input)
}

func (service *DiscoveryService) ListProjectChannels(ctx context.Context, principal authz.Principal, projectID string, input DiscoveryPageInput) (DiscoveryPage, error) {
	if err := validateDiscoveryInput(principal, "channel", input); err != nil {
		return DiscoveryPage{}, err
	}
	if err := entityref.M0Registry().Validate(entityref.Ref{Type: "project", ID: projectID}); err != nil {
		return DiscoveryPage{}, fmt.Errorf("%w: invalid Project reference", authz.ErrInvalid)
	}
	return service.store.ListProjectChannels(ctx, principal, projectID, input)
}

func (service *DiscoveryService) ListChannelThreads(ctx context.Context, principal authz.Principal, channelID string, input DiscoveryPageInput) (DiscoveryPage, error) {
	if err := validateDiscoveryInput(principal, "thread", input); err != nil {
		return DiscoveryPage{}, err
	}
	if err := entityref.M0Registry().Validate(entityref.Ref{Type: "channel", ID: channelID}); err != nil {
		return DiscoveryPage{}, fmt.Errorf("%w: invalid Channel reference", authz.ErrInvalid)
	}
	return service.store.ListChannelThreads(ctx, principal, channelID, input)
}

func (service *DiscoveryService) ListProjectTickets(ctx context.Context, principal authz.Principal, projectID string, input DiscoveryPageInput) (DiscoveryPage, error) {
	input.TicketFilters.Normalize()
	if err := validateDiscoveryInput(principal, "ticket", input); err != nil {
		return DiscoveryPage{}, err
	}
	if err := entityref.M0Registry().Validate(entityref.Ref{Type: "project", ID: projectID}); err != nil {
		return DiscoveryPage{}, fmt.Errorf("%w: invalid Project reference", authz.ErrInvalid)
	}
	return service.store.ListProjectTickets(ctx, principal, projectID, input)
}

func (service *DiscoveryService) ListProjectDecisions(ctx context.Context, principal authz.Principal, projectID string, input DiscoveryPageInput) (DiscoveryPage, error) {
	if err := validateDiscoveryInput(principal, "decision", input); err != nil {
		return DiscoveryPage{}, err
	}
	if err := entityref.M0Registry().Validate(entityref.Ref{Type: "project", ID: projectID}); err != nil {
		return DiscoveryPage{}, fmt.Errorf("%w: invalid Project reference", authz.ErrInvalid)
	}
	return service.store.ListProjectDecisions(ctx, principal, projectID, input)
}

func (service *DiscoveryService) ListMyTickets(ctx context.Context, principal authz.Principal, input DiscoveryPageInput) (DiscoveryPage, error) {
	if err := validateDiscoveryInput(principal, "ticket", input); err != nil {
		return DiscoveryPage{}, err
	}
	if input.TicketFilters != (TicketFilters{}) {
		return DiscoveryPage{}, fmt.Errorf("%w: My Tickets has a fixed scope", authz.ErrInvalid)
	}
	return service.store.ListMyTickets(ctx, principal, input)
}

func validateDiscoveryInput(principal authz.Principal, kind string, input DiscoveryPageInput) error {
	if err := principal.ValidateUser(); err != nil {
		return err
	}
	if input.DecisionStatus != "" && (kind != "decision" || !ValidDecisionStatus(input.DecisionStatus)) {
		return fmt.Errorf("%w: invalid Decision status filter", authz.ErrInvalid)
	}
	if (input.IncludeProjectKey && kind != "project") || (kind == "project" && (input.IncludeDueDate || input.IncludeClassification)) {
		return fmt.Errorf("%w: invalid discovery projection", authz.ErrInvalid)
	}
	if !input.TicketFilters.Valid() || (kind != "ticket" && input.TicketFilters != (TicketFilters{})) {
		return fmt.Errorf("%w: invalid Ticket filters", authz.ErrInvalid)
	}
	if input.Limit < 1 || input.Limit > MaxDiscoveryPageSize {
		return fmt.Errorf("%w: invalid discovery page size", authz.ErrInvalid)
	}
	if input.AfterID != "" {
		if err := entityref.M0Registry().Validate(entityref.Ref{Type: kind, ID: input.AfterID}); err != nil {
			return fmt.Errorf("%w: invalid discovery cursor ID", authz.ErrInvalid)
		}
	}
	return nil
}

func validTicketFilterLabels(value string) bool {
	if value == "" {
		return true
	}
	return (cp.Classification{Type: "unset", LabelIDs: strings.Split(value, ",")}).Valid()
}

func validTicketTitleQuery(value string) bool {
	return utf8.ValidString(value) && utf8.RuneCountInString(value) <= 80 && strings.TrimSpace(value) == value && !strings.ContainsRune(value, 0)
}

func (f TicketFilters) HasClassificationFilters() bool {
	return f.Type != "" || f.Labels != "" || f.Title != ""
}

func (f *TicketFilters) Normalize() {
	if f.Labels != "" {
		ids := strings.Split(f.Labels, ",")
		slices.Sort(ids)
		f.Labels = strings.Join(ids, ",")
	}
	f.Title = strings.TrimSpace(cp.ASCIIKey(f.Title))
}
