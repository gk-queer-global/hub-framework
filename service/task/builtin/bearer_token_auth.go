package builtin

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"

	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/QueerGlobal/hub-framework/core/security"
)

// ErrNoBearerToken is returned when the configured token is missing or empty.
var ErrNoBearerToken = errors.New("bearer token is not configured")

// LookupEnvFunc reads an environment variable; os.LookupEnv in production.
type LookupEnvFunc func(name string) (string, bool)

// BearerTokenAuth is an inbound task that authenticates requests carrying
// "Authorization: Bearer <token>" against one shared secret and records the
// resulting security.Principal on the request.
//
// In optional mode (the default) a missing or wrong token leaves the request
// anonymous and the target decides what anonymous callers may do. In required
// mode the task answers 401 itself.
//
// YAML config:
//
//	tokenEnv: ADMIN_TOKEN   # environment variable holding the secret (required)
//	role: admin             # role granted to a valid token (default "admin")
//	subject: admin          # principal subject for a valid token (default "admin")
//	required: false         # answer 401 when the token is missing or wrong
type BearerTokenAuth struct {
	name        string
	tokenDigest [sha256.Size]byte
	principal   security.Principal
	required    bool
}

// NewBearerTokenAuthTask builds the task from YAML config, reading the secret
// from the process environment.
func NewBearerTokenAuthTask(config map[string]any) (entity.Task, error) {
	return NewBearerTokenAuthTaskWithEnv(config, os.LookupEnv)
}

// NewBearerTokenAuthTaskWithEnv is NewBearerTokenAuthTask with an injectable
// environment, for tests and for applications that resolve secrets elsewhere.
func NewBearerTokenAuthTaskWithEnv(config map[string]any, lookupEnv LookupEnvFunc) (entity.Task, error) {
	tokenEnv, err := stringConfig(config, "tokenEnv", "")
	if err != nil {
		return nil, fmt.Errorf("BearerTokenAuth: %w", err)
	}
	if tokenEnv == "" {
		return nil, fmt.Errorf("BearerTokenAuth: config tokenEnv is required")
	}
	token, _ := lookupEnv(tokenEnv)
	role, err := stringConfig(config, "role", "admin")
	if err != nil {
		return nil, fmt.Errorf("BearerTokenAuth: %w", err)
	}
	subject, err := stringConfig(config, "subject", "admin")
	if err != nil {
		return nil, fmt.Errorf("BearerTokenAuth: %w", err)
	}
	required, err := boolConfig(config, "required", false)
	if err != nil {
		return nil, fmt.Errorf("BearerTokenAuth: %w", err)
	}
	name, err := stringConfig(config, "name", "BearerTokenAuth")
	if err != nil {
		return nil, fmt.Errorf("BearerTokenAuth: %w", err)
	}
	task, err := NewBearerTokenAuth(name, token, security.NewPrincipal(subject, security.Role(role)), required)
	if err != nil {
		return nil, fmt.Errorf("BearerTokenAuth (env %s): %w", tokenEnv, err)
	}
	return task, nil
}

// NewBearerTokenAuth returns a task that grants principal to requests that
// present token. An empty token is refused so a missing secret can never
// mean "everyone is admin".
func NewBearerTokenAuth(name, token string, principal security.Principal, required bool) (*BearerTokenAuth, error) {
	if strings.TrimSpace(token) == "" {
		return nil, ErrNoBearerToken
	}
	return &BearerTokenAuth{
		name:        name,
		tokenDigest: sha256.Sum256([]byte(token)),
		principal:   principal,
		required:    required,
	}, nil
}

// Name implements entity.Task.
func (a *BearerTokenAuth) Name() string { return a.name }

// Apply implements entity.Task.
func (a *BearerTokenAuth) Apply(_ context.Context, request entity.ServiceRequest) error {
	principal := security.Anonymous
	if a.matches(request.GetHeader().Get("Authorization")) {
		principal = a.principal
	}
	if a.required && principal.IsAnonymous() {
		return entity.NewResponseError(http.StatusUnauthorized, "unauthorized", nil).
			WithHeader("WWW-Authenticate", `Bearer realm="hub"`)
	}
	if !security.WithPrincipal(request, principal) && !principal.IsAnonymous() {
		return fmt.Errorf("BearerTokenAuth: request type %T cannot carry a principal", request)
	}
	return nil
}

// matches compares the presented token with the secret in constant time.
// Hashing both sides first keeps the comparison length-independent.
func (a *BearerTokenAuth) matches(header string) bool {
	const prefix = "Bearer "
	if len(header) <= len(prefix) || !strings.EqualFold(header[:len(prefix)], prefix) {
		return false
	}
	presented := sha256.Sum256([]byte(header[len(prefix):]))
	return subtle.ConstantTimeCompare(presented[:], a.tokenDigest[:]) == 1
}
