import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, eq } from "drizzle-orm";
import * as schema from "./schema";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const ok = z.object({ ok: z.literal(true), id: z.number() });

const clientOut = z.object({
  id: z.number(), name: z.string(), company: z.string(), contact: z.string(),
  status: z.enum(["prospect", "active", "paused", "done"]), notes: z.string(),
  lastContact: z.string().nullable(), nextFollow: z.string().nullable(),
});
const projectOut = z.object({
  id: z.number(), clientId: z.number().nullable(), title: z.string(),
  status: z.enum(["quoting", "in_progress", "review", "delivered", "paused"]),
  deadline: z.string().nullable(), budgetCents: z.number(), progress: z.number(), notes: z.string(),
});
const docOut = z.object({
  id: z.number(), clientId: z.number().nullable(), projectId: z.number().nullable(),
  kind: z.enum(["quote", "invoice"]), number: z.string(), title: z.string(),
  amountCents: z.number(), status: z.enum(["draft", "sent", "accepted", "paid", "void"]),
  issueDate: z.string().nullable(), dueDate: z.string().nullable(), items: z.string(), notes: z.string(),
});

export const Actions = {
  getState: defineAction({
    description: "读取全部客户、项目、报价/发票与工作室设置。",
    request: z.object({}),
    response: z.object({
      clients: z.array(clientOut),
      projects: z.array(projectOut),
      documents: z.array(docOut),
      settings: z.object({ businessName: z.string(), currency: z.string(), paymentInfo: z.string() }),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [clients, projects, documents, settingsRows] = await Promise.all([
        db.select().from(schema.clients).orderBy(asc(schema.clients.id)),
        db.select().from(schema.projects).orderBy(asc(schema.projects.id)),
        db.select().from(schema.documents).orderBy(asc(schema.documents.id)),
        db.select().from(schema.settings),
      ]);
      const s = settingsRows[0];
      return {
        clients: clients.map((c) => ({ id: c.id, name: c.name, company: c.company, contact: c.contact, status: c.status, notes: c.notes, lastContact: c.lastContact, nextFollow: c.nextFollow })),
        projects: projects.map((p) => ({ id: p.id, clientId: p.clientId, title: p.title, status: p.status, deadline: p.deadline, budgetCents: p.budgetCents, progress: p.progress, notes: p.notes })),
        documents: documents.map((d) => ({ id: d.id, clientId: d.clientId, projectId: d.projectId, kind: d.kind, number: d.number, title: d.title, amountCents: d.amountCents, status: d.status, issueDate: d.issueDate, dueDate: d.dueDate, items: d.items, notes: d.notes })),
        settings: { businessName: s?.businessName ?? "", currency: s?.currency ?? "¥", paymentInfo: s?.paymentInfo ?? "" },
      };
    },
  }),

  saveClient: defineAction({
    description: "新增或更新一位客户（id 为 null 时新增）。",
    request: z.object({
      id: z.number().int().nullable(),
      name: z.string().trim().min(1, "请填写客户名称").max(80),
      company: z.string().trim().max(120),
      contact: z.string().trim().max(200),
      status: z.enum(["prospect", "active", "paused", "done"]),
      notes: z.string().max(2000),
      lastContact: dateStr,
      nextFollow: dateStr,
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { name: args.name, company: args.company, contact: args.contact, status: args.status, notes: args.notes, lastContact: args.lastContact, nextFollow: args.nextFollow };
      let id = args.id;
      if (id == null) {
        const [row] = await db.insert(schema.clients).values(values).returning();
        if (!row) throw new Error("保存客户失败，请重试");
        id = row.id;
      } else {
        await db.update(schema.clients).set(values).where(eq(schema.clients.id, id));
      }
      ctx.invalidateQueries();
      return { ok: true, id };
    },
  }),

  deleteClient: defineAction({
    description: "删除一位客户，其项目与单据保留但不再关联客户。",
    request: z.object({ id: z.number().int() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db.update(schema.projects).set({ clientId: null }).where(eq(schema.projects.clientId, args.id)),
        db.update(schema.documents).set({ clientId: null }).where(eq(schema.documents.clientId, args.id)),
        db.delete(schema.clients).where(eq(schema.clients.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true, id: args.id };
    },
  }),

  saveProject: defineAction({
    description: "新增或更新一个项目（id 为 null 时新增），含截止日、预算与进度。",
    request: z.object({
      id: z.number().int().nullable(),
      clientId: z.number().int().nullable(),
      title: z.string().trim().min(1, "请填写项目名称").max(120),
      status: z.enum(["quoting", "in_progress", "review", "delivered", "paused"]),
      deadline: dateStr,
      budgetCents: z.number().int().min(0).max(100_000_000_00),
      progress: z.number().int().min(0).max(100),
      notes: z.string().max(2000),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { clientId: args.clientId, title: args.title, status: args.status, deadline: args.deadline, budgetCents: args.budgetCents, progress: args.progress, notes: args.notes };
      let id = args.id;
      if (id == null) {
        const [row] = await db.insert(schema.projects).values(values).returning();
        if (!row) throw new Error("保存项目失败，请重试");
        id = row.id;
      } else {
        await db.update(schema.projects).set(values).where(eq(schema.projects.id, id));
      }
      ctx.invalidateQueries();
      return { ok: true, id };
    },
  }),

  deleteProject: defineAction({
    description: "删除一个项目，其单据保留但不再关联项目。",
    request: z.object({ id: z.number().int() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db.update(schema.documents).set({ projectId: null }).where(eq(schema.documents.projectId, args.id)),
        db.delete(schema.projects).where(eq(schema.projects.id, args.id)),
      ]);
      ctx.invalidateQueries();
      return { ok: true, id: args.id };
    },
  }),

  saveDocument: defineAction({
    description: "新增或更新一张报价单或发票（id 为 null 时新增）。",
    request: z.object({
      id: z.number().int().nullable(),
      clientId: z.number().int().nullable(),
      projectId: z.number().int().nullable(),
      kind: z.enum(["quote", "invoice"]),
      number: z.string().trim().max(40),
      title: z.string().trim().min(1, "请填写单据标题").max(120),
      amountCents: z.number().int().min(0).max(100_000_000_00),
      status: z.enum(["draft", "sent", "accepted", "paid", "void"]),
      issueDate: dateStr,
      dueDate: dateStr,
      items: z.string().max(4000),
      notes: z.string().max(2000),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const values = { clientId: args.clientId, projectId: args.projectId, kind: args.kind, number: args.number, title: args.title, amountCents: args.amountCents, status: args.status, issueDate: args.issueDate, dueDate: args.dueDate, items: args.items, notes: args.notes };
      let id = args.id;
      if (id == null) {
        const [row] = await db.insert(schema.documents).values(values).returning();
        if (!row) throw new Error("保存单据失败，请重试");
        id = row.id;
      } else {
        await db.update(schema.documents).set(values).where(eq(schema.documents.id, id));
      }
      ctx.invalidateQueries();
      return { ok: true, id };
    },
  }),

  deleteDocument: defineAction({
    description: "删除一张报价单或发票。",
    request: z.object({ id: z.number().int() }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.documents).where(eq(schema.documents.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, id: args.id };
    },
  }),

  saveSettings: defineAction({
    description: "保存工作室名称、币种符号与收款信息，用于报价/发票预览。",
    request: z.object({
      businessName: z.string().trim().max(80),
      currency: z.string().trim().min(1).max(4),
      paymentInfo: z.string().max(1000),
    }),
    response: ok,
    async handler(ctx, args): Promise<z.infer<typeof ok>> {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.settings);
      if (existing.length === 0) {
        await db.insert(schema.settings).values({ id: 1, ...args });
      } else {
        await db.update(schema.settings).set(args).where(eq(schema.settings.id, 1));
      }
      ctx.invalidateQueries();
      return { ok: true, id: 1 };
    },
  }),
} satisfies ActionsModule;
