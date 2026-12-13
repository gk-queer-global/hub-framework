// Package directory holds the resource directory's use cases: submit, read,
// list, approve and reject. It applies the access policy and drives the
// resource aggregate through the repository port.
package directory

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/QueerGlobal/hub-framework/apps/queerglobal/internal/resource"
	"github.com/QueerGlobal/hub-framework/core/security"
)

// ErrUnauthorized means the caller must be a moderator for this action.
var ErrUnauthorized = errors.New("moderator credentials required")

// Clock tells the time; production uses SystemClock.
type Clock interface{ Now() time.Time }

// IDGenerator issues resource ids; production uses RandomIDs.
type IDGenerator interface{ NewID() resource.ID }

// SystemClock is the wall clock in UTC.
type SystemClock struct{}

// Now implements Clock.
func (SystemClock) Now() time.Time { return time.Now().UTC() }

// RandomIDs issues random UUIDs.
type RandomIDs struct{}

// NewID implements IDGenerator.
func (RandomIDs) NewID() resource.ID { return resource.NewRandomID() }

// AccessPolicy decides what a principal may do.
type AccessPolicy struct {
	// ModeratorRole is the role that may see hidden resources and decide
	// submissions.
	ModeratorRole security.Role
}

// CanModerate reports whether principal may see hidden resources and
// approve or reject them.
func (p AccessPolicy) CanModerate(principal security.Principal) bool {
	return p.ModeratorRole != "" && principal.HasRole(p.ModeratorRole)
}

// Directory implements the use cases.
type Directory struct {
	repository resource.Repository
	clock      Clock
	ids        IDGenerator
	policy     AccessPolicy
}

// New returns a Directory. All dependencies are required.
func New(repository resource.Repository, clock Clock, ids IDGenerator, policy AccessPolicy) (*Directory, error) {
	if repository == nil || clock == nil || ids == nil {
		return nil, errors.New("directory: repository, clock and id generator are required")
	}
	if policy.ModeratorRole == "" {
		return nil, errors.New("directory: access policy needs a moderator role")
	}
	return &Directory{repository: repository, clock: clock, ids: ids, policy: policy}, nil
}

// Submit records a new pending resource. Anyone may submit.
func (d *Directory) Submit(ctx context.Context, submission resource.Submission) (*resource.Resource, error) {
	created := resource.New(d.ids.NewID(), submission, d.clock.Now())
	if err := d.repository.Add(ctx, created); err != nil {
		return nil, fmt.Errorf("submit resource: %w", err)
	}
	return created, nil
}

// Get returns a resource. Hidden (pending or rejected) resources are reported
// as not found unless the actor may moderate, so their existence never leaks.
func (d *Directory) Get(ctx context.Context, actor security.Principal, id resource.ID) (*resource.Resource, error) {
	found, err := d.repository.Get(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("get resource %s: %w", id, err)
	}
	if !found.IsPublic() && !d.policy.CanModerate(actor) {
		return nil, fmt.Errorf("get resource %s: hidden from %q: %w", id, actor.Subject, resource.ErrNotFound)
	}
	return found, nil
}

// List returns resources matching criteria, newest first. Listing anything
// but approved resources needs a moderator.
func (d *Directory) List(ctx context.Context, actor security.Principal, criteria resource.Criteria) (resource.Listing, error) {
	if !criteria.IsPublic() && !d.policy.CanModerate(actor) {
		return resource.Listing{}, fmt.Errorf("list %s resources: %w", criteria.Status(), ErrUnauthorized)
	}
	listing, err := d.repository.Search(ctx, criteria)
	if err != nil {
		return resource.Listing{}, fmt.Errorf("list resources: %w", err)
	}
	return listing, nil
}

// Approve makes a pending resource public. Moderators only.
func (d *Directory) Approve(ctx context.Context, actor security.Principal, id resource.ID) (*resource.Resource, error) {
	return d.decide(ctx, actor, id, "approve", (*resource.Resource).Approve)
}

// Reject hides a pending resource for good. Moderators only.
func (d *Directory) Reject(ctx context.Context, actor security.Principal, id resource.ID) (*resource.Resource, error) {
	return d.decide(ctx, actor, id, "reject", (*resource.Resource).Reject)
}

// maxDecisionAttempts bounds retries after a concurrent update. The second
// attempt sees the other writer's decision and fails with ErrNotPending.
const maxDecisionAttempts = 2

func (d *Directory) decide(ctx context.Context, actor security.Principal, id resource.ID, action string,
	transition func(*resource.Resource, time.Time) error) (*resource.Resource, error) {
	if !d.policy.CanModerate(actor) {
		return nil, fmt.Errorf("%s resource %s: %w", action, id, ErrUnauthorized)
	}
	var lastErr error
	for attempt := 0; attempt < maxDecisionAttempts; attempt++ {
		current, err := d.repository.Get(ctx, id)
		if err != nil {
			return nil, fmt.Errorf("%s resource %s: %w", action, id, err)
		}
		if err := transition(current, d.clock.Now()); err != nil {
			return nil, fmt.Errorf("%s resource %s: %w", action, id, err)
		}
		saved, err := d.repository.Save(ctx, current)
		if err == nil {
			return saved, nil
		}
		if !errors.Is(err, resource.ErrConcurrentUpdate) {
			return nil, fmt.Errorf("%s resource %s: %w", action, id, err)
		}
		lastErr = err
	}
	return nil, fmt.Errorf("%s resource %s: %w", action, id, lastErr)
}
