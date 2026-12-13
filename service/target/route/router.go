// Package route provides a hub Target that dispatches a service's requests to
// handlers by HTTP method and path template, so one aggregate can expose
// sub-resources and actions (/api/resource/{id}/approve) behind the single
// handler per method that the hub's service model gives it.
package route

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strings"

	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/QueerGlobal/hub-framework/core/pathpattern"
)

// HandlerFunc handles one routed request. params holds the values of the
// pattern's placeholders.
type HandlerFunc func(ctx context.Context, request entity.ServiceRequest, params pathpattern.Params) (entity.ServiceResponse, error)

type routeEntry struct {
	method  entity.HTTPMethod
	pattern pathpattern.Pattern
	handler HandlerFunc
}

// Router is an entity.Target that picks a handler by method and path. A path
// no route matches is answered 404; a path that matches only with another
// method is answered 405 with an Allow header. Handler errors go through the
// router's ErrorMapper.
type Router struct {
	routes []routeEntry
	errors *ErrorMapper
}

var _ entity.Target = (*Router)(nil)

// NewRouter returns a router that maps handler errors with errorMapper. A nil
// mapper maps nothing.
func NewRouter(errorMapper *ErrorMapper) *Router {
	if errorMapper == nil {
		errorMapper = NewErrorMapper()
	}
	return &Router{errors: errorMapper}
}

// Handle registers handler for method and the path template. Routes are tried
// in registration order.
func (r *Router) Handle(method entity.HTTPMethod, template string, handler HandlerFunc) error {
	if handler == nil {
		return fmt.Errorf("route %s %s: nil handler", method, template)
	}
	pattern, err := pathpattern.Parse(template)
	if err != nil {
		return fmt.Errorf("route %s %s: %w", method, template, err)
	}
	r.routes = append(r.routes, routeEntry{method: method, pattern: pattern, handler: handler})
	return nil
}

// Apply implements entity.Target.
func (r *Router) Apply(ctx context.Context, request entity.ServiceRequest) (entity.ServiceResponse, error) {
	path := ""
	if request.GetURL() != nil {
		path = request.GetURL().Path
	}
	allowed := map[string]struct{}{}
	for _, entry := range r.routes {
		params, ok := entry.pattern.Match(path)
		if !ok {
			continue
		}
		if entry.method != request.GetMethod() {
			allowed[entry.method.String()] = struct{}{}
			continue
		}
		if meta := request.GetRequestMeta(); meta != nil {
			meta.SetParams(params)
		}
		response, err := entry.handler(ctx, request, params)
		if err != nil {
			return nil, r.errors.Map(err)
		}
		return response, nil
	}
	if len(allowed) > 0 {
		methods := make([]string, 0, len(allowed))
		for method := range allowed {
			methods = append(methods, method)
		}
		sort.Strings(methods)
		return nil, entity.NewResponseError(http.StatusMethodNotAllowed, "method_not_allowed", nil).
			WithHeader("Allow", strings.Join(methods, ", "))
	}
	return nil, entity.NewResponseError(http.StatusNotFound, "not_found", nil)
}
