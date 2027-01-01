from __future__ import annotations

import os
import textwrap

import pytest

from agentshield_mcp_proxy.config import ConfigFileError, load_proxy_config
from agentshield_mcp_proxy.paths import PathRejected, canonicalize

HERE = os.path.dirname(os.path.abspath(__file__))
SHIPPED = os.path.join(HERE, os.pardir, "configs", "filesystem.yaml")


def test_shipped_filesystem_config_loads_and_points_at_the_demo_workspace():
    config = load_proxy_config(SHIPPED)
    assert config.root == os.path.realpath(os.path.join(HERE, os.pardir, os.pardir, "demo-workspace"))
    assert config.tool == "filesystem" and config.session_prefix == "mcp-" and config.review_wait_seconds == 45
    reads = {"read_text_file", "read_file", "read_multiple_files", "list_directory", "directory_tree",
             "search_files", "get_file_info"}
    writes = {"write_file", "edit_file", "create_directory", "move_file"}
    assert {name for name, m in config.tools.items() if m.action == "READ"} >= reads
    assert {name for name, m in config.tools.items() if m.action == "WRITE"} == writes
    assert config.tools["read_multiple_files"].resource_from == ("paths",)
    assert config.tools["move_file"].resource_from == ("source", "destination")
    assert "read_media_file" not in config.tools
    assert config.downstream_args()[-1] == config.root


def write(tmp_path, body: str):
    (tmp_path / "ws").mkdir(exist_ok=True)
    path = tmp_path / "c.yaml"
    path.write_text(textwrap.dedent(body))
    return str(path)


BASE = """\
downstream: {command: npx, args: ["{root}"]}
root: ws
agentshield: {tool: filesystem}
"""


@pytest.mark.parametrize("extra, message", [
    ("tools: {x: {action: SUDO}}", "action must be one of"),
    ("tools: {x: {action: READ, resourceFrom: 3}}", "resourceFrom"),
    ("tools: {x: {action: READ, oops: 1}}", "unknown keys"),
])
def test_invalid_tool_mappings_are_rejected(tmp_path, extra, message):
    with pytest.raises(ConfigFileError, match=message):
        load_proxy_config(write(tmp_path, BASE + extra))


def test_invalid_prefix_and_wait_are_rejected(tmp_path):
    with pytest.raises(ConfigFileError, match="sessionPrefix"):
        load_proxy_config(write(tmp_path, BASE.replace("{tool: filesystem}", "{tool: filesystem, sessionPrefix: MCP}")))
    with pytest.raises(ConfigFileError, match="reviewWaitSeconds"):
        load_proxy_config(write(tmp_path, BASE.replace("{tool: filesystem}", "{tool: f, reviewWaitSeconds: -1}")))


def test_missing_root_directory_is_rejected(tmp_path):
    with pytest.raises(ConfigFileError, match="not a directory"):
        load_proxy_config(write(tmp_path, BASE.replace("root: ws", "root: nope")))


def test_root_override_and_placeholder(tmp_path):
    other = tmp_path / "other"
    other.mkdir()
    config = load_proxy_config(write(tmp_path, BASE), root_override=str(other))
    assert config.root == os.path.realpath(other)
    assert config.downstream_args() == [config.root]


def test_canonicalize(tmp_path):
    root = os.path.realpath(tmp_path)
    assert canonicalize(root, "docs/../.env").relative == ".env"
    assert canonicalize(root, ".").relative == "."
    assert canonicalize(root, root + "/a/b").relative == "a/b"
    assert canonicalize(root, "a/./b/../c").absolute == os.path.join(root, "a", "c")
    for bad in ("..", "../x", "/", "a/../../x", "a\x00b", "  "):
        with pytest.raises(PathRejected):
            canonicalize(root, bad)
    # a sibling directory that shares the root's name as a prefix is outside
    with pytest.raises(PathRejected):
        canonicalize(root, root + "-evil/x")


# ---------------------------------------------------------------- templates, allowedRepos, passEnv


