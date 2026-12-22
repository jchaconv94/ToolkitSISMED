/**
 * Búsqueda de un producto en todas las hojas de una UNGET.
 *
 * Responde a «¿quién tiene este medicamento y cuánto?» sin obligar a abrir las hojas una
 * por una. El resultado se consolida **por código de farmacia** (`ALMCOD`), no por
 * establecimiento: una IPRESS puede tener varios puestos comunales, cada uno con su propio
 * `ALMCOD` y su propio stock, y juntarlos escondería de quién es cada saldo.
 *
 * La lógica vive aquí, fuera del componente, porque decidir qué stock hay dónde es una
 * regla de negocio: se puede probar sin navegador y no depende de cómo se pinte la tabla.
 */

import { parseSheetNumber } from "./numberFormat";

/** Lectura tolerante de una columna: la hoja las escribe con nombres que varían. */
export const readStockField = (row: any, ...fieldPatterns: string[]): string => {
  if (!row || typeof row !== "object") return "";
  for (const pattern of fieldPatterns) {
    if (row[pattern]) return String(row[pattern]);
  }
  const keys = Object.keys(row);
  for (const pattern of fieldPatterns) {
    const patNorm = pattern.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const matchingKey = keys.find((k) => k.toUpperCase().replace(/[^A-Z0-9]/g, "") === patNorm);
    if (matchingKey && row[matchingKey]) return String(row[matchingKey]);
  }
  return "";
};

/** Texto comparable: sin tildes, sin mayúsculas y sin signos. */
export const normalizeStockText = (value?: string | null): string =>
  String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Saldo o precio como número. La regla (punto o coma decimal según venga la hoja) vive en
 * `parseSheetNumber`, compartida con Stock SISMED.
 */
export const parseStockAmount = (value?: string | number | null): number => parseSheetNumber(value);

export interface StockLotDetail {
  lote: string;
  vencimiento: string;
  saldo: number;
  tipoSuministro: string;
  fuenteFinanciamiento: string;
  registroSanitario: string;
  precio: string;
  /** Pestaña de la que salió, para poder abrirla desde el resultado. */
  sourceId: string;
}

export interface StockNetworkRow {
  /** Clave estable de la fila, para React y para saber cuál está desplegada. */
  id: string;
  /** Código de farmacia tal como viene en la hoja (`06505F0101`). */
  almcod: string;
  codigoSismed: string;
  codigoSiga: string;
  producto: string;
  /** Suma de todos los lotes de ese producto en ese código de farmacia. */
  total: number;
  lotes: StockLotDetail[];
}

const leerProducto = (row: any) => readStockField(row, "Nombre", "DESC_ITEM", "DESCRIPCION");
const leerSismed = (row: any) => readStockField(row, "ID_Producto", "ID_PRODUCTO", "COD_SISMED");
const leerSiga = (row: any) => readStockField(row, "CODIGO_SIG", "SIGA", "CODIGO_SIGA");
const leerLote = (row: any) => readStockField(row, "Lote", "LOTE");
const leerRegistro = (row: any) => readStockField(row, "Reg_Sanitario", "REG_SANITARIO", "REGISTRO_SANITARIO");

/** Un lote o un registro sanitario se comparan sin espacios ni signos: «EE-04655» es «EE04655». */
const compacto = (valor?: string | null): string => normalizeStockText(valor).replace(/ /g, "");

/** Cuántos caracteres hacen falta para buscar un lote o un registro sanitario. */
export const LOT_SEARCH_MIN = 3;

/**
 * Lo que se eligió además del producto (2026-12-22, pedido del usuario: buscar por lote y por
 * registro sanitario en la región y en cada UNGET): un lote o un registro sanitario. Con él, los
 * resultados muestran solo las filas de ese lote o de ese registro.
 */
export interface StockMatch {
  kind: "lote" | "rs";
  value: string;
}

