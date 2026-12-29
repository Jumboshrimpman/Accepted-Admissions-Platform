/**
 * Original hard Transitions and Rhetorical Synthesis drafts for Taito's
 * 2027 Term 3 Expression of Ideas drilling. Not copied from College Board,
 * Bluebook, or any published practice item.
 */

export type Term3ExpressionDraft = {
  stimulus: string;
  prompt: string;
  correct: string;
  wrong: [string, string, string];
  explanation: string;
  note: string;
  domain: "Expression of Ideas";
  skill: "Transitions" | "Rhetorical Synthesis";
};

const EXPR = "Expression of Ideas" as const;
const TRANS =
  "Which choice completes the text with the most logical transition?";
const notesIntro =
  "While researching a topic, a student has taken the following notes:";

function goal(sentence: string): string {
  return `${sentence} Which choice most effectively uses relevant information from the notes to accomplish this goal?`;
}

function t(
  stimulus: string,
  correct: string,
  wrong: [string, string, string],
  explanation: string,
  note: string,
): Term3ExpressionDraft {
  return {
    stimulus,
    prompt: TRANS,
    correct,
    wrong,
    explanation,
    note,
    domain: EXPR,
    skill: "Transitions",
  };
}

function s(
  notes: string,
  goalSentence: string,
  correct: string,
  wrong: [string, string, string],
  explanation: string,
  note: string,
): Term3ExpressionDraft {
  return {
    stimulus: `${notesIntro}\n${notes}`,
    prompt: goal(goalSentence),
    correct,
    wrong,
    explanation,
    note,
    domain: EXPR,
    skill: "Rhetorical Synthesis",
  };
}

