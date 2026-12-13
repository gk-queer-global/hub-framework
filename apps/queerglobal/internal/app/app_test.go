package app

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/config"
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/resource"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// These tests drive the real hub pipeline (YAML config, BearerTokenAuth,
// JSONSchemaValidator, router target) and a real SQLite file through HTTP.
// They do not run in parallel: the hub's task and target registries are
// process-wide.

const adminToken = "integration-admin-token"

type steppingClock struct{ now time.Time }

func (c *steppingClock) Now() time.Time {
	c.now = c.now.Add(time.Millisecond)
	return c.now
}

func hubConfigDir(t *testing.T) string {
	t.Helper()
	_, file, _, _ := runtime.Caller(0)
	return filepath.Join(filepath.Dir(file), "..", "..", "hubconfig")
}

func testConfig(t *testing.T, dbPath string) config.Config {
	t.Helper()
	return config.Config{
		Port:           0,
		DBPath:         dbPath,
		AdminToken:     adminToken,
		AllowedOrigins: []string{"http://localhost:3000"},
		HubConfigDir:   hubConfigDir(t),
		LogLevel:       "error",
	}
}

type client struct {
	t       *testing.T
	baseURL string
}

func startApp(t *testing.T, dbPath string) (*App, *client) {
	t.Helper()
	application, err := New(context.Background(), testConfig(t, dbPath), Dependencies{Clock: &steppingClock{now: time.Date(2026, 12, 12, 9, 0, 0, 0, time.UTC)}})
	require.NoError(t, err)
	server := httptest.NewServer(application.Handler())
	t.Cleanup(func() {
		server.Close()
		_ = application.Close()
	})
	return application, &client{t: t, baseURL: server.URL}
}

type reply struct {
	status int
	header http.Header
	body   map[string]any
	raw    string
}

func (c *client) do(method, path, token string, body any, headers ...string) reply {
	c.t.Helper()
	var reader io.Reader
	switch b := body.(type) {
	case nil:
	case string:
		reader = strings.NewReader(b)
	default:
		encoded, err := json.Marshal(b)
		require.NoError(c.t, err)
		reader = bytes.NewReader(encoded)
	}
	request, err := http.NewRequest(method, c.baseURL+path, reader)
	require.NoError(c.t, err)
	request.Header.Set("Content-Type", "application/json")
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	for i := 0; i+1 < len(headers); i += 2 {
		request.Header.Set(headers[i], headers[i+1])
	}
	response, err := http.DefaultClient.Do(request)
	require.NoError(c.t, err)
	defer response.Body.Close()
	raw, err := io.ReadAll(response.Body)
	require.NoError(c.t, err)
	out := reply{status: response.StatusCode, header: response.Header, raw: string(raw)}
	if len(raw) > 0 && strings.HasPrefix(response.Header.Get("Content-Type"), "application/json") {
		require.NoError(c.t, json.Unmarshal(raw, &out.body), string(raw))
	}
	return out
}

func (c *client) submit(title, kind, description string) string {
	c.t.Helper()
	r := c.do(http.MethodPost, "/api/resource", "", map[string]string{"title": title, "kind": kind, "description": description})
	require.Equal(c.t, http.StatusCreated, r.status, r.raw)
	return r.body["id"].(string)
}

func ids(r reply) []string {
	out := []string{}
	for _, item := range r.body["items"].([]any) {
		out = append(out, item.(map[string]any)["id"].(string))
	}
	return out
}

func TestHealth(t *testing.T) {
	_, c := startApp(t, filepath.Join(t.TempDir(), "qg.db"))
	r := c.do(http.MethodGet, "/health", "", nil)
	assert.Equal(t, http.StatusOK, r.status)
	assert.Equal(t, "ok", r.body["status"])
}

func TestHealthReportsUnavailableDatabase(t *testing.T) {
	application, c := startApp(t, filepath.Join(t.TempDir(), "qg.db"))
	require.NoError(t, application.db.Close())
	r := c.do(http.MethodGet, "/health", "", nil)
	assert.Equal(t, http.StatusServiceUnavailable, r.status)
}

