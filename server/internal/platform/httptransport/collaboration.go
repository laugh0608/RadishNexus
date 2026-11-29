package httptransport

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"slices"
	"strconv"
	"strings"

	cp "github.com/laugh0608/RadishNexus/server/internal/contextpackage"
	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
	"github.com/laugh0608/RadishNexus/server/internal/platform/entityref"
)

const (
	threadViewPattern           = "/api/v1/workspaces/{workspace_id}/threads/{thread_id}/nexus-view"
	threadDecisionsPattern      = "/api/v1/workspaces/{workspace_id}/threads/{thread_id}/decisions"
	decisionViewPattern         = "/api/v1/workspaces/{workspace_id}/decisions/{decision_id}/nexus-view"
	decisionSupersessionPattern = "/api/v1/workspaces/{workspace_id}/decisions/{decision_id}/supersession"
	decisionRejectionPattern    = "/api/v1/workspaces/{workspace_id}/decisions/{decision_id}/rejection"
	decisionAcceptancePattern   = "/api/v1/workspaces/{workspace_id}/decisions/{decision_id}/acceptance"
	decisionTicketsPattern      = "/api/v1/workspaces/{workspace_id}/decisions/{decision_id}/tickets"
	ticketViewPattern           = "/api/v1/workspaces/{workspace_id}/tickets/{ticket_id}/nexus-view"

	maxProposeDecisionBodyBytes = 32 * 1024
	maxAcceptDecisionBodyBytes  = 64 * 1024
	maxCreateTicketBodyBytes    = 16 * 1024
)

type CollaborationApplication interface {
	GetNexusView(context.Context, authz.Principal, entityref.Ref) (goldenpath.NexusView, error)
	GetTicketWithoutTimeline(context.Context, authz.Principal, string, bool) (goldenpath.NexusView, error)
	ListTicketTimeline(context.Context, authz.Principal, string, goldenpath.TicketTimelineInput) (goldenpath.TicketTimelinePage, error)
	GetNexusSummary(context.Context, authz.Principal, entityref.Ref) (goldenpath.NexusView, error)
	ListNexusRelations(context.Context, authz.Principal, entityref.Ref, goldenpath.NexusRelationPageInput) (goldenpath.NexusRelationPage, error)
	CreateDecisionFromThread(context.Context, goldenpath.Invocation, goldenpath.CreateDecisionInput) (goldenpath.CreateDecisionResult, error)
	AcceptDecision(context.Context, goldenpath.Invocation, goldenpath.AcceptDecisionInput) (goldenpath.AcceptDecisionResult, error)
	RejectDecision(context.Context, goldenpath.Invocation, goldenpath.RejectDecisionInput) (goldenpath.RejectDecisionResult, error)
	ReviewDecision(context.Context, goldenpath.Invocation, goldenpath.ReviewDecisionInput) (goldenpath.DecisionReviewRecord, bool, error)
	ListDecisionReviews(context.Context, authz.Principal, string, goldenpath.DecisionReviewPageInput) (goldenpath.DecisionReviewPage, error)
	SupersedeDecision(context.Context, goldenpath.Invocation, goldenpath.SupersedeDecisionInput) (goldenpath.SupersedeDecisionResult, error)
	CreateTicketFromDecision(context.Context, goldenpath.Invocation, goldenpath.CreateTicketInput) (goldenpath.CreateTicketResult, error)
}

type CollaborationHandler struct {
	sessions      MessagingSessionService
	collaboration CollaborationApplication
	session       BrowserSessionPolicy
	proxy         TrustedProxyPolicy
}

type proposeDecisionRequest struct {
	ClientOperationID string `json:"client_operation_id"`
	Question          string `json:"question"`
}

type acceptDecisionRequest struct {
	ClientOperationID string `json:"client_operation_id"`
	Outcome           string `json:"outcome"`
	Rationale         string `json:"rationale"`
	Confirmed         bool   `json:"confirmed"`
}

type collaborationViewResponse struct {
	Data collaborationViewDTO `json:"data"`
}

type ticketCapabilitiesDTO struct {
	ChangeStatus   bool  `json:"change_status"`
	CreateDocument *bool `json:"create_document,omitempty"`
}

type collaborationViewDTO struct {
	SourceMessage **executionMessageDTO       `json:"source_message,omitempty"`
	Capabilities  any                         `json:"capabilities,omitempty"`
	Current       any                         `json:"current"`
	Relations     []collaborationRelationDTO  `json:"relations"`
	Timeline      *[]collaborationTimelineDTO `json:"timeline,omitempty"`
}

type threadCurrentDTO struct {
	Ref           entityRefDTO       `json:"ref"`
	Project       entityRefDTO       `json:"project"`
	OriginChannel *visibleEntityDTO  `json:"origin_channel"`
	Title         string             `json:"title"`
	Visibility    string             `json:"visibility"`
	CreatedBy     deploymentActorDTO `json:"created_by"`
	CreatedAt     string             `json:"created_at"`
	UpdatedAt     string             `json:"updated_at"`
}

type decisionCurrentDTO struct {
	DecisionRevision int                  `json:"decision_revision"`
	RejectionReason  *string              `json:"rejection_reason"`
	Ref              entityRefDTO         `json:"ref"`
	Project          entityRefDTO         `json:"project"`
	Question         string               `json:"question"`
	Status           string               `json:"status"`
	Outcome          *string              `json:"outcome"`
	Rationale        *string              `json:"rationale"`
	Proposer         deploymentActorDTO   `json:"proposer"`
	Deciders         []deploymentActorDTO `json:"deciders"`
	DecidedAt        *string              `json:"decided_at"`
	CreatedAt        string               `json:"created_at"`
	UpdatedAt        string               `json:"updated_at"`
}

type ticketCurrentDTO struct {
	StatusRevision int                `json:"status_revision"`
	Ref            entityRefDTO       `json:"ref"`
	Project        entityRefDTO       `json:"project"`
	Title          string             `json:"title"`
	Status         string             `json:"status"`
	CreatedBy      deploymentActorDTO `json:"created_by"`
	CreatedAt      string             `json:"created_at"`
	UpdatedAt      string             `json:"updated_at"`
}

type collaborationRelationDTO struct {
	Supersession *supersessionRelationDTO `json:"supersession,omitempty"`
	Direction    string                   `json:"direction,omitempty"`
	Visibility   string                   `json:"visibility"`
	RelationType string                   `json:"relation_type,omitempty"`
	Target       *visibleEntityDTO        `json:"target,omitempty"`
}

