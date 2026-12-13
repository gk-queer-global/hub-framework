// Command queerglobal serves the QueerGlobal resource directory API on the
// hub framework. Configuration comes from the environment; see README.md.
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/QueerGlobal/hub-framework/api"
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/app"
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/config"
)

func main() {
	if err := run(); err != nil {
		log.Fatalf("queerglobal: %v", err)
	}
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	cfg, err := config.Load(os.LookupEnv)
	if err != nil {
		return err
	}
	application, err := app.New(ctx, cfg, app.Dependencies{})
	if err != nil {
		return err
	}
	defer application.Close()

	server := api.NewHTTPServer(cfg.Address(), application.Handler(), api.DefaultServerTimeouts)
	serveErr := make(chan error, 1)
	go func() {
		log.Printf("queerglobal listening on %s (db %s)", cfg.Address(), cfg.DBPath)
		serveErr <- server.ListenAndServe()
	}()

	select {
	case err := <-serveErr:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	case <-ctx.Done():
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return server.Shutdown(shutdownCtx)
}
