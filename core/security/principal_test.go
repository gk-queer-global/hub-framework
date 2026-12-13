package security

import (
	"net/url"
	"testing"

	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/stretchr/testify/assert"
)

// bareRequest is a ServiceRequest that cannot carry attributes.
type bareRequest struct{ entity.ServiceRequest }

func TestPrincipalRoles(t *testing.T) {
	admin := NewPrincipal("alex", "admin", "moderator")
	assert.True(t, admin.HasRole("admin"))
	assert.True(t, admin.HasRole("moderator"))
	assert.False(t, admin.HasRole("owner"))
	assert.False(t, admin.IsAnonymous())
	assert.True(t, Anonymous.IsAnonymous())
	assert.False(t, Anonymous.HasRole("admin"))
}

func TestPrincipalTravelsOnRequest(t *testing.T) {
	request := &entity.HTTPServiceRequest{URL: &url.URL{}}
	assert.True(t, PrincipalFrom(request).IsAnonymous(), "no auth task ran")

	assert.True(t, WithPrincipal(request, NewPrincipal("alex", "admin")))
	assert.True(t, PrincipalFrom(request).HasRole("admin"))

	request.SetAttribute(principalKey, "not a principal")
	assert.True(t, PrincipalFrom(request).IsAnonymous())
}

func TestPrincipalOnRequestWithoutAttributes(t *testing.T) {
	request := bareRequest{}
	assert.False(t, WithPrincipal(request, NewPrincipal("alex", "admin")))
	assert.True(t, PrincipalFrom(request).IsAnonymous())
}
