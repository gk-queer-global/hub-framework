package directory

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/resource"
	"github.com/QueerGlobal/hub-framework/core/security"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// memoryRepository is an in-memory resource.Repository for use-case tests.
type memoryRepository struct {
	items      map[resource.ID]resource.Snapshot
	order      []resource.ID
	conflicts  int // number of upcoming Saves that report a concurrent update
	onConflict func(id resource.ID)
	failWith   error
}

func newMemoryRepository() *memoryRepository {
	return &memoryRepository{items: map[resource.ID]resource.Snapshot{}}
}

func (m *memoryRepository) Add(_ context.Context, r *resource.Resource) error {
	if m.failWith != nil {
		return m.failWith
	}
	snapshot := r.Snapshot()
	snapshot.Version = 1
	m.items[r.ID()] = snapshot
	m.order = append(m.order, r.ID())
	return nil
}

func (m *memoryRepository) Get(_ context.Context, id resource.ID) (*resource.Resource, error) {
	snapshot, ok := m.items[id]
	if !ok {
		return nil, resource.ErrNotFound
	}
	return resource.Restore(snapshot)
}

func (m *memoryRepository) Save(_ context.Context, r *resource.Resource) (*resource.Resource, error) {
	if m.conflicts > 0 {
		m.conflicts--
		if m.onConflict != nil {
			m.onConflict(r.ID())
		}
		return nil, resource.ErrConcurrentUpdate
	}
	if m.failWith != nil {
		return nil, m.failWith
	}
	snapshot := r.Snapshot()
	snapshot.Version++
	m.items[r.ID()] = snapshot
	return resource.Restore(snapshot)
}

func (m *memoryRepository) Search(_ context.Context, c resource.Criteria) (resource.Listing, error) {
	if m.failWith != nil {
		return resource.Listing{}, m.failWith
	}
	listing := resource.Listing{}
	for i := len(m.order) - 1; i >= 0; i-- {
		snapshot := m.items[m.order[i]]
		if snapshot.Status != c.Status() || (c.Kind() != "" && snapshot.Kind != c.Kind()) {
			continue
		}
		r, _ := resource.Restore(snapshot)
		listing.Items = append(listing.Items, r)
	}
	listing.Total = len(listing.Items)
	return listing, nil
}

type fixedClock struct{ now time.Time }

func (c *fixedClock) Now() time.Time { return c.now }

type sequenceIDs struct{ next int }

func (s *sequenceIDs) NewID() resource.ID {
	s.next++
	return resource.ID(fmt.Sprintf("00000000-0000-4000-8000-%012d", s.next))
}

var (
	admin     = security.NewPrincipal("admin", "admin")
	anonymous = security.Anonymous
	t0        = time.Date(2026, 12, 12, 10, 0, 0, 0, time.UTC)
)

func newDirectory(t *testing.T) (*Directory, *memoryRepository, *fixedClock) {
	t.Helper()
	repo := newMemoryRepository()
	clock := &fixedClock{now: t0}
	directory, err := New(repo, clock, &sequenceIDs{}, AccessPolicy{ModeratorRole: "admin"})
	require.NoError(t, err)
	return directory, repo, clock
}

func submission(t *testing.T, title string, kind resource.Kind) resource.Submission {
	t.Helper()
	s, err := resource.NewSubmission(resource.SubmissionInput{Title: title, Kind: string(kind)})
	require.NoError(t, err)
	return s
}

func TestNewValidatesDependencies(t *testing.T) {
	_, err := New(nil, SystemClock{}, RandomIDs{}, AccessPolicy{ModeratorRole: "admin"})
	assert.Error(t, err)
	_, err = New(newMemoryRepository(), SystemClock{}, RandomIDs{}, AccessPolicy{})
	assert.Error(t, err)
}

func TestSubmitCreatesPendingResource(t *testing.T) {
	directory, repo, _ := newDirectory(t)

	created, err := directory.Submit(context.Background(), submission(t, "Clinic", resource.KindMedical))

	require.NoError(t, err)
	assert.Equal(t, resource.StatusPending, created.Status())
	assert.Equal(t, t0, created.CreatedAt())
	assert.Contains(t, repo.items, created.ID())
}

func TestSubmitWrapsStorageErrors(t *testing.T) {
	directory, repo, _ := newDirectory(t)
	repo.failWith = errors.New("disk full")
	_, err := directory.Submit(context.Background(), submission(t, "Clinic", resource.KindMedical))
	assert.ErrorContains(t, err, "disk full")
}

func TestGetHidesNonPublicResourcesFromNonModerators(t *testing.T) {
	directory, _, _ := newDirectory(t)
	created, err := directory.Submit(context.Background(), submission(t, "Clinic", resource.KindMedical))
	require.NoError(t, err)

	_, err = directory.Get(context.Background(), anonymous, created.ID())
	assert.ErrorIs(t, err, resource.ErrNotFound)

	got, err := directory.Get(context.Background(), admin, created.ID())
	require.NoError(t, err)
	assert.Equal(t, created.ID(), got.ID())

	_, err = directory.Approve(context.Background(), admin, created.ID())
	require.NoError(t, err)
	got, err = directory.Get(context.Background(), anonymous, created.ID())
	require.NoError(t, err)
	assert.True(t, got.IsPublic())

	_, err = directory.Get(context.Background(), admin, "missing")
	assert.ErrorIs(t, err, resource.ErrNotFound)
}

