// Package middleware holds reusable net/http middleware for hub applications:
// cross-origin access (CORS) and request body limits.
package middleware

import (
	"net/http"
	"strconv"
	"strings"
	"time"
)

// CORSConfig says which browser origins may call the hub and how.
type CORSConfig struct {
	// AllowedOrigins are exact origins such as "http://localhost:3000".
	// "*" allows any origin (credentials are never allowed with "*").
	AllowedOrigins []string
	// AllowedMethods defaults to GET, POST, PUT, PATCH, DELETE, OPTIONS.
	AllowedMethods []string
	// AllowedHeaders defaults to Authorization, Content-Type.
	AllowedHeaders []string
	// MaxAge is how long browsers may cache a preflight answer; default 10m.
	MaxAge time.Duration
}

// CORS answers preflight requests and adds Access-Control-* headers to
// responses for allowed origins. Requests from other origins pass through
// untouched (the browser then blocks the response), and same-origin or
// non-browser requests are unaffected.
type CORS struct {
	origins   map[string]struct{}
	anyOrigin bool
	methods   string
	headers   string
	maxAge    string
}

// NewCORS builds the middleware from config.
func NewCORS(config CORSConfig) *CORS {
	cors := &CORS{origins: map[string]struct{}{}}
	for _, origin := range config.AllowedOrigins {
		origin = strings.TrimRight(strings.TrimSpace(origin), "/")
		if origin == "" {
			continue
		}
		if origin == "*" {
			cors.anyOrigin = true
			continue
		}
		cors.origins[origin] = struct{}{}
	}
	methods := config.AllowedMethods
	if len(methods) == 0 {
		methods = []string{http.MethodGet, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodOptions}
	}
	headers := config.AllowedHeaders
	if len(headers) == 0 {
		headers = []string{"Authorization", "Content-Type"}
	}
	maxAge := config.MaxAge
	if maxAge == 0 {
		maxAge = 10 * time.Minute
	}
	cors.methods = strings.Join(methods, ", ")
	cors.headers = strings.Join(headers, ", ")
	cors.maxAge = strconv.Itoa(int(maxAge.Seconds()))
	return cors
}

// Allows reports whether origin may call the hub.
func (c *CORS) Allows(origin string) bool {
	if origin == "" {
		return false
	}
	if c.anyOrigin {
		return true
	}
	_, ok := c.origins[origin]
	return ok
}

// Wrap returns next with CORS handling in front of it.
func (c *CORS) Wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		w.Header().Add("Vary", "Origin")
		allowed := c.Allows(origin)
		if allowed {
			if c.anyOrigin {
				w.Header().Set("Access-Control-Allow-Origin", "*")
			} else {
				w.Header().Set("Access-Control-Allow-Origin", origin)
			}
		}
		isPreflight := r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != ""
		if !isPreflight {
			next.ServeHTTP(w, r)
			return
		}
		if allowed {
			w.Header().Set("Access-Control-Allow-Methods", c.methods)
			w.Header().Set("Access-Control-Allow-Headers", c.headers)
			w.Header().Set("Access-Control-Max-Age", c.maxAge)
		}
		w.WriteHeader(http.StatusNoContent)
	})
}