type collaborationTimelineDTO struct {
	Classification *cp.ClassificationChange           `json:"classification,omitempty"`
	DueDate        *cp.DueDateChange                  `json:"due_date,omitempty"`
	Supersession   *supersessionTimelineDTO           `json:"supersession,omitempty"`
	Priority       *goldenpath.TicketPriorityChange   `json:"priority,omitempty"`
	Assignment     *goldenpath.TicketAssignmentChange `json:"assignment,omitempty"`
	Imported       bool                               `json:"imported,omitempty"`
	FromStatus     string                             `json:"from_status,omitempty"`
	ToStatus       string                             `json:"to_status,omitempty"`
	FromRevision   int                                `json:"from_status_revision,omitempty"`
	ToRevision     int                                `json:"to_status_revision,omitempty"`
	ID             string                             `json:"id"`
	ActivityType   string                             `json:"activity_type"`
	Actor          deploymentActorDTO                 `json:"actor"`
	OccurredAt     string                             `json:"occurred_at"`
	Status         string                             `json:"status,omitempty"`
	RelationState  string                             `json:"relation_state,omitempty"`
	Subjects       []collaborationSubjectDTO          `json:"subjects"`
}

type collaborationSubjectDTO struct {
	Visibility string            `json:"visibility"`
	Entity     *visibleEntityDTO `json:"entity,omitempty"`
}

type decisionResponse struct {
	Data decisionCurrentDTO `json:"data"`
}

type proposedDecisionResponse struct {
	Data proposedDecisionDTO `json:"data"`
}

type proposedDecisionDTO struct {
	Decision     decisionCurrentDTO `json:"decision"`
	SourceThread entityRefDTO       `json:"source_thread"`
}

type ticketResponse struct {
	Data createdTicketDTO `json:"data"`
}

type createdTicketDTO struct {
	Ticket         ticketCurrentDTO `json:"ticket"`
	SourceDecision entityRefDTO     `json:"source_decision"`
}

func NewCollaborationHandler(
	sessions MessagingSessionService,
	collaboration CollaborationApplication,
	session BrowserSessionPolicy,
	proxy TrustedProxyPolicy,
) http.Handler {
	handler := &CollaborationHandler{
		sessions:      sessions,
		collaboration: collaboration,
		session:       session,
		proxy:         proxy,
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+threadViewPattern, handler.getThread)
	mux.HandleFunc("POST "+threadDecisionsPattern, handler.proposeDecision)
	mux.HandleFunc("GET "+decisionViewPattern, handler.getDecision)
	mux.HandleFunc("POST "+decisionAcceptancePattern, handler.acceptDecision)
	mux.HandleFunc("POST "+decisionRejectionPattern, handler.rejectDecision)
	mux.HandleFunc("POST "+decisionSupersessionPattern, handler.supersedeDecision)
	mux.HandleFunc("GET "+decisionReviewsPattern, handler.getDecisionReviews)
	mux.HandleFunc("POST "+decisionReviewsPattern, handler.reviewDecision)
	mux.HandleFunc("POST "+decisionTicketsPattern, handler.createTicket)
	mux.HandleFunc("GET "+ticketViewPattern, handler.getTicket)
	for _, pattern := range []string{
		threadViewPattern,
		threadDecisionsPattern,
		decisionViewPattern,
		decisionAcceptancePattern,
		decisionRejectionPattern,
		decisionSupersessionPattern,
		decisionReviewsPattern,
		decisionTicketsPattern,
		ticketViewPattern,
	} {
		mux.HandleFunc(pattern, handler.methodNotAllowed)
	}
	handler.registerNexusRelations(mux)
	mux.HandleFunc("GET "+ticketViewPattern+"/timeline", handler.getTicketTimeline)
	mux.HandleFunc(ticketViewPattern+"/timeline", handler.methodNotAllowed)
	mux.HandleFunc("/api/v1/workspaces/", handler.notFound)
	mux.HandleFunc("/api/v1/workspaces", handler.notFound)
	return privateNoStore(mux)
}

func (handler *CollaborationHandler) getThread(response http.ResponseWriter, request *http.Request) {
	handler.getView(response, request, "thread", request.PathValue("thread_id"))
}

func (handler *CollaborationHandler) getDecision(response http.ResponseWriter, request *http.Request) {
	handler.getView(response, request, "decision", request.PathValue("decision_id"))
}

func (handler *CollaborationHandler) getTicket(response http.ResponseWriter, request *http.Request) {
	handler.getView(response, request, "ticket", request.PathValue("ticket_id"))
}

func (handler *CollaborationHandler) getView(
	response http.ResponseWriter,
	request *http.Request,
	entityType string,
	entityID string,
) {
	workspaceID := request.PathValue("workspace_id")
	principal, err := handler.authenticate(request, workspaceID, false)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	target, err := validateCollaborationPath(workspaceID, entityType, entityID)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	options, err := parseCollaborationReadOptions(request.URL.RawQuery, entityType)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	var view goldenpath.NexusView
	switch {
	case options.separate:
		view, err = handler.collaboration.GetTicketWithoutTimeline(request.Context(), principal, target.ID, options.summary)
	case options.summary:
		view, err = handler.collaboration.GetNexusSummary(request.Context(), principal, target)
	default:
		view, err = handler.collaboration.GetNexusView(request.Context(), principal, target)
	}
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	if target.Type == "ticket" {
		if view.TicketMessageSource != nil && !options.Execution {
			handler.writeJSON(response, request, http.StatusConflict, ErrorResponse{Error: ErrorObject{Code: "conflict", Message: "This Ticket source requires an updated Web client.", RequestID: RequestID(request.Context())}})
			return
		}
		timeline := make([]goldenpath.TimelineItem, 0, len(view.Timeline))
		for _, item := range view.Timeline {
			if (!options.DueDate && item.ActivityType == goldenpath.TicketDueDateChanged) ||
				(!options.Classification && item.ActivityType == cp.TicketClassificationChanged) ||
				(!options.Execution && (item.ActivityType == goldenpath.DiscussionLinked || item.ActivityType == goldenpath.DiscussionUnlinked)) {
				continue
			}
			timeline = append(timeline, item)
		}
		view.Timeline = timeline
	}

	dto, err := publicCollaborationView(target, view, options.documentCapabilities)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	if options.separate {
		dto.Timeline = nil
	}
	handler.writeJSON(response, request, http.StatusOK, collaborationViewResponse{Data: dto})
}

