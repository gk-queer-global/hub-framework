package entity_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/rs/zerolog"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type targetFunc func(context.Context, entity.ServiceRequest) (entity.ServiceResponse, error)

func (f targetFunc) Apply(ctx context.Context, r entity.ServiceRequest) (entity.ServiceResponse, error) {
	return f(ctx, r)
}

func newHubWith(t *testing.T, target entity.Target) *entity.Hub {
	t.Helper()
	logger := zerolog.Nop()
	hub, err := entity.NewHub(&logger, "test")
	require.NoError(t, err)
	service, err := entity.NewService("api", "thing", "", "", true)
	require.NoError(t, err)
	service.SetHandler(entity.HTTPMethodGET, &entity.Handler{Target: target, InboundWorkflow: entity.NewWorkflowTasks(), OutboundWorkflow: entity.NewWorkflowTasks()})
	service.SetHandler(entity.HTTPMethodPOST, &entity.Handler{Target: target})
	require.NoError(t, hub.AddService(service))
	return hub
}

func TestResponseErrorRendersJSON(t *testing.T) {
	cause := errors.New("db said no")
	responseErr := entity.NewResponseError(http.StatusConflict, "not_pending", []string{"x"}).
		WithCause(cause).WithHeader("X-Reason", "state")

	response, err := responseErr.Response()
	require.NoError(t, err)

	assert.Equal(t, http.StatusConflict, response.GetResponseMeta().GetStatusCode())
	assert.JSONEq(t, `{"error":"not_pending","details":["x"]}`, string(response.GetBody()))
	assert.Equal(t, "application/json", response.GetResponseMeta().GetHeader().Get("Content-Type"))
	assert.Equal(t, "state", response.GetResponseMeta().GetHeader().Get("X-Reason"))
	assert.ErrorIs(t, responseErr, cause)
	assert.Contains(t, responseErr.Error(), "db said no")
	assert.Equal(t, "409 not_pending", entity.NewResponseError(409, "not_pending", nil).Error())
}

func TestNewJSONResponseOmitsNilBody(t *testing.T) {
	response, err := entity.NewJSONResponse(http.StatusNoContent, nil)
	require.NoError(t, err)
	assert.Empty(t, response.GetBody())

	_, err = entity.NewJSONResponse(http.StatusOK, make(chan int))
	assert.Error(t, err)
}

func TestHubTurnsResponseErrorsIntoResponses(t *testing.T) {
	hub := newHubWith(t, targetFunc(func(context.Context, entity.ServiceRequest) (entity.ServiceResponse, error) {
		return nil, entity.NewResponseError(http.StatusUnauthorized, "unauthorized", nil)
	}))

	response, err := hub.HandleRequest(httptest.NewRequest(http.MethodGet, "/api/thing/1", nil))

	require.NoError(t, err)
	assert.Equal(t, http.StatusUnauthorized, response.GetResponseMeta().GetStatusCode())
	assert.JSONEq(t, `{"error":"unauthorized"}`, string(response.GetBody()))
}

func TestHubAnswersUnconfiguredMethodWith405(t *testing.T) {
	hub := newHubWith(t, targetFunc(func(context.Context, entity.ServiceRequest) (entity.ServiceResponse, error) {
		return entity.NewJSONResponse(http.StatusOK, nil)
	}))

	response, err := hub.HandleRequest(httptest.NewRequest(http.MethodDelete, "/api/thing/1", nil))

	require.NoError(t, err)
	assert.Equal(t, http.StatusMethodNotAllowed, response.GetResponseMeta().GetStatusCode())
	assert.Equal(t, "GET, POST", response.GetResponseMeta().GetHeader().Get("Allow"))
}

func TestHubAnswersUnknownServiceWith404(t *testing.T) {
	hub := newHubWith(t, nil)

	response, err := hub.HandleRequest(httptest.NewRequest(http.MethodGet, "/api/other", nil))

	require.NoError(t, err)
	assert.Equal(t, http.StatusNotFound, response.GetResponseMeta().GetStatusCode())
}

func TestHubKeepsUnexpectedErrorsAsErrors(t *testing.T) {
	hub := newHubWith(t, targetFunc(func(context.Context, entity.ServiceRequest) (entity.ServiceResponse, error) {
		return nil, errors.New("disk on fire")
	}))

	_, err := hub.HandleRequest(httptest.NewRequest(http.MethodGet, "/api/thing", nil))
	assert.ErrorContains(t, err, "disk on fire")
}

func TestHubDoesNotPanicOnUnsupportedMethod(t *testing.T) {
	hub := newHubWith(t, nil)
	assert.NotPanics(t, func() {
		_, err := hub.HandleRequest(httptest.NewRequest("PROPFIND", "/api/thing", nil))
		assert.Error(t, err)
	})
}

func TestRequestAttributes(t *testing.T) {
	request := &entity.HTTPServiceRequest{}
	_, ok := request.Attribute("missing")
	assert.False(t, ok)
	request.SetAttribute("k", 42)
	value, ok := request.Attribute("k")
	assert.True(t, ok)
	assert.Equal(t, 42, value)
}
