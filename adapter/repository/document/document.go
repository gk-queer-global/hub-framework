// Package document defines a small document-store port the hub's targets can
// persist aggregates through: JSON documents with a server-assigned sequence
// (insertion order), an optimistic-concurrency version, equality filters on
// top-level fields and case-insensitive word search. Adapters (such as
// sqlitestore) implement Collection.
package document

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
)

var (
	// ErrNotFound is returned when no document has the requested id.
	ErrNotFound = errors.New("document not found")
	// ErrVersionConflict is returned when a replace names a version that is
	// no longer current: someone else changed the document first.
	ErrVersionConflict = errors.New("document version conflict")
	// ErrDuplicateID is returned when an insert reuses an existing id.
	ErrDuplicateID = errors.New("document id already exists")
	// ErrInvalidQuery is returned for a malformed query or name.
	ErrInvalidQuery = errors.New("invalid document query")
)

// Document is one stored JSON document.
type Document struct {
	ID         string          // caller-assigned unique id
	Seq        int64           // store-assigned, increases with every insert
	Version    int64           // store-assigned, starts at 1, +1 on each replace
	Data       json.RawMessage // the document body (a JSON object)
	SearchText string          // text matched by Query.Words; compared case-insensitively
}

// Filter keeps documents whose top-level string field equals Value.
type Filter struct {
	Field string
	Value string
}

// Query selects documents. Results are always newest first (highest Seq).
type Query struct {
	Filters []Filter // all must hold
	Words   []string // every word must occur in SearchText, ignoring case
	Limit   int      // 0 means no limit
	Offset  int
}

// Page is one page of query results.
type Page struct {
	Documents []Document
	Total     int // matches before Limit and Offset
}

// Collection stores documents of one kind.
type Collection interface {
	// Insert stores a new document and returns it with Seq and Version set.
	Insert(ctx context.Context, doc Document) (Document, error)
	// Get returns the document with id, or ErrNotFound.
	Get(ctx context.Context, id string) (Document, error)
	// Replace overwrites Data and SearchText of the document with doc.ID if
	// its stored version equals doc.Version, and returns it with the new
	// version. It returns ErrNotFound or ErrVersionConflict otherwise.
	Replace(ctx context.Context, doc Document) (Document, error)
	// Find returns the documents matching query, newest first.
	Find(ctx context.Context, query Query) (Page, error)
}

var identifier = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,62}$`)

// ValidateName checks a collection or field name: letters, digits and
// underscores, not starting with a digit. Names end up in SQL and JSON paths,
// so adapters must call this before using one.
func ValidateName(name string) error {
	if !identifier.MatchString(name) {
		return fmt.Errorf("%w: name %q must be letters, digits or _ and not start with a digit", ErrInvalidQuery, name)
	}
	return nil
}

// Validate checks the query's field names and paging values.
func (q Query) Validate() error {
	for _, filter := range q.Filters {
		if err := ValidateName(filter.Field); err != nil {
			return err
		}
	}
	if q.Limit < 0 || q.Offset < 0 {
		return fmt.Errorf("%w: limit and offset must not be negative", ErrInvalidQuery)
	}
	return nil
}