/**
 * Si una fila responde a lo que se buscó.
 *
 * Se admite buscar por nombre, por código SISMED o por código SIGA. Con varias palabras
 * tienen que aparecer **todas**, en cualquier orden: quien escribe «paracetamol 500» no
 * quiere ver todos los paracetamoles ni todo lo que lleve 500.
 */
export const stockRowMatches = (row: any, term: string): boolean => {
  const buscado = normalizeStockText(term);
  if (!buscado) return false;
  const palabras = buscado.split(" ").filter(Boolean);
  const heno = normalizeStockText(
    `${leerProducto(row)} ${leerSismed(row)} ${leerSiga(row)} ${leerLote(row)} ${leerRegistro(row)} ${compacto(leerLote(row))} ${compacto(leerRegistro(row))}`,
  );
  return palabras.every((palabra) => heno.includes(palabra));
};

/**
 * Identidad de un producto dentro de la red: su código SISMED, o su nombre cuando la hoja
 * no lo trae. Es lo que agrupa los lotes y lo que se elige en la lista de sugerencias.
 */
/** Clave de producto: su código SISMED, o el nombre cuando la hoja no trae código. */
export const productKeyOf = (row: any): string => leerSismed(row).trim() || leerProducto(row).trim();

/**
 * Filas consolidadas de las que cumplen un criterio.
 *
 * Se agrupa por código de farmacia + producto, y dentro quedan los lotes, ordenados por
 * vencimiento para que el que caduca antes se lea primero. Las filas salen de mayor a menor
 * saldo: quien busca dónde hay stock quiere ver primero dónde hay más.
 */
const consolidar = (
  rows: any[] | null | undefined,
  acepta: (row: any) => boolean,
): StockNetworkRow[] => {
  const porClave = new Map<string, StockNetworkRow>();

  for (const row of rows || []) {
    if (!row || !acepta(row)) continue;

    const almcod = readStockField(row, "ALMCOD", "ALM_COD", "ALM COD").trim().toUpperCase();
    const codigoSismed = leerSismed(row).trim();
    const producto = leerProducto(row).trim();
    const clave = `${almcod}|${codigoSismed || producto}`;

    let fila = porClave.get(clave);
    if (!fila) {
      fila = {
        id: clave,
        almcod,
        codigoSismed,
        codigoSiga: leerSiga(row).trim(),
        producto,
        total: 0,
        lotes: [],
      };
      porClave.set(clave, fila);
    }

    const saldo = parseStockAmount(readStockField(row, "Saldo", "SALDO"));
    fila.total += saldo;
    fila.lotes.push({
      lote: readStockField(row, "Lote", "LOTE").trim(),
      vencimiento: readStockField(row, "Fec_Vencim", "VENCIMIENTO", "FEC_VENCIM").trim(),
      saldo,
      tipoSuministro: readStockField(row, "DESC_TIPSUM", "TIPO_SUMINISTRO", "TIPSUM").trim(),
      fuenteFinanciamiento: readStockField(row, "DESC_FFINAN", "FF", "FFINAN").trim(),
      registroSanitario: readStockField(row, "Reg_Sanitario", "REG_SANITARIO").trim(),
      precio: readStockField(row, "Precio_Det", "PRECIO_COMPRA").trim(),
      sourceId: String(row.sourceId || ""),
    });
  }

  const alFinal = (valor: string) => (valor ? valor : "9999-99-99");
  for (const fila of porClave.values()) {
    fila.lotes.sort((a, b) =>
      ordenarPorVencimiento(alFinal(a.vencimiento), alFinal(b.vencimiento)),
    );
  }

  return Array.from(porClave.values()).sort(
    (a, b) => b.total - a.total || a.producto.localeCompare(b.producto),
  );
};

/** Filas consolidadas que responden a un texto libre. */
export const searchNetworkStock = (
  rows: any[] | null | undefined,
  term: string,
): StockNetworkRow[] => {
  if (!normalizeStockText(term)) return [];
  return consolidar(rows, (row) => stockRowMatches(row, term));
};

