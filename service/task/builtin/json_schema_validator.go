package builtin

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"sort"

	"github.com/QueerGlobal/hub-framework/core/entity"
	"github.com/santhosh-tekuri/jsonschema/v6"
)

// SchemaLookupFunc finds a registered schema document by name and version;
// entity.GetSchema in production.
type SchemaLookupFunc func(name, version string) (entity.Schema, bool)

// ValidationDetail is one problem found in a request body.
type ValidationDetail struct {
	Path    string `json:"path"`    // JSON pointer into the body ("" is the whole body)
	Keyword string `json:"keyword"` // the schema keyword that failed, such as "minLength"
	Message string `json:"message"`
}

// JSONSchemaValidator is an inbound task that checks the request body against
// a JSON Schema (draft 2020-12 and earlier, with format assertions on) from
// the hub's schema registry. A body that is not JSON, or does not match,
// stops the pipeline with 400 {"error":"validation","details":[...]}.
//
// YAML config:
//
//	schemaName: Resource     # name in schemas.yaml (required)
//	schemaVersion: v1        # version in schemas.yaml (required)
type JSONSchemaValidator struct {
	name   string
	schema *jsonschema.Schema
}

// NewJSONSchemaValidatorTask builds the task from YAML config using the
// hub's schema registry. Schemas must be registered before aggregates are
// configured.
func NewJSONSchemaValidatorTask(config map[string]any) (entity.Task, error) {
	return NewJSONSchemaValidatorTaskWithLookup(config, entity.GetSchema)
}

// NewJSONSchemaValidatorTaskWithLookup is NewJSONSchemaValidatorTask with an
// injectable schema source.
func NewJSONSchemaValidatorTaskWithLookup(config map[string]any, lookup SchemaLookupFunc) (entity.Task, error) {
	schemaName, err := stringConfig(config, "schemaName", "")
	if err != nil {
		return nil, fmt.Errorf("JSONSchemaValidator: %w", err)
	}
	schemaVersion, err := stringConfig(config, "schemaVersion", "")
	if err != nil {
		return nil, fmt.Errorf("JSONSchemaValidator: %w", err)
	}
	if schemaName == "" || schemaVersion == "" {
		return nil, fmt.Errorf("JSONSchemaValidator: config schemaName and schemaVersion are required")
	}
	registered, ok := lookup(schemaName, schemaVersion)
	if !ok {
		return nil, fmt.Errorf("JSONSchemaValidator: schema %s:%s is not registered", schemaName, schemaVersion)
	}
	name, err := stringConfig(config, "name", "JSONSchemaValidator")
	if err != nil {
		return nil, fmt.Errorf("JSONSchemaValidator: %w", err)
	}
	return NewJSONSchemaValidator(name, schemaName+".schema.json", registered.Data)
}

// NewJSONSchemaValidator compiles schemaDocument (JSON) into a validator task.
func NewJSONSchemaValidator(name, location string, schemaDocument []byte) (*JSONSchemaValidator, error) {
	document, err := jsonschema.UnmarshalJSON(bytes.NewReader(schemaDocument))
	if err != nil {
		return nil, fmt.Errorf("JSONSchemaValidator: parse schema %s: %w", location, err)
	}
	compiler := jsonschema.NewCompiler()
	compiler.AssertFormat()
	if err := compiler.AddResource(location, document); err != nil {
		return nil, fmt.Errorf("JSONSchemaValidator: add schema %s: %w", location, err)
	}
	schema, err := compiler.Compile(location)
	if err != nil {
		return nil, fmt.Errorf("JSONSchemaValidator: compile schema %s: %w", location, err)
	}
	return &JSONSchemaValidator{name: name, schema: schema}, nil
}

// Name implements entity.Task.
func (v *JSONSchemaValidator) Name() string { return v.name }

// Apply implements entity.Task.
func (v *JSONSchemaValidator) Apply(_ context.Context, request entity.ServiceRequest) error {
	details, err := v.Validate(request.GetBody())
	if err != nil {
		return err
	}
	if len(details) > 0 {
		return entity.NewResponseError(http.StatusBadRequest, "validation", details)
	}
	return nil
}

// Validate checks body and returns the problems found, sorted by path. It
// returns an error only when validation itself could not run.
func (v *JSONSchemaValidator) Validate(body []byte) ([]ValidationDetail, error) {
	instance, err := jsonschema.UnmarshalJSON(bytes.NewReader(body))
	if err != nil {
		return []ValidationDetail{{Path: "", Keyword: "json", Message: "body is not valid JSON"}}, nil
	}
	err = v.schema.Validate(instance)
	if err == nil {
		return nil, nil
	}
	var validationErr *jsonschema.ValidationError
	if !errors.As(err, &validationErr) {
		return nil, fmt.Errorf("JSONSchemaValidator: validate: %w", err)
	}
	details := leafDetails(validationErr.BasicOutput())
	sort.SliceStable(details, func(i, j int) bool { return details[i].Path < details[j].Path })
	return details, nil
}

// leafDetails flattens the basic output into the units that carry an error
// message, skipping the summary units ("validation failed", "allOf failed").
func leafDetails(unit *jsonschema.OutputUnit) []ValidationDetail {
	var details []ValidationDetail
	var walk func(u jsonschema.OutputUnit)
	walk = func(u jsonschema.OutputUnit) {
		if u.Error != nil && len(u.Errors) == 0 {
			details = append(details, ValidationDetail{
				Path:    u.InstanceLocation,
				Keyword: lastPointerToken(u.KeywordLocation),
				Message: u.Error.String(),
			})
		}
		for _, child := range u.Errors {
			walk(child)
		}
	}
	walk(*unit)
	if len(details) == 0 && unit.Error != nil {
		details = append(details, ValidationDetail{Path: unit.InstanceLocation, Message: unit.Error.String()})
	}
	return details
}

func lastPointerToken(pointer string) string {
	for i := len(pointer) - 1; i >= 0; i-- {
		if pointer[i] == '/' {
			return pointer[i+1:]
		}
	}
	return pointer
}
