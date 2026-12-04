import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileDown, FolderOpen, Loader2, PackageCheck, RefreshCw, Store, Upload, Warehouse } from "lucide-react";
import { StockStatus } from "../types";
import type { AvailabilityItem } from "../services/availabilityReport";
import { monthFull, monthLabel } from "../services/availabilityExport";
import { formatNumber } from "../services/numberFormat";
import {
  attendedSince, attentionKey, attentionPlan, dayAfterCut, quantityOf, stockLeft,
  type AttentionEdits, type AttentionRow,
} from "../services/essentialAttention";
import { buildAttentionPdf } from "../services/essentialAttentionPdf";
import { loadSource } from "../services/guidesReviewClient";
import type { WarehouseSource } from "../services/guidesReviewLoad";
import {
  filesFromFolder, filesFromList, folderPermission, folderPickerSupported, loadCopy, missingFiles, pickFolder, rememberFolder, saveCopy, savedFolder,
  type FolderHandle, type SourceFiles,
} from "../services/guidesReviewSources";
import { chooseSaveTarget } from "../services/saveFile";
import { EmptyState, KpiCard, KpiStrip, filterInputClass } from "./ui/kit";
import { ResponsiveDialog, dialogPrimaryButton, dialogSecondaryButton } from "./ui/ResponsiveDialog";
import { useIsDesktop } from "./ui/useIsDesktop";
import { ProductCell, ReportTable, StatusPill, dec, downloadTableExcel, money, monthShort, type Column, type ReportContext } from "./AvailabilityReports";

/**
 * Atención de medicamentos esenciales (2026-12-04, pedido del usuario: reemplaza su libro
 * «MEDICAMENTOS ESENCIALES A NIVEL REGIONAL.xlsm»). Con los esenciales de Disponibilidad, las
 * guías de salida y el stock actual del SISMED del almacén (la misma carpeta de Revisión de
 * guías), arma lo que hay que atender a cada establecimiento y lo imprime. Reglas en
 * `services/essentialAttention.ts`.
 */

const iso = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (ms: number) => { const d = new Date(ms); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const filesStamp = (files: SourceFiles) => Object.keys(files).sort().map((n) => `${n}:${files[n].size}:${files[n].lastModified}`).join("|");
const safeName = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.-]+/g, "_");

interface Site {
  code: string;
  name: string;
  microred: string;
  rows: AttentionRow[];
  desab: number;
  value: number;
  /** Productos que el almacén no alcanza a cubrir completos. */
  short: number;
}

