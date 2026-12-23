import { sql } from "drizzle-orm";
import {
  boolean,
  customType,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  index,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
  toDriver(value: Buffer): Buffer {
    return value;
  },
  fromDriver(value: Buffer): Buffer {
    return Buffer.isBuffer(value) ? value : Buffer.from(value);
  },
});
import { createInsertSchema } from "drizzle-zod";

export const roleEnum = pgEnum("app_role", [
  "administrator",
  "tutor",
  "student",
  "viewer",
]);
export const contentStatusEnum = pgEnum("content_status", [
  "draft",
  "published",
  "completed",
  "archived",
]);
export const attemptStatusEnum = pgEnum("attempt_status", [
  "active",
  "paused",
  "submitted",
  "expired",
]);

export const usersTable = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").notNull(),
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    title: text("title"),
    avatarUrl: text("avatar_url"),
  stripeCustomerId: text("stripe_customer_id"),
    role: roleEnum("role").notNull().default("student"),
    timezone: text("timezone").notNull().default("America/New_York"),
    timezoneSource: text("timezone_source").notNull().default("default"),
    /** Persisted Google Meet room for a student (e.g. Neel's own room). Never Taito's rih room. */
    dedicatedMeetUrl: text("dedicated_meet_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("users_clerk_user_id_idx").on(table.clerkUserId),
    uniqueIndex("users_email_idx").on(table.email),
  ],
);

export const coursesTable = pgTable("courses", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  subject: text("subject").notNull(),
  term: text("term").notNull(),
  status: text("status").notNull().default("active"),
  goalSummary: text("goal_summary"),
  meetUrl: text("meet_url"),
  driveUrl: text("drive_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const courseMembershipsTable = pgTable(
  "course_memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id").notNull().references(() => coursesTable.id),
    userId: uuid("user_id").notNull().references(() => usersTable.id),
    membershipRole: roleEnum("membership_role").notNull(),
    subject: text("subject").notNull().default("all"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("course_member_unique_idx").on(table.courseId, table.userId),
  ],
);

export const tutorAssignmentsTable = pgTable(
  "tutor_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id").notNull().references(() => coursesTable.id),
    tutorUserId: uuid("tutor_user_id").notNull().references(() => usersTable.id),
    studentUserId: uuid("student_user_id").notNull().references(() => usersTable.id),
    subject: text("subject").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("tutor_assignment_unique_idx").on(
      table.courseId,
      table.tutorUserId,
      table.studentUserId,
      table.subject,
    ),
  ],
);

export const sessionsTable = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id").notNull().references(() => coursesTable.id),
  clientUserId: uuid("client_user_id").references(() => usersTable.id),
  tutorUserId: uuid("tutor_user_id").references(() => usersTable.id),
  dateTime: timestamp("date_time", { withTimezone: true }).notNull(),
  timezone: text("timezone").notNull(),
  subject: text("subject").notNull(),
  title: text("title").notNull(),
  status: contentStatusEnum("status").notNull().default("draft"),
  durationMinutes: numeric("duration_minutes", { mode: "number" }).notNull().default(60),
  bookingStatus: text("booking_status").notNull().default("confirmed"),
  providerEventId: text("provider_event_id"),
  providerEventUrl: text("provider_event_url"),
  /** Admin override. A meet.google.com URL for this session only. */
  meetUrl: text("meet_url"),
  /** Google calendar that owns providerEventId. Null means a legacy primary-calendar event. */
  providerCalendarId: text("provider_calendar_id"),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancellationReason: text("cancellation_reason"),
  hasHomework: boolean("has_homework").notNull().default(false),
  hasReport: boolean("has_report").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const curriculumLibraryAssetsTable = pgTable(
  "curriculum_library_assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    kind: text("kind").notNull(),
    description: text("description"),
    resourceUrl: text("resource_url"),
    body: text("body"),
    createdByUserId: uuid("created_by_user_id").references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
);

export const curriculumBlocksTable = pgTable(
  "curriculum_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id").notNull().references(() => sessionsTable.id),
    libraryAssetId: uuid("library_asset_id").references(
      () => curriculumLibraryAssetsTable.id,
    ),
    kind: text("kind").notNull(),
    position: numeric("position", { mode: "number" }).notNull(),
    visibility: text("visibility").notNull().default("both"),
    status: contentStatusEnum("status").notNull().default("draft"),
    config: jsonb("config").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("curriculum_blocks_session_library_asset_idx").on(
      table.sessionId,
      table.libraryAssetId,
    ),
  ],
);