TEMPLATE_BASE = """\
downstream: {command: docker, args: ["--tools={tools}"], passEnv: [MY_TOKEN]}
agentshield: {tool: github}
"""
ONE = 'tools: {t: {action: READ, resourceTemplate: "{owner}/{repo}/x"}}\n'


def test_template_config_needs_no_root_and_is_strict_by_default(tmp_path):
    config = load_proxy_config(write(tmp_path, TEMPLATE_BASE + "allowedRepos: [Octo/Demo]\n" + ONE), allow_repos=["a/b"])
    assert config.root is None and config.hide_unmapped and config.withhold_uninspectable
    assert config.allowed_repos == {"octo/demo": "Octo/Demo", "a/b": "a/b"}
    assert config.downstream_args() == ["--tools=t"]


def test_path_config_keeps_its_behaviour(tmp_path):
    config = load_proxy_config(write(tmp_path, BASE + "tools: {x: {action: READ, resourceFrom: path}}"))
    assert not config.hide_unmapped and not config.withhold_uninspectable
    assert config.pass_env == () and config.downstream_env({"ANY": "x"}) == {}


@pytest.mark.parametrize("body, message", [
    (TEMPLATE_BASE, "root is required"),                                                        # no tools at all
    (TEMPLATE_BASE + "tools: {t: {action: READ, resourceFrom: path}}", "root is required"),
    (TEMPLATE_BASE + ONE.replace("}}\n", "}, u: {action: READ}}\n"), "root is required"),       # one path-based tool
    (TEMPLATE_BASE.replace("{tools}", "{root}") + ONE, "root is not set"),
    (TEMPLATE_BASE + ONE.replace("READ,", "READ, resourceFrom: a,"), "both"),
    (TEMPLATE_BASE + "tools: {t: {action: READ, resourceTemplate: '{owner}/x'}}", "used together"),
    (TEMPLATE_BASE + "tools: {t: {action: READ, resourceTemplate: {argument: m, values: {}}}}", "argument and values"),
    (TEMPLATE_BASE + "tools: {t: {action: READ, resourceTemplate: {argument: m, values: {a: '{m}'}}}}", "placeholder"),
    (TEMPLATE_BASE + "allowedRepos: [a/b]\ntools: {t: {action: READ, resourceTemplate: 'x/{id}'}}", "every tool needs"),
    (TEMPLATE_BASE + "allowedRepos: ['a/*']\n" + ONE, "owner/name"),
    (TEMPLATE_BASE + "allowedRepos: a/b\n" + ONE, "must be a list"),
    (TEMPLATE_BASE + "unmappedTools: allow\n" + ONE, "unmappedTools"),
    (TEMPLATE_BASE + "uninspectableOutput: maybe\n" + ONE, "uninspectableOutput"),
    (TEMPLATE_BASE.replace("MY_TOKEN", '"MY_TOKEN=abc"') + ONE, "never NAME=value"),
    (TEMPLATE_BASE.replace("MY_TOKEN", "AGENTSHIELD_AGENT_API_KEY") + ONE, "never passed"),
])
def test_invalid_template_configs(tmp_path, body, message):
    with pytest.raises(ConfigFileError, match=message):
        load_proxy_config(write(tmp_path, body))


def test_downstream_env_holds_only_the_named_variables(tmp_path):
    config = load_proxy_config(write(tmp_path, TEMPLATE_BASE + ONE))
    environ = {"MY_TOKEN": "value-1", "AGENTSHIELD_AGENT_API_KEY": "ask_key", "AWS_SECRET": "x"}
    assert config.downstream_env(environ) == {"MY_TOKEN": "value-1"}
    with pytest.raises(ConfigFileError, match="not set: MY_TOKEN"):
        config.downstream_env({})
    with pytest.raises(ConfigFileError) as caught:       # the key under another name
        config.downstream_env({**environ, "MY_TOKEN": "ask_key"})
    assert "MY_TOKEN" in str(caught.value) and "ask_key" not in str(caught.value)
