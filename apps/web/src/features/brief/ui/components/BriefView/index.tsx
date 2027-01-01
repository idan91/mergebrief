import { useViewerId } from "@web/features/account";
import { Activity, memo, useMemo, useState } from "react";
import type { ExplanationResult } from "contract";
import { SavedItemTargetKinds } from "types/reviews";

import { TokenPlanProvider } from "@web/hooks/useTokenPlan";
import { ExpansionProvider } from "../../../model/expansion/useExpansion";
import { ExpansionSourceProvider } from "../../../model/expansion/useExpansionSource";
import { FileRowsProvider } from "../../../model/file-rows/useFileRows";
import {
  attachChunkListRows,
  attachModelRows,
} from "../../../model/file-rows/cache";
import { ChunkLayoutProvider } from "../../../model/chunk-layout/useChunkLayout";
import { useHeldCardPosition } from "./reading/useHeldCardPosition";
import { ReviewPostureProvider } from "../../hooks/useReviewPosture";
import { ConversationSection } from "@web/features/conversation";
import { RegionBoundary } from "@web/components/RegionBoundary";
import { SavedItems, SaveForLater, SubmitModal } from "@web/features/review";
import {
  ReviewFlowProvider,
  ReviewSessionProvider,
  SavedItemsProvider,
} from "@web/features/review/session";
import { MarkReadyModal } from "./MarkReadyModal";
import { ChunkWindowProvider } from "./reading/chunk-windows";
import { projectRevision } from "../../../model/comparison/revision-explanation";
import { RevisionExplanation } from "./RevisionExplanation";
import { createEvidenceSpanReader } from "./RevisionExplanation/SupportingCode/utils";
import { useRevisionTiming } from "./comparison/useRevisionTiming";
import { ChangesOnlyView } from "./ChangesOnlyView";
import { FocusIndicator } from "./FocusIndicator";
import { FocusPanel } from "./FocusPanel";
import { FocusShortcuts } from "./FocusShortcuts";
import { LargeTitle } from "./LargeTitle";
import { DiffTimeoutNotice } from "../DiffTimeoutNotice";
import { LineLinkNotice } from "./LineLinkNotice";
import { resolvePassage, hasPassageDraft } from "../Explanation/passage-target";
import { deriveInventory } from "../ChangeInventory/utils";
import { OutcomeWarnings } from "../ChangeInventory/OutcomeWarnings";
import { Explanation } from "../Explanation";
import { OutcomePictures } from "./OutcomePictures";
import { ExplanationPanel } from "../../../explanation/ExplanationPanel";
import { useExplanationReading } from "../../../explanation/useExplanation";
import { mayArrive } from "../../../explanation/utils";
import { Masthead } from "./Masthead";
import { IntentBar } from "./IntentBar";
import { ProductDiffBar } from "./ProductDiffBar";
import { CarryOver } from "./CarryOver";
import { CodePendingMark } from "./CodePendingMark";
import { Header } from "./Header";
import { BriefControlsSheet } from "./BriefControlsSheet";
import { LandscapeRow } from "./LandscapeRow";
import { useHeldPassageLink } from "./hooks/useHeldPassageLink";
import { useRotationHold } from "./hooks/useRotationHold";
import { PhoneBar } from "./PhoneBar";
import { Toast } from "@web/components/Toast";
import { ReadingToolbar } from "./ReadingToolbar";
import { ReanchorBanner } from "./ReanchorBanner";
import { ReturnBar } from "./ReturnBar";
import { RiskFlagModals } from "./RiskFlagModals";
import { ShortcutsModal } from "@web/components/ShortcutsModal";
import { NoticeSurfaces, VersionNotice } from "@web/features/version";
import { ConnectionNotice } from "@web/features/settings";
import { BRIEF_SHORTCUT_SECTIONS } from "./consts";
import { Sidebar } from "./Sidebar";
import { StickyGroupTitle } from "./StickyGroupTitle";
import { StoryView } from "./StoryView";
import {
  buildSavedGroups,
  CONTENT_START_ATTR,
  deriveChunkSizes,
} from "./utils";
import { buildLineOwnersByFile } from "../../../model/utils/line-owner";
import { CompareParams } from "../../../model/comparison/types";
import type { ChangesReviewWiring } from "./ChangesOnlyView/types";
import { ReadingPositionProvider } from "./reading/reading-position";
import styles from "./BriefView.module.scss";
import { useBriefViewFacade } from "./useBriefViewFacade";
import type { BriefViewProps, ScopePaneProps, StoryMainStyle } from "./types";

