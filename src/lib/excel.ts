import { readSheet } from 'read-excel-file/browser';
import writeXlsxFile, { type Cell, type Row } from 'write-excel-file/browser';

const MAX_EXCEL_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Normaliza encabezados de Excel/CSV (sin tildes, mayúsculas, espacios a guión bajo)
 * para mapear columnas tolerando variantes como "Ubicación", "UBICACION" o "ubicacion_id".
 */
export function normalizarEncabezado(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s.-]+/g, '_')
    .replace(/[^A-Z0-9_]/g, '');
}

/**
 * Neutraliza prefijos peligrosos de fórmulas en celdas al exportar plantillas.
 */
function sanitizarValorExportacion(val: string | number): string | number {
  if (typeof val === 'number') return val;
  const s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

/**
 * Genera y descarga una plantilla Excel (.xlsx) real con encabezados formateados
 * y filas de ejemplo listas para completar e importar.
 */
export async function exportarPlantillaExcel(
  fileName: string,
  headers: string[],
  sampleRows: Array<Array<string | number>>,
  sheetName = 'Plantilla'
): Promise<void> {
  const headerRow: Row = headers.map((h) => ({
    value: h,
    fontWeight: 'bold',
    backgroundColor: '#0F172A',
    color: '#FFFFFF',
    align: 'left',
  }));

  const dataRows: Row[] = sampleRows.map((row) =>
    row.map((val): Cell => {
      const safe = sanitizarValorExportacion(val);
      if (typeof safe === 'number') {
        return { value: safe, type: Number };
      }
      return { value: safe, type: String };
    })
  );

  const columns = headers.map((h, colIdx) => {
    const maxDataLen = sampleRows.reduce(
      (max, row) => Math.max(max, String(row[colIdx] ?? '').length),
      h.length
    );
    return { width: Math.min(42, Math.max(14, maxDataLen + 4)) };
  });

  const safeName = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  await writeXlsxFile([headerRow, ...dataRows], {
    sheet: sheetName,
    columns,
  }).toFile(safeName);
}

/**
 * Parsea texto CSV (delimitado por coma o punto y coma) respetando comillas.
 */
function parseCsvText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/)[0] ?? '';
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v !== '')) rows.push(row);
  return rows;
}

/**
 * Lee un archivo .xlsx o .csv y retorna un arreglo de objetos con llaves normalizadas.
 */
export async function leerArchivoExcel(file: File): Promise<Record<string, string>[]> {
  if (file.size > MAX_EXCEL_FILE_BYTES) {
    throw new Error('El archivo supera el límite permitido de 5 MB.');
  }

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  let rawRows: unknown[][];

  if (ext === 'csv' || ext === 'txt') {
    const text = await file.text();
    rawRows = parseCsvText(text);
  } else if (ext === 'xlsx') {
    rawRows = await readSheet(file);
  } else {
    throw new Error('Formato no compatible. Sube un archivo Excel (.xlsx) o CSV (.csv).');
  }

  if (!rawRows || rawRows.length < 2) {
    throw new Error('El archivo no contiene filas de datos debajo de los encabezados.');
  }

  const headers = rawRows[0].map(normalizarEncabezado);
  const result: Record<string, string>[] = [];

  for (let r = 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row || row.every((cell) => cell === null || cell === undefined || String(cell).trim() === '')) {
      continue;
    }
    const obj: Record<string, string> = {};
    headers.forEach((key, idx) => {
      if (!key) return;
      const val = row[idx];
      if (val instanceof Date) {
        const y = val.getFullYear();
        const m = String(val.getMonth() + 1).padStart(2, '0');
        const d = String(val.getDate()).padStart(2, '0');
        obj[key] = `${y}-${m}-${d}`;
      } else {
        obj[key] = val === null || val === undefined ? '' : String(val).trim();
      }
    });
    result.push(obj);
  }

  return result;
}

/**
 * Busca el primer campo no vacío entre varios nombres posibles de columna.
 */
export function leerCampo(row: Record<string, string>, keys: string[]): string {
  for (const k of keys) {
    const norm = normalizarEncabezado(k);
    if (row[norm] !== undefined && row[norm] !== '') {
      return row[norm];
    }
  }
  return '';
}
