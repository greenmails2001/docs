import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('page_attributes')
    .ifNotExists()
    .addColumn('id', 'uuid', (col) =>
      col.primaryKey().defaultTo(sql`gen_uuid_v7()`),
    )
    .addColumn('page_id', 'uuid', (col) =>
      col.notNull().references('pages.id').onDelete('cascade'),
    )
    .addColumn('type', 'varchar', (col) =>
      col.notNull().check(sql`type IN ('label', 'relation')`),
    )
    .addColumn('name', 'varchar(255)', (col) => col.notNull())
    .addColumn('value', 'text')
    .addColumn('is_inheritable', 'boolean', (col) =>
      col.notNull().defaultTo(false),
    )
    .addColumn('position', 'varchar')
    .addColumn('workspace_id', 'uuid', (col) =>
      col.notNull().references('workspaces.id').onDelete('cascade'),
    )
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('updated_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute();

  await sql`CREATE UNIQUE INDEX IF NOT EXISTS page_attributes_page_type_name_unique ON page_attributes (page_id, type, name)`.execute(db);
  await sql`CREATE INDEX IF NOT EXISTS idx_page_attributes_search ON page_attributes (workspace_id, name, value)`.execute(db);
  await sql`CREATE INDEX IF NOT EXISTS idx_page_attributes_relation_target ON page_attributes (value) WHERE type = 'relation'`.execute(db);
  await sql`CREATE INDEX IF NOT EXISTS idx_page_attributes_page_id ON page_attributes (page_id)`.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('page_attributes').ifExists().execute();
}
