import { eq, and, sql, asc } from "drizzle-orm";
import { getScreeningDb as getDb } from "../screeningDb";
import { masterUsers } from "../../../../shared/schema";
import {
  screeningB1Initial,
  screeningB1Comments,
  screeningB1Attachments,
  screeningB2References,
  screeningB2ReferenceItems,
  screeningB2Comments,
  screeningB2Attachments,
  screeningB3Security,
  screeningB3Authorities,
  screeningB3Comments,
  screeningB3Attachments,
  screeningB4Certificates,
  screeningB4CertItems,
  screeningB4Comments,
  screeningB4Attachments,
  screeningB5Tests,
  screeningB5TestItems,
  screeningB5Comments,
  screeningB5Attachments,
  screeningB6Interviews,
  screeningB6InterviewItems,
  screeningB6Comments,
  screeningB6Attachments,
  screeningB7Training,
  screeningB7TrainingItems,
  screeningB8Shortlisting,
  screeningB8SelectedApprovers,
  screeningB8Comments,
  screeningB8Attachments,
} from "../../../../shared/v2/recruitment/schema";
import type {
  ScreeningB1Initial,
  InsertScreeningB1Initial,
  ScreeningB1Comment,
  InsertScreeningB1Comment,
  ScreeningB1Attachment,
  InsertScreeningB1Attachment,
  ScreeningB2References,
  InsertScreeningB2References,
  ScreeningB2ReferenceItem,
  InsertScreeningB2ReferenceItem,
  ScreeningB2Comment,
  InsertScreeningB2Comment,
  ScreeningB2Attachment,
  InsertScreeningB2Attachment,
  ScreeningB3Security,
  InsertScreeningB3Security,
  ScreeningB3Authority,
  InsertScreeningB3Authority,
  ScreeningB3Comment,
  InsertScreeningB3Comment,
  ScreeningB3Attachment,
  InsertScreeningB3Attachment,
  ScreeningB4Certificates,
  InsertScreeningB4Certificates,
  ScreeningB4CertItem,
  InsertScreeningB4CertItem,
  ScreeningB4Comment,
  InsertScreeningB4Comment,
  ScreeningB4Attachment,
  InsertScreeningB4Attachment,
  ScreeningB5Tests,
  InsertScreeningB5Tests,
  ScreeningB5TestItem,
  InsertScreeningB5TestItem,
  ScreeningB5Comment,
  InsertScreeningB5Comment,
  ScreeningB5Attachment,
  InsertScreeningB5Attachment,
  ScreeningB6Interviews,
  InsertScreeningB6Interviews,
  ScreeningB6InterviewItem,
  InsertScreeningB6InterviewItem,
  ScreeningB6Comment,
  InsertScreeningB6Comment,
  ScreeningB6Attachment,
  InsertScreeningB6Attachment,
  ScreeningB7Training,
  InsertScreeningB7Training,
  ScreeningB7TrainingItem,
  InsertScreeningB7TrainingItem,
  ScreeningB8Shortlisting,
  InsertScreeningB8Shortlisting,
  ScreeningB8Approver,
  InsertScreeningB8Approver,
  ScreeningB8Comment,
  InsertScreeningB8Comment,
  ScreeningB8Attachment,
  InsertScreeningB8Attachment,
} from "../../../../shared/v2/recruitment/types";

export class ScreeningB1Repository {
  async findByCandidateUuid(recCanUuid: string): Promise<ScreeningB1Initial | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB1Initial).where(
      and(eq(screeningB1Initial.recCanUuid, recCanUuid), eq(screeningB1Initial.isDeleted, false))
    );
    return results[0];
  }

  async create(data: InsertScreeningB1Initial): Promise<ScreeningB1Initial> {
    const db = getDb();
    const results = await db.insert(screeningB1Initial).values(data).returning();
    return results[0];
  }

  async update(id: number, data: Partial<InsertScreeningB1Initial>): Promise<ScreeningB1Initial | undefined> {
    const db = getDb();
    const results = await db.update(screeningB1Initial).set({ ...data, updatedAt: new Date() }).where(eq(screeningB1Initial.id, id)).returning();
    return results[0];
  }

  async upsert(recCanUuid: string, data: Partial<InsertScreeningB1Initial>): Promise<ScreeningB1Initial> {
    const existing = await this.findByCandidateUuid(recCanUuid);
    if (existing) {
      return (await this.update(existing.id, data))!;
    }
    return this.create({ ...data, recCanUuid } as InsertScreeningB1Initial);
  }

  async findComments(b1Uuid: string): Promise<ScreeningB1Comment[]> {
    const db = getDb();
    return db.select().from(screeningB1Comments).where(
      and(eq(screeningB1Comments.b1Uuid, b1Uuid), eq(screeningB1Comments.isDeleted, false))
    ).orderBy(asc(screeningB1Comments.sortOrder), asc(screeningB1Comments.createdAt));
  }

  async createComment(data: InsertScreeningB1Comment): Promise<ScreeningB1Comment> {
    const db = getDb();
    const results = await db.insert(screeningB1Comments).values(data).returning();
    return results[0];
  }

  async updateComment(commentUuid: string, data: Partial<InsertScreeningB1Comment>): Promise<ScreeningB1Comment | null> {
    const db = getDb();
    const results = await db.update(screeningB1Comments)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(screeningB1Comments.commentUuid, commentUuid))
      .returning();
    return results[0] || null;
  }

  async deleteComment(commentUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB1Comments)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB1Comments.commentUuid, commentUuid))
      .returning();
    return results.length > 0;
  }

  async findAttachments(b1Uuid: string): Promise<ScreeningB1Attachment[]> {
    const db = getDb();
    return db.select().from(screeningB1Attachments).where(
      and(eq(screeningB1Attachments.b1Uuid, b1Uuid), eq(screeningB1Attachments.isDeleted, false))
    ).orderBy(asc(screeningB1Attachments.sortOrder), asc(screeningB1Attachments.createdAt));
  }

  async findAttachmentByUuid(attUuid: string): Promise<ScreeningB1Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB1Attachments).where(
      eq(screeningB1Attachments.attUuid, attUuid)
    );
    return results[0];
  }

  async findAttachmentById(id: number): Promise<ScreeningB1Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB1Attachments).where(
      eq(screeningB1Attachments.id, id)
    );
    return results[0];
  }

  async createAttachment(data: InsertScreeningB1Attachment): Promise<ScreeningB1Attachment> {
    const db = getDb();
    const results = await db.insert(screeningB1Attachments).values(data).returning();
    return results[0];
  }

  async deleteAttachment(id: number): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB1Attachments)
      .set({ isDeleted: true })
      .where(eq(screeningB1Attachments.id, id))
      .returning();
    return results.length > 0;
  }
}

