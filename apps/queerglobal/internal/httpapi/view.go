package httpapi

import (
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/resource"
)

// timeLayout writes RFC 3339 UTC with millisecond precision.
const timeLayout = "2006-01-02T15:04:05.000Z07:00"

// ResourceView is the JSON representation of a resource in responses.
type ResourceView struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Kind        string `json:"kind"`
	Location    string `json:"location,omitempty"`
	Link        string `json:"link,omitempty"`
	Description string `json:"description,omitempty"`
	Status      string `json:"status"`
	CreatedAt   string `json:"createdAt"`
	UpdatedAt   string `json:"updatedAt"`
}

// ListView is the JSON representation of a listing.
type ListView struct {
	Items []ResourceView `json:"items"`
	Total int            `json:"total"`
}

// NewResourceView renders a resource.
func NewResourceView(item *resource.Resource) ResourceView {
	submission := item.Submission()
	return ResourceView{
		ID:          item.ID().String(),
		Title:       submission.Title(),
		Kind:        submission.Kind().String(),
		Location:    submission.Location(),
		Link:        submission.Link(),
		Description: submission.Description(),
		Status:      item.Status().String(),
		CreatedAt:   item.CreatedAt().UTC().Format(timeLayout),
		UpdatedAt:   item.UpdatedAt().UTC().Format(timeLayout),
	}
}

// NewListView renders a listing.
func NewListView(listing resource.Listing) ListView {
	items := make([]ResourceView, 0, len(listing.Items))
	for _, item := range listing.Items {
		items = append(items, NewResourceView(item))
	}
	return ListView{Items: items, Total: listing.Total}
}

// submissionBody is the JSON a member posts. Unknown fields are refused when
// decoding, so the body cannot set id, status or timestamps.
type submissionBody struct {
	Title       string `json:"title"`
	Kind        string `json:"kind"`
	Location    string `json:"location"`
	Link        string `json:"link"`
	Description string `json:"description"`
}
