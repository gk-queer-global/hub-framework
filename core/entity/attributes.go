package entity

// AttributeCarrier is implemented by service requests that can carry values
// from one pipeline stage to the next, such as the principal an
// authentication task resolved for the target to authorise against.
//
// It is a separate interface (rather than part of ServiceRequest) so existing
// ServiceRequest implementations keep compiling; callers type-assert for it.
type AttributeCarrier interface {
	// SetAttribute stores value under key, replacing any earlier value.
	SetAttribute(key string, value any)
	// Attribute returns the value stored under key and whether it was set.
	Attribute(key string) (any, bool)
}

var _ AttributeCarrier = (*HTTPServiceRequest)(nil)

// SetAttribute implements AttributeCarrier. A request is handled by one
// goroutine at a time, so no locking is needed.
func (sr *HTTPServiceRequest) SetAttribute(key string, value any) {
	if sr.attributes == nil {
		sr.attributes = make(map[string]any)
	}
	sr.attributes[key] = value
}

// Attribute implements AttributeCarrier.
func (sr *HTTPServiceRequest) Attribute(key string) (any, bool) {
	value, ok := sr.attributes[key]
	return value, ok
}