export class ScreeningB2Repository {
  async findByCandidateUuid(recCanUuid: string): Promise<ScreeningB2References | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB2References).where(
      and(eq(screeningB2References.recCanUuid, recCanUuid), eq(screeningB2References.isDeleted, false))
    );
    return results[0];
  }

  async create(data: InsertScreeningB2References): Promise<ScreeningB2References> {
    const db = getDb();
    const results = await db.insert(screeningB2References).values(data).returning();
    return results[0];
  }

  async update(id: number, data: Partial<InsertScreeningB2References>): Promise<ScreeningB2References | undefined> {
    const db = getDb();
    const results = await db.update(screeningB2References).set({ ...data, updatedAt: new Date() }).where(eq(screeningB2References.id, id)).returning();
    return results[0];
  }

  async upsert(recCanUuid: string, data: Partial<InsertScreeningB2References>): Promise<ScreeningB2References> {
    const existing = await this.findByCandidateUuid(recCanUuid);
    if (existing) {
      return (await this.update(existing.id, data))!;
    }
    return this.create({ ...data, recCanUuid } as InsertScreeningB2References);
  }

  async findItems(b2Uuid: string): Promise<ScreeningB2ReferenceItem[]> {
    const db = getDb();
    return db.select().from(screeningB2ReferenceItems).where(
      and(eq(screeningB2ReferenceItems.b2Uuid, b2Uuid), eq(screeningB2ReferenceItems.isDeleted, false))
    ).orderBy(asc(screeningB2ReferenceItems.sortOrder), asc(screeningB2ReferenceItems.createdAt));
  }

  async createItem(data: InsertScreeningB2ReferenceItem): Promise<ScreeningB2ReferenceItem> {
    const db = getDb();
    const results = await db.insert(screeningB2ReferenceItems).values(data).returning();
    return results[0];
  }

  async updateItem(refUuid: string, data: Partial<InsertScreeningB2ReferenceItem>): Promise<ScreeningB2ReferenceItem | undefined> {
    const db = getDb();
    const results = await db.update(screeningB2ReferenceItems).set({ ...data, updatedAt: new Date() }).where(eq(screeningB2ReferenceItems.refUuid, refUuid)).returning();
    return results[0];
  }

  async findComments(b2Uuid: string): Promise<ScreeningB2Comment[]> {
    const db = getDb();
    return db.select().from(screeningB2Comments).where(
      and(eq(screeningB2Comments.b2Uuid, b2Uuid), eq(screeningB2Comments.isDeleted, false))
    ).orderBy(asc(screeningB2Comments.sortOrder), asc(screeningB2Comments.createdAt));
  }

  async createComment(data: InsertScreeningB2Comment): Promise<ScreeningB2Comment> {
    const db = getDb();
    const results = await db.insert(screeningB2Comments).values(data).returning();
    return results[0];
  }

  async updateComment(commentUuid: string, data: Partial<InsertScreeningB2Comment>): Promise<ScreeningB2Comment | null> {
    const db = getDb();
    const results = await db.update(screeningB2Comments)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(screeningB2Comments.commentUuid, commentUuid))
      .returning();
    return results[0] || null;
  }

  async deleteComment(commentUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB2Comments)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB2Comments.commentUuid, commentUuid))
      .returning();
    return results.length > 0;
  }

  async findAttachments(b2Uuid: string): Promise<ScreeningB2Attachment[]> {
    const db = getDb();
    return db.select().from(screeningB2Attachments).where(
      and(eq(screeningB2Attachments.b2Uuid, b2Uuid), eq(screeningB2Attachments.isDeleted, false))
    ).orderBy(asc(screeningB2Attachments.sortOrder), asc(screeningB2Attachments.createdAt));
  }

  async findAttachmentByUuid(attUuid: string): Promise<ScreeningB2Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB2Attachments).where(
      eq(screeningB2Attachments.attUuid, attUuid)
    );
    return results[0];
  }

  async findAttachmentById(id: number): Promise<ScreeningB2Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB2Attachments).where(
      eq(screeningB2Attachments.id, id)
    );
    return results[0];
  }

  async createAttachment(data: InsertScreeningB2Attachment): Promise<ScreeningB2Attachment> {
    const db = getDb();
    const results = await db.insert(screeningB2Attachments).values(data).returning();
    return results[0];
  }

  async deleteAttachment(id: number): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB2Attachments)
      .set({ isDeleted: true })
      .where(eq(screeningB2Attachments.id, id))
      .returning();
    return results.length > 0;
  }

  async softDeleteItem(refUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB2ReferenceItems)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB2ReferenceItems.refUuid, refUuid))
      .returning();
    return results.length > 0;
  }
}

