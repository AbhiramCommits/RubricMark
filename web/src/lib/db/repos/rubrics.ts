import { z } from "zod";
import { query, withTransaction } from "@/lib/db/client";
import { levelDescriptorSchema } from "@/lib/validation";
import type { RubricCriterionInput } from "@/lib/validation";

export type LevelDescriptor = z.infer<typeof levelDescriptorSchema>;

export type RubricCriterion = {
  id: string;
  position: number;
  name: string;
  description: string;
  maxPoints: number;
  levelDescriptors: LevelDescriptor[];
};

export type ActiveRubric = {
  id: string;
  assignmentId: string;
  version: number;
  criteria: RubricCriterion[];
};

type RubricRow = {
  id: string;
  assignment_id: string;
  version: number;
};

type CriterionRow = {
  id: string;
  position: number;
  name: string;
  description: string;
  max_points: string;
  level_descriptors: unknown;
};

function parseDescriptors(value: unknown): LevelDescriptor[] {
  const parsed = z.array(levelDescriptorSchema).safeParse(value);
  if (!parsed.success) return [];
  return parsed.data.sort((a, b) => a.level - b.level);
}

export async function getActiveRubric(
  assignmentId: string,
): Promise<ActiveRubric | null> {
  const rubricResult = await query<RubricRow>(
    `select id, assignment_id, version
       from rubrics
      where assignment_id = $1 and is_active
      limit 1`,
    [assignmentId],
  );
  const rubric = rubricResult.rows[0];
  if (!rubric) return null;

  const criteriaResult = await query<CriterionRow>(
    `select id, position, name, description, max_points, level_descriptors
       from rubric_criteria
      where rubric_id = $1
      order by position asc`,
    [rubric.id],
  );

  return {
    id: rubric.id,
    assignmentId: rubric.assignment_id,
    version: rubric.version,
    criteria: criteriaResult.rows.map((row) => ({
      id: row.id,
      position: row.position,
      name: row.name,
      description: row.description,
      maxPoints: Number(row.max_points),
      levelDescriptors: parseDescriptors(row.level_descriptors),
    })),
  };
}

export async function rubricHasGrades(assignmentId: string): Promise<boolean> {
  const result = await query<{ exists: boolean }>(
    `select exists (
       select 1
         from criterion_scores cs
         join rubric_criteria rc on rc.id = cs.criterion_id
         join rubrics r on r.id = rc.rubric_id
        where r.assignment_id = $1
     ) as exists`,
    [assignmentId],
  );
  return result.rows[0]?.exists ?? false;
}

export type SaveRubricResult = {
  rubricId: string;
  version: number;
  createdNewVersion: boolean;
};

/**
 * Saves a rubric draft. If the active rubric already has any graded work it is
 * never mutated: a new version is inserted and activated in the same
 * transaction. Otherwise the draft is applied in place.
 */
export async function saveRubric(
  assignmentId: string,
  criteria: RubricCriterionInput[],
  actor: string,
): Promise<SaveRubricResult> {
  return withTransaction(async (client) => {
    // Serialise concurrent edits of the same assignment.
    await client.query("select id from assignments where id = $1 for update", [
      assignmentId,
    ]);

    const activeResult = await client.query<RubricRow>(
      `select id, assignment_id, version
         from rubrics
        where assignment_id = $1 and is_active
        limit 1`,
      [assignmentId],
    );
    const active = activeResult.rows[0] ?? null;

    let rubricId: string;
    let version: number;
    let createdNewVersion = false;

    if (!active) {
      const maxResult = await client.query<{ max: number | null }>(
        "select max(version)::int as max from rubrics where assignment_id = $1",
        [assignmentId],
      );
      version = (maxResult.rows[0]?.max ?? 0) + 1;
      const inserted = await client.query<{ id: string }>(
        `insert into rubrics (assignment_id, version, is_active)
         values ($1, $2, true)
         returning id`,
        [assignmentId, version],
      );
      rubricId = inserted.rows[0].id;
    } else {
      const gradedResult = await client.query<{ exists: boolean }>(
        `select exists (
           select 1
             from criterion_scores cs
             join rubric_criteria rc on rc.id = cs.criterion_id
            where rc.rubric_id = $1
         ) as exists`,
        [active.id],
      );
      const hasGrades = gradedResult.rows[0]?.exists ?? false;

      if (hasGrades) {
        version = active.version + 1;
        await client.query("update rubrics set is_active = false where id = $1", [
          active.id,
        ]);
        const inserted = await client.query<{ id: string }>(
          `insert into rubrics (assignment_id, version, is_active)
           values ($1, $2, true)
           returning id`,
          [assignmentId, version],
        );
        rubricId = inserted.rows[0].id;
        createdNewVersion = true;
      } else {
        rubricId = active.id;
        version = active.version;
        await client.query("delete from rubric_criteria where rubric_id = $1", [
          rubricId,
        ]);
      }
    }

    for (let index = 0; index < criteria.length; index += 1) {
      const criterion = criteria[index];
      await client.query(
        `insert into rubric_criteria
           (rubric_id, position, name, description, max_points, level_descriptors)
         values ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
          rubricId,
          index,
          criterion.name,
          criterion.description,
          criterion.maxPoints,
          JSON.stringify(criterion.levelDescriptors),
        ],
      );
    }

    await client.query(
      `insert into audit_events (entity_type, entity_id, event_type, actor, payload)
       values ('rubric', $1, $2, $3, $4::jsonb)`,
      [
        rubricId,
        createdNewVersion ? "rubric_version_created" : "rubric_saved",
        actor,
        JSON.stringify({
          assignment_id: assignmentId,
          version,
          criteria_count: criteria.length,
        }),
      ],
    );

    return { rubricId, version, createdNewVersion };
  });
}
