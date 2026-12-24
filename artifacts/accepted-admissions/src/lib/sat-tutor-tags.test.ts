import assert from "node:assert/strict";
import test from "node:test";
import {
  satTutorSpecialtyLabel,
  satTutorSpecialtyTags,
  satTutorSpecialtyTagsForName,
} from "./sat-tutor-tags.ts";

test("SAT specialty tags name Xavier for math and counseling, Sophia for English, and Eunice and Nika for English", () => {
  assert.deepEqual(satTutorSpecialtyTags("xavier"), ["SAT Math", "College Counseling"]);
  assert.deepEqual(satTutorSpecialtyTags("eunice"), ["SAT English", "English Learning"]);
  assert.deepEqual(satTutorSpecialtyTags("nika"), ["SAT English", "English Learning"]);
  assert.deepEqual(satTutorSpecialtyTags("sophia-lamas"), ["SAT English"]);
  assert.equal(satTutorSpecialtyLabel("xavier"), "SAT Math · College Counseling");
  assert.equal(satTutorSpecialtyLabel("eunice"), "SAT English · English Learning");
  assert.equal(satTutorSpecialtyLabel("sophia-lamas"), "SAT English");
  assert.deepEqual(satTutorSpecialtyTagsForName("Xavier Morales"), ["SAT Math", "College Counseling"]);
  assert.deepEqual(satTutorSpecialtyTagsForName("Eunice Chon"), ["SAT English", "English Learning"]);
  assert.deepEqual(satTutorSpecialtyTagsForName("Nika Raiffe"), ["SAT English", "English Learning"]);
  assert.deepEqual(satTutorSpecialtyTagsForName("Sophia Lamas"), ["SAT English"]);
});
