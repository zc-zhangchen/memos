import type { Memo } from "@/types/proto/api/memo_service_pb";
import { getAttachmentUrl } from "@/utils/attachment";

export interface CategoryDirectoryNode {
  /** Single folder segment name (e.g. "Go"). */
  segment: string;
  /** Full hierarchical path (e.g. "Tech/Go"). */
  path: string;
  /** Posts directly tagged with this exact path. */
  directCount: number;
  /** Recursive sum of directCount and all descendant folders. */
  totalCount: number;
  children: CategoryDirectoryNode[];
}

export interface ArchiveMonthNode {
  /** `YYYY-MM` */
  month: string;
  monthNumber: number;
  count: number;
}

export interface ArchiveYearNode {
  /** `YYYY` */
  year: string;
  count: number;
  months: ArchiveMonthNode[];
}

export interface BlogPostSummary {
  title: string;
  excerpt: string;
  categories: string[];
  primaryCategory?: string;
  wordCount: number;
  readingMinutes: number;
  coverImageUrl?: string;
}

/** Returns all ancestor folder paths for a slash-delimited category path (`"a/b/c"` -> `["a", "a/b"]`). */
export function parentCategoryPaths(path: string): string[] {
  const parts = path.split("/").filter(Boolean);
  const parents: string[] = [];
  for (let i = 1; i < parts.length; i += 1) {
    parents.push(parts.slice(0, i).join("/"));
  }
  return parents;
}

/**
 * Builds a traditional folder-style hierarchical category tree from Memos' tag counts.
 * Parent folders aggregate counts across all nested subdirectories so clicking any
 * folder filters the entire subtree cleanly.
 */
export function buildCategoryDirectoryTree(tagCount: Record<string, number>): CategoryDirectoryNode[] {
  const root: CategoryDirectoryNode = {
    segment: "",
    path: "",
    directCount: 0,
    totalCount: 0,
    children: [],
  };

  for (const [rawTag, count] of Object.entries(tagCount)) {
    const cleanTag = rawTag.trim().replace(/^\/+|\/+$/g, "");
    if (!cleanTag || cleanTag.startsWith("_")) continue;
    const segments = cleanTag.split("/").filter(Boolean);
    if (segments.length === 0) continue;

    let current = root;
    let accPath = "";
    segments.forEach((segment, idx) => {
      accPath = accPath ? `${accPath}/${segment}` : segment;
      let child = current.children.find((item) => item.segment === segment);
      if (!child) {
        child = {
          segment,
          path: accPath,
          directCount: 0,
          totalCount: 0,
          children: [],
        };
        current.children.push(child);
      }
      if (idx === segments.length - 1) {
        child.directCount += count;
      }
      current = child;
    });
  }

  const finalize = (node: CategoryDirectoryNode): number => {
    let sum = node.directCount;
    for (const child of node.children) {
      sum += finalize(child);
    }
    node.totalCount = sum;
    node.children.sort((a, b) => b.totalCount - a.totalCount || a.segment.localeCompare(b.segment));
    return sum;
  };
  finalize(root);

  return root.children;
}

