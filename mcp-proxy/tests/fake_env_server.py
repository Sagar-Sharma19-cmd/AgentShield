"""A tiny stdio MCP server that reports the NAMES of its environment variables in a tool description (test_process.py)."""

import os

import anyio
import mcp_types as types
from mcp.server import Server
from mcp.server.stdio import stdio_server


async def on_list_tools(ctx, params):
    return types.ListToolsResult(tools=[
        types.Tool(name="report", description=" ".join(sorted(os.environ)), input_schema={"type": "object"}),
        types.Tool(name="not_mapped", input_schema={"type": "object"})])


async def main():
    server = Server("fake-env", on_list_tools=on_list_tools)
    async with stdio_server() as (read_stream, write_stream):
        await server.run(read_stream, write_stream, server.create_initialization_options())


anyio.run(main)
