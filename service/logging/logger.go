package logging

import (
	"os"
	"sync"

	"github.com/rs/zerolog"
)

var (
	instance zerolog.Logger
	once     sync.Once
)

func GetLogger() *zerolog.Logger {
	once.Do(func() {
		instance = zerolog.New(os.Stdout).With().Timestamp().Logger()
	})
	return &instance
}

// SetLogLevel sets the shared logger's level. It initialises the logger
// first, so a level set before the first GetLogger call is not lost.
func SetLogLevel(level zerolog.Level) {
	GetLogger()
	instance = instance.Level(level)
}