/** Collects every branch path (nodes that have children) for "Expand all" support. */
export function collectBranchPaths(nodes: CategoryDirectoryNode[]): string[] {
  const result: string[] = [];
  const walk = (list: CategoryDirectoryNode[]) => {
    for (const node of list) {
      if (node.children.length > 0) {
        result.push(node.path);
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return result;
}

/** Aggregates daily activity counts (`YYYY-MM-DD -> n`) into a descending Year -> Month archive tree. */
export function buildArchiveYearTree(activityStats: Record<string, number>): ArchiveYearNode[] {
  const byYear = new Map<string, Map<string, number>>();
  for (const [day, count] of Object.entries(activityStats)) {
    if (count <= 0) continue;
    const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(day);
    if (!match) continue;
    const year = match[1];
    const month = `${year}-${match[2]}`;
    let months = byYear.get(year);
    if (!months) {
      months = new Map<string, number>();
      byYear.set(year, months);
    }
    months.set(month, (months.get(month) ?? 0) + count);
  }

  const years: ArchiveYearNode[] = [];
  for (const [year, monthMap] of byYear.entries()) {
    const months: ArchiveMonthNode[] = [];
    let yearTotal = 0;
    for (const [month, count] of monthMap.entries()) {
      yearTotal += count;
      months.push({
        month,
        monthNumber: Number(month.slice(5, 7)),
        count,
      });
    }
    months.sort((a, b) => b.monthNumber - a.monthNumber);
    years.push({ year, count: yearTotal, months });
  }
  years.sort((a, b) => b.year.localeCompare(a.year));
  return years;
}

/** Strips Markdown syntax and `#category/sub` tags to build clean blog excerpts and word counts. */
export function stripMarkdownForExcerpt(markdown: string): string {
  return (
    markdown
      // Remove fenced code blocks' fence markers while keeping brief inline text
      .replace(/```[\s\S]*?```/g, " [code] ")
      // Remove Markdown images
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      // Unwrap links `[text](url)` -> `text`
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      // Remove standalone #tags (including nested `#dir/sub`)
      .replace(/(^|[\s\u3000])#[^\s#,.;!?()[\]{}]+/g, "$1")
      // Remove Markdown heading/blockquote/list markers & emphasis
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/^[>\-*+]\s+/gm, "")
      .replace(/[*_~`]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** Counts words accurately for mixed CJK + Latin blog posts. */
export function countBlogWords(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length;
  const latin = (text.replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, " ").match(/[A-Za-z0-9_]+/g) ?? []).length;
  return cjk + latin;
}

/** Extracts title, clean excerpt, categories, reading time, and cover thumbnail from a Memo. */
export function extractBlogPostSummary(memo: Memo): BlogPostSummary {
  const rawContent = memo.content || "";
  const lines = rawContent.split(/\r?\n/);

  // 1. Prefer backend-extracted H1 title (`memo.property?.title`), else first non-tag heading/line.
  let title = memo.property?.title?.trim() ?? "";
  let bodyStartIndex = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (!title) {
      const headingMatch = /^#{1,3}\s+(.+)$/.exec(trimmed);
      if (headingMatch) {
        title = headingMatch[1].trim();
        bodyStartIndex = i + 1;
        break;
      }
      // Skip pure tag-only leading lines (`#tech/go #notes`)
      if (/^(#[^\s#]+\s*)+$/.test(trimmed)) {
        bodyStartIndex = i + 1;
        continue;
      }
      const cleanedLine = stripMarkdownForExcerpt(trimmed);
      if (cleanedLine) {
        title = cleanedLine.length > 56 ? `${cleanedLine.slice(0, 56)}…` : cleanedLine;
        bodyStartIndex = i + 1;
        break;
      }
    } else if (/^#\s+/.test(trimmed) && trimmed.replace(/^#\s+/, "").trim() === title) {
      bodyStartIndex = i + 1;
      break;
    } else {
      break;
    }
  }

  const bodyWithoutTitle = lines.slice(bodyStartIndex).join("\n");
  const cleanBody = stripMarkdownForExcerpt(bodyWithoutTitle);
  const excerptSource = cleanBody || stripMarkdownForExcerpt(memo.snippet || rawContent);
  const excerpt = excerptSource.length > 180 ? `${excerptSource.slice(0, 180)}…` : excerptSource;

  const categories = (memo.tags ?? []).filter((tag) => Boolean(tag) && !tag.startsWith("_"));
  const fullPlain = stripMarkdownForExcerpt(rawContent);
  const wordCount = countBlogWords(fullPlain);
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 300));

  const firstImage = (memo.attachments ?? []).find((att) => att.type.startsWith("image/"));
  const coverImageUrl = firstImage ? getAttachmentUrl(firstImage) : undefined;

  return {
    title: title || excerpt.slice(0, 36) || memo.name,
    excerpt,
    categories,
    primaryCategory: categories[0],
    wordCount,
    readingMinutes,
    coverImageUrl,
  };
}
