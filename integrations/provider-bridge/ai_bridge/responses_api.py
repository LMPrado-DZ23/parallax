"""Minimal OpenAI Responses API compatibility layer for Codex clients."""
import json
import uuid
import time


def stream_from_chat(lines, requested_model: str):
    """Translate Chat Completions SSE lines to incremental Responses events."""
    response_id = "resp_" + uuid.uuid4().hex
    item_id = "msg_" + uuid.uuid4().hex
    created_at = int(time.time())
    text_parts = []
    tool_calls = {}
    next_output_index = 0
    text_output_index = None
    usage = {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0}
    finish_reason = None
    saw_done = False
    started = False

    def event(name, payload):
        return "event: " + name + "\ndata: " + json.dumps(payload, ensure_ascii=False) + "\n\n"

    def response(status, output=None):
        return {
            "id": response_id, "object": "response", "created_at": created_at,
            "status": status, "error": None, "incomplete_details": None,
            "model": requested_model, "output": output or [],
            "output_text": "".join(text_parts), "usage": dict(usage),
        }

    yield event("response.created", {"type": "response.created", "response": response("in_progress")})

    def output_item(status):
        text = "".join(text_parts)
        part = {"type": "output_text", "text": text, "annotations": []}
        return {"id": item_id, "type": "message", "status": status,
                "role": "assistant", "content": [part]}, part

    def close_partial_item():
        item, part = output_item("incomplete")
        yield event("response.output_text.done", {
            "type": "response.output_text.done", "item_id": item_id,
            "output_index": text_output_index, "content_index": 0, "text": part["text"]})
        yield event("response.content_part.done", {
            "type": "response.content_part.done", "item_id": item_id,
            "output_index": text_output_index, "content_index": 0, "part": part})
        yield event("response.output_item.done", {
            "type": "response.output_item.done", "output_index": text_output_index, "item": item})
        return item

    yield_error = False
    try:
        for line in lines:
            if not line or not line.startswith("data:"):
                continue
            raw = line[5:].strip()
            if raw == "[DONE]":
                saw_done = True
                break
            if not raw:
                continue
            try:
                chunk = json.loads(raw)
            except (TypeError, ValueError) as exc:
                raise RuntimeError("Upstream sent malformed streaming JSON") from exc
            if not isinstance(chunk, dict):
                raise RuntimeError("Upstream sent an invalid streaming chunk")
            if chunk.get("error"):
                raise RuntimeError("Upstream reported a streaming error")
            u = chunk.get("usage") or {}
            if not isinstance(u, dict):
                raise RuntimeError("Upstream sent invalid streaming usage")
            next_usage = {}
            for key, source in (("input_tokens", "prompt_tokens"), ("output_tokens", "completion_tokens"),
                                ("total_tokens", "total_tokens")):
                value = u.get(source, usage[key])
                if not isinstance(value, int) or isinstance(value, bool) or value < 0:
                    raise RuntimeError("Upstream sent invalid streaming usage")
                next_usage[key] = value
            usage.update(next_usage)
            choices = chunk.get("choices") or []
            if not isinstance(choices, list):
                raise RuntimeError("Upstream sent invalid streaming choices")
            if not choices:
                continue
            choice = choices[0]
            if not isinstance(choice, dict):
                raise RuntimeError("Upstream sent an invalid streaming choice")
            delta = choice.get("delta") or {}
            if not isinstance(delta, dict):
                raise RuntimeError("Upstream sent an invalid streaming delta")
            streamed_calls = delta.get("tool_calls", [])
            if not isinstance(streamed_calls, list):
                raise RuntimeError("Upstream sent invalid streaming tool calls")
            for call_delta in streamed_calls:
                if not isinstance(call_delta, dict):
                    raise RuntimeError("Upstream sent an invalid streaming tool call")
                index = call_delta.get("index")
                if not isinstance(index, int) or isinstance(index, bool) or index < 0:
                    raise RuntimeError("Upstream sent an invalid streaming tool call index")
                function = call_delta.get("function", {})
                if not isinstance(function, dict):
                    raise RuntimeError("Upstream sent an invalid streaming function")
                if "type" in call_delta and call_delta["type"] != "function":
                    raise RuntimeError("Upstream sent an unsupported streaming tool type")
                call_id = call_delta.get("id")
                name_part = function.get("name", "")
                arguments_part = function.get("arguments", "")
                if call_id is not None and (not isinstance(call_id, str) or not call_id):
                    raise RuntimeError("Upstream sent an invalid streaming tool call id")
                if not isinstance(name_part, str) or not isinstance(arguments_part, str):
                    raise RuntimeError("Upstream sent invalid streaming function fragments")
                call = tool_calls.setdefault(index, {
                    "id": None, "name": "", "arguments": "", "item_id": None,
                    "output_index": None,
                })
                had_output_item = call["item_id"] is not None
                if call_id is not None:
                    if call["id"] is not None and call["id"] != call_id:
                        raise RuntimeError("Upstream changed a streaming tool call id")
                    call["id"] = call_id
                call["name"] += name_part
                call["arguments"] += arguments_part
                if call["id"] and call["name"] and not had_output_item:
                    call["item_id"] = "fc_" + uuid.uuid4().hex
                    call["output_index"] = next_output_index
                    next_output_index += 1
                    item = {"id": call["item_id"], "type": "function_call", "status": "in_progress",
                            "call_id": call["id"], "name": call["name"], "arguments": ""}
                    yield event("response.output_item.added", {
                        "type": "response.output_item.added",
                        "output_index": call["output_index"], "item": item})
                    if call["arguments"]:
                        yield event("response.function_call_arguments.delta", {
                            "type": "response.function_call_arguments.delta",
                            "item_id": call["item_id"], "output_index": call["output_index"],
                            "delta": call["arguments"]})
                elif had_output_item and arguments_part:
                    yield event("response.function_call_arguments.delta", {
                        "type": "response.function_call_arguments.delta",
                        "item_id": call["item_id"], "output_index": call["output_index"],
                        "delta": arguments_part})
            text = delta.get("content")
            if isinstance(text, list):
                text = "".join(str(part.get("text", "")) for part in text if isinstance(part, dict))
            if text is not None and not isinstance(text, str):
                raise RuntimeError("Upstream sent invalid streaming text")
            if choice.get("finish_reason") is not None:
                finish_reason = choice["finish_reason"]
            if text:
                if not started:
                    started = True
                    text_output_index = next_output_index
                    next_output_index += 1
                    item = {"id": item_id, "type": "message", "status": "in_progress",
                            "role": "assistant", "content": []}
                    yield event("response.output_item.added", {
                        "type": "response.output_item.added", "output_index": text_output_index, "item": item})
                    yield event("response.content_part.added", {
                        "type": "response.content_part.added", "item_id": item_id,
                        "output_index": text_output_index, "content_index": 0,
                        "part": {"type": "output_text", "text": "", "annotations": []}})
                text_parts.append(text)
                yield event("response.output_text.delta", {
                    "type": "response.output_text.delta", "item_id": item_id,
                    "output_index": text_output_index, "content_index": 0, "delta": text})
        if not saw_done or finish_reason is None:
            raise RuntimeError("Upstream stream ended before a valid terminal marker")
    except Exception as exc:
        failure_message = ("Upstream streamed tool calls that cannot be represented."
                           if isinstance(exc, ValueError) else "The upstream response stream failed.")
        yield event("error", {"type": "error", "error": {
            "type": "server_error", "message": failure_message}})
        output = []
        if started:
            partial_item = yield from close_partial_item()
            output = [partial_item]
        failed_response = response("failed", output)
        failed_response["error"] = {"type": "server_error", "message": failure_message}
        yield event("response.failed", {"type": "response.failed", "response": failed_response})
        yield_error = True
    if yield_error:
        return
    for call in tool_calls.values():
        if not call["id"] or not call["name"]:
            failure_message = "The upstream response stream failed."
            yield event("error", {"type": "error", "error": {
                "type": "server_error", "message": failure_message}})
            failed_response = response("failed", [])
            failed_response["error"] = {"type": "server_error", "message": failure_message}
            yield event("response.failed", {"type": "response.failed", "response": failed_response})
            return
    full_text = "".join(text_parts)
    output_entries = []
    if started:
        item, part = output_item("completed")
        yield event("response.output_text.done", {
            "type": "response.output_text.done", "item_id": item_id,
            "output_index": text_output_index, "content_index": 0, "text": full_text})
        yield event("response.content_part.done", {
            "type": "response.content_part.done", "item_id": item_id,
            "output_index": text_output_index, "content_index": 0, "part": part})
        yield event("response.output_item.done", {
            "type": "response.output_item.done", "output_index": text_output_index, "item": item})
        output_entries.append((text_output_index, item))
    for index in sorted(tool_calls):
        call = tool_calls[index]
        item_id = call["item_id"]
        output_index = call["output_index"]
        item = {"id": item_id, "type": "function_call", "status": "in_progress",
                "call_id": call["id"], "name": call["name"], "arguments": ""}
        yield event("response.function_call_arguments.done", {
            "type": "response.function_call_arguments.done", "item_id": item_id,
            "output_index": output_index, "arguments": call["arguments"]})
        item["status"] = "completed"
        item["arguments"] = call["arguments"]
        yield event("response.output_item.done", {
            "type": "response.output_item.done", "output_index": output_index, "item": item})
        output_entries.append((output_index, item))
    output = [item for _, item in sorted(output_entries, key=lambda entry: entry[0])]
    if finish_reason is None and not saw_done:
        raise RuntimeError("Upstream stream ended without a finish reason")
    incomplete = finish_reason in ("length", "content_filter")
    final_response = response("incomplete" if incomplete else "completed", output)
    if incomplete:
        final_response["incomplete_details"] = {
            "reason": "max_output_tokens" if finish_reason == "length" else "content_filter"}
    final_event = "response.incomplete" if incomplete else "response.completed"
    yield event(final_event, {"type": final_event, "response": final_response})


