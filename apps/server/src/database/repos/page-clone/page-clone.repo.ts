import { Injectable } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';
import { dbOrTx } from '@docmost/db/utils';
import {
  PageClone,
  InsertablePageClone,
} from '@docmost/db/types/entity.types';

@Injectable()
export class PageCloneRepo {
  constructor(@InjectKysely() private readonly db: KyselyDB) {}

  async findById(
    cloneId: string,
    trx?: KyselyTransaction,
  ): Promise<PageClone | undefined> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pageClones')
      .selectAll()
      .where('id', '=', cloneId)
      .executeTakeFirst();
  }

  async findByPageId(
    pageId: string,
    trx?: KyselyTransaction,
  ): Promise<PageClone[]> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pageClones')
      .selectAll()
      .where('pageId', '=', pageId)
      .orderBy('createdAt', 'asc')
      .execute();
  }

  async findByParentPageId(
    parentPageId: string,
    trx?: KyselyTransaction,
  ): Promise<PageClone[]> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pageClones')
      .selectAll()
      .where('parentPageId', '=', parentPageId)
      .orderBy('position', 'asc')
      .execute();
  }

  async findRootClones(
    spaceId: string,
    trx?: KyselyTransaction,
  ): Promise<PageClone[]> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pageClones')
      .selectAll()
      .where('spaceId', '=', spaceId)
      .where('parentPageId', 'is', null)
      .orderBy('position', 'asc')
      .execute();
  }

  async insertClone(
    data: InsertablePageClone,
    trx?: KyselyTransaction,
  ): Promise<PageClone> {
    const db = dbOrTx(this.db, trx);
    return db
      .insertInto('pageClones')
      .values(data)
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async deleteClone(
    cloneId: string,
    trx?: KyselyTransaction,
  ): Promise<void> {
    const db = dbOrTx(this.db, trx);
    await db
      .deleteFrom('pageClones')
      .where('id', '=', cloneId)
      .execute();
  }

  async deleteByPageId(
    pageId: string,
    trx?: KyselyTransaction,
  ): Promise<void> {
    const db = dbOrTx(this.db, trx);
    await db
      .deleteFrom('pageClones')
      .where('pageId', '=', pageId)
      .execute();
  }

  async getCloneCount(
    pageId: string,
    trx?: KyselyTransaction,
  ): Promise<number> {
    const db = dbOrTx(this.db, trx);
    const result = await db
      .selectFrom('pageClones')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('pageId', '=', pageId)
      .executeTakeFirst();
    return result?.count ?? 0;
  }

  async getAllLocations(
    pageId: string,
    trx?: KyselyTransaction,
  ): Promise<Array<{ parentPageId: string | null; source: 'primary' | 'clone'; cloneId?: string }>> {
    const db = dbOrTx(this.db, trx);

    // Get primary parent from pages table
    const page = await db
      .selectFrom('pages')
      .select(['parentPageId'])
      .where('id', '=', pageId)
      .executeTakeFirst();

    const locations: Array<{ parentPageId: string | null; source: 'primary' | 'clone'; cloneId?: string }> = [];

    if (page) {
      locations.push({
        parentPageId: page.parentPageId,
        source: 'primary',
      });
    }

    // Get clone locations
    const clones = await this.findByPageId(pageId, trx);
    for (const clone of clones) {
      locations.push({
        parentPageId: clone.parentPageId,
        source: 'clone',
        cloneId: clone.id,
      });
    }

    return locations;
  }
}
