from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock


SCRIPTS_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS_DIR))

import check_repo  # noqa: E402
import sync_architecture_map as sync_map  # noqa: E402


class CommitSubjectTests(unittest.TestCase):
    def test_accepts_conventional_subjects(self) -> None:
        valid = (
            "feat: add decision draft",
            "fix(authz): hide private link metadata",
            "docs(governance): define master ruleset",
            "refactor(api)!: version event envelope",
            "revert: restore deployment projection",
        )
        for subject in valid:
            with self.subTest(subject=subject):
                self.assertTrue(check_repo.is_valid_commit_subject(subject))

    def test_rejects_ambiguous_subjects(self) -> None:
        invalid = (
            "update files",
            "Feat: wrong case",
            "fix(authz) missing colon",
            "feature: unsupported type",
            "docs: ",
        )
        for subject in invalid:
            with self.subTest(subject=subject):
                self.assertFalse(check_repo.is_valid_commit_subject(subject))


class MarkdownTargetTests(unittest.TestCase):
    def test_resolves_relative_file_and_fragment(self) -> None:
        with tempfile.TemporaryDirectory() as temp_directory:
            root = Path(temp_directory)
            document = root / "docs" / "guide.md"
            target = root / "README.md"
            document.parent.mkdir()
            document.write_text("guide\n", encoding="utf-8")
            target.write_text("readme\n", encoding="utf-8")

            resolved = check_repo.markdown_local_target(
                document, "../README.md#start", root
            )

            self.assertEqual(target.resolve(), resolved)

    def test_ignores_external_and_anchor_links(self) -> None:
        root = Path("/tmp/example")
        document = root / "guide.md"
        self.assertIsNone(
            check_repo.markdown_local_target(document, "https://example.com/x", root)
        )
        self.assertIsNone(check_repo.markdown_local_target(document, "#section", root))

    def test_rejects_repository_escape(self) -> None:
        with tempfile.TemporaryDirectory() as temp_directory:
            root = Path(temp_directory)
            document = root / "guide.md"
            with self.assertRaisesRegex(ValueError, "逃逸仓库根目录"):
                check_repo.markdown_local_target(document, "../secret.txt", root)

    def test_rejects_root_relative_links(self) -> None:
        root = Path("/tmp/example")
        document = root / "guide.md"
        with self.assertRaisesRegex(ValueError, "相对链接"):
            check_repo.markdown_local_target(document, "/docs/guide.md", root)


class TextClassificationTests(unittest.TestCase):
    def test_classifies_known_text_files(self) -> None:
        self.assertTrue(check_repo.is_text_file(Path("AGENTS.md")))
        self.assertTrue(check_repo.is_text_file(Path("LICENSE")))
        self.assertTrue(check_repo.is_text_file(Path(".gitignore")))
        self.assertFalse(check_repo.is_text_file(Path("assets/logo.png")))


class ArchitectureMapTests(unittest.TestCase):
    def test_rejects_broken_graph_or_evidence(self) -> None:
        root_node = dict(id="root", parent=None, title="项目", stage="M1", status="规划",
                         note="限定范围", upstream=[], sources={"依据": "scope.md"})
        child = dict(root_node, id="child", parent="root", upstream=["root"])
        cases = (
            ([root_node, child], None),
            ([root_node, child, child], "重复"),
            ([root_node, dict(child, parent=None)], "唯一根"),
            ([root_node, dict(child, parent="gone")], "归属链"),
            ([root_node, dict(child, parent="leaf"), dict(child, id="leaf", parent="child")], "成环"),
            ([root_node, dict(child, upstream=["gone"])], "上游引用"),
            ([root_node, dict(child, status="已发布")], "状态"),
            ([root_node, dict(child, sources={"依据": "missing.md"})], "依据"),
        )
        with tempfile.TemporaryDirectory() as temp_directory:
            root = Path(temp_directory)
            document = root / check_repo.ARCHITECTURE_MAP
            document.parent.mkdir(parents=True)
            (document.parent / "scope.md").touch()
            for nodes, expected in cases:
                with self.subTest(expected=expected), mock.patch.object(check_repo, "REPO_ROOT", root):
                    data = dict(nodes=nodes, reviewed="2026-11-29", baseline="123abcd",
                                statuses={"规划": "待实施"})
                    document.write_text(
                        '<script id="map-data" type="application/json">' + json.dumps(data) + "</script>",
                        encoding="utf-8",
                    )
                    errors = []
                    check_repo.check_architecture_map(errors)
                    if expected:
                        self.assertIn(expected, "\n".join(errors))
                    else:
                        self.assertEqual(errors, [])


