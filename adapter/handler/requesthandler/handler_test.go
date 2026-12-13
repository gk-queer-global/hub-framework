package requesthandler

import (
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type stubForwarder struct {
	response entity.ServiceResponse
	err      error
}

func (s stubForwarder) HandleRequest(*http.Request) (entity.ServiceResponse, error) {
	return s.response, s.err
}

func TestNewServerAppliesDefaultTimeouts(t *testing.T) {
	server := NewRequestHandler(8085, stubForwarder{}).NewServer()

	assert.Equal(t, ":8085", server.Addr)
	assert.Equal(t, DefaultServerTimeouts.ReadHeader, server.ReadHeaderTimeout)
	assert.Equal(t, DefaultServerTimeouts.Idle, server.IdleTimeout)
	assert.Positive(t, server.ReadHeaderTimeout)
	assert.Zero(t, server.WriteTimeout, "long forwarded requests must not be cut off")
	assert.NotNil(t, server.Handler)
}

func TestServeHTTPForwarderErrorWritesOneInternalServerError(t *testing.T) {
	handler := NewRequestHandler(0, stubForwarder{err: errors.New("upstream down")})
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/api/thing", nil))

	assert.Equal(t, http.StatusInternalServerError, recorder.Code)
	assert.Equal(t, "Internal Server Error\n", recorder.Body.String())
}

func TestServeHTTPNilRequestIsBadRequest(t *testing.T) {
	handler := NewRequestHandler(0, stubForwarder{})
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, nil)

	assert.Equal(t, http.StatusBadRequest, recorder.Code)
}

func TestServeHTTPCopiesStatusHeadersAndBody(t *testing.T) {
	response := &entity.HttpServiceResponse{
		ResponseMeta: &entity.HttpResponseMeta{
			StatusCode: http.StatusCreated,
			Header:     http.Header{"X-Hub": []string{"a", "b"}},
		},
		Body: []byte(`{"ok":true}`),
	}
	handler := NewRequestHandler(0, stubForwarder{response: response})
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/api/thing", nil))

	require.Equal(t, http.StatusCreated, recorder.Code)
	assert.Equal(t, []string{"a", "b"}, recorder.Header().Values("X-Hub"))
	assert.JSONEq(t, `{"ok":true}`, recorder.Body.String())
}

func TestNewHTTPServerUsesGivenAddressHandlerAndTimeouts(t *testing.T) {
	timeouts := ServerTimeouts{ReadHeader: 3 * time.Second, Idle: 7 * time.Second}
	handler := http.NotFoundHandler()

	server := NewHTTPServer("127.0.0.1:9999", handler, timeouts)

	assert.Equal(t, "127.0.0.1:9999", server.Addr)
	assert.Equal(t, 3*time.Second, server.ReadHeaderTimeout)
	assert.Equal(t, 7*time.Second, server.IdleTimeout)
	assert.NotNil(t, server.Handler)
}

// Integration: a client that never finishes its headers is disconnected once
// ReadHeader elapses, instead of holding the connection open indefinitely.
func TestNewHTTPServerDisconnectsSlowHeaderClients(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	server := NewHTTPServer(listener.Addr().String(), http.NotFoundHandler(),
		ServerTimeouts{ReadHeader: 200 * time.Millisecond, Idle: time.Second})
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { _ = server.Close() })

	conn, err := net.Dial("tcp", listener.Addr().String())
	require.NoError(t, err)
	defer conn.Close()
	_, err = conn.Write([]byte("GET / HTTP/1.1\r\nHost: example\r\n"))
	require.NoError(t, err)

	require.NoError(t, conn.SetReadDeadline(time.Now().Add(5*time.Second)))
	started := time.Now()
	_, err = io.ReadAll(conn)
	elapsed := time.Since(started)

	require.NoError(t, err, "server should close the connection, not let the client deadline fire")
	assert.Less(t, elapsed, 3*time.Second)
}
