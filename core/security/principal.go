// Package security holds the identity types that the hub's authentication
// tasks produce and that targets authorise against.
package security

import (
	"github.com/QueerGlobal/hub-framework/core/entity"
)

// Role names a permission set a principal holds, such as "admin".
type Role string

// Principal is who a request acts for. The zero value is the anonymous
// principal: no subject and no roles.
type Principal struct {
	Subject string
	roles   map[Role]struct{}
}

// Anonymous is the principal of a request that presented no valid credentials.
var Anonymous = Principal{}

// NewPrincipal returns a principal with the given subject and roles.
func NewPrincipal(subject string, roles ...Role) Principal {
	set := make(map[Role]struct{}, len(roles))
	for _, role := range roles {
		set[role] = struct{}{}
	}
	return Principal{Subject: subject, roles: set}
}

// IsAnonymous reports whether the principal presented no valid credentials.
func (p Principal) IsAnonymous() bool { return p.Subject == "" && len(p.roles) == 0 }

// HasRole reports whether the principal holds role.
func (p Principal) HasRole(role Role) bool {
	_, ok := p.roles[role]
	return ok
}

// principalKey is the attribute key under which the principal is stored.
const principalKey = "security.principal"

// WithPrincipal stores principal on request. It returns false when the
// request cannot carry attributes.
func WithPrincipal(request entity.ServiceRequest, principal Principal) bool {
	carrier, ok := request.(entity.AttributeCarrier)
	if !ok {
		return false
	}
	carrier.SetAttribute(principalKey, principal)
	return true
}

// PrincipalFrom returns the principal stored on request, or Anonymous when no
// authentication task ran.
func PrincipalFrom(request entity.ServiceRequest) Principal {
	carrier, ok := request.(entity.AttributeCarrier)
	if !ok {
		return Anonymous
	}
	value, ok := carrier.Attribute(principalKey)
	if !ok {
		return Anonymous
	}
	principal, ok := value.(Principal)
	if !ok {
		return Anonymous
	}
	return principal
}
