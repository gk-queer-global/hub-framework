package entity

import (
	"context"
	"fmt"

	"github.com/QueerGlobal/hub-framework/core/pathpattern"
)

// TaskCondition limits a workflow step to some requests. An empty list means
// "any": a condition with no methods and no paths matches every request.
type TaskCondition struct {
	Methods []HTTPMethod
	Paths   []pathpattern.Pattern
}

// NewTaskCondition parses method names and path templates into a condition.
func NewTaskCondition(methods, paths []string) (TaskCondition, error) {
	condition := TaskCondition{}
	for _, name := range methods {
		method, err := StringToHTTPMethod(name)
		if err != nil {
			return TaskCondition{}, fmt.Errorf("condition method %q: %w", name, err)
		}
		condition.Methods = append(condition.Methods, method)
	}
	for _, template := range paths {
		pattern, err := pathpattern.Parse(template)
		if err != nil {
			return TaskCondition{}, fmt.Errorf("condition path: %w", err)
		}
		condition.Paths = append(condition.Paths, pattern)
	}
	return condition, nil
}

// Matches reports whether request satisfies the condition.
func (c TaskCondition) Matches(request ServiceRequest) bool {
	return c.matchesMethod(request.GetMethod()) && c.matchesPath(request)
}

func (c TaskCondition) matchesMethod(method HTTPMethod) bool {
	if len(c.Methods) == 0 {
		return true
	}
	for _, allowed := range c.Methods {
		if allowed == method {
			return true
		}
	}
	return false
}

func (c TaskCondition) matchesPath(request ServiceRequest) bool {
	if len(c.Paths) == 0 {
		return true
	}
	if request.GetURL() == nil {
		return false
	}
	for _, pattern := range c.Paths {
		if _, ok := pattern.Match(request.GetURL().Path); ok {
			return true
		}
	}
	return false
}

// ConditionalTask runs its inner task only for requests its condition
// matches, so one handler's workflow can treat sub-paths differently (for
// example validating the body of POST /api/resource but not of
// POST /api/resource/{id}/approve).
type ConditionalTask struct {
	inner     Task
	condition TaskCondition
}

var _ Task = (*ConditionalTask)(nil)

// NewConditionalTask wraps inner so it runs only when condition matches.
func NewConditionalTask(inner Task, condition TaskCondition) *ConditionalTask {
	return &ConditionalTask{inner: inner, condition: condition}
}

// Name implements Task.
func (t *ConditionalTask) Name() string { return t.inner.Name() }

// Apply implements Task.
func (t *ConditionalTask) Apply(ctx context.Context, request ServiceRequest) error {
	if !t.condition.Matches(request) {
		return nil
	}
	return t.inner.Apply(ctx, request)
}
