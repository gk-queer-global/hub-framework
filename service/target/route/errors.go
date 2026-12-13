package route

import (
	"errors"

	"github.com/QueerGlobal/hub-framework/core/entity"
)

// DetailedError is implemented by errors that carry client-safe details, such
// as a list of field validation problems. The mapper copies them into the
// "details" member of the error body.
type DetailedError interface {
	error
	ErrorDetails() any
}

// errorRule maps errors matching target (by errors.Is) to a status and code.
type errorRule struct {
	target error
	status int
	code   string
}

// ErrorMapper translates domain errors into client responses through an
// ordered table of rules, so handlers return domain errors and never decide
// HTTP status codes themselves. The first matching rule wins; errors no rule
// matches are returned unchanged (and answered 500 by the hub).
type ErrorMapper struct {
	rules []errorRule
}

// NewErrorMapper returns an empty mapper.
func NewErrorMapper() *ErrorMapper { return &ErrorMapper{} }

// On adds a rule mapping errors that match target (errors.Is) to status and
// code. It returns the mapper so rules can be chained.
func (m *ErrorMapper) On(target error, status int, code string) *ErrorMapper {
	m.rules = append(m.rules, errorRule{target: target, status: status, code: code})
	return m
}

// Map returns a ResponseError for err when a rule matches, or err unchanged.
// A ResponseError passes straight through.
func (m *ErrorMapper) Map(err error) error {
	if err == nil {
		return nil
	}
	if _, ok := entity.AsResponseError(err); ok {
		return err
	}
	for _, rule := range m.rules {
		if !errors.Is(err, rule.target) {
			continue
		}
		var details any
		var detailed DetailedError
		if errors.As(err, &detailed) {
			details = detailed.ErrorDetails()
		}
		return entity.NewResponseError(rule.status, rule.code, details).WithCause(err)
	}
	return err
}
