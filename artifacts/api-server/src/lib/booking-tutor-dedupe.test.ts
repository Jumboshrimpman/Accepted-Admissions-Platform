import assert from "node:assert/strict";
import test from "node:test";
import { SOPHIA_LAMAS_TUTOR_EMAIL } from "./admin-calendar-fallback.ts";
import { dedupeBookingTutorsByName } from "./booking-tutor-dedupe.ts";

test("booking tutor list keeps one Sophia Lamas and prefers the canonical connected record", () => {
  const tutors = dedupeBookingTutorsByName([
    {
      id: "sophia-disconnected",
      name: "Sophia Lamas",
      email: "sophia-lamas-avail@example.invalid",
      calendarStatus: "disconnected",
      userId: "user-disconnected",
    },
    {
      id: "sophia-canonical",
      name: "Sophia Lamas",
      email: SOPHIA_LAMAS_TUTOR_EMAIL,
      calendarStatus: "connected",
      userId: "user-canonical",
    },
    {
      id: "xavier",
      name: "Xavier Morales",
      email: "xavier.rmz6@gmail.com",
      calendarStatus: "disconnected",
      userId: "user-xavier",
    },
  ]);

  assert.deepEqual(
    tutors.map((tutor) => tutor.id),
    ["sophia-canonical", "xavier"],
  );
  assert.equal(tutors.filter((tutor) => tutor.name === "Sophia Lamas").length, 1);
});

test("when no canonical Sophia email is present, the connected Sophia record wins", () => {
  const tutors = dedupeBookingTutorsByName([
    {
      id: "sophia-a",
      name: "Sophia Lamas",
      email: "sophia-lamas-avail@example.invalid",
      calendarStatus: "disconnected",
      userId: "user-a",
    },
    {
      id: "sophia-b",
      name: "Sophia Lamas",
      email: "sophia-lamas-busy@example.invalid",
      calendarStatus: "connected",
      userId: "user-b",
    },
  ]);

  assert.equal(tutors.length, 1);
  assert.equal(tutors[0]?.id, "sophia-b");
});
