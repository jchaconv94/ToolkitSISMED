import React, { useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Lock, Package, Search, SlidersHorizontal, X, XCircle } from "lucide-react";
import { SortHeadButton } from "./FloatingTableHead";
import { SortDir, SortValue, TableSort, nextSort, sortRows } from "../../services/tableSort";

export type { SortDir, SortValue, TableSort };

/**
 * Kit visual compartido: tarjetas KPI, chips, celdas de tabla, campos y formateadores.
 *
 * Antes cada módulo redefinía lo mismo y cualquier ajuste visual se aplicaba solo a la
 * pantalla que se tocaba. Úsalo en vez de redefinir piezas por módulo.
 */

/** Campos de formulario. Alto 44 px, según el plan UX. */
export const inputClass =
  "h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 outline-none transition-shadow placeholder:text-slate-400 focus:border-teal-500 focus:ring-4 focus:ring-teal-100 disabled:bg-slate-100 disabled:text-slate-500";

/** Un número escrito con coma o punto decimal («845,20», «845.2»); 0 si no es un número. */
export const parseDecimal = (raw: string) => {
  const parsed = Number(raw.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Campo de un monto con decimales. Guarda lo escrito mientras se escribe: con el número como único
 * estado, al teclear «845,» la coma desaparecía y no se podían escribir céntimos (2026-12-02).
 */
export const DecimalInput: React.FC<Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: number;
  onChange: (value: number) => void;
}> = ({ value, onChange, ...rest }) => {
  const shown = (v: number) => (v ? (Number.isInteger(v) ? String(v) : v.toFixed(2)).replace(".", ",") : "");
  const [text, setText] = useState(() => shown(value));
  useEffect(() => {
    setText((current) => (parseDecimal(current) === value ? current : shown(value)));
  }, [value]);
  return (
    <input
      inputMode="decimal"
      autoComplete="off"
      {...rest}
      value={text}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^\d.,\s]/g, "");
        setText(raw);
        onChange(parseDecimal(raw));
      }}
    />
  );
};

/** Campos dentro de una barra de filtros. Más compactos que los de formulario. */
export const filterInputClass =
  "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 outline-none transition-shadow placeholder:text-slate-400 focus:border-teal-500 focus:ring-4 focus:ring-teal-100 disabled:bg-slate-100 disabled:text-slate-500";

/**
 * Color con significado operativo, no decorativo.
 *
 * emerald: aplicado, vigente · amber: pendiente, advertencia · red: vencido, error
 * teal: información del módulo · slate: neutro · oscuro: periodo cerrado o bloqueado
 * orange (`serious`): grave, entre advertencia y error · violet (`notice`): para revisar, sin
 * ser pérdida ni error. Los dos nacieron en Revisión de guías (2026-10-29), donde cinco estados
 * necesitaban colores que no se confundieran: solo «Completo» va en verde.
 */
export type Tone = "neutral" | "success" | "warning" | "serious" | "danger" | "notice" | "info" | "locked";

/** Fondo y color del ícono de un tono (chips de ícono, avisos). */
export const toneIconClass: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-700 ring-1 ring-slate-200/80",
  success: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80",
  warning: "bg-amber-50 text-amber-700 ring-1 ring-amber-200/80",
  serious: "bg-orange-50 text-orange-700 ring-1 ring-orange-200/80",
  danger: "bg-red-50 text-red-700 ring-1 ring-red-200/80",
  notice: "bg-violet-50 text-violet-700 ring-1 ring-violet-200/80",
  info: "bg-teal-50 text-teal-700 ring-1 ring-teal-200/80",
  locked: "bg-slate-900 text-slate-100 ring-1 ring-slate-800"
};

/** Color sólido del tono: la franja de un KPI o el punto de una leyenda. */
export const toneDotClass: Record<Tone, string> = {
  neutral: "bg-slate-300",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  serious: "bg-orange-600",
  danger: "bg-red-500",
  notice: "bg-violet-500",
  info: "bg-teal-500",
  locked: "bg-slate-800"
};
const toneTopBar = toneDotClass;

