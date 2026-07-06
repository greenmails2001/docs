import { Injectable } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';
import { dbOrTx } from '@docmost/db/utils';
import {
  PageAttribute,
  InsertablePageAttribute,
  UpdatablePageAttribute,
} from '@docmost/db/types/entity.types';

@Injectable()
export class PageAttributeRepo {
  constructor(@InjectKysely() private readonly db: KyselyDB) {}

  async findById(
    attributeId: string,
    trx?: KyselyTransaction,
  ): Promise<PageAttribute | undefined> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pageAttributes')
      .selectAll()
      .where('id', '=', attributeId)
      .executeTakeFirst();
  }

  async findByPageId(
    pageId: string,
    trx?: KyselyTransaction,
  ): Promise<PageAttribute[]> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pageAttributes')
      .selectAll()
      .where('pageId', '=', pageId)
      .orderBy('position', 'asc')
      .orderBy('createdAt', 'asc')
      .execute();
  }

  async findByPageIdAndType(
    pageId: string,
    type: string,
    trx?: KyselyTransaction,
  ): Promise<PageAttribute[]> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pageAttributes')
      .selectAll()
      .where('pageId', '=', pageId)
      .where('type', '=', type)
      .orderBy('position', 'asc')
      .execute();
  }

  async insertAttribute(
    data: InsertablePageAttribute,
    trx?: KyselyTransaction,
  ): Promise<PageAttribute> {
    const db = dbOrTx(this.db, trx);
    return db
      .insertInto('pageAttributes')
      .values(data)
      .onConflict((oc) =>
        oc.columns(['pageId', 'type', 'name']).doUpdateSet({
          value: data.value,
          isInheritable: data.isInheritable,
          position: data.position,
          updatedAt: new Date(),
        }),
      )
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async updateAttribute(
    attributeId: string,
    data: UpdatablePageAttribute,
    trx?: KyselyTransaction,
  ): Promise<PageAttribute | undefined> {
    const db = dbOrTx(this.db, trx);
    return db
      .updateTable('pageAttributes')
      .set({ ...data, updatedAt: new Date() })
      .where('id', '=', attributeId)
      .returningAll()
      .executeTakeFirst();
  }

  async deleteAttribute(
    attributeId: string,
    trx?: KyselyTransaction,
  ): Promise<void> {
    const db = dbOrTx(this.db, trx);
    await db
      .deleteFrom('pageAttributes')
      .where('id', '=', attributeId)
      .execute();
  }

  async deleteByPageId(
    pageId: string,
    trx?: KyselyTransaction,
  ): Promise<void> {
    const db = dbOrTx(this.db, trx);
    await db
      .deleteFrom('pageAttributes')
      .where('pageId', '=', pageId)
      .execute();
  }

  async searchByAttribute(
    workspaceId: string,
    name: string,
    value?: string,
    trx?: KyselyTransaction,
  ): Promise<PageAttribute[]> {
    const db = dbOrTx(this.db, trx);
    let query = db
      .selectFrom('pageAttributes')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .where('name', '=', name);

    if (value !== undefined) {
      query = query.where('value', '=', value);
    }

    return query.execute();
  }

  async findRelationTargets(
    pageId: string,
    trx?: KyselyTransaction,
  ): Promise<PageAttribute[]> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pageAttributes')
      .selectAll()
      .where('pageId', '=', pageId)
      .where('type', '=', 'relation')
      .execute();
  }

  async findRelationSources(
    targetPageId: string,
    workspaceId: string,
    trx?: KyselyTransaction,
  ): Promise<PageAttribute[]> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pageAttributes')
      .selectAll()
      .where('type', '=', 'relation')
      .where('value', '=', targetPageId)
      .where('workspaceId', '=', workspaceId)
      .execute();
  }

  async findInheritableByPageId(
    pageId: string,
    trx?: KyselyTransaction,
  ): Promise<PageAttribute[]> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pageAttributes')
      .selectAll()
      .where('pageId', '=', pageId)
      .where('isInheritable', '=', true)
      .execute();
  }
}