func (handler *CollaborationHandler) proposeDecision(response http.ResponseWriter, request *http.Request) {
	workspaceID := request.PathValue("workspace_id")
	threadID := request.PathValue("thread_id")
	principal, err := handler.authenticate(request, workspaceID, true)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	threadRef, err := validateCollaborationPath(workspaceID, "thread", threadID)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	if request.URL.RawQuery != "" {
		handler.writeError(response, request, fmt.Errorf("%w: query parameters are not supported", authz.ErrInvalid))
		return
	}
	var body proposeDecisionRequest
	if err := decodeJSON(response, request, &body, maxProposeDecisionBodyBytes); err != nil {
		handler.writeError(response, request, err)
		return
	}
	result, err := handler.collaboration.CreateDecisionFromThread(
		request.Context(),
		webInvocation(principal, request),
		goldenpath.CreateDecisionInput{
			ThreadID:          threadID,
			ClientOperationID: body.ClientOperationID,
			Question:          body.Question,
		},
	)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	decision, err := publicDecision(result.Decision)
	if err != nil {
		handler.writeError(response, request, fmt.Errorf("invalid proposed Decision application result: %w", err))
		return
	}
	if result.Decision.WorkspaceID != workspaceID ||
		result.Decision.Question != strings.TrimSpace(body.Question) ||
		result.Decision.ProposerID != principal.ID {
		handler.writeError(response, request, errors.New("invalid proposed Decision application result"))
		return
	}
	status := http.StatusOK
	if result.Created {
		if result.Decision.Status != "proposed" {
			handler.writeError(response, request, errors.New("new Decision is not proposed"))
			return
		}
		status = http.StatusCreated
	}
	handler.writeJSON(response, request, status, proposedDecisionResponse{Data: proposedDecisionDTO{
		Decision:     decision,
		SourceThread: publicRef(threadRef),
	}})
}

func (handler *CollaborationHandler) acceptDecision(response http.ResponseWriter, request *http.Request) {
	workspaceID := request.PathValue("workspace_id")
	decisionID := request.PathValue("decision_id")
	principal, err := handler.authenticate(request, workspaceID, true)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	if _, err := validateCollaborationPath(workspaceID, "decision", decisionID); err != nil {
		handler.writeError(response, request, err)
		return
	}
	if request.URL.RawQuery != "" {
		handler.writeError(response, request, fmt.Errorf("%w: query parameters are not supported", authz.ErrInvalid))
		return
	}
	var body acceptDecisionRequest
	if err := decodeJSON(response, request, &body, maxAcceptDecisionBodyBytes); err != nil {
		handler.writeError(response, request, err)
		return
	}
	if !body.Confirmed {
		handler.writeError(response, request, fmt.Errorf("%w: explicit confirmation is required", authz.ErrInvalid))
		return
	}
	result, err := handler.collaboration.AcceptDecision(
		request.Context(),
		webInvocation(principal, request),
		goldenpath.AcceptDecisionInput{
			DecisionID:        decisionID,
			ClientOperationID: body.ClientOperationID,
			Outcome:           body.Outcome,
			Rationale:         body.Rationale,
		},
	)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	decision, err := publicDecision(result.Decision)
	if err != nil {
		handler.writeError(response, request, fmt.Errorf("invalid accepted Decision application result: %w", err))
		return
	}
	if result.Decision.WorkspaceID != workspaceID || result.Decision.ID != decisionID ||
		(result.Decision.Status != "accepted" && (result.Accepted || result.Decision.Status != "superseded")) ||
		result.Decision.Outcome != strings.TrimSpace(body.Outcome) ||
		result.Decision.Rationale != strings.TrimSpace(body.Rationale) ||
		len(result.Decision.DeciderIDs) != 1 || result.Decision.DeciderIDs[0] != principal.ID {
		handler.writeError(response, request, errors.New("invalid accepted Decision application result"))
		return
	}
	handler.writeJSON(response, request, http.StatusOK, decisionResponse{Data: decision})
}

func (handler *CollaborationHandler) createTicket(response http.ResponseWriter, request *http.Request) {
	workspaceID := request.PathValue("workspace_id")
	decisionID := request.PathValue("decision_id")
	principal, err := handler.authenticate(request, workspaceID, true)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	decisionRef, err := validateCollaborationPath(workspaceID, "decision", decisionID)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	if request.URL.RawQuery != "" {
		handler.writeError(response, request, fmt.Errorf("%w: query parameters are not supported", authz.ErrInvalid))
		return
	}
	raw, err := decodeStrictObject(response, request, []string{"client_operation_id", "title"}, maxCreateTicketBodyBytes, "classification")
	var title, operation string
	if err == nil {
		err = decodeCommandFields(raw, map[string]any{"client_operation_id": &operation, "title": &title})
	}
	var classification *cp.Classification
	if err == nil {
		classification, err = decodeInitialClassification(raw["classification"])
	}
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	result, err := handler.collaboration.CreateTicketFromDecision(
		request.Context(),
		webInvocation(principal, request),
		goldenpath.CreateTicketInput{
			DecisionID:        decisionID,
			ClientOperationID: operation,
			Title:             title,
			Classification:    classification,
		},
	)
	if err != nil {
		handler.writeError(response, request, err)
		return
	}
	ticket, err := publicTicket(result.Ticket)
	if err != nil {
		handler.writeError(response, request, fmt.Errorf("invalid created Ticket application result: %w", err))
		return
	}
	if result.Ticket.WorkspaceID != workspaceID ||
		result.Ticket.Title != strings.TrimSpace(title) || (result.Created && (result.Ticket.Status != "open" || result.Ticket.StatusRevision != 1)) {
		handler.writeError(response, request, errors.New("invalid created Ticket application result"))
		return
	}
	status := http.StatusOK
	if result.Created {
		status = http.StatusCreated
	}
	handler.writeJSON(response, request, status, ticketResponse{Data: createdTicketDTO{
		Ticket:         ticket,
		SourceDecision: publicRef(decisionRef),
	}})
}

func (handler *CollaborationHandler) authenticate(
	request *http.Request,
	workspaceID string,
	write bool,
) (authz.Principal, error) {
	return authenticateWorkspaceRequest(request, workspaceID, write, handler.sessions, handler.session, handler.proxy)
}

func validateCollaborationPath(workspaceID string, entityType string, entityID string) (entityref.Ref, error) {
	if !validScopedID(workspaceID, "wrk_") {
		return entityref.Ref{}, fmt.Errorf("%w: invalid Workspace ID", authz.ErrInvalid)
	}
	target := entityref.Ref{Type: entityType, ID: entityID}
	if err := entityref.M0Registry().Validate(target); err != nil {
		return entityref.Ref{}, fmt.Errorf("%w: invalid %s ID", authz.ErrInvalid, entityType)
	}
	return target, nil
}

