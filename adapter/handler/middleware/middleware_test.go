package middleware

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var okHandler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusTeapot)
})

func TestCORSAddsHeadersForAllowedOrigin(t *testing.T) {
	handler := NewCORS(CORSConfig{AllowedOrigins: []string{"http://localhost:3000/", " "}}).Wrap(okHandler)
	request := httptest.NewRequest(http.MethodGet, "/api/resource", nil)
	request.Header.Set("Origin", "http://localhost:3000")
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, request)

	assert.Equal(t, http.StatusTeapot, recorder.Code, "simple requests reach the hub")
	assert.Equal(t, "http://localhost:3000", recorder.Header().Get("Access-Control-Allow-Origin"))
	assert.Contains(t, recorder.Header().Values("Vary"), "Origin")
}

func TestCORSIgnoresOtherOrigins(t *testing.T) {
	handler := NewCORS(CORSConfig{AllowedOrigins: []string{"http://localhost:3000"}}).Wrap(okHandler)
	request := httptest.NewRequest(http.MethodGet, "/api/resource", nil)
	request.Header.Set("Origin", "https://evil.example")
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, request)

	assert.Equal(t, http.StatusTeapot, recorder.Code)
	assert.Empty(t, recorder.Header().Get("Access-Control-Allow-Origin"))
}

func TestCORSAnswersPreflight(t *testing.T) {
	handler := NewCORS(CORSConfig{AllowedOrigins: []string{"http://localhost:3000"}, MaxAge: time.Minute}).Wrap(okHandler)
	request := httptest.NewRequest(http.MethodOptions, "/api/resource/1/approve", nil)
	request.Header.Set("Origin", "http://localhost:3000")
	request.Header.Set("Access-Control-Request-Method", "POST")
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, request)

	assert.Equal(t, http.StatusNoContent, recorder.Code, "preflight never reaches the hub")
	assert.Contains(t, recorder.Header().Get("Access-Control-Allow-Methods"), "POST")
	assert.Equal(t, "Authorization, Content-Type", recorder.Header().Get("Access-Control-Allow-Headers"))
	assert.Equal(t, "60", recorder.Header().Get("Access-Control-Max-Age"))
}

func TestCORSPreflightFromUnknownOriginGetsNoGrant(t *testing.T) {
	handler := NewCORS(CORSConfig{AllowedOrigins: []string{"http://localhost:3000"}}).Wrap(okHandler)
	request := httptest.NewRequest(http.MethodOptions, "/api/resource", nil)
	request.Header.Set("Origin", "https://evil.example")
	request.Header.Set("Access-Control-Request-Method", "POST")
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, request)

	assert.Equal(t, http.StatusNoContent, recorder.Code)
	assert.Empty(t, recorder.Header().Get("Access-Control-Allow-Methods"))
	assert.Empty(t, recorder.Header().Get("Access-Control-Allow-Origin"))
}

func TestCORSWildcard(t *testing.T) {
	cors := NewCORS(CORSConfig{AllowedOrigins: []string{"*"}})
	assert.True(t, cors.Allows("https://anything.example"))
	assert.False(t, cors.Allows(""))

	request := httptest.NewRequest(http.MethodGet, "/", nil)
	request.Header.Set("Origin", "https://anything.example")
	recorder := httptest.NewRecorder()
	cors.Wrap(okHandler).ServeHTTP(recorder, request)
	assert.Equal(t, "*", recorder.Header().Get("Access-Control-Allow-Origin"))
}

func TestBodyLimitRejectsDeclaredOversizeBody(t *testing.T) {
	handler := BodyLimit(8, okHandler)
	recorder := httptest.NewRecorder()

	handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/", strings.NewReader("0123456789")))

	assert.Equal(t, http.StatusRequestEntityTooLarge, recorder.Code)
	assert.JSONEq(t, `{"error":"body_too_large"}`, recorder.Body.String())
}

func TestBodyLimitCutsUndeclaredBody(t *testing.T) {
	var readErr error
	handler := BodyLimit(4, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, readErr = io.ReadAll(r.Body)
	}))
	request := httptest.NewRequest(http.MethodPost, "/", strings.NewReader("0123456789"))
	request.ContentLength = -1

	handler.ServeHTTP(httptest.NewRecorder(), request)

	require.Error(t, readErr)
}

func TestBodyLimitPassesSmallBody(t *testing.T) {
	recorder := httptest.NewRecorder()
	BodyLimit(64, okHandler).ServeHTTP(recorder, httptest.NewRequest(http.MethodPost, "/", strings.NewReader("ok")))
	assert.Equal(t, http.StatusTeapot, recorder.Code)
}
