-- Deterministic demo seed. Safe to run repeatedly: every insert is keyed and
-- uses ON CONFLICT DO NOTHING. IDs are fixed so demo links stay stable.

insert into courses (id, name, code)
values (
  '11111111-1111-4111-8111-111111111111',
  'English 10 — Persuasive Writing',
  'ENG10-2026'
)
on conflict (id) do nothing;

insert into assignments (id, course_id, title, instructions, min_words, due_at)
values
  (
    '22222222-2222-4222-8222-222222222221',
    '11111111-1111-4111-8111-111111111111',
    'The Case for a Four-Day School Week',
    'Write a persuasive essay for the school board arguing for or against a four-day school week. State a clear position, support it with at least two specific pieces of evidence, organize your reasoning into paragraphs, and close by addressing what your proposal would change for students and families.',
    250,
    now() + interval '7 days'
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    '11111111-1111-4111-8111-111111111111',
    'Letter to the City Council: Local Climate Action',
    'Write a formal letter to the city council proposing one concrete local climate action. Explain why it matters for this city, support it with local evidence or realistic cost figures, acknowledge one likely objection and answer it, and keep a formal tone suitable for a public official.',
    250,
    now() + interval '14 days'
  )
on conflict (id) do nothing;

insert into rubrics (id, assignment_id, version, is_active)
values
  ('33333333-3333-4333-8333-333333333331', '22222222-2222-4222-8222-222222222221', 1, true),
  ('33333333-3333-4333-8333-333333333332', '22222222-2222-4222-8222-222222222222', 1, true)
on conflict (assignment_id, version) do nothing;

-- Assignment 1 rubric: four criteria, 0–4 points each.
insert into rubric_criteria (id, rubric_id, position, name, description, max_points, level_descriptors)
values
  (
    '44444444-4444-4444-8444-444444440101',
    '33333333-3333-4333-8333-333333333331',
    0,
    'Thesis & Position',
    'States a clear, arguable position on the four-day school week and previews the reasons.',
    4,
    $json$[
      {"level":0,"points":0,"label":"No evidence","descriptor":"No identifiable position on the four-day school week; the response may restate the prompt or drift off topic."},
      {"level":1,"points":1,"label":"Emerging","descriptor":"An emerging position is hinted at but vague or contradictory; the claim is not arguable and no reasons are previewed."},
      {"level":2,"points":2,"label":"Developing","descriptor":"A developing claim is present, usually in the introduction, but it is broad or partially off topic and previews reasons only loosely."},
      {"level":3,"points":3,"label":"Proficient","descriptor":"A clear, arguable thesis states a position on the four-day school week and previews two or more supporting reasons."},
      {"level":4,"points":4,"label":"Exemplary","descriptor":"A precise, compelling thesis takes a nuanced position, previews the strongest reasons, and frames a stake for students, families, or the district."}
    ]$json$::jsonb
  ),
  (
    '44444444-4444-4444-8444-444444440102',
    '33333333-3333-4333-8333-333333333331',
    1,
    'Evidence & Support',
    'Uses specific evidence, examples, data, or source references and explains how each supports the claim.',
    4,
    $json$[
      {"level":0,"points":0,"label":"No evidence","descriptor":"No evidence or examples are offered; assertions stand alone."},
      {"level":1,"points":1,"label":"Emerging","descriptor":"Minimal support: one vague example or unsupported generalization, with no explanation of how it backs the claim."},
      {"level":2,"points":2,"label":"Developing","descriptor":"Some relevant evidence appears, such as a personal example or statistic, but it is thin, generic, or only partly explained."},
      {"level":3,"points":3,"label":"Proficient","descriptor":"Specific evidence from examples, data, or source references supports each main reason, and the writer explains the connection to the claim."},
      {"level":4,"points":4,"label":"Exemplary","descriptor":"Strong, well-chosen evidence, including concrete data, sourced findings, and a counterexample, is integrated and analyzed with clear reasoning about what it proves."}
    ]$json$::jsonb
  ),
  (
    '44444444-4444-4444-8444-444444440103',
    '33333333-3333-4333-8333-333333333331',
    2,
    'Organization & Coherence',
    'Introduces the argument, develops focused body paragraphs with transitions, and closes with a purposeful conclusion.',
    4,
    $json$[
      {"level":0,"points":0,"label":"No evidence","descriptor":"No discernible structure; ideas appear as a single block or disconnected fragments."},
      {"level":1,"points":1,"label":"Emerging","descriptor":"Emerging structure with an attempt at an introduction or conclusion, but paragraphs are missing or unrelated."},
      {"level":2,"points":2,"label":"Developing","descriptor":"Developing organization with a recognizable introduction, body, and conclusion, though transitions are weak and paragraph focus drifts."},
      {"level":3,"points":3,"label":"Proficient","descriptor":"Clear organization with focused body paragraphs, a conclusion, and transitions that connect reasons and evidence."},
      {"level":4,"points":4,"label":"Exemplary","descriptor":"Skillful organization: the introduction frames the argument, body paragraphs build in a deliberate order, transitions are varied, and the conclusion synthesizes rather than repeats."}
    ]$json$::jsonb
  ),
  (
    '44444444-4444-4444-8444-444444440104',
    '33333333-3333-4333-8333-333333333331',
    3,
    'Conventions & Clarity',
    'Writes clear, grammatical prose in an appropriate academic tone with correct sentence boundaries.',
    4,
    $json$[
      {"level":0,"points":0,"label":"No evidence","descriptor":"Pervasive errors make the response difficult to read; sentence boundaries are unclear."},
      {"level":1,"points":1,"label":"Emerging","descriptor":"Frequent errors in grammar, punctuation, or spelling distract the reader, and sentences are often unclear."},
      {"level":2,"points":2,"label":"Developing","descriptor":"Meaning is clear, but run-ons, fragments, or repeated errors interrupt the flow."},
      {"level":3,"points":3,"label":"Proficient","descriptor":"Generally clear and correct prose with minor errors that do not interfere with meaning and an appropriate academic tone."},
      {"level":4,"points":4,"label":"Exemplary","descriptor":"Polished, precise prose with varied sentence structure, few or no errors, and a consistently academic tone."}
    ]$json$::jsonb
  )
