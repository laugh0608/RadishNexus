#!/usr/bin/env python3
"""Validate RadishNexus repository-level contracts without third-party packages."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from datetime import date
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

import sync_architecture_map


REPO_ROOT = Path(__file__).resolve().parents[1]
MAX_PATH_LENGTH = 180
MAX_FILE_BYTES = 10 * 1024 * 1024
ARCHITECTURE_MAP = sync_architecture_map.MAP
CLAUDE_POINTER = "# Claude Code Entry\n\nSee @AGENTS.md\n"

REQUIRED_FILES = (
    ".editorconfig",
    ".dockerignore",
    ".gitattributes",
    ".gitignore",
    "AGENTS.md",
    "CLAUDE.md",
    "CODE_OF_CONDUCT.md",
    "CONTRIBUTING.md",
    "LICENSE",
    "README.md",
    "SECURITY.md",
    ".github/ISSUE_TEMPLATE/bug-report.yml",
    ".github/ISSUE_TEMPLATE/change-proposal.yml",
    ".github/ISSUE_TEMPLATE/config.yml",
    ".github/PULL_REQUEST_TEMPLATE.md",
    ".github/rulesets/README.md",
    ".github/rulesets/master-protection.json",
    ".github/workflows/pr-check.yml",
    "docs/README.md",
    "docs/STANDARDS.md",
    ARCHITECTURE_MAP,
    "docs/adr/0001-branch-and-pr-governance.md",
    "docs/adr/0016-minimal-docker-compose-self-hosting.md",
    "docs/adr/0017-channel-message-boundary-and-single-process-realtime.md",
    "docs/adr/0020-session-scoped-single-process-message-realtime.md",
    "docs/adr/README.md",
    "docs/development/README.md",
    "docs/development/engineering-standards.md",
    "docs/governance/README.md",
    "docs/governance/agent-collaboration.md",
    "docs/governance/documentation-governance.md",
    "docs/governance/repository-governance.md",
    "deploy/.env.example",
    "deploy/Caddyfile",
    "deploy/Dockerfile",
    "deploy/README.md",
    "deploy/compose.yaml",
    "experiments/m0-core-contracts/README.md",
    "experiments/m0-core-contracts/go.mod",
    "experiments/m0-core-contracts/go.sum",
    "experiments/m0-core-contracts/migrations/001_core_contracts.sql",
    "scripts/README.md",
    "scripts/check-m0-core-contracts-postgres.sh",
    "scripts/check-m0-core-contracts.sh",
    "scripts/check-repo.ps1",
    "scripts/check-repo.sh",
    "scripts/check-self-hosted-compose.sh",
    "scripts/check_repo.py",
    "scripts/sync_architecture_map.py",
    "scripts/tests/test_check_repo.py",
)

TEXT_SUFFIXES = {
    ".bat",
    ".c",
    ".cc",
    ".cmd",
    ".conf",
    ".cpp",
    ".css",
    ".csv",
    ".dart",
    ".env",
    ".go",
    ".graphql",
    ".h",
    ".html",
    ".ini",
    ".js",
    ".json",
    ".jsonc",
    ".jsx",
    ".md",
    ".mjs",
    ".properties",
    ".proto",
    ".ps1",
    ".py",
    ".rs",
    ".scss",
    ".sh",
    ".sql",
    ".svg",
    ".toml",
    ".ts",
    ".tsx",
    ".txt",
    ".xml",
    ".yaml",
    ".yml",
}

TEXT_NAMES = {
    ".editorconfig",
    ".gitattributes",
    ".gitignore",
    "Dockerfile",
    "LICENSE",
    "Makefile",
}

EXCLUDED_DIRECTORIES = {
    ".agents",
    ".claude",
    ".codex",
    ".dart_tool",
    ".git",
    ".idea",
    ".next",
    ".pytest_cache",
    ".venv",
    ".vscode",
    "artifacts",
    "build",
    "coverage",
    "dist",
    "node_modules",
    "target",
    "tmp",
    "var",
    "vendor",
}

COMMIT_SUBJECT = re.compile(
    r"^(?:feat|fix|docs|refactor|test|chore|ci|build|perf|revert)"
    r"(?:\([a-z0-9][a-z0-9._/-]*\))?!?: .+"
)
MARKDOWN_LINK = re.compile(r"!?\[[^\]]*\]\(([^)]+)\)")
LOCAL_PATH_MARKERS = (
    re.compile(r"/Users/[^\s)`>]+"),
    re.compile(r"[A-Za-z]:\\Users\\[^\s)`>]+"),
    re.compile(r"file://[^\s)`>]+", re.IGNORECASE),
    re.compile(r"codex://[^\s)`>]+", re.IGNORECASE),
)
VALID_FRONTMATTER_MAINTENANCE = frozenset({"frozen", "living", "normative"})
VALID_FRONTMATTER_STATUS = frozenset({"open", "partial", "done", "blocked", "closed"})
FRONTMATTER_STATUS_REQUIRING_NOTE = frozenset({"partial", "blocked"})
VALID_FRONTMATTER_AUTHORITY = frozenset({"reference"})
FRONTMATTER_KEY_LINE = re.compile(r"^([A-Za-z][A-Za-z0-9_-]*):(.*)$")


def run_git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", *args],
        cwd=REPO_ROOT,
        check=False,
        capture_output=True,
        text=True,
    )


def is_git_repository() -> bool:
    return run_git("rev-parse", "--is-inside-work-tree").returncode == 0


def repository_files() -> list[Path]:
    if is_git_repository():
        result = subprocess.run(
            ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
            cwd=REPO_ROOT,
            check=False,
            capture_output=True,
        )
        if result.returncode == 0:
            paths = [Path(raw.decode("utf-8")) for raw in result.stdout.split(b"\0") if raw]
            return sorted(
                path
                for path in paths
                if not is_excluded(path) and (REPO_ROOT / path).is_file()
            )

    paths: list[Path] = []
    for candidate in REPO_ROOT.rglob("*"):
        relative = candidate.relative_to(REPO_ROOT)
        if candidate.is_file() and not is_excluded(relative):
            paths.append(relative)
    return sorted(paths)


def is_excluded(path: Path) -> bool:
    return any(part in EXCLUDED_DIRECTORIES for part in path.parts)


def is_text_file(path: Path) -> bool:
    return path.name in TEXT_NAMES or path.suffix.lower() in TEXT_SUFFIXES


def is_valid_commit_subject(subject: str) -> bool:
    return COMMIT_SUBJECT.fullmatch(subject) is not None


def markdown_local_target(document: Path, raw_target: str, root: Path) -> Path | None:
    target = raw_target.strip()
    if target.startswith("<") and ">" in target:
        target = target[1 : target.index(">")]
    elif target:
        target = target.split(maxsplit=1)[0]
    return repository_link_target(document, target, root)


def repository_link_target(document: Path, target: str, root: Path) -> Path | None:
    if not target or target.startswith("#"):
        return None

    parsed = urlsplit(target)
    if parsed.scheme or parsed.netloc:
        return None

    decoded_path = unquote(parsed.path)
    if not decoded_path:
        return None
    if decoded_path.startswith("/"):
        raise ValueError("仓库文档应使用相对链接")

    root = root.resolve()
    resolved = (document.parent / decoded_path).resolve()
    try:
        resolved.relative_to(root)
    except ValueError as exc:
        raise ValueError("链接目标逃逸仓库根目录") from exc
    return resolved


def check_required_files(errors: list[str]) -> None:
    for relative in REQUIRED_FILES:
        if not (REPO_ROOT / relative).is_file():
            errors.append(f"缺少必需文件: {relative}")


def check_paths_and_sizes(files: list[Path], errors: list[str]) -> None:
    for relative in files:
        rendered = relative.as_posix()
        if len(rendered) > MAX_PATH_LENGTH:
            errors.append(f"路径超过 {MAX_PATH_LENGTH} 字符: {rendered}")
        size = (REPO_ROOT / relative).stat().st_size
        if size > MAX_FILE_BYTES:
            errors.append(f"文件超过 10 MiB: {rendered} ({size} bytes)")


def check_text_files(files: list[Path], errors: list[str]) -> None:
    for relative in files:
        if not is_text_file(relative):
            continue
        path = REPO_ROOT / relative
        data = path.read_bytes()
        rendered = relative.as_posix()
        if data.startswith(b"\xef\xbb\xbf"):
            errors.append(f"UTF-8 文本不能包含 BOM: {rendered}")
        if b"\r" in data:
            errors.append(f"文本必须使用 LF 换行: {rendered}")
        if data and not data.endswith(b"\n"):
            errors.append(f"文本末尾缺少换行: {rendered}")
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError as exc:
            errors.append(f"文本不是有效 UTF-8: {rendered}: {exc}")
            continue
        for line_number, line in enumerate(text.splitlines(), start=1):
            if line.endswith((" ", "\t")):
                errors.append(f"行尾空白: {rendered}:{line_number}")


def check_json(files: list[Path], errors: list[str]) -> None:
    for relative in files:
        if relative.suffix.lower() != ".json":
            continue
        try:
            json.loads((REPO_ROOT / relative).read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
            errors.append(f"JSON 无效: {relative.as_posix()}: {exc}")


def check_markdown(files: list[Path], errors: list[str]) -> None:
    for relative in files:
        if relative.suffix.lower() != ".md":
            continue
        document = REPO_ROOT / relative
        text = document.read_text(encoding="utf-8")
        rendered = relative.as_posix()

        for marker in LOCAL_PATH_MARKERS:
            match = marker.search(text)
            if match:
                errors.append(f"文档包含本机或私有链接: {rendered}: {match.group(0)}")

        for match in MARKDOWN_LINK.finditer(text):
            try:
                target = markdown_local_target(document, match.group(1), REPO_ROOT)
            except ValueError as exc:
                errors.append(f"Markdown 链接无效: {rendered}: {match.group(1)} ({exc})")
                continue
            if target is not None and not target.exists():
                errors.append(
                    f"Markdown 链接目标不存在: {rendered}: {match.group(1)}"
                )


def parse_doc_frontmatter(text: str) -> dict[str, str] | None:
    if not text.startswith("---\n"):
        return None
    lines = text.split("\n")
    closing_index: int | None = None
    for index in range(1, len(lines)):
        if lines[index] == "---":
            closing_index = index
            break
    if closing_index is None:
        return None

    fields: dict[str, str] = {}
    for line in lines[1:closing_index]:
        match = FRONTMATTER_KEY_LINE.match(line)
        if not match:
            continue
        key = match.group(1)
        raw_value = match.group(2).strip()
        is_quoted = len(raw_value) >= 2 and (
            (raw_value[0] == '"' and raw_value[-1] == '"')
            or (raw_value[0] == "'" and raw_value[-1] == "'")
        )
        if is_quoted:
            value = raw_value[1:-1].strip()
        elif raw_value == "~" or raw_value.lower() == "null":
            value = ""
        else:
            value = raw_value
        fields[key] = value
    return fields


def check_doc_frontmatter(files: list[Path], errors: list[str]) -> None:
    for relative in files:
        if relative.suffix.lower() != ".md" or relative.parts[:1] != ("docs",):
            continue
        document = REPO_ROOT / relative
        text = document.read_text(encoding="utf-8")
        fields = parse_doc_frontmatter(text)
        if fields is None:
            continue
        rendered = relative.as_posix()

        if "maintenance" in fields and fields["maintenance"] not in VALID_FRONTMATTER_MAINTENANCE:
            errors.append(
                f"文档 frontmatter maintenance 取值无效: {rendered}: {fields['maintenance']!r}"
            )

        if "status" in fields:
            status = fields["status"]
            if status not in VALID_FRONTMATTER_STATUS:
                errors.append(
                    f"文档 frontmatter status 取值无效: {rendered}: {status!r}"
                )
            elif status in FRONTMATTER_STATUS_REQUIRING_NOTE and not fields.get("statusNote"):
                errors.append(
                    f"文档 frontmatter status={status!r} 时必须提供非空 statusNote: {rendered}"
                )

        if "statusNote" in fields:
            if "status" not in fields:
                errors.append(
                    f"文档 frontmatter 存在 statusNote 时必须同时声明 status: {rendered}"
                )
            if not fields["statusNote"]:
                errors.append(
                    f"文档 frontmatter statusNote 不能为空: {rendered}"
                )

        if "authority" in fields and fields["authority"] not in VALID_FRONTMATTER_AUTHORITY:
            errors.append(
                f"文档 frontmatter authority 取值无效: {rendered}: {fields['authority']!r}"
            )


def check_agent_mirrors(errors: list[str]) -> None:
    claude = REPO_ROOT / "CLAUDE.md"
    if claude.is_file() and claude.read_bytes() != CLAUDE_POINTER.encode("utf-8"):
        errors.append("CLAUDE.md 必须严格等于指向 AGENTS.md 的标准三行指针模板")


class ArchitectureMapHTML(HTMLParser):
    """Extract the same inline JSON block consumed by the offline viewer."""

    def __init__(self) -> None:
        super().__init__()
        self.blocks: list[str] = []
        self.in_map = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        if tag == "script" and attributes.get("id") == "map-data":
            if attributes.get("type") != "application/json" or "src" in attributes:
                raise ValueError("map-data 须为内嵌 application/json")
            self.in_map = True
            self.blocks.append("")

    def handle_data(self, data: str) -> None:
        if self.in_map:
            self.blocks[-1] += data

    def handle_endtag(self, tag: str) -> None:
        if tag == "script":
            self.in_map = False


def check_architecture_map(errors: list[str]) -> None:
    document = REPO_ROOT / ARCHITECTURE_MAP
    if not document.is_file():
        return  # Reported by check_required_files.
    parser = ArchitectureMapHTML()
    try:
        parser.feed(document.read_text(encoding="utf-8"))
        parser.close()
        if len(parser.blocks) != 1:
            raise ValueError("需要唯一的 map-data 数据块")
        data = json.loads(parser.blocks[0])
        if not isinstance(data, dict):
            raise ValueError("map-data 须为对象")
        date.fromisoformat(data["reviewed"])
        if not re.fullmatch(r"[0-9a-f]{7,40}", data["baseline"]):
            raise ValueError("baseline 须为已核对的源码提交")
        statuses, nodes = data["statuses"], data["nodes"]
        if not isinstance(statuses, dict) or not all(
            name.strip() and isinstance(description, str) and description.strip()
            for name, description in statuses.items()
        ):
            raise ValueError("状态须有口径说明")
        if not isinstance(nodes, list) or not nodes:
            raise ValueError("nodes 须为非空节点列表")

        parents: dict[str, str | None] = {}
        for node in nodes:
            node_id = node["id"]
            if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", node_id) or node_id in parents:
                raise ValueError(f"节点 ID 无效或重复: {node_id}")
            parents[node_id] = node["parent"]
            if node["status"] not in statuses:
                raise ValueError(f"{node_id} 的状态没有口径说明")
            for key in ("title", "stage", "note"):
                if not isinstance(node[key], str) or not node[key].strip():
                    raise ValueError(f"{node_id} 缺少 {key}")
            sources = node["sources"]
            if not isinstance(sources, dict) or not sources:
                raise ValueError(f"{node_id} 缺少依据")
            for title, href in sources.items():
                if not title.strip() or not isinstance(href, str) or not href.strip():
                    raise ValueError(f"{node_id} 的依据名称和相对路径须为非空文本")
                target = repository_link_target(document, href, REPO_ROOT)
                if target is None or not target.is_file():
                    raise ValueError(f"{node_id} 的依据须指向仓库文件: {href}")

        if list(parents.values()).count(None) != 1:
            raise ValueError("归属树须有唯一根节点")
        for node in nodes:
            node_id = node["id"]
            upstream = node["upstream"]
            if not isinstance(upstream, list) or len(set(upstream)) != len(upstream):
                raise ValueError(f"{node_id} 的上游须为无重复的列表")
            for ref in upstream:
                if ref == node_id or ref not in parents:
                    raise ValueError(f"{node_id} 的上游引用无效: {ref}")
            current = node_id
            seen: set[str] = set()
            while current is not None:
                if current not in parents or current in seen:
                    raise ValueError(f"{node_id} 的归属链断开或成环: {current}")
                seen.add(current)
                current = parents[current]
    except (OSError, KeyError, TypeError, ValueError) as exc:
        errors.append(f"{ARCHITECTURE_MAP}: {exc}")


def check_ruleset(errors: list[str]) -> None:
    path = REPO_ROOT / ".github/rulesets/master-protection.json"
    if not path.is_file():
        return
    try:
        ruleset = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return

    include = ruleset.get("conditions", {}).get("ref_name", {}).get("include")
    if include != ["refs/heads/master"]:
        errors.append("master Ruleset 必须且只能匹配 refs/heads/master")
    if ruleset.get("target") != "branch" or ruleset.get("enforcement") != "active":
        errors.append("master Ruleset 必须是 active branch ruleset")

    rules = {rule.get("type"): rule for rule in ruleset.get("rules", [])}
    for required_type in ("deletion", "non_fast_forward", "pull_request", "required_status_checks"):
        if required_type not in rules:
            errors.append(f"master Ruleset 缺少规则: {required_type}")

    pull_request = rules.get("pull_request", {}).get("parameters", {})
    if pull_request:
        if pull_request.get("allowed_merge_methods") != ["merge", "rebase"]:
            errors.append("master Ruleset 只允许 merge 与 rebase")
        if pull_request.get("required_approving_review_count") != 0:
            errors.append("单维护者阶段 master 最少批准数必须为 0")
        if pull_request.get("require_code_owner_review") is not False:
            errors.append("当前 master Ruleset 不应要求 CODEOWNERS 审查")
        if pull_request.get("require_extra_approval_for_unattributed_changes") is not True:
            errors.append("master Ruleset 必须显式保留未归属 Copilot PR 的默认审批语义")
        if pull_request.get("required_review_thread_resolution") is not True:
            errors.append("master Ruleset 必须要求解决所有审阅对话")

    status = rules.get("required_status_checks", {}).get("parameters", {})
    if status:
        contexts = [item.get("context") for item in status.get("required_status_checks", [])]
        if contexts != ["Candidate Quality"]:
            errors.append("master Ruleset 必需状态必须且只能是 Candidate Quality")
        if status.get("strict_required_status_checks_policy") is not True:
            errors.append("master Ruleset 必须严格要求分支为最新状态")

    bypass = ruleset.get("bypass_actors", [])
    expected_bypass = {
        "actor_id": 5,
        "actor_type": "RepositoryRole",
        "bypass_mode": "pull_request",
    }
    if bypass != [expected_bypass]:
        errors.append("master Ruleset 的管理员绕过必须限制为经 PR")


def check_workflow_contract(errors: list[str]) -> None:
    path = REPO_ROOT / ".github/workflows/pr-check.yml"
    if not path.is_file():
        return
    text = path.read_text(encoding="utf-8")
    required_fragments = (
        "pull_request:",
        "- dev",
        "- master",
        "name: Repo Hygiene",
        "name: Repository Checker Tests",
        "name: M0 Core Contracts",
        "name: Web App",
        "name: Candidate Quality",
        "./scripts/check-repo.sh",
        "./scripts/check-m0-core-contracts.sh",
        "./scripts/check-web.sh",
        "python3 -m unittest discover -s scripts/tests",
        "go test -tags=integration ./...",
        "needs:\n      - repo-hygiene\n      - checker-tests\n      - m0-core-contracts\n      - go-server",
        "- web-app",
    )
    for fragment in required_fragments:
        if fragment not in text:
            errors.append(f"PR Workflow 缺少契约片段: {fragment!r}")


def check_template_contract(errors: list[str]) -> None:
    path = REPO_ROOT / ".github/PULL_REQUEST_TEMPLATE.md"
    if path.is_file():
        text = path.read_text(encoding="utf-8")
        for heading in (
            "## 目标与范围",
            "## 影响面",
            "## 安全、隐私与失败语义",
            "## 验证记录",
            "## 未验证、风险与回滚",
            "## master 合并后回流",
        ):
            if heading not in text:
                errors.append(f"PR 模板缺少章节: {heading}")

    for template in ("bug-report.yml", "change-proposal.yml"):
        issue_path = REPO_ROOT / ".github/ISSUE_TEMPLATE" / template
        if issue_path.is_file():
            content = issue_path.read_text(encoding="utf-8")
            if "name:" not in content or "description:" not in content or "body:" not in content:
                errors.append(f"Issue 模板缺少基本字段: {issue_path.relative_to(REPO_ROOT)}")


def check_git_diff(errors: list[str], base_ref: str | None) -> None:
    if not is_git_repository():
        return
    commands = [("diff", "--check"), ("diff", "--cached", "--check")]
    if base_ref:
        commands = [("diff", "--check", f"{base_ref}...HEAD")]

    for args in commands:
        result = run_git(*args)
        if result.returncode != 0:
            detail = (result.stdout + result.stderr).strip()
            errors.append(f"git {' '.join(args)} 失败: {detail}")


def check_commit_subjects(errors: list[str], base_ref: str | None) -> None:
    if not base_ref or not is_git_repository():
        return
    result = run_git("log", "--format=%H%x09%P%x09%s", f"{base_ref}..HEAD")
    if result.returncode != 0:
        errors.append(f"无法读取待检查提交: {(result.stdout + result.stderr).strip()}")
        return
    for line in result.stdout.splitlines():
        commit, parents, subject = line.split("\t", maxsplit=2)
        if len(parents.split()) > 1:
            continue
        if not is_valid_commit_subject(subject):
            errors.append(f"提交标题不符合 Conventional Commits: {commit[:12]} {subject}")


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--base-ref",
        help="只检查相对该 Git ref 的差异和新增提交；CI 通常传入 PR base SHA。",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv if argv is not None else sys.argv[1:])
    errors: list[str] = []
    files = repository_files()

    check_required_files(errors)
    check_paths_and_sizes(files, errors)
    check_text_files(files, errors)
    check_json(files, errors)
    check_markdown(files, errors)
    check_doc_frontmatter(files, errors)
    check_architecture_map(errors)
    try:
        sync_architecture_map.sync(REPO_ROOT)
    except (OSError, KeyError, TypeError, ValueError) as exc:
        errors.append(f"{ARCHITECTURE_MAP}: {exc}")
    check_agent_mirrors(errors)
    check_ruleset(errors)
    check_workflow_contract(errors)
    check_template_contract(errors)
    check_git_diff(errors, args.base_ref)
    check_commit_subjects(errors, args.base_ref)

    if errors:
        print("Repository baseline failed:", file=sys.stderr)
        for error in sorted(set(errors)):
            print(f"- {error}", file=sys.stderr)
        return 1

    print(f"Repository baseline passed ({len(files)} files checked).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