export class ScreeningB3Repository {
  async findByCandidateUuid(recCanUuid: string): Promise<ScreeningB3Security | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB3Security).where(
      and(eq(screeningB3Security.recCanUuid, recCanUuid), eq(screeningB3Security.isDeleted, false))
    );
    return results[0];
  }

  async create(data: InsertScreeningB3Security): Promise<ScreeningB3Security> {
    const db = getDb();
    const results = await db.insert(screeningB3Security).values(data).returning();
    return results[0];
  }

  async update(id: number, data: Partial<InsertScreeningB3Security>): Promise<ScreeningB3Security | undefined> {
    const db = getDb();
    const results = await db.update(screeningB3Security).set({ ...data, updatedAt: new Date() }).where(eq(screeningB3Security.id, id)).returning();
    return results[0];
  }

  async upsert(recCanUuid: string, data: Partial<InsertScreeningB3Security>): Promise<ScreeningB3Security> {
    const existing = await this.findByCandidateUuid(recCanUuid);
    if (existing) {
      return (await this.update(existing.id, data))!;
    }
    return this.create({ ...data, recCanUuid } as InsertScreeningB3Security);
  }

  async findAuthorities(b3Uuid: string): Promise<ScreeningB3Authority[]> {
    const db = getDb();
    return db.select().from(screeningB3Authorities).where(
      and(eq(screeningB3Authorities.b3Uuid, b3Uuid), eq(screeningB3Authorities.isDeleted, false))
    ).orderBy(asc(screeningB3Authorities.sortOrder), asc(screeningB3Authorities.createdAt));
  }

  async createAuthority(data: InsertScreeningB3Authority): Promise<ScreeningB3Authority> {
    const db = getDb();
    const results = await db.insert(screeningB3Authorities).values(data).returning();
    return results[0];
  }

  async updateAuthority(authUuid: string, data: Partial<InsertScreeningB3Authority>): Promise<ScreeningB3Authority | undefined> {
    const db = getDb();
    const results = await db.update(screeningB3Authorities).set({ ...data, updatedAt: new Date() }).where(eq(screeningB3Authorities.authUuid, authUuid)).returning();
    return results[0];
  }

  async findComments(b3Uuid: string): Promise<ScreeningB3Comment[]> {
    const db = getDb();
    return db.select().from(screeningB3Comments).where(
      and(eq(screeningB3Comments.b3Uuid, b3Uuid), eq(screeningB3Comments.isDeleted, false))
    ).orderBy(asc(screeningB3Comments.sortOrder), asc(screeningB3Comments.createdAt));
  }

  async createComment(data: InsertScreeningB3Comment): Promise<ScreeningB3Comment> {
    const db = getDb();
    const results = await db.insert(screeningB3Comments).values(data).returning();
    return results[0];
  }

  async updateComment(commentUuid: string, data: Partial<InsertScreeningB3Comment>): Promise<ScreeningB3Comment | null> {
    const db = getDb();
    const results = await db.update(screeningB3Comments)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(screeningB3Comments.commentUuid, commentUuid))
      .returning();
    return results[0] || null;
  }

  async deleteComment(commentUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB3Comments)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB3Comments.commentUuid, commentUuid))
      .returning();
    return results.length > 0;
  }

  async findAttachments(b3Uuid: string): Promise<ScreeningB3Attachment[]> {
    const db = getDb();
    return db.select().from(screeningB3Attachments).where(
      and(eq(screeningB3Attachments.b3Uuid, b3Uuid), eq(screeningB3Attachments.isDeleted, false))
    ).orderBy(asc(screeningB3Attachments.sortOrder), asc(screeningB3Attachments.createdAt));
  }

  async findAttachmentByUuid(attUuid: string): Promise<ScreeningB3Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB3Attachments).where(
      eq(screeningB3Attachments.attUuid, attUuid)
    );
    return results[0];
  }

  async findAttachmentById(id: number): Promise<ScreeningB3Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB3Attachments).where(
      eq(screeningB3Attachments.id, id)
    );
    return results[0];
  }

  async createAttachment(data: InsertScreeningB3Attachment): Promise<ScreeningB3Attachment> {
    const db = getDb();
    const results = await db.insert(screeningB3Attachments).values(data).returning();
    return results[0];
  }

  async deleteAttachment(id: number): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB3Attachments)
      .set({ isDeleted: true })
      .where(eq(screeningB3Attachments.id, id))
      .returning();
    return results.length > 0;
  }

  async softDeleteAuthority(authUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB3Authorities)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB3Authorities.authUuid, authUuid))
      .returning();
    return results.length > 0;
  }
}