func publicCollaborationView(target entityref.Ref, view goldenpath.NexusView, documentCapabilities bool) (collaborationViewDTO, error) {
	if view.Current.Ref != target {
		return collaborationViewDTO{}, errors.New("collaboration Current projection does not match target")
	}
	relations, err := publicCollaborationRelations(view.Relations)
	if err != nil {
		return collaborationViewDTO{}, err
	}
	sources, err := collaborationSourceRelations(target.Type, view.Relations)
	if err != nil {
		return collaborationViewDTO{}, err
	}
	timeline, err := publicCollaborationTimeline(view.Timeline)
	if err != nil {
		return collaborationViewDTO{}, err
	}
	dto := collaborationViewDTO{Relations: relations, Timeline: &timeline}
	if target.Type == "ticket" {
		if view.TicketCapabilities == nil || (view.TicketCapabilities.ChangeStatus && view.Current.StatusRevision == goldenpath.MaxTicketStatusRevision) {
			return collaborationViewDTO{}, errors.New("invalid Ticket capabilities")
		}
		cap := &ticketCapabilitiesDTO{ChangeStatus: view.TicketCapabilities.ChangeStatus}
		if documentCapabilities {
			cap.CreateDocument = &view.TicketCapabilities.CreateDocument
		}
		dto.Capabilities = cap
	} else if view.TicketCapabilities != nil || view.Current.StatusRevision != 0 {
		return collaborationViewDTO{}, errors.New("unexpected Ticket state fields")
	}
	if target.Type == "decision" {
		c := view.DecisionCapabilities
		if c == nil || c.Accept != c.Reject || ((c.Accept || c.Reject) && view.Current.Status != "proposed") || ((c.CreateTicket || c.Review) && view.Current.Status != "accepted") || ((c.Accept || c.Reject || c.Supersede || c.Review) && !c.RetryDecision) || (c.Supersede && (view.Current.Status != "accepted" || view.Current.DecisionRevision != 2)) || (c.CreateTicket && !c.RetryTicketCreation) || (c.RetryTicketCreation && view.Current.Status != "accepted" && view.Current.Status != "superseded") {
			return collaborationViewDTO{}, errors.New("invalid Decision capabilities")
		}
		dto.Capabilities = c
	} else if view.DecisionCapabilities != nil || view.Current.DecisionRevision != 0 {
		return collaborationViewDTO{}, errors.New("unexpected Decision capabilities")
	}
	switch target.Type {
	case "thread":
		current, err := publicThreadCurrent(view.Current, sources, view.Timeline)
		if err != nil {
			return collaborationViewDTO{}, err
		}
		dto.Current = current
	case "decision":
		current, err := publicDecisionProjection(view.Current, sources, view.Timeline)
		if err != nil {
			return collaborationViewDTO{}, err
		}
		dto.Current = current
	case "ticket":
		current, err := publicTicketProjection(view.Current, sources, view.Timeline, view.TicketMessageSource != nil)
		if err != nil {
			return collaborationViewDTO{}, err
		}
		if view.TicketMessageSource != nil {
			loc := *view.TicketMessageSource
			var visible *executionMessageDTO
			dto.SourceMessage = &visible
			if loc.MessageID == "" {
				dto.Relations = append(dto.Relations, collaborationRelationDTO{Visibility: "restricted"})
			} else {
				source, e := publicExecutionMessage(loc)
				if e != nil {
					return collaborationViewDTO{}, e
				}
				visible = &source
				dto.Relations = append(dto.Relations, collaborationRelationDTO{Visibility: "readable", Direction: "outgoing", RelationType: "started-from", Target: &visibleEntityDTO{Ref: source.Ref, Title: "Message"}})
			}
		}

		dto.Current = current
	default:
		return collaborationViewDTO{}, fmt.Errorf("unsupported collaboration target type %q", target.Type)
	}
	return dto, nil
}

func publicThreadCurrent(
	current goldenpath.CurrentProjection,
	relations []goldenpath.RelationProjection,
	timeline []goldenpath.TimelineItem,
) (threadCurrentDTO, error) {
	if current.GoverningProjectID == "" || current.Title == "" ||
		(current.Visibility != "project" && current.Visibility != "restricted") ||
		current.CreatedBy.Kind != "user" || !validScopedID(current.CreatedBy.ID, "usr_") ||
		current.CreatedAt.IsZero() || current.UpdatedAt.IsZero() || current.UpdatedAt.Before(current.CreatedAt) ||
		current.Status != "" || current.Outcome != "" || current.Rationale != "" || current.RejectionReason != "" ||
		current.ProposerID != "" || len(current.DeciderIDs) != 0 || current.DecidedAt != nil ||
		len(timeline) != 0 {
		return threadCurrentDTO{}, errors.New("invalid Thread Nexus View Current projection")
	}
	project := entityref.Ref{Type: "project", ID: current.GoverningProjectID}
	if err := entityref.M0Registry().Validate(project); err != nil {
		return threadCurrentDTO{}, fmt.Errorf("invalid Thread governing Project: %w", err)
	}
	dto := threadCurrentDTO{
		Ref:        publicRef(current.Ref),
		Project:    publicRef(project),
		Title:      current.Title,
		Visibility: current.Visibility,
		CreatedBy:  deploymentActorDTO{Kind: current.CreatedBy.Kind, ID: current.CreatedBy.ID},
		CreatedAt:  publicTime(current.CreatedAt),
		UpdatedAt:  publicTime(current.UpdatedAt),
	}
	if current.OriginChannel == nil {
		if len(relations) != 0 {
			return threadCurrentDTO{}, errors.New("project-origin Thread has unexpected source relation")
		}
		return dto, nil
	}
	channel, err := requiredVisibleEntity(*current.OriginChannel, "channel")
	if err != nil {
		return threadCurrentDTO{}, err
	}
	if len(relations) != 1 {
		return threadCurrentDTO{}, errors.New("messaging-origin Thread requires one source relation")
	}
	// publicCollaborationRelations has already checked the opaque restricted shape.
	source := relations[0]
	if source.State != goldenpath.ProjectionRestricted && !(source.State == goldenpath.ProjectionVisible &&
		source.Direction == "outgoing" && source.RelationType == "started-from" &&
		source.Target.Type == "message" && source.Title == "Message") {
		return threadCurrentDTO{}, errors.New("invalid messaging-origin Thread source")
	}
	dto.OriginChannel = &channel
	return dto, nil
}

