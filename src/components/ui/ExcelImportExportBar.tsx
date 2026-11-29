import { useRef, useState, type ChangeEvent } from 'react';
import { FileDown, FileUp } from 'lucide-react';
import { leerArchivoExcel } from '../../lib/excel';

interface ExcelImportExportBarProps {
  onExportTemplate: () => Promise<void> | void;
  onImportRows: (rows: Record<string, string>[]) => void;
  onError: (mensaje: string) => void;
  templateLabel?: string;
  importLabel?: string;
}

export function ExcelImportExportBar({
  onExportTemplate,
  onImportRows,
  onError,
  templateLabel = 'Plantilla Excel',
  importLabel = 'Importar Excel',
}: ExcelImportExportBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [procesando, setProcesando] = useState(false);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcesando(true);
    try {
      const rows = await leerArchivoExcel(file);
      if (rows.length === 0) {
        onError('El archivo no contiene registros válidos para importar.');
        return;
      }
      onImportRows(rows);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'No se pudo leer el archivo Excel.');
    } finally {
      setProcesando(false);
    }
  }

  async function handleExport() {
    try {
      await onExportTemplate();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'No se pudo generar la plantilla Excel.');
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleExport}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors duration-100 hover:bg-slate-50 whitespace-nowrap shrink-0"
      >
        <FileDown className="h-3.5 w-3.5 text-slate-500" />
        <span>{templateLabel}</span>
      </button>

      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.csv"
        onChange={handleFileChange}
        className="hidden"
      />
      <button
        type="button"
        disabled={procesando}
        onClick={() => inputRef.current?.click()}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-100 hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
      >
        <FileUp className="h-3.5 w-3.5" />
        <span>{procesando ? 'Leyendo...' : importLabel}</span>
      </button>
    </div>
  );
}