export const TAITO_TERM3_EXPRESSION_DRAFTS: readonly Term3ExpressionDraft[] = [
  t(
    "The night survey missed two of the six marsh transects, and the 2026 total therefore sat below the 2019 baseline. ___ the park dropped the night survey from the 2027 protocol and kept the daytime counts.",
    "Accordingly,",
    ["However,", "For instance,", "Meanwhile,"],
    "Dropping the night survey follows from the missed transects and the low total, so Accordingly marks a result. However would oppose that decision, For instance would need an example of the missed work, and Meanwhile would set a simultaneous action beside the low total rather than a consequence of it.",
    "Hard transition: a protocol change is a consequence of a short count, not a contrast, an example, or a simultaneous action.",
  ),
  t(
    "The inland peat cores held abundant pollen from the wet interval dated to the twelfth century. ___ the coastal cores from that same decade held almost none of that pollen.",
    "By contrast,",
    ["Similarly,", "Therefore,", "For example,"],
    "The coastal cores lack the pollen the inland cores hold, so By contrast marks the difference. Similarly would claim a match, Therefore would treat the coastal absence as a result of the inland abundance, and For example would make the coastal cores an instance of the inland finding.",
    "Hard transition: two core sets from the same decade disagree, so the link is contrast rather than similarity, result, or example.",
  ),
  t(
    "The conservator changed one setting on the paper wash and left the rest of the bath as it was. ___ she lowered the water from 22°C to 16°C and did not alter the soak time.",
    "Specifically,",
    ["However,", "Meanwhile,", "Consequently,"],
    "The second sentence names the one setting that changed, so Specifically narrows the first claim. However would oppose the unchanged bath, Meanwhile would introduce a separate action, and Consequently would treat the temperature drop as a result of leaving the bath otherwise unchanged.",
    "Hard transition: the temperature change specifies the one altered setting, so the link is specification rather than contrast, simultaneity, or result.",
  ),
  t(
    "Several harbor rules already limit night work along the eelgrass beds. ___ no pile driving is allowed after 9 p.m. within 200 meters of those beds.",
    "For example,",
    ["Nevertheless,", "Similarly,", "Therefore,"],
    "The pile-driving ban is one instance of the night-work limits, so For example introduces that instance. Nevertheless would concede an obstacle the first sentence does not raise, Similarly would need a second matching rule rather than a subset, and Therefore would treat the ban as a result of the broader limits.",
    "Hard transition: a pile-driving ban is one case of the night-work limits, so the link is an example rather than concession, similarity, or result.",
  ),
  t(
    "The alloy loses ductility once carbide fills the grain boundaries. ___ it becomes brittle after that carbide network has formed.",
    "In other words,",
    ["However,", "For example,", "Meanwhile,"],
    "Brittleness after the carbide network forms restates the loss of ductility, so In other words marks the restatement. However would invent a contrast, For example would treat brittleness as one case rather than the same claim, and Meanwhile would set the two sentences as simultaneous events.",
    "Hard transition: brittleness restates lost ductility, so the link is restatement rather than contrast, example, or simultaneity.",
  ),
  t(
    "On Monday the surveyors set the datum and checked it against the tide staff. ___ they ran the leveling loop on Tuesday, using that same datum.",
    "Next,",
    ["However,", "For example,", "Similarly,"],
    "The leveling loop follows the Monday datum check in time, so Next marks sequence. However would oppose the check, For example would make the loop an instance of setting the datum, and Similarly would claim the two days did the same work.",
    "Hard transition: Tuesday's loop follows Monday's datum check, so the link is sequence rather than contrast, example, or similarity.",
  ),
  t(
    "The 1911 catalog lists the brass quadrant and the spare vernier that the observatory still owns. ___ it records a cracked horizon glass that the 1908 list omitted.",
    "Moreover,",
    ["However,", "For example,", "Therefore,"],
    "The cracked glass is a further catalog fact, not a reversal of the quadrant and vernier, so Moreover adds it. However would oppose the earlier list, For example would make the glass an instance of the quadrant or vernier, and Therefore would treat the glass as a result of those listings.",
    "Hard transition: the cracked glass is an additional catalog fact, so the link is addition rather than contrast, example, or result.",
  ),
  t(
    "Because the kiln atmosphere stayed oxidizing through the soak, the iron in the clay body formed hematite rather than magnetite. ___ the fired tiles came out red instead of gray.",
    "Consequently,",
    ["Nevertheless,", "For instance,", "Likewise,"],
    "The red color follows from hematite forming in the oxidizing soak, so Consequently marks the result. Nevertheless would concede an obstacle, For instance would need an example of hematite, and Likewise would need a parallel firing rather than this color outcome.",
    "Hard transition: red tiles follow from hematite in an oxidizing soak, so the link is result rather than concession, example, or similarity.",
  ),
  t(
    "The lab did not rinse the tissue slides in distilled water before staining. ___ it soaked them in a buffered saline so the cells would not swell.",
    "Instead,",
    ["Therefore,", "Similarly,", "For example,"],
    "The saline soak replaces the distilled rinse, so Instead marks the substitution. Therefore would treat the soak as a result of skipping the rinse, Similarly would claim the two liquids do the same work, and For example would make the soak an instance of the skipped rinse.",
    "Hard transition: a saline soak replaces a distilled rinse, so the link is substitution rather than result, similarity, or example.",
  ),
  t(
    "The night crew logged water temperature at the intake every hour through the ebb tide. ___ a second crew mapped the warm plume from a skiff on that same tide.",
    "Meanwhile,",
    ["Therefore,", "For example,", "In other words,"],
    "The two crews' work happens on the same tide, so Meanwhile sets the plume mapping beside the temperature logging. Therefore would make the mapping a result of the logging, For example would make the mapping an instance of the logging, and In other words would claim the mapping restates the temperature log.",
    "Hard transition: two crews work on the same tide, so the link is simultaneity rather than result, example, or restatement.",
  ),
  t(
    "The archive lost power for six hours, and the cold room rose four degrees before the generator started. ___ the wax seals on the treaty boxes stayed intact.",
    "Nevertheless,",
    ["Therefore,", "For example,", "Similarly,"],
    "The seals holding is unexpected after the temperature rise, so Nevertheless marks that concession. Therefore would treat the intact seals as a result of the outage, For example would make the seals an instance of the outage, and Similarly would claim the seals matched the room's rise.",
    "Hard transition: intact seals after a cold-room rise are a concession, not a result, an example, or a similarity.",
  ),
  t(
    "The 1880 reprint departs from the 1762 plate in more than the paper stock. ___ the engraver reversed the coastline and dropped the sounding numbers.",
    "Specifically,",
    ["However,", "Meanwhile,", "Therefore,"],
    "The reversed coastline and missing soundings name the departure the first sentence announces, so Specifically narrows that claim. However would oppose the departure, Meanwhile would introduce a separate event, and Therefore would treat the engraving changes as a result of the paper stock.",
    "Hard transition: reversed coastline and dropped soundings specify the reprint's departure, so the link is specification rather than contrast, simultaneity, or result.",
  ),
  t(
    "The 2004 cores from the north basin show a jump in charcoal at 40 centimeters. ___ the 2006 cores from the south basin show that same jump at 40 centimeters.",
    "Likewise,",
    ["However,", "For example,", "Therefore,"],
    "The south-basin cores repeat the north-basin charcoal jump, so Likewise marks the parallel. However would invent a contrast, For example would make the south cores an instance rather than a match, and Therefore would treat the south jump as a result of the north jump.",
    "Hard transition: the south-basin charcoal jump matches the north-basin jump, so the link is similarity rather than contrast, example, or result.",
  ),
  t(
    "Granted, the new coating slowed corrosion in the salt-spray cabinet. ___ it also trapped moisture at the rivet heads, and those heads pitted within a month.",
    "However,",
    ["Therefore,", "For example,", "Similarly,"],
    "Pitting at the rivet heads cuts against the slowed corrosion, so However marks the contrast after the concession. Therefore would treat the pitting as a result of the slowed corrosion, For example would make the pitting an instance of that slowing, and Similarly would claim the pitting matched the slower corrosion.",
    "Hard transition: rivet pitting opposes the coating's slower corrosion, so the link is contrast rather than result, example, or similarity.",
  ),
  t(
    "The town wanted the ferry landing usable at low tide, when the old ramp ended above the water. ___ the engineers lengthened the ramp and added a floating pontoon.",
    "To that end,",
    ["However,", "For example,", "Meanwhile,"],
    "Lengthening the ramp and adding a pontoon serve the stated aim of a usable low-tide landing, so To that end marks purpose. However would oppose that aim, For example would make the construction an instance of wanting the landing usable, and Meanwhile would set the work as a simultaneous unrelated action.",
    "Hard transition: ramp and pontoon work serve the low-tide landing aim, so the link is purpose rather than contrast, example, or simultaneity.",
  ),
  t(
    "The untreated plots lost 18 percent of their seedlings in the first frost. ___ the plots under the mesh lost 4 percent in that same frost.",
    "By comparison,",
    ["Therefore,", "For example,", "In other words,"],
    "The mesh plots' 4 percent loss is set against the untreated 18 percent, so By comparison marks the measured difference. Therefore would treat the mesh loss as a result of the untreated loss, For example would make the mesh plots an instance of the untreated plots, and In other words would claim 4 percent restates 18 percent.",
    "Hard transition: mesh and untreated frost losses are set side by side, so the link is comparison rather than result, example, or restatement.",
  ),
  t(
    "The ordinance restricts several kinds of night lighting on the dunes. ___ it bans unshielded floodlights on the seaward face, where the beam would reach the beach.",
    "In particular,",
    ["However,", "Therefore,", "Meanwhile,"],
    "The floodlight ban singles out one of the restricted kinds of night lighting, so In particular narrows the ordinance. However would oppose the restrictions, Therefore would treat the ban as a result of them, and Meanwhile would set the ban as a separate simultaneous rule.",
    "Hard transition: the floodlight ban singles out one dune-lighting restriction, so the link is particularization rather than contrast, result, or simultaneity.",
  ),
  t(
    "The enzyme samples must stay below 4°C from the dock until the assay begins. ___ the readings drift and cannot be compared with the frozen baseline.",
    "Otherwise,",
    ["Similarly,", "For example,", "In other words,"],
    "Drift is what happens if the samples do not stay below 4°C, so Otherwise marks that alternative. Similarly would claim the drift matches the cold storage, For example would make the drift an instance of staying cold, and In other words would claim the drift restates the storage rule.",
    "Hard transition: assay drift is the outcome if the cold-storage rule is not kept, so the link is otherwise rather than similarity, example, or restatement.",
  ),
  t(
    "The committee declined to reopen the 1994 housing count. ___ the missing waterfront cards had already been restored in the 1996 revision, and a second recount would not change the published total.",
    "After all,",
    ["However,", "For example,", "Meanwhile,"],
    "The restored cards and the unchanged total give the reason for declining a recount, so After all introduces that reason. However would oppose the decline, For example would make the restoration an instance of declining, and Meanwhile would set the restoration as a simultaneous unrelated event.",
    "Hard transition: restored cards explain why the recount was declined, so the link is a supporting reason rather than contrast, example, or simultaneity.",
  ),
  t(
    "The first glaze crawled away from the rim, and the second glaze blistered in the same kiln. ___ the studio kept the clay body, because both faults tracked the firing rather than the clay.",
    "Still,",
    ["Therefore,", "For example,", "Similarly,"],
    "Keeping the clay body continues despite two glaze faults, so Still marks that persistence. Therefore would treat keeping the clay as a result of the faults, For example would make the clay an instance of the faults, and Similarly would claim keeping the clay matched the crawling and blistering.",
    "Hard transition: the studio keeps the clay despite two glaze faults, so the link is persistence rather than result, example, or similarity.",
  ),
  s(
    "- The 2007 cadastral sheet of Alder Ridge uses a 1:1,000 scale.\n- The 1999 cadastral sheet of Alder Ridge uses a 1:4,000 scale.\n- Both sheets mark the stone well beside the ridge road.\n- The 2007 sheet marks a springhouse north of the well.\n- The 1999 sheet leaves that springhouse unmarked.\n- A clerk laminated both sheets in 2011.",
    "The student wants to present the 2007 sheet's finer scale together with a ridge feature that sheet shows and the 1999 sheet does not.",
    "The 2007 sheet uses a finer scale than the 1999 sheet and marks a springhouse north of the well that the 1999 sheet leaves unmarked.",
    [
      "The 1999 sheet and the 2007 sheet both mark the stone well beside the ridge road.",
      "The 2007 sheet uses a finer scale than the 1999 sheet, and both sheets mark the stone well.",
      "A clerk laminated both cadastral sheets in 2011.",
    ],
    "The goal needs the finer 2007 scale and a feature the 1999 sheet leaves unmarked, which is the springhouse. The shared well is accurate but does not supply that feature, pairing the scale with the well still never names the springhouse, and the 2011 lamination never describes either sheet's ridge features.",
    "Hard synthesis: the finer scale and the springhouse must travel together, while the shared well and the later lamination miss the goal.",
  ),
  s(
    "- Most of the watched kelp canopy thinned in September.\n- The shaded cove of that canopy kept its density through September.\n- Dive teams reached the outer fringe and did not enter the shaded cove.\n- A grant paid for the dive boat in July.\n- Outer-fringe water in September matched the lab warming model.\n- The September count of new kelp recruits on the outer fringe rose.",
    "The student wants to qualify the September thinning report by pairing it with the part of the canopy that kept its density and with the limit on where the dive teams went.",
    "Most of the watched kelp canopy thinned in September, but the shaded cove kept its density, and the dive teams did not enter that cove.",
    [
      "Most of the watched kelp canopy thinned in September, and outer-fringe water in September matched the lab warming model.",
      "The September count of new kelp recruits on the outer fringe rose, and a grant paid for the dive boat in July.",
      "The shaded cove kept its density through September, and the dive teams reached the outer fringe.",
    ],
    "Qualifying the thinning report takes the September thinning, the shaded cove that kept its density, and the teams' failure to enter that cove. The temperature sentence never names the intact cove, the recruit count and the grant never touch the report, and the density-plus-outer-fringe sentence leaves out both the thinning and the limit on the cove.",
    "Hard synthesis: the thinning report is qualified when the cove's density and the dive teams' limit stay with it.",
  ),
  s(
    "- Composer Lina Okada wrote the 1934 string quartet in Osaka.\n- The quartet's slow movement quotes a work song from the Seto Inland Sea.\n- Okada's 1931 piano suite does not quote that work song.\n- The quartet premiered in Kyoto in 1935.\n- A 1936 review in a Tokyo daily praised the slow movement.\n- Okada taught harmony at a municipal school from 1932 to 1938.",
    "The student wants to introduce the 1934 quartet by naming its composer and the source of the slow movement's quotation, while noting that an earlier Okada work does not use that source.",
    "Lina Okada's 1934 string quartet quotes a Seto Inland Sea work song in its slow movement, a source her 1931 piano suite does not use.",
    [
      "Lina Okada's 1934 string quartet premiered in Kyoto in 1935, and a 1936 Tokyo review praised the slow movement.",
      "Lina Okada taught harmony at a municipal school from 1932 to 1938.",
      "The slow movement of the 1934 quartet quotes a Seto Inland Sea work song, and a 1936 review praised that movement.",
    ],
    "The goal needs the composer, the work-song source, and the contrast with the 1931 suite. The premiere and the review never name the unused suite, the teaching years never introduce the quartet, and the quotation plus the review still leave out the 1931 contrast.",
    "Hard synthesis: composer, quotation source, and the earlier suite's omission must appear together.",
  ),
  s(
    "- In 2018 the city planted 40 elms along the canal towpath.\n- By 2022, 31 of those elms were still living.\n- In the same years the city planted 40 maples on the inland streets.\n- By 2022, 18 of those maples were still living.\n- The towpath plantings were watered twice a week in the first summer.\n- The inland plantings were watered once a week in the first summer.",
    "The student wants to contrast the 2022 survival of the two 2018 plantings.",
    "Of the 40 elms planted along the canal towpath in 2018, 31 were still living in 2022, while 18 of the 40 inland maples planted that year were still living.",
    [
      "In 2018 the city planted 40 elms along the canal towpath and 40 maples on the inland streets.",
      "The towpath plantings were watered twice a week in the first summer, and the inland plantings were watered once a week.",
      "By 2022, 31 of the canal elms were still living.",
    ],
    "The contrast needs both 2022 survival counts. The shared planting year and the watering schedules do not report survival, and the elm count alone leaves out the maple comparison.",
    "Hard synthesis: a survival contrast requires both 2022 counts, not the planting year, the watering, or one species alone.",
  ),
  s(
    "- Archaeologist Mei Chen excavated a kiln site at Willow Bend in 2016.\n- The kiln's wasters include bowls with a copper-green glaze.\n- Nearby domestic pits held unglazed cooking jars and no copper-green bowls.\n- Chen dated the kiln's last firing to the late thirteenth century.\n- A 2019 soil core from the pit field showed no kiln slag.\n- The county museum displayed three of the copper-green bowls in 2021.",
    "The student wants to distinguish the kiln's output from the pottery found in the nearby domestic pits.",
    "The Willow Bend kiln's wasters include copper-green glazed bowls, while nearby domestic pits held unglazed cooking jars and no copper-green bowls.",
    [
      "Mei Chen excavated the Willow Bend kiln in 2016 and dated its last firing to the late thirteenth century.",
      "A 2019 soil core from the pit field showed no kiln slag.",
      "The county museum displayed three of the copper-green bowls in 2021.",
    ],
    "The distinction needs the kiln's glazed bowls set against the pits' unglazed jars and missing glaze. The excavation date, the soil core, and the museum display never compare those two assemblages.",
    "Hard synthesis: kiln wasters and domestic pits must be set against each other, not replaced by dates, cores, or museum display.",
  ),
  s(
    "- Linguist Omar Haddad recorded 12 speakers of a highland dialect in 2014.\n- Those speakers used a uvular stop that lowland speakers in the same valley did not use.\n- Haddad recorded 12 lowland speakers in 2015.\n- Both groups used the same vowel inventory.\n- A 2017 school primer printed the highland dialect in a new orthography.\n- Haddad deposited the 2014 tapes in a university archive.",
    "The student wants to report a sound the highland speakers used and the lowland speakers did not, while noting a feature the two groups shared.",
    "Highland speakers used a uvular stop that lowland speakers did not use, though both groups used the same vowel inventory.",
    [
      "Omar Haddad recorded 12 highland speakers in 2014 and 12 lowland speakers in 2015.",
      "A 2017 school primer printed the highland dialect in a new orthography.",
      "Haddad deposited the 2014 tapes in a university archive.",
    ],
    "The goal needs the uvular-stop difference and the shared vowel inventory. The recording years, the primer, and the archive deposit never name either sound pattern.",
    "Hard synthesis: the uvular-stop difference and the shared vowels must appear together.",
  ),
  s(
    "- The 2009 trial gave drought-stressed wheat a seaweed extract at tillering.\n- Treated plots yielded 4.8 tons per hectare.\n- Untreated plots in the same trial yielded 3.9 tons per hectare.\n- The extract did not change grain protein.\n- A 2011 greenhouse test used the same extract on barley.\n- The farm bought a new seed drill in 2010.",
    "The student wants to summarize the 2009 wheat trial's yield result and the extract's lack of effect on grain protein.",
    "In the 2009 trial, drought-stressed wheat given a seaweed extract yielded 4.8 tons per hectare, against 3.9 tons on untreated plots, and the extract did not change grain protein.",
    [
      "The 2009 trial gave drought-stressed wheat a seaweed extract at tillering.",
      "A 2011 greenhouse test used the same extract on barley.",
      "Treated plots yielded 4.8 tons per hectare, and the farm bought a new seed drill in 2010.",
    ],
    "The summary needs both yields and the unchanged protein. The treatment sentence alone, the barley test, and the seed-drill purchase leave out that paired result.",
    "Hard synthesis: both wheat yields and the protein finding belong in the trial summary.",
  ),
  s(
    "- Historian Priya Raman studied ferry logs from the East Channel.\n- In 1882 the morning ferry carried an average of 40 passengers.\n- In 1896 the morning ferry carried an average of 95 passengers.\n- The 1896 boat was a steam ferry; the 1882 boat was sail-assisted.\n- Freight tonnage on the same route barely changed between those years.\n- Raman published the passenger averages in 2020.",
    "The student wants to show how morning passenger averages changed from 1882 to 1896 and to note that freight on the route did not follow that change.",
    "Morning ferry passenger averages rose from 40 in 1882 to 95 in 1896, while freight tonnage on the same route barely changed.",
    [
      "The 1896 boat was a steam ferry, and the 1882 boat was sail-assisted.",
      "Priya Raman studied East Channel ferry logs and published the passenger averages in 2020.",
      "In 1896 the morning ferry carried an average of 95 passengers.",
    ],
    "The goal needs both passenger averages and the flat freight tonnage. The boat types, Raman's publication, and the 1896 average alone leave out that contrast.",
    "Hard synthesis: both passenger averages and the unchanged freight belong together.",
  ),
  s(
    "- Materials scientist Jonah Ellis tested two coatings on steel coupons.\n- Coating A lost 12 milligrams in a 30-day salt spray.\n- Coating B lost 3 milligrams in the same spray.\n- Both coatings were applied at 80 micrometers.\n- Coating A cost less per liter than Coating B.\n- Ellis repeated the spray test in 2023 with the same ranking.",
    "The student wants to compare the salt-spray mass loss of the two coatings and note that the later repeat kept the same ranking.",
    "In the salt spray, Coating A lost 12 milligrams and Coating B lost 3 milligrams, and a 2023 repeat kept that same ranking.",
    [
      "Both coatings were applied at 80 micrometers.",
      "Coating A cost less per liter than Coating B.",
      "Coating B lost 3 milligrams in the 30-day salt spray.",
    ],
    "The comparison needs both mass-loss figures and the 2023 ranking. Equal thickness, cost, and Coating B's loss alone leave out that paired result.",
    "Hard synthesis: both mass-loss figures and the later ranking must stay together.",
  ),
  s(
    "- In 1978 the town library held 12,000 volumes.\n- In 1994 the library held 19,500 volumes.\n- The 1994 building added a children's room that the 1978 building lacked.\n- Annual visits rose from 28,000 in 1978 to 41,000 in 1994.\n- The town hired a second cataloger in 1993.\n- A 1995 bond paid for roof repairs, not for books.",
    "The student wants to report the growth in the library's holdings from 1978 to 1994 together with the new room the later building added.",
    "The library's holdings grew from 12,000 volumes in 1978 to 19,500 in 1994, and the 1994 building added a children's room that the 1978 building lacked.",
    [
      "Annual visits rose from 28,000 in 1978 to 41,000 in 1994.",
      "The town hired a second cataloger in 1993.",
      "A 1995 bond paid for roof repairs, not for books.",
    ],
    "The goal needs both volume counts and the children's room. Visit counts, the cataloger, and the roof bond never report holdings or that room.",
    "Hard synthesis: holdings growth and the new children's room must appear together.",
  ),
  s(
    "- Ecologist Soren Dahl tagged 60 juvenile salmon in the North Fork.\n- 22 of those fish were detected at the river mouth within three weeks.\n- Dahl tagged 60 juvenile salmon in the South Fork in the same month.\n- 9 of the South Fork fish were detected at the river mouth within three weeks.\n- Both forks had similar water temperatures that month.\n- A hatchery released untagged fish into the North Fork in April.",
    "The student wants to contrast how quickly tagged fish from the two forks reached the river mouth.",
    "Within three weeks, 22 of the 60 tagged North Fork salmon were detected at the river mouth, compared with 9 of the 60 tagged South Fork salmon.",
    [
      "Soren Dahl tagged 60 juvenile salmon in the North Fork and 60 in the South Fork.",
      "Both forks had similar water temperatures that month.",
      "A hatchery released untagged fish into the North Fork in April.",
    ],
    "The contrast needs both detection counts. Equal tagging numbers, similar temperatures, and the hatchery release never report how quickly the tagged fish arrived.",
    "Hard synthesis: the two river-mouth detection counts must be set against each other.",
  ),
  s(
    "- The 1924 city directory lists 18 bakeries on Mill Street.\n- The 1936 city directory lists 7 bakeries on Mill Street.\n- In 1924 most of those bakeries sold rye bread.\n- In 1936 the remaining bakeries sold more wheat bread than rye.\n- A streetcar line reached Mill Street in 1929.\n- The directory publisher moved its office in 1930.",
    "The student wants to show the drop in Mill Street bakeries between the two directories and the change in the bread most of them sold.",
    "Mill Street bakeries fell from 18 in the 1924 directory to 7 in the 1936 directory, and the remaining shops sold more wheat bread than rye, whereas most 1924 bakeries had sold rye.",
    [
      "A streetcar line reached Mill Street in 1929.",
      "The directory publisher moved its office in 1930.",
      "In 1924 most Mill Street bakeries sold rye bread.",
    ],
    "The goal needs both bakery counts and the rye-to-wheat shift. The streetcar, the publisher's move, and the 1924 rye note alone leave out that paired change.",
    "Hard synthesis: the bakery-count drop and the bread shift must appear together.",
  ),
  s(
    "- Astronomer Leila Farouk measured the 2019 brightness of variable star VZ-14.\n- VZ-14 peaked at magnitude 8.1 in March 2019.\n- It faded to magnitude 9.4 by June 2019.\n- A 2012 campaign had recorded a March peak of magnitude 8.0.\n- Farouk used the same comparison stars in 2012 and 2019.\n- A public lecture in 2020 described the star's color, not its magnitude.",
    "The student wants to describe VZ-14's 2019 fade after its March peak and to note that the 2012 March peak was similar.",
    "VZ-14 peaked at magnitude 8.1 in March 2019 and faded to magnitude 9.4 by June, while a 2012 campaign had recorded a similar March peak of magnitude 8.0.",
    [
      "Leila Farouk used the same comparison stars in 2012 and 2019.",
      "A public lecture in 2020 described the star's color, not its magnitude.",
      "VZ-14 faded to magnitude 9.4 by June 2019.",
    ],
    "The goal needs the 2019 peak, the June fade, and the similar 2012 peak. Comparison stars, the lecture, and the June magnitude alone leave out that sequence.",
    "Hard synthesis: the 2019 peak, the fade, and the similar 2012 peak belong together.",
  ),
  s(
    "- In a 2021 listening study, 30 adults heard a melody in a dry studio.\n- Those adults identified the melody's key correctly 24 times.\n- Another 30 adults heard the same melody in a reverberant hall.\n- Those adults identified the key correctly 15 times.\n- Both groups heard the melody at the same loudness.\n- The studio session lasted 20 minutes.",
    "The student wants to contrast key-identification success in the two rooms.",
    "Adults who heard the melody in the dry studio identified its key correctly 24 times, while adults who heard it in the reverberant hall did so 15 times.",
    [
      "Both groups heard the melody at the same loudness.",
      "The studio session lasted 20 minutes.",
      "Thirty adults heard a melody in a dry studio in 2021.",
    ],
    "The contrast needs both correct-identification counts. Shared loudness, session length, and the studio group size never report success in both rooms.",
    "Hard synthesis: both key-identification counts must be set against each other.",
  ),
  s(
    "- The 2015 soil survey found 2.1 percent organic matter in the west field.\n- The same survey found 3.8 percent organic matter in the east field.\n- Both fields had been in continuous corn since 2008.\n- The east field received compost each fall from 2010 to 2014.\n- The west field received none of that compost in those years.\n- A 2016 rain gauge was installed at the farm lane, not in either field.",
    "The student wants to contrast the two fields' organic-matter readings and to include the management difference that accompanied those readings.",
    "The east field, which received compost each fall from 2010 to 2014, had 3.8 percent organic matter in 2015, while the west field, which received none of that compost, had 2.1 percent.",
    [
      "Both fields had been in continuous corn since 2008.",
      "A 2016 rain gauge was installed at the farm lane, not in either field.",
      "The 2015 soil survey found 2.1 percent organic matter in the west field.",
    ],
    "The goal needs both organic-matter readings and the compost difference. Shared corn history, the rain gauge, and the west-field reading alone leave out that contrast.",
    "Hard synthesis: both organic-matter readings and the compost difference must appear together.",
  ),
  s(
    "- Translator Anika Bose compared two English versions of a 1910 Bengali essay.\n- The 1922 version keeps the essay's river metaphors.\n- The 1958 version replaces those metaphors with abstract nouns.\n- Both versions keep the essay's three-part structure.\n- Bose counted 14 river metaphors in the source essay.\n- A 1960 classroom anthology reprinted the 1958 version.",
    "The student wants to contrast how the two English versions handle the river metaphors, while noting a structural feature both versions keep.",
    "The 1922 version keeps the essay's river metaphors, while the 1958 version replaces those metaphors with abstract nouns, though both versions keep the essay's three-part structure.",
    [
      "Anika Bose counted 14 river metaphors in the source essay.",
      "A 1960 classroom anthology reprinted the 1958 version.",
      "Both English versions keep the essay's three-part structure.",
    ],
    "The goal needs the metaphor contrast and the shared three-part structure. The metaphor count, the anthology, and the shared structure alone leave out how the versions differ.",
    "Hard synthesis: the metaphor contrast and the shared structure must appear together.",
  ),
  s(
    "- In 2001 the wetland board counted 110 nesting herons on Reed Island.\n- In 2013 the board counted 46 nesting herons on Reed Island.\n- Between those counts the island's reed beds shrank by one third.\n- A 2014 planting restored some reeds along the north shore.\n- The board used the same aerial method in 2001 and 2013.\n- A visitor trail opened on the mainland in 2009.",
    "The student wants to report the drop in nesting herons and the reed-bed loss recorded between the two counts.",
    "Nesting herons on Reed Island fell from 110 in 2001 to 46 in 2013, and between those counts the island's reed beds shrank by one third.",
    [
      "The board used the same aerial method in 2001 and 2013.",
      "A visitor trail opened on the mainland in 2009.",
      "A 2014 planting restored some reeds along the north shore.",
    ],
    "The goal needs both heron counts and the reed-bed loss. The shared method, the mainland trail, and the later planting leave out that paired decline.",
    "Hard synthesis: both heron counts and the reed-bed loss must appear together.",
  ),
  s(
    "- Chemist Rafael Ito measured caffeine in 20 samples of a roasted blend.\n- The mean caffeine content was 11.2 milligrams per gram.\n- Ito measured caffeine in 20 samples of an unroasted lot of the same beans.\n- That unroasted lot had a mean of 12.0 milligrams per gram.\n- Roast loss of mass was about 15 percent.\n- The lab calibrated the chromatograph each Monday.",
    "The student wants to compare the mean caffeine readings of the roasted blend and the unroasted lot.",
    "The roasted blend averaged 11.2 milligrams of caffeine per gram, while the unroasted lot of the same beans averaged 12.0 milligrams per gram.",
    [
      "Roast loss of mass was about 15 percent.",
      "The lab calibrated the chromatograph each Monday.",
      "Chemist Rafael Ito measured caffeine in 20 samples of a roasted blend.",
    ],
    "The comparison needs both mean caffeine readings. Roast mass loss, calibration, and the roasted sample count leave out the unroasted mean.",
    "Hard synthesis: both caffeine means must be set against each other.",
  ),
  s(
    "- The 1988 mural on the civic hall used a lime plaster ground.\n- By 2010, salts had lifted paint along the lower two meters of that mural.\n- Conservators removed the salts with a poultice in 2011.\n- After the poultice, the lifted paint was reattached.\n- The upper register of the mural had stayed stable through 2010.\n- The hall replaced its roof drains in 2012.",
    "The student wants to describe the 2010 damage to the mural and the two conservation steps that followed.",
    "By 2010, salts had lifted paint along the lower two meters of the 1988 mural; in 2011 conservators removed those salts with a poultice and then reattached the lifted paint.",
    [
      "The 1988 mural on the civic hall used a lime plaster ground.",
      "The upper register of the mural had stayed stable through 2010.",
      "The hall replaced its roof drains in 2012.",
    ],
    "The goal needs the 2010 salt damage and both 2011 steps. The plaster ground, the stable upper register, and the 2012 drains never describe that damage and repair.",
    "Hard synthesis: the salt damage and both conservation steps must appear together.",
  ),
  s(
    "- In a 2018 orchard trial, pear trees on rootstock R1 reached 3.2 meters in five years.\n- Pear trees on rootstock R2 reached 2.4 meters in those same five years.\n- Fruit mass per tree was similar on the two rootstocks.\n- R1 trees needed a taller ladder at harvest.\n- The trial used 24 trees on each rootstock.\n- A 2019 frost damaged blossoms but did not change the height ranking.",
    "The student wants to contrast the five-year heights of the two rootstocks and note that fruit mass per tree was similar.",
    "After five years, pear trees on rootstock R1 reached 3.2 meters and trees on rootstock R2 reached 2.4 meters, while fruit mass per tree was similar on the two rootstocks.",
    [
      "The trial used 24 trees on each rootstock.",
      "R1 trees needed a taller ladder at harvest.",
      "A 2019 frost damaged blossoms but did not change the height ranking.",
    ],
    "The goal needs both heights and the similar fruit mass. Tree counts, ladder height, and the frost note leave out that paired height result.",
    "Hard synthesis: both rootstock heights and the similar fruit mass must appear together.",
  ),
];