export class ScreeningB4Repository {
  async findByCandidateUuid(recCanUuid: string): Promise<ScreeningB4Certificates | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB4Certificates).where(
      and(eq(screeningB4Certificates.recCanUuid, recCanUuid), eq(screeningB4Certificates.isDeleted, false))
    );
    return results[0];
  }

  async create(data: InsertScreeningB4Certificates): Promise<ScreeningB4Certificates> {
    const db = getDb();
    const results = await db.insert(screeningB4Certificates).values(data).returning();
    return results[0];
  }

  async update(id: number, data: Partial<InsertScreeningB4Certificates>): Promise<ScreeningB4Certificates | undefined> {
    const db = getDb();
    const results = await db.update(screeningB4Certificates).set({ ...data, updatedAt: new Date() }).where(eq(screeningB4Certificates.id, id)).returning();
    return results[0];
  }

  async upsert(recCanUuid: string, data: Partial<InsertScreeningB4Certificates>): Promise<ScreeningB4Certificates> {
    const existing = await this.findByCandidateUuid(recCanUuid);
    if (existing) {
      return (await this.update(existing.id, data))!;
    }
    return this.create({ ...data, recCanUuid } as InsertScreeningB4Certificates);
  }

  async findCertItems(b4Uuid: string): Promise<ScreeningB4CertItem[]> {
    const db = getDb();
    return db.select().from(screeningB4CertItems).where(
      and(eq(screeningB4CertItems.b4Uuid, b4Uuid), eq(screeningB4CertItems.isDeleted, false))
    ).orderBy(asc(screeningB4CertItems.sortOrder), asc(screeningB4CertItems.createdAt));
  }

  async createCertItem(data: InsertScreeningB4CertItem): Promise<ScreeningB4CertItem> {
    const db = getDb();
    const results = await db.insert(screeningB4CertItems).values(data).returning();
    return results[0];
  }

  async updateCertItem(certUuid: string, data: Partial<InsertScreeningB4CertItem>): Promise<ScreeningB4CertItem | undefined> {
    const db = getDb();
    const results = await db.update(screeningB4CertItems).set({ ...data, updatedAt: new Date() }).where(eq(screeningB4CertItems.certUuid, certUuid)).returning();
    return results[0];
  }

  async findComments(b4Uuid: string): Promise<ScreeningB4Comment[]> {
    const db = getDb();
    return db.select().from(screeningB4Comments).where(
      and(eq(screeningB4Comments.b4Uuid, b4Uuid), eq(screeningB4Comments.isDeleted, false))
    ).orderBy(asc(screeningB4Comments.sortOrder), asc(screeningB4Comments.createdAt));
  }

  async createComment(data: InsertScreeningB4Comment): Promise<ScreeningB4Comment> {
    const db = getDb();
    const results = await db.insert(screeningB4Comments).values(data).returning();
    return results[0];
  }

  async updateComment(commentUuid: string, data: Partial<InsertScreeningB4Comment>): Promise<ScreeningB4Comment | null> {
    const db = getDb();
    const results = await db.update(screeningB4Comments)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(screeningB4Comments.commentUuid, commentUuid))
      .returning();
    return results[0] || null;
  }

  async deleteComment(commentUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB4Comments)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB4Comments.commentUuid, commentUuid))
      .returning();
    return results.length > 0;
  }

  async findAttachments(b4Uuid: string): Promise<ScreeningB4Attachment[]> {
    const db = getDb();
    return db.select().from(screeningB4Attachments).where(
      and(eq(screeningB4Attachments.b4Uuid, b4Uuid), eq(screeningB4Attachments.isDeleted, false))
    ).orderBy(asc(screeningB4Attachments.sortOrder), asc(screeningB4Attachments.createdAt));
  }

  async findAttachmentByUuid(attUuid: string): Promise<ScreeningB4Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB4Attachments).where(
      eq(screeningB4Attachments.attUuid, attUuid)
    );
    return results[0];
  }

  async findAttachmentById(id: number): Promise<ScreeningB4Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB4Attachments).where(
      eq(screeningB4Attachments.id, id)
    );
    return results[0];
  }

  async createAttachment(data: InsertScreeningB4Attachment): Promise<ScreeningB4Attachment> {
    const db = getDb();
    const results = await db.insert(screeningB4Attachments).values(data).returning();
    return results[0];
  }

  async deleteAttachment(id: number): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB4Attachments)
      .set({ isDeleted: true })
      .where(eq(screeningB4Attachments.id, id))
      .returning();
    return results.length > 0;
  }

  async softDeleteCertItem(certUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB4CertItems)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB4CertItems.certUuid, certUuid))
      .returning();
    return results.length > 0;
  }
}