/**
 * Filas consolidadas de **un** producto, el que se eligió en la lista de sugerencias.
 *
 * Es la consulta normal del buscador: se escribe para encontrar el producto y se consulta
 * una sola vez, cuando ya se sabe cuál es. Recorrer las filas por cada tecla era lo que
 * trababa el campo.
 */
export const searchNetworkStockByProduct = (
  rows: any[] | null | undefined,
  productKey: string,
  match?: StockMatch | null,
): StockNetworkRow[] => {
  const clave = String(productKey || "").trim();
  if (!clave) return [];
  const buscado = match ? compacto(match.value) : "";
  const deLaFila = match?.kind === "rs" ? leerRegistro : leerLote;
  return consolidar(rows, (row) => productKeyOf(row) === clave && (!buscado || compacto(deLaFila(row)) === buscado));
};

/**
 * Compara dos vencimientos escritos como texto.
 *
 * La hoja los manda en `d/m/aaaa`, así que compararlos como cadenas pone «31/12/2027»
 * antes que «9/1/2026». Se pasan a `aaaammdd` antes de comparar.
 */
const ordenarPorVencimiento = (a: string, b: string): number => {
  const aComparable = (valor: string): string => {
    const partes = valor.split(/[/\-]/).map((parte) => parte.trim());
    if (partes.length !== 3) return valor;
    const [uno, dos, tres] = partes;
    // `aaaa-mm-dd` ya viene ordenable; `d/m/aaaa` hay que darle la vuelta.
    if (uno.length === 4) return `${uno}${dos.padStart(2, "0")}${tres.padStart(2, "0")}`;
    return `${tres}${dos.padStart(2, "0")}${uno.padStart(2, "0")}`;
  };
  return aComparable(a).localeCompare(aComparable(b));
};

/** Un producto de la red, tal como se ofrece en la lista de sugerencias. */
export interface StockProduct {
  /** Su código SISMED, o el nombre cuando la hoja no trae código. */
  key: string;
  codigoSismed: string;
  codigoSiga: string;
  producto: string;
  /** En cuántas farmacias aparece. */
  establecimientos: number;
  /** Saldo sumado en toda la red. */
  total: number;
  /**
   * Texto comparable del producto, calculado **una sola vez**. Es lo que permite sugerir
   * mientras se escribe sin volver a normalizar miles de filas en cada tecla.
   */
  buscable: string;
  /** Sus lotes y registros sanitarios en la red, tal como vienen en la hoja (sin repetir). */
  lotes: string[];
  registros: string[];
  /** Si se eligió por un lote o un registro sanitario, cuál. */
  match?: StockMatch;
}

/**
 * Catálogo de los productos que hay en la red, a partir de las filas descargadas.
 *
 * Se construye una vez por cada carga de stock, no por cada tecla. Un libro de UNGET son
 * decenas de miles de filas pero unos pocos miles de productos distintos, así que sugerir
 * sobre este índice es inmediato mientras que filtrar las filas se notaba en el teclado.
 */