export { markReadyBatchFailureCopy } from "./utils";
export { POST_COMMENT_COPY_KEYS } from "./drafts/useOwnDraftFlow";
export { OWN_DRAFT_STALE_COMPOSER_REASON_KEY } from "./consts";
export type { BriefViewProps, OwnDraftPlan } from "./types";

const ScopePane = memo(
  function ScopePane({ children }: ScopePaneProps) {
    return children;
  },
  (_previous, next) => next.frozen,
);

export function BriefView({
  reading,
  address,
  pr,
  review,
  conversation,
}: BriefViewProps) {
  const viewerId = useViewerId();
  // Restored drafts resolve their lines against the rows; the screen keeps
  // the stable model, so a landed diff re-renders only the cards.
  const sessionModel = useMemo(
    () => attachModelRows(reading.model, reading.fileRows),
    [reading.model, reading.fileRows],
  );
  return (
    <ReviewSessionProvider
      key={viewerId}
      briefId={reading.briefId}
      model={sessionModel}
      reads={review?.sessionReads}
      session={review?.session}
      writes={review?.writes}
    >
      <SavedItemsProvider
        readOnly={review?.readOnly !== undefined}
        revisionPending={address.revisionPending}
        target={review?.writes?.savedItemTarget}
      >
        <BriefViewContent
          reading={reading}
          address={address}
          pr={pr}
          review={review}
          conversation={conversation}
        />
      </SavedItemsProvider>
    </ReviewSessionProvider>
  );
}

