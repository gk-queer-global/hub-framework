package store

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"
	"time"

	"github.com/QueerGlobal/hub-framework/adapter/repository/document"
	"github.com/QueerGlobal/hub-framework/adapter/repository/document/sqlitestore"
	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/resource"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var t0 = time.Date(2026, 12, 12, 10, 0, 0, 123456789, time.UTC)

func newRepository(t *testing.T) (*Repository, *sqlitestore.Collection) {
	t.Helper()
	ctx := context.Background()
	db, err := sqlitestore.Open(ctx, filepath.Join(t.TempDir(), "qg.db"), sqlitestore.Options{})
	require.NoError(t, err)
	t.Cleanup(func() { _ = db.Close() })
	collection, err := db.Collection(ctx, CollectionName, sqlitestore.CollectionOptions{IndexedFields: IndexedFields})
	require.NoError(t, err)
	return NewRepository(collection), collection
}

func newResource(t *testing.T, id, title string, kind resource.Kind, description string) *resource.Resource {
	t.Helper()
	submission, err := resource.NewSubmission(resource.SubmissionInput{Title: title, Kind: string(kind), Description: description, Link: "https://example.org", Location: "Albany"})
	require.NoError(t, err)
	return resource.New(resource.ID(id), submission, t0)
}

func titles(listing resource.Listing) []string {
	out := []string{}
	for _, item := range listing.Items {
		out = append(out, item.Submission().Title())
	}
	return out
}

func TestAddGetRoundTrip(t *testing.T) {
	repo, _ := newRepository(t)
	ctx := context.Background()
	original := newResource(t, "a", "Clinic", resource.KindMedical, "Walk-in")
	require.NoError(t, repo.Add(ctx, original))

	loaded, err := repo.Get(ctx, "a")
	require.NoError(t, err)
	want := original.Snapshot()
	want.CreatedAt = want.CreatedAt.Truncate(time.Millisecond)
	want.UpdatedAt = want.UpdatedAt.Truncate(time.Millisecond)
	want.Version = 1
	assert.Equal(t, want, loaded.Snapshot())
}

func TestGetUnknownIsNotFound(t *testing.T) {
	repo, _ := newRepository(t)
	_, err := repo.Get(context.Background(), "missing")
	assert.ErrorIs(t, err, resource.ErrNotFound)
}

func TestAddDuplicateFails(t *testing.T) {
	repo, _ := newRepository(t)
	ctx := context.Background()
	require.NoError(t, repo.Add(ctx, newResource(t, "a", "Clinic", resource.KindMedical, "")))
	err := repo.Add(ctx, newResource(t, "a", "Clinic", resource.KindMedical, ""))
	assert.ErrorIs(t, err, document.ErrDuplicateID)
}

func TestSaveUsesOptimisticConcurrency(t *testing.T) {
	repo, _ := newRepository(t)
	ctx := context.Background()
	require.NoError(t, repo.Add(ctx, newResource(t, "a", "Clinic", resource.KindMedical, "")))

	first, err := repo.Get(ctx, "a")
	require.NoError(t, err)
	second, err := repo.Get(ctx, "a")
	require.NoError(t, err)

	require.NoError(t, first.Approve(t0.Add(time.Minute)))
	saved, err := repo.Save(ctx, first)
	require.NoError(t, err)
	assert.Equal(t, int64(2), saved.Version())
	assert.Equal(t, resource.StatusApproved, saved.Status())

	require.NoError(t, second.Reject(t0.Add(time.Minute)))
	_, err = repo.Save(ctx, second)
	assert.ErrorIs(t, err, resource.ErrConcurrentUpdate)

	ghost := newResource(t, "ghost", "Ghost", resource.KindEvent, "")
	_, err = repo.Save(ctx, ghost)
	assert.ErrorIs(t, err, resource.ErrNotFound)
}

func TestSearchFiltersAndOrders(t *testing.T) {
	repo, _ := newRepository(t)
	ctx := context.Background()
	add := func(id, title string, kind resource.Kind, description string, approve bool) {
		item := newResource(t, id, title, kind, description)
		if approve {
			require.NoError(t, item.Approve(t0))
		}
		require.NoError(t, repo.Add(ctx, item))
	}
	add("1", "Shelter beds", resource.KindHousing, "Emergency youth housing", true)
	add("2", "Name change fund", resource.KindFinancial, "Grants for court fees", true)
	add("3", "Youth drop-in", resource.KindCommunity, "", false)
	add("4", "Rent help", resource.KindFinancial, "For YOUTH", true)

	listing, err := repo.Search(ctx, resource.NewCriteria(resource.StatusApproved, "", ""))
	require.NoError(t, err)
	assert.Equal(t, []string{"Rent help", "Name change fund", "Shelter beds"}, titles(listing))
	assert.Equal(t, 3, listing.Total)

	listing, err = repo.Search(ctx, resource.NewCriteria(resource.StatusApproved, "", "youth"))
	require.NoError(t, err)
	assert.Equal(t, []string{"Rent help", "Shelter beds"}, titles(listing), "title or description, any case")

	listing, err = repo.Search(ctx, resource.NewCriteria(resource.StatusApproved, resource.KindFinancial, "youth"))
	require.NoError(t, err)
	assert.Equal(t, []string{"Rent help"}, titles(listing))

	listing, err = repo.Search(ctx, resource.NewCriteria(resource.StatusApproved, "", "shelter grants"))
	require.NoError(t, err)
	assert.Empty(t, listing.Items, "every word must match one resource")

	listing, err = repo.Search(ctx, resource.NewCriteria(resource.StatusPending, "", ""))
	require.NoError(t, err)
	assert.Equal(t, []string{"Youth drop-in"}, titles(listing))

	listing, err = repo.Search(ctx, resource.NewCriteria(resource.StatusApproved, "", "").WithPage(1, 1))
	require.NoError(t, err)
	assert.Equal(t, []string{"Name change fund"}, titles(listing))
	assert.Equal(t, 3, listing.Total)
}

func TestCorruptStoredDataIsReported(t *testing.T) {
	repo, collection := newRepository(t)
	ctx := context.Background()
	write := func(id string, fields map[string]string) {
		data, _ := json.Marshal(fields)
		_, err := collection.Insert(ctx, document.Document{ID: id, Data: data})
		require.NoError(t, err)
	}
	write("bad-time", map[string]string{"id": "bad-time", "title": "Valid", "kind": "event", "status": "approved", "createdAt": "yesterday", "updatedAt": "2026-01-01T00:00:00Z"})
	write("bad-updated", map[string]string{"id": "bad-updated", "title": "Valid", "kind": "event", "status": "approved", "createdAt": "2026-01-01T00:00:00Z", "updatedAt": "never"})
	write("bad-kind", map[string]string{"id": "bad-kind", "title": "Valid", "kind": "spaceship", "status": "approved", "createdAt": "2026-01-01T00:00:00Z", "updatedAt": "2026-01-01T00:00:00Z"})
	_, err := collection.Insert(ctx, document.Document{ID: "not-object", Data: json.RawMessage(`[1]`)})
	require.NoError(t, err)

	for _, id := range []resource.ID{"bad-time", "bad-updated", "bad-kind", "not-object"} {
		_, err := repo.Get(ctx, id)
		assert.Error(t, err, id)
	}
	_, err = repo.Search(ctx, resource.NewCriteria(resource.StatusApproved, "", ""))
	assert.Error(t, err)
}
