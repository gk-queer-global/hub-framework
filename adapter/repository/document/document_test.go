package document

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestValidateName(t *testing.T) {
	for _, ok := range []string{"status", "_x", "kind2", "A_b"} {
		assert.NoError(t, ValidateName(ok), ok)
	}
	for _, bad := range []string{"", "2x", "a-b", "a.b", "a b", "a'--"} {
		assert.ErrorIs(t, ValidateName(bad), ErrInvalidQuery, bad)
	}
}

func TestQueryValidate(t *testing.T) {
	assert.NoError(t, Query{Filters: []Filter{{Field: "status", Value: "x"}}, Limit: 5}.Validate())
	assert.ErrorIs(t, Query{Filters: []Filter{{Field: "x y"}}}.Validate(), ErrInvalidQuery)
	assert.ErrorIs(t, Query{Limit: -1}.Validate(), ErrInvalidQuery)
}
