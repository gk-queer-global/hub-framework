package httpapi

import (
	"errors"
	"net/url"
	"testing"

	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/resource"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestParseListQueryDefaults(t *testing.T) {
	criteria, err := ParseListQuery(url.Values{})
	require.NoError(t, err)
	assert.Equal(t, resource.StatusApproved, criteria.Status())
	assert.Equal(t, resource.Kind(""), criteria.Kind())
	assert.Empty(t, criteria.Words())
	assert.Zero(t, criteria.Limit())
	assert.Zero(t, criteria.Offset())
}

func TestParseListQueryReadsEveryParameter(t *testing.T) {
	values, _ := url.ParseQuery("status=pending&kind=housing&q=YOUTH%20shelter&limit=10&offset=5&unknown=x")
	criteria, err := ParseListQuery(values)
	require.NoError(t, err)
	assert.Equal(t, resource.StatusPending, criteria.Status())
	assert.Equal(t, resource.KindHousing, criteria.Kind())
	assert.Equal(t, []string{"YOUTH", "shelter"}, criteria.Words())
	assert.Equal(t, 10, criteria.Limit())
	assert.Equal(t, 5, criteria.Offset())
}

func TestParseListQueryRejectsBadValues(t *testing.T) {
	values, _ := url.ParseQuery("status=deleted&kind=spaceship&limit=0&offset=-1")
	_, err := ParseListQuery(values)
	require.ErrorIs(t, err, resource.ErrInvalid)
	var validation *resource.ValidationError
	require.True(t, errors.As(err, &validation))
	fields := []string{}
	for _, f := range validation.Fields {
		fields = append(fields, f.Field)
	}
	assert.Equal(t, []string{"status", "kind", "limit", "offset"}, fields)

	_, err = ParseListQuery(url.Values{"limit": {"101"}})
	assert.ErrorIs(t, err, resource.ErrInvalid)
	_, err = ParseListQuery(url.Values{"limit": {"ten"}})
	assert.ErrorIs(t, err, resource.ErrInvalid)
}
