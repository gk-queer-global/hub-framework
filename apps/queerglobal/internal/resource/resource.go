package resource

import (
	"fmt"
	"time"
)

// Resource is the aggregate root: a submission plus its moderation state.
// Moderation changes go through Approve and Reject, which enforce that only a
// pending resource can be decided.
type Resource struct {
	id         ID
	submission Submission
	status     Status
	createdAt  time.Time
	updatedAt  time.Time
	version    int64
}

// New returns a pending resource submitted at now.
func New(id ID, submission Submission, now time.Time) *Resource {
	now = now.UTC()
	return &Resource{id: id, submission: submission, status: StatusPending, createdAt: now, updatedAt: now}
}

// Snapshot is the plain-data form of a Resource, for storage adapters.
type Snapshot struct {
	ID          ID
	Title       string
	Kind        Kind
	Location    string
	Link        string
	Description string
	Status      Status
	CreatedAt   time.Time
	UpdatedAt   time.Time
	Version     int64 // storage version, for optimistic concurrency
}

// Restore rebuilds a resource from a snapshot, re-validating it so corrupt
// rows cannot enter the domain.
func Restore(snapshot Snapshot) (*Resource, error) {
	submission, err := NewSubmission(SubmissionInput{
		Title:       snapshot.Title,
		Kind:        string(snapshot.Kind),
		Location:    snapshot.Location,
		Link:        snapshot.Link,
		Description: snapshot.Description,
	})
	if err != nil {
		return nil, fmt.Errorf("restore resource %s: %w", snapshot.ID, err)
	}
	if _, err := ParseStatus(string(snapshot.Status)); err != nil {
		return nil, fmt.Errorf("restore resource %s: %w", snapshot.ID, err)
	}
	return &Resource{
		id:         snapshot.ID,
		submission: submission,
		status:     snapshot.Status,
		createdAt:  snapshot.CreatedAt.UTC(),
		updatedAt:  snapshot.UpdatedAt.UTC(),
		version:    snapshot.Version,
	}, nil
}

// Snapshot returns the plain-data form of the resource.
func (r *Resource) Snapshot() Snapshot {
	return Snapshot{
		ID:          r.id,
		Title:       r.submission.Title(),
		Kind:        r.submission.Kind(),
		Location:    r.submission.Location(),
		Link:        r.submission.Link(),
		Description: r.submission.Description(),
		Status:      r.status,
		CreatedAt:   r.createdAt,
		UpdatedAt:   r.updatedAt,
		Version:     r.version,
	}
}

// ID returns the resource id.
func (r *Resource) ID() ID { return r.id }

// Submission returns what was submitted.
func (r *Resource) Submission() Submission { return r.submission }

// Status returns the moderation status.
func (r *Resource) Status() Status { return r.status }

// CreatedAt returns when the resource was submitted (UTC).
func (r *Resource) CreatedAt() time.Time { return r.createdAt }

// UpdatedAt returns when the resource last changed (UTC).
func (r *Resource) UpdatedAt() time.Time { return r.updatedAt }

// Version returns the storage version the resource was loaded at.
func (r *Resource) Version() int64 { return r.version }

// IsPublic reports whether anyone may see the resource.
func (r *Resource) IsPublic() bool { return r.status.IsPublic() }

// Approve makes a pending resource public.
func (r *Resource) Approve(now time.Time) error { return r.decide(StatusApproved, now) }

// Reject keeps a pending resource hidden for good.
func (r *Resource) Reject(now time.Time) error { return r.decide(StatusRejected, now) }

func (r *Resource) decide(to Status, now time.Time) error {
	if r.status != StatusPending {
		return fmt.Errorf("cannot mark resource %s %s while %s: %w", r.id, to, r.status, ErrNotPending)
	}
	r.status = to
	r.updatedAt = now.UTC()
	return nil
}