on conflict (rubric_id, position) do nothing;

-- Assignment 2 rubric: four criteria, 0–4 points each.
insert into rubric_criteria (id, rubric_id, position, name, description, max_points, level_descriptors)
values
  (
    '44444444-4444-4444-8444-444444440201',
    '33333333-3333-4333-8333-333333333332',
    0,
    'Claim & Audience',
    'Makes a specific, locally relevant proposal addressed to the city council.',
    4,
    $json$[
      {"level":0,"points":0,"label":"No evidence","descriptor":"No clear proposal or audience awareness; the letter does not address the city council."},
      {"level":1,"points":1,"label":"Emerging","descriptor":"A vague proposal is stated, with little awareness that the audience is the city council."},
      {"level":2,"points":2,"label":"Developing","descriptor":"A developing proposal is understandable, but it is broad and only occasionally addresses the council priorities."},
      {"level":3,"points":3,"label":"Proficient","descriptor":"A clear, specific proposal is addressed to the city council and explains why the issue matters locally."},
      {"level":4,"points":4,"label":"Exemplary","descriptor":"A compelling, precisely scoped proposal speaks directly to the city council, anticipates its priorities, and makes a persuasive local case."}
    ]$json$::jsonb
  ),
  (
    '44444444-4444-4444-8444-444444440202',
    '33333333-3333-4333-8333-333333333332',
    1,
    'Use of Evidence',
    'Supports the proposal with relevant local evidence, figures, examples, or realistic costs.',
    4,
    $json$[
      {"level":0,"points":0,"label":"No evidence","descriptor":"No local evidence, data, or concrete examples are included."},
      {"level":1,"points":1,"label":"Emerging","descriptor":"Minimal evidence: a single vague reference with no local detail or explanation."},
      {"level":2,"points":2,"label":"Developing","descriptor":"Some evidence is included, such as one local example or number, but it is not explained or connected to the proposal."},
      {"level":3,"points":3,"label":"Proficient","descriptor":"Relevant local evidence, including figures, examples, or costs, supports the proposal and is explained."},
      {"level":4,"points":4,"label":"Exemplary","descriptor":"Credible local data and concrete examples are integrated, compared, and used to justify feasibility and impact."}
    ]$json$::jsonb
  ),
  (
    '44444444-4444-4444-8444-444444440203',
    '33333333-3333-4333-8333-333333333332',
    2,
    'Counterargument',
    'Acknowledges a likely objection and responds to it with reasoning or evidence.',
    4,
    $json$[
      {"level":0,"points":0,"label":"No evidence","descriptor":"No acknowledgment of other viewpoints."},
      {"level":1,"points":1,"label":"Emerging","descriptor":"An opposing view is mentioned only in passing, without response."},
      {"level":2,"points":2,"label":"Developing","descriptor":"A counterargument is identified, but the rebuttal is weak, generic, or unsupported."},
      {"level":3,"points":3,"label":"Proficient","descriptor":"The letter acknowledges a plausible objection and responds with relevant reasoning or evidence."},
      {"level":4,"points":4,"label":"Exemplary","descriptor":"The letter engages the strongest objection fairly, concedes what is valid, and rebuts it with specific evidence and a practical alternative."}
    ]$json$::jsonb
  ),
  (
    '44444444-4444-4444-8444-444444440204',
    '33333333-3333-4333-8333-333333333332',
    3,
    'Language & Conventions',
    'Uses a formal register appropriate to public officials, with clear and correct prose.',
    4,
    $json$[
      {"level":0,"points":0,"label":"No evidence","descriptor":"Errors and unclear sentences make the letter hard to follow; the tone is inappropriate for a public official."},
      {"level":1,"points":1,"label":"Emerging","descriptor":"Frequent errors and an inconsistent tone distract from the proposal."},
      {"level":2,"points":2,"label":"Developing","descriptor":"Meaning is generally clear, but errors and informal phrasing weaken the formal register."},
      {"level":3,"points":3,"label":"Proficient","descriptor":"Clear, mostly correct prose with a formal tone suitable for the city council and only minor errors."},
      {"level":4,"points":4,"label":"Exemplary","descriptor":"Polished, persuasive prose with a confident formal register, varied sentences, and virtually no errors."}
    ]$json$::jsonb
  )
