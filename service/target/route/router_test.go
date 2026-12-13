package route

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"testing"

	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/QueerGlobal/hub-framework/core/pathpattern"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var errMissing = errors.New("missing")

type fieldErrors struct{ fields []string }

func (e fieldErrors) Error() string     { return "invalid" }
func (e fieldErrors) ErrorDetails() any { return e.fields }
func (e fieldErrors) Is(target error) bool {
	return target == errInvalid
}

var errInvalid = errors.New("invalid")

func newRequest(method entity.HTTPMethod, path string) *entity.HTTPServiceRequest {
	return &entity.HTTPServiceRequest{Method: method, URL: &url.URL{Path: path}}
}

func okHandler(label string) HandlerFunc {
	return func(_ context.Context, _ entity.ServiceRequest, params pathpattern.Params) (entity.ServiceResponse, error) {
		return entity.NewJSONResponse(http.StatusOK, map[string]any{"route": label, "params": params})
	}
}

func newTestRouter(t *testing.T) *Router {
	t.Helper()
	router := NewRouter(NewErrorMapper().On(errMissing, http.StatusNotFound, "not_found").On(errInvalid, http.StatusBadRequest, "validation"))
	require.NoError(t, router.Handle(entity.HTTPMethodGET, "/api/thing", okHandler("list")))
	require.NoError(t, router.Handle(entity.HTTPMethodGET, "/api/thing/{id}", okHandler("get")))
	require.NoError(t, router.Handle(entity.HTTPMethodPOST, "/api/thing/{id}/approve", okHandler("approve")))
	require.NoError(t, router.Handle(entity.HTTPMethodPUT, "/api/thing/{id}", func(context.Context, entity.ServiceRequest, pathpattern.Params) (entity.ServiceResponse, error) {
		return nil, fmt.Errorf("load: %w", errMissing)
	}))
	require.NoError(t, router.Handle(entity.HTTPMethodPATCH, "/api/thing/{id}", func(context.Context, entity.ServiceRequest, pathpattern.Params) (entity.ServiceResponse, error) {
		return nil, fieldErrors{fields: []string{"title"}}
	}))
	return router
}

func TestRouterDispatchesByMethodAndPath(t *testing.T) {
	router := newTestRouter(t)
	request := newRequest(entity.HTTPMethodPOST, "/api/thing/42/approve")

	response, err := router.Apply(context.Background(), request)

	require.NoError(t, err)
	assert.Equal(t, http.StatusOK, response.GetResponseMeta().GetStatusCode())
	assert.JSONEq(t, `{"route":"approve","params":{"id":"42"}}`, string(response.GetBody()))
	assert.Equal(t, map[string]string{"id": "42"}, request.GetRequestMeta().GetParams(), "params are recorded on the request")
}

func TestRouterUnknownPathIs404(t *testing.T) {
	_, err := newTestRouter(t).Apply(context.Background(), newRequest(entity.HTTPMethodGET, "/api/other"))

	responseErr, ok := entity.AsResponseError(err)
	require.True(t, ok)
	assert.Equal(t, http.StatusNotFound, responseErr.Status)
	assert.Equal(t, "not_found", responseErr.Body.Code)
}

func TestRouterWrongMethodIs405WithAllow(t *testing.T) {
	_, err := newTestRouter(t).Apply(context.Background(), newRequest(entity.HTTPMethodDELETE, "/api/thing/42"))

	responseErr, ok := entity.AsResponseError(err)
	require.True(t, ok)
	assert.Equal(t, http.StatusMethodNotAllowed, responseErr.Status)
	assert.Equal(t, "GET, PATCH, PUT", responseErr.Header.Get("Allow"))
}

func TestRouterMapsHandlerErrors(t *testing.T) {
	router := newTestRouter(t)

	_, err := router.Apply(context.Background(), newRequest(entity.HTTPMethodPUT, "/api/thing/42"))
	responseErr, ok := entity.AsResponseError(err)
	require.True(t, ok)
	assert.Equal(t, http.StatusNotFound, responseErr.Status)
	assert.ErrorIs(t, err, errMissing, "cause stays reachable")

	_, err = router.Apply(context.Background(), newRequest(entity.HTTPMethodPATCH, "/api/thing/42"))
	responseErr, ok = entity.AsResponseError(err)
	require.True(t, ok)
	assert.Equal(t, http.StatusBadRequest, responseErr.Status)
	assert.Equal(t, []string{"title"}, responseErr.Body.Details)
}

func TestErrorMapperPassesThroughUnknownAndResponseErrors(t *testing.T) {
	mapper := NewErrorMapper().On(errMissing, http.StatusNotFound, "not_found")
	unknown := errors.New("disk on fire")
	assert.Same(t, unknown, mapper.Map(unknown))
	assert.Nil(t, mapper.Map(nil))

	early := entity.NewResponseError(http.StatusTeapot, "teapot", nil)
	assert.Same(t, early, mapper.Map(early))
}

func TestHandleRejectsBadRoutes(t *testing.T) {
	router := NewRouter(nil)
	assert.Error(t, router.Handle(entity.HTTPMethodGET, "nope", okHandler("x")))
	assert.Error(t, router.Handle(entity.HTTPMethodGET, "/ok", nil))
}
