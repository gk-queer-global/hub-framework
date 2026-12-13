package resource

import "fmt"

// Status is where a resource is in moderation.
type Status string

const (
	// StatusPending is every new submission's status: hidden from the public.
	StatusPending Status = "pending"
	// StatusApproved resources are listed publicly.
	StatusApproved Status = "approved"
	// StatusRejected resources stay hidden.
	StatusRejected Status = "rejected"
)

// ParseStatus returns the Status named by text, or an error.
func ParseStatus(text string) (Status, error) {
	switch Status(text) {
	case StatusPending, StatusApproved, StatusRejected:
		return Status(text), nil
	default:
		return "", fmt.Errorf("unknown status %q", text)
	}
}

// IsPublic reports whether resources with this status are visible to anyone.
func (s Status) IsPublic() bool { return s == StatusApproved }

// String implements fmt.Stringer.
func (s Status) String() string { return string(s) }