export class ScreeningB5Repository {
  async findByCandidateUuid(recCanUuid: string): Promise<ScreeningB5Tests | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB5Tests).where(
      and(eq(screeningB5Tests.recCanUuid, recCanUuid), eq(screeningB5Tests.isDeleted, false))
    );
    return results[0];
  }

  async create(data: InsertScreeningB5Tests): Promise<ScreeningB5Tests> {
    const db = getDb();
    const results = await db.insert(screeningB5Tests).values(data).returning();
    return results[0];
  }

  async update(id: number, data: Partial<InsertScreeningB5Tests>): Promise<ScreeningB5Tests | undefined> {
    const db = getDb();
    const results = await db.update(screeningB5Tests).set({ ...data, updatedAt: new Date() }).where(eq(screeningB5Tests.id, id)).returning();
    return results[0];
  }

  async upsert(recCanUuid: string, data: Partial<InsertScreeningB5Tests>): Promise<ScreeningB5Tests> {
    const existing = await this.findByCandidateUuid(recCanUuid);
    if (existing) {
      return (await this.update(existing.id, data))!;
    }
    return this.create({ ...data, recCanUuid } as InsertScreeningB5Tests);
  }

  async findTestItems(b5Uuid: string): Promise<ScreeningB5TestItem[]> {
    const db = getDb();
    return db.select().from(screeningB5TestItems).where(
      and(eq(screeningB5TestItems.b5Uuid, b5Uuid), eq(screeningB5TestItems.isDeleted, false))
    ).orderBy(asc(screeningB5TestItems.sortOrder), asc(screeningB5TestItems.createdAt));
  }

  async createTestItem(data: InsertScreeningB5TestItem): Promise<ScreeningB5TestItem> {
    const db = getDb();
    const results = await db.insert(screeningB5TestItems).values(data).returning();
    return results[0];
  }

  async updateTestItem(testUuid: string, data: Partial<InsertScreeningB5TestItem>): Promise<ScreeningB5TestItem | undefined> {
    const db = getDb();
    const results = await db.update(screeningB5TestItems).set({ ...data, updatedAt: new Date() }).where(eq(screeningB5TestItems.testUuid, testUuid)).returning();
    return results[0];
  }

  async findComments(b5Uuid: string): Promise<ScreeningB5Comment[]> {
    const db = getDb();
    return db.select().from(screeningB5Comments).where(
      and(eq(screeningB5Comments.b5Uuid, b5Uuid), eq(screeningB5Comments.isDeleted, false))
    ).orderBy(asc(screeningB5Comments.sortOrder), asc(screeningB5Comments.createdAt));
  }

  async createComment(data: InsertScreeningB5Comment): Promise<ScreeningB5Comment> {
    const db = getDb();
    const results = await db.insert(screeningB5Comments).values(data).returning();
    return results[0];
  }

  async updateComment(commentUuid: string, data: Partial<InsertScreeningB5Comment>): Promise<ScreeningB5Comment | null> {
    const db = getDb();
    const results = await db.update(screeningB5Comments)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(screeningB5Comments.commentUuid, commentUuid))
      .returning();
    return results[0] || null;
  }

  async deleteComment(commentUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB5Comments)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB5Comments.commentUuid, commentUuid))
      .returning();
    return results.length > 0;
  }

  async findAttachments(b5Uuid: string): Promise<ScreeningB5Attachment[]> {
    const db = getDb();
    return db.select().from(screeningB5Attachments).where(
      and(eq(screeningB5Attachments.b5Uuid, b5Uuid), eq(screeningB5Attachments.isDeleted, false))
    ).orderBy(asc(screeningB5Attachments.sortOrder), asc(screeningB5Attachments.createdAt));
  }

  async findAttachmentByUuid(attUuid: string): Promise<ScreeningB5Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB5Attachments).where(
      eq(screeningB5Attachments.attUuid, attUuid)
    );
    return results[0];
  }

  async findAttachmentById(id: number): Promise<ScreeningB5Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB5Attachments).where(
      eq(screeningB5Attachments.id, id)
    );
    return results[0];
  }

  async createAttachment(data: InsertScreeningB5Attachment): Promise<ScreeningB5Attachment> {
    const db = getDb();
    const results = await db.insert(screeningB5Attachments).values(data).returning();
    return results[0];
  }

  async deleteAttachment(id: number): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB5Attachments)
      .set({ isDeleted: true })
      .where(eq(screeningB5Attachments.id, id))
      .returning();
    return results.length > 0;
  }

  async softDeleteTestItem(testUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB5TestItems)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB5TestItems.testUuid, testUuid))
      .returning();
    return results.length > 0;
  }
}

