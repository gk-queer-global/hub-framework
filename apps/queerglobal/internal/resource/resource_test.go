package resource

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var t0 = time.Date(2026, 12, 12, 10, 0, 0, 0, time.UTC)

func validInput() SubmissionInput {
	return SubmissionInput{Title: "Trans health clinic", Kind: "medical", Location: "Albany, NY", Link: "https://example.org/clinic", Description: "Walk-in care"}
}

func mustSubmission(t *testing.T, input SubmissionInput) Submission {
	t.Helper()
	submission, err := NewSubmission(input)
	require.NoError(t, err)
	return submission
}

func fieldsOf(t *testing.T, err error) []string {
	t.Helper()
	require.ErrorIs(t, err, ErrInvalid)
	var validation *ValidationError
	require.True(t, errors.As(err, &validation))
	out := []string{}
	for _, field := range validation.Fields {
		out = append(out, field.Field)
	}
	return out
}

func TestNewSubmissionAcceptsValidInput(t *testing.T) {
	submission := mustSubmission(t, validInput())
	assert.Equal(t, "Trans health clinic", submission.Title())
	assert.Equal(t, KindMedical, submission.Kind())
	assert.Equal(t, "Albany, NY", submission.Location())
	assert.Equal(t, "https://example.org/clinic", submission.Link())
	assert.Equal(t, "Walk-in care", submission.Description())

	minimal := mustSubmission(t, SubmissionInput{Title: "abc", Kind: "event"})
	assert.Empty(t, minimal.Link())
}

func TestNewSubmissionRejectsEachRule(t *testing.T) {
	long := func(n int) string { return strings.Repeat("x", n) }
	cases := map[string]struct {
		mutate func(*SubmissionInput)
		field  string
	}{
		"missing title":    {func(i *SubmissionInput) { i.Title = "  " }, "/title"},
		"short title":      {func(i *SubmissionInput) { i.Title = "ab" }, "/title"},
		"long title":       {func(i *SubmissionInput) { i.Title = long(201) }, "/title"},
		"unknown kind":     {func(i *SubmissionInput) { i.Kind = "spaceship" }, "/kind"},
		"long location":    {func(i *SubmissionInput) { i.Location = long(201) }, "/location"},
		"http link":        {func(i *SubmissionInput) { i.Link = "http://example.org" }, "/link"},
		"hostless link":    {func(i *SubmissionInput) { i.Link = "https://" }, "/link"},
		"long link":        {func(i *SubmissionInput) { i.Link = "https://e.org/" + long(2048) }, "/link"},
		"long description": {func(i *SubmissionInput) { i.Description = long(5001) }, "/description"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			input := validInput()
			tc.mutate(&input)
			_, err := NewSubmission(input)
			assert.Equal(t, []string{tc.field}, fieldsOf(t, err))
		})
	}
}

func TestTitleLengthCountsCharactersNotBytes(t *testing.T) {
	_, err := NewSubmission(SubmissionInput{Title: "Ünï", Kind: "event"})
	assert.NoError(t, err, "three characters, six bytes")
}

func TestValidationErrorListsEveryProblem(t *testing.T) {
	_, err := NewSubmission(SubmissionInput{Title: "a", Kind: "x"})
	assert.Equal(t, []string{"/title", "/kind"}, fieldsOf(t, err))
	assert.Contains(t, err.Error(), "/title")
	details, ok := err.(*ValidationError).ErrorDetails().([]FieldError)
	require.True(t, ok)
	assert.Len(t, details, 2)
}

func TestNewResourceIsPending(t *testing.T) {
	local := time.Date(2026, 12, 12, 5, 0, 0, 0, time.FixedZone("EST", -5*3600))
	r := New("id-1", mustSubmission(t, validInput()), local)

	assert.Equal(t, StatusPending, r.Status())
	assert.False(t, r.IsPublic())
	assert.Equal(t, time.UTC, r.CreatedAt().Location())
	assert.Equal(t, r.CreatedAt(), r.UpdatedAt())
	assert.Equal(t, ID("id-1"), r.ID())
	assert.Equal(t, "Trans health clinic", r.Submission().Title())
}

func TestApproveAndRejectOnlyFromPending(t *testing.T) {
	approved := New("a", mustSubmission(t, validInput()), t0)
	require.NoError(t, approved.Approve(t0.Add(time.Minute)))
	assert.Equal(t, StatusApproved, approved.Status())
	assert.True(t, approved.IsPublic())
	assert.Equal(t, t0.Add(time.Minute), approved.UpdatedAt())
	assert.ErrorIs(t, approved.Approve(t0), ErrNotPending)
	assert.ErrorIs(t, approved.Reject(t0), ErrNotPending)

	rejected := New("b", mustSubmission(t, validInput()), t0)
	require.NoError(t, rejected.Reject(t0))
	assert.Equal(t, StatusRejected, rejected.Status())
	assert.False(t, rejected.IsPublic())
	assert.ErrorIs(t, rejected.Approve(t0), ErrNotPending)
}

func TestSnapshotRoundTrip(t *testing.T) {
	original := New("a", mustSubmission(t, validInput()), t0)
	require.NoError(t, original.Approve(t0.Add(time.Hour)))
	snapshot := original.Snapshot()
	snapshot.Version = 3

	restored, err := Restore(snapshot)
	require.NoError(t, err)
	assert.Equal(t, snapshot, restored.Snapshot())
	assert.Equal(t, int64(3), restored.Version())
}

func TestRestoreRejectsCorruptSnapshots(t *testing.T) {
	snapshot := New("a", mustSubmission(t, validInput()), t0).Snapshot()
	badStatus := snapshot
	badStatus.Status = "archived"
	_, err := Restore(badStatus)
	assert.Error(t, err)

	badTitle := snapshot
	badTitle.Title = ""
	_, err = Restore(badTitle)
	assert.ErrorIs(t, err, ErrInvalid)
}

func TestParseKindAndStatus(t *testing.T) {
	for _, kind := range Kinds() {
		parsed, err := ParseKind(kind.String())
		require.NoError(t, err)
		assert.Equal(t, kind, parsed)
	}
	_, err := ParseKind("Medical")
	assert.Error(t, err, "kinds are case-sensitive, like the schema enum")
	assert.Len(t, Kinds(), 7)

	for _, status := range []Status{StatusPending, StatusApproved, StatusRejected} {
		parsed, err := ParseStatus(status.String())
		require.NoError(t, err)
		assert.Equal(t, status, parsed)
	}
	_, err = ParseStatus("deleted")
	assert.Error(t, err)
}

func TestIDs(t *testing.T) {
	id := NewRandomID()
	parsed, err := ParseID(strings.ToUpper(id.String()))
	require.NoError(t, err)
	assert.Equal(t, id, parsed, "parsing canonicalises case")

	_, err = ParseID("not-a-uuid")
	assert.ErrorIs(t, err, ErrNotFound, "a malformed id can never match a resource")
}

func TestCriteria(t *testing.T) {
	criteria := NewCriteria(StatusApproved, KindHousing, "  youth\tshelter  ").WithPage(10, 20)
	assert.Equal(t, []string{"youth", "shelter"}, criteria.Words())
	assert.Equal(t, KindHousing, criteria.Kind())
	assert.Equal(t, StatusApproved, criteria.Status())
	assert.True(t, criteria.IsPublic())
	assert.Equal(t, 10, criteria.Limit())
	assert.Equal(t, 20, criteria.Offset())
	assert.False(t, NewCriteria(StatusPending, "", "").IsPublic())
	assert.Empty(t, NewCriteria(StatusPending, "", "").Words())
}
