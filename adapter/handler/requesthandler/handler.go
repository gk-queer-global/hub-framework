package requesthandler

import (
	"log"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/labstack/echo/v4"
)

type RequestForwarder interface {
	HandleRequest(r *http.Request) (entity.ServiceResponse, error)
}

// ServerTimeouts bounds how long a client may hold a connection open without
// making progress. Header and idle limits stop slow-client exhaustion
// (Slowloris, CWE-400) without capping how long a forwarded request may run,
// so remote tasks with retries keep working.
type ServerTimeouts struct {
	ReadHeader time.Duration
	Idle       time.Duration
}

// DefaultServerTimeouts is used by NewRequestHandler.
var DefaultServerTimeouts = ServerTimeouts{
	ReadHeader: 10 * time.Second,
	Idle:       120 * time.Second,
}

type RequestHandler struct {
	hub          RequestForwarder
	echoInstance *echo.Echo
	port         int
	timeouts     ServerTimeouts
}

func NewRequestHandler(
	port int,
	hub RequestForwarder) *RequestHandler {
	return &RequestHandler{
		echoInstance: echo.New(),
		port:         port,
		hub:          hub,
		timeouts:     DefaultServerTimeouts,
	}
}

// NewHTTPServer returns an http.Server for addr with the given timeouts.
// Every listener the framework or an application opens should come from here
// so the slow-client limits are applied the same way everywhere.
func NewHTTPServer(addr string, handler http.Handler, timeouts ServerTimeouts) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: timeouts.ReadHeader,
		IdleTimeout:       timeouts.Idle,
	}
}

// NewServer returns the http.Server that Start runs, with this handler's
// address and timeouts applied.
func (r *RequestHandler) NewServer() *http.Server {
	return NewHTTPServer(":"+strconv.Itoa(r.port), r, r.timeouts)
}

func (r *RequestHandler) Start(wg *sync.WaitGroup) error {
	wg.Add(1)
	go func() {
		defer wg.Done()
		server := r.NewServer()

		log.Printf("Starting server on %s...\r\n", server.Addr)
		if err := server.ListenAndServe(); err != nil {
			log.Fatalf("Server failed to start: %v", err)
		}
	}()
	return nil
}

func (handlerInt *RequestHandler) GetPort() int {
	return handlerInt.port
}

func (handler *RequestHandler) GetHub() RequestForwarder {
	return handler.hub
}

/*
ServeHTTP is the handler for passthrough
requests to our backend services
*/
func (handler *RequestHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r == nil {
		http.Error(w, "Bad Request", http.StatusBadRequest)
		return
	}

	response, err := handler.GetHub().HandleRequest(r)
	if err != nil {
		http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		return
	}

	for header, values := range response.GetResponseMeta().GetHeader() {
		for _, value := range values {
			w.Header().Add(header, value)
		}
	}

	w.WriteHeader(response.GetResponseMeta().GetStatusCode())

	if _, err := w.Write(response.GetBody()); err != nil {
		log.Printf("Error writing response body: %v", err)
		return
	}
}
