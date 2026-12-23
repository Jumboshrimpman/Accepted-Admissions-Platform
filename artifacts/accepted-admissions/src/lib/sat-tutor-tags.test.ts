import assert from "node:assert/strict";
import test from "node:test";
import {
  satTutorSpecialtyLabel,
  satTutorSpecialtyTags,
  satTutorSpecialtyTagsForName,
} from "./sat-tutor-tags.ts";

test("SAT specialty tags name Xavier for math and Eunice and Nika for English", () => {
  assert.deepEqual(satTutorSpecialtyTags("xavier"), ["SAT Math"]);
  assert.deepEqual(satTutorSpecialtyTags("eunice"), ["SAT English", "English Learning"]);
  assert.deepEqual(satTutorSpecialtyTags("nika"), ["SAT English", "English Learning"]);
  assert.deepEqual(satTutorSpecialtyTags("sophia-lamas"), []);
  assert.equal(satTutorSpecialtyLabel("xavier"), "SAT Math");
  assert.equal(satTutorSpecialtyLabel("eunice"), "SAT English · English Learning");
  assert.deepEqual(satTutorSpecialtyTagsForName("Xavier Morales"), ["SAT Math"]);
  assert.deepEqual(satTutorSpecialtyTagsForName("Eunice Chon"), ["SAT English", "English Learning"]);
  assert.deepEqual(satTutorSpecialtyTagsForName("Nika Raiffe"), ["SAT English", "English Learning"]);
});
