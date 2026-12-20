package postgres

import (
	"testing"

	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
)

func TestInitiativeTransitionKeepsTerminalStatesClosed(t *testing.T) {
	for _, tc := range []struct {
		from, to string
		want     bool
	}{
		{goldenpath.InitiativeProposed, goldenpath.InitiativePlanned, true},
		{goldenpath.InitiativePlanned, goldenpath.InitiativeActive, true},
		{goldenpath.InitiativeActive, goldenpath.InitiativeCompleted, true},
		{goldenpath.InitiativeCompleted, goldenpath.InitiativeActive, false},
		{goldenpath.InitiativeCanceled, goldenpath.InitiativePlanned, false},
		{goldenpath.InitiativeCanceled, goldenpath.InitiativeCanceled, true},
	} {
		if got := initiativeTransitionAllowed(tc.from, tc.to); got != tc.want {
			t.Errorf("initiativeTransitionAllowed(%q,%q) = %v, want %v", tc.from, tc.to, got, tc.want)
		}
	}
}

func TestInitiativeEventTypeSeparatesStatusChanges(t *testing.T) {
	if got := initiativeEventType("initiative.create", "", goldenpath.InitiativeProposed); got != "initiative.created" {
		t.Fatalf("create event type = %q", got)
	}
	if got := initiativeEventType("initiative.update", goldenpath.InitiativePlanned, goldenpath.InitiativePlanned); got != "initiative.updated" {
		t.Fatalf("update event type = %q", got)
	}
	if got := initiativeEventType("initiative.update", goldenpath.InitiativePlanned, goldenpath.InitiativeActive); got != "initiative.status-changed" {
		t.Fatalf("status event type = %q", got)
	}
}