func TestSubmitModerateAndBrowse(t *testing.T) {
	_, c := startApp(t, filepath.Join(t.TempDir(), "qg.db"))

	created := c.do(http.MethodPost, "/api/resource", "", map[string]string{
		"title": "Trans health clinic", "kind": "medical", "location": "Albany, NY",
		"link": "https://example.org/clinic", "description": "Walk-in hormone care",
	})
	require.Equal(t, http.StatusCreated, created.status, created.raw)
	id := created.body["id"].(string)
	assert.Equal(t, "pending", created.body["status"])
	assert.Equal(t, "2026-12-12T09:00:00.001Z", created.body["createdAt"])
	assert.Equal(t, "application/json", created.header.Get("Content-Type"))

	assert.Equal(t, http.StatusNotFound, c.do(http.MethodGet, "/api/resource/"+id, "", nil).status)
	assert.Equal(t, http.StatusNotFound, c.do(http.MethodGet, "/api/resource/"+id, "wrong", nil).status)
	assert.Equal(t, "pending", c.do(http.MethodGet, "/api/resource/"+id, adminToken, nil).body["status"])

	queue := c.do(http.MethodGet, "/api/resource?status=pending", adminToken, nil)
	require.Equal(t, http.StatusOK, queue.status)
	assert.Equal(t, []string{id}, ids(queue))

	approved := c.do(http.MethodPost, "/api/resource/"+id+"/approve", adminToken, nil)
	require.Equal(t, http.StatusOK, approved.status, approved.raw)
	assert.Equal(t, "approved", approved.body["status"])
	assert.NotEqual(t, approved.body["createdAt"], approved.body["updatedAt"])

	public := c.do(http.MethodGet, "/api/resource/"+id, "", nil)
	assert.Equal(t, http.StatusOK, public.status)
	assert.Equal(t, "https://example.org/clinic", public.body["link"])

	list := c.do(http.MethodGet, "/api/resource", "", nil)
	assert.Equal(t, []string{id}, ids(list))
	assert.Equal(t, float64(1), list.body["total"])

	assert.Equal(t, http.StatusConflict, c.do(http.MethodPost, "/api/resource/"+id+"/approve", adminToken, nil).status)
	conflict := c.do(http.MethodPost, "/api/resource/"+id+"/reject", adminToken, nil)
	assert.Equal(t, http.StatusConflict, conflict.status)
	assert.Equal(t, "not_pending", conflict.body["error"])
}

func TestRejectedStaysHidden(t *testing.T) {
	_, c := startApp(t, filepath.Join(t.TempDir(), "qg.db"))
	id := c.submit("Spam listing", "community", "")

	rejected := c.do(http.MethodPost, "/api/resource/"+id+"/reject", adminToken, nil)
	require.Equal(t, http.StatusOK, rejected.status)
	assert.Equal(t, "rejected", rejected.body["status"])
	assert.Equal(t, http.StatusNotFound, c.do(http.MethodGet, "/api/resource/"+id, "", nil).status)
	assert.Equal(t, []string{id}, ids(c.do(http.MethodGet, "/api/resource?status=rejected", adminToken, nil)))
	assert.Empty(t, ids(c.do(http.MethodGet, "/api/resource", "", nil)))
}

func TestAdminActionsNeedTheToken(t *testing.T) {
	_, c := startApp(t, filepath.Join(t.TempDir(), "qg.db"))
	id := c.submit("Legal aid desk", "legal", "")

	for _, token := range []string{"", "wrong", adminToken + "x"} {
		r := c.do(http.MethodPost, "/api/resource/"+id+"/approve", token, nil)
		assert.Equal(t, http.StatusUnauthorized, r.status)
		assert.Equal(t, "unauthorized", r.body["error"])
		assert.Equal(t, http.StatusUnauthorized, c.do(http.MethodGet, "/api/resource?status=pending", token, nil).status)
		assert.Equal(t, http.StatusUnauthorized, c.do(http.MethodPost, "/api/resource/not-a-uuid/reject", token, nil).status)
	}
	assert.Equal(t, "pending", c.do(http.MethodGet, "/api/resource/"+id, adminToken, nil).body["status"])
	assert.Equal(t, http.StatusOK, c.do(http.MethodGet, "/api/resource?status=approved", "", nil).status, "approved is public")
}

