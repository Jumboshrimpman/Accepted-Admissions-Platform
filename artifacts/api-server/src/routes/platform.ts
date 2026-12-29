import { getAuth } from "@clerk/express";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { logger } from "../lib/logger";
import {
  providerConflictOverrideLog,
  sessionConflictsAfterProviderOverride,
} from "../lib/admin-provider-conflict";
import { invalidAttemptIdGate, isUuidAttemptId } from "../lib/attempt-id";
import { remainingAttemptSeconds, softRemainingAttemptSeconds, summarizeAttemptTimer } from "../lib/attempt-timer";
import {
  connectionHasRefreshToken,
  describeStoredGoogleCalendarConnection,
  shouldSelfHealGoogleCalendarConnection,
} from "../lib/calendar-connection-adopt";
import {
  ADMIN_CALENDAR_RECONNECT_TTL_MS,
  CalendarOAuthError,
  CANONICAL_GOOGLE_CALENDAR_REDIRECT_URI,
  calendarCredentialFailureAction,
  calendarGrantDisconnectDecision,
  calendarOAuthProbeOutcome,
  calendarOAuthStateFailureMessage,
  callGoogleCalendarRecovering,
  classifyGoogleProviderError,
  createCalendarOAuthState,
  createGoogleEvent,
  createGoogleEventWithMeetFallback,
  decryptCalendarToken,
  deleteGoogleEvent,
  googleCalendarSendUpdatesForSubjects,
  existingGoogleMeetConference,
  newGoogleMeetConference,
  exchangeGoogleCode,
  getGoogleCalendarEvent,
  getGoogleCalendarConfig,
  googleAccessTokenExpiresAt,
  calendarGoogleAccountMismatchMessage,
  googleAccountMatchesPortalEmails,
  googleCalendarCompletionHtml,
  GOOGLE_CALENDAR_SCOPES,
  googleCalendarAuthorizationUrl,
  inspectCalendarOAuthState,
  GoogleCalendarRequestError,
  isGoogleCalendarForbidden,
  isGoogleCalendarNotFound,
  normalizeGoogleCalendarStatus,
  listGoogleBusyWindows,
  resolveGoogleCalendarAccessToken,
  resolvePublicRequestOrigin,
  readCalendarCallbackQuery,
  resolveGoogleCalendarRedirectUri,
  resolveOAuthRedirectUriForRequest,
  patchGoogleEventAttendees,
  safeCalendarReturnTo,
  updateGoogleEvent,
  updateGoogleEventWithMeetFallback,
  type CalendarOAuthOutcome,
  type GoogleCalendarEvent,
} from "../lib/google-calendar";
import {
  disconnectGoogleCalendarConnection,
  GOOGLE_CALENDAR_REFRESH_TOKEN_MISSING,
  markGoogleCalendarConnected,
  markGoogleCalendarDisconnected,
  markAppCalendarNeedsReconnect,
  persistGoogleCalendarConnection,
  saveAcceptedAdmissionsCalendarId,
  revokeGoogleCalendarGrant,
  saveRefreshedGoogleAccessToken,
} from "../lib/calendar-persistence";
import {
  calendarConnectionTestAdmission,
  calendarConnectionTestRetryMessage,
  preserveRevokedCalendarTestReason,
  readTutorBusyWindows,
} from "../lib/calendar-connection-health";
import {
  listCalendarReconnectAlerts,
  listPublicCalendarConnectionHealth,
  publicCalendarConnectionHealth,
  recordCalendarFreeBusyCheck,
} from "../lib/calendar-connection-health-store";
import {
  portalEmailsForGoogleMatch,
  resolveCalendarProfileForOAuthState,
  resolveCalendarProfileForUser,
} from "../lib/calendar-profile";
import { calendarOAuthNonceFailureMessage } from "../lib/calendar-oauth-nonce";
import {
  consumeCalendarOAuthNonce,
  persistCalendarOAuthNonce,
} from "../lib/calendar-oauth-nonce-store";
import {
  backfillAdminCalendarAttendees,
  presentAdminAttendeeBackfillReport,
  type AdminAttendeeBackfillDisplay,
  type AdminAttendeeBackfillSession,
} from "../lib/calendar-admin-attendee";
import {
  availabilityCalendarIds,
  ensureAcceptedAdmissionsCalendar,
  grantLacksAppCreatedCalendar,
  PRIMARY_CALENDAR_ID,
  runStoredCalendarWrite,
  sessionEventCalendarId,
} from "../lib/app-created-calendar";
import {
  adminCalendarInviteHealth,
  selectStoredAdminCalendarWriter,
  bookingsUseAdminCalendarFallback,
  newSessionInviteCalendarMode,
  sessionInvitesOrganizedByAdmin,
  isSophiaLamasTutorProfile,
  manualCalendarInviteMessage,
  satTutorListBookable,
  tutorHasUsableFreeBusyGrant,
} from "../lib/admin-calendar-fallback";
import {
  acquireBookingLocks,
  assertNoScheduleConflict,
  guardSharedMeetWrite,
  assertSessionAllowsScheduleChange,
  BookingServiceError,
  cancelBookingWithCreditPolicy,
  insertConfirmedBookingWithDebit,
  listGlobalRoomBusyWindows,
  lockClientCreditsAndRequireHours,
  lockSatTutorCredits,
  notifyAdministratorsOfBooking,
  notifyPaidBookingReconnectRefusal,
  raiseLegacyCalendarManualEditAlert,
  recordBookingConfirmedAudit,
  sessionBookingConfirmed,
  requireStudentBooker,
  rollbackBookingAfterCalendarFailure,
  sessionScheduleChangeError,
} from "../lib/booking-service";
import { queueStudentBookingConfirmation } from "../lib/booking-student-email";
import { loadBillingHistory, resolveBillingHistoryAccess } from "../lib/billing-history";
import { remainingCreditHoursForProducts, summarizeCreditHours } from "../lib/credit-hours";
import {
  michelleCreditsRemainingLabel,
  neelCreditsRemainingLabel,
  sophiaCreditsRemainingLabel,
} from "../lib/credits-remaining-label";
import {
  checkoutAudienceForSlug,
  consultingCatalogAlignment,
  COLLEGE_CONSULTING_COURSE_ID,
  type CollegeConsultingTutorKey,
  COLLEGE_CONSULTING_PRODUCTS,
  COLLEGE_CONSULTING_SLUGS,
  COLLEGE_CONSULTING_SUBJECT,
  clientPortalTutorTitle,
  consultingPreviewTutors,
  consultingTutorBiography,
  consultingTutorCredits,
  consultingTutorDisplayName,
  consultingSlugsForTutorKey,
  consultingTutorPhotoUrl,
  collegeConsultingTutorKeyForProfile,
  VICTORIA_DISPLAY_NAME,
  collegeConsultingDashboardEnabled,
  collegeConsultingServiceRequested,
  isNeelDharniUser,
  ledgerEntriesForConsultingDashboard,
  isNikaTemporaryViewEmail,
  isSamaPostgradTestStudent,
  samaCollegeConsultingBooking,
  keepProvisionedPlaceholderDisplayName,
  NEEL_DHARNI_USER_ID,
  NIKA_CONSULTING_EMAIL,
  nikaTemporaryViewDecision,
  syntheticNeelPreviewUser,
  temporaryTutorViewAllowsMethod,
} from "../lib/college-consulting";
import { collegeConsultingProvisionStatus } from "../lib/college-consulting-provision";
import { essayPreviewOffers, followUpBookingDecision, isNikaEssaySlug, NIKA_ESSAY_SLUGS, tutorIsNika } from "../lib/essay-editing";
import { attachFollowUpSession, linkEssayRequestToSession, openFollowUpForBooking } from "../lib/essay-request-store";
import {
  handleEssayCheckoutRequest,
  mountEssayRequestRoutes,
} from "../lib/essay-request-http";
import {
  BOOKING_CHECKOUT_PAYMENT_PENDING,
  BOOKING_CHECKOUT_SLOT_TAKEN,
  bookingIntentFromBody,
  bookingIntentFromMetadata,
  selectBookingCheckoutProduct,
} from "../lib/booking-checkout";
import {
  activeSlotHoldsOverlapping,
  assertSlotNotHeld,
  checkoutHoldExpiresAt,
  checkoutHoldExpiresAtUnix,
  claimBookingSlotHold,
  claimPaymentBooking,
  clearPaymentBookingClaim,
  liveBookedSessionForPayment,
  releaseExpiredSlotHolds,
  releaseSlotHoldForPayment,
  setHeldCheckoutBooker,
  SlotHoldConflict,
  withPaymentBookingLock,
} from "../lib/booking-slot-hold";
import {
  remainingCreditHours,
  remainingCreditHoursForProducts,
} from "../lib/credit-hours";
import {
  attachVerifiedEmailAlias,
  establishedAliasUser,
  missingLoginAliasRelation,
} from "../lib/portal-login-alias-store";
import { aliasLoginAccessOutcome, aliasSessionRole, requireAppRole } from "../lib/portal-login-aliases";
import { sessionClaimsSharedFallMeet, upcomingSharedMeetOverlapPairs } from "../lib/shared-meet-conflict";
import {
  BOOKABLE_PORTAL_DURATIONS,
  bookingCalendarEventPayload,
  bookingNoticeMinutesForTutor,
  googleAccountOrganizesAsTutor,
  tutorAttendeeForOrganizer,
  dateHoursIncludeOpenWindow,
  selfSetHoursConfigured,
  selfSetHoursOpen,
  generateAvailableSlots,
  missingCalendarInviteMessage,
  MISSING_CALENDAR_INVITE_TITLE,
  parseDateHours,
  parseRecurringHours,
  normalizeRecurringHours,
  overlapsBusyWindow,
  SAT_BOOKING_TIMEZONE,
  isBookablePortalDuration,
  satTutorWeeklyHours,
  type AvailabilityRule,
  type AvailabilityWindow,
  type BusyWindow,
  type CalendarInviteParty,
} from "../lib/booking";
import {
  mergeDateHours,
  NIKA_TUTOR_PROFILE_ID,
  selfServeDateHoursError,
  selfServeDateHoursView,
  selfServeRecurringError,
  tutorMayEditOwnDateHours,
} from "../lib/self-serve-availability";
import {
  isNikaPayoutBookedSession,
  scheduleNikaPayoutChange,
  scheduleNikaPayoutWebhook,
  type NikaPayoutEvent,
  type NikaPayoutSession,
} from "../lib/nika-payout-webhook";
import { tutorPreviewWriteRejected } from "../lib/tutor-preview";
import {
  SHARED_FALL_MEETING_URL,
  TAITO_FALL_2026_SESSIONS,
  TAITO_SESSION_TIMEZONE,
  TAITO_STUDENT_DISPLAY_NAME,
  TAITO_STUDENT_EMAIL,
  calendarEventUrlForSession,
  isTaitoFallSession,
  isTaitoFirstSatSession,
  isFall2026Term,
  meetingUrlForTerm,
  satCommerceEmailForAccount,
  selfServeSatBookingForAccount,
  personFirstName,
  sessionTitle,
  viewerSessionClientName as viewerSessionClientNameForReader,
  taitoSessionDateTime,
  twelveSessionPlanForEmail,
} from "../lib/session-schedule";
import { loadMeetingContext } from "../lib/session-meeting-context";
import {
  alignMeetingToConference,
  eventConferenceMeetUrl,
  reconcileCreatedMeetEvent,
} from "../lib/meet-conference-align";
import {
  coursePageJoinMeetUrl,
  meetingUrlFromContext,
  normalizeAdminMeetUrl,
  persistableDedicatedMeetUrl,
  pinnedBookingMeetUrl,
  studentFacingMeetingUrl,
} from "../lib/session-meeting-url";
import { presentSophiaNovemberInvoice } from "../lib/sophia-november-invoice";
import { loadSophiaNovemberInvoice } from "../lib/sophia-november-invoice-store";
import {
  buildAttemptAnalysis,
  clientCurrentFocusLine,
  hasExtractPlaceholder,
  isNonSatQuiz,
  quizScoreReporting,
  prepCopyBeforeTheMeeting,
  toClientAdaptiveGuidance,
  tutorAlertFields,
  type AttemptAnalysis,
} from "../lib/assessment-analysis";
import { dedupeListedQuestions } from "../lib/adaptive-question-list";
import { buildStudentWrittenFeedback } from "../lib/written-quiz-feedback";
import {
  HARD_BANK_SEED_QUESTIONS,
} from "../lib/sat-assessment-content";
import { selectHomeworkForPracticePrep } from "../lib/in-session-practice";
import {
  archivePlaceholderAssignments,
  listUpcomingPreworkProblems,
  loadTaitoPlaceholderCandidates,
  raisePreworkVisibilityAlerts,
} from "../lib/prework-visibility";
import {
  enqueueMissedReviewItems,
  prepareSessionCurriculum,
} from "../lib/session-curriculum-prep";
import { SKILL_PRACTICE_PHASE } from "../lib/skill-practice";
import {
  assignmentTiedToCancelledSession,
  canViewSession,
  hidesCancelledSessions,
  isCancelledBooking,
  isStudentCurriculumSession,
  isUpcomingListedSession,
  liveClientBookingSessions,
  publicSessionShape,
  reconcileTaitoSessions,
  visibleSessionsForUser,
} from "../lib/session-privacy";
import {
  ensureXavierSatCapabilitySession,
  isXavierSatCapabilitySession,
  sessionDisplayTitle,
} from "../lib/xavier-sat-capability-session";
import {
  clientForAdminPreview,
  dashboardSessionShape,
  dashboardSessionsForUser,
} from "../lib/dashboard-data";
import { dashboardMaterialsFromBlocks } from "../lib/dashboard-materials";
import {
  courseForTutorAssignments,
  createTutorStudentAssignment,
  deleteTutorStudentAssignment,
  reconcileTutorAssignments,
  TutorAssignmentError,
} from "../lib/tutor-assignment-reconciliation";
import { recordSuccessfulLogin } from "../lib/login-activity";
import {
  ACCEPTED_SAT_CATALOG_SLUGS,
  RETIRED_TEST_SAT_HOUR_SLUG,
  SINGLE_SAT_SESSION_SLUG,
  TEN_SAT_SESSION_PACKAGE_SLUG,
  canBuySamaLiveCheckoutTest,
  isRetiredSatTestProduct,
  SAMA_LIVE_CHECKOUT_TEST_SLUG,
} from "../lib/sat-catalog";
import {
  SAT_TUTOR_PRODUCTS,
  SAT_TUTOR_PRODUCT_SLUGS,
  SAT_TUTOR_CREDIT_SLUGS,
  SAT_RETIRED_LENGTH_SLUGS,
  SOPHIA_SLEIMAN_SAT_USER_ID,
  allowsLegacySatPool,
  canBookSatTutor,
  displayedSatDescription,
  displayedSatHourlyCents,
  displayedSatPriceCents,
  displayedSatBookingPriceCents,
  isLegacySharedSatSlug,
  isMichelleMakaremUser,
  isStandardSatTutorProduct,
  legacySatHours,
  previewOffersFromSatTutorProducts,
  satSpendableHours,
  satTutorHourSlug,
  satTutorKeyForName,
  satTutorCreditBalances,
  satTutorKeyForSlug,
  withSatTutorSpecialtyTags,
  satTutorProductSortKey,
  isSatBundleHours,
  satBundleHourlyCents,
} from "../lib/sat-tutor-pricing";
import { dedupeBookingTutorsByName } from "../lib/booking-tutor-dedupe";
import {
  SAT_PACKAGE_PRODUCTS,
  satStoredCatalogAlignment,
  canBuySatHybridPackage,
  compactPackageAllocations,
  customPackageAllocationsFromBody,
  isSatCustomPackageSlug,
  isSatHybridPackageSlug,
  isSatPackageCheckoutSlug,
  quoteCustomSatPackage,
  quoteSatPackageAllocations,
  satHybridPackageForSlug,
} from "../lib/sat-packages";
import {
  WiseOrderError,
  cancelWiseOrder,
  createPendingWiseOrder,
  getWiseOrderForClient,
  listWiseOrders,
  markWiseOrderPaidAndGrantCredits,
} from "../lib/wise-orders";
import {
  reconcilePendingWiseOrders,
  WISE_CLIENT_CHECK_COOLDOWN_MS,
} from "../lib/wise-verification";
import {
  VICTORIA_BOOKING_ENABLED,
  satBookingTutorChoiceMessage,
  victoriaBookingRefused,
} from "../lib/victoria-booking";
import {
  sophiaMayBookVictoria,
  sophiaPreviewTutors,
  sophiaVictoriaComingSoon,
  sophiaVictoriaIdentity,
} from "../lib/sophia-tutor-links";
import { selectAssignedPreviewBookingTutor } from "../lib/admin-client-preview";
import {
  isLibraryAssetKind,
  libraryAssetBlockKind,
  libraryAssetToBlockConfig,
} from "../lib/curriculum-library";
import {
  APPROVED_PUBLIC_TEAM_PORTRAITS,
  APPROVED_SCHOOL_LOGOS,
  EUNICE_LEGACY_PUBLIC_BIOGRAPHIES,
  EUNICE_PUBLIC_BIOGRAPHY,
  LEGACY_WIX_PUBLIC_TEAM_PORTRAITS,
  MIRRORED_PORTRAIT_RECONCILIATIONS,
  NIKA_LEGACY_PUBLIC_BIOGRAPHIES,
  NIKA_PUBLIC_BIOGRAPHY,
  PUBLIC_TUTOR_ORDER,
  SOPHIA_LAMAS_LEGACY_PUBLIC_BIOGRAPHIES,
  SOPHIA_LAMAS_PUBLIC_BIOGRAPHY,
  publicTeamPortrait,
  rewriteLegacyWixMediaUrl,
  mergeApprovedSchoolLogos,
  XAVIER_LEGACY_PUBLIC_BIOGRAPHIES,
  XAVIER_PUBLIC_BIOGRAPHY,
} from "../lib/public-team-roster";
import {
  createCheckoutSession,
  createHostedInvoice,
  reconcilePendingStripeCheckouts,
  stripeErrorMessage,
  voidHostedInvoice,
} from "../lib/payment-service";
import { stripeCheckoutCharge } from "../lib/stripe-card-fee";
import {
  backfillPaidUncreditedPayments,
  listPaidUncreditedPayments,
} from "../lib/payment-fulfillment";
import {
  PRODUCTION_STRIPE_WEBHOOK_URL,
  RETIRED_REPLIT_STRIPE_WEBHOOK_HOST,
} from "../lib/stripe-webhook-url";
import {
  AttachQuestionToAssignmentBody,
  AttachQuestionToAssignmentParams,
  AttachQuestionToAssignmentResponse,
  AttachSessionLibraryAssetBody,
  AttachSessionLibraryAssetParams,
  AttachSessionLibraryAssetResponse,
  CreateAdminAssignmentBody,
  CreateAdminAssignmentResponse,
  CreateAdminAccessGrantBody,
  CreateAdminAccessGrantResponse,
  CreateAdminTutorAssignmentBody,
  CreateAdminTutorAssignmentResponse,
  DeleteAdminTutorAssignmentParams,
  CreateAdminLibraryAssetBody,
  CreateAdminLibraryAssetResponse,
  CreateAdminSessionBody,
  CreateAdminSessionResponse,
  CreateTutorSessionResponse,
  CreateTutorReusableQuizBody,
  CreateTutorReusableQuizResponse,
  CreateTutorSessionQuestionBody,
  CreateTutorSessionQuestionParams,
  CreateTutorSessionQuestionResponse,
  GetTutorCurriculumResponse,
  GetAdminClientDashboardParams,
  GetAdminClientDashboardResponse,
  ListAdminAccessGrantsResponse,
  UpdateAdminAccessGrantBody,
  UpdateAdminAccessGrantParams,
  UpdateAdminAccessGrantResponse,
  UpdateAdminUserBody,
  UpdateAdminUserParams,
  UpdateAdminUserResponse,
  UpdateAdminNotificationBody,
  UpdateAdminNotificationParams,
  UpdateAdminNotificationResponse,
  UpdateAdminGuidanceRequestBody,
  UpdateAdminGuidanceRequestParams,
  UpdateAdminGuidanceRequestResponse,
  GetAdaptiveCurriculumParams,
  GetAdaptiveCurriculumResponse,
  GetAdminCurriculumQueryParams,
  GetAdminCurriculumResponse,
  CreateContentSourceBody,
  CreateContentSourceResponse,
  CreateCurriculumBlockBody,
  GeneratePracticeQuestionsBody,
  GeneratePracticeQuestionsParams,
  GeneratePracticeQuestionsResponse,
  CreateCurriculumBlockParams,
  CreateCurriculumBlockResponse,
  GetAssignmentParams,
  GetAssignmentResponse,
  GetAttemptParams,
  GetAttemptResponse,
  GetAttemptResultParams,
  GetAttemptResultResponse,
  GetCourseParams,
  GetCourseResponse,
  GetCurrentUserResponse,
  UpdateCurrentUserBody,
  GetBillingHistoryQueryParams,
  GetBillingHistoryResponse,
  GetDashboardResponse,
  GetSessionParams,
  GetSessionResponse,
  ListAssignmentsQueryParams,
  ListAssignmentsResponse,
  ListCoursesResponse,
  ListContentSourcesQueryParams,
  ListContentSourcesResponse,
  ListQuestionBankQueryParams,
  ListQuestionBankResponse,
  ListReviewQueueResponse,
  ListReviewSubmissionsResponse,
  ListSessionArtifactsParams,
  ListSessionArtifactsResponse,
  RefreshAdaptiveCurriculumParams,
  RefreshAdaptiveCurriculumResponse,
  UpdateAdaptiveRecommendationBody,
  UpdateAdaptiveRecommendationParams,
  UpdateAdaptiveRecommendationResponse,
  UpdateAdminAssignmentBody,
  UpdateAdminAssignmentParams,
  UpdateAdminAssignmentResponse,
  UpdateAdminLibraryAssetBody,
  UpdateAdminLibraryAssetParams,
  UpdateAdminLibraryAssetResponse,
  UpdateAdminProgramBody,
  UpdateAdminProgramParams,
  UpdateAdminProgramResponse,
  UpdateAdminSessionBody,
  UpdateAdminSessionParams,
  UpdateAdminSessionResponse,
  UpdateAssignmentQuestionBody,
  UpdateAssignmentQuestionParams,
  UpdateAssignmentQuestionResponse,
  RemoveQuestionFromAssignmentParams,
  RemoveQuestionFromAssignmentResponse,
  UpdateQuestionBankItemBody,
  UpdateQuestionBankItemParams,
  UpdateQuestionBankItemResponse,
  PauseAttemptBody,
  PauseAttemptParams,
  PauseAttemptResponse,
  ResumeAttemptParams,
  ResumeAttemptResponse,
  SaveAttemptResponseBody,
  SaveAttemptResponseParams,
  SaveAttemptResponseResponse,
  StartAttemptParams,
  StartAttemptResponse,
  SubmitAttemptBody,
  SubmitAttemptParams,
  SubmitAttemptResponse,
  UpdateAttemptReviewBody,
  UpdateAttemptReviewParams,
  UpdateAttemptReviewResponse,
  UpdateCurriculumBlockBody,
  UpdateCurriculumBlockParams,
  UpdateCurriculumBlockResponse,
  UpdateReviewQueueItemBody,
  UpdateReviewQueueItemParams,
  UpdateReviewQueueItemResponse,
  UpsertSessionArtifactBody,
  UpsertSessionArtifactParams,
  UpsertSessionArtifactResponse,
} from "@workspace/api-zod";
import {
  accessForDatabaseGrant,
  accessFromRoleCategory,
  configuredAccessConflicts,
  envRoleCategoriesForIdentity,
  isProvisionableRoleCategory,
  normalizeProvisionedEmail,
  resolvePortalAccess,
  subjectsForRoleCategory,
  tutorTitleForRoleCategory,
  type AccessRoleCategory,
  type ConfiguredAccess,
  type DatabaseAccessGrant,
  type ProvisionableRoleCategory,
  verifiedPrimaryEmail,
} from "../lib/access-config";
import {
  RYO_PARENT_EMAIL,
  TAITO_PARENT_MIRROR_RELATIONSHIP,
  deactivateViewerLinks,
  mirroredStudentForViewer,
  mirroredStudentIdForViewer,
  syncViewerMirrorLink,
} from "../lib/parent-mirror";
import {
  ClerkProductionUserError,
  getProductionClerkUser,
  looksLikeClerkUserId,
  resolveProductionClerkUser,
} from "../lib/clerk-production-users";
import {
  isRetiredOverviewUser,
  retireDuplicateXavierIdentities,
} from "../lib/retire-duplicate-xavier";
import {
  CANONICAL_XAVIER_CLERK_USER_ID,
  CANONICAL_XAVIER_EMAIL,
  XAVIER_PROFILE_EMAIL,
  isCanonicalXavierEmail,
  isXavierProfileEmail,
  isRetiredXavierClerkUserId,
  isRetiredXavierEmail,
} from "../lib/xavier-identity";
import {
  parseTutorProfileEditableFields,
  safePublicUrl,
  tutorProfileApprovalError,
} from "../lib/tutor-profile-fields";
import {
  isPlaceholderDisplayName,
  parseUserProfileEditableFields,
  provisionedDisplayName,
  resolveDisplayName,
} from "../lib/user-profile-fields";
import {
  DEFAULT_USER_TIMEZONE,
  normalizeIanaTimeZone,
  normalizeTimezoneSource,
  shouldPersistDetectedTimezone,
} from "../lib/client-timezone";
import {
  ASSIGNMENT_HAS_ATTEMPTS_REPARENT_MESSAGE,
  evaluateAssignmentClone,
  dropAlreadyAssignedCloneQuestions,
  ASSIGNMENT_QUESTIONS_ALREADY_ASSIGNED_MESSAGE,
} from "../lib/assignment-clone";
import { loadSeenStudentQuestions } from "../lib/student-question-usage.ts";
import {
  QUESTION_ALREADY_ON_QUIZ_MESSAGE,
  questionCanAttachToAssignment,
} from "../lib/question-single-quiz";
import { conceptsForTemplateDrafts, validateExtractedSourceText } from "../lib/content-source-text";
import {
  eligiblePlaceholderArchiveIds,
  homeworkWithStudentAttempt,
  hydrateMistakePrompts,
  placeholderArchiveApplyIds,
  selectActivePrework,
  selectDisplayedStudentAttempt,
  selectLatestStudentAttempt,
  selectStatusHomework,
  sessionStaffAttemptUserIds,
  shouldRepublishSeededHomework,
  wrongAnswersOnly,
} from "../lib/session-homework";
import {
  clearStudentQuizResolution,
  resolutionStudentIdForListedAssignment,
  resolveStudentQuizRecord,
  studentMayResolveQuizzes,
} from "../lib/student-quiz-resolution";
import {
  attemptResponseFeedbackShape,
  checkAnswerRejectedReason,
  gradeInSessionAnswer,
  isResponseRevealed,
  lockedFinalAnswerAfterReveal,
  studentVisibleQuestionFeedback,
} from "../lib/in-session-question-feedback";
import {
  QuestionGenerationError,
  generateQuestionsWithProvider,
  questionGenerationStatus,
} from "../lib/question-generation";
import satBankRouter from "./sat-bank";
import clientIntakeRouter from "./client-intake";
import {
  assignPreworkFromBank,
  homeworkKindForAssignment,
  listBankCollections,
  persistWeaknessGroups,
  resetSessionPreworkState,
  clearBrokenEmptyPreworkAttempts,
  dedupeFullLengthDiagnostics,
  shouldReplaceFirstSessionPrework,
  syncSessionPreworkAfterAssignmentUpdate,
} from "../lib/sat-bank-service";
import { createReusableQuizFromBank } from "../lib/tutor-reusable-quiz";
import { provisionSatSessionOnBooking } from "../lib/michelle-hard-booking";
import {
  ensureMichelleSophiaLamasSatPrepSlidesForSessionsSafe,
  ensureMichelleSophiaLamasSatPrepSlidesSafe,
} from "../lib/michelle-sophia-lamas-sat-prep-slides";
import { MANUAL_AUTO_PREPARE_ENABLED } from "../lib/manual-auto-prepare";
import { attachHardChallengeOnRelease, ensureHardChallengeReserve, resolveDuringSessionAssignment } from "../lib/sat-hard-reserve";
import {
  describeHardSatSessionPrep,
  ensureHardSatSessionSets,
  isStaleHardSatShortfallCopy,
  satDifficultyForSession,
} from "../lib/sat-hard-sets";
import { ensureTaitoEnglishSessionPrework } from "../lib/ielts-style-bank";
import { shouldSkipAutogeneratedPreworkAssign } from "../lib/session-prework-dedupe";
import {
  GEOMETRY_AREA_VOLUME_FOLLOW_UP_TITLE,
  isPostSessionFollowUpTitle,
} from "../lib/post-session-follow-up";
import {
  ensureGeometryAreaVolumeFollowUp,
  ensureGeometryAreaVolumeTimeLimit,
} from "../lib/geometry-area-volume-follow-up";
import { reopenBrokenEmptyAttempt, reopenBrokenEmptyAttemptsForAssignment } from "../lib/heal-empty-attempt";
import { tutorOwnsStandaloneQuiz } from "../lib/standalone-quiz-access";
import {
  listLiveBeforeSessionHomework,
  withSessionPreworkLock,
} from "../lib/session-prework-live";
import { seedTaitoFallAgendas } from "../lib/seed-taito-fall-agendas";
import {
  SESSION_QUESTION_SHARED_EDIT_MESSAGE,
  sessionQuestionSnapshotValues,
} from "../lib/session-question-copy";
import {
  addBlankMcqToSessionAssignment,
  updateSessionAssignmentQuestionContent,
} from "../lib/session-question-edit";
import {
  decideSessionQuestionPdfAccess,
  extractMarkdownFigures,
  readQuizFigure,
  renderSessionQuestionPdf,
  selectSessionPdfSections,
  temporaryAliasMayDownloadAnswerKey,
  type SessionQuestionPdfPhase,
  type SessionQuestionPdfQuestion,
} from "../lib/session-question-pdf";
import {
  assignmentDifficulty,
  assignmentQuestionShape,
  courseIdsForAssignmentList,
  isAssignmentListedForRole,
  isDeferredUnfinishedPrepBlock,
  isUnfinishedHomeworkClientCopy,
  studentCanListAssignment,
  studentFacingAssignmentTitle,
  studentFacingJson,
  studentSafeAssignmentInstructions,
} from "../lib/assignment-visibility";
import {
  bankSourceKeyFromTags,
  quizMathRepairScope,
  repairMichelleAttemptResultItems,
  repairMichelleQuizMathText,
  type QuizMathRepairScope,
} from "../lib/stacked-math-notation";
import {
  skillBreakdownFromItems,
  skillLabelForBank,
} from "../lib/sat-bank-skill";
import { answersMatch } from "../lib/sat-bank-retry";
import {
  isStudentUsableServedQuestion,
  liveDiagnosticAssignmentTitle,
} from "../lib/sat-bank-diagnostic-quality";
import { isXavierAuthoredFollowUpQuestion } from "../lib/xavier-follow-up-content";
import { isCuratedFullLengthPracticeQuestion } from "../lib/curated-full-length";
import { normalizeEliminatedChoiceIds } from "../lib/eliminated-choices";
import { scoreAttemptItems } from "../lib/attempt-scoring";
import {
  createQuestionReport,
  isQuestionReportReason,
  listQuestionReports,
  reportedQuestionIdsForAttempt,
  updateQuestionReportStatus,
} from "../lib/question-reports";
import { sendGuidanceRequestAdminEmail } from "../lib/guidance-request-email";
import { clientRequestSpamVerdict } from "../lib/client-request-spam";
import {
  QUIZ_SUBMISSION_NOTIFICATION_KIND,
  quizSubmissionAlertEmail,
  quizSubmissionAlertRecipient,
  quizSubmissionNotificationMessage,
  quizSubmissionNotificationTitle,
} from "../lib/submission-alerts";
import { sendTransactionalEmail, verifiedFromAddress } from "../lib/transactional-email";
import { runPreworkReminders } from "../lib/prework-reminder-run";
import { runSessionReminders } from "../lib/session-reminder-run";
import {
  canFinalizeAttemptResult,
  countRecordedAnswers,
  countsTowardAttemptLimit,
  emptyAttemptSubmitError,
  isResumableIncompleteAttempt,
  normalizeQuestionIndex,
  shouldFinalizeExpiredAttempt,
} from "../lib/student-attempt-guards";
import {
  OCT23_IN_SESSION_ATTEMPT_ID,
  inSessionDeliverySkipsTimeLimit,
  serverTimeLimitReached,
} from "../lib/in-session-time-limit";
import { estimateSatScoreFromScoringGuide } from "../lib/sat-scoring-guide";
import {
  contentSourcesTable,
  assignmentQuestionsTable,
  assignmentsTable,
  adaptiveRecommendationsTable,
  adminNotificationsTable,
  attemptsTable,
  auditLogsTable,
  bankQuestionsTable,
  availabilityRulesTable,
  bookingSlotHoldsTable,
  calendarConnectionsTable,
  clientRequestsTable,
  courseMembershipsTable,
  coursesTable,
  curriculumBlocksTable,
  curriculumLibraryAssetsTable,
  creditLedgerTable,
  db,
  invoicesTable,
  loginActivityTable,
  paymentsTable,
  portalAccessGrantsTable,
  publicContentTable,
  questionsTable,
  responsesTable,
  reviewQueueTable,
  satProductsTable,
  sharedMeetOverlapResolutionsTable,
  sessionArtifactsTable,
  sessionPreworkPlansTable,
  sessionsTable,
  studentQuizResolutionsTable,
  stripeTransfersTable,
  timerEventsTable,
  tutorProfilesTable,
  tutorCompensationRatesTable,
  tutorAssignmentsTable,
  usersTable,
  viewerLinksTable,
  type AppUser,
  type PortalAccessGrant,
} from "@workspace/db";

type AuthedRequest = Request & {
  appUser?: AppUser;
  /** Set when this Clerk login is viewing Nika's tutor user without changing it. */
  temporaryTutorAlias?: string;
};

const router: IRouter = Router();

router.use((req, res, next) => {
  const previewQuery = req.query?.preview;
  if (
    tutorPreviewWriteRejected({
      method: req.method,
      path: req.originalUrl || req.url,
      header: req.get("x-tutor-preview"),
      query: previewQuery,
    })
  ) {
    res.status(403).json({ error: "Tutor preview is read-only." });
    return;
  }
  next();
});
const XAVIER_NAME = "Xavier Morales";
const EUNICE_NAME = "Eunice Chon";
/** Shared SAT calendars. Nika is added only for Sophia and Michelle. */
const SAT_BOOKING_TUTOR_NAMES = [XAVIER_NAME, EUNICE_NAME, VICTORIA_DISPLAY_NAME] as const;
/** Legacy tutor compensation seed only — not used for student Checkout settlement. */
const XAVIER_TUTOR_SHARE_CENTS = 6_500;
const NIKA_NAME = "Nika Raiffe";
const NIKA_EMAIL = "nika.raiffe@gmail.com";
/** SAT English tutor offered to Michelle Makarem only (canBookSatTutor). */
const SOPHIA_LAMAS_NAME = "Sophia Lamas";

function sharedSatBookingTutorNames(): string[] {
  return SAT_BOOKING_TUTOR_NAMES.filter((name) => !victoriaBookingRefused({ name }));
}

function satPortalTutorNames(user: {
  id?: string | null;
  clerkUserId?: string | null;
  email?: string | null;
} | null | undefined): string[] {
  const names: string[] = sharedSatBookingTutorNames();
  if (canBookSatTutor("nika", user)) names.push(NIKA_NAME);
  if (canBookSatTutor("sophia-lamas", user)) names.push(SOPHIA_LAMAS_NAME);
  // Sophia's Victoria carve-out follows the kill switch (VICTORIA_BOOKING_ENABLED).
  if (
    VICTORIA_BOOKING_ENABLED &&
    user?.id === SOPHIA_SLEIMAN_SAT_USER_ID &&
    !names.includes(VICTORIA_DISPLAY_NAME)
  ) {
    names.push(VICTORIA_DISPLAY_NAME);
  }
  return names;
}

async function bookerMayBookNika(bookerUserId: string | undefined): Promise<boolean> {
  if (!bookerUserId) return false;
  if (bookerUserId === SOPHIA_SLEIMAN_SAT_USER_ID) return true;
  const [booker] = await db
    .select({
      id: usersTable.id,
      clerkUserId: usersTable.clerkUserId,
      email: usersTable.email,
    })
    .from(usersTable)
    .where(eq(usersTable.id, bookerUserId))
    .limit(1);
  return canBookSatTutor("nika", booker);
}

async function bookerMayBookSophiaLamas(bookerUserId: string | undefined): Promise<boolean> {
  if (!bookerUserId) return false;
  const [booker] = await db
    .select({
      id: usersTable.id,
      clerkUserId: usersTable.clerkUserId,
      email: usersTable.email,
    })
    .from(usersTable)
    .where(eq(usersTable.id, bookerUserId))
    .limit(1);
  return canBookSatTutor("sophia-lamas", booker);
}

const NIKA_APPROVED_PHOTO_URL = APPROVED_PUBLIC_TEAM_PORTRAITS["Nika Raiffe"];
const NIKA_LEGACY_SEED_PHOTO_URL = LEGACY_WIX_PUBLIC_TEAM_PORTRAITS["Kya Brooks"];
const NIKA_LEGACY_APPROVED_WIX_PHOTO_URL =
  LEGACY_WIX_PUBLIC_TEAM_PORTRAITS["Nika Raiffe"];
const TAITO_VIEWER_RELATIONSHIP = TAITO_PARENT_MIRROR_RELATIONSHIP;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function claimString(claims: unknown, key: string): string | undefined {
  if (!claims || typeof claims !== "object") return undefined;
  const value = (claims as Record<string, unknown>)[key];
  return typeof value === "string" ? value : undefined;
}

function subjectFamily(subject: string): string {
  const normalized = subject.trim().toLowerCase();
  if (normalized.startsWith("sat")) return "sat";
  if (normalized.startsWith("ielts") || normalized.startsWith("english")) {
    return "ielts";
  }
  return normalized;
}

function publicAppOrigin(): string {
  const configured = process.env.APP_ORIGIN?.trim().replace(/\/$/, "");
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production" && process.env.REPLIT_DEV_DOMAIN) {
    return `https://${process.env.REPLIT_DEV_DOMAIN}`;
  }
  throw new Error("APP_ORIGIN must be configured for hosted payment redirects");
}

function creditHoursSummary(
  entries: Array<{ entryType: string; hours: unknown }>,
): { purchasedHours: number; usedHours: number; remainingHours: number } {
  return summarizeCreditHours(entries);
}


function seededPlaceholderSatHomeworkTitles(): string[] {
  return SAT_HOMEWORK_SETS.map((item) => item.title);
}

const SAT_HOMEWORK_SETS = [
  {
    dateKey: "2026-10-09",
    title: "SAT Homework — Grammar and Boundaries",
    instructions:
      "Complete this original practice set independently. Use your explanations to identify one grammar rule to revisit before the next SAT session.",
    questions: [
      {
        prompt: "The science club meets every Thursday _____ its members often stay late to finish experiments.",
        domain: "Standard English Conventions",
        skill: "Boundaries",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "Thursday, its" },
          { id: "b", label: "B", text: "Thursday; its" },
          { id: "c", label: "C", text: "Thursday its" },
          { id: "d", label: "D", text: "Thursday: its" },
        ],
        correctAnswer: "b",
        explanation: "A semicolon joins the two independent clauses.",
      },
      {
        prompt: "The volunteers brought _____ own tools to the restoration project.",
        domain: "Standard English Conventions",
        skill: "Form, Structure, and Sense",
        difficulty: "foundational",
        choices: [
          { id: "a", label: "A", text: "there" },
          { id: "b", label: "B", text: "they're" },
          { id: "c", label: "C", text: "their" },
          { id: "d", label: "D", text: "theirs" },
        ],
        correctAnswer: "c",
        explanation: "The possessive determiner “their” modifies “own tools.”",
      },
      {
        prompt: "The new schedule is more flexible _____ it still protects the team's planning time.",
        domain: "Standard English Conventions",
        skill: "Boundaries",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "flexible, it" },
          { id: "b", label: "B", text: "flexible; it" },
          { id: "c", label: "C", text: "flexible it" },
          { id: "d", label: "D", text: "flexible: it" },
        ],
        correctAnswer: "b",
        explanation: "The semicolon separates two complete clauses.",
      },
      {
        prompt: "The committee reviewed the proposal carefully and _____ a revised budget.",
        domain: "Standard English Conventions",
        skill: "Subject-Verb Agreement",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "recommend" },
          { id: "b", label: "B", text: "recommends" },
          { id: "c", label: "C", text: "recommending" },
          { id: "d", label: "D", text: "has recommend" },
        ],
        correctAnswer: "a",
        explanation: "The plural subject “committee” is treated as a group taking “recommend” here.",
      },
    ],
  },
  {
    dateKey: "2026-10-16",
    title: "SAT Homework — Evidence and Inference",
    instructions:
      "Read each original passage closely. Choose the answer supported by the stated evidence rather than by an absolute claim.",
    questions: [
      {
        prompt: "Which conclusion is best supported by the survey?",
        stimulus: "After the park added shaded benches, afternoon visits increased by 18 percent compared with the previous summer.",
        domain: "Information and Ideas",
        skill: "Command of Evidence",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "Shaded benches may have encouraged more afternoon visits." },
          { id: "b", label: "B", text: "Every resident prefers shaded benches." },
          { id: "c", label: "C", text: "The benches caused every visit to the park." },
          { id: "d", label: "D", text: "Afternoon visits never occurred before the change." },
        ],
        correctAnswer: "a",
        explanation: "The comparison supports a cautious possible relationship, not an absolute conclusion.",
      },
      {
        prompt: "Which choice best states the central idea of the text?",
        stimulus: "A small archive digitized its handwritten maps and added searchable labels. Researchers can now find patterns without handling the fragile originals.",
        domain: "Information and Ideas",
        skill: "Central Ideas and Details",
        difficulty: "foundational",
        choices: [
          { id: "a", label: "A", text: "Digitization improved access while protecting fragile maps." },
          { id: "b", label: "B", text: "Researchers no longer study maps." },
          { id: "c", label: "C", text: "Handwritten maps are impossible to search." },
          { id: "d", label: "D", text: "The archive discarded its original collection." },
        ],
        correctAnswer: "a",
        explanation: "The text names both searchable access and protection of the originals.",
      },
      {
        prompt: "What does the phrase “measured optimism” most nearly suggest in the text?",
        stimulus: "The first results were promising, but the engineers expressed measured optimism until a larger trial could confirm the pattern.",
        domain: "Information and Ideas",
        skill: "Words in Context",
        difficulty: "hard",
        choices: [
          { id: "a", label: "A", text: "Confidence tempered by caution" },
          { id: "b", label: "B", text: "Complete rejection of the results" },
          { id: "c", label: "C", text: "Excitement unrelated to evidence" },
          { id: "d", label: "D", text: "Certainty that no trial is needed" },
        ],
        correctAnswer: "a",
        explanation: "The engineers are hopeful but wait for more evidence before drawing a firm conclusion.",
      },
      {
        prompt: "Which choice most logically completes the text?",
        stimulus: "The town planted native flowers along the creek. By midsummer, the new strip attracted more bees than the mowed grass had.",
        domain: "Information and Ideas",
        skill: "Inferences",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "Native flowers may provide a better habitat for bees." },
          { id: "b", label: "B", text: "Mowed grass is never found near creeks." },
          { id: "c", label: "C", text: "Bees avoid every kind of flower." },
          { id: "d", label: "D", text: "The creek became deeper after planting." },
        ],
        correctAnswer: "a",
        explanation: "The observed increase supports a limited inference about habitat.",
      },
    ],
  },
  {
    dateKey: "2026-10-30",
    title: "SAT Homework — Transitions and Purpose",
    instructions:
      "Complete this original practice set, then explain how each transition connects the surrounding ideas.",
    questions: [
      {
        prompt: "Which choice completes the text with the most logical transition?",
        stimulus: "The first design was inexpensive. _____, it required frequent repairs.",
        domain: "Expression of Ideas",
        skill: "Transitions",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "However" },
          { id: "b", label: "B", text: "Likewise" },
          { id: "c", label: "C", text: "For example" },
          { id: "d", label: "D", text: "As a result" },
        ],
        correctAnswer: "a",
        explanation: "“However” introduces the contrast between low cost and frequent repairs.",
      },
      {
        prompt: "Which choice completes the text with the most logical transition?",
        stimulus: "The trail was closed for repairs. _____, hikers used the nearby riverside path.",
        domain: "Expression of Ideas",
        skill: "Transitions",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "Nevertheless" },
          { id: "b", label: "B", text: "As a result" },
          { id: "c", label: "C", text: "In particular" },
          { id: "d", label: "D", text: "Similarly" },
        ],
        correctAnswer: "b",
        explanation: "The second sentence is a consequence of the closure.",
      },
      {
        prompt: "What is the primary purpose of the sentence in the text?",
        stimulus: "The garden's water use fell by a third after drip lines replaced overhead sprinklers.",
        domain: "Expression of Ideas",
        skill: "Text Structure and Purpose",
        difficulty: "hard",
        choices: [
          { id: "a", label: "A", text: "To provide evidence of the system's efficiency" },
          { id: "b", label: "B", text: "To introduce an unrelated concern" },
          { id: "c", label: "C", text: "To question whether the garden exists" },
          { id: "d", label: "D", text: "To describe the garden's history" },
        ],
        correctAnswer: "a",
        explanation: "The water-use statistic supports a claim about efficiency.",
      },
      {
        prompt: "Which choice completes the text with the most logical transition?",
        stimulus: "The team expected the test to take one week. _____, an equipment delay extended it to three weeks.",
        domain: "Expression of Ideas",
        skill: "Transitions",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "Instead" },
          { id: "b", label: "B", text: "For instance" },
          { id: "c", label: "C", text: "In addition" },
          { id: "d", label: "D", text: "Similarly" },
        ],
        correctAnswer: "a",
        explanation: "“Instead” signals the actual outcome in contrast to the expectation.",
      },
    ],
  },
  {
    dateKey: "2026-11-06",
    title: "SAT Homework — Sentence Structure Check",
    instructions:
      "Complete this original mini-section before the session. Focus on complete clauses and subject-verb agreement.",
    questions: [
      {
        prompt: "The robotics team tested the new sensor twice _____ both trials produced the same reading.",
        domain: "Standard English Conventions",
        skill: "Boundaries",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "twice, both" },
          { id: "b", label: "B", text: "twice; both" },
          { id: "c", label: "C", text: "twice both" },
          { id: "d", label: "D", text: "twice and both" },
        ],
        correctAnswer: "b",
        explanation: "A semicolon correctly joins the two complete, closely related clauses.",
      },
      {
        prompt: "A collection of field notes _____ how the shoreline changed over three decades.",
        domain: "Standard English Conventions",
        skill: "Subject-Verb Agreement",
        difficulty: "foundational",
        choices: [
          { id: "a", label: "A", text: "show" },
          { id: "b", label: "B", text: "shows" },
          { id: "c", label: "C", text: "have shown" },
          { id: "d", label: "D", text: "showing" },
        ],
        correctAnswer: "b",
        explanation: "The singular subject “collection” takes the singular verb “shows.”",
      },
    ],
  },
  {
    dateKey: "2026-11-20",
    title: "SAT Homework — Main Ideas and Evidence",
    instructions:
      "Complete this original mini-section before the session. Choose only conclusions that stay within the evidence.",
    questions: [
      {
        prompt: "Which choice best states the main idea of the text?",
        stimulus:
          "A neighborhood theater began offering captioned performances twice each month. Attendance increased, and several patrons reported that they could follow the dialogue more easily.",
        domain: "Information and Ideas",
        skill: "Central Ideas and Details",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "Captioned performances improved access for some patrons." },
          { id: "b", label: "B", text: "The theater stopped presenting live performances." },
          { id: "c", label: "C", text: "Every patron prefers captions at all times." },
          { id: "d", label: "D", text: "Attendance declined after captions were introduced." },
        ],
        correctAnswer: "a",
        explanation: "The text connects captions with increased access without making an absolute claim.",
      },
      {
        prompt: "Which conclusion is best supported by the observation?",
        stimulus:
          "During a month-long trial, buses using a dedicated lane arrived more consistently than buses traveling in mixed traffic on the same route.",
        domain: "Information and Ideas",
        skill: "Command of Evidence",
        difficulty: "hard",
        choices: [
          { id: "a", label: "A", text: "Dedicated lanes may improve bus arrival consistency." },
          { id: "b", label: "B", text: "Mixed traffic prevents every bus from arriving." },
          { id: "c", label: "C", text: "All transit routes need identical schedules." },
          { id: "d", label: "D", text: "The trial measured passenger satisfaction only." },
        ],
        correctAnswer: "a",
        explanation: "The comparison supports a cautious conclusion about arrival consistency.",
      },
    ],
  },
  {
    dateKey: "2026-11-27",
    title: "SAT Homework — Words in Context",
    instructions:
      "Complete this original mini-section before the session. Use the surrounding sentence to test each word's precise meaning.",
    questions: [
      {
        prompt: "As used in the text, what does “reserved” most nearly mean?",
        stimulus:
          "Although the architect was enthusiastic about the early sketches, she remained reserved until the safety review was complete.",
        domain: "Craft and Structure",
        skill: "Words in Context",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "cautious" },
          { id: "b", label: "B", text: "scheduled" },
          { id: "c", label: "C", text: "isolated" },
          { id: "d", label: "D", text: "celebratory" },
        ],
        correctAnswer: "a",
        explanation: "Waiting for the safety review shows that “reserved” means cautious or restrained.",
      },
      {
        prompt: "As used in the text, what does “sustain” most nearly mean?",
        stimulus:
          "The organizers needed a funding plan that could sustain the free concert series for more than one season.",
        domain: "Craft and Structure",
        skill: "Words in Context",
        difficulty: "foundational",
        choices: [
          { id: "a", label: "A", text: "criticize" },
          { id: "b", label: "B", text: "maintain" },
          { id: "c", label: "C", text: "shorten" },
          { id: "d", label: "D", text: "announce" },
        ],
        correctAnswer: "b",
        explanation: "The plan must keep the concert series operating, so “sustain” means maintain.",
      },
    ],
  },
  {
    dateKey: "2026-12-11",
    title: "SAT Homework — Rhetorical Synthesis",
    instructions:
      "Complete this original mini-section before the session. Use only the notes relevant to the stated writing goal.",
    questions: [
      {
        prompt: "Which choice most effectively emphasizes the program's growth?",
        stimulus:
          "Notes: The garden program began in 2022 with 12 volunteers. In 2026, 46 volunteers maintained six neighborhood plots.",
        domain: "Expression of Ideas",
        skill: "Rhetorical Synthesis",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "The program uses neighborhood plots." },
          { id: "b", label: "B", text: "From 12 volunteers in 2022, the program grew to 46 volunteers maintaining six plots in 2026." },
          { id: "c", label: "C", text: "Some volunteers enjoy gardening." },
          { id: "d", label: "D", text: "The year 2026 followed the year 2022." },
        ],
        correctAnswer: "b",
        explanation: "Choice B uses both dates and volunteer counts to make the growth clear.",
      },
      {
        prompt: "Which choice most effectively introduces the researcher's method?",
        stimulus:
          "Notes: Dr. Lin compared temperature readings from shaded and unshaded roofs. Sensors recorded data every ten minutes for eight weeks.",
        domain: "Expression of Ideas",
        skill: "Rhetorical Synthesis",
        difficulty: "hard",
        choices: [
          { id: "a", label: "A", text: "Dr. Lin likes several kinds of buildings." },
          { id: "b", label: "B", text: "Roof temperatures can change." },
          { id: "c", label: "C", text: "For eight weeks, Dr. Lin used sensors to compare shaded and unshaded roof temperatures at ten-minute intervals." },
          { id: "d", label: "D", text: "The study ended after the sensors were purchased." },
        ],
        correctAnswer: "c",
        explanation: "Choice C accurately combines the comparison, recording interval, and study duration.",
      },
    ],
  },
  {
    dateKey: "2026-12-18",
    title: "SAT Homework — Fall Mixed Review",
    instructions:
      "Complete this original cumulative mini-section before the final Fall session. Note the reasoning step you most want to review.",
    questions: [
      {
        prompt: "Which choice completes the text with the most logical transition?",
        stimulus:
          "The first map showed only major roads. _____, the revised map included walking paths and public stairways.",
        domain: "Expression of Ideas",
        skill: "Transitions",
        difficulty: "medium",
        choices: [
          { id: "a", label: "A", text: "By contrast" },
          { id: "b", label: "B", text: "For example" },
          { id: "c", label: "C", text: "Therefore" },
          { id: "d", label: "D", text: "Likewise" },
        ],
        correctAnswer: "a",
        explanation: "The revised map contains information the first map omitted, so a contrast is needed.",
      },
      {
        prompt: "Which inference is best supported by the text?",
        stimulus:
          "After the library moved its returns desk closer to the entrance, the average line became shorter even though daily visitor totals stayed about the same.",
        domain: "Information and Ideas",
        skill: "Inferences",
        difficulty: "hard",
        choices: [
          { id: "a", label: "A", text: "The new desk location may have made returns more efficient." },
          { id: "b", label: "B", text: "The library had no visitors before the change." },
          { id: "c", label: "C", text: "Every visitor returned a book." },
          { id: "d", label: "D", text: "Daily visitor totals doubled." },
        ],
        correctAnswer: "a",
        explanation: "Shorter lines with similar visitor totals support a cautious inference about efficiency.",
      },
    ],
  },
] as const;

type SeedSatQuestion = {
  prompt: string;
  stimulus?: string | null;
  domain: string;
  skill: string;
  difficulty: "foundational" | "medium" | "hard";
  choices: readonly { id: string; label: string; text: string }[];
  correctAnswer: string;
  explanation: string;
  subject?: string;
};

async function ensureOctober2FullDiagnostic(sessionId: string): Promise<void> {
  const existing = await db
    .select({
      assignmentId: assignmentsTable.id,
      title: assignmentsTable.title,
      homeworkKind: sessionPreworkPlansTable.homeworkKind,
    })
    .from(assignmentsTable)
    .leftJoin(
      sessionPreworkPlansTable,
      eq(sessionPreworkPlansTable.assignmentId, assignmentsTable.id),
    )
    .where(
      and(
        eq(assignmentsTable.sessionId, sessionId),
        eq(assignmentsTable.deliveryPhase, "before_session"),
      ),
    );
  const questionCounts = await Promise.all(
    existing.map(async (row) => {
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)` })
        .from(assignmentQuestionsTable)
        .where(eq(assignmentQuestionsTable.assignmentId, row.assignmentId));
      return {
        homeworkKind: row.homeworkKind,
        questionCount: Number(count),
        title: row.title,
      };
    }),
  );
  const keepExisting = questionCounts.some(
    (row) =>
      !shouldReplaceFirstSessionPrework({
        homeworkKind: row.homeworkKind,
        questionCount: row.questionCount,
        title: row.title,
      }),
  );
  if (keepExisting) {
    await clearBrokenEmptyPreworkAttempts(sessionId);
    return;
  }
  await resetSessionPreworkState(sessionId);
  await assignPreworkFromBank({
    sessionId,
    homeworkKind: "diagnostic",
  });
}

async function ensureSatAssessmentSeed(courseId: string): Promise<void> {
  const sessions = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.courseId, courseId));
  const satSessions = new Map(
    sessions
      .filter((session) => session.subject === "SAT")
      .map((session) => [session.dateTime.getTime(), session]),
  );

  async function ensureAssignment(
    session: typeof sessions[number],
    title: string,
    instructions: string,
    timeLimitMinutes: number,
    deadline: Date | null,
    maxAttempts: number,
    questions: readonly SeedSatQuestion[],
  ) {
    let [assignment] = await db
      .select()
      .from(assignmentsTable)
      .where(
        and(
          eq(assignmentsTable.courseId, courseId),
          eq(assignmentsTable.sessionId, session.id),
          eq(assignmentsTable.title, title),
        ),
      )
      .limit(1);
    if (!assignment) {
      [assignment] = await db
        .select()
        .from(assignmentsTable)
        .where(
          and(
            eq(assignmentsTable.courseId, courseId),
            eq(assignmentsTable.title, title),
          ),
        )
        .limit(1);
    }
    if (
      !assignment &&
      (title.startsWith("SAT Diagnostic") || title.startsWith("Full SAT Practice Diagnostic"))
    ) {
      [assignment] = await db
        .select()
        .from(assignmentsTable)
        .where(
          and(
            eq(assignmentsTable.courseId, courseId),
            inArray(assignmentsTable.title, [
              "Baseline Reading & Writing Mini-Section",
              "SAT Diagnostic — Reading & Writing",
            ]),
          ),
        )
        .limit(1);
    }
    if (!assignment) {
      const created = await withSessionPreworkLock(session.id, async () => {
        const [already] = await db
          .select()
          .from(assignmentsTable)
          .where(
            and(
              eq(assignmentsTable.courseId, courseId),
              eq(assignmentsTable.sessionId, session.id),
              eq(assignmentsTable.title, title),
            ),
          )
          .limit(1);
        if (already) return already;
        const live = await listLiveBeforeSessionHomework(session.id);
        const skip = shouldSkipAutogeneratedPreworkAssign({
          plannedKind: "routine",
          liveHomework: live,
        });
        if (skip.skip) return null;
        const [inserted] = await db
          .insert(assignmentsTable)
          .values({
            courseId,
            sessionId: session.id,
            title,
            subject: "SAT Reading & Writing",
            instructions,
            status: "published",
            deadline,
            timeLimitMinutes,
            maxAttempts,
          })
          .returning();
        return inserted ?? null;
      });
      if (!created) return;
      assignment = created;
    } else if (!shouldRepublishSeededHomework(assignment.status)) {
      return;
    } else {
      [assignment] = await db
        .update(assignmentsTable)
        .set({
          sessionId: session.id,
          deliveryPhase: "before_session",
          title,
          instructions,
          status: "published",
          deadline,
          timeLimitMinutes,
          maxAttempts,
        })
        .where(eq(assignmentsTable.id, assignment.id))
        .returning();
    }
    for (const [position, question] of questions.entries()) {
      let [storedQuestion] = await db
        .select()
        .from(questionsTable)
        .where(eq(questionsTable.prompt, question.prompt))
        .limit(1);
      if (!storedQuestion) {
        [storedQuestion] = await db
          .insert(questionsTable)
          .values({
            subject: question.subject ?? "SAT Reading & Writing",
            domain: question.domain,
            skill: question.skill,
            questionType: "multiple_choice",
            difficulty: question.difficulty,
            stimulus: "stimulus" in question ? question.stimulus : null,
            prompt: question.prompt,
            choices: [...question.choices],
            correctAnswer: question.correctAnswer,
            explanation: question.explanation,
            sourceType: "original",
            generationMethod: "tutor-authored",
            reviewStatus: "approved",
            tags: ["sat-original"],
          })
          .returning();
      }
      const [existingLink] = await db
        .select({ id: assignmentQuestionsTable.id })
        .from(assignmentQuestionsTable)
        .where(
          and(
            eq(assignmentQuestionsTable.assignmentId, assignment.id),
            eq(assignmentQuestionsTable.questionId, storedQuestion.id),
          ),
        )
        .limit(1);
      if (!existingLink) {
        await db.insert(assignmentQuestionsTable).values({
          assignmentId: assignment.id,
          questionId: storedQuestion.id,
          position,
          predictionFirst: false,
        });
      }
    }
  }

  const diagnosticSession =
    sessions.find((session) => {
      if (!isTaitoFirstSatSession(session) || isXavierSatCapabilitySession(session)) {
        return false;
      }
      if (session.status === "archived" || session.bookingStatus === "cancelled") {
        return false;
      }
      return session.title.includes("Taito") || isTaitoFallSession(session);
    }) ?? undefined;
  if (diagnosticSession) {
    try {
      await ensureOctober2FullDiagnostic(diagnosticSession.id);
    } catch {
      // Bank extract import may still be pending; keep later seed homework intact.
    }
  }
  // Generic SAT Homework placeholders are not created on boot.
  // Existing Oct 30+ rows are archived only by the admin dry-run endpoint.
  for (const session of satSessions.values()) {
    await ensureDuringSessionAssignment(session);
  }
  await dedupeFullLengthDiagnostics(courseId);

  for (const question of HARD_BANK_SEED_QUESTIONS) {
    const [existingHard] = await db
      .select({ id: questionsTable.id })
      .from(questionsTable)
      .where(eq(questionsTable.prompt, question.prompt))
      .limit(1);
    if (!existingHard) {
      await db.insert(questionsTable).values({
        subject: question.subject ?? "SAT Reading & Writing",
        domain: question.domain,
        skill: question.skill,
        questionType: "multiple_choice",
        difficulty: question.difficulty,
        stimulus: "stimulus" in question ? question.stimulus ?? null : null,
        prompt: question.prompt,
        choices: [...question.choices],
        correctAnswer: question.correctAnswer,
        explanation: question.explanation,
        sourceType: "original",
        generationMethod: "tutor-authored",
        reviewStatus: "approved",
        tags: ["sat-hard-bank"],
        reviewedAt: new Date(),
      });
    }
  }

  await db
    .update(questionsTable)
    .set({ reviewStatus: "approved", reviewedAt: new Date() })
    .where(
      and(
        eq(questionsTable.sourceType, "original"),
        eq(questionsTable.reviewStatus, "reviewed"),
      ),
    );
}

async function ensureSeedData(): Promise<string> {
  const [existing] = await db
    .select({ id: coursesTable.id })
    .from(coursesTable)
    .where(eq(coursesTable.title, "Fall 2026 SAT & IELTS"))
    .limit(1);
  if (existing) {
    // Request-path seed must stay cheap. Identity retirement, Taito
    // reconcile, capability quizzes, and agenda backfills run at boot and
    // from admin/upgrade seed — not on every tutor /me or dashboard hit.
    return existing.id;
  }
  await retireDuplicateXavierIdentities();

  const [course] = await db
    .insert(coursesTable)
    .values({
      title: "Fall 2026 SAT & IELTS",
      subject: "SAT & IELTS",
      term: "Fall 2026",
      status: "active",
      goalSummary:
        "Build SAT Reading & Writing accuracy, pacing, and IELTS confidence through focused weekly practice.",
      meetUrl: SHARED_FALL_MEETING_URL,
      driveUrl: null,
    })
    .returning();

  const seededSessions = await db
    .insert(sessionsTable)
    .values(
      TAITO_FALL_2026_SESSIONS.map(({ dateKey, subject, tutorName }) => ({
        courseId: course.id,
        dateTime: taitoSessionDateTime(dateKey),
        timezone: TAITO_SESSION_TIMEZONE,
        subject,
        title: sessionTitle(TAITO_STUDENT_DISPLAY_NAME, subject, tutorName),
        status: "published" as const,
        hasHomework: subject === "SAT" || subject === "IELTS",
      })),
    )
    .returning();
  await reconcileTaitoSessions(course.id);
  await ensureTaitoEnglishSessionPrework(course.id).catch(() => 0);

  await db.insert(curriculumBlocksTable).values([
    {
      sessionId: seededSessions[0]!.id,
      kind: "objectives",
      position: 0,
      visibility: "both",
      status: "published",
      config: {
        title: "Session goals",
        items: [
          "Review summer progress",
          "Complete a baseline timed mini-section",
          "Set measurable Fall goals",
        ],
      },
    },
    {
      sessionId: seededSessions[0]!.id,
      kind: "timeline",
      position: 1,
      visibility: "both",
      status: "published",
      config: {
        items: [
          { minutes: 10, label: "SAT Math focus drill" },
          { minutes: 45, label: "Reading & Writing review" },
          { minutes: 5, label: "Goals and next steps" },
        ],
      },
    },
  ]);

  const [assignment] = await db
    .insert(assignmentsTable)
    .values({
      courseId: course.id,
      sessionId: seededSessions[0]!.id,
      title: "Baseline Reading & Writing Mini-Section",
      subject: "SAT Reading & Writing",
      instructions:
        "Complete this original mini-section independently. You may pause, but all question content will be hidden while paused.",
      status: "published",
      deadline: new Date("2026-10-01T12:00:00.000Z"),
      timeLimitMinutes: 12,
      maxAttempts: 2,
    })
    .returning();

  const createdQuestions = await db
    .insert(questionsTable)
    .values([
      {
        subject: "SAT Reading & Writing",
        domain: "Standard English Conventions",
        skill: "Boundaries",
        questionType: "multiple_choice",
        difficulty: "medium",
        stimulus:
          "The community archive contains letters, maps, and photographs from the town's earliest residents. Together, these materials reveal how the waterfront changed over time.",
        prompt:
          "Which choice most effectively combines the sentences while maintaining standard English conventions?",
        choices: [
          { id: "a", label: "A", text: "residents, together these" },
          { id: "b", label: "B", text: "residents; together, these" },
          { id: "c", label: "C", text: "residents together these" },
          { id: "d", label: "D", text: "residents: together these" },
        ],
        correctAnswer: "b",
        explanation:
          "A semicolon correctly joins two independent clauses, and the introductory adverb is followed by a comma.",
      },
      {
        subject: "SAT Reading & Writing",
        domain: "Information and Ideas",
        skill: "Command of Evidence",
        questionType: "multiple_choice",
        difficulty: "hard",
        stimulus:
          "In a greenhouse study, seedlings receiving six hours of filtered light grew taller than seedlings receiving six hours of direct light, while both groups received equal water and nutrients.",
        prompt: "Which conclusion is best supported by the study?",
        choices: [
          { id: "a", label: "A", text: "Filtered light always improves plant health." },
          { id: "b", label: "B", text: "Water affected the groups differently." },
          { id: "c", label: "C", text: "Light conditions may influence seedling height." },
          { id: "d", label: "D", text: "Direct light prevents all seedling growth." },
        ],
        correctAnswer: "c",
        explanation:
          "The controlled comparison supports a limited conclusion about a possible relationship between light conditions and height.",
      },
      {
        subject: "SAT Reading & Writing",
        domain: "Expression of Ideas",
        skill: "Transitions",
        questionType: "multiple_choice",
        difficulty: "medium",
        stimulus:
          "The first prototype was inexpensive to produce. _____, it was too fragile for repeated classroom use.",
        prompt: "Which choice completes the text with the most logical transition?",
        choices: [
          { id: "a", label: "A", text: "Similarly" },
          { id: "b", label: "B", text: "However" },
          { id: "c", label: "C", text: "For example" },
          { id: "d", label: "D", text: "Therefore" },
        ],
        correctAnswer: "b",
        explanation:
          "The second sentence contrasts the prototype's low cost with its lack of durability, so “However” is logical.",
      },
    ])
    .returning();

  await db.insert(assignmentQuestionsTable).values(
    createdQuestions.map((question, index) => ({
      assignmentId: assignment.id,
      questionId: question.id,
      position: index,
      predictionFirst: false,
    })),
  );

  await ensureSatAssessmentSeed(course.id);
  await ensureXavierSatCapabilitySession({ courseId: course.id });
  await seedTaitoFallAgendas({ courseId: course.id }).catch(() => undefined);
  return course.id;
}

async function ensureUpgradeSeedData(): Promise<void> {
  await db.execute(sql`
    UPDATE tutor_profiles
    SET email = 'xaver.rmz6@gmail.com', updated_at = now()
    WHERE lower(email) = lower('xsfam6@gmail.com')
      AND NOT EXISTS (
        SELECT 1 FROM tutor_profiles AS other
        WHERE lower(other.email) = lower('xaver.rmz6@gmail.com')
      )
  `);
  await retireDuplicateXavierIdentities();
  await db
    .insert(tutorProfilesTable)
    .values([
      {
        email: XAVIER_PROFILE_EMAIL,
        name: "Xavier Morales",
        title: "SAT & Math Tutor",
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS["Xavier Morales"],
        photoAltText: "Xavier Morales, SAT and Math Tutor",
        biography: XAVIER_PUBLIC_BIOGRAPHY,
        subjects: ["SAT", "Math", "SAT Math"],
        linkedinUrl: "https://www.linkedin.com/in/xavier-morales-8830821a5/",
        publicApproved: true,
        calendarStatus: "disconnected",
        bookingEligible: true,
      },
      {
        email: "eunice_chon@berkeley.edu",
        name: "Eunice Chon",
        title: "Scholarship Tutor",
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS["Eunice Chon"],
        photoAltText: "Eunice Chon, Scholarship Tutor",
        biography: EUNICE_PUBLIC_BIOGRAPHY,
        subjects: ["SAT", "Scholarships", "College admissions", "SAT English", "English Learning"],
        // Left null: the previously published LinkedIn URL no longer resolves (0085).
        publicApproved: true,
        calendarStatus: "disconnected",
        bookingEligible: true,
      },
      {
        email: "nika.raiffe@gmail.com",
        name: "Nika Raiffe",
        title: "Admissions Tutor",
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS["Nika Raiffe"],
        photoAltText: "Nika Raiffe, Admissions Tutor",
        subjects: ["College admissions", "SAT English", "English Learning"],
        linkedinUrl: "https://www.linkedin.com/in/nika-raiffe",
        publicApproved: true,
        biography: NIKA_PUBLIC_BIOGRAPHY,
        calendarStatus: "disconnected",
        bookingEligible: true,
      },
      {
        email: "public-rosanna-kataja@seed.invalid",
        name: "Rosanna Kataja",
        title: "Admissions Tutor",
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS["Rosanna Kataja"],
        photoAltText: "Rosanna Kataja, Admissions Tutor",
        biography:
          "Rosanna Kataja is a 2024 graduate of Harvard University, where she studied economics. She is a Fulbright Finland Scholar. Her essays were featured in the book Top 50 Harvard Essays. She has worked in finance for Citi and specialized in college admissions for 2+ years.",
        subjects: ["College admissions"],
        linkedinUrl: "https://www.linkedin.com/in/rosannakataja/",
        publicApproved: true,
        calendarStatus: "disconnected",
        bookingEligible: false,
      },
      {
        email: "public-sophia-lamas@seed.invalid",
        name: "Sophia Lamas",
        title: "Admissions Tutor",
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS["Sophia Lamas"],
        photoAltText: "Sophia Lamas, Admissions Tutor",
        biography: SOPHIA_LAMAS_PUBLIC_BIOGRAPHY,
        subjects: ["College admissions"],
        linkedinUrl: "https://www.linkedin.com/in/sophia-lamas/",
        publicApproved: true,
        calendarStatus: "disconnected",
        bookingEligible: false,
      },
      {
        email: "public-aurelia-finch@seed.invalid",
        name: "Aurelia Finch",
        title: "Admissions Tutor - UK",
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS["Aurelia Finch"],
        photoAltText: "Aurelia Finch, Admissions Tutor - UK",
        biography:
          "Aurelia graduated with an MPhil in Modern Middle Eastern Studies from the University of Oxford in 2024, after completing her undergraduate studies in Arabic and Spanish at the University of Durham with first class honours. She is now Director of the UK-MENA Network.",
        subjects: ["College admissions"],
        publicApproved: true,
        calendarStatus: "disconnected",
        bookingEligible: false,
      },
      {
        email: "public-kya-brooks@seed.invalid",
        name: "Kya Brooks",
        title: "Admissions Tutor",
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS["Kya Brooks"],
        photoAltText: "Kya Brooks, Admissions Tutor",
        biography:
          "Kya is a senior at Harvard studying economics and the History of Art and Literature. She works in investment finance, consulting, and is a professional model for Wilhelmina Co. Kya is a Coca-Cola Scholar.",
        subjects: ["College admissions"],
        publicApproved: true,
        calendarStatus: "disconnected",
        bookingEligible: false,
      },
      {
        email: "public-michael-pecorara@seed.invalid",
        name: "Michael Pecorara",
        title: "SAT and LSAT Tutor",
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS["Michael Pecorara"],
        photoAltText: "Michael Pecorara, SAT and LSAT Tutor",
        biography:
          "Michael Pecorara is a senior at Harvard University with a concentration in Economics, Government Secondary, and Chinese Language Citation. He has previously worked for a law firm and led one of Harvard's International Relations organizations.",
        subjects: ["SAT", "LSAT"],
        linkedinUrl: "https://www.linkedin.com/in/michaelpecorara/",
        publicApproved: true,
        calendarStatus: "disconnected",
        bookingEligible: false,
      },
      {
        email: "public-kyle-englander@seed.invalid",
        name: "Kyle Englander",
        title: "Scholarship Tutor",
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS["Kyle Englander"],
        photoAltText: "Kyle Englander, Scholarship Tutor",
        biography:
          "Kyle Englander is a 2024 graduate of Harvard University where he studied economics. Kyle has a background in finance, venture capital, and private equity. He received his commission from the U.S. Navy where he currently serves as an officer.",
        subjects: ["Scholarships", "College admissions"],
        publicApproved: true,
        calendarStatus: "disconnected",
        bookingEligible: false,
      },
      {
        email: "public-daniel-salgado-alvarez@seed.invalid",
        name: "Daniel Salgado-Alvarez",
        title: "Admissions Tutor",
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS["Daniel Salgado-Alvarez"],
        photoAltText: "Daniel Salgado-Alvarez, Admissions Tutor",
        biography:
          "Daniel is a 2024 graduate of Harvard, who studied sociology and East Asian studies. He is a first-generation college student and the son of Mexican immigrants. In college, he worked at the Peace Corps and the U.S. Department of State. He is a 2024 Fulbright Recipient.",
        subjects: ["College admissions"],
        linkedinUrl: "https://www.linkedin.com/in/daniel-salgado-alvarez-249232191/",
        publicApproved: true,
        calendarStatus: "disconnected",
        bookingEligible: false,
      },
      {
        email: "public-sama-noori@seed.invalid",
        name: "Sama Noori",
        title: "Admissions Tutor",
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS["Sama Noori"],
        photoAltText: "Sama Noori, Admissions Tutor",
        biography:
          "Sama is a member of Harvard's Class of 2024 with her Bachelor's and Master's in Middle East Studies. She has worked in finance for Bank of America and in government for 3 years at the U.S. Department of State. She has been a college admissions consultant for 5 years and Director of Admissions at a top 100 educational company. She also has professional experience teaching in the Virginia school system. Sama works on operations for Accepted.",
        subjects: ["College admissions", "Operations"],
        linkedinUrl: "https://www.linkedin.com/in/samanoori/",
        publicApproved: true,
        calendarStatus: "disconnected",
        bookingEligible: false,
      },
    ])
    .onConflictDoNothing();

  // Nika was part of the original private seed. Promote only the untouched
  // private record so administrator edits remain the source of truth.
  await db
    .update(tutorProfilesTable)
    .set({
      title: "Admissions Tutor",
      photoUrl: NIKA_APPROVED_PHOTO_URL,
      photoAltText: "Nika Raiffe, Admissions Tutor",
      biography: NIKA_PUBLIC_BIOGRAPHY,
      subjects: ["College admissions"],
      linkedinUrl: "https://www.linkedin.com/in/nika-raiffe",
      publicApproved: true,
      bookingEligible: true,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(tutorProfilesTable.email, NIKA_EMAIL),
        eq(tutorProfilesTable.title, "English & IELTS Tutor"),
        sql`${tutorProfilesTable.subjects} = '["English", "IELTS"]'::jsonb`,
        eq(tutorProfilesTable.publicApproved, false),
        isNull(tutorProfilesTable.photoUrl),
      ),
    );

  await db
    .update(tutorProfilesTable)
    .set({ photoUrl: NIKA_APPROVED_PHOTO_URL, updatedAt: new Date() })
    .where(
      and(
        eq(tutorProfilesTable.email, NIKA_EMAIL),
        isNull(tutorProfilesTable.userId),
        or(
          isNull(tutorProfilesTable.photoUrl),
          eq(tutorProfilesTable.photoUrl, ""),
          eq(tutorProfilesTable.photoUrl, NIKA_LEGACY_SEED_PHOTO_URL),
          eq(tutorProfilesTable.photoUrl, NIKA_LEGACY_APPROVED_WIX_PHOTO_URL),
        ),
      ),
    );
  await db
    .update(tutorProfilesTable)
    .set({ photoAltText: "Nika Raiffe, Admissions Tutor", updatedAt: new Date() })
    .where(
      and(
        eq(tutorProfilesTable.email, NIKA_EMAIL),
        isNull(tutorProfilesTable.userId),
        or(isNull(tutorProfilesTable.photoAltText), eq(tutorProfilesTable.photoAltText, "")),
      ),
    );

  for (const update of MIRRORED_PORTRAIT_RECONCILIATIONS) {
    await db
      .update(tutorProfilesTable)
      .set({
        photoUrl: APPROVED_PUBLIC_TEAM_PORTRAITS[update.name],
        photoAltText: update.photoAltText,
        ...("biography" in update ? { biography: update.biography } : {}),
        ...("linkedinUrl" in update ? { linkedinUrl: update.linkedinUrl } : {}),
      })
      .where(
        and(
          eq(tutorProfilesTable.email, update.email),
          isNull(tutorProfilesTable.userId),
          eq(tutorProfilesTable.name, update.name),
          eq(tutorProfilesTable.updatedAt, tutorProfilesTable.createdAt),
          update.previousPhotoUrl === null
            ? isNull(tutorProfilesTable.photoUrl)
            : eq(tutorProfilesTable.photoUrl, update.previousPhotoUrl),
        ),
      );
  }

  // Rewrite any remaining known Wix CDN portrait URLs to first-party assets so
  // the public site does not depend on the retired Wix marketing site.
  for (const name of PUBLIC_TUTOR_ORDER) {
    const legacyUrl = LEGACY_WIX_PUBLIC_TEAM_PORTRAITS[name];
    const localUrl = APPROVED_PUBLIC_TEAM_PORTRAITS[name];
    if (legacyUrl === localUrl) continue;
    await db
      .update(tutorProfilesTable)
      .set({ photoUrl: localUrl, updatedAt: new Date() })
      .where(eq(tutorProfilesTable.photoUrl, legacyUrl));
  }
  for (const legacyUrl of [
    "https://static.wixstatic.com/media/2c8654_422915d7e4da4b1a911f446b01e3a25d~mv2.webp/v1/fill/w_448,h_334,al_c,q_80,usm_0.66_1.00_0.01,enc_avif,quality_auto/Xavierheadshot.webp",
    "https://static.wixstatic.com/media/2c8654_3d3d703b8ea343ef8805961027f1406a~mv2.jpg/v1/crop/x_32,y_0,w_537,h_400/fill/w_448,h_334,al_c,q_80,usm_0.66_1.00_0.01,enc_avif,quality_auto/Manuel.jpg",
  ] as const) {
    await db
      .update(tutorProfilesTable)
      .set({ photoUrl: rewriteLegacyWixMediaUrl(legacyUrl), updatedAt: new Date() })
      .where(eq(tutorProfilesTable.photoUrl, legacyUrl));
  }

  await db
    .update(coursesTable)
    .set({ driveUrl: null })
    .where(
      or(
        sql`${coursesTable.driveUrl} ILIKE '%drive.google.com%'`,
        sql`${coursesTable.driveUrl} ILIKE '%docs.google.com%'`,
      ),
    );

  // Catalog prices are owned by migration 0019_accepted_admissions_sat_catalog.
  // Do not upsert or reset sat_products prices/Stripe IDs from GET-driven seed paths.
  // Complimentary credits are granted only through the audited admin credit-adjustment action.
  // Soften leftover marketing copy that names individual SAT tutors.
  await db
    .update(satProductsTable)
    .set({
      description: "One prepaid 60-minute SAT tutoring credit. Book any open hour with our SAT tutors.",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(satProductsTable.slug, SINGLE_SAT_SESSION_SLUG),
        sql`${satProductsTable.description} ILIKE '%Xavier or Eunice%'`,
      ),
    );
  await db
    .update(satProductsTable)
    .set({
      description:
        "Ten prepaid 60-minute SAT tutoring credits at $130/hour. Use them anytime on our SAT tutors’ available calendar.",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(satProductsTable.slug, TEN_SAT_SESSION_PACKAGE_SLUG),
        sql`${satProductsTable.description} ILIKE '%Xavier or Eunice%'`,
      ),
    );

  // Refresh stale public bios that still match the original seed copy.
  // Administrator-edited biographies that no longer match those strings stay in place.
  for (const [name, legacyBios, nextBio] of [
    [XAVIER_NAME, XAVIER_LEGACY_PUBLIC_BIOGRAPHIES, XAVIER_PUBLIC_BIOGRAPHY],
    [EUNICE_NAME, EUNICE_LEGACY_PUBLIC_BIOGRAPHIES, EUNICE_PUBLIC_BIOGRAPHY],
    [NIKA_NAME, NIKA_LEGACY_PUBLIC_BIOGRAPHIES, NIKA_PUBLIC_BIOGRAPHY],
    [SOPHIA_LAMAS_NAME, SOPHIA_LAMAS_LEGACY_PUBLIC_BIOGRAPHIES, SOPHIA_LAMAS_PUBLIC_BIOGRAPHY],
  ] as const) {
    for (const legacyBio of legacyBios) {
      await db
        .update(tutorProfilesTable)
        .set({ biography: nextBio, updatedAt: new Date() })
        .where(
          and(
            eq(tutorProfilesTable.name, name),
            eq(tutorProfilesTable.biography, legacyBio),
          ),
        );
    }
  }

  // Ensure Eunice remains bookable for prepaid SAT credits without overwriting admin edits
  // to biography or title; only add SAT when the untouched seed subject list is present.
  await db
    .update(tutorProfilesTable)
    .set({
      subjects: ["SAT", "Scholarships", "College admissions", "SAT English", "English Learning"],
      bookingEligible: true,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(tutorProfilesTable.email, "eunice_chon@berkeley.edu"),
        eq(tutorProfilesTable.name, EUNICE_NAME),
        or(
          sql`${tutorProfilesTable.subjects} = '["Scholarships", "College admissions"]'::jsonb`,
          sql`${tutorProfilesTable.subjects} = '["SAT", "Scholarships", "College admissions"]'::jsonb`,
        ),
      ),
    );

  const specialtyProfiles = await db
    .select({
      id: tutorProfilesTable.id,
      name: tutorProfilesTable.name,
      subjects: tutorProfilesTable.subjects,
    })
    .from(tutorProfilesTable);
  for (const profile of specialtyProfiles) {
    const tutorKey = satTutorKeyForName(profile.name);
    const subjects = withSatTutorSpecialtyTags(profile.subjects, tutorKey);
    if (subjects.length === (profile.subjects?.length ?? 0)) continue;
    await db
      .update(tutorProfilesTable)
      .set({ subjects, updatedAt: new Date() })
      .where(eq(tutorProfilesTable.id, profile.id));
  }

  const seededTutors = await db
    .select({
      id: tutorProfilesTable.id,
      name: tutorProfilesTable.name,
      email: tutorProfilesTable.email,
    })
    .from(tutorProfilesTable)
    .where(inArray(tutorProfilesTable.name, ["Xavier Morales", "Eunice Chon"]));
  for (const tutor of seededTutors) {
    if (
      tutor.name === XAVIER_NAME &&
      !isCanonicalXavierEmail(tutor.email) &&
      !isXavierProfileEmail(tutor.email)
    ) {
      continue;
    }
    if (tutor.name === XAVIER_NAME) {
      await db
        .update(tutorCompensationRatesTable)
        .set({ endedAt: new Date() })
        .where(
          and(
            eq(tutorCompensationRatesTable.tutorProfileId, tutor.id),
            isNull(tutorCompensationRatesTable.endedAt),
            sql`${tutorCompensationRatesTable.hourlyRateCents} <> ${XAVIER_TUTOR_SHARE_CENTS}`,
          ),
        );
      const [currentRate] = await db
        .select({ id: tutorCompensationRatesTable.id })
        .from(tutorCompensationRatesTable)
        .where(
          and(
            eq(tutorCompensationRatesTable.tutorProfileId, tutor.id),
            eq(tutorCompensationRatesTable.hourlyRateCents, XAVIER_TUTOR_SHARE_CENTS),
            isNull(tutorCompensationRatesTable.endedAt),
          ),
        )
        .limit(1);
      if (!currentRate) {
        await db.insert(tutorCompensationRatesTable).values({
          tutorProfileId: tutor.id,
          hourlyRateCents: XAVIER_TUTOR_SHARE_CENTS,
          effectiveFrom: new Date(),
        });
      }
    }
    const [rule] = await db
      .select({ id: availabilityRulesTable.id })
      .from(availabilityRulesTable)
      .where(eq(availabilityRulesTable.tutorProfileId, tutor.id))
      .limit(1);
    // Per-date windows are edited by an administrator or by a tutor on the
    // self-serve allowlist. Startup leaves that column alone so a later edit
    // is not replaced by the original pinned map.
    const weeklyHours = satTutorWeeklyHours(tutor.name);
    if (!rule) {
      await db.insert(availabilityRulesTable).values({
        tutorProfileId: tutor.id,
        timezone: SAT_BOOKING_TIMEZONE,
        weeklyHours,
        bookingNoticeMinutes: bookingNoticeMinutesForTutor(tutor.name),
        bufferMinutes: 15,
        blackoutDates: [],
      });
    } else {
      await db
        .update(availabilityRulesTable)
        .set({
          timezone: SAT_BOOKING_TIMEZONE,
          weeklyHours,
          updatedAt: new Date(),
        })
        .where(eq(availabilityRulesTable.id, rule.id));
    }
  }

  await db
    .insert(publicContentTable)
    .values([
      {
        slug: "sat",
        pageType: "sat-offerings",
        title: "SAT tutoring",
        seoTitle: "SAT tutoring | Accepted Admissions",
        seoDescription:
          "SAT tutoring with Accepted Admissions. Sign in to view pricing and purchase prepaid session credits in your client portal.",
        body: {
          heroLead:
            "One-on-one SAT tutoring with the Accepted Admissions team. Sign in to your client portal to view current pricing and purchase prepaid session credits.",
          sections: [
            "Sign in to view SAT tutoring pricing and purchase prepaid session credits.",
            "After payment clears, use credits to schedule with our SAT tutors in the client portal. Single sessions and 10-session packages (save 10%) are available.",
          ],
        },
        status: "published",
        publishedAt: new Date(),
      },
      {
        slug: "home",
        pageType: "home",
        title: "A clear next step for your college goals.",
        seoTitle: "Accepted Admissions | Your next step, made clear",
        seoDescription:
          "Explore focused SAT tutoring with the Accepted Admissions team or request a private conversation about broader admissions guidance.",
        body: {
          heroEyebrow: "For students and families planning what comes next",
          heroTitle: "A clear next step for your college goals.",
          heroLead:
            "Harvard students and recent graduates provide focused one-on-one SAT tutoring, with thoughtful guidance for families whose needs go beyond a single session.",
          satPathTitle: "Need SAT tutoring now?",
          satPathBlurb:
            "Sign in to your client portal to view SAT tutoring pricing and book sessions with our SAT tutors.",
          guidancePathTitle: "Need a broader conversation?",
          guidancePathBlurb:
            "Admissions guidance, IELTS support, or another request starts with a private inquiry—not checkout.",
          satServiceTitle: "SAT tutoring",
          satServiceBlurb:
            "Explore single SAT sessions and 10-session packages (save 10%), review what happens after checkout, and meet the team to learn about our tutors.",
          guidanceServiceTitle: "Broader guidance",
          guidanceServiceBlurb:
            "If you are exploring admissions planning, IELTS support, or a different need, share the context privately. We will review it before discussing fit.",
        },
        status: "published",
        publishedAt: new Date(),
      },
      {
        slug: "site-settings",
        pageType: "settings",
        title: "Site settings",
        seoTitle: "Accepted Admissions site settings",
        seoDescription: "Public contact email and site-wide settings for Accepted Admissions.",
        body: {
          contactEmail: "admin@acceptedadmissions.org",
        },
        status: "published",
        publishedAt: new Date(),
      },
      {
        slug: "our-team",
        pageType: "team",
        title: "Meet Our Team",
        seoTitle: "Meet Our Team | Accepted Admissions",
        seoDescription:
          "Meet the approved public profiles behind Accepted Admissions and decide whether to request SAT or broader guidance.",
        body: {
          intro: "Choose the expert best fit for you.",
        },
        status: "published",
        publishedAt: new Date(),
      },
      {
        slug: "past-success",
        pageType: "success",
        title: "Student Stories",
        seoTitle: "Student Stories | Accepted Admissions",
        seoDescription:
          "Read an approved student perspective and view destination details published by Accepted Admissions.",
        body: {
          intro:
            "This page shares an approved student perspective and published destination examples. These records provide context, not a promise of a particular admission result.",
          testimonial: {
            quote:
              "Really happy with my experience with Accepted Admissions. It was an advantage to have on-the-ground Harvard students who are current with applications advising me for cheaper than huge firms. It was nice to work with tutors who all had an Ivy League backgrounds.",
            attribution: "Sarah M.",
            attributionMode: "named",
          },
          schoolLogos: [...APPROVED_SCHOOL_LOGOS],
        },
        status: "published",
        publishedAt: new Date(),
      },
    ])
    .onConflictDoNothing();

  // Refresh only untouched seed records. Admin-edited records retain their
  // published content and remain the source of truth for the public site.
  await db
    .update(publicContentTable)
    .set({
      title: "Meet Our Team",
      seoTitle: "Meet Our Team | Accepted Admissions",
      body: { intro: "Choose the expert best fit for you." },
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(publicContentTable.slug, "our-team"),
        eq(publicContentTable.title, "Meet the Team"),
        isNull(publicContentTable.updatedBy),
      ),
    );

  const [satSeed] = await db
    .select()
    .from(publicContentTable)
    .where(
      and(
        eq(publicContentTable.slug, "sat"),
        isNull(publicContentTable.updatedBy),
      ),
    )
    .limit(1);
  const satBody =
    satSeed?.body && typeof satSeed.body === "object" && !Array.isArray(satSeed.body)
      ? (satSeed.body as Record<string, unknown>)
      : null;
  const satSections = Array.isArray(satBody?.sections)
    ? satBody.sections.filter((section): section is string => typeof section === "string")
    : [];
  const satCopyMentionsNamedTutors = [satBody?.heroLead, satBody?.offersIntro, ...satSections].some(
    (value) => typeof value === "string" && /Xavier or Eunice/i.test(value),
  );
  const satCopyMentionsPublicPrices = [
    satBody?.heroLead,
    satBody?.offersIntro,
    satSeed?.seoDescription,
    ...satSections,
  ].some((value) => typeof value === "string" && /\$130|\$1,300|approved prices/i.test(value));
  const satCopyMentionsBookingBlurb =
    typeof satBody?.offersIntro === "string" &&
    /SAT booking and payment stay inside the signed-in client portal/i.test(satBody.offersIntro);
  if (
    satSeed &&
    (satCopyMentionsNamedTutors ||
      satCopyMentionsPublicPrices ||
      satCopyMentionsBookingBlurb ||
      satSections.some((section) => section.includes("single SAT tutoring session currently available")) ||
      (typeof satSeed.seoDescription === "string" &&
        satSeed.seoDescription.includes("current 60-minute SAT tutoring offer")))
  ) {
    await db
      .update(publicContentTable)
      .set({
        seoDescription:
          "SAT tutoring with Accepted Admissions. Sign in to view pricing and purchase prepaid session credits in your client portal.",
        body: {
          heroLead:
            "One-on-one SAT tutoring with the Accepted Admissions team. Sign in to your client portal to view current pricing and purchase prepaid session credits.",
          sections: [
            "Sign in to view SAT tutoring pricing and purchase prepaid session credits.",
            "After payment clears, use credits to schedule with our SAT tutors in the client portal. Single sessions and 10-session packages (save 10%) are available.",
          ],
        },
        updatedAt: new Date(),
      })
      .where(eq(publicContentTable.id, satSeed.id));
  }

  const [homeSeed] = await db
    .select()
    .from(publicContentTable)
    .where(
      and(
        eq(publicContentTable.slug, "home"),
        isNull(publicContentTable.updatedBy),
      ),
    )
    .limit(1);
  const homeBody =
    homeSeed?.body && typeof homeSeed.body === "object" && !Array.isArray(homeSeed.body)
      ? (homeSeed.body as Record<string, unknown>)
      : null;
  if (
    homeSeed &&
    typeof homeBody?.satPathBlurb === "string" &&
    /\$130|\$1,300/.test(homeBody.satPathBlurb)
  ) {
    await db
      .update(publicContentTable)
      .set({
        body: {
          ...homeBody,
          satPathBlurb:
            "Sign in to your client portal to view SAT tutoring pricing and book sessions with our SAT tutors.",
        },
        updatedAt: new Date(),
      })
      .where(eq(publicContentTable.id, homeSeed.id));
  }

  const [successSeed] = await db
    .select()
    .from(publicContentTable)
    .where(
      and(
        eq(publicContentTable.slug, "past-success"),
        isNull(publicContentTable.updatedBy),
      ),
    )
    .limit(1);
  const successBody =
    successSeed?.body && typeof successSeed.body === "object" && !Array.isArray(successSeed.body)
      ? (successSeed.body as Record<string, unknown>)
      : null;
  const successIntro =
    typeof successBody?.intro === "string" ? successBody.intro : "";
  if (
    successSeed &&
    (successIntro.includes("This is a sample of the schools") ||
      successIntro.includes("get our students into the schools of their dreams"))
  ) {
    await db
      .update(publicContentTable)
      .set({
        title: "Student Stories",
        seoTitle: "Student Stories | Accepted Admissions",
        seoDescription:
          "Read an approved student perspective and view destination examples published by Accepted Admissions.",
        body: {
          ...successBody,
          intro:
            "This page shares an approved student perspective and published destination examples. These records provide context, not a promise of a particular admission result.",
        },
        updatedAt: new Date(),
      })
      .where(eq(publicContentTable.id, successSeed.id));
  }

  // Rewrite known Wix CDN school logos and merge any missing approved tiles
  // into every past-success record. Intro/testimonial copy is left untouched.
  // Custom admin logos that are not in the approved set are preserved.
  const pastSuccessPages = await db
    .select({ id: publicContentTable.id, body: publicContentTable.body })
    .from(publicContentTable)
    .where(eq(publicContentTable.slug, "past-success"));
  for (const page of pastSuccessPages) {
    if (!page.body || typeof page.body !== "object" || Array.isArray(page.body)) continue;
    const body = page.body as Record<string, unknown>;
    const mergedLogos = mergeApprovedSchoolLogos(body.schoolLogos);
    if (!mergedLogos) continue;
    await db
      .update(publicContentTable)
      .set({
        body: { ...body, schoolLogos: mergedLogos },
        updatedAt: new Date(),
      })
      .where(eq(publicContentTable.id, page.id));
  }
}

async function loadActiveDatabaseAccessGrants(
  clerkUserId?: string,
  email?: string,
): Promise<DatabaseAccessGrant[]> {
  const normalizedEmail = email ? normalizeProvisionedEmail(email) : undefined;
  const identityFilters = [
    ...(clerkUserId
      ? [eq(portalAccessGrantsTable.clerkUserId, clerkUserId)]
      : []),
    ...(normalizedEmail
      ? [sql`lower(${portalAccessGrantsTable.email}) = ${normalizedEmail}`]
      : []),
  ];
  if (identityFilters.length === 0) return [];
  const rows = await db
    .select({
      email: portalAccessGrantsTable.email,
      clerkUserId: portalAccessGrantsTable.clerkUserId,
      roleCategory: portalAccessGrantsTable.roleCategory,
      linkedStudentEmail: portalAccessGrantsTable.linkedStudentEmail,
      active: portalAccessGrantsTable.active,
    })
    .from(portalAccessGrantsTable)
    .where(
      and(eq(portalAccessGrantsTable.active, true), or(...identityFilters)),
    );
  return rows.map((row) => ({
    email: row.email,
    clerkUserId: row.clerkUserId,
    roleCategory: row.roleCategory,
    linkedStudentEmail: row.linkedStudentEmail,
    active: row.active,
  }));
}

async function resolveIdentityAccess(
  clerkUserId: string,
  email?: string,
): Promise<ReturnType<typeof resolvePortalAccess>> {
  const databaseGrants = await loadActiveDatabaseAccessGrants(
    clerkUserId,
    email,
  );
  return resolvePortalAccess(clerkUserId, email, { databaseGrants });
}

function adminAccessGrantShape(
  grant: PortalAccessGrant,
  extra: { warning?: string | null } = {},
) {
  const access =
    accessForDatabaseGrant({
      roleCategory: grant.roleCategory,
      linkedStudentEmail: grant.linkedStudentEmail,
    }) ?? accessFromRoleCategory(grant.roleCategory);
  const role =
    access.role === "viewer" || access.role === "student" || access.role === "tutor"
      ? access.role
      : "tutor";
  return {
    id: grant.id,
    email: grant.email,
    clerkUserId: grant.clerkUserId,
    displayName: grant.displayName,
    roleCategory: grant.roleCategory,
    role,
    subject: access.subject,
    linkedStudentEmail: grant.linkedStudentEmail,
    active: grant.active,
    notes: grant.notes,
    userId: grant.userId,
    createdAt: grant.createdAt.toISOString(),
    updatedAt: grant.updatedAt.toISOString(),
    revokedAt: grant.revokedAt ? grant.revokedAt.toISOString() : null,
    warning: extra.warning ?? null,
  };
}

function pendingClerkUserId(email: string): string {
  return `pending:${normalizeProvisionedEmail(email)}`;
}

function clerkProductionProvisionError(
  res: Response,
  error: unknown,
): boolean {
  if (!(error instanceof ClerkProductionUserError)) return false;
  res.status(error.httpStatus).json({
    code: error.code,
    error: error.message,
  });
  return true;
}

async function ensureProvisionedAppUser(input: {
  email: string;
  displayName: string;
  roleCategory: ProvisionableRoleCategory;
  clerkUserId?: string | null;
  linkedStudentEmail?: string | null;
}): Promise<AppUser> {
  const email = normalizeProvisionedEmail(input.email);
  if (isRetiredXavierEmail(email)) {
    throw new Error("RETIRED_XAVIER_EMAIL");
  }
  const access = accessForDatabaseGrant({
    roleCategory: input.roleCategory,
    linkedStudentEmail: input.linkedStudentEmail,
  });
  if (!access) {
    throw new Error("VIEWER_STUDENT_REQUIRED");
  }
  const desiredClerkUserId =
    isCanonicalXavierEmail(email)
      ? input.clerkUserId &&
          looksLikeClerkUserId(input.clerkUserId) &&
          !isRetiredXavierClerkUserId(input.clerkUserId)
        ? input.clerkUserId.trim()
        : CANONICAL_XAVIER_CLERK_USER_ID
      : input.clerkUserId && looksLikeClerkUserId(input.clerkUserId)
        ? input.clerkUserId.trim()
        : pendingClerkUserId(email);

  const [byEmail] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, email))
    .limit(1);
  const [byClerk] =
    desiredClerkUserId && !desiredClerkUserId.startsWith("pending:")
      ? await db
          .select()
          .from(usersTable)
          .where(eq(usersTable.clerkUserId, desiredClerkUserId))
          .limit(1)
      : [];

  if (byClerk && byEmail && byClerk.id !== byEmail.id) {
    throw new Error("CLERK_USER_EMAIL_CONFLICT");
  }

  const existing = byEmail ?? byClerk;
  const previousRole = existing?.role;
  let user: AppUser;
  if (existing) {
    const nextClerkUserId =
      existing.clerkUserId.startsWith("pending:") ||
      existing.clerkUserId === desiredClerkUserId ||
      isRetiredXavierClerkUserId(existing.clerkUserId) ||
      isCanonicalXavierEmail(email)
        ? desiredClerkUserId
        : existing.clerkUserId;
    [user] = await db
      .update(usersTable)
      .set({
        displayName: input.displayName.trim(),
        role: access.role,
        clerkUserId: nextClerkUserId,
        email,
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, existing.id))
      .returning();
  } else {
    [user] = await db
      .insert(usersTable)
      .values({
        clerkUserId: desiredClerkUserId,
        email,
        displayName: input.displayName.trim(),
        role: access.role,
      })
      .returning();
  }

  await syncConfiguredAccess(user!, access);
  if (previousRole === "viewer" && access.role !== "viewer") {
    await deactivateViewerLinks(user!.id);
  }

  if (access.role === "tutor") {
    const subjects = subjectsForRoleCategory(input.roleCategory);
    const title = tutorTitleForRoleCategory(
      input.roleCategory as Exclude<ProvisionableRoleCategory, "student" | "viewer">,
    );
    const [existingProfile] = await db
      .select()
      .from(tutorProfilesTable)
      .where(eq(tutorProfilesTable.email, email))
      .limit(1);
    if (existingProfile) {
      await db
        .update(tutorProfilesTable)
        .set({
          userId: user!.id,
          name: input.displayName.trim(),
          title,
          subjects,
          active: true,
          bookingEligible: true,
          updatedAt: new Date(),
        })
        .where(eq(tutorProfilesTable.id, existingProfile.id));
    } else {
      await db.insert(tutorProfilesTable).values({
        userId: user!.id,
        email,
        name: input.displayName.trim(),
        title,
        subjects,
        active: true,
        bookingEligible: true,
        publicApproved: false,
      });
    }
  } else {
    await db
      .update(tutorProfilesTable)
      .set({
        active: false,
        bookingEligible: false,
        updatedAt: new Date(),
      })
      .where(eq(tutorProfilesTable.email, email));
  }

  return user!;
}

async function syncConfiguredAccess(
  user: AppUser,
  access: ConfiguredAccess,
): Promise<void> {
  if (access.role === "viewer") {
    const [, targetEmail] = access.subject.split(":");
    if (!targetEmail) return;
    await syncViewerMirrorLink({
      viewerUserId: user.id,
      studentEmail: targetEmail,
      relationship:
        normalizeProvisionedEmail(targetEmail) === TAITO_STUDENT_EMAIL
          ? TAITO_VIEWER_RELATIONSHIP
          : undefined,
    });
    return;
  }
  if (access.role === "administrator") return;

  const courseId = await ensureSeedData();
  await db
    .insert(courseMembershipsTable)
    .values({
      courseId,
      userId: user.id,
      membershipRole: access.role,
      subject: access.subject,
    })
    .onConflictDoUpdate({
      target: [courseMembershipsTable.courseId, courseMembershipsTable.userId],
      set: { membershipRole: access.role, subject: access.subject },
    });
  if (access.role === "tutor") {
    await db
      .update(tutorProfilesTable)
      .set({ userId: user.id, bookingEligible: true, updatedAt: new Date() })
      .where(eq(tutorProfilesTable.email, user.email));
  }
  if (
    access.role === "student" &&
    normalizeProvisionedEmail(user.email) === TAITO_STUDENT_EMAIL
  ) {
    const [parent] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(
        and(
          eq(usersTable.email, RYO_PARENT_EMAIL),
          eq(usersTable.role, "viewer"),
        ),
      )
      .limit(1);
    if (parent) {
      await syncViewerMirrorLink({
        viewerUserId: parent.id,
        studentEmail: TAITO_STUDENT_EMAIL,
        relationship: TAITO_VIEWER_RELATIONSHIP,
      });
    }
  }

  await reconcileTutorAssignments(courseId);
}

async function clerkIdentity(
  auth: ReturnType<typeof getAuth>,
  clerkUserId: string,
  appUser?: AppUser,
  requireVerifiedEmail = false,
): Promise<{ email?: string; displayName?: string }> {
  let email = claimString(auth.sessionClaims, "email");
  let displayName =
    claimString(auth.sessionClaims, "name") ??
    claimString(auth.sessionClaims, "firstName");
  const needsVerifiedIdentity =
    requireVerifiedEmail ||
    !email ||
    appUser?.email.endsWith("@users.accepted.local") === true;
  if (needsVerifiedIdentity || !displayName) {
    const clerkUser = await getProductionClerkUser(clerkUserId);
    email =
      (requireVerifiedEmail
        ? verifiedPrimaryEmail(clerkUser)
        : clerkUser.primaryEmailAddress?.emailAddress) ??
      (requireVerifiedEmail ? undefined : email);
    displayName =
      displayName ??
      clerkUser.fullName ??
      clerkUser.firstName ??
      clerkUser.username ??
      undefined;
  }
  return { email, displayName };
}

async function finishAliasLogin(
  req: AuthedRequest,
  res: Response,
  user: AppUser,
  next: () => void,
): Promise<void> {
  const accessDecision = await resolveIdentityAccess(
    user.clerkUserId,
    normalizeProvisionedEmail(user.email),
  );
  const outcome = aliasLoginAccessOutcome({
    userRole: user.role,
    access: accessDecision.access,
    conflict: accessDecision.conflict,
  });
  if (outcome.outcome === "deny") {
    const reason =
      outcome.code === "PORTAL_ACCESS_CONFIGURATION_ERROR"
        ? "conflicting_email_provisioning"
        : outcome.code === "ROLE_PROVISIONING_MISMATCH"
          ? "role_provisioning_mismatch"
          : "identity_not_provisioned";
    await db.insert(auditLogsTable).values({
      actorUserId: user.id,
      action: "access.denied",
      entityType: "portal",
      entityId: req.path,
      metadata: { method: req.method, reason },
    });
    if (outcome.code === "PORTAL_ACCESS_CONFIGURATION_ERROR") {
      res.status(503).json({
        code: "PORTAL_ACCESS_CONFIGURATION_ERROR",
        error: "Portal access configuration is invalid; contact an administrator",
      });
      return;
    }
    if (outcome.code === "ROLE_PROVISIONING_MISMATCH") {
      res.status(403).json({
        code: "ROLE_PROVISIONING_MISMATCH",
        error:
          "Portal role provisioning is out of sync; contact an administrator",
      });
      return;
    }
    res.status(403).json({
      code: "IDENTITY_NOT_PROVISIONED",
      error: "Portal access has not been provisioned for this account",
    });
    return;
  }
  const sessionRole = aliasSessionRole({
    userRole: user.role,
    accessRole: accessDecision.access?.role ?? null,
  });
  if (sessionRole !== user.role) {
    res.status(403).json({
      code: "ROLE_PROVISIONING_MISMATCH",
      error:
        "Portal role provisioning is out of sync; contact an administrator",
    });
    return;
  }
  await acceptLoginAlias(req, { ...user, role: sessionRole }, next);
}

async function acceptLoginAlias(
  req: AuthedRequest,
  user: AppUser,
  next: () => void,
): Promise<void> {
  const auth = getAuth(req);
  const clerkSessionId =
    auth.sessionId ?? claimString(auth.sessionClaims, "sid");
  const inserted = clerkSessionId
    ? await db
        .insert(loginActivityTable)
        .values({ userId: user.id, clerkSessionId })
        .onConflictDoNothing({ target: loginActivityTable.clerkSessionId })
        .returning({ id: loginActivityTable.id })
    : [];
  if (inserted.length > 0) {
    await db.insert(auditLogsTable).values({
      actorUserId: user.id,
      action: "access.login_alias",
      entityType: "portal_login_alias",
      entityId: user.id,
      metadata: { method: req.method, code: "LOGIN_ALIAS" },
    });
  }
  req.appUser = user;
  next();
}

async function requireAppUser(
  req: AuthedRequest,
  res: Response,
  next: () => void,
): Promise<void> {
  const auth = getAuth(req);
  const clerkUserId =
    claimString(auth.sessionClaims, "userId") ?? auth.userId ?? undefined;
  if (!clerkUserId) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  try {
    const aliased = await establishedAliasUser(clerkUserId);
    if (aliased) {
      await finishAliasLogin(req, res, aliased, next);
      return;
    }
  } catch (error) {
    if (!missingLoginAliasRelation(error)) throw error;
  }
  if (isRetiredXavierClerkUserId(clerkUserId)) {
    res.status(403).json({
      code: "IDENTITY_NOT_PROVISIONED",
      error: "Portal access has not been provisioned for this account",
    });
    return;
  }

  let [appUser] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.clerkUserId, clerkUserId))
    .limit(1);
  const initialAccess = await resolveIdentityAccess(clerkUserId);
  let configured = initialAccess.access;
  let configurationConflict = initialAccess.conflict;
  let identity: { email?: string; displayName?: string } | undefined;
  if (!configured && !configurationConflict) {
    try {
      identity = await clerkIdentity(auth, clerkUserId, appUser, true);
      const emailAccess = await resolveIdentityAccess(
        clerkUserId,
        identity.email ? normalizeProvisionedEmail(identity.email) : undefined,
      );
      configured = emailAccess.access;
      configurationConflict = emailAccess.conflict;
    } catch {
      res.status(502).json({
        code: "IDENTITY_LOOKUP_FAILED",
        error: "The signed-in account could not be verified right now.",
      });
      return;
    }
  }
  if (configurationConflict) {
    if (appUser) {
      await db.insert(auditLogsTable).values({
        actorUserId: appUser.id,
        action: "access.denied",
        entityType: "portal",
        entityId: req.path,
        metadata: {
          method: req.method,
          reason: "conflicting_email_provisioning",
        },
      });
    }
    req.log?.error(
      {
        clerkUserId,
        email: identity?.email
          ? normalizeProvisionedEmail(identity.email)
          : undefined,
      },
      "Conflicting portal email provisioning",
    );
    res.status(503).json({
      code: "PORTAL_ACCESS_CONFIGURATION_ERROR",
      error: "Portal access configuration is invalid; contact an administrator",
    });
    return;
  }
  const aliasEmail = identity?.email
    ? normalizeProvisionedEmail(identity.email)
    : undefined;
  if (!appUser && aliasEmail) {
    try {
      const linked = await attachVerifiedEmailAlias({
        clerkUserId,
        email: aliasEmail,
      });
      if (linked) {
        await finishAliasLogin(req, res, linked, next);
        return;
      }
    } catch (error) {
      if (!missingLoginAliasRelation(error)) throw error;
    }
  }
  if (!configured && isNikaTemporaryViewEmail(aliasEmail)) {
    const [nikaUser] = await db
      .select()
      .from(usersTable)
      .where(sql`lower(${usersTable.email}) = ${NIKA_CONSULTING_EMAIL}`)
      .limit(1);
    const [nikaGrant] = nikaUser
      ? await db
          .select({
            active: portalAccessGrantsTable.active,
            revokedAt: portalAccessGrantsTable.revokedAt,
          })
          .from(portalAccessGrantsTable)
          .where(sql`lower(${portalAccessGrantsTable.email}) = ${NIKA_CONSULTING_EMAIL}`)
          .limit(1)
      : [];
    const aliasDecision = nikaTemporaryViewDecision({
      email: aliasEmail,
      envRoleCategories: envRoleCategoriesForIdentity(clerkUserId, aliasEmail),
      signedInUserRole: appUser?.role ?? null,
      nikaUser: nikaUser ? { id: nikaUser.id, role: nikaUser.role } : null,
      nikaGrantActive: Boolean(
        nikaGrant && nikaGrant.active !== false && nikaGrant.revokedAt == null,
      ),
    });
    if (aliasDecision.action === "view" && nikaUser) {
      // View Nika's existing tutor user. Do not write her email, Clerk id,
      // grant, role, login activity, or Google Calendar connection.
      req.temporaryTutorAlias = aliasEmail;
      const readOnly = temporaryTutorViewAllowsMethod(req.method);
      await db.insert(auditLogsTable).values({
        actorUserId: null,
        action: readOnly ? "access.temporary_tutor_view" : "access.denied",
        entityType: "temporary_tutor_view",
        entityId: nikaUser.id,
        metadata: {
          aliasEmail,
          method: req.method,
          code: "TEMPORARY_TUTOR_VIEW",
        },
      });
      if (!readOnly) {
        res.status(403).json({
          code: "TEMPORARY_TUTOR_VIEW",
          error:
            "This temporary login can view the tutor portal but cannot change it.",
        });
        return;
      }
      req.appUser = nikaUser;
      next();
      return;
    }
  }
  if (!configured) {
    if (appUser) {
      await db.insert(auditLogsTable).values({
        actorUserId: appUser.id,
        action: "access.denied",
        entityType: "portal",
        entityId: req.path,
        metadata: { method: req.method, reason: "identity_not_provisioned" },
      });
    }
    res.status(403).json({
      code: "IDENTITY_NOT_PROVISIONED",
      error: "Portal access has not been provisioned for this account",
    });
    return;
  }
  if (!appUser && !identity) {
    try {
      identity = await clerkIdentity(auth, clerkUserId, undefined, true);
    } catch {
      res.status(502).json({
        code: "IDENTITY_LOOKUP_FAILED",
        error: "The signed-in account could not be verified right now.",
      });
      return;
    }
  }
  const needsVerifiedTutorEmail =
    Boolean(appUser) &&
    appUser!.role === "tutor" &&
    (appUser!.email.endsWith("@users.accepted.local") ||
      !claimString(auth.sessionClaims, "email"));
  if (
    !identity &&
    (!appUser ||
      needsVerifiedTutorEmail ||
      !claimString(auth.sessionClaims, "email"))
  ) {
    try {
      identity = await clerkIdentity(auth, clerkUserId, appUser, true);
    } catch {
      res.status(502).json({
        code: "IDENTITY_LOOKUP_FAILED",
        error: "The signed-in account could not be verified right now.",
      });
      return;
    }
  }
  if (!appUser) {
    const email =
      (identity?.email
        ? normalizeProvisionedEmail(identity.email)
        : undefined) ??
      `${clerkUserId.replace(/[^a-zA-Z0-9_-]/g, "")}@users.accepted.local`;
    const displayName = provisionedDisplayName(identity?.displayName, email);
    const [existingUser] = await db
      .select()
      .from(usersTable)
      .where(sql`lower(${usersTable.email}) = ${email}`)
      .limit(1);
    if (existingUser) {
      [appUser] = await db
        .update(usersTable)
        .set({
          clerkUserId,
          ...(keepProvisionedPlaceholderDisplayName(existingUser.displayName)
            ? {}
            : { displayName }),
          role: configured.role,
          updatedAt: new Date(),
        })
        .where(eq(usersTable.id, existingUser.id))
        .returning();
    } else {
      [appUser] = await db
        .insert(usersTable)
        .values({
          clerkUserId,
          email,
          displayName,
          role: configured.role,
        })
        .returning();
    }
    await db.insert(auditLogsTable).values({
      actorUserId: appUser.id,
      action: "access.provisioned",
      entityType: "user",
      entityId: appUser.id,
      metadata: { role: configured.role, subject: configured.subject },
    });
  } else if (
    identity?.email &&
    appUser.email !== normalizeProvisionedEmail(identity.email)
  ) {
    [appUser] = await db
      .update(usersTable)
      .set({
        email: normalizeProvisionedEmail(identity.email),
        ...(identity.displayName && isPlaceholderDisplayName(appUser.displayName)
          ? { displayName: identity.displayName }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, appUser.id))
      .returning();
  } else if (isPlaceholderDisplayName(appUser.displayName)) {
    const claimsName =
      claimString(auth.sessionClaims, "name") ??
      claimString(auth.sessionClaims, "firstName");
    const nextName = resolveDisplayName(
      appUser.displayName,
      identity?.displayName ?? claimsName,
      identity?.email ?? appUser.email,
    );
    if (nextName !== appUser.displayName) {
      [appUser] = await db
        .update(usersTable)
        .set({
          displayName: nextName,
          updatedAt: new Date(),
        })
        .where(eq(usersTable.id, appUser.id))
        .returning();
    }
  }
  if (appUser.role !== configured.role) {
    await db.insert(auditLogsTable).values({
      actorUserId: appUser.id,
      action: "access.denied",
      entityType: "portal",
      entityId: req.path,
      metadata: { method: req.method, reason: "role_provisioning_mismatch" },
    });
    res.status(403).json({
      code: "ROLE_PROVISIONING_MISMATCH",
      error:
        "Portal role provisioning is out of sync; contact an administrator",
    });
    return;
  }
  await syncConfiguredAccess(appUser, configured);
  if (
    configured.role === "tutor" ||
    configured.role === "student" ||
    configured.role === "viewer"
  ) {
    const grantEmail = normalizeProvisionedEmail(appUser.email);
    await db
      .update(portalAccessGrantsTable)
      .set({
        clerkUserId,
        userId: appUser.id,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(portalAccessGrantsTable.active, true),
          eq(portalAccessGrantsTable.email, grantEmail),
          or(
            isNull(portalAccessGrantsTable.clerkUserId),
            eq(portalAccessGrantsTable.clerkUserId, clerkUserId),
            eq(
              portalAccessGrantsTable.clerkUserId,
              pendingClerkUserId(grantEmail),
            ),
          ),
        ),
      );
  }
  const clerkSessionId =
    auth.sessionId ?? claimString(auth.sessionClaims, "sid");
  await recordSuccessfulLogin(appUser.id, clerkSessionId);
  req.appUser = appUser;
  next();
}

function ensureRole(
  roles: AppUser["role"][],
): (req: AuthedRequest, res: Response, next: () => void) => void {
  return requireAppRole(roles);
}

async function visibleCourseIds(user: AppUser): Promise<string[]> {
  if (user.role === "administrator") {
    return (await db.select({ id: coursesTable.id }).from(coursesTable)).map(
      (row) => row.id,
    );
  }
  if (user.role === "viewer") {
    return (
      await db
        .select({ id: courseMembershipsTable.courseId })
        .from(viewerLinksTable)
        .innerJoin(
          courseMembershipsTable,
          eq(courseMembershipsTable.userId, viewerLinksTable.studentUserId),
        )
        .where(
          and(
            eq(viewerLinksTable.viewerUserId, user.id),
            eq(viewerLinksTable.active, true),
            eq(courseMembershipsTable.membershipRole, "student"),
          ),
        )
    ).map((row) => row.id);
  }
  return (
    await db
      .select({ id: courseMembershipsTable.courseId })
      .from(courseMembershipsTable)
      .where(
        and(
          eq(courseMembershipsTable.userId, user.id),
          eq(courseMembershipsTable.membershipRole, user.role),
        ),
      )
  ).map((row) => row.id);
}

async function canAccessCourse(
  user: AppUser,
  courseId: string,
  subject?: string,
): Promise<boolean> {
  if (user.role === "administrator") return true;
  if (user.role === "viewer") {
    const [link] = await db
      .select({ id: viewerLinksTable.id })
      .from(viewerLinksTable)
      .innerJoin(
        courseMembershipsTable,
        and(
          eq(courseMembershipsTable.userId, viewerLinksTable.studentUserId),
          eq(courseMembershipsTable.courseId, courseId),
          eq(courseMembershipsTable.membershipRole, "student"),
        ),
      )
      .where(
        and(
          eq(viewerLinksTable.viewerUserId, user.id),
          eq(viewerLinksTable.active, true),
        ),
      )
      .limit(1);
    return Boolean(link);
  }
  const [membership] = await db
    .select()
    .from(courseMembershipsTable)
    .where(
      and(
        eq(courseMembershipsTable.courseId, courseId),
        eq(courseMembershipsTable.userId, user.id),
        eq(courseMembershipsTable.membershipRole, user.role),
      ),
    )
    .limit(1);
  if (!membership) return false;
  return (
    !subject ||
    membership.subject === "all" ||
    subjectFamily(membership.subject) === subjectFamily(subject)
  );
}

async function dataSubjectUserId(user: AppUser): Promise<string> {
  if (user.role !== "viewer") return user.id;
  return (await mirroredStudentIdForViewer(user.id)) ?? user.id;
}

async function dataSubjectEmail(
  user: AppUser,
  subjectUserId: string,
): Promise<string> {
  if (subjectUserId === user.id) return user.email;
  const [subject] = await db
    .select({ email: usersTable.email })
    .from(usersTable)
    .where(eq(usersTable.id, subjectUserId))
    .limit(1);
  return subject?.email ?? user.email;
}

async function courseSubjectForUser(
  user: AppUser,
  courseId: string,
): Promise<string> {
  if (user.role === "administrator") return "all";
  const [membership] = await db
    .select({ subject: courseMembershipsTable.subject })
    .from(courseMembershipsTable)
    .where(
      and(
        eq(courseMembershipsTable.courseId, courseId),
        eq(courseMembershipsTable.userId, user.id),
        eq(courseMembershipsTable.membershipRole, user.role),
      ),
    )
    .limit(1);
  return membership?.subject ?? "";
}

async function canAccessStudent(
  user: AppUser,
  courseId: string,
  studentUserId: string,
  subject?: string,
): Promise<boolean> {
  if (user.role === "administrator") return true;
  if (user.role === "student") return user.id === studentUserId;
  const conditions = [
    eq(tutorAssignmentsTable.courseId, courseId),
    eq(tutorAssignmentsTable.tutorUserId, user.id),
    eq(tutorAssignmentsTable.studentUserId, studentUserId),
  ];
  if (subject) {
    conditions.push(
      sql`(
        lower(${tutorAssignmentsTable.subject}) = 'all'
        OR lower(${tutorAssignmentsTable.subject}) LIKE ${subjectFamily(subject) + "%"}
      )`,
    );
  }
  const [assignment] = await db
    .select({ id: tutorAssignmentsTable.id })
    .from(tutorAssignmentsTable)
    .where(and(...conditions))
    .limit(1);
  return Boolean(assignment);
}

async function canReviewStudentAssignment(
  user: AppUser,
  assignment: {
    courseId: string;
    subject: string;
    sessionId: string | null;
    assignedStudentUserId: string | null;
    assignedTutorUserId: string | null;
  },
  studentUserId: string,
): Promise<boolean> {
  if (await canAccessStudent(user, assignment.courseId, studentUserId, assignment.subject)) {
    return true;
  }
  return (
    user.role === "tutor" &&
    tutorOwnsStandaloneQuiz({
      tutorUserId: user.id,
      studentUserId,
      assignment,
    })
  );
}

async function canAccessSession(
  user: AppUser,
  session: typeof sessionsTable.$inferSelect,
): Promise<boolean> {
  return canViewSession(user, session);
}

async function studentCanAccessListedAssignment(
  user: AppUser,
  assignment: Pick<
    typeof assignmentsTable.$inferSelect,
    "sessionId" | "title" | "assignedStudentUserId"
  >,
): Promise<boolean> {
  const subjectUserId = await dataSubjectUserId(user);
  const subjectEmail = await dataSubjectEmail(user, subjectUserId);
  if (!assignment.sessionId) {
    return studentCanListAssignment({
      role: user.role,
      studentUserId: subjectUserId,
      studentEmail: subjectEmail,
      sessionClientUserId: null,
      assignmentTitle: assignment.title,
      assignedStudentUserId: assignment.assignedStudentUserId,
    });
  }
  const [session] = await db
    .select({
      clientUserId: sessionsTable.clientUserId,
      title: sessionsTable.title,
    })
    .from(sessionsTable)
    .where(eq(sessionsTable.id, assignment.sessionId))
    .limit(1);
  return studentCanListAssignment({
    role: user.role,
    studentUserId: subjectUserId,
    studentEmail: subjectEmail,
    sessionClientUserId: session?.clientUserId ?? null,
    sessionTitle: session?.title ?? null,
    assignmentTitle: assignment.title,
  });
}

function libraryAssetResponse(
  asset: typeof curriculumLibraryAssetsTable.$inferSelect,
) {
  return {
    id: asset.id,
    title: asset.title,
    kind: isLibraryAssetKind(asset.kind) ? asset.kind : ("resource" as const),
    description: asset.description,
    resourceUrl: asset.resourceUrl,
    body: asset.body,
    createdAt: asset.createdAt,
  };
}

async function studentShape(studentUserId: string) {
  const [student] = await db
    .select({ id: usersTable.id, name: usersTable.displayName })
    .from(usersTable)
    .where(eq(usersTable.id, studentUserId))
    .limit(1);
  return student ?? null;
}

async function canonicalSessionTitleForPeople(
  clientUserId: string | null | undefined,
  subject: string,
  tutorUserId: string | null | undefined,
): Promise<string> {
  const ids = [clientUserId, tutorUserId].filter(
    (id): id is string => Boolean(id),
  );
  const people =
    ids.length > 0
      ? await db
          .select({ id: usersTable.id, name: usersTable.displayName })
          .from(usersTable)
          .where(inArray(usersTable.id, ids))
      : [];
  const names = new Map(people.map((person) => [person.id, person.name]));
  return sessionTitle(
    clientUserId ? names.get(clientUserId) : null,
    subject,
    tutorUserId ? names.get(tutorUserId) : null,
  );
}

async function canonicalSessionTitleForSession(session: {
  clientUserId: string | null;
  tutorUserId: string | null;
  subject: string;
}): Promise<string> {
  return canonicalSessionTitleForPeople(
    session.clientUserId,
    session.subject,
    session.tutorUserId,
  );
}

async function sessionStudentShape(session: {
  clientUserId: string | null;
  dateTime: Date;
  subject: string;
}) {
  const linkedStudent = session.clientUserId
    ? await studentShape(session.clientUserId)
    : null;
  return (
    linkedStudent ??
    (isTaitoFallSession(session) ? { name: TAITO_STUDENT_DISPLAY_NAME } : null)
  );
}

function tutorShape(user: AppUser | null) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.displayName,
    specialty: user.role === "tutor" ? "Assigned tutor" : "Program administrator",
    avatarUrl: null,
  };
}

async function sessionTutorShape(session: {
  tutorUserId: string | null;
  dateTime: Date;
  title?: string | null;
}) {
  const scheduled = isXavierSatCapabilitySession(session)
    ? undefined
    : TAITO_FALL_2026_SESSIONS.find(
        (candidate) =>
          candidate.dateKey === session.dateTime.toISOString().slice(0, 10),
      );
  if (scheduled) {
    const [profile] = await db
      .select({
        id: tutorProfilesTable.id,
        userId: tutorProfilesTable.userId,
        name: tutorProfilesTable.name,
        title: tutorProfilesTable.title,
        photoUrl: tutorProfilesTable.photoUrl,
      })
      .from(tutorProfilesTable)
      .where(eq(tutorProfilesTable.email, scheduled.tutorEmail))
      .limit(1);
    if (profile) {
      return {
        id: profile.userId ?? profile.id,
        name: profile.name,
        specialty: profile.userId ? "Assigned tutor" : profile.title,
        avatarUrl: profile.photoUrl,
      };
    }
  }
  if (!session.tutorUserId) return null;
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, session.tutorUserId))
    .limit(1);
  return tutorShape(user ?? null);
}

async function courseShape(courseId: string, user?: AppUser) {
  const [course] = await db
    .select()
    .from(coursesTable)
    .where(eq(coursesTable.id, courseId))
    .limit(1);
  if (!course) return null;
  const courseSessions = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.courseId, course.id));
  const sessionsForUser = (
    user
      ? await visibleSessionsForUser(user, course.id)
      : courseSessions
  ).filter(
    (session) =>
      !user ||
      !hidesCancelledSessions(user.role) ||
      isStudentCurriculumSession(session),
  );
  const tutorMemberships =
    user?.role === "student" || user?.role === "viewer" || user?.role === "tutor"
      ? await courseForTutorAssignments(
          course.id,
          user,
          user.role === "viewer" ? await dataSubjectUserId(user) : undefined,
        )
      : await db
          .select({ user: usersTable, subject: courseMembershipsTable.subject })
          .from(courseMembershipsTable)
          .innerJoin(usersTable, eq(usersTable.id, courseMembershipsTable.userId))
          .where(
            and(
              eq(courseMembershipsTable.courseId, course.id),
              eq(courseMembershipsTable.membershipRole, "tutor"),
            ),
          );
  return {
    id: course.id,
    title: course.title,
    subject: course.subject,
    term: course.term,
    status: course.status,
    sessionCount: sessionsForUser.length,
    completedSessionCount: sessionsForUser.filter((s) => s.status === "completed")
      .length,
    tutors: tutorMemberships
      .filter(({ user: tutor }) => tutor.role === "tutor")
      // Clients do not see Victoria on their tutor card while she is switched off.
      .filter(
        ({ user: tutor }) =>
          !(user?.role === "student" || user?.role === "viewer") ||
          !victoriaBookingRefused({ userId: tutor.id, email: tutor.email, name: tutor.displayName }),
      )
      .map(({ user: tutor, subject }) => {
        const shape = tutorShape(tutor)!;
        const family = subjectFamily(subject ?? "");
        return {
          ...shape,
          specialty:
            family === "ielts" ? "English" : family === "sat" ? "SAT" : shape.specialty,
        };
      }),
  };
}

async function timerSummary(attemptId: string) {
  const events = await db
    .select()
    .from(timerEventsTable)
    .where(eq(timerEventsTable.attemptId, attemptId))
    .orderBy(asc(timerEventsTable.at));
  const summary = summarizeAttemptTimer(events, new Date());
  return {
    ...summary,
    timerEvents: events.map((event) => ({ type: event.type, at: event.at })),
  };
}

async function persistCurrentQuestionIndex(
  attemptId: string,
  index: unknown,
): Promise<void> {
  if (typeof index !== "number" || !Number.isFinite(index)) return;
  await db
    .update(attemptsTable)
    .set({ currentQuestionIndex: normalizeQuestionIndex(index) })
    .where(eq(attemptsTable.id, attemptId));
}

async function michelleQuizMathRepairEnabled(input: {
  assignmentTitle?: string | null;
  sessionId?: string | null;
  sessionTitle?: string | null;
  clientEmail?: string | null;
  clientName?: string | null;
}): Promise<QuizMathRepairScope> {
  const direct = quizMathRepairScope({
    clientEmail: input.clientEmail,
    clientName: input.clientName,
    sessionTitle: input.sessionTitle,
    assignmentTitle: input.assignmentTitle,
  });
  if (direct !== "off" || !input.sessionId) return direct;
  const [row] = await db
    .select({
      title: sessionsTable.title,
      email: usersTable.email,
      displayName: usersTable.displayName,
    })
    .from(sessionsTable)
    .leftJoin(usersTable, eq(usersTable.id, sessionsTable.clientUserId))
    .where(eq(sessionsTable.id, input.sessionId))
    .limit(1);
  if (!row) return "off";
  return quizMathRepairScope({
    clientEmail: row.email,
    clientName: row.displayName,
    sessionTitle: row.title,
    assignmentTitle: input.assignmentTitle,
  });
}

async function attemptResultForViewer(
  attempt: { id: string; status: string },
  viewerRole?: string,
) {
  if (attempt.status !== "submitted" && attempt.status !== "expired") return null;
  const stored = await storedAttemptResult(attempt.id);
  if (!stored || !viewerRole) return stored;
  return {
    ...stored,
    studentName: studentNameForRole(viewerRole, stored.studentName),
  };
}

async function attemptShape(attemptId: string, viewerRole?: string) {
  const [record] = await db
    .select({
      attempt: attemptsTable,
      timeLimitMinutes: assignmentsTable.timeLimitMinutes,
      softTimeLimit: assignmentsTable.softTimeLimit,
      deliveryPhase: assignmentsTable.deliveryPhase,
      assignmentTitle: assignmentsTable.title,
      sessionId: assignmentsTable.sessionId,
    })
    .from(attemptsTable)
    .innerJoin(assignmentsTable, eq(assignmentsTable.id, attemptsTable.assignmentId))
    .where(eq(attemptsTable.id, attemptId))
    .limit(1);
  if (!record) return null;
  const attempt = record.attempt;
  const repairStackedMath = await michelleQuizMathRepairEnabled({
    assignmentTitle: record.assignmentTitle,
    sessionId: record.sessionId,
  });
  const timing = await timerSummary(attempt.id);
  const saved = await db
    .select()
    .from(responsesTable)
    .where(eq(responsesTable.attemptId, attempt.id));
  const revealedIds = saved
    .filter((response) => isResponseRevealed(response.correct))
    .map((response) => response.questionId);
  const revealedQuestions =
    revealedIds.length > 0
      ? await db
          .select({
            id: questionsTable.id,
            correctAnswer: questionsTable.correctAnswer,
            explanation: questionsTable.explanation,
            tags: questionsTable.tags,
          })
          .from(questionsTable)
          .where(inArray(questionsTable.id, revealedIds))
      : [];
  const questionById = new Map(revealedQuestions.map((question) => [question.id, question]));
  return {
    id: attempt.id,
    assignmentId: attempt.assignmentId,
    status: attempt.status,
    startedAt: attempt.startedAt,
    ...timing,
    remainingSeconds: inSessionDeliverySkipsTimeLimit(record.deliveryPhase)
      ? Math.max(Number(record.timeLimitMinutes), 1) * 60
      : record.softTimeLimit
        ? softRemainingAttemptSeconds(Number(record.timeLimitMinutes), timing.activeSeconds)
        : remainingAttemptSeconds(record.timeLimitMinutes, timing.activeSeconds),
    softTimeLimit: record.softTimeLimit === true,
    currentQuestionIndex: normalizeQuestionIndex(attempt.currentQuestionIndex),
    result: await attemptResultForViewer(attempt, viewerRole),
    responses: saved.map((response) => {
      const question = questionById.get(response.questionId);
      return attemptResponseFeedbackShape({
        questionId: response.questionId,
        prediction: response.prediction,
        predictionLocked: response.predictionLocked,
        finalAnswer: response.finalAnswer,
        flagged: response.flagged,
        eliminatedChoiceIds: normalizeEliminatedChoiceIds(response.eliminatedChoiceIds),
        savedAt: response.savedAt,
        feedback: studentVisibleQuestionFeedback({
          deliveryPhase: record.deliveryPhase,
          revealed: isResponseRevealed(response.correct),
          storedCorrect: response.correct,
          studentAnswer: response.finalAnswer,
          correctAnswer: question?.correctAnswer,
          explanation: repairMichelleQuizMathText(
            question?.explanation,
            repairStackedMath,
            "explanation",
            bankSourceKeyFromTags(question?.tags),
          ),
        }),
      });
    }),
  };
}

async function canAccessAttempt(user: AppUser, attemptId: string) {
  if (!isUuidAttemptId(attemptId)) return null;
  const [record] = await db
    .select({
      attempt: attemptsTable,
      courseId: assignmentsTable.courseId,
      subject: assignmentsTable.subject,
      sessionId: assignmentsTable.sessionId,
      assignedStudentUserId: assignmentsTable.assignedStudentUserId,
      assignedTutorUserId: assignmentsTable.assignedTutorUserId,
    })
    .from(attemptsTable)
    .innerJoin(
      assignmentsTable,
      eq(assignmentsTable.id, attemptsTable.assignmentId),
    )
    .where(eq(attemptsTable.id, attemptId));
  if (!record) return null;
  if (user.role === "student") {
    return record.attempt.userId === user.id ? record : null;
  }
  if (user.role === "viewer") {
    const subjectUserId = await dataSubjectUserId(user);
    return record.attempt.userId === subjectUserId ? record : null;
  }
  if (!(await canAccessCourse(user, record.courseId, record.subject))) return null;
  if (
    user.role === "tutor" &&
    !(await canReviewStudentAssignment(
      user,
      {
        courseId: record.courseId,
        subject: record.subject,
        sessionId: record.sessionId,
        assignedStudentUserId: record.assignedStudentUserId,
        assignedTutorUserId: record.assignedTutorUserId,
      },
      record.attempt.userId,
    ))
  ) {
    return null;
  }
  return record;
}

async function enforceTimeLimit(attemptId: string) {
  const [record] = await db
    .select({
      attempt: attemptsTable,
      timeLimitMinutes: assignmentsTable.timeLimitMinutes,
      softTimeLimit: assignmentsTable.softTimeLimit,
      deliveryPhase: assignmentsTable.deliveryPhase,
    })
    .from(attemptsTable)
    .innerJoin(
      assignmentsTable,
      eq(assignmentsTable.id, attemptsTable.assignmentId),
    )
    .where(eq(attemptsTable.id, attemptId));
  if (!record || record.attempt.status === "submitted") return record?.attempt;
  const timing = await timerSummary(attemptId);
  if (
    serverTimeLimitReached({
      deliveryPhase: record.deliveryPhase,
      timeLimitMinutes: Number(record.timeLimitMinutes),
      activeSeconds: timing.activeSeconds,
      softTimeLimit: record.softTimeLimit === true,
    })
  ) {
    const [expired] = await db
      .update(attemptsTable)
      .set({ status: "expired" })
      .where(eq(attemptsTable.id, attemptId))
      .returning();
    return expired;
  }
  return record.attempt;
}

type AttemptAnalysisPayload = AttemptAnalysis;

type AttemptResultPayload = {
  attemptId: string;
  assignmentId: string;
  assignmentTitle: string;
  studentUserId: string;
  studentName: string;
  sessionId: string | null;
  sessionDateTime: Date | null;
  status: "submitted" | "expired";
  submittedAt: Date | null;
  score: number;
  correctCount: number;
  totalCount: number;
  activeSeconds: number;
  pausedSeconds: number;
  breakdown: Array<{
    skill: string;
    correct: number;
    total: number;
    accuracy: number;
  }>;
  items: Array<{
    questionId: string;
    correct: boolean;
    prediction: string | null;
    finalAnswer: string | null;
    correctAnswer: string;
    explanation: string;
    skill: string;
    questionType: string;
    difficulty: string;
    timeSpentSeconds: number;
    flagged: boolean;
    prompt: string;
    stimulus: string | null;
    choices: Array<{ id: string; label: string; text: string }>;
    domain?: string | null;
    subject?: string | null;
  }>;
  analysis: AttemptAnalysisPayload;
  studentFeedback: string;
  homeworkKind?: "diagnostic" | "routine" | null;
  scoreReporting?: "none" | "estimated_diagnostic";
  estimatedSatScore?: {
    total: number | null;
    rangeLow: number | null;
    rangeHigh: number | null;
    readingWriting: number | null;
    math: number | null;
    label: string;
    methodology: string;
  } | null;
};

async function storedAttemptResult(
  attemptId: string,
  includeTutorFields = false,
) {
  const [attempt] = await db
    .select({
      result: attemptsTable.result,
      tutorNotes: attemptsTable.tutorNotes,
      reviewStatus: attemptsTable.reviewStatus,
      assignmentId: assignmentsTable.id,
      assignmentTitle: assignmentsTable.title,
      studentUserId: usersTable.id,
      studentName: usersTable.displayName,
      studentEmail: usersTable.email,
      sessionId: sessionsTable.id,
      sessionTitle: sessionsTable.title,
      sessionDateTime: sessionsTable.dateTime,
    })
    .from(attemptsTable)
    .innerJoin(assignmentsTable, eq(assignmentsTable.id, attemptsTable.assignmentId))
    .innerJoin(usersTable, eq(usersTable.id, attemptsTable.userId))
    .leftJoin(sessionsTable, eq(sessionsTable.id, assignmentsTable.sessionId))
    .where(eq(attemptsTable.id, attemptId))
    .limit(1);
  if (!attempt?.result) return null;
  const display = withDisplaySkills(attempt.result as AttemptResultPayload, attempt.assignmentTitle);
  const repairStackedMath = quizMathRepairScope({
    clientEmail: attempt.studentEmail,
    clientName: attempt.studentName,
    sessionTitle: attempt.sessionTitle,
    assignmentTitle: attempt.assignmentTitle,
  });
  const questionIds = [
    ...new Set(
      display.items.map((item) => item.questionId).filter((id) => UUID_PATTERN.test(id)),
    ),
  ];
  const tagRows =
    questionIds.length === 0
      ? []
      : await db
          .select({ id: questionsTable.id, tags: questionsTable.tags })
          .from(questionsTable)
          .where(inArray(questionsTable.id, questionIds));
  const sourceKeyByQuestion = new Map(
    tagRows.map((row) => [row.id, bankSourceKeyFromTags(row.tags)]),
  );
  return {
    ...display,
    items: repairMichelleAttemptResultItems(
      display.items,
      repairStackedMath,
      (item) => sourceKeyByQuestion.get(item.questionId) ?? null,
    ),
    assignmentId: attempt.assignmentId,
    assignmentTitle: includeTutorFields
      ? attempt.assignmentTitle
      : studentFacingAssignmentTitle(attempt.assignmentTitle),
    studentUserId: attempt.studentUserId,
    studentName: attempt.studentName,
    sessionId: attempt.sessionId,
    sessionDateTime: attempt.sessionDateTime,
    ...(includeTutorFields
      ? {
          tutorNotes: attempt.tutorNotes,
          reviewStatus: attempt.reviewStatus,
        }
      : {}),
  };
}

function withDisplaySkills(
  result: AttemptResultPayload,
  assignmentTitle?: string | null,
): AttemptResultPayload {
  const items = result.items.map((item) => ({
    ...item,
    skill: skillLabelForBank({
      skill: item.skill,
      domain: item.domain,
      subject: item.subject,
    }),
  }));
  const breakdown = skillBreakdownFromItems(items);
  const title = assignmentTitle ?? result.assignmentTitle;
  const nonSat = isNonSatQuiz({ assignmentTitle: title, items });
  const scoreReporting = quizScoreReporting({
    assignmentTitle: title,
    homeworkKind: result.homeworkKind ?? null,
    items,
  });
  const analysis = deterministicAnalysis(
    breakdown,
    items,
    result.score,
    title,
    result.homeworkKind ?? null,
  );
  return {
    ...result,
    items,
    breakdown,
    analysis,
    studentFeedback: buildStudentWrittenFeedback({
      score: result.score,
      correctCount: result.correctCount,
      totalCount: result.totalCount,
      assignmentTitle: title,
      homeworkKind: result.homeworkKind ?? null,
      items: items.filter((item) => !item.flagged),
    }),
    ...(nonSat
      ? {
          scoreReporting: "none" as const,
          estimatedSatScore: null,
        }
      : scoreReporting === "estimated_diagnostic"
        ? { scoreReporting }
        : {}),
  };
}

function deterministicAnalysis(
  breakdown: AttemptResultPayload["breakdown"],
  items: Array<
    AttemptResultPayload["items"][number] & {
      domain?: string | null;
      subject?: string | null;
    }
  >,
  score: number,
  assignmentTitle?: string | null,
  homeworkKind?: "diagnostic" | "routine" | null,
): AttemptAnalysisPayload {
  return buildAttemptAnalysis(
    breakdown,
    items.map((item) => ({
      correct: item.correct,
      skill: item.skill,
      finalAnswer: item.finalAnswer,
      domain: item.domain ?? null,
      subject: item.subject ?? attemptSubjectFromAssignment(assignmentTitle),
      prompt: item.prompt ?? null,
    })),
    score,
    { assignmentTitle, homeworkKind },
  );
}

function attemptSubjectFromAssignment(title?: string | null): string {
  if (/math/i.test(title ?? "")) return "SAT Math";
  return "SAT Reading & Writing";
}

async function finalizeAttemptResult(
  attemptId: string,
  status: "submitted" | "expired",
  options?: { prepareCurriculum?: boolean },
): Promise<AttemptResultPayload | null> {
  const [attempt] = await db
    .select({
      attempt: attemptsTable,
      assignment: assignmentsTable,
      student: usersTable,
      session: sessionsTable,
    })
    .from(attemptsTable)
    .innerJoin(assignmentsTable, eq(assignmentsTable.id, attemptsTable.assignmentId))
    .innerJoin(usersTable, eq(usersTable.id, attemptsTable.userId))
    .leftJoin(sessionsTable, eq(sessionsTable.id, assignmentsTable.sessionId))
    .where(eq(attemptsTable.id, attemptId))
    .limit(1);
  if (!attempt) return null;
  if (attempt.attempt.result) {
    return {
      ...withDisplaySkills(attempt.attempt.result as AttemptResultPayload, attempt.assignment.title),
      assignmentId: attempt.assignment.id,
      assignmentTitle: attempt.assignment.title,
      studentUserId: attempt.student.id,
      studentName: attempt.student.displayName,
      sessionId: attempt.session?.id ?? null,
      sessionDateTime: attempt.session?.dateTime ?? null,
    };
  }
  const existingResponses = await db
    .select({ finalAnswer: responsesTable.finalAnswer })
    .from(responsesTable)
    .where(eq(responsesTable.attemptId, attempt.attempt.id));
  if (!canFinalizeAttemptResult(countRecordedAnswers(existingResponses))) {
    return null;
  }

  const assignedQuestions = await db
    .select({ question: questionsTable })
    .from(assignmentQuestionsTable)
    .innerJoin(
      questionsTable,
      eq(questionsTable.id, assignmentQuestionsTable.questionId),
    )
    .where(eq(assignmentQuestionsTable.assignmentId, attempt.attempt.assignmentId))
    .orderBy(asc(assignmentQuestionsTable.position));
  const submittedResponses = await db
    .select()
    .from(responsesTable)
    .where(eq(responsesTable.attemptId, attempt.attempt.id));
  const joined = assignedQuestions.map(({ question }) => ({
    question,
    response:
      submittedResponses.find((response) => response.questionId === question.id) ??
      null,
  }));
  const reportedQuestionIds = await reportedQuestionIdsForAttempt(attempt.attempt.id);
  const scoredItems: Array<{
    correct: boolean;
    flagged: boolean;
    reported: boolean;
    unusable: boolean;
  }> = [];
  for (const item of joined) {
    const correct = answersMatch(item.response?.finalAnswer, item.question.correctAnswer);
    const flagged = item.response?.flagged ?? false;
    const reported = reportedQuestionIds.has(item.question.id);
    const unusable = !(
      isStudentUsableServedQuestion(item.question) ||
      isXavierAuthoredFollowUpQuestion(item.question) ||
      isCuratedFullLengthPracticeQuestion(item.question)
    );
    scoredItems.push({ correct, flagged, reported, unusable });
    if (item.response) {
      await db
        .update(responsesTable)
        .set({ correct: reported ? null : correct })
        .where(eq(responsesTable.id, item.response.id));
    }
  }
  const { correctCount, totalCount, score } = scoreAttemptItems(scoredItems);
  const timing = await timerSummary(attempt.attempt.id);
  const repairStackedMath = quizMathRepairScope({
    clientEmail: attempt.student.email,
    clientName: attempt.student.displayName,
    sessionTitle: attempt.session?.title,
    assignmentTitle: attempt.assignment.title,
  });
  const items = joined.map(({ response, question }) => {
    const facing = assignmentQuestionShape(question, { position: 0 }, { repairStackedMath });
    return {
    questionId: question.id,
    correct: answersMatch(response?.finalAnswer, question.correctAnswer),
    prediction: response?.prediction ?? null,
    finalAnswer: response?.finalAnswer ?? null,
    correctAnswer: question.correctAnswer,
    explanation: isCuratedFullLengthPracticeQuestion(question)
      ? (question.explanation ?? "")
      : repairMichelleQuizMathText(
          question.explanation,
          repairStackedMath,
          "explanation",
          bankSourceKeyFromTags(question.tags),
        ),
    skill: skillLabelForBank({
      skill: question.skill,
      domain: question.domain,
      subject: question.subject,
    }),
    questionType: facing.questionType || question.questionType,
    difficulty: question.difficulty,
    timeSpentSeconds: response?.timeSpentSeconds ?? 0,
    flagged: response?.flagged ?? false,
    prompt: facing.prompt,
    stimulus: facing.stimulus,
    choices: facing.choices ?? question.choices,
    presentation: facing.presentation,
    ...(facing.curated ? { curated: true } : {}),
    domain: question.domain,
    subject: question.subject,
    };
  });
  const scoredForAnalysis = items.filter((item, index) => {
    const scored = scoredItems[index];
    return !reportedQuestionIds.has(item.questionId) && !scored?.unusable;
  });
  const breakdown = skillBreakdownFromItems(scoredForAnalysis);
  const homeworkKind = await homeworkKindForAssignment(attempt.assignment.id);
  const analysis = deterministicAnalysis(
    breakdown,
    scoredForAnalysis,
    score,
    attempt.assignment.title,
    homeworkKind,
  );
  const scoreReporting = quizScoreReporting({
    assignmentTitle: attempt.assignment.title,
    subject: attempt.assignment.subject,
    homeworkKind,
    items: scoredForAnalysis,
  });
  const estimatedSatScore =
    scoreReporting === "estimated_diagnostic"
      ? estimateSatScoreFromScoringGuide(scoredForAnalysis)
      : null;
  const studentFeedback = buildStudentWrittenFeedback({
    score,
    correctCount,
    totalCount,
    assignmentTitle: attempt.assignment.title,
    homeworkKind,
    items: scoredForAnalysis,
  });
  const result: AttemptResultPayload = {
    attemptId: attempt.attempt.id,
    assignmentId: attempt.assignment.id,
    assignmentTitle: attempt.assignment.title,
    studentUserId: attempt.student.id,
    studentName: attempt.student.displayName,
    sessionId: attempt.session?.id ?? null,
    sessionDateTime: attempt.session?.dateTime ?? null,
    status,
    submittedAt: new Date(),
    score,
    correctCount,
    totalCount,
    activeSeconds: timing.activeSeconds,
    pausedSeconds: timing.pausedSeconds,
    breakdown,
    items,
    analysis,
    studentFeedback,
    homeworkKind,
    scoreReporting,
    estimatedSatScore: estimatedSatScore
      ? {
          total: estimatedSatScore.total,
          rangeLow: estimatedSatScore.rangeLow,
          rangeHigh: estimatedSatScore.rangeHigh,
          readingWriting: estimatedSatScore.readingWriting,
          math: estimatedSatScore.math,
          label: estimatedSatScore.label,
          methodology: estimatedSatScore.methodology,
        }
      : null,
  };
  await db
    .update(attemptsTable)
    .set({
      status,
      submittedAt: result.submittedAt,
      score,
      result,
      analysis,
      studentFeedback,
      reviewStatus: "new",
    })
    .where(eq(attemptsTable.id, attempt.attempt.id));
  if (status === "submitted") {
    await db
      .insert(timerEventsTable)
      .values({ attemptId: attempt.attempt.id, type: "submitted" });
  }
  await deriveAdaptiveRecommendations(attempt.attempt.id);
  await enqueueMissedReviewItems({
    attemptId: attempt.attempt.id,
    studentUserId: attempt.student.id,
    items: items.map((item) => ({
      questionId: item.questionId,
      skill: item.skill,
      correct: item.correct,
      prompt: item.prompt,
    })),
  });
  if (attempt.session) {
    await persistWeaknessGroups({
      sessionId: attempt.session.id,
      attemptId: attempt.attempt.id,
      items: items.map((item) => ({
        questionId: item.questionId,
        skill: item.skill,
        domain: item.domain,
        correct: item.correct,
      })),
    });
    if (options?.prepareCurriculum) {
      await prepareSessionCurriculum(attempt.session);
    }
  }
  return result;
}

/**
 * Emails the assigned tutor and files an in-app notification for that tutor and
 * every administrator when a student submits a quiz. The caller wraps this in a
 * try/catch: a Resend outage or a database hiccup must never change the submit
 * response.
 */
async function alertOnQuizSubmission(result: AttemptResultPayload): Promise<void> {
  const [context] = await db
    .select({
      assignmentTitle: assignmentsTable.title,
      assignmentSubject: assignmentsTable.subject,
      assignmentSessionId: assignmentsTable.sessionId,
      assignedTutorUserId: assignmentsTable.assignedTutorUserId,
      sessionId: sessionsTable.id,
      sessionTutorUserId: sessionsTable.tutorUserId,
      sessionDateTime: sessionsTable.dateTime,
      sessionTimezone: sessionsTable.timezone,
      studentName: usersTable.displayName,
      studentEmail: usersTable.email,
    })
    .from(assignmentsTable)
    .leftJoin(sessionsTable, eq(sessionsTable.id, assignmentsTable.sessionId))
    .innerJoin(usersTable, eq(usersTable.id, result.studentUserId))
    .where(eq(assignmentsTable.id, result.assignmentId))
    .limit(1);
  if (!context) return;

  const sessionId = context.assignmentSessionId ?? context.sessionId ?? null;
  const sessionDateTime = context.sessionDateTime ?? result.sessionDateTime ?? null;
  const scorePercent = Number.isFinite(result.score) ? result.score : null;
  const correctCount = Number.isFinite(result.correctCount) ? result.correctCount : null;
  const totalCount = Number.isFinite(result.totalCount) ? result.totalCount : null;
  const title = quizSubmissionNotificationTitle({
    studentName: context.studentName,
    assignmentTitle: context.assignmentTitle,
  });
  const message = quizSubmissionNotificationMessage({
    studentName: context.studentName,
    assignmentTitle: context.assignmentTitle,
    scorePercent,
  });

  const tutorUserId = context.assignedTutorUserId ?? context.sessionTutorUserId ?? null;
  // Only administrators can read admin_notifications. Tutors see new submissions
  // in their own dashboard's "New submission alerts" card, so they get the email
  // and no row here.
  const administrators: { id: string }[] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.role, "administrator"));
  const recipientIds: string[] = [...new Set(administrators.map((admin: { id: string }) => admin.id))];
  if (recipientIds.length > 0) {
    const existing = await db
      .select({ recipientUserId: adminNotificationsTable.recipientUserId })
      .from(adminNotificationsTable)
      .where(
        and(
          eq(adminNotificationsTable.kind, QUIZ_SUBMISSION_NOTIFICATION_KIND),
          eq(adminNotificationsTable.title, title),
          sessionId
            ? eq(adminNotificationsTable.sessionId, sessionId)
            : isNull(adminNotificationsTable.sessionId),
        ),
      );
    const alreadyNotified = new Set(
      existing.map((row: { recipientUserId: string }) => row.recipientUserId),
    );
    const fresh = recipientIds.filter((id) => !alreadyNotified.has(id));
    if (fresh.length > 0) {
      await db.insert(adminNotificationsTable).values(
        fresh.map((recipientUserId) => ({
          recipientUserId,
          kind: QUIZ_SUBMISSION_NOTIFICATION_KIND,
          guidanceRequestId: null,
          sessionId,
          title,
          message,
          status: "unread",
        })),
      );
    }
  }

  if (!tutorUserId) return;
  const [tutor] = await db
    .select({ email: usersTable.email, role: usersTable.role })
    .from(usersTable)
    .where(eq(usersTable.id, tutorUserId))
    .limit(1);
  const recipient = quizSubmissionAlertRecipient({
    role: tutor?.role ?? null,
    email: tutor?.email ?? null,
  });
  if (!recipient) return;

  const email = quizSubmissionAlertEmail({
    studentName: context.studentName,
    studentEmail: context.studentEmail,
    assignmentTitle: context.assignmentTitle,
    subject: context.assignmentSubject,
    questionCount: result.items.length,
    scorePercent,
    correctCount,
    totalCount,
    sessionDateTime,
    sessionTimezone: context.sessionTimezone ?? null,
    attemptId: result.attemptId,
    assignmentId: result.assignmentId,
  });
  await sendTransactionalEmail({
    to: recipient,
    from: verifiedFromAddress(),
    subject: email.subject,
    text: email.text,
    html: email.html,
  });
}

type AdaptiveResultItem = {
  questionId: string;
  correct: boolean;
  skill: string;
  prompt: string;
  finalAnswer?: string | null;
  correctAnswer: string;
};

function adaptiveQuestionShape(
  question: typeof questionsTable.$inferSelect,
  position = 0,
) {
  return {
    id: question.id,
    position,
    subject: question.subject,
    questionType: question.questionType,
    prompt: question.prompt,
    stimulus: question.stimulus,
    choices: question.choices,
    skill: skillLabelForBank({
      skill: question.skill,
      domain: question.domain,
      subject: question.subject,
    }),
    difficulty: question.difficulty,
    predictionFirst: false,
    correctAnswer: question.correctAnswer,
    explanation: question.explanation,
    sourceType: question.sourceType,
    reviewStatus: question.reviewStatus,
  };
}

async function usedQuestionIdsForStudent(
  courseId: string,
  studentUserId: string,
): Promise<Set<string>> {
  const rows = await db
    .select({ questionId: responsesTable.questionId })
    .from(responsesTable)
    .innerJoin(attemptsTable, eq(attemptsTable.id, responsesTable.attemptId))
    .innerJoin(assignmentsTable, eq(assignmentsTable.id, attemptsTable.assignmentId))
    .where(
      and(
        eq(assignmentsTable.courseId, courseId),
        eq(attemptsTable.userId, studentUserId),
      ),
    );
  return new Set(rows.map((row) => row.questionId));
}

function deterministicAdaptiveQuestion(skill: string, subject: string) {
  const normalized = skill.trim().toLowerCase();
  if (normalized.includes("transition")) {
    return {
      stimulus:
        "The design reduced material waste during production. _____, the team continued testing its durability.",
      prompt: "Which choice completes the text with the most logical transition?",
      choices: [
        { id: "a", label: "A", text: "However" },
        { id: "b", label: "B", text: "For example" },
        { id: "c", label: "C", text: "Similarly" },
        { id: "d", label: "D", text: "In particular" },
      ],
      correctAnswer: "a",
      explanation:
        "The second sentence introduces a related but contrasting concern, so “However” is the logical transition.",
    };
  }
  if (normalized.includes("evidence") || normalized.includes("inference")) {
    return {
      stimulus:
        "A two-week comparison found that seedlings in the shaded plot retained more water than seedlings in the unshaded plot, while both plots received the same amount of rain.",
      prompt: "Which conclusion is best supported by the evidence?",
      choices: [
        { id: "a", label: "A", text: "Shade may help the soil retain moisture." },
        { id: "b", label: "B", text: "Every plant grows best in shade." },
        { id: "c", label: "C", text: "Rain never reaches shaded plots." },
        { id: "d", label: "D", text: "The comparison proves all soil is identical." },
      ],
      correctAnswer: "a",
      explanation:
        "The controlled comparison supports a limited relationship between shade and moisture retention, not an absolute claim.",
    };
  }
  return {
    stimulus:
      "The neighborhood library added quiet study rooms and extended its evening hours. Attendance increased during the following month.",
    prompt: "Which choice best states the central idea of the text?",
    choices: [
      { id: "a", label: "A", text: "The library closed its study rooms." },
      { id: "b", label: "B", text: "Library changes coincided with increased attendance." },
      { id: "c", label: "C", text: "Only librarians attended in the evening." },
      { id: "d", label: "D", text: "The neighborhood stopped using the library." },
    ],
    correctAnswer: "b",
    explanation:
      "The text connects the library's added access and facilities with increased attendance without claiming that the changes caused every visit.",
  };
}

async function createDeterministicAdaptiveQuestion(
  skill: string,
  subject: string,
  usedQuestionIds: Set<string>,
) {
  const existing = await db
    .select()
    .from(questionsTable)
    .where(
      and(
        eq(questionsTable.subject, subject),
        eq(questionsTable.skill, skill),
        eq(questionsTable.sourceType, "original"),
        eq(questionsTable.generationMethod, "adaptive-deterministic"),
        eq(questionsTable.reviewStatus, "approved"),
      ),
    )
    .orderBy(desc(questionsTable.createdAt));
  const available = existing.find((question) => !usedQuestionIds.has(question.id));
  if (available) return available;

  const template = deterministicAdaptiveQuestion(skill, subject);
  const [created] = await db
    .insert(questionsTable)
    .values({
      subject,
      domain: "Adaptive practice",
      skill,
      questionType: "multiple_choice",
      difficulty: "hard",
      stimulus: template.stimulus,
      prompt: template.prompt,
      choices: template.choices,
      correctAnswer: template.correctAnswer,
      explanation: template.explanation,
      sourceType: "original",
      sourceId: null,
      reviewStatus: "approved",
      tags: [`adaptive:${skill.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`],
      generationMethod: "adaptive-deterministic",
      reviewedAt: new Date(),
    })
    .returning();
  return created;
}

async function ensureHardQuestionFallback(
  session: typeof sessionsTable.$inferSelect,
  courseId: string,
  studentUserId: string,
) {
  const usedQuestionIds = await usedQuestionIdsForStudent(courseId, studentUserId);
  const hardQuestions = await db
    .select({ id: questionsTable.id, subject: questionsTable.subject })
    .from(questionsTable)
    .where(
      and(
        inArray(questionsTable.reviewStatus, ["approved", "reviewed"]),
        eq(questionsTable.sourceType, "original"),
        eq(questionsTable.difficulty, "hard"),
      ),
    );
  const available = hardQuestions.find(
    (question) =>
      subjectFamily(question.subject) === subjectFamily(session.subject) &&
      !usedQuestionIds.has(question.id),
  );
  if (!available) {
    await createDeterministicAdaptiveQuestion(
      "Mixed SAT reasoning",
      session.subject,
      usedQuestionIds,
    );
  }
}

async function deriveAdaptiveRecommendations(attemptId: string): Promise<void> {
  const [record] = await db
    .select({ attempt: attemptsTable, assignment: assignmentsTable, session: sessionsTable })
    .from(attemptsTable)
    .innerJoin(assignmentsTable, eq(assignmentsTable.id, attemptsTable.assignmentId))
    .innerJoin(sessionsTable, eq(sessionsTable.id, assignmentsTable.sessionId))
    .where(eq(attemptsTable.id, attemptId))
    .limit(1);
  if (!record?.attempt.result) return;
  const result = record.attempt.result as { items?: AdaptiveResultItem[] };
  const missed = (result.items ?? []).filter((item) => item.correct === false);
  if (missed.length === 0) {
    await ensureHardQuestionFallback(
      record.session,
      record.assignment.courseId,
      record.attempt.userId,
    );
    return;
  }

  const existing = await db
    .select({ sourceQuestionId: adaptiveRecommendationsTable.sourceQuestionId })
    .from(adaptiveRecommendationsTable)
    .where(
      and(
        eq(adaptiveRecommendationsTable.sessionId, record.session.id),
        eq(adaptiveRecommendationsTable.sourceAttemptId, attemptId),
      ),
    );
  const existingSourceIds = new Set(existing.map((item) => item.sourceQuestionId));
  const usedQuestionIds = await usedQuestionIdsForStudent(
    record.assignment.courseId,
    record.attempt.userId,
  );
  const approvedOriginals = await db
    .select()
    .from(questionsTable)
    .where(
      and(
        eq(questionsTable.reviewStatus, "approved"),
        eq(questionsTable.sourceType, "original"),
      ),
    );
  const subjectFamilyName = subjectFamily(record.session.subject);
  const candidates = approvedOriginals.filter(
    (question) =>
      subjectFamily(question.subject) === subjectFamilyName &&
      !usedQuestionIds.has(question.id),
  );
  const questionBySkill = new Map<string, typeof questionsTable.$inferSelect>();
  for (const item of missed) {
    if (existingSourceIds.has(item.questionId)) continue;
    let recommended = questionBySkill.get(item.skill);
    if (!recommended) {
      recommended =
        candidates.find((question) => question.skill === item.skill) ??
        (await createDeterministicAdaptiveQuestion(
          item.skill,
          record.session.subject,
          usedQuestionIds,
        ));
      questionBySkill.set(item.skill, recommended);
      usedQuestionIds.add(recommended.id);
    }
    await db
      .insert(adaptiveRecommendationsTable)
      .values({
        sessionId: record.session.id,
        sourceAttemptId: attemptId,
        sourceQuestionId: item.questionId,
        studentUserId: record.attempt.userId,
        skill: item.skill,
        reason: `Missed ${item.skill} on the latest assessment; practice an approved original variant before the session.`,
        recommendedQuestionId: recommended.id,
        status: "recommended",
        position: questionBySkill.size - 1,
      })
      .onConflictDoNothing();
  }
  await db.insert(auditLogsTable).values({
    actorUserId: record.attempt.userId,
    action: "adaptive_curriculum.recommendations_derived",
    entityType: "session",
    entityId: record.session.id,
    metadata: {
      sourceAttemptId: attemptId,
      missedQuestionCount: missed.length,
      skillCount: questionBySkill.size,
    },
  });
}

const requestRateLimit = new Map<string, number>();

function stringField(body: Record<string, unknown>, key: string): string {
  return typeof body[key] === "string" ? body[key].trim() : "";
}

type InvoiceLineItem = {
  description: string;
  quantity: number;
  unitPriceCents: number;
  productId?: string;
};

function parseInvoiceLineItems(
  value: unknown,
  fallback?: InvoiceLineItem,
): InvoiceLineItem[] {
  if (value === undefined) return fallback ? [fallback] : [];
  if (!Array.isArray(value) || value.length === 0 || value.length > 25) {
    throw new Error("Invoice line items must contain between 1 and 25 items");
  }
  return value.map((item) => {
    if (!item || typeof item !== "object") throw new Error("Invalid invoice line item");
    const row = item as Record<string, unknown>;
    const description = typeof row.description === "string" ? row.description.trim() : "";
    const quantity = Number(row.quantity);
    const unitPriceCents = Number(row.unitPriceCents);
    const productId = typeof row.productId === "string" ? row.productId.trim() : undefined;
    if (
      !description ||
      description.length > 500 ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity > 100 ||
      !Number.isInteger(unitPriceCents) ||
      unitPriceCents < 0 ||
      unitPriceCents > 100_000_000
    ) {
      throw new Error("Each invoice line needs a description, quantity, and valid unit price");
    }
    return { description, quantity, unitPriceCents, ...(productId ? { productId } : {}) };
  });
}

function invoiceTotals(
  lineItems: InvoiceLineItem[],
  discountCents: number,
  taxCents: number,
): { subtotalCents: number; totalCents: number } {
  const subtotalCents = lineItems.reduce(
    (total, item) => total + Math.round(item.quantity * item.unitPriceCents),
    0,
  );
  const discount = Math.min(subtotalCents, Math.max(0, Math.round(discountCents)));
  const tax = Math.max(0, Math.round(taxCents));
  return { subtotalCents, totalCents: Math.max(0, subtotalCents - discount + tax) };
}

function invoiceDate(value: unknown): Date | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new Error("dueAt must be a valid date");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("dueAt must be a valid date");
  return date;
}

async function ensurePublicPlatformData(): Promise<void> {
  await ensureUpgradeSeedData();
}

async function ensureSatTutorProducts(): Promise<void> {
  for (const product of [...SAT_TUTOR_PRODUCTS, ...SAT_PACKAGE_PRODUCTS]) {
    await db
      .insert(satProductsTable)
      .values({
        slug: product.slug,
        name: product.name,
        description: product.description,
        durationHours: product.durationHours,
        totalPriceCents: product.totalPriceCents,
        effectiveHourlyRateCents: product.effectiveHourlyRateCents,
        active: true,
      })
      .onConflictDoNothing({ target: satProductsTable.slug });
    const [stored] = await db
      .select()
      .from(satProductsTable)
      .where(eq(satProductsTable.slug, product.slug))
      .limit(1);
    if (!stored) continue;
    const alignment = satStoredCatalogAlignment(stored);
    if (!alignment) continue;
    await db
      .update(satProductsTable)
      .set({
        name: alignment.name,
        description: alignment.description,
        durationHours: alignment.durationHours,
        totalPriceCents: alignment.totalPriceCents,
        effectiveHourlyRateCents: alignment.effectiveHourlyRateCents,
        ...(alignment.clearStripeIds
          ? { stripeProductId: null, stripePriceId: null }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(satProductsTable.id, stored.id));
  }
  await db
    .update(satProductsTable)
    .set({ active: false, updatedAt: new Date() })
    .where(inArray(satProductsTable.slug, [...SAT_RETIRED_LENGTH_SLUGS]));
}

async function listActiveSatTutorProducts() {
  await ensurePublicPlatformData();
  await ensureSatTutorProducts();
  const products = await db
    .select()
    .from(satProductsTable)
    .where(
      and(
        eq(satProductsTable.active, true),
        inArray(satProductsTable.slug, [...SAT_TUTOR_PRODUCT_SLUGS]),
      ),
    );
  return products
    .filter((product) => isStandardSatTutorProduct(product))
    .sort((left, right) => satTutorProductSortKey(left.slug) - satTutorProductSortKey(right.slug));
}

/** Credit-bearing SAT tutor rows, including retired 90/120 SKUs that still hold prepaid hours. */
async function listSatTutorCreditProducts() {
  await ensureSatTutorProducts();
  return db
    .select({ id: satProductsTable.id, slug: satProductsTable.slug })
    .from(satProductsTable)
    .where(inArray(satProductsTable.slug, [...SAT_TUTOR_CREDIT_SLUGS]));
}

async function satCreditCatalog() {
  await ensureSatTutorProducts();
  return db
    .select({ id: satProductsTable.id, slug: satProductsTable.slug })
    .from(satProductsTable)
    .where(
      inArray(satProductsTable.slug, [...SAT_TUTOR_CREDIT_SLUGS, ...ACCEPTED_SAT_CATALOG_SLUGS]),
    );
}


const tutorProfileSelect = {
  id: tutorProfilesTable.id,
  email: tutorProfilesTable.email,
  name: tutorProfilesTable.name,
  title: tutorProfilesTable.title,
  photoUrl: tutorProfilesTable.photoUrl,
  photoAltText: tutorProfilesTable.photoAltText,
  biography: tutorProfilesTable.biography,
  tagline: tutorProfilesTable.tagline,
  subjects: tutorProfilesTable.subjects,
  linkedinUrl: tutorProfilesTable.linkedinUrl,
  publicApproved: tutorProfilesTable.publicApproved,
  active: tutorProfilesTable.active,
  bookingEligible: tutorProfilesTable.bookingEligible,
} as const;

async function syncLinkedUserDisplayName(
  userId: string | null | undefined,
  name: string | undefined,
): Promise<void> {
  if (!userId || !name) return;
  await db
    .update(usersTable)
    .set({ displayName: name, updatedAt: new Date() })
    .where(eq(usersTable.id, userId));
}

/** Absolute http(s) URLs or same-origin relative media paths (no protocol-relative or traversal). */
function safePublicMediaUrl(value: unknown): boolean {
  if (typeof value !== "string" || value.length > 2048) return false;
  if (
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    !value.includes("..")
  ) {
    return true;
  }
  return safePublicUrl(value);
}

function publicContentPublicationError(
  pageType: string,
  record: {
    title: unknown;
    seoTitle: unknown;
    seoDescription: unknown;
    body: unknown;
  },
): string | null {
  if (typeof record.title !== "string" || !record.title.trim() || record.title.length > 120) {
    return "A published page needs a title of 1–120 characters.";
  }
  if (typeof record.seoTitle !== "string" || !record.seoTitle.trim() || record.seoTitle.length > 70) {
    return "A published page needs an SEO title of 1–70 characters.";
  }
  if (
    typeof record.seoDescription !== "string" ||
    !record.seoDescription.trim() ||
    record.seoDescription.length > 180
  ) {
    return "A published page needs an SEO description of 1–180 characters.";
  }
  if (!record.body || typeof record.body !== "object" || Array.isArray(record.body)) {
    return "A published page needs a valid content body.";
  }

  const body = record.body as Record<string, unknown>;
  if (pageType === "success") {
    if ("intro" in body && (typeof body.intro !== "string" || body.intro.length > 4000)) {
      return "The success-page introduction must be 4,000 characters or fewer.";
    }
    const testimonial = body.testimonial;
    if (testimonial !== undefined && testimonial !== null) {
      if (typeof testimonial !== "object" || Array.isArray(testimonial)) {
        return "Testimonial content must be an object.";
      }
      const item = testimonial as Record<string, unknown>;
      if (item.quote !== undefined && (typeof item.quote !== "string" || item.quote.length > 3000)) {
        return "A testimonial quote must be 3,000 characters or fewer.";
      }
      if (
        item.attributionMode !== undefined &&
        item.attributionMode !== "named" &&
        item.attributionMode !== "anonymous"
      ) {
        return "Testimonial attribution must be named or anonymous.";
      }
      if (item.attributionMode === "named" && (typeof item.attribution !== "string" || !item.attribution.trim())) {
        return "A named testimonial needs an attribution.";
      }
    }
    const logos = body.schoolLogos;
    if (logos !== undefined) {
      if (!Array.isArray(logos) || logos.length > 30) return "School logos must be a list of 30 or fewer items.";
      for (const logo of logos) {
        const item = logo as Record<string, unknown>;
        const name = item?.name;
        const alt = item?.alt;
        if (
          !logo ||
          typeof logo !== "object" ||
          Array.isArray(logo) ||
          typeof name !== "string" ||
          !name.trim() ||
          !safePublicMediaUrl(item.src) ||
          typeof alt !== "string" ||
          !alt.trim()
        ) {
          return "Each school logo needs a name, safe http(s) or site-relative image URL, and alt text.";
        }
      }
    }
  }
  if (pageType === "settings") {
    const email = body.contactEmail;
    if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return "A published site-settings record needs a valid contact email.";
    }
  }
  const optionalCopyFields = [
    "heroEyebrow",
    "heroTitle",
    "heroLead",
    "satPathTitle",
    "satPathBlurb",
    "guidancePathTitle",
    "guidancePathBlurb",
    "satServiceTitle",
    "satServiceBlurb",
    "guidanceServiceTitle",
    "guidanceServiceBlurb",
    "offersIntro",
  ] as const;
  if (pageType === "home" || pageType === "sat-offerings") {
    for (const field of optionalCopyFields) {
      if (field in body && body[field] !== undefined && (typeof body[field] !== "string" || body[field].length > 4000)) {
        return "Website copy fields must be 4,000 characters or fewer.";
      }
    }
    if ("sections" in body && body.sections !== undefined) {
      if (!Array.isArray(body.sections) || body.sections.length > 12) {
        return "SAT page sections must be a list of 12 or fewer items.";
      }
      if (body.sections.some((section) => typeof section !== "string" || section.length > 4000)) {
        return "Each SAT page section must be 4,000 characters or fewer.";
      }
    }
  }
  return null;
}

class BookingError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const CALENDAR_RECONNECT_MESSAGE =
  "This tutor needs to reconnect Google Calendar before new sessions can be scheduled.";

type AdminCalendarWriter = { tutorProfileId: string; appCalendarId: string };

type FixedWindowCalendarPlan =
  | { mode: "tutor" }
  | { mode: "admin"; writer: AdminCalendarWriter }
  | { mode: "manual" };

/**
 * The admin Google account, when it has a refresh token and an app calendar.
 * Event writes use calendar.app.created, so the id has to be that secondary calendar.
 */
async function loadStoredCalendarGrants() {
  return db
    .select({
      tutorProfileId: calendarConnectionsTable.tutorProfileId,
      appCalendarId: calendarConnectionsTable.appCalendarId,
      grantedScopes: calendarConnectionsTable.grantedScopes,
      hasRefreshToken: sql<boolean>`coalesce(length(${calendarConnectionsTable.encryptedRefreshToken}), 0) > 0`,
      status: calendarConnectionsTable.status,
      googleAccountEmail: calendarConnectionsTable.googleAccountEmail,
      portalEmail: tutorProfilesTable.email,
      userEmail: usersTable.email,
      title: tutorProfilesTable.title,
      bookingEligible: tutorProfilesTable.bookingEligible,
    })
    .from(calendarConnectionsTable)
    .innerJoin(
      tutorProfilesTable,
      eq(tutorProfilesTable.id, calendarConnectionsTable.tutorProfileId),
    )
    .leftJoin(usersTable, eq(usersTable.id, tutorProfilesTable.userId))
    .where(eq(calendarConnectionsTable.provider, "google"));
}

async function findStoredAdminCalendarWriter(): Promise<AdminCalendarWriter | null> {
  const rows = await loadStoredCalendarGrants();
  const match = selectStoredAdminCalendarWriter(
    rows.map((row) => ({
      ...row,
      hasRefreshToken: Boolean(row.hasRefreshToken),
    })),
  );
  const appCalendarId = match?.appCalendarId?.trim() ?? "";
  if (!match || !appCalendarId) return null;
  return { tutorProfileId: match.tutorProfileId, appCalendarId };
}

/**
 * New session invites are organized by admin@acceptedadmissions.org.
 * Tutor calendars are not used as the event organizer. If the admin grant is
 * missing, the booking can still confirm and an admin sends the invite by hand.
 */
async function adminCalendarForFixedWindowBooking(
  _access: { connection: { appCalendarId?: string | null } } | null | undefined,
  _fixedWindow: boolean,
  _tutor: { name?: string | null; email?: string | null },
): Promise<FixedWindowCalendarPlan> {
  if (!sessionInvitesOrganizedByAdmin()) {
    throw new BookingError(409, "CALENDAR_RECONNECT_REQUIRED", CALENDAR_RECONNECT_MESSAGE);
  }
  const admin = await findStoredAdminCalendarWriter();
  if (admin && newSessionInviteCalendarMode(true) === "admin") {
    return { mode: "admin", writer: admin };
  }
  return { mode: "manual" };
}

async function loadDedicatedMeetUrl(userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null;
  const [row] = await db
    .select({ dedicatedMeetUrl: usersTable.dedicatedMeetUrl })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  return persistableDedicatedMeetUrl(row?.dedicatedMeetUrl);
}

/** Remember Neel's first real hangoutLink. Never stores Taito's rih room. */
async function persistDedicatedMeetUrl(
  userId: string | null | undefined,
  meetUrl: string | null | undefined,
): Promise<void> {
  const persistable = persistableDedicatedMeetUrl(meetUrl);
  if (!userId || !persistable || !isNeelDharniUser(userId)) return;
  await db
    .update(usersTable)
    .set({ dedicatedMeetUrl: persistable, updatedAt: new Date() })
    .where(and(eq(usersTable.id, userId), isNull(usersTable.dedicatedMeetUrl)));
}

async function accessForExistingSessionEvent(session: {
  providerCalendarId?: string | null;
  tutorUserId?: string | null;
}): Promise<{
  access: Awaited<ReturnType<typeof calendarAccess>>;
  calendarId: string;
  via: "admin" | "existing";
}> {
  const admin = await findStoredAdminCalendarWriter();
  const storedId = session.providerCalendarId?.trim() ?? "";
  if (admin && storedId === admin.appCalendarId) {
    return {
      access: await calendarAccess(admin.tutorProfileId),
      calendarId: admin.appCalendarId,
      via: "admin",
    };
  }
  const access = session.tutorUserId ? await calendarAccessForUser(session.tutorUserId) : null;
  return {
    access,
    calendarId: sessionEventCalendarId(session.providerCalendarId),
    via: "existing",
  };
}

async function applyCalendarDisconnectDecision(
  tutorProfileId: string,
  connectionId: string,
  connection: {
    status?: string | null;
    encryptedRefreshToken?: string | null;
    encryptedAccessToken?: string | null;
    accessTokenExpiresAt?: Date | null;
  },
  hasRefreshToken: boolean,
  reason: string,
): Promise<"revoke" | "disconnect" | "keep"> {
  const decision = calendarGrantDisconnectDecision({ hasRefreshToken, reason });
  if (decision === "keep_connected") return "keep";
  logCalendarMarkedDisconnected(reason, tutorProfileId, connection);
  if (decision === "revoke") {
    await revokeGoogleCalendarGrant(tutorProfileId, connectionId);
    return "revoke";
  }
  await markGoogleCalendarDisconnected(tutorProfileId, connectionId);
  return "disconnect";
}

function logCalendarMarkedDisconnected(
  reason: string,
  tutorProfileId: string,
  connection: {
    status?: string | null;
    encryptedRefreshToken?: string | null;
    encryptedAccessToken?: string | null;
    accessTokenExpiresAt?: Date | null;
  },
) {
  logger.warn(
    {
      event: "calendar.marked_disconnected",
      reason,
      tutorProfileId,
      ...describeStoredGoogleCalendarConnection(connection),
    },
    "Google Calendar marked disconnected",
  );
}

function asDate(value: unknown): Date {
  if (typeof value !== "string") throw new BookingError(400, "INVALID_TIME", "A valid start time is required.");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BookingError(400, "INVALID_TIME", "A valid start time is required.");
  }
  return date;
}

function durationFromBody(value: unknown): number {
  const duration = value === undefined ? 60 : Math.round(Number(value));
  if (!Number.isInteger(duration) || duration < 30 || duration > 180 || duration % 30 !== 0) {
    throw new BookingError(400, "INVALID_DURATION", "Duration must be a 30-minute increment between 30 and 180 minutes.");
  }
  return duration;
}

function rejectUnlistedPortalDuration(durationMinutes: number): void {
  if (isBookablePortalDuration(durationMinutes)) return;
  throw new BookingError(
    400,
    "INVALID_DURATION",
    "Sessions must be 60, 90, or 120 minutes.",
  );
}

function tutorStudentName(name: string | null | undefined): string {
  return personFirstName(name, "Student");
}

function studentNameForRole(role: string, name: string): string {
  return role === "tutor" ? tutorStudentName(name) : name;
}

async function liveCheckoutTestProductIds(): Promise<string[]> {
  const rows = await db
    .select({ id: satProductsTable.id })
    .from(satProductsTable)
    .where(eq(satProductsTable.slug, SAMA_LIVE_CHECKOUT_TEST_SLUG));
  return rows.map((row) => row.id);
}

function withoutCheckoutTestHours<T extends { productId?: string | null }>(
  entries: T[],
  testProductIds: readonly string[],
): T[] {
  if (testProductIds.length === 0) return entries;
  const excluded = new Set(testProductIds);
  return entries.filter((entry) => !entry.productId || !excluded.has(entry.productId));
}

async function calendarAccess(tutorProfileId: string) {
  const [connection] = await db
    .select()
    .from(calendarConnectionsTable)
    .where(
      and(
        eq(calendarConnectionsTable.tutorProfileId, tutorProfileId),
        eq(calendarConnectionsTable.provider, "google"),
      ),
    )
    .limit(1);
  if (!connection) return null;
  const storedGrant = connectionHasRefreshToken(connection);
  if (!connection.calendarId && !storedGrant) return null;
  if (!connection.encryptedAccessToken && !connection.encryptedRefreshToken) return null;
  let refreshToken: string | null = null;
  try {
    refreshToken = connection.encryptedRefreshToken
      ? decryptCalendarToken(connection.encryptedRefreshToken)
      : null;
    const accessToken = connection.encryptedAccessToken
      ? decryptCalendarToken(connection.encryptedAccessToken)
      : "";
    const strandedGrant = shouldSelfHealGoogleCalendarConnection(connection);
    if (storedGrant && (!connection.calendarId || connection.status !== "connected")) {
      await markGoogleCalendarConnected(tutorProfileId, connection.id);
      connection.status = "connected";
      if (!connection.calendarId) {
        await db
          .update(calendarConnectionsTable)
          .set({ calendarId: "primary", updatedAt: new Date() })
          .where(
            and(
              eq(calendarConnectionsTable.id, connection.id),
              isNull(calendarConnectionsTable.calendarId),
            ),
          );
        connection.calendarId = "primary";
      }
    }
    const forceRefresh = strandedGrant;
    const resolved = await resolveGoogleCalendarAccessToken({
      accessToken,
      refreshToken,
      accessTokenExpiresAt: forceRefresh ? new Date(0) : connection.accessTokenExpiresAt,
    });
    if (!resolved.ok) {
      if (resolved.action === "disconnect") {
        const applied = await applyCalendarDisconnectDecision(
          tutorProfileId,
          connection.id,
          connection,
          storedGrant || Boolean(refreshToken),
          resolved.reason,
        );
        if (applied === "keep") {
          throw new BookingError(
            503,
            "CALENDAR_UNAVAILABLE",
            "Google Calendar is temporarily unavailable. Try again in a few minutes.",
          );
        }
        return null;
      }
      const accessTokenStillValid =
        Boolean(accessToken) &&
        connection.accessTokenExpiresAt instanceof Date &&
        connection.accessTokenExpiresAt.getTime() > Date.now();
      if (forceRefresh && accessTokenStillValid) {
        return { connection, accessToken, refreshToken };
      }
      throw new BookingError(
        503,
        "CALENDAR_UNAVAILABLE",
        "Google Calendar is temporarily unavailable. Try again in a few minutes.",
      );
    }
    if (resolved.refreshed) {
      const refreshedAt = new Date();
      await saveRefreshedGoogleAccessToken(
        connection.id,
        resolved.accessToken,
        resolved.expiresIn,
        refreshedAt,
        resolved.rotatedRefreshToken,
      );
      connection.status = "connected";
      connection.accessTokenExpiresAt = googleAccessTokenExpiresAt(
        resolved.expiresIn,
        refreshedAt,
      );
    }
    return {
      connection,
      accessToken: resolved.accessToken,
      refreshToken: resolved.rotatedRefreshToken ?? refreshToken,
    };
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (calendarCredentialFailureAction(error) === "disconnect") {
      await applyCalendarDisconnectDecision(
        tutorProfileId,
        connection.id,
        connection,
        storedGrant || Boolean(refreshToken),
        "credential_failure",
      );
      return null;
    }
    throw new BookingError(
      503,
      "CALENDAR_UNAVAILABLE",
      "Google Calendar is temporarily unavailable. Try again in a few minutes.",
    );
  }
}

type TutorCalendarAccess = NonNullable<Awaited<ReturnType<typeof calendarAccess>>>;

/**
 * Read a still-valid stored access token. Does not refresh, disconnect,
 * or otherwise write the calendar connection.
 */
async function calendarAccessReadOnly(
  tutorProfileId: string,
): Promise<TutorCalendarAccess | null> {
  const [connection] = await db
    .select()
    .from(calendarConnectionsTable)
    .where(
      and(
        eq(calendarConnectionsTable.tutorProfileId, tutorProfileId),
        eq(calendarConnectionsTable.provider, "google"),
      ),
    )
    .limit(1);
  if (!connection?.encryptedAccessToken || connection.status !== "connected") return null;
  const expiresAt = connection.accessTokenExpiresAt;
  if (!(expiresAt instanceof Date) || expiresAt.getTime() <= Date.now() + 60_000) return null;
  try {
    const accessToken = decryptCalendarToken(connection.encryptedAccessToken);
    if (!accessToken) return null;
    return { connection, accessToken, refreshToken: null };
  } catch {
    return null;
  }
}

async function runTutorCalendarCall<T>(
  access: TutorCalendarAccess,
  call: (accessToken: string) => Promise<T>,
): Promise<T> {
  const result = await callGoogleCalendarRecovering({
    accessToken: access.accessToken,
    refreshToken: access.refreshToken,
    accessTokenExpiresAt: access.connection.accessTokenExpiresAt,
    call,
  });
  if (!result.ok) {
    if (result.action === "disconnect") {
      const applied = await applyCalendarDisconnectDecision(
        access.connection.tutorProfileId,
        access.connection.id,
        access.connection,
        Boolean(access.refreshToken) || Boolean(access.connection.encryptedRefreshToken),
        result.reason,
      );
      if (applied !== "keep") {
        throw new BookingError(
          409,
          "CALENDAR_DISCONNECTED",
          "The tutor's calendar is disconnected.",
        );
      }
    }
    throw new BookingError(
      503,
      "CALENDAR_UNAVAILABLE",
      "Google Calendar is temporarily unavailable. Try again in a few minutes.",
    );
  }
  if (result.refreshed) {
    const refreshedAt = new Date();
    await saveRefreshedGoogleAccessToken(
      access.connection.id,
      result.accessToken,
      result.expiresIn,
      refreshedAt,
      result.rotatedRefreshToken,
    );
    access.accessToken = result.accessToken;
    if (result.rotatedRefreshToken) access.refreshToken = result.rotatedRefreshToken;
    access.connection.status = "connected";
    access.connection.accessTokenExpiresAt = googleAccessTokenExpiresAt(
      result.expiresIn,
      refreshedAt,
    );
  } else if (shouldSelfHealGoogleCalendarConnection(access.connection)) {
    await markGoogleCalendarConnected(access.connection.tutorProfileId, access.connection.id);
    access.connection.status = "connected";
  }
  return result.value;
}

function tutorFreeBusyCalendarIds(connection: { appCalendarId?: string | null }): string[] {
  return availabilityCalendarIds(connection.appCalendarId);
}

async function writeStoredSessionEvent<T>(
  session: {
    id: string;
    providerCalendarId?: string | null;
    tutorUserId?: string | null;
  },
  accessToken: string,
  write: () => Promise<T>,
) {
  return runStoredCalendarWrite({
    calendarId: session.providerCalendarId,
    sessionId: session.id,
    accessToken,
    write,
    onManualEdit: (sessionId) => raiseLegacyCalendarManualEditAlert(sessionId),
    onAppCalendarDeleted: (sessionId) =>
      raiseLegacyCalendarManualEditAlert(sessionId, "deleted_app_calendar"),
    onAppCalendarMissing: () => {
      const deletedCalendarId = sessionEventCalendarId(session.providerCalendarId);
      if (!session.tutorUserId || deletedCalendarId === PRIMARY_CALENDAR_ID) {
        return Promise.resolve();
      }
      return markAppCalendarNeedsReconnect(session.tutorUserId, deletedCalendarId);
    },
    log: (fields) => logger.warn(fields, "Legacy calendar event was not changed"),
  });
}

async function calendarAccessForUser(tutorUserId: string) {
  const [profile] = await db
    .select({ id: tutorProfilesTable.id })
    .from(tutorProfilesTable)
    .where(eq(tutorProfilesTable.userId, tutorUserId))
    .limit(1);
  if (!profile) return null;
  return calendarAccess(profile.id);
}

async function calendarInviteParty(
  userId: string | null | undefined,
  fallback: CalendarInviteParty = {},
): Promise<CalendarInviteParty> {
  if (!userId) return fallback;
  const [row] = await db
    .select({ email: usersTable.email, clerkUserId: usersTable.clerkUserId })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  if (!row) return { ...fallback, userId: userId ?? fallback.userId };
  return {
    userId,
    email: row.email || fallback.email,
    clerkUserId: row.clerkUserId || fallback.clerkUserId,
  };
}

async function alignWrittenCalendarEvent(
  token: string,
  calendarId: string,
  intendedUrl: string | null | undefined,
  event: GoogleCalendarEvent,
): Promise<GoogleCalendarEvent> {
  const { event: aligned } = await reconcileCreatedMeetEvent({
    accessToken: token,
    calendarId,
    event,
    intendedUrl,
    log: (fields, message) =>
      fields.level === "error" ? logger.error(fields, message) : logger.warn(fields, message),
  });
  return aligned;
}

function storedConferenceMeetUrl(
  event: GoogleCalendarEvent,
  intendedUrl: string | null | undefined,
): string | null {
  return alignMeetingToConference({ intendedUrl, event }).meetUrl;
}

function neelNikaCalendarEvent(args: {
  title: string;
  start: Date;
  durationMinutes: number;
  timeZone: string;
  attendeeEmail: string;
  location?: string;
  student: CalendarInviteParty | null;
  tutor: CalendarInviteParty | null;
  inviteTutor?: boolean;
  clientUserId?: string | null;
  tutorName?: string | null;
  tutorEmail?: string | null;
  dedicatedMeetUrl?: string | null;
}): { meetUrl: string | null; body: Record<string, unknown> } {
  const meetUrl = pinnedBookingMeetUrl({
    tutorName: args.tutorName,
    tutorEmail: args.tutorEmail,
    clientUserId: args.clientUserId,
    clientEmail: args.student?.email ?? args.attendeeEmail,
    dedicatedMeetUrl: args.dedicatedMeetUrl,
  });
  return {
    meetUrl,
    body: {
      ...bookingCalendarEventPayload({
        title: args.title,
        start: args.start,
        durationMinutes: args.durationMinutes,
        timeZone: args.timeZone,
        attendeeEmail: args.attendeeEmail,
        location: meetUrl ?? undefined,
        description: meetUrl ?? undefined,
        student: args.student,
        tutor: args.tutor,
        inviteTutor: args.inviteTutor,
      }),
      conferenceData: meetUrl
        ? existingGoogleMeetConference(meetUrl)
        : newGoogleMeetConference(randomUUID()),
    },
  };
}

async function syncGoogleCalendarForSessionChange(args: {
  existing: typeof sessionsTable.$inferSelect;
  next: {
    dateTime: Date;
    timezone: string;
    durationMinutes: number;
    title: string;
    subject: string;
    bookingStatus: string;
    tutorUserId: string | null;
    clientUserId: string | null;
  };
}): Promise<{ providerEventId: string | null; providerEventUrl: string | null; meetUrl?: string | null }> {
  const cancelling =
    args.next.bookingStatus === "cancelled" && args.existing.bookingStatus !== "cancelled";
  const eventChanged =
    args.next.dateTime.getTime() !== args.existing.dateTime.getTime() ||
    args.next.durationMinutes !== args.existing.durationMinutes ||
    args.next.timezone !== args.existing.timezone ||
    args.next.title !== args.existing.title ||
    args.next.tutorUserId !== args.existing.tutorUserId ||
    args.next.clientUserId !== args.existing.clientUserId;
  if (!args.existing.providerEventId || !args.existing.tutorUserId) {
    return {
      providerEventId: cancelling ? null : args.existing.providerEventId,
      providerEventUrl: cancelling ? null : args.existing.providerEventUrl,
    };
  }
  const existingAccess = await accessForExistingSessionEvent(args.existing);
  const access = existingAccess.access;
  if (!access) {
    throw new BookingError(
      409,
      "CALENDAR_DISCONNECTED",
      existingAccess.via === "admin"
        ? "The admin calendar is disconnected."
        : "The tutor's calendar is disconnected.",
    );
  }
  const tutorUserId = args.next.tutorUserId ?? args.existing.tutorUserId;
  const [tutorProfile] = tutorUserId
    ? await db
        .select({ email: tutorProfilesTable.email })
        .from(tutorProfilesTable)
        .where(eq(tutorProfilesTable.userId, tutorUserId))
        .limit(1)
    : [];
  const tutorEmail = tutorProfile?.email ?? null;
  const organizerIsTutor = googleAccountOrganizesAsTutor(
    access.connection.googleAccountEmail,
    tutorEmail,
  );
  const tutorAttendee = tutorAttendeeForOrganizer({
    organizerIsTutor,
    tutorEmail,
    subjects: [args.existing.subject, args.next.subject],
  });
  const sendUpdates = googleCalendarSendUpdatesForSubjects(
    args.existing.subject,
    args.next.subject,
    { tutorEmail },
  );
  const calendarId = existingAccess.calendarId;
  if (cancelling) {
    const removed = await runTutorCalendarCall(access, (token) =>
      writeStoredSessionEvent(args.existing, token, () =>
        deleteGoogleEvent(token, calendarId, args.existing.providerEventId!, sendUpdates),
      ),
    );
    if (removed.status === "manual") {
      return {
        providerEventId: args.existing.providerEventId,
        providerEventUrl: args.existing.providerEventUrl,
      };
    }
    return { providerEventId: null, providerEventUrl: null };
  }
  if (!eventChanged) {
    return {
      providerEventId: args.existing.providerEventId,
      providerEventUrl: args.existing.providerEventUrl,
    };
  }
  const [student, tutor, dedicatedMeetUrl] = await Promise.all([
    calendarInviteParty(args.next.clientUserId),
    calendarInviteParty(args.next.tutorUserId ?? args.existing.tutorUserId),
    loadDedicatedMeetUrl(args.next.clientUserId),
  ]);
  const pinned = neelNikaCalendarEvent({
    title: args.next.title,
    start: args.next.dateTime,
    durationMinutes: args.next.durationMinutes,
    timeZone: args.next.timezone,
    attendeeEmail: student.email ?? "",
    location: SHARED_FALL_MEETING_URL,
    student,
    tutor: tutorAttendee.inviteTutor && !organizerIsTutor
      ? { ...tutor, email: tutorEmail ?? tutor.email }
      : tutor,
    inviteTutor: tutorAttendee.inviteTutor,
    clientUserId: args.next.clientUserId,
    tutorEmail,
    dedicatedMeetUrl,
  });
  const written = await runTutorCalendarCall(access, (token) =>
    writeStoredSessionEvent(args.existing, token, async () =>
      alignWrittenCalendarEvent(
        token,
        calendarId,
        pinned.meetUrl,
        await (pinned.meetUrl
          ? updateGoogleEventWithMeetFallback(
              token,
              calendarId,
              args.existing.providerEventId!,
              pinned.body,
              sendUpdates,
            )
          : updateGoogleEvent(
              token,
              calendarId,
              args.existing.providerEventId!,
              pinned.body,
              sendUpdates,
            )),
      ),
    ),
  );
  if (written.status === "manual") {
    return {
      providerEventId: args.existing.providerEventId,
      providerEventUrl: args.existing.providerEventUrl,
    };
  }
  const event = written.value;
  const meetUrl = storedConferenceMeetUrl(event, pinned.meetUrl);
  await persistDedicatedMeetUrl(args.next.clientUserId, meetUrl);
  return {
    providerEventId: event.id ?? args.existing.providerEventId,
    providerEventUrl: event.htmlLink ?? pinned.meetUrl ?? args.existing.providerEventUrl,
    meetUrl,
  };
}

function consultingTutorAllowed(tutor: {
  name: string;
  email: string;
  userId: string | null;
  active: boolean;
  bookingEligible: boolean;
}): boolean {
  if (victoriaBookingRefused(tutor)) return false;
  return (
    tutor.active &&
    tutor.bookingEligible &&
    collegeConsultingTutorKeyForProfile(tutor) !== null
  );
}

/** Students can be offered this tutor. Nika is included even though only some clients may book her. */
function tutorOfferedToClients(tutor: {
  name: string;
  email: string;
  userId: string | null;
  active: boolean;
  bookingEligible: boolean;
}): boolean {
  const onSharedRoster = sharedSatBookingTutorNames().includes(tutor.name);
  return (
    tutor.active &&
    tutor.bookingEligible &&
    (onSharedRoster ||
      tutor.name === NIKA_NAME ||
      tutor.name === SOPHIA_LAMAS_NAME ||
      consultingTutorAllowed(tutor))
  );
}

async function bookingTutor(
  tutorProfileId: string,
  allowExistingSessionTutor = false,
  bookerUserId?: string,
) {
  const [tutor] = await db
    .select()
    .from(tutorProfilesTable)
    .where(eq(tutorProfilesTable.id, tutorProfileId))
    .limit(1);
  if (!tutor || (!allowExistingSessionTutor && !tutor.active)) {
    throw new BookingError(404, "TUTOR_NOT_FOUND", "That tutor is not available for booking.");
  }
  if (victoriaBookingRefused(tutor) && !sophiaMayBookVictoria(tutor, bookerUserId)) {
    throw new BookingError(404, "TUTOR_NOT_FOUND", "That tutor is not available for booking.");
  }
  if (!allowExistingSessionTutor) {
    const onSharedRoster =
      tutor.bookingEligible && sharedSatBookingTutorNames().includes(tutor.name);
    const onNikaRoster =
      tutor.bookingEligible &&
      tutor.name === NIKA_NAME &&
      (await bookerMayBookNika(bookerUserId));
    const onSophiaLamasRoster =
      tutor.bookingEligible &&
      tutor.name === SOPHIA_LAMAS_NAME &&
      (await bookerMayBookSophiaLamas(bookerUserId));
    const onSophiaVictoriaRoster = sophiaMayBookVictoria(tutor, bookerUserId);
    if (isNeelDharniUser(bookerUserId) && !consultingTutorAllowed(tutor)) {
      throw new BookingError(
        403,
        "SAT_BOOKING_CLOSED",
        "This account books College Consulting only.",
      );
    }
    const allowed = isNeelDharniUser(bookerUserId)
      ? consultingTutorAllowed(tutor)
      : onSharedRoster || onNikaRoster || onSophiaLamasRoster || onSophiaVictoriaRoster;
    if (!allowed) {
      throw new BookingError(404, "TUTOR_NOT_FOUND", "That tutor is not available for booking.");
    }
  }
  const [rule] = await db
    .select()
    .from(availabilityRulesTable)
    .where(eq(availabilityRulesTable.tutorProfileId, tutorProfileId))
    .limit(1);
  if (!rule) throw new BookingError(409, "AVAILABILITY_NOT_CONFIGURED", "This tutor has not configured availability.");
  return { tutor, rule };
}

async function slotsForTutor(
  tutorProfileId: string,
  from: Date,
  to: Date,
  durationMinutes: number,
  excludeSessionId?: string,
  allowExistingSessionTutor = false,
  bookerUserId?: string,
  ignoreHoldPaymentId?: string,
) {
  const context = await loadTutorSlotContext(
    tutorProfileId,
    from,
    to,
    excludeSessionId,
    allowExistingSessionTutor,
    bookerUserId,
    ignoreHoldPaymentId,
  );
  return projectTutorSlots(context, from, to, durationMinutes);
}

/**
 * Direct checkout must match an open grid slot before a hold or charge.
 * An active hold is left for claimBookingSlotHold, which answers SLOT_HELD.
 */
async function assertDirectCheckoutSlotOpen(
  userId: string,
  intent: { tutorProfileId: string; startTime: string; durationMinutes: number },
): Promise<void> {
  const start = new Date(intent.startTime);
  const end = new Date(start.getTime() + intent.durationMinutes * 60_000);
  const { access, slots, rule, tutor } = await slotsForTutor(
    intent.tutorProfileId,
    new Date(start.getTime() - 1),
    new Date(end.getTime() + 1),
    intent.durationMinutes,
    undefined,
    false,
    userId,
  );
  const fixedWindow =
    slots.includes(start.toISOString()) &&
    selfSetHoursOpen(
      {
        timezone: rule.timezone,
        dateHours: (rule.dateHours ?? {}) as Record<string, { start: string; end: string }[]>,
        recurringHours: normalizeRecurringHours(rule.recurringHours),
      },
      start,
    );
  if (!slots.includes(start.toISOString())) {
    const held = await activeSlotHoldsOverlapping(db, {
      tutorProfileId: intent.tutorProfileId,
      start,
      end,
    });
    if (held.length > 0) return;
    throw new BookingError(
      409,
      "SLOT_UNAVAILABLE",
      "That time is no longer available. Choose another slot.",
    );
  }
  if (!access && !fixedWindow) {
    throw new BookingError(
      409,
      "CALENDAR_DISCONNECTED",
      "This tutor's calendar is disconnected.",
    );
  }
  await adminCalendarForFixedWindowBooking(access, fixedWindow, tutor);
  return;
}

type SessionWriteTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function rejectHeldTutorSlot(
  tx: SessionWriteTx,
  tutorUserId: string | null | undefined,
  start: Date,
  end: Date,
): Promise<void> {
  if (!tutorUserId) return;
  const [profile] = await tx
    .select({ id: tutorProfilesTable.id })
    .from(tutorProfilesTable)
    .where(eq(tutorProfilesTable.userId, tutorUserId))
    .limit(1);
  if (!profile) return;
  await assertSlotNotHeld(tx, {
    tutorProfileId: profile.id,
    start,
    end,
  });
}

type TutorSlotContext = {
  tutor: Awaited<ReturnType<typeof bookingTutor>>["tutor"];
  rule: Awaited<ReturnType<typeof bookingTutor>>["rule"];
  access: Awaited<ReturnType<typeof calendarAccess>>;
  availabilityRule: AvailabilityRule;
  busyWindows: BusyWindow[];
  bookedWindows: BusyWindow[];
  roomWindows: BusyWindow[];
  usesAdminCalendarFallback: boolean;
  applyGoogleBusyToSelfSetHours: boolean;
  providerConnected: boolean;
};

async function loadTutorSlotContext(
  tutorProfileId: string,
  from: Date,
  to: Date,
  excludeSessionId?: string,
  allowExistingSessionTutor = false,
  bookerUserId?: string,
  ignoreHoldPaymentId?: string,
  readOnly = false,
): Promise<TutorSlotContext> {
  if (to <= from || to.getTime() - from.getTime() > 31 * 24 * 60 * 60 * 1000) {
    throw new BookingError(400, "INVALID_RANGE", "Availability requests must cover a positive range of 31 days or less.");
  }
  const { tutor, rule } = await bookingTutor(
    tutorProfileId,
    allowExistingSessionTutor,
    bookerUserId,
  );
  let calendar: Awaited<ReturnType<typeof calendarAccess>> = null;
  try {
    calendar = readOnly
      ? await calendarAccessReadOnly(tutorProfileId)
      : await calendarAccess(tutorProfileId);
  } catch (error) {
    if (!(error instanceof BookingError)) throw error;
    calendar = null;
  }
  // Self-set hours stay on the fixed grid. Invites for this path use the admin
  // calendar, so the tutor grant is not the writer. Skip Google free/busy only
  // when there is no usable grant. Sophia Lamas keeps admin invites after she
  // connects; once she has a grant, busy times on her calendars hide those hours.
  const usesAdminCalendarFallback = bookingsUseAdminCalendarFallback({
    name: tutor.name,
    portalEmail: tutor.email,
    appCalendarId: calendar?.connection.appCalendarId,
  });
  const fixedWindowFallback = usesAdminCalendarFallback && selfSetHoursConfigured(rule);
  const skipGoogleFreeBusy =
    fixedWindowFallback &&
    !(
      isSophiaLamasTutorProfile({ name: tutor.name, portalEmail: tutor.email }) &&
      tutorHasUsableFreeBusyGrant(calendar)
    );
  let access = fixedWindowFallback ? null : calendar;
  let busyWindows: BusyWindow[] = [];
  if (calendar && !skipGoogleFreeBusy) {
    if (readOnly) {
      try {
        busyWindows = await listGoogleBusyWindows(
          calendar.accessToken,
          tutorFreeBusyCalendarIds(calendar.connection),
          from,
          to,
        );
      } catch {
        access = null;
        busyWindows = [];
      }
    } else {
      try {
        const listed = await readTutorBusyWindows({
          tutorProfileId,
          connection: calendar.connection,
          listBusy: () =>
            runTutorCalendarCall(calendar, (token) =>
              listGoogleBusyWindows(token, tutorFreeBusyCalendarIds(calendar.connection), from, to),
            ),
          record: recordCalendarFreeBusyCheck,
          warn: (fields, message) => logger.warn(fields, message),
        });
        if (listed.disconnected) {
          access = null;
        } else {
          busyWindows = listed.busyWindows;
        }
      } catch (error) {
        if (!(error instanceof BookingError)) throw error;
        access = null;
        busyWindows = [];
      }
    }
  }
  const bookedSessions = await db
    .select({
      id: sessionsTable.id,
      dateTime: sessionsTable.dateTime,
      durationMinutes: sessionsTable.durationMinutes,
    })
    .from(sessionsTable)
    .where(
      and(
        tutor.userId
          ? eq(sessionsTable.tutorUserId, tutor.userId)
          : sql`false`,
        inArray(sessionsTable.bookingStatus, ["confirmed", "rescheduled"]),
        sql`${sessionsTable.status} <> 'archived'`,
        sql`${sessionsTable.dateTime} < ${to}`,
        sql`${sessionsTable.dateTime} + (${sessionsTable.durationMinutes} * interval '1 minute') > ${from}`,
        excludeSessionId ? sql`${sessionsTable.id} <> ${excludeSessionId}` : sql`true`,
      ),
    );
  if (!readOnly) {
    await releaseExpiredSlotHolds(db, tutorProfileId);
  }
  const [heldSlots, roomWindows] = await Promise.all([
    activeSlotHoldsOverlapping(db, {
      tutorProfileId,
      start: from,
      end: to,
      ignorePaymentId: ignoreHoldPaymentId,
    }),
    listGlobalRoomBusyWindows({
      start: from,
      end: to,
      excludeSessionId,
      ignoreHoldPaymentId,
    }),
  ]);
  const bookedWindows: BusyWindow[] = [
    ...bookedSessions.map((session) => ({
      start: session.dateTime.toISOString(),
      end: new Date(session.dateTime.getTime() + session.durationMinutes * 60_000).toISOString(),
    })),
    ...heldSlots.map((hold) => ({
      start: hold.startTime.toISOString(),
      end: new Date(hold.startTime.getTime() + Number(hold.durationMinutes) * 60_000).toISOString(),
    })),
  ];
  const availabilityRule: AvailabilityRule = {
    timezone: rule.timezone,
    weeklyHours: (rule.weeklyHours ?? {}) as Record<string, { start: string; end: string }[]>,
    dateHours: (rule.dateHours ?? {}) as Record<string, { start: string; end: string }[]>,
    recurringHours: normalizeRecurringHours(rule.recurringHours),
    bookingNoticeMinutes: rule.bookingNoticeMinutes,
    bufferMinutes: rule.bufferMinutes,
    blackoutDates: rule.blackoutDates,
  };
  return {
    tutor,
    rule,
    access,
    availabilityRule,
    busyWindows,
    bookedWindows,
    roomWindows,
    usesAdminCalendarFallback,
    applyGoogleBusyToSelfSetHours: isSophiaLamasTutorProfile({
      name: tutor.name,
      portalEmail: tutor.email,
    }),
    providerConnected: Boolean(calendar && tutorHasUsableFreeBusyGrant(calendar)),
  };
}

function projectTutorSlots(
  context: TutorSlotContext,
  from: Date,
  to: Date,
  durationMinutes: number,
) {
  const generated = generateAvailableSlots(
    context.availabilityRule,
    from,
    to,
    durationMinutes,
    context.busyWindows,
    context.bookedWindows,
    new Date(),
    context.roomWindows,
  );
  let slots = context.access
    ? generated
    : generated.filter((slot) => selfSetHoursOpen(context.availabilityRule, new Date(slot)));
  if (context.applyGoogleBusyToSelfSetHours && context.busyWindows.length > 0) {
    slots = slots.filter((slot) => {
      const start = new Date(slot);
      const end = new Date(start.getTime() + durationMinutes * 60_000);
      return !overlapsBusyWindow(start, end, context.busyWindows, context.availabilityRule.bufferMinutes);
    });
  }
  return {
    tutor: context.tutor,
    rule: context.rule,
    access: context.access,
    providerConnected: context.providerConnected,
    slots,
  };
}

async function studentCollegeConsultingCourse(userId: string): Promise<{ id: string; subject: string }> {
  const [membership] = await db
    .select({ id: courseMembershipsTable.courseId, subject: courseMembershipsTable.subject })
    .from(courseMembershipsTable)
    .where(
      and(
        eq(courseMembershipsTable.userId, userId),
        eq(courseMembershipsTable.courseId, COLLEGE_CONSULTING_COURSE_ID),
        eq(courseMembershipsTable.membershipRole, "student"),
      ),
    )
    .limit(1);
  if (!membership) {
    throw new BookingError(
      409,
      "COLLEGE_CONSULTING_MEMBERSHIP_REQUIRED",
      "An active College Consulting membership is required to book.",
    );
  }
  return { id: membership.id, subject: COLLEGE_CONSULTING_SUBJECT };
}

async function consultingProductForTutor(tutor: {
  name: string;
  email: string;
  userId: string | null;
}) {
  const tutorKey = collegeConsultingTutorKeyForProfile(tutor);
  const slug = COLLEGE_CONSULTING_PRODUCTS.find((product) => product.tutorKey === tutorKey)?.slug;
  if (!slug) return null;
  const [product] = await db
    .select()
    .from(satProductsTable)
    .where(and(eq(satProductsTable.slug, slug), eq(satProductsTable.active, true)))
    .limit(1);
  return product ?? null;
}

async function consultingCreditProductIds(tutor: {
  name: string;
  email: string;
  userId: string | null;
}): Promise<string[]> {
  const tutorKey = collegeConsultingTutorKeyForProfile(tutor);
  if (!tutorKey) return [];
  const rows = await db
    .select({ id: satProductsTable.id })
    .from(satProductsTable)
    .where(inArray(satProductsTable.slug, consultingSlugsForTutorKey(tutorKey)));
  return rows.map((row) => row.id);
}

async function studentCourseForBooking(userId: string): Promise<{ id: string; subject: string }> {
  const memberships = await db
    .select({ id: courseMembershipsTable.courseId, subject: courseMembershipsTable.subject })
    .from(courseMembershipsTable)
    .where(
      and(
        eq(courseMembershipsTable.userId, userId),
        eq(courseMembershipsTable.membershipRole, "student"),
      ),
    );
  const membership = memberships.find((item) => subjectFamily(item.subject) === "sat" || item.subject === "all");
  if (!membership) throw new BookingError(409, "SAT_MEMBERSHIP_REQUIRED", "An active SAT student membership is required to book.");
  return { id: membership.id, subject: membership.subject === "all" ? "SAT" : membership.subject };
}

async function bookingSessionShape(
  session: typeof sessionsTable.$inferSelect,
  extras: { creditRestored?: boolean | null } = {},
) {
  const [tutorProfile] = session.tutorUserId
    ? await db
        .select({
          id: tutorProfilesTable.id,
          name: tutorProfilesTable.name,
          email: tutorProfilesTable.email,
        })
        .from(tutorProfilesTable)
        .where(eq(tutorProfilesTable.userId, session.tutorUserId))
        .limit(1)
    : [];
  const meetingContext = await loadMeetingContext([session]);
  return {
    id: session.id,
    courseId: session.courseId,
    tutorProfileId: tutorProfile?.id ?? null,
    tutorName: tutorProfile?.name ?? null,
    dateTime: session.dateTime,
    timezone: session.timezone,
    subject: session.subject,
    title: session.title,
    durationMinutes: session.durationMinutes,
    bookingStatus: session.bookingStatus,
    meetingUrl: meetingUrlFromContext(session, meetingContext, {
      name: tutorProfile?.name,
      email: tutorProfile?.email,
    }),
    calendarEventUrl: calendarEventUrlForSession(session),
    cancellationReason: session.cancellationReason,
    ...(extras.creditRestored !== undefined
      ? { creditRestored: extras.creditRestored }
      : {}),
  };
}

function scheduleNikaNeelPayout(
  event: NikaPayoutEvent,
  session: NikaPayoutSession,
  tutorProfileId?: string | null,
): void {
  scheduleNikaPayoutWebhook({
    event,
    session,
    tutorProfileId,
    resolveTutorProfileId: nikaPayoutTutorProfileId,
  });
}

/** Confirms the session tutor is the user on Nika's fixed tutor profile. */
async function nikaPayoutTutorProfileId(tutorUserId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: tutorProfilesTable.id })
    .from(tutorProfilesTable)
    .where(
      and(
        eq(tutorProfilesTable.id, NIKA_TUTOR_PROFILE_ID),
        eq(tutorProfilesTable.userId, tutorUserId),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

async function sessionForActor(sessionId: string, user: AppUser) {
  const [session] = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.id, sessionId))
    .limit(1);
  if (!session || !session.clientUserId) throw new BookingError(404, "SESSION_NOT_FOUND", "Booking session not found.");
  const subjectUserId = await dataSubjectUserId(user);
  const allowed =
    user.role === "administrator" ||
    session.clientUserId === subjectUserId ||
    (user.role === "tutor" && session.tutorUserId === user.id);
  if (!allowed) throw new BookingError(404, "SESSION_NOT_FOUND", "Booking session not found.");
  return session;
}

function sendBookingError(error: unknown, res: Response): void {
  if (
    error instanceof BookingError ||
    error instanceof BookingServiceError ||
    error instanceof SlotHoldConflict
  ) {
    res.status(error.status).json({ code: error.code, error: error.message });
    return;
  }
  res.status(500).json({ error: "Booking service temporarily unavailable" });
}

function sendCalendarOAuthPage(
  res: Response,
  status: number,
  options: {
    success?: boolean;
    outcome?: CalendarOAuthOutcome;
    message?: string;
    returnTo?: string;
    redirectUri?: string;
  },
): void {
  res.status(status).type("html").send(googleCalendarCompletionHtml(options));
}

router.get(
  "/calendar/oauth/callback",
  async (req: AuthedRequest, res): Promise<void> => {
    const forwardedUriHeader = req.get("x-forwarded-uri")?.split(",")[0]?.trim();
    const invokeQuery = req.get("x-invoke-query")?.split(",")[0]?.trim();
    const callbackQuery = readCalendarCallbackQuery({
      query: req.query as Record<string, unknown>,
      url: req.url,
      originalUrl: req.originalUrl,
      forwardedUri: forwardedUriHeader,
    });
    if (!callbackQuery.state && !callbackQuery.code && !callbackQuery.error && invokeQuery) {
      Object.assign(
        callbackQuery,
        readCalendarCallbackQuery({
          forwardedUri: `/?${invokeQuery}`,
        }),
      );
    }
    const state = callbackQuery.state;
    const code = callbackQuery.code;
    const providerError = callbackQuery.error;
    const providerErrorDescription = callbackQuery.errorDescription;
    const logCallback = (
      level: "info" | "warn" | "error",
      reason: string,
      extra: Record<string, unknown> = {},
    ) => {
      req.log?.[level](
        {
          event: "calendar.oauth.callback",
          reason,
          querySource: callbackQuery.source,
          queryKeys: callbackQuery.keys,
          hasState: Boolean(state),
          hasCode: Boolean(code),
          providerError: providerError || undefined,
          ...extra,
        },
        `Calendar OAuth callback ${reason}`,
      );
    };
    if (!state) {
      logCallback("warn", "missing_state");
      sendCalendarOAuthPage(res, 400, {
        success: false,
        outcome: "failed",
        message:
          "Calendar callback reached Google's return URL without an OAuth state. If Google showed a redirect URI error, allowlist exactly: " +
          CANONICAL_GOOGLE_CALENDAR_REDIRECT_URI,
      });
      return;
    }
    const inspected = inspectCalendarOAuthState(state);
    if (!inspected.ok) {
      const failure = calendarOAuthStateFailureMessage(inspected.reason);
      logCallback("warn", `invalid_state_${inspected.reason}`, {
        outcome: failure.outcome,
      });
      sendCalendarOAuthPage(res, 400, {
        success: false,
        outcome: failure.outcome,
        message: failure.message,
        redirectUri: CANONICAL_GOOGLE_CALENDAR_REDIRECT_URI,
      });
      return;
    }
    const stateData = inspected.data;
    const exchangeRedirectUri =
      stateData.redirectUri ||
      resolveGoogleCalendarRedirectUri() ||
      CANONICAL_GOOGLE_CALENDAR_REDIRECT_URI;
    if (stateData.purpose === "admin_reconnect") {
      const consumed = await consumeCalendarOAuthNonce({
        nonce: stateData.nonce,
        tutorProfileId: stateData.tutorProfileId,
      });
      if (!consumed.ok) {
        const failure = calendarOAuthNonceFailureMessage(consumed.reason);
        logCallback("warn", `nonce_${consumed.reason}`, {
          outcome: failure.outcome,
          tutorProfileId: stateData.tutorProfileId,
        });
        sendCalendarOAuthPage(res, 400, {
          success: false,
          outcome: failure.outcome,
          message: failure.message,
          returnTo: stateData.returnTo,
          redirectUri: exchangeRedirectUri,
        });
        return;
      }
    }
    if (providerError) {
      const classified = classifyGoogleProviderError(
        providerError,
        providerErrorDescription,
      );
      logCallback("warn", "provider_error", {
        outcome: classified.outcome,
        tutorProfileId: stateData.tutorProfileId,
        appUserId: stateData.appUserId,
        redirectUri: exchangeRedirectUri,
      });
      sendCalendarOAuthPage(res, 400, {
        success: false,
        outcome: classified.outcome,
        message: classified.message,
        returnTo: stateData.returnTo,
        redirectUri: exchangeRedirectUri,
      });
      return;
    }
    try {
      const resolved = await resolveCalendarProfileForOAuthState(stateData);
      const profile = resolved.profile;
      if (!profile) {
        logCallback("warn", "profile_not_found", {
          outcome: "rejected",
          tutorProfileId: stateData.tutorProfileId,
          appUserId: stateData.appUserId,
        });
        sendCalendarOAuthPage(res, 403, {
          success: false,
          outcome: "rejected",
          message: "Calendar authorization belongs to a different portal account.",
          returnTo: stateData.returnTo,
          redirectUri: exchangeRedirectUri,
        });
        return;
      }
      if (!code) {
        logCallback("warn", "missing_code", {
          tutorProfileId: profile.id,
          appUserId: stateData.appUserId,
        });
        sendCalendarOAuthPage(res, 400, {
          success: false,
          outcome: "failed",
          message:
            "Google did not return an authorization code. Start Connect again from the dashboard.",
          returnTo: stateData.returnTo,
          redirectUri: exchangeRedirectUri,
        });
        return;
      }
      const tokens = await exchangeGoogleCode(code, exchangeRedirectUri);
      if (
        !googleAccountMatchesPortalEmails(
          tokens.email,
          portalEmailsForGoogleMatch(profile),
        )
      ) {
        logCallback("warn", "email_mismatch", {
          outcome: "rejected",
          tutorProfileId: profile.id,
          appUserId: stateData.appUserId,
          remappedProfile: resolved.remapped,
        });
        sendCalendarOAuthPage(res, 403, {
          success: false,
          outcome: "rejected",
          message: calendarGoogleAccountMismatchMessage(
            profile.userEmail || profile.email,
            stateData.purpose,
          ),
          returnTo: stateData.returnTo,
          redirectUri: exchangeRedirectUri,
        });
        return;
      }
      let connection;
      try {
        connection = await persistGoogleCalendarConnection(profile.id, tokens);
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === GOOGLE_CALENDAR_REFRESH_TOKEN_MISSING
        ) {
          throw new CalendarOAuthError(
            "failed",
            "Google did not return a refresh token, so this calendar connection would expire. Start Connect again and grant offline access.",
          );
        }
        throw error;
      }
      const verificationStart = new Date();
      const storedRefreshToken = connection.encryptedRefreshToken
        ? decryptCalendarToken(connection.encryptedRefreshToken)
        : tokens.refreshToken;
      const probe = await callGoogleCalendarRecovering({
        accessToken: tokens.accessToken,
        refreshToken: storedRefreshToken,
        call: (token) =>
          listGoogleBusyWindows(
            token,
            "primary",
            verificationStart,
            new Date(verificationStart.getTime() + 60_000),
          ),
      });
      const probeOutcome = calendarOAuthProbeOutcome(probe);
      if (probeOutcome === "reconnect") {
        const reason = probe.ok ? "refresh_rejected" : probe.reason;
        const applied = await applyCalendarDisconnectDecision(
          profile.id,
          connection.id,
          connection,
          Boolean(storedRefreshToken),
          reason,
        );
        if (applied === "revoke" || applied === "disconnect") {
          logCallback("warn", "probe_refresh_rejected", {
            outcome: "expired",
            tutorProfileId: profile.id,
            appUserId: stateData.appUserId,
            reason,
          });
          throw new CalendarOAuthError(
            "expired",
            "Google revoked this calendar refresh token. Reconnect from the dashboard.",
          );
        }
        await recordCalendarFreeBusyCheck({
          tutorProfileId: profile.id,
          ok: false,
          reason,
          checkedAt: verificationStart,
        });
        logCallback("warn", "probe_disconnect_kept_grant", {
          outcome: "connected",
          tutorProfileId: profile.id,
          appUserId: stateData.appUserId,
          reason,
        });
      }
      if (probeOutcome === "rejected") {
        await recordCalendarFreeBusyCheck({
          tutorProfileId: profile.id,
          ok: false,
          reason: probe.ok ? "calendar_check_failed" : probe.reason,
          checkedAt: verificationStart,
        });
        logCallback("warn", "probe_auth_kept_grant", {
          outcome: "rejected",
          tutorProfileId: profile.id,
          appUserId: stateData.appUserId,
          reason: probe.ok ? undefined : probe.reason,
        });
        throw new CalendarOAuthError(
          "rejected",
          "Google Calendar is missing free/busy or Accepted Admissions calendar access. Reconnect and grant the requested access.",
        );
      }
      if (probe.ok && probe.refreshed) {
        await saveRefreshedGoogleAccessToken(
          connection.id,
          probe.accessToken,
          probe.expiresIn,
          new Date(),
          probe.rotatedRefreshToken,
        );
      } else if (!probe.ok) {
        await recordCalendarFreeBusyCheck({
          tutorProfileId: profile.id,
          ok: false,
          reason: probe.reason,
          checkedAt: verificationStart,
        });
        logCallback("warn", "probe_transient_kept_grant", {
          outcome: "connected",
          tutorProfileId: profile.id,
          appUserId: stateData.appUserId,
          reason: probe.reason,
        });
      }
      if (probe.ok) {
        await recordCalendarFreeBusyCheck({
          tutorProfileId: profile.id,
          ok: true,
          checkedAt: verificationStart,
        });
      }
      try {
        const appCalendarId = await ensureAcceptedAdmissionsCalendar(
          probe.ok ? probe.accessToken : tokens.accessToken,
          connection.appCalendarId,
        );
        const scopesToRecord = grantLacksAppCreatedCalendar(connection.grantedScopes)
          ? tokens.scope?.trim() || GOOGLE_CALENDAR_SCOPES.join(" ")
          : null;
        await saveAcceptedAdmissionsCalendarId(
          connection.id,
          appCalendarId,
          new Date(),
          scopesToRecord,
        );
      } catch (error) {
        const status = error instanceof GoogleCalendarRequestError ? error.status : undefined;
        logCallback("warn", "app_calendar_unavailable", {
          outcome: "failed",
          tutorProfileId: profile.id,
          appUserId: stateData.appUserId,
          status,
        });
        throw new CalendarOAuthError(
          "failed",
          "Accepted Admissions could not create its calendar in this Google account. Reconnect and grant the requested access.",
        );
      }
      logCallback("info", "connected", {
        outcome: "connected",
        tutorProfileId: profile.id,
        appUserId: stateData.appUserId,
        remappedProfile: resolved.remapped,
        redirectUri: exchangeRedirectUri,
      });
      sendCalendarOAuthPage(res, 200, {
        success: true,
        outcome: "connected",
        returnTo: stateData.returnTo,
        redirectUri: exchangeRedirectUri,
      });
    } catch (error) {
      const oauthError =
        error instanceof CalendarOAuthError
          ? error
          : new CalendarOAuthError(
              "failed",
              error instanceof Error
                ? `Google Calendar authorization failed (${error.name}). Close this window and try again.`
                : "Google Calendar authorization failed. Close this window and try again.",
            );
      logCallback(oauthError.outcome === "unavailable" ? "warn" : "error", "callback_exception", {
        outcome: oauthError.outcome,
        tutorProfileId: stateData.tutorProfileId,
        appUserId: stateData.appUserId,
        redirectUri: exchangeRedirectUri,
        errorName: error instanceof Error ? error.name : typeof error,
      });
      sendCalendarOAuthPage(res, oauthError.outcome === "unavailable" ? 502 : 400, {
        success: false,
        outcome: oauthError.outcome,
        message: oauthError.message,
        returnTo: stateData.returnTo,
        redirectUri: exchangeRedirectUri,
      });
    }
  },
);

function publicProductShape(product: {
  id: string;
  slug: string;
  name: string;
  description: string;
  durationHours: unknown;
  totalPriceCents: number;
  effectiveHourlyRateCents: number;
}) {
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    description: product.description,
    durationHours: product.durationHours,
    totalPriceCents: product.totalPriceCents,
    effectiveHourlyRateCents: product.effectiveHourlyRateCents,
  };
}

function publicSatProductForViewer(
  product: {
    id: string;
    slug: string;
    name: string;
    description: string;
    durationHours: unknown;
    totalPriceCents: number;
    effectiveHourlyRateCents: number;
  },
  user: { clerkUserId?: string | null; email?: string | null },
) {
  const shape = publicProductShape(product);
  const tutorKey = satTutorKeyForSlug(product.slug);
  if (!tutorKey) return shape;
  return {
    ...shape,
    description: displayedSatDescription(
      { slug: product.slug, description: product.description, durationHours: Number(product.durationHours) },
      user,
    ),
    totalPriceCents: displayedSatPriceCents(
      { slug: product.slug, durationHours: Number(product.durationHours), totalPriceCents: product.totalPriceCents },
      user,
    ),
    effectiveHourlyRateCents: isSatBundleHours(Number(product.durationHours))
      ? satBundleHourlyCents(displayedSatHourlyCents(tutorKey, user))
      : displayedSatHourlyCents(tutorKey, user),
  };
}

async function appendLiveCheckoutTestProduct<T extends { slug: string }>(
  products: T[],
  user: { email?: string | null; role?: string | null },
): Promise<Array<T | ReturnType<typeof publicProductShape>>> {
  if (!canBuySamaLiveCheckoutTest(user)) return products;
  if (products.some((product) => product.slug === SAMA_LIVE_CHECKOUT_TEST_SLUG)) return products;
  const [row] = await db
    .select()
    .from(satProductsTable)
    .where(
      and(
        eq(satProductsTable.slug, SAMA_LIVE_CHECKOUT_TEST_SLUG),
        eq(satProductsTable.active, true),
      ),
    )
    .limit(1);
  if (!row) return products;
  return [...products, publicProductShape(row)];
}

router.get("/public/products", requireAppUser, async (req: AuthedRequest, res): Promise<void> => {
  const viewer = { email: req.appUser?.email, role: req.appUser?.role };
  const consultingCatalog =
    isNeelDharniUser(req.appUser?.id) ||
    (isSamaPostgradTestStudent(req.appUser) &&
      collegeConsultingServiceRequested(req.query.service));
  if (consultingCatalog) {
    const products = (
      await db
        .select()
        .from(satProductsTable)
        .where(
          and(
            eq(satProductsTable.active, true),
            inArray(satProductsTable.slug, [...COLLEGE_CONSULTING_SLUGS, ...NIKA_ESSAY_SLUGS]),
          ),
        )
        .orderBy(asc(satProductsTable.effectiveHourlyRateCents), asc(satProductsTable.name))
    ).filter((product) => !victoriaBookingRefused({ slug: product.slug }));
    res.json(await appendLiveCheckoutTestProduct(products.map(publicProductShape), viewer));
    return;
  }
  const products = (await listActiveSatTutorProducts()).filter((product) => {
    const tutorKey = satTutorKeyForSlug(product.slug);
    return Boolean(tutorKey && canBookSatTutor(tutorKey, req.appUser));
  });
  const hybridRows = await db
    .select()
    .from(satProductsTable)
    .where(
      and(
        eq(satProductsTable.active, true),
        inArray(
          satProductsTable.slug,
          SAT_PACKAGE_PRODUCTS.filter((product) => isSatHybridPackageSlug(product.slug)).map(
            (product) => product.slug,
          ),
        ),
      ),
    );
  const hybrids = hybridRows
    .filter((product) => canBuySatHybridPackage(product.slug, req.appUser))
    .map((product) => {
      const hybrid = satHybridPackageForSlug(product.slug)!;
      const quote = quoteSatPackageAllocations(hybrid.allocations, req.appUser);
      return {
        ...publicProductShape(product),
        description: hybrid.description,
        totalPriceCents: quote.packagePriceCents,
        effectiveHourlyRateCents: Math.round(quote.packagePriceCents / 10),
        regularPriceCents: quote.regularPriceCents,
        savingsCents: quote.savingsCents,
        allocations: compactPackageAllocations(quote.allocations),
      };
    });
  res.json(
    await appendLiveCheckoutTestProduct(
      [
        ...products.map((product) => publicSatProductForViewer(product, req.appUser!)),
        ...hybrids,
      ],
      viewer,
    ),
  );
});

router.get("/public/tutors", async (_req, res): Promise<void> => {
  await ensurePublicPlatformData();
  const [teamPage] = await db
    .select()
    .from(publicContentTable)
    .where(
      and(
        eq(publicContentTable.slug, "our-team"),
        eq(publicContentTable.status, "published"),
      ),
    )
    .limit(1);
  if (!teamPage || publicContentPublicationError(teamPage.pageType, teamPage)) {
    res.status(404).json({ error: "Published team content not found" });
    return;
  }
  const tutors = await db
    .select({
      id: tutorProfilesTable.id,
      name: tutorProfilesTable.name,
      title: tutorProfilesTable.title,
      photoUrl: tutorProfilesTable.photoUrl,
      photoAltText: tutorProfilesTable.photoAltText,
      biography: tutorProfilesTable.biography,
      subjects: tutorProfilesTable.subjects,
      linkedinUrl: tutorProfilesTable.linkedinUrl,
    })
    .from(tutorProfilesTable)
    .where(
      and(
        eq(tutorProfilesTable.active, true),
        eq(tutorProfilesTable.publicApproved, true),
      ),
    )
    .orderBy(asc(tutorProfilesTable.name));
  res.json(
    [...tutors]
      .sort((a, b) => {
        const aIndex = PUBLIC_TUTOR_ORDER.indexOf(a.name as (typeof PUBLIC_TUTOR_ORDER)[number]);
        const bIndex = PUBLIC_TUTOR_ORDER.indexOf(b.name as (typeof PUBLIC_TUTOR_ORDER)[number]);
        if (aIndex === -1 && bIndex === -1) return a.name.localeCompare(b.name);
        if (aIndex === -1) return 1;
        if (bIndex === -1) return -1;
        return aIndex - bIndex;
      })
      .map((tutor) => ({
        ...tutor,
        subjects: withSatTutorSpecialtyTags(
          tutor.subjects.filter(
            (subject) => subject.trim().toLowerCase() !== "college consulting",
          ),
          satTutorKeyForName(tutor.name),
        ),
        photoUrl: publicTeamPortrait(tutor.name, tutor.photoUrl),
      })),
  );
});

router.get("/public/content/:slug", async (req, res): Promise<void> => {
  await ensurePublicPlatformData();
  const [content] = await db
    .select()
    .from(publicContentTable)
    .where(
      and(
        eq(publicContentTable.slug, req.params.slug),
        eq(publicContentTable.status, "published"),
      ),
    )
    .limit(1);
  if (!content) {
    res.status(404).json({ error: "Published content not found" });
    return;
  }
  const publicationError = publicContentPublicationError(content.pageType, content);
  if (publicationError) {
    res.status(404).json({ error: "Published content not found" });
    return;
  }
  res.json({
    slug: content.slug,
    pageType: content.pageType,
    title: content.title,
    seoTitle: content.seoTitle,
    seoDescription: content.seoDescription,
    body: content.body,
  });
});

router.get(
  "/admin/tutors",
  requireAppUser,
  ensureRole(["administrator"]),
  async (_req: AuthedRequest, res): Promise<void> => {
    await ensureUpgradeSeedData();
    const tutors = await db
      .select(tutorProfileSelect)
      .from(tutorProfilesTable)
      .orderBy(asc(tutorProfilesTable.name));
    const ordered = [...tutors].sort((left, right) => {
      const leftIndex = PUBLIC_TUTOR_ORDER.indexOf(
        left.name as (typeof PUBLIC_TUTOR_ORDER)[number],
      );
      const rightIndex = PUBLIC_TUTOR_ORDER.indexOf(
        right.name as (typeof PUBLIC_TUTOR_ORDER)[number],
      );
      if (leftIndex === -1 && rightIndex === -1) return left.name.localeCompare(right.name);
      if (leftIndex === -1) return 1;
      if (rightIndex === -1) return -1;
      return leftIndex - rightIndex;
    });
    res.json(ordered);
  },
);

router.post(
  "/admin/tutors",
  requireAppUser,
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = stringField(body, "email").toLowerCase();
    if (!email || !email.includes("@") || email.length > 320) {
      res.status(400).json({ error: "A valid email is required to create a profile." });
      return;
    }
    const parsed = parseTutorProfileEditableFields(body, { requireName: true });
    if (parsed.error) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const publicApproved =
      typeof body.publicApproved === "boolean" ? body.publicApproved : false;
    const active = typeof body.active === "boolean" ? body.active : true;
    const bookingEligible =
      typeof body.bookingEligible === "boolean" ? body.bookingEligible : false;
    const title = parsed.updates.title ?? "Tutor";
    const proposed = {
      name: parsed.updates.name!,
      title,
      biography: parsed.updates.biography ?? null,
      photoUrl: parsed.updates.photoUrl ?? null,
      photoAltText: parsed.updates.photoAltText ?? null,
      linkedinUrl: parsed.updates.linkedinUrl ?? null,
      publicApproved,
    };
    const approvalError = tutorProfileApprovalError(proposed);
    if (approvalError) {
      res.status(400).json({ error: approvalError });
      return;
    }
    const [linkedUser] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(eq(usersTable.email, email))
      .limit(1);
    try {
      const [created] = await db
        .insert(tutorProfilesTable)
        .values({
          userId: linkedUser?.id ?? null,
          email,
          name: parsed.updates.name!,
          title,
          photoUrl: parsed.updates.photoUrl ?? null,
          photoAltText: parsed.updates.photoAltText ?? null,
          biography: parsed.updates.biography ?? null,
          tagline: parsed.updates.tagline ?? null,
          subjects: parsed.updates.subjects ?? [],
          linkedinUrl: parsed.updates.linkedinUrl ?? null,
          publicApproved,
          active,
          bookingEligible,
        })
        .returning(tutorProfileSelect);
      if (!created) {
        res.status(500).json({ error: "Could not create tutor profile" });
        return;
      }
      await syncLinkedUserDisplayName(linkedUser?.id, created.name);
      await db.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "public.tutor_created",
        entityType: "tutor_profile",
        entityId: created.id,
        metadata: { email: created.email, publicApproved: created.publicApproved },
      });
      res.status(201).json(created);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/unique|duplicate/i.test(message)) {
        res.status(409).json({ error: "A tutor profile already exists for that email." });
        return;
      }
      throw error;
    }
  },
);

router.patch(
  "/admin/tutors/:id",
  requireAppUser,
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const tutorId = typeof req.params.id === "string" ? req.params.id : "";
    if (!tutorId) {
      res.status(400).json({ error: "Tutor profile is required" });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const parsed = parseTutorProfileEditableFields(body);
    if (parsed.error) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const updates: Record<string, unknown> = {
      ...parsed.updates,
      updatedAt: new Date(),
    };
    for (const field of ["publicApproved", "active", "bookingEligible"] as const) {
      if (field in body && typeof body[field] === "boolean") updates[field] = body[field];
    }
    const [existing] = await db
      .select({
        userId: tutorProfilesTable.userId,
        name: tutorProfilesTable.name,
        title: tutorProfilesTable.title,
        photoUrl: tutorProfilesTable.photoUrl,
        photoAltText: tutorProfilesTable.photoAltText,
        biography: tutorProfilesTable.biography,
        linkedinUrl: tutorProfilesTable.linkedinUrl,
        publicApproved: tutorProfilesTable.publicApproved,
      })
      .from(tutorProfilesTable)
      .where(eq(tutorProfilesTable.id, tutorId))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    const proposed = { ...existing, ...updates };
    const approvalError = tutorProfileApprovalError(proposed);
    if (approvalError) {
      res.status(400).json({ error: approvalError });
      return;
    }
    const [saved] = await db
      .update(tutorProfilesTable)
      .set(updates)
      .where(eq(tutorProfilesTable.id, tutorId))
      .returning(tutorProfileSelect);
    if (!saved) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    await syncLinkedUserDisplayName(existing.userId, saved.name);
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "public.tutor_updated",
      entityType: "tutor_profile",
      entityId: saved.id,
      metadata: { publicApproved: saved.publicApproved },
    });
    res.json(saved);
  },
);

router.get(
  "/tutor/profile",
  requireAppUser,
  ensureRole(["tutor", "administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const profile = await resolveCalendarProfileForUser(req.appUser!, undefined, true);
    if (!profile) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    res.json({
      id: profile.id,
      email: profile.email,
      name: profile.name,
      title: profile.title,
      photoUrl: profile.photoUrl,
      photoAltText: profile.photoAltText,
      biography: profile.biography,
      tagline: profile.tagline,
      subjects: profile.subjects,
      linkedinUrl: profile.linkedinUrl,
      publicApproved: profile.publicApproved,
      active: profile.active,
      bookingEligible: profile.bookingEligible,
    });
  },
);

const TUTOR_OFFERED_AVAILABILITY_HORIZON_MS = 14 * 24 * 60 * 60 * 1000;

type OfferedAvailabilityBody = {
  from: string;
  to: string;
  timezone: string;
  providerStatus: "connected" | "disconnected" | "reconnect";
  offeredToClients: boolean;
  availabilityDependsOnClient: boolean;
  usesAdminCalendarFallback: boolean;
  lengths: { durationMinutes: number; slots: string[] }[];
};

async function offeredAvailabilityForProfile(
  profile: {
    id: string;
    name: string;
    email: string;
    userId: string | null;
    active: boolean;
    bookingEligible: boolean;
    calendarStatus?: string | null;
  },
  readOnly = false,
): Promise<{ body: OfferedAvailabilityBody; googleBusyTimesOmitted: boolean }> {
  const from = new Date();
  const to = new Date(from.getTime() + TUTOR_OFFERED_AVAILABILITY_HORIZON_MS);
  const onSharedRoster = sharedSatBookingTutorNames().includes(profile.name);
  // The client gates who may book this tutor. Slot math does not change.
  // Nika and consulting-only tutors are limited to approved clients.
  const consultingOnly = !onSharedRoster && consultingTutorAllowed(profile);
  const availabilityDependsOnClient =
    profile.name === NIKA_NAME || profile.name === SOPHIA_LAMAS_NAME || consultingOnly;
  const offeredToClients = tutorOfferedToClients(profile);
  if (!offeredToClients) {
    const [rule] = await db
      .select({ timezone: availabilityRulesTable.timezone })
      .from(availabilityRulesTable)
      .where(eq(availabilityRulesTable.tutorProfileId, profile.id))
      .limit(1);
    return {
      googleBusyTimesOmitted: false,
      body: {
        from: from.toISOString(),
        to: to.toISOString(),
        timezone: rule?.timezone ?? "UTC",
        providerStatus: "disconnected",
        offeredToClients: false,
        availabilityDependsOnClient,
        usesAdminCalendarFallback: false,
        lengths: BOOKABLE_PORTAL_DURATIONS.map((durationMinutes) => ({
          durationMinutes,
          slots: [],
        })),
      },
    };
  }
  // allowExistingSessionTutor keeps the slot math for this tutor's own
  // portal. offeredToClients above is the active and roster gate.
  // One free/busy read is reused for 60, 90, and 120 minute lengths.
  // Preview passes readOnly so expired holds, token refresh, and health
  // rows are left untouched.
  const context = await loadTutorSlotContext(
    profile.id,
    from,
    to,
    undefined,
    true,
    undefined,
    undefined,
    readOnly,
  );
  const results = BOOKABLE_PORTAL_DURATIONS.map((durationMinutes) =>
    projectTutorSlots(context, from, to, durationMinutes),
  );
  const first = results[0];
  // A live grant with a blank app calendar lists slots to students, then
  // booking returns 409. Hide those unbookable times and ask for reconnect.
  // A fully disconnected grant keeps the fixed-window slots students can book.
  const needsReconnect = results.some(
    (result) => result.access && !result.access.connection.appCalendarId?.trim(),
  );
  const connected = results.every((result) => result.providerConnected);
  let providerStatus: OfferedAvailabilityBody["providerStatus"] = needsReconnect
    ? "reconnect"
    : connected
      ? "connected"
      : "disconnected";
  let lengths = results.map((result, index) => ({
    durationMinutes: BOOKABLE_PORTAL_DURATIONS[index]!,
    slots: needsReconnect ? [] : result.slots,
  }));
  let googleBusyTimesOmitted = false;
  if (readOnly && !connected && !needsReconnect && profile.calendarStatus === "connected") {
    googleBusyTimesOmitted = true;
    const [stored] = await db
      .select({ appCalendarId: calendarConnectionsTable.appCalendarId })
      .from(calendarConnectionsTable)
      .where(
        and(
          eq(calendarConnectionsTable.tutorProfileId, profile.id),
          eq(calendarConnectionsTable.provider, "google"),
        ),
      )
      .limit(1);
    if (!stored?.appCalendarId?.trim()) {
      providerStatus = "reconnect";
      lengths = lengths.map((length) => ({ ...length, slots: [] }));
    } else {
      providerStatus = "connected";
    }
  }
  return {
    googleBusyTimesOmitted,
    body: {
      from: from.toISOString(),
      to: to.toISOString(),
      timezone: first?.rule.timezone ?? "UTC",
      providerStatus,
      offeredToClients: true,
      availabilityDependsOnClient,
      usesAdminCalendarFallback: context.usesAdminCalendarFallback,
      lengths,
    },
  };
}

router.get(
  "/tutor/offered-availability",
  requireAppUser,
  ensureRole(["tutor", "administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    // Own profile only. A tutorProfileId query cannot select another tutor.
    const profile = await resolveCalendarProfileForUser(req.appUser!, undefined, false);
    if (!profile) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    try {
      const offered = await offeredAvailabilityForProfile(profile, false);
      res.json(offered.body);
    } catch (error) {
      sendBookingError(error, res);
    }
  },
);

router.patch(
  "/tutor/profile",
  requireAppUser,
  ensureRole(["tutor", "administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const profile = await resolveCalendarProfileForUser(req.appUser!, undefined, true);
    if (!profile) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    if (profile.userId && profile.userId !== req.appUser!.id && req.appUser!.role !== "administrator") {
      res.status(403).json({ error: "Insufficient permission" });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const parsed = parseTutorProfileEditableFields(body);
    if (parsed.error) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    if (Object.keys(parsed.updates).length === 0) {
      res.status(400).json({ error: "Provide at least one profile field to update." });
      return;
    }
    if (
      parsed.updates.photoUrl &&
      !(parsed.updates.photoAltText ?? profile.photoAltText)?.trim()
    ) {
      res.status(400).json({
        error: "Add short alt text that describes the photo before saving it.",
      });
      return;
    }
    const proposed = {
      name: parsed.updates.name ?? profile.name,
      title: parsed.updates.title ?? profile.title,
      biography: parsed.updates.biography === undefined ? profile.biography : parsed.updates.biography,
      photoUrl: parsed.updates.photoUrl === undefined ? profile.photoUrl : parsed.updates.photoUrl,
      photoAltText:
        parsed.updates.photoAltText === undefined
          ? profile.photoAltText
          : parsed.updates.photoAltText,
      linkedinUrl:
        parsed.updates.linkedinUrl === undefined
          ? profile.linkedinUrl
          : parsed.updates.linkedinUrl,
      publicApproved: profile.publicApproved,
    };
    const approvalError = tutorProfileApprovalError(proposed);
    if (approvalError) {
      res.status(400).json({ error: approvalError });
      return;
    }
    const [saved] = await db
      .update(tutorProfilesTable)
      .set({
        ...parsed.updates,
        userId: profile.userId ?? req.appUser!.id,
        updatedAt: new Date(),
      })
      .where(eq(tutorProfilesTable.id, profile.id))
      .returning(tutorProfileSelect);
    if (!saved) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    await syncLinkedUserDisplayName(profile.userId ?? req.appUser!.id, saved.name);
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "tutor.profile_updated",
      entityType: "tutor_profile",
      entityId: saved.id,
      metadata: {
        fields: Object.keys(parsed.updates),
      },
    });
    res.json(saved);
  },
);

router.get(
  "/admin/tutors/:id/date-hours",
  requireAppUser,
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const tutorId = typeof req.params.id === "string" ? req.params.id : "";
    const [rule] = await db
      .select({
        tutorProfileId: availabilityRulesTable.tutorProfileId,
        timezone: availabilityRulesTable.timezone,
        weeklyHours: availabilityRulesTable.weeklyHours,
        dateHours: availabilityRulesTable.dateHours,
        bookingNoticeMinutes: availabilityRulesTable.bookingNoticeMinutes,
        bufferMinutes: availabilityRulesTable.bufferMinutes,
        updatedAt: availabilityRulesTable.updatedAt,
      })
      .from(availabilityRulesTable)
      .where(eq(availabilityRulesTable.tutorProfileId, tutorId))
      .limit(1);
    if (!rule) {
      res.status(404).json({ error: "This tutor has no availability rule." });
      return;
    }
    res.json(rule);
  },
);

router.put(
  "/admin/tutors/:id/date-hours",
  requireAppUser,
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const tutorId = typeof req.params.id === "string" ? req.params.id : "";
    const body = (req.body ?? {}) as Record<string, unknown>;
    const parsed = parseDateHours(body.dateHours);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const saved = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(availabilityRulesTable)
        .set({ dateHours: parsed.dateHours, updatedAt: new Date() })
        .where(eq(availabilityRulesTable.tutorProfileId, tutorId))
        .returning({
          tutorProfileId: availabilityRulesTable.tutorProfileId,
          dateHours: availabilityRulesTable.dateHours,
          updatedAt: availabilityRulesTable.updatedAt,
        });
      if (!updated) return null;
      await tx.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "availability.date_hours_updated",
        entityType: "tutor_profile",
        entityId: tutorId,
        metadata: { dates: Object.keys(parsed.dateHours) },
      });
      return updated;
    });
    if (!saved) {
      res.status(404).json({ error: "This tutor has no availability rule." });
      return;
    }
    const [readBack] = await db
      .select({
        tutorProfileId: availabilityRulesTable.tutorProfileId,
        dateHours: availabilityRulesTable.dateHours,
        updatedAt: availabilityRulesTable.updatedAt,
      })
      .from(availabilityRulesTable)
      .where(eq(availabilityRulesTable.tutorProfileId, tutorId))
      .limit(1);
    res.json(readBack ?? saved);
  },
);

router.get(
  "/admin/tutors/:tutorId/preview",
  requireAppUser,
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const tutorId = typeof req.params.tutorId === "string" ? req.params.tutorId : "";
    const [profile] = await db
      .select()
      .from(tutorProfilesTable)
      .where(eq(tutorProfilesTable.id, tutorId))
      .limit(1);
    if (!profile?.userId) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    const [linked] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, profile.userId))
      .limit(1);
    if (!linked) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    const tutorUser: AppUser = { ...linked, role: "tutor" };
    const [rule] = await db
      .select({
        timezone: availabilityRulesTable.timezone,
        dateHours: availabilityRulesTable.dateHours,
        recurringHours: availabilityRulesTable.recurringHours,
      })
      .from(availabilityRulesTable)
      .where(eq(availabilityRulesTable.tutorProfileId, profile.id))
      .limit(1);
    const mayEditDates = tutorMayEditOwnDateHours(profile.id);
    const [connection] = await db
      .select({ status: calendarConnectionsTable.status })
      .from(calendarConnectionsTable)
      .where(
        and(
          eq(calendarConnectionsTable.tutorProfileId, profile.id),
          eq(calendarConnectionsTable.provider, "google"),
        ),
      )
      .limit(1);
    let offeredAvailability: OfferedAvailabilityBody | null = null;
    let offeredAvailabilityError = false;
    let googleBusyTimesOmitted = false;
    try {
      const offered = await offeredAvailabilityForProfile(
        {
          id: profile.id,
          name: profile.name,
          email: profile.email,
          userId: profile.userId,
          active: profile.active,
          bookingEligible: profile.bookingEligible,
          calendarStatus: profile.calendarStatus,
        },
        true,
      );
      offeredAvailability = offered.body;
      googleBusyTimesOmitted = offered.googleBusyTimesOmitted;
    } catch {
      offeredAvailabilityError = true;
    }
    const dashboard = await dashboardDataForUser(tutorUser);
    const reviewQueue = await listReviewQueueForUser(tutorUser);
    res.json({
      tutorProfileId: profile.id,
      readOnly: true as const,
      dashboard,
      reviewQueue,
      dateHours:
        mayEditDates && rule
          ? selfServeDateHoursView({
              tutorProfileId: profile.id,
              timezone: rule.timezone,
              dateHours: storedDateHours(rule.dateHours),
              recurringHours: normalizeRecurringHours(rule.recurringHours),
            })
          : null,
      dateHoursUnavailable: mayEditDates && !rule,
      offeredAvailability,
      offeredAvailabilityError,
      googleBusyTimesOmitted,
      calendar: {
        status: connection?.status === "connected" ? "connected" : "disconnected",
      },
    });
  },
);

async function selfServeAvailabilityTutor(req: AuthedRequest) {
  if (req.temporaryTutorAlias) return null;
  const profile = await resolveCalendarProfileForUser(req.appUser!, undefined, false);
  if (!profile || !tutorMayEditOwnDateHours(profile.id)) return null;
  return profile;
}

function storedDateHours(value: unknown): Record<string, AvailabilityWindow[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, AvailabilityWindow[]>;
}

router.get(
  "/tutor/date-hours",
  requireAppUser,
  ensureRole(["tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const profile = await selfServeAvailabilityTutor(req);
    if (!profile) {
      res.status(403).json({ error: "You cannot edit booking availability." });
      return;
    }
    const [rule] = await db
      .select({
        timezone: availabilityRulesTable.timezone,
        dateHours: availabilityRulesTable.dateHours,
        recurringHours: availabilityRulesTable.recurringHours,
      })
      .from(availabilityRulesTable)
      .where(eq(availabilityRulesTable.tutorProfileId, profile.id))
      .limit(1);
    if (!rule) {
      res.status(404).json({ error: "This tutor has no availability rule." });
      return;
    }
    res.json(
      selfServeDateHoursView({
        tutorProfileId: profile.id,
        timezone: rule.timezone,
        dateHours: storedDateHours(rule.dateHours),
        recurringHours: normalizeRecurringHours(rule.recurringHours),
      }),
    );
  },
);

router.put(
  "/tutor/date-hours",
  requireAppUser,
  ensureRole(["tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const profile = await selfServeAvailabilityTutor(req);
    if (!profile) {
      res.status(403).json({ error: "You cannot edit booking availability." });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.recurringHours !== undefined) {
      const parsedWeekly = parseRecurringHours(body.recurringHours);
      if (!parsedWeekly.ok) {
        res.status(400).json({ error: parsedWeekly.error });
        return;
      }
      const weeklyError = selfServeRecurringError(parsedWeekly.recurringHours);
      if (weeklyError) {
        res.status(400).json({ error: weeklyError });
        return;
      }
      const [weeklyRule] = await db
        .select({ id: availabilityRulesTable.id })
        .from(availabilityRulesTable)
        .where(eq(availabilityRulesTable.tutorProfileId, profile.id))
        .limit(1);
      if (!weeklyRule) {
        res.status(404).json({ error: "This tutor has no availability rule." });
        return;
      }
      const [savedWeekly] = await db
        .update(availabilityRulesTable)
        .set({ recurringHours: parsedWeekly.recurringHours, updatedAt: new Date() })
        .where(eq(availabilityRulesTable.tutorProfileId, profile.id))
        .returning({
          timezone: availabilityRulesTable.timezone,
          dateHours: availabilityRulesTable.dateHours,
          recurringHours: availabilityRulesTable.recurringHours,
        });
      await db.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "availability.recurring_hours_updated",
        entityType: "tutor_profile",
        entityId: profile.id,
        metadata: { weekdays: Object.keys(parsedWeekly.recurringHours.days) },
      });
      res.json(
        selfServeDateHoursView({
          tutorProfileId: profile.id,
          timezone: savedWeekly!.timezone,
          dateHours: storedDateHours(savedWeekly!.dateHours),
          recurringHours: normalizeRecurringHours(savedWeekly!.recurringHours),
        }),
      );
      return;
    }
    const parsed = parseDateHours(body.dateHours);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    if (Object.keys(parsed.dateHours).length === 0) {
      res.status(400).json({ error: "Choose a date to update." });
      return;
    }
    const [rule] = await db
      .select({
        timezone: availabilityRulesTable.timezone,
        dateHours: availabilityRulesTable.dateHours,
      })
      .from(availabilityRulesTable)
      .where(eq(availabilityRulesTable.tutorProfileId, profile.id))
      .limit(1);
    if (!rule) {
      res.status(404).json({ error: "This tutor has no availability rule." });
      return;
    }
    const dateError = selfServeDateHoursError(parsed.dateHours, { timeZone: rule.timezone });
    if (dateError) {
      res.status(400).json({ error: dateError });
      return;
    }
    const merged = mergeDateHours(storedDateHours(rule.dateHours), parsed.dateHours);
    const saved = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(availabilityRulesTable)
        .set({ dateHours: merged, updatedAt: new Date() })
        .where(eq(availabilityRulesTable.tutorProfileId, profile.id))
        .returning({
          timezone: availabilityRulesTable.timezone,
          dateHours: availabilityRulesTable.dateHours,
          recurringHours: availabilityRulesTable.recurringHours,
        });
      if (!updated) return null;
      await tx.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "availability.date_hours_updated",
        entityType: "tutor_profile",
        entityId: profile.id,
        metadata: { dates: Object.keys(parsed.dateHours) },
      });
      return updated;
    });
    if (!saved) {
      res.status(404).json({ error: "This tutor has no availability rule." });
      return;
    }
    res.json(
      selfServeDateHoursView({
        tutorProfileId: profile.id,
        timezone: saved.timezone,
        dateHours: storedDateHours(saved.dateHours),
        recurringHours: normalizeRecurringHours(saved.recurringHours),
      }),
    );
  },
);

router.get(
  "/admin/public-content",
  requireAppUser,
  ensureRole(["administrator"]),
  async (_req: AuthedRequest, res): Promise<void> => {
    await ensureUpgradeSeedData();
    res.json(
      await db
        .select()
        .from(publicContentTable)
        .orderBy(asc(publicContentTable.slug)),
    );
  },
);

router.patch(
  "/admin/public-content/:slug",
  requireAppUser,
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const slug = typeof req.params.slug === "string" ? req.params.slug : "";
    if (!slug) {
      res.status(400).json({ error: "Public content slug is required" });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const [existing] = await db
      .select()
      .from(publicContentTable)
      .where(eq(publicContentTable.slug, slug))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Public content not found" });
      return;
    }
    const updates: Record<string, unknown> = { updatedAt: new Date(), updatedBy: req.appUser!.id };
    for (const field of ["title", "seoTitle", "seoDescription"] as const) {
      if (field in body && (typeof body[field] === "string" || body[field] === null)) {
        updates[field] = body[field];
      }
    }
    if ("body" in body && body.body && typeof body.body === "object" && !Array.isArray(body.body)) {
      updates.body = body.body;
    }
    if ("status" in body && ["draft", "published", "archived"].includes(String(body.status))) {
      updates.status = body.status;
      updates.publishedAt = body.status === "published" ? new Date() : null;
    }
    const proposed = {
      pageType: existing.pageType,
      title: updates.title ?? existing.title,
      seoTitle: updates.seoTitle ?? existing.seoTitle,
      seoDescription: updates.seoDescription ?? existing.seoDescription,
      body: updates.body ?? existing.body,
    };
    if (updates.status === "published" || (updates.status === undefined && existing.status === "published")) {
      const publicationError = publicContentPublicationError(existing.pageType, proposed);
      if (publicationError) {
        res.status(400).json({ error: publicationError });
        return;
      }
    }
    const [saved] = await db
      .update(publicContentTable)
      .set(updates)
      .where(eq(publicContentTable.slug, slug))
      .returning();
    if (!saved) {
      res.status(404).json({ error: "Public content not found" });
      return;
    }
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "public.content_updated",
      entityType: "public_content",
      entityId: saved.id,
      metadata: { slug: saved.slug, status: saved.status },
    });
    res.json(saved);
  },
);

router.post("/public/client-requests", async (req, res): Promise<void> => {
  const ip = req.ip || "unknown";
  const now = Date.now();
  const lastRequest = requestRateLimit.get(ip) ?? 0;
  if (now - lastRequest < 60_000) {
    res.status(429).json({ error: "Please wait before sending another request." });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const verdict = clientRequestSpamVerdict(body);
  if (verdict.kind === "honeypot") {
    // Hidden field filled: look like a normal success, but save and send nothing.
    requestRateLimit.set(ip, now);
    console.warn({ event: "client_request.honeypot", msg: "Client request dropped by honeypot" });
    res.status(201).json({
      id: randomUUID(),
      status: "received",
      message: "Thanks — we received your request.",
    });
    return;
  }
  const requiredFields = [
    "guardianName",
    "studentName",
    "email",
    "phone",
    "gradeOrGraduationYear",
    "currentSchool",
    "serviceRequested",
    "goals",
    "schedulingAvailability",
    "referralSource",
  ];
  if (
    requiredFields.some((field) => !stringField(body, field)) ||
    body.consentToContact !== true ||
    body.privacyAcknowledged !== true
  ) {
    res.status(400).json({
      error: "Complete all required fields and accept contact and privacy terms.",
    });
    return;
  }
  const email = stringField(body, "email").toLowerCase();
  const phone = stringField(body, "phone").replace(/[^\d+]/g, "");
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    phone.replace(/\D/g, "").length < 10
  ) {
    res.status(400).json({ error: "Enter a valid email address and phone number." });
    return;
  }
  if (verdict.kind === "invalid") {
    res.status(400).json({ error: verdict.error });
    return;
  }
  const lead = {
    guardianName: stringField(body, "guardianName"),
    studentName: stringField(body, "studentName"),
    email,
    phone,
    gradeOrGraduationYear: stringField(body, "gradeOrGraduationYear"),
    currentSchool: stringField(body, "currentSchool"),
    serviceRequested: stringField(body, "serviceRequested"),
    currentSatTotal: stringField(body, "currentSatTotal") || null,
    currentReadingWriting: stringField(body, "currentReadingWriting") || null,
    currentMath: stringField(body, "currentMath") || null,
    targetSatScore: stringField(body, "targetSatScore") || null,
    plannedTestDate: stringField(body, "plannedTestDate") || null,
    goals: stringField(body, "goals"),
    schedulingAvailability: stringField(body, "schedulingAvailability"),
    referralSource: stringField(body, "referralSource"),
    consentToContact: true,
    privacyAcknowledged: true,
    sourcePage: stringField(body, "sourcePage") || "/client-request",
  };
  const [saved] = await db
    .insert(clientRequestsTable)
    .values(lead)
    .returning({ id: clientRequestsTable.id });
  requestRateLimit.set(ip, now);
  try {
    await sendGuidanceRequestAdminEmail(lead);
  } catch (error) {
    console.error({
      event: "guidance_request.email_failed",
      error: error instanceof Error ? error.message : error,
      msg: "Guidance request email threw after the row was saved",
    });
  }
  res.status(201).json({
    id: saved!.id,
    status: "received",
    message: "Thanks — we received your request.",
  });
});

function preworkReminderAuthorized(authorization: string | undefined): boolean {
  const secret = process.env.PREWORK_REMINDER_SECRET?.trim() ?? "";
  if (!secret) return false;
  const match = authorization?.match(/^Bearer\s+(\S+)$/i);
  const provided = match?.[1] ?? "";
  const received = Buffer.from(provided);
  const expected = Buffer.from(secret);
  if (received.length === 0 || received.length !== expected.length) return false;
  return timingSafeEqual(received, expected);
}

router.post("/internal/prework-reminders/run", async (req, res): Promise<void> => {
  if (!preworkReminderAuthorized(req.header("authorization"))) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  try {
    const result = await runPreworkReminders({ now: new Date() });
    res.json({
      ok: true,
      considered: result.considered,
      sent: result.sent,
      alreadySent: result.alreadySent,
      skipped: result.skipped,
      failed: result.failed,
    });
  } catch (error) {
    req.log?.error({ err: error }, "prework reminder run failed");
    res.status(500).json({ error: "Pre-work reminders could not be sent" });
  }
});

router.post("/internal/session-reminders/run", async (req, res): Promise<void> => {
  if (!preworkReminderAuthorized(req.header("authorization"))) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  try {
    const result = await runSessionReminders({ now: new Date() });
    res.json({
      ok: true,
      considered: result.considered,
      sent: result.sent,
      alreadySent: result.alreadySent,
      skipped: result.skipped,
      failed: result.failed,
    });
  } catch (error) {
    req.log?.error({ err: error }, "session reminder run failed");
    res.status(500).json({ error: "Session reminders could not be sent" });
  }
});

router.use(requireAppUser);
router.use((req: AuthedRequest, res: Response, next: () => void) => {
  if (
    req.appUser?.role === "viewer" &&
    !["GET", "HEAD", "OPTIONS"].includes(req.method)
  ) {
    res.status(403).json({
      code: "VIEW_ONLY",
      error: "This account is view-only and cannot modify portal data.",
    });
    return;
  }
  next();
});
router.use(clientIntakeRouter);
router.use(satBankRouter);

router.get(
  "/tutor/curriculum",
  ensureRole(["tutor", "administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    await ensureSeedData();
    await ensureUpgradeSeedData();
    const user = req.appUser!;
    const courseIds = await visibleCourseIds(user);
    const courseFilter =
      courseIds.length > 0
        ? inArray(coursesTable.id, courseIds)
        : sql`false`;
    const [courses, sessionRows, assignmentRows, libraryAssets, satBankCollections] =
      await Promise.all([
        db.select().from(coursesTable).where(courseFilter).orderBy(asc(coursesTable.title)),
        db
          .select({ session: sessionsTable })
          .from(sessionsTable)
          .innerJoin(coursesTable, eq(coursesTable.id, sessionsTable.courseId))
          .where(courseFilter)
          .orderBy(asc(sessionsTable.dateTime)),
        db
          .select({ assignment: assignmentsTable })
          .from(assignmentsTable)
          .innerJoin(coursesTable, eq(coursesTable.id, assignmentsTable.courseId))
          .where(courseFilter)
          .orderBy(asc(assignmentsTable.deadline)),
        db
          .select()
          .from(curriculumLibraryAssetsTable)
          .orderBy(desc(curriculumLibraryAssetsTable.updatedAt)),
        listBankCollections(),
      ]);
    const visibleSessions = (
      await Promise.all(
        sessionRows.map(async ({ session }) =>
          (await canAccessSession(user, session)) ? session : null,
        ),
      )
    )
      .filter((session): session is (typeof sessionRows)[number]["session"] =>
        Boolean(session),
      )
      .filter((session) => !hidesCancelledSessions(user.role) || isStudentCurriculumSession(session));
    const visibleSessionIds = new Set(visibleSessions.map((session) => session.id));
    const quizzes = (
      await Promise.all(
        assignmentRows.map(async ({ assignment }) => {
          if (
            !(await canAccessCourse(user, assignment.courseId, assignment.subject))
          ) {
            return null;
          }
          const reusableBank =
            assignment.sessionId == null &&
            assignment.assignedStudentUserId == null &&
            assignment.deliveryPhase === "before_session" &&
            assignment.status !== "archived";
          const onOwnedSession =
            Boolean(assignment.sessionId) &&
            visibleSessionIds.has(assignment.sessionId!);
          return user.role === "administrator" || reusableBank || onOwnedSession
            ? assignment
            : null;
        }),
      )
    ).filter(
      (assignment): assignment is (typeof assignmentRows)[number]["assignment"] =>
        Boolean(assignment),
    );
    const students =
      user.role === "tutor"
        ? await db
            .select({
              id: usersTable.id,
              name: usersTable.displayName,
              courseId: coursesTable.id,
              courseTitle: coursesTable.title,
              subject: tutorAssignmentsTable.subject,
            })
            .from(tutorAssignmentsTable)
            .innerJoin(usersTable, eq(usersTable.id, tutorAssignmentsTable.studentUserId))
            .innerJoin(coursesTable, eq(coursesTable.id, tutorAssignmentsTable.courseId))
            .where(eq(tutorAssignmentsTable.tutorUserId, user.id))
        : await db
            .select({
              id: usersTable.id,
              name: usersTable.displayName,
              courseId: coursesTable.id,
              courseTitle: coursesTable.title,
              subject: courseMembershipsTable.subject,
            })
            .from(usersTable)
            .innerJoin(
              courseMembershipsTable,
              eq(courseMembershipsTable.userId, usersTable.id),
            )
            .innerJoin(coursesTable, eq(coursesTable.id, courseMembershipsTable.courseId))
            .where(
              and(
                eq(usersTable.role, "student"),
                eq(courseMembershipsTable.membershipRole, "student"),
                courseIds.length > 0
                  ? inArray(courseMembershipsTable.courseId, courseIds)
                  : sql`false`,
              ),
            )
            .orderBy(asc(usersTable.displayName));
    const sessions = await Promise.all(
      visibleSessions.map(async (session) => {
        const conflictWith = await adminSessionConflicts(
          {
            tutorUserId: session.tutorUserId,
            clientUserId: session.clientUserId,
            dateTime: session.dateTime,
            durationMinutes: session.durationMinutes,
            courseId: session.courseId,
            subject: session.subject,
          },
          session.id,
        );
        return adminSessionShape(session, conflictWith, {
          firstNameStudents: user.role === "tutor",
        });
      }),
    );
    res.json(
      GetTutorCurriculumResponse.parse({
        programs: await Promise.all(courses.map(adminProgramShape)),
        students:
          user.role === "tutor"
            ? students.map((student) => ({ ...student, name: tutorStudentName(student.name) }))
            : students,
        sessions,
        quizzes: await Promise.all(quizzes.map(adminAssignmentShape)),
        libraryAssets: libraryAssets.map((asset) => libraryAssetResponse(asset)),
        satBankCollections,
      }),
    );
  },
);

router.post(
  "/tutor/sessions",
  ensureRole(["tutor", "administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = CreateAdminSessionBody.safeParse(req.body);
    if (!body.success) {
      adminMutationError(res, "Invalid session details.");
      return;
    }
    const meetUrlInput = normalizeAdminMeetUrl(body.data.meetUrl);
    if (!meetUrlInput.ok) {
      adminMutationError(res, "Meeting link must be an https://meet.google.com URL.");
      return;
    }
    const user = req.appUser!;
    const tutorUserId =
      user.role === "tutor" ? user.id : (body.data.tutorUserId ?? user.id);
    const clientUserId = body.data.clientUserId ?? null;
    if (user.role === "tutor") {
      if (!clientUserId) {
        res.status(400).json({ error: "A linked student is required." });
        return;
      }
      if (body.data.tutorUserId && body.data.tutorUserId !== user.id) {
        res.status(403).json({ error: "Tutors can only create sessions for themselves." });
        return;
      }
      if (
        !(await canAccessStudent(
          user,
          body.data.courseId,
          clientUserId,
          body.data.subject,
        ))
      ) {
        res.status(404).json({ error: "Student is not linked to this tutor." });
        return;
      }
      if (!(await canAccessCourse(user, body.data.courseId, body.data.subject))) {
        res.status(404).json({ error: "Program or assigned person not found" });
        return;
      }
    }
    const [course] = await db
      .select({ id: coursesTable.id })
      .from(coursesTable)
      .where(eq(coursesTable.id, body.data.courseId))
      .limit(1);
    if (!course || !(await validateAdminSessionPeople(clientUserId, tutorUserId))) {
      res.status(404).json({ error: "Program or assigned person not found" });
      return;
    }
    let conflictWith: string[];
    try {
      conflictWith = await adminSessionConflicts(
        {
          tutorUserId,
          clientUserId,
          dateTime: body.data.dateTime,
          durationMinutes: body.data.durationMinutes,
          courseId: body.data.courseId,
          subject: body.data.subject,
        },
        undefined,
        { checkProvider: true, strictProvider: false },
      );
    } catch (error) {
      if (error instanceof BookingError) {
        sendBookingError(error, res);
        return;
      }
      throw error;
    }
    if (conflictWith.length > 0) {
      res.status(409).json({
        code: "SCHEDULE_CONFLICT",
        error: "This session conflicts with existing scheduling data.",
        conflicts: conflictWith,
      });
      return;
    }
    const title = await canonicalSessionTitleForPeople(
      clientUserId,
      body.data.subject,
      tutorUserId,
    );
    let created: typeof sessionsTable.$inferSelect;
    try {
      created = await db.transaction(async (tx) => {
        const end = new Date(body.data.dateTime.getTime() + body.data.durationMinutes * 60_000);
        await rejectHeldTutorSlot(tx, tutorUserId, body.data.dateTime, end);
        await guardSharedMeetWrite(tx, {
          start: body.data.dateTime,
          end,
          courseId: body.data.courseId,
          subject: body.data.subject,
        });
        const raced = await adminSessionConflicts(
          {
            tutorUserId,
            clientUserId,
            dateTime: body.data.dateTime,
            durationMinutes: body.data.durationMinutes,
            courseId: body.data.courseId,
            subject: body.data.subject,
          },
          undefined,
          { checkProvider: false },
          tx,
        );
        if (raced.length > 0) {
          throw new BookingError(
            409,
            "SCHEDULE_CONFLICT",
            "This session conflicts with existing scheduling data.",
          );
        }
        const [row] = await tx
          .insert(sessionsTable)
          .values({
            courseId: body.data.courseId,
            clientUserId,
            tutorUserId,
            dateTime: body.data.dateTime,
            timezone: body.data.timezone.trim(),
            subject: body.data.subject.trim(),
            title,
            status: body.data.status ?? (user.role === "tutor" ? "published" : "draft"),
            durationMinutes: body.data.durationMinutes,
            bookingStatus: body.data.bookingStatus ?? "confirmed",
            meetUrl: meetUrlInput.meetUrl ?? null,
          })
          .returning();
        if (!row) throw new BookingError(500, "SESSION_CREATE_FAILED", "The session could not be created.");
        await tx.insert(auditLogsTable).values({
          actorUserId: user.id,
          action: "session.created",
          entityType: "session",
          entityId: row.id,
          metadata: { courseId: row.courseId, status: row.status, source: "tutor" },
        });
        return row;
      });
    } catch (error) {
      if (
        error instanceof BookingError ||
        error instanceof BookingServiceError ||
        error instanceof SlotHoldConflict
      ) {
        res.status(error.status).json({ code: error.code, error: error.message });
        return;
      }
      throw error;
    }
    if (isNikaPayoutBookedSession(created)) scheduleNikaNeelPayout("booked", created);
    try {
      await provisionSatSessionOnBooking(created!, user.id);
    } catch {
      // Booking/session creation must succeed even if the SAT bank is empty.
    }
    res
      .status(201)
      .json(CreateTutorSessionResponse.parse(await adminSessionShape(created!, [], {
        firstNameStudents: user.role === "tutor",
      })));
  },
);

router.post(
  "/tutor/quizzes",
  ensureRole(["tutor", "administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = CreateTutorReusableQuizBody.safeParse(req.body);
    if (!body.success) {
      adminMutationError(res, "A quiz title and at least one multiple-choice bank question are required.");
      return;
    }
    const user = req.appUser!;
    const subject = body.data.subject?.trim() || undefined;
    if (!(await canAccessCourse(user, body.data.courseId, subject))) {
      res.status(404).json({ error: "Program not found" });
      return;
    }
    try {
      const created = await createReusableQuizFromBank({
        courseId: body.data.courseId,
        title: body.data.title,
        subject,
        bankQuestionIds: body.data.bankQuestionIds,
        actorUserId: user.id,
      });
      res.status(201).json(CreateTutorReusableQuizResponse.parse(await adminAssignmentShape(created)));
    } catch (error) {
      const status = typeof (error as { status?: number }).status === "number"
        ? (error as { status: number }).status
        : 500;
      const message = error instanceof Error ? error.message : "Could not create the quiz.";
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  },
);

router.post(
  "/tutor/assignments/:assignmentId/questions",
  ensureRole(["tutor", "administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = CreateTutorSessionQuestionParams.safeParse(req.params);
    const body = CreateTutorSessionQuestionBody.safeParse(req.body ?? {});
    if (!params.success || !body.success) {
      adminMutationError(res, "Invalid session question.");
      return;
    }
    const [assignment] = await db
      .select()
      .from(assignmentsTable)
      .where(eq(assignmentsTable.id, params.data.assignmentId))
      .limit(1);
    if (
      !assignment ||
      !(await canAccessCourse(
        req.appUser!,
        assignment.courseId,
        assignment.subject,
      ))
    ) {
      res.status(404).json({ error: "Assignment not found" });
      return;
    }
    if (!assignment.sessionId) {
      res.status(403).json({ error: SESSION_QUESTION_SHARED_EDIT_MESSAGE });
      return;
    }
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, assignment.sessionId))
      .limit(1);
    if (!session || !(await canAccessSession(req.appUser!, session))) {
      res.status(404).json({ error: "Assignment not found" });
      return;
    }
    try {
      const created = await addBlankMcqToSessionAssignment({
        assignmentId: assignment.id,
        subject: assignment.subject,
      });
      const hasCustomContent =
        body.data.prompt !== undefined ||
        body.data.choices !== undefined ||
        body.data.correctAnswer !== undefined ||
        body.data.explanation !== undefined;
      const question = hasCustomContent
        ? (
            await updateSessionAssignmentQuestionContent({
              assignmentId: assignment.id,
              questionId: created.id,
              prompt: body.data.prompt,
              choices: body.data.choices,
              correctAnswer: body.data.correctAnswer,
              explanation: body.data.explanation,
            })
          ).question
        : created;
      const [link] = await db
        .select()
        .from(assignmentQuestionsTable)
        .where(
          and(
            eq(assignmentQuestionsTable.assignmentId, assignment.id),
            eq(assignmentQuestionsTable.questionId, question.id),
          ),
        )
        .limit(1);
      if (assignment.deliveryPhase === "during_session") {
        await db.transaction(async (tx) => {
          await attachHardChallengeOnRelease(tx as unknown as typeof db, session, assignment.id);
        });
      }
      await db.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "session_question.created",
        entityType: "assignment",
        entityId: assignment.id,
        metadata: { questionId: question.id, source: "session-copy" },
      });
      res.status(201).json(
        CreateTutorSessionQuestionResponse.parse(
          assignmentQuestionShape(question, link ?? { position: 0, predictionFirst: false }, {
            includeKeys: true,
            repairStackedMath: quizMathRepairScope({
              sessionTitle: session.title,
              assignmentTitle: assignment.title,
            }),
          }),
        ),
      );
    } catch (error) {
      const status = typeof (error as { status?: number }).status === "number"
        ? (error as { status: number }).status
        : 400;
      const message = error instanceof Error ? error.message : "Could not add the question.";
      res.status(status >= 400 && status < 600 ? status : 400).json({ error: message });
    }
  },
);

router.get(
  "/calendar/connections",
  ensureRole(["student", "tutor", "administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const tutorProfile = await resolveCalendarProfileForUser(req.appUser!);
    if (tutorProfile) {
      try {
        // Refresh a stranded or near-expiry grant before the card reads status.
        // A Google blip must not hide the stored connection.
        await calendarAccess(tutorProfile.id);
      } catch {
        // Invalid grants are marked disconnected inside calendarAccess.
      }
    }
    const rows = await db
      .select({
        id: calendarConnectionsTable.id,
        tutorProfileId: calendarConnectionsTable.tutorProfileId,
        provider: calendarConnectionsTable.provider,
        status: calendarConnectionsTable.status,
        connectedAt: calendarConnectionsTable.connectedAt,
      })
      .from(calendarConnectionsTable)
      .innerJoin(
        tutorProfilesTable,
        eq(tutorProfilesTable.id, calendarConnectionsTable.tutorProfileId),
      )
      .where(
        tutorProfile
          ? eq(calendarConnectionsTable.tutorProfileId, tutorProfile.id)
          : sql`false`,
      );
    res.json(rows);
  },
);

function rejectTemporaryTutorCalendarChange(
  req: AuthedRequest,
  res: Response,
): boolean {
  if (!req.temporaryTutorAlias) return false;
  res.status(403).json({
    code: "TEMPORARY_TUTOR_VIEW",
    error:
      "This temporary login can view the tutor portal but cannot change the Google Calendar connection.",
  });
  return true;
}

router.get(
  "/calendar/connect",
  ensureRole(["student", "tutor", "administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    if (rejectTemporaryTutorCalendarChange(req, res)) return;
    const useRedirect = req.query.redirect === "1";
    const returnTo = safeCalendarReturnTo(
      typeof req.query.returnTo === "string" ? req.query.returnTo : undefined,
    );
    const requestOrigin = resolvePublicRequestOrigin({
      host: req.get("host"),
      forwardedHost: req.get("x-forwarded-host"),
      forwardedProto: req.get("x-forwarded-proto"),
      protocol: req.protocol,
    });
    const redirectUri = resolveOAuthRedirectUriForRequest(requestOrigin);
    const configuredRedirectUri = resolveGoogleCalendarRedirectUri();
    const sendConnectFailure = (
      status: number,
      code: string,
      error: string,
      outcome: CalendarOAuthOutcome,
    ) => {
      req.log?.warn(
        {
          event: "calendar.oauth.connect",
          reason: outcome,
          code,
          requestOrigin,
          redirectUri,
          configuredRedirectUri,
          appUserId: req.appUser?.id,
        },
        "Calendar OAuth connect failed",
      );
      if (useRedirect) {
        sendCalendarOAuthPage(res, status, {
          success: false,
          outcome,
          message: error,
          returnTo,
          redirectUri: redirectUri ?? undefined,
        });
        return;
      }
      res.status(status).json({ code, error });
    };
    const requestedProfileId =
      typeof req.query.tutorProfileId === "string" ? req.query.tutorProfileId : undefined;
    const profile = await resolveCalendarProfileForUser(
      req.appUser!,
      requestedProfileId,
      true,
    );
    if (!profile || profile.userId !== req.appUser!.id) {
      sendConnectFailure(
        404,
        "TUTOR_NOT_FOUND",
        "Tutor profile not found.",
        "rejected",
      );
      return;
    }
    if (!getGoogleCalendarConfig() || !redirectUri) {
      sendConnectFailure(
        503,
        "CALENDAR_NOT_CONFIGURED",
        "Google Calendar is not configured for this workspace.",
        "misconfigured",
      );
      return;
    }
    try {
      const authorizationUrl = googleCalendarAuthorizationUrl(
        profile.id,
        req.appUser!.id,
        {
          loginHint: req.appUser!.email || profile.email,
          returnTo,
          redirectUri,
        },
      );
      req.log?.info(
        {
          event: "calendar.oauth.connect",
          reason: "redirect_to_google",
          tutorProfileId: profile.id,
          appUserId: req.appUser!.id,
          requestOrigin,
          redirectUri,
          configuredRedirectUri,
        },
        "Calendar OAuth connect redirecting to Google",
      );
      if (useRedirect) {
        res.redirect(302, authorizationUrl);
        return;
      }
      res.json({ authorizationUrl });
    } catch (error) {
      const oauthError =
        error instanceof CalendarOAuthError
          ? error
          : new CalendarOAuthError(
              "misconfigured",
              "Google Calendar is not configured for this workspace.",
            );
      sendConnectFailure(
        503,
        "CALENDAR_NOT_CONFIGURED",
        oauthError.message,
        oauthError.outcome,
      );
    }
  },
);

router.delete(
  "/calendar/connections/:tutorProfileId",
  ensureRole(["student", "tutor", "administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    if (rejectTemporaryTutorCalendarChange(req, res)) return;
    const tutorProfileId =
      typeof req.params.tutorProfileId === "string" ? req.params.tutorProfileId : "";
    const [profile] = await db
      .select({ id: tutorProfilesTable.id, userId: tutorProfilesTable.userId })
      .from(tutorProfilesTable)
      .where(eq(tutorProfilesTable.id, tutorProfileId))
      .limit(1);
    if (!profile || profile.userId !== req.appUser!.id) {
      res.status(404).json({ code: "TUTOR_NOT_FOUND", error: "Tutor profile not found." });
      return;
    }
    await disconnectGoogleCalendarConnection(profile.id);
    res.status(204).send();
  },
);

async function consultingTutorList(clientUserId: string) {
  const tutors = await db
    .select({
      id: tutorProfilesTable.id,
      name: tutorProfilesTable.name,
      email: tutorProfilesTable.email,
      userId: tutorProfilesTable.userId,
      title: tutorProfilesTable.title,
      photoUrl: tutorProfilesTable.photoUrl,
      biography: tutorProfilesTable.biography,
      tagline: tutorProfilesTable.tagline,
      subjects: tutorProfilesTable.subjects,
      calendarStatus: tutorProfilesTable.calendarStatus,
      active: tutorProfilesTable.active,
      bookingEligible: tutorProfilesTable.bookingEligible,
    })
    .from(tutorProfilesTable)
    .where(
      and(eq(tutorProfilesTable.active, true), eq(tutorProfilesTable.bookingEligible, true)),
    )
    .orderBy(asc(tutorProfilesTable.name));
  const visible = tutors.filter((tutor) => consultingTutorAllowed(tutor));
  const [products, entries] = await Promise.all([
    db
      .select({ id: satProductsTable.id, slug: satProductsTable.slug })
      .from(satProductsTable)
      .where(inArray(satProductsTable.slug, [...COLLEGE_CONSULTING_SLUGS])),
    db
      .select({
        entryType: creditLedgerTable.entryType,
        hours: creditLedgerTable.hours,
        productId: creditLedgerTable.productId,
      })
      .from(creditLedgerTable)
      .where(eq(creditLedgerTable.clientUserId, clientUserId)),
  ]);
  const calendars = {
    nika: false,
    xavier: false,
    victoria: false,
    eunice: false,
  };
  for (const tutor of visible) {
    const key = collegeConsultingTutorKeyForProfile(tutor);
    if (key) calendars[key] = tutor.calendarStatus === "connected";
  }
  const credits = consultingTutorCredits({ entries, products, calendars });
  const rules = visible.length
    ? await db
        .select({
          tutorProfileId: availabilityRulesTable.tutorProfileId,
          dateHours: availabilityRulesTable.dateHours,
        })
        .from(availabilityRulesTable)
        .where(
          inArray(
            availabilityRulesTable.tutorProfileId,
            visible.map((tutor) => tutor.id),
          ),
        )
    : [];
  const openFixedWindows = new Set(
    rules
      .filter((rule) => dateHoursIncludeOpenWindow(rule.dateHours))
      .map((rule) => rule.tutorProfileId),
  );
  return visible.map((tutor) => {
    const key = collegeConsultingTutorKeyForProfile(tutor);
    const credit = credits.find((item) => item.tutorKey === key);
    const connected = tutor.calendarStatus === "connected";
    const fixedOpen = openFixedWindows.has(tutor.id);
    return {
      id: tutor.id,
      name: key ? consultingTutorDisplayName(key) : tutor.name,
      title: clientPortalTutorTitle(tutor),
      photoUrl: key ? consultingTutorPhotoUrl(key, tutor.photoUrl) : tutor.photoUrl,
      biography: key
        ? key === "xavier"
          ? tutor.biography?.trim() || consultingTutorBiography(key)
          : consultingTutorBiography(key)
        : tutor.biography,
      tagline: tutor.tagline,
      subjects: [COLLEGE_CONSULTING_SUBJECT],
      calendarStatus: tutor.calendarStatus,
      providerStatus: connected ? ("connected" as const) : ("disconnected" as const),
      hourlyRateCents: credit?.hourlyRateCents ?? null,
      prepaidHours: credit?.prepaidHours ?? 0,
      bookable: connected || fixedOpen,
      serviceName: COLLEGE_CONSULTING_SUBJECT,
    };
  });
}

async function unresolvedSharedMeetOverlaps() {
  const [rows, resolutions] = await Promise.all([
    db
      .select({
        id: sessionsTable.id,
        title: sessionsTable.title,
        dateTime: sessionsTable.dateTime,
        durationMinutes: sessionsTable.durationMinutes,
        subject: sessionsTable.subject,
        term: coursesTable.term,
        courseMeetUrl: coursesTable.meetUrl,
      })
      .from(sessionsTable)
      .innerJoin(coursesTable, eq(sessionsTable.courseId, coursesTable.id))
      .where(
        and(
          sql`${sessionsTable.status} <> 'archived'`,
          sql`${sessionsTable.bookingStatus} <> 'cancelled'`,
        ),
      ),
    db
      .select({ overlapKey: sharedMeetOverlapResolutionsTable.overlapKey })
      .from(sharedMeetOverlapResolutionsTable),
  ]);
  const resolved = new Set(resolutions.map((row) => row.overlapKey));
  return upcomingSharedMeetOverlapPairs(rows).filter((pair) => !resolved.has(pair.overlapKey));
}

router.get("/booking/tutors", async (req: AuthedRequest, res): Promise<void> => {
  await ensureUpgradeSeedData();
  const consultingList =
    isNeelDharniUser(req.appUser?.id) ||
    (isSamaPostgradTestStudent(req.appUser) &&
      collegeConsultingServiceRequested(req.query.service));
  if (consultingList) {
    res.json(await consultingTutorList(req.appUser!.id));
    return;
  }
  const tutors = dedupeBookingTutorsByName(await db
    .select({
      id: tutorProfilesTable.id,
      name: tutorProfilesTable.name,
      title: tutorProfilesTable.title,
      photoUrl: tutorProfilesTable.photoUrl,
      biography: tutorProfilesTable.biography,
      tagline: tutorProfilesTable.tagline,
      subjects: tutorProfilesTable.subjects,
      calendarStatus: tutorProfilesTable.calendarStatus,
      email: tutorProfilesTable.email,
      userId: tutorProfilesTable.userId,
    })
    .from(tutorProfilesTable)
    .where(
      and(
        eq(tutorProfilesTable.active, true),
        or(
          and(
            eq(tutorProfilesTable.bookingEligible, true),
            inArray(tutorProfilesTable.name, satPortalTutorNames(req.appUser)),
          ),
          VICTORIA_BOOKING_ENABLED && req.appUser?.id === SOPHIA_SLEIMAN_SAT_USER_ID
            ? eq(tutorProfilesTable.name, VICTORIA_DISPLAY_NAME)
            : sql`false`,
        ),
      ),
    )
    .orderBy(asc(tutorProfilesTable.name)));
  const [catalog, entries, rules] = await Promise.all([
    satCreditCatalog(),
    db
      .select({
        entryType: creditLedgerTable.entryType,
        hours: creditLedgerTable.hours,
        productId: creditLedgerTable.productId,
      })
      .from(creditLedgerTable)
      .where(eq(creditLedgerTable.clientUserId, req.appUser!.id)),
    tutors.length
      ? db
          .select({
            tutorProfileId: availabilityRulesTable.tutorProfileId,
            dateHours: availabilityRulesTable.dateHours,
            recurringHours: availabilityRulesTable.recurringHours,
          })
          .from(availabilityRulesTable)
          .where(
            inArray(
              availabilityRulesTable.tutorProfileId,
              tutors.map((tutor) => tutor.id),
            ),
          )
      : Promise.resolve([]),
  ]);
  const hoursByTutorId = new Map(rules.map((rule) => [rule.tutorProfileId, rule]));
  const legacyProductIds = catalog
    .filter((product) => isLegacySharedSatSlug(product.slug))
    .map((product) => product.id);
  res.json(
    tutors.map((tutor) => {
      const { email, userId: _userId, ...publicTutor } = tutor;
      const tutorKey = satTutorKeyForName(tutor.name);
      const tutorProductIds = tutorKey
        ? catalog.filter((product) => satTutorKeyForSlug(product.slug) === tutorKey).map((product) => product.id)
        : [];
      const connected = tutor.calendarStatus === "connected";
      const comingSoon = sophiaVictoriaComingSoon(tutor, req.appUser?.id);
      const subjects = withSatTutorSpecialtyTags(
        tutor.subjects.some((subject) => subject.toLowerCase() === "sat")
          ? tutor.subjects
          : ["SAT", ...tutor.subjects],
        tutorKey,
      );
      return {
        ...publicTutor,
        name: personFirstName(tutor.name),
        photoUrl: publicTeamPortrait(tutor.name, tutor.photoUrl),
        title: clientPortalTutorTitle(tutor),
        subjects,
        providerStatus: connected ? ("connected" as const) : ("disconnected" as const),
        hourlyRateCents: tutorKey ? displayedSatHourlyCents(tutorKey, req.appUser) : null,
        prepaidHours: tutorKey
          ? satSpendableHours(entries, {
              tutorProductIds,
              legacyProductIds,
              allowLegacy: allowsLegacySatPool(tutorKey, req.appUser),
            })
          : 0,
        bookable: satTutorListBookable({
          comingSoon,
          calendarConnected: connected,
          name: tutor.name,
          portalEmail: email,
          selfSetHoursConfigured: selfSetHoursConfigured(hoursByTutorId.get(tutor.id) ?? {}),
        }),
        comingSoon,
        serviceName: "SAT",
      };
    }),
  );
});

router.get("/booking/availability", async (req: AuthedRequest, res): Promise<void> => {
  try {
    const tutorProfileId =
      typeof req.query.tutorProfileId === "string" ? req.query.tutorProfileId : "";
    const from = asDate(req.query.from);
    const to = asDate(req.query.to);
    const durationMinutes = durationFromBody(req.query.durationMinutes);
    const sessionId = typeof req.query.sessionId === "string" ? req.query.sessionId : "";
    if (!tutorProfileId) throw new BookingError(400, "INVALID_TUTOR", "A tutor is required.");
    let existingSession: Awaited<ReturnType<typeof sessionForActor>> | undefined;
    if (sessionId) {
      existingSession = await sessionForActor(sessionId, req.appUser!);
      const [requestedTutor] = await db
        .select({ userId: tutorProfilesTable.userId })
        .from(tutorProfilesTable)
        .where(eq(tutorProfilesTable.id, tutorProfileId))
        .limit(1);
      if (!requestedTutor || requestedTutor.userId !== existingSession.tutorUserId) {
        throw new BookingError(400, "INVALID_TUTOR", "The requested tutor does not match this existing session.");
      }
      if (Number(existingSession.durationMinutes) !== durationMinutes) {
        throw new BookingError(400, "INVALID_DURATION", "The requested duration does not match this existing session.");
      }
    } else {
      rejectUnlistedPortalDuration(durationMinutes);
    }
    const result = await slotsForTutor(
      tutorProfileId,
      from,
      to,
      durationMinutes,
      existingSession?.id,
      Boolean(existingSession),
      req.appUser!.id,
    );
    res.json({
      tutor: {
        id: result.tutor.id,
        name: personFirstName(result.tutor.name),
        title: result.tutor.title,
        timezone: result.rule.timezone,
      },
      providerStatus: result.providerConnected ? "connected" : "disconnected",
      slots: result.slots,
    });
  } catch (error) {
    sendBookingError(error, res);
  }
});

router.get("/booking/sessions", async (req: AuthedRequest, res): Promise<void> => {
  const subjectUserId = await dataSubjectUserId(req.appUser!);
  const sessions = await db
    .select({
      id: sessionsTable.id,
      courseId: sessionsTable.courseId,
      tutorProfileId: tutorProfilesTable.id,
      tutorName: tutorProfilesTable.name,
      tutorEmail: tutorProfilesTable.email,
      dateTime: sessionsTable.dateTime,
      timezone: sessionsTable.timezone,
      subject: sessionsTable.subject,
      title: sessionsTable.title,
      durationMinutes: sessionsTable.durationMinutes,
      status: sessionsTable.status,
      bookingStatus: sessionsTable.bookingStatus,
      providerEventUrl: sessionsTable.providerEventUrl,
      meetUrl: sessionsTable.meetUrl,
      cancellationReason: sessionsTable.cancellationReason,
    })
    .from(sessionsTable)
    .leftJoin(tutorProfilesTable, eq(tutorProfilesTable.userId, sessionsTable.tutorUserId))
    .where(eq(sessionsTable.clientUserId, subjectUserId))
    .orderBy(asc(sessionsTable.dateTime));
  const visibleSessions = liveClientBookingSessions(sessions);
  const meetingContext = await loadMeetingContext(
    visibleSessions.map((session) => ({
      courseId: session.courseId,
      clientUserId: subjectUserId,
    })),
  );
  res.json(
    visibleSessions.map((session) => ({
      id: session.id,
      courseId: session.courseId,
      tutorProfileId: session.tutorProfileId,
      tutorName: session.tutorName,
      dateTime: session.dateTime,
      timezone: session.timezone,
      subject: session.subject,
      title: session.title,
      durationMinutes: session.durationMinutes,
      bookingStatus: session.bookingStatus,
      meetingUrl: meetingUrlFromContext(
        { ...session, clientUserId: subjectUserId },
        meetingContext,
        { name: session.tutorName, email: session.tutorEmail },
      ),
      calendarEventUrl: calendarEventUrlForSession(session),
      cancellationReason: session.cancellationReason,
    })),
  );
});

async function assertPrepaidHoursForTutor(
  user: AppUser,
  tutor: { name: string; email: string; userId: string | null },
  durationMinutes: number,
  consulting: boolean,
): Promise<void> {
  const requiredHours = durationMinutes / 60;
  const entries = await db
    .select({
      entryType: creditLedgerTable.entryType,
      hours: creditLedgerTable.hours,
      productId: creditLedgerTable.productId,
    })
    .from(creditLedgerTable)
    .where(eq(creditLedgerTable.clientUserId, user.id));
  let remaining: number;
  if (consulting) {
    remaining = remainingCreditHoursForProducts(entries, await consultingCreditProductIds(tutor));
  } else {
    const tutorKey = satTutorKeyForName(tutor.name);
    if (!tutorKey || (!canBookSatTutor(tutorKey, user) && !sophiaVictoriaIdentity(tutor, user.id))) {
      throw new BookingError(403, "INVALID_TUTOR", satBookingTutorChoiceMessage());
    }
    const catalog = await satCreditCatalog();
    const excluded = new Set(await liveCheckoutTestProductIds());
    const remainingEntries = entries.filter(
      (entry) => !entry.productId || !excluded.has(entry.productId),
    );
    remaining = satSpendableHours(remainingEntries, {
      tutorProductIds: catalog
        .filter((product) => satTutorKeyForSlug(product.slug) === tutorKey)
        .map((product) => product.id),
      legacyProductIds: catalog
        .filter((product) => isLegacySharedSatSlug(product.slug))
        .map((product) => product.id),
      allowLegacy: allowsLegacySatPool(tutorKey, user),
    });
  }
  if (remaining + 0.001 < requiredHours) {
    throw new BookingError(
      409,
      "INSUFFICIENT_CREDIT",
      "You do not have enough prepaid hours for this session.",
    );
  }
}

async function rememberBookedPayment(paymentId: string, sessionId: string): Promise<void> {
  const [payment] = await db
    .select({ auditMetadata: paymentsTable.auditMetadata })
    .from(paymentsTable)
    .where(eq(paymentsTable.id, paymentId))
    .limit(1);
  const metadata =
    payment?.auditMetadata && typeof payment.auditMetadata === "object"
      ? payment.auditMetadata
      : {};
  await db
    .update(paymentsTable)
    .set({
      auditMetadata: { ...metadata, bookedSessionId: sessionId },
      updatedAt: new Date(),
    })
    .where(eq(paymentsTable.id, paymentId));
}

router.post("/booking/sessions", async (req: AuthedRequest, res): Promise<void> => {
  await respondWithPrepaidBooking(req, res);
});

async function respondWithPrepaidBooking(
  req: AuthedRequest,
  res: Response,
): Promise<BookingError | null> {
  try {
    requireStudentBooker(req.appUser!);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tutorProfileId = stringField(body, "tutorProfileId");
    const start = asDate(body.startTime);
    const durationMinutes = durationFromBody(body.durationMinutes);
    if (!tutorProfileId) throw new BookingError(400, "INVALID_TUTOR", "A tutor is required.");
    const consulting =
      isNeelDharniUser(req.appUser!.id) ||
      samaCollegeConsultingBooking(req.appUser, body.subject) ||
      samaCollegeConsultingBooking(req.appUser, body.service);
    rejectUnlistedPortalDuration(durationMinutes);
    const [bookedTutor] = await db
      .select({
        id: tutorProfilesTable.id,
        name: tutorProfilesTable.name,
        email: tutorProfilesTable.email,
        userId: tutorProfilesTable.userId,
      })
      .from(tutorProfilesTable)
      .where(eq(tutorProfilesTable.id, tutorProfileId))
      .limit(1);
    if (!bookedTutor) throw new BookingError(400, "INVALID_TUTOR", "A tutor is required.");
    await assertPrepaidHoursForTutor(req.appUser!, bookedTutor, durationMinutes, consulting);
    let followUpRequestId: string | null = null;
    if (consulting && tutorIsNika(bookedTutor)) {
      const openFollowUp = await openFollowUpForBooking(req.appUser!.id, bookedTutor.id);
      if (openFollowUp) {
        const creditEntries = await db
          .select({
            entryType: creditLedgerTable.entryType,
            hours: creditLedgerTable.hours,
            productId: creditLedgerTable.productId,
          })
          .from(creditLedgerTable)
          .where(eq(creditLedgerTable.clientUserId, req.appUser!.id));
        const remaining = remainingCreditHoursForProducts(
          creditEntries,
          await consultingCreditProductIds(bookedTutor),
        );
        const decision = followUpBookingDecision({
          start,
          dueAt: openFollowUp.dueAt,
          durationHours: durationMinutes / 60,
          nikaHoursRemaining: remaining,
        });
        if (decision === "too-soon") {
          throw new BookingError(
            409,
            "ESSAY_FOLLOWUP_TOO_SOON",
            "Book the follow-up call at least 24 hours after the essay due time.",
          );
        }
        if (decision === "link") followUpRequestId = openFollowUp.id;
      }
    }
    const slotTakenMessage =
      (req as AuthedRequest & { bookingSlotTakenMessage?: string }).bookingSlotTakenMessage ??
      "That time is no longer available. Choose another slot.";
    const holdPaymentId = (req as AuthedRequest & { bookingHoldPaymentId?: string })
      .bookingHoldPaymentId;
    const { tutor, rule, access, slots } = await slotsForTutor(
      tutorProfileId,
      new Date(start.getTime() - 1),
      new Date(start.getTime() + durationMinutes * 60_000 + 1),
      durationMinutes,
      undefined,
      false,
      req.appUser!.id,
      holdPaymentId,
    );
    const fixedWindow =
      slots.includes(start.toISOString()) &&
      selfSetHoursOpen(
        {
          timezone: rule.timezone,
          dateHours: (rule.dateHours ?? {}) as Record<string, { start: string; end: string }[]>,
          recurringHours: normalizeRecurringHours(rule.recurringHours),
        },
        start,
      );
    if (!slots.includes(start.toISOString())) {
      throw new BookingError(409, "SLOT_UNAVAILABLE", slotTakenMessage);
    }
    if (!access && !fixedWindow) {
      throw new BookingError(409, "CALENDAR_DISCONNECTED", "This tutor's calendar is disconnected.");
    }
    const calendarPlan = await adminCalendarForFixedWindowBooking(access, fixedWindow, tutor);
    const adminWriter = calendarPlan.mode === "admin" ? calendarPlan.writer : null;
    const appCalendarId = access?.connection.appCalendarId?.trim() ?? "";
    const tutorKey = consulting ? null : satTutorKeyForName(tutor.name);
    if (
      !consulting &&
      (!tutorKey ||
        (!canBookSatTutor(tutorKey, req.appUser) && !sophiaVictoriaIdentity(tutor, req.appUser?.id)))
    ) {
      throw new BookingError(403, "INVALID_TUTOR", satBookingTutorChoiceMessage());
    }
    const course = consulting
      ? await studentCollegeConsultingCourse(req.appUser!.id)
      : await studentCourseForBooking(req.appUser!.id);
    const consultingProduct = consulting ? await consultingProductForTutor(tutor) : null;
    const satCreditArgs = tutorKey
      ? await (async () => {
          const catalog = await satCreditCatalog();
          return {
            tutorProductIds: catalog
              .filter((product) => satTutorKeyForSlug(product.slug) === tutorKey)
              .map((product) => product.id),
            legacyProductIds: catalog
              .filter((product) => isLegacySharedSatSlug(product.slug))
              .map((product) => product.id),
            tutorHourProductId:
              catalog.find((product) => product.slug === satTutorHourSlug(tutorKey))?.id ?? null,
            allowLegacy: allowsLegacySatPool(tutorKey, req.appUser),
          };
        })()
      : null;
    if (consulting && !consultingProduct) {
      throw new BookingError(
        409,
        "CONSULTING_PRODUCT_MISSING",
        "College Consulting pricing is not available for this tutor.",
      );
    }
    const created = await db.transaction(async (tx) => {
      const participantIds = [tutor.userId, req.appUser!.id].filter(
        (id): id is string => Boolean(id),
      );
      await acquireBookingLocks(tx, participantIds, start.toISOString());
      const end = new Date(start.getTime() + durationMinutes * 60_000);
      await assertSlotNotHeld(tx, {
        tutorProfileId,
        start,
        end,
        ignorePaymentId: holdPaymentId,
      });
      await assertNoScheduleConflict(tx, {
        participantIds,
        start,
        end,
        ignoreHoldPaymentId: holdPaymentId,
      });
      if (!fixedWindow) {
        if (!access) {
          throw new BookingError(409, "CALENDAR_DISCONNECTED", "This tutor's calendar is disconnected.");
        }
        let liveBusyWindows: BusyWindow[];
        try {
          liveBusyWindows = await runTutorCalendarCall(access, (token) =>
            listGoogleBusyWindows(token, tutorFreeBusyCalendarIds(access.connection), start, end),
          );
        } catch (error) {
          if (error instanceof BookingError && error.code === "CALENDAR_DISCONNECTED") throw error;
          throw new BookingError(
            503,
            "CALENDAR_UNAVAILABLE",
            "The tutor calendar could not be checked. Your credit was not used.",
          );
        }
        if (overlapsBusyWindow(start, end, liveBusyWindows, 0)) {
          throw new BookingError(409, "SLOT_UNAVAILABLE", slotTakenMessage);
        }
      }
      const satDebits = satCreditArgs
        ? await lockSatTutorCredits(tx, req.appUser!.id, durationMinutes / 60, satCreditArgs)
        : null;
      if (consulting) {
        const creditPool = await consultingCreditProductIds(tutor);
        await lockClientCreditsAndRequireHours(
          tx,
          req.appUser!.id,
          durationMinutes / 60,
          creditPool ?? consultingProduct?.id ?? null,
          [],
        );
      }
      const session = await insertConfirmedBookingWithDebit(tx, {
        courseId: course.id,
        clientUserId: req.appUser!.id,
        tutorUserId: tutor.userId,
        start,
        timezone: rule.timezone,
        subject: consulting ? COLLEGE_CONSULTING_SUBJECT : "SAT",
        title: sessionTitle(
          req.appUser!.displayName,
          consulting ? COLLEGE_CONSULTING_SUBJECT : "SAT",
          tutor.name,
        ),
        durationMinutes,
        tutorName: tutor.name,
        productId: consultingProduct?.id ?? null,
        ...(satDebits ? { debits: satDebits } : {}),
      });
      if (holdPaymentId) await claimPaymentBooking(tx, holdPaymentId, session.id);
      if (followUpRequestId) await attachFollowUpSession(tx, followUpRequestId, session.id, start);
      return session;
    });
    const dedicatedMeetUrl = await loadDedicatedMeetUrl(req.appUser!.id);
    const bookingMeetUrl = pinnedBookingMeetUrl({
      tutorName: tutor.name,
      tutorEmail: tutor.email,
      clientUserId: req.appUser!.id,
      clientEmail: req.appUser!.email,
      dedicatedMeetUrl,
    });
    const confirmBookedSession = async (session: typeof created, calendarInviteSent: boolean) => {
      if (!(await sessionBookingConfirmed(session.id))) {
        await notifyAdministratorsOfBooking({
          kind: "booking_confirmed",
          sessionId: session.id,
          title: consulting ? "College Consulting booking confirmed" : "SAT booking confirmed",
          message: `${req.appUser!.displayName} booked ${session.title} at ${session.dateTime.toISOString()}.${bookingMeetUrl ? ` Meet: ${bookingMeetUrl}` : ""}`,
        });
        if (!calendarInviteSent) {
          await notifyAdministratorsOfBooking({
            kind: "booking_confirmed",
            sessionId: session.id,
            title: MISSING_CALENDAR_INVITE_TITLE,
            message: missingCalendarInviteMessage({
              studentName: req.appUser!.displayName,
              sessionTitle: session.title,
              startIso: session.dateTime.toISOString(),
              meetingUrl: bookingMeetUrl ?? "",
            }),
          });
        }
        await recordBookingConfirmedAudit(req.appUser!.id, session);
        scheduleNikaNeelPayout("booked", session, tutor.id);
        if (!consulting) {
          try {
            await provisionSatSessionOnBooking(session, req.appUser!.id);
          } catch {
            // Autogen must not roll back a confirmed SAT booking.
          }
        } else {
          await ensureMichelleSophiaLamasSatPrepSlidesSafe(session.id);
        }
      }
      queueStudentBookingConfirmation({
        sessionId: session.id,
        paymentId: holdPaymentId ?? null,
        meetUrl: bookingMeetUrl,
      });
      const onBooked = (req as AuthedRequest & {
        onPrepaidBooked?: (sessionId: string) => Promise<void>;
      }).onPrepaidBooked;
      if (onBooked) await onBooked(session.id);
      if (!res.headersSent) {
        res.status(201).json(await bookingSessionShape(session));
      }
    };
    try {
      if (calendarPlan.mode === "manual") {
        await notifyAdministratorsOfBooking({
          kind: "manual_calendar_invite",
          sessionId: created.id,
          title: "Send calendar invite manually",
          message: manualCalendarInviteMessage({
            bookerName: req.appUser!.displayName,
            bookerEmail: req.appUser!.email,
            tutorName: tutor.name,
            tutorEmail: tutor.email,
            start,
            durationMinutes,
            meetUrl: bookingMeetUrl,
          }),
        });
        await confirmBookedSession(created, true);
        return null;
      }
      const student = {
        userId: req.appUser!.id,
        email: req.appUser!.email,
        clerkUserId: req.appUser!.clerkUserId,
      };
      const tutorParty = await calendarInviteParty(tutor.userId, { email: tutor.email });
      const sendUpdates = googleCalendarSendUpdatesForSubjects(
        consulting ? COLLEGE_CONSULTING_SUBJECT : "SAT",
        { tutorEmail: tutor.email },
      );
      const writingAccess = adminWriter
        ? await calendarAccess(adminWriter.tutorProfileId)
        : access;
      if (adminWriter && !writingAccess) {
        throw new BookingError(409, "CALENDAR_RECONNECT_REQUIRED", CALENDAR_RECONNECT_MESSAGE);
      }
      const organizerIsTutor = googleAccountOrganizesAsTutor(
        writingAccess?.connection.googleAccountEmail,
        tutor.email,
      );
      const tutorAttendee = tutorAttendeeForOrganizer({
        organizerIsTutor,
        tutorEmail: tutor.email,
        subjects: [consulting ? COLLEGE_CONSULTING_SUBJECT : "SAT"],
      });
      const tutorForEvent = tutorAttendee.inviteTutor && !organizerIsTutor
        ? { ...tutorParty, email: tutor.email }
        : tutorParty;
      if (adminWriter) {
        const adminAccess = writingAccess;
        if (!adminAccess) {
          throw new BookingError(409, "CALENDAR_RECONNECT_REQUIRED", CALENDAR_RECONNECT_MESSAGE);
        }
        const pinned = neelNikaCalendarEvent({
          title: created.title,
          start,
          durationMinutes,
          timeZone: rule.timezone,
          attendeeEmail: req.appUser!.email,
          student,
          tutor: tutorForEvent,
          inviteTutor: tutorAttendee.inviteTutor,
          clientUserId: req.appUser!.id,
          tutorName: tutor.name,
          tutorEmail: tutor.email,
          dedicatedMeetUrl,
        });
        const event = await runTutorCalendarCall(adminAccess, (token) =>
          (async () =>
            alignWrittenCalendarEvent(
              token,
              adminWriter.appCalendarId,
              pinned.meetUrl,
              await (pinned.meetUrl
                ? createGoogleEventWithMeetFallback(
                    token,
                    adminWriter.appCalendarId,
                    pinned.body,
                    sendUpdates,
                  )
                : createGoogleEvent(
                    token,
                    adminWriter.appCalendarId,
                    pinned.body,
                    sendUpdates,
                  )),
            ))(),
        );
        const [updated] = await db
          .update(sessionsTable)
          .set({
            providerEventId: event.id ?? null,
            providerEventUrl: event.htmlLink ?? pinned.meetUrl ?? event.hangoutLink ?? null,
            providerCalendarId: adminWriter.appCalendarId,
            meetUrl: storedConferenceMeetUrl(event, pinned.meetUrl),
            updatedAt: new Date(),
          })
          .where(eq(sessionsTable.id, created.id))
          .returning();
        await persistDedicatedMeetUrl(
          req.appUser!.id,
          storedConferenceMeetUrl(event, pinned.meetUrl),
        );
        await confirmBookedSession(updated ?? created, true);
        return null;
      }
      throw new BookingError(
        409,
        "CALENDAR_RECONNECT_REQUIRED",
        "Session invites must be sent from the admin@ calendar.",
      );
    } catch (error) {
      if (
        fixedWindow &&
        !(error instanceof BookingError && error.code === "CALENDAR_RECONNECT_REQUIRED")
      ) {
        if (!(await sessionBookingConfirmed(created.id))) {
          await confirmBookedSession(created, false);
        } else if (!res.headersSent) {
          res.status(201).json(await bookingSessionShape(created));
        }
        return null;
      }
      await db.transaction(async (tx) => {
        await rollbackBookingAfterCalendarFailure(tx, {
          sessionId: created.id,
          clientUserId: req.appUser!.id,
          durationMinutes,
          actorUserId: req.appUser!.id,
        });
        if (holdPaymentId) await clearPaymentBookingClaim(tx, holdPaymentId, created.id);
      });
      try {
        if (await sessionBookingConfirmed(created.id)) {
          scheduleNikaNeelPayout("cancelled", created, tutor.id);
        }
      } catch {
        // The calendar error is the one the booker needs. A payout lookup must not replace it.
      }
      if (error instanceof BookingError) throw error;
      throw new BookingError(
        503,
        "CALENDAR_UNAVAILABLE",
        "The tutor calendar could not be updated. Your credit was not used.",
      );
    }
    return null;
  } catch (error) {
    sendBookingError(error, res);
    if (error instanceof BookingError) return error;
    if (error instanceof BookingServiceError) {
      return new BookingError(error.status, error.code, error.message);
    }
    return new BookingError(500, "BOOKING_UNAVAILABLE", "Booking service temporarily unavailable");
  }
}

router.post("/booking/slot-holds/release", async (req: AuthedRequest, res): Promise<void> => {
  try {
    requireStudentBooker(req.appUser!);
    const paymentId = stringField((req.body ?? {}) as Record<string, unknown>, "paymentId");
    if (!paymentId) throw new BookingError(400, "PAYMENT_REQUIRED", "A payment is required.");
    const [payment] = await db
      .select({ id: paymentsTable.id, status: paymentsTable.status })
      .from(paymentsTable)
      .where(and(eq(paymentsTable.id, paymentId), eq(paymentsTable.clientUserId, req.appUser!.id)))
      .limit(1);
    if (!payment) throw new BookingError(404, "PAYMENT_NOT_FOUND", "That payment could not be found.");
    if (payment.status === "paid") {
      res.json({ released: false });
      return;
    }
    await releaseSlotHoldForPayment(db, payment.id);
    res.json({ released: true });
  } catch (error) {
    sendBookingError(error, res);
  }
});

const PAID_BOOKING_REFUSAL_CODES = new Set([
  "SCHEDULE_CONFLICT",
  "SLOT_UNAVAILABLE",
  "BOOKING_UNAVAILABLE",
  "CALENDAR_RECONNECT_REQUIRED",
]);

async function notifyPaidReconnectRefusal(args: {
  paymentId: string;
  clientName: string;
  slotStartIso: string;
  sessionId?: string | null;
}): Promise<void> {
  await notifyPaidBookingReconnectRefusal({
    paymentId: args.paymentId,
    clientName: args.clientName,
    slotStartIso: args.slotStartIso,
    sessionId: args.sessionId,
  });
}

router.post("/booking/sessions/from-payment", async (req: AuthedRequest, res): Promise<void> => {
  try {
    requireStudentBooker(req.appUser!);
    const paymentId = stringField((req.body ?? {}) as Record<string, unknown>, "paymentId");
    if (!paymentId) throw new BookingError(400, "PAYMENT_REQUIRED", "A payment is required.");
    let [payment] = await db
      .select()
      .from(paymentsTable)
      .where(
        and(eq(paymentsTable.id, paymentId), eq(paymentsTable.clientUserId, req.appUser!.id)),
      )
      .limit(1);
    if (!payment) throw new BookingError(404, "PAYMENT_NOT_FOUND", "That payment could not be found.");
    if (payment.status === "pending") {
      await reconcilePendingStripeCheckouts({
        clientUserId: req.appUser!.id,
        actorUserId: req.appUser!.id,
      });
      [payment] = await db
        .select()
        .from(paymentsTable)
        .where(eq(paymentsTable.id, paymentId))
        .limit(1);
    }
    if (!payment || payment.status !== "paid") {
      throw new BookingError(409, "PAYMENT_NOT_CONFIRMED", BOOKING_CHECKOUT_PAYMENT_PENDING);
    }
    await withPaymentBookingLock(paymentId, async () => {
      const [lockedPayment] = await db
        .select()
        .from(paymentsTable)
        .where(eq(paymentsTable.id, paymentId))
        .limit(1);
      if (!lockedPayment || lockedPayment.status !== "paid") {
        throw new BookingError(409, "PAYMENT_NOT_CONFIRMED", BOOKING_CHECKOUT_PAYMENT_PENDING);
      }
      const live = await liveBookedSessionForPayment(lockedPayment.auditMetadata);
      if (live) {
        const [existing] = await db
          .select()
          .from(sessionsTable)
          .where(eq(sessionsTable.id, live.id))
          .limit(1);
        if (existing) {
          queueStudentBookingConfirmation({ sessionId: existing.id, paymentId });
          res.status(201).json(await bookingSessionShape(existing));
          return;
        }
      }
      const intent = bookingIntentFromMetadata(lockedPayment.auditMetadata);
      if (!intent) {
        throw new BookingError(
          409,
          "BOOKING_INTENT_MISSING",
          "This payment is not tied to a chosen time. Your hours are on your account. Choose another time.",
        );
      }
      const bookingRequest = req as AuthedRequest & {
        body: Record<string, unknown>;
        bookingSlotTakenMessage?: string;
        bookingHoldPaymentId?: string;
        onPrepaidBooked?: (sessionId: string) => Promise<void>;
      };
      bookingRequest.body = {
        tutorProfileId: intent.tutorProfileId,
        startTime: intent.startTime,
        durationMinutes: intent.durationMinutes,
        ...(intent.service === "college-consulting" ? { subject: "College Consulting" } : {}),
      };
      bookingRequest.bookingSlotTakenMessage = BOOKING_CHECKOUT_SLOT_TAKEN;
      bookingRequest.bookingHoldPaymentId = paymentId;
      bookingRequest.onPrepaidBooked = async (sessionId: string) => {
        await rememberBookedPayment(paymentId, sessionId);
        await linkEssayRequestToSession(paymentId, sessionId);
      };
      const refusal = await respondWithPrepaidBooking(bookingRequest, res);
      if (refusal && PAID_BOOKING_REFUSAL_CODES.has(refusal.code)) {
        const [after] = await db
          .select({ auditMetadata: paymentsTable.auditMetadata })
          .from(paymentsTable)
          .where(eq(paymentsTable.id, paymentId))
          .limit(1);
        if (await liveBookedSessionForPayment(after?.auditMetadata)) return;
        try {
          await notifyPaidReconnectRefusal({
            paymentId,
            clientName: req.appUser!.displayName,
            slotStartIso: intent.startTime,
          });
        } catch {
          // The refusal is already on the wire. A later webhook retry can still notify.
        }
      }
    });
  } catch (error) {
    sendBookingError(error, res);
  }
});

/**
 * Webhook booking is limited to an active hold. If the hold has expired, this
 * returns without creating a session so the hours stay on the account.
 */
async function bookActiveHoldForPayment(paymentId: string): Promise<void> {
  await withPaymentBookingLock(paymentId, async () => {
    const [payment] = await db
      .select()
      .from(paymentsTable)
      .where(eq(paymentsTable.id, paymentId))
      .limit(1);
    if (!payment || payment.status !== "paid" || !payment.clientUserId) return;
    const alreadyBooked = await liveBookedSessionForPayment(payment.auditMetadata);
    if (alreadyBooked) {
      queueStudentBookingConfirmation({ sessionId: alreadyBooked.id, paymentId });
      return;
    }
    const intent = bookingIntentFromMetadata(payment.auditMetadata);
    if (!intent) return;
    const [user] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, payment.clientUserId))
      .limit(1);
    if (!user || user.id !== payment.clientUserId) return;
    const bookingRequest = {
      appUser: user,
      body: {
        tutorProfileId: intent.tutorProfileId,
        startTime: intent.startTime,
        durationMinutes: intent.durationMinutes,
        ...(intent.service === "college-consulting" ? { subject: "College Consulting" } : {}),
      },
      bookingSlotTakenMessage: BOOKING_CHECKOUT_SLOT_TAKEN,
      bookingHoldPaymentId: paymentId,
      onPrepaidBooked: async (sessionId: string) => {
        await rememberBookedPayment(paymentId, sessionId);
        await linkEssayRequestToSession(paymentId, sessionId);
      },
    } as AuthedRequest & {
      bookingSlotTakenMessage?: string;
      bookingHoldPaymentId?: string;
      onPrepaidBooked?: (sessionId: string) => Promise<void>;
    };
    let status = 200;
    const res = {
      status(code: number) {
        status = code;
        return this;
      },
      json() {
        return this;
      },
    } as unknown as Response;
    const refusal = await respondWithPrepaidBooking(bookingRequest, res);
    if (refusal && PAID_BOOKING_REFUSAL_CODES.has(refusal.code)) {
      const [after] = await db
        .select({ auditMetadata: paymentsTable.auditMetadata })
        .from(paymentsTable)
        .where(eq(paymentsTable.id, paymentId))
        .limit(1);
      if (await liveBookedSessionForPayment(after?.auditMetadata)) return;
      await notifyPaidReconnectRefusal({
        paymentId,
        clientName: user.displayName,
        slotStartIso: intent.startTime,
      });
    }
    if (status >= 500) {
      throw new Error("Held checkout could not be booked.");
    }
  });
}

setHeldCheckoutBooker(bookActiveHoldForPayment);

router.post("/booking/sessions/:sessionId/cancel", async (req: AuthedRequest, res): Promise<void> => {
  try {
    const sessionId = typeof req.params.sessionId === "string" ? req.params.sessionId : "";
    const session = await sessionForActor(sessionId, req.appUser!);
    if (session.bookingStatus === "cancelled") {
      res.json(await bookingSessionShape(session, { creditRestored: false }));
      return;
    }
    assertSessionAllowsScheduleChange(session, "cancel");
    if (session.providerEventId && session.tutorUserId) {
      const profile = await db
        .select({ id: tutorProfilesTable.id, email: tutorProfilesTable.email })
        .from(tutorProfilesTable)
        .where(eq(tutorProfilesTable.userId, session.tutorUserId))
        .limit(1);
      const adminWriter = await findStoredAdminCalendarWriter();
      const onAdminCalendar = Boolean(
        adminWriter && session.providerCalendarId?.trim() === adminWriter.appCalendarId,
      );
      const access = onAdminCalendar
        ? await calendarAccess(adminWriter!.tutorProfileId)
        : profile[0]
          ? await calendarAccess(profile[0].id)
          : null;
      if (!access) throw new BookingError(409, "CALENDAR_DISCONNECTED", "The tutor's calendar is disconnected.");
      const calendarSession = onAdminCalendar ? { ...session, tutorUserId: null } : session;
      await runTutorCalendarCall(access, (token) =>
        writeStoredSessionEvent(calendarSession, token, () =>
          deleteGoogleEvent(
            token,
            sessionEventCalendarId(session.providerCalendarId),
            session.providerEventId!,
            googleCalendarSendUpdatesForSubjects(session.subject, {
              tutorEmail: profile[0]?.email,
            }),
          ),
        ),
      );
    }
    const reason = stringField((req.body ?? {}) as Record<string, unknown>, "reason") || "Cancelled by client";
    const result = await db.transaction(async (tx) =>
      cancelBookingWithCreditPolicy(tx, {
        session,
        reason,
        actorUserId: req.appUser!.id,
      }),
    );
    scheduleNikaNeelPayout("cancelled", result.session);
    await notifyAdministratorsOfBooking({
      kind: "booking_cancelled",
      sessionId: result.session.id,
      title: result.creditRestored ? "SAT booking cancelled — credit restored" : "SAT booking cancelled — credit retained",
      message: `${req.appUser!.displayName} cancelled ${result.session.title}. Credit restored: ${result.creditRestored ? "yes" : "no"}.`,
    });
    res.json(await bookingSessionShape(result.session, { creditRestored: result.creditRestored }));
  } catch (error) {
    sendBookingError(error, res);
  }
});

router.post("/booking/sessions/:sessionId/reschedule", async (req: AuthedRequest, res): Promise<void> => {
  try {
    const sessionId = typeof req.params.sessionId === "string" ? req.params.sessionId : "";
    const session = await sessionForActor(sessionId, req.appUser!);
    if (session.bookingStatus === "cancelled") {
      throw new BookingError(409, "SESSION_CANCELLED", "A cancelled session cannot be rescheduled.");
    }
    assertSessionAllowsScheduleChange(session, "reschedule");
    const start = asDate((req.body ?? {}).startTime);
    if (start <= new Date()) throw new BookingError(400, "INVALID_TIME", "Choose a future time.");
    const profile = session.tutorUserId
      ? (await db
          .select()
          .from(tutorProfilesTable)
          .where(eq(tutorProfilesTable.userId, session.tutorUserId))
          .limit(1))[0]
      : undefined;
    if (!profile) throw new BookingError(409, "TUTOR_NOT_FOUND", "This session has no bookable tutor.");
    const { rule, access, slots } = await slotsForTutor(
      profile.id,
      new Date(start.getTime() - 1),
      new Date(start.getTime() + session.durationMinutes * 60_000 + 1),
      session.durationMinutes,
      session.id,
      true,
    );
    if (!slots.includes(start.toISOString())) {
      throw new BookingError(409, "SLOT_UNAVAILABLE", "That time is no longer available. Choose another slot.");
    }
    const adminWriter = await findStoredAdminCalendarWriter();
    const onAdminCalendar = Boolean(
      adminWriter && session.providerCalendarId?.trim() === adminWriter.appCalendarId,
    );
    if (!access && !onAdminCalendar) {
      throw new BookingError(409, "CALENDAR_DISCONNECTED", "The tutor's calendar is disconnected.");
    }
    const writeAccess = onAdminCalendar
      ? await calendarAccess(adminWriter!.tutorProfileId)
      : access;
    if (!writeAccess) {
      throw new BookingError(409, "CALENDAR_DISCONNECTED", "The tutor's calendar is disconnected.");
    }
    const end = new Date(start.getTime() + session.durationMinutes * 60_000);
    const participantIds = [session.clientUserId, session.tutorUserId].filter(
      (id): id is string => Boolean(id),
    );
    const previousStart = session.dateTime;
    const [student, tutorParty, dedicatedMeetUrl] = await Promise.all([
      calendarInviteParty(session.clientUserId),
      calendarInviteParty(session.tutorUserId, { email: profile.email }),
      loadDedicatedMeetUrl(session.clientUserId),
    ]);
    const attendeeEmail = student.email ?? "";
    const sendUpdates = googleCalendarSendUpdatesForSubjects(session.subject, {
      tutorEmail: profile.email,
    });
    const organizerIsTutor = googleAccountOrganizesAsTutor(
      writeAccess.connection.googleAccountEmail,
      profile.email,
    );
    const tutorAttendee = tutorAttendeeForOrganizer({
      organizerIsTutor,
      tutorEmail: profile.email,
      subjects: [session.subject],
    });
    const inviteAt = (startTime: Date, timeZone: string) =>
      neelNikaCalendarEvent({
        title: session.title,
        start: startTime,
        durationMinutes: session.durationMinutes,
        timeZone,
        attendeeEmail,
        location: SHARED_FALL_MEETING_URL,
        student,
        tutor: tutorAttendee.inviteTutor && !organizerIsTutor
          ? { ...tutorParty, email: profile.email }
          : tutorParty,
        inviteTutor: tutorAttendee.inviteTutor,
        clientUserId: session.clientUserId,
        tutorName: profile.name,
        tutorEmail: profile.email,
        dedicatedMeetUrl,
      });
    const calendarSession = onAdminCalendar ? { ...session, tutorUserId: null } : session;
    const moved = inviteAt(start, rule.timezone);
    const eventWrite = session.providerEventId
      ? await runTutorCalendarCall(writeAccess, (token) =>
          writeStoredSessionEvent(calendarSession, token, async () =>
            alignWrittenCalendarEvent(
              token,
              sessionEventCalendarId(session.providerCalendarId),
              moved.meetUrl,
              await (moved.meetUrl
                ? updateGoogleEventWithMeetFallback(
                    token,
                    sessionEventCalendarId(session.providerCalendarId),
                    session.providerEventId!,
                    moved.body,
                    sendUpdates,
                  )
                : updateGoogleEvent(
                    token,
                    sessionEventCalendarId(session.providerCalendarId),
                    session.providerEventId!,
                    moved.body,
                    sendUpdates,
                  )),
            ),
          ),
        )
      : null;
    const event = eventWrite?.status === "updated" ? eventWrite.value : null;
    let updated: typeof sessionsTable.$inferSelect;
    try {
      updated = await db.transaction(async (tx) => {
        await acquireBookingLocks(tx, participantIds, start.toISOString());
        await assertSlotNotHeld(tx, {
          tutorProfileId: profile.id,
          start,
          end,
        });
        await assertNoScheduleConflict(tx, {
          participantIds,
          start,
          end,
          excludeSessionId: session.id,
        });
        const [row] = await tx
          .update(sessionsTable)
          .set({
            dateTime: start,
            timezone: rule.timezone,
            bookingStatus: "rescheduled",
            providerEventId: event?.id ?? session.providerEventId,
            providerEventUrl: event?.htmlLink ?? moved.meetUrl ?? session.providerEventUrl,
            meetUrl: event ? storedConferenceMeetUrl(event, moved.meetUrl) : session.meetUrl,
            updatedAt: new Date(),
          })
          .where(eq(sessionsTable.id, session.id))
          .returning();
        if (!row) {
          throw new BookingError(500, "RESCHEDULE_FAILED", "The session could not be rescheduled.");
        }
        return row;
      });
    } catch (error) {
      if (session.providerEventId) {
        try {
          const rewind = inviteAt(previousStart, session.timezone);
          await runTutorCalendarCall(writeAccess, (token) =>
            writeStoredSessionEvent(calendarSession, token, () =>
              rewind.meetUrl
                ? updateGoogleEventWithMeetFallback(
                    token,
                    sessionEventCalendarId(session.providerCalendarId),
                    session.providerEventId!,
                    rewind.body,
                    sendUpdates,
                  )
                : updateGoogleEvent(
                    token,
                    sessionEventCalendarId(session.providerCalendarId),
                    session.providerEventId!,
                    rewind.body,
                    sendUpdates,
                  ),
            ),
          );
        } catch {
          // Keep the scheduling error if the calendar rewind fails.
        }
      }
      throw error;
    }
    scheduleNikaNeelPayout("rescheduled", updated, profile.id);
    try {
      await provisionSatSessionOnBooking(updated, req.appUser!.id);
    } catch {
      await ensureMichelleSophiaLamasSatPrepSlidesSafe(updated.id);
    }
    res.json(await bookingSessionShape(updated));
  } catch (error) {
    sendBookingError(error, res);
  }
});

async function financialSummary(clientUserId: string) {
  const [invoiceRows, paymentRows, entries] = await Promise.all([
    db
      .select()
      .from(invoicesTable)
      .where(eq(invoicesTable.clientUserId, clientUserId))
      .orderBy(desc(invoicesTable.createdAt)),
    db
      .select({
        id: paymentsTable.id,
        invoiceId: paymentsTable.invoiceId,
        productId: paymentsTable.productId,
        productName: satProductsTable.name,
        amountCents: paymentsTable.amountCents,
        refundedAmountCents: paymentsTable.refundedAmountCents,
        status: paymentsTable.status,
        method: paymentsTable.method,
        failureReason: paymentsTable.failureReason,
        receiptUrl: paymentsTable.receiptUrl,
        verifiedAt: paymentsTable.verifiedAt,
        paidAt: paymentsTable.paidAt,
        createdAt: paymentsTable.createdAt,
      })
      .from(paymentsTable)
      .leftJoin(satProductsTable, eq(satProductsTable.id, paymentsTable.productId))
      .where(eq(paymentsTable.clientUserId, clientUserId))
      .orderBy(desc(paymentsTable.createdAt)),
    db
      .select({
        id: creditLedgerTable.id,
        clientUserId: creditLedgerTable.clientUserId,
        entryType: creditLedgerTable.entryType,
        hours: creditLedgerTable.hours,
        note: creditLedgerTable.note,
        productId: creditLedgerTable.productId,
        referenceType: creditLedgerTable.referenceType,
        referenceId: creditLedgerTable.referenceId,
        createdAt: creditLedgerTable.createdAt,
      })
      .from(creditLedgerTable)
      .where(eq(creditLedgerTable.clientUserId, clientUserId))
      .orderBy(desc(creditLedgerTable.createdAt)),
  ]);
  const bookableEntries = withoutCheckoutTestHours(entries, await liveCheckoutTestProductIds());
  const creditSummary = creditHoursSummary(bookableEntries);
  return {
    ...creditSummary,
    remainingHours: creditSummary.remainingHours,
    invoices: invoiceRows.map((invoice) => ({
      id: invoice.id,
      status: invoice.status,
      provider: invoice.provider,
      providerInvoiceId: invoice.providerInvoiceId,
      description: invoice.description,
      issuerName: invoice.issuerName,
      issuerEmail: invoice.issuerEmail,
      issuerAddress: invoice.issuerAddress,
      clientName: invoice.clientName || null,
      clientEmail: invoice.clientEmail || null,
      lineItems: invoice.lineItems,
      subtotalCents: invoice.subtotalCents,
      discountCents: invoice.discountCents,
      taxCents: invoice.taxCents,
      totalCents: invoice.totalCents,
      paymentInstructions: invoice.paymentInstructions,
      hostedInvoiceUrl: invoice.hostedInvoiceUrl,
      receiptUrl: invoice.receiptUrl,
      dueAt: invoice.dueAt,
      paidAt: invoice.paidAt,
      createdAt: invoice.createdAt,
    })),
    payments: paymentRows,
    credits: entries,
  };
}

router.get("/financials", async (req: AuthedRequest, res): Promise<void> => {
  const subjectUserId = await dataSubjectUserId(req.appUser!);
  const summary = await financialSummary(subjectUserId);
  res.json({
    ...summary,
    readOnly: req.appUser!.role === "viewer",
    providerStatus: process.env.STRIPE_WEBHOOK_SECRET
      ? "connected"
      : "connected_webhook_setup_required",
  });
});

router.get("/billing-history", async (req: AuthedRequest, res): Promise<void> => {
  const query = GetBillingHistoryQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: "Invalid billing history request" });
    return;
  }
  const requested = query.data.clientId?.trim() || null;
  if (requested && !UUID_PATTERN.test(requested)) {
    res.status(400).json({ error: "Invalid client ID" });
    return;
  }
  const subjectUserId = await dataSubjectUserId(req.appUser!);
  const adminClientFound =
    Boolean(requested) &&
    requested !== subjectUserId &&
    req.appUser!.role === "administrator" &&
    (Boolean(await clientForAdminPreview(req.appUser!, requested!)) || isNeelDharniUser(requested!));
  const access = resolveBillingHistoryAccess({
    role: req.appUser!.role,
    subjectUserId,
    requestedClientId: requested,
    adminClientFound,
  });
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
    return;
  }
  const payments = await loadBillingHistory(access.clientId);
  const portalInvoice = presentSophiaNovemberInvoice({
    requester: req.appUser!,
    clientUserId: access.clientId,
    stored: await loadSophiaNovemberInvoice(access.clientId),
  });
  res.json(
    GetBillingHistoryResponse.parse({
      readOnly: access.readOnly,
      payments:
        portalInvoice.kind === "paid"
          ? [portalInvoice.history, ...payments]
          : payments,
    }),
  );
});


async function resolveDirectBookingProduct(
  user: AppUser,
  intent: { tutorProfileId: string; durationMinutes: number },
  options: { consulting: boolean },
) {
  const [tutor] = await db
    .select({
      id: tutorProfilesTable.id,
      name: tutorProfilesTable.name,
      email: tutorProfilesTable.email,
      userId: tutorProfilesTable.userId,
      calendarStatus: tutorProfilesTable.calendarStatus,
    })
    .from(tutorProfilesTable)
    .where(eq(tutorProfilesTable.id, intent.tutorProfileId))
    .limit(1);
  if (!tutor) return { status: 404 as const, error: "A tutor is required." };
  if (victoriaBookingRefused(tutor) && !sophiaMayBookVictoria(tutor, user.id)) {
    return { status: 404 as const, error: "This tutor cannot be checked out from the booking calendar." };
  }
  const consulting = options.consulting;
  const tutorKey = consulting
    ? collegeConsultingTutorKeyForProfile(tutor)
    : satTutorKeyForName(tutor.name);
  if (
    !tutorKey ||
    (!consulting && !canBookSatTutor(tutorKey, user) && !sophiaMayBookVictoria(tutor, user.id)) ||
    (victoriaBookingRefused({ tutorKey }) && !sophiaMayBookVictoria(tutor, user.id))
  ) {
    return { status: 404 as const, error: "This tutor cannot be checked out from the booking calendar." };
  }
  const products = await db
    .select({
      id: satProductsTable.id,
      slug: satProductsTable.slug,
      durationHours: satProductsTable.durationHours,
      totalPriceCents: satProductsTable.totalPriceCents,
      active: satProductsTable.active,
    })
    .from(satProductsTable)
    .where(eq(satProductsTable.active, true));
  const selected = selectBookingCheckoutProduct({
    audience: consulting ? "consulting" : "sat",
    tutorKey,
    durationMinutes: intent.durationMinutes,
    products: products.map((product) => ({
      ...product,
      durationHours: Number(product.durationHours),
      totalPriceCents: Number(product.totalPriceCents),
    })),
  });
  if (!selected) {
    return { status: 404 as const, error: "No checkout product matches this tutor and length." };
  }
  const [product] = await db
    .select()
    .from(satProductsTable)
    .where(and(eq(satProductsTable.id, selected.id), eq(satProductsTable.active, true)))
    .limit(1);
  if (!product) return { status: 404 as const, error: "No checkout product matches this tutor and length." };
  return { product, tutor };
}

router.post(
  "/payments/checkout",
  ensureRole(["student", "administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (stringField(body, "essayRequestId")) {
      await handleEssayCheckoutRequest(req, res, assertDirectCheckoutSlotOpen);
      return;
    }
    const requestedProductId = stringField(body, "productId");
    const customAllocations = customPackageAllocationsFromBody(body);
    const intentResult = bookingIntentFromBody(body);
    if (intentResult.present && "error" in intentResult) {
      res.status(400).json({ error: intentResult.error });
      return;
    }
    let product: typeof satProductsTable.$inferSelect | undefined;
    let bookingIntent: ReturnType<typeof bookingIntentFromMetadata> = null;
    let bookingTutor: { id: string; userId: string | null } | null = null;
    if (intentResult.present && "intent" in intentResult) {
      const consultingCheckout =
        isNeelDharniUser(req.appUser!.id) ||
        samaCollegeConsultingBooking(req.appUser, body.subject) ||
        samaCollegeConsultingBooking(req.appUser, body.service);
      const resolved = await resolveDirectBookingProduct(
        req.appUser!,
        intentResult.intent,
        { consulting: consultingCheckout },
      );
      if ("error" in resolved) {
        res.status(resolved.status ?? 404).json({ error: resolved.error });
        return;
      }
      if (requestedProductId && requestedProductId !== resolved.product.id) {
        res.status(409).json({ error: "That product does not match this tutor and length." });
        return;
      }
      product = resolved.product;
      bookingIntent = intentResult.intent;
      if (
        bookingIntent.service === "college-consulting" &&
        !isSamaPostgradTestStudent(req.appUser)
      ) {
        bookingIntent = {
          tutorProfileId: bookingIntent.tutorProfileId,
          startTime: bookingIntent.startTime,
          durationMinutes: bookingIntent.durationMinutes,
        };
      }
      bookingTutor = resolved.tutor;
    } else if (customAllocations) {
      await ensureSatTutorProducts();
      const [listed] = await db
        .select()
        .from(satProductsTable)
        .where(
          and(
            eq(satProductsTable.slug, "sat-custom-10"),
            eq(satProductsTable.active, true),
          ),
        )
        .limit(1);
      product = listed;
    } else {
      const [listed] = await db
        .select()
        .from(satProductsTable)
        .where(
          and(
            eq(satProductsTable.id, requestedProductId),
            eq(satProductsTable.active, true),
          ),
        )
        .limit(1);
      product = listed;
    }
    if (!product) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    if (isNikaEssaySlug(product.slug)) {
      res.status(400).json({
        error: "Upload the essay and choose a due time before checkout.",
      });
      return;
    }
    if (victoriaBookingRefused({ slug: product.slug })) {
      res.status(404).json({ error: "This tutor cannot be checked out from the booking calendar." });
      return;
    }
    const testCheckout = product.slug === SAMA_LIVE_CHECKOUT_TEST_SLUG;
    if (testCheckout && !canBuySamaLiveCheckoutTest(req.appUser!)) {
      res.status(403).json({ error: "This checkout is not available for this account." });
      return;
    }
    if (!testCheckout) {
      const audience = checkoutAudienceForSlug(req.appUser!.id, product.slug, req.appUser);
      if (audience === "forbidden") {
        res.status(403).json({
          error: isNeelDharniUser(req.appUser!.id)
            ? "This account buys College Consulting hours only."
            : "College Consulting checkout is not available for this account.",
        });
        return;
      }
      const alignment = consultingCatalogAlignment(product);
      if (alignment) {
        const [aligned] = await db
          .update(satProductsTable)
          .set({
            name: alignment.name,
            description: alignment.description,
            totalPriceCents: alignment.totalPriceCents,
            effectiveHourlyRateCents: alignment.effectiveHourlyRateCents,
            ...(alignment.clearStripeIds
              ? { stripeProductId: null, stripePriceId: null }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(satProductsTable.id, product.id))
          .returning();
        if (aligned) Object.assign(product, aligned);
      }
      if (audience === "sat") {
        const bookedTutorKey = satTutorKeyForSlug(product.slug);
        if (bookedTutorKey && !canBookSatTutor(bookedTutorKey, req.appUser)) {
          res.status(404).json({ error: "SAT product not found" });
          return;
        }
      }
      if (audience === "sat" && isLegacySharedSatSlug(product.slug)) {
        res.status(403).json({ error: "Choose a tutor to buy SAT hours." });
        return;
      }
      if (
        audience === "sat" &&
        !isStandardSatTutorProduct(product) &&
        !isSatPackageCheckoutSlug(product.slug)
      ) {
        res.status(404).json({ error: "SAT product not found" });
        return;
      }
      if (audience === "sat" && isSatHybridPackageSlug(product.slug) && !canBuySatHybridPackage(product.slug, req.appUser)) {
        res.status(404).json({ error: "SAT product not found" });
        return;
      }
      if (audience === "sat" && isSatCustomPackageSlug(product.slug) && !customAllocations) {
        res.status(400).json({ error: "Choose two tutors and session counts for a custom package." });
        return;
      }
      if (
        audience === "sat" &&
        !selfServeSatBookingForAccount({
          role: req.appUser!.role,
          email: req.appUser!.email,
        })
      ) {
        res.status(403).json({
          error: "SAT checkout is not available for this account.",
        });
        return;
      }
    }
    let packageQuote: ReturnType<typeof quoteSatPackageAllocations> | null = null;
    if (!testCheckout && isSatCustomPackageSlug(product.slug) && customAllocations) {
      try {
        packageQuote = quoteCustomSatPackage(customAllocations, req.appUser);
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : "Invalid custom package." });
        return;
      }
    } else if (!testCheckout && isSatHybridPackageSlug(product.slug)) {
      const hybrid = satHybridPackageForSlug(product.slug);
      if (!hybrid) {
        res.status(404).json({ error: "SAT product not found" });
        return;
      }
      try {
        packageQuote = quoteSatPackageAllocations(hybrid.allocations, req.appUser);
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : "Invalid package." });
        return;
      }
    }
    const tuitionCents = packageQuote
      ? packageQuote.packagePriceCents
      : bookingIntent &&
          !testCheckout &&
          checkoutAudienceForSlug(req.appUser!.id, product.slug, req.appUser) === "sat" &&
          satTutorKeyForSlug(product.slug)
        ? displayedSatBookingPriceCents(
            satTutorKeyForSlug(product.slug)!,
            bookingIntent.durationMinutes,
            req.appUser,
          )
        : !testCheckout && checkoutAudienceForSlug(req.appUser!.id, product.slug, req.appUser) === "sat"
          ? displayedSatPriceCents(product, req.appUser)
          : product.totalPriceCents;
    const satCardCheckout =
      !testCheckout && checkoutAudienceForSlug(req.appUser!.id, product.slug, req.appUser) === "sat";
    const cardCharge = satCardCheckout ? stripeCheckoutCharge(tuitionCents) : null;
    const chargeCents = cardCharge ? cardCharge.stripeTotalCents : tuitionCents;
    const creditHours = bookingIntent
      ? bookingIntent.durationMinutes / 60
      : Number(product.durationHours);
    if (bookingIntent) {
      try {
        await assertDirectCheckoutSlotOpen(req.appUser!.id, bookingIntent);
      } catch (error) {
        if (error instanceof BookingError) {
          res.status(error.status).json({ code: error.code, error: error.message });
          return;
        }
        throw error;
      }
    }
    const holdExpiresAt = bookingIntent ? checkoutHoldExpiresAt() : null;
    let invoice: typeof invoicesTable.$inferSelect;
    let payment: typeof paymentsTable.$inferSelect;
    try {
      [invoice, payment] = await db.transaction(async (tx) => {
      const [createdInvoice] = await tx
        .insert(invoicesTable)
        .values({
          clientUserId: req.appUser!.id,
          status: "pending",
          provider: "stripe_checkout",
          description: product.name,
          clientName: req.appUser!.displayName,
          clientEmail: req.appUser!.email,
          lineItems: [
            {
              description: product.name,
              quantity: 1,
              unitPriceCents: tuitionCents,
              productId: product.id,
            },
            ...(cardCharge && cardCharge.stripeFeeCents > 0
              ? [{
                  description: "Card processing fee",
                  quantity: 1,
                  unitPriceCents: cardCharge.stripeFeeCents,
                  productId: product.id,
                }]
              : []),
          ],
          subtotalCents: tuitionCents,
          totalCents: chargeCents,
          createdBy: req.appUser!.id,
        })
        .returning();
      const [createdPayment] = await tx
        .insert(paymentsTable)
        .values({
          clientUserId: req.appUser!.id,
          invoiceId: createdInvoice!.id,
          productId: product.id,
          amountCents: chargeCents,
          tutorShareCents: 0,
          platformShareCents: chargeCents,
          status: "pending",
          method: "stripe_checkout",
          auditMetadata: {
            offer: product.slug,
            owner: "accepted_admissions",
            customerEmail: req.appUser!.email,
            creditsGrantedOnPaidWebhook: creditHours,
            catalogPriceCents: product.totalPriceCents,
            tuitionSubtotalCents: tuitionCents,
            stripeFeeCents: cardCharge?.stripeFeeCents ?? 0,
            clientPriceOverride: tuitionCents !== product.totalPriceCents,
            ...(packageQuote
              ? {
                  packageAllocations: compactPackageAllocations(packageQuote.allocations),
                  regularPriceCents: packageQuote.regularPriceCents,
                  packagePriceCents: packageQuote.packagePriceCents,
                }
              : {}),
            ...(bookingIntent ? { bookingIntent } : {}),
          },
        })
        .returning();
      if (bookingIntent && holdExpiresAt && bookingTutor) {
        await claimBookingSlotHold(tx, {
          tutorProfileId: bookingIntent.tutorProfileId,
          tutorUserId: bookingTutor.userId,
          clientUserId: req.appUser!.id,
          paymentId: createdPayment!.id,
          start: new Date(bookingIntent.startTime),
          durationMinutes: bookingIntent.durationMinutes,
          expiresAt: holdExpiresAt,
        });
      }
      return [createdInvoice!, createdPayment!] as const;
    });
    } catch (error) {
      if (error instanceof SlotHoldConflict || error instanceof BookingServiceError) {
        res.status(error.status).json({ code: error.code, error: error.message });
        return;
      }
      throw error;
    }
    try {
      const origin = publicAppOrigin();
      const successUrl = bookingIntent
        ? `${origin}/portal?payment=success&bookPayment=${payment.id}`
        : `${origin}/portal/sat?payment=success`;
      const cancelUrl = bookingIntent
        ? `${origin}/portal?payment=canceled&bookPayment=${payment.id}`
        : `${origin}/portal/sat?payment=canceled`;
      const checkout = await createCheckoutSession({
        user: req.appUser!,
        product,
        invoiceId: invoice.id,
        paymentId: payment.id,
        successUrl,
        cancelUrl,
        unitAmountCents: tuitionCents,
        stripeFeeCents: cardCharge?.stripeFeeCents ?? 0,
        expiresAtUnix: holdExpiresAt ? checkoutHoldExpiresAtUnix(holdExpiresAt) : undefined,
        extraMetadata: packageQuote
          ? { package_allocations: JSON.stringify(compactPackageAllocations(packageQuote.allocations)) }
          : undefined,
      });
      if (holdExpiresAt && checkout.expiresAt) {
        await db
          .update(bookingSlotHoldsTable)
          .set({
            expiresAt: new Date(checkout.expiresAt * 1000),
            updatedAt: new Date(),
          })
          .where(eq(bookingSlotHoldsTable.paymentId, payment.id));
      }
      await db
        .update(paymentsTable)
        .set({
          providerCheckoutSessionId: checkout.id,
          providerPaymentIntentId: checkout.paymentIntentId,
          updatedAt: new Date(),
        })
        .where(eq(paymentsTable.id, payment.id));
      res.status(201).json({
        paymentId: payment.id,
        invoiceId: invoice.id,
        status: "pending",
        url: checkout.url,
      });
    } catch (error) {
      await db.transaction(async (tx) => {
        await releaseSlotHoldForPayment(tx, payment.id);
        await tx
          .update(paymentsTable)
          .set({
            status: "failed",
            failureReason: stripeErrorMessage(error),
            updatedAt: new Date(),
          })
          .where(eq(paymentsTable.id, payment.id));
        await tx
          .update(invoicesTable)
          .set({ status: "failed" })
          .where(eq(invoicesTable.id, invoice.id));
      });
      res.status(502).json({ error: stripeErrorMessage(error) });
    }
  },
);

router.post(
  "/payments/wise-checkout",
  ensureRole(["student"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const productId = stringField(body, "productId");
    const customAllocations = customPackageAllocationsFromBody(body);
    if (!productId && !customAllocations) {
      res.status(400).json({ error: "Choose an SAT offer." });
      return;
    }
    try {
      await ensureSatTutorProducts();
      const created = await createPendingWiseOrder({
        user: req.appUser!,
        productId: productId || undefined,
        customAllocations,
      });
      res.status(201).json({
        orderId: created.order.id,
        paymentId: created.order.paymentId,
        invoiceId: created.order.invoiceId,
        status: created.order.status,
        referenceCode: created.order.referenceCode,
        amountCents: Number(created.order.amountCents),
        currency: created.order.currency,
        durationHours: Number(created.order.durationHours),
        tutorKey: created.order.tutorKey,
        productName: created.productName,
        instructions: created.instructions,
        payeeEmail: "admin@acceptedadmissions.org",
      });
    } catch (error) {
      if (error instanceof WiseOrderError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      throw error;
    }
  },
);

router.post(
  "/payments/reconcile-checkout",
  ensureRole(["student"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const checkout = await reconcilePendingStripeCheckouts({
      clientUserId: req.appUser!.id,
      actorUserId: req.appUser!.id,
    });
    const ledger = await backfillPaidUncreditedPayments({
      clientUserId: req.appUser!.id,
      dryRun: false,
      actorUserId: req.appUser!.id,
    });
    res.json({ checkout, ledger });
  },
);

router.get(
  "/admin/products",
  ensureRole(["administrator"]),
  async (_req: AuthedRequest, res): Promise<void> => {
    const products = await db
      .select()
      .from(satProductsTable)
      .where(ne(satProductsTable.slug, RETIRED_TEST_SAT_HOUR_SLUG))
      .orderBy(asc(satProductsTable.durationHours));
    res.json(products);
  },
);

router.post(
  "/admin/products",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const slug = stringField(body, "slug").toLowerCase();
    const name = stringField(body, "name");
    const description = stringField(body, "description");
    const durationHours = Number(body.durationHours);
    const totalPriceCents = Number(body.totalPriceCents);
    const active = body.active === undefined ? true : body.active === true;
    if (
      !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(slug) ||
      isRetiredSatTestProduct(slug) ||
      name.length < 2 ||
      name.length > 200 ||
      description.length > 1000 ||
      !Number.isFinite(durationHours) ||
      durationHours < 0.25 ||
      durationHours > 1000 ||
      !Number.isInteger(totalPriceCents) ||
      totalPriceCents < 1 ||
      totalPriceCents > 100_000_000
    ) {
      res.status(400).json({ error: "Enter a valid product slug, name, duration, and price" });
      return;
    }
    try {
      const [product] = await db
        .insert(satProductsTable)
        .values({
          slug,
          name,
          description,
          durationHours,
          totalPriceCents,
          effectiveHourlyRateCents: Math.round(totalPriceCents / durationHours),
          active,
        })
        .returning();
      await db.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "product.created",
        entityType: "sat_product",
        entityId: product!.id,
        metadata: { slug, durationHours, totalPriceCents },
      });
      res.status(201).json(product);
    } catch {
      res.status(409).json({ error: "A product with this slug already exists" });
    }
  },
);

router.patch(
  "/admin/products/:productId",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const productId = typeof req.params.productId === "string" ? req.params.productId : "";
    const body = (req.body ?? {}) as Record<string, unknown>;
    const [existing] = await db
      .select()
      .from(satProductsTable)
      .where(eq(satProductsTable.id, productId))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "SAT product not found" });
      return;
    }
    const slug = body.slug === undefined ? existing.slug : stringField(body, "slug").toLowerCase();
    const name = body.name === undefined ? existing.name : stringField(body, "name");
    const description =
      body.description === undefined ? existing.description : stringField(body, "description");
    const durationHours =
      body.durationHours === undefined ? existing.durationHours : Number(body.durationHours);
    const totalPriceCents =
      body.totalPriceCents === undefined ? existing.totalPriceCents : Number(body.totalPriceCents);
    const active = body.active === undefined ? existing.active : body.active === true;
    if (
      !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(slug) ||
      isRetiredSatTestProduct(slug) ||
      name.length < 2 ||
      name.length > 200 ||
      description.length > 1000 ||
      !Number.isFinite(durationHours) ||
      durationHours < 0.25 ||
      durationHours > 1000 ||
      !Number.isInteger(totalPriceCents) ||
      totalPriceCents < 1 ||
      totalPriceCents > 100_000_000
    ) {
      res.status(400).json({ error: "Enter a valid product slug, name, duration, and price" });
      return;
    }
    try {
      const catalogChanged =
        name !== existing.name ||
        description !== existing.description ||
        totalPriceCents !== existing.totalPriceCents;
      const [product] = await db
        .update(satProductsTable)
        .set({
          slug,
          name,
          description,
          durationHours,
          totalPriceCents,
          effectiveHourlyRateCents: Math.round(totalPriceCents / durationHours),
          active,
          ...(catalogChanged ? { stripeProductId: null, stripePriceId: null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(satProductsTable.id, productId))
        .returning();
      await db.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: active ? "product.updated" : "product.deactivated",
        entityType: "sat_product",
        entityId: product!.id,
        metadata: { slug, durationHours, totalPriceCents, active },
      });
      res.json(product);
    } catch {
      res.status(409).json({ error: "A product with this slug already exists" });
    }
  },
);

router.get(
  "/admin/financials",
  ensureRole(["administrator"]),
  async (_req: AuthedRequest, res): Promise<void> => {
    const [clients, products, invoices, payments, credits, transfers] = await Promise.all([
      db
        .select({
          id: usersTable.id,
          displayName: usersTable.displayName,
          email: usersTable.email,
        })
        .from(usersTable)
        .where(eq(usersTable.role, "student"))
        .orderBy(asc(usersTable.displayName)),
      db
        .select({
          id: satProductsTable.id,
          slug: satProductsTable.slug,
          name: satProductsTable.name,
          description: satProductsTable.description,
          durationHours: satProductsTable.durationHours,
          totalPriceCents: satProductsTable.totalPriceCents,
          effectiveHourlyRateCents: satProductsTable.effectiveHourlyRateCents,
          active: satProductsTable.active,
        })
        .from(satProductsTable)
        .where(ne(satProductsTable.slug, RETIRED_TEST_SAT_HOUR_SLUG))
        .orderBy(asc(satProductsTable.durationHours)),
      db
        .select({
          id: invoicesTable.id,
          clientUserId: invoicesTable.clientUserId,
          clientName: usersTable.displayName,
          status: invoicesTable.status,
          provider: invoicesTable.provider,
          providerInvoiceId: invoicesTable.providerInvoiceId,
          description: invoicesTable.description,
          issuerName: invoicesTable.issuerName,
          issuerEmail: invoicesTable.issuerEmail,
          issuerAddress: invoicesTable.issuerAddress,
          clientEmail: invoicesTable.clientEmail,
          lineItems: invoicesTable.lineItems,
          subtotalCents: invoicesTable.subtotalCents,
          discountCents: invoicesTable.discountCents,
          taxCents: invoicesTable.taxCents,
          totalCents: invoicesTable.totalCents,
          paymentInstructions: invoicesTable.paymentInstructions,
          hostedInvoiceUrl: invoicesTable.hostedInvoiceUrl,
          receiptUrl: invoicesTable.receiptUrl,
          dueAt: invoicesTable.dueAt,
          paidAt: invoicesTable.paidAt,
          createdAt: invoicesTable.createdAt,
        })
        .from(invoicesTable)
        .leftJoin(usersTable, eq(usersTable.id, invoicesTable.clientUserId))
        .orderBy(desc(invoicesTable.createdAt)),
      db
        .select({
          id: paymentsTable.id,
          clientUserId: paymentsTable.clientUserId,
          clientName: usersTable.displayName,
          invoiceId: paymentsTable.invoiceId,
          productId: paymentsTable.productId,
          productName: satProductsTable.name,
          amountCents: paymentsTable.amountCents,
          tutorShareCents: paymentsTable.tutorShareCents,
          platformShareCents: paymentsTable.platformShareCents,
          refundedAmountCents: paymentsTable.refundedAmountCents,
          status: paymentsTable.status,
          method: paymentsTable.method,
          failureReason: paymentsTable.failureReason,
          receiptUrl: paymentsTable.receiptUrl,
          verifiedAt: paymentsTable.verifiedAt,
          paidAt: paymentsTable.paidAt,
          createdAt: paymentsTable.createdAt,
        })
        .from(paymentsTable)
        .leftJoin(usersTable, eq(usersTable.id, paymentsTable.clientUserId))
        .leftJoin(satProductsTable, eq(satProductsTable.id, paymentsTable.productId))
        .orderBy(desc(paymentsTable.createdAt)),
      db
        .select({
          id: creditLedgerTable.id,
          clientUserId: creditLedgerTable.clientUserId,
          clientName: usersTable.displayName,
          entryType: creditLedgerTable.entryType,
          hours: creditLedgerTable.hours,
          note: creditLedgerTable.note,
          productId: creditLedgerTable.productId,
          referenceType: creditLedgerTable.referenceType,
          referenceId: creditLedgerTable.referenceId,
          createdAt: creditLedgerTable.createdAt,
        })
        .from(creditLedgerTable)
        .innerJoin(usersTable, eq(usersTable.id, creditLedgerTable.clientUserId))
        .orderBy(desc(creditLedgerTable.createdAt))
        .limit(100),
      db
        .select({
          id: stripeTransfersTable.id,
          paymentId: stripeTransfersTable.paymentId,
          clientName: usersTable.displayName,
          tutorName: tutorProfilesTable.name,
          amountCents: stripeTransfersTable.amountCents,
          reversedAmountCents: stripeTransfersTable.reversedAmountCents,
          status: stripeTransfersTable.status,
          failureReason: stripeTransfersTable.failureReason,
          createdAt: stripeTransfersTable.createdAt,
        })
        .from(stripeTransfersTable)
        .leftJoin(paymentsTable, eq(paymentsTable.id, stripeTransfersTable.paymentId))
        .leftJoin(usersTable, eq(usersTable.id, paymentsTable.clientUserId))
        .leftJoin(tutorProfilesTable, eq(tutorProfilesTable.id, stripeTransfersTable.tutorProfileId))
        .orderBy(desc(stripeTransfersTable.createdAt)),
    ]);
    const paymentCreditMismatches = await listPaidUncreditedPayments(100);
    const pendingStripeCheckouts = await db
      .select({
        paymentId: paymentsTable.id,
        clientUserId: paymentsTable.clientUserId,
        clientName: usersTable.displayName,
        clientEmail: usersTable.email,
        productName: satProductsTable.name,
        productSlug: satProductsTable.slug,
        expectedHours: satProductsTable.durationHours,
        amountCents: paymentsTable.amountCents,
        status: paymentsTable.status,
        providerCheckoutSessionId: paymentsTable.providerCheckoutSessionId,
        createdAt: paymentsTable.createdAt,
      })
      .from(paymentsTable)
      .leftJoin(usersTable, eq(usersTable.id, paymentsTable.clientUserId))
      .leftJoin(satProductsTable, eq(satProductsTable.id, paymentsTable.productId))
      .where(
        and(
          eq(paymentsTable.method, "stripe_checkout"),
          eq(paymentsTable.status, "pending"),
          isNotNull(paymentsTable.providerCheckoutSessionId),
        ),
      )
      .orderBy(desc(paymentsTable.createdAt))
      .limit(100);
    const wiseOrders = await listWiseOrders(100);
    res.json({
      clients,
      products,
      invoices,
      payments,
      credits,
      transfers,
      expectedStripeWebhookUrl: PRODUCTION_STRIPE_WEBHOOK_URL,
      retiredStripeWebhookHosts: [RETIRED_REPLIT_STRIPE_WEBHOOK_HOST],
      paymentCreditMismatches,
      pendingStripeCheckouts,
      wiseOrders,
    });
  },
);

router.post(
  "/payments/wise-orders/:orderId/check",
  ensureRole(["student"]),
  async (req: AuthedRequest, res): Promise<void> => {
    try {
      const orderId = String(req.params.orderId ?? "");
      const current = await getWiseOrderForClient({
        orderId,
        clientUserId: req.appUser!.id,
      });
      if (current.status === "pending") {
        await reconcilePendingWiseOrders({ cooldownMs: WISE_CLIENT_CHECK_COOLDOWN_MS });
      }
      const order = await getWiseOrderForClient({
        orderId,
        clientUserId: req.appUser!.id,
      });
      res.json({
        orderId: order.id,
        status: order.status,
        referenceCode: order.referenceCode,
        amountCents: order.amountCents,
        paidAt: order.paidAt,
      });
    } catch (error) {
      if (error instanceof WiseOrderError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      throw error;
    }
  },
);

router.post(
  "/admin/wise-orders/sync",
  ensureRole(["administrator"]),
  async (_req: AuthedRequest, res): Promise<void> => {
    try {
      const result = await reconcilePendingWiseOrders();
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Wise payments could not be synced";
      res.status(502).json({ error: message });
    }
  },
);

router.post(
  "/admin/wise-orders/:orderId/mark-paid",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    try {
      const result = await markWiseOrderPaidAndGrantCredits({
        orderId: String(req.params.orderId ?? ""),
        actorUserId: req.appUser!.id,
        verificationSource: "admin_manual",
      });
      res.json({
        order: result.order,
        grantedHours: result.grantedHours,
        alreadyPaid: result.alreadyPaid,
      });
    } catch (error) {
      if (error instanceof WiseOrderError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      throw error;
    }
  },
);

router.post(
  "/admin/wise-orders/:orderId/cancel",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    try {
      const order = await cancelWiseOrder({
        orderId: String(req.params.orderId ?? ""),
        actorUserId: req.appUser!.id,
      });
      res.json({ order });
    } catch (error) {
      if (error instanceof WiseOrderError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      throw error;
    }
  },
);

router.post(
  "/admin/payments/backfill-credits",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const paymentId =
      typeof body.paymentId === "string" && body.paymentId.trim() ? body.paymentId.trim() : undefined;
    const checkout = await reconcilePendingStripeCheckouts({
      paymentId,
      actorUserId: req.appUser!.id,
    });
    const ledger = await backfillPaidUncreditedPayments({
      paymentId,
      dryRun: false,
      actorUserId: req.appUser!.id,
    });
    res.json({ checkout, ledger });
  },
);

router.post(
  "/admin/invoices",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientUserId = stringField(body, "clientUserId");
    const productId = stringField(body, "productId") || undefined;
    const provider = stringField(body, "provider") || "stripe_invoice";
    const rawDays = typeof body.daysUntilDue === "number" ? body.daysUntilDue : 7;
    const daysUntilDue = Math.max(1, Math.min(90, Math.round(rawDays)));
    const [[client], [product]] = await Promise.all([
      db.select().from(usersTable).where(eq(usersTable.id, clientUserId)).limit(1),
      db
        .select()
        .from(satProductsTable)
        .where(
          productId
            ? and(eq(satProductsTable.id, productId), eq(satProductsTable.active, true))
            : sql`false`,
        )
        .limit(1),
    ]);
    let lineItems: InvoiceLineItem[];
    try {
      lineItems = parseInvoiceLineItems(
        body.lineItems,
        product
          ? {
              description: product.name,
              quantity: 1,
              unitPriceCents: product.totalPriceCents,
              productId: product.id,
            }
          : undefined,
      );
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Invalid line items" });
      return;
    }
    if (!client || client.role !== "student" || (provider === "stripe_invoice" && !product)) {
      res.status(404).json({
        error:
          provider === "stripe_invoice"
            ? "Client and an active SAT product are required for Stripe invoices"
            : "Client not found",
      });
      return;
    }
    if (!["stripe_invoice", "manual"].includes(provider) || lineItems.length === 0) {
      res.status(400).json({ error: "Choose a valid provider and add at least one line item" });
      return;
    }
    const discountCents = Number(body.discountCents ?? 0);
    const taxCents = Number(body.taxCents ?? 0);
    if (
      !Number.isFinite(discountCents) ||
      discountCents < 0 ||
      !Number.isFinite(taxCents) ||
      taxCents < 0
    ) {
      res.status(400).json({ error: "Discount and tax must be non-negative amounts" });
      return;
    }
    const totals = invoiceTotals(lineItems, discountCents, taxCents);
    if (totals.totalCents <= 0) {
      res.status(400).json({ error: "Invoice total must be greater than zero" });
      return;
    }
    const hostedChargeCents =
      product && isStandardSatTutorProduct(product)
        ? displayedSatPriceCents(product, client)
        : product?.totalPriceCents;
    if (
      provider === "stripe_invoice" &&
      (!product ||
        !isStandardSatTutorProduct(product) ||
        lineItems.length !== 1 ||
        lineItems[0]!.productId !== product.id ||
        lineItems[0]!.quantity !== 1 ||
        lineItems[0]!.unitPriceCents !== hostedChargeCents ||
        discountCents !== 0 ||
        taxCents !== 0)
    ) {
      res.status(400).json({
        error:
          "Stripe hosted invoices must use one tutor SAT product at this client's price; use Manual / offline for custom line items, tax, or discounts",
      });
      return;
    }
    let dueAt: Date | null;
    try {
      dueAt =
        invoiceDate(body.dueAt) ??
        new Date(Date.now() + daysUntilDue * 24 * 60 * 60 * 1000);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Invalid due date" });
      return;
    }
    const description = stringField(body, "description") || lineItems[0]!.description;
    const issuerName = stringField(body, "issuerName") || "Accepted Admissions";
    const issuerEmail = stringField(body, "issuerEmail");
    const issuerAddress = stringField(body, "issuerAddress");
    const clientName = stringField(body, "clientName") || client.displayName;
    const clientEmail = stringField(body, "clientEmail") || client.email;
    const paymentInstructions = stringField(body, "paymentInstructions");
    const creditProductId = product?.id ?? lineItems.find((item) => item.productId)?.productId;
    const creditProduct = creditProductId
      ? product?.id === creditProductId
        ? product
        : (
            await db
              .select()
              .from(satProductsTable)
              .where(eq(satProductsTable.id, creditProductId))
              .limit(1)
          )[0]
      : undefined;
    let stripeInvoiceAllocation:
      | { tutorShareCents: number; platformShareCents: number }
      | undefined;
    if (provider === "stripe_invoice") {
      stripeInvoiceAllocation = {
        tutorShareCents: 0,
        platformShareCents: hostedChargeCents ?? product!.totalPriceCents,
      };
    }
    const [invoice, payment] = await db.transaction(async (tx) => {
      const [createdInvoice] = await tx
        .insert(invoicesTable)
        .values({
          clientUserId: client.id,
          status: "pending",
          provider,
          description,
          issuerName,
          issuerEmail,
          issuerAddress,
          clientName,
          clientEmail,
          lineItems,
          subtotalCents: totals.subtotalCents,
          discountCents: Math.min(totals.subtotalCents, Math.round(discountCents)),
          taxCents: Math.round(taxCents),
          totalCents: totals.totalCents,
          paymentInstructions,
          dueAt,
          createdBy: req.appUser!.id,
          auditMetadata: { createdBy: req.appUser!.id, createdAt: new Date().toISOString() },
        })
        .returning();
      const [createdPayment] = await tx
        .insert(paymentsTable)
        .values({
          clientUserId: client.id,
          invoiceId: createdInvoice!.id,
          productId: creditProduct?.id,
          amountCents: totals.totalCents,
          ...stripeInvoiceAllocation,
          status: "pending",
          method: provider,
          auditMetadata: stripeInvoiceAllocation
            ? {
                offer: product!.slug,
                owner: "accepted_admissions",
                customerEmail: client.email,
                ...stripeInvoiceAllocation,
              }
            : undefined,
        })
        .returning();
      return [createdInvoice!, createdPayment!];
    });
    if (provider === "manual") {
      await db.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "invoice.manual_created",
        entityType: "invoice",
        entityId: invoice.id,
        metadata: { clientUserId: client.id, lineItemCount: lineItems.length },
      });
      res.status(201).json(invoice);
      return;
    }
    try {
      const hosted = await createHostedInvoice({
        user: client,
        product: product!,
        invoiceId: invoice.id,
        paymentId: payment.id,
        daysUntilDue,
        unitAmountCents: hostedChargeCents ?? product!.totalPriceCents,
      });
      const [updated] = await db
        .update(invoicesTable)
        .set({
          status: "sent",
          providerInvoiceId: hosted.id,
          hostedInvoiceUrl: hosted.hostedInvoiceUrl,
          dueAt: hosted.dueAt,
          updatedAt: new Date(),
        })
        .where(eq(invoicesTable.id, invoice.id))
        .returning();
      await db.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "invoice.hosted_created",
        entityType: "invoice",
        entityId: invoice.id,
        metadata: { clientUserId: client.id, productId: product.id },
      });
      res.status(201).json(updated);
    } catch (error) {
      await db.transaction(async (tx) => {
        await tx
          .update(invoicesTable)
          .set({ status: "failed" })
          .where(eq(invoicesTable.id, invoice.id));
        await tx
          .update(paymentsTable)
          .set({
            status: "failed",
            failureReason: stripeErrorMessage(error),
            updatedAt: new Date(),
          })
          .where(eq(paymentsTable.id, payment.id));
      });
      res.status(502).json({ error: stripeErrorMessage(error) });
    }
  },
);

router.post(
  "/admin/payments/offline",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientUserId = stringField(body, "clientUserId");
    const requestedProductId = stringField(body, "productId") || undefined;
    const requestedInvoiceId = stringField(body, "invoiceId") || undefined;
    const note = stringField(body, "note");
    const [[client], [requestedInvoice], [requestedProduct]] = await Promise.all([
      db.select().from(usersTable).where(eq(usersTable.id, clientUserId)).limit(1),
      requestedInvoiceId
        ? db.select().from(invoicesTable).where(eq(invoicesTable.id, requestedInvoiceId)).limit(1)
        : Promise.resolve([]),
      requestedProductId
        ? db.select().from(satProductsTable).where(eq(satProductsTable.id, requestedProductId)).limit(1)
        : Promise.resolve([]),
    ]);
    if (!client || client.role !== "student") {
      res.status(404).json({ error: "Client not found" });
      return;
    }
    if (requestedInvoice && requestedInvoice.clientUserId !== client.id) {
      res.status(404).json({ error: "Invoice not found for this client" });
      return;
    }
    const invoiceProductId =
      requestedInvoice?.lineItems.find((item) => item.productId)?.productId;
    const [invoiceProduct] = invoiceProductId
      ? await db.select().from(satProductsTable).where(eq(satProductsTable.id, invoiceProductId)).limit(1)
      : [];
    const product = requestedProduct ?? invoiceProduct;
    if (
      requestedInvoice &&
      requestedProductId &&
      invoiceProductId &&
      requestedProductId !== invoiceProductId
    ) {
      res.status(400).json({ error: "Payment product does not match the invoice" });
      return;
    }
    if (!product) {
      res.status(404).json({ error: "SAT product or invoice line with a product is required" });
      return;
    }
    const amountCents = Number(body.amountCents ?? requestedInvoice?.totalCents ?? product.totalPriceCents);
    if (!Number.isInteger(amountCents) || amountCents <= 0) {
      res.status(400).json({ error: "A positive verified payment amount is required" });
      return;
    }
    let payment: typeof paymentsTable.$inferSelect;
    try {
      payment = await db.transaction(async (tx) => {
      const now = new Date();
      let invoice = requestedInvoice;
      if (requestedInvoiceId) {
        await tx.execute(sql`select id from invoices where id = ${requestedInvoiceId} for update`);
        [invoice] = await tx
          .select()
          .from(invoicesTable)
          .where(eq(invoicesTable.id, requestedInvoiceId))
          .limit(1);
        if (!invoice || ["paid", "refunded", "partially_refunded"].includes(invoice.status)) {
          throw new Error("This invoice has already been reconciled");
        }
      } else {
        [invoice] = await tx
          .insert(invoicesTable)
          .values({
            clientUserId: client.id,
            status: "paid",
            provider: "offline",
            description: product.name,
            issuerName: "Accepted Admissions",
            clientName: client.displayName,
            clientEmail: client.email,
            lineItems: [{
              description: product.name,
              quantity: 1,
              unitPriceCents: amountCents,
              productId: product.id,
            }],
            subtotalCents: amountCents,
            totalCents: amountCents,
            paidAt: now,
            createdBy: req.appUser!.id,
          })
          .returning();
      }
      const [previousPayments] = await tx
        .select({
          total: sql<number>`coalesce(sum(${paymentsTable.amountCents}), 0)`,
        })
        .from(paymentsTable)
        .where(
          and(
            eq(paymentsTable.invoiceId, invoice!.id),
            inArray(paymentsTable.status, ["paid", "partially_paid"]),
            isNotNull(paymentsTable.verifiedAt),
          ),
        );
      const cumulativeAmount = Number(previousPayments?.total ?? 0) + amountCents;
      const fullyPaid = cumulativeAmount >= invoice!.totalCents;
      const paymentStatus = fullyPaid ? "paid" : "partially_paid";
      const [createdPayment] = await tx
        .insert(paymentsTable)
        .values({
          clientUserId: client.id,
          invoiceId: invoice!.id,
          productId: product.id,
          amountCents,
          status: paymentStatus,
          method: "offline",
          internalNote: note || "Offline payment recorded by administrator",
          paidAt: now,
          verifiedAt: now,
          auditMetadata: { verifiedBy: req.appUser!.id, verifiedAt: now.toISOString() },
        })
        .returning();
      if (fullyPaid) {
        await tx
          .insert(creditLedgerTable)
          .values({
            clientUserId: client.id,
            productId: product.id,
            entryType: "original",
            hours: product.durationHours,
            referenceType: "invoice",
            referenceId: invoice!.id,
            fulfillmentKey: `invoice:${invoice!.id}`,
            note: `${product.name} offline payment`,
            createdBy: req.appUser!.id,
          })
          .onConflictDoNothing({ target: creditLedgerTable.fulfillmentKey });
      }
      await tx
        .update(invoicesTable)
        .set({ status: paymentStatus, ...(fullyPaid ? { paidAt: now } : {}), updatedAt: now })
        .where(eq(invoicesTable.id, invoice!.id));
      await tx.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "payment.offline_recorded",
        entityType: "payment",
        entityId: createdPayment!.id,
        metadata: {
          clientUserId: client.id,
          productId: product.id,
          invoiceId: invoice!.id,
          cumulativeAmount,
          fullyPaid,
        },
      });
      return createdPayment!;
      });
    } catch (error) {
      if (error instanceof Error && error.message === "This invoice has already been reconciled") {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
    res.status(201).json(payment);
  },
);

router.post(
  "/admin/credit-adjustments",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientUserId = stringField(body, "clientUserId");
    const hours = typeof body.hours === "number" ? body.hours : Number.NaN;
    const note = stringField(body, "note").trim();
    if (!Number.isFinite(hours) || hours === 0 || Math.abs(hours) > 100 || note.length < 3) {
      res.status(400).json({
        error: "Enter a non-zero adjustment up to 100 hours and an auditable reason (at least 3 characters)",
      });
      return;
    }
    const [client] = await db
      .select({ id: usersTable.id, role: usersTable.role })
      .from(usersTable)
      .where(eq(usersTable.id, clientUserId))
      .limit(1);
    if (!client || client.role !== "student") {
      res.status(404).json({ error: "Client not found" });
      return;
    }
    const grantedAt = new Date();
    const [entry] = await db
      .insert(creditLedgerTable)
      .values({
        clientUserId: client.id,
        entryType: hours > 0 ? "adjustment_credit" : "adjustment_debit",
        hours: Math.abs(hours),
        referenceType: "admin_adjustment",
        referenceId: randomUUID(),
        note,
        createdBy: req.appUser!.id,
        createdAt: grantedAt,
      })
      .returning();
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: hours > 0 ? "credit.manual_grant" : "credit.adjusted",
      entityType: "credit_ledger",
      entityId: entry!.id,
      metadata: {
        clientUserId: client.id,
        hours,
        reason: note,
        administratorId: req.appUser!.id,
        administratorEmail: req.appUser!.email,
        grantedAt: grantedAt.toISOString(),
      },
    });
    res.status(201).json({
      ...entry,
      audit: {
        reason: note,
        administratorId: req.appUser!.id,
        administratorEmail: req.appUser!.email,
        grantedAt: grantedAt.toISOString(),
      },
    });
  },
);

router.patch(
  "/admin/invoices/:invoiceId",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const invoiceId = typeof req.params.invoiceId === "string" ? req.params.invoiceId : "";
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = body.status === undefined ? undefined : stringField(body, "status");
    if (
      status !== undefined &&
      !["pending", "sent", "overdue", "partially_paid", "paid", "failed", "canceled"].includes(status)
    ) {
      res.status(400).json({ error: "Paid status requires a verified payment reconciliation" });
      return;
    }
    const [updated] = await db
      .select()
      .from(invoicesTable)
      .where(eq(invoicesTable.id, invoiceId))
      .limit(1);
    const invoice = updated;
    if (!invoice) {
      res.status(404).json({ error: "Invoice not found" });
      return;
    }
    if (
      invoice.provider === "stripe_invoice" &&
      invoice.providerInvoiceId &&
      Object.keys(body).some((key) => key !== "status")
    ) {
      res.status(409).json({
        error: "Sent Stripe invoices cannot be edited locally; cancel and create a new invoice",
      });
      return;
    }
    if (status === "paid") {
      const [verifiedPayment] = await db
        .select({ id: paymentsTable.id })
        .from(paymentsTable)
        .where(
          and(
            eq(paymentsTable.invoiceId, invoiceId),
            eq(paymentsTable.status, "paid"),
            isNotNull(paymentsTable.verifiedAt),
          ),
        )
        .limit(1);
      if (!verifiedPayment) {
        res.status(409).json({ error: "Only a verified payment can mark an invoice paid" });
        return;
      }
    }
    if (["paid", "refunded", "partially_refunded"].includes(invoice.status) &&
        (status !== undefined || body.lineItems !== undefined || body.totalCents !== undefined)) {
      res.status(409).json({ error: "Settled invoices cannot be edited" });
      return;
    }
    let lineItems = invoice.lineItems;
    try {
      if (body.lineItems !== undefined) lineItems = parseInvoiceLineItems(body.lineItems);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Invalid line items" });
      return;
    }
    const discountCents =
      body.discountCents === undefined ? invoice.discountCents : Number(body.discountCents);
    const taxCents = body.taxCents === undefined ? invoice.taxCents : Number(body.taxCents);
    if (
      !Number.isFinite(discountCents) ||
      discountCents < 0 ||
      !Number.isFinite(taxCents) ||
      taxCents < 0
    ) {
      res.status(400).json({ error: "Discount and tax must be non-negative amounts" });
      return;
    }
    const totals = invoiceTotals(lineItems, discountCents, taxCents);
    let dueAt: Date | null | undefined;
    try {
      dueAt = body.dueAt === undefined ? undefined : invoiceDate(body.dueAt);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Invalid due date" });
      return;
    }
    if (
      status === "canceled" &&
      invoice.provider === "stripe_invoice" &&
      invoice.providerInvoiceId &&
      !["paid", "refunded", "partially_refunded", "canceled"].includes(invoice.status)
    ) {
      try {
        await voidHostedInvoice(invoice.providerInvoiceId, invoice.id);
      } catch (error) {
        res.status(502).json({ error: stripeErrorMessage(error) });
        return;
      }
    }
    const [saved] = await db.transaction(async (tx) => {
      const [result] = await tx
        .update(invoicesTable)
        .set({
          ...(status === undefined ? {} : { status }),
          ...(body.description === undefined ? {} : { description: stringField(body, "description") }),
          ...(body.issuerName === undefined ? {} : { issuerName: stringField(body, "issuerName") }),
          ...(body.issuerEmail === undefined ? {} : { issuerEmail: stringField(body, "issuerEmail") }),
          ...(body.issuerAddress === undefined ? {} : { issuerAddress: stringField(body, "issuerAddress") }),
          ...(body.clientName === undefined ? {} : { clientName: stringField(body, "clientName") }),
          ...(body.clientEmail === undefined ? {} : { clientEmail: stringField(body, "clientEmail") }),
          ...(body.lineItems === undefined ? {} : { lineItems }),
          ...(body.discountCents === undefined ? {} : { discountCents: Math.round(discountCents) }),
          ...(body.taxCents === undefined ? {} : { taxCents: Math.round(taxCents) }),
          ...(body.lineItems === undefined && body.discountCents === undefined && body.taxCents === undefined
            ? {}
            : { subtotalCents: totals.subtotalCents, totalCents: totals.totalCents }),
          ...(body.paymentInstructions === undefined
            ? {}
            : { paymentInstructions: stringField(body, "paymentInstructions") }),
          ...(dueAt === undefined ? {} : { dueAt }),
          updatedAt: new Date(),
        })
        .where(eq(invoicesTable.id, invoiceId))
        .returning();
      if (body.lineItems !== undefined || body.discountCents !== undefined || body.taxCents !== undefined) {
        await tx
          .update(paymentsTable)
          .set({ amountCents: totals.totalCents, updatedAt: new Date() })
          .where(and(eq(paymentsTable.invoiceId, invoiceId), eq(paymentsTable.status, "pending")));
      }
      return [result];
    });
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: status ? "invoice.updated" : "invoice.details_updated",
      entityType: "invoice",
      entityId: saved!.id,
      metadata: { status: status ?? "unchanged", fields: Object.keys(body) },
    });
    res.json(saved);
  },
);

router.get("/credits", async (req: AuthedRequest, res): Promise<void> => {
  const subjectUserId = await dataSubjectUserId(req.appUser!);
  const entries = await db
    .select({
      id: creditLedgerTable.id,
      entryType: creditLedgerTable.entryType,
      hours: creditLedgerTable.hours,
      note: creditLedgerTable.note,
      productId: creditLedgerTable.productId,
      createdAt: creditLedgerTable.createdAt,
    })
    .from(creditLedgerTable)
    .where(eq(creditLedgerTable.clientUserId, subjectUserId))
    .orderBy(desc(creditLedgerTable.createdAt));
  let visibleEntries = withoutCheckoutTestHours(entries, await liveCheckoutTestProductIds());
  if (collegeConsultingServiceRequested(req.query.service)) {
    const identity =
      req.appUser!.id === subjectUserId
        ? req.appUser!
        : (
            await db
              .select({ email: usersTable.email, clerkUserId: usersTable.clerkUserId })
              .from(usersTable)
              .where(eq(usersTable.id, subjectUserId))
              .limit(1)
          )[0];
    if (
      collegeConsultingDashboardEnabled({
        userId: subjectUserId,
        email: identity?.email,
        clerkUserId: identity?.clerkUserId,
      })
    ) {
      const consultingProducts = await db
        .select({ id: satProductsTable.id })
        .from(satProductsTable)
        .where(inArray(satProductsTable.slug, [...COLLEGE_CONSULTING_SLUGS]));
      visibleEntries = ledgerEntriesForConsultingDashboard(
        visibleEntries,
        new Set(consultingProducts.map((product) => product.id)),
        true,
      );
    }
  }
  const creditSummary = creditHoursSummary(visibleEntries);
  const consultingCredits = collegeConsultingServiceRequested(req.query.service);
  let tutorBalances: Array<{ tutorKey: string; name: string; hours: number }> = [];
  let unassignedHours = creditSummary.remainingHours;
  if (consultingCredits) {
    const consultingProducts = await db
      .select({ id: satProductsTable.id, slug: satProductsTable.slug })
      .from(satProductsTable)
      .where(inArray(satProductsTable.slug, [...COLLEGE_CONSULTING_SLUGS]));
    const consultingRows = consultingTutorCredits({
      entries: visibleEntries,
      products: consultingProducts,
      calendars: {},
    });
    tutorBalances = consultingRows.map((tutor) => ({
      tutorKey: tutor.tutorKey,
      name: tutor.name,
      hours: tutor.prepaidHours,
    }));
    const taggedHours = tutorBalances.reduce((total, tutor) => total + tutor.hours, 0);
    unassignedHours = Math.max(0, Math.round((creditSummary.remainingHours - taggedHours) * 100) / 100);
  } else {
    const catalog = await satCreditCatalog();
    const satBreakdown = satTutorCreditBalances(
      visibleEntries,
      catalog,
      creditSummary.remainingHours,
    );
    tutorBalances = satBreakdown.tutorBalances;
    unassignedHours = satBreakdown.unassignedHours;
  }
  res.json({
    readOnly: req.appUser!.role === "viewer",
    ...creditSummary,
    remainingHours: creditSummary.remainingHours,
    tutorBalances,
    unassignedHours,
    entries: visibleEntries,
    providerStatus: {
      payments: process.env.STRIPE_WEBHOOK_SECRET
        ? "connected"
        : "connected · webhook setup required",
      calendar: "disconnected",
      email: "not configured",
    },
  });
});

router.post(
  "/admin/calendar-attendees/backfill",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const dryRun = (req.body as { dryRun?: unknown } | null)?.dryRun;
    if (typeof dryRun !== "boolean") {
      res.status(400).json({
        error:
          "Pass dryRun true to list upcoming events missing admin@, or false to patch them.",
      });
      return;
    }
    const rows = await db
      .select({
        id: sessionsTable.id,
        title: sessionsTable.title,
        dateTime: sessionsTable.dateTime,
        subject: sessionsTable.subject,
        clientUserId: sessionsTable.clientUserId,
        tutorUserId: sessionsTable.tutorUserId,
        providerEventId: sessionsTable.providerEventId,
        providerCalendarId: sessionsTable.providerCalendarId,
      })
      .from(sessionsTable)
      .where(
        and(
          isNotNull(sessionsTable.providerEventId),
          sql`${sessionsTable.dateTime} > now()`,
          sql`${sessionsTable.bookingStatus} <> 'cancelled'`,
          sql`${sessionsTable.status} <> 'archived'`,
        ),
      );
    const userIds = [
      ...new Set(
        rows.flatMap((row) =>
          [row.clientUserId, row.tutorUserId].filter((id): id is string => Boolean(id)),
        ),
      ),
    ];
    const people =
      userIds.length === 0
        ? []
        : await db
            .select({ id: usersTable.id, displayName: usersTable.displayName })
            .from(usersTable)
            .where(inArray(usersTable.id, userIds));
    const names = new Map(people.map((person) => [person.id, person.displayName]));
    const displays = new Map<string, AdminAttendeeBackfillDisplay>(
      rows.flatMap((row) =>
        row.providerEventId
          ? [
              [
                row.id,
                {
                  studentName: row.clientUserId ? names.get(row.clientUserId) ?? null : null,
                  tutorName: row.tutorUserId ? names.get(row.tutorUserId) ?? null : null,
                  sessionType: row.subject,
                  eventId: row.providerEventId,
                  start: row.dateTime.toISOString(),
                  title: row.title,
                  tutorUserId: row.tutorUserId,
                },
              ] as const,
            ]
          : [],
      ),
    );
    const sessions: AdminAttendeeBackfillSession[] = rows.flatMap((row) =>
      row.providerEventId
        ? [
            {
              sessionId: row.id,
              title: row.title,
              start: row.dateTime,
              tutorUserId: row.tutorUserId,
              providerEventId: row.providerEventId,
              providerCalendarId: row.providerCalendarId,
            },
          ]
        : [],
    );
    const report = await backfillAdminCalendarAttendees({
      dryRun,
      sessions,
      readAttendees: async (session) => {
        if (!session.tutorUserId) return null;
        const access = await calendarAccessForUser(session.tutorUserId);
        if (!access) return null;
        const calendarId = sessionEventCalendarId(session.providerCalendarId);
        try {
          const event = await runTutorCalendarCall(access, (token) =>
            getGoogleCalendarEvent(token, calendarId, session.providerEventId),
          );
          return event.attendees ?? [];
        } catch (error) {
          if (
            calendarId === PRIMARY_CALENDAR_ID &&
            (isGoogleCalendarNotFound(error) || isGoogleCalendarForbidden(error))
          ) {
            await raiseLegacyCalendarManualEditAlert(session.sessionId);
            return null;
          }
          if (isGoogleCalendarNotFound(error)) return null;
          throw error;
        }
      },
      patchAttendees: async (session, attendees) => {
        if (!session.tutorUserId) throw new Error("Session has no tutor");
        const access = await calendarAccessForUser(session.tutorUserId);
        if (!access) throw new Error("Tutor calendar is disconnected");
        const calendarId = sessionEventCalendarId(session.providerCalendarId);
        try {
          await runTutorCalendarCall(access, (token) =>
            patchGoogleEventAttendees(token, calendarId, session.providerEventId, attendees),
          );
        } catch (error) {
          if (
            calendarId === PRIMARY_CALENDAR_ID &&
            (isGoogleCalendarNotFound(error) || isGoogleCalendarForbidden(error))
          ) {
            await raiseLegacyCalendarManualEditAlert(session.sessionId);
          }
          throw error;
        }
      },
    });
    res.json(presentAdminAttendeeBackfillReport(report, displays));
  },
);

const CALENDAR_CONNECTION_TEST_WINDOW_MS = 15 * 60 * 1000;
const TUTOR_PROFILE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const calendarConnectionTestStartedAt = new Map<string, number>();
const calendarConnectionTestInFlight = new Set<string>();

router.get(
  "/admin/calendar-connections",
  ensureRole(["administrator"]),
  async (_req: AuthedRequest, res): Promise<void> => {
    const [connections, grants] = await Promise.all([
      listPublicCalendarConnectionHealth(),
      loadStoredCalendarGrants(),
    ]);
    res.json({
      connections,
      adminCalendarInvites: adminCalendarInviteHealth(
        grants.map((row) => ({
          googleAccountEmail: row.googleAccountEmail,
          portalEmail: row.portalEmail,
          userEmail: row.userEmail,
          title: row.title,
          bookingEligible: row.bookingEligible,
          status: row.status,
          hasRefreshToken: Boolean(row.hasRefreshToken),
          grantedScopes: row.grantedScopes,
          appCalendarId: row.appCalendarId,
        })),
      ),
    });
  },
);

router.post(
  "/admin/calendar-connections/:tutorProfileId/test",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const tutorProfileId = String(req.params.tutorProfileId ?? "");
    if (!TUTOR_PROFILE_ID.test(tutorProfileId)) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    const existing = await publicCalendarConnectionHealth(tutorProfileId);
    if (!existing) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    const now = Date.now();
    const admission = calendarConnectionTestAdmission({
      tutorProfileId,
      now,
      lastStartedAt: calendarConnectionTestStartedAt.get(tutorProfileId),
      inFlight: calendarConnectionTestInFlight.has(tutorProfileId),
    });
    if (!admission.allowed) {
      res.status(429).json({
        retryAfterSeconds: admission.retryAfterSeconds,
        error: calendarConnectionTestRetryMessage(admission.retryAfterSeconds),
      });
      return;
    }
    calendarConnectionTestStartedAt.set(tutorProfileId, now);
    calendarConnectionTestInFlight.add(tutorProfileId);
    const checkedAt = new Date(now);
    const windowEnd = new Date(checkedAt.getTime() + CALENDAR_CONNECTION_TEST_WINDOW_MS);
    try {
      let ok = false;
      let reason: string | null = "not_connected";
      try {
        const access = await calendarAccess(tutorProfileId);
        if (!access) {
          reason =
            existing.badge === "needs_reconnect"
              ? (existing.lastError ?? "freebusy_auth_without_refresh_token")
              : "not_connected";
        } else {
          await runTutorCalendarCall(access, (token) =>
            listGoogleBusyWindows(
              token,
              tutorFreeBusyCalendarIds(access.connection),
              checkedAt,
              windowEnd,
            ),
          );
          ok = true;
          reason = null;
        }
      } catch (error) {
        ok = false;
        reason = error instanceof BookingError ? error.code : "calendar_check_failed";
      }
      if (!ok) {
        const latest = await publicCalendarConnectionHealth(tutorProfileId);
        reason = preserveRevokedCalendarTestReason(latest?.lastError, reason);
        reason = preserveRevokedCalendarTestReason(existing.lastError, reason);
      }
      await recordCalendarFreeBusyCheck({ tutorProfileId, ok, reason, checkedAt });
      const connection = await publicCalendarConnectionHealth(tutorProfileId);
      if (!connection) {
        res.status(404).json({ error: "Tutor profile not found" });
        return;
      }
      res.json({ connection });
    } finally {
      calendarConnectionTestInFlight.delete(tutorProfileId);
    }
  },
);

router.post(
  "/admin/calendar-connections/:tutorProfileId/reconnect-link",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const tutorProfileId = String(req.params.tutorProfileId ?? "");
    if (!TUTOR_PROFILE_ID.test(tutorProfileId)) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    const existing = await publicCalendarConnectionHealth(tutorProfileId);
    if (!existing) {
      res.status(404).json({ error: "Tutor profile not found" });
      return;
    }
    const [profile] = await db
      .select({
        id: tutorProfilesTable.id,
        userId: tutorProfilesTable.userId,
        email: tutorProfilesTable.email,
      })
      .from(tutorProfilesTable)
      .where(eq(tutorProfilesTable.id, tutorProfileId))
      .limit(1);
    if (!profile?.userId) {
      res.status(409).json({
        error: "This tutor has no portal user to bind a reconnect link to.",
      });
      return;
    }
    const requestOrigin = resolvePublicRequestOrigin({
      host: req.get("host"),
      forwardedHost: req.get("x-forwarded-host"),
      forwardedProto: req.get("x-forwarded-proto"),
      protocol: req.protocol,
    });
    const redirectUri = resolveOAuthRedirectUriForRequest(requestOrigin);
    if (!getGoogleCalendarConfig() || !redirectUri) {
      res.status(503).json({ error: "Google Calendar is not configured for this workspace." });
      return;
    }
    let state: string;
    let url: string;
    try {
      state = createCalendarOAuthState(profile.id, profile.userId, {
        purpose: "admin_reconnect",
        expiresInMs: ADMIN_CALENDAR_RECONNECT_TTL_MS,
        returnTo: "/tutor",
        redirectUri,
      });
      url = googleCalendarAuthorizationUrl(profile.id, profile.userId, {
        loginHint: profile.email,
        returnTo: "/tutor",
        redirectUri,
        purpose: "admin_reconnect",
        expiresInMs: ADMIN_CALENDAR_RECONNECT_TTL_MS,
        state,
      });
    } catch (error) {
      const message =
        error instanceof CalendarOAuthError
          ? error.message
          : "Google Calendar is not configured for this workspace.";
      res.status(503).json({ error: message });
      return;
    }
    const signed = inspectCalendarOAuthState(state);
    if (!signed.ok || signed.data.purpose !== "admin_reconnect" || signed.data.tutorProfileId !== profile.id) {
      res.status(500).json({ error: "Could not sign a reconnect link." });
      return;
    }
    const expiresAt = new Date(signed.data.exp);
    await persistCalendarOAuthNonce({
      nonce: signed.data.nonce,
      tutorProfileId: profile.id,
      expiresAt,
    });
    res.json({
      url,
      expiresAt: expiresAt.toISOString(),
      tutorProfileId: profile.id,
    });
  },
);

router.get(
  "/admin/overview",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    await ensureSeedData();
    await ensureUpgradeSeedData();
    const [users, memberships, assignments, audit, loginActivity, guidanceRequests, notifications, platform, connectedCalendars] =
      await Promise.all([
      db
        .select({
          id: usersTable.id,
          clerkUserId: usersTable.clerkUserId,
          email: usersTable.email,
          displayName: usersTable.displayName,
          role: usersTable.role,
          createdAt: usersTable.createdAt,
        })
        .from(usersTable)
        .orderBy(asc(usersTable.displayName)),
      db
        .select({
          id: courseMembershipsTable.id,
          courseId: courseMembershipsTable.courseId,
          courseTitle: coursesTable.title,
          userId: courseMembershipsTable.userId,
          userName: usersTable.displayName,
          membershipRole: courseMembershipsTable.membershipRole,
          subject: courseMembershipsTable.subject,
        })
        .from(courseMembershipsTable)
        .innerJoin(coursesTable, eq(coursesTable.id, courseMembershipsTable.courseId))
        .innerJoin(usersTable, eq(usersTable.id, courseMembershipsTable.userId))
        .orderBy(asc(coursesTable.title), asc(usersTable.displayName)),
      db
        .select({
          id: tutorAssignmentsTable.id,
          courseId: tutorAssignmentsTable.courseId,
          courseTitle: coursesTable.title,
          tutorUserId: tutorAssignmentsTable.tutorUserId,
          studentUserId: tutorAssignmentsTable.studentUserId,
          subject: tutorAssignmentsTable.subject,
        })
        .from(tutorAssignmentsTable)
        .innerJoin(coursesTable, eq(coursesTable.id, tutorAssignmentsTable.courseId)),
      db
        .select({
          id: auditLogsTable.id,
          action: auditLogsTable.action,
          entityType: auditLogsTable.entityType,
          entityId: auditLogsTable.entityId,
          metadata: auditLogsTable.metadata,
          createdAt: auditLogsTable.createdAt,
        })
        .from(auditLogsTable)
        .orderBy(desc(auditLogsTable.createdAt))
        .limit(100),
      db
        .select({
          id: loginActivityTable.id,
          userId: usersTable.id,
          userName: usersTable.displayName,
          userEmail: usersTable.email,
          role: usersTable.role,
          signedInAt: loginActivityTable.signedInAt,
        })
        .from(loginActivityTable)
        .innerJoin(usersTable, eq(usersTable.id, loginActivityTable.userId))
        .orderBy(desc(loginActivityTable.signedInAt)),
       db
         .select({
           id: clientRequestsTable.id,
           guardianName: clientRequestsTable.guardianName,
           studentName: clientRequestsTable.studentName,
           email: clientRequestsTable.email,
           phone: clientRequestsTable.phone,
           gradeOrGraduationYear: clientRequestsTable.gradeOrGraduationYear,
           currentSchool: clientRequestsTable.currentSchool,
           serviceRequested: clientRequestsTable.serviceRequested,
           currentSatTotal: clientRequestsTable.currentSatTotal,
           currentReadingWriting: clientRequestsTable.currentReadingWriting,
           currentMath: clientRequestsTable.currentMath,
           targetSatScore: clientRequestsTable.targetSatScore,
           plannedTestDate: clientRequestsTable.plannedTestDate,
           goals: clientRequestsTable.goals,
           schedulingAvailability: clientRequestsTable.schedulingAvailability,
           referralSource: clientRequestsTable.referralSource,
           consentToContact: clientRequestsTable.consentToContact,
           privacyAcknowledged: clientRequestsTable.privacyAcknowledged,
           sourcePage: clientRequestsTable.sourcePage,
           status: clientRequestsTable.status,
           assignedStaffUserId: clientRequestsTable.assignedStaffUserId,
           followUpNotes: clientRequestsTable.followUpNotes,
           conversionStatus: clientRequestsTable.conversionStatus,
           resolvedAt: clientRequestsTable.resolvedAt,
           resolvedByUserId: clientRequestsTable.resolvedByUserId,
           resolvedByName: usersTable.displayName,
           createdAt: clientRequestsTable.createdAt,
         })
         .from(clientRequestsTable)
         .leftJoin(usersTable, eq(usersTable.id, clientRequestsTable.resolvedByUserId))
         .orderBy(desc(clientRequestsTable.createdAt)),
      db
        .select({
          id: adminNotificationsTable.id,
          kind: adminNotificationsTable.kind,
          guidanceRequestId: adminNotificationsTable.guidanceRequestId,
          sessionId: adminNotificationsTable.sessionId,
          title: adminNotificationsTable.title,
          message: adminNotificationsTable.message,
          status: adminNotificationsTable.status,
          readAt: adminNotificationsTable.readAt,
          dismissedAt: adminNotificationsTable.dismissedAt,
          createdAt: adminNotificationsTable.createdAt,
        })
        .from(adminNotificationsTable)
        .where(eq(adminNotificationsTable.recipientUserId, req.appUser!.id))
        .orderBy(desc(adminNotificationsTable.createdAt))
        .limit(20),
      Promise.all([
        db.select({ count: sql<number>`count(*)` }).from(usersTable),
        db
          .select({ count: sql<number>`count(*)` })
          .from(usersTable)
          .where(eq(usersTable.role, "student")),
        db
          .select({ count: sql<number>`count(*)` })
          .from(usersTable)
          .where(eq(usersTable.role, "tutor")),
        db
          .select({ count: sql<number>`count(*)` })
          .from(usersTable)
          .where(eq(usersTable.role, "viewer")),
        db
          .select({ count: sql<number>`count(*)` })
          .from(sessionsTable)
          .where(sql`${sessionsTable.dateTime} >= now()`),
        db
          .select({ count: sql<number>`count(*)` })
          .from(clientRequestsTable)
          .where(eq(clientRequestsTable.status, "new")),
        db
          .select({ count: sql<number>`count(*)` })
          .from(invoicesTable)
          .where(inArray(invoicesTable.status, ["pending", "sent", "overdue"])),
        db
          .select({ amount: sql<number>`coalesce(sum(${paymentsTable.amountCents}), 0)` })
          .from(paymentsTable)
          .where(eq(paymentsTable.status, "paid")),
      ]),
      db
        .select({ count: sql<number>`count(*)` })
        .from(calendarConnectionsTable)
        .where(
          and(
            eq(calendarConnectionsTable.provider, "google"),
            eq(calendarConnectionsTable.status, "connected"),
            isNotNull(calendarConnectionsTable.encryptedAccessToken),
          ),
        ),
    ]);
    const userById = new Map(users.map((user) => [user.id, user]));
    const visibleUsers = users.filter((user) => !isRetiredOverviewUser(user));
    res.json({
      users: visibleUsers,
      memberships,
      assignments: assignments.map((assignment) => ({
        ...assignment,
        tutorName: userById.get(assignment.tutorUserId)?.displayName ?? "Unknown tutor",
        studentName: userById.get(assignment.studentUserId)?.displayName ?? "Unknown student",
      })),
      audit,
      loginActivity,
       guidanceRequests,
      notifications,
      accessConflicts: configuredAccessConflicts(),
      consultingProvision: collegeConsultingProvisionStatus(),
      sharedMeetOverlaps: await unresolvedSharedMeetOverlaps(),
      calendarReconnectAlerts: await listCalendarReconnectAlerts(),
      platform: {
        totalUsers: Number(platform[0][0]?.count ?? 0),
        clients: Number(platform[1][0]?.count ?? 0),
        tutors: Number(platform[2][0]?.count ?? 0),
        viewers: Number(platform[3][0]?.count ?? 0),
        upcomingSessions: Number(platform[4][0]?.count ?? 0),
        newRequests: Number(platform[5][0]?.count ?? 0),
        outstandingInvoices: Number(platform[6][0]?.count ?? 0),
        collectedRevenueCents: Number(platform[7][0]?.amount ?? 0),
        tutorCostsCents: 0,
        grossProfitCents: Number(platform[7][0]?.amount ?? 0),
        providerStatus: {
          calendar:
            Number(connectedCalendars[0]?.count ?? 0) > 0
              ? "connected"
              : "disconnected",
          payments: process.env.STRIPE_WEBHOOK_SECRET
            ? "connected"
            : "connected · webhook setup required",
          email: "not configured",
          otter: "disconnected",
        },
      },
    });
  },
);

router.post(
  "/admin/placeholder-sat-homework",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = (req.body ?? {}) as { dryRun?: unknown; assignmentIds?: unknown };
    const dryRun = body.dryRun !== false;
    const allowedTitles = new Set(seededPlaceholderSatHomeworkTitles());
    const candidates = await loadTaitoPlaceholderCandidates(allowedTitles);
    const assignmentIds = eligiblePlaceholderArchiveIds(candidates, undefined, allowedTitles);
    if (dryRun) {
      res.json({
        dryRun: true,
        assignmentIds,
        assignments: candidates.filter((row) => assignmentIds.includes(row.id)),
        visibility: await listUpcomingPreworkProblems(new Date(), new Set(assignmentIds)),
      });
      return;
    }
    if (
      !Array.isArray(body.assignmentIds) ||
      body.assignmentIds.some((id) => typeof id !== "string" || id.trim() === "")
    ) {
      res.status(400).json({ error: "Pass assignmentIds from the dry run." });
      return;
    }
    const requestedIds = body.assignmentIds as string[];
    const decision = placeholderArchiveApplyIds({
      candidates,
      requestedIds,
      allowedTitles,
    });
    if (!decision.ok) {
      res.status(400).json({
        error: "Those ids are not unattempted placeholder sets from Oct 30 onward.",
        rejectedIds: decision.rejectedIds,
      });
      return;
    }
    await archivePlaceholderAssignments(decision.archiveIds);
    const visibilityAlerts = await raisePreworkVisibilityAlerts(await listUpcomingPreworkProblems());
    res.json({
      dryRun: false,
      archivedIds: decision.archiveIds,
      visibilityAlerts,
    });
  },
);

router.post(
  "/admin/shared-meet-overlaps/resolve",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const overlapKey =
      typeof (req.body as { overlapKey?: unknown } | null)?.overlapKey === "string"
        ? (req.body as { overlapKey: string }).overlapKey.trim()
        : "";
    if (!overlapKey || overlapKey.length > 500) {
      res.status(400).json({ error: "An overlap key is required." });
      return;
    }
    await db
      .insert(sharedMeetOverlapResolutionsTable)
      .values({
        overlapKey,
        resolvedByUserId: req.appUser!.id,
      })
      .onConflictDoNothing();
    res.json({ overlapKey, resolved: true });
  },
);

router.get(
  "/admin/question-reports",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    res.json({ reports: await listQuestionReports(status) });
  },
);

router.patch(
  "/admin/question-reports/:reportId",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const reportId = String(req.params.reportId ?? "");
    const status = String((req.body as { status?: unknown })?.status ?? "");
    if (!reportId || !["open", "resolved", "dismissed"].includes(status)) {
      res.status(400).json({ error: "Question report status must be open, resolved, or dismissed." });
      return;
    }
    const updated = await updateQuestionReportStatus(
      reportId,
      status as "open" | "resolved" | "dismissed",
    );
    if (!updated) {
      res.status(404).json({ error: "Question report not found" });
      return;
    }
    res.json({
      id: updated.id,
      status: updated.status,
    });
  },
);

router.patch(
  "/admin/notifications/:notificationId",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAdminNotificationParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const body = UpdateAdminNotificationBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }

    const now = new Date();
    const [notification] = await db
      .update(adminNotificationsTable)
      .set(
        body.data.status === "unread"
          ? { status: "unread", readAt: null, dismissedAt: null }
          : body.data.status === "read"
            ? { status: "read", readAt: now, dismissedAt: null }
            : { status: "dismissed", readAt: now, dismissedAt: now },
      )
      .where(
        and(
          eq(adminNotificationsTable.id, params.data.notificationId),
          eq(adminNotificationsTable.recipientUserId, req.appUser!.id),
        ),
      )
      .returning();

    if (!notification) {
      res.status(404).json({ error: "Notification not found" });
      return;
    }

    res.json(UpdateAdminNotificationResponse.parse(notification));
  },
);

router.patch(
  "/admin/guidance-requests/:requestId",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAdminGuidanceRequestParams.safeParse(req.params);
    const body = UpdateAdminGuidanceRequestBody.safeParse(req.body);
    if (!params.success || !body.success || Object.keys(body.data).length === 0) {
      adminMutationError(res, "Invalid guidance request update.");
      return;
    }
    if (
      !UUID_PATTERN.test(params.data.requestId) ||
      (body.data.assignedStaffUserId !== undefined &&
        body.data.assignedStaffUserId !== null &&
        !UUID_PATTERN.test(body.data.assignedStaffUserId))
    ) {
      adminMutationError(res, "Invalid guidance request update.");
      return;
    }

    const [existing] = await db
      .select()
      .from(clientRequestsTable)
      .where(eq(clientRequestsTable.id, params.data.requestId))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Guidance request not found" });
      return;
    }

    const assignedStaffUserId =
      body.data.assignedStaffUserId === undefined
        ? existing.assignedStaffUserId
        : body.data.assignedStaffUserId;
    const assignmentChanged =
      body.data.assignedStaffUserId !== undefined &&
      body.data.assignedStaffUserId !== existing.assignedStaffUserId;
    if (assignedStaffUserId) {
      const [assignedStaff] = await db
        .select({ id: usersTable.id, role: usersTable.role })
        .from(usersTable)
        .where(eq(usersTable.id, assignedStaffUserId))
        .limit(1);
      if (!assignedStaff || assignedStaff.role !== "administrator") {
        res.status(400).json({ error: "Assigned staff member must be an administrator." });
        return;
      }
    }

    const [updated] = await db
      .update(clientRequestsTable)
      .set({
        ...(body.data.status === undefined ? {} : { status: body.data.status }),
        ...(body.data.assignedStaffUserId === undefined
          ? {}
          : { assignedStaffUserId }),
        ...(body.data.followUpNotes === undefined
          ? {}
          : { followUpNotes: body.data.followUpNotes?.trim() || null }),
        ...(body.data.conversionStatus === undefined
          ? {}
          : { conversionStatus: body.data.conversionStatus }),
        ...(body.data.resolved === undefined
          ? {}
          : body.data.resolved
            ? { resolvedAt: new Date(), resolvedByUserId: req.appUser!.id }
            : { resolvedAt: null, resolvedByUserId: null }),
      })
      .where(eq(clientRequestsTable.id, existing.id))
      .returning();

    const resolvedByName = await guidanceResolverName(updated!.resolvedByUserId);
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action:
        body.data.resolved === true
          ? "guidance_request.resolved"
          : body.data.resolved === false
            ? "guidance_request.reopened"
            : "guidance_request.updated",
      entityType: "client_request",
      entityId: updated!.id,
      metadata: {
        fields: Object.keys(body.data),
        status: updated!.status,
        assignedStaffUserId: updated!.assignedStaffUserId,
        conversionStatus: updated!.conversionStatus,
        resolvedAt: updated!.resolvedAt,
        resolvedByUserId: updated!.resolvedByUserId,
      },
    });
    let notificationDelivery:
      | { status: "sent" | "failed"; error?: string }
      | undefined;
    if (assignmentChanged && updated!.assignedStaffUserId) {
      try {
        await db.insert(adminNotificationsTable).values({
          recipientUserId: updated!.assignedStaffUserId,
          kind: "guidance_request_assigned",
          guidanceRequestId: updated!.id,
          title: "Guidance request assigned to you",
          message: `${updated!.studentName} · ${updated!.serviceRequested} was assigned to you by ${req.appUser!.displayName}.`,
        });
        notificationDelivery = { status: "sent" };
      } catch (error) {
        req.log?.error(
          {
            err: error,
            guidanceRequestId: updated!.id,
            recipientUserId: updated!.assignedStaffUserId,
          },
          "Guidance request assignment notification could not be delivered",
        );
        notificationDelivery = {
          status: "failed",
          error: "Assignment notification could not be delivered.",
        };
      }
    }
    res.json(UpdateAdminGuidanceRequestResponse.parse({
      id: updated!.id,
      guardianName: updated!.guardianName,
      studentName: updated!.studentName,
      email: updated!.email,
      phone: updated!.phone,
      gradeOrGraduationYear: updated!.gradeOrGraduationYear,
      currentSchool: updated!.currentSchool,
      serviceRequested: updated!.serviceRequested,
      currentSatTotal: updated!.currentSatTotal,
      currentReadingWriting: updated!.currentReadingWriting,
      currentMath: updated!.currentMath,
      targetSatScore: updated!.targetSatScore,
      plannedTestDate: updated!.plannedTestDate,
      goals: updated!.goals,
      schedulingAvailability: updated!.schedulingAvailability,
      referralSource: updated!.referralSource,
      consentToContact: updated!.consentToContact,
      privacyAcknowledged: updated!.privacyAcknowledged,
      sourcePage: updated!.sourcePage,
      status: updated!.status,
      assignedStaffUserId: updated!.assignedStaffUserId,
      followUpNotes: updated!.followUpNotes,
      conversionStatus: updated!.conversionStatus,
      resolvedAt: updated!.resolvedAt,
      resolvedByUserId: updated!.resolvedByUserId,
      resolvedByName,
      createdAt: updated!.createdAt,
      ...(notificationDelivery ? { notificationDelivery } : {}),
    }));
  },
);

async function guidanceResolverName(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const [resolver] = await db
    .select({ displayName: usersTable.displayName })
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  return resolver?.displayName ?? null;
}

async function adminProgramShape(course: typeof coursesTable.$inferSelect) {
  const [counts] = await db
    .select({
      total: sql<number>`count(*)`,
      completed: sql<number>`count(*) filter (where ${sessionsTable.status} = 'completed')`,
    })
    .from(sessionsTable)
    .where(eq(sessionsTable.courseId, course.id));
  return {
    id: course.id,
    title: course.title,
    subject: course.subject,
    term: course.term,
    status: course.status,
    goalSummary: course.goalSummary,
    meetUrl: meetingUrlForTerm(course.term, course.meetUrl),
    driveUrl: null,
    sessionCount: Number(counts?.total ?? 0),
    completedSessionCount: Number(counts?.completed ?? 0),
  };
}

type SessionConflictReader = {
  select: typeof db.select;
};

async function adminSessionConflicts(
  payload: {
    tutorUserId?: string | null;
    clientUserId?: string | null;
    dateTime: Date;
    durationMinutes: number;
    courseId?: string | null;
    subject?: string | null;
  },
  excludeSessionId?: string,
  options: { checkProvider?: boolean; strictProvider?: boolean } = {},
  query: SessionConflictReader = db,
) {
  const end = new Date(payload.dateTime.getTime() + payload.durationMinutes * 60_000);
  const rows = await query
    .select({
      id: sessionsTable.id,
      title: sessionsTable.title,
      dateTime: sessionsTable.dateTime,
      durationMinutes: sessionsTable.durationMinutes,
      tutorUserId: sessionsTable.tutorUserId,
      clientUserId: sessionsTable.clientUserId,
      subject: sessionsTable.subject,
      term: coursesTable.term,
      courseMeetUrl: coursesTable.meetUrl,
    })
    .from(sessionsTable)
    .innerJoin(coursesTable, eq(sessionsTable.courseId, coursesTable.id))
    .where(
      and(
        sql`${sessionsTable.status} <> 'archived'`,
        sql`${sessionsTable.bookingStatus} <> 'cancelled'`,
        sql`${sessionsTable.dateTime} < ${end}`,
        sql`${sessionsTable.dateTime} + (${sessionsTable.durationMinutes} * interval '1 minute') > ${payload.dateTime}`,
        excludeSessionId ? sql`${sessionsTable.id} <> ${excludeSessionId}` : sql`true`,
      ),
    );
  const conflicts = rows
    .filter(
      (row) =>
        (payload.tutorUserId && row.tutorUserId === payload.tutorUserId) ||
        (payload.clientUserId && row.clientUserId === payload.clientUserId),
    )
     .map(
      (row) =>
        `${row.title} · ${row.dateTime.toISOString()} (${row.durationMinutes} min)`,
    );
  const [proposedCourse] = payload.courseId
    ? await query
        .select({ term: coursesTable.term, meetUrl: coursesTable.meetUrl })
        .from(coursesTable)
        .where(eq(coursesTable.id, payload.courseId))
        .limit(1)
    : [];
  const proposedClaimsShared = sessionClaimsSharedFallMeet({
    term: proposedCourse?.term,
    courseMeetUrl: proposedCourse?.meetUrl,
    subject: payload.subject,
  });
  if (proposedClaimsShared) {
    for (const row of rows) {
      if (!sessionClaimsSharedFallMeet(row)) continue;
      const label = `Shared Google Meet · ${row.title} · ${row.dateTime.toISOString()} (${row.durationMinutes} min)`;
      if (!conflicts.includes(label) && !conflicts.some((item) => item.startsWith(`${row.title} ·`))) {
        conflicts.push(label);
      }
    }
  }
  if (options.checkProvider === true && payload.tutorUserId) {
    const access = await calendarAccessForUser(payload.tutorUserId);
    if (!access) {
      if (options.strictProvider) {
        throw new BookingError(
          409,
          "CALENDAR_DISCONNECTED",
          "The tutor's Google Calendar is disconnected. Ask the tutor to reconnect before assigning this session.",
        );
      }
    } else {
      try {
        const busyWindows = await runTutorCalendarCall(access, (token) =>
          listGoogleBusyWindows(token, tutorFreeBusyCalendarIds(access.connection), payload.dateTime, end),
        );
        if (overlapsBusyWindow(payload.dateTime, end, busyWindows, 0)) {
          conflicts.push(
            `Tutor's connected calendar is busy during ${payload.dateTime.toISOString()}–${end.toISOString()}.`,
          );
        }
      } catch (error) {
        if (!options.strictProvider) {
          // A non-strict admin check skips provider conflicts when Google is down.
        } else if (error instanceof BookingError && error.code === "CALENDAR_DISCONNECTED") {
          throw error;
        } else {
          throw new BookingError(
            503,
            "CALENDAR_UNAVAILABLE",
            "The tutor calendar could not be checked. No session was assigned.",
          );
        }
      }
    }
  }
  return conflicts;
}

async function adminSessionShape(
  session: typeof sessionsTable.$inferSelect,
  conflictWith: string[] = [],
  options: { firstNameStudents?: boolean } = {},
) {
  const [[course], people] = await Promise.all([
    db
      .select()
      .from(coursesTable)
      .where(eq(coursesTable.id, session.courseId))
      .limit(1),
    db
      .select({ id: usersTable.id, name: usersTable.displayName, email: usersTable.email })
      .from(usersTable)
      .where(
        inArray(
          usersTable.id,
          [session.clientUserId, session.tutorUserId].filter(
            (id): id is string => Boolean(id),
          ),
        ),
      ),
  ]);
  const personById = new Map(people.map((person) => [person.id, person.name]));
  const emailById = new Map(people.map((person) => [person.id, person.email]));
  const canonicalTitle = sessionTitle(
    session.clientUserId ? personById.get(session.clientUserId) : null,
    session.subject,
    session.tutorUserId ? personById.get(session.tutorUserId) : null,
  );
  return {
    id: session.id,
    courseId: session.courseId,
    programTitle: course?.title ?? "Unknown program",
    dateTime: session.dateTime,
    timezone: session.timezone,
    subject: session.subject,
    title: sessionDisplayTitle(session, canonicalTitle),
    status: session.status,
    durationMinutes: session.durationMinutes,
    bookingStatus: session.bookingStatus,
    meetUrl: session.meetUrl ?? null,
    meetingUrl: studentFacingMeetingUrl({
      meetUrl: session.meetUrl,
      providerEventUrl: session.providerEventUrl,
      courseMeetUrl: course?.meetUrl,
      term: course?.term,
      clientUserId: session.clientUserId,
      clientEmail: session.clientUserId ? emailById.get(session.clientUserId) : null,
      dateTime: session.dateTime,
      subject: session.subject,
      timezone: session.timezone,
      tutorName: session.tutorUserId ? personById.get(session.tutorUserId) : null,
      tutorEmail: session.tutorUserId ? emailById.get(session.tutorUserId) : null,
    }),
    calendarEventUrl: calendarEventUrlForSession(session),
    student: personById.has(session.clientUserId ?? "")
      ? {
          id: session.clientUserId!,
          name: options.firstNameStudents
            ? tutorStudentName(personById.get(session.clientUserId!))
            : personById.get(session.clientUserId!)!,
        }
      : isTaitoFallSession(session)
        ? {
            name: options.firstNameStudents
              ? tutorStudentName(TAITO_STUDENT_DISPLAY_NAME)
              : TAITO_STUDENT_DISPLAY_NAME,
          }
        : null,
    tutor: session.tutorUserId
      ? { id: session.tutorUserId, name: personById.get(session.tutorUserId) ?? "Unknown tutor" }
      : null,
    hasHomework: session.hasHomework,
    hasReport: session.hasReport,
    conflict: session.status !== "archived" && session.bookingStatus !== "cancelled" && conflictWith.length > 0,
    conflictWith: session.status !== "archived" && session.bookingStatus !== "cancelled" ? conflictWith : [],
  };
}

async function adminAssignmentShape(assignment: typeof assignmentsTable.$inferSelect) {
  const [[course], [session], [questionCount], [submissionCount], attempts, resolutions] =
    await Promise.all([
    db.select({ title: coursesTable.title }).from(coursesTable).where(eq(coursesTable.id, assignment.courseId)).limit(1),
    assignment.sessionId
      ? db
          .select({ title: sessionsTable.title, clientUserId: sessionsTable.clientUserId })
          .from(sessionsTable)
          .where(eq(sessionsTable.id, assignment.sessionId))
          .limit(1)
      : Promise.resolve([]),
    db.select({ count: sql<number>`count(*)` }).from(assignmentQuestionsTable).where(eq(assignmentQuestionsTable.assignmentId, assignment.id)),
    db.select({ count: sql<number>`count(*)` }).from(attemptsTable).where(and(eq(attemptsTable.assignmentId, assignment.id), inArray(attemptsTable.status, ["submitted", "expired"]))),
    db
      .select({
        id: attemptsTable.id,
        status: attemptsTable.status,
        userId: attemptsTable.userId,
        startedAt: attemptsTable.startedAt,
      })
      .from(attemptsTable)
      .where(eq(attemptsTable.assignmentId, assignment.id)),
    db
      .select({
        studentUserId: studentQuizResolutionsTable.studentUserId,
        resolvedAt: studentQuizResolutionsTable.resolvedAt,
      })
      .from(studentQuizResolutionsTable)
      .where(eq(studentQuizResolutionsTable.assignmentId, assignment.id)),
  ]);
  const latestAttempt = selectLatestStudentAttempt(attempts, session?.clientUserId ?? null);
  const resolutionStudentId = session?.clientUserId ?? assignment.assignedStudentUserId;
  const studentResolvedAt = resolutionStudentId
    ? (resolutions.find((row) => row.studentUserId === resolutionStudentId)?.resolvedAt ?? null)
    : null;
  return {
    id: assignment.id,
    courseId: assignment.courseId,
    sessionId: assignment.sessionId,
    programTitle: course?.title ?? "Unknown program",
    sessionTitle: session?.title ?? null,
    deliveryPhase: assignment.deliveryPhase,
    title: assignment.title,
    subject: assignment.subject,
    instructions: assignment.instructions,
    status: assignment.status,
    deadline: assignment.deadline,
    timeLimitMinutes: assignment.timeLimitMinutes,
    maxAttempts: assignment.maxAttempts,
    questionCount: Number(questionCount?.count ?? 0),
    submissionCount: Number(submissionCount?.count ?? 0),
    latestAttemptId: latestAttempt?.id ?? null,
    latestAttemptStatus: latestAttempt?.status ?? null,
    studentResolvedAt,
  };
}

function adminMutationError(res: Response, message: string): void {
  res.status(400).json({ error: message });
}

function portalGrantEnvConflict(
  envCategories: AccessRoleCategory[],
  desired: ConfiguredAccess,
): string | null {
  if (envCategories.includes("administrator")) {
    return "This identity is already configured as an administrator in environment allowlists.";
  }
  for (const category of envCategories) {
    const envAccess = accessFromRoleCategory(category);
    if (envAccess.role !== desired.role || envAccess.subject !== desired.subject) {
      return "This identity already has a conflicting role in environment allowlists.";
    }
  }
  return null;
}

async function viewerStudentEmailForGrant(
  roleCategory: ProvisionableRoleCategory,
  linkedStudentEmail: string | null | undefined,
  viewerEmail: string,
): Promise<{ email: string | null } | { error: string }> {
  if (roleCategory !== "viewer") return { email: null };
  const studentEmail = linkedStudentEmail
    ? normalizeProvisionedEmail(linkedStudentEmail)
    : "";
  if (!studentEmail.includes("@")) {
    return { error: "A parent viewer must be linked to one student email." };
  }
  if (studentEmail === viewerEmail) {
    return { error: "A parent viewer cannot mirror their own account." };
  }
  const [existing] = await db
    .select({ role: usersTable.role })
    .from(usersTable)
    .where(eq(usersTable.email, studentEmail))
    .limit(1);
  if (existing && existing.role !== "student") {
    return { error: "Parent viewers can only mirror a student account." };
  }
  return { email: studentEmail };
}

router.get(
  "/admin/access-grants",
  ensureRole(["administrator"]),
  async (_req: AuthedRequest, res): Promise<void> => {
    const grants = await db
      .select()
      .from(portalAccessGrantsTable)
      .orderBy(
        desc(portalAccessGrantsTable.active),
        desc(portalAccessGrantsTable.updatedAt),
      );
    res.json(
      ListAdminAccessGrantsResponse.parse({
        grants: grants.map(adminAccessGrantShape),
      }),
    );
  },
);

router.post(
  "/admin/access-grants",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = CreateAdminAccessGrantBody.safeParse(req.body);
    if (!body.success) {
      adminMutationError(res, "Invalid provisioning details.");
      return;
    }
    if (!isProvisionableRoleCategory(body.data.roleCategory)) {
      res.status(400).json({
        error: "Only tutor, student, and parent viewer roles can be provisioned here.",
      });
      return;
    }
    const email = normalizeProvisionedEmail(body.data.email);
    const linkedStudent = await viewerStudentEmailForGrant(
      body.data.roleCategory,
      body.data.linkedStudentEmail,
      email,
    );
    if ("error" in linkedStudent) {
      adminMutationError(res, linkedStudent.error);
      return;
    }
    if (!email.includes("@")) {
      adminMutationError(res, "A valid email address is required.");
      return;
    }
    const pastedClerkUserId =
      body.data.clerkUserId === undefined || body.data.clerkUserId === null
        ? null
        : body.data.clerkUserId.trim();
    if (pastedClerkUserId && !looksLikeClerkUserId(pastedClerkUserId)) {
      adminMutationError(res, "Clerk user ID looks invalid.");
      return;
    }

    let productionClerk: Awaited<
      ReturnType<typeof resolveProductionClerkUser>
    >;
    try {
      productionClerk = await resolveProductionClerkUser({
        email,
        displayName: body.data.displayName,
        pastedClerkUserId,
      });
    } catch (error) {
      if (clerkProductionProvisionError(res, error)) return;
      throw error;
    }
    const clerkUserId = productionClerk.clerkUserId;

    const envCategories = envRoleCategoriesForIdentity(
      clerkUserId,
      email,
    );
    const desiredAccess = accessForDatabaseGrant({
      roleCategory: body.data.roleCategory,
      linkedStudentEmail: linkedStudent.email,
    });
    if (!desiredAccess) {
      adminMutationError(res, "A parent viewer must be linked to one student email.");
      return;
    }
    const envConflict = portalGrantEnvConflict(envCategories, desiredAccess);
    if (envConflict) {
      res.status(409).json({ error: envConflict });
      return;
    }

    let user: AppUser;
    try {
      user = await ensureProvisionedAppUser({
        email,
        displayName: body.data.displayName,
        roleCategory: body.data.roleCategory,
        clerkUserId,
        linkedStudentEmail: linkedStudent.email,
      });
    } catch (error) {
      if (error instanceof Error && error.message === "CLERK_USER_EMAIL_CONFLICT") {
        res.status(409).json({
          error:
            "That Clerk user ID is already linked to a different email address.",
        });
        return;
      }
      if (error instanceof Error && error.message === "RETIRED_XAVIER_EMAIL") {
        res.status(400).json({
          error:
            "Xavier Morales must be provisioned as xaver.rmz6@gmail.com. The misspelled or outdated address is retired.",
        });
        return;
      }
      throw error;
    }

    const [existingGrant] = await db
      .select()
      .from(portalAccessGrantsTable)
      .where(eq(portalAccessGrantsTable.email, email))
      .limit(1);

    const grantValues = {
      email,
      clerkUserId,
      displayName: body.data.displayName.trim(),
      roleCategory: body.data.roleCategory,
      linkedStudentEmail: linkedStudent.email,
      active: true,
      notes: body.data.notes?.trim() || null,
      provisionedByUserId: req.appUser!.id,
      userId: user.id,
      updatedAt: new Date(),
      revokedAt: null as Date | null,
    };

    const [grant] = existingGrant
      ? await db
          .update(portalAccessGrantsTable)
          .set(grantValues)
          .where(eq(portalAccessGrantsTable.id, existingGrant.id))
          .returning()
      : await db
          .insert(portalAccessGrantsTable)
          .values(grantValues)
          .returning();

    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: existingGrant ? "access.grant.updated" : "access.grant.created",
      entityType: "portal_access_grant",
      entityId: grant!.id,
      metadata: {
        email,
        roleCategory: body.data.roleCategory,
        role: desiredAccess.role,
        subject: desiredAccess.subject,
        userId: user.id,
        clerkUserId,
        createdClerkUser: productionClerk.created,
        ignoredPastedClerkUserId: productionClerk.ignoredPastedClerkUserId,
      },
    });

    res
      .status(201)
      .json(
        CreateAdminAccessGrantResponse.parse(
          adminAccessGrantShape(grant!, { warning: productionClerk.warning }),
        ),
      );
  },
);

router.patch(
  "/admin/access-grants/:grantId",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAdminAccessGrantParams.safeParse(req.params);
    const body = UpdateAdminAccessGrantBody.safeParse(req.body);
    if (!params.success || !body.success) {
      adminMutationError(res, "Invalid access grant update.");
      return;
    }
    const [existing] = await db
      .select()
      .from(portalAccessGrantsTable)
      .where(eq(portalAccessGrantsTable.id, params.data.grantId))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Access grant not found" });
      return;
    }

    const nextRoleCategory = body.data.roleCategory ?? existing.roleCategory;
    if (!isProvisionableRoleCategory(nextRoleCategory)) {
      res.status(400).json({
        error: "Only tutor, student, and parent viewer roles can be provisioned here.",
      });
      return;
    }
    const linkedStudent = await viewerStudentEmailForGrant(
      nextRoleCategory,
      body.data.linkedStudentEmail === undefined
        ? existing.linkedStudentEmail
        : body.data.linkedStudentEmail,
      normalizeProvisionedEmail(existing.email),
    );
    if ("error" in linkedStudent) {
      adminMutationError(res, linkedStudent.error);
      return;
    }
    const requestedClerkUserId =
      body.data.clerkUserId === undefined
        ? existing.clerkUserId
        : body.data.clerkUserId === null
          ? null
          : body.data.clerkUserId.trim();
    if (requestedClerkUserId && !looksLikeClerkUserId(requestedClerkUserId)) {
      adminMutationError(res, "Clerk user ID looks invalid.");
      return;
    }
    const nextActive = body.data.active ?? existing.active;
    const nextDisplayName =
      body.data.displayName?.trim() || existing.displayName;
    const nextNotes =
      body.data.notes === undefined
        ? existing.notes
        : body.data.notes?.trim() || null;

    let productionClerk: Awaited<
      ReturnType<typeof resolveProductionClerkUser>
    > | null = null;
    let nextClerkUserId = requestedClerkUserId;
    if (nextActive) {
      try {
        productionClerk = await resolveProductionClerkUser({
          email: existing.email,
          displayName: nextDisplayName,
          pastedClerkUserId: requestedClerkUserId,
        });
        nextClerkUserId = productionClerk.clerkUserId;
      } catch (error) {
        if (clerkProductionProvisionError(res, error)) return;
        throw error;
      }
    }

    if (nextActive) {
      const envCategories = envRoleCategoriesForIdentity(
        nextClerkUserId ?? undefined,
        existing.email,
      );
      const desiredAccess = accessForDatabaseGrant({
        roleCategory: nextRoleCategory,
        linkedStudentEmail: linkedStudent.email,
      });
      if (!desiredAccess) {
        adminMutationError(res, "A parent viewer must be linked to one student email.");
        return;
      }
      const envConflict = portalGrantEnvConflict(envCategories, desiredAccess);
      if (envConflict) {
        res.status(409).json({ error: envConflict });
        return;
      }
    }

    let userId = existing.userId;
    if (nextActive) {
      try {
        const user = await ensureProvisionedAppUser({
          email: existing.email,
          displayName: nextDisplayName,
          roleCategory: nextRoleCategory,
          clerkUserId: nextClerkUserId,
          linkedStudentEmail: linkedStudent.email,
        });
        userId = user.id;
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "CLERK_USER_EMAIL_CONFLICT"
        ) {
          res.status(409).json({
            error:
              "That Clerk user ID is already linked to a different email address.",
          });
          return;
        }
        if (error instanceof Error && error.message === "VIEWER_STUDENT_REQUIRED") {
          adminMutationError(res, "A parent viewer must be linked to one student email.");
          return;
        }
        throw error;
      }
    } else if (existing.userId) {
      await deactivateViewerLinks(existing.userId);
    }

    const [grant] = await db
      .update(portalAccessGrantsTable)
      .set({
        displayName: nextDisplayName,
        roleCategory: nextRoleCategory,
        linkedStudentEmail: linkedStudent.email,
        clerkUserId: nextClerkUserId,
        notes: nextNotes,
        active: nextActive,
        userId,
        revokedAt: nextActive ? null : new Date(),
        updatedAt: new Date(),
      })
      .where(eq(portalAccessGrantsTable.id, existing.id))
      .returning();

    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: nextActive ? "access.grant.updated" : "access.grant.revoked",
      entityType: "portal_access_grant",
      entityId: grant!.id,
      metadata: {
        email: grant!.email,
        roleCategory: grant!.roleCategory,
        active: grant!.active,
        clerkUserId: grant!.clerkUserId,
        ignoredPastedClerkUserId:
          productionClerk?.ignoredPastedClerkUserId ?? null,
      },
    });

    res.json(
      UpdateAdminAccessGrantResponse.parse(
        adminAccessGrantShape(grant!, {
          warning: productionClerk?.warning ?? null,
        }),
      ),
    );
  },
);

router.patch(
  "/admin/users/:userId",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAdminUserParams.safeParse(req.params);
    const body = UpdateAdminUserBody.safeParse(req.body);
    if (!params.success || !body.success) {
      adminMutationError(res, "A valid IANA timezone is required.");
      return;
    }
    if (!UUID_PATTERN.test(params.data.userId)) {
      res.status(400).json({ error: "Invalid user ID" });
      return;
    }
    const timezone = normalizeIanaTimeZone(body.data.timezone);
    if (!timezone) {
      adminMutationError(res, "A valid IANA timezone is required.");
      return;
    }
    const [existing] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, params.data.userId))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    const [updated] = await db
      .update(usersTable)
      .set({
        timezone,
        timezoneSource: "admin",
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, existing.id))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "profile.timezone.updated",
      entityType: "user",
      entityId: updated.id,
      metadata: { timezone, previousTimezone: existing.timezone },
    });
    res.json(UpdateAdminUserResponse.parse(await currentUserPayload(updated)));
  },
);

router.post(
  "/admin/tutor-assignments",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = CreateAdminTutorAssignmentBody.safeParse(req.body);
    if (!body.success) {
      adminMutationError(res, "Invalid tutor assignment.");
      return;
    }
    try {
      const assignment = await createTutorStudentAssignment(body.data);
      await db.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "tutor_assignment.created",
        entityType: "tutor_assignment",
        entityId: assignment.id,
        metadata: {
          tutorUserId: assignment.tutorUserId,
          studentUserId: assignment.studentUserId,
          courseId: assignment.courseId,
          subject: assignment.subject,
        },
      });
      res.status(201).json(CreateAdminTutorAssignmentResponse.parse(assignment));
    } catch (error) {
      if (error instanceof TutorAssignmentError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      throw error;
    }
  },
);

router.delete(
  "/admin/tutor-assignments/:assignmentId",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = DeleteAdminTutorAssignmentParams.safeParse(req.params);
    if (!params.success) {
      adminMutationError(res, "Invalid tutor assignment.");
      return;
    }
    const removed = await deleteTutorStudentAssignment(params.data.assignmentId);
    if (!removed) {
      res.status(404).json({ error: "Tutor assignment not found" });
      return;
    }
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "tutor_assignment.removed",
      entityType: "tutor_assignment",
      entityId: params.data.assignmentId,
    });
    res.status(204).send();
  },
);

router.get(
  "/admin/curriculum",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    await ensureSeedData();
    await ensureUpgradeSeedData();
    const query = GetAdminCurriculumQueryParams.safeParse(req.query);
    if (!query.success) {
      adminMutationError(res, query.error.message);
      return;
    }
    const courseFilter = query.data.courseId
      ? eq(coursesTable.id, query.data.courseId)
      : undefined;
    const [courses, allSessions, allAssignments, blocks, libraryAssets, questions, submissions, tutorProfiles, clients, relationshipRows] =
      await Promise.all([
        db.select().from(coursesTable).where(courseFilter ?? sql`true`).orderBy(asc(coursesTable.title)),
        db
          .select({ session: sessionsTable })
          .from(sessionsTable)
          .innerJoin(coursesTable, eq(coursesTable.id, sessionsTable.courseId))
          .where(courseFilter ?? sql`true`)
          .orderBy(asc(sessionsTable.dateTime)),
        db
          .select({ assignment: assignmentsTable })
          .from(assignmentsTable)
          .innerJoin(coursesTable, eq(coursesTable.id, assignmentsTable.courseId))
          .where(courseFilter ?? sql`true`)
          .orderBy(asc(assignmentsTable.deadline)),
        db
          .select({ block: curriculumBlocksTable })
          .from(curriculumBlocksTable)
          .innerJoin(sessionsTable, eq(sessionsTable.id, curriculumBlocksTable.sessionId))
          .where(courseFilter ? eq(sessionsTable.courseId, query.data.courseId!) : sql`true`)
          .orderBy(asc(curriculumBlocksTable.position)),
        db
          .select()
          .from(curriculumLibraryAssetsTable)
          .orderBy(desc(curriculumLibraryAssetsTable.updatedAt)),
        db.select().from(questionsTable).orderBy(desc(questionsTable.createdAt)),
        db
          .select({ attempt: attemptsTable, assignment: assignmentsTable, student: usersTable })
          .from(attemptsTable)
          .innerJoin(assignmentsTable, eq(assignmentsTable.id, attemptsTable.assignmentId))
          .innerJoin(usersTable, eq(usersTable.id, attemptsTable.userId))
          .where(
            and(
              inArray(attemptsTable.status, ["submitted", "expired"]),
              isNotNull(attemptsTable.submittedAt),
              courseFilter ? eq(assignmentsTable.courseId, query.data.courseId!) : sql`true`,
            ),
          )
          .orderBy(desc(attemptsTable.submittedAt))
          .limit(100),
        db
          .select({
            id: usersTable.id,
            name: tutorProfilesTable.name,
            email: tutorProfilesTable.email,
            subjects: tutorProfilesTable.subjects,
            active: tutorProfilesTable.active,
            calendarStatus: tutorProfilesTable.calendarStatus,
          })
          .from(tutorProfilesTable)
          .innerJoin(usersTable, eq(usersTable.id, tutorProfilesTable.userId))
          .orderBy(asc(tutorProfilesTable.name)),
        db
          .select({
            id: usersTable.id,
            name: usersTable.displayName,
            email: usersTable.email,
            timezone: usersTable.timezone,
          })
          .from(usersTable)
          .where(eq(usersTable.role, "student"))
          .orderBy(asc(usersTable.displayName)),
        db
          .select({
            id: tutorAssignmentsTable.id,
            courseId: tutorAssignmentsTable.courseId,
            courseTitle: coursesTable.title,
            tutorUserId: tutorAssignmentsTable.tutorUserId,
            studentUserId: tutorAssignmentsTable.studentUserId,
            subject: tutorAssignmentsTable.subject,
          })
          .from(tutorAssignmentsTable)
          .innerJoin(coursesTable, eq(coursesTable.id, tutorAssignmentsTable.courseId))
          .where(courseFilter ?? sql`true`)
          .orderBy(asc(coursesTable.title), asc(tutorAssignmentsTable.subject)),
      ]);
    const sessions = await Promise.all(
      allSessions.map(async ({ session }) => {
        const conflictWith = await adminSessionConflicts({
          tutorUserId: session.tutorUserId,
          clientUserId: session.clientUserId,
          dateTime: session.dateTime,
          durationMinutes: session.durationMinutes,
          courseId: session.courseId,
          subject: session.subject,
        }, session.id);
        return adminSessionShape(session, conflictWith);
      }),
    );
    const assignments = await Promise.all(allAssignments.map(({ assignment }) => adminAssignmentShape(assignment)));
    const assignedStudentsByTutor = new Map<
      string,
      Array<{
        id: string;
        assignmentId: string;
        name: string;
        courseId: string;
        courseTitle: string;
        subject: string;
      }>
    >();
    const assignedTutorsByClient = new Map<
      string,
      Array<{
        id: string;
        assignmentId: string;
        name: string;
        courseId: string;
        courseTitle: string;
        subject: string;
      }>
    >();
    for (const relationship of relationshipRows) {
      const tutor = tutorProfiles.find(
        (candidate) => candidate.id === relationship.tutorUserId,
      );
      const student = clients.find(
        (candidate) => candidate.id === relationship.studentUserId,
      );
      if (!tutor || !student) continue;
      const studentSummary = {
        id: student.id,
        assignmentId: relationship.id,
        name: student.name,
        courseId: relationship.courseId,
        courseTitle: relationship.courseTitle,
        subject: relationship.subject,
      };
      const tutorSummary = {
        id: tutor.id,
        assignmentId: relationship.id,
        name: tutor.name,
        courseId: relationship.courseId,
        courseTitle: relationship.courseTitle,
        subject: relationship.subject,
      };
      assignedStudentsByTutor.set(
        tutor.id,
        [...(assignedStudentsByTutor.get(tutor.id) ?? []), studentSummary],
      );
      assignedTutorsByClient.set(
        student.id,
        [...(assignedTutorsByClient.get(student.id) ?? []), tutorSummary],
      );
    }
    const tutors = await Promise.all(
      tutorProfiles.map(async (tutor) => {
        const [counts] = await db
          .select({
            total: sql<number>`count(*)`,
            upcoming: sql<number>`count(*) filter (where ${sessionsTable.dateTime} >= now() and ${sessionsTable.status} <> 'archived')`,
          })
          .from(sessionsTable)
          .where(eq(sessionsTable.tutorUserId, tutor.id));
        return {
          ...tutor,
          calendarStatus: normalizeGoogleCalendarStatus(tutor.calendarStatus),
          sessionCount: Number(counts?.total ?? 0),
          upcomingSessionCount: Number(counts?.upcoming ?? 0),
          assignedStudents: assignedStudentsByTutor.get(tutor.id) ?? [],
        };
      }),
    );
    const questionBySubject = new Map<string, { total: number; draft: number; approved: number; rejected: number }>();
    for (const question of questions) {
      const entry = questionBySubject.get(question.subject) ?? { total: 0, draft: 0, approved: 0, rejected: 0 };
      entry.total += 1;
      if (question.reviewStatus === "draft" || question.reviewStatus === "approved" || question.reviewStatus === "rejected") entry[question.reviewStatus] += 1;
      questionBySubject.set(question.subject, entry);
    }
    res.json(
      GetAdminCurriculumResponse.parse({
        programs: await Promise.all(courses.map(adminProgramShape)),
        sessions,
        assignments,
        blocks: blocks.map(({ block }) => block),
        libraryAssets: libraryAssets.map((asset) => ({
          id: asset.id,
          title: asset.title,
          kind: isLibraryAssetKind(asset.kind) ? asset.kind : "resource",
          description: asset.description,
          resourceUrl: asset.resourceUrl,
          body: asset.body,
          createdAt: asset.createdAt,
        })),
        questionStatus: [...questionBySubject.entries()].map(([subject, value]) => ({ subject, ...value })),
        submissions: submissions.map(({ attempt, assignment, student }) => ({
          attemptId: attempt.id,
          assignmentId: assignment.id,
          assignmentTitle: assignment.title,
          studentUserId: student.id,
          studentName: student.displayName,
          status: attempt.status,
          score: attempt.score ?? 0,
          submittedAt: attempt.submittedAt!,
          reviewStatus: attempt.reviewStatus,
          mistakeCount: Array.isArray((attempt.result as Record<string, unknown> | null)?.items)
            ? ((attempt.result as { items: Array<{ correct: boolean }> }).items.filter((item) => !item.correct).length)
            : 0,
        })),
        tutors,
         clients: clients.map((client) => ({
           ...client,
           assignedTutors: assignedTutorsByClient.get(client.id) ?? [],
         })),
      }),
    );
  },
);

router.post(
  "/admin/curriculum/library-assets",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = CreateAdminLibraryAssetBody.safeParse(req.body);
    if (!body.success) {
      adminMutationError(res, body.error.message);
      return;
    }
    const [created] = await db
      .insert(curriculumLibraryAssetsTable)
      .values({
        title: body.data.title.trim(),
        kind: body.data.kind,
        description: body.data.description?.trim() || null,
        resourceUrl: body.data.resourceUrl?.trim() || null,
        body: body.data.body?.trim() || null,
        createdByUserId: req.appUser!.id,
      })
      .returning();
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "curriculum_library_asset.created",
      entityType: "curriculum_library_asset",
      entityId: created!.id,
      metadata: { title: created!.title, kind: created!.kind },
    });
    res.status(201).json(CreateAdminLibraryAssetResponse.parse(libraryAssetResponse(created!)));
  },
);

router.patch(
  "/admin/curriculum/library-assets/:assetId",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAdminLibraryAssetParams.safeParse(req.params);
    const body = UpdateAdminLibraryAssetBody.safeParse(req.body);
    if (!params.success || !body.success) {
      adminMutationError(res, "Invalid library asset update.");
      return;
    }
    const [existing] = await db
      .select()
      .from(curriculumLibraryAssetsTable)
      .where(eq(curriculumLibraryAssetsTable.id, params.data.assetId))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Library asset not found" });
      return;
    }
    const [updated] = await db
      .update(curriculumLibraryAssetsTable)
      .set({
        ...(body.data.title === undefined ? {} : { title: body.data.title.trim() }),
        ...(body.data.kind === undefined ? {} : { kind: body.data.kind }),
        ...(body.data.description === undefined
          ? {}
          : { description: body.data.description?.trim() || null }),
        ...(body.data.resourceUrl === undefined
          ? {}
          : { resourceUrl: body.data.resourceUrl?.trim() || null }),
        ...(body.data.body === undefined ? {} : { body: body.data.body?.trim() || null }),
        updatedAt: new Date(),
      })
      .where(eq(curriculumLibraryAssetsTable.id, params.data.assetId))
      .returning();
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "curriculum_library_asset.updated",
      entityType: "curriculum_library_asset",
      entityId: updated!.id,
      metadata: { title: updated!.title, kind: updated!.kind },
    });
    res.json(UpdateAdminLibraryAssetResponse.parse(libraryAssetResponse(updated!)));
  },
);

router.patch(
  "/admin/programs/:programId",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAdminProgramParams.safeParse(req.params);
    const body = UpdateAdminProgramBody.safeParse(req.body);
    if (!params.success || !body.success) {
      adminMutationError(res, "Invalid program update.");
      return;
    }
    const [existing] = await db.select().from(coursesTable).where(eq(coursesTable.id, params.data.programId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: "Program not found" });
      return;
    }
    const nextTerm = body.data.term === undefined ? existing.term : body.data.term.trim();
    const updates = {
      ...(body.data.title === undefined ? {} : { title: body.data.title.trim() }),
      ...(body.data.subject === undefined ? {} : { subject: body.data.subject.trim() }),
      ...(body.data.term === undefined ? {} : { term: nextTerm }),
      ...(body.data.status === undefined ? {} : { status: body.data.status }),
      ...(body.data.goalSummary === undefined ? {} : { goalSummary: body.data.goalSummary?.trim() || null }),
      ...(isFall2026Term(nextTerm)
        ? { meetUrl: SHARED_FALL_MEETING_URL }
        : body.data.meetUrl === undefined
          ? {}
          : { meetUrl: body.data.meetUrl?.trim() || null }),
      driveUrl: null,
    };
    const [updated] = await db.update(coursesTable).set(updates).where(eq(coursesTable.id, existing.id)).returning();
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: updated!.status === "archived" ? "program.archived" : "program.updated",
      entityType: "course",
      entityId: updated!.id,
      metadata: { status: updated!.status },
    });
    res.json(UpdateAdminProgramResponse.parse(await adminProgramShape(updated!)));
  },
);

router.post(
  "/admin/assignments",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = CreateAdminAssignmentBody.safeParse(req.body);
    if (!body.success) {
      adminMutationError(res, "Invalid assignment details.");
      return;
    }
    const [course] = await db.select().from(coursesTable).where(eq(coursesTable.id, body.data.courseId)).limit(1);
    if (!course) {
      res.status(404).json({ error: "Program not found" });
      return;
    }
    if (body.data.sessionId) {
      const [session] = await db.select({ id: sessionsTable.id, courseId: sessionsTable.courseId, subject: sessionsTable.subject }).from(sessionsTable).where(eq(sessionsTable.id, body.data.sessionId)).limit(1);
      if (!session || session.courseId !== body.data.courseId) {
        res.status(404).json({ error: "Session not found in this program" });
        return;
      }
      if (subjectFamily(session.subject) !== subjectFamily(body.data.subject)) {
        res.status(400).json({ error: "Assignment subject must match the linked session subject" });
        return;
      }
    }
    const [created] = await db.insert(assignmentsTable).values({
      courseId: body.data.courseId,
      sessionId: body.data.sessionId ?? null,
      deliveryPhase: body.data.deliveryPhase,
      title: body.data.title.trim(),
      subject: body.data.subject.trim(),
      instructions: body.data.instructions.trim(),
      status: body.data.status ?? "draft",
      deadline: body.data.deadline ?? null,
      timeLimitMinutes: body.data.timeLimitMinutes,
      maxAttempts: body.data.maxAttempts ?? 1,
    }).returning();
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "assignment.created",
      entityType: "assignment",
      entityId: created!.id,
      metadata: { courseId: created!.courseId, sessionId: created!.sessionId, status: created!.status },
    });
    res.status(201).json(CreateAdminAssignmentResponse.parse(await adminAssignmentShape(created!)));
  },
);

router.patch(
  "/admin/assignments/:assignmentId",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAdminAssignmentParams.safeParse(req.params);
    const body = UpdateAdminAssignmentBody.safeParse(req.body);
    if (!params.success || !body.success) {
      adminMutationError(res, "Invalid assignment update.");
      return;
    }
    const [existing] = await db.select().from(assignmentsTable).where(eq(assignmentsTable.id, params.data.assignmentId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: "Assignment not found" });
      return;
    }
    if (req.appUser!.role === "tutor") {
      if (!existing.sessionId) {
        res.status(403).json({ error: "Tutors cannot edit shared bank quizzes." });
        return;
      }
      const [ownedSession] = await db
        .select()
        .from(sessionsTable)
        .where(eq(sessionsTable.id, existing.sessionId))
        .limit(1);
      if (!ownedSession || !(await canAccessSession(req.appUser!, ownedSession))) {
        res.status(404).json({ error: "Assignment not found" });
        return;
      }
    }
    const courseId = body.data.courseId ?? existing.courseId;
    const sessionId = body.data.sessionId === undefined ? existing.sessionId : body.data.sessionId;
    const [course] = await db.select({ id: coursesTable.id }).from(coursesTable).where(eq(coursesTable.id, courseId)).limit(1);
    if (!course) {
      res.status(404).json({ error: "Program not found" });
      return;
    }
    if (sessionId !== existing.sessionId) {
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)` })
        .from(attemptsTable)
        .where(eq(attemptsTable.assignmentId, existing.id));
      if (Number(count) > 0) {
        res.status(409).json({ error: ASSIGNMENT_HAS_ATTEMPTS_REPARENT_MESSAGE });
        return;
      }
    }
    if (sessionId) {
      const [session] = await db.select({ courseId: sessionsTable.courseId, subject: sessionsTable.subject }).from(sessionsTable).where(eq(sessionsTable.id, sessionId)).limit(1);
      if (!session || session.courseId !== courseId) {
        res.status(404).json({ error: "Session not found in this program" });
        return;
      }
      const assignmentSubject = body.data.subject ?? existing.subject;
      if (subjectFamily(session.subject) !== subjectFamily(assignmentSubject)) {
        res.status(400).json({ error: "Assignment subject must match the linked session subject" });
        return;
      }
    }
    const nextPhase = body.data.deliveryPhase ?? existing.deliveryPhase;
    const nextStatus = body.data.status ?? existing.status;
    const assignmentPatch = {
      courseId,
      sessionId,
      ...(body.data.deliveryPhase === undefined ? {} : { deliveryPhase: body.data.deliveryPhase }),
      ...(body.data.title === undefined ? {} : { title: body.data.title.trim() }),
      ...(body.data.subject === undefined ? {} : { subject: body.data.subject.trim() }),
      ...(body.data.instructions === undefined ? {} : { instructions: body.data.instructions.trim() }),
      ...(body.data.status === undefined ? {} : { status: body.data.status }),
      ...(body.data.deadline === undefined ? {} : { deadline: body.data.deadline }),
      ...(body.data.timeLimitMinutes === undefined ? {} : { timeLimitMinutes: body.data.timeLimitMinutes }),
      ...(body.data.maxAttempts === undefined ? {} : { maxAttempts: body.data.maxAttempts }),
    };
    const releasingDuringDraft =
      existing.status === "draft" &&
      nextStatus === "published" &&
      nextPhase === "during_session" &&
      Boolean(sessionId);
    const [updated] = releasingDuringDraft && sessionId
      ? await db.transaction(async (tx) => {
          const [session] = await tx
            .select()
            .from(sessionsTable)
            .where(eq(sessionsTable.id, sessionId))
            .limit(1);
          if (session) {
            await attachHardChallengeOnRelease(tx as unknown as typeof db, session, existing.id);
          }
          return tx.update(assignmentsTable).set(assignmentPatch).where(eq(assignmentsTable.id, existing.id)).returning();
        })
      : await db.update(assignmentsTable).set(assignmentPatch).where(eq(assignmentsTable.id, existing.id)).returning();
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: updated!.status === "archived" ? "assignment.archived" : "assignment.updated",
      entityType: "assignment",
      entityId: updated!.id,
      metadata: { courseId: updated!.courseId, sessionId: updated!.sessionId, status: updated!.status },
    });
    if (body.data.status !== undefined && updated!.status !== existing.status) {
      await syncSessionPreworkAfterAssignmentUpdate(updated!);
    }
    res.json(UpdateAdminAssignmentResponse.parse(await adminAssignmentShape(updated!)));
  },
);

router.post(
  "/admin/assignments/:assignmentId/clone-to-session",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAdminAssignmentParams.safeParse(req.params);
    const sessionId =
      typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
    const allowDuplicate = req.body?.allowDuplicate === true;
    if (!params.success || !sessionId) {
      adminMutationError(res, "Invalid assignment clone.");
      return;
    }
    const [existing] = await db
      .select()
      .from(assignmentsTable)
      .where(eq(assignmentsTable.id, params.data.assignmentId))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: "Assignment not found" });
      return;
    }
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, sessionId))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "Session not found in this program" });
      return;
    }
    if (!(await canAccessSession(req.appUser!, session))) {
      res.status(404).json({ error: "Session not found in this program" });
      return;
    }
    if (req.appUser!.role === "tutor") {
      if (
        !(await canAccessCourse(
          req.appUser!,
          existing.courseId,
          existing.subject,
        ))
      ) {
        res.status(404).json({ error: "Assignment not found" });
        return;
      }
      if (existing.sessionId) {
        const [sourceSession] = await db
          .select()
          .from(sessionsTable)
          .where(eq(sessionsTable.id, existing.sessionId))
          .limit(1);
        if (
          !sourceSession ||
          !(await canAccessSession(req.appUser!, sourceSession))
        ) {
          res.status(404).json({ error: "Assignment not found" });
          return;
        }
      }
    }
    const sourceQuestions = await db
      .select({
        questionId: assignmentQuestionsTable.questionId,
        position: assignmentQuestionsTable.position,
        predictionFirst: assignmentQuestionsTable.predictionFirst,
      })
      .from(assignmentQuestionsTable)
      .where(eq(assignmentQuestionsTable.assignmentId, existing.id))
      .orderBy(asc(assignmentQuestionsTable.position));
    const existingOnTarget = await db
      .select({
        id: assignmentsTable.id,
        title: assignmentsTable.title,
        status: assignmentsTable.status,
        deliveryPhase: assignmentsTable.deliveryPhase,
      })
      .from(assignmentsTable)
      .where(eq(assignmentsTable.sessionId, session.id));
    const planned = evaluateAssignmentClone({
      source: {
        id: existing.id,
        courseId: existing.courseId,
        sessionId: existing.sessionId,
        subjectFamily: subjectFamily(existing.subject),
        title: existing.title,
        status: existing.status,
        deliveryPhase: existing.deliveryPhase,
      },
      targetSession: {
        id: session.id,
        courseId: session.courseId,
        subjectFamily: subjectFamily(session.subject),
      },
      sourceQuestions,
      existingOnTarget,
      allowDuplicate,
    });
    if (!planned.ok) {
      res.status(planned.status).json({ error: planned.error });
      return;
    }

    if (session.clientUserId && planned.copiedQuestions.length > 0) {
      const seen = await loadSeenStudentQuestions(session.clientUserId, []);
      const sourceIds = planned.copiedQuestions.map((question) => question.questionId);
      const sourceRows = await db
        .select({
          id: questionsTable.id,
          prompt: questionsTable.prompt,
          stimulus: questionsTable.stimulus,
          choices: questionsTable.choices,
          sourceKey: bankQuestionsTable.sourceKey,
        })
        .from(questionsTable)
        .leftJoin(
          bankQuestionsTable,
          eq(bankQuestionsTable.linkedQuestionId, questionsTable.id),
        )
        .where(inArray(questionsTable.id, sourceIds));
      const contentById = new Map(
        sourceRows.map((row) => [
          row.id,
          {
            questionId: row.id,
            prompt: row.prompt,
            stimulus: row.stimulus,
            choices: row.choices,
            sourceKey: row.sourceKey,
          },
        ]),
      );
      const remaining = dropAlreadyAssignedCloneQuestions(planned.copiedQuestions, contentById, seen);
      if (remaining.length === 0) {
        res.status(409).json({ error: ASSIGNMENT_QUESTIONS_ALREADY_ASSIGNED_MESSAGE });
        return;
      }
      planned.copiedQuestions = remaining;
    }

    const created = await db.transaction(async (tx) => {
      const [cloned] = await tx
        .insert(assignmentsTable)
        .values({
          courseId: existing.courseId,
          sessionId: planned.targetSessionId,
          deliveryPhase: existing.deliveryPhase,
          title: existing.title,
          subject: existing.subject,
          instructions: existing.instructions,
          status: existing.status,
          deadline: existing.deadline,
          timeLimitMinutes: existing.timeLimitMinutes,
          softTimeLimit: existing.softTimeLimit,
          maxAttempts: existing.maxAttempts,
        })
        .returning();
      if (planned.copiedQuestions.length > 0) {
        const sourceIds = planned.copiedQuestions.map((question) => question.questionId);
        const sourceRows = await tx
          .select()
          .from(questionsTable)
          .where(inArray(questionsTable.id, sourceIds));
        const sourceById = new Map(sourceRows.map((row) => [row.id, row]));
        const snapshotQuestions = [];
        for (const question of planned.copiedQuestions) {
          const source = sourceById.get(question.questionId);
          if (!source) continue;
          const [copied] = await tx
            .insert(questionsTable)
            .values(sessionQuestionSnapshotValues(source))
            .returning({ id: questionsTable.id });
          snapshotQuestions.push({
            assignmentId: cloned!.id,
            questionId: copied!.id,
            position: question.position,
            predictionFirst: question.predictionFirst,
          });
        }
        if (snapshotQuestions.length > 0) {
          await tx.insert(assignmentQuestionsTable).values(snapshotQuestions);
        }
      }
      await tx.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "assignment.cloned_to_session",
        entityType: "assignment",
        entityId: cloned!.id,
        metadata: {
          sourceAssignmentId: existing.id,
          sourceSessionId: existing.sessionId,
          sessionId: cloned!.sessionId,
        },
      });
      return cloned!;
    });

    res
      .status(201)
      .json(CreateAdminAssignmentResponse.parse(await adminAssignmentShape(created)));
  },
);

async function validateAdminSessionPeople(clientUserId: string | null | undefined, tutorUserId: string | null | undefined) {
  const ids = [clientUserId, tutorUserId].filter((id): id is string => Boolean(id));
  if (ids.length === 0) return true;
  const people = await db.select({ id: usersTable.id, role: usersTable.role }).from(usersTable).where(inArray(usersTable.id, ids));
  return people.length === ids.length && people.every((person) =>
    (clientUserId ? person.id !== clientUserId || person.role === "student" : true) &&
    (tutorUserId ? person.id !== tutorUserId || person.role === "tutor" : true),
  );
}

router.post(
  "/admin/sessions",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = CreateAdminSessionBody.safeParse(req.body);
    if (!body.success) {
      adminMutationError(res, "Invalid session details.");
      return;
    }
    const meetUrlInput = normalizeAdminMeetUrl(body.data.meetUrl);
    if (!meetUrlInput.ok) {
      adminMutationError(res, "Meeting link must be an https://meet.google.com URL.");
      return;
    }
    const [course] = await db.select({ id: coursesTable.id }).from(coursesTable).where(eq(coursesTable.id, body.data.courseId)).limit(1);
    if (!course || !(await validateAdminSessionPeople(body.data.clientUserId, body.data.tutorUserId))) {
      res.status(404).json({ error: "Program or assigned person not found" });
      return;
    }
    let conflictWith: string[];
    let overriddenProviderConflicts: string[] = [];
    try {
      const found = await adminSessionConflicts({
        tutorUserId: body.data.tutorUserId,
        clientUserId: body.data.clientUserId,
        dateTime: body.data.dateTime,
        durationMinutes: body.data.durationMinutes,
        courseId: body.data.courseId,
        subject: body.data.subject,
      }, undefined, { checkProvider: true, strictProvider: false });
      const split = sessionConflictsAfterProviderOverride(
        found,
        body.data.overrideProviderConflict,
      );
      conflictWith = split.blocking;
      overriddenProviderConflicts = split.overridden;
    } catch (error) {
      if (error instanceof BookingError) {
        sendBookingError(error, res);
        return;
      }
      throw error;
    }
    if (conflictWith.length > 0) {
      res.status(409).json({ code: "SCHEDULE_CONFLICT", error: "This session conflicts with existing scheduling data.", conflicts: conflictWith });
      return;
    }
    const title = await canonicalSessionTitleForPeople(
      body.data.clientUserId,
      body.data.subject,
      body.data.tutorUserId,
    );
    let created: typeof sessionsTable.$inferSelect;
    try {
      created = await db.transaction(async (tx) => {
        const end = new Date(body.data.dateTime.getTime() + body.data.durationMinutes * 60_000);
        await rejectHeldTutorSlot(tx, body.data.tutorUserId, body.data.dateTime, end);
        await guardSharedMeetWrite(tx, {
          start: body.data.dateTime,
          end,
          courseId: body.data.courseId,
          subject: body.data.subject,
        });
        const raced = await adminSessionConflicts(
          {
            tutorUserId: body.data.tutorUserId,
            clientUserId: body.data.clientUserId,
            dateTime: body.data.dateTime,
            durationMinutes: body.data.durationMinutes,
            courseId: body.data.courseId,
            subject: body.data.subject,
          },
          undefined,
          { checkProvider: false },
          tx,
        );
        if (raced.length > 0) {
          throw new BookingError(
            409,
            "SCHEDULE_CONFLICT",
            "This session conflicts with existing scheduling data.",
          );
        }
        const [row] = await tx.insert(sessionsTable).values({
          courseId: body.data.courseId,
          clientUserId: body.data.clientUserId ?? null,
          tutorUserId: body.data.tutorUserId ?? null,
          dateTime: body.data.dateTime,
          timezone: body.data.timezone.trim(),
          subject: body.data.subject.trim(),
          title,
          status: body.data.status ?? "draft",
          durationMinutes: body.data.durationMinutes,
          bookingStatus: body.data.bookingStatus ?? "confirmed",
          meetUrl: meetUrlInput.meetUrl ?? null,
        }).returning();
        if (!row) throw new BookingError(500, "SESSION_CREATE_FAILED", "The session could not be created.");
        await tx.insert(auditLogsTable).values({
          actorUserId: req.appUser!.id,
          action: "session.created",
          entityType: "session",
          entityId: row.id,
          metadata: { courseId: row.courseId, status: row.status },
        });
        return row;
      });
    } catch (error) {
      if (
        error instanceof BookingError ||
        error instanceof BookingServiceError ||
        error instanceof SlotHoldConflict
      ) {
        res.status(error.status).json({ code: error.code, error: error.message });
        return;
      }
      throw error;
    }
    if (isNikaPayoutBookedSession(created)) scheduleNikaNeelPayout("booked", created);
    if (overriddenProviderConflicts.length > 0) {
      logger.warn(
        providerConflictOverrideLog({
          sessionId: created.id,
          tutorUserId: created.tutorUserId,
          dateTime: created.dateTime,
          conflicts: overriddenProviderConflicts,
        }),
        "Admin overrode a tutor calendar busy conflict",
      );
    }
    try {
      await provisionSatSessionOnBooking(created, req.appUser!.id);
    } catch {
      await ensureMichelleSophiaLamasSatPrepSlidesSafe(created.id);
    }
    res.status(201).json(CreateAdminSessionResponse.parse(await adminSessionShape(created)));
  },
);

router.patch(
  "/admin/sessions/:sessionId",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAdminSessionParams.safeParse(req.params);
    const body = UpdateAdminSessionBody.safeParse(req.body);
    if (!params.success || !body.success) {
      adminMutationError(res, "Invalid session update.");
      return;
    }
    const meetUrlInput = normalizeAdminMeetUrl(body.data.meetUrl);
    if (!meetUrlInput.ok) {
      adminMutationError(res, "Meeting link must be an https://meet.google.com URL.");
      return;
    }
    const [existing] = await db.select().from(sessionsTable).where(eq(sessionsTable.id, params.data.sessionId)).limit(1);
    if (!existing) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    const nextPeople = {
      clientUserId: body.data.clientUserId === undefined ? existing.clientUserId : body.data.clientUserId,
      tutorUserId: body.data.tutorUserId === undefined ? existing.tutorUserId : body.data.tutorUserId,
    };
    const nextSubject = body.data.subject?.trim() ?? existing.subject;
    const next = {
      courseId: body.data.courseId ?? existing.courseId,
      ...nextPeople,
      dateTime: body.data.dateTime ?? existing.dateTime,
      timezone: body.data.timezone?.trim() ?? existing.timezone,
      subject: nextSubject,
      title: await canonicalSessionTitleForPeople(
        nextPeople.clientUserId,
        nextSubject,
        nextPeople.tutorUserId,
      ),
      status: body.data.status ?? existing.status,
      durationMinutes: body.data.durationMinutes ?? existing.durationMinutes,
      bookingStatus: body.data.bookingStatus ?? existing.bookingStatus,
    };
    const cancelling =
      next.bookingStatus === "cancelled" && existing.bookingStatus !== "cancelled";
    const rescheduling = next.dateTime.getTime() !== existing.dateTime.getTime();
    const scheduleError = cancelling
      ? sessionScheduleChangeError(existing, "cancel")
      : rescheduling
        ? sessionScheduleChangeError(existing, "reschedule")
        : null;
    if (scheduleError) {
      res.status(scheduleError.status).json({
        code: scheduleError.code,
        error: scheduleError.message,
      });
      return;
    }
    const [course] = await db.select({ id: coursesTable.id, term: coursesTable.term }).from(coursesTable).where(eq(coursesTable.id, next.courseId)).limit(1);
    if (!course || !(await validateAdminSessionPeople(next.clientUserId, next.tutorUserId))) {
      res.status(404).json({ error: "Program or assigned person not found" });
      return;
    }
    let conflictWith: string[];
    let overriddenProviderConflicts: string[] = [];
    try {
      const unchangedCalendarMeeting =
        Boolean(existing.providerEventId) &&
        existing.tutorUserId === next.tutorUserId &&
        existing.dateTime.getTime() === next.dateTime.getTime() &&
        existing.durationMinutes === next.durationMinutes;
      const found = next.status === "archived" || next.bookingStatus === "cancelled"
        ? []
        : await adminSessionConflicts(next, existing.id, {
            checkProvider: !unchangedCalendarMeeting,
            strictProvider: false,
          });
      const split = sessionConflictsAfterProviderOverride(
        found,
        body.data.overrideProviderConflict,
      );
      conflictWith = split.blocking;
      overriddenProviderConflicts = split.overridden;
    } catch (error) {
      if (error instanceof BookingError) {
        sendBookingError(error, res);
        return;
      }
      throw error;
    }
    if (conflictWith.length > 0) {
      res.status(409).json({ code: "SCHEDULE_CONFLICT", error: "This session conflicts with existing scheduling data.", conflicts: conflictWith });
      return;
    }
    let calendarFields: { providerEventId: string | null; providerEventUrl: string | null; meetUrl?: string | null } = {
      providerEventId: existing.providerEventId,
      providerEventUrl: existing.providerEventUrl,
    };
    let calendarMoved = false;
    try {
      calendarFields = await syncGoogleCalendarForSessionChange({ existing, next });
      calendarMoved =
        Boolean(existing.providerEventId) &&
        next.bookingStatus !== "cancelled" &&
        (existing.dateTime.getTime() !== next.dateTime.getTime() ||
          existing.durationMinutes !== next.durationMinutes ||
          existing.timezone !== next.timezone ||
          existing.title !== next.title ||
          existing.tutorUserId !== next.tutorUserId ||
          existing.clientUserId !== next.clientUserId);
      const updated = await db.transaction(async (tx) => {
        if (next.status !== "archived" && next.bookingStatus !== "cancelled") {
          const end = new Date(next.dateTime.getTime() + next.durationMinutes * 60_000);
          await guardSharedMeetWrite(tx, {
            start: next.dateTime,
            end,
            excludeSessionId: existing.id,
            courseId: next.courseId,
            subject: next.subject,
          });
          const raced = await adminSessionConflicts(next, existing.id, { checkProvider: false }, tx);
          if (raced.length > 0) {
            throw new BookingError(
              409,
              "SCHEDULE_CONFLICT",
              "This session conflicts with existing scheduling data.",
            );
          }
        }
        const [saved] = await tx
          .update(sessionsTable)
          .set({
            ...next,
            ...calendarFields,
            ...(meetUrlInput.meetUrl !== undefined
              ? { meetUrl: meetUrlInput.meetUrl }
              : calendarFields.meetUrl !== undefined
                ? { meetUrl: calendarFields.meetUrl }
                : {}),
            updatedAt: new Date(),
          })
          .where(eq(sessionsTable.id, existing.id))
          .returning();
        if (!saved) {
          throw new Error("SESSION_UPDATE_FAILED");
        }
        await tx.insert(auditLogsTable).values({
          actorUserId: req.appUser!.id,
          action: saved.status === "archived" ? "session.archived" : "session.updated",
          entityType: "session",
          entityId: saved.id,
          metadata: { courseId: saved.courseId, status: saved.status },
        });
        return saved;
      });
      scheduleNikaPayoutChange({
        before: existing,
        after: updated,
        resolveTutorProfileId: nikaPayoutTutorProfileId,
      });
      try {
        await provisionSatSessionOnBooking(updated, req.appUser!.id);
      } catch {
        await ensureMichelleSophiaLamasSatPrepSlidesSafe(updated.id);
      }
      if (overriddenProviderConflicts.length > 0) {
        logger.warn(
          providerConflictOverrideLog({
            sessionId: updated.id,
            tutorUserId: updated.tutorUserId,
            dateTime: updated.dateTime,
            conflicts: overriddenProviderConflicts,
          }),
          "Admin overrode a tutor calendar busy conflict",
        );
      }
      res.json(UpdateAdminSessionResponse.parse(await adminSessionShape(updated)));
    } catch (error) {
      if (calendarMoved && calendarFields.providerEventId) {
        try {
          await syncGoogleCalendarForSessionChange({
            existing: {
              ...existing,
              providerEventId: calendarFields.providerEventId,
              providerEventUrl: calendarFields.providerEventUrl,
              dateTime: next.dateTime,
              timezone: next.timezone,
              durationMinutes: next.durationMinutes,
              title: next.title,
              tutorUserId: next.tutorUserId,
              clientUserId: next.clientUserId,
            },
            next: {
              dateTime: existing.dateTime,
              timezone: existing.timezone,
              durationMinutes: existing.durationMinutes,
              title: existing.title,
              subject: existing.subject,
              bookingStatus: existing.bookingStatus,
              tutorUserId: existing.tutorUserId,
              clientUserId: existing.clientUserId,
            },
          });
        } catch {
          // The scheduling error is the one the admin needs to see.
        }
      }
      if (error instanceof BookingError || error instanceof BookingServiceError) {
        sendBookingError(error, res);
        return;
      }
      throw error;
    }
  },
);

async function viewingAsForUser(user: AppUser) {
  if (user.role !== "viewer") return null;
  const student = await mirroredStudentForViewer(user.id);
  if (!student) return null;
  return {
    id: student.id,
    displayName: student.displayName,
    email: student.email,
    timezone: student.timezone?.trim() || DEFAULT_USER_TIMEZONE,
  };
}

async function currentUserPayload(
  user: AppUser,
  identityName?: string,
) {
  const displayName = resolveDisplayName(user.displayName, identityName, user.email);
  let title = user.title ?? null;
  let avatarUrl = user.avatarUrl ?? null;
  if ((!title || !avatarUrl) && (user.role === "tutor" || user.role === "administrator")) {
    const profile = await resolveCalendarProfileForUser(user);
    title = title || profile?.title || null;
    avatarUrl = avatarUrl || profile?.photoUrl || null;
  }
  return {
    id: user.id,
    displayName,
    email: user.email,
    role: user.role,
    title,
    avatarUrl,
    timezone: user.timezone?.trim() || DEFAULT_USER_TIMEZONE,
    timezoneSource: normalizeTimezoneSource(user.timezoneSource),
    viewingAs: await viewingAsForUser(user),
  };
}

router.get("/me", async (req: AuthedRequest, res): Promise<void> => {
  const user = req.appUser!;
  const auth = getAuth(req);
  const claimsName =
    claimString(auth.sessionClaims, "name") ??
    claimString(auth.sessionClaims, "firstName");
  res.json(GetCurrentUserResponse.parse(await currentUserPayload(user, claimsName)));
});

router.patch("/me", async (req: AuthedRequest, res): Promise<void> => {
  const user = req.appUser!;
  const parsed = UpdateCurrentUserBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const fields = parseUserProfileEditableFields(parsed.data);
  if (fields.error) {
    res.status(400).json({ error: fields.error });
    return;
  }
  const updates: typeof fields.updates & { timezoneSource?: "browser" } = {
    ...fields.updates,
  };
  if (updates.timezone) {
    if (!shouldPersistDetectedTimezone(user.timezoneSource)) {
      delete updates.timezone;
    } else {
      updates.timezoneSource = "browser";
    }
  }
  if (Object.keys(updates).length === 0) {
    res.json(GetCurrentUserResponse.parse(await currentUserPayload(user)));
    return;
  }
  const [updated] = await db
    .update(usersTable)
    .set({
      ...updates,
      updatedAt: new Date(),
    })
    .where(eq(usersTable.id, user.id))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  await db.insert(auditLogsTable).values({
    actorUserId: user.id,
    action: "profile.updated",
    entityType: "user",
    entityId: user.id,
    metadata: { fields: Object.keys(fields.updates) },
  });
  req.appUser = updated;
  res.json(GetCurrentUserResponse.parse(await currentUserPayload(updated)));
});

router.get("/courses", async (req: AuthedRequest, res): Promise<void> => {
  await ensureSeedData();
  const ids = await visibleCourseIds(req.appUser!);
  const courses = await Promise.all(ids.map((id) => courseShape(id, req.appUser!)));
  res.json(ListCoursesResponse.parse(courses.filter(Boolean)));
});

router.get("/courses/:courseId", async (req: AuthedRequest, res): Promise<void> => {
  const params = GetCourseParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!(await canAccessCourse(req.appUser!, params.data.courseId))) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const base = await courseShape(params.data.courseId, req.appUser!);
  const [course] = await db
    .select()
    .from(coursesTable)
    .where(eq(coursesTable.id, params.data.courseId));
  if (!base || !course) {
    res.status(404).json({ error: "Course not found" });
    return;
  }
  const courseSessions = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.courseId, params.data.courseId))
    .orderBy(asc(sessionsTable.dateTime));
  const hideCancelled = hidesCancelledSessions(req.appUser!.role);
  const resolvedSessions = (
    await Promise.all(
      courseSessions.map(async (session) =>
        (await canAccessSession(req.appUser!, session))
          ? session
          : null,
      ),
    )
  ).filter((session): session is (typeof courseSessions)[number] => Boolean(session))
    .filter((session) => !hideCancelled || isStudentCurriculumSession(session));
  const meetingContext = await loadMeetingContext(resolvedSessions);
  const sessions = await Promise.all(
    resolvedSessions.map(async (session) => {
      const tutor = await sessionTutorShape(session);
      const student = await sessionStudentShape(session);
      return {
        ...publicSessionShape(
          session,
          sessionDisplayTitle(
            session,
            sessionTitle(student?.name, session.subject, tutor?.name),
          ),
        ),
        tutor,
        meetingUrl: meetingUrlFromContext(session, meetingContext, {
          name: tutor?.name,
        }),
        calendarEventUrl: calendarEventUrlForSession(session),
      };
    }),
  );
  res.json(
    GetCourseResponse.parse({
      ...base,
      meetUrl: coursePageJoinMeetUrl(
        resolvedSessions.map((session, index) => ({
          dateTime: session.dateTime,
          meetingUrl: sessions[index]?.meetingUrl ?? null,
          bookingStatus: session.bookingStatus,
          durationMinutes: session.durationMinutes,
        })),
        new Date(),
      ),
      driveUrl: null,
      goalSummary: course?.goalSummary ?? null,
      sessions,
    }),
  );
});

async function reviewSubmissionsForUser(user: AppUser) {
  const courseIds = await visibleCourseIds(user);
  const rows =
    courseIds.length === 0
      ? []
      : await db
          .select({
            attempt: attemptsTable,
            assignment: assignmentsTable,
            student: usersTable,
            session: sessionsTable,
          })
          .from(attemptsTable)
          .innerJoin(assignmentsTable, eq(assignmentsTable.id, attemptsTable.assignmentId))
          .innerJoin(usersTable, eq(usersTable.id, attemptsTable.userId))
          .leftJoin(sessionsTable, eq(sessionsTable.id, assignmentsTable.sessionId))
          .where(
            and(
              inArray(assignmentsTable.courseId, courseIds),
              inArray(attemptsTable.status, ["submitted", "expired"]),
              isNotNull(attemptsTable.result),
              isNotNull(attemptsTable.submittedAt),
            ),
          )
          .orderBy(desc(attemptsTable.submittedAt));
  const visibleRows = (
    await Promise.all(
      rows.map(async (row) =>
        (await canReviewStudentAssignment(user, row.assignment, row.student.id))
          ? row
          : null,
      ),
    )
  ).filter((row): row is (typeof rows)[number] => Boolean(row));
  return visibleRows
    .filter((row) => Boolean(row.attempt.submittedAt))
    .map(({ attempt, assignment, student, session }) => {
      const storedResult = attempt.result as AttemptResultPayload | null;
      const analysis = storedResult?.items?.length
        ? withDisplaySkills(storedResult, assignment.title).analysis
        : ((attempt.analysis as AttemptAnalysis | null) ??
          storedResult?.analysis ??
          null);
      const alert = tutorAlertFields(analysis);
      return {
        attemptId: attempt.id,
        assignmentId: assignment.id,
        assignmentTitle: assignment.title,
        studentUserId: student.id,
        studentName: studentNameForRole(user.role, student.displayName),
        sessionId: session?.id ?? null,
        sessionDateTime: session?.dateTime ?? null,
        status: attempt.status,
        score: attempt.score ?? 0,
        submittedAt: attempt.submittedAt!,
        reviewStatus: attempt.reviewStatus,
        mistakeCount: Array.isArray(storedResult?.items)
          ? storedResult.items.filter((item) => !item.correct).length
          : 0,
        tutorNotes: attempt.tutorNotes,
        analysisPreview: alert.analysisPreview,
        nextFocus: alert.nextFocus,
        sessionOpener: alert.sessionOpener,
        skipRehash: alert.skipRehash,
        sectionBreakdown: alert.sectionBreakdown,
        missClusters: alert.missClusters,
      };
    });
}

async function dashboardDataForUser(
  user: AppUser,
  options: { portalInvoice?: boolean } = {},
) {
  await ensureSeedData();
  const ids = await visibleCourseIds(user);
  const subjectUserId = await dataSubjectUserId(user);
  const courses = (
    await Promise.all(ids.map((id) => courseShape(id, user)))
  ).filter(Boolean);
  const scopedSessions = await dashboardSessionsForUser(user);
  const meetingContext = await loadMeetingContext(scopedSessions);
  const studentShapeCache = new Map<string, Promise<{ id: string; name: string } | null>>();
  const tutorShapeCache = new Map<
    string,
    ReturnType<typeof sessionTutorShape>
  >();
  const studentShapeCached = (studentUserId: string) => {
    const cached = studentShapeCache.get(studentUserId);
    if (cached) return cached;
    const pending = studentShape(studentUserId).then((student) =>
      student && user.role === "tutor"
        ? { ...student, name: tutorStudentName(student.name) }
        : student,
    );
    studentShapeCache.set(studentUserId, pending);
    return pending;
  };
  // A student (or the parent watching them) reads their own sessions, so the
  // dashboard says their name instead of the generic "Student" fallback.
  // Tutors and administrators already pass the student in and are untouched.
  const selfClientName =
    user.role === "student"
      ? user.displayName
      : user.role === "viewer"
        ? ((await studentShape(subjectUserId))?.name ?? null)
        : null;
  const viewerSessionClientName = (session: { clientUserId: string | null }) =>
    viewerSessionClientNameForReader({
      role: user.role,
      selfName: selfClientName,
      subjectUserId,
      sessionClientUserId: session.clientUserId,
    });
  const sessionTutorShapeCached = (session: {
    tutorUserId: string | null;
    dateTime: Date;
    title?: string | null;
  }) => {
    const key = `${session.tutorUserId ?? ""}:${session.dateTime.toISOString()}:${session.title ?? ""}`;
    const cached = tutorShapeCache.get(key);
    if (cached) return cached;
    const pending = sessionTutorShape(session);
    tutorShapeCache.set(key, pending);
    return pending;
  };
  const attempts = await db
    .select({
      id: attemptsTable.id,
      assignmentId: attemptsTable.assignmentId,
      status: attemptsTable.status,
      score: attemptsTable.score,
      startedAt: attemptsTable.startedAt,
      submittedAt: attemptsTable.submittedAt,
      result: attemptsTable.result,
      analysis: attemptsTable.analysis,
    })
    .from(attemptsTable)
    .where(eq(attemptsTable.userId, subjectUserId))
    .orderBy(desc(attemptsTable.startedAt));
  const assignmentSummaries = await listAssignmentsForUser(user);
  const assignmentById = new Map(assignmentSummaries.map((assignment) => [assignment.id, assignment]));
  const curriculumSessions = await Promise.all(
    scopedSessions.map(async (session) => {
      const preparation =
        selectActivePrework(
          assignmentSummaries.filter(
            (assignment) =>
              assignment.sessionId === session.id &&
              subjectFamily(assignment.subject) === subjectFamily(session.subject),
          ),
        ) ?? null;
      const latestAttempt = preparation
        ? attempts.find((attempt) => attempt.assignmentId === preparation.id)
        : undefined;
      const latestResult =
        latestAttempt &&
        (latestAttempt.status === "submitted" || latestAttempt.status === "expired")
          ? {
              status: latestAttempt.status,
              score: latestAttempt.score,
              attemptId: latestAttempt.id,
              analysis:
                latestAttempt.analysis ??
                (latestAttempt.result as { analysis?: Record<string, unknown> } | null)
                  ?.analysis ??
                null,
            }
          : null;
      const rawAnalysis = latestResult?.analysis as AttemptAnalysis | null | undefined;
      const analysis = rawAnalysis ? toClientAdaptiveGuidance(rawAnalysis) : null;
      if (latestResult && analysis) {
        latestResult.analysis = analysis;
      }
      const fallbackFocus =
        session.subject.toUpperCase() === "IELTS"
          ? "Build confident English communication across the next skill."
          : "Strengthen evidence-based reasoning and precise conventions.";
      const currentFocus = clientCurrentFocusLine(analysis, fallbackFocus);
      const attemptStatus = preparation?.latestAttemptStatus;
      const readiness =
        session.status === "completed"
          ? "complete"
          : attemptStatus === "active" || attemptStatus === "paused"
            ? "in_progress"
            : latestResult
              ? "ready"
              : preparation
                ? "not_started"
                : "ready";
      const nextAction = latestResult
        ? "Review answers"
        : attemptStatus === "active" || attemptStatus === "paused"
          ? "Resume"
          : preparation
            ? "Take quiz"
            : "Open session plan";
      const tutor = await sessionTutorShapeCached(session);
      return {
        ...dashboardSessionShape(
          session,
          tutor,
          meetingUrlFromContext(session, meetingContext, { name: tutor?.name }),
          user.role === "tutor" || user.role === "administrator"
            ? session.clientUserId
              ? await studentShapeCached(session.clientUserId)
              : null
            : undefined,
          // A student or parent viewer reads their own sessions, so name them in
          // the title instead of falling back to the generic "Student".
          viewerSessionClientName(session),
        ),
        readiness,
        nextAction,
        preparation,
        latestResult,
        currentFocus,
      };
    }),
  );
  const completedSessions = curriculumSessions.filter((session) => {
    if (session.readiness === "complete" || session.status === "completed") return true;
    if (session.latestResult) return true;
    const attempt = session.preparation?.latestAttemptStatus;
    return attempt === "submitted" || attempt === "expired";
  }).length;
  const scoredAttempts = attempts.filter((attempt) => attempt.score !== null);
  const analysisValues = attempts
    .map((attempt) => attempt.analysis ?? (attempt.result as Record<string, unknown> | null)?.analysis)
    .filter((analysis): analysis is Record<string, unknown> => Boolean(analysis));
  const uniqueStrings = (values: unknown) =>
    [...new Set(Array.isArray(values) ? values.filter((value): value is string => typeof value === "string") : [])];
  const clientAnalyses = analysisValues.map((analysis) =>
    toClientAdaptiveGuidance(analysis as AttemptAnalysis),
  );
  const strengths = uniqueStrings(clientAnalyses.flatMap((analysis) => analysis.strengths)).slice(0, 3);
  const weaknesses = uniqueStrings(
    clientAnalyses
      .flatMap((analysis) => analysis.weaknesses)
      .filter((value) => typeof value === "string" && !hasExtractPlaceholder(value)),
  ).slice(0, 3);
  const tutorAssignments =
    user.role === "tutor"
      ? await db
          .select({
            id: usersTable.id,
            name: usersTable.displayName,
            courseId: coursesTable.id,
            courseTitle: coursesTable.title,
            subject: tutorAssignmentsTable.subject,
          })
          .from(tutorAssignmentsTable)
          .innerJoin(usersTable, eq(usersTable.id, tutorAssignmentsTable.studentUserId))
          .innerJoin(coursesTable, eq(coursesTable.id, tutorAssignmentsTable.courseId))
          .where(eq(tutorAssignmentsTable.tutorUserId, user.id))
          .then((rows) => rows.map((row) => ({ ...row, name: tutorStudentName(row.name) })))
      : [];
  const reviewSubmissions =
    user.role === "tutor" || user.role === "administrator"
      ? await reviewSubmissionsForUser(user)
      : [];
  const openReviewItems =
    user.role === "tutor" || user.role === "administrator"
      ? await db
          .select({
            id: reviewQueueTable.id,
            studentUserId: reviewQueueTable.studentUserId,
            courseId: assignmentsTable.courseId,
            subject: assignmentsTable.subject,
            sessionId: assignmentsTable.sessionId,
            assignedStudentUserId: assignmentsTable.assignedStudentUserId,
            assignedTutorUserId: assignmentsTable.assignedTutorUserId,
          })
          .from(reviewQueueTable)
          .innerJoin(attemptsTable, eq(attemptsTable.id, reviewQueueTable.attemptId))
          .innerJoin(assignmentsTable, eq(assignmentsTable.id, attemptsTable.assignmentId))
          .where(
            and(
              eq(reviewQueueTable.status, "open"),
              inArray(assignmentsTable.courseId, ids),
            ),
          )
          .then((items) =>
            Promise.all(
              items.map(async (item) =>
                (await canReviewStudentAssignment(
                  user,
                  {
                    courseId: item.courseId,
                    subject: item.subject,
                    sessionId: item.sessionId,
                    assignedStudentUserId: item.assignedStudentUserId,
                    assignedTutorUserId: item.assignedTutorUserId,
                  },
                  item.studentUserId,
                ))
                  ? item
                  : null,
              ),
            ),
          )
          .then((items) => items.filter(Boolean))
      : [];
  const [billingUser] =
    user.id === subjectUserId
      ? [{ email: user.email, clerkUserId: user.clerkUserId }]
      : await db
          .select({ email: usersTable.email, clerkUserId: usersTable.clerkUserId })
          .from(usersTable)
          .where(eq(usersTable.id, subjectUserId))
          .limit(1);
  const commerceEmail = satCommerceEmailForAccount({
    role: user.role,
    email: user.email,
    linkedStudentEmail:
      user.role === "viewer" && user.id !== subjectUserId
        ? billingUser?.email ?? null
        : null,
  });
  const creditEntries = await db
    .select({
      entryType: creditLedgerTable.entryType,
      hours: creditLedgerTable.hours,
      productId: creditLedgerTable.productId,
    })
    .from(creditLedgerTable)
    .where(eq(creditLedgerTable.clientUserId, subjectUserId));
  const consultingProductRows = await db
    .select({ id: satProductsTable.id, slug: satProductsTable.slug })
    .from(satProductsTable)
    .where(inArray(satProductsTable.slug, [...COLLEGE_CONSULTING_SLUGS]));
  const consultingProductIds = new Set(consultingProductRows.map((product) => product.id));
  const checkoutTestProductIds = new Set(await liveCheckoutTestProductIds());
  const neelConsulting = isNeelDharniUser(subjectUserId);
  const consultingDashboard = collegeConsultingDashboardEnabled({
    userId: subjectUserId,
    email: billingUser?.email,
    clerkUserId: billingUser?.clerkUserId,
  });
  const summaryEntries = ledgerEntriesForConsultingDashboard(
    creditEntries.filter(
      (entry) => !entry.productId || !checkoutTestProductIds.has(entry.productId),
    ),
    consultingProductIds,
    consultingDashboard,
  );
  const creditSummary = creditHoursSummary(summaryEntries);
  const consultingCalendars = { nika: false, xavier: false, victoria: false, eunice: false };
  if (neelConsulting) {
    const tutorRows = await db
      .select({
        name: tutorProfilesTable.name,
        email: tutorProfilesTable.email,
        userId: tutorProfilesTable.userId,
        calendarStatus: tutorProfilesTable.calendarStatus,
      })
      .from(tutorProfilesTable)
      .where(eq(tutorProfilesTable.bookingEligible, true));
    for (const tutor of tutorRows) {
      const key = collegeConsultingTutorKeyForProfile(tutor);
      if (key) consultingCalendars[key] = tutor.calendarStatus === "connected";
    }
  }
  const collegeConsultingTutors = neelConsulting
    ? consultingTutorCredits({
        entries: creditEntries,
        products: consultingProductRows,
        calendars: consultingCalendars,
      })
    : undefined;
  const sophiaSat = subjectUserId === SOPHIA_SLEIMAN_SAT_USER_ID;
  const michelleSat = isMichelleMakaremUser({
    email: billingUser?.email,
    clerkUserId: billingUser?.clerkUserId,
  });
  let creditsRemainingLabel: string | undefined;
  if (neelConsulting) {
    creditsRemainingLabel = neelCreditsRemainingLabel(
      (collegeConsultingTutors ?? []).map((tutor) => ({
        tutorKey: tutor.tutorKey,
        name: tutor.name,
        hours: tutor.prepaidHours,
      })),
      creditSummary.remainingHours,
    );
  } else if (sophiaSat || michelleSat) {
    const catalogRows = await db
      .select({ id: satProductsTable.id, slug: satProductsTable.slug })
      .from(satProductsTable)
      .where(
        inArray(satProductsTable.slug, [
          ...SAT_TUTOR_CREDIT_SLUGS,
          ...ACCEPTED_SAT_CATALOG_SLUGS,
        ]),
      );
    const legacyIds = catalogRows
      .filter((product) => ACCEPTED_SAT_CATALOG_SLUGS.has(product.slug))
      .map((product) => product.id);
    const taggedHours = (tutorKey: "eunice" | "victoria" | "xavier" | "nika" | "sophia-lamas") =>
      remainingCreditHoursForProducts(
        summaryEntries,
        catalogRows
          .filter((product) => satTutorKeyForSlug(product.slug) === tutorKey)
          .map((product) => product.id),
      );
    const legacyHours = legacySatHours(summaryEntries, legacyIds);
    creditsRemainingLabel = sophiaSat
      ? sophiaCreditsRemainingLabel({
          legacyHours,
          xavierHours: taggedHours("xavier"),
          euniceHours: taggedHours("eunice"),
          victoriaHours: taggedHours("victoria"),
          nikaHours: taggedHours("nika"),
        })
      : michelleCreditsRemainingLabel({
          legacyHours,
          tagged: [
            { name: "Eunice", hours: taggedHours("eunice") },
            { name: "Victoria", hours: taggedHours("victoria") },
            { name: "Xavier", hours: taggedHours("xavier") },
            { name: "Nika", hours: taggedHours("nika") },
            { name: "Sophia", hours: taggedHours("sophia-lamas") },
          ],
        });
  }
  await ensureMichelleSophiaLamasSatPrepSlidesForSessionsSafe(scopedSessions);
  const visibleSessionIds = scopedSessions.map((session) => session.id);
  const materialBlocks =
    visibleSessionIds.length === 0
      ? []
      : await db
          .select({
            id: curriculumBlocksTable.id,
            sessionId: curriculumBlocksTable.sessionId,
            kind: curriculumBlocksTable.kind,
            visibility: curriculumBlocksTable.visibility,
            status: curriculumBlocksTable.status,
            position: curriculumBlocksTable.position,
            config: curriculumBlocksTable.config,
          })
          .from(curriculumBlocksTable)
          .where(
            and(
              inArray(curriculumBlocksTable.sessionId, visibleSessionIds),
              eq(curriculumBlocksTable.status, "published"),
              inArray(curriculumBlocksTable.kind, ["external_link", "file_link"]),
              inArray(curriculumBlocksTable.visibility, ["student", "both"]),
            ),
          );
  const materials = dashboardMaterialsFromBlocks(materialBlocks, {
    studentFacing: user.role === "student" || user.role === "viewer",
    sessionOrder: visibleSessionIds,
  });
  const portalInvoice =
    options.portalInvoice === true
      ? presentSophiaNovemberInvoice({
          requester: user,
          clientUserId: subjectUserId,
          stored: await loadSophiaNovemberInvoice(subjectUserId),
        })
      : { kind: "hidden" as const };
  return GetDashboardResponse.parse({
      user: {
        id: user.id,
        displayName: user.displayName,
        email: user.email,
        role: user.role,
        avatarUrl: null,
        timezone: user.timezone?.trim() || DEFAULT_USER_TIMEZONE,
        timezoneSource: normalizeTimezoneSource(user.timezoneSource),
        viewingAs: await viewingAsForUser(user),
      },
      welcomeMessage: twelveSessionPlanForEmail(commerceEmail)
        ? "Your 2027 program is ready. Fall 2026 work stays in the archive."
        : "Your sessions and practice are ready.",
      courses,
      upcomingSessions: await Promise.all(
        scopedSessions
          .filter((session) => isUpcomingListedSession(session))
          .slice(0, 12)
          .map(async (session) => {
            const student = session.clientUserId
              ? await studentShapeCached(session.clientUserId)
              : null;
            const tutor = await sessionTutorShapeCached(session);
            return dashboardSessionShape(
              session,
              tutor,
              meetingUrlFromContext(session, meetingContext, { name: tutor?.name }),
              user.role === "tutor" || user.role === "administrator"
                ? student
                : undefined,
              student?.name ?? viewerSessionClientName(session),
            );
          }),
      ),
      curriculumSessions,
      assignments: assignmentSummaries,
      materials,
      recentScores: attempts
        .filter((attempt) => attempt.score !== null)
        .slice(0, 4)
        .map((attempt, index) => ({
          label: assignmentById.get(attempt.assignmentId)?.title ?? `Practice ${attempts.length - index}`,
          score: attempt.score!,
          date: attempt.submittedAt ?? attempt.startedAt,
        })),
      reviewSkills: weaknesses.length > 0 ? weaknesses : ["Keep building consistency"],
      credits: {
        purchasedHours: creditSummary.purchasedHours,
        usedHours: creditSummary.usedHours,
        remainingHours: creditSummary.remainingHours,
        readOnly: user.role === "viewer",
        selfServeSatBooking: neelConsulting
          ? false
          : selfServeSatBookingForAccount({
              role: user.role,
              email: commerceEmail,
            }),
        selfServeCollegeConsulting: consultingDashboard,
        ...(collegeConsultingTutors ? { collegeConsultingTutors } : {}),
        ...(creditsRemainingLabel ? { creditsRemainingLabel } : {}),
        twelveSessionPlan: twelveSessionPlanForEmail(commerceEmail),
      },
      progress: {
        totalSessions: scopedSessions.length,
        completedSessions,
        averageScore:
          scoredAttempts.length > 0
            ? scoredAttempts.reduce((total, attempt) => total + attempt.score!, 0) /
              scoredAttempts.length
            : null,
        strengths,
        weaknesses,
      },
      assignedStudents: tutorAssignments,
      newSubmissions: reviewSubmissions.filter(
        (submission) => submission.reviewStatus !== "reviewed",
      ),
      openReviewCount: openReviewItems.length,
      ...(portalInvoice.kind === "unpaid" ? { openInvoice: portalInvoice.invoice } : {}),
    });
}

router.get(
  "/admin/clients/:clientId/dashboard",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = GetAdminClientDashboardParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!UUID_PATTERN.test(params.data.clientId)) {
      res.status(400).json({ error: "Invalid client ID" });
      return;
    }
    let client = await clientForAdminPreview(
      req.appUser!,
      params.data.clientId,
    );
    if (!client && isNeelDharniUser(params.data.clientId)) {
      const [occupant] = await db
        .select({ role: usersTable.role })
        .from(usersTable)
        .where(eq(usersTable.id, params.data.clientId))
        .limit(1);
      // A missing Neel row is still previewable. Do not insert a user, grant, or email.
      if (!occupant) client = syntheticNeelPreviewUser();
    }
    if (!client) {
      res.status(404).json({ error: "Client not found" });
      return;
    }
    const dashboard = await dashboardDataForUser(client);
    const [assignedSatLinks, tutorProfiles, catalogProducts, bookingSessions, financials] =
      await Promise.all([
        db
          .select({
            tutorUserId: tutorAssignmentsTable.tutorUserId,
            subject: tutorAssignmentsTable.subject,
          })
          .from(tutorAssignmentsTable)
          .where(eq(tutorAssignmentsTable.studentUserId, client.id)),
        db
          .select({
            id: tutorProfilesTable.id,
            userId: tutorProfilesTable.userId,
            email: tutorProfilesTable.email,
            name: tutorProfilesTable.name,
            title: tutorProfilesTable.title,
            tagline: tutorProfilesTable.tagline,
            biography: tutorProfilesTable.biography,
            photoUrl: tutorProfilesTable.photoUrl,
            subjects: tutorProfilesTable.subjects,
            active: tutorProfilesTable.active,
            calendarStatus: tutorProfilesTable.calendarStatus,
          })
          .from(tutorProfilesTable),
        listActiveSatTutorProducts(),
        db
          .select()
          .from(sessionsTable)
          .where(eq(sessionsTable.clientUserId, client.id))
          .orderBy(asc(sessionsTable.dateTime))
          .then((rows) => liveClientBookingSessions(rows)),
        financialSummary(client.id),
      ]);
    let previewTutor = selectAssignedPreviewBookingTutor(
      assignedSatLinks,
      tutorProfiles,
    );
    if (previewTutor && victoriaBookingRefused(previewTutor)) previewTutor = undefined;
    const tutorPreviewOffers = previewOffersFromSatTutorProducts(catalogProducts, client);
    let previewOffers =
      tutorPreviewOffers.length > 0
        ? tutorPreviewOffers
        : previewOffersFromSatTutorProducts(
            SAT_TUTOR_PRODUCTS.map((product) => ({ ...product, active: true })),
            client,
          );
    if (
      collegeConsultingDashboardEnabled({
        userId: client.id,
        email: client.email,
        clerkUserId: client.clerkUserId,
      })
    ) {
      if (isNeelDharniUser(client.id)) {
        const consultingTutors = tutorProfiles.filter(
          (tutor) =>
            tutor.active &&
            collegeConsultingTutorKeyForProfile(tutor) &&
            !victoriaBookingRefused(tutor),
        );
        const assigned = consultingTutors.filter((tutor) =>
          assignedSatLinks.some(
            (link) =>
              link.tutorUserId === tutor.userId &&
              link.subject.trim().toLowerCase() === COLLEGE_CONSULTING_SUBJECT.toLowerCase(),
          ),
        );
        const pool = assigned.length > 0 ? assigned : consultingTutors;
        const connected = pool.filter((tutor) => tutor.calendarStatus === "connected");
        previewTutor = connected[0] ?? pool[0];
      }
      const consultingRows = await db
        .select()
        .from(satProductsTable)
        .where(
          and(
            eq(satProductsTable.active, true),
            inArray(satProductsTable.slug, [...COLLEGE_CONSULTING_SLUGS]),
          ),
        );
      const visibleConsultingRows = consultingRows.filter(
        (product) => !victoriaBookingRefused({ slug: product.slug }),
      );
      if (visibleConsultingRows.length > 0) {
        previewOffers = visibleConsultingRows.map((product) => ({
          slug: product.slug,
          name: product.name,
          description: product.description,
          priceCents: Number(product.totalPriceCents),
          durationHours: Number(product.durationHours),
          durationMinutes: 60 as const,
        }));
      }
      const essayOffers = essayPreviewOffers();
      previewOffers = [
        ...previewOffers.filter((offer) => !isNikaEssaySlug(offer.slug)),
        ...essayOffers,
      ];
    }
    let previewSatTutors: ReturnType<typeof sophiaPreviewTutors> | undefined;
    if (client.id === SOPHIA_SLEIMAN_SAT_USER_ID) {
      const sophiaLedger = await db
        .select({
          entryType: creditLedgerTable.entryType,
          hours: creditLedgerTable.hours,
          productId: creditLedgerTable.productId,
        })
        .from(creditLedgerTable)
        .where(eq(creditLedgerTable.clientUserId, client.id));
      const creditProducts = await listSatTutorCreditProducts();
      const prepaidHours = {
        eunice: 0,
        victoria: 0,
        xavier: 0,
        nika: 0,
      };
      const calendars = { eunice: false, victoria: false, xavier: false, nika: false };
      for (const tutorKey of ["eunice", "victoria", "xavier", "nika"] as const) {
        prepaidHours[tutorKey] = remainingCreditHoursForProducts(
          sophiaLedger,
          creditProducts
            .filter((product) => satTutorKeyForSlug(product.slug) === tutorKey)
            .map((product) => product.id),
        );
      }
      for (const profile of tutorProfiles) {
        const tutorKey = satTutorKeyForName(profile.name);
        if (!tutorKey || tutorKey === "sophia-lamas" || profile.calendarStatus !== "connected") continue;
        calendars[tutorKey] = true;
      }
      previewSatTutors = sophiaPreviewTutors({
        profiles: tutorProfiles,
        prepaidHours,
        calendars,
      });
    }
    const previewOffer = previewOffers[0]!;
    let previewBooking: {
      calendarStatus: "connected" | "disconnected" | "unavailable";
      availability: {
        tutor: {
          id: string;
          name: string;
          title: string;
          timezone: string;
        };
        providerStatus: "connected" | "disconnected";
        slots: string[];
      } | null;
      sessions: Awaited<ReturnType<typeof bookingSessionShape>>[];
    };
    const previewSessions = await Promise.all(
      bookingSessions.map((session) => bookingSessionShape(session)),
    );
    const previewTutorShape = previewTutor
      ? {
          id: previewTutor.id,
          name: previewTutor.name,
          title: clientPortalTutorTitle(previewTutor),
          timezone: SAT_BOOKING_TIMEZONE,
        }
      : null;
    let previewConsultingTutors:
      | ReturnType<typeof consultingPreviewTutors>
      | undefined;
    // Neel preview is read-only and does not call Google Calendar.
    if (isNeelDharniUser(client.id)) {
      previewBooking = {
        calendarStatus: "unavailable",
        availability: null,
        sessions: previewSessions,
      };
      const prepaidHours: Partial<Record<CollegeConsultingTutorKey, number>> = {};
      const calendars: Partial<Record<CollegeConsultingTutorKey, boolean>> = {};
      for (const tutor of dashboard.credits.collegeConsultingTutors ?? []) {
        const tutorKey = tutor.tutorKey;
        if (
          tutorKey === "nika" ||
          tutorKey === "victoria" ||
          tutorKey === "xavier" ||
          tutorKey === "eunice"
        ) {
          prepaidHours[tutorKey] = Number(tutor.prepaidHours);
          calendars[tutorKey] = tutor.calendarConnected === true;
        }
      }
      previewConsultingTutors = consultingPreviewTutors({
        profiles: tutorProfiles,
        prepaidHours,
        calendars,
      }).filter((tutor) => !victoriaBookingRefused({ tutorKey: tutor.tutorKey }));
    } else if (!previewTutor || !previewTutorShape) {
      previewBooking = {
        calendarStatus: "unavailable",
        availability: null,
        sessions: previewSessions,
      };
    } else {
      const from = new Date();
      const to = new Date(from.getTime() + 14 * 24 * 60 * 60 * 1000);
      try {
        const availability = await slotsForTutor(
          previewTutor.id,
          from,
          to,
          60,
          undefined,
          true,
        );
        previewBooking = {
          calendarStatus: availability.providerConnected ? "connected" : "disconnected",
          availability: {
            tutor: {
              id: availability.tutor.id,
              name: availability.tutor.name,
              title: clientPortalTutorTitle(availability.tutor),
              timezone: availability.rule.timezone,
            },
            providerStatus: availability.providerConnected ? "connected" : "disconnected",
            slots: availability.slots,
          },
          sessions: previewSessions,
        };
      } catch {
        previewBooking = {
          calendarStatus:
            previewTutor.calendarStatus === "connected" ? "unavailable" : "disconnected",
          availability: {
            tutor: previewTutorShape,
            providerStatus: "disconnected",
            slots: [],
          },
          sessions: previewSessions,
        };
      }
    }
    res.json(
      GetAdminClientDashboardResponse.parse({
        ...dashboard,
        adminPreview: true,
        previewOffer,
        previewOffers,
        previewFinancials: {
          ...financials,
          readOnly: true,
          providerStatus: process.env.STRIPE_WEBHOOK_SECRET
            ? "connected"
            : "connected_webhook_setup_required",
        },
        previewBooking,
        ...(previewConsultingTutors ? { previewConsultingTutors } : {}),
        ...(previewSatTutors ? { previewSatTutors } : {}),
        credits: {
          ...dashboard.credits,
          readOnly: true,
        },
      }),
    );
  },
);

router.get("/dashboard", async (req: AuthedRequest, res): Promise<void> => {
  res.json(
    await dashboardDataForUser(req.appUser!, {
      portalInvoice: req.appUser!.role === "student",
    }),
  );
});

async function homeworkRowsForListedAssignments(
  assignments: Awaited<ReturnType<typeof listAssignmentsForUser>>,
  role: string,
) {
  return Promise.all(
    assignments.map(async (assignment) => {
      // Use the attempt chosen for this assignment (session client, else the
      // assigned student). A second lookup by client id alone dropped submissions
      // stored on the assigned student and left Manage session on "Not started".
      const [attempt] = assignment.latestAttemptId
        ? await db
            .select({
              id: attemptsTable.id,
              status: attemptsTable.status,
              score: attemptsTable.score,
              submittedAt: attemptsTable.submittedAt,
              result: attemptsTable.result,
              analysis: attemptsTable.analysis,
            })
            .from(attemptsTable)
            .where(eq(attemptsTable.id, assignment.latestAttemptId))
            .limit(1)
        : [];
      const storedResult = attempt?.result as AttemptResultPayload | null | undefined;
      const resultItems = Array.isArray(storedResult?.items) ? storedResult.items : [];
      const analysis = resultItems.length
        ? withDisplaySkills(storedResult!, assignment.title).analysis
        : (() => {
            const stored = (attempt?.analysis ?? storedResult?.analysis) as
              | AttemptAnalysis
              | null
              | undefined;
            return stored ? toClientAdaptiveGuidance(stored) : null;
          })();
      return {
        assignmentId: assignment.id,
        title: assignment.title,
        status: assignment.status,
        deadline: assignment.deadline,
        attemptId: attempt?.id ?? null,
        attemptStatus: attempt?.status ?? null,
        score: attempt?.score ?? null,
        submittedAt:
          role === "tutor" || role === "administrator" ? attempt?.submittedAt ?? null : null,
        mistakeCount: resultItems.filter((item) => item.correct === false).length,
        analysis: analysis ?? null,
        studentResolvedAt: assignment.studentResolvedAt ?? null,
      };
    }),
  );
}

router.get("/sessions/:sessionId", async (req: AuthedRequest, res): Promise<void> => {
  const params = GetSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [session] = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.id, params.data.sessionId));
  if (!session || !(await canAccessSession(req.appUser!, session))) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  if (hidesCancelledSessions(req.appUser!.role) && isCancelledBooking(session)) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  await ensureMichelleSophiaLamasSatPrepSlidesSafe(session.id);
  const blocks = await db
    .select()
    .from(curriculumBlocksTable)
    .where(eq(curriculumBlocksTable.sessionId, session.id))
    .orderBy(asc(curriculumBlocksTable.position));
  const listedAssignments = await listAssignmentsForUser(
    req.appUser!,
    session.courseId,
    session.id,
  );
  const assignments = selectStatusHomework(listedAssignments);
  const homework = await homeworkRowsForListedAssignments(assignments, req.appUser!.role);
  const [tutorNote] = await db
    .select({ content: sessionArtifactsTable.content })
    .from(sessionArtifactsTable)
    .where(
      and(
        eq(sessionArtifactsTable.sessionId, session.id),
        eq(sessionArtifactsTable.kind, "tutor_notes"),
      ),
    )
    .orderBy(desc(sessionArtifactsTable.updatedAt))
    .limit(1);
  const sessionTutor = await sessionTutorShape(session);
  const sessionStudent = await sessionStudentShape(session);
  const tutorViewer = req.appUser!.role === "tutor";
  const visibleStudent = sessionStudent
    ? {
        ...sessionStudent,
        name: tutorViewer ? tutorStudentName(sessionStudent.name) : sessionStudent.name,
      }
    : sessionStudent;
  res.setHeader("Cache-Control", "private, no-store");
  res.json(
    GetSessionResponse.parse({
      ...publicSessionShape(
        session,
        tutorViewer
          ? sessionDisplayTitle(
              session,
              sessionTitle(visibleStudent?.name, session.subject, sessionTutor?.name),
            )
          : session.title,
      ),
      tutor: sessionTutor,
      meetingUrl: meetingUrlFromContext(
        session,
        await loadMeetingContext([session]),
        { name: sessionTutor?.name },
      ),
      calendarEventUrl: calendarEventUrlForSession(session),
      student:
        req.appUser!.role === "tutor" || req.appUser!.role === "administrator"
          ? visibleStudent
          : undefined,
      blocks:
        req.appUser!.role !== "administrator" && req.appUser!.role !== "tutor"
          ? blocks
              .filter((block) => {
                if (block.status !== "published" || block.visibility === "tutor") {
                  return false;
                }
                return !isDeferredUnfinishedPrepBlock(block);
              })
              .map((block) => ({
                ...block,
                config: studentFacingJson(block.config),
              }))
          : blocks,
      assignments,
      studentNotes: null,
      tutorNotes:
        req.appUser!.role !== "administrator" && req.appUser!.role !== "tutor"
          ? null
          : tutorNote?.content ?? null,
      postSessionReportId: null,
      homework,
    }),
  );
});

router.get("/sessions/:sessionId/prework-status", async (req: AuthedRequest, res): Promise<void> => {
  const params = GetSessionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [session] = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.id, params.data.sessionId));
  if (!session || !(await canAccessSession(req.appUser!, session))) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  if (hidesCancelledSessions(req.appUser!.role) && isCancelledBooking(session)) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  // Polling reads attempt status only. Slide attachment stays on the full session GET.
  const listedAssignments = await listAssignmentsForUser(
    req.appUser!,
    session.courseId,
    session.id,
  );
  const assignments = selectStatusHomework(listedAssignments);
  const homework = await homeworkRowsForListedAssignments(assignments, req.appUser!.role);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({
    assignments: assignments.map((assignment) => ({
      id: assignment.id,
      latestAttemptStatus: assignment.latestAttemptStatus ?? null,
      latestAttemptId: assignment.latestAttemptId ?? null,
      latestScore: assignment.latestScore ?? null,
    })),
    homework: homework.map((row) => ({
      assignmentId: row.assignmentId,
      attemptStatus: row.attemptStatus,
      attemptId: row.attemptId,
      score: row.score,
      submittedAt: row.submittedAt,
      mistakeCount: row.mistakeCount,
    })),
  });
});

router.get("/sessions/:sessionId/question-pdf", async (req: AuthedRequest, res): Promise<void> => {
  const sessionId = typeof req.params.sessionId === "string" ? req.params.sessionId : "";
  const phaseRaw = typeof req.query.phase === "string" ? req.query.phase : "";
  const phase: SessionQuestionPdfPhase | null =
    phaseRaw === "" || phaseRaw === "all"
      ? "all"
      : phaseRaw === "before_session" || phaseRaw === "during_session"
        ? phaseRaw
        : null;
  const includeAnswerKey = req.query.answers === "1" || req.query.answers === "true";
  if (!UUID_PATTERN.test(sessionId)) {
    res.status(400).json({ error: "Invalid session id" });
    return;
  }
  if (!phase) {
    res.status(400).json({ error: "phase must be all, before_session, or during_session" });
    return;
  }
  const [session] = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.id, sessionId))
    .limit(1);
  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  const access = decideSessionQuestionPdfAccess({
    role: req.appUser!.role,
    requesterUserId: req.appUser!.id,
    sessionTutorUserId: session.tutorUserId,
  });
  if (!access.ok) {
    res.status(access.status).json({ error: access.error });
    return;
  }
  if (
    !temporaryAliasMayDownloadAnswerKey({
      temporaryTutorAlias: req.temporaryTutorAlias,
      includeAnswerKey,
      configuredViewEmail: process.env.TEMP_NIKA_VIEW_EMAIL,
    })
  ) {
    res.status(403).json({
      error: "This temporary login cannot download answer keys.",
    });
    return;
  }
  const assignments = await db
    .select()
    .from(assignmentsTable)
    .where(eq(assignmentsTable.sessionId, session.id))
    .orderBy(asc(assignmentsTable.createdAt));
  const activeAssignments = assignments.filter((assignment) => assignment.status !== "archived");
  const assignmentIds = activeAssignments.map((assignment) => assignment.id);
  const joined =
    assignmentIds.length === 0
      ? []
      : await db
          .select({
            assignmentQuestion: assignmentQuestionsTable,
            question: questionsTable,
          })
          .from(assignmentQuestionsTable)
          .innerJoin(questionsTable, eq(questionsTable.id, assignmentQuestionsTable.questionId))
          .where(inArray(assignmentQuestionsTable.assignmentId, assignmentIds))
          .orderBy(asc(assignmentQuestionsTable.position));
  const questionsByAssignment = new Map<string, typeof joined>();
  for (const row of joined) {
    const assignmentId = row.assignmentQuestion.assignmentId;
    const rows = questionsByAssignment.get(assignmentId) ?? [];
    rows.push(row);
    questionsByAssignment.set(assignmentId, rows);
  }
  const attemptCounts = new Map<string, number>();
  const [planRows, attemptRows] = await Promise.all([
    db
      .select({ assignmentId: sessionPreworkPlansTable.assignmentId })
      .from(sessionPreworkPlansTable)
      .where(eq(sessionPreworkPlansTable.sessionId, session.id))
      .limit(1),
    session.clientUserId && assignmentIds.length > 0
      ? db
          .select({ assignmentId: attemptsTable.assignmentId })
          .from(attemptsTable)
          .where(
            and(
              eq(attemptsTable.userId, session.clientUserId),
              inArray(attemptsTable.assignmentId, assignmentIds),
            ),
          )
      : Promise.resolve([]),
  ]);
  for (const row of attemptRows) {
    attemptCounts.set(row.assignmentId, (attemptCounts.get(row.assignmentId) ?? 0) + 1);
  }
  const planAssignmentId = planRows[0]?.assignmentId ?? null;
  const sectionPlans = selectSessionPdfSections({
    phase,
    assignments: activeAssignments.map((assignment) => ({
      id: assignment.id,
      title: assignment.title,
      subject: assignment.subject,
      deliveryPhase: assignment.deliveryPhase,
      status: assignment.status,
      createdAt: assignment.createdAt,
      questionCount: (questionsByAssignment.get(assignment.id) ?? []).length,
      attemptCount: attemptCounts.get(assignment.id) ?? 0,
      planAssignmentId,
      questions: (questionsByAssignment.get(assignment.id) ?? []).map((row) => ({
        id: row.question.id,
        position: row.assignmentQuestion.position,
      })),
    })),
  });
  const repairByAssignment = new Map(
    await Promise.all(
      sectionPlans.map(async (plan) => {
        const assignment = activeAssignments.find((item) => item.id === plan.assignmentId);
        const enabled = await michelleQuizMathRepairEnabled({
          assignmentTitle: assignment?.title,
          sessionId: session.id,
          sessionTitle: session.title,
        });
        return [plan.assignmentId, enabled] as const;
      }),
    ),
  );
  const sections: Array<{ title: string; questions: SessionQuestionPdfQuestion[] }> = [];
  for (const plan of sectionPlans) {
    const repairStackedMath = repairByAssignment.get(plan.assignmentId) ?? false;
    const rowsByQuestionId = new Map(
      (questionsByAssignment.get(plan.assignmentId) ?? []).map((row) => [row.question.id, row]),
    );
    const questions: SessionQuestionPdfQuestion[] = [];
    for (const questionId of plan.questionIds) {
      const row = rowsByQuestionId.get(questionId);
      if (!row) continue;
      const shaped = assignmentQuestionShape(row.question, row.assignmentQuestion, {
        includeKeys: true,
        repairStackedMath,
      });
      const figureRefs = extractMarkdownFigures(`${shaped.stimulus ?? ""}\n${shaped.prompt}`);
      const figures = [];
      for (const figure of figureRefs) {
        figures.push({ alt: figure.alt, bytes: await readQuizFigure(figure.url) });
      }
      questions.push({
        prompt: shaped.prompt,
        stimulus: shaped.stimulus,
        choices: shaped.choices,
        figures,
        correctAnswer: "correctAnswer" in shaped ? shaped.correctAnswer : null,
        explanation: repairMichelleQuizMathText(
          row.question.explanation,
          repairStackedMath,
          "explanation",
          bankSourceKeyFromTags(row.question.tags),
        ),
      });
    }
    if (questions.length > 0) sections.push({ title: plan.title, questions });
  }
  if (sections.every((section) => section.questions.length === 0)) {
    res.status(404).json({ error: "No quiz is attached for this part of the session." });
    return;
  }
  const student = await sessionStudentShape(session);
  const pdfStudentName =
    req.appUser!.role === "tutor"
      ? tutorStudentName(student?.name)
      : student?.name ?? "Student";
  const pdfTutor = req.appUser!.role === "tutor" ? await sessionTutorShape(session) : null;
  const sessionDateLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: session.timezone || "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(session.dateTime);
  const pdf = renderSessionQuestionPdf({
    phase,
    includeAnswerKey,
    sessionTitle:
      req.appUser!.role === "tutor"
        ? sessionDisplayTitle(
            session,
            sessionTitle(pdfStudentName, session.subject, pdfTutor?.name),
          )
        : session.title,
    sessionDateLabel,
    studentName: pdfStudentName,
    sections,
  });
  const part =
    phase === "before_session" ? "pre-work" : phase === "during_session" ? "in-session" : "session";
  const kind = includeAnswerKey ? "answer-key" : "questions";
  const filename = `${part}-${kind}.pdf`;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(pdf);
});

async function listAssignmentsForUser(
  user: AppUser,
  courseId?: string,
  sessionId?: string,
  assignmentId?: string,
) {
  const ids = await visibleCourseIds(user);
  if (courseId && !(await canAccessCourse(user, courseId))) return [];
  const scopedCourseIds = courseIdsForAssignmentList(ids, courseId);
  if (scopedCourseIds.length === 0) return [];
  const conditions = [inArray(assignmentsTable.courseId, scopedCourseIds)];
  if (sessionId) conditions.push(eq(assignmentsTable.sessionId, sessionId));
  if (assignmentId) conditions.push(eq(assignmentsTable.id, assignmentId));
  const rows = await db
    .select()
    .from(assignmentsTable)
    .where(and(...conditions))
    .orderBy(asc(assignmentsTable.deadline));
  const scopedRows = (
    await Promise.all(
      rows.map(async (assignment) =>
        (await canAccessCourse(user, assignment.courseId, assignment.subject))
          ? assignment
          : null,
      ),
    )
  ).filter(
    (assignment): assignment is (typeof rows)[number] => Boolean(assignment),
  );
  const hideCancelled = hidesCancelledSessions(user.role);
  const studentFacing = user.role === "student" || user.role === "viewer";
  const sessionIds = [
    ...new Set(
      scopedRows
        .map((assignment) => assignment.sessionId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const cancelledSessionIds = new Set<string>();
  const sessionsById = new Map<
    string,
    { clientUserId: string | null; title: string; bookingStatus: string | null }
  >();
  const planAssignmentBySession = new Map<string, string>();
  if (sessionIds.length > 0) {
    const [linkedSessions, plans] = await Promise.all([
      db
        .select({
          id: sessionsTable.id,
          bookingStatus: sessionsTable.bookingStatus,
          clientUserId: sessionsTable.clientUserId,
          title: sessionsTable.title,
        })
        .from(sessionsTable)
        .where(inArray(sessionsTable.id, sessionIds)),
      db
        .select({
          sessionId: sessionPreworkPlansTable.sessionId,
          assignmentId: sessionPreworkPlansTable.assignmentId,
        })
        .from(sessionPreworkPlansTable)
        .where(inArray(sessionPreworkPlansTable.sessionId, sessionIds)),
    ]);
    for (const session of linkedSessions) {
      sessionsById.set(session.id, session);
      if (hideCancelled && isCancelledBooking(session)) {
        cancelledSessionIds.add(session.id);
      }
    }
    for (const plan of plans) {
      planAssignmentBySession.set(plan.sessionId, plan.assignmentId);
    }
  }
  const subjectUserId = await dataSubjectUserId(user);
  const subjectEmail = await dataSubjectEmail(user, subjectUserId);
  const resolutionRows =
    scopedRows.length === 0
      ? []
      : await db
          .select({
            studentUserId: studentQuizResolutionsTable.studentUserId,
            assignmentId: studentQuizResolutionsTable.assignmentId,
            resolvedAt: studentQuizResolutionsTable.resolvedAt,
          })
          .from(studentQuizResolutionsTable)
          .where(
            inArray(
              studentQuizResolutionsTable.assignmentId,
              scopedRows.map((assignment) => assignment.id),
            ),
          );
  const resolvedAtByPair = new Map(
    resolutionRows.map((row) => [
      `${row.studentUserId}:${row.assignmentId}`,
      row.resolvedAt,
    ]),
  );
  return Promise.all(
    scopedRows.map(async (assignment) => {
      if (!isAssignmentListedForRole(user.role, assignment.status)) {
        return null;
      }
      if (hideCancelled && assignmentTiedToCancelledSession(assignment, cancelledSessionIds)) {
        return null;
      }
      const linkedSession = assignment.sessionId
        ? sessionsById.get(assignment.sessionId)
        : undefined;
      if (
        !studentCanListAssignment({
          role: user.role,
          studentUserId: subjectUserId,
          studentEmail: subjectEmail,
          sessionClientUserId: linkedSession?.clientUserId ?? null,
          sessionTitle: linkedSession?.title ?? null,
          assignmentTitle: assignment.title,
          assignedStudentUserId: assignment.assignedStudentUserId,
        })
      ) {
        return null;
      }
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)` })
        .from(assignmentQuestionsTable)
        .where(eq(assignmentQuestionsTable.assignmentId, assignment.id));
      const attemptUserIds = sessionStaffAttemptUserIds({
        role: user.role,
        viewerUserId: subjectUserId,
        sessionClientUserId: linkedSession?.clientUserId,
        assignedStudentUserId: assignment.assignedStudentUserId,
        sessionScoped: Boolean(sessionId),
      });
      const attempts =
        attemptUserIds.length === 0
          ? []
          : await db
              .select()
              .from(attemptsTable)
              .where(
                and(
                  eq(attemptsTable.assignmentId, assignment.id),
                  inArray(attemptsTable.userId, attemptUserIds),
                ),
              )
              .orderBy(desc(attemptsTable.startedAt));
      const latestStudentAttempt = selectDisplayedStudentAttempt(attempts, attemptUserIds);
      const countedAttempts = latestStudentAttempt
        ? attempts.filter((attempt) => attempt.userId === latestStudentAttempt.userId)
        : [];
      const liveTitle = liveDiagnosticAssignmentTitle({
        title: assignment.title,
        questionCount: Number(count),
      });
      return {
        id: assignment.id,
        sessionId: assignment.sessionId,
        deliveryPhase:
          assignment.deliveryPhase === "during_session"
            ? "during_session"
            : assignment.deliveryPhase === SKILL_PRACTICE_PHASE
              ? SKILL_PRACTICE_PHASE
              : "before_session",
        title: studentFacing ? studentFacingAssignmentTitle(liveTitle) : liveTitle,
        subject: assignment.subject,
        status: assignment.status,
        deadline: assignment.deadline,
        questionCount: Number(count),
        timeLimitMinutes: assignment.timeLimitMinutes,
        attemptCount: countedAttempts.length,
        maxAttempts: assignment.maxAttempts,
        latestScore: latestStudentAttempt?.score ?? null,
        latestAttemptId: latestStudentAttempt?.id ?? null,
        latestAttemptStatus: latestStudentAttempt?.status ?? null,
        createdAt: assignment.createdAt,
        planAssignmentId: assignment.sessionId
          ? (planAssignmentBySession.get(assignment.sessionId) ?? null)
          : null,
        studentResolvedAt: (() => {
          const resolutionStudentId = resolutionStudentIdForListedAssignment({
            role: user.role,
            subjectUserId,
            sessionScoped: Boolean(sessionId),
            sessionClientUserId: linkedSession?.clientUserId ?? null,
            assignedStudentUserId: assignment.assignedStudentUserId,
          });
          if (!resolutionStudentId) return null;
          return resolvedAtByPair.get(`${resolutionStudentId}:${assignment.id}`) ?? null;
        })(),
      };
    }),
  ).then((items) => {
    const listed = items.filter((item): item is NonNullable<typeof item> => item !== null);
    if (!studentFacing) return listed;
    const bySession = new Map<string | null, typeof listed>();
    for (const item of listed) {
      const key = item.sessionId;
      const group = bySession.get(key) ?? [];
      group.push(item);
      bySession.set(key, group);
    }
    return [...bySession.values()].flatMap((group) => selectStatusHomework(group));
  });
}

async function ensureDuringSessionAssignment(
  session: typeof sessionsTable.$inferSelect,
): Promise<typeof assignmentsTable.$inferSelect> {
  const rows = await db
    .select()
    .from(assignmentsTable)
    .where(
      and(
        eq(assignmentsTable.sessionId, session.id),
        eq(assignmentsTable.deliveryPhase, "during_session"),
      ),
    )
    .orderBy(asc(assignmentsTable.createdAt));
  const existing = resolveDuringSessionAssignment(rows);
  if (existing) return existing;
  const [created] = await db
    .insert(assignmentsTable)
    .values({
      courseId: session.courseId,
      sessionId: session.id,
      deliveryPhase: "during_session",
      title: `During session practice — ${session.title}`,
      subject: session.subject,
      instructions:
        "Work through these problems together with your tutor. Discuss, choose an answer, and record the outcome. This is collaborative session practice — not a timed prediction quiz.",
      status: "draft",
      timeLimitMinutes: 30,
      maxAttempts: 1,
    })
    .returning();
  await ensureHardChallengeReserve(session).catch(() => undefined);
  return created!;
}

export async function adaptiveCurriculumForSession(
  session: typeof sessionsTable.$inferSelect,
  user: AppUser,
) {
  const summaries = await listAssignmentsForUser(user, session.courseId, session.id);
  const selectedHomework = selectActivePrework(summaries);
  const subjectUserId = session.clientUserId ?? (await dataSubjectUserId(user));
  const [latestAttempt] = selectedHomework?.latestAttemptId
    ? await db
        .select()
        .from(attemptsTable)
        .where(eq(attemptsTable.id, selectedHomework.latestAttemptId))
        .limit(1)
    : [];
  const homework = selectedHomework
    ? latestAttempt
      ? homeworkWithStudentAttempt(selectedHomework, latestAttempt)
      : selectedHomework
    : null;
  const result = latestAttempt?.result as
    | { items?: AdaptiveResultItem[] }
    | null
    | undefined;
  const isStaff = user.role === "administrator" || user.role === "tutor";
  const completed = Boolean(latestAttempt?.result) &&
    (latestAttempt?.status === "submitted" || latestAttempt?.status === "expired");
  let sessionPrep: {
    mode: string;
    summary: string;
    duringAssignmentId: string | null;
    attachedQuestionCount: number;
    needsQuestions: boolean;
  } | null = null;
  const sessionStudent =
    Boolean(session.clientUserId) && subjectUserId === session.clientUserId;
  const homeworkHasResults =
    homework?.latestAttemptStatus === "submitted" ||
    homework?.latestAttemptStatus === "expired" ||
    summaries.some(
      (item) =>
        item?.deliveryPhase === "before_session" &&
        (item.latestAttemptStatus === "submitted" || item.latestAttemptStatus === "expired"),
    );
  const hardSession = (await satDifficultyForSession(session)) === "hard";
  const [storedPrep] = await db
    .select()
    .from(curriculumBlocksTable)
    .where(
      and(
        eq(curriculumBlocksTable.sessionId, session.id),
        eq(curriculumBlocksTable.kind, "adaptive_prep"),
      ),
    )
    .limit(1);
  const storedConfig =
    storedPrep?.config && typeof storedPrep.config === "object"
      ? (storedPrep.config as { mode?: string; text?: string; needsQuestions?: boolean })
      : null;
  if (!storedConfig) {
    sessionPrep = {
      mode: "not_prepared",
      summary: isStaff
        ? "This session has not been prepared yet. Use Auto-prepare to build the plan."
        : "This session has not been prepared yet.",
      duringAssignmentId: null,
      attachedQuestionCount: 0,
      needsQuestions: false,
    };
  } else if (hardSession) {
    const described = await describeHardSatSessionPrep(session);
    const storedText = storedConfig.text?.trim() ?? "";
    const summary =
      described.needsQuestions || !storedText || isStaleHardSatShortfallCopy(storedText)
        ? described.summary
        : storedText;
    sessionPrep = {
      mode: storedConfig.mode || "hard_bank",
      summary,
      duringAssignmentId: described.duringAssignmentId,
      attachedQuestionCount: described.questionCount,
      needsQuestions: described.needsQuestions,
    };
  } else if (isStaff || (sessionStudent && (completed || homeworkHasResults))) {
    const duringRows = await db
      .select()
      .from(assignmentsTable)
      .where(
        and(
          eq(assignmentsTable.sessionId, session.id),
          eq(assignmentsTable.deliveryPhase, "during_session"),
          ne(assignmentsTable.status, "archived"),
        ),
      )
      .orderBy(asc(assignmentsTable.createdAt));
    const during = resolveDuringSessionAssignment(duringRows);
    const [{ count }] = during
      ? await db
          .select({ count: sql<number>`count(*)` })
          .from(assignmentQuestionsTable)
          .where(eq(assignmentQuestionsTable.assignmentId, during.id))
      : [{ count: 0 }];
    const summary =
      !isStaff && storedConfig.text && isUnfinishedHomeworkClientCopy(storedConfig.text)
        ? "Work through the in-session set with your tutor."
        : storedConfig.text || "";
    sessionPrep = {
      mode: storedConfig.mode || "awaiting_homework",
      summary,
      duringAssignmentId: during?.id ?? null,
      attachedQuestionCount: Number(count ?? 0),
      needsQuestions: storedConfig.needsQuestions === true,
    };
  }
  if (sessionPrep && sessionPrep.mode !== "not_prepared") {
    const timed = prepCopyBeforeTheMeeting({
      mode: sessionPrep.mode,
      summary: sessionPrep.summary,
      sessionDateTime: session.dateTime,
    });
    sessionPrep = {
      ...sessionPrep,
      mode: timed.mode,
      summary: timed.summary,
    };
  }
  const rawMistakes =
    isStaff && completed
      ? (result?.items ?? [])
          .filter((item) => item.correct === false)
          .map((item) => ({
            questionId: item.questionId,
            skill: item.skill,
            prompt: item.prompt,
            finalAnswer: item.finalAnswer ?? null,
            correctAnswer: item.correctAnswer,
            reason: `The latest assessment response missed ${item.skill}.`,
          }))
      : [];
  const missingPromptIds = rawMistakes
    .filter((item) => !item.prompt?.trim())
    .map((item) => item.questionId);
  const promptRows =
    missingPromptIds.length > 0
      ? await db
          .select({ id: questionsTable.id, prompt: questionsTable.prompt })
          .from(questionsTable)
          .where(inArray(questionsTable.id, missingPromptIds))
      : [];
  const mistakes = hydrateMistakePrompts(
    rawMistakes,
    new Map(promptRows.map((row) => [row.id, row.prompt])),
  );
  const recommendationRows =
    isStaff && completed
      ? await db
          .select({
            recommendation: adaptiveRecommendationsTable,
            question: questionsTable,
          })
          .from(adaptiveRecommendationsTable)
          .leftJoin(
            questionsTable,
            eq(
              questionsTable.id,
              adaptiveRecommendationsTable.recommendedQuestionId,
            ),
          )
          .where(eq(adaptiveRecommendationsTable.sessionId, session.id))
          .orderBy(
            asc(adaptiveRecommendationsTable.position),
            asc(adaptiveRecommendationsTable.createdAt),
          )
      : [];
  const hardQuestions: ReturnType<typeof adaptiveQuestionShape>[] = [];
  if (isStaff && completed) {
    const usedQuestionIds = await usedQuestionIdsForStudent(
      session.courseId,
      subjectUserId,
    );
    const hardPool = await db
      .select()
      .from(questionsTable)
      .where(
        and(
          inArray(questionsTable.reviewStatus, ["approved", "reviewed"]),
          eq(questionsTable.sourceType, "original"),
          eq(questionsTable.difficulty, "hard"),
        ),
      );
    hardQuestions.push(
      ...dedupeListedQuestions(
        hardPool
          .filter(
            (question) =>
              subjectFamily(question.subject) === subjectFamily(session.subject) &&
              !usedQuestionIds.has(question.id),
          )
          .map((question, index) => adaptiveQuestionShape(question, index)),
      ).slice(0, 8),
    );
  }
  const blocks = await db
    .select()
    .from(curriculumBlocksTable)
    .where(
      and(
        eq(curriculumBlocksTable.sessionId, session.id),
        eq(curriculumBlocksTable.status, "published"),
      ),
    )
    .orderBy(asc(curriculumBlocksTable.position));
  const [notes] = await db
    .select({ content: sessionArtifactsTable.content })
    .from(sessionArtifactsTable)
    .where(
      and(
        eq(sessionArtifactsTable.sessionId, session.id),
        eq(sessionArtifactsTable.kind, "tutor_notes"),
      ),
    )
    .limit(1);
  return {
    sessionId: session.id,
    homework,
    mistakes,
    recommendations: recommendationRows.map(({ recommendation, question }) => ({
      id: recommendation.id,
      sourceAttemptId: recommendation.sourceAttemptId,
      sourceQuestionId: recommendation.sourceQuestionId,
      studentUserId: recommendation.studentUserId,
      skill: recommendation.skill,
      reason: recommendation.reason,
      status:
        recommendation.status === "accepted" || recommendation.status === "dismissed"
          ? recommendation.status
          : "recommended",
      position: recommendation.position,
      question:
        isStaff && question
          ? adaptiveQuestionShape(question, recommendation.position)
          : null,
    })),
    hardQuestions,
    tutorNotes: isStaff ? notes?.content ?? null : null,
    publishedBlocks: isStaff
      ? blocks
      : blocks
          .filter(
            (block) => block.visibility !== "tutor" && !isDeferredUnfinishedPrepBlock(block),
          )
          .map((block) => ({
            ...block,
            config: studentFacingJson(block.config),
          })),
    sessionPrep,
  };
}

router.get(
  "/sessions/:sessionId/adaptive-curriculum",
  async (req: AuthedRequest, res): Promise<void> => {
    const params = GetAdaptiveCurriculumParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.sessionId))
      .limit(1);
    if (!session || !(await canAccessSession(req.appUser!, session))) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.json(
      GetAdaptiveCurriculumResponse.parse(
        await adaptiveCurriculumForSession(session, req.appUser!),
      ),
    );
  },
);

router.post(
  "/sessions/:sessionId/adaptive-curriculum",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    if (!MANUAL_AUTO_PREPARE_ENABLED) {
      res.status(409).json({ error: "Auto-prepare is turned off for now." });
      return;
    }
    const params = RefreshAdaptiveCurriculumParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.sessionId))
      .limit(1);
    if (!session || !(await canAccessSession(req.appUser!, session))) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    const homeworkRows = await db
      .select()
      .from(assignmentsTable)
      .where(
        and(
          eq(assignmentsTable.sessionId, session.id),
          eq(assignmentsTable.deliveryPhase, "before_session"),
        ),
      )
      .orderBy(asc(assignmentsTable.createdAt));
    const submittedHomework =
      session.clientUserId && homeworkRows.length > 0
        ? await db
            .select({ assignmentId: attemptsTable.assignmentId })
            .from(attemptsTable)
            .where(
              and(
                eq(attemptsTable.userId, session.clientUserId),
                inArray(attemptsTable.status, ["submitted", "expired"]),
                inArray(
                  attemptsTable.assignmentId,
                  homeworkRows.map((row) => row.id),
                ),
              ),
            )
        : [];
    const homework = selectHomeworkForPracticePrep(
      homeworkRows,
      new Set(submittedHomework.map((row) => row.assignmentId)),
    );
    if (homework && submittedHomework.some((row) => row.assignmentId === homework.id)) {
      const [attempt] = await db
        .select({ id: attemptsTable.id })
        .from(attemptsTable)
        .where(
          and(
            eq(attemptsTable.assignmentId, homework.id),
            eq(attemptsTable.userId, session.clientUserId ?? ""),
            inArray(attemptsTable.status, ["submitted", "expired"]),
          ),
        )
        .orderBy(desc(attemptsTable.startedAt))
        .limit(1);
      if (attempt) await deriveAdaptiveRecommendations(attempt.id);
    }
    await withSessionPreworkLock(session.id, async () => {
      await ensureHardSatSessionSets(session, req.appUser?.id ?? null);
      await prepareSessionCurriculum(session);
    });
    res
      .status(201)
      .json(
        RefreshAdaptiveCurriculumResponse.parse(
          await adaptiveCurriculumForSession(session, req.appUser!),
        ),
      );
  },
);

router.get("/assignments", async (req: AuthedRequest, res): Promise<void> => {
  const query = ListAssignmentsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: query.error.message });
    return;
  }
  let assignments = await listAssignmentsForUser(
    req.appUser!,
    query.data.courseId,
  );
  if (query.data.status) {
    assignments = assignments.filter(
      (item): item is NonNullable<typeof item> =>
        item !== null && item.status === query.data.status,
    );
  }
  res.json(ListAssignmentsResponse.parse(assignments));
});

router.get(
  "/assignments/:assignmentId",
  async (req: AuthedRequest, res): Promise<void> => {
    const params = GetAssignmentParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [assignment] = await db
      .select()
      .from(assignmentsTable)
      .where(eq(assignmentsTable.id, params.data.assignmentId));
    if (
      !assignment ||
      !(await canAccessCourse(
        req.appUser!,
        assignment.courseId,
        assignment.subject,
      ))
      || ((req.appUser!.role === "student" || req.appUser!.role === "viewer") &&
        (assignment.status === "draft" || assignment.status === "archived"))
    ) {
      res.status(404).json({ error: "Assignment not found" });
      return;
    }
    const studentFacing =
      req.appUser!.role === "student" || req.appUser!.role === "viewer";
    if (hidesCancelledSessions(req.appUser!.role) && assignment.sessionId) {
      const [linkedSession] = await db
        .select({ bookingStatus: sessionsTable.bookingStatus })
        .from(sessionsTable)
        .where(eq(sessionsTable.id, assignment.sessionId))
        .limit(1);
      if (linkedSession && isCancelledBooking(linkedSession)) {
        res.status(404).json({ error: "Assignment not found" });
        return;
      }
    }
    const geometryTodo = assignment.title === GEOMETRY_AREA_VOLUME_FOLLOW_UP_TITLE;
    if (studentFacing && geometryTodo) {
      await ensureGeometryAreaVolumeTimeLimit(assignment.id);
      await reopenBrokenEmptyAttemptsForAssignment(assignment.id);
    }
    const loadJoinedQuestions = () =>
      db
        .select({
          assignmentQuestion: assignmentQuestionsTable,
          question: questionsTable,
        })
        .from(assignmentQuestionsTable)
        .innerJoin(
          questionsTable,
          eq(questionsTable.id, assignmentQuestionsTable.questionId),
        )
        .where(eq(assignmentQuestionsTable.assignmentId, assignment.id))
        .orderBy(asc(assignmentQuestionsTable.position));
    let joined = await loadJoinedQuestions();
    if (studentFacing && geometryTodo && joined.length === 0) {
      await ensureGeometryAreaVolumeFollowUp();
      joined = await loadJoinedQuestions();
    }
    const visibleQuestions =
      req.appUser!.role === "student" || req.appUser!.role === "viewer"
        ? joined.filter(
            ({ question }) =>
              (question.reviewStatus === "reviewed" ||
                question.reviewStatus === "approved") &&
              (isStudentUsableServedQuestion(question) ||
                isXavierAuthoredFollowUpQuestion(question) ||
                isCuratedFullLengthPracticeQuestion(question)),
          )
        : joined;
    const [latestAttempt] = await db
      .select()
      .from(attemptsTable)
      .where(
        and(
          eq(attemptsTable.assignmentId, assignment.id),
          eq(attemptsTable.userId, await dataSubjectUserId(req.appUser!)),
        ),
      )
      .orderBy(desc(attemptsTable.startedAt))
      .limit(1);
    const savedResponses = latestAttempt
      ? await db
          .select()
          .from(responsesTable)
          .where(eq(responsesTable.attemptId, latestAttempt.id))
      : [];
    const [summary] = await listAssignmentsForUser(
      req.appUser!,
      assignment.courseId,
      undefined,
      assignment.id,
    );
    if (!summary) {
      res.status(404).json({ error: "Assignment not found" });
      return;
    }
    const repairStackedMath = await michelleQuizMathRepairEnabled({
      assignmentTitle: assignment.title,
      sessionId: assignment.sessionId,
    });
    res.json(
      GetAssignmentResponse.parse({
        ...summary,
        softTimeLimit: assignment.softTimeLimit === true,
        instructions: studentFacing
          ? studentSafeAssignmentInstructions(assignment.instructions)
          : assignment.instructions,
        instructionsFootnote: assignment.instructionsFootnote ?? null,
        referenceSheet: assignment.referenceSheet ?? null,
        markForReview: assignment.markForReview === true,
        eliminateChoices: assignment.eliminateChoices === true,
        questions: visibleQuestions.map(({ assignmentQuestion, question }) =>
          assignmentQuestionShape(question, assignmentQuestion, {
            includeKeys:
              req.appUser!.role === "tutor" || req.appUser!.role === "administrator",
            repairStackedMath,
          }),
        ),
      }),
    );
  },
);

async function assignmentVisibleToStudent(
  user: AppUser,
  assignmentId: string,
): Promise<typeof assignmentsTable.$inferSelect | null> {
  const [assignment] = await db
    .select()
    .from(assignmentsTable)
    .where(eq(assignmentsTable.id, assignmentId));
  if (!assignment) return null;
  if (!(await canAccessCourse(user, assignment.courseId, assignment.subject))) return null;
  if (!isAssignmentListedForRole(user.role, assignment.status)) return null;
  if (!(await studentCanAccessListedAssignment(user, assignment))) return null;
  if (hidesCancelledSessions(user.role) && assignment.sessionId) {
    const [linkedSession] = await db
      .select({ bookingStatus: sessionsTable.bookingStatus })
      .from(sessionsTable)
      .where(eq(sessionsTable.id, assignment.sessionId))
      .limit(1);
    if (linkedSession && isCancelledBooking(linkedSession)) return null;
  }
  return assignment;
}

router.post(
  "/assignments/:assignmentId/resolution",
  async (req: AuthedRequest, res): Promise<void> => {
    if (!studentMayResolveQuizzes(req.appUser!.role)) {
      res.status(403).json({ error: "Only the student can resolve a quiz" });
      return;
    }
    const params = GetAssignmentParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const assignment = await assignmentVisibleToStudent(
      req.appUser!,
      params.data.assignmentId,
    );
    if (!assignment) {
      res.status(404).json({ error: "Assignment not found" });
      return;
    }
    const studentResolvedAt = await resolveStudentQuizRecord({
      studentUserId: req.appUser!.id,
      assignmentId: assignment.id,
    });
    res.json({ assignmentId: assignment.id, studentResolvedAt });
  },
);

router.delete(
  "/assignments/:assignmentId/resolution",
  async (req: AuthedRequest, res): Promise<void> => {
    if (!studentMayResolveQuizzes(req.appUser!.role)) {
      res.status(403).json({ error: "Only the student can resolve a quiz" });
      return;
    }
    const params = GetAssignmentParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const assignment = await assignmentVisibleToStudent(
      req.appUser!,
      params.data.assignmentId,
    );
    if (!assignment) {
      res.status(404).json({ error: "Assignment not found" });
      return;
    }
    await clearStudentQuizResolution({
      studentUserId: req.appUser!.id,
      assignmentId: assignment.id,
    });
    res.json({ assignmentId: assignment.id, studentResolvedAt: null });
  },
);

router.post(
  "/assignments/:assignmentId/attempts",
  async (req: AuthedRequest, res): Promise<void> => {
    const params = StartAttemptParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [assignment] = await db
      .select()
      .from(assignmentsTable)
      .where(eq(assignmentsTable.id, params.data.assignmentId));
    if (
      !assignment ||
      !(await canAccessCourse(
        req.appUser!,
        assignment.courseId,
        assignment.subject,
      ))
    ) {
      res.status(404).json({ error: "Assignment not found" });
      return;
    }
    if (
      (req.appUser!.role === "student" || req.appUser!.role === "viewer") &&
      !(await studentCanAccessListedAssignment(req.appUser!, assignment))
    ) {
      res.status(404).json({ error: "Assignment not found" });
      return;
    }
    if (req.appUser!.role !== "student") {
      res.status(403).json({ error: "Only students can start assignments" });
      return;
    }
    if (assignment.status !== "published") {
      res.status(409).json({ error: "This assignment is not available to start" });
      return;
    }
    const unreviewedQuestions = await db
      .select({ id: questionsTable.id, reviewStatus: questionsTable.reviewStatus })
      .from(assignmentQuestionsTable)
      .innerJoin(questionsTable, eq(questionsTable.id, assignmentQuestionsTable.questionId))
      .where(
        and(
          eq(assignmentQuestionsTable.assignmentId, assignment.id),
          sql`${questionsTable.reviewStatus} NOT IN ('reviewed', 'approved')`,
        ),
      );
    if (unreviewedQuestions.length > 0) {
      res.status(409).json({ error: "This assignment contains unpublished questions" });
      return;
    }
    if (assignment.deadline && assignment.deadline.getTime() < Date.now()) {
      res.status(409).json({ error: "Assignment deadline has passed" });
      return;
    }
    const existing = await db
      .select()
      .from(attemptsTable)
      .where(
        and(
          eq(attemptsTable.assignmentId, assignment.id),
          eq(attemptsTable.userId, req.appUser!.id),
        ),
      )
      .orderBy(desc(attemptsTable.startedAt));
    const resumable = existing.find((attempt) =>
      isResumableIncompleteAttempt({
        status: attempt.status,
        hasResult: Boolean(attempt.result),
      }),
    );
    if (resumable) {
      if (
        (resumable.status === "expired" || resumable.status === "submitted") &&
        !resumable.result
      ) {
        const reopened = await reopenBrokenEmptyAttempt(resumable.id);
        if (!reopened) {
          await db
            .update(attemptsTable)
            .set({ status: "active" })
            .where(eq(attemptsTable.id, resumable.id));
          await db.insert(timerEventsTable).values({
            attemptId: resumable.id,
            type: "started",
          });
        }
      }
      res.status(201).json(StartAttemptResponse.parse(await attemptShape(resumable.id)));
      return;
    }
    const completedCount = existing.filter((attempt) =>
      countsTowardAttemptLimit({
        status: attempt.status,
        hasResult: Boolean(attempt.result),
      }),
    ).length;
    if (completedCount >= assignment.maxAttempts) {
      res.status(409).json({ error: "Attempt limit reached" });
      return;
    }
    const [attempt] = await db.transaction(async (tx) => {
      await tx.execute(sql`select id from assignments where id = ${assignment.id} for update`);
      const [locked] = await tx
        .select({ status: assignmentsTable.status })
        .from(assignmentsTable)
        .where(eq(assignmentsTable.id, assignment.id))
        .limit(1);
      if (!locked || locked.status !== "published") return [];
      const [created] = await tx
        .insert(attemptsTable)
        .values({ assignmentId: assignment.id, userId: req.appUser!.id })
        .returning();
      await tx.insert(timerEventsTable).values({ attemptId: created!.id, type: "started" });
      return [created!];
    });
    if (!attempt) {
      res.status(409).json({ error: "This assignment is not available to start" });
      return;
    }
    res.status(201).json(StartAttemptResponse.parse(await attemptShape(attempt.id)));
  },
);

router.use("/attempts/:attemptId", invalidAttemptIdGate());

router.get("/attempts/:attemptId", async (req: AuthedRequest, res): Promise<void> => {
  const params = GetAttemptParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const access = await canAccessAttempt(req.appUser!, params.data.attemptId);
  if (!access) {
    res.status(404).json({ error: "Attempt not found" });
    return;
  }
  const attempt = await enforceTimeLimit(access.attempt.id);
  if (!attempt) {
    res.status(404).json({ error: "Attempt not found" });
    return;
  }
  if ((attempt.status === "expired" || attempt.status === "submitted") && !attempt.result) {
    const expiredResponses = await db
      .select({ finalAnswer: responsesTable.finalAnswer })
      .from(responsesTable)
      .where(eq(responsesTable.attemptId, attempt.id));
    const answeredCount = countRecordedAnswers(expiredResponses);
    if (
      attempt.status === "expired" &&
      shouldFinalizeExpiredAttempt({
        hasResult: false,
        answeredCount,
      })
    ) {
      await finalizeAttemptResult(attempt.id, "expired", { prepareCurriculum: false });
    } else {
      await reopenBrokenEmptyAttempt(attempt.id);
    }
  }
  res.json(
    GetAttemptResponse.parse(await attemptShape(attempt.id, req.appUser!.role)),
  );
});

router.get(
  "/attempts/:attemptId/result",
  async (req: AuthedRequest, res): Promise<void> => {
    const params = GetAttemptResultParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const access = await canAccessAttempt(req.appUser!, params.data.attemptId);
    if (!access) {
      res.status(404).json({ error: "Attempt result not found" });
      return;
    }
    if (access.attempt.status === "expired" && !access.attempt.result) {
      const expiredResponses = await db
        .select({ finalAnswer: responsesTable.finalAnswer })
        .from(responsesTable)
        .where(eq(responsesTable.attemptId, access.attempt.id));
      if (
        shouldFinalizeExpiredAttempt({
          hasResult: false,
          answeredCount: countRecordedAnswers(expiredResponses),
        })
      ) {
        await finalizeAttemptResult(access.attempt.id, "expired", { prepareCurriculum: false });
      }
    }
    const storedResult = await storedAttemptResult(
      params.data.attemptId,
      req.appUser!.role === "tutor" || req.appUser!.role === "administrator",
    );
    const result = storedResult
      ? {
          ...storedResult,
          studentName: studentNameForRole(req.appUser!.role, storedResult.studentName),
        }
      : storedResult;
    if (!result) {
      res.status(404).json({ error: "Attempt result not found" });
      return;
    }
    const query = req.query as { wrongAnswersOnly?: string };
    const wrongAnswersOnlyRequested =
      query.wrongAnswersOnly === "true" || query.wrongAnswersOnly === "1";
    if (wrongAnswersOnlyRequested && Array.isArray(result.items)) {
      res.json(
        GetAttemptResultResponse.parse({
          ...result,
          items: wrongAnswersOnly(
            result.items as Array<{ correct: boolean }>,
          ),
        }),
      );
      return;
    }
    res.json(GetAttemptResultResponse.parse(result));
  },
);

router.get(
  "/attempts/:attemptId/wrong-answers",
  async (req: AuthedRequest, res): Promise<void> => {
    const params = GetAttemptResultParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const access = await canAccessAttempt(req.appUser!, params.data.attemptId);
    if (!access) {
      res.status(404).json({ error: "Attempt result not found" });
      return;
    }
    const result = await storedAttemptResult(
      params.data.attemptId,
      req.appUser!.role === "tutor" || req.appUser!.role === "administrator",
    );
    if (!result) {
      res.status(404).json({ error: "Attempt result not found" });
      return;
    }
    const items = Array.isArray(result.items)
      ? wrongAnswersOnly(result.items as Array<{ correct: boolean }>)
      : [];
    res.json({
      attemptId: params.data.attemptId,
      assignmentId: result.assignmentId,
      assignmentTitle: result.assignmentTitle,
      sessionId: result.sessionId ?? null,
      totalCount: typeof result.totalCount === "number" ? result.totalCount : items.length,
      wrongCount: items.length,
      items,
    });
  },
);

router.put(
  "/attempts/:attemptId/responses",
  async (req: AuthedRequest, res): Promise<void> => {
    const params = SaveAttemptResponseParams.safeParse(req.params);
    const body = SaveAttemptResponseBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const [record] = await db
      .select({
        attempt: attemptsTable,
        deliveryPhase: assignmentsTable.deliveryPhase,
        assignmentTitle: assignmentsTable.title,
        sessionId: assignmentsTable.sessionId,
      })
      .from(attemptsTable)
      .innerJoin(assignmentsTable, eq(assignmentsTable.id, attemptsTable.assignmentId))
      .where(eq(attemptsTable.id, params.data.attemptId));
    const attempt = record?.attempt;
    if (!attempt || attempt.userId !== req.appUser!.id) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    const limited = await enforceTimeLimit(attempt.id);
    if (limited?.status === "expired") {
      res.status(409).json({ error: "Time limit reached" });
      return;
    }
    const [belongsToAssignment] = await db
      .select({
        id: assignmentQuestionsTable.id,
        correctAnswer: questionsTable.correctAnswer,
        explanation: questionsTable.explanation,
        tags: questionsTable.tags,
      })
      .from(assignmentQuestionsTable)
      .innerJoin(questionsTable, eq(questionsTable.id, assignmentQuestionsTable.questionId))
      .where(
        and(
          eq(assignmentQuestionsTable.assignmentId, attempt.assignmentId),
          eq(assignmentQuestionsTable.questionId, body.data.questionId),
        ),
      );
    if (!belongsToAssignment) {
      res.status(400).json({ error: "Question is not part of this assignment" });
      return;
    }
    if (limited?.status !== "active") {
      res.status(409).json({ error: "Responses can only be saved while active" });
      return;
    }
    const [existing] = await db
      .select()
      .from(responsesTable)
      .where(
        and(
          eq(responsesTable.attemptId, attempt.id),
          eq(responsesTable.questionId, body.data.questionId),
        ),
      );
    if (
      existing?.predictionLocked &&
      body.data.prediction !== undefined &&
      body.data.prediction !== existing.prediction
    ) {
      res.status(409).json({ error: "Prediction is locked" });
      return;
    }
    const [stillActive] = await db
      .select({ status: attemptsTable.status })
      .from(attemptsTable)
      .where(eq(attemptsTable.id, attempt.id));
    if (stillActive?.status !== "active") {
      res.status(409).json({ error: "Responses can only be saved while active" });
      return;
    }
    const alreadyRevealed = isResponseRevealed(existing?.correct);
    const nextFinalAnswer = lockedFinalAnswerAfterReveal({
      alreadyRevealed,
      existingAnswer: existing?.finalAnswer,
      incomingAnswer: body.data.finalAnswer ?? null,
    });
    const checkRejected = checkAnswerRejectedReason({
      deliveryPhase: record.deliveryPhase,
      checkAnswer: body.data.checkAnswer,
      finalAnswer: nextFinalAnswer,
    });
    if (checkRejected) {
      res.status(409).json({ error: checkRejected });
      return;
    }
    const shouldReveal = Boolean(body.data.checkAnswer) || alreadyRevealed;
    const gradedCorrect = shouldReveal
      ? alreadyRevealed
        ? existing!.correct
        : gradeInSessionAnswer({
            studentAnswer: nextFinalAnswer,
            correctAnswer: belongsToAssignment.correctAnswer,
          })
      : existing?.correct ?? null;
    const values = {
      attemptId: attempt.id,
      questionId: body.data.questionId,
      prediction: body.data.prediction ?? existing?.prediction ?? null,
      predictionLocked:
        existing?.predictionLocked || body.data.lockPrediction === true,
      finalAnswer: nextFinalAnswer,
      flagged: body.data.flagged ?? existing?.flagged ?? false,
      eliminatedChoiceIds:
        body.data.eliminatedChoiceIds === undefined
          ? normalizeEliminatedChoiceIds(existing?.eliminatedChoiceIds)
          : normalizeEliminatedChoiceIds(body.data.eliminatedChoiceIds),
      timeSpentSeconds:
        body.data.timeSpentSeconds ?? existing?.timeSpentSeconds ?? 0,
      correct: gradedCorrect,
      savedAt: new Date(),
    };
    const [saved] = await db
      .insert(responsesTable)
      .values(values)
      .onConflictDoUpdate({
        target: [responsesTable.attemptId, responsesTable.questionId],
        set: values,
      })
      .returning();
    await persistCurrentQuestionIndex(attempt.id, body.data.currentQuestionIndex);
    const repairStackedMath = await michelleQuizMathRepairEnabled({
      assignmentTitle: record.assignmentTitle,
      sessionId: record.sessionId,
    });
    res.json(
      SaveAttemptResponseResponse.parse(
        attemptResponseFeedbackShape({
          questionId: saved.questionId,
          prediction: saved.prediction,
          predictionLocked: saved.predictionLocked,
          finalAnswer: saved.finalAnswer,
          flagged: saved.flagged,
          eliminatedChoiceIds: normalizeEliminatedChoiceIds(saved.eliminatedChoiceIds),
          savedAt: saved.savedAt,
          feedback: studentVisibleQuestionFeedback({
            deliveryPhase: record.deliveryPhase,
            revealed: isResponseRevealed(saved.correct),
            storedCorrect: saved.correct,
            studentAnswer: saved.finalAnswer,
            correctAnswer: belongsToAssignment.correctAnswer,
            explanation: repairMichelleQuizMathText(
              belongsToAssignment.explanation,
              repairStackedMath,
              "explanation",
              bankSourceKeyFromTags(belongsToAssignment.tags),
            ),
          }),
        }),
      ),
    );
  },
);

router.post(
  "/attempts/:attemptId/pause",
  async (req: AuthedRequest, res): Promise<void> => {
    const params = PauseAttemptParams.safeParse(req.params);
    const body = PauseAttemptBody.safeParse(req.body ?? {});
    if (!params.success || !body.success) {
      res.status(400).json({ error: (params.success ? body.error : params.error).message });
      return;
    }
    const [attempt] = await db
      .select()
      .from(attemptsTable)
      .where(eq(attemptsTable.id, params.data.attemptId));
    if (!attempt || attempt.userId !== req.appUser!.id) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    if (attempt.status === "submitted") {
      res.status(409).json({ error: "Attempt is not active" });
      return;
    }
    const limited = await enforceTimeLimit(attempt.id);
    if (limited?.status === "expired") {
      res.status(409).json({ error: "Time limit reached" });
      return;
    }
    if (!limited || (limited.status !== "active" && limited.status !== "paused")) {
      res.status(409).json({ error: "Attempt is not active" });
      return;
    }
    const [openAttempt] = await db
      .select()
      .from(attemptsTable)
      .where(eq(attemptsTable.id, attempt.id));
    if (!openAttempt || (openAttempt.status !== "active" && openAttempt.status !== "paused")) {
      res.status(409).json({ error: "Attempt is not active" });
      return;
    }
    const progress = body.data;
    const drafted = progress.responses ?? [];
    if (drafted.length > 0) {
      const membership = await db
        .select({ questionId: assignmentQuestionsTable.questionId })
        .from(assignmentQuestionsTable)
        .where(eq(assignmentQuestionsTable.assignmentId, attempt.assignmentId));
      const allowed = new Set(membership.map((row) => row.questionId));
      if (drafted.some((response) => !allowed.has(response.questionId))) {
        res.status(400).json({ error: "Question is not part of this assignment" });
        return;
      }
      for (const response of drafted) {
        const [existing] = await db
          .select()
          .from(responsesTable)
          .where(
            and(
              eq(responsesTable.attemptId, attempt.id),
              eq(responsesTable.questionId, response.questionId),
            ),
          );
        const nextFinalAnswer = lockedFinalAnswerAfterReveal({
          alreadyRevealed: isResponseRevealed(existing?.correct),
          existingAnswer: existing?.finalAnswer,
          incomingAnswer: response.finalAnswer ?? null,
        });
        const values = {
          attemptId: attempt.id,
          questionId: response.questionId,
          prediction: existing?.prediction ?? null,
          predictionLocked: existing?.predictionLocked ?? false,
          finalAnswer: nextFinalAnswer,
          flagged: response.flagged ?? existing?.flagged ?? false,
          eliminatedChoiceIds:
            response.eliminatedChoiceIds === undefined
              ? normalizeEliminatedChoiceIds(existing?.eliminatedChoiceIds)
              : normalizeEliminatedChoiceIds(response.eliminatedChoiceIds),
          timeSpentSeconds: existing?.timeSpentSeconds ?? 0,
          correct: existing?.correct ?? null,
          savedAt: new Date(),
        };
        await db
          .insert(responsesTable)
          .values(values)
          .onConflictDoUpdate({
            target: [responsesTable.attemptId, responsesTable.questionId],
            set: values,
          });
      }
    }
    const [stillOpen] = await db
      .select({ status: attemptsTable.status })
      .from(attemptsTable)
      .where(eq(attemptsTable.id, attempt.id));
    if (stillOpen?.status !== "active" && stillOpen?.status !== "paused") {
      res.status(409).json({ error: "Attempt is not active" });
      return;
    }
    const nextIndex = normalizeQuestionIndex(
      progress.currentQuestionIndex ?? openAttempt.currentQuestionIndex,
    );
    if (stillOpen.status === "active") {
      await db
        .update(attemptsTable)
        .set({ status: "paused", currentQuestionIndex: nextIndex })
        .where(eq(attemptsTable.id, attempt.id));
      await db.insert(timerEventsTable).values({ attemptId: attempt.id, type: "paused" });
    } else {
      // A second pause, including a tab-close beacon after the button pause,
      // stores the latest answers without adding another timer interval.
      await db
        .update(attemptsTable)
        .set({ currentQuestionIndex: nextIndex })
        .where(eq(attemptsTable.id, attempt.id));
    }
    res.json(PauseAttemptResponse.parse(await attemptShape(attempt.id)));
  },
);

router.post(
  "/attempts/:attemptId/question-reports",
  async (req: AuthedRequest, res): Promise<void> => {
    const attemptId = String(req.params.attemptId ?? "");
    const questionId = String((req.body as { questionId?: unknown })?.questionId ?? "");
    const reason = String((req.body as { reason?: unknown })?.reason ?? "");
    const note = (req.body as { note?: unknown })?.note;
    if (!attemptId || !questionId) {
      res.status(400).json({ error: "Question report needs an attempt and question." });
      return;
    }
    if (!isQuestionReportReason(reason)) {
      res.status(400).json({ error: "Choose whether the question is incorrect, a bug, or something else." });
      return;
    }
    if (req.appUser!.role !== "student") {
      res.status(403).json({ error: "Only students can report a question." });
      return;
    }
    try {
      const created = await createQuestionReport({
        attemptId,
        questionId,
        studentUserId: req.appUser!.id,
        reason,
        note: typeof note === "string" ? note : null,
      });
      res.status(201).json({
        id: created.report.id,
        attemptId: created.report.attemptId,
        assignmentId: created.report.assignmentId,
        questionId: created.report.questionId,
        questionIndex: created.report.questionIndex,
        reason: created.report.reason,
        note: created.report.note,
        stemSnippet: created.report.stemSnippet,
        status: created.report.status,
        createdAt: created.report.createdAt,
        emailDelivery: created.emailDelivery,
      });
    } catch (error) {
      const status = (error as { status?: number }).status ?? 500;
      res.status(status).json({
        error: error instanceof Error ? error.message : "Could not report this question.",
      });
    }
  },
);

router.post(
  "/attempts/:attemptId/resume",
  async (req: AuthedRequest, res): Promise<void> => {
    const params = ResumeAttemptParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [attempt] = await db
      .select()
      .from(attemptsTable)
      .where(eq(attemptsTable.id, params.data.attemptId));
    if (!attempt || attempt.userId !== req.appUser!.id) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    const limited = await enforceTimeLimit(attempt.id);
    if (limited?.status === "expired") {
      res.status(409).json({ error: "Time limit reached" });
      return;
    }
    if (limited?.status === "active") {
      res.json(ResumeAttemptResponse.parse(await attemptShape(attempt.id)));
      return;
    }
    if (limited?.status !== "paused") {
      res.status(409).json({ error: "Attempt is not paused" });
      return;
    }
    await db
      .update(attemptsTable)
      .set({ status: "active" })
      .where(eq(attemptsTable.id, attempt.id));
    await db
      .insert(timerEventsTable)
      .values({ attemptId: attempt.id, type: "resumed" });
    res.json(ResumeAttemptResponse.parse(await attemptShape(attempt.id)));
  },
);

router.post(
  "/attempts/:attemptId/submit",
  async (req: AuthedRequest, res): Promise<void> => {
    const params = SubmitAttemptParams.safeParse(req.params);
    const body = SubmitAttemptBody.safeParse(req.body);
    if (!params.success || !body.success || !body.data.confirm) {
      res.status(400).json({ error: "Submission confirmation is required" });
      return;
    }
    const [attempt] = await db
      .select()
      .from(attemptsTable)
      .where(eq(attemptsTable.id, params.data.attemptId));
    if (!attempt || attempt.userId !== req.appUser!.id) {
      res.status(409).json({ error: "Attempt cannot be submitted" });
      return;
    }
    if (attempt.status === "submitted" || (attempt.id === OCT23_IN_SESSION_ATTEMPT_ID && attempt.result)) {
      const stored = await storedAttemptResult(attempt.id);
      if (stored) {
        res.json(SubmitAttemptResponse.parse(stored));
      } else {
        res.status(409).json({ error: "Attempt result is unavailable" });
      }
      return;
    }
    const currentAttempt = await enforceTimeLimit(attempt.id);
    if (!currentAttempt) {
      res.status(409).json({ error: "Attempt cannot be submitted" });
      return;
    }
    const submittedResponses = await db
      .select()
      .from(responsesTable)
      .where(eq(responsesTable.attemptId, attempt.id));
    const answeredCount = countRecordedAnswers(submittedResponses);
    const emptyError = emptyAttemptSubmitError(answeredCount);
    if (emptyError) {
      res.status(409).json({ error: emptyError });
      return;
    }
    // An expired or retried attempt can reach here with a result already saved.
    // Alert only on the first successful finalize so the tutor gets one email.
    const hadResult = Boolean(attempt.result);
    const resultStatus = currentAttempt.status === "expired" ? "expired" : "submitted";
    const result = await finalizeAttemptResult(attempt.id, resultStatus, { prepareCurriculum: true });
    if (!result) {
      res.status(409).json({ error: "Attempt result could not be created" });
      return;
    }
    if (!hadResult) {
      try {
        await alertOnQuizSubmission(result);
      } catch (error) {
        req.log?.error({ err: error, attemptId: result.attemptId }, "quiz submission alert failed");
      }
    }
    res.json(SubmitAttemptResponse.parse(result));
  },
);

router.get(
  "/review-submissions",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const courseIds = await visibleCourseIds(req.appUser!);
    const rows =
      courseIds.length === 0
        ? []
        : await db
            .select({
              attempt: attemptsTable,
              assignment: assignmentsTable,
              student: usersTable,
              session: sessionsTable,
            })
            .from(attemptsTable)
            .innerJoin(assignmentsTable, eq(assignmentsTable.id, attemptsTable.assignmentId))
            .innerJoin(usersTable, eq(usersTable.id, attemptsTable.userId))
            .leftJoin(sessionsTable, eq(sessionsTable.id, assignmentsTable.sessionId))
            .where(
              and(
                inArray(assignmentsTable.courseId, courseIds),
                inArray(attemptsTable.status, ["submitted", "expired"]),
                isNotNull(attemptsTable.result),
                isNotNull(attemptsTable.submittedAt),
              ),
            )
            .orderBy(desc(attemptsTable.submittedAt));
    const visibleRows = (
      await Promise.all(
        rows.map(async (row) =>
          (await canReviewStudentAssignment(req.appUser!, row.assignment, row.student.id))
            ? row
            : null,
        ),
      )
    ).filter((row): row is (typeof rows)[number] => Boolean(row));
    res.json(
      ListReviewSubmissionsResponse.parse(
        visibleRows
          .filter((row) => Boolean(row.attempt.submittedAt))
          .map(({ attempt, assignment, student, session }) => ({
            attemptId: attempt.id,
            assignmentId: assignment.id,
            assignmentTitle: assignment.title,
            studentUserId: student.id,
            studentName: studentNameForRole(req.appUser!.role, student.displayName),
            sessionId: session?.id ?? null,
            sessionDateTime: session?.dateTime ?? null,
            status: attempt.status,
            score: attempt.score ?? 0,
            submittedAt: attempt.submittedAt!,
            reviewStatus: attempt.reviewStatus,
            mistakeCount: Array.isArray(
              (attempt.result as Record<string, unknown> | null)?.items,
            )
              ? (
                  attempt.result as {
                    items: Array<{ correct: boolean }>;
                  }
                ).items.filter((item) => !item.correct).length
              : 0,
            tutorNotes: attempt.tutorNotes,
          })),
      ),
    );
  },
);

router.patch(
  "/attempts/:attemptId/review",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAttemptReviewParams.safeParse(req.params);
    const body = UpdateAttemptReviewBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid review update" });
      return;
    }
    const access = await canAccessAttempt(req.appUser!, params.data.attemptId);
    if (!access) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    const [attempt] = await db
      .select()
      .from(attemptsTable)
      .where(eq(attemptsTable.id, params.data.attemptId))
      .limit(1);
    if (!attempt?.result) {
      res.status(404).json({ error: "Attempt result not found" });
      return;
    }
    const [updated] = await db
      .update(attemptsTable)
      .set({
        reviewStatus: body.data.reviewStatus ?? attempt.reviewStatus,
        tutorNotes:
          body.data.tutorNotes !== undefined
            ? body.data.tutorNotes
            : attempt.tutorNotes,
      })
      .where(eq(attemptsTable.id, attempt.id))
      .returning();
    const reviewed = await storedAttemptResult(updated!.id, true);
    res.json(
      UpdateAttemptReviewResponse.parse(
        reviewed
          ? {
              ...reviewed,
              studentName: studentNameForRole(req.appUser!.role, reviewed.studentName),
            }
          : reviewed,
      ),
    );
  },
);

router.post(
  "/sessions/:sessionId/blocks",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = CreateCurriculumBlockParams.safeParse(req.params);
    const body = CreateCurriculumBlockBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.sessionId));
    if (!session || !(await canAccessSession(req.appUser!, session))) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    const [created] = await db
      .insert(curriculumBlocksTable)
      .values({
        sessionId: params.data.sessionId,
        kind: body.data.kind,
        position: body.data.position ?? 0,
        visibility: body.data.visibility,
        status: "draft",
        config: body.data.config,
      })
      .returning();
    res.status(201).json(CreateCurriculumBlockResponse.parse(created));
  },
);

router.post(
  "/sessions/:sessionId/library-assets",
  ensureRole(["administrator"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = AttachSessionLibraryAssetParams.safeParse(req.params);
    const body = AttachSessionLibraryAssetBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid library attachment." });
      return;
    }
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.sessionId));
    if (!session || !(await canAccessSession(req.appUser!, session))) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    const [asset] = await db
      .select()
      .from(curriculumLibraryAssetsTable)
      .where(eq(curriculumLibraryAssetsTable.id, body.data.libraryAssetId))
      .limit(1);
    if (!asset) {
      res.status(404).json({ error: "Library asset not found" });
      return;
    }
    const [existing] = await db
      .select()
      .from(curriculumBlocksTable)
      .where(
        and(
          eq(curriculumBlocksTable.sessionId, session.id),
          eq(curriculumBlocksTable.libraryAssetId, asset.id),
        ),
      )
      .limit(1);
    if (existing) {
      res.status(201).json(AttachSessionLibraryAssetResponse.parse(existing));
      return;
    }
    const [positionRow] = await db
      .select({
        position: sql<number>`coalesce(max(${curriculumBlocksTable.position}), -1)`,
      })
      .from(curriculumBlocksTable)
      .where(eq(curriculumBlocksTable.sessionId, session.id));
    const [created] = await db
      .insert(curriculumBlocksTable)
      .values({
        sessionId: session.id,
        libraryAssetId: asset.id,
        kind: libraryAssetBlockKind(asset),
        position: Number(positionRow?.position ?? -1) + 1,
        visibility: "both",
        status: "published",
        config: libraryAssetToBlockConfig(asset),
      })
      .returning();
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "curriculum_library_asset.attached",
      entityType: "curriculum_block",
      entityId: created!.id,
      metadata: {
        sessionId: session.id,
        libraryAssetId: asset.id,
        title: asset.title,
      },
    });
    res.status(201).json(AttachSessionLibraryAssetResponse.parse(created!));
  },
);

router.patch(
  "/blocks/:blockId",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateCurriculumBlockParams.safeParse(req.params);
    const body = UpdateCurriculumBlockBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const [visibleBlock] = await db
      .select({
        id: curriculumBlocksTable.id,
        session: sessionsTable,
      })
      .from(curriculumBlocksTable)
      .innerJoin(
        sessionsTable,
        eq(sessionsTable.id, curriculumBlocksTable.sessionId),
      )
      .where(eq(curriculumBlocksTable.id, params.data.blockId));
    if (!visibleBlock || !(await canAccessSession(req.appUser!, visibleBlock.session))) {
      res.status(404).json({ error: "Block not found" });
      return;
    }
    const [updated] = await db
      .update(curriculumBlocksTable)
      .set({ ...body.data, updatedAt: new Date() })
      .where(eq(curriculumBlocksTable.id, params.data.blockId))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "Block not found" });
      return;
    }
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "curriculum_block.updated",
      entityType: "curriculum_block",
      entityId: updated.id,
      metadata: { status: updated.status },
    });
    res.json(UpdateCurriculumBlockResponse.parse(updated));
  },
);

function contentSourceShape(source: typeof contentSourcesTable.$inferSelect) {
  return {
    id: source.id,
    courseId: source.courseId,
    subject: source.subject,
    title: source.title,
    sourceKind: source.sourceKind,
    sourceUrl: source.sourceUrl,
    originalFilename: source.originalFilename,
    authorizationNote: source.authorizationNote,
    provenance: source.provenance,
    status: source.status,
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
  };
}

function questionBankShape(question: typeof questionsTable.$inferSelect) {
  return {
    id: question.id,
    subject: question.subject,
    domain: question.domain,
    skill: question.skill,
    questionType: question.questionType,
    difficulty: assignmentDifficulty(question.difficulty),
    stimulus: question.stimulus,
    prompt: question.prompt,
    choices: question.choices,
    correctAnswer: question.correctAnswer,
    explanation: question.explanation,
    sourceType: question.sourceType,
    sourceId: question.sourceId,
    reviewStatus: question.reviewStatus,
    tags: question.tags,
    generationMethod: question.generationMethod,
    rejectionReason: question.rejectionReason,
    reviewedAt: question.reviewedAt,
    createdAt: question.createdAt,
  };
}

router.get(
  "/content-sources",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const query = ListContentSourcesQueryParams.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: query.error.message });
      return;
    }
    if (!(await canAccessCourse(req.appUser!, query.data.courseId))) {
      res.status(404).json({ error: "Course not found" });
      return;
    }
    const sources = await db
      .select()
      .from(contentSourcesTable)
      .where(eq(contentSourcesTable.courseId, query.data.courseId))
      .orderBy(desc(contentSourcesTable.createdAt));
    const visibleSources = (
      await Promise.all(
        sources.map(async (source) =>
          req.appUser!.role === "administrator" ||
          (await canAccessCourse(
            req.appUser!,
            source.courseId,
            source.subject,
          ))
            ? source
            : null,
        ),
      )
    ).filter(
      (source): source is (typeof sources)[number] => Boolean(source),
    );
    res.json(ListContentSourcesResponse.parse(visibleSources.map(contentSourceShape)));
  },
);

router.post(
  "/content-sources",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const body = CreateContentSourceBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const subject =
      req.appUser!.role === "tutor"
        ? await courseSubjectForUser(req.appUser!, body.data.courseId)
        : "all";
    if (
      !(await canAccessCourse(
        req.appUser!,
        body.data.courseId,
        subject || undefined,
      ))
    ) {
      res.status(404).json({ error: "Course not found" });
      return;
    }
    const extractedText = validateExtractedSourceText(body.data.extractedText);
    if (!extractedText.ok) {
      res.status(400).json({ error: extractedText.error });
      return;
    }
    const [source] = await db
      .insert(contentSourcesTable)
      .values({
        courseId: body.data.courseId,
        importedBy: req.appUser!.id,
        subject: subject || "all",
        title: body.data.title.trim(),
        sourceKind: body.data.sourceKind,
        sourceUrl: body.data.sourceUrl ?? null,
        originalFilename: body.data.originalFilename ?? null,
        authorizationNote: body.data.authorizationNote.trim(),
        extractedText: extractedText.text,
        provenance: {
          ...(body.data.provenance ?? {}),
          importedAt: new Date().toISOString(),
          importedByRole: req.appUser!.role,
        },
      })
      .returning();
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "content_source.imported",
      entityType: "content_source",
      entityId: source!.id,
      metadata: {
        courseId: source!.courseId,
        sourceKind: source!.sourceKind,
      },
    });
    res
      .status(201)
      .json(CreateContentSourceResponse.parse(contentSourceShape(source!)));
  },
);

router.post(
  "/content-sources/:sourceId/generate",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = GeneratePracticeQuestionsParams.safeParse(req.params);
    const body = GeneratePracticeQuestionsBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const [record] = await db
      .select({ source: contentSourcesTable, course: coursesTable })
      .from(contentSourcesTable)
      .innerJoin(coursesTable, eq(coursesTable.id, contentSourcesTable.courseId))
      .where(eq(contentSourcesTable.id, params.data.sourceId));
    if (
      !record ||
      !(await canAccessCourse(
        req.appUser!,
        record.source.courseId,
        record.source.subject,
      ))
    ) {
      res.status(404).json({ error: "Content source not found" });
      return;
    }

    const extractedText = validateExtractedSourceText(record.source.extractedText);
    if (!extractedText.ok) {
      res.status(400).json({ error: extractedText.error });
      return;
    }

    // Extract concepts, never sentences or answer keys. Drafts fill hard-coded
    // templates so the source informs practice without being reproduced.
    const focus = body.data.focus.trim().replace(/\s+/g, " ");
    const count = body.data.count ?? 3;
    const concepts = conceptsForTemplateDrafts(extractedText.text, focus);
    const templates = [
      {
        prompt: (primary: string, secondary: string) =>
          `Which plan best helps the student explain the relationship between ${primary} and ${secondary}?`,
        choices: [
          "State a specific relationship and test it against a new example.",
          "List both terms without explaining how they connect.",
          "Replace both terms with a broader unsupported claim.",
          "Ignore the relationship and summarize an unrelated detail.",
        ],
        correctAnswer: "a",
        explanation:
          "A specific relationship tested with a new example demonstrates transferable understanding without copying the source.",
      },
      {
        prompt: (primary: string, secondary: string) =>
          `A student is comparing ${primary} and ${secondary}. Which revision produces the clearest evidence-based distinction?`,
        choices: [
          "Treat the two concepts as identical without support.",
          "Name a relevant difference and explain why it matters in a new case.",
          "Choose whichever concept appears first.",
          "Add a conclusion that neither concept supports.",
        ],
        correctAnswer: "b",
        explanation:
          "Naming and applying a relevant distinction shows accurate analysis while keeping the example original.",
      },
      {
        prompt: (primary: string, secondary: string) =>
          `Which question would best check whether a learner can transfer ideas about ${primary} and ${secondary} to unfamiliar material?`,
        choices: [
          "Can the learner repeat a sentence from the source?",
          "Can the learner identify which word appeared more often?",
          "Can the learner apply the relationship to a new scenario and justify it?",
          "Can the learner recall the source title?",
        ],
        correctAnswer: "c",
        explanation:
          "Transfer requires applying the underlying relationship to a new context and supporting the choice.",
      },
      {
        prompt: (primary: string, secondary: string) =>
          `Which response best synthesizes the lesson's treatment of ${primary} and ${secondary}?`,
        choices: [
          "A copied sentence with no interpretation.",
          "A claim based only on personal preference.",
          "A summary of one term that omits the other.",
          "An original claim that connects both concepts and stays within the available support.",
        ],
        correctAnswer: "d",
        explanation:
          "A synthesis must connect both concepts in an original, supportable claim.",
      },
    ];
    const created = await db
      .insert(questionsTable)
      .values(
        Array.from({ length: count }, (_, index) => {
          const primary = concepts[(index * 2) % concepts.length]!;
          const secondary = concepts[(index * 2 + 1) % concepts.length]!;
          const template = templates[index % templates.length]!;
          return {
            subject: record.source.subject === "all"
              ? record.course.subject
              : record.source.subject,
            domain: "Source-guided practice",
            skill: focus,
            questionType: "multiple_choice",
            difficulty: body.data.difficulty ?? "medium",
            stimulus:
              `In a new learning scenario, a student must connect the concepts of ${primary} and ${secondary} without relying on memorized wording.`,
            prompt: template.prompt(primary, secondary),
            choices: template.choices.map((text, choiceIndex) => ({
              id: String.fromCharCode(97 + choiceIndex),
              label: String.fromCharCode(65 + choiceIndex),
              text,
            })),
            correctAnswer: template.correctAnswer,
            explanation: template.explanation,
            sourceType: "authorized-source-derived",
            sourceId: record.source.id,
            reviewStatus: "draft",
            tags: [focus.toLowerCase(), primary, secondary],
            generationMethod: "source-aware-generator",
          };
        }),
      )
      .returning();
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "practice_questions.generated",
      entityType: "content_source",
      entityId: record.source.id,
      metadata: { count: created.length, reviewStatus: "draft" },
    });
    res
      .status(201)
      .json(
        GeneratePracticeQuestionsResponse.parse(created.map(questionBankShape)),
      );
  },
);

router.get(
  "/question-generation",
  ensureRole(["administrator", "tutor"]),
  async (_req: AuthedRequest, res): Promise<void> => {
    res.json(questionGenerationStatus());
  },
);

router.post(
  "/assignments/:assignmentId/generate-questions",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const assignmentId =
      typeof req.params.assignmentId === "string" ? req.params.assignmentId : "";
    const body = (req.body ?? {}) as Record<string, unknown>;
    const count = Math.max(1, Math.min(Number(body.count) || 3, 10));
    const sourceText = typeof body.sourceText === "string" ? body.sourceText : "";
    const skill = typeof body.skill === "string" ? body.skill.trim() : "";
    const difficulty =
      body.difficulty === "easy" || body.difficulty === "hard" ? body.difficulty : "medium";
    const [assignment] = await db
      .select()
      .from(assignmentsTable)
      .where(eq(assignmentsTable.id, assignmentId))
      .limit(1);
    if (!assignment || !(await canAccessCourse(req.appUser!, assignment.courseId, assignment.subject))) {
      res.status(404).json({ error: "Quiz not found" });
      return;
    }
    try {
      const generated = await generateQuestionsWithProvider({
        subject: assignment.subject,
        count,
        sourceText,
        skill: skill || assignment.subject,
        difficulty,
      });
      const extracted = validateExtractedSourceText(
        sourceText.trim() ||
          `${assignment.title} ${assignment.subject} ${skill || "practice"} question generation notes for this quiz.`.repeat(2),
      );
      const [source] = await db
        .insert(contentSourcesTable)
        .values({
          courseId: assignment.courseId,
          importedBy: req.appUser!.id,
          subject: assignment.subject,
          title: `Generated for ${assignment.title}`.slice(0, 200),
          sourceKind: "text",
          authorizationNote: "Generated for the open quiz by an administrator or tutor.",
          extractedText: extracted.ok ? extracted.text : `${assignment.title} ${assignment.subject} practice notes for generated questions.`.repeat(2),
          provenance: { origin: "quiz-generate", assignmentId: assignment.id },
        })
        .returning();
      const created = await db
        .insert(questionsTable)
        .values(
          generated.map((question) => ({
            subject: assignment.subject,
            domain: question.domain,
            skill: question.skill,
            questionType: "multiple_choice",
            difficulty: question.difficulty,
            prompt: question.prompt,
            choices: question.choices,
            correctAnswer: question.correctAnswer,
            explanation: question.explanation,
            sourceType: "authorized-source-derived",
            sourceId: source!.id,
            reviewStatus: "approved",
            tags: [question.skill.toLowerCase()],
            generationMethod: "openai",
            reviewedBy: req.appUser!.id,
            reviewedAt: new Date(),
          })),
        )
        .returning();
      const [{ count: existingCount }] = await db
        .select({ count: sql<number>`count(*)` })
        .from(assignmentQuestionsTable)
        .where(eq(assignmentQuestionsTable.assignmentId, assignment.id));
      await db.insert(assignmentQuestionsTable).values(
        created.map((question, index) => ({
          assignmentId: assignment.id,
          questionId: question.id,
          position: Number(existingCount) + index,
          predictionFirst: false,
        })),
      );
      await db.insert(auditLogsTable).values({
        actorUserId: req.appUser!.id,
        action: "practice_questions.generated_for_quiz",
        entityType: "assignment",
        entityId: assignment.id,
        metadata: { count: created.length, provider: "openai" },
      });
      res.status(201).json({
        status: questionGenerationStatus(),
        questions: created.map(questionBankShape),
      });
    } catch (error) {
      if (error instanceof QuestionGenerationError) {
        res.status(error.status).json({
          error: error.message,
          code: error.code,
          ...error.statusPayload,
        });
        return;
      }
      throw error;
    }
  },
);

router.get(
  "/question-bank",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const query = ListQuestionBankQueryParams.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: query.error.message });
      return;
    }
    if (!(await canAccessCourse(req.appUser!, query.data.courseId))) {
      res.status(404).json({ error: "Course not found" });
      return;
    }
    const [course] = await db
      .select({ subject: coursesTable.subject })
      .from(coursesTable)
      .where(eq(coursesTable.id, query.data.courseId))
      .limit(1);
    const conditions = [eq(contentSourcesTable.courseId, query.data.courseId)];
    if (query.data.reviewStatus) {
      conditions.push(eq(questionsTable.reviewStatus, query.data.reviewStatus));
    }
    const rows = await db
      .select({ question: questionsTable })
      .from(questionsTable)
      .innerJoin(
        contentSourcesTable,
        eq(contentSourcesTable.id, questionsTable.sourceId),
      )
      .where(and(...conditions))
      .orderBy(desc(questionsTable.createdAt));
    const visibleRows = (
      await Promise.all(
        rows.map(async ({ question }) =>
          (await canAccessCourse(
            req.appUser!,
            query.data.courseId,
            question.subject,
          ))
            ? question
            : null,
        ),
      )
    ).filter((question): question is (typeof rows)[number]["question"] =>
      Boolean(question),
    );
    const originalQuestions = course
      ? await db
          .select()
          .from(questionsTable)
          .where(
            and(
              isNull(questionsTable.sourceId),
              eq(questionsTable.reviewStatus, query.data.reviewStatus ?? "approved"),
            ),
          )
          .then((items) =>
            items.filter(
              (question) =>
                subjectFamily(question.subject) === subjectFamily(course.subject),
            ),
          )
      : [];
    const questionIds = new Set(visibleRows.map((question) => question.id));
    res.json(
      ListQuestionBankResponse.parse(
        [...visibleRows, ...originalQuestions.filter((question) => !questionIds.has(question.id))]
          .map(questionBankShape),
      ),
    );
  },
);

router.patch(
  "/question-bank/:questionId",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateQuestionBankItemParams.safeParse(req.params);
    const body = UpdateQuestionBankItemBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const [visibleQuestion] = await db
      .select({ question: questionsTable })
      .from(questionsTable)
      .where(eq(questionsTable.id, params.data.questionId));
    const [questionSource] = visibleQuestion?.question.sourceId
      ? await db
          .select({
            courseId: contentSourcesTable.courseId,
            subject: contentSourcesTable.subject,
          })
          .from(contentSourcesTable)
          .where(eq(contentSourcesTable.id, visibleQuestion.question.sourceId))
          .limit(1)
      : [];
    let accessibleQuestion = false;
    if (visibleQuestion && questionSource) {
      accessibleQuestion = await canAccessCourse(
        req.appUser!,
        questionSource.courseId,
        visibleQuestion.question.subject || questionSource.subject,
      );
    } else if (visibleQuestion) {
      const accessibleCourses = await visibleCourseIds(req.appUser!);
      accessibleQuestion = (
        await Promise.all(
          accessibleCourses.map((courseId) =>
            canAccessCourse(req.appUser!, courseId, visibleQuestion.question.subject),
          ),
        )
      ).some(Boolean);
    }
    if (
      !visibleQuestion ||
      !accessibleQuestion
    ) {
      res.status(404).json({ error: "Question not found" });
      return;
    }
    if (
      body.data.reviewStatus === "rejected" &&
      !body.data.rejectionReason?.trim()
    ) {
      res.status(400).json({ error: "A rejection reason is required" });
      return;
    }
    const isReviewed =
      body.data.reviewStatus === "approved" ||
      body.data.reviewStatus === "rejected";
    const [updated] = await db
      .update(questionsTable)
      .set({
        ...body.data,
        rejectionReason:
          body.data.reviewStatus === "approved"
            ? null
            : body.data.rejectionReason,
        reviewedBy: isReviewed ? req.appUser!.id : null,
        reviewedAt: isReviewed ? new Date() : null,
      })
      .where(eq(questionsTable.id, params.data.questionId))
      .returning();
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "practice_question.reviewed",
      entityType: "question",
      entityId: updated!.id,
      metadata: { reviewStatus: updated!.reviewStatus },
    });
    res.json(
      UpdateQuestionBankItemResponse.parse(questionBankShape(updated!)),
    );
  },
);

router.post(
  "/assignments/:assignmentId/questions",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = AttachQuestionToAssignmentParams.safeParse(req.params);
    const body = AttachQuestionToAssignmentBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const [assignment] = await db
      .select()
      .from(assignmentsTable)
      .where(eq(assignmentsTable.id, params.data.assignmentId));
    const [questionRecord] = await db
      .select({ question: questionsTable })
      .from(questionsTable)
      .where(eq(questionsTable.id, body.data.questionId));
    const [sourceRecord] = questionRecord?.question.sourceId
      ? await db
          .select({ courseId: contentSourcesTable.courseId })
          .from(contentSourcesTable)
          .where(eq(contentSourcesTable.id, questionRecord.question.sourceId))
          .limit(1)
      : [];
    if (
      !assignment ||
      !questionRecord ||
      subjectFamily(assignment.subject) !==
        subjectFamily(questionRecord.question.subject) ||
      !(await canAccessCourse(
        req.appUser!,
        assignment.courseId,
        assignment.subject,
      )) ||
      (sourceRecord &&
        (sourceRecord.courseId !== assignment.courseId ||
          !(await canAccessCourse(
            req.appUser!,
            sourceRecord.courseId,
            questionRecord.question.subject,
          ))))
    ) {
      res.status(404).json({ error: "Assignment or question not found" });
      return;
    }
    if (questionRecord.question.reviewStatus === "rejected") {
      res.status(400).json({
        error: "Rejected questions cannot be attached to a quiz.",
      });
      return;
    }
    const existingLinks = await db
      .select({
        assignmentId: assignmentQuestionsTable.assignmentId,
        sessionId: assignmentsTable.sessionId,
        title: assignmentsTable.title,
        assignedStudentUserId: assignmentsTable.assignedStudentUserId,
      })
      .from(assignmentQuestionsTable)
      .innerJoin(
        assignmentsTable,
        eq(assignmentsTable.id, assignmentQuestionsTable.assignmentId),
      )
      .where(eq(assignmentQuestionsTable.questionId, questionRecord.question.id));
    if (
      !questionCanAttachToAssignment(existingLinks, {
        assignmentId: assignment.id,
        sessionId: assignment.sessionId,
        title: assignment.title,
        assignedStudentUserId: assignment.assignedStudentUserId,
      })
    ) {
      res.status(409).json({ error: QUESTION_ALREADY_ON_QUIZ_MESSAGE });
      return;
    }
    if (
      questionRecord.question.reviewStatus === "draft" ||
      questionRecord.question.reviewStatus === "reviewed"
    ) {
      const [readied] = await db
        .update(questionsTable)
        .set({
          reviewStatus: "approved",
          reviewedBy: req.appUser!.id,
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(questionsTable.id, questionRecord.question.id))
        .returning();
      if (readied) {
        questionRecord.question = readied;
      }
    }
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(assignmentQuestionsTable)
      .where(eq(assignmentQuestionsTable.assignmentId, assignment.id));
    await db
      .insert(assignmentQuestionsTable)
      .values({
        assignmentId: assignment.id,
        questionId: questionRecord.question.id,
        position: body.data.position ?? Number(count),
        predictionFirst: body.data.predictionFirst ?? false,
      })
      .onConflictDoNothing();
    if (assignment.deliveryPhase === "during_session" && assignment.sessionId) {
      const [linkedSession] = await db
        .select()
        .from(sessionsTable)
        .where(eq(sessionsTable.id, assignment.sessionId))
        .limit(1);
      await db.transaction(async (tx) => {
        if (linkedSession) {
          await attachHardChallengeOnRelease(tx as unknown as typeof db, linkedSession, assignment.id);
        } else {
          await tx
            .update(assignmentsTable)
            .set({ status: "published" })
            .where(eq(assignmentsTable.id, assignment.id));
        }
      });
    }
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "practice_question.attached",
      entityType: "assignment",
      entityId: assignment.id,
      metadata: { questionId: questionRecord.question.id },
    });
    res
      .status(201)
      .json(
        AttachQuestionToAssignmentResponse.parse(
          questionBankShape(questionRecord.question),
        ),
      );
  },
);

router.patch(
  "/assignments/:assignmentId/questions/:questionId",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAssignmentQuestionParams.safeParse(req.params);
    const body = UpdateAssignmentQuestionBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid assignment question update" });
      return;
    }
    const [record] = await db
      .select({ assignmentQuestion: assignmentQuestionsTable, assignment: assignmentsTable, question: questionsTable })
      .from(assignmentQuestionsTable)
      .innerJoin(assignmentsTable, eq(assignmentsTable.id, assignmentQuestionsTable.assignmentId))
      .innerJoin(questionsTable, eq(questionsTable.id, assignmentQuestionsTable.questionId))
      .where(
        and(
          eq(assignmentQuestionsTable.assignmentId, params.data.assignmentId),
          eq(assignmentQuestionsTable.questionId, params.data.questionId),
        ),
      )
      .limit(1);
    if (
      !record ||
      !(await canAccessCourse(
        req.appUser!,
        record.assignment.courseId,
        record.assignment.subject,
      ))
    ) {
      res.status(404).json({ error: "Assignment question not found" });
      return;
    }
    const hasContent =
      body.data.prompt !== undefined ||
      body.data.choices !== undefined ||
      body.data.correctAnswer !== undefined ||
      body.data.explanation !== undefined;
    if (hasContent) {
      if (!record.assignment.sessionId) {
        res.status(403).json({ error: SESSION_QUESTION_SHARED_EDIT_MESSAGE });
        return;
      }
      const [ownedSession] = await db
        .select()
        .from(sessionsTable)
        .where(eq(sessionsTable.id, record.assignment.sessionId))
        .limit(1);
      if (!ownedSession || !(await canAccessSession(req.appUser!, ownedSession))) {
        res.status(404).json({ error: "Assignment question not found" });
        return;
      }
      try {
        const edited = await updateSessionAssignmentQuestionContent({
          assignmentId: record.assignment.id,
          questionId: record.question.id,
          prompt: body.data.prompt,
          choices: body.data.choices,
          correctAnswer: body.data.correctAnswer,
          explanation: body.data.explanation,
        });
        const [link] = await db
          .select()
          .from(assignmentQuestionsTable)
          .where(
            and(
              eq(assignmentQuestionsTable.assignmentId, record.assignment.id),
              eq(assignmentQuestionsTable.questionId, edited.questionId),
            ),
          )
          .limit(1);
        const [updated] = link &&
        (body.data.position !== undefined || body.data.predictionFirst !== undefined)
          ? await db
              .update(assignmentQuestionsTable)
              .set({
                ...(body.data.position === undefined ? {} : { position: body.data.position }),
                ...(body.data.predictionFirst === undefined
                  ? {}
                  : { predictionFirst: body.data.predictionFirst }),
              })
              .where(eq(assignmentQuestionsTable.id, link.id))
              .returning()
          : [link ?? record.assignmentQuestion];
        await db.insert(auditLogsTable).values({
          actorUserId: req.appUser!.id,
          action: "assignment_question.updated",
          entityType: "assignment",
          entityId: record.assignment.id,
          metadata: {
            questionId: edited.questionId,
            forked: edited.forked,
            source: "session-copy",
          },
        });
        res.json(
          UpdateAssignmentQuestionResponse.parse(
            assignmentQuestionShape(edited.question, updated ?? { position: 0, predictionFirst: false }, {
              includeKeys: true,
              repairStackedMath: quizMathRepairScope({
                sessionTitle: ownedSession.title,
                assignmentTitle: record.assignment.title,
              }),
            }),
          ),
        );
        return;
      } catch (error) {
        const status = typeof (error as { status?: number }).status === "number"
          ? (error as { status: number }).status
          : 400;
        const message = error instanceof Error ? error.message : "Could not update the question.";
        res.status(status >= 400 && status < 600 ? status : 400).json({ error: message });
        return;
      }
    }
    const [updated] = await db
      .update(assignmentQuestionsTable)
      .set({
        ...(body.data.position === undefined ? {} : { position: body.data.position }),
        ...(body.data.predictionFirst === undefined
          ? {}
          : { predictionFirst: body.data.predictionFirst }),
      })
      .where(eq(assignmentQuestionsTable.id, record.assignmentQuestion.id))
      .returning();
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "assignment_question.updated",
      entityType: "assignment",
      entityId: record.assignment.id,
      metadata: { questionId: record.question.id, position: updated!.position },
    });
    res.json(
      UpdateAssignmentQuestionResponse.parse({
        id: record.question.id,
        position: updated!.position,
        subject: record.question.subject,
        questionType: record.question.questionType,
        prompt: record.question.prompt,
        stimulus: record.question.stimulus,
        choices: record.question.choices,
        skill: record.question.skill,
        difficulty: record.question.difficulty,
        predictionFirst: updated!.predictionFirst,
      }),
    );
  },
);

router.delete(
  "/assignments/:assignmentId/questions/:questionId",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = RemoveQuestionFromAssignmentParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [record] = await db
      .select({ assignmentQuestion: assignmentQuestionsTable, assignment: assignmentsTable })
      .from(assignmentQuestionsTable)
      .innerJoin(assignmentsTable, eq(assignmentsTable.id, assignmentQuestionsTable.assignmentId))
      .where(
        and(
          eq(assignmentQuestionsTable.assignmentId, params.data.assignmentId),
          eq(assignmentQuestionsTable.questionId, params.data.questionId),
        ),
      )
      .limit(1);
    if (
      !record ||
      !(await canAccessCourse(
        req.appUser!,
        record.assignment.courseId,
        record.assignment.subject,
      ))
    ) {
      res.status(404).json({ error: "Assignment question not found" });
      return;
    }
    await db
      .delete(assignmentQuestionsTable)
      .where(eq(assignmentQuestionsTable.id, record.assignmentQuestion.id));
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: "assignment_question.removed",
      entityType: "assignment",
      entityId: record.assignment.id,
      metadata: { questionId: params.data.questionId },
    });
    res.status(204).send();
  },
);

router.patch(
  "/adaptive-recommendations/:recommendationId",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateAdaptiveRecommendationParams.safeParse(req.params);
    const body = UpdateAdaptiveRecommendationBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: "Invalid recommendation update" });
      return;
    }
    const [record] = await db
      .select({ recommendation: adaptiveRecommendationsTable, session: sessionsTable })
      .from(adaptiveRecommendationsTable)
      .innerJoin(sessionsTable, eq(sessionsTable.id, adaptiveRecommendationsTable.sessionId))
      .where(eq(adaptiveRecommendationsTable.id, params.data.recommendationId))
      .limit(1);
    if (
      !record ||
      !(await canAccessStudent(
        req.appUser!,
        record.session.courseId,
        record.session.clientUserId ?? "",
        record.session.subject,
      ))
    ) {
      res.status(404).json({ error: "Recommendation not found" });
      return;
    }
    let assignmentId = body.data.assignmentId ?? null;
    if (body.data.status === "accepted") {
      const [question] = await db
        .select()
        .from(questionsTable)
        .where(eq(questionsTable.id, record.recommendation.recommendedQuestionId ?? ""));
      if (!question || (question.reviewStatus !== "approved" && question.reviewStatus !== "reviewed")) {
        res.status(400).json({ error: "Only approved practice can be accepted" });
        return;
      }
      const assignment = assignmentId
        ? (await db
            .select()
            .from(assignmentsTable)
            .where(eq(assignmentsTable.id, assignmentId))
            .limit(1))[0]
        : await ensureDuringSessionAssignment(record.session);
      if (
        !assignment ||
        assignment.sessionId !== record.session.id ||
        assignment.deliveryPhase !== "during_session" ||
        !(await canAccessCourse(
          req.appUser!,
          assignment.courseId,
          assignment.subject,
        ))
      ) {
        res.status(404).json({ error: "During-session assignment not found" });
        return;
      }
      assignmentId = assignment.id;
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)` })
        .from(assignmentQuestionsTable)
        .where(eq(assignmentQuestionsTable.assignmentId, assignment.id));
      await db.transaction(async (tx) => {
        await tx
          .insert(assignmentQuestionsTable)
          .values({
            assignmentId: assignment.id,
            questionId: question.id,
            position: body.data.position ?? Number(count),
          })
          .onConflictDoNothing();
        await attachHardChallengeOnRelease(tx as unknown as typeof db, record.session, assignment.id);
      });
    }
    const [updated] = await db
      .update(adaptiveRecommendationsTable)
      .set({
        status: body.data.status,
        position: body.data.position ?? record.recommendation.position,
        updatedAt: new Date(),
      })
      .where(eq(adaptiveRecommendationsTable.id, record.recommendation.id))
      .returning();
    const [question] = updated?.recommendedQuestionId
      ? await db
          .select()
          .from(questionsTable)
          .where(eq(questionsTable.id, updated.recommendedQuestionId))
          .limit(1)
      : [];
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: `adaptive_recommendation.${body.data.status}`,
      entityType: "session",
      entityId: record.session.id,
      metadata: { recommendationId: updated!.id, assignmentId },
    });
    res.json(
      UpdateAdaptiveRecommendationResponse.parse({
        id: updated!.id,
        sourceAttemptId: updated!.sourceAttemptId,
        sourceQuestionId: updated!.sourceQuestionId,
        studentUserId: updated!.studentUserId,
        skill: updated!.skill,
        reason: updated!.reason,
        status: updated!.status,
        position: updated!.position,
        question: question ? adaptiveQuestionShape(question, updated!.position) : null,
      }),
    );
  },
);

router.get(
  "/sessions/:sessionId/artifacts",
  async (req: AuthedRequest, res): Promise<void> => {
    const params = ListSessionArtifactsParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.sessionId));
    if (!session || !(await canAccessSession(req.appUser!, session))) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    const artifacts = await db
      .select()
      .from(sessionArtifactsTable)
      .where(eq(sessionArtifactsTable.sessionId, session.id))
      .orderBy(asc(sessionArtifactsTable.kind));
    const visible =
      req.appUser!.role !== "administrator" && req.appUser!.role !== "tutor"
        ? artifacts.filter(
            (artifact) =>
              artifact.kind === "report" &&
              artifact.visibility === "course" &&
              artifact.status === "published",
          )
        : artifacts;
    res.json(ListSessionArtifactsResponse.parse(visible));
  },
);

router.put(
  "/sessions/:sessionId/artifacts",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpsertSessionArtifactParams.safeParse(req.params);
    const body = UpsertSessionArtifactBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const [session] = await db
      .select()
      .from(sessionsTable)
      .where(eq(sessionsTable.id, params.data.sessionId));
    if (!session || !(await canAccessSession(req.appUser!, session))) {
      res.status(404).json({ error: "Session not found" });
      return;
    }
    const isPublishedReport =
      body.data.kind === "report" && body.data.status === "published";
    const values = {
      sessionId: session.id,
      createdBy: req.appUser!.id,
      kind: body.data.kind,
      content: body.data.content.trim(),
      visibility: isPublishedReport ? "course" : "tutor",
      status: isPublishedReport ? "published" : "draft",
      updatedAt: new Date(),
    };
    const [saved] = await db
      .insert(sessionArtifactsTable)
      .values(values)
      .onConflictDoUpdate({
        target: [sessionArtifactsTable.sessionId, sessionArtifactsTable.kind],
        set: {
          content: values.content,
          visibility: values.visibility,
          status: values.status,
          updatedAt: values.updatedAt,
        },
      })
      .returning();
    if (isPublishedReport) {
      await db
        .update(sessionsTable)
        .set({ hasReport: true })
        .where(eq(sessionsTable.id, session.id));
    }
    await db.insert(auditLogsTable).values({
      actorUserId: req.appUser!.id,
      action: `session_${body.data.kind}.saved`,
      entityType: "session",
      entityId: session.id,
      metadata: { visibility: values.visibility },
    });
    res.json(UpsertSessionArtifactResponse.parse(saved));
  },
);

async function listReviewQueueForUser(user: AppUser) {
  const courseIds = await visibleCourseIds(user);
  const rows =
    courseIds.length === 0
      ? []
      : await db
          .select({
            item: reviewQueueTable,
            student: usersTable,
            assignment: assignmentsTable,
            response: responsesTable,
          })
          .from(reviewQueueTable)
          .innerJoin(usersTable, eq(usersTable.id, reviewQueueTable.studentUserId))
          .innerJoin(attemptsTable, eq(attemptsTable.id, reviewQueueTable.attemptId))
          .innerJoin(
            assignmentsTable,
            eq(assignmentsTable.id, attemptsTable.assignmentId),
          )
          .leftJoin(
            responsesTable,
            and(
              eq(responsesTable.attemptId, reviewQueueTable.attemptId),
              eq(responsesTable.questionId, reviewQueueTable.questionId),
            ),
          )
          .where(inArray(assignmentsTable.courseId, courseIds))
          .orderBy(desc(reviewQueueTable.createdAt));
  const visibleRows = (
    await Promise.all(
      rows.map(async (row) =>
        (await canReviewStudentAssignment(
          user,
          row.assignment,
          row.item.studentUserId,
        ))
          ? row
          : null,
      ),
    )
  ).filter((row): row is (typeof rows)[number] => Boolean(row));
  return ListReviewQueueResponse.parse(
    visibleRows.map(({ item, student, response }) => ({
      id: item.id,
      attemptId: item.attemptId,
      questionId: item.questionId,
      studentName: studentNameForRole(user.role, student.displayName),
      skill: item.skill,
      reason: item.reason,
      prediction: response?.prediction ?? null,
      finalAnswer: response?.finalAnswer ?? null,
      status: item.status,
      tutorNote: item.tutorNote,
    })),
  );
}

router.get(
  "/review-queue",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    res.json(await listReviewQueueForUser(req.appUser!));
  },
);

router.patch(
  "/review-queue/:itemId",
  ensureRole(["administrator", "tutor"]),
  async (req: AuthedRequest, res): Promise<void> => {
    const params = UpdateReviewQueueItemParams.safeParse(req.params);
    const body = UpdateReviewQueueItemBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }
    const [visibleItem] = await db
      .select({
        id: reviewQueueTable.id,
        courseId: assignmentsTable.courseId,
        subject: assignmentsTable.subject,
        studentUserId: reviewQueueTable.studentUserId,
        sessionId: assignmentsTable.sessionId,
        assignedStudentUserId: assignmentsTable.assignedStudentUserId,
        assignedTutorUserId: assignmentsTable.assignedTutorUserId,
      })
      .from(reviewQueueTable)
      .innerJoin(attemptsTable, eq(attemptsTable.id, reviewQueueTable.attemptId))
      .innerJoin(
        assignmentsTable,
        eq(assignmentsTable.id, attemptsTable.assignmentId),
      )
      .where(eq(reviewQueueTable.id, params.data.itemId));
    if (
      !visibleItem ||
      !(await canReviewStudentAssignment(
        req.appUser!,
        {
          courseId: visibleItem.courseId,
          subject: visibleItem.subject,
          sessionId: visibleItem.sessionId,
          assignedStudentUserId: visibleItem.assignedStudentUserId,
          assignedTutorUserId: visibleItem.assignedTutorUserId,
        },
        visibleItem.studentUserId,
      ))
    ) {
      res.status(404).json({ error: "Review item not found" });
      return;
    }
    const [updated] = await db
      .update(reviewQueueTable)
      .set(body.data)
      .where(eq(reviewQueueTable.id, params.data.itemId))
      .returning();
    if (!updated) {
      res.status(404).json({ error: "Review item not found" });
      return;
    }
    const [student] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, updated.studentUserId));
    const [response] = await db
      .select()
      .from(responsesTable)
      .where(
        and(
          eq(responsesTable.attemptId, updated.attemptId),
          eq(responsesTable.questionId, updated.questionId),
        ),
      );
    res.json(
      UpdateReviewQueueItemResponse.parse({
        id: updated.id,
        attemptId: updated.attemptId,
        questionId: updated.questionId,
        studentName: studentNameForRole(req.appUser!.role, student?.displayName ?? "Student"),
        skill: updated.skill,
        reason: updated.reason,
        prediction: response?.prediction ?? null,
        finalAnswer: response?.finalAnswer ?? null,
        status: updated.status,
        tutorNote: updated.tutorNote,
      }),
    );
  },
);

mountEssayRequestRoutes(
  router,
  ensureRole(["student", "administrator"]),
  ensureRole(["tutor", "administrator"]),
  assertDirectCheckoutSlotOpen,
);

export default router;