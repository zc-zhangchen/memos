import { Code, ConnectError } from "@connectrpc/connect";
import { Button, Tooltip } from "@usememos/ui";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpLeftFromCircleIcon,
  ChevronRightIcon,
  EyeIcon,
  FolderIcon,
  ListTreeIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo as useReactMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import MemoCommentSection, { type MemoCommentSectionHandle } from "@/components/MemoCommentSection";
import { MemoDetailSidebar } from "@/components/MemoDetailSidebar";
import MemoOutline from "@/components/MemoDetailSidebar/MemoOutline";
import { extractHeadings } from "@/components/MemoEditor/view/headings";
import MemoParentPlaceholder, { type MemoParentStatus } from "@/components/MemoParentPlaceholder";
import MemoView, { type MemoViewHandle } from "@/components/MemoView";
import { createMemoNavigationState, resolveMemoDetailOrigin } from "@/components/MemoView/navigation";
import OfflineUnavailable from "@/components/OfflineUnavailable";
import { useAppSidebar } from "@/contexts/AppSidebarContext";
import { useAuth } from "@/contexts/AuthContext";
import { useInstance } from "@/contexts/InstanceContext";
import { useMemoBlur } from "@/contexts/MemoBlurContext";
import { MentionResolutionProvider } from "@/contexts/MentionResolutionContext";
import { useLocalStorage } from "@/hooks";
import { getMemoViewCount, useBlogAnalytics } from "@/hooks/useBlogAnalytics";
import { useCanManageMemo } from "@/hooks/useCanManageMemo";
import { useDevicePreferences } from "@/hooks/useDevicePreferences";
import useMemoDetailError from "@/hooks/useMemoDetailError";
import { useInfiniteMemoComments, useInfiniteMemos, useMemo, useMemoRecord } from "@/hooks/useMemoQueries";
import { useSharedMemo, withShareAttachmentLinks } from "@/hooks/useMemoShareQueries";
import { usePendingComments } from "@/hooks/useOutbox";
import { extractBlogPostSummary } from "@/lib/blog-directory";
import { TOP_LEVEL_MEMO_FILTER } from "@/lib/cel-filter";
import { LEGACY_MEMO_COMMENTS_ANCHOR_ID, MEMO_COMMENTS_ANCHOR_ID } from "@/lib/memo-comments";
import { memoNamePrefix } from "@/lib/resource-names";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/router/routes";
import type { Attachment } from "@/types/proto/api/attachment_service_pb";
import { State } from "@/types/proto/api/common_pb";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { useTranslate } from "@/utils/i18n";
import { findMemoAnchorTarget } from "@/utils/markdown-manipulation";
import { isCreatorOrInstanceAdmin } from "@/utils/user";

const MemoSidebarRegistration = ({
  memo,
  parentMemo,
  parentStatus,
  onParentRetry,
  from,
  commentCount,
  readonly,
  onEdit,
  onCommentsOpen,
  onCommentCreate,
  onShareImageOpen,
}: {
  memo: Memo;
  parentMemo?: Memo;
  parentStatus?: MemoParentStatus;
  onParentRetry?: () => void;
  from: string;
  commentCount?: number;
  readonly: boolean;
  onEdit: () => void;
  onCommentsOpen: () => void;
  onCommentCreate: () => void;
  onShareImageOpen: () => void;
}) => {
  const { setMemoDetail } = useAppSidebar();

  useEffect(() => {
    setMemoDetail({
      memo,
      parentMemo,
      parentStatus,
      onParentRetry,
      from,
      commentCount,
      readonly,
      onEdit,
      onCommentsOpen,
      onCommentCreate,
      onShareImageOpen,
    });
  }, [
    commentCount,
    from,
    memo,
    onCommentCreate,
    onCommentsOpen,
    onEdit,
    onShareImageOpen,
    parentMemo,
    parentStatus,
    onParentRetry,
    readonly,
    setMemoDetail,
  ]);

  useEffect(() => () => setMemoDetail(undefined), [setMemoDetail]);

  return null;
};

