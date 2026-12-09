import { pgTable, serial, text, boolean, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const tenants = pgTable("tenants", {
  id: serial("id").primaryKey(),
  tuid: text("tuid").notNull().unique(),
  domain: text("domain").notNull().unique(),
  companyName: text("company_name"),
  isActive: boolean("is_active").notNull().default(true),
  isDeleted: boolean("is_deleted").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

// Which company each ship belongs to, and the ship's key (encrypted). Master database only.
export const tenantInstances = pgTable("tenant_instances", {
  instanceId: text("instance_id").primaryKey(),
  vesselId: text("vessel_id"),
  domain: text("domain").notNull(),
  syncApiKey: text("sync_api_key"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertTenantSchema = createInsertSchema(tenants).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertTenant = z.infer<typeof insertTenantSchema>;
export type Tenant = typeof tenants.$inferSelect;