func TestValidationErrors(t *testing.T) {
	_, c := startApp(t, filepath.Join(t.TempDir(), "qg.db"))
	for _, body := range []any{
		map[string]any{"kind": "medical"},
		map[string]any{"title": "ab", "kind": "medical"},
		map[string]any{"title": "Something", "kind": "spaceship"},
		map[string]any{"title": "Something", "kind": "event", "link": "http://example.org"},
		map[string]any{"title": "Self approved", "kind": "event", "status": "approved"},
		map[string]any{"title": "Chosen id", "kind": "event", "id": "00000000-0000-0000-0000-000000000000"},
		"not json",
		map[string]any{"title": "No host", "kind": "event", "link": "https://"},
	} {
		r := c.do(http.MethodPost, "/api/resource", "", body)
		assert.Equal(t, http.StatusBadRequest, r.status, "%v", body)
		assert.Equal(t, "validation", r.body["error"], "%v", body)
		assert.NotEmpty(t, r.body["details"], "%v", body)
		assert.NotContains(t, r.raw, "goroutine", "no stack traces")
	}
	bad := c.do(http.MethodGet, "/api/resource?kind=spaceship", "", nil)
	assert.Equal(t, http.StatusBadRequest, bad.status)
}

func TestNotFoundAndMethodNotAllowed(t *testing.T) {
	_, c := startApp(t, filepath.Join(t.TempDir(), "qg.db"))
	unknown := "6f1c2b9e-0000-4000-8000-000000000000"
	r := c.do(http.MethodGet, "/api/resource/"+unknown, "", nil)
	assert.Equal(t, http.StatusNotFound, r.status)
	assert.Equal(t, "not_found", r.body["error"])
	assert.Equal(t, http.StatusNotFound, c.do(http.MethodPost, "/api/resource/"+unknown+"/approve", adminToken, nil).status)
	assert.Equal(t, http.StatusNotFound, c.do(http.MethodGet, "/api/elsewhere", "", nil).status)
	assert.Equal(t, http.StatusNotFound, c.do(http.MethodPost, "/api/resource/"+unknown+"/archive", adminToken, nil).status)

	id := c.submit("Pride picnic", "event", "")
	for _, method := range []string{http.MethodDelete, http.MethodPut, http.MethodPatch} {
		r := c.do(method, "/api/resource/"+id, adminToken, nil)
		assert.Equal(t, http.StatusMethodNotAllowed, r.status, method)
		assert.Equal(t, "method_not_allowed", r.body["error"])
	}
	assert.Equal(t, http.StatusMethodNotAllowed, c.do(http.MethodPost, "/api/resource/"+id, adminToken, nil).status)
	assert.Equal(t, http.StatusOK, c.do(http.MethodGet, "/api/resource/"+id, adminToken, nil).status)
}