export const buildProductIndex = (rows: any[] | null | undefined): StockProduct[] => {
  const porClave = new Map<string, { producto: StockProduct; farmacias: Set<string>; lotes: Map<string, string>; registros: Map<string, string> }>();

  for (const row of rows || []) {
    if (!row) continue;
    const key = productKeyOf(row);
    if (!key) continue;

    let entrada = porClave.get(key);
    if (!entrada) {
      const codigoSismed = leerSismed(row).trim();
      const codigoSiga = leerSiga(row).trim();
      const producto = leerProducto(row).trim();
      entrada = {
        producto: {
          key,
          codigoSismed,
          codigoSiga,
          producto,
          establecimientos: 0,
          total: 0,
          buscable: normalizeStockText(`${producto} ${codigoSismed} ${codigoSiga}`),
          lotes: [],
          registros: [],
        },
        farmacias: new Set<string>(),
        lotes: new Map<string, string>(),
        registros: new Map<string, string>(),
      };
      porClave.set(key, entrada);
    }

    entrada.producto.total += parseStockAmount(readStockField(row, "Saldo", "SALDO"));
    const almcod = readStockField(row, "ALMCOD", "ALM_COD", "ALM COD").trim().toUpperCase();
    if (almcod) entrada.farmacias.add(almcod);
    const lote = leerLote(row).trim();
    if (lote && !entrada.lotes.has(compacto(lote))) entrada.lotes.set(compacto(lote), lote);
    const registro = leerRegistro(row).trim();
    if (registro && !entrada.registros.has(compacto(registro))) entrada.registros.set(compacto(registro), registro);
  }

  return Array.from(porClave.values())
    .map(({ producto, farmacias, lotes, registros }) => ({
      ...producto,
      establecimientos: farmacias.size,
      lotes: Array.from(lotes.values()),
      registros: Array.from(registros.values()),
    }))
    .sort((a, b) => a.producto.localeCompare(b.producto));
};

/**
 * Qué tan bien responde un producto a lo escrito.
 *
 * Un código escrito entero manda sobre todo lo demás, y un nombre que empieza por lo
 * escrito sobre uno que solo lo contiene: quien escribe «PARACETAMOL» no quiere ver
 * primero «SUERO … CON PARACETAMOL».
 */
const puntuacion = (producto: StockProduct, buscado: string): number => {
  const sismed = normalizeStockText(producto.codigoSismed);
  const siga = normalizeStockText(producto.codigoSiga);
  if (sismed === buscado || siga === buscado) return 3;
  if (sismed.startsWith(buscado) || siga.startsWith(buscado)) return 2;
  if (normalizeStockText(producto.producto).startsWith(buscado)) return 1;
  return 0;
};

/**
 * Productos que se ofrecen mientras se escribe.
 *
 * Con varias palabras tienen que estar todas, igual que en la búsqueda: quien escribe
 * «paracetamol 500» no quiere todos los paracetamoles.
 */
export const suggestProducts = (
  index: StockProduct[] | null | undefined,
  term: string,
  limite = 8,
): StockProduct[] => {
  const buscado = normalizeStockText(term);
  if (!buscado) return [];
  const palabras = buscado.split(" ").filter(Boolean);

  return (index || [])
    .filter((producto) => palabras.every((palabra) => producto.buscable.includes(palabra)))
    .sort(
      (a, b) =>
        puntuacion(b, buscado) - puntuacion(a, buscado) ||
        b.total - a.total ||
        a.producto.localeCompare(b.producto),
    )
    .slice(0, Math.max(0, limite));
};

/**
 * El producto cuyo código es **exactamente** lo escrito.
 *
 * Es el otro camino a los resultados: quien pega o termina de escribir un código completo
 * no tiene por qué bajar a la lista a elegir lo único que hay. Si dos productos
 * respondieran al mismo código no se elige ninguno: se sigue ofreciendo la lista.
 */
export const exactProductMatch = (
  index: StockProduct[] | null | undefined,
  term: string,
): StockProduct | null => {
  const buscado = normalizeStockText(term);
  if (!buscado) return null;
  const coinciden = (index || []).filter(
    (producto) =>
      normalizeStockText(producto.codigoSismed) === buscado ||
      normalizeStockText(producto.codigoSiga) === buscado,
  );
  if (coinciden.length === 1) return coinciden[0];
  if (coinciden.length > 1) return null;
  // Un lote o un registro sanitario escrito entero, de un solo producto, también se abre solo.
  const exacto = suggestLotsAndRegistries(index, term, 3).filter((p) => p.match && compacto(p.match.value) === compacto(term));
  return exacto.length === 1 ? exacto[0] : null;
};