export class ScreeningB6Repository {
  async findByCandidateUuid(recCanUuid: string): Promise<ScreeningB6Interviews | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB6Interviews).where(
      and(eq(screeningB6Interviews.recCanUuid, recCanUuid), eq(screeningB6Interviews.isDeleted, false))
    );
    return results[0];
  }

  async create(data: InsertScreeningB6Interviews): Promise<ScreeningB6Interviews> {
    const db = getDb();
    const results = await db.insert(screeningB6Interviews).values(data).returning();
    return results[0];
  }

  async update(id: number, data: Partial<InsertScreeningB6Interviews>): Promise<ScreeningB6Interviews | undefined> {
    const db = getDb();
    const results = await db.update(screeningB6Interviews).set({ ...data, updatedAt: new Date() }).where(eq(screeningB6Interviews.id, id)).returning();
    return results[0];
  }

  async upsert(recCanUuid: string, data: Partial<InsertScreeningB6Interviews>): Promise<ScreeningB6Interviews> {
    const existing = await this.findByCandidateUuid(recCanUuid);
    if (existing) {
      return (await this.update(existing.id, data))!;
    }
    return this.create({ ...data, recCanUuid } as InsertScreeningB6Interviews);
  }

  async findInterviewItems(b6Uuid: string): Promise<(ScreeningB6InterviewItem & { interviewerName?: string })[]> {
    const db = getDb();
    const results = await db.select({
      id: screeningB6InterviewItems.id,
      intUuid: screeningB6InterviewItems.intUuid,
      b6Uuid: screeningB6InterviewItems.b6Uuid,
      interviewDate: screeningB6InterviewItems.interviewDate,
      interviewerUuid: screeningB6InterviewItems.interviewerUuid,
      status: screeningB6InterviewItems.status,
      result: screeningB6InterviewItems.result,
      comments: screeningB6InterviewItems.comments,
      sortOrder: screeningB6InterviewItems.sortOrder,
      isDeleted: screeningB6InterviewItems.isDeleted,
      createdAt: screeningB6InterviewItems.createdAt,
      updatedAt: screeningB6InterviewItems.updatedAt,
      createdByUuid: screeningB6InterviewItems.createdByUuid,
      updatedByUuid: screeningB6InterviewItems.updatedByUuid,
      interviewerName: sql<string>`CASE WHEN ${masterUsers.fullname} IS NOT NULL AND ${masterUsers.designation} IS NOT NULL THEN CONCAT(${masterUsers.fullname}, ' ,', ${masterUsers.designation}) WHEN ${masterUsers.fullname} IS NOT NULL THEN ${masterUsers.fullname} ELSE NULL END`,
    })
    .from(screeningB6InterviewItems)
    .leftJoin(masterUsers, eq(screeningB6InterviewItems.interviewerUuid, masterUsers.userUuid))
    .where(
      and(eq(screeningB6InterviewItems.b6Uuid, b6Uuid), eq(screeningB6InterviewItems.isDeleted, false))
    )
    .orderBy(asc(screeningB6InterviewItems.sortOrder), asc(screeningB6InterviewItems.createdAt));
    return results;
  }

  async createInterviewItem(data: InsertScreeningB6InterviewItem): Promise<ScreeningB6InterviewItem> {
    const db = getDb();
    const results = await db.insert(screeningB6InterviewItems).values(data).returning();
    return results[0];
  }

  async updateInterviewItem(intUuid: string, data: Partial<InsertScreeningB6InterviewItem>): Promise<ScreeningB6InterviewItem | undefined> {
    const db = getDb();
    const results = await db.update(screeningB6InterviewItems).set({ ...data, updatedAt: new Date() }).where(eq(screeningB6InterviewItems.intUuid, intUuid)).returning();
    return results[0];
  }

  async findInterviewItemByUuid(intUuid: string): Promise<ScreeningB6InterviewItem | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB6InterviewItems).where(
      and(eq(screeningB6InterviewItems.intUuid, intUuid), eq(screeningB6InterviewItems.isDeleted, false))
    ).limit(1);
    return results[0];
  }

  async getRecCanUuidByB6Uuid(b6Uuid: string): Promise<string | undefined> {
    const db = getDb();
    const results = await db.select({ recCanUuid: screeningB6Interviews.recCanUuid })
      .from(screeningB6Interviews)
      .where(and(eq(screeningB6Interviews.b6Uuid, b6Uuid), eq(screeningB6Interviews.isDeleted, false)))
      .limit(1);
    return results[0]?.recCanUuid;
  }


  async findComments(b6Uuid: string): Promise<ScreeningB6Comment[]> {
    const db = getDb();
    return db.select().from(screeningB6Comments).where(
      and(eq(screeningB6Comments.b6Uuid, b6Uuid), eq(screeningB6Comments.isDeleted, false))
    ).orderBy(asc(screeningB6Comments.sortOrder), asc(screeningB6Comments.createdAt));
  }

  async createComment(data: InsertScreeningB6Comment): Promise<ScreeningB6Comment> {
    const db = getDb();
    const results = await db.insert(screeningB6Comments).values(data).returning();
    return results[0];
  }

  async updateComment(commentUuid: string, data: Partial<InsertScreeningB6Comment>): Promise<ScreeningB6Comment | null> {
    const db = getDb();
    const results = await db.update(screeningB6Comments)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(screeningB6Comments.commentUuid, commentUuid))
      .returning();
    return results[0] || null;
  }

  async deleteComment(commentUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB6Comments)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB6Comments.commentUuid, commentUuid))
      .returning();
    return results.length > 0;
  }

  async findAttachments(b6Uuid: string): Promise<ScreeningB6Attachment[]> {
    const db = getDb();
    return db.select().from(screeningB6Attachments).where(
      and(eq(screeningB6Attachments.b6Uuid, b6Uuid), eq(screeningB6Attachments.isDeleted, false))
    ).orderBy(asc(screeningB6Attachments.sortOrder), asc(screeningB6Attachments.createdAt));
  }

  async findAttachmentByUuid(attUuid: string): Promise<ScreeningB6Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB6Attachments).where(
      eq(screeningB6Attachments.attUuid, attUuid)
    );
    return results[0];
  }

  async findAttachmentById(id: number): Promise<ScreeningB6Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB6Attachments).where(
      eq(screeningB6Attachments.id, id)
    );
    return results[0];
  }

  async createAttachment(data: InsertScreeningB6Attachment): Promise<ScreeningB6Attachment> {
    const db = getDb();
    const results = await db.insert(screeningB6Attachments).values(data).returning();
    return results[0];
  }

  async deleteAttachment(id: number): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB6Attachments)
      .set({ isDeleted: true })
      .where(eq(screeningB6Attachments.id, id))
      .returning();
    return results.length > 0;
  }

  async softDeleteInterviewItem(intUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB6InterviewItems)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB6InterviewItems.intUuid, intUuid))
      .returning();
    return results.length > 0;
  }
}