func TestListNeedsModeratorForHiddenStatuses(t *testing.T) {
	directory, _, _ := newDirectory(t)
	_, err := directory.Submit(context.Background(), submission(t, "Clinic", resource.KindMedical))
	require.NoError(t, err)

	_, err = directory.List(context.Background(), anonymous, resource.NewCriteria(resource.StatusPending, "", ""))
	assert.ErrorIs(t, err, ErrUnauthorized)

	listing, err := directory.List(context.Background(), admin, resource.NewCriteria(resource.StatusPending, "", ""))
	require.NoError(t, err)
	assert.Equal(t, 1, listing.Total)

	listing, err = directory.List(context.Background(), anonymous, resource.NewCriteria(resource.StatusApproved, "", ""))
	require.NoError(t, err)
	assert.Equal(t, 0, listing.Total)
}

func TestListWrapsStorageErrors(t *testing.T) {
	directory, repo, _ := newDirectory(t)
	repo.failWith = errors.New("disk gone")
	_, err := directory.List(context.Background(), anonymous, resource.NewCriteria(resource.StatusApproved, "", ""))
	assert.ErrorContains(t, err, "disk gone")
}

func TestApproveAndRejectWorkflow(t *testing.T) {
	directory, _, clock := newDirectory(t)
	first, _ := directory.Submit(context.Background(), submission(t, "First", resource.KindEvent))
	second, _ := directory.Submit(context.Background(), submission(t, "Second", resource.KindEvent))
	clock.now = t0.Add(time.Hour)

	approved, err := directory.Approve(context.Background(), admin, first.ID())
	require.NoError(t, err)
	assert.Equal(t, resource.StatusApproved, approved.Status())
	assert.Equal(t, t0.Add(time.Hour), approved.UpdatedAt())

	rejected, err := directory.Reject(context.Background(), admin, second.ID())
	require.NoError(t, err)
	assert.Equal(t, resource.StatusRejected, rejected.Status())

	_, err = directory.Approve(context.Background(), admin, first.ID())
	assert.ErrorIs(t, err, resource.ErrNotPending)
	_, err = directory.Reject(context.Background(), admin, first.ID())
	assert.ErrorIs(t, err, resource.ErrNotPending)
}

func TestDecisionsNeedModeratorBeforeAnythingElse(t *testing.T) {
	directory, _, _ := newDirectory(t)
	_, err := directory.Approve(context.Background(), anonymous, "missing")
	assert.ErrorIs(t, err, ErrUnauthorized, "401 comes before 404")
	_, err = directory.Reject(context.Background(), security.NewPrincipal("bob", "member"), "missing")
	assert.ErrorIs(t, err, ErrUnauthorized)

	_, err = directory.Approve(context.Background(), admin, "missing")
	assert.ErrorIs(t, err, resource.ErrNotFound)
}

func TestDecisionRetriesOnceAfterConcurrentUpdate(t *testing.T) {
	directory, repo, _ := newDirectory(t)
	created, _ := directory.Submit(context.Background(), submission(t, "Clinic", resource.KindMedical))

	repo.conflicts = 1
	approved, err := directory.Approve(context.Background(), admin, created.ID())
	require.NoError(t, err, "a conflict that left the resource pending is retried")
	assert.Equal(t, resource.StatusApproved, approved.Status())
}

func TestDecisionLosingTheRaceIsNotPending(t *testing.T) {
	directory, repo, _ := newDirectory(t)
	created, _ := directory.Submit(context.Background(), submission(t, "Clinic", resource.KindMedical))

	repo.conflicts = 1
	repo.onConflict = func(id resource.ID) {
		snapshot := repo.items[id]
		snapshot.Status = resource.StatusRejected // another moderator won
		repo.items[id] = snapshot
	}
	_, err := directory.Approve(context.Background(), admin, created.ID())
	assert.ErrorIs(t, err, resource.ErrNotPending)
}

func TestDecisionGivesUpAfterRepeatedConflicts(t *testing.T) {
	directory, repo, _ := newDirectory(t)
	created, _ := directory.Submit(context.Background(), submission(t, "Clinic", resource.KindMedical))
	repo.conflicts = 5
	_, err := directory.Approve(context.Background(), admin, created.ID())
	assert.ErrorIs(t, err, resource.ErrConcurrentUpdate)
}

func TestDecisionWrapsSaveErrors(t *testing.T) {
	directory, repo, _ := newDirectory(t)
	created, _ := directory.Submit(context.Background(), submission(t, "Clinic", resource.KindMedical))
	repo.failWith = errors.New("disk gone")
	_, err := directory.Approve(context.Background(), admin, created.ID())
	assert.ErrorContains(t, err, "disk gone")
}

func TestSystemClockAndRandomIDs(t *testing.T) {
	assert.Equal(t, time.UTC, SystemClock{}.Now().Location())
	_, err := resource.ParseID(RandomIDs{}.NewID().String())
	assert.NoError(t, err)
	assert.False(t, AccessPolicy{}.CanModerate(admin))
}
