import type { Ctx, Db, Stmt } from '../types.ts';
import { newId } from './ids.ts';
import { slugify } from './text.ts';

export async function one<T = Record<string, any>>(db: Db, sql: string, ...params: unknown[]): Promise<T | null> {
  return db.prepare(sql).bind(...params).first<T>();
}

export async function many<T = Record<string, any>>(db: Db, sql: string, ...params: unknown[]): Promise<T[]> {
  return (await db.prepare(sql).bind(...params).all<T>()).results;
}

// Builds UPDATE ... SET only for fields that were actually sent. Column names come
// from our own code, never from the client; values are always bound.
export function updateStmt(db: Db, table: string, id: string, fields: Record<string, unknown>, nowIso: string): Stmt | null {
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return null;
  const sets = entries.map(([k]) => `${k} = ?`);
  sets.push('updated_at = ?');
  return db
    .prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...entries.map(([, v]) => v), nowIso, id);
}

export function auditStmt(
  db: Db,
  ctx: Ctx,
  action: string,
  entityType: string,
  entityId: string,
  detail?: unknown,
): Stmt {
  return db
    .prepare(
      'INSERT INTO audit_log (id, actor, action, entity_type, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      newId('aud'),
      ctx.actor ?? 'system',
      action,
      entityType,
      entityId,
      detail === undefined ? null : JSON.stringify(detail),
      ctx.now().toISOString(),
    );
}

export async function uniqueSlug(db: Db, table: string, name: string): Promise<string> {
  const base = slugify(name);
  let slug = base;
  for (let i = 0; i < 5; i++) {
    const hit = await one(db, `SELECT 1 AS x FROM ${table} WHERE slug = ?`, slug);
    if (!hit) return slug;
    slug = `${base}-${crypto.randomUUID().slice(0, 4)}`;
  }
  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}
