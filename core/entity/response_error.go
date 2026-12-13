package entity

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
)

// ErrorBody is the JSON shape of every error response the hub writes:
// {"error": "<short code>", "details": [...]}. Details is omitted when empty.
type ErrorBody struct {
	Code    string `json:"error"`
	Details any    `json:"details,omitempty"`
}

// ResponseError is an error that already knows the HTTP response it should
// become. A task or target returns one to stop the pipeline early (for
// example a validator answering 400 or an authenticator answering 401); the
// hub turns it into a response instead of a 500.
type ResponseError struct {
	Status int       // HTTP status code to answer with
	Body   ErrorBody // JSON body to answer with
	Header http.Header
	Cause  error // underlying error, kept for logs and errors.Is; never written to the client
}

// NewResponseError builds a ResponseError with the given status, short code
// and optional details.
func NewResponseError(status int, code string, details any) *ResponseError {
	return &ResponseError{Status: status, Body: ErrorBody{Code: code, Details: details}}
}

// WithCause returns a copy of the error that wraps cause.
func (e *ResponseError) WithCause(cause error) *ResponseError {
	clone := *e
	clone.Cause = cause
	return &clone
}

// WithHeader returns a copy of the error that also sets the given header.
func (e *ResponseError) WithHeader(key, value string) *ResponseError {
	clone := *e
	clone.Header = e.Header.Clone()
	if clone.Header == nil {
		clone.Header = http.Header{}
	}
	clone.Header.Set(key, value)
	return &clone
}

// Error implements error.
func (e *ResponseError) Error() string {
	if e.Cause != nil {
		return fmt.Sprintf("%d %s: %v", e.Status, e.Body.Code, e.Cause)
	}
	return fmt.Sprintf("%d %s", e.Status, e.Body.Code)
}

// Unwrap exposes the cause to errors.Is and errors.As.
func (e *ResponseError) Unwrap() error { return e.Cause }

// Response renders the error as a JSON ServiceResponse.
func (e *ResponseError) Response() (ServiceResponse, error) {
	response, err := NewJSONResponse(e.Status, e.Body)
	if err != nil {
		return nil, err
	}
	for key, values := range e.Header {
		for _, value := range values {
			response.GetResponseMeta().GetHeader().Add(key, value)
		}
	}
	return response, nil
}

// AsResponseError reports whether err is (or wraps) a ResponseError.
func AsResponseError(err error) (*ResponseError, bool) {
	var responseErr *ResponseError
	if errors.As(err, &responseErr) {
		return responseErr, true
	}
	return nil, false
}

// NewJSONResponse marshals body and returns a response with the given status
// and Content-Type application/json. A nil body writes no bytes.
func NewJSONResponse(status int, body any) (*HttpServiceResponse, error) {
	var payload []byte
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return nil, fmt.Errorf("encode %d response body: %w", status, err)
		}
		payload = encoded
	}
	header := http.Header{}
	header.Set("Content-Type", "application/json")
	return &HttpServiceResponse{
		ResponseMeta: &HttpResponseMeta{
			Status:     http.StatusText(status),
			StatusCode: status,
			Header:     header,
		},
		Body: payload,
	}, nil
}