/**
 * Lotes y registros sanitarios que se ofrecen mientras se escribe (2026-12-22, pedido del
 * usuario): cada sugerencia es un producto con el lote o el registro que coincide. Desde
 * `LOT_SEARCH_MIN` caracteres; primero lo que es igual a lo escrito, luego lo que empieza por
 * ello y al final lo que solo lo contiene.
 */
export const suggestLotsAndRegistries = (
  index: StockProduct[] | null | undefined,
  term: string,
  limite = 5,
): StockProduct[] => {
  const buscado = compacto(term);
  if (buscado.length < LOT_SEARCH_MIN) return [];
  const encontrados: Array<{ producto: StockProduct; rango: number }> = [];
  const rango = (valor: string) => {
    const v = compacto(valor);
    return v === buscado ? 0 : v.startsWith(buscado) ? 1 : v.includes(buscado) ? 2 : -1;
  };
  for (const producto of index || []) {
    for (const lote of producto.lotes || []) {
      const r = rango(lote);
      if (r >= 0) encontrados.push({ producto: { ...producto, match: { kind: "lote", value: lote } }, rango: r });
    }
    for (const registro of producto.registros || []) {
      const r = rango(registro);
      if (r >= 0) encontrados.push({ producto: { ...producto, match: { kind: "rs", value: registro } }, rango: r });
    }
  }
  return encontrados
    .sort((a, b) => a.rango - b.rango || b.producto.total - a.producto.total || a.producto.producto.localeCompare(b.producto.producto))
    .slice(0, Math.max(0, limite))
    .map((e) => e.producto);
};

/** «Lote 837250110» o «R.S. EE04655», para mostrar junto al producto. */
export const matchLabel = (match?: StockMatch | null): string =>
  !match ? "" : match.kind === "lote" ? `Lote ${match.value}` : `R.S. ${match.value}`;

/** Cuántos establecimientos distintos aparecen en un resultado. */
export const countPharmaciesInResults = (rows: StockNetworkRow[] | null | undefined): number =>
  new Set((rows || []).map((fila) => fila.almcod).filter(Boolean)).size;

/** Qué es lo que se escribió, según dónde coincidió en los resultados. */
export type QueryKind = "lote" | "rs" | "sismed" | "siga" | "nombre";

export const QUERY_KIND_LABEL: Record<QueryKind, string> = {
  lote: "Lote",
  rs: "Registro sanitario",
  sismed: "Código SISMED",
  siga: "Código SIGA",
  nombre: "Nombre del medicamento",
};

/**
 * Identifica lo buscado con Intro, sin elegir de la lista (2026-12-22, pedido del usuario:
 * «el sistema tiene que decir si es un código SISMED, lote, registro sanitario…»): primero lo que
 * coincide entero (código SISMED, código SIGA, lote, registro sanitario), luego lo que lo
 * contiene, y si nada de eso, el nombre. Devuelve también los medicamentos encontrados.
 */
export const identifyQuery = (
  results: StockNetworkRow[] | null | undefined,
  term: string,
): { kind: QueryKind; products: string[] } => {
  const q = compacto(term);
  const filas = results || [];
  const products = [...new Set(filas.map((r) => r.producto || r.codigoSismed).filter(Boolean))];
  const campos: Array<[QueryKind, (r: StockNetworkRow) => string[]]> = [
    ["sismed", (r) => [r.codigoSismed]],
    ["siga", (r) => [r.codigoSiga]],
    ["lote", (r) => r.lotes.map((l) => l.lote)],
    ["rs", (r) => r.lotes.map((l) => l.registroSanitario)],
  ];
  if (q) {
    for (const exacto of [true, false]) {
      for (const [kind, valores] of campos) {
        if (filas.some((r) => valores(r).some((v) => {
          const c = compacto(v);
          return c && (exacto ? c === q : c.includes(q));
        }))) return { kind, products };
      }
    }
  }
  return { kind: "nombre", products };
};
