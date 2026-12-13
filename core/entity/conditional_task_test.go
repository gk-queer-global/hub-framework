package entity_test

import (
	"context"
	"net/url"
	"testing"

	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type countingTask struct{ calls int }

func (c *countingTask) Name() string { return "counting" }
func (c *countingTask) Apply(context.Context, entity.ServiceRequest) error {
	c.calls++
	return nil
}

func request(method entity.HTTPMethod, path string) *entity.HTTPServiceRequest {
	return &entity.HTTPServiceRequest{Method: method, URL: &url.URL{Path: path}}
}

func TestConditionalTaskRunsOnlyWhenConditionMatches(t *testing.T) {
	condition, err := entity.NewTaskCondition([]string{"post"}, []string{"/api/resource"})
	require.NoError(t, err)
	inner := &countingTask{}
	task := entity.NewConditionalTask(inner, condition)

	require.NoError(t, task.Apply(context.Background(), request(entity.HTTPMethodPOST, "/api/resource/")))
	require.NoError(t, task.Apply(context.Background(), request(entity.HTTPMethodPOST, "/api/resource/1/approve")))
	require.NoError(t, task.Apply(context.Background(), request(entity.HTTPMethodGET, "/api/resource")))
	require.NoError(t, task.Apply(context.Background(), &entity.HTTPServiceRequest{Method: entity.HTTPMethodPOST}))

	assert.Equal(t, 1, inner.calls)
	assert.Equal(t, "counting", task.Name())
}

func TestEmptyConditionMatchesEverything(t *testing.T) {
	condition, err := entity.NewTaskCondition(nil, nil)
	require.NoError(t, err)
	assert.True(t, condition.Matches(request(entity.HTTPMethodDELETE, "/anything")))
}

func TestNewTaskConditionRejectsBadInput(t *testing.T) {
	_, err := entity.NewTaskCondition([]string{"FETCH"}, nil)
	assert.Error(t, err)
	_, err = entity.NewTaskCondition(nil, []string{"no-slash"})
	assert.Error(t, err)
}
