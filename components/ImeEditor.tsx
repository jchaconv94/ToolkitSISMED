import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, BookOpen, Database, FolderOpen, Loader2, RefreshCw, Upload } from "lucide-react";
import { openDbf, DbfError } from "../services/dbfFile";
import { monthName, periodLabel, previousPeriod, type ImePeriod } from "../services/imeCalc";
import { ImeSismedError, readImeSismed, type ImeSismedRead } from "../services/imeSismed";
import { imeApi, lastBoletaOf, laterBalances, type ImeReport, type ImeSismedData, type ImeWebData } from "../services/imeStore";
import {
  filesFromFolder, filesFromList, folderPermission, folderPickerSupported, missingFiles, pickFolder, rememberFolder, savedFolder,
  type FolderHandle, type SourceFiles,
} from "../services/guidesReviewSources";
import { ImeWizard } from "./ImeWizard";

/**
 * Registrar o corregir el IME de un mes de un establecimiento: lee su SISMED (la carpeta DATOS de
 * esta computadora, recordada, o los archivos subidos), arma el asistente y guarda en Supabase con
 * los saldos de los meses siguientes recalculados. Lo usan el responsable de farmacia y la UNGET.
 */

const fmtDateTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `el ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} a las ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const readFiles = async (files: SourceFiles, code: string, period: ImePeriod): Promise<ImeSismedRead> => {
  if (missingFiles("ime", files).length) throw new ImeSismedError("Falta TFORMDET.DBF: es el archivo del ICI, en la carpeta DATOS del SISMED.");
  const open = async (name: string) => {
    const file = files[name];
    if (!file) return null;
    try {
      return openDbf(await file.arrayBuffer());
    } catch (err) {
      if (err instanceof DbfError) throw new ImeSismedError(`${name}: ${err.message}`);
      throw new ImeSismedError(`No se pudo leer ${name}. Si el SISMED está abierto, ciérrelo y vuelva a intentarlo.`);
    }
  };
  const [tformdet, tformato, tmovim, tmovimdet] = await Promise.all(["TFORMDET.DBF", "TFORMATO.DBF", "TMOVIM.DBF", "TMOVIMDET.DBF"].map(open));
  try {
    return readImeSismed({ tformdet: tformdet!, tformato, tmovim, tmovimdet }, code, period);
  } catch (err) {
    // Cuándo se guardó el archivo leído: dice si es el del ICI recién generado o uno anterior.
    const saved = files["TFORMDET.DBF"]?.lastModified;
    if (err instanceof ImeSismedError && saved) throw new ImeSismedError(`${err.message} (El TFORMDET.DBF que se leyó se guardó por última vez ${fmtDateTime(new Date(saved).toISOString())}.)`);
    throw err;
  }
};

/** Pantalla para leer el SISMED antes del asistente (o de registrar desde la revisión de la UNGET). */
export const SismedReader: React.FC<{ username: string; code: string; period: ImePeriod; onRead: (data: ImeSismedRead) => void }> = ({ username, code, period, onRead }) => {
  const [folder, setFolder] = useState<FolderHandle | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const picker = folderPickerSupported();

  useEffect(() => {
    let cancelled = false;
    void savedFolder(username, "ime").then((h) => { if (!cancelled) setFolder(h); });
    return () => { cancelled = true; };
  }, [username]);

  const run = async (load: () => Promise<{ files: SourceFiles; handle?: FolderHandle } | null>) => {
    setBusy(true);
    setError("");
    try {
      const got = await load();
      if (!got) return;
      const data = await readFiles(got.files, code, period);
      if (got.handle) {
        await rememberFolder(username, "ime", got.handle);
        setFolder(got.handle);
      }
      onRead(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo leer el SISMED.");
    } finally {
      setBusy(false);
    }
  };

  const fromSaved = () => run(async () => {
    if (!folder) return null;
    if ((await folderPermission(folder, true)) !== "granted") throw new Error("El navegador no dio permiso para leer la carpeta. Vuelva a intentarlo y elija «Permitir».");
    return { files: await filesFromFolder(folder, "ime"), handle: folder };
  });
  const fromNew = () => run(async () => {
    const handle = await pickFolder("ime");
    return handle ? { files: await filesFromFolder(handle, "ime"), handle } : null;
  });
  const fromUpload = (list: FileList | null) => list && run(async () => ({ files: filesFromList(Array.from(list), "ime") }));

  return (
    <div className="mx-auto max-w-3xl pb-10">
      <h2 className="text-[22px] font-black leading-tight text-slate-900 md:text-[26px]">Primero leemos su SISMED de {monthName(period)}</h2>
      <p className="mt-1.5 text-[15px] leading-relaxed text-slate-600">
        De ahí salen la venta, las recetas y las guías del mes. Solo se lee: el SISMED no cambia. Antes, genere el ICI de {monthName(period)} en el SISMED.
      </p>
      <div className="mt-5 space-y-3">
        {picker && folder && (
          <button type="button" disabled={busy} onClick={fromSaved} className="flex w-full items-center gap-3 rounded-2xl bg-teal-600 px-5 py-4 text-left text-white shadow-sm hover:bg-teal-700 disabled:opacity-60">
            {busy ? <Loader2 className="h-6 w-6 shrink-0 animate-spin" /> : <Database className="h-6 w-6 shrink-0" />}
            <span>
              <span className="block text-[17px] font-bold">{busy ? "Leyendo el SISMED…" : "Leer mi SISMED"}</span>
              <span className="block text-[13px] text-teal-50">De la carpeta «{folder.name}» de esta computadora</span>
            </span>
          </button>
        )}
        {picker && (
          <button type="button" disabled={busy} onClick={fromNew} className={`flex w-full items-center gap-3 rounded-2xl px-5 py-4 text-left disabled:opacity-60 ${folder ? "border-2 border-slate-200 bg-white text-slate-800 hover:border-teal-300" : "bg-teal-600 text-white shadow-sm hover:bg-teal-700"}`}>
            {busy && !folder ? <Loader2 className="h-6 w-6 shrink-0 animate-spin" /> : <FolderOpen className="h-6 w-6 shrink-0" />}
            <span>
              <span className="block text-[17px] font-bold">{folder ? "Elegir otra carpeta" : busy ? "Leyendo el SISMED…" : "Elegir la carpeta DATOS del SISMED"}</span>
              <span className={`block text-[13px] ${folder ? "text-slate-500" : "text-teal-50"}`}>Normalmente C:\SISMED…\DATOS. Se recuerda para la próxima vez.</span>
            </span>
          </button>
        )}
        <label className={`flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed px-5 py-4 ${picker ? "border-slate-200 text-slate-700" : "border-teal-300 text-teal-800"} hover:border-teal-400`}>
          <Upload className="h-6 w-6 shrink-0" />
          <span>
            <span className="block text-[16px] font-bold">Subir los archivos</span>
            <span className="block text-[13px] text-slate-500">TFORMDET.DBF, TFORMATO.DBF, TMOVIM.DBF y TMOVIMDET.DBF de la carpeta DATOS (se pueden marcar varios con Ctrl)</span>
          </span>
          <input type="file" multiple accept=".dbf,.DBF" className="sr-only" disabled={busy} onChange={(e) => { fromUpload(e.target.files); e.target.value = ""; }} />
        </label>
      </div>
      {error && (
        <div className="mt-4 flex gap-3 rounded-2xl border border-red-200 bg-red-50 p-4" role="alert">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <p className="text-[15px] font-semibold text-red-800">{error}</p>
        </div>
      )}
    </div>
  );
};

export const ImeEditor: React.FC<{
  username: string;
  site: { code: string; name: string };
  period: ImePeriod;
  /** Todos los meses del establecimiento (de `imeApi.site`). */
  reports: ImeReport[];
  canEdit: boolean;
  onSaved: () => void;
  onBack?: () => void;
  embedded?: boolean;
}> = ({ username, site, period, reports, canEdit, onSaved, onBack, embedded = false }) => {
  const current = reports.find((r) => r.period === period);
  const previous = reports.find((r) => r.period === previousPeriod(period));
  const existing = current?.source === "web" ? (current.data as ImeWebData) : undefined;
  const [sismed, setSismed] = useState<(ImeSismedData & Partial<Pick<ImeSismedRead, "avisos" | "otrasGuias">>) | null>(existing?.sismed ?? null);
  const [rereading, setRereading] = useState(false);

  const checkT6 = useCallback(async (numbers: string[]) => {
    const found = await imeApi.t6Used(numbers, site.code, period);
    return new Map(found.map((f) => [f.numero, f.code === site.code ? periodLabel(f.period) : `${periodLabel(f.period)} (${f.code})`]));
  }, [site.code, period]);

  const onSave = useCallback(async (data: ImeWebData, result: { balances: ImeReport["balances"] }) => {
    try {
      const saved: ImeReport = { code: site.code, period, source: "web", data, balances: result.balances, updatedBy: "", updatedByName: "", updatedAt: "" };
      await imeApi.save(site.code, period, data, result.balances, laterBalances(reports, saved));
      toast.success(existing ? `Se guardaron los cambios del IME de ${periodLabel(period)}.` : `IME de ${periodLabel(period)} guardado.`);
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar el IME.");
    }
  }, [site.code, period, reports, existing, onSaved]);

  const note = useMemo(() => sismed && (
    <div className="mt-4 space-y-2">
      <p className="flex flex-wrap items-center gap-2 text-[13px] text-slate-500">
        <Database className="h-4 w-4 text-teal-600" />
        Leído del SISMED {fmtDateTime(sismed.leidoEl)}.
        <button type="button" onClick={() => setRereading(true)} className="inline-flex items-center gap-1 font-bold text-teal-700 underline"><RefreshCw className="h-3.5 w-3.5" />Volver a leer</button>
      </p>
      {sismed.otrasGuias ? <p className="text-[13px] text-slate-500">{sismed.otrasGuias === 1 ? "Llegó 1 guía" : `Llegaron ${sismed.otrasGuias} guías`} de Estrategia o Transferencias: no entran al IME.</p> : null}
      {sismed.avisos?.map((a) => <p key={a} className="rounded-xl bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-800">{a}</p>)}
      <p className="rounded-xl bg-slate-100 px-4 py-3 text-[14px] text-slate-600">¿Algo no está bien? Corríjalo en el SISMED y toque «Volver a leer».</p>
    </div>
  ), [sismed]);

  const message = (title: string, body: React.ReactNode) => (
    <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
      <BookOpen className="mx-auto h-8 w-8 text-slate-400" />
      <p className="mt-3 text-[17px] font-black text-slate-900">{title}</p>
      <div className="mt-1 text-[15px] text-slate-600">{body}</div>
      {onBack && !embedded && <button type="button" onClick={onBack} className="mt-4 h-11 rounded-xl border border-slate-300 px-5 text-[15px] font-bold text-slate-700">Volver</button>}
    </div>
  );

  if (current?.source === "libro") return message(`El IME de ${periodLabel(period)} viene del libro`, "Si hay que corregirlo, se corrige en el libro INFOSISMED y se vuelve a importar.");
  if (!canEdit) return message("Su rol no puede registrar ni corregir el IME", "Pida a su UNGET que le active la acción «Registrar y corregir».");
  if (!previous) {
    return message(
      `Primero tiene que estar el IME de ${periodLabel(previousPeriod(period))}`,
      reports.length ? "Regístrelo antes, para que los saldos sigan desde ahí." : "Este establecimiento todavía no tiene meses. La UNGET tiene que importar el historial del libro INFOSISMED.",
    );
  }
  if (!sismed || rereading) {
    return <SismedReader username={username} code={site.code} period={period} onRead={(data) => { setSismed(data); setRereading(false); }} />;
  }
  return (
    <ImeWizard
      key={`${site.code}-${period}`}
      site={site}
      period={period}
      prev={previous.balances}
      lastBoleta={lastBoletaOf(previous)}
      sismed={sismed}
      existing={existing}
      sismedNote={note}
      checkT6={checkT6}
      onSave={onSave}
      onBack={onBack}
      embedded={embedded}
    />
  );
};
