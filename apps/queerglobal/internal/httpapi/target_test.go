package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/directory"
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/resource"
	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/QueerGlobal/hub-framework/core/security"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeUseCases records calls and returns canned results.
type fakeUseCases struct {
	item     *resource.Resource
	err      error
	criteria resource.Criteria
	actor    security.Principal
	id       resource.ID
	called   string
}

func (f *fakeUseCases) Submit(_ context.Context, s resource.Submission) (*resource.Resource, error) {
	f.called = "submit"
	if f.err != nil {
		return nil, f.err
	}
	return resource.New("11111111-1111-4111-8111-111111111111", s, time.Date(2026, 1, 2, 3, 4, 5, 6_000_000, time.UTC)), nil
}

func (f *fakeUseCases) Get(_ context.Context, actor security.Principal, id resource.ID) (*resource.Resource, error) {
	f.called, f.actor, f.id = "get", actor, id
	return f.item, f.err
}

func (f *fakeUseCases) List(_ context.Context, actor security.Principal, c resource.Criteria) (resource.Listing, error) {
	f.called, f.actor, f.criteria = "list", actor, c
	if f.err != nil {
		return resource.Listing{}, f.err
	}
	return resource.Listing{Items: []*resource.Resource{f.item}, Total: 1}, nil
}

func (f *fakeUseCases) Approve(_ context.Context, actor security.Principal, id resource.ID) (*resource.Resource, error) {
	f.called, f.actor, f.id = "approve", actor, id
	return f.item, f.err
}

func (f *fakeUseCases) Reject(_ context.Context, actor security.Principal, id resource.ID) (*resource.Resource, error) {
	f.called, f.actor, f.id = "reject", actor, id
	return f.item, f.err
}

func sampleResource(t *testing.T) *resource.Resource {
	t.Helper()
	s, err := resource.NewSubmission(resource.SubmissionInput{Title: "Clinic", Kind: "medical", Link: "https://example.org"})
	require.NoError(t, err)
	return resource.New("22222222-2222-4222-8222-222222222222", s, time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC))
}

func call(t *testing.T, fake *fakeUseCases, method entity.HTTPMethod, target string, body string, actor security.Principal) (entity.ServiceResponse, error) {
	t.Helper()
	router, err := NewTargetConstructor(fake).New(map[string]any{"basePath": "/api/resource/"})
	require.NoError(t, err)
	parsed, err := url.Parse(target)
	require.NoError(t, err)
	request := &entity.HTTPServiceRequest{Method: method, URL: parsed, Body: []byte(body)}
	security.WithPrincipal(request, actor)
	return router.Apply(context.Background(), request)
}

func status(t *testing.T, err error) (int, entity.ErrorBody) {
	t.Helper()
	responseErr, ok := entity.AsResponseError(err)
	require.True(t, ok, "expected ResponseError, got %v", err)
	return responseErr.Status, responseErr.Body
}

func TestSubmitAnswers201WithView(t *testing.T) {
	fake := &fakeUseCases{}
	response, err := call(t, fake, entity.HTTPMethodPOST, "/api/resource", `{"title":"Clinic","kind":"medical"}`, security.Anonymous)
	require.NoError(t, err)

	assert.Equal(t, http.StatusCreated, response.GetResponseMeta().GetStatusCode())
	assert.JSONEq(t, `{"id":"11111111-1111-4111-8111-111111111111","title":"Clinic","kind":"medical","status":"pending",
		"createdAt":"2026-01-02T03:04:05.006Z","updatedAt":"2026-01-02T03:04:05.006Z"}`, string(response.GetBody()))
}

func TestSubmitRejectsBadBodies(t *testing.T) {
	for _, body := range []string{`not json`, `{"title":"Clinic","kind":"medical","status":"approved"}`, `{"title":"ab","kind":"medical"}`, `{"title":"Clinic","kind":"medical"}{}`} {
		code, errBody := status(t, func() error {
			_, err := call(t, &fakeUseCases{}, entity.HTTPMethodPOST, "/api/resource", body, security.Anonymous)
			return err
		}())
		assert.Equal(t, http.StatusBadRequest, code, body)
		assert.Equal(t, "validation", errBody.Code)
		assert.NotEmpty(t, errBody.Details)
	}
}

