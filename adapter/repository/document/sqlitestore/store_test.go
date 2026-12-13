package sqlitestore

import (
	"context"
	"encoding/json"
	"fmt"
	"path/filepath"
	"sync"
	"testing"

	"github.com/QueerGlobal/hub-framework/adapter/repository/document"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func openStore(t *testing.T, path string) *Store {
	t.Helper()
	store, err := Open(context.Background(), path, Options{})
	require.NoError(t, err)
	t.Cleanup(func() { _ = store.Close() })
	return store
}

func newCollection(t *testing.T) *Collection {
	t.Helper()
	store := openStore(t, filepath.Join(t.TempDir(), "docs.db"))
	collection, err := store.Collection(context.Background(), "things", CollectionOptions{IndexedFields: []string{"status", "kind"}})
	require.NoError(t, err)
	return collection
}

func doc(id, status, kind, text string) document.Document {
	data, _ := json.Marshal(map[string]string{"status": status, "kind": kind})
	return document.Document{ID: id, Data: data, SearchText: text}
}

func ids(page document.Page) []string {
	out := make([]string, 0, len(page.Documents))
	for _, d := range page.Documents {
		out = append(out, d.ID)
	}
	return out
}

func TestInsertAndGet(t *testing.T) {
	ctx := context.Background()
	collection := newCollection(t)

	first, err := collection.Insert(ctx, doc("a", "pending", "x", "Hello"))
	require.NoError(t, err)
	second, err := collection.Insert(ctx, doc("b", "pending", "x", ""))
	require.NoError(t, err)

	assert.Equal(t, int64(1), first.Version)
	assert.Greater(t, second.Seq, first.Seq)
	assert.Equal(t, "hello", first.SearchText, "search text is stored lower-cased")

	got, err := collection.Get(ctx, "a")
	require.NoError(t, err)
	assert.JSONEq(t, `{"status":"pending","kind":"x"}`, string(got.Data))
}

func TestInsertErrors(t *testing.T) {
	ctx := context.Background()
	collection := newCollection(t)
	_, err := collection.Insert(ctx, doc("a", "pending", "x", ""))
	require.NoError(t, err)

	_, err = collection.Insert(ctx, doc("a", "pending", "x", ""))
	assert.ErrorIs(t, err, document.ErrDuplicateID)

	_, err = collection.Insert(ctx, doc("", "pending", "x", ""))
	assert.ErrorIs(t, err, document.ErrInvalidQuery)

	_, err = collection.Insert(ctx, document.Document{ID: "bad", Data: json.RawMessage("{not json")})
	assert.Error(t, err)
}

func TestGetUnknownIsNotFound(t *testing.T) {
	_, err := newCollection(t).Get(context.Background(), "missing")
	assert.ErrorIs(t, err, document.ErrNotFound)
}

func TestReplaceChecksVersion(t *testing.T) {
	ctx := context.Background()
	collection := newCollection(t)
	stored, err := collection.Insert(ctx, doc("a", "pending", "x", "old"))
	require.NoError(t, err)

	updated := doc("a", "approved", "x", "New")
	updated.Version = stored.Version
	replaced, err := collection.Replace(ctx, updated)
	require.NoError(t, err)
	assert.Equal(t, int64(2), replaced.Version)
	assert.Equal(t, stored.Seq, replaced.Seq, "replace keeps insertion order")
	assert.Equal(t, "new", replaced.SearchText)

	_, err = collection.Replace(ctx, updated) // still version 1
	assert.ErrorIs(t, err, document.ErrVersionConflict)

	missing := doc("zzz", "approved", "x", "")
	missing.Version = 1
	_, err = collection.Replace(ctx, missing)
	assert.ErrorIs(t, err, document.ErrNotFound)
}

func TestConcurrentReplacesOfOneVersionOnlyOneWins(t *testing.T) {
	ctx := context.Background()
	collection := newCollection(t)
	stored, err := collection.Insert(ctx, doc("a", "pending", "x", ""))
	require.NoError(t, err)

	const writers = 8
	var wg sync.WaitGroup
	results := make(chan error, writers)
	for i := 0; i < writers; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			update := doc("a", fmt.Sprintf("s%d", i), "x", "")
			update.Version = stored.Version
			_, err := collection.Replace(ctx, update)
			results <- err
		}(i)
	}
	wg.Wait()
	close(results)

	wins := 0
	for err := range results {
		if err == nil {
			wins++
			continue
		}
		assert.ErrorIs(t, err, document.ErrVersionConflict)
	}
	assert.Equal(t, 1, wins)
}

