import { Button, Input, Popover } from "@usememos/ui";
import { CheckIcon, FolderIcon, FolderPlusIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useFilteredMemoStats } from "@/hooks/useFilteredMemoStats";
import { buildCategoryDirectoryTree, type CategoryDirectoryNode } from "@/lib/blog-directory";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";
import { useEditorContext, useEditorSelector } from "../state";

const TAG_TOKEN_PATTERN = /(^|[\s\u3000])#([^\s#,.;!?()[\]{}]+)/g;

function extractInlineCategories(content: string): string[] {
  const found: string[] = [];
  for (const match of content.matchAll(TAG_TOKEN_PATTERN)) {
    const tag = match[2]?.trim();
    if (tag && !found.includes(tag)) {
      found.push(tag);
    }
  }
  return found;
}

function toggleCategoryInContent(content: string, categoryPath: string): string {
  const clean = categoryPath
    .trim()
    .replace(/^#+/, "")
    .replace(/^\/+|\/+$/g, "");
  if (!clean) return content;

  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const removeRegex = new RegExp(`(^|[\\s\\u3000])#${escaped}(?=$|[\\s\\u3000,.;!?()\\[\\]{}])`, "g");
  if (removeRegex.test(content)) {
    return content
      .replace(removeRegex, "$1")
      .replace(/[ \t]+\n/g, "\n")
      .trimEnd();
  }

  const trimmedEnd = content.trimEnd();
  if (!trimmedEnd) {
    return `#${clean} `;
  }
  return `${trimmedEnd}\n\n#${clean}`;
}

function flattenCategoryTree(nodes: CategoryDirectoryNode[], depth = 0): Array<{ path: string; segment: string; depth: number }> {
  const rows: Array<{ path: string; segment: string; depth: number }> = [];
  for (const node of nodes) {
    rows.push({ path: node.path, segment: node.segment, depth });
    rows.push(...flattenCategoryTree(node.children, depth + 1));
  }
  return rows;
}

interface Props {
  disabled?: boolean;
}

const CategoryPickerMenu = ({ disabled = false }: Props) => {
  const t = useTranslate();
  const { actions, dispatch } = useEditorContext();
  const content = useEditorSelector((s) => s.content);
  const [open, setOpen] = useState(false);
  const [newPath, setNewPath] = useState("");

  const { tags } = useFilteredMemoStats({ context: "collection", enabled: open });
  const rows = useMemo(() => flattenCategoryTree(buildCategoryDirectoryTree(tags)), [tags]);
  const selectedCategories = useMemo(() => extractInlineCategories(content), [content]);
  const selectedSet = useMemo(() => new Set(selectedCategories), [selectedCategories]);

  const handleToggle = (path: string) => {
    dispatch(actions.updateContent(toggleCategoryInContent(content, path)));
  };

  const handleCreate = () => {
    const clean = newPath
      .trim()
      .replace(/^#+/, "")
      .replace(/^\/+|\/+$/g, "")
      .replace(/\s+/g, "-");
    if (!clean) return;
    if (!selectedSet.has(clean)) {
      dispatch(actions.updateContent(toggleCategoryInContent(content, clean)));
    }
    setNewPath("");
  };

  const buttonLabel = selectedCategories.length > 0 ? selectedCategories[0].split("/").join(" / ") : t("blog.pick-category");

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={
          <Button variant="ghost" disabled={disabled} icon={<FolderIcon />} aria-label={t("blog.pick-category")} className="max-w-44">
            <span className="truncate">{buttonLabel}</span>
          </Button>
        }
      />
      <Popover.Popup align="start" side="top" className="w-64 p-3">
        <div className="flex flex-col gap-2.5">
          <div className="mu-label-xs text-mu-text-secondary">{t("blog.pick-category")}</div>

          <div className="flex items-center gap-1.5">
            <Input
              value={newPath}
              placeholder={t("blog.new-category-placeholder")}
              onChange={(event) => setNewPath(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  handleCreate();
                }
              }}
            />
            <Button
              variant="neutral"
              size="sm"
              icon={<FolderPlusIcon />}
              disabled={!newPath.trim()}
              aria-label={t("common.add")}
              onClick={handleCreate}
            />
          </div>

          {rows.length > 0 && (
            <div className="max-h-48 overflow-y-auto border-t border-mu-line pt-2">
              <ul className="flex flex-col gap-0.5">
                {rows.map((row) => {
                  const active = selectedSet.has(row.path);
                  return (
                    <li key={row.path}>
                      <button
                        type="button"
                        onClick={() => handleToggle(row.path)}
                        className={cn(
                          "mu-focus mu-body flex w-full items-center gap-1.5 rounded-mu-md border border-transparent py-1 pe-2 text-start transition-colors",
                          active ? "bg-mu-selected text-mu-text" : "text-mu-text-secondary hover:bg-mu-hover hover:text-mu-text",
                        )}
                        style={{ paddingInlineStart: 8 + row.depth * 12 }}
                      >
                        <FolderIcon className="mu-icon-xs shrink-0 opacity-75" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{row.segment}</span>
                        {active && <CheckIcon className="mu-icon-xs shrink-0 text-mu-accent" aria-hidden="true" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </Popover.Popup>
    </Popover.Root>
  );
};

export default CategoryPickerMenu;
