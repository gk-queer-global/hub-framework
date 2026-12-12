import copy
import os
import unittest

from jsonschema.exceptions import SchemaError

from request_validator import ServiceRequestValidator, ValidationError
from utils import find_project_root

SCHEMA_PATH = os.path.join(find_project_root(), 'api', 'schema', 'request.schema.json')

VALID_REQUEST = {
    "ApiName": "recipeApp",
    "ServiceName": "recipe",
    "Method": "POST",
    "URL": "http://example.com/recipeApp/recipe",
    "InternalPath": "/recipeApp/recipe",
    "RequestMeta": {
        "Proto": "HTTP/1.1",
        "ProtoMajor": 1,
        "ProtoMinor": 1,
        "ContentLength": 0,
        "Host": "example.com",
        "RemoteAddr": "127.0.0.1",
        "RequestURI": "/recipeApp/recipe",
    },
}


class TestServiceRequestValidator(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.validator = ServiceRequestValidator.from_file(SCHEMA_PATH)

    def test_valid_request_passes(self):
        self.validator.validate(copy.deepcopy(VALID_REQUEST))
        self.assertTrue(self.validator.is_valid(VALID_REQUEST))

    def test_missing_required_field_is_rejected(self):
        request = copy.deepcopy(VALID_REQUEST)
        del request["ApiName"]
        with self.assertRaises(ValidationError) as caught:
            self.validator.validate(request)
        self.assertIn("ApiName", caught.exception.message)

    def test_method_outside_enum_is_rejected(self):
        request = copy.deepcopy(VALID_REQUEST)
        request["Method"] = "TRACE"
        self.assertFalse(self.validator.is_valid(request))

    def test_reference_to_request_meta_definition_is_resolved(self):
        # RequestMeta is reached through "#/definitions/RequestMeta"; a missing
        # required field inside it only fails if that $ref was resolved.
        request = copy.deepcopy(VALID_REQUEST)
        del request["RequestMeta"]["Host"]
        with self.assertRaises(ValidationError) as caught:
            self.validator.validate(request)
        self.assertIn("Host", caught.exception.message)

    def test_non_object_instance_is_rejected(self):
        self.assertFalse(self.validator.is_valid(["not", "an", "object"]))

    def test_document_without_service_request_definition_is_refused(self):
        with self.assertRaises(ValueError):
            ServiceRequestValidator({"$schema": "http://json-schema.org/draft-07/schema#", "definitions": {}})

    def test_invalid_schema_document_is_refused(self):
        with self.assertRaises(SchemaError):
            ServiceRequestValidator({"definitions": {"ServiceRequest": {"type": 12}}})


if __name__ == '__main__':
    unittest.main()
