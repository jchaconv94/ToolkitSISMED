import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, FileDown, FolderOpen, Loader2, PackageCheck, RefreshCw, Store, Upload, Warehouse } from "lucide-react";
import type { AvailabilityItem } from "../services/availabilityReport";
import { monthFull, monthLabel, STATUS_LABEL } from "../services/availabilityExport";
import { formatNumber } from "../services/numberFormat";
import { attendedSince, attentionPlan, basisLabel, dayAfterCut, siteReport, SITE_STATE_LABEL, type SiteRow, type SiteState } from "../services/essentialAttention";
import { buildAttentionPdf, type AttentionPdfSection } from "../services/essentialAttentionPdf";
import { loadSource } from "../services/guidesReviewClient";
import type { WarehouseSource } from "../services/guidesReviewLoad";
import {
  filesFromFolder, filesFromList, folderPermission, folderPickerSupported, loadCopy, missingFiles, pickFolder, rememberFolder, saveCopy, savedFolder,
  type FolderHandle, type SourceFiles,
} from "../services/guidesReviewSources";
import { chooseSaveTarget } from "../services/saveFile";
import { CustomSelect } from "./ui/CustomSelect";
import { useIsDesktop } from "./ui/useIsDesktop";
import { EmptyState, KpiCard, KpiStrip, StatusChip, type Tone } from "./ui/kit";
import { ProductCell, ReportTable, StatusPill, dec, money, monthShort, type Column, type ReportContext } from "./AvailabilityReports";

/**
 * Atención de medicamentos esenciales (2026-12-04, pedido del usuario: reemplaza su libro
 * «MEDICAMENTOS ESENCIALES A NIVEL REGIONAL.xlsm»). Una página, no una ventana (pedido del
 * usuario): se elige o busca el establecimiento y sale su reporte con todos sus esenciales, los
 * 12 meses de consumo, lo que el almacén ya le atendió desde el corte y, en lo que falta, la
 * cantidad sugerida (solo sugerencia: decide el digitador). Lo atendido y el stock salen del
 * SISMED del almacén (la misma carpeta de Revisión de guías). Reglas en
 * `services/essentialAttention.ts`.
 */

const iso = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (ms: number) => { const d = new Date(ms); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const filesStamp = (files: SourceFiles) => Object.keys(files).sort().map((n) => `${n}:${files[n].size}:${files[n].lastModified}`).join("|");
const safeName = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.-]+/g, "_");

const STATE_TONE: Record<SiteState, Tone> = { pending: "warning", attended: "success", ok: "neutral" };

type SourceState = { data: WarehouseSource; readAt: number; fromCopy: boolean } | null;
type Filter = "ALL" | SiteState;