const MemoDetail = () => {
  const t = useTranslate();
  const { currentUser, isInitialized: authInitialized } = useAuth();
  const { isInitialized: instanceInitialized } = useInstance();
  const [shareImageDialogOpen, setShareImageDialogOpen] = useState(false);
  const [tocCollapsed, setTocCollapsed] = useLocalStorage<boolean>("memos-detail-toc-collapsed", false);
  const [mobileTocOpen, setMobileTocOpen] = useState(false);
  const params = useParams();
  const location = useLocation();
  const { state: locationState, hash } = location;
  const memoViewRef = useRef<MemoViewHandle>(null);
  const commentSectionRef = useRef<MemoCommentSectionHandle>(null);
  const handleShareImageOpen = useCallback(() => setShareImageDialogOpen(true), []);
  const handleEdit = useCallback(() => memoViewRef.current?.openEditor(), []);
  // The memo keeps the width it has in a list: the reading column, or the whole window.
  const { fullWidth } = useDevicePreferences();
  const { data: analytics } = useBlogAnalytics();
  const columnClassName = cn("mx-auto w-full", !fullWidth && "max-w-2xl");

  // Detect share mode from the route parameter.
  const shareToken = params.token;
  const isShareMode = !!shareToken;

  // Primary memo fetch — share token or direct name.
  const memoNameFromParams = params.uid ? `${memoNamePrefix}${params.uid}` : "";
  const {
    data: memoFromDirect,
    error: directError,
    isLoading: directLoading,
    isUnavailable: directUnavailable,
    fetchStatus: directFetchStatus,
  } = useMemo(memoNameFromParams, { enabled: !isShareMode && !!memoNameFromParams });
  const { data: memoFromShare, error: shareError, isLoading: shareLoading } = useSharedMemo(shareToken ?? "", { enabled: isShareMode });

  // With no server, the memo's own request cannot run. A list that showed the memo holds a
  // copy of it, and so does the outbox for a memo that was not sent yet: show that.
  const heldCopy = useMemoRecord(memoNameFromParams);
  const memo = isShareMode ? memoFromShare : (memoFromDirect ?? heldCopy ?? undefined);
  const error = isShareMode ? shareError : directError;
  const isLoading = isShareMode ? shareLoading : directLoading;
  const hasExplicitOrigin =
    !!locationState && typeof locationState === "object" && typeof (locationState as { from?: unknown }).from === "string";
  const resolvedOrigin = resolveMemoDetailOrigin(locationState, { memoArchived: memo?.state === State.ARCHIVED });
  const parentPage = !hasExplicitOrigin && !currentUser && memo?.state !== State.ARCHIVED ? ROUTES.EXPLORE : resolvedOrigin;
  const memoName = memo?.name ?? memoNameFromParams;
  // A Space admin can make another author's memo private and lose access on save.
  // Remember only the current visit, so opening a denied link still goes to 404.
  const canManage = useCanManageMemo(memoFromDirect, currentUser);
  const [managedVisit, setManagedVisit] = useState<string>();
  useEffect(() => {
    if (memoFromDirect && canManage && !isCreatorOrInstanceAdmin(memoFromDirect, currentUser)) setManagedVisit(location.key);
  }, [memoFromDirect, canManage, currentUser, location.key]);
  const displayMemo = useReactMemo(() => {
    if (!memo) return undefined;
    if (!isShareMode) return memo;
    return { ...memo, attachments: withShareAttachmentLinks(memo.attachments as Attachment[], shareToken!) };
  }, [isShareMode, memo, shareToken]);

  useMemoDetailError({
    error: error as Error | null,
  });

  const {
    data: fetchedParent,
    error: parentError,
    isUnavailable: parentUnavailable,
    refetch: refetchParent,
  } = useMemo(memo?.parent || "", {
    enabled: !isShareMode && !!memo?.parent,
  });

  // Private parents return 401 to guests. The transport still owns session
  // recovery; only a settled guest view treats that result as unavailable.
  const guestParentDenied =
    authInitialized && !currentUser && parentError instanceof ConnectError && parentError.code === Code.Unauthenticated;
  const parentStatus: MemoParentStatus | undefined =
    !isShareMode && memo?.parent
      ? parentUnavailable || guestParentDenied
        ? "unavailable"
        : parentError
          ? "error"
          : !fetchedParent
            ? "loading"
            : undefined
      : undefined;
  const parentMemo = parentStatus ? undefined : fetchedParent;
  const parentBlurred = useMemoBlur(parentMemo).hidden;
  const handleParentRetry = useCallback(() => {
    void refetchParent();
  }, [refetchParent]);

  const {
    data: fetchedComments = [],
    fetchNextPage: fetchNextComments,
    hasNextPage: hasNextComments,
    isFetchingNextPage: isFetchingNextComments,
  } = useInfiniteMemoComments(memoName, {
    enabled: !isShareMode && !!memo,
  });
  // Comments still in the outbox follow the ones the server has. One the server has just
  // confirmed can be in both for a moment; the fetched copy wins.
  const pendingComments = usePendingComments(isShareMode ? undefined : memoName);
  const comments = useReactMemo(() => {
    if (pendingComments.length === 0) return fetchedComments;
    const fetchedNames = new Set(fetchedComments.map((comment) => comment.name));
    return [...fetchedComments, ...pendingComments.filter((comment) => !fetchedNames.has(comment.name))];
  }, [fetchedComments, pendingComments]);
  const commentCount = memo ? Math.max(memo.commentCount, comments.length) : 0;

  const handleCommentsOpen = useCallback(() => {
    commentSectionRef.current?.scrollIntoView();
    window.history.replaceState(window.history.state, "", `${location.pathname}${location.search}#${MEMO_COMMENTS_ANCHOR_ID}`);
  }, [location.pathname, location.search]);

  const handleCommentCreate = useCallback(() => {
    handleCommentsOpen();
    void commentSectionRef.current?.openEditor();
  }, [handleCommentsOpen]);

  // Scroll to the hash target once it's in the DOM. The effect re-runs as the memo loads (footnote
  // anchors) and as comments arrive (comment anchors), since the target may render in either; the
  // ref guards against re-scrolling the same hash on every later comments page-load.
  const scrolledHashRef = useRef("");
  useEffect(() => {
    if (!hash) return;
    const scrollKey = `${memoName}\0${hash}`;
    if (scrolledHashRef.current === scrollKey) return;
    const fragment = decodeURIComponent(hash.slice(1));
    const commentSection = commentSectionRef.current;
    if (commentSection && (fragment === MEMO_COMMENTS_ANCHOR_ID || fragment === LEGACY_MEMO_COMMENTS_ANCHOR_ID)) {
      scrolledHashRef.current = scrollKey;
      commentSection.scrollIntoView();
      return;
    }

    // A legacy #comments link on a share-token page has no comment section. Let it
    // resolve to a historical body heading instead of turning into a dead fragment.
    const el = findMemoAnchorTarget(document, memoName, fragment);
    if (!el) return;
    scrolledHashRef.current = scrollKey;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [hash, memo, memoName, comments]);

  const { data: siblingData } = useInfiniteMemos(
    {
      state: State.NORMAL,
      pageSize: 30,
      orderBy: "create_time desc",
      filter: TOP_LEVEL_MEMO_FILTER,
    },
    { enabled: !isShareMode && Boolean(memo) && !memo?.parent },
  );

  const adjacentPosts = useReactMemo(() => {
    const list = siblingData?.pages.flatMap((page) => page.memos) ?? [];
    if (!memo || list.length < 2) return { prev: undefined, next: undefined };
    const idx = list.findIndex((item) => item.name === memo.name);
    if (idx < 0) return { prev: undefined, next: undefined };
    return {
      // List is newest-first: idx + 1 is older (previous post), idx - 1 is newer (next post).
      prev: list[idx + 1],
      next: list[idx - 1],
    };
  }, [memo, siblingData]);

  // Keep the query mounted while revalidating a cached denial. Redirecting
  // earlier would abort the request that could confirm restored access.
  if (!isShareMode && directUnavailable && directFetchStatus === "idle" && !directError) {
    return <Navigate to={managedVisit === location.key ? parentPage : "/404"} replace />;
  }

  if (isShareMode) {
    const isNotFound = error instanceof ConnectError && (error.code === Code.NotFound || error.code === Code.Unauthenticated);
    if (isNotFound || (!isLoading && !memo)) {
      return <Navigate to="/404" replace />;
    }
  }

  // The server does not answer and nothing here holds this memo.
  if (!isShareMode && !memo && directFetchStatus === "paused") {
    return (
      <div className={columnClassName}>
        <OfflineUnavailable />
      </div>
    );
  }

  // Start the permitted requests as soon as routing is unlocked, but do not
  // expose content before tag-blur and instance display settings settle.
  if (isLoading || !memo || !displayMemo || !authInitialized || !instanceInitialized) {
    return null;
  }
  const mentionResolutionContents = [displayMemo.content, ...comments.map((comment) => comment.content)];
  const userResolutionNames = Array.from(
    new Set([displayMemo, ...comments].flatMap((item) => [item.creator, ...(item.reactions ?? []).map((reaction) => reaction.creator)])),
  );
  const postSummary = extractBlogPostSummary(displayMemo);
  const primarySegments = postSummary.primaryCategory ? postSummary.primaryCategory.split("/").filter(Boolean) : [];
  const headings = extractHeadings(displayMemo.content);
  const viewCount = getMemoViewCount(analytics ?? undefined, displayMemo.name);

  return (
    <div className={cn("mx-auto flex w-full items-start justify-center gap-6", fullWidth ? "max-w-none" : "max-w-5xl")}>
      <div className={cn("min-w-0 flex-1", !fullWidth && "max-w-2xl")}>
        <MentionResolutionProvider contents={mentionResolutionContents} userNames={userResolutionNames}>
          <MemoSidebarRegistration
            memo={displayMemo}
            parentMemo={parentMemo}
            parentStatus={parentStatus}
            onParentRetry={handleParentRetry}
            from={parentPage}
            commentCount={isShareMode ? undefined : commentCount}
            readonly={isShareMode}
            onEdit={handleEdit}
            onCommentsOpen={handleCommentsOpen}
            onCommentCreate={handleCommentCreate}
            onShareImageOpen={handleShareImageOpen}
          />

          {/* Top blog breadcrumb & TOC rail toggle */}
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-mu-line/70 pb-2">
            <nav aria-label={t("blog.categories")} className="flex min-w-0 flex-wrap items-center gap-1 mu-caption text-mu-text-secondary">
              <Link
                to={parentPage}
                className="mu-focus inline-flex items-center gap-1 rounded-mu-sm border border-transparent px-1 py-0.5 hover:text-mu-text"
              >
                <ArrowLeftIcon className="mu-icon-xs" aria-hidden="true" />
                <span>{t("blog.all-posts")}</span>
              </Link>
              {primarySegments.map((segment, idx) => {
                const path = primarySegments.slice(0, idx + 1).join("/");
                return (
                  <span key={path} className="inline-flex items-center gap-1">
                    <ChevronRightIcon className="mu-icon-xs opacity-50" aria-hidden="true" />
                    <Link
                      to={`${ROUTES.EXPLORE}?filter=${encodeURIComponent(`categoryPrefix:${path}`)}`}
                      className="mu-focus inline-flex items-center gap-1 rounded-mu-sm border border-transparent px-1 py-0.5 hover:text-mu-text"
                    >
                      {idx === 0 && <FolderIcon className="mu-icon-xs text-mu-accent" aria-hidden="true" />}
                      <span>{segment}</span>
                    </Link>
                  </span>
                );
              })}
            </nav>

            <div className="flex shrink-0 items-center gap-1.5">
              {analytics && (
                <span className="inline-flex items-center gap-1 rounded-full bg-mu-surface px-2 py-0.5 mu-caption tabular-nums text-mu-text-secondary">
                  <EyeIcon className="mu-icon-xs" aria-hidden="true" />
                  <span>{t("blog.views-count", { views: viewCount })}</span>
                </span>
              )}
              {headings.length > 1 && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<ListTreeIcon />}
                  aria-expanded={mobileTocOpen}
                  onClick={() => setMobileTocOpen((prev) => !prev)}
                  className="xl:hidden"
                >
                  {t("blog.toc-title")}
                </Button>
              )}
              <Tooltip.Provider>
                <Tooltip.Root>
                  <Tooltip.Trigger
                    render={
                      <Button
                        variant="ghost"
                        size="sm"
                        icon={tocCollapsed ? <PanelRightOpenIcon /> : <PanelRightCloseIcon />}
                        aria-label={tocCollapsed ? t("blog.expand-toc") : t("blog.collapse-toc")}
                        onClick={() => setTocCollapsed((prev) => !prev)}
                        className="hidden xl:inline-flex"
                      />
                    }
                  />
                  <Tooltip.Popup side="bottom">{tocCollapsed ? t("blog.expand-toc") : t("blog.collapse-toc")}</Tooltip.Popup>
                </Tooltip.Root>
              </Tooltip.Provider>
            </div>
          </div>

          {mobileTocOpen && headings.length > 1 && (
            <div className="mb-3 rounded-mu-lg border border-mu-line bg-mu-surface p-3 xl:hidden">
              <div className="mb-1.5 mu-label-xs text-mu-text-secondary">{t("blog.toc-title")}</div>
              <MemoOutline headings={headings} memoName={displayMemo.name} />
            </div>
          )}

          {!isShareMode && parentStatus && (
            <div className="mb-2 md:hidden">
              <MemoParentPlaceholder status={parentStatus} onRetry={handleParentRetry} />
            </div>
          )}
          {!isShareMode && parentMemo && (
            <div className="w-auto inline-block mb-2 md:hidden">
              <Link
                className="px-3 py-1 border border-mu-line rounded-mu-lg max-w-xs w-auto mu-body flex flex-row justify-start items-center flex-nowrap text-mu-text-secondary hover:shadow hover:opacity-80"
                to={`/${parentMemo.name}`}
                state={createMemoNavigationState(parentPage)}
                viewTransition
              >
                <ArrowUpLeftFromCircleIcon className="mu-icon shrink-0 opacity-60 mr-2" />
                <span className="truncate">{parentBlurred ? t("memo.parent-memo") : parentMemo.content}</span>
              </Link>
            </div>
          )}
          <MemoView
            ref={memoViewRef}
            key={displayMemo.name}
            memo={displayMemo}
            compact={false}
            parentPage={parentPage}
            shareImageDialogOpen={shareImageDialogOpen}
            showCreator
            showVisibility
            showPinned
            showSpace
            onShareImageDialogOpenChange={setShareImageDialogOpen}
          />

          {/* Previous / Next post navigation */}
          {!isShareMode && (adjacentPosts.prev || adjacentPosts.next) && (
            <nav aria-label={t("blog.adjacent-posts")} className="mt-5 grid grid-cols-1 gap-3 border-t border-mu-line pt-4 sm:grid-cols-2">
              {adjacentPosts.prev ? (
                <Link
                  to={`/${adjacentPosts.prev.name}`}
                  state={createMemoNavigationState(parentPage)}
                  viewTransition
                  className="mu-focus flex flex-col gap-1 rounded-mu-lg border border-mu-line bg-mu-surface p-3.5 text-start transition-colors hover:border-mu-control-edge/60 hover:bg-mu-hover/40"
                >
                  <span className="mu-caption inline-flex items-center gap-1 text-mu-text-secondary">
                    <ArrowLeftIcon className="mu-icon-xs" aria-hidden="true" />
                    <span>{t("blog.prev-post")}</span>
                  </span>
                  <span className="mu-label line-clamp-1 text-mu-text">{extractBlogPostSummary(adjacentPosts.prev).title}</span>
                </Link>
              ) : (
                <div className="hidden sm:block" />
              )}
              {adjacentPosts.next && (
                <Link
                  to={`/${adjacentPosts.next.name}`}
                  state={createMemoNavigationState(parentPage)}
                  viewTransition
                  className="mu-focus flex flex-col items-end gap-1 rounded-mu-lg border border-mu-line bg-mu-surface p-3.5 text-end transition-colors hover:border-mu-control-edge/60 hover:bg-mu-hover/40"
                >
                  <span className="mu-caption inline-flex items-center gap-1 text-mu-text-secondary">
                    <span>{t("blog.next-post")}</span>
                    <ArrowRightIcon className="mu-icon-xs" aria-hidden="true" />
                  </span>
                  <span className="mu-label line-clamp-1 text-mu-text">{extractBlogPostSummary(adjacentPosts.next).title}</span>
                </Link>
              )}
            </nav>
          )}

          {!isShareMode && (
            <MemoCommentSection
              ref={commentSectionRef}
              memo={displayMemo}
              comments={comments}
              commentCount={commentCount}
              parentPage={parentPage}
              hasMoreComments={hasNextComments}
              isFetchingMoreComments={isFetchingNextComments}
              onLoadMoreComments={fetchNextComments}
            />
          )}
        </MentionResolutionProvider>
      </div>

      {/* Collapsible sticky right TOC & metadata rail on xl viewports */}
      {!tocCollapsed && (
        <aside aria-label={t("blog.toc-title")} className="sticky top-6 hidden w-60 shrink-0 border-s border-mu-line/70 ps-4 xl:block">
          <MemoDetailSidebar
            memo={displayMemo}
            parentMemo={parentMemo}
            parentStatus={parentStatus}
            onParentRetry={handleParentRetry}
            parentPage={parentPage}
            commentCount={isShareMode ? undefined : commentCount}
            forceReadonly={isShareMode}
            onEdit={handleEdit}
            onCommentsOpen={handleCommentsOpen}
            onCommentCreate={handleCommentCreate}
            onShareImageOpen={handleShareImageOpen}
          />
        </aside>
      )}
    </div>
  );
};

export default MemoDetail;
