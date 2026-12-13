// Package store adapts the hub's document store to the resource.Repository
// port. It owns the stored JSON shape of a resource and the text that search
// matches against.
package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/QueerGlobal/hub-framework/adapter/repository/document"
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/resource"
)

// CollectionName is the document collection resources live in.
const CollectionName = "resources"

// IndexedFields are the stored fields listings filter on.
var IndexedFields = []string{"status", "kind"}

// timeLayout stores times as RFC 3339 UTC with millisecond precision.
const timeLayout = "2006-01-02T15:04:05.000Z07:00"

// record is the stored JSON form of a resource.
type record struct {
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

// Repository implements resource.Repository on a document.Collection.
type Repository struct {
	collection document.Collection
}

var _ resource.Repository = (*Repository)(nil)

// NewRepository returns a repository storing resources in collection.
func NewRepository(collection document.Collection) *Repository {
	return &Repository{collection: collection}
}

// Add implements resource.Repository.
func (r *Repository) Add(ctx context.Context, item *resource.Resource) error {
	doc, err := toDocument(item)
	if err != nil {
		return err
	}
	if _, err := r.collection.Insert(ctx, doc); err != nil {
		return fmt.Errorf("store resource %s: %w", item.ID(), err)
	}
	return nil
}

// Get implements resource.Repository.
func (r *Repository) Get(ctx context.Context, id resource.ID) (*resource.Resource, error) {
	doc, err := r.collection.Get(ctx, id.String())
	if errors.Is(err, document.ErrNotFound) {
		return nil, fmt.Errorf("load resource %s: %w", id, resource.ErrNotFound)
	}
	if err != nil {
		return nil, fmt.Errorf("load resource %s: %w", id, err)
	}
	return fromDocument(doc)
}

// Save implements resource.Repository.
func (r *Repository) Save(ctx context.Context, item *resource.Resource) (*resource.Resource, error) {
	doc, err := toDocument(item)
	if err != nil {
		return nil, err
	}
	stored, err := r.collection.Replace(ctx, doc)
	switch {
	case errors.Is(err, document.ErrVersionConflict):
		return nil, fmt.Errorf("save resource %s: %w", item.ID(), resource.ErrConcurrentUpdate)
	case errors.Is(err, document.ErrNotFound):
		return nil, fmt.Errorf("save resource %s: %w", item.ID(), resource.ErrNotFound)
	case err != nil:
		return nil, fmt.Errorf("save resource %s: %w", item.ID(), err)
	}
	return fromDocument(stored)
}

// Search implements resource.Repository.
func (r *Repository) Search(ctx context.Context, criteria resource.Criteria) (resource.Listing, error) {
	query := document.Query{
		Filters: []document.Filter{{Field: "status", Value: criteria.Status().String()}},
		Words:   criteria.Words(),
		Limit:   criteria.Limit(),
		Offset:  criteria.Offset(),
	}
	if criteria.Kind() != "" {
		query.Filters = append(query.Filters, document.Filter{Field: "kind", Value: criteria.Kind().String()})
	}
	page, err := r.collection.Find(ctx, query)
	if err != nil {
		return resource.Listing{}, fmt.Errorf("search resources: %w", err)
	}
	listing := resource.Listing{Total: page.Total, Items: make([]*resource.Resource, 0, len(page.Documents))}
	for _, doc := range page.Documents {
		item, err := fromDocument(doc)
		if err != nil {
			return resource.Listing{}, err
		}
		listing.Items = append(listing.Items, item)
	}
	return listing, nil
}

func toDocument(item *resource.Resource) (document.Document, error) {
	snapshot := item.Snapshot()
	data, err := json.Marshal(record{
		ID:          snapshot.ID.String(),
		Title:       snapshot.Title,
		Kind:        snapshot.Kind.String(),
		Location:    snapshot.Location,
		Link:        snapshot.Link,
		Description: snapshot.Description,
		Status:      snapshot.Status.String(),
		CreatedAt:   snapshot.CreatedAt.UTC().Format(timeLayout),
		UpdatedAt:   snapshot.UpdatedAt.UTC().Format(timeLayout),
	})
	if err != nil {
		return document.Document{}, fmt.Errorf("encode resource %s: %w", snapshot.ID, err)
	}
	return document.Document{
		ID:      snapshot.ID.String(),
		Version: snapshot.Version,
		Data:    data,
		// Search covers the title and the description; words never span
		// the line break because they contain no white space.
		SearchText: snapshot.Title + "\n" + snapshot.Description,
	}, nil
}

func fromDocument(doc document.Document) (*resource.Resource, error) {
	var stored record
	if err := json.Unmarshal(doc.Data, &stored); err != nil {
		return nil, fmt.Errorf("decode resource %s: %w", doc.ID, err)
	}
	createdAt, err := time.Parse(time.RFC3339Nano, stored.CreatedAt)
	if err != nil {
		return nil, fmt.Errorf("decode resource %s createdAt: %w", doc.ID, err)
	}
	updatedAt, err := time.Parse(time.RFC3339Nano, stored.UpdatedAt)
	if err != nil {
		return nil, fmt.Errorf("decode resource %s updatedAt: %w", doc.ID, err)
	}
	item, err := resource.Restore(resource.Snapshot{
		ID:          resource.ID(stored.ID),
		Title:       stored.Title,
		Kind:        resource.Kind(stored.Kind),
		Location:    stored.Location,
		Link:        stored.Link,
		Description: stored.Description,
		Status:      resource.Status(stored.Status),
		CreatedAt:   createdAt,
		UpdatedAt:   updatedAt,
		Version:     doc.Version,
	})
	if err != nil {
		return nil, fmt.Errorf("decode resource %s: %w", doc.ID, err)
	}
	return item, nil
}