func TestFindFiltersSearchesAndOrdersNewestFirst(t *testing.T) {
	ctx := context.Background()
	collection := newCollection(t)
	for _, d := range []document.Document{
		doc("1", "approved", "housing", "Shelter beds\nEmergency YOUTH housing"),
		doc("2", "approved", "financial", "Name change fund\ngrants"),
		doc("3", "pending", "housing", "Youth shelter"),
		doc("4", "approved", "housing", "Ünïcode Straße youth"),
	} {
		_, err := collection.Insert(ctx, d)
		require.NoError(t, err)
	}

	page, err := collection.Find(ctx, document.Query{Filters: []document.Filter{{Field: "status", Value: "approved"}}})
	require.NoError(t, err)
	assert.Equal(t, []string{"4", "2", "1"}, ids(page))
	assert.Equal(t, 3, page.Total)

	page, err = collection.Find(ctx, document.Query{
		Filters: []document.Filter{{Field: "status", Value: "approved"}, {Field: "kind", Value: "housing"}},
		Words:   []string{"YOUTH", "  "},
	})
	require.NoError(t, err)
	assert.Equal(t, []string{"4", "1"}, ids(page))

	page, err = collection.Find(ctx, document.Query{Words: []string{"youth", "shelter"}})
	require.NoError(t, err)
	assert.Equal(t, []string{"3", "1"}, ids(page), "every word must match")

	page, err = collection.Find(ctx, document.Query{Words: []string{"STRASSE"}})
	require.NoError(t, err)
	assert.Empty(t, page.Documents)
	page, err = collection.Find(ctx, document.Query{Words: []string{"STRAßE", "ÜNÏCODE"}})
	require.NoError(t, err)
	assert.Equal(t, []string{"4"}, ids(page), "case folding is Unicode-aware")
}

func TestFindPaging(t *testing.T) {
	ctx := context.Background()
	collection := newCollection(t)
	for i := 1; i <= 5; i++ {
		_, err := collection.Insert(ctx, doc(fmt.Sprint(i), "approved", "x", ""))
		require.NoError(t, err)
	}

	page, err := collection.Find(ctx, document.Query{Limit: 2, Offset: 1})
	require.NoError(t, err)
	assert.Equal(t, []string{"4", "3"}, ids(page))
	assert.Equal(t, 5, page.Total)

	page, err = collection.Find(ctx, document.Query{Offset: 10})
	require.NoError(t, err)
	assert.Empty(t, page.Documents)
	assert.Equal(t, 5, page.Total)
}

func TestFindRejectsInvalidQueries(t *testing.T) {
	collection := newCollection(t)
	for _, query := range []document.Query{
		{Filters: []document.Filter{{Field: "status') OR 1=1 --", Value: "x"}}},
		{Limit: -1},
		{Offset: -1},
	} {
		_, err := collection.Find(context.Background(), query)
		assert.ErrorIs(t, err, document.ErrInvalidQuery)
	}
}

func TestDataSurvivesReopen(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "docs.db")

	store, err := Open(ctx, path, Options{})
	require.NoError(t, err)
	collection, err := store.Collection(ctx, "things", CollectionOptions{IndexedFields: []string{"status"}})
	require.NoError(t, err)
	_, err = collection.Insert(ctx, doc("kept", "approved", "x", ""))
	require.NoError(t, err)
	require.NoError(t, store.Ping(ctx))
	require.NoError(t, store.Close())

	reopened := openStore(t, path)
	collection, err = reopened.Collection(ctx, "things", CollectionOptions{IndexedFields: []string{"status"}})
	require.NoError(t, err, "creating an existing collection again is a no-op")
	got, err := collection.Get(ctx, "kept")
	require.NoError(t, err)
	assert.Equal(t, "kept", got.ID)
}

func TestOpenAndCollectionValidation(t *testing.T) {
	ctx := context.Background()
	_, err := Open(ctx, " ", Options{})
	assert.Error(t, err)
	_, err = Open(ctx, filepath.Join(t.TempDir(), "missing-dir", "x.db"), Options{})
	assert.Error(t, err)

	store := openStore(t, filepath.Join(t.TempDir(), "docs.db"))
	_, err = store.Collection(ctx, "bad-name", CollectionOptions{})
	assert.ErrorIs(t, err, document.ErrInvalidQuery)
	_, err = store.Collection(ctx, "ok", CollectionOptions{IndexedFields: []string{"1bad"}})
	assert.ErrorIs(t, err, document.ErrInvalidQuery)
}