on conflict (rubric_id, position) do nothing;

insert into students (id, course_id, name, email)
values
  ('55555555-5555-4555-8555-000000000001', '11111111-1111-4111-8111-111111111111', 'Avery Chen', 'student01@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000002', '11111111-1111-4111-8111-111111111111', 'Jordan Patel', 'student02@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000003', '11111111-1111-4111-8111-111111111111', 'Maya Rodriguez', 'student03@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000004', '11111111-1111-4111-8111-111111111111', 'Liam Nguyen', 'student04@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000005', '11111111-1111-4111-8111-111111111111', 'Sofia Rossi', 'student05@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000006', '11111111-1111-4111-8111-111111111111', 'Elijah Brooks', 'student06@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000007', '11111111-1111-4111-8111-111111111111', 'Priya Shah', 'student07@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000008', '11111111-1111-4111-8111-111111111111', 'Noah Kim', 'student08@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000009', '11111111-1111-4111-8111-111111111111', 'Amara Okafor', 'student09@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000010', '11111111-1111-4111-8111-111111111111', 'Lucas Meyer', 'student10@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000011', '11111111-1111-4111-8111-111111111111', 'Hana Sato', 'student11@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000012', '11111111-1111-4111-8111-111111111111', 'Diego Alvarez', 'student12@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000013', '11111111-1111-4111-8111-111111111111', 'Grace Thompson', 'student13@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000014', '11111111-1111-4111-8111-111111111111', 'Omar Haddad', 'student14@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000015', '11111111-1111-4111-8111-111111111111', 'Isabel Costa', 'student15@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000016', '11111111-1111-4111-8111-111111111111', 'Ethan Wright', 'student16@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000017', '11111111-1111-4111-8111-111111111111', 'Nia Johnson', 'student17@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000018', '11111111-1111-4111-8111-111111111111', 'Mateo Silva', 'student18@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000019', '11111111-1111-4111-8111-111111111111', 'Leila Rahman', 'student19@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000020', '11111111-1111-4111-8111-111111111111', 'Owen Murphy', 'student20@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000021', '11111111-1111-4111-8111-111111111111', 'Zoe Park', 'student21@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000022', '11111111-1111-4111-8111-111111111111', 'Samuel Adeyemi', 'student22@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000023', '11111111-1111-4111-8111-111111111111', 'Clara Fischer', 'student23@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000024', '11111111-1111-4111-8111-111111111111', 'Ravi Menon', 'student24@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000025', '11111111-1111-4111-8111-111111111111', 'Elena Petrova', 'student25@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000026', '11111111-1111-4111-8111-111111111111', 'Caleb Turner', 'student26@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000027', '11111111-1111-4111-8111-111111111111', 'Fatima Noor', 'student27@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000028', '11111111-1111-4111-8111-111111111111', 'Henry Walsh', 'student28@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000029', '11111111-1111-4111-8111-111111111111', 'Yara Saleh', 'student29@rubricmark.demo'),
  ('55555555-5555-4555-8555-000000000030', '11111111-1111-4111-8111-111111111111', 'Ben Carter', 'student30@rubricmark.demo')
on conflict (id) do nothing;