func TestListPassesCriteriaAndPrincipal(t *testing.T) {
	fake := &fakeUseCases{item: sampleResource(t)}
	admin := security.NewPrincipal("admin", "admin")
	response, err := call(t, fake, entity.HTTPMethodGET, "/api/resource?status=pending&kind=medical&q=clinic", "", admin)
	require.NoError(t, err)

	assert.Equal(t, resource.StatusPending, fake.criteria.Status())
	assert.Equal(t, resource.KindMedical, fake.criteria.Kind())
	assert.True(t, fake.actor.HasRole("admin"))
	var view ListView
	require.NoError(t, json.Unmarshal(response.GetBody(), &view))
	assert.Equal(t, 1, view.Total)
	assert.Equal(t, "Clinic", view.Items[0].Title)
	assert.Equal(t, "https://example.org", view.Items[0].Link)
}

func TestListBadQueryIs400(t *testing.T) {
	_, err := call(t, &fakeUseCases{}, entity.HTTPMethodGET, "/api/resource?kind=spaceship", "", security.Anonymous)
	code, _ := status(t, err)
	assert.Equal(t, http.StatusBadRequest, code)
}

func TestGetCanonicalisesIDs(t *testing.T) {
	fake := &fakeUseCases{item: sampleResource(t)}
	_, err := call(t, fake, entity.HTTPMethodGET, "/api/resource/22222222-2222-4222-8222-22222222222A", "", security.Anonymous)
	require.NoError(t, err)
	assert.Equal(t, resource.ID("22222222-2222-4222-8222-22222222222a"), fake.id)

	_, err = call(t, fake, entity.HTTPMethodGET, "/api/resource/not-a-uuid", "", security.Anonymous)
	require.NoError(t, err)
	assert.Equal(t, resource.ID("not-a-uuid"), fake.id, "unparseable ids reach the use case, which reports not found")
}

func TestDecisionRoutes(t *testing.T) {
	for _, action := range []string{"approve", "reject"} {
		fake := &fakeUseCases{item: sampleResource(t)}
		response, err := call(t, fake, entity.HTTPMethodPOST, "/api/resource/22222222-2222-4222-8222-222222222222/"+action, "", security.Anonymous)
		require.NoError(t, err)
		assert.Equal(t, action, fake.called)
		assert.Equal(t, http.StatusOK, response.GetResponseMeta().GetStatusCode())
	}
}

func TestDomainErrorsMapToContractStatuses(t *testing.T) {
	cases := []struct {
		err  error
		code int
		body string
	}{
		{directory.ErrUnauthorized, http.StatusUnauthorized, "unauthorized"},
		{resource.ErrNotFound, http.StatusNotFound, "not_found"},
		{resource.ErrNotPending, http.StatusConflict, "not_pending"},
	}
	for _, tc := range cases {
		fake := &fakeUseCases{err: fmt.Errorf("wrapped: %w", tc.err)}
		_, err := call(t, fake, entity.HTTPMethodPOST, "/api/resource/22222222-2222-4222-8222-222222222222/approve", "", security.Anonymous)
		code, body := status(t, err)
		assert.Equal(t, tc.code, code)
		assert.Equal(t, tc.body, body.Code)
		assert.Nil(t, body.Details)
	}

	unexpected := errors.New("disk gone")
	_, err := call(t, &fakeUseCases{err: unexpected}, entity.HTTPMethodGET, "/api/resource", "", security.Anonymous)
	assert.ErrorIs(t, err, unexpected, "unknown errors are left for the hub to answer 500")
}

func TestUnknownRoutes(t *testing.T) {
	_, err := call(t, &fakeUseCases{}, entity.HTTPMethodPOST, "/api/resource/x/archive", "", security.Anonymous)
	code, _ := status(t, err)
	assert.Equal(t, http.StatusNotFound, code)

	_, err = call(t, &fakeUseCases{}, entity.HTTPMethodPOST, "/api/resource/x", "", security.Anonymous)
	code, _ = status(t, err)
	assert.Equal(t, http.StatusMethodNotAllowed, code)
}

func TestTargetConstructorValidation(t *testing.T) {
	_, err := NewTargetConstructor(&fakeUseCases{}).New(map[string]any{"basePath": 3})
	assert.Error(t, err)
	_, err = NewTargetConstructor(&fakeUseCases{}).New(map[string]any{"basePath": ""})
	assert.Error(t, err)
	_, err = NewTargetConstructor(nil).New(nil)
	assert.Error(t, err)
	target, err := NewTargetConstructor(&fakeUseCases{}).New(nil)
	require.NoError(t, err)
	assert.NotNil(t, target)
}