const toneFilled: Record<Tone, string> = {
  neutral: "border-slate-200 bg-white text-slate-800",
  success: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  serious: "border-orange-200 bg-orange-50 text-orange-800",
  danger: "border-red-200 bg-red-50 text-red-800",
  notice: "border-violet-200 bg-violet-50 text-violet-800",
  info: "border-teal-200 bg-teal-50 text-teal-800",
  locked: "border-slate-300 bg-slate-900 text-white"
};

const toneChip: Record<Tone, string> = {
  neutral: "border-slate-200 bg-slate-50 text-slate-600",
  success: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warning: "border-amber-200 bg-amber-50 text-amber-700",
  serious: "border-orange-300 bg-orange-100 text-orange-800",
  danger: "border-red-200 bg-red-50 text-red-700",
  notice: "border-violet-200 bg-violet-50 text-violet-700",
  info: "border-teal-200 bg-teal-50 text-teal-700",
  locked: "border-slate-300 bg-slate-900 text-white"
};

const toneWatermark: Record<Tone, { gradient: string; icon: string; value: string }> = {
  neutral: { gradient: "from-slate-100", icon: "text-slate-500", value: "text-slate-700" },
  success: { gradient: "from-emerald-50", icon: "text-emerald-600", value: "text-emerald-700" },
  warning: { gradient: "from-amber-50", icon: "text-amber-600", value: "text-amber-700" },
  serious: { gradient: "from-orange-50", icon: "text-orange-600", value: "text-orange-600" },
  danger: { gradient: "from-red-50", icon: "text-red-600", value: "text-red-600" },
  notice: { gradient: "from-violet-50", icon: "text-violet-600", value: "text-violet-700" },
  info: { gradient: "from-teal-50", icon: "text-teal-600", value: "text-teal-700" },
  locked: { gradient: "from-slate-200", icon: "text-slate-700", value: "text-slate-900" }
};

const defaultToneIcons: Record<Tone, React.ReactNode> = {
  neutral: <Package className="h-5 w-5" />,
  success: <CheckCircle2 className="h-5 w-5" />,
  warning: <AlertTriangle className="h-5 w-5" />,
  serious: <AlertTriangle className="h-5 w-5" />,
  danger: <XCircle className="h-5 w-5" />,
  notice: <Activity className="h-5 w-5" />,
  info: <Activity className="h-5 w-5" />,
  locked: <Lock className="h-5 w-5" />
};

/**
 * Tarjeta de indicador / KPI.
 */