func publicDecisionProjection(
	current goldenpath.CurrentProjection,
	relations []goldenpath.RelationProjection,
	timeline []goldenpath.TimelineItem,
) (decisionCurrentDTO, error) {
	if current.Visibility != "" || current.CreatedBy != (goldenpath.ActorRef{}) ||
		current.OriginChannel != nil || current.Component != nil || current.Environment != nil ||
		current.CIRun != nil || current.StartedAt != nil || current.CompletedAt != nil ||
		current.RecordedAt != nil || len(relations) != 1 {
		return decisionCurrentDTO{}, errors.New("unexpected fields in Decision Nexus View")
	}
	if relations[0].State == goldenpath.ProjectionVisible &&
		(relations[0].RelationType != "derived-from" || relations[0].Target.Type != "thread") {
		return decisionCurrentDTO{}, errors.New("Decision requires a derived-from Thread relation")
	}
	for _, item := range timeline {
		if item.ActivityType != "decision.proposed" && item.ActivityType != "decision.accepted" && item.ActivityType != "decision.rejected" && item.ActivityType != "decision.superseded" {
			return decisionCurrentDTO{}, errors.New("unexpected Decision Timeline item")
		}
	}
	return publicDecision(goldenpath.Decision{
		DecisionRevision:   current.DecisionRevision,
		ID:                 current.Ref.ID,
		WorkspaceID:        "projection",
		GoverningProjectID: current.GoverningProjectID,
		Question:           current.Title,
		Outcome:            current.Outcome,
		Rationale:          current.Rationale,
		RejectionReason:    current.RejectionReason,
		Status:             current.Status,
		ProposerID:         current.ProposerID,
		DeciderIDs:         current.DeciderIDs,
		DecidedAt:          current.DecidedAt,
		CreatedAt:          current.CreatedAt,
		UpdatedAt:          current.UpdatedAt,
	})
}

func publicTicketProjection(
	current goldenpath.CurrentProjection,
	relations []goldenpath.RelationProjection,
	timeline []goldenpath.TimelineItem,
	messageSource bool,
) (ticketCurrentDTO, error) {
	if current.Visibility != "" || current.CreatedBy.Kind != "user" || current.OriginChannel != nil || current.Outcome != "" ||
		current.Rationale != "" || current.RejectionReason != "" || current.ProposerID != "" || len(current.DeciderIDs) != 0 ||
		current.DecidedAt != nil || current.Component != nil || current.Environment != nil ||
		current.CIRun != nil || current.StartedAt != nil || current.CompletedAt != nil ||
		current.RecordedAt != nil || (messageSource && len(relations) != 0) || (!messageSource && (len(relations) != 1 ||
		relations[0].State != goldenpath.ProjectionVisible || relations[0].RelationType != "implements" ||
		relations[0].Target.Type != "decision")) {
		return ticketCurrentDTO{}, errors.New("invalid Ticket Nexus View")
	}
	allowed := (goldenpath.TicketTimelineSelection{DueDate: true, Execution: true, Classification: true}).EventTypes()
	for _, item := range timeline {
		if !slices.Contains(allowed, item.ActivityType) {
			return ticketCurrentDTO{}, errors.New("unexpected Ticket Timeline item")
		}
	}
	return publicTicket(goldenpath.Ticket{
		ID:                 current.Ref.ID,
		WorkspaceID:        "projection",
		GoverningProjectID: current.GoverningProjectID,
		Title:              current.Title,
		Status:             current.Status,
		StatusRevision:     current.StatusRevision,
		CreatedBy:          current.CreatedBy.ID,
		CreatedAt:          current.CreatedAt,
		UpdatedAt:          current.UpdatedAt,
	})
}

func publicDecision(decision goldenpath.Decision) (decisionCurrentDTO, error) {
	ref := entityref.Ref{Type: "decision", ID: decision.ID}
	project := entityref.Ref{Type: "project", ID: decision.GoverningProjectID}
	if err := entityref.M0Registry().Validate(ref); err != nil {
		return decisionCurrentDTO{}, fmt.Errorf("invalid Decision reference: %w", err)
	}
	if err := entityref.M0Registry().Validate(project); err != nil {
		return decisionCurrentDTO{}, fmt.Errorf("invalid Decision governing Project: %w", err)
	}
	if decision.Question == "" || !validScopedID(decision.ProposerID, "usr_") ||
		decision.CreatedAt.IsZero() || decision.UpdatedAt.IsZero() || decision.UpdatedAt.Before(decision.CreatedAt) {
		return decisionCurrentDTO{}, errors.New("invalid Decision application projection")
	}
	dto := decisionCurrentDTO{
		DecisionRevision: decision.DecisionRevision,
		Ref:              publicRef(ref),
		Project:          publicRef(project),
		Question:         decision.Question,
		Status:           decision.Status,
		Proposer:         deploymentActorDTO{Kind: "user", ID: decision.ProposerID},
		Deciders:         make([]deploymentActorDTO, 0, len(decision.DeciderIDs)),
		CreatedAt:        publicTime(decision.CreatedAt),
		UpdatedAt:        publicTime(decision.UpdatedAt),
	}
	switch decision.Status {
	case "proposed":
		if decision.RejectionReason != "" || decision.Outcome != "" || decision.Rationale != "" || len(decision.DeciderIDs) != 0 || decision.DecidedAt != nil {
			return decisionCurrentDTO{}, errors.New("proposed Decision has accepted fields")
		}
	case "accepted", "rejected", "superseded":
		if len(decision.DeciderIDs) == 0 || decision.DecidedAt == nil || decision.DecidedAt.Before(decision.CreatedAt) || decision.DecidedAt.After(decision.UpdatedAt) {
			return decisionCurrentDTO{}, errors.New("accepted Decision is missing confirmation fields")
		}
		decidedAt := publicTime(*decision.DecidedAt)
		dto.DecidedAt = &decidedAt
		if decision.Status == "accepted" || decision.Status == "superseded" {
			if decision.Outcome == "" || decision.Rationale == "" || decision.RejectionReason != "" {
				return decisionCurrentDTO{}, errors.New("invalid accepted Decision fields")
			}
			outcome, rationale := decision.Outcome, decision.Rationale
			dto.Outcome, dto.Rationale = &outcome, &rationale
		} else {
			if decision.Outcome != "" || decision.Rationale != "" || len(decision.DeciderIDs) != 1 || !goldenpath.ValidRejectionReason(decision.RejectionReason) {
				return decisionCurrentDTO{}, errors.New("invalid rejected Decision fields")
			}
			reason := decision.RejectionReason
			dto.RejectionReason = &reason
		}
		for _, id := range decision.DeciderIDs {
			if !validScopedID(id, "usr_") {
				return decisionCurrentDTO{}, errors.New("invalid Decision decider")
			}
			dto.Deciders = append(dto.Deciders, deploymentActorDTO{Kind: "user", ID: id})
		}
	default:
		return decisionCurrentDTO{}, fmt.Errorf("unsupported public Decision status %q", decision.Status)
	}
	validRevision := (decision.Status == "proposed" && decision.DecisionRevision == 1) ||
		(decision.Status == "rejected" && decision.DecisionRevision == 2 && decision.DecidedAt != nil && decision.UpdatedAt.Equal(*decision.DecidedAt)) ||
		(decision.Status == "accepted" && decision.DecidedAt != nil && ((decision.DecisionRevision == 2 && decision.UpdatedAt.Equal(*decision.DecidedAt)) || (decision.DecisionRevision == 3 && decision.UpdatedAt.After(*decision.DecidedAt)))) ||
		(decision.Status == "superseded" && (decision.DecisionRevision == 3 || decision.DecisionRevision == 4) && decision.DecidedAt != nil && decision.UpdatedAt.After(*decision.DecidedAt))
	if !validRevision {
		return decisionCurrentDTO{}, errors.New("Decision revision or time mismatch")
	}
	return dto, nil
}

