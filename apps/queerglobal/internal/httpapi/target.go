// Package httpapi exposes the resource directory through the hub: a hub
// Target that routes /api/resource requests to the directory's use cases and
// maps domain errors to the contract's status codes.
package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/directory"
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/resource"
	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/QueerGlobal/hub-framework/core/pathpattern"
	"github.com/QueerGlobal/hub-framework/core/security"
	"github.com/QueerGlobal/hub-framework/service/target/route"
)

// TargetType is the name the target is registered under in the hub; the
// aggregate YAML refers to it.
const TargetType = "ResourceDirectory"

// DefaultBasePath is where the resource collection is served.
const DefaultBasePath = "/api/resource"

// UseCases is what the HTTP layer needs from the directory.
type UseCases interface {
	Submit(ctx context.Context, submission resource.Submission) (*resource.Resource, error)
	Get(ctx context.Context, actor security.Principal, id resource.ID) (*resource.Resource, error)
	List(ctx context.Context, actor security.Principal, criteria resource.Criteria) (resource.Listing, error)
	Approve(ctx context.Context, actor security.Principal, id resource.ID) (*resource.Resource, error)
	Reject(ctx context.Context, actor security.Principal, id resource.ID) (*resource.Resource, error)
}

var _ UseCases = (*directory.Directory)(nil)

// ErrorMapper is the contract's error table.
func ErrorMapper() *route.ErrorMapper {
	return route.NewErrorMapper().
		On(resource.ErrInvalid, http.StatusBadRequest, "validation").
		On(directory.ErrUnauthorized, http.StatusUnauthorized, "unauthorized").
		On(resource.ErrNotFound, http.StatusNotFound, "not_found").
		On(resource.ErrNotPending, http.StatusConflict, "not_pending")
}

// resourceHandlers adapts HTTP requests to use-case calls.
type resourceHandlers struct {
	useCases UseCases
}

// NewTarget returns the hub target serving the resource collection at
// basePath.
func NewTarget(useCases UseCases, basePath string) (*route.Router, error) {
	if useCases == nil {
		return nil, fmt.Errorf("httpapi: use cases are required")
	}
	basePath = "/" + strings.Trim(basePath, "/")
	handlers := resourceHandlers{useCases: useCases}
	router := route.NewRouter(ErrorMapper())
	routes := []struct {
		method  entity.HTTPMethod
		path    string
		handler route.HandlerFunc
	}{
		{entity.HTTPMethodPOST, basePath, handlers.submit},
		{entity.HTTPMethodGET, basePath, handlers.list},
		{entity.HTTPMethodGET, basePath + "/{id}", handlers.get},
		{entity.HTTPMethodPOST, basePath + "/{id}/approve", handlers.approve},
		{entity.HTTPMethodPOST, basePath + "/{id}/reject", handlers.reject},
	}
	for _, r := range routes {
		if err := router.Handle(r.method, r.path, r.handler); err != nil {
			return nil, fmt.Errorf("httpapi: %w", err)
		}
	}
	return router, nil
}

// NewTargetConstructor returns the hub constructor for TargetType. The YAML
// config may set basePath (default DefaultBasePath).
func NewTargetConstructor(useCases UseCases) entity.TargetConstructor {
	return entity.TargetConstructorFunc(func(config map[string]any) (entity.Target, error) {
		basePath := DefaultBasePath
		if value, ok := config["basePath"]; ok {
			text, isText := value.(string)
			if !isText || text == "" {
				return nil, fmt.Errorf("%s: config basePath must be a non-empty string", TargetType)
			}
			basePath = text
		}
		return NewTarget(useCases, basePath)
	})
}

func (h resourceHandlers) submit(ctx context.Context, request entity.ServiceRequest, _ pathpattern.Params) (entity.ServiceResponse, error) {
	submission, err := decodeSubmission(request.GetBody())
	if err != nil {
		return nil, err
	}
	created, err := h.useCases.Submit(ctx, submission)
	if err != nil {
		return nil, err
	}
	return entity.NewJSONResponse(http.StatusCreated, NewResourceView(created))
}

func (h resourceHandlers) list(ctx context.Context, request entity.ServiceRequest, _ pathpattern.Params) (entity.ServiceResponse, error) {
	criteria, err := ParseListQuery(request.GetURL().Query())
	if err != nil {
		return nil, err
	}
	listing, err := h.useCases.List(ctx, security.PrincipalFrom(request), criteria)
	if err != nil {
		return nil, err
	}
	return entity.NewJSONResponse(http.StatusOK, NewListView(listing))
}

func (h resourceHandlers) get(ctx context.Context, request entity.ServiceRequest, params pathpattern.Params) (entity.ServiceResponse, error) {
	found, err := h.useCases.Get(ctx, security.PrincipalFrom(request), lookupID(params["id"]))
	if err != nil {
		return nil, err
	}
	return entity.NewJSONResponse(http.StatusOK, NewResourceView(found))
}

func (h resourceHandlers) approve(ctx context.Context, request entity.ServiceRequest, params pathpattern.Params) (entity.ServiceResponse, error) {
	return h.decide(ctx, request, params, h.useCases.Approve)
}

func (h resourceHandlers) reject(ctx context.Context, request entity.ServiceRequest, params pathpattern.Params) (entity.ServiceResponse, error) {
	return h.decide(ctx, request, params, h.useCases.Reject)
}

func (h resourceHandlers) decide(ctx context.Context, request entity.ServiceRequest, params pathpattern.Params,
	decision func(context.Context, security.Principal, resource.ID) (*resource.Resource, error)) (entity.ServiceResponse, error) {
	decided, err := decision(ctx, security.PrincipalFrom(request), lookupID(params["id"]))
	if err != nil {
		return nil, err
	}
	return entity.NewJSONResponse(http.StatusOK, NewResourceView(decided))
}

// decodeSubmission strictly decodes and validates a submission body. The hub's
// JSONSchemaValidator normally rejects bad bodies first; this keeps the target
// safe when used without it.
func decodeSubmission(body []byte) (resource.Submission, error) {
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	var input submissionBody
	if err := decoder.Decode(&input); err != nil {
		return resource.Submission{}, &resource.ValidationError{Fields: []resource.FieldError{{Field: "", Message: "body must be a JSON object with known fields only"}}}
	}
	if decoder.More() {
		return resource.Submission{}, &resource.ValidationError{Fields: []resource.FieldError{{Field: "", Message: "body must hold one JSON object"}}}
	}
	return resource.NewSubmission(resource.SubmissionInput(input))
}

// lookupID canonicalises a UUID path segment. A segment that is not a UUID
// is passed through unchanged: no resource can have it, so the use case
// answers not found after checking authorisation, keeping 401 before 404.
func lookupID(raw string) resource.ID {
	if id, err := resource.ParseID(raw); err == nil {
		return id
	}
	return resource.ID(raw)
}
