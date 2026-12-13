package logging

import (
	"testing"

	"github.com/rs/zerolog"
	"github.com/stretchr/testify/assert"
)

func TestSetLogLevelBeforeFirstUseIsKept(t *testing.T) {
	SetLogLevel(zerolog.WarnLevel)
	assert.Equal(t, zerolog.WarnLevel, GetLogger().GetLevel())
	SetLogLevel(zerolog.InfoLevel)
	assert.Equal(t, zerolog.InfoLevel, GetLogger().GetLevel())
}