func publicTicket(ticket goldenpath.Ticket) (ticketCurrentDTO, error) {
	ref := entityref.Ref{Type: "ticket", ID: ticket.ID}
	project := entityref.Ref{Type: "project", ID: ticket.GoverningProjectID}
	if err := entityref.M0Registry().Validate(ref); err != nil {
		return ticketCurrentDTO{}, fmt.Errorf("invalid Ticket reference: %w", err)
	}
	if err := entityref.M0Registry().Validate(project); err != nil {
		return ticketCurrentDTO{}, fmt.Errorf("invalid Ticket governing Project: %w", err)
	}
	if ticket.Title == "" || !goldenpath.ValidTicketStatus(ticket.Status) || !goldenpath.ValidTicketStatusRevision(ticket.StatusRevision) || !validScopedID(ticket.CreatedBy, "usr_") || ticket.CreatedAt.IsZero() ||
		ticket.UpdatedAt.IsZero() || ticket.UpdatedAt.Before(ticket.CreatedAt) {
		return ticketCurrentDTO{}, errors.New("invalid Ticket application projection")
	}
	return ticketCurrentDTO{
		Ref:            publicRef(ref),
		Project:        publicRef(project),
		Title:          ticket.Title,
		Status:         ticket.Status,
		StatusRevision: ticket.StatusRevision,
		CreatedBy:      deploymentActorDTO{Kind: "user", ID: ticket.CreatedBy},
		CreatedAt:      publicTime(ticket.CreatedAt),
		UpdatedAt:      publicTime(ticket.UpdatedAt),
	}, nil
}

// Separate original evidence from allowed incoming discoveries before validating
// the existing Current/source contract. Restricted discoveries are never valid.
func collaborationSourceRelations(entityType string, relations []goldenpath.RelationProjection) ([]goldenpath.RelationProjection, error) {
	sources := make([]goldenpath.RelationProjection, 0, 1)
	seen := make(map[entityref.Ref]bool)
	for _, relation := range relations {
		if relation.RelationType == "supersedes" {
			if entityType != "decision" || relation.State != goldenpath.ProjectionVisible || relation.Target.Type != "decision" || seen[relation.Target] {
				return nil, errors.New("invalid supersession context relation")
			}
			seen[relation.Target] = true
			continue
		}
		if entityType == "ticket" && relation.State == goldenpath.ProjectionRestricted {
			continue
		}
		if entityType == "ticket" && relation.Direction == "outgoing" && relation.State == goldenpath.ProjectionVisible && ((relation.RelationType == "relates-to" && relation.Target.Type == "document") || (relation.RelationType == "affects" && relation.Target.Type == "component")) {
			if seen[relation.Target] {
				return nil, errors.New("duplicate Ticket context relation")
			}
			seen[relation.Target] = true
			continue
		}
		if relation.State == goldenpath.ProjectionRestricted || relation.Direction == "outgoing" {
			sources = append(sources, relation)
			continue
		}
		if relation.Direction != "incoming" || relation.State != goldenpath.ProjectionVisible ||
			!((entityType == "thread" && relation.RelationType == "derived-from" && relation.Target.Type == "decision") ||
				(entityType == "decision" && relation.RelationType == "implements" && relation.Target.Type == "ticket")) || seen[relation.Target] {
			return nil, errors.New("unexpected incoming collaboration relation")
		}
		seen[relation.Target] = true
	}
	return sources, nil
}

func publicCollaborationRelations(relations []goldenpath.RelationProjection) ([]collaborationRelationDTO, error) {
	dto := make([]collaborationRelationDTO, 0, len(relations))
	for _, relation := range relations {
		switch relation.State {
		case goldenpath.ProjectionRestricted:
			if relation.Direction != "" || relation.RelationType != "" || relation.Target != (entityref.Ref{}) || relation.Title != "" || relation.Supersession != nil {
				return nil, errors.New("restricted relation leaks fields")
			}
			dto = append(dto, collaborationRelationDTO{Visibility: "restricted"})
		case goldenpath.ProjectionVisible:
			if relation.Direction != "outgoing" && relation.Direction != "incoming" {
				return nil, errors.New("invalid collaboration relation direction")
			}
			entity, err := requiredVisibleEntity(goldenpath.SubjectProjection{
				State: relation.State,
				Ref:   relation.Target,
				Title: relation.Title,
			}, "")
			if err != nil {
				return nil, err
			}
			if relation.RelationType != "started-from" && relation.RelationType != "derived-from" &&
				relation.RelationType != "implements" && relation.RelationType != "relates-to" && relation.RelationType != "affects" && relation.RelationType != "supersedes" {
				return nil, fmt.Errorf("unsupported collaboration relation %q", relation.RelationType)
			}
			var sup *supersessionRelationDTO
			if relation.RelationType == "supersedes" {
				v := relation.Supersession
				if v == nil || !goldenpath.ValidRejectionReason(v.Reason) || v.Actor.Kind != "user" || !validScopedID(v.Actor.ID, "usr_") || v.OccurredAt.IsZero() {
					return nil, errors.New("invalid supersession relation details")
				}
				sup = &supersessionRelationDTO{Reason: v.Reason, Actor: deploymentActorDTO{Kind: v.Actor.Kind, ID: v.Actor.ID}, OccurredAt: publicTime(v.OccurredAt)}
			} else if relation.Supersession != nil {
				return nil, errors.New("unexpected supersession metadata")
			}
			dto = append(dto, collaborationRelationDTO{
				Supersession: sup,
				Visibility:   "readable",
				Direction:    relation.Direction,
				RelationType: relation.RelationType,
				Target:       &entity,
			})
		default:
			return nil, fmt.Errorf("invalid collaboration relation state %q", relation.State)
		}
	}
	return dto, nil
}

