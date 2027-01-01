"""
Proxy configuration (YAML, --config). Example (configs/filesystem.yaml):

    downstream:
      command: npx
      args: ["-y", "@modelcontextprotocol/server-filesystem@2.1.0", "{root}"]
    root: ../../demo-workspace          # relative to this file; --root overrides it
    agentshield:
      tool: filesystem                  # the registered AgentShield tool name
      sessionPrefix: "mcp-"
      reviewWaitSeconds: 45
    tools:
      read_text_file: { action: READ,  resourceFrom: path }
      move_file:      { action: WRITE, resourceFrom: [source, destination] }

"{root}" in downstream.args is replaced by the canonical root. A tool that is not listed under "tools" is
evaluated as EXECUTE on the resource "tool:<name>": never a silent ALLOW.

Tools whose target is not a file path use resourceTemplate (resources.py) instead (configs/github.yaml):

    downstream:
      command: docker
      args: ["run", "-i", "--rm", "-e", "GITHUB_PERSONAL_ACCESS_TOKEN", "<image>", "stdio", "--tools={tools}"]
      passEnv: [GITHUB_PERSONAL_ACCESS_TOKEN]   # names only; nothing else is added to the minimal environment
    allowedRepos: [owner/name]                  # empty or missing: no repository is allowed (--allow-repo adds one)
    unmappedTools: hide                         # or evaluate (as EXECUTE)
    uninspectableOutput: withhold               # or pass
    tools:
      add_issue_comment:
        action: EXTERNAL_REQUEST
        resourceTemplate: "{owner}/{repo}/issues/{issue_number:int}/comments"
        allowArguments: [body]                  # any argument not in the template or listed here is rejected
      issue_write:
        action: EXTERNAL_REQUEST
        resourceTemplate:                       # one template per value of an argument; other values are rejected
          argument: method
          values: { create: "{owner}/{repo}/issues/create", update: "{owner}/{repo}/issues/{issue_number:int}/update" }

"{tools}" in downstream.args is replaced by the mapped tool names. unmappedTools and uninspectableOutput default to
hide and withhold when any tool has a resourceTemplate, otherwise to evaluate and pass.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple

import yaml

from .resources import ResourceRejected, ResourceTemplate, TemplateError, parse_repo, parse_template

ACTIONS = ("READ", "WRITE", "DELETE", "EXECUTE", "EXTERNAL_REQUEST")
UNMAPPED_ACTION = "EXECUTE"
DEFAULT_SESSION_PREFIX = "mcp-"
DEFAULT_REVIEW_WAIT_SECONDS = 45.0
MAX_REVIEW_WAIT_SECONDS = 600.0
ROOT_PLACEHOLDER = "{root}"
TOOLS_PLACEHOLDER = "{tools}"

_PREFIX_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,31}$")
_NAME_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,255}$")
_ENV_NAME_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,127}")
_RESERVED_ENV_PREFIX = "AGENTSHIELD_"


class ConfigFileError(Exception):
    """The configuration file is missing or invalid. The proxy does not start."""


@dataclass(frozen=True)
class ToolMapping:
    action: str
    # Names of the arguments that hold resource paths. Empty: the resource is the root itself (".").
    resource_from: Tuple[str, ...] = ()
    # Templates by the value of `switch`, or a single one under None. Empty: resource_from applies.
    templates: Mapping[Optional[str], ResourceTemplate] = field(default_factory=dict)
    switch: Optional[str] = None
    allow_arguments: Tuple[str, ...] = ()

    @property
    def argument_names(self) -> frozenset:
        """Every argument a template tool accepts."""
        names = set(self.allow_arguments)
        for template in self.templates.values():
            names.update(template.names)
        if self.switch:
            names.add(self.switch)
        return frozenset(names)

    def render(self, arguments: Mapping[str, Any], allowed_repos: Mapping[str, str]) -> Tuple[str, Dict[str, Any]]:
        """(resource, arguments to forward) for a template tool. Raises ResourceRejected."""
        key = None
        accepted = set(self.allow_arguments)
        if self.switch:
            key = arguments.get(self.switch)
            accepted.add(self.switch)
            if not isinstance(key, str) or key not in self.templates:
                raise ResourceRejected(f"argument '{self.switch}' must be one of {', '.join(map(str, self.templates))}")
        template = self.templates[key]
        accepted.update(template.names)
        if not set(arguments) <= accepted:
            # Not named: an unknown argument name is caller-supplied text and would reach the log.
            raise ResourceRejected("the call has an argument this tool may not use here. Allowed: "
                                   + ", ".join(sorted(accepted)))
        return template.render(arguments, allowed_repos)


@dataclass(frozen=True)
class ProxyConfig:
    command: str
    args: Tuple[str, ...]
    root: Optional[str]            # canonical (realpath) allowed root; None only when every tool has a template
    tool: str                      # AgentShield tool name
    session_prefix: str = DEFAULT_SESSION_PREFIX
    review_wait_seconds: float = DEFAULT_REVIEW_WAIT_SECONDS
    tools: Dict[str, ToolMapping] = field(default_factory=dict)
    pass_env: Tuple[str, ...] = ()
    allowed_repos: Mapping[str, str] = field(default_factory=dict)   # lower-cased "owner/name" -> as configured
    hide_unmapped: bool = False
    withhold_uninspectable: bool = False

    def downstream_args(self) -> List[str]:
        return [arg.replace(ROOT_PLACEHOLDER, self.root or "").replace(TOOLS_PLACEHOLDER, ",".join(self.tools))
                for arg in self.args]

    def downstream_env(self, environ: Mapping[str, str]) -> Dict[str, str]:
        """The passEnv variables. Errors name variables, never values."""
        missing = [name for name in self.pass_env if not environ.get(name)]
        _require(not missing, f"environment variable(s) in downstream.passEnv are not set: {', '.join(missing)}")
        shield_key = environ.get("AGENTSHIELD_AGENT_API_KEY")
        for name in self.pass_env:
            _require(not shield_key or shield_key not in environ[name],
                     f"{name} holds the AgentShield key, which is never passed to the downstream server")
        return {name: environ[name] for name in self.pass_env}


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ConfigFileError(message)


def _mapping(name: str, raw) -> ToolMapping:
    _require(isinstance(raw, dict), f"tools.{name} must be a mapping with action and resourceFrom")
    unknown = set(raw) - {"action", "resourceFrom", "resourceTemplate", "allowArguments"}
    _require(not unknown, f"tools.{name} has unknown keys: {', '.join(sorted(unknown))}")
    action = raw.get("action")
    _require(action in ACTIONS, f"tools.{name}.action must be one of {', '.join(ACTIONS)}")
    if "resourceTemplate" in raw:
        _require("resourceFrom" not in raw, f"tools.{name} cannot have both resourceFrom and resourceTemplate")
        return _template_mapping(name, action, raw["resourceTemplate"], raw.get("allowArguments", []))
    _require("allowArguments" not in raw, f"tools.{name}.allowArguments needs a resourceTemplate")
    source = raw.get("resourceFrom")
    if source is None:
        names: Tuple[str, ...] = ()
    elif isinstance(source, str):
        names = (source,)
    elif isinstance(source, list) and source and all(isinstance(item, str) for item in source):
        names = tuple(source)
    else:
        raise ConfigFileError(f"tools.{name}.resourceFrom must be an argument name or a list of names")
    _require(all(item for item in names), f"tools.{name}.resourceFrom has an empty name")
    return ToolMapping(action=action, resource_from=names)


def _template_mapping(name: str, action: str, raw: Any, allow: Any) -> ToolMapping:
    where = f"tools.{name}.resourceTemplate"
    switch: Optional[str] = None
    texts: Dict[Optional[str], Any] = {None: raw}
    if isinstance(raw, dict):
        _require(set(raw) == {"argument", "values"} and isinstance(raw["argument"], str) and raw["argument"] != ""
                 and isinstance(raw["values"], dict) and len(raw["values"]) > 0
                 and all(isinstance(key, str) for key in raw["values"]),
                 f"{where} must be a template, or a mapping with argument and values (value -> template)")
        switch, texts = raw["argument"], raw["values"]
    templates: Dict[Optional[str], ResourceTemplate] = {}
    for key, text in texts.items():
        _require(isinstance(text, str) and text != "", f"{where} must be a template string")
        try:
            templates[key] = parse_template(text)
        except TemplateError as error:
            raise ConfigFileError(f"{where}: {error}") from None
        _require(switch not in templates[key].names, f"{where}.argument cannot also be a placeholder")
    _require(isinstance(allow, list) and all(isinstance(item, str) and item for item in allow),
             f"tools.{name}.allowArguments must be a list of argument names")
    return ToolMapping(action=action, templates=templates, switch=switch, allow_arguments=tuple(allow))


def _choice(data: dict, key: str, strict: str, lenient: str, strict_default: bool) -> bool:
    value = data.get(key, strict if strict_default else lenient)
    _require(value in (strict, lenient), f"{key} must be {strict} or {lenient}")
    return value == strict


def _pass_env(raw: Any) -> Tuple[str, ...]:
    _require(isinstance(raw, list) and all(isinstance(n, str) and _ENV_NAME_RE.fullmatch(n) for n in raw),
             "downstream.passEnv must be a list of environment variable names (never NAME=value)")
    _require(not any(n.upper().startswith(_RESERVED_ENV_PREFIX) for n in raw),
             "downstream.passEnv cannot name an AGENTSHIELD_ variable: they are never passed to the downstream server")
    return tuple(raw)


def _allowed_repos(raw: Any, extra: Sequence[str]) -> Dict[str, str]:
    raw = [] if raw is None else raw
    _require(isinstance(raw, list) and all(isinstance(item, str) for item in raw),
             "allowedRepos must be a list of owner/name")
    repos: Dict[str, str] = {}
    for item in [*raw, *extra]:
        try:
            parse_repo(item)
        except TemplateError as error:
            raise ConfigFileError(f"allowedRepos: {error}") from None
        repos.setdefault(item.lower(), item)
    return repos


def load_proxy_config(path: str, root_override: Optional[str] = None,
                      allow_repos: Sequence[str] = ()) -> ProxyConfig:
    try:
        with open(path, encoding="utf-8") as handle:
            data = yaml.safe_load(handle)
    except OSError as error:
        raise ConfigFileError(f"cannot read config {path}: {error.strerror}") from None
    except yaml.YAMLError:
        raise ConfigFileError(f"config {path} is not valid YAML") from None
    _require(isinstance(data, dict), "config must be a mapping")

    downstream = data.get("downstream")
    _require(isinstance(downstream, dict), "downstream must be a mapping with command and args")
    command = downstream.get("command")
    _require(isinstance(command, str) and command.strip() != "", "downstream.command is required")
    args = downstream.get("args", [])
    _require(isinstance(args, list) and all(isinstance(arg, str) for arg in args),
             "downstream.args must be a list of strings")

    pass_env = _pass_env(downstream.get("passEnv", []))

    raw_tools = data.get("tools") or {}
    _require(isinstance(raw_tools, dict), "tools must be a mapping")
    tools = {str(name): _mapping(str(name), raw) for name, raw in raw_tools.items()}
    has_templates = any(mapping.templates for mapping in tools.values())
    needs_root = not tools or not all(mapping.templates for mapping in tools.values())

    raw_root = root_override if root_override is not None else data.get("root")
    root: Optional[str] = None
    if raw_root is not None or needs_root:
        _require(isinstance(raw_root, str) and raw_root.strip() != "", "root is required (or pass --root)")
        root = os.path.expanduser(os.path.expandvars(raw_root))
        if not os.path.isabs(root) and root_override is None:
            root = os.path.join(os.path.dirname(os.path.abspath(path)), root)
        root = os.path.realpath(root)
        _require(os.path.isdir(root), f"root {root} is not a directory")
    else:
        _require(not any(ROOT_PLACEHOLDER in arg for arg in args), "downstream.args uses {root}, but root is not set")

    if data.get("allowedRepos") is not None or allow_repos:
        # An allowlist that some tool ignores would be a false promise.
        _require(has_templates and all(t.names_repo for m in tools.values() for t in m.templates.values())
                 and not needs_root, "with allowedRepos, every tool needs a resourceTemplate with {owner} and {repo}")
    allowed = _allowed_repos(data.get("allowedRepos"), allow_repos)

    shield = data.get("agentshield")
    _require(isinstance(shield, dict), "agentshield must be a mapping with tool")
    tool = shield.get("tool")
    _require(isinstance(tool, str) and _NAME_RE.match(tool) is not None, "agentshield.tool must be a tool name")
    prefix = shield.get("sessionPrefix", DEFAULT_SESSION_PREFIX)
    _require(isinstance(prefix, str) and prefix.endswith("-") and _PREFIX_RE.match(prefix) is not None,
             "agentshield.sessionPrefix must be lower-case letters, digits and '-', ending in '-'")
    wait = shield.get("reviewWaitSeconds", DEFAULT_REVIEW_WAIT_SECONDS)
    _require(isinstance(wait, (int, float)) and not isinstance(wait, bool) and 0 <= wait <= MAX_REVIEW_WAIT_SECONDS,
             f"agentshield.reviewWaitSeconds must be a number from 0 to {MAX_REVIEW_WAIT_SECONDS:g}")

    return ProxyConfig(command=command, args=tuple(args), root=root, tool=tool, session_prefix=prefix,
                       review_wait_seconds=float(wait), tools=tools, pass_env=pass_env, allowed_repos=allowed,
                       hide_unmapped=_choice(data, "unmappedTools", "hide", "evaluate", has_templates),
                       withhold_uninspectable=_choice(data, "uninspectableOutput", "withhold", "pass", has_templates))
