/** Specialty tags shown on SAT pricing cards and tutor listings. */
export const SAT_TUTOR_SPECIALTY_TAGS: Record<string, readonly string[]> = {
  xavier: ["SAT Math", "College Counseling"],
  eunice: ["SAT English", "English Learning"],
  nika: ["SAT English", "English Learning"],
  "sophia-lamas": ["SAT English"],
};

const TAGS_BY_NAME: Record<string, readonly string[]> = {
  "xavier morales": SAT_TUTOR_SPECIALTY_TAGS.xavier!,
  xavier: SAT_TUTOR_SPECIALTY_TAGS.xavier!,
  "eunice chon": SAT_TUTOR_SPECIALTY_TAGS.eunice!,
  eunice: SAT_TUTOR_SPECIALTY_TAGS.eunice!,
  "nika raiffe": SAT_TUTOR_SPECIALTY_TAGS.nika!,
  nika: SAT_TUTOR_SPECIALTY_TAGS.nika!,
  "sophia lamas": SAT_TUTOR_SPECIALTY_TAGS["sophia-lamas"]!,
  sophia: SAT_TUTOR_SPECIALTY_TAGS["sophia-lamas"]!,
};

export function satTutorSpecialtyTags(tutorKey: string | null | undefined): string[] {
  if (!tutorKey) return [];
  return [...(SAT_TUTOR_SPECIALTY_TAGS[tutorKey] ?? [])];
}

export function satTutorSpecialtyTagsForName(name: string | null | undefined): string[] {
  const normalized = name?.trim().toLowerCase().replace(/\s+/g, " ") ?? "";
  return [...(TAGS_BY_NAME[normalized] ?? [])];
}

export function satTutorSpecialtyLabel(tutorKey: string | null | undefined): string | null {
  const tags = satTutorSpecialtyTags(tutorKey);
  return tags.length > 0 ? tags.join(" · ") : null;
}
