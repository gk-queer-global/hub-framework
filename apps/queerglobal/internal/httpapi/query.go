package httpapi

import (
	"net/url"
	"strconv"

	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/resource"
)

// MaxPageSize caps the optional limit parameter.
const MaxPageSize = 100

// ParseListQuery turns list query parameters into criteria:
//
//	status  pending | approved | rejected (default approved)
//	kind    one of resource.Kinds (default any)
//	q       words that must all appear in the title or description
//	limit   1..MaxPageSize (default: all)
//	offset  0.. (default 0)
//
// Unknown parameters are ignored. Bad values give a *resource.ValidationError.
func ParseListQuery(values url.Values) (resource.Criteria, error) {
	problems := []resource.FieldError{}
	status := resource.StatusApproved
	if raw := values.Get("status"); raw != "" {
		parsed, err := resource.ParseStatus(raw)
		if err != nil {
			problems = append(problems, resource.FieldError{Field: "status", Message: "status must be pending, approved or rejected"})
		}
		status = parsed
	}
	var kind resource.Kind
	if raw := values.Get("kind"); raw != "" {
		parsed, err := resource.ParseKind(raw)
		if err != nil {
			problems = append(problems, resource.FieldError{Field: "kind", Message: "unknown kind"})
		}
		kind = parsed
	}
	limit, limitOK := intParam(values, "limit", 1, MaxPageSize)
	if !limitOK {
		problems = append(problems, resource.FieldError{Field: "limit", Message: "limit must be a whole number from 1 to " + strconv.Itoa(MaxPageSize)})
	}
	offset, offsetOK := intParam(values, "offset", 0, int(^uint(0)>>1))
	if !offsetOK {
		problems = append(problems, resource.FieldError{Field: "offset", Message: "offset must be a whole number, 0 or more"})
	}
	if len(problems) > 0 {
		return resource.Criteria{}, &resource.ValidationError{Fields: problems}
	}
	return resource.NewCriteria(status, kind, values.Get("q")).WithPage(limit, offset), nil
}

// intParam reads an optional integer in [min, max]; absent means 0.
func intParam(values url.Values, name string, min, max int) (int, bool) {
	raw := values.Get(name)
	if raw == "" {
		return 0, true
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value < min || value > max {
		return 0, false
	}
	return value, true
}