def to_chat_request(data: dict, upstream_model: str, supports_reasoning: bool = False) -> dict:
    messages = []
    instructions = data.get("instructions")
    if instructions:
        messages.append({"role": "system", "content": instructions})

    input_items = data.get("input", "")
    if isinstance(input_items, str):
        if input_items:
            messages.append({"role": "user", "content": input_items})
    elif isinstance(input_items, list):
        # Chat Completions requires one assistant message carrying every
        # tool_call of a turn, followed by the tool messages for all of them.
        # The Responses API lists each call as its own item, so consecutive
        # function_call items are buffered and flushed as a single message.
        pending_calls = []

        def flush_calls():
            if pending_calls:
                messages.append({
                    "role": "assistant",
                    "content": None,
                    "tool_calls": list(pending_calls),
                })
                pending_calls.clear()

        for item in input_items:
            if not isinstance(item, dict):
                continue
            kind = item.get("type", "message")
            if kind == "function_call":
                pending_calls.append({
                    "id": str(item.get("call_id") or item.get("id") or uuid.uuid4().hex),
                    "type": "function",
                    "function": {
                        "name": str(item.get("name", "")),
                        "arguments": str(item.get("arguments", "{}")),
                    },
                })
                continue
            flush_calls()
            if kind == "function_call_output":
                output = item.get("output", "")
                if not isinstance(output, str):
                    output = json.dumps(output, ensure_ascii=False)
                messages.append({
                    "role": "tool",
                    "tool_call_id": str(item.get("call_id", "")),
                    "content": output,
                })
                continue
            role = item.get("role", "user")
            # Several OpenAI-compatible upstreams (including DeepSeek) reject
            # the Responses API's "developer" role. Preserve its priority by
            # mapping it to the nearest supported Chat Completions role.
            if role == "developer":
                role = "system"
            content = item.get("content", "")
            if isinstance(content, list):
                pieces = []
                for part in content:
                    if not isinstance(part, dict):
                        continue
                    if part.get("type") in ("input_text", "output_text", "text"):
                        pieces.append(str(part.get("text", "")))
                    elif part.get("type") == "input_image":
                        raise ValueError("O proxy ainda não traduz imagens do formato Responses API.")
                content = "\n".join(pieces)
            if role in ("system", "developer", "user", "assistant"):
                messages.append({"role": role, "content": content})
        flush_calls()

    if not messages:
        messages = [{"role": "user", "content": ""}]

    request = {"model": upstream_model, "messages": messages, "stream": False}
    for source, target in (
        ("temperature", "temperature"),
        ("top_p", "top_p"),
        ("max_output_tokens", "max_tokens"),
        ("tools", "tools"),
        ("tool_choice", "tool_choice"),
        ("parallel_tool_calls", "parallel_tool_calls"),
    ):
        if source in data:
            request[target] = data[source]
    if isinstance(data.get("tools"), list):
        tools = []
        for tool in data["tools"]:
            if not isinstance(tool, dict):
                continue
            if tool.get("type") == "function":
                tools.append({
                    "type": "function",
                    "function": {
                        "name": tool.get("name", ""),
                        "description": tool.get("description", ""),
                        "parameters": tool.get("parameters", {"type": "object", "properties": {}}),
                        **({"strict": tool["strict"]} if "strict" in tool else {}),
                    },
                })
        request["tools"] = tools
    choice = data.get("tool_choice")
    if isinstance(choice, dict) and choice.get("type") == "function" and "name" in choice:
        # Responses uses a flat function selector; Chat Completions nests it.
        request["tool_choice"] = {"type": "function", "function": {"name": choice["name"]}}
    reasoning = data.get("reasoning")
    # Most OpenAI-compatible chat backends reject an effort they do not know
    # (Ollama answers 400 "does not support thinking"), so the field is only
    # forwarded when the provider is explicitly declared reasoning-capable.
    if supports_reasoning and isinstance(reasoning, dict) and reasoning.get("effort"):
        request["reasoning_effort"] = reasoning["effort"]
    return request