export const KpiCard: React.FC<{
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
  tone?: Tone;
  hint?: string;
  filled?: boolean;
  compact?: boolean;
  onClick?: () => void;
  active?: boolean;
  /** Ícono grande y tenue de fondo, con franja lateral y degradado del tono. */
  watermark?: boolean;
  /** Solo con `watermark`: barra de avance de 0 a 1, del color del tono. */
  progress?: number | null;
  /** Marcas sobre la barra (de 0 a 1), por ejemplo un umbral de aviso. */
  progressMarks?: number[];
  /**
   * Solo con `watermark`: la pista completa en varias líneas, también en el celular. Para una
   * comprobación cuya explicación importa («Falta depositar S/ 57,40 de la venta de noviembre»).
   */
  hintWrap?: boolean;
}> = ({ label, value, icon, tone = "neutral", hint, filled, compact = false, onClick, active, watermark, progress, progressMarks = [], hintWrap = false }) => {
  if (watermark) {
    const isInteractive = Boolean(onClick);
    const Container = isInteractive ? "button" : "div";
    return (
      <Container
        {...(isInteractive ? { type: "button", onClick } : {})}
        className={`relative flex flex-col justify-start overflow-hidden rounded-2xl border bg-gradient-to-br ${toneWatermark[tone].gradient} to-white p-3 text-left md:p-4 shadow-sm transition-all duration-200 ${
          active ? "border-teal-500 ring-2 ring-teal-500/20" : "border-slate-200/90"
        } ${isInteractive ? "cursor-pointer hover:-translate-y-0.5 hover:shadow-md" : ""}`}
      >
        <span className={`absolute inset-y-0 left-0 w-1 ${toneTopBar[tone]}`} />
        <span className={`pointer-events-none absolute -bottom-4 -right-3 hidden opacity-[0.09] md:block [&>svg]:h-24 [&>svg]:w-24 ${toneWatermark[tone].icon}`}>
          {icon || defaultToneIcons[tone]}
        </span>
        <div className="relative min-w-0">
          <p className="truncate text-[10px] font-black uppercase leading-tight tracking-wider text-slate-500 md:text-[11px]">{label}</p>
          <p className={`mt-0.5 truncate text-xl font-black leading-tight md:mt-1 md:text-[28px] ${toneWatermark[tone].value}`}>{value}</p>
          {progress !== undefined && (
            <div
              className="relative mb-1.5 mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200/70"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress == null ? undefined : Math.round(progress * 100)}
            >
              {progress != null && (
                <div className={`h-full rounded-full ${toneTopBar[tone]}`} style={{ width: `${Math.min(100, Math.max(progress * 100, 2))}%` }} />
              )}
              {progressMarks.map((mark) => (
                <span key={mark} className="absolute inset-y-0 w-0.5 bg-white" style={{ left: `${mark * 100}%` }} />
              ))}
            </div>
          )}
          {/* En el celular el indicador va compacto: sin la pista, para que la lista quede a la vista. */}
          {hint && (hintWrap
            ? <p className="mt-1 text-[12px] font-semibold leading-snug text-slate-500">{hint}</p>
            : <p className="mt-0.5 hidden truncate text-[11px] font-semibold text-slate-400 md:block">{hint}</p>)}
        </div>
      </Container>
    );
  }

  if (filled) {
    return (
      <div className={`rounded-2xl border px-3.5 py-3 ${toneFilled[tone]}`}>
        <p className="text-[10px] font-black uppercase tracking-wider opacity-70">{label}</p>
        <p className="mt-0.5 truncate text-lg font-black">{value}</p>
        {hint && <p className="mt-0.5 truncate text-[11px] font-semibold opacity-70">{hint}</p>}
      </div>
    );
  }

  const renderIcon = icon || defaultToneIcons[tone];

  if (compact) {
    const isInteractive = Boolean(onClick);
    const Container = isInteractive ? "button" : "div";
    return (
      <Container
        {...(isInteractive ? { type: "button", onClick } : {})}
        className={`group relative overflow-hidden rounded-xl border bg-white px-3.5 py-2.5 shadow-2xs transition-all duration-150 text-left flex flex-col justify-between ${
          active
            ? "border-teal-500 ring-2 ring-teal-500/20 shadow-xs"
            : "border-slate-200/90 hover:border-slate-300"
        } ${isInteractive ? "cursor-pointer" : ""}`}
      >
        <div className={`absolute top-0 left-0 right-0 h-0.5 ${toneTopBar[tone]}`} />
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
              {label}
            </p>
            <p className="mt-0.5 truncate text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight">
              {value}
            </p>
          </div>
          {renderIcon && (
            <div className={`shrink-0 rounded-lg p-1.5 shadow-2xs ${toneIconClass[tone]}`}>
              <div className="[&>svg]:h-4 [&>svg]:w-4">{renderIcon}</div>
            </div>
          )}
        </div>
        {hint && (
          <div className="mt-1 pt-1 border-t border-slate-100 flex items-center text-[10px] font-medium text-slate-400">
            <span className="truncate">{hint}</span>
          </div>
        )}
      </Container>
    );
  }

  const isInteractive = Boolean(onClick);
  const Container = isInteractive ? "button" : "div";

  return (
    <Container
      {...(isInteractive ? { type: "button", onClick } : {})}
      className={`group relative overflow-hidden rounded-2xl border bg-white p-4 shadow-sm transition-all duration-200 text-left flex flex-col justify-between h-full ${
        active
          ? "border-teal-500 ring-2 ring-teal-500/20 shadow-md -translate-y-0.5"
          : "border-slate-200/90 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
      } ${isInteractive ? "cursor-pointer" : ""}`}
    >
      {/* Dynamic top color accent line */}
      <div className={`absolute top-0 left-0 right-0 h-1 ${toneTopBar[tone]}`} />

      <div className="flex items-start justify-between gap-3 pt-0.5">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-black uppercase tracking-wider text-slate-500 transition-colors group-hover:text-slate-700">
            {label}
          </p>
          <p className="mt-1.5 truncate text-2xl font-black text-slate-900 tracking-tight">
            {value}
          </p>
        </div>

        {renderIcon && (
          <div className={`shrink-0 rounded-xl p-2.5 shadow-2xs transition-transform duration-200 group-hover:scale-105 ${toneIconClass[tone]}`}>
            {renderIcon}
          </div>
        )}
      </div>

      {hint && (
        <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center text-xs font-semibold text-slate-400">
          <span className="truncate">{hint}</span>
        </div>
      )}
    </Container>
  );
};