export const assignmentsTable = pgTable("assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id").notNull().references(() => coursesTable.id),
  sessionId: uuid("session_id").references(() => sessionsTable.id),
  assignedStudentUserId: uuid("assigned_student_user_id").references(() => usersTable.id),
  assignedTutorUserId: uuid("assigned_tutor_user_id").references(() => usersTable.id),
  deliveryPhase: text("delivery_phase").notNull().default("before_session"),
  title: text("title").notNull(),
  subject: text("subject").notNull(),
  instructions: text("instructions").notNull(),
  status: contentStatusEnum("status").notNull().default("draft"),
  deadline: timestamp("deadline", { withTimezone: true }),
  timeLimitMinutes: numeric("time_limit_minutes", { mode: "number" }).notNull(),
  /** When true, the limit is a guide. The attempt never expires or auto-submits. */
  softTimeLimit: boolean("soft_time_limit").notNull().default(false),
  /**
   * Opt-in reference sheet. `sat_math` shows the SAT math sheet.
   * A /media or https URL shows that image. Null hides the button.
   */
  referenceSheet: text("reference_sheet"),
  /** Small muted line under the instructions. Null hides it. */
  instructionsFootnote: text("instructions_footnote"),
  /** When true, the per-question flag is labeled Mark for review. */
  markForReview: boolean("mark_for_review").notNull().default(false),
  /** When true, the student can strike out answer choices. */
  eliminateChoices: boolean("eliminate_choices").notNull().default(false),
  /**
   * Tutor-held hard reserve for a student who is doing well in the session.
   * This is not the session's during-session practice assignment.
   */
  hardChallengeReserve: boolean("hard_challenge_reserve").notNull().default(false),
  maxAttempts: numeric("max_attempts", { mode: "number" }).notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A student hid a quiz from their own active list.
 * Does not change the assignment, attempts, scores, or completion.
 */
export const studentQuizResolutionsTable = pgTable(
  "student_quiz_resolutions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentUserId: uuid("student_user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignmentsTable.id, { onDelete: "cascade" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("student_quiz_resolutions_student_assignment_idx").on(
      table.studentUserId,
      table.assignmentId,
    ),
  ],
);

/**
 * One row per student and assignment after a pre-work reminder email is sent.
 * The unique index is what stops a second run in the same window from emailing again.
 */
export const preworkReminderSendsTable = pgTable(
  "prework_reminder_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignmentsTable.id, { onDelete: "cascade" }),
    studentUserId: uuid("student_user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").references(() => sessionsTable.id, { onDelete: "cascade" }),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("prework_reminder_sends_assignment_student_idx").on(
      table.assignmentId,
      table.studentUserId,
    ),
  ],
);

