// Package app is the composition root of the QueerGlobal hub: it opens the
// database, builds the domain services, registers them with the hub and
// returns the HTTP handler. main and the integration tests both use it.
package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/QueerGlobal/hub-framework/adapter/handler/middleware"
	"github.com/QueerGlobal/hub-framework/adapter/repository/document/sqlitestore"
	"github.com/QueerGlobal/hub-framework/api"
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/config"
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/directory"
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/httpapi"
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/store"
	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/QueerGlobal/hub-framework/service/task/builtin"
)

// MaxBodyBytes bounds request bodies; the largest valid submission is well
// under 10 KiB.
const MaxBodyBytes = 64 << 10

// ModeratorRole is the role the admin token grants (see resource.yaml).
const ModeratorRole = "admin"

// Dependencies are the replaceable collaborators; zero values mean production
// defaults.
type Dependencies struct {
	Clock directory.Clock
	IDs   directory.IDGenerator
}

// App is a running QueerGlobal hub.
type App struct {
	db      *sqlitestore.Store
	hub     *api.Application
	handler http.Handler
}

// New opens the database at cfg.DBPath, configures the hub from
// cfg.HubConfigDir and returns the ready application. Close releases it.
func New(ctx context.Context, cfg config.Config, deps Dependencies) (*App, error) {
	if deps.Clock == nil {
		deps.Clock = directory.SystemClock{}
	}
	if deps.IDs == nil {
		deps.IDs = directory.RandomIDs{}
	}
	db, err := sqlitestore.Open(ctx, cfg.DBPath, sqlitestore.Options{})
	if err != nil {
		return nil, fmt.Errorf("app: %w", err)
	}
	collection, err := db.Collection(ctx, store.CollectionName, sqlitestore.CollectionOptions{IndexedFields: store.IndexedFields})
	if err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("app: %w", err)
	}
	resources, err := directory.New(store.NewRepository(collection), deps.Clock, deps.IDs, directory.AccessPolicy{ModeratorRole: ModeratorRole})
	if err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("app: %w", err)
	}

	// The token comes from cfg rather than the process environment, so the
	// task sees exactly the validated value.
	secrets := func(name string) (string, bool) {
		if name == config.EnvAdminToken {
			return cfg.AdminToken, true
		}
		return "", false
	}
	hub := api.NewApplication(
		"queerglobal",
		api.WithApplicationHome(cfg.HubConfigDir),
		api.WithLogLevel(logLevel(cfg.LogLevel)),
		api.WithHTTPListen(false),
		api.WithTargetType(httpapi.TargetType, httpapi.NewTargetConstructor(resources)),
		api.WithTaskType("BearerTokenAuth", entity.TaskConstructorFunc(func(c map[string]any) (entity.Task, error) {
			return builtin.NewBearerTokenAuthTaskWithEnv(c, secrets)
		})),
	)
	if err := hub.Start(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("app: start hub: %w", err)
	}

	routes := http.NewServeMux()
	routes.Handle("/health", healthHandler(db))
	routes.Handle("/", hub.Handler())
	handler := middleware.NewCORS(middleware.CORSConfig{AllowedOrigins: cfg.AllowedOrigins}).
		Wrap(middleware.BodyLimit(MaxBodyBytes, routes))

	return &App{db: db, hub: hub, handler: handler}, nil
}

// Handler returns the application's HTTP handler.
func (a *App) Handler() http.Handler { return a.handler }

// Close stops the hub and closes the database.
func (a *App) Close() error {
	return errors.Join(a.hub.Stop(), a.db.Close())
}

// healthHandler answers 200 when the database answers, 503 otherwise.
func healthHandler(db *sqlitestore.Store) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		w.Header().Set("Content-Type", "application/json")
		if err := db.Ping(ctx); err != nil {
			w.WriteHeader(http.StatusServiceUnavailable)
			_ = json.NewEncoder(w).Encode(map[string]string{"status": "unavailable"})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})
}

var logLevels = map[string]api.LogLevel{
	"debug": api.DebugLevel,
	"info":  api.InfoLevel,
	"warn":  api.WarnLevel,
	"error": api.ErrorLevel,
}

func logLevel(name string) api.LogLevel {
	if level, ok := logLevels[name]; ok {
		return level
	}
	return api.InfoLevel
}