type SourceState = { data: WarehouseSource; readAt: number; fromCopy: boolean } | null;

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

  // Lo cambiado a mano, en este equipo y para este corte.
  const editsKey = `atencion-esenciales:${username}:${cut}`;
  const [edits, setEdits] = useState<AttentionEdits>(() => {
    try { return JSON.parse(localStorage.getItem(editsKey) || "{}") as AttentionEdits; } catch { return {}; }
  });
  useEffect(() => {
    try { localStorage.setItem(editsKey, JSON.stringify(edits)); } catch { /* sin almacenamiento: solo en esta sesión */ }
  }, [edits, editsKey]);

  const from = cut ? dayAfterCut(cut) : "";
  const stock = source?.data.stock;
  const plan = useMemo(() => {
    if (!source || !stock) return null;
    return attentionPlan(items, attendedSince(source.data.warehouse.lines, from), stock);
  }, [source, stock, items, from]);
  const left = useMemo(() => (plan ? stockLeft(plan.rows, edits) : new Map<string, number>()), [plan, edits]);
  const sites = useMemo<Site[]>(() => {
    if (!plan) return [];
    const by = new Map<string, Site>();
    for (const r of plan.rows) {
      const it = r.item;
      const s = by.get(it.ipressCode) ?? { code: it.ipressCode, name: it.name, microred: it.microred, rows: [], desab: 0, value: 0, short: 0 };
      const q = quantityOf(r, edits);
      s.rows.push(r);
      if (it.status === StockStatus.DESABASTECIDO) s.desab++;
      s.value += q * (it.price || 0);
      if (q < r.need) s.short++;
      by.set(it.ipressCode, s);
    }
    for (const s of by.values()) s.rows.sort((a, b) => a.item.description.localeCompare(b.item.description, "es"));
    return [...by.values()].sort((a, b) => b.value - a.value);
  }, [plan, edits]);

  const [open, setOpen] = useState<string | null>(null);
  const openIndex = sites.findIndex((s) => s.code === open);
  const site = openIndex >= 0 ? sites[openIndex] : null;
  const [busy, setBusy] = useState(false);

  const warehouseName = source ? (() => {
    const code = source.data.warehouse.code;
    const name = source.data.places.get(code)?.name;
    return name ? `${code} · ${name}` : code;
  })() : "";

  const printSites = async (list: Site[]) => {
    const sections = list.map((s) => ({ code: s.code, name: s.name, microred: s.microred, rows: s.rows.map((row) => ({ row, quantity: quantityOf(row, edits) })).filter((x) => x.quantity > 0) })).filter((s) => s.rows.length);
    if (!sections.length) return;
    const name = list.length === 1 ? `Atencion_esenciales_${list[0].code}_${safeName(list[0].name)}.pdf` : `Atencion_esenciales_${cut}.pdf`;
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

  const excelAll = () => downloadTableExcel({
    name: "Atención esenciales",
    title: `Atención de medicamentos esenciales · sin lo atendido desde el ${iso(from)}`,
    subtitle: ctx.reportTitle,
    columns: [
      { header: "Cód. establecimiento", width: 14, value: (r: AttentionRow) => r.item.ipressCode },
      { header: "Establecimiento", width: 34, align: "left", value: (r: AttentionRow) => r.item.name },
      { header: "Microred", width: 22, align: "left", value: (r: AttentionRow) => r.item.microred },
      { header: "Código SISMED", width: 11, value: (r: AttentionRow) => r.item.medCode },
      { header: "Producto", width: 48, align: "left", value: (r: AttentionRow) => r.item.description },
      ...ctx.months.map((m, k) => ({ header: monthLabel(m), width: 9, fmt: "int" as const, value: (r: AttentionRow) => r.item.consumption[k] ?? 0 })),
      { header: "Stock", width: 10, fmt: "int", value: (r: AttentionRow) => r.item.stock },
      { header: "CPA", width: 9, fmt: "dec1", value: (r: AttentionRow) => r.item.cpa },
      { header: "Meses", width: 9, fmt: "dec1", value: (r: AttentionRow) => (Number.isFinite(r.item.months) ? r.item.months : "") },
      { header: "Situación", width: 14, value: (r: AttentionRow) => statusText(r.item.status) },
      { header: "Necesita (6 meses)", width: 13, fmt: "int", value: (r: AttentionRow) => r.need },
      { header: "Stock almacén", width: 12, fmt: "int", value: (r: AttentionRow) => r.warehouseStock },
      { header: "Atender", width: 11, fmt: "int", value: (r: AttentionRow) => quantityOf(r, edits) },
      { header: "Precio", width: 10, fmt: "money", value: (r: AttentionRow) => r.item.price || 0 },
      { header: "Valor", width: 12, fmt: "money", value: (r: AttentionRow) => quantityOf(r, edits) * (r.item.price || 0) },
    ],
  }, sites.flatMap((s) => s.rows));

  if (!items.length) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"><EmptyState title="Sin medicamentos esenciales" description="El TFORMDET no trae la clasificación de esenciales (Toolkit 2.2.5 o superior). Vuelva a sacar la consulta TFORMDET con el Toolkit actualizado." /></div>;
  }

  const totals = {
    sites: sites.length,
    rows: sites.reduce((a, s) => a + s.rows.length, 0),
    value: sites.reduce((a, s) => a + s.value, 0),
    shortProducts: plan ? plan.products.filter((p) => p.warehouseStock < p.need).length : 0,
  };

  const columns: Column<Site>[] = [
    { key: "name", label: "Establecimiento", sort: (s) => s.name, render: (s) => <span className="block min-w-[10rem]"><span className="block font-semibold text-slate-800 [overflow-wrap:anywhere]">{s.name}</span><span className="block text-[11.5px] text-slate-500">{s.code} · {s.microred}</span></span> },
    { key: "rows", label: "Productos", align: "right", sort: (s) => s.rows.length, firstDir: "desc", render: (s) => <span className="font-mono font-bold">{formatNumber(s.rows.length)}</span> },
    { key: "desab", label: "Desabastecidos", align: "right", sort: (s) => s.desab, firstDir: "desc", render: (s) => <span className={`font-mono ${s.desab ? "font-bold text-red-700" : "text-slate-400"}`}>{formatNumber(s.desab)}</span> },
    { key: "short", label: "No alcanza", align: "right", sort: (s) => s.short, firstDir: "desc", render: (s) => <span className={`font-mono ${s.short ? "text-amber-700" : "text-slate-400"}`}>{formatNumber(s.short)}</span> },
    { key: "value", label: "Valor a atender", align: "right", sort: (s) => s.value, firstDir: "desc", render: (s) => <span className="font-mono font-bold text-slate-900">{money(s.value)}</span> },
    { key: "pdf", label: "", render: (s) => (
      <button type="button" onClick={(e) => { e.stopPropagation(); void printSites([s]); }} disabled={busy} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
        <FileDown className="h-3.5 w-3.5 text-teal-700" />PDF
      </button>
    ) },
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

      {plan && (
        <>
          <KpiStrip cols="md:grid-cols-2 xl:grid-cols-4">
            <KpiCard watermark tone="info" icon={<Store />} label="Establecimientos por atender" value={formatNumber(totals.sites)} hint={`${formatNumber(plan.skipped)} productos ya atendidos desde el ${iso(from)}`} />
            <KpiCard watermark tone="warning" icon={<PackageCheck />} label="Productos por atender" value={formatNumber(totals.rows)} hint="esenciales con 3 meses o menos" />
            <KpiCard watermark tone="success" label="Valor a atender" value={money(totals.value)} hint="lo propuesto y lo cambiado a mano" />
            <KpiCard watermark tone="danger" label="No alcanza el almacén" value={formatNumber(totals.shortProducts)} hint="productos con menos stock que lo que se pide" />
          </KpiStrip>
          <ReportTable
            title="Atención por establecimiento"
            rows={sites}
            columns={columns}
            rowKey={(s) => s.code}
            itemLabel="establecimientos"
            searchOf={(s) => `${s.code} ${s.name} ${s.microred}`}
            placeholder="Buscar establecimiento o microred…"
            onRowClick={(s) => setOpen(s.code)}
            toolbar={
              <>
                <button type="button" onClick={() => void printSites(sites)} disabled={busy || !sites.length} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-[12.5px] font-bold text-white hover:bg-teal-700 disabled:opacity-50">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}Imprimir todos
                </button>
                <button type="button" onClick={() => void excelAll()} disabled={!sites.length} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-[12.5px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                  <Download className="h-4 w-4 text-teal-700" />Excel
                </button>
              </>
            }
            card={(s) => (
              <>
                <p className="font-semibold text-slate-800">{s.name}</p>
                <p className="text-[12px] text-slate-500">{s.code} · {s.microred}</p>
                <p className="mt-1.5 text-[12px] text-slate-600">{formatNumber(s.rows.length)} productos · {formatNumber(s.desab)} desabastecidos · <b>{money(s.value)}</b></p>
              </>
            )}
          />
        </>
      )}

      {site && (
        <ResponsiveDialog
          open
          size="3xl"
          onClose={() => setOpen(null)}
          title={site.name}
          subtitle={`${site.code} · ${site.microred} · ${formatNumber(site.rows.length)} productos · ${money(site.value)}`}
          headerAside={
            <span className="flex items-center gap-1 text-[12.5px] font-bold text-slate-500">
              <button type="button" aria-label="Establecimiento anterior" disabled={openIndex <= 0} onClick={() => setOpen(sites[openIndex - 1].code)} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
              {openIndex + 1} de {sites.length}
              <button type="button" aria-label="Establecimiento siguiente" disabled={openIndex >= sites.length - 1} onClick={() => setOpen(sites[openIndex + 1].code)} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
            </span>
          }
          footer={
            <>
              <button type="button" className={dialogSecondaryButton} onClick={() => setEdits((e) => { const next = { ...e }; for (const r of site.rows) delete next[attentionKey(r)]; return next; })}>Volver a lo propuesto</button>
              <button type="button" className={dialogPrimaryButton} disabled={busy} onClick={() => void printSites([site])}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}Imprimir PDF</button>
            </>
          }
        >
          <AttentionLines rows={site.rows} months={ctx.months} edits={edits} left={left} isDesktop={isDesktop} onChange={(r, q) => setEdits((e) => ({ ...e, [attentionKey(r)]: q }))} />
        </ResponsiveDialog>
      )}
    </div>
  );
};

