"""Resource templates: parsing, optional sections, value validation, allowedRepos."""

from __future__ import annotations

import pytest

from agentshield_mcp_proxy.resources import ResourceRejected, TemplateError, parse_template

ALLOWED = {"octo-org/demo.app": "Octo-Org/demo.app"}
REPO = {"owner": "Octo-Org", "repo": "demo.app"}


def render(text, **arguments):
    return parse_template(text).render({**REPO, **arguments}, ALLOWED)


def test_template_builds_the_resource_and_the_forwarded_arguments():
    resource, call = render("{owner}/{repo}/issues/{issue_number}", issue_number=7, body="x")
    assert resource == "Octo-Org/demo.app/issues/7"
    assert call == {**REPO, "issue_number": 7, "body": "x"}


@pytest.mark.parametrize("arguments, resource, forwarded", [
    ({}, "contents/", {}),
    ({"path": None, "ref": ""}, "contents/", {}),                       # absent, null and empty are all left out
    ({"path": "/"}, "contents/", {}),
    ({"path": "/src/a.py"}, "contents/src/a.py", {"path": "src/a.py"}),
    ({"path": "src/"}, "contents/src", {"path": "src"}),
    ({"path": ".env", "ref": "refs/heads/main"}, "contents/refs/heads/main:.env",
     {"path": ".env", "ref": "refs/heads/main"}),
    ({"path": "app/[...slug]/page.tsx"}, "contents/app/[...slug]/page.tsx", {"path": "app/[...slug]/page.tsx"}),
])
def test_optional_sections(arguments, resource, forwarded):
    rendered, call = render("{owner}/{repo}/contents/[{ref:ref}:][{path:path}]", **arguments)
    assert rendered == "Octo-Org/demo.app/" + resource
    assert call == {**REPO, **forwarded}


@pytest.mark.parametrize("path", [
    "..", "a/../.env", "./.env", "a/./b", "a//b", "a\\b", "%2e%2e/x", ".env%00", "a\x00b", "a\nb", "a\x7fb", ".env\u200b",
    "\u202e.env", ".env ", " .env", "a /b", "a:b", "x?ref=main", "x#y", "//x", "e\u0301", 5, True, ["a"], {"a": 1},
])
def test_bad_paths_are_rejected_without_repeating_the_value(path):
    with pytest.raises(ResourceRejected) as caught:
        render("{owner}/{repo}/contents/{path:path}", path=path)
    assert "'path'" in str(caught.value)
    if isinstance(path, str) and len(path) > 3:
        assert path not in str(caught.value)


@pytest.mark.parametrize("value", [None, ""])
def test_missing_required_value_is_rejected(value):
    for template in ("{owner}/{repo}/contents/{path:path}", "{owner}/{repo}/x/{path}", "{owner}/{repo}/x/{path:int}"):
        with pytest.raises(ResourceRejected, match="missing"):
            render(template, path=value)


@pytest.mark.parametrize("number", [0, -1, 1.5, True, "7", "07", "7/../8", [7], 2 ** 53, float("inf")])
def test_bad_numbers_are_rejected(number):
    with pytest.raises(ResourceRejected, match="whole number"):
        render("{owner}/{repo}/issues/{n:int}", n=number)


def test_integral_float_is_forwarded_as_the_evaluated_number():
    resource, call = render("{owner}/{repo}/issues/{n:int}", n=5.0)
    assert resource.endswith("/issues/5") and repr(call["n"]) == "5"


@pytest.mark.parametrize("ref", ["someone:main", "a..b", "-x", "a b", "a~1", "a^", "a@{1}", "a/../b", "a*", "a//b"])
def test_bad_refs_are_rejected(ref):
    with pytest.raises(ResourceRejected):
        render("{owner}/{repo}/branches/{branch:ref}", branch=ref)


def test_segment_rejects_a_slash():
    with pytest.raises(ResourceRejected, match="contains '/'"):
        render("{owner}/{repo}/labels/{name}", name="a/b")


# ---------------------------------------------------------------- owner, repo and allowedRepos


@pytest.mark.parametrize("owner, repo", [("octo-org", "DEMO.APP"), ("OCTO-ORG", "demo.app")])
def test_repo_names_are_case_insensitive_and_forwarded_as_configured(owner, repo):
    resource, call = parse_template("{owner}/{repo}/pulls").render({"owner": owner, "repo": repo}, ALLOWED)
    assert resource == "Octo-Org/demo.app/pulls" and call == REPO


@pytest.mark.parametrize("owner, repo", [
    ("Octo-Org", "other"), ("other", "demo.app"), ("Octo-Org", "demo.app.git"),
    ("Octo-Org/demo.app", "x"), ("Octo-Org", "demo.app/../other"), ("Octo-Org", "x/demo.app"), ("Octo-Org", ".."),
    ("Octo-Org", "."), ("Octo-Org", "demo%2eapp"), ("Octo-Org", "demo.app\n"), (" Octo-Org", "demo.app"),
    ("Octo-Org", "demo\\app"), ("Octo-Org", None), (None, "demo.app"), ("", "demo.app"), (1, 2), ("Öcto-Org", "demo.app"),
])
def test_other_or_malformed_repos_are_rejected(owner, repo):
    with pytest.raises(ResourceRejected):
        parse_template("{owner}/{repo}/pulls").render({"owner": owner, "repo": repo}, ALLOWED)


def test_empty_allowlist_allows_nothing():
    with pytest.raises(ResourceRejected, match="not in allowedRepos"):
        parse_template("{owner}/{repo}/pulls").render(REPO, {})


# ---------------------------------------------------------------- template text


@pytest.mark.parametrize("text", [
    "", "plain", "{", "{a", "a}", "{}", "{a:b:c}", "{a:nope}", "{1a}", "[{a}", "{a}]", "[[{a}]]", "{b}[x]", "{b}[{a}{c}]",
    "{a}{a}", "{owner}/x", "{repo}/x", "{owner}[/{repo}]", "{owner:path}/{repo}", "{a}%2f", "{a} b",
])
def test_invalid_templates(text):
    with pytest.raises(TemplateError):
        parse_template(text)
