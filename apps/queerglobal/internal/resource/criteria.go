package resource

import "strings"

// Criteria selects resources for a listing: one status, an optional kind and
// words that must all appear in the title or description (ignoring case).
type Criteria struct {
	status Status
	kind   Kind // empty means any kind
	words  []string
	limit  int // 0 means no limit
	offset int
}

// NewCriteria builds criteria. text is split into words on white space.
func NewCriteria(status Status, kind Kind, text string) Criteria {
	return Criteria{status: status, kind: kind, words: strings.Fields(text)}
}

// WithPage returns a copy limited to limit results after skipping offset.
func (c Criteria) WithPage(limit, offset int) Criteria {
	c.limit = limit
	c.offset = offset
	return c
}

// Status returns the status to list.
func (c Criteria) Status() Status { return c.status }

// Kind returns the kind to list, or "" for any.
func (c Criteria) Kind() Kind { return c.kind }

// Words returns the search words.
func (c Criteria) Words() []string { return append([]string(nil), c.words...) }

// Limit returns the page size, 0 for all.
func (c Criteria) Limit() int { return c.limit }

// Offset returns how many matches to skip.
func (c Criteria) Offset() int { return c.offset }

// IsPublic reports whether the criteria only reach public resources.
func (c Criteria) IsPublic() bool { return c.status.IsPublic() }
