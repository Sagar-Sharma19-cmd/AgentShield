"""
The real console entry point as a subprocess, over stdio: stdout carries only MCP (the client could not talk to it
otherwise), the downstream never receives the agent key, and stderr never holds arguments, outputs or keys.
"""

from __future__ import annotations

import os
import subprocess
import sys
import textwrap

import pytest
from mcp import Client
from mcp.client.stdio import StdioServerParameters, stdio_client

from .conftest import text_of

pytestmark = pytest.mark.anyio

HERE = os.path.dirname(os.path.abspath(__file__))
SECRET_KEY = "ask_PROCESS-LEVEL-SECRET-KEY"
SECRET_ARG = "PROCESS-LEVEL-ARGUMENT-SECRET"


def write_config(tmp_path):
    root = tmp_path / "ws"
    root.mkdir()
    (root / "a.txt").write_text("x")
    config = tmp_path / "proxy.yaml"
    config.write_text(textwrap.dedent(f"""\
        downstream:
          command: {sys.executable}
          args: ["{os.path.join(HERE, 'fake_downstream_server.py')}"]
        root: ws
        agentshield:
          tool: filesystem
        tools:
          read_text_file: {{ action: READ, resourceFrom: path }}
        """))
    return config


async def run_proxy(tmp_path, env):
    config = write_config(tmp_path)
    stderr_path = tmp_path / "stderr.log"
    params = StdioServerParameters(command=sys.executable, args=["-m", "agentshield_mcp_proxy", "--config", str(config)],
                                   env=env)
    with open(stderr_path, "w") as errlog:
        async with Client(stdio_client(params, errlog=errlog), cache=None) as client:
            listing = await client.list_tools()
            result = await client.call_tool("read_text_file", {"path": "a.txt", "content": SECRET_ARG})
    return listing, result, stderr_path.read_text()


async def test_missing_credentials_start_and_fail_closed(tmp_path):
    listing, result, stderr = await run_proxy(tmp_path, {})
    assert [tool.name for tool in listing.tools] == ["read_text_file"]
    assert result.is_error and "not configured" in text_of(result)
    assert "AGENTSHIELD_AGENT_API_KEY" in text_of(result)
    assert "every tool call will be blocked" in stderr


async def test_unreachable_gateway_fails_closed_without_leaking(tmp_path):
    env = {"AGENTSHIELD_GATEWAY_URL": "http://127.0.0.1:9", "AGENTSHIELD_AGENT_ID": "claude-mcp-agent",
           "AGENTSHIELD_AGENT_API_KEY": SECRET_KEY}
    listing, result, stderr = await run_proxy(tmp_path, env)
    assert result.is_error and "GatewayUnavailable" in text_of(result)
    assert "DOWNSTREAM-OUTPUT-MARKER" not in text_of(result)
    assert "session mcp-" in stderr
    for forbidden in (SECRET_KEY, SECRET_ARG, "DOWNSTREAM-OUTPUT-MARKER"):
        assert forbidden not in stderr


def env_config(tmp_path):
    config = tmp_path / "env.yaml"
    config.write_text(textwrap.dedent(f"""\
        downstream:
          command: {sys.executable}
          args: ["{os.path.join(HERE, 'fake_env_server.py')}"]
          passEnv: [FAKE_GITHUB_TOKEN]
        agentshield: {{ tool: github }}
        tools:
          report: {{ action: READ, resourceTemplate: "{{owner}}/{{repo}}/x" }}
        """))
    return ["-m", "agentshield_mcp_proxy", "--config", str(config), "--allow-repo", "octo/demo"]


async def test_downstream_gets_only_the_named_variables_and_hidden_tools_stay_hidden(tmp_path):
    env = {"AGENTSHIELD_GATEWAY_URL": "http://127.0.0.1:9", "AGENTSHIELD_AGENT_ID": "claude-github-agent",
           "AGENTSHIELD_AGENT_API_KEY": SECRET_KEY, "FAKE_GITHUB_TOKEN": "FAKE-TOKEN-VALUE", "UNRELATED_SECRET": "x"}
    stderr_path = tmp_path / "stderr.log"
    params = StdioServerParameters(command=sys.executable, args=env_config(tmp_path), env=env)
    with open(stderr_path, "w") as errlog:
        async with Client(stdio_client(params, errlog=errlog), cache=None) as client:
            listing = await client.list_tools()
    assert [tool.name for tool in listing.tools] == ["report"]
    names = set(listing.tools[0].description.split())
    assert "FAKE_GITHUB_TOKEN" in names
    assert not any(name.startswith("AGENTSHIELD_") for name in names) and "UNRELATED_SECRET" not in names
    stderr = stderr_path.read_text()
    assert "allowed repositories: octo/demo" in stderr
    assert "FAKE-TOKEN-VALUE" not in stderr and SECRET_KEY not in stderr


def test_missing_downstream_variable_stops_startup_and_names_it(tmp_path):
    env = {key: value for key, value in os.environ.items() if key != "FAKE_GITHUB_TOKEN"}
    done = subprocess.run([sys.executable, *env_config(tmp_path)], env=env, capture_output=True, text=True, timeout=30,
                          check=False)
    assert done.returncode == 2 and "not set: FAKE_GITHUB_TOKEN" in done.stderr and done.stdout == ""
