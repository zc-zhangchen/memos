import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";
import { buildMemoFilter } from "@/hooks/useMemoFilters";
import {
  buildArchiveYearTree,
  buildCategoryDirectoryTree,
  countBlogWords,
  extractBlogPostSummary,
  parentCategoryPaths,
} from "@/lib/blog-directory";
import { Memo_PropertySchema, MemoSchema } from "@/types/proto/api/memo_service_pb";

describe("blog-directory", () => {
  it("builds hierarchical category directory tree with aggregated parent counts", () => {
    const tree = buildCategoryDirectoryTree({
      "tech/go": 4,
      "tech/frontend": 6,
      tech: 2,
      "life/reading": 3,
      _private: 9,
    });

    expect(tree.map((n) => [n.segment, n.totalCount, n.directCount])).toEqual([
      ["tech", 12, 2],
      ["life", 3, 0],
    ]);
    expect(tree[0].children.map((n) => [n.path, n.totalCount])).toEqual([
      ["tech/frontend", 6],
      ["tech/go", 4],
    ]);
    expect(parentCategoryPaths("a/b/c")).toEqual(["a", "a/b"]);
  });

  it("aggregates daily activity counts into descending year and month archive nodes", () => {
    const years = buildArchiveYearTree({
      "2026-12-01": 2,
      "2026-12-17": 3,
      "2026-11-05": 4,
      "2025-08-10": 1,
    });

    expect(years).toEqual([
      {
        year: "2026",
        count: 9,
        months: [
          { month: "2026-12", monthNumber: 12, count: 5 },
          { month: "2026-11", monthNumber: 11, count: 4 },
        ],
      },
      {
        year: "2025",
        count: 1,
        months: [{ month: "2025-08", monthNumber: 8, count: 1 }],
      },
    ]);
  });

  it("extracts title, clean excerpt, categories, and reading time from a memo", () => {
    const memo = create(MemoSchema, {
      name: "memos/demo",
      content: "# Building a Blog\n\nThis is a clean **Markdown** post with #tech/go tag.\n\n#tech/go",
      tags: ["tech/go"],
      property: create(Memo_PropertySchema, { title: "Building a Blog" }),
    });

    const summary = extractBlogPostSummary(memo);
    expect(summary.title).toBe("Building a Blog");
    expect(summary.excerpt).toBe("This is a clean Markdown post with tag.");
    expect(summary.primaryCategory).toBe("tech/go");
    expect(summary.readingMinutes).toBe(1);
    expect(countBlogWords("你好世界 hello world")).toBe(6);
  });

  it("compiles categoryPrefix and archivePeriod into valid CEL filters", () => {
    const catFilter = buildMemoFilter({
      filters: [{ factor: "categoryPrefix", value: "tech/go" }],
      includePinned: false,
    });
    expect(catFilter).toBe('(tag in ["tech/go"] || tags.exists(t, t.startsWith("tech/go/")))');

    const monthFilter = buildMemoFilter({
      filters: [{ factor: "archivePeriod", value: "2026-12" }],
      includePinned: false,
    });
    expect(monthFilter).toMatch(/^\(?created_ts >= timestamp\(\d+\) && created_ts < timestamp\(\d+\)\)?$/);
  });
});
