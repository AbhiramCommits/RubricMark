import type { PoolClient } from "pg";
import { query } from "@/lib/db/client";

export type AuditEventRow = {
  id: string;
  entity_type: string;
  entity_id: string;
  event_type: string;
  actor: string;
  payload: unknown;
  created_at: Date;
};

export async function recordAuditEvent(
  client: PoolClient,
  event: {
    entityType: string;
    entityId: string;
    eventType: string;
    actor: string;
    payload: Record<string, unknown>;
  },
): Promise<void> {
  await client.query(
    `insert into audit_events (entity_type, entity_id, event_type, actor, payload)
     values ($1, $2, $3, $4, $5::jsonb)`,
    [
      event.entityType,
      event.entityId,
      event.eventType,
      event.actor,
      JSON.stringify(event.payload),
    ],
  );
}

export async function listAuditForGrade(
  gradeId: string,
  runId: string,
): Promise<AuditEventRow[]> {
  const result = await query<AuditEventRow>(
    `select id::text, entity_type, entity_id, event_type, actor, payload, created_at
       from audit_events
      where (entity_type = 'grade' and entity_id = $1)
         or (entity_type = 'grade_run' and entity_id = $2)
      order by created_at asc, id asc`,
    [gradeId, runId],
  );
  return result.rows;
}

export async function listAuditForSubmission(
  submissionId: string,
): Promise<AuditEventRow[]> {
  const result = await query<AuditEventRow>(
    `select id::text, entity_type, entity_id, event_type, actor, payload, created_at
       from audit_events
      where (entity_type = 'submission' and entity_id = $1)
      order by created_at asc, id asc`,
    [submissionId],
  );
  return result.rows;
}
