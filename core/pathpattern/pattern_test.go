package pathpattern

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestMatchLiteralAndPlaceholders(t *testing.T) {
	pattern := MustParse("/api/resource/{id}/approve")

	params, ok := pattern.Match("/api/resource/abc-123/approve")
	require.True(t, ok)
	assert.Equal(t, Params{"id": "abc-123"}, params)

	_, ok = pattern.Match("/api/resource/abc-123/reject")
	assert.False(t, ok)
	_, ok = pattern.Match("/api/resource/abc-123")
	assert.False(t, ok)
	_, ok = pattern.Match("/api/resource//approve")
	assert.False(t, ok, "empty segment must not fill a placeholder")
}

func TestMatchIgnoresTrailingSlashAndDecodes(t *testing.T) {
	pattern := MustParse("/api/resource/")
	_, ok := pattern.Match("/api/resource")
	assert.True(t, ok)

	params, ok := MustParse("/files/{name}").Match("/files/a%20b")
	require.True(t, ok)
	assert.Equal(t, "a b", params["name"])

	_, ok = MustParse("/files/{name}").Match("/files/%zz")
	assert.False(t, ok, "undecodable segment does not match")
}

func TestRootPattern(t *testing.T) {
	_, ok := MustParse("/").Match("/")
	assert.True(t, ok)
	_, ok = MustParse("/").Match("/x")
	assert.False(t, ok)
}

func TestParseRejectsBadTemplates(t *testing.T) {
	for _, template := range []string{"api", "/a/{}", "/a/{id}/{id}", "/a/x{id}", "/a/{i{d}"} {
		_, err := Parse(template)
		assert.Error(t, err, template)
	}
	assert.Panics(t, func() { MustParse("nope") })
	assert.Equal(t, "/a/{id}", MustParse("/a/{id}").String())
}