func publicCollaborationTimeline(items []goldenpath.TimelineItem) ([]collaborationTimelineDTO, error) {
	dto := make([]collaborationTimelineDTO, 0, len(items))
	for _, item := range items {
		imported := item.SafeFacts["imported"] == "true"
		extra := 0
		if imported {
			extra = 1
		} else if _, ok := item.SafeFacts["imported"]; ok {
			return nil, errors.New("invalid import marker")
		}

		if !validScopedID(item.EventID, "evt_") || item.Actor.Kind != "user" ||
			!validScopedID(item.Actor.ID, "usr_") || item.OccurredAt.IsZero() ||
			item.ProjectionVersion != goldenpath.ActivityProjectionVersion {
			return nil, errors.New("invalid collaboration Timeline item")
		}
		if item.ActivityType == cp.TicketClassificationChanged {
			change, err := cp.DecodeClassificationChange([]byte(item.SafeFacts["classification"]))
			if err != nil || len(item.SafeFacts) != 1+extra || len(item.Subjects) != 0 {
				return nil, errors.New("invalid Ticket classification Timeline item")
			}
			dto = append(dto, collaborationTimelineDTO{
				Imported: imported, ID: item.EventID, ActivityType: item.ActivityType,
				Actor:      deploymentActorDTO{Kind: item.Actor.Kind, ID: item.Actor.ID},
				OccurredAt: publicTime(item.OccurredAt), Subjects: []collaborationSubjectDTO{},
				Classification: &change,
			})
			continue
		}
		if item.ActivityType == goldenpath.TicketDueDateChanged {
			from, e1 := strconv.Atoi(item.SafeFacts["from_revision"])
			to, e2 := strconv.Atoi(item.SafeFacts["to_revision"])
			change := cp.DueDateChange{FromRevision: from, ToRevision: to}
			before, hasBefore := item.SafeFacts["from"]
			after, hasAfter := item.SafeFacts["to"]
			if before != "" {
				change.From = &before
			}
			if after != "" {
				change.To = &after
			}
			if e1 != nil || e2 != nil || strconv.Itoa(from) != item.SafeFacts["from_revision"] || strconv.Itoa(to) != item.SafeFacts["to_revision"] ||
				!hasBefore || !hasAfter || len(item.SafeFacts) != 4+extra || len(item.Subjects) != 0 || !change.Valid() {
				return nil, errors.New("invalid Ticket due date Timeline facts")
			}
			dto = append(dto, collaborationTimelineDTO{Imported: imported, ID: item.EventID,
				ActivityType: item.ActivityType, Actor: deploymentActorDTO{Kind: item.Actor.Kind, ID: item.Actor.ID},
				OccurredAt: publicTime(item.OccurredAt), Subjects: []collaborationSubjectDTO{}, DueDate: &change})
			continue
		}
		if item.ActivityType == "ticket.priority-changed" {
			from, e1 := strconv.Atoi(item.SafeFacts["from_revision"])
			to, e2 := strconv.Atoi(item.SafeFacts["to_revision"])
			change := goldenpath.TicketPriorityChange{From: item.SafeFacts["from"], To: item.SafeFacts["to"], FromRevision: from, ToRevision: to}
			if e1 != nil || e2 != nil || strconv.Itoa(from) != item.SafeFacts["from_revision"] || strconv.Itoa(to) != item.SafeFacts["to_revision"] || len(item.SafeFacts) != 4+extra || len(item.Subjects) != 0 || !change.Valid() {
				return nil, errors.New("invalid priority timeline facts")
			}
			dto = append(dto, collaborationTimelineDTO{Imported: imported, ID: item.EventID, ActivityType: item.ActivityType, Actor: deploymentActorDTO{Kind: item.Actor.Kind, ID: item.Actor.ID}, OccurredAt: publicTime(item.OccurredAt), Subjects: []collaborationSubjectDTO{}, Priority: &change})
			continue
		}
		if item.ActivityType == "ticket.assignee-changed" {
			from, e1 := strconv.Atoi(item.SafeFacts["from_revision"])
			to, e2 := strconv.Atoi(item.SafeFacts["to_revision"])
			change := goldenpath.TicketAssignmentChange{FromRevision: from, ToRevision: to}
			if v := item.SafeFacts["from_user_id"]; v != "" {
				change.FromUserID = &v
			}
			if v := item.SafeFacts["to_user_id"]; v != "" {
				change.ToUserID = &v
			}
			if e1 != nil || e2 != nil || strconv.Itoa(from) != item.SafeFacts["from_revision"] || strconv.Itoa(to) != item.SafeFacts["to_revision"] || len(item.SafeFacts) != 4+extra || len(item.Subjects) != 0 || !change.Valid() {
				return nil, errors.New("invalid assignment timeline facts")
			}
			if _, ok := item.SafeFacts["from_user_id"]; !ok {
				return nil, errors.New("missing assignment identity")
			}
			if _, ok := item.SafeFacts["to_user_id"]; !ok {
				return nil, errors.New("missing assignment identity")
			}
			dto = append(dto, collaborationTimelineDTO{Imported: imported, ID: item.EventID, ActivityType: item.ActivityType, Actor: deploymentActorDTO{Kind: item.Actor.Kind, ID: item.Actor.ID}, OccurredAt: publicTime(item.OccurredAt), Subjects: []collaborationSubjectDTO{}, Assignment: &change})
			continue
		}
		if item.ActivityType == "ticket.status-changed" {
			from, e1 := strconv.Atoi(item.SafeFacts["from_status_revision"])
			to, e2 := strconv.Atoi(item.SafeFacts["to_status_revision"])
			transition := goldenpath.TicketStatusTransition{FromStatus: item.SafeFacts["from_status"], ToStatus: item.SafeFacts["to_status"], FromRevision: from, ToRevision: to}
			if e1 != nil || e2 != nil || strconv.Itoa(from) != item.SafeFacts["from_status_revision"] || strconv.Itoa(to) != item.SafeFacts["to_status_revision"] ||
				len(item.SafeFacts) != 4+extra || len(item.Subjects) != 0 || !transition.Valid() {
				return nil, errors.New("invalid Ticket status Timeline facts")
			}
			dto = append(dto, collaborationTimelineDTO{Imported: imported, ID: item.EventID, ActivityType: item.ActivityType, Actor: deploymentActorDTO{Kind: item.Actor.Kind, ID: item.Actor.ID},
				OccurredAt: publicTime(item.OccurredAt), Subjects: []collaborationSubjectDTO{}, FromStatus: transition.FromStatus, ToStatus: transition.ToStatus, FromRevision: from, ToRevision: to})
			continue
		}
		var sup *supersessionTimelineDTO
		if item.ActivityType == "decision.superseded" {
			from, e1 := strconv.Atoi(item.SafeFacts["from_revision"])
			to, e2 := strconv.Atoi(item.SafeFacts["to_revision"])
			side := item.SafeFacts["side"]
			if e1 != nil || e2 != nil || strconv.Itoa(from) != item.SafeFacts["from_revision"] || strconv.Itoa(to) != item.SafeFacts["to_revision"] || len(item.SafeFacts) != 3+extra || to != from+1 || !((side == "superseded" && (from == 2 || from == 3)) || (side == "replacement" && from == 2)) {
				return nil, errors.New("invalid supersession timeline facts")
			}
			sup = &supersessionTimelineDTO{Side: side, FromRevision: from, ToRevision: to}
		}
		if item.ActivityType == "ticket.created" && item.SafeFacts["origin"] == "message" {
			extra++
		}
		if sup == nil && len(item.SafeFacts) != 1+extra {
			return nil, errors.New("invalid collaboration Timeline facts")
		}
		expectedStatus, subjectType, relationState := "", "", ""
		switch item.ActivityType {
		case "decision.proposed":
			expectedStatus, subjectType = "proposed", "thread"
		case "decision.accepted":
			expectedStatus = "accepted"
		case "decision.rejected":
			expectedStatus = "rejected"
		case "decision.superseded":
			subjectType = "decision"
		case "ticket.created":
			expectedStatus, subjectType = "open", "decision"
			if item.SafeFacts["origin"] == "message" {
				subjectType = "message"
			}
		case goldenpath.DiscussionLinked:
			relationState, subjectType = "active", "thread"
		case goldenpath.DiscussionUnlinked:
			relationState, subjectType = "removed", "thread"
		case "ticket.component-linked":
			relationState, subjectType = "active", "component"
		case "ticket.component-unlinked":
			relationState, subjectType = "removed", "component"
		default:
			return nil, fmt.Errorf("unsupported collaboration Activity type %q", item.ActivityType)
		}
		if item.SafeFacts["status"] != expectedStatus || item.SafeFacts["relation_state"] != relationState || (subjectType == "" && len(item.Subjects) != 0) || (subjectType != "" && len(item.Subjects) != 1) {
			return nil, errors.New("invalid collaboration Timeline facts")
		}
		entry := collaborationTimelineDTO{Imported: imported, Supersession: sup,
			ID:            item.EventID,
			ActivityType:  item.ActivityType,
			Actor:         deploymentActorDTO{Kind: item.Actor.Kind, ID: item.Actor.ID},
			OccurredAt:    publicTime(item.OccurredAt),
			Status:        item.SafeFacts["status"],
			RelationState: item.SafeFacts["relation_state"],
			Subjects:      make([]collaborationSubjectDTO, 0, len(item.Subjects)),
		}
		for _, subject := range item.Subjects {
			switch subject.State {
			case goldenpath.ProjectionRestricted:
				if subject.Ref != (entityref.Ref{}) || subject.Title != "" {
					return nil, errors.New("restricted Timeline subject leaks fields")
				}
				entry.Subjects = append(entry.Subjects, collaborationSubjectDTO{Visibility: "restricted"})
			case goldenpath.ProjectionVisible:
				entity, err := requiredVisibleEntity(subject, subjectType)
				if err != nil {
					return nil, err
				}
				entry.Subjects = append(entry.Subjects, collaborationSubjectDTO{Visibility: "readable", Entity: &entity})
			default:
				return nil, fmt.Errorf("invalid collaboration subject state %q", subject.State)
			}
		}
		dto = append(dto, entry)
	}
	return dto, nil
}

