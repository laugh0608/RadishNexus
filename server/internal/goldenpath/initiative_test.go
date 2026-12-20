package goldenpath

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
)

type initiativeTestIDs struct{ next int }

func (g *initiativeTestIDs) NewID(prefix string) (string, error) {
	g.next++
	return prefix + "test" + string(rune('0'+g.next)), nil
}

type initiativeTestClock struct{ now time.Time }

func (c initiativeTestClock) Now() time.Time { return c.now }

type initiativeTestStore struct {
	command InitiativeCommand
	result  InitiativeResult
	err     error
}

func (s *initiativeTestStore) WriteInitiative(_ context.Context, command InitiativeCommand) (InitiativeResult, error) {
	s.command = command
	return s.result, s.err
}
func (s *initiativeTestStore) ReadInitiative(context.Context, authz.Principal, string) (Initiative, error) {
	return Initiative{}, s.err
}
func (s *initiativeTestStore) ListInitiatives(context.Context, authz.Principal, DiscoveryPageInput) (InitiativePage, error) {
	return InitiativePage{}, s.err
}

func initiativeTestInvocation() Invocation {
	return Invocation{Principal: authz.Principal{Kind: authz.PrincipalUser, ID: "usr_owner", WorkspaceID: "wrk_main"}, SourceKind: "web", CorrelationID: "cor_test"}
}

func TestInitiativeServiceCreateNormalizesAndGeneratesEvidence(t *testing.T) {
	store := &initiativeTestStore{result: InitiativeResult{Created: true}}
	service := NewInitiativeService(store, &initiativeTestIDs{}, initiativeTestClock{now: time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)})
	got, err := service.WriteInitiative(context.Background(), initiativeTestInvocation(), "initiative.create", InitiativeInput{
		ClientOperationID: "op-create",
		Title:             "  Improve onboarding  ",
		Summary:           "short summary",
	})
	if err != nil {
		t.Fatalf("WriteInitiative() error = %v", err)
	}
	if !got.Created || store.command.Kind != "initiative.create" {
		t.Fatalf("unexpected result or command %#v %#v", got, store.command)
	}
	if store.command.Title != "Improve onboarding" || store.command.Status != InitiativeProposed || store.command.Health != InitiativeHealthUnknown {
		t.Fatalf("command normalization/defaults = %#v", store.command)
	}
	if len(store.command.EventID) == 0 || len(store.command.AuditID) == 0 || len(store.command.PayloadSHA256) != 64 {
		t.Fatalf("missing evidence IDs/digest %#v", store.command)
	}
}

func TestInitiativeServiceRejectsIncompleteActive(t *testing.T) {
	service := NewInitiativeService(&initiativeTestStore{}, &initiativeTestIDs{}, initiativeTestClock{now: time.Now()})
	_, err := service.WriteInitiative(context.Background(), initiativeTestInvocation(), "initiative.create", InitiativeInput{
		ClientOperationID: "op-active",
		Title:             "Initiative",
		Status:            InitiativeActive,
	})
	if !errors.Is(err, authz.ErrInvalid) {
		t.Fatalf("WriteInitiative() error = %v, want invalid", err)
	}
}

func TestInitiativeServiceStatusCommandIsNarrow(t *testing.T) {
	service := NewInitiativeService(&initiativeTestStore{}, &initiativeTestIDs{}, initiativeTestClock{now: time.Now()})
	_, err := service.WriteInitiative(context.Background(), initiativeTestInvocation(), "initiative.status", InitiativeInput{
		InitiativeID:      "ini_existing",
		ClientOperationID: "op-status",
		BaseRevision:      1,
		Status:            InitiativeCompleted,
		Title:             "must not be patched",
	})
	if !errors.Is(err, authz.ErrInvalid) {
		t.Fatalf("WriteInitiative() error = %v, want invalid", err)
	}
}

func TestInitiativeServiceReadAndListValidatePrincipalAndCursor(t *testing.T) {
	service := NewInitiativeService(&initiativeTestStore{}, &initiativeTestIDs{}, initiativeTestClock{now: time.Now()})
	if _, err := service.ReadInitiative(context.Background(), authz.Principal{}, "ini_existing"); !errors.Is(err, authz.ErrUnauthenticated) {
		t.Fatalf("ReadInitiative() error = %v, want unauthenticated", err)
	}
	if _, err := service.ListInitiatives(context.Background(), initiativeTestInvocation().Principal, DiscoveryPageInput{Limit: 1, AfterID: "tkt_wrong"}); !errors.Is(err, authz.ErrInvalid) {
		t.Fatalf("ListInitiatives() error = %v, want invalid cursor", err)
	}
}
