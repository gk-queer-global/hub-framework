// Package pathpattern matches URL paths against templates such as
// "/api/resource/{id}/approve" and extracts the named segments.
package pathpattern

import (
	"fmt"
	"net/url"
	"strings"
)

// Params are the values of a pattern's named segments, keyed by name.
type Params map[string]string

// segment is one "/"-separated part of a pattern: a literal or a named
// placeholder.
type segment struct {
	literal string
	name    string // set when the segment is a {placeholder}
}

// Pattern is a parsed path template. Literal segments match exactly; a
// "{name}" segment matches any single non-empty segment. Trailing slashes are
// ignored on both the pattern and the path.
type Pattern struct {
	raw      string
	segments []segment
}

// Parse parses a path template. Placeholders must fill a whole segment and
// names must be unique.
func Parse(template string) (Pattern, error) {
	if !strings.HasPrefix(template, "/") {
		return Pattern{}, fmt.Errorf("path pattern %q must start with /", template)
	}
	parts := split(template)
	segments := make([]segment, 0, len(parts))
	seen := make(map[string]struct{}, len(parts))
	for _, part := range parts {
		if strings.HasPrefix(part, "{") && strings.HasSuffix(part, "}") {
			name := part[1 : len(part)-1]
			if name == "" || strings.ContainsAny(name, "{}") {
				return Pattern{}, fmt.Errorf("path pattern %q has an invalid placeholder %q", template, part)
			}
			if _, dup := seen[name]; dup {
				return Pattern{}, fmt.Errorf("path pattern %q repeats placeholder %q", template, name)
			}
			seen[name] = struct{}{}
			segments = append(segments, segment{name: name})
			continue
		}
		if strings.ContainsAny(part, "{}") {
			return Pattern{}, fmt.Errorf("path pattern %q: placeholders must fill a whole segment (%q)", template, part)
		}
		segments = append(segments, segment{literal: part})
	}
	return Pattern{raw: template, segments: segments}, nil
}

// MustParse is Parse for patterns written in code; it panics on a bad pattern.
func MustParse(template string) Pattern {
	pattern, err := Parse(template)
	if err != nil {
		panic(err)
	}
	return pattern
}

// String returns the template the pattern was parsed from.
func (p Pattern) String() string { return p.raw }

// Match reports whether path matches the pattern and returns the decoded
// values of its placeholders.
func (p Pattern) Match(path string) (Params, bool) {
	parts := split(path)
	if len(parts) != len(p.segments) {
		return nil, false
	}
	params := Params{}
	for i, seg := range p.segments {
		part := parts[i]
		if seg.name == "" {
			if part != seg.literal {
				return nil, false
			}
			continue
		}
		if part == "" {
			return nil, false
		}
		decoded, err := url.PathUnescape(part)
		if err != nil {
			return nil, false
		}
		params[seg.name] = decoded
	}
	return params, true
}

func split(path string) []string {
	trimmed := strings.Trim(path, "/")
	if trimmed == "" {
		return nil
	}
	return strings.Split(trimmed, "/")
}
