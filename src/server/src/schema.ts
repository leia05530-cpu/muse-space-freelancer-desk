import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const clients = sqliteTable("clients", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  company: text("company").notNull().default(""),
  contact: text("contact").notNull().default(""),
  status: text("status", { enum: ["prospect", "active", "paused", "done"] }).notNull().default("active"),
  notes: text("notes").notNull().default(""),
  lastContact: text("last_contact"),
  nextFollow: text("next_follow"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const projects = sqliteTable("projects", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  clientId: integer("client_id"),
  title: text("title").notNull(),
  status: text("status", { enum: ["quoting", "in_progress", "review", "delivered", "paused"] }).notNull().default("in_progress"),
  deadline: text("deadline"),
  budgetCents: integer("budget_cents").notNull().default(0),
  progress: integer("progress").notNull().default(0),
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const documents = sqliteTable("documents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  clientId: integer("client_id"),
  projectId: integer("project_id"),
  kind: text("kind", { enum: ["quote", "invoice"] }).notNull().default("quote"),
  number: text("number").notNull().default(""),
  title: text("title").notNull(),
  amountCents: integer("amount_cents").notNull().default(0),
  status: text("status", { enum: ["draft", "sent", "accepted", "paid", "void"] }).notNull().default("draft"),
  issueDate: text("issue_date"),
  dueDate: text("due_date"),
  items: text("items").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  businessName: text("business_name").notNull().default(""),
  currency: text("currency").notNull().default("¥"),
  paymentInfo: text("payment_info").notNull().default(""),
});
