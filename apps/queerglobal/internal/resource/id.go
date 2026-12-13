package resource

import (
	"fmt"

	"github.com/google/uuid"
)

// ID identifies a resource. It is a UUID in canonical text form.
type ID string

// NewRandomID returns a new random (version 4) ID.
func NewRandomID() ID { return ID(uuid.NewString()) }

// ParseID validates text as a UUID and returns it in canonical form.
func ParseID(text string) (ID, error) {
	parsed, err := uuid.Parse(text)
	if err != nil {
		return "", fmt.Errorf("resource id %q: %w", text, ErrNotFound)
	}
	return ID(parsed.String()), nil
}

// String implements fmt.Stringer.
func (id ID) String() string { return string(id) }