def from_chat_response(data: dict, requested_model: str) -> dict:
    choice = (data.get("choices") or [{}])[0]
    message = choice.get("message") or {}
    output = []
    text = message.get("content")
    if isinstance(text, list):
        text = "".join(str(part.get("text", "")) for part in text if isinstance(part, dict))
    if text:
        output.append({
            "id": "msg_" + uuid.uuid4().hex,
            "type": "message",
            "status": "completed",
            "role": "assistant",
            "content": [{"type": "output_text", "text": str(text), "annotations": []}],
        })
    for call in (message.get("tool_calls") or []):
        function = call.get("function") or {}
        output.append({
            "id": str(call.get("id") or "fc_" + uuid.uuid4().hex),
            "type": "function_call",
            "status": "completed",
            "call_id": str(call.get("id") or uuid.uuid4().hex),
            "name": str(function.get("name", "")),
            "arguments": str(function.get("arguments", "{}")),
        })
    usage = data.get("usage") or {}
    return {
        "id": "resp_" + uuid.uuid4().hex,
        "object": "response",
        "created_at": int(time.time()),
        "status": "completed",
        "error": None,
        "incomplete_details": None,
        "model": requested_model,
        "output": output,
        "output_text": str(text or ""),
        "usage": {
            "input_tokens": int(usage.get("prompt_tokens", 0) or 0),
            "output_tokens": int(usage.get("completion_tokens", 0) or 0),
            "total_tokens": int(usage.get("total_tokens", 0) or 0),
        },
    }


