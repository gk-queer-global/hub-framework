// Package config reads the QueerGlobal hub's settings from the environment.
package config

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// Environment variable names.
const (
	EnvPort           = "PORT"
	EnvDBPath         = "DB_PATH"
	EnvAdminToken     = "ADMIN_TOKEN"
	EnvAllowedOrigins = "CORS_ALLOWED_ORIGINS"
	EnvHubConfigDir   = "HUB_CONFIG_DIR"
	EnvLogLevel       = "LOG_LEVEL"
)

// Defaults for optional settings.
const (
	DefaultPort           = 8080
	DefaultDBPath         = "queerglobal.db"
	DefaultAllowedOrigins = "http://localhost:3000"
	DefaultHubConfigDir   = "apps/queerglobal/hubconfig"
	DefaultLogLevel       = "info"
)

// LookupEnvFunc reads an environment variable; os.LookupEnv in production.
type LookupEnvFunc func(name string) (string, bool)

// Config is the validated server configuration.
type Config struct {
	Port           int      // TCP port to listen on
	DBPath         string   // SQLite database file
	AdminToken     string   // shared moderator bearer token
	AllowedOrigins []string // browser origins allowed by CORS
	HubConfigDir   string   // directory holding hub.yaml, aggregates/ and schemas/
	LogLevel       string   // debug, info, warn or error
}

// Load reads and validates the configuration. ADMIN_TOKEN is required; every
// other setting has a default.
func Load(lookup LookupEnvFunc) (Config, error) {
	get := func(name, fallback string) string {
		if value, ok := lookup(name); ok && strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
		return fallback
	}
	var problems []error

	port, err := strconv.Atoi(get(EnvPort, strconv.Itoa(DefaultPort)))
	if err != nil || port < 1 || port > 65535 {
		problems = append(problems, fmt.Errorf("%s must be a port number from 1 to 65535", EnvPort))
	}
	token, _ := lookup(EnvAdminToken)
	if strings.TrimSpace(token) == "" {
		problems = append(problems, fmt.Errorf("%s is required", EnvAdminToken))
	}
	level := strings.ToLower(get(EnvLogLevel, DefaultLogLevel))
	switch level {
	case "debug", "info", "warn", "error":
	default:
		problems = append(problems, fmt.Errorf("%s must be debug, info, warn or error", EnvLogLevel))
	}
	if len(problems) > 0 {
		return Config{}, fmt.Errorf("config: %w", errors.Join(problems...))
	}
	var origins []string
	for _, origin := range strings.Split(get(EnvAllowedOrigins, DefaultAllowedOrigins), ",") {
		if origin = strings.TrimSpace(origin); origin != "" {
			origins = append(origins, origin)
		}
	}
	return Config{
		Port:           port,
		DBPath:         get(EnvDBPath, DefaultDBPath),
		AdminToken:     token,
		AllowedOrigins: origins,
		HubConfigDir:   get(EnvHubConfigDir, DefaultHubConfigDir),
		LogLevel:       level,
	}, nil
}

// Address returns the listen address for Port.
func (c Config) Address() string { return ":" + strconv.Itoa(c.Port) }
