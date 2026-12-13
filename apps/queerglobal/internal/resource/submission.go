package resource

import (
	"fmt"
	"net/url"
	"strings"
	"unicode/utf8"
)

// Field limits, matching resource.schema.json (lengths count characters).
const (
	TitleMinLength       = 3
	TitleMaxLength       = 200
	LocationMaxLength    = 200
	LinkMaxLength        = 2048
	DescriptionMaxLength = 5000
)

// SubmissionInput is untrusted member input, before validation.
type SubmissionInput struct {
	Title       string
	Kind        string
	Location    string
	Link        string
	Description string
}

// Submission is what a member submitted, validated. Optional fields are empty
// strings when absent.
type Submission struct {
	title       string
	kind        Kind
	location    string
	link        string
	description string
}

// NewSubmission validates input and returns a Submission, or a
// *ValidationError listing every problem.
func NewSubmission(input SubmissionInput) (Submission, error) {
	var problems validationBuilder
	titleLength := utf8.RuneCountInString(input.Title)
	switch {
	case strings.TrimSpace(input.Title) == "":
		problems.add("/title", "title is required")
	case titleLength < TitleMinLength:
		problems.add("/title", fmt.Sprintf("title must be at least %d characters", TitleMinLength))
	case titleLength > TitleMaxLength:
		problems.add("/title", fmt.Sprintf("title must be at most %d characters", TitleMaxLength))
	}
	kind, err := ParseKind(input.Kind)
	if err != nil {
		problems.add("/kind", "kind must be one of "+joinKinds())
	}
	if utf8.RuneCountInString(input.Location) > LocationMaxLength {
		problems.add("/location", fmt.Sprintf("location must be at most %d characters", LocationMaxLength))
	}
	if input.Link != "" {
		if message := checkLink(input.Link); message != "" {
			problems.add("/link", message)
		}
	}
	if utf8.RuneCountInString(input.Description) > DescriptionMaxLength {
		problems.add("/description", fmt.Sprintf("description must be at most %d characters", DescriptionMaxLength))
	}
	if err := problems.err(); err != nil {
		return Submission{}, err
	}
	return Submission{
		title:       input.Title,
		kind:        kind,
		location:    input.Location,
		link:        input.Link,
		description: input.Description,
	}, nil
}

// checkLink returns a problem description, or "" for a valid https URL.
func checkLink(link string) string {
	if utf8.RuneCountInString(link) > LinkMaxLength {
		return fmt.Sprintf("link must be at most %d characters", LinkMaxLength)
	}
	if !strings.HasPrefix(link, "https://") {
		return "link must start with https://"
	}
	parsed, err := url.Parse(link)
	if err != nil || parsed.Host == "" {
		return "link must be a valid URL"
	}
	return ""
}

func joinKinds() string {
	names := make([]string, 0, len(kinds))
	for _, kind := range kinds {
		names = append(names, string(kind))
	}
	return strings.Join(names, ", ")
}

// Title returns the resource title.
func (s Submission) Title() string { return s.title }

// Kind returns the resource kind.
func (s Submission) Kind() Kind { return s.kind }

// Location returns the optional location.
func (s Submission) Location() string { return s.location }

// Link returns the optional https link.
func (s Submission) Link() string { return s.link }

// Description returns the optional description.
func (s Submission) Description() string { return s.description }