export class ScreeningB7Repository {
  async findByCandidateUuid(recCanUuid: string): Promise<ScreeningB7Training | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB7Training).where(
      and(eq(screeningB7Training.recCanUuid, recCanUuid), eq(screeningB7Training.isDeleted, false))
    );
    return results[0];
  }

  async create(data: InsertScreeningB7Training): Promise<ScreeningB7Training> {
    const db = getDb();
    const results = await db.insert(screeningB7Training).values(data).returning();
    return results[0];
  }

  async update(id: number, data: Partial<InsertScreeningB7Training>): Promise<ScreeningB7Training | undefined> {
    const db = getDb();
    const results = await db.update(screeningB7Training).set({ ...data, updatedAt: new Date() }).where(eq(screeningB7Training.id, id)).returning();
    return results[0];
  }

  async upsert(recCanUuid: string, data: Partial<InsertScreeningB7Training>): Promise<ScreeningB7Training> {
    const existing = await this.findByCandidateUuid(recCanUuid);
    if (existing) {
      return (await this.update(existing.id, data))!;
    }
    return this.create({ ...data, recCanUuid } as InsertScreeningB7Training);
  }

  async findTrainingItems(b7Uuid: string): Promise<(ScreeningB7TrainingItem & { identifiedByName?: string })[]> {
    const db = getDb();
    const results = await db.select({
      id: screeningB7TrainingItems.id,
      trainItemUuid: screeningB7TrainingItems.trainItemUuid,
      b7Uuid: screeningB7TrainingItems.b7Uuid,
      training: screeningB7TrainingItems.training,
      identifiedByUuid: screeningB7TrainingItems.identifiedByUuid,
      category: screeningB7TrainingItems.category,
      status: screeningB7TrainingItems.status,
      dueDate: screeningB7TrainingItems.dueDate,
      comments: screeningB7TrainingItems.comments,
      source: screeningB7TrainingItems.source,
      sortOrder: screeningB7TrainingItems.sortOrder,
      isDeleted: screeningB7TrainingItems.isDeleted,
      createdAt: screeningB7TrainingItems.createdAt,
      updatedAt: screeningB7TrainingItems.updatedAt,
      createdByUuid: screeningB7TrainingItems.createdByUuid,
      updatedByUuid: screeningB7TrainingItems.updatedByUuid,
      identifiedByName: sql<string>`CASE WHEN ${masterUsers.fullname} IS NOT NULL AND ${masterUsers.designation} IS NOT NULL THEN CONCAT(${masterUsers.fullname}, ' ,', ${masterUsers.designation}) WHEN ${masterUsers.fullname} IS NOT NULL THEN ${masterUsers.fullname} ELSE NULL END`,
    })
    .from(screeningB7TrainingItems)
    .leftJoin(masterUsers, eq(screeningB7TrainingItems.identifiedByUuid, masterUsers.userUuid))
    .where(
      and(eq(screeningB7TrainingItems.b7Uuid, b7Uuid), eq(screeningB7TrainingItems.isDeleted, false))
    )
    .orderBy(asc(screeningB7TrainingItems.sortOrder), asc(screeningB7TrainingItems.createdAt));
    return results;
  }

  async createTrainingItem(data: InsertScreeningB7TrainingItem): Promise<ScreeningB7TrainingItem> {
    const db = getDb();
    const results = await db.insert(screeningB7TrainingItems).values(data).returning();
    return results[0];
  }

  async updateTrainingItem(trainItemUuid: string, data: Partial<InsertScreeningB7TrainingItem>): Promise<ScreeningB7TrainingItem | undefined> {
    const db = getDb();
    const results = await db.update(screeningB7TrainingItems)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(screeningB7TrainingItems.trainItemUuid, trainItemUuid))
      .returning();
    return results[0];
  }

  async softDeleteTrainingItem(trainItemUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB7TrainingItems)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB7TrainingItems.trainItemUuid, trainItemUuid))
      .returning();
    return results.length > 0;
  }
}

