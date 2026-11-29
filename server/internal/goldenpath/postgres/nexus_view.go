package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
	"github.com/laugh0608/RadishNexus/server/internal/platform/entityref"
)

func (store *Store) GetNexusView(
	ctx context.Context,
	principal authz.Principal,
	target entityref.Ref,
) (goldenpath.NexusView, error) {
	return store.getNexusView(ctx, principal, target, false, false)
}

func (store *Store) GetNexusSummary(ctx context.Context, principal authz.Principal, target entityref.Ref) (goldenpath.NexusView, error) {
	return store.getNexusView(ctx, principal, target, true, false)
}

func (store *Store) GetTicketWithoutTimeline(ctx context.Context, p authz.Principal, ticket string, summary bool) (goldenpath.NexusView, error) {
	return store.getNexusView(ctx, p, entityref.Ref{Type: "ticket", ID: ticket}, summary, true)
}

func (store *Store) getNexusView(ctx context.Context, principal authz.Principal, target entityref.Ref, summary, separateTimeline bool) (view goldenpath.NexusView, err error) {
	if err := principal.ValidateUser(); err != nil {
		return view, err
	}

	tx, err := store.beginAdmission(ctx, principal, pgx.TxOptions{
		IsoLevel: pgx.RepeatableRead,
	})
	if err != nil {
		return view, fmt.Errorf("begin Nexus View transaction: %w", err)
	}
	defer rollback(ctx, tx, &err)

	if target.Type == "ticket" || target.Type == "decision" {
		if _, err = configurationActor(ctx, tx, principal); err != nil {
			return view, err
		}
	}
	exists, canRead, err := entityAccess(ctx, tx, principal, target)
	if err != nil {
		return view, err
	}
	if !exists || !canRead {
		return view, authz.ErrNotFound
	}

	view.Current, err = loadCurrentProjection(ctx, tx, principal, target)
	if err != nil {
		return view, err
	}
	if target.Type == "ticket" {
		var messageID string
		e := tx.QueryRow(ctx, `SELECT to_id FROM radishnexus.entity_links WHERE workspace_id=$1 AND from_type='ticket' AND from_id=$2 AND relation_type='started-from' AND to_type='message' AND state='active'`, principal.WorkspaceID, target.ID).Scan(&messageID)
		if e == nil {
			facts, readErr := readableMessage(ctx, tx, principal, messageID)
			switch {
			case readErr == nil:
				view.TicketMessageSource = &goldenpath.MessageLocation{MessageID: messageID, ChannelID: facts.channelID, ThreadID: facts.threadID}
			case errors.Is(readErr, authz.ErrNotFound):
				view.TicketMessageSource = &goldenpath.MessageLocation{}
			default:
				return view, readErr
			}
		} else if !errors.Is(e, pgx.ErrNoRows) {
			return view, e
		}

		access, readable, e := readProjectAccess(ctx, tx, principal, view.Current.GoverningProjectID)
		if e != nil {
			return view, e
		}
		if !readable {
			return view, authz.ErrNotFound
		}
		view.TicketCapabilities = &goldenpath.TicketCapabilities{
			ChangeStatus:   access.active && access.role.CanContribute() && view.Current.StatusRevision < goldenpath.MaxTicketStatusRevision,
			CreateDocument: access.requireDocumentWrite() == nil,
		}
	}
	if target.Type == "decision" {
		access, readable, e := readProjectAccess(ctx, tx, principal, view.Current.GoverningProjectID)
		if e != nil {
			return view, e
		}
		if !readable {
			return view, authz.ErrNotFound
		}
		contributes := access.active && access.role.CanContribute()
		caps := &goldenpath.DecisionCapabilities{CreateTicket: view.Current.Status == "accepted" && contributes, RetryTicketCreation: (view.Current.Status == "accepted" || view.Current.Status == "superseded") && contributes}
		if access.active && access.role.CanAcceptDecision() {
			e = requireReadableDecisionEvidence(ctx, tx, principal, target.ID)
			if e != nil && !errors.Is(e, authz.ErrForbidden) {
				return view, e
			}
			caps.RetryDecision = e == nil
			caps.Review = e == nil && view.Current.Status == "accepted"
			caps.Accept, caps.Reject = e == nil && view.Current.Status == "proposed", e == nil && view.Current.Status == "proposed"
			if e == nil && view.Current.Status == "accepted" && view.Current.DecisionRevision < goldenpath.MaxDecisionRevision {
				var outgoing bool
				if e = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM radishnexus.entity_links WHERE workspace_id=$1 AND from_type='decision' AND from_id=$2 AND relation_type='supersedes')`, principal.WorkspaceID, target.ID).Scan(&outgoing); e != nil {
					return view, fmt.Errorf("read supersession capability: %w", e)
				}
				caps.Supersede = !outgoing
			}
		}
		view.DecisionCapabilities = caps
	}
	view.Relations, err = listRelationProjections(ctx, tx, principal, target, summary)
	if err != nil {
		return view, err
	}
	if view.Current.Checkout != nil && view.Current.Checkout.Visibility == goldenpath.ProjectionRestricted {
		view.Relations = []goldenpath.RelationProjection{{State: goldenpath.ProjectionRestricted}}
	}
	if !separateTimeline {
		view.Timeline, err = listTimeline(ctx, tx, principal, target)
		if err != nil {
			return view, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return view, fmt.Errorf("commit Nexus View transaction: %w", err)
	}
	return view, nil
}

func loadCurrentProjection(
	ctx context.Context,
	tx pgx.Tx,
	principal authz.Principal,
	target entityref.Ref,
) (current goldenpath.CurrentProjection, err error) {
	current.Ref = target
	switch target.Type {
	case "thread":
		var originChannelID *string
		err = tx.QueryRow(ctx, `
			SELECT governing_project_id, title, visibility, created_by,
				created_at, updated_at, origin_channel_id
			FROM radishnexus.threads
			WHERE workspace_id = $1 AND id = $2
		`, principal.WorkspaceID, target.ID).Scan(
			&current.GoverningProjectID,
			&current.Title,
			&current.Visibility,
			&current.CreatedBy.ID,
			&current.CreatedAt,
			&current.UpdatedAt,
			&originChannelID,
		)
		if err == nil {
			current.CreatedBy.Kind = "user"
			if originChannelID != nil {
				current.OriginChannel, err = visibleSubjectProjection(
					ctx,
					tx,
					principal,
					entityref.Ref{Type: "channel", ID: *originChannelID},
				)
				if err != nil {
					return goldenpath.CurrentProjection{}, err
				}
			}
		}
	case "decision":
		err = tx.QueryRow(ctx, `
			SELECT governing_project_id, question, status,
				COALESCE(outcome, ''), COALESCE(rationale, ''), proposer_id,
				decider_ids, decided_at, created_at, updated_at, COALESCE(rejection_reason, ''),decision_revision
			FROM radishnexus.decisions
			WHERE workspace_id = $1 AND id = $2
		`, principal.WorkspaceID, target.ID).Scan(
			&current.GoverningProjectID,
			&current.Title,
			&current.Status,
			&current.Outcome,
			&current.Rationale,
			&current.ProposerID,
			&current.DeciderIDs,
			&current.DecidedAt,
			&current.CreatedAt,
			&current.UpdatedAt,
			&current.RejectionReason,
			&current.DecisionRevision,
		)
	case "ticket":
		err = tx.QueryRow(ctx, `
			SELECT governing_project_id, title, status, created_by,
				created_at, updated_at, status_revision
			FROM radishnexus.tickets
			WHERE workspace_id = $1 AND id = $2
		`, principal.WorkspaceID, target.ID).Scan(
			&current.GoverningProjectID,
			&current.Title,
			&current.Status,
			&current.CreatedBy.ID,
			&current.CreatedAt,
			&current.UpdatedAt,
			&current.StatusRevision,
		)
		if err == nil {
			current.CreatedBy.Kind = "user"
		}
	case "ci-run":
		var componentID string
		var recordedAt time.Time
		err = tx.QueryRow(ctx, `
			SELECT component_id, status, started_at, completed_at, created_at, updated_at
			FROM radishnexus.ci_runs
			WHERE workspace_id = $1 AND id = $2
		`, principal.WorkspaceID, target.ID).Scan(
			&componentID,
			&current.Status,
			&current.StartedAt,
			&current.CompletedAt,
			&recordedAt,
			&current.UpdatedAt,
		)
		if err == nil {
			componentRef := entityref.Ref{Type: "component", ID: componentID}
			current.Component, err = visibleSubjectProjection(ctx, tx, principal, componentRef)
			if err != nil {
				return goldenpath.CurrentProjection{}, err
			}
			current.RecordedAt = &recordedAt
			current.Checkout, err = loadCheckoutProjection(ctx, tx, principal, target.ID)
		}
	case "deployment":
		var environmentID string
		var ciRunID string
		var recordedAt time.Time
		err = tx.QueryRow(ctx, `
			SELECT environment_id, ci_run_id, status, started_at, completed_at, recorded_at
			FROM radishnexus.deployments
			WHERE workspace_id = $1 AND id = $2
		`, principal.WorkspaceID, target.ID).Scan(
			&environmentID,
			&ciRunID,
			&current.Status,
			&current.StartedAt,
			&current.CompletedAt,
			&recordedAt,
		)
		if err == nil {
			current.Environment, err = visibleSubjectProjection(
				ctx,
				tx,
				principal,
				entityref.Ref{Type: "environment", ID: environmentID},
			)
			if err != nil {
				return goldenpath.CurrentProjection{}, err
			}
			current.CIRun, err = visibleSubjectProjection(
				ctx,
				tx,
				principal,
				entityref.Ref{Type: "ci-run", ID: ciRunID},
			)
			if err != nil {
				return goldenpath.CurrentProjection{}, err
			}
			current.RecordedAt = &recordedAt
			current.UpdatedAt = recordedAt
		}
	default:
		return current, fmt.Errorf("load Current projection: unsupported target type %q", target.Type)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return goldenpath.CurrentProjection{}, authz.ErrNotFound
	}
	if err != nil {
		return goldenpath.CurrentProjection{}, fmt.Errorf("load %s Current projection: %w", target.Type, err)
	}
	return current, nil
}

func visibleSubjectProjection(
	ctx context.Context,
	tx pgx.Tx,
	principal authz.Principal,
	ref entityref.Ref,
) (*goldenpath.SubjectProjection, error) {
	exists, canRead, err := entityAccess(ctx, tx, principal, ref)
	if err != nil {
		return nil, err
	}
	if !exists || !canRead {
		return nil, authz.ErrNotFound
	}
	title, err := entityTitle(ctx, tx, principal.WorkspaceID, ref)
	if err != nil {
		return nil, err
	}
	return &goldenpath.SubjectProjection{
		State: goldenpath.ProjectionVisible,
		Ref:   ref,
		Title: title,
	}, nil
}

func listTimeline(
	ctx context.Context,
	tx pgx.Tx,
	principal authz.Principal,
	target entityref.Ref,
) ([]goldenpath.TimelineItem, error) {
	type timelineFact struct {
		item     goldenpath.TimelineItem
		subjects []entityref.Ref
	}

	rows, err := tx.Query(ctx, `
		SELECT event_id, activity_type, actor_kind, actor_id, occurred_at,
			subject_refs, projection_version, safe_facts
		FROM radishnexus.activity_items
		WHERE workspace_id = $1
		  AND target_type = $2
		  AND target_id = $3
		  AND projection_version = $4
		  AND activity_type NOT IN ('decision.reviewed','ticket.ci-run-linked','ticket.ci-run-unlinked')
		ORDER BY occurred_at, event_id
	`, principal.WorkspaceID, target.Type, target.ID, goldenpath.ActivityProjectionVersion)
	if err != nil {
		return nil, fmt.Errorf("list Timeline facts: %w", err)
	}

	facts := make([]timelineFact, 0)
	for rows.Next() {
		var fact timelineFact
		var actorID *string
		var subjectJSON []byte
		var safeFactsJSON []byte
		if err := rows.Scan(
			&fact.item.EventID,
			&fact.item.ActivityType,
			&fact.item.Actor.Kind,
			&actorID,
			&fact.item.OccurredAt,
			&subjectJSON,
			&fact.item.ProjectionVersion,
			&safeFactsJSON,
		); err != nil {
			rows.Close()
			return nil, fmt.Errorf("scan Timeline fact: %w", err)
		}
		if actorID != nil && fact.item.ActivityType != "ci-run.recorded" {
			fact.item.Actor.ID = *actorID
		}

		if err := json.Unmarshal(subjectJSON, &fact.subjects); err != nil {
			rows.Close()
			return nil, fmt.Errorf("decode Timeline subjects for event %s: %w", fact.item.EventID, err)
		}
		if err := json.Unmarshal(safeFactsJSON, &fact.item.SafeFacts); err != nil {
			rows.Close()
			return nil, fmt.Errorf("decode Timeline safe facts for event %s: %w", fact.item.EventID, err)
		}
		facts = append(facts, fact)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, fmt.Errorf("iterate Timeline facts: %w", err)
	}
	rows.Close()

	timeline := make([]goldenpath.TimelineItem, 0, len(facts))
	for _, fact := range facts {
		fact.item.Subjects, err = projectActivitySubjects(ctx, tx, principal, fact.subjects)
		if err != nil {
			return nil, fmt.Errorf("project Timeline subjects for event %s: %w", fact.item.EventID, err)
		}
		if fact.item.ActivityType == goldenpath.DiscussionLinked || fact.item.ActivityType == goldenpath.DiscussionUnlinked {
			if len(fact.item.Subjects) != 1 || fact.item.Subjects[0].State != goldenpath.ProjectionVisible {
				continue
			}
		}
		if fact.item.ActivityType == "ci-run.recorded" && len(fact.subjects) == 2 {
			// Do not disclose provenance availability when its Repository is
			// not currently readable. Missing and restricted are indistinguishable.
			if len(fact.item.Subjects) != 2 {
				return nil, errors.New("invalid CI checkout timeline subjects")
			}
			if fact.item.Subjects[1].State != goldenpath.ProjectionVisible {
				fact.item.SafeFacts = map[string]string{"status": fact.item.SafeFacts["status"]}
				fact.item.Subjects = append(fact.item.Subjects[:1], goldenpath.SubjectProjection{State: goldenpath.ProjectionRestricted})
			}
		}
		timeline = append(timeline, fact.item)
	}
	return timeline, nil
}

func projectActivitySubjects(
	ctx context.Context,
	tx pgx.Tx,
	principal authz.Principal,
	subjects []entityref.Ref,
) ([]goldenpath.SubjectProjection, error) {
	projections := make([]goldenpath.SubjectProjection, 0, len(subjects))
	for _, subject := range subjects {
		exists, canRead, err := entityAccess(ctx, tx, principal, subject)
		if err != nil {
			return nil, err
		}
		if !exists {
			continue
		}
		if !canRead {
			projections = append(projections, goldenpath.SubjectProjection{
				State: goldenpath.ProjectionRestricted,
			})
			continue
		}
		title, err := entityTitle(ctx, tx, principal.WorkspaceID, subject)
		if err != nil {
			return nil, err
		}
		projections = append(projections, goldenpath.SubjectProjection{
			State: goldenpath.ProjectionVisible,
			Ref:   subject,
			Title: title,
		})
	}
	return projections, nil
}