func TestSearchKindFilterOrderingAndPaging(t *testing.T) {
	_, c := startApp(t, filepath.Join(t.TempDir(), "qg.db"))
	housing := c.submit("Shelter beds", "housing", "Emergency youth housing")
	financial := c.submit("Name change fund", "financial", "Grants for court fees")
	youthFund := c.submit("Youth rent fund", "financial", "")
	hidden := c.submit("Youth drop-in", "community", "")
	for _, id := range []string{housing, financial, youthFund} {
		require.Equal(t, http.StatusOK, c.do(http.MethodPost, "/api/resource/"+id+"/approve", adminToken, nil).status)
	}

	assert.Equal(t, []string{youthFund, financial, housing}, ids(c.do(http.MethodGet, "/api/resource", "", nil)))
	assert.Equal(t, []string{youthFund, housing}, ids(c.do(http.MethodGet, "/api/resource?q=YOUTH", "", nil)))
	assert.Equal(t, []string{housing}, ids(c.do(http.MethodGet, "/api/resource?q=youth%20emergency", "", nil)))
	assert.Equal(t, []string{youthFund, financial}, ids(c.do(http.MethodGet, "/api/resource?kind=financial", "", nil)))
	assert.Equal(t, []string{youthFund}, ids(c.do(http.MethodGet, "/api/resource?kind=financial&q=youth", "", nil)))
	assert.NotContains(t, ids(c.do(http.MethodGet, "/api/resource?q=drop-in", "", nil)), hidden)

	page := c.do(http.MethodGet, "/api/resource?limit=1&offset=1", "", nil)
	assert.Equal(t, []string{financial}, ids(page))
	assert.Equal(t, float64(3), page.body["total"])
}

func TestCORS(t *testing.T) {
	_, c := startApp(t, filepath.Join(t.TempDir(), "qg.db"))

	preflight := c.do(http.MethodOptions, "/api/resource/x/approve", "", nil,
		"Origin", "http://localhost:3000", "Access-Control-Request-Method", "POST", "Access-Control-Request-Headers", "authorization")
	assert.Equal(t, http.StatusNoContent, preflight.status)
	assert.Equal(t, "http://localhost:3000", preflight.header.Get("Access-Control-Allow-Origin"))
	assert.Contains(t, preflight.header.Get("Access-Control-Allow-Headers"), "Authorization")

	list := c.do(http.MethodGet, "/api/resource", "", nil, "Origin", "http://localhost:3000")
	assert.Equal(t, "http://localhost:3000", list.header.Get("Access-Control-Allow-Origin"))

	other := c.do(http.MethodGet, "/api/resource", "", nil, "Origin", "https://evil.example")
	assert.Empty(t, other.header.Get("Access-Control-Allow-Origin"))
}

func TestOversizedBodyIsRefused(t *testing.T) {
	_, c := startApp(t, filepath.Join(t.TempDir(), "qg.db"))
	huge := fmt.Sprintf(`{"title":"Big","kind":"event","description":"%s"}`, strings.Repeat("x", MaxBodyBytes))
	r := c.do(http.MethodPost, "/api/resource", "", huge)
	assert.Equal(t, http.StatusRequestEntityTooLarge, r.status)
}

func TestDataSurvivesRestart(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "qg.db")
	first, c := startApp(t, dbPath)
	id := c.submit("Persistent clinic", "medical", "")
	require.Equal(t, http.StatusOK, c.do(http.MethodPost, "/api/resource/"+id+"/approve", adminToken, nil).status)
	require.NoError(t, first.Close())

	_, restarted := startApp(t, dbPath)
	r := restarted.do(http.MethodGet, "/api/resource/"+id, "", nil)
	assert.Equal(t, http.StatusOK, r.status)
	assert.Equal(t, "approved", r.body["status"])
}

func TestNewFailsFast(t *testing.T) {
	cfg := testConfig(t, filepath.Join(t.TempDir(), "missing", "qg.db"))
	_, err := New(context.Background(), cfg, Dependencies{})
	assert.Error(t, err, "unopenable database")

	cfg = testConfig(t, filepath.Join(t.TempDir(), "qg.db"))
	cfg.HubConfigDir = t.TempDir()
	_, err = New(context.Background(), cfg, Dependencies{})
	assert.Error(t, err, "missing hub configuration")

	cfg = testConfig(t, filepath.Join(t.TempDir(), "qg.db"))
	cfg.AdminToken = ""
	_, err = New(context.Background(), cfg, Dependencies{})
	assert.Error(t, err, "empty admin token refused by the auth task")
}

func TestLogLevelMapping(t *testing.T) {
	assert.Equal(t, logLevels["warn"], logLevel("warn"))
	assert.Equal(t, logLevels["info"], logLevel("nonsense"))
	_ = resource.KindEvent
}
