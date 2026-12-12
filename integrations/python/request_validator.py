"""Validation of hub ServiceRequest payloads against api/schema/request.schema.json.

The schema document declares draft-07 and refers to its own definitions with
``#/definitions/...``. It is registered once in a ``referencing.Registry`` under
a fixed URN, so those references resolve against the whole document even
though only the ``ServiceRequest`` definition is used as the entry point.
This replaces ``jsonschema.RefResolver``, deprecated since jsonschema 4.18.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from os import PathLike
from typing import Any

from jsonschema import Draft7Validator
from jsonschema.exceptions import ValidationError, best_match
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT7


class ServiceRequestValidator:
    """Validates one ServiceRequest instance at a time.

    Instances are immutable and safe to share across requests.
    """

    SCHEMA_URI = "urn:queerglobal:hub-framework:request-schema"
    DEFINITION = "ServiceRequest"

    def __init__(self, document: Mapping[str, Any]) -> None:
        definitions = document.get("definitions")
        if not isinstance(definitions, Mapping) or self.DEFINITION not in definitions:
            raise ValueError(
                f"schema document has no definitions/{self.DEFINITION} entry"
            )
        resource = Resource.from_contents(document, default_specification=DRAFT7)
        registry = Registry().with_resource(uri=self.SCHEMA_URI, resource=resource)
        entry_point = {"$ref": f"{self.SCHEMA_URI}#/definitions/{self.DEFINITION}"}
        Draft7Validator.check_schema(document)
        self._validator = Draft7Validator(entry_point, registry=registry)

    @classmethod
    def from_file(cls, path: str | PathLike[str]) -> "ServiceRequestValidator":
        with open(path, "r", encoding="utf-8") as schema_file:
            return cls(json.load(schema_file))

    def validate(self, instance: Any) -> None:
        """Raise the most relevant ValidationError if ``instance`` is invalid."""
        error = best_match(self._validator.iter_errors(instance))
        if error is not None:
            raise error

    def is_valid(self, instance: Any) -> bool:
        return self._validator.is_valid(instance)


__all__ = ["ServiceRequestValidator", "ValidationError"]