export const questionsTable = pgTable("questions", {
  id: uuid("id").primaryKey().defaultRandom(),
  subject: text("subject").notNull(),
  domain: text("domain").notNull(),
  skill: text("skill").notNull(),
  questionType: text("question_type").notNull(),
  difficulty: text("difficulty").notNull(),
  stimulus: text("stimulus"),
  prompt: text("prompt").notNull(),
  choices: jsonb("choices")
    .$type<Array<{ id: string; label: string; text: string; image?: string }>>()
    .notNull()
    .default([]),
  correctAnswer: text("correct_answer").notNull(),
  explanation: text("explanation").notNull(),
  sourceType: text("source_type").notNull().default("original"),
  sourceId: uuid("source_id").references(() => contentSourcesTable.id),
  reviewStatus: text("review_status").notNull().default("reviewed"),
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  generationMethod: text("generation_method").notNull().default("tutor-authored"),
  reviewedBy: uuid("reviewed_by").references(() => usersTable.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  rejectionReason: text("rejection_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const contentSourcesTable = pgTable("content_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id").notNull().references(() => coursesTable.id),
  importedBy: uuid("imported_by").notNull().references(() => usersTable.id),
  subject: text("subject").notNull().default("all"),
  title: text("title").notNull(),
  sourceKind: text("source_kind").notNull(),
  sourceUrl: text("source_url"),
  originalFilename: text("original_filename"),
  authorizationNote: text("authorization_note").notNull(),
  extractedText: text("extracted_text"),
  provenance: jsonb("provenance").$type<Record<string, unknown>>().notNull().default({}),
  status: text("status").notNull().default("imported"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const assignmentQuestionsTable = pgTable(
  "assignment_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assignmentId: uuid("assignment_id").notNull().references(() => assignmentsTable.id),
    questionId: uuid("question_id").notNull().references(() => questionsTable.id),
    position: numeric("position", { mode: "number" }).notNull(),
    predictionFirst: boolean("prediction_first").notNull().default(false),
  },
  (table) => [
    uniqueIndex("assignment_question_unique_idx").on(
      table.assignmentId,
      table.questionId,
    ),
  ],
);

export const adaptiveRecommendationsTable = pgTable(
  "adaptive_recommendations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id").notNull().references(() => sessionsTable.id),
    sourceAttemptId: uuid("source_attempt_id")
      .notNull()
      .references(() => attemptsTable.id),
    sourceQuestionId: uuid("source_question_id")
      .notNull()
      .references(() => questionsTable.id),
    studentUserId: uuid("student_user_id").notNull().references(() => usersTable.id),
    skill: text("skill").notNull(),
    reason: text("reason").notNull(),
    recommendedQuestionId: uuid("recommended_question_id").references(
      () => questionsTable.id,
    ),
    status: text("status").notNull().default("recommended"),
    position: numeric("position", { mode: "number" }).notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("adaptive_recommendation_source_unique_idx").on(
      table.sessionId,
      table.sourceAttemptId,
      table.sourceQuestionId,
    ),
  ],
);

export const attemptsTable = pgTable("attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  assignmentId: uuid("assignment_id").notNull().references(() => assignmentsTable.id),
  userId: uuid("user_id").notNull().references(() => usersTable.id),
  status: attemptStatusEnum("status").notNull().default("active"),
  reviewStatus: text("review_status").notNull().default("new"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  currentQuestionIndex: numeric("current_question_index", { mode: "number" })
    .notNull()
    .default(0),
  score: numeric("score", { mode: "number" }),
  result: jsonb("result").$type<Record<string, unknown> | null>(),
  analysis: jsonb("analysis").$type<Record<string, unknown> | null>(),
  studentFeedback: text("student_feedback"),
  tutorNotes: text("tutor_notes"),
});

export const responsesTable = pgTable(
  "responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    attemptId: uuid("attempt_id").notNull().references(() => attemptsTable.id),
    questionId: uuid("question_id").notNull().references(() => questionsTable.id),
    prediction: text("prediction"),
    predictionLocked: boolean("prediction_locked").notNull().default(false),
    finalAnswer: text("final_answer"),
    flagged: boolean("flagged").notNull().default(false),
    /** Choice ids the student struck out. Empty for quizzes that do not use elimination. */
    eliminatedChoiceIds: jsonb("eliminated_choice_ids").$type<string[]>().notNull().default([]),
    timeSpentSeconds: numeric("time_spent_seconds", { mode: "number" }).notNull().default(0),
    correct: boolean("correct"),
    savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("response_attempt_question_idx").on(
      table.attemptId,
      table.questionId,
    ),
  ],
);

export const timerEventsTable = pgTable("timer_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  attemptId: uuid("attempt_id").notNull().references(() => attemptsTable.id),
  type: text("type").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

export const reviewQueueTable = pgTable("review_queue_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  attemptId: uuid("attempt_id").notNull().references(() => attemptsTable.id),
  questionId: uuid("question_id").notNull().references(() => questionsTable.id),
  studentUserId: uuid("student_user_id").notNull().references(() => usersTable.id),
  skill: text("skill").notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("open"),
  tutorNote: text("tutor_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const questionReportsTable = pgTable(
  "question_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    attemptId: uuid("attempt_id").notNull().references(() => attemptsTable.id),
    assignmentId: uuid("assignment_id").notNull().references(() => assignmentsTable.id),
    questionId: uuid("question_id").notNull().references(() => questionsTable.id),
    questionIndex: numeric("question_index", { mode: "number" }).notNull().default(0),
    studentUserId: uuid("student_user_id").notNull().references(() => usersTable.id),
    reason: text("reason").notNull(),
    note: text("note"),
    stemSnippet: text("stem_snippet").notNull().default(""),
    status: text("status").notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("question_reports_status_created_idx").on(table.status, table.createdAt),
    index("question_reports_attempt_question_idx").on(table.attemptId, table.questionId),
  ],
);

export const sessionArtifactsTable = pgTable(
  "session_artifacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id").notNull().references(() => sessionsTable.id),
    createdBy: uuid("created_by").notNull().references(() => usersTable.id),
    kind: text("kind").notNull(),
    content: text("content").notNull(),
    visibility: text("visibility").notNull().default("tutor"),
    status: text("status").notNull().default("draft"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("session_artifact_kind_unique_idx").on(table.sessionId, table.kind),
  ],
);

export const auditLogsTable = pgTable("audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorUserId: uuid("actor_user_id").references(() => usersTable.id),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const loginActivityTable = pgTable(
  "login_activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => usersTable.id),
    clerkSessionId: text("clerk_session_id").notNull(),
    signedInAt: timestamp("signed_in_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("login_activity_clerk_session_unique_idx").on(table.clerkSessionId),
  ],
);

export const viewerLinksTable = pgTable(
  "viewer_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    viewerUserId: uuid("viewer_user_id").notNull().references(() => usersTable.id),
    studentUserId: uuid("student_user_id").notNull().references(() => usersTable.id),
    relationship: text("relationship").notNull().default("read-only viewer"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("viewer_link_unique_idx").on(table.viewerUserId, table.studentUserId),
  ],
);

export const tutorProfilesTable = pgTable(
  "tutor_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => usersTable.id),
    email: text("email").notNull(),
    name: text("name").notNull(),
    title: text("title").notNull().default("Tutor"),
    photoUrl: text("photo_url"),
    photoAltText: text("photo_alt_text"),
    biography: text("biography"),
    /** One-line booking card summary. Null hides the line. */
    tagline: text("tagline"),
    subjects: jsonb("subjects").$type<string[]>().notNull().default([]),
    linkedinUrl: text("linkedin_url"),
    publicApproved: boolean("public_approved").notNull().default(false),
    active: boolean("active").notNull().default(true),
    bookingEligible: boolean("booking_eligible").notNull().default(false),
    calendarStatus: text("calendar_status").notNull().default("disconnected"),
    stripeConnectAccountId: text("stripe_connect_account_id"),
    stripeConnectStatus: text("stripe_connect_status").notNull().default("not_started"),
    stripeConnectDetailsSubmitted: boolean("stripe_connect_details_submitted").notNull().default(false),
    stripeConnectChargesEnabled: boolean("stripe_connect_charges_enabled").notNull().default(false),
    stripeConnectPayoutsEnabled: boolean("stripe_connect_payouts_enabled").notNull().default(false),
    internalNotes: text("internal_notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("tutor_profile_email_idx").on(table.email)],
);

export const tutorCompensationRatesTable = pgTable("tutor_compensation_rates", {
  id: uuid("id").primaryKey().defaultRandom(),
  tutorProfileId: uuid("tutor_profile_id").notNull().references(() => tutorProfilesTable.id),
  hourlyRateCents: numeric("hourly_rate_cents", { mode: "number" }).notNull(),
  effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => usersTable.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const satProductsTable = pgTable(
  "sat_products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    durationHours: numeric("duration_hours", { mode: "number" }).notNull(),
    totalPriceCents: numeric("total_price_cents", { mode: "number" }).notNull(),
    effectiveHourlyRateCents: numeric("effective_hourly_rate_cents", { mode: "number" }).notNull(),
    stripeProductId: text("stripe_product_id"),
    stripePriceId: text("stripe_price_id"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("sat_product_slug_idx").on(table.slug)],
);

export const invoicesTable = pgTable("invoices", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientUserId: uuid("client_user_id").references(() => usersTable.id),
  status: text("status").notNull().default("pending"),
  provider: text("provider").notNull().default("stripe"),
  providerInvoiceId: text("provider_invoice_id"),
  description: text("description").notNull(),
  issuerName: text("issuer_name").notNull().default("Accepted Admissions"),
  issuerEmail: text("issuer_email").notNull().default(""),
  issuerAddress: text("issuer_address").notNull().default(""),
  clientName: text("client_name").notNull().default(""),
  clientEmail: text("client_email").notNull().default(""),
  lineItems: jsonb("line_items")
    .$type<
      Array<{
        description: string;
        quantity: number;
        unitPriceCents: number;
        productId?: string;
      }>
    >()
    .notNull()
    .default([]),
  subtotalCents: numeric("subtotal_cents", { mode: "number" }).notNull(),
  discountCents: numeric("discount_cents", { mode: "number" }).notNull().default(0),
  taxCents: numeric("tax_cents", { mode: "number" }).notNull().default(0),
  totalCents: numeric("total_cents", { mode: "number" }).notNull(),
  paymentInstructions: text("payment_instructions").notNull().default(""),
  hostedInvoiceUrl: text("hosted_invoice_url"),
  receiptUrl: text("receipt_url"),
  dueAt: timestamp("due_at", { withTimezone: true }),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  auditMetadata: jsonb("audit_metadata")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  createdBy: uuid("created_by").references(() => usersTable.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const paymentsTable = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientUserId: uuid("client_user_id").references(() => usersTable.id),
    invoiceId: uuid("invoice_id").references(() => invoicesTable.id),
    productId: uuid("product_id").references(() => satProductsTable.id),
    amountCents: numeric("amount_cents", { mode: "number" }).notNull(),
    tutorProfileId: uuid("tutor_profile_id").references(() => tutorProfilesTable.id),
    tutorShareCents: numeric("tutor_share_cents", { mode: "number" }).notNull().default(0),
    platformShareCents: numeric("platform_share_cents", { mode: "number" }).notNull().default(0),
    status: text("status").notNull().default("pending"),
    method: text("method").notNull().default("stripe"),
    providerEventId: text("provider_event_id"),
    providerPaymentIntentId: text("provider_payment_intent_id"),
    providerChargeId: text("provider_charge_id"),
    providerCheckoutSessionId: text("provider_checkout_session_id"),
    refundedAmountCents: numeric("refunded_amount_cents", { mode: "number" }).notNull().default(0),
    failureReason: text("failure_reason"),
    internalNote: text("internal_note"),
    receiptUrl: text("receipt_url"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    auditMetadata: jsonb("audit_metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("payment_provider_event_idx").on(table.providerEventId),
  ],
);

/** One student confirmation email per booked session. Claimed before send so webhook retries cannot double-send. There is no backfill of past bookings. */
export const studentBookingConfirmationSendsTable = pgTable(
  "student_booking_confirmation_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessionsTable.id, { onDelete: "cascade" }),
    paymentId: uuid("payment_id").references(() => paymentsTable.id, { onDelete: "set null" }),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("student_booking_confirmation_sends_session_idx").on(table.sessionId),
  ],
);

/**
 * One 1-day and one 1-hour session reminder per session and recipient
 * (the student and the tutor). Claimed before send.
 */
export const studentSessionReminderSendsTable = pgTable(
  "student_session_reminder_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessionsTable.id, { onDelete: "cascade" }),
    recipientUserId: uuid("recipient_user_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    recipientEmail: text("recipient_email").notNull(),
    audience: text("audience").notNull(),
    kind: text("kind").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("student_session_reminder_sends_session_recipient_kind_idx").on(
      table.sessionId,
      table.recipientEmail,
      table.kind,
    ),
    index("student_session_reminder_sends_recipient_user_idx").on(table.recipientUserId),
  ],
);

/**
 * A direct-checkout hold for one tutor slot. Active rows block other clients.
 * Released rows stay for audit and drop out of the partial unique index.
 */
export const bookingSlotHoldsTable = pgTable(
  "booking_slot_holds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tutorProfileId: uuid("tutor_profile_id")
      .notNull()
      .references(() => tutorProfilesTable.id),
    clientUserId: uuid("client_user_id")
      .notNull()
      .references(() => usersTable.id),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => paymentsTable.id, { onDelete: "cascade" }),
    startTime: timestamp("start_time", { withTimezone: true }).notNull(),
    durationMinutes: numeric("duration_minutes", { mode: "number" }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("booking_slot_holds_payment_idx").on(table.paymentId),
    uniqueIndex("booking_slot_holds_active_slot_idx")
      .on(table.tutorProfileId, table.startTime, table.durationMinutes)
      .where(sql`${table.releasedAt} is null`),
    index("booking_slot_holds_tutor_expires_idx").on(table.tutorProfileId, table.expiresAt),
  ],
);

/**
 * Private essay PDFs. Bytes stay in Postgres and leave only through an
 * authenticated download. There is no shared document bucket in this app.
 */
export const essayRequestsTable = pgTable(
  "essay_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientUserId: uuid("client_user_id")
      .notNull()
      .references(() => usersTable.id),
    tutorProfileId: uuid("tutor_profile_id")
      .notNull()
      .references(() => tutorProfilesTable.id),
    productId: uuid("product_id").references(() => satProductsTable.id),
    paymentId: uuid("payment_id").references(() => paymentsTable.id),
    sessionId: uuid("session_id").references(() => sessionsTable.id),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("pending_payment"),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    callStart: timestamp("call_start", { withTimezone: true }),
    originalFilename: text("original_filename").notNull(),
    originalPdf: bytea("original_pdf").notNull(),
    originalBytes: integer("original_bytes").notNull(),
    editedFilename: text("edited_filename"),
    editedPdf: bytea("edited_pdf"),
    editedBytes: integer("edited_bytes"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("essay_requests_client_created_idx").on(table.clientUserId, table.createdAt),
    index("essay_requests_tutor_status_idx").on(table.tutorProfileId, table.status),
    uniqueIndex("essay_requests_payment_idx").on(table.paymentId),
  ],
);

export const tutorPayoutObligationStatusEnum = pgEnum("tutor_payout_obligation_status", [
  "pending",
  "due",
  "paid",
  "reversed",
]);

export const tutorPayoutObligationsTable = pgTable(
  "tutor_payout_obligations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessionsTable.id),
    studentUserId: uuid("student_user_id")
      .notNull()
      .references(() => usersTable.id),
    tutorUserId: uuid("tutor_user_id")
      .notNull()
      .references(() => usersTable.id),
    tutorProfileId: uuid("tutor_profile_id")
      .notNull()
      .references(() => tutorProfilesTable.id),
    sessionDateTime: timestamp("session_date_time", { withTimezone: true }).notNull(),
    durationMinutes: numeric("duration_minutes", { mode: "number" }).notNull(),
    paymentId: uuid("payment_id").references(() => paymentsTable.id),
    purchaseReference: text("purchase_reference"),
    tutorRateCents: numeric("tutor_rate_cents", { mode: "number" }).notNull(),
    amountOwedCents: numeric("amount_owed_cents", { mode: "number" }).notNull(),
    status: tutorPayoutObligationStatusEnum("status").notNull().default("due"),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paidByUserId: uuid("paid_by_user_id").references(() => usersTable.id),
    paymentReference: text("payment_reference"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("tutor_payout_obligation_session_unique_idx").on(table.sessionId),
    index("tutor_payout_obligation_tutor_status_idx").on(table.tutorUserId, table.status),
  ],
);

export const stripeTransfersTable = pgTable(
  "stripe_transfers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paymentId: uuid("payment_id").notNull().references(() => paymentsTable.id),
    tutorProfileId: uuid("tutor_profile_id").notNull().references(() => tutorProfilesTable.id),
    amountCents: numeric("amount_cents", { mode: "number" }).notNull(),
    status: text("status").notNull().default("pending"),
    providerTransferId: text("provider_transfer_id"),
    reversedAmountCents: numeric("reversed_amount_cents", { mode: "number" }).notNull().default(0),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("stripe_transfer_payment_unique_idx").on(table.paymentId),
    uniqueIndex("stripe_transfer_provider_id_idx").on(table.providerTransferId),
  ],
);
export const stripeWebhookEventsTable = pgTable(
  "stripe_webhook_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    providerEventId: text("provider_event_id").notNull(),
    eventType: text("event_type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("stripe_webhook_event_provider_id_idx").on(table.providerEventId),
  ],
);

export const creditLedgerTable = pgTable(
  "credit_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientUserId: uuid("client_user_id").notNull().references(() => usersTable.id),
    productId: uuid("product_id").references(() => satProductsTable.id),
    sessionId: uuid("session_id").references(() => sessionsTable.id),
    entryType: text("entry_type").notNull(),
    hours: numeric("hours", { mode: "number" }).notNull(),
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    fulfillmentKey: text("fulfillment_key"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("credit_ledger_fulfillment_key_idx").on(table.fulfillmentKey),
  ],
);

export const clientRequestsTable = pgTable("client_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  guardianName: text("guardian_name").notNull(),
  studentName: text("student_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  gradeOrGraduationYear: text("grade_or_graduation_year").notNull(),
  currentSchool: text("current_school").notNull(),
  serviceRequested: text("service_requested").notNull(),
  currentSatTotal: text("current_sat_total"),
  currentReadingWriting: text("current_reading_writing"),
  currentMath: text("current_math"),
  targetSatScore: text("target_sat_score"),
  plannedTestDate: text("planned_test_date"),
  goals: text("goals").notNull(),
  schedulingAvailability: text("scheduling_availability").notNull(),
  referralSource: text("referral_source").notNull(),
  consentToContact: boolean("consent_to_contact").notNull(),
  privacyAcknowledged: boolean("privacy_acknowledged").notNull(),
  sourcePage: text("source_page").notNull().default("/client-request"),
  status: text("status").notNull().default("new"),
  assignedStaffUserId: uuid("assigned_staff_user_id").references(() => usersTable.id),
  followUpNotes: text("follow_up_notes"),
  conversionStatus: text("conversion_status").notNull().default("unqualified"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolvedByUserId: uuid("resolved_by_user_id").references(() => usersTable.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const adminNotificationsTable = pgTable(
  "admin_notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recipientUserId: uuid("recipient_user_id").notNull().references(() => usersTable.id),
    kind: text("kind").notNull(),
    guidanceRequestId: uuid("guidance_request_id").references(() => clientRequestsTable.id),
    sessionId: uuid("session_id").references(() => sessionsTable.id),
    title: text("title").notNull(),
    message: text("message").notNull(),
    status: text("status").notNull().default("unread"),
    readAt: timestamp("read_at", { withTimezone: true }),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("admin_notifications_recipient_created_idx").on(
      table.recipientUserId,
      table.createdAt,
    ),
    index("admin_notifications_recipient_status_created_idx").on(
      table.recipientUserId,
      table.status,
      table.createdAt,
    ),
  ],
);

export const publicContentTable = pgTable(
  "public_content",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    pageType: text("page_type").notNull(),
    title: text("title").notNull(),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    body: jsonb("body").$type<Record<string, unknown>>().notNull().default({}),
    status: contentStatusEnum("status").notNull().default("draft"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    updatedBy: uuid("updated_by").references(() => usersTable.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("public_content_slug_idx").on(table.slug)],
);

export const calendarConnectionsTable = pgTable(
  "calendar_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tutorProfileId: uuid("tutor_profile_id").notNull().references(() => tutorProfilesTable.id),
    provider: text("provider").notNull().default("google"),
    status: text("status").notNull().default("disconnected"),
    calendarId: text("calendar_id"),
    /** Secondary calendar created for Accepted Admissions sessions. */
    appCalendarId: text("app_calendar_id"),
    /** Space-separated scopes from the last OAuth grant. Null is a legacy token. */
    grantedScopes: text("granted_scopes"),
    encryptedAccessToken: text("encrypted_access_token"),
    encryptedRefreshToken: text("encrypted_refresh_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    connectedAt: timestamp("connected_at", { withTimezone: true }),
    googleAccountEmail: text("google_account_email"),
    lastTokenRefreshAt: timestamp("last_token_refresh_at", { withTimezone: true }),
    lastFreeBusyAt: timestamp("last_freebusy_at", { withTimezone: true }),
    lastError: text("last_error"),
    lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("calendar_connection_profile_provider_idx").on(
      table.tutorProfileId,
      table.provider,
    ),
  ],
);

/** Single-use nonces for admin-generated Google Calendar reconnect links. */
export const calendarOauthNoncesTable = pgTable(
  "calendar_oauth_nonces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nonce: text("nonce").notNull(),
    tutorProfileId: uuid("tutor_profile_id")
      .notNull()
      .references(() => tutorProfilesTable.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("calendar_oauth_nonces_nonce_idx").on(table.nonce),
    index("calendar_oauth_nonces_tutor_profile_idx").on(table.tutorProfileId),
  ],
);

/**
 * Verified Clerk login addresses that should open an existing portal user.
 * The users row keeps its contact email, display name, role, and clerk id.
 */
export const portalLoginAliasesTable = pgTable(
  "portal_login_aliases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id),
    clerkUserId: text("clerk_user_id"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("portal_login_aliases_email_idx").on(table.email),
    index("portal_login_aliases_user_id_idx").on(table.userId),
    index("portal_login_aliases_clerk_user_id_idx").on(table.clerkUserId),
  ],
);

/** An admin assigns the reusable intake to a client. Answers live in client_intake_responses. */
export const clientIntakeAssignmentsTable = pgTable(
  "client_intake_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientUserId: uuid("client_user_id")
      .notNull()
      .references(() => usersTable.id),
    assignedByUserId: uuid("assigned_by_user_id").references(() => usersTable.id),
    status: text("status").notNull().default("assigned"),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("client_intake_assignments_client_user_id_idx").on(table.clientUserId),
  ],
);

export const clientIntakeResponsesTable = pgTable(
  "client_intake_responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => clientIntakeAssignmentsTable.id),
    clientUserId: uuid("client_user_id")
      .notNull()
      .references(() => usersTable.id),
    respondentName: text("respondent_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    latestSatScore: integer("latest_sat_score").notNull(),
    latestGpa: text("latest_gpa").notNull(),
    school: text("school").notNull(),
    dreamUniversity1: text("dream_university_1").notNull(),
    dreamUniversity2: text("dream_university_2").notNull(),
    dreamUniversity3: text("dream_university_3").notNull(),
    targetSafetySchool: text("target_safety_school"),
    mainFocus: text("main_focus").notNull(),
    targetSatDate: text("target_sat_date"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("client_intake_responses_assignment_id_idx").on(table.assignmentId),
    index("client_intake_responses_client_user_id_idx").on(table.clientUserId),
  ],
);

export const availabilityRulesTable = pgTable("availability_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  tutorProfileId: uuid("tutor_profile_id").notNull().references(() => tutorProfilesTable.id),
  timezone: text("timezone").notNull().default("America/New_York"),
  weeklyHours: jsonb("weekly_hours").$type<Record<string, unknown>>().notNull().default({}),
  dateHours: jsonb("date_hours")
    .$type<Record<string, { start: string; end: string }[]>>()
    .notNull()
    .default({}),
  /** Weekday windows the tutor set. Empty means no weekly schedule. Does not rewrite date_hours. */
  recurringHours: jsonb("recurring_hours")
    .$type<{
      startDate?: string | null;
      endDate?: string | null;
      days?: Record<string, { start: string; end: string }[]>;
    }>()
    .notNull()
    .default({}),
  bookingNoticeMinutes: numeric("booking_notice_minutes", { mode: "number" }).notNull().default(240),
  bufferMinutes: numeric("buffer_minutes", { mode: "number" }).notNull().default(15),
  blackoutDates: jsonb("blackout_dates").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const meetingRecordsTable = pgTable("meeting_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: uuid("session_id").notNull().references(() => sessionsTable.id),
  provider: text("provider").notNull().default("manual"),
  url: text("url").notNull(),
  title: text("title"),
  approvedForStudent: boolean("approved_for_student").notNull().default(false),
  createdBy: uuid("created_by").notNull().references(() => usersTable.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Admin-provisionable portal roles. Administrator stays environment-only. */
export const provisionableRoleCategoryEnum = pgEnum(
  "provisionable_role_category",
  ["sat_tutor", "english_tutor", "tutor", "student", "viewer"],
);

export const portalAccessGrantsTable = pgTable(
  "portal_access_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    clerkUserId: text("clerk_user_id"),
    displayName: text("display_name").notNull(),
    roleCategory: provisionableRoleCategoryEnum("role_category").notNull(),
    /** Student email a parent viewer mirrors. Null for tutors and students. */
    linkedStudentEmail: text("linked_student_email"),
    active: boolean("active").notNull().default(true),
    notes: text("notes"),
    provisionedByUserId: uuid("provisioned_by_user_id").references(
      () => usersTable.id,
    ),
    userId: uuid("user_id").references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("portal_access_grants_email_idx").on(table.email),
    index("portal_access_grants_clerk_user_id_idx").on(table.clerkUserId),
    index("portal_access_grants_active_created_idx").on(
      table.active,
      table.createdAt,
    ),
  ],
);

export const examSourceCollectionsTable = pgTable(
  "exam_source_collections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    examFamily: text("exam_family").notNull(),
    examVariant: text("exam_variant"),
    practiceTestNumber: numeric("practice_test_number", { mode: "number" }),
    formCode: text("form_code"),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    notes: text("notes"),
    extractStatus: text("extract_status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("exam_source_collections_slug_idx").on(table.slug)],
);

export const examSourceAssetsTable = pgTable("exam_source_assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  collectionId: uuid("collection_id")
    .notNull()
    .references(() => examSourceCollectionsTable.id),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  resourceUrl: text("resource_url"),
  originalFilename: text("original_filename"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bankQuestionsTable = pgTable(
  "bank_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceKey: text("source_key").notNull(),
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => examSourceCollectionsTable.id),
    examFamily: text("exam_family").notNull(),
    examVariant: text("exam_variant"),
    practiceTestNumber: numeric("practice_test_number", { mode: "number" }),
    formCode: text("form_code"),
    section: text("section").notNull(),
    module: numeric("module", { mode: "number" }).notNull(),
    questionNumber: numeric("question_number", { mode: "number" }).notNull(),
    position: numeric("position", { mode: "number" }).notNull(),
    prompt: text("prompt").notNull(),
    stimulus: text("stimulus"),
    choices: jsonb("choices")
      .$type<Array<{ id: string; label: string; text: string }>>()
      .notNull()
      .default([]),
    correctAnswer: text("correct_answer").notNull(),
    officialExplanation: text("official_explanation").notNull().default(""),
    figures: jsonb("figures")
      .$type<Array<{ url?: string; path?: string; alt?: string }>>()
      .notNull()
      .default([]),
    scoring: jsonb("scoring").$type<Record<string, unknown>>().notNull().default({}),
    skill: text("skill"),
    domain: text("domain"),
    difficulty: text("difficulty"),
    questionType: text("question_type").notNull().default("mcq"),
    estimatedSeconds: numeric("estimated_seconds", { mode: "number" }).notNull(),
    sourceKind: text("source_kind").notNull().default("official_extract"),
    extractGaps: jsonb("extract_gaps")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    sourceFiles: jsonb("source_files")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    linkedQuestionId: uuid("linked_question_id").references(() => questionsTable.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("bank_questions_source_key_idx").on(table.sourceKey),
    uniqueIndex("bank_questions_dedup_idx").on(
      table.examFamily,
      table.examVariant,
      table.practiceTestNumber,
      table.section,
      table.module,
      table.questionNumber,
    ),
  ],
);

export const bankQuestionAssetsTable = pgTable("bank_question_assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  bankQuestionId: uuid("bank_question_id")
    .notNull()
    .references(() => bankQuestionsTable.id),
  assetId: uuid("asset_id").references(() => examSourceAssetsTable.id),
  kind: text("kind").notNull(),
  resourceUrl: text("resource_url"),
  pageNumber: numeric("page_number", { mode: "number" }),
  note: text("note"),
});

export const bankAiAnnotationsTable = pgTable(
  "bank_ai_annotations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bankQuestionId: uuid("bank_question_id")
      .notNull()
      .references(() => bankQuestionsTable.id),
    selectedWrongAnswer: text("selected_wrong_answer"),
    studentFeedback: text("student_feedback"),
    tutorGuidance: text("tutor_guidance"),
    skillWeaknessAnalysis: text("skill_weakness_analysis"),
    analogousProblemPrompt: text("analogous_problem_prompt"),
    generatedBy: text("generated_by").notNull().default("none"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("bank_ai_annotations_question_idx").on(table.bankQuestionId),
  ],
);

export const sessionPreworkPlansTable = pgTable(
  "session_prework_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessionsTable.id),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => assignmentsTable.id),
    homeworkKind: text("homework_kind").notNull().default("routine"),
    targetMinutes: numeric("target_minutes", { mode: "number" }).notNull().default(60),
    estimatedSeconds: numeric("estimated_seconds", { mode: "number" }).notNull(),
    status: text("status").notNull().default("assigned"),
    createdByUserId: uuid("created_by_user_id").references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("session_prework_plans_session_idx").on(table.sessionId)],
);

export const homeworkWeaknessGroupsTable = pgTable(
  "homework_weakness_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessionsTable.id),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => attemptsTable.id),
    skill: text("skill").notNull(),
    domain: text("domain").notNull().default(""),
    missCount: numeric("miss_count", { mode: "number" }).notNull(),
    priority: numeric("priority", { mode: "number" }).notNull(),
    bankQuestionIds: jsonb("bank_question_ids").$type<string[]>().notNull().default([]),
    questionIds: jsonb("question_ids").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("homework_weakness_groups_session_attempt_idx").on(
      table.sessionId,
      table.attemptId,
    ),
  ],
);

export const remediationRetriesTable = pgTable("remediation_retries", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: uuid("session_id")
    .notNull()
    .references(() => sessionsTable.id),
  sourceAttemptId: uuid("source_attempt_id")
    .notNull()
    .references(() => attemptsTable.id),
  sourceBankQuestionId: uuid("source_bank_question_id").references(
    () => bankQuestionsTable.id,
  ),
  sourceQuestionId: uuid("source_question_id").references(() => questionsTable.id),
  retryBankQuestionId: uuid("retry_bank_question_id").references(
    () => bankQuestionsTable.id,
  ),
  retryQuestionId: uuid("retry_question_id").references(() => questionsTable.id),
  source: text("source").notNull(),
  blockedReason: text("blocked_reason"),
  studentAnswer: text("student_answer"),
  correct: boolean("correct"),
  outcome: text("outcome").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

/** Acknowledged shared-room overlaps. A moved session changes the key and alerts again. */
export const sharedMeetOverlapResolutionsTable = pgTable(
  "shared_meet_overlap_resolutions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    overlapKey: text("overlap_key").notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedByUserId: uuid("resolved_by_user_id").references(() => usersTable.id),
  },
  (table) => [
    uniqueIndex("shared_meet_overlap_resolutions_key_idx").on(table.overlapKey),
  ],
);

/** Pending Wise SAT purchases. Credits are granted after a verified Wise credit or an administrator marks the order paid. */
export const wiseOrdersTable = pgTable(
  "wise_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientUserId: uuid("client_user_id")
      .notNull()
      .references(() => usersTable.id),
    tutorKey: text("tutor_key").notNull(),
    productId: uuid("product_id")
      .notNull()
      .references(() => satProductsTable.id),
    paymentId: uuid("payment_id").references(() => paymentsTable.id),
    invoiceId: uuid("invoice_id").references(() => invoicesTable.id),
    durationHours: numeric("duration_hours", { mode: "number" }).notNull(),
    amountCents: numeric("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull().default("USD"),
    status: text("status").notNull().default("pending"),
    referenceCode: text("reference_code").notNull(),
    allocations: jsonb("allocations")
      .$type<Array<{ tutorKey: string; hours: number; hourSlug: string }>>()
      .notNull()
      .default([]),
    wiseTransactionId: text("wise_transaction_id"),
    verificationSource: text("verification_source"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    paidBy: uuid("paid_by").references(() => usersTable.id),
    canceledBy: uuid("canceled_by").references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("wise_orders_reference_code_idx").on(table.referenceCode),
    uniqueIndex("wise_orders_payment_id_idx").on(table.paymentId),
    uniqueIndex("wise_orders_wise_transaction_id_idx")
      .on(table.wiseTransactionId)
      .where(sql`${table.wiseTransactionId} is not null`),
  ],
);

export const insertCurriculumBlockSchema =
  createInsertSchema(curriculumBlocksTable).omit({
    id: true,
    createdAt: true,
    updatedAt: true,
  });
export type AppUser = typeof usersTable.$inferSelect;
export type Attempt = typeof attemptsTable.$inferSelect;
export type PortalAccessGrant = typeof portalAccessGrantsTable.$inferSelect;
export type BankQuestion = typeof bankQuestionsTable.$inferSelect;
export type ExamSourceCollection = typeof examSourceCollectionsTable.$inferSelect;