const statusText = (s: StockStatus) => ({ [StockStatus.DESABASTECIDO]: "Desabastecido", [StockStatus.SUBSTOCK]: "Substock", [StockStatus.NORMOSTOCK]: "Normostock", [StockStatus.SOBRESTOCK]: "Sobrestock", [StockStatus.SIN_ROTACION]: "Sin rotación" }[s] ?? s);

/** Los productos de un establecimiento, con la cantidad a atender editable y lo que le queda al almacén. */
const AttentionLines: React.FC<{
  rows: AttentionRow[];
  /** Meses de consumo (`AAAAMM`), en el orden de `item.consumption`. */
  months: string[];
  edits: AttentionEdits;
  left: Map<string, number>;
  isDesktop: boolean;
  onChange: (row: AttentionRow, quantity: number) => void;
}> = ({ rows, months, edits, left, isDesktop, onChange }) => {
  // Los 12 meses de consumo, como en el libro (pedido del usuario del 2026-12-04): un mes sin
  // consumo va en gris, para ver de un vistazo qué meses no consumió.
  const monthCell = (v: number) => <span className={`font-mono ${v ? "text-slate-800" : "text-slate-300"}`}>{formatNumber(v)}</span>;
  const input = (r: AttentionRow) => (
    <span className="ml-auto block w-[4.5rem]">
    <input
      aria-label={`Atender ${r.item.description}`}
      inputMode="numeric"
      value={String(quantityOf(r, edits))}
      onChange={(e) => onChange(r, Number(e.target.value.replace(/\D/g, "")) || 0)}
      className={`${filterInputClass} px-2 text-right font-bold tabular-nums`}
    />
    </span>
  );
  const leftOf = (r: AttentionRow) => {
    const v = left.get(r.item.medCode) ?? r.warehouseStock;
    return <span className={`font-mono ${v < 0 ? "font-bold text-red-700" : "text-slate-600"}`}>{formatNumber(v)}</span>;
  };
  if (!isDesktop) {
    return (
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={attentionKey(r)} className="rounded-xl border border-slate-200 p-3">
            <ProductCell code={r.item.medCode} description={r.item.description} />
            <div className="mt-2 grid grid-cols-6 gap-x-2 gap-y-1 rounded-lg bg-slate-50 p-2 text-center text-[11px]">
              {months.map((m, k) => <span key={m}><span className="block text-[10px] font-bold uppercase text-slate-400">{monthShort(m)}</span>{monthCell(r.item.consumption[k] ?? 0)}</span>)}
            </div>
            <p className="mt-1.5 text-[12px] text-slate-600">Stock {formatNumber(r.item.stock)} · CPA {dec(r.item.cpa)} · {dec(r.item.months)} meses · necesita {formatNumber(r.need)}</p>
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="text-[12px] text-slate-500">Almacén: queda {leftOf(r)}</span>
              {input(r)}
            </div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="scrollbar-x overflow-x-auto">
    <table className="w-full min-w-[1080px] text-[12.5px]">
      <thead>
        <tr className="border-b border-slate-200 text-[10.5px] font-black uppercase tracking-wider text-slate-500">
          <th className="px-1.5 py-2 text-left">Producto</th>
          {months.map((m) => <th key={m} className="px-0.5 py-2 text-center">{monthShort(m)}</th>)}
          <th className="px-1.5 py-2 text-center">Stock</th>
          <th className="px-1.5 py-2 text-center">CPA</th>
          <th className="px-1.5 py-2 text-center">Meses</th>
          <th className="px-1.5 py-2 text-center">Situación</th>
          <th className="px-1.5 py-2 text-center">Necesita 6 meses</th>
          <th className="px-1.5 py-2 text-center">Stock almacén</th>
          <th className="px-1.5 py-2 text-right">Atender</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r) => (
          <tr key={attentionKey(r)}>
            <td className="min-w-[10rem] px-1.5 py-2"><ProductCell code={r.item.medCode} description={r.item.description} /></td>
            {months.map((m, k) => <td key={m} className="px-0.5 py-2 text-center text-[12px]">{monthCell(r.item.consumption[k] ?? 0)}</td>)}
            <td className="px-1.5 py-2 text-center font-mono">{formatNumber(r.item.stock)}</td>
            <td className="px-1.5 py-2 text-center font-mono">{dec(r.item.cpa)}</td>
            <td className="px-1.5 py-2 text-center font-mono">{dec(r.item.months)}</td>
            <td className="px-1.5 py-2 text-center"><StatusPill status={r.item.status} /></td>
            <td className="px-1.5 py-2 text-center font-mono font-bold">{formatNumber(r.need)}</td>
            <td className="px-1.5 py-2 text-center">
              <span className="block font-mono text-slate-700">{formatNumber(r.warehouseStock)}</span>
              <span className="block whitespace-nowrap text-[11px] text-slate-400">queda {leftOf(r)}</span>
            </td>
            <td className="px-1.5 py-2 text-right">{input(r)}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
};
