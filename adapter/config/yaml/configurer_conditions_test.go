package yaml

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/QueerGlobal/hub-framework/adapter/handler/requesthandler"
	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/QueerGlobal/hub-framework/service/task/builtin"
	"github.com/rs/zerolog"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// writeAppDir lays out a hub application directory whose aggregate validates
// POST bodies on the collection path only, has no outbound steps, and refers
// to a schema registered in the same directory.
func writeAppDir(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	files := map[string]string{
		"hub.yaml": "apiVersion: v1\nspec:\n  applicationName: CondApp\n",
		"schemas/schemas.yaml": `spec:
  schemas:
    - name: Thing
      version: v1
      fileName: thing.schema.json
`,
		"schemas/thing.schema.json": `{"type":"object","required":["name"],"additionalProperties":false,"properties":{"name":{"type":"string"}}}`,
		"aggregates/thing.yaml": `spec:
  name: thing
  apiName: api
  isPublic: true
  handlers:
    - methods: ["POST"]
      inbound:
        - name: validate
          type: JSONSchemaValidator
          when:
            methods: ["POST"]
            paths: ["/api/thing"]
          config:
            schemaName: Thing
            schemaVersion: v1
      target:
        name: store
        type: MockTarget
`,
	}
	for name, content := range files {
		path := filepath.Join(dir, name)
		require.NoError(t, os.MkdirAll(filepath.Dir(path), 0o755))
		require.NoError(t, os.WriteFile(path, []byte(content), 0o644))
	}
	return dir
}

func serve(handler http.Handler, method, path, body string) *httptest.ResponseRecorder {
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, httptest.NewRequest(method, path, strings.NewReader(body)))
	return recorder
}

func TestConfigureHubAppliesStepConditionsAndEmptyWorkflows(t *testing.T) {
	registerMockTargets()
	entity.RegisterTaskType("JSONSchemaValidator", entity.TaskConstructorFromFunction(builtin.NewJSONSchemaValidatorTask))
	logger := zerolog.Nop()
	hub, err := entity.NewHub(&logger, "CondApp")
	require.NoError(t, err)

	require.NoError(t, NewConfigurer(writeAppDir(t)).ConfigureHub(hub), "schemas resolve before aggregates; omitted outbound is fine")
	handler := requesthandler.NewRequestHandler(0, hub)

	invalid := serve(handler, http.MethodPost, "/api/thing", `{"nope":1}`)
	assert.Equal(t, http.StatusBadRequest, invalid.Code)
	assert.Contains(t, invalid.Body.String(), `"error":"validation"`)
	assert.Equal(t, "application/json", invalid.Header().Get("Content-Type"))

	valid := serve(handler, http.MethodPost, "/api/thing", `{"name":"ok"}`)
	assert.Equal(t, http.StatusOK, valid.Code)

	action := serve(handler, http.MethodPost, "/api/thing/1/approve", ``)
	assert.Equal(t, http.StatusOK, action.Code, "the validation step is skipped on other paths")

	notAllowed := serve(handler, http.MethodDelete, "/api/thing/1", ``)
	assert.Equal(t, http.StatusMethodNotAllowed, notAllowed.Code)
	assert.Equal(t, "POST", notAllowed.Header().Get("Allow"))
	assert.JSONEq(t, `{"error":"method_not_allowed"}`, notAllowed.Body.String())

	unknown := serve(handler, http.MethodGet, "/api/nothing", ``)
	assert.Equal(t, http.StatusNotFound, unknown.Code)
	assert.JSONEq(t, `{"error":"not_found"}`, unknown.Body.String())
}

func TestConfigureHubRejectsBadStepCondition(t *testing.T) {
	registerMockTargets()
	registerMockTasks()
	dir := writeAppDir(t)
	broken := `spec:
  name: thing
  apiName: api
  handlers:
    - methods: ["POST"]
      inbound:
        - name: mock
          type: MockTask
          when:
            paths: ["no-leading-slash"]
      target:
        type: MockTarget
`
	require.NoError(t, os.WriteFile(filepath.Join(dir, "aggregates", "thing.yaml"), []byte(broken), 0o644))
	logger := zerolog.Nop()
	hub, err := entity.NewHub(&logger, "CondApp")
	require.NoError(t, err)

	err = NewConfigurer(dir).ConfigureHub(hub)
	assert.ErrorContains(t, err, "condition path")
}