export class ScreeningB8Repository {
  async findByCandidateUuid(recCanUuid: string): Promise<ScreeningB8Shortlisting | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB8Shortlisting).where(
      and(eq(screeningB8Shortlisting.recCanUuid, recCanUuid), eq(screeningB8Shortlisting.isDeleted, false))
    );
    return results[0];
  }

  async create(data: InsertScreeningB8Shortlisting): Promise<ScreeningB8Shortlisting> {
    const db = getDb();
    const results = await db.insert(screeningB8Shortlisting).values(data).returning();
    return results[0];
  }

  async update(id: number, data: Partial<InsertScreeningB8Shortlisting>): Promise<ScreeningB8Shortlisting | undefined> {
    const db = getDb();
    const results = await db.update(screeningB8Shortlisting).set({ ...data, updatedAt: new Date() }).where(eq(screeningB8Shortlisting.id, id)).returning();
    return results[0];
  }

  async upsert(recCanUuid: string, data: Partial<InsertScreeningB8Shortlisting>): Promise<ScreeningB8Shortlisting> {
    const existing = await this.findByCandidateUuid(recCanUuid);
    if (existing) {
      return (await this.update(existing.id, data))!;
    }
    return this.create({ ...data, recCanUuid } as InsertScreeningB8Shortlisting);
  }

  async findApprovers(b8Uuid: string): Promise<ScreeningB8Approver[]> {
    const db = getDb();
    return db.select().from(screeningB8SelectedApprovers).where(
      and(eq(screeningB8SelectedApprovers.b8Uuid, b8Uuid), eq(screeningB8SelectedApprovers.isDeleted, false))
    ).orderBy(asc(screeningB8SelectedApprovers.sortOrder), asc(screeningB8SelectedApprovers.createdAt));
  }

  // Fetch approver details by joining with master_users using the selectedApproverUuids array
  async getApproverDetailsByUuids(userUuids: string[]): Promise<Array<{ userUuid: string; displayName: string; designation: string | null }>> {
    if (!userUuids || userUuids.length === 0) {
      return [];
    }
    const db = getDb();
    const results = await db.select({
      userUuid: masterUsers.userUuid,
      displayName: masterUsers.fullname,
      designation: masterUsers.designation,
    }).from(masterUsers).where(
      sql`${masterUsers.userUuid} = ANY(${sql.param(userUuids)}::text[])`
    );
    return results.map((r: { userUuid: string | null; displayName: string | null; designation: string | null }) => ({
      userUuid: r.userUuid || '',
      displayName: r.displayName || '',
      designation: r.designation || null,
    }));
  }

  async createApprover(data: InsertScreeningB8Approver): Promise<ScreeningB8Approver> {
    const db = getDb();
    const results = await db.insert(screeningB8SelectedApprovers).values(data).returning();
    return results[0];
  }

  async findComments(b8Uuid: string): Promise<ScreeningB8Comment[]> {
    const db = getDb();
    return db.select().from(screeningB8Comments).where(
      and(eq(screeningB8Comments.b8Uuid, b8Uuid), eq(screeningB8Comments.isDeleted, false))
    ).orderBy(asc(screeningB8Comments.sortOrder), asc(screeningB8Comments.createdAt));
  }

  async createComment(data: InsertScreeningB8Comment): Promise<ScreeningB8Comment> {
    const db = getDb();
    const results = await db.insert(screeningB8Comments).values(data).returning();
    return results[0];
  }

  async updateComment(commentUuid: string, data: Partial<InsertScreeningB8Comment>): Promise<ScreeningB8Comment | null> {
    const db = getDb();
    const results = await db.update(screeningB8Comments)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(screeningB8Comments.commentUuid, commentUuid))
      .returning();
    return results[0] || null;
  }

  async deleteComment(commentUuid: string): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB8Comments)
      .set({ isDeleted: true, updatedAt: new Date() })
      .where(eq(screeningB8Comments.commentUuid, commentUuid))
      .returning();
    return results.length > 0;
  }

  async findAttachments(b8Uuid: string): Promise<ScreeningB8Attachment[]> {
    const db = getDb();
    return db.select().from(screeningB8Attachments).where(
      and(eq(screeningB8Attachments.b8Uuid, b8Uuid), eq(screeningB8Attachments.isDeleted, false))
    ).orderBy(asc(screeningB8Attachments.sortOrder), asc(screeningB8Attachments.createdAt));
  }

  async findAttachmentByUuid(attUuid: string): Promise<ScreeningB8Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB8Attachments).where(
      eq(screeningB8Attachments.attUuid, attUuid)
    );
    return results[0];
  }

  async findAttachmentById(id: number): Promise<ScreeningB8Attachment | undefined> {
    const db = getDb();
    const results = await db.select().from(screeningB8Attachments).where(
      eq(screeningB8Attachments.id, id)
    );
    return results[0];
  }

  async createAttachment(data: InsertScreeningB8Attachment): Promise<ScreeningB8Attachment> {
    const db = getDb();
    const results = await db.insert(screeningB8Attachments).values(data).returning();
    return results[0];
  }

  async deleteAttachment(id: number): Promise<boolean> {
    const db = getDb();
    const results = await db.update(screeningB8Attachments)
      .set({ isDeleted: true })
      .where(eq(screeningB8Attachments.id, id))
      .returning();
    return results.length > 0;
  }
}

export const screeningB1Repository = new ScreeningB1Repository();
export const screeningB2Repository = new ScreeningB2Repository();
export const screeningB3Repository = new ScreeningB3Repository();
export const screeningB4Repository = new ScreeningB4Repository();
export const screeningB5Repository = new ScreeningB5Repository();
export const screeningB6Repository = new ScreeningB6Repository();
export const screeningB7Repository = new ScreeningB7Repository();
export const screeningB8Repository = new ScreeningB8Repository();
