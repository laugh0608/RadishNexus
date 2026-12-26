package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/laugh0608/RadishNexus/server/db"
	"github.com/laugh0608/RadishNexus/server/internal/goldenpath"
	goldenpostgres "github.com/laugh0608/RadishNexus/server/internal/goldenpath/postgres"
	"github.com/laugh0608/RadishNexus/server/internal/jenkins"
	"github.com/laugh0608/RadishNexus/server/internal/platform/authn"
	authpostgres "github.com/laugh0608/RadishNexus/server/internal/platform/authn/postgres"
	"github.com/laugh0608/RadishNexus/server/internal/platform/httptransport"
	"github.com/laugh0608/RadishNexus/server/internal/platform/realtime"
	"github.com/laugh0608/RadishNexus/server/internal/platform/runtimeconfig"
)

const (
	loginAttemptLimit             = 5
	loginWindowDuration           = time.Minute
	loginTrackedClientLimit       = 4096
	loginPasswordConcurrencyLimit = 4
)

func main() {
	if err := run(); err != nil {
		log.Printf("radishnexus server stopped: %v", err)
		os.Exit(1)
	}
}

func run() error {
	databaseURL, err := runtimeconfig.DatabaseURL(os.Getenv, os.ReadFile)
	if err != nil {
		return err
	}
	address := os.Getenv("RADISHNEXUS_HTTP_ADDR")
	if address == "" {
		address = "127.0.0.1:8080"
	}
	sessionPolicy, err := httptransport.NewBrowserSessionPolicy(os.Getenv("RADISHNEXUS_PUBLIC_ORIGIN"))
	if err != nil {
		return fmt.Errorf("configure public browser origin: %w", err)
	}
	proxyPolicy, err := httptransport.NewTrustedProxyPolicy(os.Getenv("RADISHNEXUS_TRUSTED_PROXY_CIDRS"))
	if err != nil {
		return fmt.Errorf("configure trusted proxies: %w", err)
	}
	webHandler, err := httptransport.NewWebAppHandler(os.Getenv("RADISHNEXUS_WEB_ROOT"))
	if err != nil {
		return fmt.Errorf("configure Web App: %w", err)
	}

	poolConfig, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return err
	}
	poolConfig.ConnConfig.RuntimeParams["application_name"] = "radishnexus-server"
	pool, err := pgxpool.NewWithConfig(context.Background(), poolConfig)
	if err != nil {
		return err
	}
	defer pool.Close()
	readiness, err := db.NewReadinessChecker(pool)
	if err != nil {
		return fmt.Errorf("configure schema readiness: %w", err)
	}
	authStore := authpostgres.New(pool)
	authService := authn.NewService(
		authStore,
		authn.NewArgon2idHasher(),
		authn.CryptoSecretGenerator{},
		authn.SystemClock{},
	)
	setupCode, err := runtimeconfig.SetupCode(os.Getenv, os.ReadFile)
	if err != nil {
		return err
	}
	setupService, err := authn.NewSetupService(authService, authStore, setupCode)
	if err != nil {
		return err
	}
	setupCode = ""
	authenticationGuard := httptransport.NewLoginGuard(loginAttemptLimit, loginWindowDuration, loginTrackedClientLimit, loginPasswordConcurrencyLimit)
	setupHandler := httptransport.NewSetupHandler(setupService, readiness, sessionPolicy, proxyPolicy, authenticationGuard)
	identityService := authn.NewIdentityService(authStore, authService, "")
	identityHandler := httptransport.NewIdentityHandler(identityService, authService, nil, sessionPolicy, proxyPolicy, authenticationGuard)
	authHandler := httptransport.NewAuthHandler(authService, sessionPolicy, proxyPolicy, authenticationGuard, identityHandler)
	realtimeConfig, err := realtime.DefaultConfig()
	if err != nil {
		return err
	}
	realtimeHub, err := realtime.NewHub(realtimeConfig)
	if err != nil {
		return fmt.Errorf("configure Message realtime hub: %w", err)
	}
	defer realtimeHub.Shutdown()
	nexusViewService := goldenpath.NewService(
		goldenpostgres.New(pool),
		goldenpath.CryptoIDGenerator{},
		goldenpath.SystemClock{},
		goldenpath.WithMessageCreatedNotifier(messageRealtimeNotifier{hub: realtimeHub}),
	)
	deploymentNexusViewHandler := httptransport.NewDeploymentNexusViewHandler(
		authService,
		nexusViewService,
		sessionPolicy,
		proxyPolicy,
	)
	channelMessagesHandler := httptransport.NewChannelMessagesHandler(
		authService,
		nexusViewService,
		sessionPolicy,
		proxyPolicy,
	)
	channelEventsHandler := httptransport.NewChannelEventsHandler(
		authService,
		nexusViewService,
		realtimeHub,
		sessionPolicy,
		proxyPolicy,
	)
	collaborationHandler := httptransport.NewCollaborationHandler(
		authService,
		nexusViewService,
		sessionPolicy,
		proxyPolicy,
	)

	discoveryHandler := httptransport.NewDiscoveryHandler(authService, goldenpath.NewDiscoveryService(goldenpostgres.New(pool)), sessionPolicy, proxyPolicy)
	documentHandler := httptransport.NewDocumentHandler(authService, goldenpath.NewDocumentService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{}), sessionPolicy, proxyPolicy)
	managementHandler := httptransport.NewManagementHandler(authService, goldenpath.NewManagementService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}), sessionPolicy, proxyPolicy)
	ownerTransferHandler := httptransport.NewOwnerTransferHandler(authService, goldenpath.NewOwnerTransferService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}), sessionPolicy, proxyPolicy)
	configurationHandler := httptransport.NewConfigurationHandler(authService, goldenpath.NewConfigurationService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{}), sessionPolicy, proxyPolicy)
	initiativeHandler := httptransport.NewInitiativeHandler(authService, goldenpath.NewInitiativeService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{}), sessionPolicy, proxyPolicy)

	threadDeliveryHandler := httptransport.NewThreadDeliveryHandler(authService, goldenpath.NewThreadDeliveryService(goldenpostgres.New(pool)), sessionPolicy, proxyPolicy)

	sources, err := runtimeconfig.JenkinsSources(os.Getenv, jenkins.ReadFile)
	if err != nil {
		return err
	}
	var jenkinsHandler http.Handler
	if len(sources) > 0 {
		bindingContext, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		for _, source := range sources {
			if err := goldenpostgres.New(pool).ValidateJenkinsSource(bindingContext, source.WorkspaceID, source.ComponentID, source.ID, source.Job, source.CheckoutBinding); err != nil {
				return errors.New("Jenkins source target unavailable")
			}
		}
		jenkinsHandler = httptransport.NewJenkinsDeliveryHandler(sources, nexusViewService, sessionPolicy, proxyPolicy, time.Now, httptransport.LogJenkinsDelivery)
	}
	server := &http.Server{
		Addr:              address,
		Handler:           newHandler(readiness, authHandler, channelMessagesHandler, channelEventsHandler, collaborationHandler, deploymentNexusViewHandler, discoveryHandler, webHandler, identityHandler, configurationHandler, setupHandler, documentHandler, httptransport.NewCIRunNexusViewHandler(authService, nexusViewService, sessionPolicy, proxyPolicy), jenkinsHandler, httptransport.NewStagingDeploymentHandler(authService, nexusViewService, sessionPolicy, proxyPolicy), httptransport.NewTicketComponentHandler(authService, goldenpath.NewTicketComponentService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}, goldenpath.SystemClock{}), sessionPolicy, proxyPolicy), httptransport.NewRepositoryCIRunsHandler(authService, nexusViewService, sessionPolicy, proxyPolicy), httptransport.NewTicketStatusHandler(authService, goldenpath.NewTicketStatusService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}), sessionPolicy, proxyPolicy), ownerTransferHandler, httptransport.NewContextHandler(authService, goldenpath.NewContextService(goldenpostgres.NewContextStore(pool, contextSchemaReady)), sessionPolicy, proxyPolicy), managementHandler, httptransport.NewTicketAssignmentHandler(authService, goldenpath.NewTicketAssignmentService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}), sessionPolicy, proxyPolicy), httptransport.NewTicketPriorityHandler(authService, goldenpath.NewTicketPriorityService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}), sessionPolicy, proxyPolicy), httptransport.NewTicketDueDateHandler(authService, goldenpath.NewTicketDueDateService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}), sessionPolicy, proxyPolicy), httptransport.NewTicketExecutionHandler(authService, goldenpath.NewTicketExecutionService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}), sessionPolicy, proxyPolicy), httptransport.NewTicketClassificationHandler(authService, goldenpath.NewTicketClassificationService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}), sessionPolicy, proxyPolicy), httptransport.NewTicketCIRunHandler(authService, goldenpath.NewTicketCIRunService(goldenpostgres.New(pool), goldenpath.CryptoIDGenerator{}), sessionPolicy, proxyPolicy), threadDeliveryHandler, initiativeHandler),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	serverErrors := make(chan error, 1)
	go func() {
		serverErrors <- server.ListenAndServe()
	}()

	signals, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	select {
	case err := <-serverErrors:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	case <-signals.Done():
		realtimeHub.Shutdown()
		shutdownContext, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdownContext); err != nil {
			return err
		}
		return nil
	}
}

