package api

import (
	"net/http"

	"github.com/QueerGlobal/hub-framework/adapter/handler/requesthandler"
)

// ServerTimeouts bounds how long a client may hold an HTTP connection open
// without making progress. See requesthandler.ServerTimeouts.
type ServerTimeouts = requesthandler.ServerTimeouts

// DefaultServerTimeouts are the limits the framework's own listener uses.
var DefaultServerTimeouts = requesthandler.DefaultServerTimeouts

// NewHTTPServer returns an http.Server for addr with the framework's
// slow-client limits. Applications that open their own listener (as the
// recipe app does) should build it here rather than with a bare http.Server.
func NewHTTPServer(addr string, handler http.Handler, timeouts ServerTimeouts) *http.Server {
	return requesthandler.NewHTTPServer(addr, handler, timeouts)
}