/**
 * Fila de tarjetas KPI. En escritorio es una cuadrícula (`cols`, p. ej. "md:grid-cols-4");
 * en el celular, una sola fila de tarjetas compactas (unas dos y media a la vista) que se
 * desliza con el dedo, para que la lista quede a la vista.
 */
export const KpiStrip: React.FC<{ children: React.ReactNode; cols: string }> = ({ children, cols }) => (
  <div
    className={`hide-scrollbar -mx-3 flex snap-x snap-mandatory scroll-px-3 gap-3 overflow-x-auto overflow-y-hidden px-3 pb-1 md:mx-0 md:scroll-px-0 md:grid md:overflow-visible md:px-0 md:pb-0 ${cols} [&>*]:min-w-[40%] [&>*]:shrink-0 [&>*]:snap-start md:[&>*]:min-w-0`}
  >
    {children}
  </div>
);

/**
 * Cabecera estándar de módulo: icono, título, distintivos, una línea de descripción y
 * el ámbito operativo. Las acciones van a la derecha.
 */
export const PageHeader: React.FC<{
  icon: React.ReactNode;
  title: string;
  description?: string;
  scopeLabel?: string;
  badges?: React.ReactNode;
  actions?: React.ReactNode;
  tone?: Tone;
}> = ({ icon, title, description, scopeLabel, badges, actions, tone = "info" }) => (
  <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex items-start gap-4 min-w-0">
        <div className={`rounded-2xl p-3 shrink-0 ${toneIconClass[tone]}`}>{icon}</div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-black text-slate-900">{title}</h2>
            {badges}
          </div>
          {description && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600">{description}</p>}
          {scopeLabel && <p className="mt-2 text-xs font-black text-teal-700">{scopeLabel}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0 self-start xl:self-center">{actions}</div>}
    </div>
  </section>
);

/** Distintivo de estado. El texto siempre acompaña al color, nunca al revés. */
export const StatusChip: React.FC<{
  label: string;
  tone?: Tone;
}> = ({ label, tone = "neutral" }) => (
  // En una línea siempre: en una columna angosta («Copia lista» en Backups) el texto se partía y
  // el borde redondeado quedaba cortado en dos pedazos.
  <span className={`inline-flex w-fit shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-black ${toneChip[tone]}`}>
    {label}
  </span>
);

/**
 * Celda de cabecera de tabla.
 *
 * Existían cinco versiones de esto repartidas por los módulos, con distinto relleno y
 * tamaño de letra. Una construía la clase de alineación por interpolación, que Tailwind
 * no puede detectar al compilar.
 */
export const TableHeaderCell: React.FC<{
  children: React.ReactNode;
  align?: "left" | "right" | "center";
  /** Columna ordenable: el título pasa a ser un botón con su flecha (ver `useTableSort`). */
  sort?: { dir: SortDir | null; onSort: () => void };
  className?: string;
}> = ({ children, align = "left", sort, className = "" }) => (
  <th
    aria-sort={sort ? ariaSort(sort.dir) : undefined}
    className={`px-4 py-3 text-[10px] font-black uppercase tracking-wide text-slate-500 ${
      align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left"
    } ${className}`}
  >
    {sort && typeof children === "string" ? <SortButton label={children} dir={sort.dir} onClick={sort.onSort} /> : children}
  </th>
);

/** Valor de `aria-sort` de una cabecera. */
export const ariaSort = (dir: SortDir | null | undefined) => (dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none");

/**
 * Título de columna que ordena al tocarlo, con su flecha. Para cabeceras que no usan
 * `TableHeaderCell` (con clases propias o en `FloatingTableHead`). Pon `aria-sort` en el
 * `<th>` con `ariaSort(dir)`.
 */
export const SortButton = SortHeadButton;

/**
 * Orden de una tabla al tocar sus cabeceras, el mismo en todo el sistema: primer toque en el
 * sentido natural de la columna (`firstDir`, por omisión A→Z o de menor a mayor), segundo el
 * contrario y tercero sin orden (el de siempre). Los vacíos van al final. Ordena todas las
 * filas filtradas, antes de paginar.
 *
 *   const { sorted, headSort } = useTableSort(filtrados, { nombre: (r) => r.name, saldo: (r) => r.saldo }, { firstDir: { saldo: "desc" } });
 *   <TableHeaderCell sort={headSort("nombre")}>Nombre</TableHeaderCell>
 */
export const useTableSort = <T, K extends string>(
  rows: T[],
  getters: Record<K, (row: T) => SortValue>,
  options: { initial?: TableSort<K>; firstDir?: Partial<Record<K, SortDir>> } = {},
) => {
  const [sort, setSort] = useState<TableSort<K>>(options.initial ?? null);
  // Los getters suelen escribirse en línea: se usan por clave y no forman parte de las dependencias.
  const sorted = useMemo(() => sortRows(rows, sort, getters), [rows, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (key: K) => setSort((current) => nextSort(current, key, options.firstDir?.[key] ?? "asc"));
  const dirOf = (key: K): SortDir | null => (sort?.key === key ? sort.dir : null);
  const headSort = (key: K) => ({ dir: dirOf(key), onSort: () => toggle(key) });
  return { sorted, sort, setSort, toggle, dirOf, headSort };
};

/** Contenedor del buscador de una tabla: ancho, el mismo en todos los módulos. */
export const tableSearchBoxClass = "relative min-w-0 flex-1 md:max-w-xl";

/** Buscador de tabla: ícono, campo ancho y botón para borrar. */
export const TableSearch: React.FC<{
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}> = ({ value, onChange, placeholder, className = "" }) => (
  <div className={`${tableSearchBoxClass} ${className}`}>
    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`${filterInputClass} pl-9 ${value ? "pr-9" : "pr-3"} text-ellipsis [&::-webkit-search-cancel-button]:hidden`}
    />
    {value && (
      <button type="button" onClick={() => onChange("")} aria-label="Borrar búsqueda" className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600">
        <X className="h-4 w-4" />
      </button>
    )}
  </div>
);

/**
 * Celular: botón cuadrado junto al buscador que abre los filtros en un `BottomSheet`
 * (AGENTS.md §8). El punto teal avisa que hay algún filtro puesto.
 */
export const MobileFilterButton: React.FC<{ onClick: () => void; active?: boolean; className?: string }> = ({ onClick, active = false, className = "md:hidden" }) => (
  <button type="button" onClick={onClick} aria-label="Filtros" className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 ${className}`}>
    <SlidersHorizontal className="h-4 w-4" />
    {active && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-teal-500 ring-2 ring-white" />}
  </button>
);

/** Título de un grupo de opciones dentro de un `BottomSheet` de filtros. */
export const SheetGroupTitle: React.FC<{ children: React.ReactNode; first?: boolean }> = ({ children, first = false }) => (
  <p className={`mb-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400 ${first ? "" : "mt-4"}`}>{children}</p>
);

/** Opción de un `BottomSheet` de filtros: fila ancha, teal si está elegida, con su conteo. */
export const SheetOption: React.FC<{ active: boolean; label: React.ReactNode; count?: number; onClick: () => void }> = ({ active, label, count, onClick }) => (
  <button type="button" onClick={onClick} className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left text-[14px] font-semibold ${active ? "bg-teal-50 text-teal-800" : "text-slate-700 hover:bg-slate-50"}`}>
    <span className="min-w-0">{label}</span>
    {count !== undefined && <span className={`shrink-0 text-[12px] font-bold ${active ? "text-teal-700" : "text-slate-400"}`}>{count}</span>}
  </button>
);

/** Campo de formulario con su etiqueta y la marca de obligatorio. */
export const FormField: React.FC<{
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, required, hint, children }) => (
  <label className="block">
    <span className="mb-1.5 block text-xs font-black text-slate-700">
      {label} {required && <span className="text-red-500">*</span>}
    </span>
    {children}
    {hint && <span className="mt-1 block text-[11px] font-semibold text-slate-400">{hint}</span>}
  </label>
);

/** Fecha corta: `15/07/2026`. Devuelve `-` cuando no hay valor o no es una fecha. */
export const formatDate = (value?: string) => {
  if (!value) return "-";
  const normalizado = value.includes("T") ? value : `${value}T00:00:00`;
  const fecha = new Date(normalizado);
  return Number.isNaN(fecha.getTime()) ? value : fecha.toLocaleDateString("es-PE");
};

/** Estado vacío: qué pasa y qué puede hacer el usuario a continuación. */
export const EmptyState: React.FC<{
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}> = ({ title, description, icon, action }) => (
  <div className="flex flex-col items-center gap-3 p-10 text-center">
    {icon && <span className="rounded-2xl bg-slate-100 p-3 text-slate-400">{icon}</span>}
    <div>
      <p className="text-sm font-black text-slate-600">{title}</p>
      {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
    </div>
    {action}
  </div>
);

/**
 * Pestañas subrayadas, las mismas de los reportes de Disponibilidad: el nombre en negrita y una
 * línea teal bajo la pestaña abierta. Para cambiar de vista; un filtro va en `CustomSelect`.
 */
export const UnderlineTabs = <T extends string>({
  tabs,
  value,
  onChange,
  label,
  className = "",
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}) => (
  <div role="tablist" aria-label={label} className={`hide-scrollbar flex gap-1 overflow-x-auto border-b border-slate-200 ${className}`}>
    {tabs.map((tab) => (
      <button
        key={tab.id}
        type="button"
        role="tab"
        aria-selected={value === tab.id}
        onClick={() => onChange(tab.id)}
        className={`relative flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13.5px] font-bold transition-colors ${value === tab.id ? "text-teal-700" : "text-slate-500 hover:text-slate-800"}`}
      >
        {tab.label}
        {tab.count !== undefined && (
          <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${value === tab.id ? "bg-teal-50 text-teal-700" : "bg-slate-100 text-slate-500"}`}>{tab.count.toLocaleString("es-PE").replace(/,/g, " ")}</span>
        )}
        {value === tab.id && <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-teal-600" />}
      </button>
    ))}
  </div>
);
