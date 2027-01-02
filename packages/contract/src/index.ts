// The curated wire surface. Everything here is what an API response carries
// or what a client sends: no handlers, no middleware, no database access, and
// no re-export of the API app.
export {
  ATTACHMENT_ASSET_ORIGIN,
  ATTACHMENT_ASSET_PATH_PREFIX,
  ATTACHMENT_BRANCH,
  ATTACHMENT_EXTENSION_BY_MEDIA_TYPE,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_THUMBNAIL_PARAM,
  AttachmentMediaTypes,
  AttachmentParseErrorCodes,
  AttachmentSourceKinds,
  AttachmentThumbnails,
  buildAttachmentBranchUrl,
  isAttachmentAssetId,
  parseAttachmentAssetId,
  parseAttachmentFileName,
  parseAttachmentSource,
  readAssetPathId,
  sniffImageMediaType,
  VIDEO_ASSETS_MISSING_PARAM,
  type AssetAttachmentSource,
  type AttachmentAssetId,
  type AttachmentBranchLocation,
  type AttachmentFile,
  type AttachmentMediaType,
  type AttachmentParseErrorCode,
  type AttachmentSource,
  type AttachmentSourceKind,
  type AttachmentThumbnail,
  type BranchAttachmentSource,
  type UploadAttachmentResponse,
  type VideoAssetsResponse,
} from "./attachments";
export {
  AttentionItemKinds,
  AttentionSubjectTypes,
  type AttentionItem,
  type AttentionItemKind,
  type AttentionLocation,
  type AttentionSubject,
  type AttentionSubjectType,
  type ClearedBy,
  type FileAttentionLocation,
  type LineAttentionLocation,
} from "./attention";
export { RequestBounds } from "./bounds";
export type {
  CatalogOperation,
  ReadCapabilitiesResponse,
} from "./capabilities";
export type {
  CollaboratorsResponse,
  CollaboratorView,
  ConversationAuthorView,
  ConversationCommentView,
  ConversationResponse,
  ConversationReviewView,
  ConversationThreadView,
  CreateInlineCommentBody,
  PostedCommentResponse,
  PrLevelCommentView,
  ReplyToCommentBody,
  ThreadResolutionResponse,
} from "./conversation";
export {
  ApiErrorCodes,
  ApiErrorEnglishByCode,
  ApiErrorStatusByCode,
  parseApiErrorBody,
  type ApiErrorBody,
  type ApiErrorCode,
} from "./errors";
export type { FileRangeView } from "./file-range";
export {
  InboxQueryBounds,
  InboxQueryKeys,
  type InboxCountsView,
  type InboxItem,
  type InboxQueryKey,
  type InboxRepositoryView,
  type InboxResponse,
  type InboxStackView,
  type Page,
  type ReachableInstallationView,
} from "./inbox";
export type { SpendLargeRuns, SpendView } from "./spend";
export type {
  ConfigValueView,
  InstanceConfigKeyView,
  InstanceConfigView,
  ListConfigValue,
  ScalarConfigValue,
  VariableConfigValue,
  WithheldConfigValue,
} from "./instance-config";
export {
  ALLOWED_ID_PATTERN,
  ALLOWED_LOGIN_PATTERN,
  AllowedListBounds,
  AllowedListQueryKeys,
  type AddAllowedAccountBody,
  type AddAllowedPersonBody,
  type AllowedAccountCandidateView,
  type AllowedAccountCandidatesView,
  type AllowedEntryAddedResponse,
  type AllowedEntryRemovedResponse,
  type AllowedEntryView,
  type AllowedListsView,
  type AllowedPersonView,
} from "./allowed-lists";
export {
  ConnectionSecretBounds,
  JiraEmailBounds,
  parseConnectionSecret,
  parseJiraEmail,
  parseJiraSiteLabel,
  readJiraSiteLabel,
  type ConnectionView,
  type ConnectionsView,
  type JiraLinkHostsSavedResponse,
  type SaveConnectionBody,
  type SetJiraLinkHostsBody,
} from "./connections";
export {
  ProviderModelsBounds,
  ProviderModelsQueryKeys,
  type ProviderModelView,
  type ProviderModelsView,
} from "./provider-models";
export {
  decideGeneratorEffect,
  type GeneratorChoice,
  type GeneratorKnobSavedResponse,
  type GeneratorSavedResponse,
  type SetGeneratorBody,
  type SetGeneratorKnobBody,
} from "./generator-settings";
export {
  LinkFetchBounds,
  decideLinkFetchEffect,
  type LinkFetchForm,
  type LinkFetchSavedResponse,
  type SetLinkFetchBody,
} from "./link-fetch";
export {
  TrackerQueryKeys,
  type GitHubTrackerForm,
  type JiraTrackerForm,
  type NotionTrackerForm,
  type SaveTrackerBody,
  type TrackerEntryView,
  type TrackerForm,
  type TrackerRemovedResponse,
  type TrackerSavedResponse,
  type TrackersView,
} from "./trackers";
export {
  decideDailyCapEffect,
  decideRetentionEffect,
  type DailyCapSavedResponse,
  type DraftDebounceSavedResponse,
  type RetentionSavedResponse,
  type SetDailyCapBody,
  type SetDraftDebounceBody,
  type SetRetentionBody,
  type SetUpdateCheckBody,
  type UpdateCheckSavedResponse,
} from "./setting-values";
export {
  AttachmentLimitBounds,
  type AttachmentLimitsForm,
  type AttachmentLimitsSavedResponse,
  type SetAttachmentLimitsBody,
} from "./attachment-limits";
export {
  TriggerConditionsTryBounds,
  TriggerConditionsTryOutcomes,
  TriggerConditionsTryQueryKeys,
  type SetTriggerConditionsBody,
  type TriggerConditionTryView,
  type TriggerConditionsPullView,
  type TriggerConditionsPullsView,
  type TriggerConditionsTryOutcome,
  type TriggerConditionsTryView,
  type TriggerConditionsView,
} from "./trigger-conditions";
export {
  MentionBounds,
  MentionPatterns,
  MentionQueryKeys,
  type MentionQueryKey,
  type MentionSuggestionsResponse,
  type MentionTargetsResponse,
  type MentionTeamView,
  type MentionUserView,
} from "./mentions";
export {
  WaitReasons,
  type GenerateBriefBody,
  type GenerateBriefResponse,
  type GenerationClaimsResponse,
  type GenerationClaimsView,
  type GenerationPartsView,
  type GenerationSummaryView,
  type PlannedGroupsResponse,
  type RunningTakeoverView,
  type ScheduledTakeoverView,
  type SpentTakeoverView,
  type TakeoverView,
  type WaitReason,
} from "./generation";
export {
  LocalBriefKinds,
  type LocalBriefKind,
  type LocalBriefSummary,
  type LocalBriefView,
  type LocalComparisonAvailability,
  type LocalLastReviewAvailability,
  type LocalPreviousBriefAvailability,
} from "./local-briefs";
export { buildOperationPath, type OperationParams } from "./operation-path";
export {
  ProductOperations,
  formatEndpoint,
  formatProductEndpoint,
  type ProductEndpoint,
  type RouteEndpoint,
} from "./operations";
export {
  OperationKinds,
  ProductActionIds,
  ProductQueryIds,
  type ActionClassification,
  type ActionHttpMethod,
  type OperationKind,
  type ProductActionId,
  type ProductActionRow,
  type ProductOperationId,
  type ProductOperationRow,
  type ProductOperationTable,
  type ProductQueryId,
  type ProductQueryRow,
} from "./operations/types";
export type { PullMetaView } from "./pull-meta";
export type { ListReposResponse, RepoView } from "./repos";
export { parseRetryAfterSeconds } from "./retry-after";
export { EXPECTED_VIEWER_HEADER } from "./session";
export type {
  PreviewReviewBody,
  PreviewReviewResponse,
  ConfirmReviewBody,
  ReviewAttemptResponse,
  SharedReviewsResponse,
  SharedReview,
  ReviewProjection,
  ReviewDestination,
  SubmitReviewBody,
  SubmitReviewResponse,
} from "./review";
export type {
  AddressRiskBody,
  CarriedFromPayload,
  CreateDraftCommentBody,
  CreateDraftCommentResponse,
  DismissRiskBody,
  DispositionPayload,
  DraftAnchorWire,
  DraftCommentPayload,
  EvidencedFlagAnchorWire,
  EvidenceWire,
  FileDraftAnchorWire,
  FileDraftCommentPayload,
  FlagAnchorWire,
  LineDraftAnchorWire,
  LineDraftCommentPayload,
  ReanchorDraftCommentBody,
  ReclassificationPayload,
  ReclassifyGroupBody,
  ReopenRiskBody,
  RiskWriteResponse,
  SessionPayload,
  ReadSavedItemsResponse,
  ClearSavedItemBody,
  ClearSavedItemResponse,
  SetSavedItemBody,
  SetSavedItemResponse,
  SetReviewOutcomeBody,
  SetReviewOutcomeResponse,
  UpdateDraftCommentBody,
} from "./session";
export {
  SETTINGS_PASSPHRASE_HEADER,
  SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH,
  SETTINGS_PASSPHRASE_MAX_LENGTH,
  decodeSettingsPassphrase,
  encodeSettingsPassphrase,
} from "./settings-passphrase";
export {
  SAVE_SIGN_IN_MAX_AGE_MS,
  SEPARATE_SIGN_IN_WINDOW,
  SIGN_IN_END_PATH,
  SIGN_IN_FAILURE_PARAM,
  SIGN_IN_OUTCOME_PARAM,
  SIGN_IN_RETURN_PARAM,
  SIGN_IN_ROUND_TRIP_SECONDS,
  SIGN_IN_WINDOW_PARAM,
  SignInFailures,
  SignInOutcomes,
  type SignInFailure,
  type SignInOutcome,
} from "./sign-in";
export {
  PrStackMemberStates,
  type ForkPrStackView,
  type LinearPrStackView,
  type PrStackMemberState,
  type PrStackMemberView,
  type PrStackView,
  type PullStackView,
} from "./stack";
export {
  LastReviewUnavailableReasons,
  type AvailableLastReviewComparisonView,
  type AvailablePreviousBriefComparisonView,
  type LastReviewComparisonView,
  type LastReviewUnavailableReason,
  type PreviousBriefComparisonView,
  type RevisionComparisons,
  type RevisionView,
  type UnavailablePreviousBriefComparisonView,
} from "./revisions";
export type {
  ApiTokenView,
  ListTokensResponse,
  MintTokenBody,
  MintTokenResponse,
  RevokeSessionsResponse,
  RevokeTokenResponse,
} from "./tokens";
export { QUICK_ANSWER_HEADER } from "./quick-answer";
export {
  DIFF_MODE_HEADER,
  DiffModes,
  WARM_SPAN_DIFF_HEADER,
  type DiffMode,
} from "./span-diff";
export { SECURITY_RESPONSE_HEADERS } from "./security-headers";
export type { DismissVersionNoticeBody, VersionResponse } from "./version";
export type { AuthSessionResponse, ViewerView } from "./viewer";
export {
  ExplanationViewStates,
  type ExplanationViewState,
  type ExplanationEstimateResponse,
  type ExplanationAttemptResponse,
  type RequestExplanationBody,
  type ExplanationSource,
  type ExplanationResultSummary,
  type ExplanationHistoryResponse,
  type ExplanationEvidenceResponse,
  type ExplanationResult,
  type ExplanationResponse,
} from "./explanation";