function BriefViewContent(props: BriefViewProps) {
  const { reading, pr, conversation } = props;
  const { brief, briefId, model, fileRows, repoConfig, chunkLayout } = reading;
  const {
    t,
    chunkFooter,
    focusPanel,
    focusPanelShown,
    attributeRail,
    pendingShown,
    overlay,
    sinceMarkers,
    ownDraftActive,
    writesDisabled,
    writesDisabledReason,
    postingDisabledReason,
    session,
    regions,
    band,
    sidebar,
    sidebarLayout,
    inChangesScope,
    changesPaneMounted,
    storyPaneMounted,
    chunkWindowsRef,
    scrollToTop,
    queueJumpFromChanges,
    queueChunkJumpFromChanges,
    submitOpen,
    toast,
    liveMessage,
    reanchorLocation,
    cancelReanchorFromBanner,
    conversationWiring,
    revisionNav,
    submitFlow,
    liveSubmit,
    markReady,
    intentBarRef,
    showIntentBar,
    flowStore,
    posture,
    readingPosition,
    expansion,
    openSubmit,
    draftCommentCount,
    closeSubmit,
    submitFromModal,
    jumpToSubmitItem,
    conversationReadOnly,
    announce,
    diffView,
    toggleDiffView,
    cardTrack,
    conversationPlan,
    expansionSource,
    openPassage,
    explanationReturn,
    returnToExplanation,
    lineLinkMissed,
    dismissLineLinkMiss,
    shareChunk,
    jumpToChunkUnderStack,
    jumpToChunkFromSidebar,
    codeSwitch,
    toggleCode,
    viewStore,
    staleHead,
    largeTitle,
    attachLargeTitle,
    phoneChrome,
    riskAttrCycle,
  } = useBriefViewFacade(props);

  const explanationScope = pr?.explanationScope;
  // The provider memoizes on this identity, so it has to be stable itself.
  const chunkSizes = useMemo(() => {
    const chunks = model.groups.flatMap((group) => group.chunks);
    const attachedChunks = attachChunkListRows(chunks, fileRows);
    return deriveChunkSizes(attachedChunks, chunkLayout?.counts);
  }, [model.groups, chunkLayout?.counts, fileRows]);
  useHeldCardPosition(
    chunkLayout?.codePending === true,
    chunkWindowsRef.current,
  );
  const readSpan = useMemo(createEvidenceSpanReader, []);
  const evidenceReview = useMemo(
    () => ({
      chunks: session.readingOrderedChunks,
      marks: overlay.marks,
      marksPending: overlay.marksPending,
      open: openPassage,
      readSpan,
    }),
    [
      session.readingOrderedChunks,
      overlay.marks,
      overlay.marksPending,
      openPassage,
      readSpan,
    ],
  );
  const { state: explanation, resultId } =
    useExplanationReading(explanationScope);
  const permittedResultId = pr?.explanationReadOnly ? undefined : resultId;
  useRevisionTiming(overlay, explanation, permittedResultId);
  const revision = projectRevision(overlay.activeCompare, overlay);
  useHeldCardPosition(overlay.revisionPending, chunkWindowsRef.current);
  const holdPassageLink = useHeldPassageLink(fileRows !== undefined);
  useHeldCardPosition(mayArrive(explanation), chunkWindowsRef.current);
  // Per file, shared by both scopes: a story card frames a sibling span with
  // its owner, a Changes guest table anchors a row to it.
  const lineOwnersByFile = useMemo(
    () => buildLineOwnersByFile(model, t),
    [model, t],
  );
  const changesReview = useMemo<ChangesReviewWiring>(
    () => ({
      lineOwnersByFile,
      lineThreadsByFile: conversationWiring.lineThreadsByFile,
      conversationComposer: conversationWiring.conversationComposer,
    }),
    [
      lineOwnersByFile,
      conversationWiring.lineThreadsByFile,
      conversationWiring.conversationComposer,
    ],
  );
  const groupTitles = Object.fromEntries(
    brief.changeGroups.map((group) => [group.id, group.title]),
  );
  const [displayed, setDisplayed] = useState<ExplanationResult>();
  const selectedResult =
    regions.overview &&
    displayed &&
    explanationScope &&
    displayed.headSha === explanationScope.head &&
    displayed.baseSha === explanationScope.base
      ? displayed
      : undefined;
  const inventory = useMemo(
    () => deriveInventory(t, model, reading.filePatches, selectedResult),
    [t, model, reading.filePatches, selectedResult],
  );
  const savedItemTarget = props.review?.writes?.savedItemTarget;
  const intentBar = brief.intentCheck ? (
    <IntentBar
      groupTitles={groupTitles}
      key={`intent-${briefId}`}
      intentCheck={brief.intentCheck}
      jumpToGroup={(groupId) => queueJumpFromChanges(groupId, false)}
      ref={intentBarRef}
    />
  ) : null;
  const productDiffBar = brief.productDiff ? (
    <ProductDiffBar
      groupTitles={groupTitles}
      key={`product-diff-${briefId}`}
      jumpToGroup={(groupId) => queueJumpFromChanges(groupId, false)}
      productDiff={brief.productDiff}
    />
  ) : null;
  const conversationSection =
    regions.conversation && conversationPlan !== undefined ? (
      <RegionBoundary
        failureClassName={styles["conversationFailure"]}
        heading={<h2>{t("conversation.renderFailed")}</h2>}
        holdsServerFailure
        resetKey={briefId}
      >
        <ConversationSection
          key={`conversation-${briefId}`}
          {...conversationReadOnly}
          chunks={session.readingOrderedChunks}
          filter={conversation?.filter}
          focusThreadId={conversation?.focusThreadId}
          jumpToChunk={conversationWiring.jumpToChunkFromConversation}
          localComments={session.reviewComments}
          markCommentsSubmitted={(ids) =>
            session.actions.markCommentsSubmitted(ids)
          }
          open={conversationWiring.open}
          onToggle={conversationWiring.toggleOpen}
          plan={conversationPlan}
          submittedReviewIds={session.submittedReviewIds}
          beginSmoothScroll={chunkWindowsRef.current.beginSmoothScroll}
        />
      </RegionBoundary>
    ) : null;
  const savedItems = (
    <SavedItems
      displayedResult={selectedResult}
      groups={buildSavedGroups(t, model.groups)}
      jumpToGroup={(groupId) => queueJumpFromChanges(groupId, true)}
      key={briefId}
    />
  );
  const readThroughAvailable =
    overlay.compareState.view === "full" && session.chunkIds.length > 0;
  const toolbarFilter =
    conversation !== undefined &&
    conversationWiring.conversationFilterFacets !== undefined
      ? {
          filter: conversationWiring.conversationFilterFacets.applied,
          hiddenInlineThreads:
            conversationWiring.conversationFilterFacets.hiddenInlineThreads,
          reviewers: conversationWiring.conversationFilterFacets.reviewers,
          verdicts: conversationWiring.conversationFilterFacets.verdicts,
          onChange: conversation.onFilterChange,
        }
      : undefined;
  const toolbarControls = {
    filter: toolbarFilter,
    rail: attributeRail,
    jumpToGroup: session.jumpToGroup,
    riskAttrCycle,
    supportingCollapse: session.supportingCollapse,
    toggleCollapseSupporting: session.toggleCollapseSupporting,
    startReadThrough: readThroughAvailable
      ? session.startReadThrough
      : undefined,
    comparison: overlay.comparison,
    revisionNav,
  };
  const ownDraftHeader = ownDraftActive
    ? {
        markReady: markReady.request,
        pending: markReady.pending,
        unavailable: !markReady.available,
      }
    : undefined;
  const sheetToolbarControls = regions.toolbar ? toolbarControls : undefined;
  const chunksSheetExpanded = regions.sidebar && sidebar.expanded;
  const openChunksSheet = regions.sidebar ? sidebar.toggle : undefined;
  useRotationHold(readingPosition, session.placeChunkUnderStack);
  const landscapeRow = regions.landscapeRow ? (
    <LandscapeRow
      key={`landscape-row-${briefId}`}
      brief={brief}
      chunkIds={session.chunkIds}
      controlsRef={phoneChrome.rowControlsRef}
      sidebarSheetOpen={chunksSheetExpanded}
      indicatorRef={phoneChrome.rowIndicatorRef}
      jumpToChunk={jumpToChunkUnderStack}
      markReviewed={session.markReviewed}
      marksDisabled={writesDisabled}
      model={model}
      openBriefControls={phoneChrome.openControls}
      openChunks={session.openChunks}
      placeChunkUnderStack={session.placeChunkUnderStack}
      openSidebarSheet={openChunksSheet}
      pending={pendingShown}
      scope={overlay.compareState.view}
      shareChunk={shareChunk}
      toggleChunk={session.toggleChunk}
    />
  ) : undefined;
  const focusPanelState = focusPanel.open ? "open" : "closed";
  const focusPanelBeside = focusPanelShown && !focusPanel.sheet;
  const focusPanelAttr = focusPanelBeside ? focusPanelState : undefined;
  const focusPanelInstant = focusPanelBeside && focusPanel.instant;
  const mainStyle: StoryMainStyle =
    cardTrack.track === undefined
      ? {}
      : { "--story-card-track": `${cardTrack.track}px` };

  return (
    <ReviewFlowProvider store={flowStore}>
      <ReviewPostureProvider posture={posture}>
        <TokenPlanProvider briefKey={briefId} chunkSizes={chunkSizes}>
          <ExpansionSourceProvider source={expansionSource}>
            <ExpansionProvider store={expansion}>
              <FileRowsProvider cache={fileRows}>
                <ChunkLayoutProvider state={chunkLayout}>
                  <ReadingPositionProvider store={readingPosition}>
                    <Header
                      toggleShortcuts={session.toggleShortcuts}
                      focusMode={session.focusMode}
                      savedItems={savedItems}
                      largeTitle={largeTitle}
                      landscapeRow={landscapeRow}
                      brief={brief}
                      livePrState={pr?.livePrState}
                      authorLogin={pr?.authorLogin}
                      briefId={briefId}
                      repoId={pr?.repoId}
                      model={model}
                      totals={session.totals}
                      progress={session.progress}
                      openSubmit={openSubmit}
                      draftCommentCount={draftCommentCount}
                      availability={overlay.availability}
                      compareState={overlay.compareState}
                      controlsSlot={pr?.headerControls}
                      revisionPending={pendingShown}
                      jumpToGroup={(groupId) =>
                        queueJumpFromChanges(groupId, false)
                      }
                      jumpToGroupHeading={(groupId) =>
                        queueJumpFromChanges(groupId, true)
                      }
                      ownDraft={ownDraftHeader}
                    />
                    <ConnectionNotice surface={NoticeSurfaces.BRIEF} />
                    <VersionNotice surface={NoticeSurfaces.BRIEF} />
                    {lineLinkMissed ? (
                      <LineLinkNotice onDismiss={dismissLineLinkMiss} />
                    ) : null}
                    {pr?.diffTimeout === undefined ? null : (
                      <div className={styles["diffTimeoutBand"]}>
                        <DiffTimeoutNotice retry={pr.diffTimeout} />
                      </div>
                    )}
                    {session.focusMode ? (
                      <FocusIndicator
                        indicatorRef={session.focusIndicatorRef}
                        groups={model.groups}
                        jumpToChunk={session.jumpToChunk}
                        exitFocusMode={session.toggleFocusMode}
                      />
                    ) : null}
                    {reanchorLocation !== undefined ? (
                      <ReanchorBanner
                        cancel={cancelReanchorFromBanner}
                        location={reanchorLocation}
                      />
                    ) : null}
                    <main
                      className={`main ${styles["readingColumn"]}`}
                      style={mainStyle}
                      data-diff-view={diffView}
                      id="main-content"
                      tabIndex={-1}
                      data-zen={session.focusMode ? "on" : undefined}
                      data-focus-panel={focusPanelAttr}
                      data-focus-panel-motion={
                        focusPanelInstant ? "instant" : undefined
                      }
                      data-pending={pendingShown ? "" : undefined}
                      data-sidebar={regions.sidebar ? sidebarLayout : undefined}
                      data-sidebar-slide={
                        regions.sidebar ? sidebar.slide : undefined
                      }
                      data-phone-bar={regions.phoneBar ? "" : undefined}
                      aria-busy={pendingShown || undefined}
                      inert={pendingShown || undefined}
                    >
                      {regions.summary ? (
                        <LargeTitle
                          ref={attachLargeTitle}
                          authorLogin={pr?.authorLogin}
                          brief={brief}
                          livePrState={pr?.livePrState}
                          model={model}
                          ownDraft={ownDraftActive}
                          repoConfig={repoConfig}
                          repoId={pr?.repoId}
                          totals={session.totals}
                        />
                      ) : null}
                      {regions.carryOver ? (
                        <CarryOver
                          headSha={brief.pr.sha}
                          jumpToItem={jumpToSubmitItem}
                          model={model}
                        />
                      ) : null}

                      {storyPaneMounted && explanationScope ? (
                        <div
                          className={styles["explanationSlot"]}
                          hidden={!regions.overview}
                        >
                          <ExplanationPanel
                            key={JSON.stringify(explanationScope)}
                            readOnly={pr?.explanationReadOnly === true}
                            announce={announce}
                            scope={explanationScope}
                            renderResult={(result) => (
                              <Explanation
                                key={result.id}
                                highlights={overlay.highlights}
                                result={result}
                                summary={brief.summary}
                                intentCheck={brief.intentCheck}
                                onShowIntentCheck={showIntentBar}
                                onDisplay={setDisplayed}
                                renderSave={(outcomeId, headingId) =>
                                  result.current &&
                                  savedItemTarget?.base === result.baseSha &&
                                  savedItemTarget.head === result.headSha ? (
                                    <SaveForLater
                                      target={{
                                        kind: SavedItemTargetKinds.OUTCOME,
                                        id: `${result.id}:${outcomeId}`,
                                      }}
                                      headingId={headingId}
                                    />
                                  ) : null
                                }
                                renderWarnings={(id) =>
                                  result === selectedResult ? (
                                    <OutcomeWarnings
                                      inventory={inventory}
                                      outcomeId={id}
                                      jumpToChunk={(chunkId, event) =>
                                        jumpToChunkFromSidebar(
                                          chunkId,
                                          event.detail === 0,
                                        )
                                      }
                                    />
                                  ) : null
                                }
                                renderPictures={(visual) => (
                                  <OutcomePictures
                                    brief={brief}
                                    visual={visual}
                                  />
                                )}
                                onOpen={(passage, { title }) => {
                                  const target = resolvePassage(
                                    {
                                      chunks: session.readingOrderedChunks,
                                      files: inventory.files,
                                      scope: explanationScope,
                                      result,
                                    },
                                    passage,
                                  );
                                  return target
                                    ? openPassage(target, title)
                                    : holdPassageLink(passage);
                                }}
                                hasDraft={(passage) => {
                                  if (
                                    !session.reviewComments.length ||
                                    !props.review?.session
                                  ) {
                                    return false;
                                  }
                                  const target = resolvePassage(
                                    {
                                      chunks: session.readingOrderedChunks,
                                      files: inventory.files,
                                      scope: explanationScope,
                                      result,
                                    },
                                    passage,
                                  );
                                  return (
                                    target !== undefined &&
                                    hasPassageDraft(
                                      session.reviewComments,
                                      passage,
                                      target,
                                    )
                                  );
                                }}
                              />
                            )}
                          />
                        </div>
                      ) : null}
                      {storyPaneMounted && regions.summary ? (
                        <Activity
                          mode={regions.overview ? "visible" : "hidden"}
                        >
                          <Masthead
                            explanation={explanation}
                            hasToolbar={regions.toolbar}
                            totals={session.totals}
                            ownDraft={ownDraftActive}
                            brief={brief}
                            model={model}
                            repoConfig={repoConfig}
                          >
                            {productDiffBar}
                            {intentBar}
                            {conversationSection}
                          </Masthead>
                        </Activity>
                      ) : null}

                      {regions.overview &&
                      overlay.activeCompare !== CompareParams.OFF ? (
                        <RevisionExplanation
                          key={JSON.stringify([
                            briefId,
                            overlay.activeCompare,
                            overlay.activeRawSpanDiff?.queryKey,
                            overlay.selectionKey,
                          ])}
                          review={evidenceReview}
                          view={revision}
                          query={overlay.activeRawSpanDiff}
                          collapsed
                        />
                      ) : null}
                      {regions.toolbar ? (
                        <ReadingToolbar
                          key={`toolbar-${briefId}`}
                          comparison={overlay.comparison}
                          revisionNav={revisionNav}
                          startReadThrough={toolbarControls.startReadThrough}
                          filter={toolbarControls.filter}
                          jumpToGroup={toolbarControls.jumpToGroup}
                          rail={toolbarControls.rail}
                          riskAttrCycle={toolbarControls.riskAttrCycle}
                          supportingCollapse={
                            toolbarControls.supportingCollapse
                          }
                          toggleCollapseSupporting={
                            toolbarControls.toggleCollapseSupporting
                          }
                        />
                      ) : null}

                      <div
                        aria-hidden="true"
                        {...{ [CONTENT_START_ATTR]: "" }}
                      />
                      {regions.stickyGroupTitle ? (
                        <StickyGroupTitle
                          key={briefId}
                          groups={model.groups}
                          jumpToGroupHeading={session.jumpToGroupHeading}
                        />
                      ) : null}
                      <CodePendingMark viewStore={viewStore} />
                      <ChunkWindowProvider registry={chunkWindowsRef.current}>
                        {changesPaneMounted ? (
                          <div hidden={!inChangesScope || undefined}>
                            <ScopePane frozen={!inChangesScope}>
                              <ChangesOnlyView
                                key={`changes-${briefId}`}
                                compare={
                                  overlay.activeCompare ===
                                  CompareParams.LAST_REVIEW
                                    ? CompareParams.LAST_REVIEW
                                    : CompareParams.PREVIOUS_BRIEF
                                }
                                brief={brief}
                                model={model}
                                range={overlay.range}
                                revisionPending={overlay.revisionPending}
                                selectionKey={overlay.selectionKey}
                                revisionFailure={overlay.revisionFailure}
                                narrative={overlay.narrative}
                                skipReason={overlay.skipReason}
                                narrativeUnchanged={overlay.narrativeUnchanged}
                                delta={overlay.delta}
                                deltaSkipped={overlay.deltaSkipped}
                                deltaUnchanged={overlay.deltaUnchanged}
                                rawSpanDiff={overlay.activeRawSpanDiff}
                                deltaSpan={overlay.deltaSpanStatus}
                                deltaSpanLanding={overlay.deltaSpanLanding}
                                narrativeSpanRows={overlay.narrativeSpanRows}
                                evidenceReview={evidenceReview}
                                jumpToChunk={queueChunkJumpFromChanges}
                                review={changesReview}
                              />
                            </ScopePane>
                          </div>
                        ) : null}
                        {storyPaneMounted ? (
                          <div hidden={inChangesScope || undefined}>
                            <ScopePane frozen={inChangesScope}>
                              <StoryView
                                brief={brief}
                                chunkActionsFor={session.chunkActionsFor}
                                openChunkActions={session.openChunkActions}
                                closeChunkActions={session.closeChunkActions}
                                diffView={diffView}
                                model={model}
                                lineOwnersByFile={lineOwnersByFile}
                                comparison={overlay.comparison}
                                focusMode={session.focusMode}
                                sidebar={sidebarLayout}
                                cardTrack={cardTrack}
                                openComparison={pr?.openComparison}
                                sinceMarkers={sinceMarkers}
                                openChunks={session.openChunks}
                                viewStore={viewStore}
                                largeCodePending={session.largeCodePending}
                                addressedReviewComments={brief.reviewComments}
                                conversationByChunk={
                                  conversationWiring.conversationByChunk
                                }
                                hiddenThreadsByFile={
                                  conversationWiring.hiddenThreadsByFile
                                }
                                lineThreadsByFile={
                                  conversationWiring.lineThreadsByFile
                                }
                                jumpToLine={
                                  conversationWiring.jumpToChunkFromConversation
                                }
                                shareChunk={shareChunk}
                                conversationComposer={
                                  conversationWiring.conversationComposer
                                }
                                jumpToChunk={jumpToChunkUnderStack}
                                markReviewed={session.markReviewed}
                                marksDisabled={writesDisabled}
                                toggleChunk={session.toggleChunk}
                                chunkFooter={chunkFooter}
                                codeShown={codeSwitch.shown}
                                toggleCode={toggleCode}
                              />
                            </ScopePane>
                          </div>
                        ) : null}
                      </ChunkWindowProvider>
                    </main>
                    {regions.sidebar ? (
                      <Sidebar
                        inventory={inventory}
                        key={`sidebar-${briefId}`}
                        band={band}
                        groupThreadCounts={conversationWiring.groupThreadCounts}
                        groups={model.groups}
                        jumpToGroup={session.jumpToGroup}
                        jumpToGroupHeading={session.jumpToGroupHeading}
                        jumpToChunk={jumpToChunkFromSidebar}
                        scrollToTop={scrollToTop}
                        pending={pendingShown}
                        state={sidebar}
                        toggleShortcuts={session.toggleShortcuts}
                        diffView={diffView}
                        toggleDiffView={toggleDiffView}
                        revisions={reading.revisions}
                        sheetTriggerRef={phoneChrome.sheetTriggerRef}
                      />
                    ) : null}
                    {regions.phoneBar ? (
                      <PhoneBar
                        chunkIds={session.chunkIds}
                        chunksExpanded={chunksSheetExpanded}
                        controlsRef={phoneChrome.barControlsRef}
                        indicatorRef={phoneChrome.barIndicatorRef}
                        jumpToChunk={jumpToChunkUnderStack}
                        openBriefControls={phoneChrome.openControls}
                        openChunks={openChunksSheet}
                        scope={overlay.compareState.view}
                      />
                    ) : null}
                    {phoneChrome.controlsOpen ? (
                      <BriefControlsSheet
                        availability={overlay.availability}
                        brief={brief}
                        briefId={briefId}
                        close={phoneChrome.closeControls}
                        compareState={overlay.compareState}
                        controlsSlot={pr?.headerControls}
                        draftCommentCount={draftCommentCount}
                        model={model}
                        openSubmit={openSubmit}
                        ownDraft={ownDraftHeader}
                        repoConfig={repoConfig}
                        toggleShortcuts={session.toggleShortcuts}
                        toolbar={sheetToolbarControls}
                        totals={session.totals}
                      />
                    ) : null}
                    {ownDraftActive ? null : (
                      <>
                        <SubmitModal
                          key={briefId}
                          previewReview={submitFlow.previewReview}
                          receipt={session.receipt}
                          open={submitOpen}
                          close={closeSubmit}
                          outcome={session.reviewOutcome}
                          setOutcome={(outcome) => {
                            if (writesDisabledReason !== undefined) {
                              announce(writesDisabledReason);
                              return;
                            }
                            session.actions.setOutcome(outcome);
                          }}
                          submit={submitFromModal}
                          unresolvedItems={session.unresolvedItems}
                          jumpToItem={jumpToSubmitItem}
                          submitPending={
                            liveSubmit && postingDisabledReason === undefined
                              ? submitFlow.pending
                              : false
                          }
                          blockedReasonOverride={postingDisabledReason}
                          blockedReasonWith={
                            liveSubmit
                              ? submitFlow.blockedReasonWith
                              : undefined
                          }
                          submitError={
                            liveSubmit && postingDisabledReason === undefined
                              ? submitFlow.error
                              : null
                          }
                          unconfirmedPreviewId={submitFlow.unconfirmedPreviewId}
                          submitNote={liveSubmit ? submitFlow.note : null}
                          staleHead={staleHead}
                          mentionSource={
                            conversationWiring.conversationComposer
                              ?.mentionSource
                          }
                        />
                      </>
                    )}
                    {ownDraftActive ? null : (
                      <RiskFlagModals flagsById={model.flagsById} />
                    )}
                    {markReady.gateMounted ? (
                      <MarkReadyModal
                        open={markReady.gateOpen}
                        flags={model.flags}
                        unpostedDraftCount={markReady.unpostedDraftCount}
                        close={markReady.closeGate}
                        markReadyAnyway={markReady.markReadyAnyway}
                        jumpToFlag={markReady.jumpToFlag}
                        jumpToDrafts={markReady.jumpToDrafts}
                        intentGapCount={markReady.intentGapCount}
                        intentTensionCount={markReady.intentTensionCount}
                        jumpToIntentGaps={markReady.jumpToIntentGaps}
                        postDrafts={markReady.postDraftsOnReady}
                        setPostDrafts={markReady.setPostDraftsOnReady}
                        busyLabel={markReady.batchBusyLabel}
                      />
                    ) : null}
                    <ShortcutsModal
                      open={session.shortcutsOpen}
                      close={session.closeShortcuts}
                      sections={BRIEF_SHORTCUT_SECTIONS}
                    />
                    {focusPanelShown ? (
                      <FocusPanel
                        model={model}
                        jumpToChunk={jumpToChunkUnderStack}
                        instant={focusPanel.instant}
                        open={focusPanel.open}
                        sheet={focusPanel.sheet}
                        setOpen={focusPanel.setOpen}
                      />
                    ) : null}
                    {session.focusMode ? <FocusShortcuts /> : null}
                    {explanationReturn ? (
                      <ReturnBar
                        opener={explanationReturn.opener}
                        raised={toast !== ""}
                        title={explanationReturn.title}
                        onReturn={returnToExplanation}
                      />
                    ) : null}
                    <Toast message={toast} testId="brief-toast" />
                    <div
                      className="sr-only"
                      data-testid="brief-live"
                      role="status"
                      aria-live="polite"
                      aria-atomic="true"
                    >
                      {liveMessage}
                    </div>
                  </ReadingPositionProvider>
                </ChunkLayoutProvider>
              </FileRowsProvider>
            </ExpansionProvider>
          </ExpansionSourceProvider>
        </TokenPlanProvider>
      </ReviewPostureProvider>
    </ReviewFlowProvider>
  );
}
