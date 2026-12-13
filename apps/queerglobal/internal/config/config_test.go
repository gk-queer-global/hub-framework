package config

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func env(values map[string]string) LookupEnvFunc {
	return func(name string) (string, bool) {
		value, ok := values[name]
		return value, ok
	}
}

func TestLoadDefaults(t *testing.T) {
	cfg, err := Load(env(map[string]string{EnvAdminToken: "secret"}))
	require.NoError(t, err)
	assert.Equal(t, Config{
		Port:           8080,
		DBPath:         "queerglobal.db",
		AdminToken:     "secret",
		AllowedOrigins: []string{"http://localhost:3000"},
		HubConfigDir:   "apps/queerglobal/hubconfig",
		LogLevel:       "info",
	}, cfg)
	assert.Equal(t, ":8080", cfg.Address())
}

func TestLoadReadsEverySetting(t *testing.T) {
	cfg, err := Load(env(map[string]string{
		EnvAdminToken:     "secret",
		EnvPort:           "9090",
		EnvDBPath:         "/data/qg.db",
		EnvAllowedOrigins: " https://qg.example , ,http://localhost:3000",
		EnvHubConfigDir:   "/app/hubconfig",
		EnvLogLevel:       "WARN",
	}))
	require.NoError(t, err)
	assert.Equal(t, 9090, cfg.Port)
	assert.Equal(t, "/data/qg.db", cfg.DBPath)
	assert.Equal(t, []string{"https://qg.example", "http://localhost:3000"}, cfg.AllowedOrigins)
	assert.Equal(t, "/app/hubconfig", cfg.HubConfigDir)
	assert.Equal(t, "warn", cfg.LogLevel)
}

func TestLoadReportsEveryProblem(t *testing.T) {
	_, err := Load(env(map[string]string{EnvPort: "99999", EnvLogLevel: "loud", EnvAdminToken: "  "}))
	require.Error(t, err)
	assert.ErrorContains(t, err, EnvPort)
	assert.ErrorContains(t, err, EnvAdminToken)
	assert.ErrorContains(t, err, EnvLogLevel)

	_, err = Load(env(map[string]string{EnvAdminToken: "x", EnvPort: "http"}))
	assert.ErrorContains(t, err, EnvPort)
}
