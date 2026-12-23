import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type Client = State["clients"][number];
type Project = State["projects"][number];
type Doc = State["documents"][number];
type Tab = "overview" | "clients" | "projects" | "docs";
type Sheet = { type: "client" | "project" | "doc" | "settings"; id: number | null } | null;

const CLIENT_STATUS: Record<Client["status"], string> = { prospect: "意向", active: "合作中", paused: "暂停", done: "已结束" };
const PROJECT_STATUS: Record<Project["status"], string> = { quoting: "报价中", in_progress: "进行中", review: "待确认", delivered: "已交付", paused: "暂停" };
const DOC_STATUS: Record<Doc["status"], string> = { draft: "草稿", sent: "已发送", accepted: "已确认", paid: "已收款", void: "作废" };

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function daysUntil(date: string | null): number | null {
  if (!date) return null;
  const a = new Date(`${todayStr()}T00:00:00`).getTime();
  const b = new Date(`${date}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}
function deadlineLabel(date: string | null): { text: string; tone: "red" | "amber" | "dim" } {
  const d = daysUntil(date);
  if (d == null || !date) return { text: "未设截止日", tone: "dim" };
  if (d < 0) return { text: `${date} · 已逾期 ${-d} 天`, tone: "red" };
  if (d === 0) return { text: `${date} · 今天截止`, tone: "amber" };
  if (d <= 7) return { text: `${date} · 还剩 ${d} 天`, tone: "amber" };
  return { text: `${date} · 还剩 ${d} 天`, tone: "dim" };
}
function money(cents: number, currency: string): string {
  const v = cents / 100;
  return `${currency}${v.toLocaleString("zh-CN", { minimumFractionDigits: v % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
}
const toCents = (s: string) => Math.max(0, Math.round((parseFloat(s) || 0) * 100));
const fromCents = (c: number) => (c === 0 ? "" : String(c / 100));

const inputCls = "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--amber)]";
const labelCls = "block text-sm font-medium text-[var(--dim)] mb-1";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className={labelCls}>{label}</span>
      {children}
    </div>
  );
}

function Badge({ tone, children }: { tone: "red" | "amber" | "green" | "dim"; children: ReactNode }) {
  const cls = {
    red: "bg-[var(--red-bg)] text-[var(--red)]",
    amber: "bg-[var(--amber-bg)] text-[var(--amber)]",
    green: "bg-[var(--green-bg)] text-[var(--green)]",
    dim: "bg-[var(--surface2)] text-[var(--dim)]",
  }[tone];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}

export function App() {
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const [tab, setTab] = useState<Tab>("overview");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const onErr = (e: unknown) => setNotice(e instanceof Error ? e.message : "保存失败，请重试");

  const saveClient = useMutation({ mutationFn: (a: Parameters<typeof api.saveClient>[0]) => api.saveClient(a), onSuccess: () => { invalidate(); setSheet(null); setNotice("客户已保存"); }, onError: onErr });
  const deleteClient = useMutation({ mutationFn: (id: number) => api.deleteClient({ id }), onSuccess: () => { invalidate(); setSheet(null); setNotice("客户已删除"); }, onError: onErr });
  const saveProject = useMutation({ mutationFn: (a: Parameters<typeof api.saveProject>[0]) => api.saveProject(a), onSuccess: () => { invalidate(); setSheet(null); setNotice("项目已保存"); }, onError: onErr });
  const deleteProject = useMutation({ mutationFn: (id: number) => api.deleteProject({ id }), onSuccess: () => { invalidate(); setSheet(null); setNotice("项目已删除"); }, onError: onErr });
  const saveDoc = useMutation({ mutationFn: (a: Parameters<typeof api.saveDocument>[0]) => api.saveDocument(a), onSuccess: () => { invalidate(); setSheet(null); setNotice("单据已保存"); }, onError: onErr });
  const deleteDoc = useMutation({ mutationFn: (id: number) => api.deleteDocument({ id }), onSuccess: () => { invalidate(); setSheet(null); setPreviewId(null); setNotice("单据已删除"); }, onError: onErr });
  const saveSettings = useMutation({ mutationFn: (a: Parameters<typeof api.saveSettings>[0]) => api.saveSettings(a), onSuccess: () => { invalidate(); setSheet(null); setNotice("设置已保存"); }, onError: onErr });

  const data = state.data;
  const currency = data?.settings.currency ?? "¥";
  const clientName = useMemo(() => {
    const m = new Map<number, string>();
    data?.clients.forEach((c) => m.set(c.id, c.company ? `${c.name}（${c.company}）` : c.name));
    return m;
  }, [data]);

  const stats = useMemo(() => {
    if (!data) return null;
    const openProjects = data.projects.filter((p) => p.status !== "delivered");
    const overdue = openProjects.filter((p) => (daysUntil(p.deadline) ?? 99) < 0);
    const dueSoon = openProjects.filter((p) => { const d = daysUntil(p.deadline); return d != null && d >= 0 && d <= 7; });
    const receivable = data.documents.filter((d) => d.kind === "invoice" && (d.status === "sent" || d.status === "accepted"));
    const overdueInvoices = receivable.filter((d) => (daysUntil(d.dueDate) ?? 99) < 0);
    const paidTotal = data.documents.filter((d) => d.kind === "invoice" && d.status === "paid").reduce((s, d) => s + d.amountCents, 0);
    const pendingQuotes = data.documents.filter((d) => d.kind === "quote" && d.status === "sent");
    const followUps = data.clients
      .filter((c) => c.status !== "done" && c.nextFollow && (daysUntil(c.nextFollow) ?? 99) <= 3)
      .sort((a, b) => (a.nextFollow ?? "").localeCompare(b.nextFollow ?? ""));
    const upcoming = [...openProjects].filter((p) => p.deadline).sort((a, b) => (a.deadline ?? "").localeCompare(b.deadline ?? "")).slice(0, 6);
    return {
      openProjects, overdue, dueSoon, receivable,
      receivableSum: receivable.reduce((s, d) => s + d.amountCents, 0),
      overdueInvoices, paidTotal, pendingQuotes, followUps, upcoming,
      activeClients: data.clients.filter((c) => c.status === "active").length,
    };
  }, [data]);

  const q = search.trim().toLowerCase();
  const match = (...parts: (string | null | undefined)[]) => !q || parts.some((p) => p?.toLowerCase().includes(q));

  const tabs: { key: Tab; label: string }[] = [
    { key: "overview", label: "总览" },
    { key: "clients", label: "客户" },
    { key: "projects", label: "项目" },
    { key: "docs", label: "报价 / 发票" },
  ];

  const previewDoc = data?.documents.find((d) => d.id === previewId) ?? null;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-28">
        {/* 顶部 */}
        <header className="flex items-end justify-between gap-3 pb-4 pt-5">
          <div>
            <p className="text-sm text-[var(--dim)]">{todayStr()} · {data?.settings.businessName || "自由职业客户台"}</p>
            <h1 className="font-serif-d text-3xl font-black leading-tight">先交什么，先催谁</h1>
          </div>
          <button type="button" aria-label="工作室设置" onClick={() => setSheet({ type: "settings", id: null })}
            className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium">
            设置
          </button>
        </header>

        {/* 页签 */}
        <nav aria-label="主要页签" className="sticky top-0 z-20 -mx-4 bg-[var(--bg)]/95 px-4 py-2 backdrop-blur">
          <div className="grid grid-cols-4 gap-1 rounded-2xl bg-[var(--surface2)] p-1">
            {tabs.map((t) => (
              <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => setTab(t.key)}
                className={`whitespace-nowrap rounded-xl px-1 py-2.5 text-[13px] font-semibold ${tab === t.key ? "bg-[var(--ink)] text-[#f7f5f0] dark:bg-[var(--accent)] dark:text-[var(--on-accent)]" : "text-[var(--dim)]"}`}>
                {t.label}
              </button>
            ))}
          </div>
          {tab !== "overview" && (
            <input aria-label="搜索" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder={tab === "clients" ? "搜客户名 / 公司 / 联系方式" : tab === "projects" ? "搜项目 / 客户" : "搜单据标题 / 编号 / 客户"}
              className={`${inputCls} mt-2`} />
          )}
        </nav>

        {notice && (
          <p role="status" className="mt-3 rounded-xl bg-[var(--green-bg)] px-3 py-2 text-sm text-[var(--green)]">{notice}</p>
        )}
        {state.isPending && <p className="py-16 text-center text-[var(--dim)]">正在打开客户台…</p>}
        {state.error && (
          <div className="py-16 text-center">
            <p className="text-[var(--red)]">没能打开数据。</p>
            <button type="button" onClick={() => state.refetch()} className="mt-3 rounded-full bg-[var(--accent)] px-4 py-2 font-medium text-[var(--on-accent)]">重新加载</button>
          </div>
        )}

        {data && stats && tab === "overview" && (
          <section className="mt-4 space-y-6">
            {/* 今日要盯 */}
            <div className="rounded-3xl bg-[var(--ink)] p-5 text-[#f7f5f0]">
              <p className="text-sm opacity-70">今日要盯</p>
              <div className="mt-3 grid grid-cols-2 gap-4">
                <div>
                  <p className="font-serif-d text-4xl font-black">{stats.overdue.length + stats.dueSoon.length}<span className="ml-1 text-base font-semibold opacity-70">个</span></p>
                  <p className="mt-1 text-sm opacity-80">逾期 / 7 天内截止的项目{stats.overdue.length > 0 ? `（逾期 ${stats.overdue.length}）` : ""}</p>
                </div>
                <div>
                  <p className="font-serif-d text-4xl font-black">{money(stats.receivableSum, currency)}</p>
                  <p className="mt-1 text-sm opacity-80">待收款 · {stats.receivable.length} 张发票{stats.overdueInvoices.length > 0 ? `（${stats.overdueInvoices.length} 张已过付款日）` : ""}</p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2 text-sm">
                <span className="rounded-full bg-white/10 px-3 py-1">进行中项目 {stats.openProjects.length}</span>
                <span className="rounded-full bg-white/10 px-3 py-1">合作中客户 {stats.activeClients}</span>
                <span className="rounded-full bg-white/10 px-3 py-1">待确认报价 {stats.pendingQuotes.length}</span>
                <span className="rounded-full bg-white/10 px-3 py-1">累计已收 {money(stats.paidTotal, currency)}</span>
              </div>
            </div>

            {data.clients.length === 0 && data.projects.length === 0 && data.documents.length === 0 && (
              <div className="rounded-3xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 text-center">
                <p className="font-serif-d text-xl font-bold">从第一位客户开始</p>
                <p className="mx-auto mt-2 max-w-sm text-sm text-[var(--dim)]">先录一位客户，再挂上项目和截止日；报价确认后转成发票，待收款会自动汇总到上面。</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => setSheet({ type: "client", id: null })} className="rounded-full bg-[var(--accent)] px-4 py-2 font-medium text-[var(--on-accent)]">+ 新增客户</button>
                  <button type="button" onClick={() => setSheet({ type: "settings", id: null })} className="rounded-full border border-[var(--border)] px-4 py-2 font-medium">填工作室信息</button>
                </div>
              </div>
            )}

            {stats.followUps.length > 0 && (
              <div>
                <h2 className="font-serif-d text-lg font-bold">该跟进的客户</h2>
                <ul className="mt-2 divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
                  {stats.followUps.map((c) => {
                    const d = daysUntil(c.nextFollow);
                    return (
                      <li key={c.id}>
                        <button type="button" onClick={() => setSheet({ type: "client", id: c.id })} className="flex w-full items-center justify-between gap-3 py-3 text-left">
                          <span>
                            <span className="font-medium">{c.name}</span>
                            {c.company && <span className="text-[var(--dim)]"> · {c.company}</span>}
                            {c.contact && <span className="block text-sm text-[var(--dim)]">{c.contact}</span>}
                          </span>
                          <Badge tone={d != null && d < 0 ? "red" : "amber"}>{d != null && d < 0 ? `逾期 ${-d} 天未跟进` : d === 0 ? "今天跟进" : `${d} 天后跟进`}</Badge>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {stats.upcoming.length > 0 && (
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="font-serif-d text-lg font-bold">临近截止</h2>
                  <button type="button" onClick={() => setTab("projects")} className="px-2 py-1 text-sm font-medium text-[var(--amber)]">全部项目</button>
                </div>
                <ul className="mt-2 space-y-2">
                  {stats.upcoming.map((p) => <ProjectRow key={p.id} p={p} client={p.clientId ? clientName.get(p.clientId) : undefined} currency={currency} onOpen={() => setSheet({ type: "project", id: p.id })} />)}
                </ul>
              </div>
            )}

            {stats.receivable.length > 0 && (
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="font-serif-d text-lg font-bold">待收款</h2>
                  <button type="button" onClick={() => setTab("docs")} className="px-2 py-1 text-sm font-medium text-[var(--amber)]">全部单据</button>
                </div>
                <ul className="mt-2 space-y-2">
                  {[...stats.receivable].sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999")).map((d) => (
                    <DocRow key={d.id} d={d} client={d.clientId ? clientName.get(d.clientId) : undefined} currency={currency}
                      onOpen={() => setPreviewId(d.id)}
                      onMarkPaid={() => saveDoc.mutate({ ...d, status: "paid" })} />
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {data && tab === "clients" && (
          <section className="mt-4">
            <ListHead title={`客户（${data.clients.length}）`} actionLabel="+ 新增客户" onAction={() => setSheet({ type: "client", id: null })} />
            {data.clients.filter((c) => match(c.name, c.company, c.contact, c.notes)).length === 0 ? (
              <Empty text={data.clients.length === 0 ? "还没有客户。录入第一位，后面的项目和单据都能挂到他名下。" : "没有符合搜索的客户。"} />
            ) : (
              <ul className="mt-3 space-y-2">
                {data.clients.filter((c) => match(c.name, c.company, c.contact, c.notes)).map((c) => {
                  const projects = data.projects.filter((p) => p.clientId === c.id && p.status !== "delivered").length;
                  const owed = data.documents.filter((d) => d.clientId === c.id && d.kind === "invoice" && (d.status === "sent" || d.status === "accepted")).reduce((s, d) => s + d.amountCents, 0);
                  const follow = daysUntil(c.nextFollow);
                  return (
                    <li key={c.id}>
                      <button type="button" onClick={() => setSheet({ type: "client", id: c.id })} className="w-full rounded-2xl bg-[var(--surface)] p-4 text-left shadow-sm">
                        <span className="flex items-start justify-between gap-3">
                          <span className="font-serif-d text-lg font-bold">{c.name}{c.company && <span className="ml-2 text-sm font-semibold text-[var(--dim)]">{c.company}</span>}</span>
                          <Badge tone={c.status === "active" ? "green" : c.status === "prospect" ? "amber" : "dim"}>{CLIENT_STATUS[c.status]}</Badge>
                        </span>
                        {c.contact && <span className="mt-1 block text-sm text-[var(--dim)]">{c.contact}</span>}
                        <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--dim)]">
                          <span>在手项目 {projects}</span>
                          {owed > 0 && <span className="font-medium text-[var(--amber)]">待收 {money(owed, currency)}</span>}
                          {c.nextFollow && <span className={follow != null && follow < 0 ? "font-medium text-[var(--red)]" : ""}>下次跟进 {c.nextFollow}</span>}
                          {c.lastContact && <span>上次联系 {c.lastContact}</span>}
                        </span>
                        {c.notes && <span className="mt-2 block line-clamp-2 text-sm">{c.notes}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {data && tab === "projects" && (
          <section className="mt-4">
            <ListHead title={`项目（${data.projects.length}）`} actionLabel="+ 新增项目" onAction={() => setSheet({ type: "project", id: null })} />
            {data.projects.filter((p) => match(p.title, p.notes, p.clientId ? clientName.get(p.clientId) : "")).length === 0 ? (
              <Empty text={data.projects.length === 0 ? "还没有项目。把在谈或在做的活儿录进来，截止日会自动排队提醒。" : "没有符合搜索的项目。"} />
            ) : (
              <ul className="mt-3 space-y-2">
                {[...data.projects]
                  .filter((p) => match(p.title, p.notes, p.clientId ? clientName.get(p.clientId) : ""))
                  .sort((a, b) => Number(a.status === "delivered") - Number(b.status === "delivered") || (a.deadline ?? "9999-99").localeCompare(b.deadline ?? "9999-99"))
                  .map((p) => <ProjectRow key={p.id} p={p} client={p.clientId ? clientName.get(p.clientId) : undefined} currency={currency} onOpen={() => setSheet({ type: "project", id: p.id })} />)}
              </ul>
            )}
          </section>
        )}

        {data && tab === "docs" && (
          <section className="mt-4">
            <ListHead title={`报价 / 发票（${data.documents.length}）`} actionLabel="+ 新建单据" onAction={() => setSheet({ type: "doc", id: null })} />
            {data.documents.filter((d) => match(d.title, d.number, d.clientId ? clientName.get(d.clientId) : "")).length === 0 ? (
              <Empty text={data.documents.length === 0 ? "还没有报价或发票。新建一张，填好明细就能预览并复制成文本发给客户。" : "没有符合搜索的单据。"} />
            ) : (
              <ul className="mt-3 space-y-2">
                {[...data.documents]
                  .filter((d) => match(d.title, d.number, d.clientId ? clientName.get(d.clientId) : ""))
                  .sort((a, b) => b.id - a.id)
                  .map((d) => (
                    <DocRow key={d.id} d={d} client={d.clientId ? clientName.get(d.clientId) : undefined} currency={currency}
                      onOpen={() => setPreviewId(d.id)}
                      onMarkPaid={d.kind === "invoice" && (d.status === "sent" || d.status === "accepted") ? () => saveDoc.mutate({ ...d, status: "paid" }) : undefined} />
                  ))}
              </ul>
            )}
          </section>
        )}
      </main>

      {/* 底部快捷新增 */}
      <div className="fixed inset-x-0 bottom-0 z-20 pb-safe">
        <div className="mx-auto flex max-w-3xl gap-2 px-4 pb-3">
          <button type="button" onClick={() => setSheet({ type: "client", id: null })} className="flex-1 rounded-full bg-[var(--surface)] py-3 font-semibold shadow-lg ring-1 ring-[var(--border)]">+ 客户</button>
          <button type="button" onClick={() => setSheet({ type: "project", id: null })} className="flex-1 rounded-full bg-[var(--surface)] py-3 font-semibold shadow-lg ring-1 ring-[var(--border)]">+ 项目</button>
          <button type="button" onClick={() => setSheet({ type: "doc", id: null })} className="flex-1 rounded-full bg-[var(--ink)] py-3 font-semibold text-[#f7f5f0] shadow-lg dark:bg-[var(--accent)] dark:text-[var(--on-accent)]">+ 报价/发票</button>
        </div>
      </div>

      {/* 表单抽屉 */}
      {sheet && data && (
        <div className="fixed inset-0 z-30 flex items-end bg-black/45 sm:items-center sm:justify-center" role="dialog" aria-modal="true">
          <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-[var(--bg)] p-5 pb-safe sm:max-w-lg sm:rounded-3xl">
            {sheet.type === "client" && (
              <ClientForm key={`c-${sheet.id ?? "new"}`} initial={data.clients.find((c) => c.id === sheet.id) ?? null}
                saving={saveClient.isPending}
                onClose={() => setSheet(null)}
                onSave={(v) => saveClient.mutate(v)}
                onDelete={sheet.id != null ? () => deleteClient.mutate(sheet.id as number) : undefined} />
            )}
            {sheet.type === "project" && (
              <ProjectForm key={`p-${sheet.id ?? "new"}`} initial={data.projects.find((p) => p.id === sheet.id) ?? null} clients={data.clients}
                saving={saveProject.isPending}
                onClose={() => setSheet(null)}
                onSave={(v) => saveProject.mutate(v)}
                onDelete={sheet.id != null ? () => deleteProject.mutate(sheet.id as number) : undefined} />
            )}
            {sheet.type === "doc" && (
              <DocForm key={`d-${sheet.id ?? "new"}`} initial={data.documents.find((d) => d.id === sheet.id) ?? null} clients={data.clients} projects={data.projects}
                saving={saveDoc.isPending}
                onClose={() => setSheet(null)}
                onSave={(v) => saveDoc.mutate(v)}
                onDelete={sheet.id != null ? () => deleteDoc.mutate(sheet.id as number) : undefined} />
            )}
            {sheet.type === "settings" && (
              <SettingsForm key="settings" initial={data.settings} saving={saveSettings.isPending}
                onClose={() => setSheet(null)} onSave={(v) => saveSettings.mutate(v)} />
            )}
          </div>
        </div>
      )}

      {/* 单据预览 */}
      {previewDoc && data && (
        <DocPreview doc={previewDoc} client={previewDoc.clientId ? clientName.get(previewDoc.clientId) : undefined}
          settings={data.settings} currency={currency}
          onClose={() => setPreviewId(null)}
          onEdit={() => { setPreviewId(null); setSheet({ type: "doc", id: previewDoc.id }); }}
          onStatus={(status) => saveDoc.mutate({ ...previewDoc, status })}
          onConvert={previewDoc.kind === "quote" ? () => {
            saveDoc.mutate({ ...previewDoc, id: null, kind: "invoice", status: "draft", number: "", issueDate: todayStr() });
            setPreviewId(null);
          } : undefined} />
      )}
    </div>
  );
}

function ListHead({ title, actionLabel, onAction }: { title: string; actionLabel: string; onAction: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="font-serif-d text-xl font-bold">{title}</h2>
      <button type="button" onClick={onAction} className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)]">{actionLabel}</button>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="mt-6 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--dim)]">{text}</p>;
}

function ProjectRow({ p, client, currency, onOpen }: { p: Project; client?: string; currency: string; onOpen: () => void }) {
  const dl = deadlineLabel(p.deadline);
  const done = p.status === "delivered";
  return (
    <li>
      <button type="button" onClick={onOpen} className={`w-full rounded-2xl bg-[var(--surface)] p-4 text-left shadow-sm ${done ? "opacity-60" : ""}`}>
        <span className="flex items-start justify-between gap-3">
          <span className="font-medium">{p.title}{client && <span className="ml-2 text-sm font-normal text-[var(--dim)]">{client}</span>}</span>
          <Badge tone={done ? "green" : p.status === "review" ? "amber" : "dim"}>{PROJECT_STATUS[p.status]}</Badge>
        </span>
        <span className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className={dl.tone === "red" ? "font-semibold text-[var(--red)]" : dl.tone === "amber" ? "font-semibold text-[var(--amber)]" : "text-[var(--dim)]"}>{done ? `截止 ${p.deadline ?? "—"}` : dl.text}</span>
          {p.budgetCents > 0 && <span className="text-[var(--dim)]">预算 {money(p.budgetCents, currency)}</span>}
          <span className="text-[var(--dim)]">进度 {p.progress}%</span>
        </span>
        <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-[var(--surface2)]">
          <span className="block h-full rounded-full bg-[var(--green)]" style={{ width: `${p.progress}%` }} />
        </span>
      </button>
    </li>
  );
}

function DocRow({ d, client, currency, onOpen, onMarkPaid }: { d: Doc; client?: string; currency: string; onOpen: () => void; onMarkPaid?: () => void }) {
  const overdue = d.kind === "invoice" && (d.status === "sent" || d.status === "accepted") && (daysUntil(d.dueDate) ?? 99) < 0;
  return (
    <li className="rounded-2xl bg-[var(--surface)] p-4 shadow-sm">
      <button type="button" onClick={onOpen} className="w-full text-left">
        <span className="flex items-start justify-between gap-3">
          <span className="font-medium">
            <span className="mr-2 rounded-md bg-[var(--surface2)] px-1.5 py-0.5 text-xs font-semibold">{d.kind === "quote" ? "报价" : "发票"}</span>
            {d.title}
          </span>
          <span className="font-serif-d text-lg font-bold">{money(d.amountCents, currency)}</span>
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--dim)]">
          {client && <span>{client}</span>}
          {d.number && <span>#{d.number}</span>}
          {d.dueDate && <span className={overdue ? "font-semibold text-[var(--red)]" : ""}>{d.kind === "quote" ? "有效期至" : "付款日"} {d.dueDate}{overdue ? " · 已逾期" : ""}</span>}
          <Badge tone={d.status === "paid" || d.status === "accepted" ? "green" : d.status === "sent" ? "amber" : "dim"}>{DOC_STATUS[d.status]}</Badge>
        </span>
      </button>
      {onMarkPaid && (
        <button type="button" onClick={onMarkPaid} className="mt-3 w-full rounded-xl bg-[var(--green-bg)] py-2 text-sm font-semibold text-[var(--green)]">标记已收款</button>
      )}
    </li>
  );
}

/* ---------- 表单 ---------- */

function FormShell({ title, onClose, onSubmit, saving, error, onDelete, children }: {
  title: string; onClose: () => void; onSubmit: (e: FormEvent) => void; saving: boolean; error: string;
  onDelete?: () => void; children: ReactNode;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <form onSubmit={onSubmit}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-serif-d text-2xl font-black">{title}</h2>
        <button type="button" aria-label="关闭" onClick={onClose} className="rounded-full bg-[var(--surface2)] px-3 py-1.5 text-sm font-medium">关闭</button>
      </div>
      <div className="space-y-4">{children}</div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-[var(--red)]">{error}</p>}
      <button type="submit" disabled={saving} className="mt-5 w-full rounded-2xl bg-[var(--ink)] py-3.5 font-semibold text-[#f7f5f0] disabled:opacity-50 dark:bg-[var(--accent)] dark:text-[var(--on-accent)]">
        {saving ? "保存中…" : "保存"}
      </button>
      {onDelete && (
        confirming ? (
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={onDelete} className="flex-1 rounded-2xl bg-[var(--red)] py-3 font-semibold text-white">确认删除</button>
            <button type="button" onClick={() => setConfirming(false)} className="flex-1 rounded-2xl bg-[var(--surface2)] py-3 font-medium">取消</button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="mt-3 w-full py-2 text-sm font-medium text-[var(--red)]">删除这一条</button>
        )
      )}
    </form>
  );
}

function ClientForm({ initial, saving, onClose, onSave, onDelete }: {
  initial: Client | null; saving: boolean; onClose: () => void;
  onSave: (v: Parameters<typeof api.saveClient>[0]) => void; onDelete?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [company, setCompany] = useState(initial?.company ?? "");
  const [contact, setContact] = useState(initial?.contact ?? "");
  const [status, setStatus] = useState<Client["status"]>(initial?.status ?? "active");
  const [lastContact, setLastContact] = useState(initial?.lastContact ?? "");
  const [nextFollow, setNextFollow] = useState(initial?.nextFollow ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [error, setError] = useState("");
  return (
    <FormShell title={initial ? "编辑客户" : "新增客户"} onClose={onClose} saving={saving} error={error} onDelete={onDelete}
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) { setError("请填写客户名称"); return; }
        onSave({ id: initial?.id ?? null, name: name.trim(), company, contact, status, notes, lastContact: lastContact || null, nextFollow: nextFollow || null });
      }}>
      <Field label="客户名称 *"><input {...FIELDS.saveClient.name} aria-label="客户名称" value={name} onChange={(e) => setName(e.target.value)} placeholder="如：王小明" className={inputCls} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="公司 / 品牌"><input {...FIELDS.saveClient.company} aria-label="公司或品牌" value={company} onChange={(e) => setCompany(e.target.value)} className={inputCls} /></Field>
        <Field label="状态">
          <select aria-label="客户状态" value={status} onChange={(e) => setStatus(e.target.value as Client["status"])} className={inputCls}>
            {Object.entries(CLIENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      </div>
      <Field label="联系方式"><input {...FIELDS.saveClient.contact} aria-label="联系方式" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="微信 / 电话 / 邮箱" className={inputCls} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="上次联系"><input aria-label="上次联系日期" type="date" value={lastContact} onChange={(e) => setLastContact(e.target.value)} className={inputCls} /></Field>
        <Field label="下次跟进"><input aria-label="下次跟进日期" type="date" value={nextFollow} onChange={(e) => setNextFollow(e.target.value)} className={inputCls} /></Field>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={() => { setLastContact(todayStr()); }} className="rounded-full bg-[var(--surface2)] px-3 py-1.5 text-sm font-medium">刚联系过（设为今天）</button>
      </div>
      <Field label="备注"><textarea {...FIELDS.saveClient.notes} aria-label="客户备注" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="偏好、结算习惯、雷区…" className={inputCls} /></Field>
    </FormShell>
  );
}

function ProjectForm({ initial, clients, saving, onClose, onSave, onDelete }: {
  initial: Project | null; clients: Client[]; saving: boolean; onClose: () => void;
  onSave: (v: Parameters<typeof api.saveProject>[0]) => void; onDelete?: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [clientId, setClientId] = useState<string>(initial?.clientId ? String(initial.clientId) : "");
  const [status, setStatus] = useState<Project["status"]>(initial?.status ?? "in_progress");
  const [deadline, setDeadline] = useState(initial?.deadline ?? "");
  const [budget, setBudget] = useState(fromCents(initial?.budgetCents ?? 0));
  const [progress, setProgress] = useState(initial?.progress ?? 0);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [error, setError] = useState("");
  return (
    <FormShell title={initial ? "编辑项目" : "新增项目"} onClose={onClose} saving={saving} error={error} onDelete={onDelete}
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) { setError("请填写项目名称"); return; }
        onSave({ id: initial?.id ?? null, clientId: clientId ? Number(clientId) : null, title: title.trim(), status, deadline: deadline || null, budgetCents: toCents(budget), progress: status === "delivered" ? 100 : progress, notes });
      }}>
      <Field label="项目名称 *"><input {...FIELDS.saveProject.title} aria-label="项目名称" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="如：品牌官网改版" className={inputCls} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="客户">
          <select aria-label="所属客户" value={clientId} onChange={(e) => setClientId(e.target.value)} className={inputCls}>
            <option value="">未指定</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? `（${c.company}）` : ""}</option>)}
          </select>
        </Field>
        <Field label="状态">
          <select aria-label="项目状态" value={status} onChange={(e) => setStatus(e.target.value as Project["status"])} className={inputCls}>
            {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="截止日期"><input aria-label="截止日期" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputCls} /></Field>
        <Field label="预算金额"><input aria-label="预算金额" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="0" className={inputCls} /></Field>
      </div>
      <Field label={`进度 ${status === "delivered" ? 100 : progress}%`}>
        <input aria-label="项目进度" type="range" min={0} max={100} step={5} value={status === "delivered" ? 100 : progress}
          onChange={(e) => setProgress(Number(e.target.value))} className="w-full accent-[#0f766e]" />
      </Field>
      <Field label="备注"><textarea {...FIELDS.saveProject.notes} aria-label="项目备注" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="交付物、里程碑、修改轮次…" className={inputCls} /></Field>
    </FormShell>
  );
}

function DocForm({ initial, clients, projects, saving, onClose, onSave, onDelete }: {
  initial: Doc | null; clients: Client[]; projects: Project[]; saving: boolean; onClose: () => void;
  onSave: (v: Parameters<typeof api.saveDocument>[0]) => void; onDelete?: () => void;
}) {
  const [kind, setKind] = useState<Doc["kind"]>(initial?.kind ?? "quote");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [number, setNumber] = useState(initial?.number ?? "");
  const [clientId, setClientId] = useState<string>(initial?.clientId ? String(initial.clientId) : "");
  const [projectId, setProjectId] = useState<string>(initial?.projectId ? String(initial.projectId) : "");
  const [amount, setAmount] = useState(fromCents(initial?.amountCents ?? 0));
  const [status, setStatus] = useState<Doc["status"]>(initial?.status ?? "draft");
  const [issueDate, setIssueDate] = useState(initial?.issueDate ?? todayStr());
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? "");
  const [items, setItems] = useState(initial?.items ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [error, setError] = useState("");
  const relevantProjects = clientId ? projects.filter((p) => p.clientId === Number(clientId)) : projects;
  return (
    <FormShell title={initial ? "编辑单据" : "新建报价 / 发票"} onClose={onClose} saving={saving} error={error} onDelete={onDelete}
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) { setError("请填写单据标题"); return; }
        onSave({ id: initial?.id ?? null, clientId: clientId ? Number(clientId) : null, projectId: projectId ? Number(projectId) : null, kind, number, title: title.trim(), amountCents: toCents(amount), status, issueDate: issueDate || null, dueDate: dueDate || null, items, notes });
      }}>
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[var(--surface2)] p-1" role="group" aria-label="单据类型">
        {(["quote", "invoice"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
            className={`rounded-xl py-2 font-semibold ${kind === k ? "bg-[var(--ink)] text-[#f7f5f0] dark:bg-[var(--accent)] dark:text-[var(--on-accent)]" : "text-[var(--dim)]"}`}>
            {k === "quote" ? "报价单" : "发票"}
          </button>
        ))}
      </div>
      <Field label="标题 *"><input {...FIELDS.saveDocument.title} aria-label="单据标题" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="如：官网改版一期" className={inputCls} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="客户">
          <select aria-label="单据客户" value={clientId} onChange={(e) => { setClientId(e.target.value); setProjectId(""); }} className={inputCls}>
            <option value="">未指定</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? `（${c.company}）` : ""}</option>)}
          </select>
        </Field>
        <Field label="关联项目">
          <select aria-label="关联项目" value={projectId} onChange={(e) => setProjectId(e.target.value)} className={inputCls}>
            <option value="">未指定</option>
            {relevantProjects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="总金额"><input aria-label="总金额" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" className={inputCls} /></Field>
        <Field label="编号（可选）"><input {...FIELDS.saveDocument.number} aria-label="单据编号" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="如 Q-2026-001" className={inputCls} /></Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="状态">
          <select aria-label="单据状态" value={status} onChange={(e) => setStatus(e.target.value as Doc["status"])} className={inputCls}>
            {Object.entries(DOC_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="开具日期"><input aria-label="开具日期" type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className={inputCls} /></Field>
        <Field label={kind === "quote" ? "有效期至" : "付款截止"}><input aria-label="到期日期" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} /></Field>
      </div>
      <Field label="明细（每行一项）"><textarea {...FIELDS.saveDocument.items} aria-label="单据明细" value={items} onChange={(e) => setItems(e.target.value)} rows={4} placeholder={"首页设计 × 1 — 3000\n内页模板 × 3 — 4500"} className={inputCls} /></Field>
      <Field label="备注"><textarea {...FIELDS.saveDocument.notes} aria-label="单据备注" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="含税说明、修改轮次、交付方式…" className={inputCls} /></Field>
    </FormShell>
  );
}

function SettingsForm({ initial, saving, onClose, onSave }: {
  initial: State["settings"]; saving: boolean; onClose: () => void;
  onSave: (v: Parameters<typeof api.saveSettings>[0]) => void;
}) {
  const [businessName, setBusinessName] = useState(initial.businessName);
  const [currency, setCurrency] = useState(initial.currency);
  const [paymentInfo, setPaymentInfo] = useState(initial.paymentInfo);
  const [error, setError] = useState("");
  return (
    <FormShell title="工作室设置" onClose={onClose} saving={saving} error={error}
      onSubmit={(e) => {
        e.preventDefault();
        if (!currency.trim()) { setError("请填写币种符号"); return; }
        onSave({ businessName, currency: currency.trim(), paymentInfo });
      }}>
      <Field label="工作室 / 你的名字"><input {...FIELDS.saveSettings.businessName} aria-label="工作室名称" value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="会出现在报价/发票抬头" className={inputCls} /></Field>
      <Field label="币种符号"><input {...FIELDS.saveSettings.currency} aria-label="币种符号" value={currency} onChange={(e) => setCurrency(e.target.value)} placeholder="¥" className={inputCls} /></Field>
      <Field label="收款信息"><textarea {...FIELDS.saveSettings.paymentInfo} aria-label="收款信息" value={paymentInfo} onChange={(e) => setPaymentInfo(e.target.value)} rows={3} placeholder="银行 / 支付宝 / 微信收款说明，会附在发票预览里" className={inputCls} /></Field>
    </FormShell>
  );
}

/* ---------- 单据预览 ---------- */

function DocPreview({ doc, client, settings, currency, onClose, onEdit, onStatus, onConvert }: {
  doc: Doc; client?: string; settings: State["settings"]; currency: string;
  onClose: () => void; onEdit: () => void; onStatus: (s: Doc["status"]) => void; onConvert?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const kindLabel = doc.kind === "quote" ? "报价单" : "发票";
  const lines = [
    `${settings.businessName || "自由职业工作室"} · ${kindLabel}${doc.number ? ` #${doc.number}` : ""}`,
    `标题：${doc.title}`,
    client ? `客户：${client}` : "",
    doc.issueDate ? `开具：${doc.issueDate}` : "",
    doc.dueDate ? `${doc.kind === "quote" ? "有效期至" : "付款截止"}：${doc.dueDate}` : "",
    doc.items ? `\n明细：\n${doc.items}` : "",
    `\n总计：${money(doc.amountCents, currency)}`,
    doc.notes ? `备注：${doc.notes}` : "",
    doc.kind === "invoice" && settings.paymentInfo ? `收款信息：${settings.paymentInfo}` : "",
  ].filter(Boolean).join("\n");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines);
      setCopied(true);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = lines;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      setCopied(true);
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-end bg-black/45 sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-label={`${kindLabel}预览`}>
      <div className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-[var(--bg)] p-5 pb-safe sm:max-w-lg sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-serif-d text-2xl font-black">{kindLabel}预览</h2>
          <button type="button" aria-label="关闭预览" onClick={onClose} className="rounded-full bg-[var(--surface2)] px-3 py-1.5 text-sm font-medium">关闭</button>
        </div>

        <article className="rounded-2xl bg-[var(--surface)] p-5 shadow-sm">
          <p className="text-sm text-[var(--dim)]">{settings.businessName || "自由职业工作室"}</p>
          <h3 className="font-serif-d mt-1 text-2xl font-black">{doc.title}</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {kindLabel}{doc.number ? ` #${doc.number}` : ""} · {DOC_STATUS[doc.status]}
            {client ? ` · 客户 ${client}` : ""}
          </p>
          {(doc.issueDate || doc.dueDate) && (
            <p className="mt-1 text-sm text-[var(--dim)]">
              {doc.issueDate ? `开具 ${doc.issueDate}` : ""}{doc.issueDate && doc.dueDate ? " · " : ""}
              {doc.dueDate ? `${doc.kind === "quote" ? "有效期至" : "付款截止"} ${doc.dueDate}` : ""}
            </p>
          )}
          {doc.items && (
            <ul className="mt-4 space-y-1.5 border-t border-[var(--border)] pt-4 text-[15px]">
              {doc.items.split("\n").filter((l) => l.trim()).map((l, i) => <li key={i}>{l}</li>)}
            </ul>
          )}
          <p className="mt-4 flex items-baseline justify-between border-t border-[var(--border)] pt-4">
            <span className="text-sm text-[var(--dim)]">总计</span>
            <span className="font-serif-d text-3xl font-black">{money(doc.amountCents, currency)}</span>
          </p>
          {doc.notes && <p className="mt-3 whitespace-pre-wrap text-sm text-[var(--dim)]">{doc.notes}</p>}
          {doc.kind === "invoice" && settings.paymentInfo && (
            <p className="mt-3 whitespace-pre-wrap rounded-xl bg-[var(--surface2)] p-3 text-sm">收款信息：{settings.paymentInfo}</p>
          )}
        </article>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={copy} className="rounded-2xl bg-[var(--ink)] py-3 font-semibold text-[#f7f5f0] dark:bg-[var(--accent)] dark:text-[var(--on-accent)]">
            {copied ? "已复制 ✓" : "复制为文本"}
          </button>
          <button type="button" onClick={onEdit} className="rounded-2xl bg-[var(--surface)] py-3 font-semibold ring-1 ring-[var(--border)]">编辑</button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {doc.status === "draft" && <button type="button" onClick={() => onStatus("sent")} className="flex-1 rounded-2xl bg-[var(--amber-bg)] py-2.5 text-sm font-semibold text-[var(--amber)]">标记已发送</button>}
          {doc.kind === "quote" && doc.status === "sent" && <button type="button" onClick={() => onStatus("accepted")} className="flex-1 rounded-2xl bg-[var(--green-bg)] py-2.5 text-sm font-semibold text-[var(--green)]">客户已确认</button>}
          {doc.kind === "invoice" && (doc.status === "sent" || doc.status === "accepted") && <button type="button" onClick={() => onStatus("paid")} className="flex-1 rounded-2xl bg-[var(--green-bg)] py-2.5 text-sm font-semibold text-[var(--green)]">标记已收款</button>}
          {onConvert && <button type="button" onClick={onConvert} className="flex-1 rounded-2xl bg-[var(--surface2)] py-2.5 text-sm font-semibold">转成发票（草稿）</button>}
        </div>
      </div>
    </div>
  );
}
