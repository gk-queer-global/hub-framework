// Package resource is the domain model of the QueerGlobal resource directory:
// a community resource that members submit and moderators approve or reject.
// It has no knowledge of HTTP, JSON or storage.
package resource

import "fmt"

// Kind is the category of a resource.
type Kind string

// The kinds a resource may have. Keep in step with resource.schema.json.
const (
	KindMedical   Kind = "medical"
	KindFinancial Kind = "financial"
	KindBusiness  Kind = "business"
	KindEvent     Kind = "event"
	KindLegal     Kind = "legal"
	KindHousing   Kind = "housing"
	KindCommunity Kind = "community"
)

var kinds = []Kind{KindMedical, KindFinancial, KindBusiness, KindEvent, KindLegal, KindHousing, KindCommunity}

// Kinds returns every valid kind, in display order.
func Kinds() []Kind { return append([]Kind(nil), kinds...) }

// ParseKind returns the Kind named by text, or an error for unknown kinds.
func ParseKind(text string) (Kind, error) {
	for _, kind := range kinds {
		if string(kind) == text {
			return kind, nil
		}
	}
	return "", fmt.Errorf("unknown kind %q", text)
}

// String implements fmt.Stringer.
func (k Kind) String() string { return string(k) }
