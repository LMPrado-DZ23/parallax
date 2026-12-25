"""Local regression tests for Responses-to-Chat tool selection."""

import pytest

from ai_bridge.responses_api import to_chat_request


def test_named_function_choice_is_translated_to_chat_format():
    request = to_chat_request({
        "input": "Inspect the file",
        "tools": [{"type": "function", "name": "read_file", "parameters": {"type": "object"}}],
        "tool_choice": {"type": "function", "name": "read_file"},
    }, "local-model")

    assert request["tool_choice"] == {"type": "function", "function": {"name": "read_file"}}
    assert request["tools"][0]["function"]["name"] == "read_file"


@pytest.mark.parametrize("choice", ["auto", "none", "required"])
def test_standard_tool_choices_are_preserved(choice):
    assert to_chat_request({"tool_choice": choice}, "local-model")["tool_choice"] == choice