func (handler *CollaborationHandler) methodNotAllowed(response http.ResponseWriter, request *http.Request) {
	if strings.HasSuffix(request.URL.Path, "/reviews") {
		response.Header().Set("Allow", "GET, POST")
	} else if strings.HasSuffix(request.URL.Path, "/nexus-view") || strings.HasSuffix(request.URL.Path, "/nexus-view/relations") || strings.HasSuffix(request.URL.Path, "/nexus-view/timeline") {
		response.Header().Set("Allow", http.MethodGet)
	} else {
		response.Header().Set("Allow", http.MethodPost)
	}
	handler.writeError(response, request, ErrMethodNotAllowed)
}

func (handler *CollaborationHandler) notFound(response http.ResponseWriter, request *http.Request) {
	handler.writeError(response, request, authz.ErrNotFound)
}

func (handler *CollaborationHandler) writeJSON(
	response http.ResponseWriter,
	request *http.Request,
	status int,
	value any,
) {
	body, err := json.Marshal(value)
	if err != nil {
		handler.writeError(response, request, fmt.Errorf("marshal public collaboration response: %w", err))
		return
	}
	response.Header().Set("Content-Type", "application/json; charset=utf-8")
	response.WriteHeader(status)
	if _, err := response.Write(append(body, '\n')); err != nil {
		log.Printf("write public collaboration response request_id=%s: %v", RequestID(request.Context()), err)
	}
}

func (handler *CollaborationHandler) writeError(response http.ResponseWriter, request *http.Request, err error) {
	if MapApplicationError(err).StatusCode == http.StatusInternalServerError {
		log.Printf("public collaboration request failed request_id=%s: %v", RequestID(request.Context()), err)
	}
	if writeErr := WriteError(response, RequestID(request.Context()), err); writeErr != nil {
		log.Printf("write public collaboration error: %v", writeErr)
	}
}

func validTicketViewInclude(value string) bool {
	switch value {
	case "due_date", "execution_context", "classification", "due_date,execution_context",
		"due_date,classification", "execution_context,classification", "due_date,execution_context,classification":
		return true
	default:
		return false
	}
}