type messageRealtimeNotifier struct {
	hub *realtime.Hub
}

func (notifier messageRealtimeNotifier) NotifyMessageCreated(notification goldenpath.MessageCreatedNotification) {
	notifier.hub.NotifyMessageCreated(realtime.MessageNotification{
		WorkspaceID: notification.WorkspaceID,
		ChannelID:   notification.ChannelID,
		MessageID:   notification.MessageID,
	})
}

type readinessChecker interface {
	CheckReady(context.Context) error
}

func newHandler(
	database readinessChecker,
	authHandler http.Handler,
	channelMessagesHandler http.Handler,
	channelEventsHandler http.Handler,
	collaborationHandler http.Handler,
	deploymentNexusViewHandler http.Handler,
	discoveryHandler http.Handler,
	webHandler http.Handler,
	identityHandler ...http.Handler,
) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health/live", func(response http.ResponseWriter, _ *http.Request) {
		response.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /health/ready", func(response http.ResponseWriter, request *http.Request) {
		response.Header().Set("Cache-Control", "no-store")
		ctx, cancel := context.WithTimeout(request.Context(), 2*time.Second)
		defer cancel()
		if err := database.CheckReady(ctx); err != nil {
			http.Error(response, "not ready", http.StatusServiceUnavailable)
			return
		}
		response.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("/health/live", healthMethodNotAllowed)
	mux.HandleFunc("/health/ready", healthMethodNotAllowed)
	if len(identityHandler) >= 1 {
		mux.Handle("/api/v1/workspaces/{workspace_id}/invitations", identityHandler[0])
		mux.Handle("/auth/complete", identityHandler[0])
	}
	if len(identityHandler) >= 20 {
		httptransport.RegisterThreadDeliveryRoutes(mux, identityHandler[19])
	}
	if len(identityHandler) >= 21 {
		httptransport.RegisterInitiativeRoutes(mux, identityHandler[20])
	}
	if len(identityHandler) >= 19 {
		httptransport.RegisterTicketCIRunRoutes(mux, identityHandler[18])
	}
	if len(identityHandler) >= 18 {
		httptransport.RegisterTicketClassificationRoutes(mux, identityHandler[17])
	}
	if len(identityHandler) >= 17 {
		httptransport.RegisterTicketExecutionRoutes(mux, identityHandler[16])
	}
	if len(identityHandler) >= 16 {
		httptransport.RegisterTicketDueDateRoutes(mux, identityHandler[15])
	}
	if len(identityHandler) >= 15 {
		httptransport.RegisterTicketPriorityRoutes(mux, identityHandler[14])
	}
	if len(identityHandler) >= 14 {
		httptransport.RegisterTicketAssignmentRoutes(mux, identityHandler[13])
	}
	if len(identityHandler) >= 13 {
		httptransport.RegisterManagementRoutes(mux, identityHandler[12])
	}
	if len(identityHandler) >= 12 {
		httptransport.RegisterContextRoutes(mux, identityHandler[11])
	}
	if len(identityHandler) >= 11 {
		httptransport.RegisterOwnerTransferRoutes(mux, identityHandler[10])
	}
	if len(identityHandler) >= 10 {
		httptransport.RegisterTicketStatusRoutes(mux, identityHandler[9])
	}
	if len(identityHandler) >= 9 {
		httptransport.RegisterRepositoryCIRunRoutes(mux, identityHandler[8])
	}
	if len(identityHandler) >= 8 {
		httptransport.RegisterTicketComponentRoutes(mux, identityHandler[7])
	}
	if len(identityHandler) >= 7 {
		httptransport.RegisterStagingDeploymentRoutes(mux, identityHandler[6])
	}
	if len(identityHandler) >= 5 {
		httptransport.RegisterCIRunRoutes(mux, identityHandler[4])
	}
	if len(identityHandler) >= 4 {
		httptransport.RegisterDocumentRoutes(mux, identityHandler[3])
	}
	if len(identityHandler) >= 3 {
		mux.Handle("/api/v1/setup", identityHandler[2])
	}
	mux.Handle("/api/v1/auth", authHandler)
	mux.Handle("/api/v1/auth/", authHandler)
	mux.Handle("/api/v1/workspaces/{workspace_id}/channels/{channel_id}/messages", channelMessagesHandler)
	mux.Handle("/api/v1/workspaces/{workspace_id}/channels/{channel_id}/messages/", channelMessagesHandler)
	mux.Handle("/api/v1/workspaces/{workspace_id}/channels/{channel_id}/events", channelEventsHandler)
	mux.Handle("/api/v1/workspaces/{workspace_id}/channels/{channel_id}/events/", channelEventsHandler)
	mux.Handle("/api/v1/workspaces/{workspace_id}/threads/", collaborationHandler)
	mux.Handle("/api/v1/workspaces/{workspace_id}/decisions/", collaborationHandler)
	mux.Handle("/api/v1/workspaces/{workspace_id}/tickets/", collaborationHandler)
	if len(identityHandler) >= 2 {
		httptransport.RegisterConfigurationRoutes(mux, discoveryHandler, identityHandler[1])
	} else {
		mux.Handle("/api/v1/workspaces/{workspace_id}/projects", discoveryHandler)
	}
	mux.Handle("/api/v1/workspaces/{workspace_id}/projects/", discoveryHandler)
	mux.Handle("/api/v1/workspaces/{workspace_id}/my-tickets", discoveryHandler)
	mux.Handle("/api/v1/workspaces/{workspace_id}/channels/{channel_id}/threads", discoveryHandler)
	mux.Handle("/api/v1/workspaces", deploymentNexusViewHandler)
	mux.Handle("/api/v1/workspaces/", deploymentNexusViewHandler)
	mux.Handle("/", webHandler)

	var handler http.Handler = mux
	if len(identityHandler) >= 6 {
		handler = httptransport.WithJenkinsDeliveries(handler, identityHandler[5])
	}
	return httptransport.WithRequestID(handler)
}

func healthMethodNotAllowed(response http.ResponseWriter, _ *http.Request) {
	response.Header().Set("Allow", http.MethodGet)
	response.WriteHeader(http.StatusMethodNotAllowed)
}

func contextSchemaReady(ctx context.Context, tx pgx.Tx) error {
	checker, e := db.NewReadinessChecker(tx)
	if e != nil {
		return e
	}
	return checker.CheckReady(ctx)
}
