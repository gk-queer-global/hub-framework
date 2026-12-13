package middleware

import (
	"net/http"
)

// BodyLimit refuses request bodies larger than limit bytes. A declared
// Content-Length over the limit is answered 413 with a JSON error before the
// hub reads anything; an undeclared (chunked) body is cut off at the limit so
// it can never exhaust memory.
func BodyLimit(limit int64, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.ContentLength > limit {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusRequestEntityTooLarge)
			_, _ = w.Write([]byte(`{"error":"body_too_large"}`))
			return
		}
		if r.Body != nil {
			r.Body = http.MaxBytesReader(w, r.Body, limit)
		}
		next.ServeHTTP(w, r)
	})
}
