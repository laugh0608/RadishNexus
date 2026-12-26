//go:build integration

package backuprestore

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/laugh0608/RadishNexus/server/db"
	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	goldenpostgres "github.com/laugh0608/RadishNexus/server/internal/goldenpath/postgres"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authn"
	authpostgres "github.com/laugh0608/RadishNexus/server/internal/platform/authn/postgres"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authz"
	"github.com/laugh0608/RadishNexus/server/internal/platform/entityref"
)

func TestBackupRestoreGoldenPath(t *testing.T) {
	sourceURL := os.Getenv("SOURCE_DATABASE_URL")
	targetURL := os.Getenv("TARGET_DATABASE_URL")
	if sourceURL == "" || targetURL == "" {
		t.Skip("SOURCE_DATABASE_URL and TARGET_DATABASE_URL are required")
	}
	ctx := context.Background()
	sourceConnection := connectIntegrationDatabase(t, ctx, sourceURL)
	defer sourceConnection.Close(ctx)
	targetConnection := connectIntegrationDatabase(t, ctx, targetURL)
	defer targetConnection.Close(ctx)
	if err := db.Migrate(ctx, sourceConnection); err != nil {
		t.Fatalf("migrate source database: %v", err)
	}

	sourcePool := connectIntegrationPool(t, ctx, sourceURL)
	defer sourcePool.Close()
	seedBackupGoldenPath(t, ctx, sourcePool)
	var ticketID string
	if err := sourcePool.QueryRow(ctx, `SELECT id FROM radishnexus.tickets WHERE workspace_id='wrk_backup'`).Scan(&ticketID); err != nil {
		t.Fatal(err)
	}
	documentInvocation := goldenpath.Invocation{Principal: authz.Principal{Kind: authz.PrincipalUser, ID: "usr_contributor", WorkspaceID: "wrk_backup"}, SourceKind: "web", CorrelationID: "backup-document"}
	documentInput := goldenpath.DocumentInput{TargetID: ticketID, ClientOperationID: "backup-document-create", Title: "设计文档", BodyMarkdown: "# 原始内容  \n中文😀", FormatVersion: "nexus-markdown-v1"}
	documents := goldenpath.NewDocumentService(goldenpostgres.New(sourcePool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	document, err := documents.WriteDocument(ctx, documentInvocation, "document.create", documentInput)
	if err != nil {
		t.Fatal(err)
	}
	saveDocument := goldenpath.DocumentInput{TargetID: document.Ref.ID, ClientOperationID: "backup-document-save", Title: "第二版", BodyMarkdown: "新内容", FormatVersion: "nexus-markdown-v1", BaseRevision: 1}
	if _, err = documents.WriteDocument(ctx, documentInvocation, "document.save", saveDocument); err != nil {
		t.Fatal(err)
	}
	restoreDocument := goldenpath.DocumentInput{TargetID: document.Ref.ID, ClientOperationID: "backup-document-restore", BaseRevision: 2, RestoreRevision: 1}
	if _, err = documents.WriteDocument(ctx, documentInvocation, "document.restore", restoreDocument); err != nil {
		t.Fatal(err)
	}
	configurationInput := goldenpath.ConfigurationInput{Kind: "team.create", ScopeID: "wrk_backup", ClientOperationID: "backup-team", Name: "Configured Team"}
	configurationInvocation := goldenpath.Invocation{Principal: authz.Principal{Kind: authz.PrincipalUser, ID: "usr_admin", WorkspaceID: "wrk_backup"}, SourceKind: "web", CorrelationID: "req_backup_configuration"}
	configured, err := goldenpath.NewConfigurationService(goldenpostgres.New(sourcePool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{}).Configure(ctx, configurationInvocation, configurationInput)
	if err != nil {
		t.Fatal(err)
	}
	verifyRestoredInitiative := seedBackupInitiative(t, ctx, sourcePool, configurationInvocation, configured.Object.ID)
	regrantBackupAuthorization(t, ctx, sourcePool, "dpa_backup", 2)
	repositoryInputs, repositoryResults := seedBackupRepository(t, ctx, sourcePool, configurationInvocation)
	checkoutBinding := &goldenpath.CICheckoutBinding{BindingID: "backup_checkout", RepositoryID: repositoryResults[0].Object.ID, Provider: "gitea", ProviderOrigin: "https://git.example.test", ExternalID: "backup-123", Profile: goldenpath.JenkinsCheckoutProfile, EffectiveFromBuild: 1}
	checkoutDelivery := goldenpath.VerifiedJenkinsDelivery{WorkspaceID: "wrk_backup", SourceID: "checkout_backup", Job: "backup/build", DeliveryID: "build-1", PayloadSHA256: strings.Repeat("c", 64), CheckoutBinding: checkoutBinding}
	checkoutInput := goldenpath.RecordCompletedCIRunInput{ComponentID: "cmp_backup", ExternalRunKey: "1", Status: "succeeded", CompletedAt: time.Now().UTC().Truncate(time.Millisecond), Checkout: &goldenpath.CICheckout{BindingID: "backup_checkout", State: "observed", Revision: &goldenpath.GitRevision{Algorithm: "sha1", OID: strings.Repeat("a", 40)}}}
	checkoutReceipt, err := goldenpath.NewService(goldenpostgres.New(sourcePool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{}).RecordCompletedJenkinsRun(ctx, checkoutDelivery, checkoutInput)
	if err != nil {
		t.Fatal(err)
	}
	tcService := goldenpath.NewTicketComponentService(goldenpostgres.New(sourcePool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	tcInputs := []goldenpath.TicketComponentInput{{TicketID: ticketID, ComponentID: "cmp_backup", ClientOperationID: "backup-tc-link", Confirmed: true}}
	tcKinds := []string{"ticket.component.link", "ticket.component.unlink", "ticket.component.link"}
	tcResults := []goldenpath.TicketComponentResult{}
	for i, kind := range tcKinds {
		r, e := tcService.WriteTicketComponent(ctx, documentInvocation, kind, tcInputs[i])
		if e != nil {
			t.Fatal(e)
		}
		tcResults = append(tcResults, r)
		if i == 0 {
			tcInputs = append(tcInputs, goldenpath.TicketComponentInput{TicketID: ticketID, LinkID: r.LinkID, ClientOperationID: "backup-tc-unlink", Confirmed: true}, goldenpath.TicketComponentInput{TicketID: ticketID, ComponentID: "cmp_backup", ClientOperationID: "backup-tc-relink", Confirmed: true})
		}
	}

	priorityInputs := []goldenpath.TicketPriorityInput{}
	priorityResults := []goldenpath.TicketPriorityResult{}
	priorityService := goldenpath.NewTicketPriorityService(goldenpostgres.New(sourcePool), goldenpath.CryptoIDGenerator{})
	for i, priority := range []string{"urgent", "normal"} {
		in := goldenpath.TicketPriorityInput{TicketID: ticketID, ClientOperationID: fmt.Sprintf("backup-priority-%d", i), BasePriorityRevision: i + 1, BaseStatusRevision: 1, Priority: priority, Confirmed: true}
		result, e := priorityService.SetTicketPriority(ctx, documentInvocation, in)
		if e != nil {
			t.Fatal(e)
		}
		priorityInputs = append(priorityInputs, in)
		priorityResults = append(priorityResults, result)
	}

	statusInputs := []goldenpath.TicketStatusInput{}
	statusResults := []goldenpath.TicketStatusResult{}
	statusService := goldenpath.NewTicketStatusService(goldenpostgres.New(sourcePool), goldenpath.CryptoIDGenerator{})
	for i, status := range []string{"in-progress", "done", "open", "canceled"} {
		in := goldenpath.TicketStatusInput{TicketID: ticketID, ClientOperationID: fmt.Sprintf("backup-state-%d", i), BaseStatusRevision: i + 1, ToStatus: status, Confirmed: true}
		result, e := statusService.ChangeTicketStatus(ctx, documentInvocation, in)
		if e != nil {
			t.Fatal(e)
		}
		statusInputs = append(statusInputs, in)
		statusResults = append(statusResults, result)
	}

	if got := snapshotTable(t, ctx, sourcePool, "radishnexus.user_sessions"); got == "[]" {
		t.Fatal("source user session fixture is empty")
	}
	sourceStore := goldenpostgres.New(sourcePool)
	projected, err := sourceStore.RebuildActivityProjection(ctx)
	if err != nil {
		t.Fatalf("rebuild source Activity projection: %v", err)
	}
	const wantProjected = 22 + 3 // Existing Golden Path plus Initiative creation, edit and activation.
	if projected != wantProjected {
		t.Fatalf("source Activity rows = %d, want %d", projected, wantProjected)
	}
	sourceSnapshot := snapshotIncludedTables(t, ctx, sourcePool)
	sourceActivity := snapshotTable(t, ctx, sourcePool, "radishnexus.activity_items")

	artifactRoot := t.TempDir()
	backupPath := filepath.Join(artifactRoot, "golden-path-backup")
	service := NewService()
	manifest, err := service.Backup(ctx, sourceConnection, sourceURL, backupPath)
	if err != nil {
		t.Fatalf("Backup() error = %v", err)
	}
	if !reflect.DeepEqual(manifest.ExcludedDataTables, []string{
		"radishnexus.activity_items",
		"radishnexus.identity_invitations",
		"radishnexus.oidc_transactions",
		"radishnexus.user_sessions",
	}) {
		t.Fatalf("backup exclusions = %#v", manifest.ExcludedDataTables)
	}
	if _, err := sourceConnection.Exec(ctx, `CREATE TABLE public.unclassified_backup_data (value text)`); err != nil {
		t.Fatalf("create unclassified source table: %v", err)
	}
	unclassifiedOutput := filepath.Join(artifactRoot, "unclassified-output")
	if _, err := service.Backup(ctx, sourceConnection, sourceURL, unclassifiedOutput); err == nil ||
		!strings.Contains(err.Error(), "not fully classified") {
		t.Fatalf("Backup() unclassified relation error = %v", err)
	}
	if _, err := os.Lstat(unclassifiedOutput); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("rejected backup output exists or cannot be inspected: %v", err)
	}
	if _, err := sourceConnection.Exec(ctx, `DROP TABLE public.unclassified_backup_data`); err != nil {
		t.Fatalf("drop unclassified source table fixture: %v", err)
	}

	checksumDriftPath := copyBackupDirectory(t, backupPath, filepath.Join(artifactRoot, "checksum-drift"))
	checksumDriftManifest := readIntegrationManifest(t, checksumDriftPath)
	checksumDriftManifest.Migrations[0].Checksum = strings.Repeat("0", 64)
	writeIntegrationManifest(t, checksumDriftPath, checksumDriftManifest)
	if _, err := service.Restore(ctx, targetConnection, targetURL, checksumDriftPath); err == nil ||
		!strings.Contains(err.Error(), "migration history") {
		t.Fatalf("Restore() migration drift error = %v", err)
	}
	assertIntegrationTargetEmpty(t, ctx, targetConnection)

	corruptPath := copyBackupDirectory(t, backupPath, filepath.Join(artifactRoot, "corrupt-dump"))
	corruptDump := filepath.Join(corruptPath, dumpFilename)
	file, err := os.OpenFile(corruptDump, os.O_APPEND|os.O_WRONLY, 0)
	if err != nil {
		t.Fatalf("open corrupt dump fixture: %v", err)
	}
	if _, err := file.WriteString("corrupt"); err != nil {
		file.Close()
		t.Fatalf("append corrupt dump fixture: %v", err)
	}
	if err := file.Close(); err != nil {
		t.Fatalf("close corrupt dump fixture: %v", err)
	}
	if _, err := service.Restore(ctx, targetConnection, targetURL, corruptPath); err == nil ||
		!strings.Contains(err.Error(), "checksum or size") {
		t.Fatalf("Restore() corrupt dump error = %v", err)
	}
	assertIntegrationTargetEmpty(t, ctx, targetConnection)

	if _, err := service.Restore(ctx, targetConnection, targetURL, backupPath); err != nil {
		t.Fatalf("Restore() error = %v", err)
	}
	targetPool := connectIntegrationPool(t, ctx, targetURL)
	defer targetPool.Close()
	if got := snapshotTable(t, ctx, targetPool, "radishnexus.activity_items"); got != "[]" {
		t.Fatalf("restored Activity before rebuild = %s, want []", got)
	}
	if got := snapshotTable(t, ctx, targetPool, "radishnexus.user_sessions"); got != "[]" {
		t.Fatalf("restored user sessions = %s, want []", got)
	}
	for _, table := range []string{"radishnexus.identity_invitations", "radishnexus.oidc_transactions"} {
		if snapshotTable(t, ctx, sourcePool, table) == "[]" {
			t.Fatalf("source %s fixture is empty", table)
		}
		if snapshotTable(t, ctx, targetPool, table) != "[]" {
			t.Fatalf("restored %s retained authentication capabilities", table)
		}
	}
	targetSnapshot := snapshotIncludedTables(t, ctx, targetPool)
	if len(targetSnapshot) != len(sourceSnapshot) {
		t.Fatalf("restored table count = %d, want %d", len(targetSnapshot), len(sourceSnapshot))
	}
	for table, want := range sourceSnapshot {
		if got, ok := targetSnapshot[table]; !ok || got != want {
			t.Fatalf("restored authoritative data differs for %s", table)
		}
	}
	replayed, err := goldenpath.NewConfigurationService(goldenpostgres.New(targetPool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{}).Configure(ctx, configurationInvocation, configurationInput)
	if err != nil || replayed.Created || replayed.Object.ID != configured.Object.ID {
		t.Fatal("restored receipt did not preserve idempotency", replayed, err)
	}
	restoredConfiguration := goldenpath.NewConfigurationService(goldenpostgres.New(targetPool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	for i, in := range repositoryInputs {
		r, e := restoredConfiguration.Configure(ctx, configurationInvocation, in)
		if e != nil || r.Created || r.Object.ID != repositoryResults[i].Object.ID || r.LinkID != repositoryResults[i].LinkID {
			t.Fatal("restored Repository receipt drift", i, r, e)
		}
	}
	repositoryLinks, e := restoredConfiguration.ListConfiguration(ctx, configurationInvocation.Principal, goldenpath.ConfigurationQuery{Kind: "component-repositories", ScopeID: "cmp_backup", Limit: 25})
	if e != nil || len(repositoryLinks.Links) != 1 || repositoryLinks.Links[0].ID != repositoryResults[3].LinkID {
		t.Fatal("old restored receipts changed active relation", repositoryLinks, e)
	}
	restoredTC := goldenpath.NewTicketComponentService(goldenpostgres.New(targetPool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	for i, kind := range tcKinds {
		r, e := restoredTC.WriteTicketComponent(ctx, documentInvocation, kind, tcInputs[i])
		if e != nil || r.Created || r.LinkID != tcResults[i].LinkID {
			t.Fatal("restored Ticket Component receipt drift", i, r, e)
		}
	}
	for i, in := range priorityInputs {
		result, e := goldenpath.NewTicketPriorityService(goldenpostgres.New(targetPool), goldenpath.CryptoIDGenerator{}).SetTicketPriority(ctx, documentInvocation, in)
		if e != nil || result != priorityResults[i] {
			t.Fatal("restored priority receipt", result, e)
		}
	}
	for i, in := range statusInputs {
		result, e := goldenpath.NewTicketStatusService(goldenpostgres.New(targetPool), goldenpath.CryptoIDGenerator{}).ChangeTicketStatus(ctx, documentInvocation, in)
		if e != nil || result != statusResults[i] {
			t.Fatal("restored state receipt", result, e)
		}
	}

	tcPage, e := restoredTC.ListTicketComponents(ctx, documentInvocation.Principal, entityref.Ref{Type: "ticket", ID: ticketID}, goldenpath.DiscoveryPageInput{Limit: 25})
	if e != nil || len(tcPage.Links) != 1 || tcPage.Links[0].ID != tcResults[2].LinkID {
		t.Fatal("restored old operation changed active relation", tcPage, e)
	}
	restoredSetup, err := authn.NewSetupService(nil, authpostgres.New(targetPool), "")
	if err != nil {
		t.Fatal(err)
	}
	if state, err := restoredSetup.Status(ctx); err != nil || state != "complete" {
		t.Fatal("restore reopened setup", state, err)
	}
	if err := restoredSetup.Complete(ctx, "", authn.BootstrapInput{}); !errors.Is(err, authn.ErrAlreadyBootstrapped) {
		t.Fatal("restore allowed setup", err)
	}
	var restoredPasswordHash string
	if err := targetPool.QueryRow(ctx, `
		SELECT password_hash
		FROM radishnexus.local_credentials
		WHERE email = 'admin@example.test'
	`).Scan(&restoredPasswordHash); err != nil {
		t.Fatalf("read restored local account: %v", err)
	}
	passwordMatches, err := authn.NewArgon2idHasher().Verify(restoredPasswordHash, "backup fixture password")
	if err != nil || !passwordMatches {
		t.Fatalf("restored local account verifier = %v, %v", passwordMatches, err)
	}
	targetDocuments := goldenpath.NewDocumentService(goldenpostgres.New(targetPool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	retried, err := targetDocuments.WriteDocument(ctx, documentInvocation, "document.save", saveDocument)
	if err != nil || retried.AppliedRevision != 2 {
		t.Fatal("restored Document receipt", retried, err)
	}
	currentDocument, err := targetDocuments.ReadDocument(ctx, documentInvocation.Principal, document.Ref.ID, 0)
	if err != nil || currentDocument.Current.Revision != 3 || currentDocument.Current.BodyMarkdown != documentInput.BodyMarkdown {
		t.Fatal("restored Document authority", err)
	}
	// Deployment receipts survive restore and still identify the original fact.
	var deploymentID, buildID string
	if err := targetPool.QueryRow(ctx, `SELECT id,ci_run_id FROM radishnexus.deployments WHERE environment_id='env_backup_staging'`).Scan(&deploymentID, &buildID); err != nil {
		t.Fatal(err)
	}
	deploymentStarted := time.Date(2026, 8, 30, 1, 20, 0, 0, time.UTC)
	restoredDeployment, err := goldenpath.NewService(goldenpostgres.New(targetPool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{}).RecordStagingDeployment(ctx, goldenpath.Invocation{Principal: authz.Principal{Kind: authz.PrincipalUser, ID: "usr_contributor", WorkspaceID: "wrk_backup"}, SourceKind: "api", CorrelationID: "restored-deployment"}, goldenpath.RecordStagingDeploymentInput{ClientOperationID: "staging-test", Confirmed: true, EnvironmentID: "env_backup_staging", CIRunID: buildID, Status: "succeeded", StartedAt: &deploymentStarted, CompletedAt: time.Date(2026, 8, 30, 1, 29, 0, 0, time.UTC)})
	if err != nil || !restoredDeployment.Duplicate || restoredDeployment.ID != deploymentID {
		t.Fatal("restored Deployment receipt", restoredDeployment, err)
	}

	restoredCheckout := goldenpath.NewService(goldenpostgres.New(targetPool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	retryCheckout, err := restoredCheckout.RecordCompletedJenkinsRun(ctx, checkoutDelivery, checkoutInput)
	if err != nil || !retryCheckout.Duplicate || retryCheckout.CIRun.ID != checkoutReceipt.CIRun.ID {
		t.Fatal("restored checkout retry", err)
	}
	checkoutView, err := restoredCheckout.GetNexusView(ctx, configurationInvocation.Principal, entityref.Ref{Type: "ci-run", ID: checkoutReceipt.CIRun.ID})
	if err != nil || checkoutView.Current.Checkout.Revision.OID != strings.Repeat("a", 40) {
		t.Fatal("restored checkout projection", err)
	}
	targetStore := goldenpostgres.New(targetPool)
	projected, err = targetStore.RebuildActivityProjection(ctx)
	if err != nil {
		t.Fatalf("rebuild target Activity projection: %v", err)
	}
	if projected != wantProjected {
		t.Fatalf("target Activity rows = %d, want %d", projected, wantProjected)
	}
	if targetActivity := snapshotTable(t, ctx, targetPool, "radishnexus.activity_items"); targetActivity != sourceActivity {
		t.Fatalf("rebuilt Activity differs\nsource: %s\ntarget: %s", sourceActivity, targetActivity)
	}
	verifyRestoredInitiative(targetPool)
	if snapshotTable(t, ctx, targetPool, "radishnexus.activity_items") != sourceActivity {
		t.Fatal("replaying restored Initiative receipts changed Activity")
	}

	beforeConflict := snapshotIncludedTables(t, ctx, targetPool)
	if _, err := service.Restore(ctx, targetConnection, targetURL, backupPath); err == nil ||
		!strings.Contains(err.Error(), "not empty") {
		t.Fatalf("Restore() non-empty target error = %v", err)
	}
	afterConflict := snapshotIncludedTables(t, ctx, targetPool)
	if !reflect.DeepEqual(afterConflict, beforeConflict) {
		t.Fatalf("non-empty target changed after rejected restore")
	}
	var activeAuthorization string
	if err := targetPool.QueryRow(ctx, `SELECT id FROM radishnexus.environment_deployment_authorizations WHERE environment_id='env_backup_staging' AND status='active'`).Scan(&activeAuthorization); err != nil {
		t.Fatal(err)
	}
	regrantBackupAuthorization(t, ctx, targetPool, activeAuthorization, 3)
	var historicalAuthorization string
	if err := targetPool.QueryRow(ctx, `SELECT authorization_id FROM radishnexus.deployments WHERE id=$1`, deploymentID).Scan(&historicalAuthorization); err != nil || historicalAuthorization != "dpa_backup" {
		t.Fatal("restored Deployment history changed", err)
	}
}

func seedBackupRepository(t *testing.T, ctx context.Context, pool *pgxpool.Pool, inv goldenpath.Invocation) ([]goldenpath.ConfigurationInput, []goldenpath.ConfigurationResult) {
	t.Helper()
	s := goldenpath.NewConfigurationService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	inputs := []goldenpath.ConfigurationInput{}
	results := []goldenpath.ConfigurationResult{}
	call := func(in goldenpath.ConfigurationInput) goldenpath.ConfigurationResult {
		t.Helper()
		r, e := s.Configure(ctx, inv, in)
		if e != nil {
			t.Fatal(e)
		}
		inputs = append(inputs, in)
		results = append(results, r)
		return r
	}
	repo := call(goldenpath.ConfigurationInput{Kind: "repository.create", ScopeID: "wrk_backup", ClientOperationID: "backup-repo", Name: "Backup source", Repository: &goldenpath.RepositoryConfigurationInput{RepositoryMetadata: goldenpath.RepositoryMetadata{Provider: "gitea", ProviderOrigin: "https://git.example.test", ExternalID: "backup-123", WebURL: "https://git.example.test/team/service", DefaultBranch: "main"}}})
	link := goldenpath.ConfigurationInput{Kind: "component.repository.link", ScopeID: "cmp_backup", ClientOperationID: "backup-link", Repository: &goldenpath.RepositoryConfigurationInput{RepositoryID: repo.Object.ID, Confirmed: true}}
	first := call(link)
	call(goldenpath.ConfigurationInput{Kind: "component.repository.unlink", ScopeID: "cmp_backup", ClientOperationID: "backup-unlink", Repository: &goldenpath.RepositoryConfigurationInput{LinkID: first.LinkID, Confirmed: true}})
	link.ClientOperationID = "backup-relink"
	call(link)
	return inputs, results
}

func regrantBackupAuthorization(t *testing.T, ctx context.Context, pool *pgxpool.Pool, previous string, wantGeneration int) {
	t.Helper()
	service := goldenpath.NewConfigurationService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{})
	inv := goldenpath.Invocation{Principal: authz.Principal{Kind: authz.PrincipalUser, ID: "usr_admin", WorkspaceID: "wrk_backup"}, SourceKind: "web", CorrelationID: "backup-authorization"}
	input := goldenpath.ConfigurationInput{Kind: "environment.authorization.revoke", ScopeID: "env_backup_staging", UserID: "usr_contributor", ClientOperationID: fmt.Sprintf("revoke-%d", wantGeneration), Delivery: &goldenpath.DeliveryConfigurationInput{Confirmed: true, ExpectedAuthorization: &goldenpath.ConfigurationAuthorization{ID: previous, Status: "active"}}}
	if _, err := service.Configure(ctx, inv, input); err != nil {
		t.Fatal(err)
	}
	input.Kind = "environment.authorization.grant"
	input.ClientOperationID = fmt.Sprintf("grant-%d", wantGeneration)
	input.Delivery.ExpectedAuthorization.Status = "revoked"
	if _, err := service.Configure(ctx, inv, input); err != nil {
		t.Fatal(err)
	}
	var generation int
	if err := pool.QueryRow(ctx, `SELECT generation FROM radishnexus.environment_deployment_authorizations WHERE environment_id='env_backup_staging' AND status='active'`).Scan(&generation); err != nil || generation != wantGeneration {
		t.Fatal("restored generation", generation, err)
	}
}

type deterministicIDs struct {
	next map[string]int
}

func (ids *deterministicIDs) NewID(prefix string) (string, error) {
	if ids.next == nil {
		ids.next = make(map[string]int)
	}
	ids.next[prefix]++
	return fmt.Sprintf("%sbackup_%02d", prefix, ids.next[prefix]), nil
}

type integrationClock struct {
	now time.Time
}

func (clock integrationClock) Now() time.Time { return clock.now }

func seedBackupGoldenPath(t *testing.T, ctx context.Context, pool *pgxpool.Pool) {
	t.Helper()
	passwordHash, err := authn.NewArgon2idHasher().Hash("backup fixture password")
	if err != nil {
		t.Fatalf("hash backup local account password: %v", err)
	}
	_, err = pool.Exec(ctx, `
		INSERT INTO radishnexus.users (id, display_name, created_at) VALUES
			('usr_admin', 'Admin', '2026-08-30T01:00:00Z'),
			('usr_contributor', 'Contributor', '2026-08-30T01:00:00Z'),
			('usr_decider', 'Decider', '2026-08-30T01:00:00Z');
		INSERT INTO radishnexus.workspaces (id, name, created_at)
		VALUES ('wrk_backup', 'Backup Workspace', '2026-08-30T01:00:00Z');
		INSERT INTO radishnexus.workspace_memberships (
			workspace_id, user_id, status, role, created_at
		) VALUES
			('wrk_backup', 'usr_admin', 'active', 'owner', '2026-08-30T01:00:00Z'),
			('wrk_backup', 'usr_contributor', 'active', 'member', '2026-08-30T01:00:00Z'),
			('wrk_backup', 'usr_decider', 'active', 'member', '2026-08-30T01:00:00Z');
		INSERT INTO radishnexus.teams (id, workspace_id, name, created_at)
		VALUES ('tem_backup', 'wrk_backup', 'Backup Team', '2026-08-30T01:00:00Z');
		INSERT INTO radishnexus.projects (
			id, workspace_id, key, name, owner_team_id, visibility, status,
			created_by_kind, created_by_id, created_at, updated_at
		) VALUES (
			'prj_backup', 'wrk_backup', 'BACKUP', 'Backup Project', 'tem_backup',
			'workspace', 'active', 'user', 'usr_admin',
			'2026-08-30T01:00:00Z', '2026-08-30T01:00:00Z'
		);
		INSERT INTO radishnexus.project_memberships (
			workspace_id, project_id, user_id, role, created_at
		) VALUES
			('wrk_backup', 'prj_backup', 'usr_contributor', 'contributor', '2026-08-30T01:00:00Z'),
			('wrk_backup', 'prj_backup', 'usr_decider', 'decider', '2026-08-30T01:00:00Z');
		INSERT INTO radishnexus.channels (
			id, workspace_id, governing_project_id, name, visibility, status,
			created_by_kind, created_by_id, created_at, updated_at
		) VALUES (
			'chn_backup', 'wrk_backup', 'prj_backup', 'Backup Channel',
			'restricted', 'active', 'user', 'usr_contributor',
			'2026-08-30T01:00:00Z', '2026-08-30T01:00:00Z'
		);
		INSERT INTO radishnexus.channel_memberships (
			workspace_id, channel_id, user_id, created_at
		) VALUES
			('wrk_backup', 'chn_backup', 'usr_contributor', '2026-08-30T01:00:00Z'),
			('wrk_backup', 'chn_backup', 'usr_decider', '2026-08-30T01:00:00Z');
		INSERT INTO radishnexus.components (
			id, workspace_id, key, name, type, owner_team_id, lifecycle,
			created_by_kind, created_by_id, created_at, updated_at
		) VALUES (
			'cmp_backup', 'wrk_backup', 'AUTH', 'Authentication Service', 'service',
			'tem_backup', 'active', 'user', 'usr_contributor',
			'2026-08-30T01:00:00Z', '2026-08-30T01:00:00Z'
		);
		INSERT INTO radishnexus.environments (
			id, workspace_id, key, name, classification, owner_team_id, status,
			created_by_kind, created_by_id, created_at, updated_at
		) VALUES (
			'env_backup_staging', 'wrk_backup', 'STAGING', 'Staging', 'staging',
			'tem_backup', 'active', 'user', 'usr_admin',
			'2026-08-30T01:00:00Z', '2026-08-30T01:00:00Z'
		);
		INSERT INTO radishnexus.environment_deployment_authorizations (
			id, workspace_id, environment_id, user_id, status, granted_by, granted_at
		) VALUES (
			'dpa_backup', 'wrk_backup', 'env_backup_staging', 'usr_contributor',
			'active', 'usr_admin', '2026-08-30T01:00:00Z'
		);
	`)
	if err != nil {
		t.Fatalf("seed backup base data: %v", err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO radishnexus.user_accounts (user_id, status, created_at) VALUES ('usr_admin', 'active', '2026-08-30T01:00:00Z'), ('usr_contributor', 'active', '2026-08-30T01:00:00Z'), ('usr_decider', 'active', '2026-08-30T01:00:00Z')`); err != nil {
		t.Fatalf("seed identity accounts: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO radishnexus.local_credentials (
			user_id, email, password_hash, status, created_at, password_changed_at
		) VALUES (
			'usr_admin', 'admin@example.test', $1,
			'active', '2026-08-30T01:00:00Z', '2026-08-30T01:00:00Z'
		)
	`, passwordHash); err != nil {
		t.Fatalf("seed backup local account: %v", err)
	}
	if _, err := pool.Exec(ctx, `
        INSERT INTO radishnexus.external_identities(user_id,issuer,subject,created_at) VALUES ('usr_admin','https://radish.example.test','backup-fixture-subject',now());
        INSERT INTO radishnexus.identity_invitations(id,token_digest,workspace_id,created_by,created_at,expires_at,creator_role_revision,creator_lifecycle_revision) VALUES ('inv_backup',decode(repeat('33',32),'hex'),'wrk_backup','usr_admin',now(),now()+interval '24 hours',1,1);
        INSERT INTO radishnexus.oidc_transactions(state_digest,browser_digest,nonce_digest,provider_digest,created_at,expires_at) VALUES (decode(repeat('44',32),'hex'),decode(repeat('55',32),'hex'),decode(repeat('66',32),'hex'),decode(repeat('77',32),'hex'),now(),now()+interval '5 minutes');
    `); err != nil {
		t.Fatalf("seed federated backup fixture: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO radishnexus.user_sessions (
			id, user_id, token_digest, csrf_token_digest, created_at, expires_at
		) VALUES (
			'ses_backup', 'usr_admin', decode(repeat('a1', 32), 'hex'),
			decode(repeat('b2', 32), 'hex'),
			'2026-08-30T01:10:00Z', '2026-08-31T01:10:00Z'
		)
	`); err != nil {
		t.Fatalf("seed backup user session: %v", err)
	}

	clock := integrationClock{now: time.Date(2026, 8, 30, 1, 30, 0, 0, time.UTC)}
	service := goldenpath.NewService(goldenpostgres.New(pool), &deterministicIDs{}, clock)
	contributor := authz.Principal{Kind: authz.PrincipalUser, ID: "usr_contributor", WorkspaceID: "wrk_backup"}
	decider := authz.Principal{Kind: authz.PrincipalUser, ID: "usr_decider", WorkspaceID: "wrk_backup"}
	invocation := func(principal authz.Principal, correlationID string) goldenpath.Invocation {
		return goldenpath.Invocation{
			Principal:     principal,
			SourceKind:    "api",
			CorrelationID: correlationID,
		}
	}
	message, err := service.CreateMessage(
		ctx,
		invocation(contributor, "cor_backup_message"),
		goldenpath.CreateMessageInput{
			ChannelID:         "chn_backup",
			ClientOperationID: "backup-fixture:message-1",
			Body:              "Preserve this authoritative message body exactly.",
		},
	)
	if err != nil {
		t.Fatalf("create backup Message: %v", err)
	}
	thread, err := service.StartThreadFromMessage(
		ctx,
		invocation(contributor, "cor_backup_thread"),
		goldenpath.StartThreadFromMessageInput{
			ChannelID: "chn_backup", MessageID: message.Message.ID, Title: "Backup contract discussion", Visibility: "restricted",
		},
	)
	if err != nil {
		t.Fatalf("create backup Thread from Message: %v", err)
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO radishnexus.thread_memberships (
			workspace_id, thread_id, user_id, created_at
		) VALUES ('wrk_backup', $1, 'usr_decider', '2026-08-30T01:30:00Z')
	`, thread.ID); err != nil {
		t.Fatalf("seed backup Thread decider membership: %v", err)
	}
	decisionResult, err := service.CreateDecisionFromThread(
		ctx,
		invocation(contributor, "cor_backup_decision"),
		goldenpath.CreateDecisionInput{
			ThreadID:          thread.ID,
			ClientOperationID: "test:backup:decision",
			Question:          "How should the backup contract preserve context?",
		},
	)
	if err != nil {
		t.Fatalf("create backup Decision: %v", err)
	}
	decision := decisionResult.Decision
	acceptResult, err := service.AcceptDecision(
		ctx,
		invocation(decider, "cor_backup_accept"),
		goldenpath.AcceptDecisionInput{
			DecisionID:        decision.ID,
			ClientOperationID: "test:backup:accept",
			Outcome:           "Preserve authoritative facts and rebuild Activity.",
			Rationale:         "Derived projections must not become a second source of truth.",
		},
	)
	if err != nil {
		t.Fatalf("accept backup Decision: %v", err)
	}
	decision = acceptResult.Decision
	if _, err := service.CreateTicketFromDecision(
		ctx,
		invocation(contributor, "cor_backup_ticket"),
		goldenpath.CreateTicketInput{
			DecisionID:        decision.ID,
			ClientOperationID: "test:backup:ticket",
			Title:             "Implement verified backup restore",
		},
	); err != nil {
		t.Fatalf("create backup Ticket: %v", err)
	}
	startedAt := time.Date(2026, 8, 30, 1, 20, 0, 0, time.UTC)
	ciReceipt, err := service.RecordCompletedJenkinsRun(
		ctx,
		goldenpath.VerifiedJenkinsDelivery{
			WorkspaceID:   "wrk_backup",
			SourceID:      "jenkins-backup",
			DeliveryID:    "delivery-backup-42",
			PayloadSHA256: strings.Repeat("a", 64),
		},
		goldenpath.RecordCompletedCIRunInput{
			ComponentID:    "cmp_backup",
			ExternalRunKey: "auth/main/42",
			Status:         "succeeded",
			StartedAt:      &startedAt,
			CompletedAt:    time.Date(2026, 8, 30, 1, 25, 0, 0, time.UTC),
		},
	)
	if err != nil {
		t.Fatalf("record backup CI Run: %v", err)
	}
	if _, err := service.RecordStagingDeployment(
		ctx,
		invocation(contributor, "cor_backup_deployment"),
		goldenpath.RecordStagingDeploymentInput{
			ClientOperationID: "staging-test", Confirmed: true,
			EnvironmentID: "env_backup_staging",
			CIRunID:       ciReceipt.CIRun.ID,
			Status:        "succeeded",
			StartedAt:     &startedAt,
			CompletedAt:   time.Date(2026, 8, 30, 1, 29, 0, 0, time.UTC),
		},
	); err != nil {
		t.Fatalf("record backup Deployment: %v", err)
	}
}

func connectIntegrationDatabase(t *testing.T, ctx context.Context, databaseURL string) *pgx.Conn {
	t.Helper()
	connection, err := pgx.Connect(ctx, databaseURL)
	if err != nil {
		t.Fatalf("connect integration database: %v", err)
	}
	return connection
}

func connectIntegrationPool(t *testing.T, ctx context.Context, databaseURL string) *pgxpool.Pool {
	t.Helper()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatalf("connect integration database pool: %v", err)
	}
	return pool
}

func snapshotIncludedTables(t *testing.T, ctx context.Context, pool *pgxpool.Pool) map[string]string {
	t.Helper()
	snapshot := make(map[string]string, len(includedDataTables))
	for _, table := range includedDataTables {
		snapshot[table] = snapshotTable(t, ctx, pool, table)
	}
	return snapshot
}

func snapshotTable(t *testing.T, ctx context.Context, pool *pgxpool.Pool, table string) string {
	t.Helper()
	allowed := append(append([]string{}, includedDataTables...), excludedDataTables...)
	if !slicesContains(allowed, table) {
		t.Fatalf("snapshot table %q is not part of the backup contract", table)
	}
	query := fmt.Sprintf(`
		SELECT COALESCE(
			jsonb_agg(to_jsonb(snapshot_row) ORDER BY to_jsonb(snapshot_row)::text),
			'[]'::jsonb
		)::text
		FROM %s AS snapshot_row
	`, table)
	var snapshot string
	if err := pool.QueryRow(ctx, query).Scan(&snapshot); err != nil {
		t.Fatalf("snapshot %s: %v", table, err)
	}
	return snapshot
}

func slicesContains(values []string, want string) bool {
	for _, value := range values {
		if value == want {
			return true
		}
	}
	return false
}

func copyBackupDirectory(t *testing.T, source string, destination string) string {
	t.Helper()
	if err := os.Mkdir(destination, 0o700); err != nil {
		t.Fatalf("create backup copy directory: %v", err)
	}
	entries, err := os.ReadDir(source)
	if err != nil {
		t.Fatalf("read backup directory: %v", err)
	}
	for _, entry := range entries {
		if entry.IsDir() {
			t.Fatalf("unexpected directory in backup artifact: %s", entry.Name())
		}
		body, err := os.ReadFile(filepath.Join(source, entry.Name()))
		if err != nil {
			t.Fatalf("read backup artifact file: %v", err)
		}
		if err := os.WriteFile(filepath.Join(destination, entry.Name()), body, 0o600); err != nil {
			t.Fatalf("write backup artifact copy: %v", err)
		}
	}
	return destination
}

func readIntegrationManifest(t *testing.T, directory string) Manifest {
	t.Helper()
	body, err := os.ReadFile(filepath.Join(directory, manifestFilename))
	if err != nil {
		t.Fatalf("read integration manifest: %v", err)
	}
	var manifest Manifest
	if err := json.Unmarshal(body, &manifest); err != nil {
		t.Fatalf("decode integration manifest: %v", err)
	}
	return manifest
}

func writeIntegrationManifest(t *testing.T, directory string, manifest Manifest) {
	t.Helper()
	if err := writeManifest(filepath.Join(directory, manifestFilename), manifest); err != nil {
		t.Fatalf("write integration manifest: %v", err)
	}
}

func assertIntegrationTargetEmpty(t *testing.T, ctx context.Context, connection *pgx.Conn) {
	t.Helper()
	if err := requireEmptyTarget(ctx, connection); err != nil {
		t.Fatalf("target changed after rejected restore: %v", err)
	}
}