def as_sse(response: dict):
    """Emit a Responses-style SSE sequence after the upstream response completes."""
    yield "event: response.created\ndata: " + json.dumps({
        "type": "response.created",
        "response": {**response, "status": "in_progress", "output": []},
    }) + "\n\n"
    for output_index, item in enumerate(response.get("output", [])):
        item_id = item.get("id", "item_" + uuid.uuid4().hex)
        if item.get("type") == "message":
            initial = {**item, "status": "in_progress", "content": []}
            yield "event: response.output_item.added\ndata: " + json.dumps({
                "type": "response.output_item.added", "output_index": output_index, "item": initial,
            }) + "\n\n"
            for content_index, part in enumerate(item.get("content", [])):
                yield "event: response.content_part.added\ndata: " + json.dumps({
                    "type": "response.content_part.added", "item_id": item_id,
                    "output_index": output_index, "content_index": content_index,
                    "part": {"type": "output_text", "text": "", "annotations": []},
                }) + "\n\n"
                text = part.get("text", "")
                if text:
                    yield "event: response.output_text.delta\ndata: " + json.dumps({
                        "type": "response.output_text.delta", "item_id": item_id,
                        "output_index": output_index, "content_index": content_index, "delta": text,
                    }) + "\n\n"
                yield "event: response.output_text.done\ndata: " + json.dumps({
                    "type": "response.output_text.done", "item_id": item_id,
                    "output_index": output_index, "content_index": content_index, "text": text,
                }) + "\n\n"
                yield "event: response.content_part.done\ndata: " + json.dumps({
                    "type": "response.content_part.done", "item_id": item_id,
                    "output_index": output_index, "content_index": content_index,
                    "part": part,
                }) + "\n\n"
            yield "event: response.output_item.done\ndata: " + json.dumps({
                "type": "response.output_item.done", "output_index": output_index, "item": item,
            }) + "\n\n"
        else:
            yield "event: response.output_item.added\ndata: " + json.dumps({
                "type": "response.output_item.added", "output_index": output_index,
                "item": {**item, "status": "in_progress"},
            }) + "\n\n"
            yield "event: response.output_item.done\ndata: " + json.dumps({
                "type": "response.output_item.done", "output_index": output_index, "item": item,
            }) + "\n\n"
    yield "event: response.completed\ndata: " + json.dumps({
        "type": "response.completed", "response": response,
    }) + "\n\n"
