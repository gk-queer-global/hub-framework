package resource

import "context"

// Listing is one page of resources, newest first, and the number of matches.
type Listing struct {
	Items []*Resource
	Total int
}

// Repository is the storage port for resources.
type Repository interface {
	// Add stores a new resource.
	Add(ctx context.Context, resource *Resource) error
	// Get returns the resource with id, or ErrNotFound.
	Get(ctx context.Context, id ID) (*Resource, error)
	// Save stores changes to a resource loaded with Get. It returns
	// ErrConcurrentUpdate when the resource changed since it was loaded.
	Save(ctx context.Context, resource *Resource) (*Resource, error)
	// Search returns resources matching criteria, newest submission first.
	Search(ctx context.Context, criteria Criteria) (Listing, error)
}
