import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  // page_clones: allows a page to appear under additional parents
  // The original parent remains in pages.parent_page_id (primary location)
  // Each row here = one additional (clone) location
  await db.schema
    .createTable('page_clones')
    .ifNotExists()
    .addColumn('id', 'uuid', (col) =>
      col.primaryKey().defaultTo(sql`gen_uuid_v7()`),
    )
    .addColumn('page_id', 'uuid', (col) =>
      col.notNull().references('pages.id').onDelete('cascade'),
    )
    .addColumn('parent_page_id', 'uuid', (col) =>
      col.references('pages.id').onDelete('cascade'),
    )
    .addColumn('space_id', 'uuid', (col) =>
      col.notNull().references('spaces.id').onDelete('cascade'),
    )
    .addColumn('position', 'varchar')
    .addColumn('workspace_id', 'uuid', (col) =>
      col.notNull().references('workspaces.id').onDelete('cascade'),
    )
    .addColumn('created_by_id', 'uuid', (col) =>
      col.references('users.id'),
    )
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute();

  // Prevent duplicate clone to same parent
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS page_clones_page_parent_unique
    ON page_clones (page_id, COALESCE(parent_page_id, '00000000-0000-0000-0000-000000000000'))`.execute(db);

  await sql`CREATE INDEX IF NOT EXISTS idx_page_clones_parent ON page_clones (parent_page_id)`.execute(db);
  await sql`CREATE INDEX IF NOT EXISTS idx_page_clones_page ON page_clones (page_id)`.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('page_clones').ifExists().execute();
}
