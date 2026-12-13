package builtin

import "fmt"

// stringConfig reads an optional string option from a task's YAML config.
func stringConfig(config map[string]any, key, fallback string) (string, error) {
	value, ok := config[key]
	if !ok || value == nil {
		return fallback, nil
	}
	text, ok := value.(string)
	if !ok {
		return "", fmt.Errorf("config %q must be a string, got %T", key, value)
	}
	return text, nil
}

// boolConfig reads an optional bool option from a task's YAML config.
func boolConfig(config map[string]any, key string, fallback bool) (bool, error) {
	value, ok := config[key]
	if !ok || value == nil {
		return fallback, nil
	}
	flag, ok := value.(bool)
	if !ok {
		return false, fmt.Errorf("config %q must be a boolean, got %T", key, value)
	}
	return flag, nil
}