class TopicSummaryTests(unittest.TestCase):
    row = "| [发现](adr/0025-project-and-channel-discovery.md) | M1，重试原页。[验收](status/reviews/x.md) | 工作台 |"
    node = {"id": "discovery", "stage": "M1", "note": "原文", "status": "待验收"}

    @staticmethod
    def html(nodes: list[dict]) -> str:
        data = json.dumps({"nodes": nodes, "reviewed": "2026-12-10"}, ensure_ascii=False)
        return '<script type="application/json" id="map-data">' + data + "</script>原文"

    def test_check_is_read_only_and_write_only_updates_selected_note(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            path = root / sync_map.MAP
            path.parent.mkdir(parents=True)
            (root / "docs/topics.md").write_text(self.row, encoding="utf-8")
            original = self.html([self.node, {"id": "other", "note": "原文"}])
            path.write_text(original, encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "摘要已过期"):
                sync_map.sync(root)
            self.assertEqual(path.read_text(encoding="utf-8"), original)
            sync_map.sync(root, write=True)
            sync_map.sync(root)
            self.assertEqual(path.read_text(encoding="utf-8"), original.replace("原文", "重试原页。", 1))

    def test_missing_ambiguous_or_unsafe_inputs_are_rejected(self) -> None:
        for row in ("", self.row + "\n" + self.row, self.row.replace("重试原页。", ""),
                    self.row.replace("重试原页。", "</script>")):
            with self.subTest(row=row), self.assertRaises(ValueError):
                sync_map.render(self.html([self.node]), row)
        for nodes in ([], [self.node, self.node], [{**self.node, "stage": "M2"}]):
            with self.subTest(nodes=nodes), self.assertRaises(ValueError):
                sync_map.render(self.html(nodes), self.row)


class RepositoryFilesTests(unittest.TestCase):
    def test_ignores_tracked_files_deleted_from_worktree(self) -> None:
        with tempfile.TemporaryDirectory() as temp_directory:
            root = Path(temp_directory)
            (root / "present.md").write_text("present\n", encoding="utf-8")
            completed = mock.Mock(returncode=0, stdout=b"present.md\0deleted.md\0")
            with (
                mock.patch.object(check_repo, "REPO_ROOT", root),
                mock.patch.object(check_repo, "is_git_repository", return_value=True),
                mock.patch.object(check_repo.subprocess, "run", return_value=completed),
            ):
                self.assertEqual([Path("present.md")], check_repo.repository_files())


class AgentPointerTests(unittest.TestCase):
    def test_accepts_standard_claude_pointer_and_rejects_drift(self) -> None:
        with tempfile.TemporaryDirectory() as temp_directory:
            root = Path(temp_directory)
            (root / "CLAUDE.md").write_text(check_repo.CLAUDE_POINTER, encoding="utf-8")
            with mock.patch.object(check_repo, "REPO_ROOT", root):
                errors: list[str] = []
                check_repo.check_agent_mirrors(errors)
                self.assertEqual([], errors)

                (root / "CLAUDE.md").write_text("diverged\n", encoding="utf-8")
                check_repo.check_agent_mirrors(errors)
                self.assertEqual(
                    ["CLAUDE.md 必须严格等于指向 AGENTS.md 的标准三行指针模板"],
                    errors,
                )


class DocFrontmatterTests(unittest.TestCase):
    def test_validates_controlled_frontmatter_values_and_ignores_unrelated_docs(self) -> None:
        self.assertIn("docs/STANDARDS.md", check_repo.REQUIRED_FILES)
        with tempfile.TemporaryDirectory() as temp_directory:
            root = Path(temp_directory)
            docs_dir = root / "docs"
            docs_dir.mkdir(parents=True)

            valid_cases = {
                Path("docs/normative.md"): "---\nmaintenance: normative\n---\n\n# Standards\n",
                Path("docs/partial.md"): "---\nmaintenance: living\nstatus: partial\nstatusNote: 等待上游契约\nauthority: reference\n---\n\n# Plan\n",
                Path("docs/vitepress.md"): "---\nlayout: home\ntitle: Demo\n---\n\n# Home\n",
                Path("docs/plain.md"): "# Plain doc\n",
                Path("README.md"): "---\nmaintenance: invalid-outside-docs\n---\n\n# Root\n",
            }
            for relative, content in valid_cases.items():
                (root / relative).write_text(content, encoding="utf-8")

            with mock.patch.object(check_repo, "REPO_ROOT", root):
                errors: list[str] = []
                check_repo.check_doc_frontmatter(list(valid_cases.keys()), errors)
                self.assertEqual([], errors)

            invalid_cases = (
                ("---\nmaintenance: active\n---\n", "maintenance"),
                ("---\nstatus: wip\n---\n", "status"),
                ("---\nstatus: partial\n---\n", "statusNote"),
                ("---\nstatus: blocked\nstatusNote: \"\"\n---\n", "statusNote"),
                ("---\nstatusNote: 缺少状态\n---\n", "同时声明 status"),
                ("---\nauthority: canonical\n---\n", "authority"),
            )
            sample = Path("docs/sample.md")
            for content, expected in invalid_cases:
                with self.subTest(expected=expected, content=content):
                    (root / sample).write_text(content, encoding="utf-8")
                    with mock.patch.object(check_repo, "REPO_ROOT", root):
                        errors = []
                        check_repo.check_doc_frontmatter([sample], errors)
                        self.assertTrue(
                            any(expected in error for error in errors),
                            errors,
                        )


if __name__ == "__main__":
    unittest.main()
