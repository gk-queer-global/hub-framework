package builtin

import (
	"context"
	"net/http"
	"testing"

	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/QueerGlobal/hub-framework/core/security"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func env(values map[string]string) LookupEnvFunc {
	return func(name string) (string, bool) {
		value, ok := values[name]
		return value, ok
	}
}

func requestWithAuth(header string) *entity.HTTPServiceRequest {
	request := &entity.HTTPServiceRequest{Header: http.Header{}}
	if header != "" {
		request.Header.Set("Authorization", header)
	}
	return request
}

func newAuthTask(t *testing.T, config map[string]any) entity.Task {
	t.Helper()
	task, err := NewBearerTokenAuthTaskWithEnv(config, env(map[string]string{"ADMIN_TOKEN": "s3cret-token"}))
	require.NoError(t, err)
	return task
}

func TestBearerTokenAuthGrantsRoleForValidToken(t *testing.T) {
	task := newAuthTask(t, map[string]any{"tokenEnv": "ADMIN_TOKEN"})
	request := requestWithAuth("Bearer s3cret-token")

	require.NoError(t, task.Apply(context.Background(), request))

	principal := security.PrincipalFrom(request)
	assert.True(t, principal.HasRole("admin"))
	assert.Equal(t, "admin", principal.Subject)
	assert.Equal(t, "BearerTokenAuth", task.Name())
}

func TestBearerTokenAuthSchemeIsCaseInsensitive(t *testing.T) {
	task := newAuthTask(t, map[string]any{"tokenEnv": "ADMIN_TOKEN", "role": "moderator"})
	request := requestWithAuth("bearer s3cret-token")

	require.NoError(t, task.Apply(context.Background(), request))
	assert.True(t, security.PrincipalFrom(request).HasRole("moderator"))
}

func TestBearerTokenAuthOptionalModeLeavesBadCallersAnonymous(t *testing.T) {
	task := newAuthTask(t, map[string]any{"tokenEnv": "ADMIN_TOKEN"})
	for _, header := range []string{"", "Bearer wrong", "Bearer s3cret-tokenX", "Basic s3cret-token", "Bearer ", "s3cret-token"} {
		request := requestWithAuth(header)
		require.NoError(t, task.Apply(context.Background(), request), header)
		assert.True(t, security.PrincipalFrom(request).IsAnonymous(), header)
	}
}

func TestBearerTokenAuthRequiredModeAnswers401(t *testing.T) {
	task := newAuthTask(t, map[string]any{"tokenEnv": "ADMIN_TOKEN", "required": true})

	err := task.Apply(context.Background(), requestWithAuth("Bearer wrong"))

	responseErr, ok := entity.AsResponseError(err)
	require.True(t, ok)
	assert.Equal(t, http.StatusUnauthorized, responseErr.Status)
	assert.Equal(t, "unauthorized", responseErr.Body.Code)
	assert.NotEmpty(t, responseErr.Header.Get("WWW-Authenticate"))
}

func TestBearerTokenAuthConfigErrors(t *testing.T) {
	cases := map[string]map[string]any{
		"no tokenEnv":       {},
		"env not set":       {"tokenEnv": "MISSING"},
		"tokenEnv not text": {"tokenEnv": 3},
		"required not bool": {"tokenEnv": "ADMIN_TOKEN", "required": "yes"},
		"role not text":     {"tokenEnv": "ADMIN_TOKEN", "role": 1},
		"subject not text":  {"tokenEnv": "ADMIN_TOKEN", "subject": 1},
		"name not text":     {"tokenEnv": "ADMIN_TOKEN", "name": 1},
	}
	for name, config := range cases {
		_, err := NewBearerTokenAuthTaskWithEnv(config, env(map[string]string{"ADMIN_TOKEN": "s3cret-token", "EMPTY": " "}))
		assert.Error(t, err, name)
	}
	_, err := NewBearerTokenAuthTaskWithEnv(map[string]any{"tokenEnv": "EMPTY"}, env(map[string]string{"EMPTY": "  "}))
	assert.ErrorIs(t, err, ErrNoBearerToken)
}
