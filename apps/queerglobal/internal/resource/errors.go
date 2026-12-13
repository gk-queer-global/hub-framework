package resource

import (
	"errors"
	"strings"
)

var (
	// ErrNotFound means no resource has the id, or the caller may not see it.
	ErrNotFound = errors.New("resource not found")
	// ErrNotPending means a moderation decision was asked for a resource
	// that was already approved or rejected.
	ErrNotPending = errors.New("resource is not pending")
	// ErrInvalid is matched (errors.Is) by every *ValidationError.
	ErrInvalid = errors.New("invalid resource")
	// ErrConcurrentUpdate means the resource changed between load and save.
	ErrConcurrentUpdate = errors.New("resource was changed concurrently")
)

// FieldError is one invalid field.
type FieldError struct {
	Field   string `json:"path"`
	Message string `json:"message"`
}

// ValidationError lists every invalid field of a submission or query.
type ValidationError struct {
	Fields []FieldError
}

// Error implements error.
func (e *ValidationError) Error() string {
	parts := make([]string, 0, len(e.Fields))
	for _, field := range e.Fields {
		parts = append(parts, field.Field+": "+field.Message)
	}
	return "invalid resource: " + strings.Join(parts, "; ")
}

// Is makes errors.Is(err, ErrInvalid) true.
func (e *ValidationError) Is(target error) bool { return target == ErrInvalid }

// ErrorDetails exposes the field errors to the HTTP layer as client-safe
// details.
func (e *ValidationError) ErrorDetails() any { return e.Fields }

// validationBuilder collects field errors.
type validationBuilder struct{ fields []FieldError }

func (b *validationBuilder) add(field, message string) {
	b.fields = append(b.fields, FieldError{Field: field, Message: message})
}

func (b *validationBuilder) err() error {
	if len(b.fields) == 0 {
		return nil
	}
	return &ValidationError{Fields: b.fields}
}
