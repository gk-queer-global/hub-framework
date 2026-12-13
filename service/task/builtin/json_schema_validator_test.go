package builtin

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// resourceSchema loads the shipped Resource schema so the validator is tested
// against the real contract, not a copy.
func resourceSchema(t *testing.T) []byte {
	t.Helper()
	_, file, _, _ := runtime.Caller(0)
	data, err := os.ReadFile(filepath.Join(filepath.Dir(file), "../../../aggregates/resource/resource.schema.json"))
	require.NoError(t, err)
	return data
}

func newValidator(t *testing.T) entity.Task {
	t.Helper()
	data := resourceSchema(t)
	task, err := NewJSONSchemaValidatorTaskWithLookup(
		map[string]any{"schemaName": "Resource", "schemaVersion": "v1"},
		func(name, version string) (entity.Schema, bool) {
			if name == "Resource" && version == "v1" {
				return entity.Schema{Name: name, Version: version, Data: data}, true
			}
			return entity.Schema{}, false
		})
	require.NoError(t, err)
	return task
}

func validationDetails(t *testing.T, err error) []ValidationDetail {
	t.Helper()
	responseErr, ok := entity.AsResponseError(err)
	require.True(t, ok, "expected a ResponseError, got %v", err)
	assert.Equal(t, http.StatusBadRequest, responseErr.Status)
	assert.Equal(t, "validation", responseErr.Body.Code)
	details, ok := responseErr.Body.Details.([]ValidationDetail)
	require.True(t, ok)
	require.NotEmpty(t, details)
	return details
}

func TestJSONSchemaValidatorAcceptsValidBody(t *testing.T) {
	body := `{"title":"Clinic","kind":"medical","location":"Albany","link":"https://example.org","description":"x"}`
	err := newValidator(t).Apply(context.Background(), &entity.HTTPServiceRequest{Body: []byte(body)})
	assert.NoError(t, err)
}

func TestJSONSchemaValidatorRejectsSchemaViolations(t *testing.T) {
	cases := map[string]struct {
		body    string
		path    string
		keyword string
	}{
		"missing title":    {`{"kind":"medical"}`, "", "required"},
		"short title":      {`{"title":"ab","kind":"medical"}`, "/title", "minLength"},
		"unknown kind":     {`{"title":"abc","kind":"spaceship"}`, "/kind", "enum"},
		"http link":        {`{"title":"abc","kind":"event","link":"http://example.org"}`, "/link", "pattern"},
		"status field":     {`{"title":"abc","kind":"event","status":"approved"}`, "", "additionalProperties"},
		"wrong type":       {`{"title":5,"kind":"event"}`, "/title", "type"},
		"not a uri":        {`{"title":"abc","kind":"event","link":"https://bad host/x"}`, "/link", "format"},
		"array not object": {`[]`, "", "type"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			err := newValidator(t).Apply(context.Background(), &entity.HTTPServiceRequest{Body: []byte(tc.body)})
			details := validationDetails(t, err)
			assert.Equal(t, tc.path, details[0].Path)
			if tc.keyword != "" {
				assert.Equal(t, tc.keyword, details[0].Keyword)
			}
			assert.NotEmpty(t, details[0].Message)
		})
	}
}

func TestJSONSchemaValidatorRejectsNonJSON(t *testing.T) {
	for _, body := range []string{"not json", "", `{"title":"abc","kind":"event"} trailing`} {
		err := newValidator(t).Apply(context.Background(), &entity.HTTPServiceRequest{Body: []byte(body)})
		details := validationDetails(t, err)
		assert.Equal(t, "json", details[0].Keyword, body)
	}
}

func TestJSONSchemaValidatorConfigErrors(t *testing.T) {
	none := func(string, string) (entity.Schema, bool) { return entity.Schema{}, false }
	_, err := NewJSONSchemaValidatorTaskWithLookup(map[string]any{}, none)
	assert.Error(t, err)
	_, err = NewJSONSchemaValidatorTaskWithLookup(map[string]any{"schemaName": "X", "schemaVersion": "v1"}, none)
	assert.ErrorContains(t, err, "not registered")
	_, err = NewJSONSchemaValidatorTaskWithLookup(map[string]any{"schemaName": 1, "schemaVersion": "v1"}, none)
	assert.Error(t, err)
	_, err = NewJSONSchemaValidator("v", "bad.json", []byte("{"))
	assert.Error(t, err)
	_, err = NewJSONSchemaValidator("v", "bad.json", []byte(`{"type": 12}`))
	assert.Error(t, err)
}
