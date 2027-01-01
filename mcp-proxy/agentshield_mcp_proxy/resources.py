"""
Resource templates: the AgentShield resource of a tool whose target is not a file path, built from its arguments.

    "{owner}/{repo}/issues[/{issue_number:int}]"

- {name} is an argument of the call. {name:kind} says what it may hold:
    segment (default)  one path segment: a string without "/", or a whole number
    path               a "/"-separated path; one leading and one trailing "/" are dropped
    ref                a git branch, tag or sha; may contain "/", never ":" or ".."
    int                a whole number above 0
  {owner} and {repo} are always checked as a GitHub owner and repository name, and against allowedRepos.
- [...] is an optional section holding exactly one argument. It is left out when that argument is absent, null or
  empty (and the argument is then not forwarded either). Every argument outside brackets is required.

render() returns the resource AND the arguments to forward, both built from the same checked values, so the evaluated
resource is exactly what runs. A bad value is rejected, never repaired into something else. Messages name arguments,
never values (they are logged).
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Any, Dict, List, Mapping, Optional, Tuple

from .paths import CallRejected

KINDS = ("segment", "path", "ref", "int")
OWNER_ARG = "owner"
REPO_ARG = "repo"

_TOKEN_RE = re.compile(r"\{([^{}\[\]]*)\}|([\[\]])|([^{}\[\]]+)|(.)", re.DOTALL)
_PLACEHOLDER_RE = re.compile(r"([A-Za-z_][A-Za-z0-9_]*)(?::([a-z]+))?")
_LITERAL_RE = re.compile(r"[A-Za-z0-9._/:-]+")
_OWNER_RE = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9_-]{0,98}[A-Za-z0-9])?")
_REPO_RE = re.compile(r"[A-Za-z0-9._-]{1,100}")
# "%" could be decoded again and "?" / "#" could end the path if a server builds a URL from the value.
_FORBIDDEN = {"\\": "a backslash", "%": "percent-encoding", "?": "'?'", "#": "'#'"}
_REF_FORBIDDEN = set(" ~^:*[")
_MAX_INT = 2 ** 53 - 1


class TemplateError(ValueError):
    """The template text is invalid (a configuration error)."""


class ResourceRejected(CallRejected):
    """An argument that names the resource is missing, malformed or not allowed."""


@dataclass(frozen=True)
class _Part:
    literal: str = ""
    name: Optional[str] = None
    kind: str = "segment"
    section: Optional[int] = None      # index of the optional section this part belongs to


@dataclass(frozen=True)
class ResourceTemplate:
    text: str
    parts: Tuple[_Part, ...]

    @property
    def names(self) -> Tuple[str, ...]:
        return tuple(p.name for p in self.parts if p.name)

    @property
    def required(self) -> Tuple[str, ...]:
        return tuple(p.name for p in self.parts if p.name and p.section is None)

    @property
    def names_repo(self) -> bool:
        return OWNER_ARG in self.names

    def render(self, arguments: Mapping[str, Any], allowed_repos: Mapping[str, str]) -> Tuple[str, Dict[str, Any]]:
        """(resource, arguments to forward). allowed_repos: lower-cased "owner/name" -> the configured spelling."""
        call = dict(arguments)
        if self.names_repo:
            call[OWNER_ARG], call[REPO_ARG] = check_repo(call.get(OWNER_ARG), call.get(REPO_ARG), allowed_repos)
        absent = set()
        for part in self.parts:
            if part.name is None or part.name in (OWNER_ARG, REPO_ARG):
                continue
            value = check_value(part.name, part.kind, call.get(part.name), optional=part.section is not None)
            if value is None:
                absent.add(part.section)
                call.pop(part.name, None)
            else:
                call[part.name] = value
        resource = "".join(str(call[p.name]) if p.name else p.literal
                           for p in self.parts if p.section is None or p.section not in absent)
        return resource, call


def parse_template(text: str) -> ResourceTemplate:
    parts: List[_Part] = []
    section: Optional[int] = None
    sections = 0
    for name, bracket, literal, other in _TOKEN_RE.findall(text):
        if bracket == "[":
            if section is not None:
                raise TemplateError("optional sections cannot be nested")
            section, sections = sections, sections + 1
        elif bracket == "]":
            if section is None:
                raise TemplateError("']' without '['")
            if sum(1 for p in parts if p.section == section and p.name) != 1:
                raise TemplateError("an optional section must hold exactly one argument")
            section = None
        elif literal:
            if not _LITERAL_RE.fullmatch(literal):
                raise TemplateError("literal text may hold only letters, digits and . _ / : -")
            parts.append(_Part(literal=literal, section=section))
        elif other:
            raise TemplateError("unbalanced '{' or '}'")
        else:
            match = _PLACEHOLDER_RE.fullmatch(name)
            if match is None:
                raise TemplateError("a placeholder must be {argument} or {argument:kind}")
            kind = match.group(2) or "segment"
            if kind not in KINDS:
                raise TemplateError(f"unknown kind '{kind}'; use {', '.join(KINDS)}")
            parts.append(_Part(name=match.group(1), kind=kind, section=section))
    if section is not None:
        raise TemplateError("'[' without ']'")
    template = ResourceTemplate(text=text, parts=tuple(parts))
    names = template.names
    if not names:
        raise TemplateError("a template needs at least one {argument}")
    if len(set(names)) != len(names):
        raise TemplateError("an argument may appear only once")
    if (OWNER_ARG in names) != (REPO_ARG in names):
        raise TemplateError("{owner} and {repo} must be used together")
    for part in parts:
        if part.name in (OWNER_ARG, REPO_ARG) and (part.section is not None or part.kind != "segment"):
            raise TemplateError("{owner} and {repo} are always required single segments")
    return template


def parse_repo(text: str) -> Tuple[str, str]:
    """("owner", "name") from "owner/name". Raises TemplateError when it is not a valid GitHub repository name."""
    owner, slash, name = text.partition("/")
    if not slash or not _valid_owner(owner) or not _valid_repo(name):
        raise TemplateError("a repository must be written owner/name")
    return owner, name


def _valid_owner(value: str) -> bool:
    return _OWNER_RE.fullmatch(value) is not None


def _valid_repo(value: str) -> bool:
    return _REPO_RE.fullmatch(value) is not None and value not in (".", "..")


def check_repo(owner: Any, repo: Any, allowed_repos: Mapping[str, str]) -> Tuple[str, str]:
    """The configured spelling of an allowed repository. GitHub names are case-insensitive, so the lookup is too."""
    for name, value, valid in ((OWNER_ARG, owner, _valid_owner), (REPO_ARG, repo, _valid_repo)):
        if value is None or value == "":
            raise ResourceRejected(f"argument '{name}' is missing")
        if not isinstance(value, str) or not valid(value):
            raise ResourceRejected(f"argument '{name}' is not a valid GitHub {name} name")
    configured = allowed_repos.get(f"{owner}/{repo}".lower())
    if configured is None:
        raise ResourceRejected("this repository is not in allowedRepos")
    spelled_owner, _, spelled_repo = configured.partition("/")
    return spelled_owner, spelled_repo


def check_value(name: str, kind: str, value: Any, *, optional: bool) -> Any:
    """The checked value to use in the resource and to forward, or None for an absent optional argument."""
    if kind == "path" and isinstance(value, str):
        value = value[1:] if value.startswith("/") else value
        value = value[:-1] if value.endswith("/") else value
    if value is None or value == "":
        if optional:
            return None
        raise ResourceRejected(f"argument '{name}' is missing")

    if kind == "int" or (kind == "segment" and not isinstance(value, str)):
        if isinstance(value, float) and value.is_integer():
            value = int(value)     # JSON has one number type: 5.0 is 5
        if isinstance(value, bool) or not isinstance(value, int) or not 0 < value <= _MAX_INT:
            raise ResourceRejected(f"argument '{name}' must be a whole number above 0")
        return value

    if not isinstance(value, str):
        raise ResourceRejected(f"argument '{name}' must be a string")
    if value != value.strip():
        raise ResourceRejected(f"argument '{name}' starts or ends with white space")
    if any(unicodedata.category(c)[0] == "C" or unicodedata.category(c) in ("Zl", "Zp") for c in value):
        raise ResourceRejected(f"argument '{name}' contains a control or invisible character")
    if unicodedata.normalize("NFC", value) != value:
        raise ResourceRejected(f"argument '{name}' is not in normal Unicode form (NFC)")
    for char, what in _FORBIDDEN.items():
        if char in value:
            raise ResourceRejected(f"argument '{name}' contains {what}")
    if kind == "segment" and "/" in value:
        raise ResourceRejected(f"argument '{name}' contains '/'")
    segments = value.split("/")
    if "" in segments:
        raise ResourceRejected(f"argument '{name}' contains an empty path segment")
    if "." in segments or ".." in segments:
        raise ResourceRejected(f"argument '{name}' contains a '.' or '..' segment")
    if any(s != s.strip() for s in segments):
        raise ResourceRejected(f"argument '{name}' has a path segment that starts or ends with white space")
    if kind == "path" and ":" in value:
        raise ResourceRejected(f"argument '{name}' contains ':'")   # ":" separates a ref from a path in templates
    if kind == "ref" and (".." in value or "@{" in value or value.startswith("-") or _REF_FORBIDDEN & set(value)):
        raise ResourceRejected(f"argument '{name}' is not a valid git ref")
    return value