export const EssentialAttentionReport: React.FC<{ ctx: ReportContext; items: AvailabilityItem[]; cut: string; username: string }> = ({ ctx, items, cut, username }) => {
  const isDesktop = useIsDesktop();
  const [source, setSource] = useState<SourceState>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "permission" | "error">("idle");
  const [message, setMessage] = useState("");
  const folderRef = useRef<FolderHandle | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  const keep = useCallback((data: WarehouseSource, files: SourceFiles, folder: FolderHandle | null) => {
    const now = Date.now();
    setSource({ data, readAt: now, fromCopy: false });
    setStatus("idle");
    setMessage("");
    // La misma copia y carpeta de Revisión de guías: leer en un lado sirve para el otro.
    void saveCopy(username, "warehouse", { data, readAt: now, stamp: filesStamp(files), origin: folder ? "folder" : "files" });
    if (folder) void rememberFolder(username, "warehouse", folder);
  }, [username]);

  const readFiles = useCallback(async (files: SourceFiles, folder: FolderHandle | null) => {
    const missing = missingFiles("warehouse", files);
    if (missing.length) {
      setStatus("error");
      setMessage(`No se encontró ${missing.join(" ni ")}. Elija la carpeta DATOS del SISMED del almacén.`);
      return;
    }
    setStatus("loading");
    try {
      const data = await loadSource({ kind: "warehouse", files });
      if (data.kind !== "warehouse") throw new Error("No es la carpeta del SISMED del almacén.");
      keep(data, files, folder);
    } catch (err) {
      setStatus("error");
      setMessage((err as Error).message || "No se pudieron leer los archivos del SISMED del almacén.");
    }
  }, [keep]);

  const readFolder = useCallback(async (folder: FolderHandle, ask: boolean) => {
    if ((await folderPermission(folder, ask)) !== "granted") { setStatus("permission"); return; }
    folderRef.current = folder;
    try {
      await readFiles(await filesFromFolder(folder, "warehouse"), folder);
    } catch {
      setStatus("error");
      setMessage(`No se pudo abrir la carpeta «${folder.name}». Vuelva a elegirla.`);
    }
  }, [readFiles]);

  // Al abrir: la copia guardada al instante y, si el navegador da permiso, la carpeta al día.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [copy, folder] = await Promise.all([loadCopy(username, "warehouse"), savedFolder(username, "warehouse")]);
      if (!alive) return;
      if (copy?.data.kind === "warehouse") setSource({ data: copy.data, readAt: copy.readAt, fromCopy: true });
      folderRef.current = folder;
      if (folder) await readFolder(folder, false);
    })();
    return () => { alive = false; };
  }, [username, readFolder]);

  const choose = async () => {
    const folder = await pickFolder("warehouse");
    if (folder) await readFolder(folder, true);
  };

  const from = cut ? dayAfterCut(cut) : "";
  const stock = source?.data.stock;
  const attended = useMemo(() => (source ? attendedSince(source.data.warehouse.lines, from) : null), [source, from]);
  // El reparto mira a todos los establecimientos, para que el stock del almacén alcance para todos.
  const plan = useMemo(() => (attended && stock ? attentionPlan(items, attended, stock) : null), [attended, stock, items]);

  // Los establecimientos con esenciales, con cuántos les falta atender.
  const sites = useMemo(() => {
    const by = new Map<string, { code: string; name: string; microred: string; pending: number }>();
    for (const it of items) if (!by.has(it.ipressCode)) by.set(it.ipressCode, { code: it.ipressCode, name: it.name, microred: it.microred, pending: 0 });
    for (const r of plan?.rows ?? []) { const s = by.get(r.item.ipressCode); if (s) s.pending++; }
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [items, plan]);
  // Microred (pedido del usuario del 2026-12-04: «un filtro para poder descargar por microred»):
  // deja en la lista solo sus establecimientos e «Imprimir todos» imprime solo esos.
  const [microred, setMicrored] = useState("");
  const microreds = useMemo(() => {
    const by = new Map<string, { sites: number; pending: number }>();
    for (const s of sites) {
      const e = by.get(s.microred) ?? { sites: 0, pending: 0 };
      e.sites++;
      if (s.pending) e.pending++;
      by.set(s.microred, e);
    }
    return [...by.entries()].filter(([name]) => name).sort((a, b) => a[0].localeCompare(b[0], "es"));
  }, [sites]);
  const listed = useMemo(() => (microred ? sites.filter((s) => s.microred === microred) : sites), [sites, microred]);
  const [site, setSite] = useState<string>("");
  useEffect(() => {
    if (!listed.length || listed.some((s) => s.code === site)) return;
    // Por omisión, el que más tiene por atender.
    setSite([...listed].sort((a, b) => b.pending - a.pending)[0].code);
  }, [listed, site]);
  const at = listed.findIndex((s) => s.code === site);
  const current = at >= 0 ? listed[at] : null;

  const rows = useMemo<SiteRow[]>(() => (plan && attended && stock && site ? siteReport(items, site, attended, stock, plan) : []), [plan, attended, stock, items, site]);
  const [filter, setFilter] = useState<Filter>("ALL");
  const counts = useMemo(() => ({ pending: rows.filter((r) => r.state === "pending").length, attended: rows.filter((r) => r.state === "attended").length, ok: rows.filter((r) => r.state === "ok").length }), [rows]);
  const shown = filter === "ALL" ? rows : rows.filter((r) => r.state === filter);
  const suggestedValue = rows.reduce((a, r) => a + r.suggested * (r.item.price || 0), 0);
  const short = rows.filter((r) => r.state === "pending" && r.suggested < r.need).length;

  const warehouseName = source ? (() => {
    const code = source.data.warehouse.code;
    const name = source.data.places.get(code)?.name;
    return name ? `${code} · ${name}` : code;
  })() : "";

  const [busy, setBusy] = useState(false);
  /** La hoja de atención: lo que falta atender, con lo sugerido. */
  const sectionOf = (code: string): AttentionPdfSection | null => {
    if (!plan || !attended || !stock) return null;
    const s = sites.find((x) => x.code === code);
    const pending = siteReport(items, code, attended, stock, plan).filter((r) => r.state === "pending");
    return s && pending.length ? { code: s.code, name: s.name, microred: s.microred, rows: pending.map((r) => ({ row: r, quantity: r.suggested, cover: r.basis.cover })) } : null;
  };
  const print = async (codes: string[]) => {
    const sections = codes.map(sectionOf).filter((x): x is AttentionPdfSection => !!x);
    if (!sections.length) return;
    const name = sections.length === 1
      ? `Atencion_esenciales_${sections[0].code}_${safeName(sections[0].name)}.pdf`
      : `Atencion_esenciales_${microred ? `${safeName(microred)}_` : ""}${cut}.pdf`;
    const target = await chooseSaveTarget(name);
    if (!target) return;
    setBusy(true);
    try {
      const doc = await buildAttentionPdf({ sections, unit: ctx.reportTitle.split(" · ")[0], cutLabel: monthFull(cut), attendedFrom: iso(from), warehouse: warehouseName, generatedAt: new Date(), months: ctx.months.map(monthShort) });
      await target.write(doc.output("blob"));
    } finally {
      setBusy(false);
    }
  };

  if (!items.length) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><EmptyState title="Sin medicamentos esenciales" description="El TFORMDET no trae la clasificación de esenciales (Toolkit 2.2.5 o superior). Vuelva a sacar la consulta TFORMDET con el Toolkit actualizado." /></div>;
  }

  const monthCell = (v: number) => <span className={`font-mono ${v ? "text-slate-800" : "text-slate-300"}`}>{formatNumber(v)}</span>;
  const columns: Column<SiteRow>[] = [
    { key: "description", label: "Producto", sort: (r) => r.item.description, render: (r) => <ProductCell code={r.item.medCode} description={r.item.description} /> },
    ...ctx.months.map((m, k): Column<SiteRow> => ({ key: `m${k}`, label: monthShort(m), align: "right", tight: true, render: (r) => monthCell(r.item.consumption[k] ?? 0) })),
    { key: "stock", label: "Stock", align: "right", tight: true, sort: (r) => r.item.stock, firstDir: "desc", render: (r) => <span className="font-mono">{formatNumber(r.item.stock)}</span> },
    { key: "cpa", label: "CPA", align: "right", tight: true, sort: (r) => r.item.cpa, firstDir: "desc", render: (r) => <span className="font-mono">{dec(r.item.cpa)}</span> },
    { key: "months", label: "Meses", align: "right", tight: true, sort: (r) => (Number.isFinite(r.item.months) ? r.item.months : 1e9), render: (r) => <span className="font-mono">{dec(r.item.months)}</span> },
    { key: "status", label: "Situación", sort: (r) => r.item.status, render: (r) => <StatusPill status={r.item.status} /> },
    { key: "attended", label: "Atendido", align: "right", tight: true, sort: (r) => r.attended, firstDir: "desc", render: (r) => (r.attended ? <span className="block leading-tight"><b className="font-mono text-emerald-700">{formatNumber(r.attended)}</b><span className="block whitespace-nowrap text-[11px] text-slate-400">{r.guides.length === 1 ? `guía ${r.guides[0]}` : `${r.guides.length} guías`}</span></span> : <span className="text-slate-300">—</span>) },
    // Lo que necesita, con los criterios del Análisis de requerimiento: para 6 meses si consume
    // seguido, para 3 si es esporádico, y nada si va a pasar a sin rotación.
    { key: "need", label: "Necesita", align: "right", tight: true, sort: (r) => r.need, firstDir: "desc", render: (r) => {
      const why = basisLabel(r.basis);
      if (r.need) return <span className="block leading-tight" title={why}><span className="font-mono">{formatNumber(r.need)}</span><span className="block whitespace-nowrap text-[11px] text-slate-400">{r.basis.cover} meses</span></span>;
      if (r.basis.basis === "leaving") return <span className="block whitespace-nowrap text-[11px] font-semibold leading-tight text-slate-500" title={why}>pasará a<br />sin rotación</span>;
      return <span className="text-slate-300">—</span>;
    } },
    { key: "warehouse", label: "Stock almacén", align: "right", tight: true, sort: (r) => r.warehouseStock, firstDir: "desc", render: (r) => <span className="font-mono text-slate-600">{formatNumber(r.warehouseStock)}</span> },
    { key: "suggested", label: "Sugerido", align: "right", tight: true, sort: (r) => r.suggested, firstDir: "desc", render: (r) => (r.state === "pending" ? <span className="font-mono font-bold text-teal-800">{formatNumber(r.suggested)}</span> : <span className="text-slate-300" title={SITE_STATE_LABEL[r.state]}>—</span>) },
  ];

  return (
    <div className="space-y-4">
      {/* De dónde salen lo atendido y el stock del almacén. */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:flex-row md:items-center">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700"><Warehouse className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1 text-[13px]">
          <p className="font-bold text-slate-800">SISMED del almacén{warehouseName ? `: ${warehouseName}` : ""}</p>
          {source ? (
            <p className="text-slate-500">
              Sin lo atendido desde el {iso(from)} hasta hoy · leído el {stamp(source.readAt)}
              {!stock && <span className="block font-semibold text-amber-700">Falta el stock del almacén (MSTKALMDE.DBF): vuelva a leer la carpeta.</span>}
            </p>
          ) : (
            <p className="text-slate-500">Elija la carpeta DATOS del SISMED del almacén para leer sus guías de salida y su stock actual.</p>
          )}
          {status === "permission" && <p className="font-semibold text-amber-700">El navegador pide permiso para leer la carpeta «{folderRef.current?.name}».</p>}
          {status === "error" && <p className="font-semibold text-red-700">{message}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {status === "permission" && folderRef.current && (
            <button type="button" onClick={() => void readFolder(folderRef.current!, true)} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-[13px] font-bold text-white hover:bg-teal-700"><RefreshCw className="h-4 w-4" />Leer la carpeta</button>
          )}
          {folderPickerSupported() ? (
            <button type="button" onClick={() => void choose()} disabled={status === "loading"} className={`inline-flex h-10 items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-bold disabled:opacity-50 ${source ? "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50" : "bg-teal-600 text-white hover:bg-teal-700"}`}>
              {status === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}{source ? "Cambiar carpeta" : "Elegir carpeta"}
            </button>
          ) : (
            <>
              <input ref={uploadRef} type="file" multiple accept=".dbf,.DBF" className="hidden" onChange={(e) => { if (e.target.files?.length) void readFiles(filesFromList(e.target.files, "warehouse"), null); e.target.value = ""; }} />
              <button type="button" onClick={() => uploadRef.current?.click()} disabled={status === "loading"} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-[13px] font-bold text-white hover:bg-teal-700 disabled:opacity-50">
                {status === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Subir TMOVIM, TMOVIMDET y MSTKALMDE
              </button>
            </>
          )}
          {source && folderRef.current && status !== "permission" && (
            <button type="button" onClick={() => void readFolder(folderRef.current!, true)} disabled={status === "loading"} title="Volver a leer la carpeta" aria-label="Volver a leer la carpeta" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50"><RefreshCw className="h-4 w-4" /></button>
          )}
        </div>
      </div>

      {plan && current && (
        <>
          {/* El establecimiento: se busca por código o nombre, y ‹ › para pasar al siguiente. */}
          <div className="flex flex-col gap-2 md:flex-row md:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <button type="button" aria-label="Establecimiento anterior" disabled={at <= 0} onClick={() => setSite(listed[at - 1].code)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
              <CustomSelect
                size="lg" searchable ariaLabel="Establecimiento" prefix={isDesktop ? "Establecimiento" : undefined} containerClassName="min-w-0 flex-1" menuMinWidth={360}
                value={site} onChange={(v) => { setSite(String(v)); setFilter("ALL"); }}
                options={listed.map((s) => ({ value: s.code, label: `${s.code} · ${s.name}`, hint: s.microred, count: s.pending }))}
              />
              <button type="button" aria-label="Establecimiento siguiente" disabled={at >= listed.length - 1} onClick={() => setSite(listed[at + 1].code)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
            </div>
            {microreds.length > 1 && (
              <CustomSelect
                size="lg" ariaLabel="Microred" prefix="Microred" containerClassName="md:w-64" menuMinWidth={300}
                value={microred} onChange={(v) => { setMicrored(String(v)); setFilter("ALL"); }}
                options={[
                  { value: "", label: "Todas", count: sites.length },
                  ...microreds.map(([name, e]) => ({ value: name, label: name, hint: `${e.pending} con productos por atender`, count: e.sites })),
                ]}
              />
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => void print([site])} disabled={busy || !counts.pending} className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 text-[13px] font-bold text-white hover:bg-teal-700 disabled:opacity-50 md:flex-none">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}Imprimir
              </button>
              <button type="button" onClick={() => void print(listed.map((s) => s.code))} disabled={busy || !listed.some((s) => s.pending)} title={microred ? `Los establecimientos de la microred ${microred}` : "Todos los establecimientos"} className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-[13px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 md:flex-none">
                <FileDown className="h-4 w-4 text-teal-700" />Imprimir todos
              </button>
            </div>
          </div>

          <KpiStrip cols="md:grid-cols-2 xl:grid-cols-4">
            <KpiCard watermark tone="info" icon={<Store />} label="Esenciales del establecimiento" value={formatNumber(rows.length)} hint={current.microred} onClick={() => setFilter("ALL")} active={filter === "ALL"} />
            <KpiCard watermark tone="success" icon={<CheckCircle2 />} label="Ya atendidos" value={formatNumber(counts.attended)} hint={`por el almacén desde el ${iso(from)}`} onClick={() => setFilter("attended")} active={filter === "attended"} />
            <KpiCard watermark tone="warning" icon={<PackageCheck />} label="Por atender" value={formatNumber(counts.pending)} hint={`sugerido ${money(suggestedValue)}`} onClick={() => setFilter("pending")} active={filter === "pending"} />
            <KpiCard watermark tone="danger" label="No alcanza el almacén" value={formatNumber(short)} hint="por atender con menos stock del que necesita" onClick={() => setFilter("pending")} />
          </KpiStrip>

          <ReportTable
            title={current.name}
            rows={shown}
            columns={columns}
            rowKey={(r) => r.item.medCode}
            itemLabel="productos"
            searchOf={(r) => `${r.item.medCode} ${r.item.description}`}
            placeholder="Buscar producto o código…"
            onRowClick={(r, list) => ctx.openProduct(r.item, list.map((x) => x.item))}
            toolbar={
              <CustomSelect
                size="md" prefix="Mostrar" ariaLabel="Mostrar" containerClassName="w-full md:w-60 shrink-0" menuMinWidth={240}
                value={filter} onChange={(v) => setFilter(v as Filter)}
                options={[
                  { value: "ALL", label: "Todos", count: rows.length },
                  { value: "pending", label: SITE_STATE_LABEL.pending, count: counts.pending },
                  { value: "attended", label: SITE_STATE_LABEL.attended, count: counts.attended },
                  { value: "ok", label: SITE_STATE_LABEL.ok, count: counts.ok },
                ]}
              />
            }
            excel={{ name: "Atención esenciales", title: `Atención de medicamentos esenciales · ${current.code} ${current.name}`, subtitle: `${ctx.reportTitle} · atendido desde el ${iso(from)}`, columns: [
              { header: "Código SISMED", width: 11, value: (r: SiteRow) => r.item.medCode },
              { header: "Producto", width: 48, align: "left", value: (r: SiteRow) => r.item.description },
              ...ctx.months.map((m, k) => ({ header: monthLabel(m), width: 9, fmt: "int" as const, value: (r: SiteRow) => r.item.consumption[k] ?? 0 })),
              { header: "Stock", width: 10, fmt: "int", value: (r: SiteRow) => r.item.stock },
              { header: "CPA", width: 9, fmt: "dec1", value: (r: SiteRow) => r.item.cpa },
              { header: "Meses", width: 9, fmt: "dec1", value: (r: SiteRow) => (Number.isFinite(r.item.months) ? r.item.months : "") },
              { header: "Situación", width: 14, value: (r: SiteRow) => STATUS_LABEL[r.item.status] ?? r.item.status },
              { header: "Atendido", width: 10, fmt: "int", value: (r: SiteRow) => r.attended || "" },
              { header: "Guías", width: 16, value: (r: SiteRow) => r.guides.join(", ") },
              { header: "Necesita", width: 11, fmt: "int", value: (r: SiteRow) => r.need || "" },
              { header: "Meses a cubrir", width: 10, fmt: "int", value: (r: SiteRow) => r.basis.cover || "" },
              { header: "Criterio", width: 44, align: "left", value: (r: SiteRow) => basisLabel(r.basis) },
              { header: "Stock almacén", width: 12, fmt: "int", value: (r: SiteRow) => r.warehouseStock },
              { header: "Sugerido", width: 11, fmt: "int", value: (r: SiteRow) => (r.state === "pending" ? r.suggested : "") },
              { header: "Estado", width: 13, value: (r: SiteRow) => SITE_STATE_LABEL[r.state] },
            ] }}
            card={(r) => (
              <>
                <div className="flex items-start justify-between gap-2">
                  <ProductCell code={r.item.medCode} description={r.item.description} />
                  <StatusChip label={SITE_STATE_LABEL[r.state]} tone={STATE_TONE[r.state]} />
                </div>
                <div className="mt-2 grid grid-cols-6 gap-x-2 gap-y-1 rounded-lg bg-slate-50 p-2 text-center text-[11px]">
                  {ctx.months.map((m, k) => <span key={m}><span className="block text-[10px] font-bold uppercase text-slate-400">{monthShort(m)}</span>{monthCell(r.item.consumption[k] ?? 0)}</span>)}
                </div>
                <p className="mt-1.5 text-[12px] text-slate-600">Stock {formatNumber(r.item.stock)} · CPA {dec(r.item.cpa)} · {dec(r.item.months)} meses{r.attended ? ` · atendido ${formatNumber(r.attended)}` : ""}</p>
                {r.state === "pending" && <p className="text-[12px] font-bold text-teal-800">Sugerido {formatNumber(r.suggested)} · necesita {formatNumber(r.need)} · almacén {formatNumber(r.warehouseStock)}</p>}
                {basisLabel(r.basis) && <p className="text-[11px] text-slate-500">{basisLabel(r.basis)}</p>}
              </>
            )}
          />
        </>
      )}
    </div>
  );
};
