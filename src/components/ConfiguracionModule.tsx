import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Lock,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Trash2,
  Unlock,
  UserPlus,
} from 'lucide-react';
import { exportarPlantillaExcel, leerCampo } from '../lib/excel';
import { normalizarUsuarioLogin } from '../lib/firebase';
import type { NuevoUsuarioPayload } from '../services/firebaseWms';
import {
  compararUbicacionesPorNivel,
  construirListaUbicaciones,
  formatearSegmento,
  inferirNivelUbicacion,
  pad2,
} from '../services/wmsStore';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { ExcelImportExportBar } from './ui/ExcelImportExportBar';
import type {
  AlmacenEstado,
  Bodega,
  Cliente,
  NivelUbicacion,
  Producto,
  RolUsuario,
  SesionUsuario,
  SubtabConfig,
  TipoBodega,
  Transporte,
  Ubicacion,
  UnidadMedida,
  UsuarioWMS,
  WmsDatabase,
} from '../types/wms';

interface ConfiguracionModuleProps {
  db: WmsDatabase;
  sesion: SesionUsuario;
  subtab: SubtabConfig;
  onChangeSubtab: (tab: SubtabConfig) => void;
  onSaveProducto: (producto: Producto) => void;
  onImportProductos: (productos: Producto[]) => void;
  onDeleteProducto: (codigo: string) => void;
  onCrearBodega: (bodega: Bodega, ubicaciones: Ubicacion[]) => void;
  onDeleteBodega: (codigo: string) => void;
  onAgregarUbicacion: (ubicacion: Ubicacion) => void;
  onUpdateUbicacion: (
    ubiId: string,
    patch: { nivel?: NivelUbicacion; bloqueada?: boolean }
  ) => void;
  onImportUbicaciones: (bodegasNuevas: Bodega[], ubicacionesNuevas: Ubicacion[]) => void;
  onDeleteUbicacion: (ubiId: string) => void;
  onAddAlmacenEstado: (estado: AlmacenEstado) => void;
  onAddCliente: (cliente: Cliente) => void;
  onDeleteCliente: (id: string) => void;
  onAddTransporte: (transporte: Transporte) => void;
  onDeleteTransporte: (id: string) => void;
  onCreateUsuario: (payload: NuevoUsuarioPayload) => Promise<boolean>;
  onSaveUsuario: (usuario: UsuarioWMS, isEdit: boolean) => void;
  onToggleUsuario: (id: string) => void;
  onDeleteUsuario: (id: string) => void;
  onNotify: (mensaje: string, tipo?: 'success' | 'error' | 'info') => void;
}

const UMS_VALIDAS: ReadonlySet<UnidadMedida> = new Set(['UND', 'CAJA', 'PAQ', 'KG', 'LT']);

function parseBoolExcel(val: string): boolean {
  const norm = val.trim().toUpperCase();
  return norm === 'SI' || norm === 'SÍ' || norm === 'TRUE' || norm === '1' || norm === 'BLOQUEADA';
}

export function ConfiguracionModule({
  db,
  sesion,
  subtab,
  onChangeSubtab,
  onSaveProducto,
  onImportProductos,
  onDeleteProducto,
  onCrearBodega,
  onDeleteBodega,
  onAgregarUbicacion,
  onUpdateUbicacion,
  onImportUbicaciones,
  onDeleteUbicacion,
  onAddAlmacenEstado,
  onAddCliente,
  onDeleteCliente,
  onAddTransporte,
  onDeleteTransporte,
  onCreateUsuario,
  onSaveUsuario,
  onToggleUsuario,
  onDeleteUsuario,
  onNotify,
}: ConfiguracionModuleProps) {
  const esAdmin = sesion.rol === 'Administrador';

  // Confirm dialog state
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  // --- Estado Productos ---
  const [prodEditId, setProdEditId] = useState('');
  const [prodCodigo, setProdCodigo] = useState('');
  const [prodCodAdic, setProdCodAdic] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [prodUm, setProdUm] = useState<UnidadMedida>('CAJA');
  const [prodBarra, setProdBarra] = useState('');
  const [prodFamilia, setProdFamilia] = useState('');
  const [huAlto, setHuAlto] = useState('0');
  const [huAncho, setHuAncho] = useState('0');
  const [huLargo, setHuLargo] = useState('0');
  const [huPeso, setHuPeso] = useState('0');
  const [huM3Input, setHuM3Input] = useState('0');
  const [hcUnd, setHcUnd] = useState('12');
  const [hcAlto, setHcAlto] = useState('0');
  const [hcAncho, setHcAncho] = useState('0');
  const [hcLargo, setHcLargo] = useState('0');
  const [hcPeso, setHcPeso] = useState('0');
  const [hcM3Input, setHcM3Input] = useState('0');

  function recalcularHuellaUnidad(alto: string, ancho: string, largo: string) {
    const calc =
      ((parseFloat(alto) || 0) * (parseFloat(ancho) || 0) * (parseFloat(largo) || 0)) / 1_000_000;
    setHuM3Input(calc > 0 ? calc.toFixed(6) : '0');
  }

  function recalcularHuellaCaja(alto: string, ancho: string, largo: string) {
    const calc =
      ((parseFloat(alto) || 0) * (parseFloat(ancho) || 0) * (parseFloat(largo) || 0)) / 1_000_000;
    setHcM3Input(calc > 0 ? calc.toFixed(6) : '0');
  }

  function limpiarFormProducto() {
    setProdEditId('');
    setProdCodigo('');
    setProdCodAdic('');
    setProdDesc('');
    setProdUm('CAJA');
    setProdBarra('');
    setProdFamilia('');
    setHuAlto('0');
    setHuAncho('0');
    setHuLargo('0');
    setHuPeso('0');
    setHuM3Input('0');
    setHcUnd('12');
    setHcAlto('0');
    setHcAncho('0');
    setHcLargo('0');
    setHcPeso('0');
    setHcM3Input('0');
  }

  function cargarProductoParaEditar(p: Producto) {
    setProdEditId(p.id);
    setProdCodigo(p.codigo);
    setProdCodAdic(p.cod_adic);
    setProdDesc(p.descripcion);
    setProdUm(p.um);
    setProdBarra(p.barra);
    setProdFamilia(p.familia);
    setHuAlto(String(p.huella_unidad.alto));
    setHuAncho(String(p.huella_unidad.ancho));
    setHuLargo(String(p.huella_unidad.largo));
    setHuPeso(String(p.huella_unidad.peso));
    setHuM3Input(String(p.huella_unidad.m3));
    setHcUnd(String(p.huella_caja.und));
    setHcAlto(String(p.huella_caja.alto));
    setHcAncho(String(p.huella_caja.ancho));
    setHcLargo(String(p.huella_caja.largo));
    setHcPeso(String(p.huella_caja.peso));
    setHcM3Input(String(p.huella_caja.m3));
  }

  // --- Estado Bodegas y Ubicaciones ---
  const [bodCodigo, setBodCodigo] = useState('');
  const [bodNombre, setBodNombre] = useState('');
  const [bodTipo, setBodTipo] = useState<TipoBodega>('RACKS');
  const [bodEje1, setBodEje1] = useState('2');
  const [bodEje2, setBodEje2] = useState('3');
  const [bodAltura, setBodAltura] = useState('3');
  const [bodNivelesBajos, setBodNivelesBajos] = useState('1');
  const [bodNivelPiso, setBodNivelPiso] = useState<NivelUbicacion>('BAJO');
  const [bodBloqueadasInit, setBodBloqueadasInit] = useState<'false' | 'true'>('false');

  const [filBodUbi, setFilBodUbi] = useState('TODAS');
  const [filNivelUbi, setFilNivelUbi] = useState<'TODOS' | 'BAJO' | 'ALTO' | 'BLOQUEADAS'>('TODOS');

  const [dirBod, setDirBod] = useState(db.bodegas[0]?.codigo ?? '');
  const [dirEje1, setDirEje1] = useState('');
  const [dirEje2, setDirEje2] = useState('');
  const [dirAltura, setDirAltura] = useState('');
  const [dirNivel, setDirNivel] = useState<NivelUbicacion>('BAJO');
  const [dirBloqueada, setDirBloqueada] = useState<'false' | 'true'>('false');

  // --- Estado Almacén (Estados) ---
  const [almCod, setAlmCod] = useState('');
  const [almNom, setAlmNom] = useState('');
  const [almDesp, setAlmDesp] = useState('true');

  // --- Estado Clientes ---
  const [cliRuc, setCliRuc] = useState('');
  const [cliNom, setCliNom] = useState('');

  // --- Estado Transporte ---
  const [traPlaca, setTraPlaca] = useState('');
  const [traTipo, setTraTipo] = useState('');

  // --- Estado Usuarios ---
  const [usrEditId, setUsrEditId] = useState('');
  const [usrNombre, setUsrNombre] = useState('');
  const [usrLogin, setUsrLogin] = useState('');
  const [usrPassword, setUsrPassword] = useState('');
  const [mostrarUsrPass, setMostrarUsrPass] = useState(false);
  const [usrRol, setUsrRol] = useState<RolUsuario>('Operador');
  const [creandoUsuario, setCreandoUsuario] = useState(false);
  const [credencialesRecientes, setCredencialesRecientes] = useState<{
    nombre: string;
    usuario: string;
    password: string;
    rol: RolUsuario;
  } | null>(null);
  const [copiadoCred, setCopiadoCred] = useState(false);

  const bodegaDirectaObj = db.bodegas.find((b) => b.codigo === dirBod) ?? db.bodegas[0] ?? null;

  function handleGuardarProducto(e: FormEvent) {
    e.preventDefault();
    const codigo = prodCodigo.trim().toUpperCase();
    if (!codigo || !prodDesc.trim()) return;
    if (!prodEditId && db.productos.some((p) => p.codigo === codigo)) {
      onNotify(`Ya existe un SKU con el código "${codigo}".`, 'error');
      return;
    }

    onSaveProducto({
      id: prodEditId || `p-${Date.now()}`,
      codigo,
      cod_adic: prodCodAdic.trim(),
      descripcion: prodDesc.trim(),
      um: prodUm,
      barra: prodBarra.trim(),
      familia: prodFamilia.trim(),
      huella_unidad: {
        alto: parseFloat(huAlto) || 0,
        ancho: parseFloat(huAncho) || 0,
        largo: parseFloat(huLargo) || 0,
        peso: parseFloat(huPeso) || 0,
        m3: Number((parseFloat(huM3Input) || 0).toFixed(6)),
      },
      huella_caja: {
        alto: parseFloat(hcAlto) || 0,
        ancho: parseFloat(hcAncho) || 0,
        largo: parseFloat(hcLargo) || 0,
        peso: parseFloat(hcPeso) || 0,
        m3: Number((parseFloat(hcM3Input) || 0).toFixed(6)),
        und: parseInt(hcUnd, 10) || 1,
      },
    });

    limpiarFormProducto();
  }

  async function handleExportarPlantillaProductos() {
    await exportarPlantillaExcel(
      'plantilla-maestro-productos.xlsx',
      [
        'CODIGO',
        'COD_ADIC',
        'DESCRIPCION',
        'UM',
        'BARRA',
        'FAMILIA',
        'VOL_UNIDAD_M3',
        'PESO_UNIDAD_KG',
        'VOL_CAJA_M3',
        'PESO_CAJA_KG',
        'UND_CAJA',
      ],
      [
        ['SKU-010', 'AD-010', 'Agua Mineral 625ml Pack x12', 'CAJA', '7750000010011', 'Bebidas', 0.008, 0.65, 0.1, 7.8, 12],
        ['SKU-011', 'AD-011', 'Aceite Vegetal 1L Caja x12', 'CAJA', '7750000010028', 'Abarrotes', 0.009, 0.95, 0.12, 11.4, 12],
      ],
      'Productos'
    );
    onNotify('Plantilla Excel de maestro de productos descargada.', 'info');
  }

  function handleImportarProductosExcel(rows: Record<string, string>[]) {
    const porCodigo = new Map<string, Producto>();
    let omitidos = 0;

    rows.forEach((row, idx) => {
      const codigo = leerCampo(row, ['CODIGO', 'SKU', 'COD_SKU']).toUpperCase();
      const descripcion = leerCampo(row, ['DESCRIPCION', 'NOMBRE', 'PRODUCTO']);
      if (!codigo || !descripcion) {
        omitidos++;
        return;
      }

      const codAdic = leerCampo(row, ['COD_ADIC', 'CODIGO_ADICIONAL', 'REFERENCIA']);
      const umRaw = leerCampo(row, ['UM', 'UNIDAD_MEDIDA']).toUpperCase() as UnidadMedida;
      const um: UnidadMedida = UMS_VALIDAS.has(umRaw) ? umRaw : 'CAJA';
      const barra = leerCampo(row, ['BARRA', 'COD_BARRA', 'EAN']);
      const familia = leerCampo(row, ['FAMILIA', 'CATEGORIA']);

      const volUnd = Math.max(0, parseFloat(leerCampo(row, ['VOL_UNIDAD_M3', 'VOLUMEN_UNIDAD', 'M3_UNIDAD']).replace(',', '.')) || 0);
      const pesoUnd = Math.max(0, parseFloat(leerCampo(row, ['PESO_UNIDAD_KG', 'PESO_UNIDAD']).replace(',', '.')) || 0);
      const volCaja = Math.max(0, parseFloat(leerCampo(row, ['VOL_CAJA_M3', 'VOLUMEN_CAJA', 'M3_CAJA', 'VOLUMEN']).replace(',', '.')) || 0);
      const pesoCaja = Math.max(0, parseFloat(leerCampo(row, ['PESO_CAJA_KG', 'PESO_CAJA']).replace(',', '.')) || 0);
      const undCaja = Math.max(1, parseInt(leerCampo(row, ['UND_CAJA', 'UNIDADES_CAJA']), 10) || 12);

      const existente = db.productos.find((p) => p.codigo === codigo);
      porCodigo.set(codigo, {
        id: existente?.id ?? `p-${Date.now()}-${idx}`,
        codigo,
        cod_adic: codAdic,
        descripcion,
        um,
        barra,
        familia,
        huella_unidad: {
          alto: existente?.huella_unidad.alto ?? 0,
          ancho: existente?.huella_unidad.ancho ?? 0,
          largo: existente?.huella_unidad.largo ?? 0,
          peso: pesoUnd,
          m3: Number(volUnd.toFixed(6)),
        },
        huella_caja: {
          alto: existente?.huella_caja.alto ?? 0,
          ancho: existente?.huella_caja.ancho ?? 0,
          largo: existente?.huella_caja.largo ?? 0,
          peso: pesoCaja,
          m3: Number((volCaja > 0 ? volCaja : volUnd).toFixed(6)),
          und: undCaja,
        },
      });
    });

    const lista = Array.from(porCodigo.values());
    if (lista.length === 0) {
      onNotify('No se encontraron productos válidos (requiere CODIGO y DESCRIPCION).', 'error');
      return;
    }
    onImportProductos(lista);
    if (omitidos > 0) {
      onNotify(`${lista.length} SKUs importados (${omitidos} filas incompletas omitidas).`, 'info');
    }
  }

  function handleCrearBodega(e: FormEvent) {
    e.preventDefault();
    const codigo = bodCodigo.trim().toUpperCase();
    const nombre = bodNombre.trim();
    const e1 = Math.max(1, parseInt(bodEje1, 10) || 1);
    const e2 = Math.max(1, parseInt(bodEje2, 10) || 1);
    const alt = bodTipo === 'RACKS' ? Math.max(1, parseInt(bodAltura, 10) || 1) : 0;
    const nivelesBajos = Math.max(0, Math.min(alt, parseInt(bodNivelesBajos, 10) || 0));
    const bloqueadaInit = bodBloqueadasInit === 'true';

    if (db.bodegas.some((b) => b.codigo === codigo)) {
      onNotify(`La bodega "${codigo}" ya existe.`, 'error');
      return;
    }

    const nuevas = construirListaUbicaciones(
      codigo,
      bodTipo,
      e1,
      e2,
      alt,
      nivelesBajos,
      bodNivelPiso
    ).map((u) => ({ ...u, bloqueada: bloqueadaInit }));

    onCrearBodega({ codigo, nombre, tipo: bodTipo, eje1: e1, eje2: e2, altura: alt }, nuevas);
    setBodCodigo('');
    setBodNombre('');
  }

  function handleAgregarUbiDirecta(e: FormEvent) {
    e.preventDefault();
    if (!bodegaDirectaObj) {
      onNotify('Primero crea una bodega.', 'error');
      return;
    }
    const e1 = formatearSegmento(dirEje1);
    const e2 = formatearSegmento(dirEje2);
    const alt = bodegaDirectaObj.tipo === 'RACKS' ? formatearSegmento(dirAltura) : null;
    if (!e1 || !e2 || (bodegaDirectaObj.tipo === 'RACKS' && !alt)) {
      onNotify('Completa todos los segmentos del código de ubicación.', 'error');
      return;
    }
    const id =
      bodegaDirectaObj.tipo === 'PISO'
        ? `${bodegaDirectaObj.codigo}-${e1}-${e2}`
        : `${bodegaDirectaObj.codigo}-${e1}-${e2}-${alt}`;
    if (db.ubicaciones.some((u) => u.id === id)) {
      onNotify(`La ubicación "${id}" ya existe.`, 'error');
      return;
    }

    onAgregarUbicacion({
      id,
      bodega: bodegaDirectaObj.codigo,
      tipo: bodegaDirectaObj.tipo,
      eje1: e1,
      eje2: e2,
      altura: alt,
      nivel: dirNivel,
      bloqueada: dirBloqueada === 'true',
      movimientos: 0,
    });
    setDirEje1('');
    setDirEje2('');
    setDirAltura('');
  }

  async function handleExportarPlantillaUbicaciones() {
    const bodEjemplo = db.bodegas[0]?.codigo ?? 'B01';
    await exportarPlantillaExcel(
      'plantilla-maestro-ubicaciones.xlsx',
      ['BODEGA', 'TIPO', 'EJE1', 'EJE2', 'ALTURA', 'NIVEL', 'BLOQUEADA'],
      [
        [bodEjemplo, 'RACKS', '01', '01', '01', 'BAJO', 'NO'],
        [bodEjemplo, 'RACKS', '01', '01', '02', 'ALTO', 'NO'],
        [bodEjemplo, 'RACKS', '01', '01', '03', 'ALTO', 'SI'],
        ['B02', 'PISO', '01', '01', '', 'BAJO', 'NO'],
      ],
      'Ubicaciones'
    );
    onNotify('Plantilla Excel de maestro de ubicaciones descargada.', 'info');
  }

  function handleImportarUbicacionesExcel(rows: Record<string, string>[]) {
    const bodExistentes = new Map(db.bodegas.map((b) => [b.codigo.toUpperCase(), b]));
    const bodNuevasMap = new Map<string, Bodega>();
    const ubisMap = new Map<string, Ubicacion>();
    let omitidas = 0;

    rows.forEach((row) => {
      let bodCod = leerCampo(row, ['BODEGA', 'COD_BODEGA', 'ZONA']).toUpperCase();
      let tipoRaw = leerCampo(row, ['TIPO', 'FORMATO']).toUpperCase();
      let e1 = formatearSegmento(leerCampo(row, ['EJE1', 'RACK', 'PASILLO']));
      let e2 = formatearSegmento(leerCampo(row, ['EJE2', 'UBICACION', 'POSICION', 'COLUMNA']));
      let altRaw = leerCampo(row, ['ALTURA', 'NIVEL_ALTURA', 'PISO']);
      const codigoCompleto = leerCampo(row, ['CODIGO', 'UBICACION_ID', 'ID']).toUpperCase();

      // Permite también importar por columna CODIGO tipo B01-01-02-01
      if ((!bodCod || !e1 || !e2) && codigoCompleto.includes('-')) {
        const parts = codigoCompleto.split('-').map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 3) {
          bodCod = bodCod || parts[0];
          e1 = e1 || formatearSegmento(parts[1]);
          e2 = e2 || formatearSegmento(parts[2]);
          if (parts.length >= 4 && !altRaw) {
            altRaw = parts[3];
          }
        }
      }

      if (!bodCod || !e1 || !e2) {
        omitidas++;
        return;
      }

      const bodRef = bodExistentes.get(bodCod) ?? bodNuevasMap.get(bodCod);
      const tipo: TipoBodega =
        tipoRaw === 'PISO'
          ? 'PISO'
          : tipoRaw === 'RACKS' || tipoRaw === 'RACK'
            ? 'RACKS'
            : bodRef?.tipo ?? (altRaw ? 'RACKS' : 'PISO');

      const alt = tipo === 'RACKS' ? formatearSegmento(altRaw || '01') : null;
      const id = tipo === 'PISO' ? `${bodCod}-${e1}-${e2}` : `${bodCod}-${e1}-${e2}-${alt}`;

      const nivelRaw = leerCampo(row, ['NIVEL', 'TIPO_NIVEL', 'ALTURA_NIVEL']).toUpperCase();
      const nivel: NivelUbicacion =
        nivelRaw === 'BAJO' || nivelRaw === 'ALTO'
          ? nivelRaw
          : inferirNivelUbicacion({ tipo, altura: alt });

      const bloqueada = parseBoolExcel(leerCampo(row, ['BLOQUEADA', 'BLOQUEO', 'ESTADO']));

      if (!bodExistentes.has(bodCod) && !bodNuevasMap.has(bodCod)) {
        bodNuevasMap.set(bodCod, {
          codigo: bodCod,
          nombre: `Bodega ${bodCod} (Importada)`,
          tipo,
          eje1: Math.max(1, parseInt(e1, 10) || 1),
          eje2: Math.max(1, parseInt(e2, 10) || 1),
          altura: tipo === 'RACKS' ? Math.max(1, parseInt(alt ?? '1', 10) || 1) : 0,
        });
      }

      const existente = db.ubicaciones.find((u) => u.id === id);
      ubisMap.set(id, {
        id,
        bodega: bodCod,
        tipo,
        eje1: e1,
        eje2: e2,
        altura: alt,
        nivel,
        bloqueada,
        movimientos: existente?.movimientos ?? 0,
      });
    });

    const ubicacionesNuevas = Array.from(ubisMap.values());
    const bodegasNuevas = Array.from(bodNuevasMap.values());

    if (ubicacionesNuevas.length === 0) {
      onNotify(
        'No se encontraron ubicaciones válidas. Usa las columnas BODEGA, TIPO, EJE1, EJE2, ALTURA, NIVEL, BLOQUEADA.',
        'error'
      );
      return;
    }

    onImportUbicaciones(bodegasNuevas, ubicacionesNuevas);
    if (omitidas > 0) {
      onNotify(
        `${ubicacionesNuevas.length} ubicaciones importadas (${omitidas} filas incompletas omitidas).`,
        'info'
      );
    }
  }

  function handleAddEstado(e: FormEvent) {
    e.preventDefault();
    const codigo = almCod.trim().toUpperCase();
    const nombre = almNom.trim();
    if (
      db.almacenes.some(
        (a) => a.codigo === codigo || a.nombre.toLowerCase() === nombre.toLowerCase()
      )
    ) {
      onNotify('Ya existe un estado con ese código o nombre.', 'error');
      return;
    }
    onAddAlmacenEstado({
      id: `est-${Date.now()}`,
      codigo,
      nombre,
      permite_despacho: almDesp === 'true',
    });
    setAlmCod('');
    setAlmNom('');
  }

  function handleAddCliente(e: FormEvent) {
    e.preventDefault();
    if (!cliNom.trim()) return;
    onAddCliente({
      id: `cli-${Date.now()}`,
      ruc: cliRuc.trim(),
      nombre: cliNom.trim(),
    });
    setCliRuc('');
    setCliNom('');
  }

  function handleAddTransporte(e: FormEvent) {
    e.preventDefault();
    const placa = traPlaca.trim().toUpperCase();
    if (db.transportes.some((t) => t.placa === placa)) {
      onNotify(`La unidad con placa "${placa}" ya existe.`, 'error');
      return;
    }
    onAddTransporte({
      id: `tra-${Date.now()}`,
      placa,
      tipo: traTipo.trim(),
    });
    setTraPlaca('');
    setTraTipo('');
  }

  function generarPasswordSugerida() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = new Uint32Array(10);
    crypto.getRandomValues(bytes);
    let pass = 'Wms-';
    for (let i = 0; i < 6; i++) {
      pass += chars[bytes[i] % chars.length];
    }
    setUsrPassword(pass);
    setMostrarUsrPass(true);
  }

  async function handleCopiarCredenciales() {
    if (!credencialesRecientes) return;
    const texto = `Acceso WMS Cloud Corporativo\nNombre: ${credencialesRecientes.nombre}\nUsuario: ${credencialesRecientes.usuario}\nContraseña: ${credencialesRecientes.password}\nRol: ${credencialesRecientes.rol}`;
    try {
      await navigator.clipboard.writeText(texto);
      setCopiadoCred(true);
      setTimeout(() => setCopiadoCred(false), 2500);
    } catch {
      onNotify('No se pudo copiar automáticamente; copia los datos manualmente.', 'info');
    }
  }

  async function handleGuardarUsuario(e: FormEvent) {
    e.preventDefault();
    if (!esAdmin) {
      onNotify('Solo los Administradores pueden gestionar usuarios.', 'error');
      return;
    }

    const nombre = usrNombre.trim();
    const usuario = normalizarUsuarioLogin(usrLogin);
    if (!nombre || !usuario) {
      onNotify('Ingresa un nombre completo y un usuario válido (sin espacios).', 'error');
      return;
    }

    if (db.usuarios.some((u) => u.usuario.toLowerCase() === usuario && u.id !== usrEditId)) {
      onNotify(`El usuario "${usuario}" ya está registrado.`, 'error');
      return;
    }

    if (!usrEditId) {
      if (usrPassword.length < 6) {
        onNotify('La contraseña inicial debe tener al menos 6 caracteres.', 'error');
        return;
      }
      setCreandoUsuario(true);
      const ok = await onCreateUsuario({
        nombre,
        usuario,
        password: usrPassword,
        rol: usrRol,
      });
      setCreandoUsuario(false);
      if (ok) {
        setCredencialesRecientes({
          nombre,
          usuario,
          password: usrPassword,
          rol: usrRol,
        });
        setCopiadoCred(false);
        setUsrNombre('');
        setUsrLogin('');
        setUsrPassword('');
        setMostrarUsrPass(false);
        setUsrRol('Operador');
      }
      return;
    }

    const existente = db.usuarios.find((u) => u.id === usrEditId);
    if (!existente) return;

    onSaveUsuario(
      {
        id: existente.id,
        nombre,
        usuario,
        rol: usrRol,
        activo: existente.activo,
      },
      true
    );

    setUsrEditId('');
    setUsrNombre('');
    setUsrLogin('');
    setUsrPassword('');
    setUsrRol('Operador');
  }

  const tabs: Array<{ id: SubtabConfig; label: string }> = [
    { id: 'productos', label: 'Productos (Huella)' },
    { id: 'ubicaciones', label: 'Ubicaciones y Bodegas' },
    { id: 'almacen', label: 'Estados de Almacén' },
    { id: 'clientes', label: 'Clientes' },
    { id: 'transportes', label: 'Transporte' },
    { id: 'usuarios', label: 'Usuarios' },
  ];

  const ubisFiltradas = useMemo(() => {
    return [...db.ubicaciones]
      .filter((u) => filBodUbi === 'TODAS' || u.bodega === filBodUbi)
      .filter((u) => {
        if (filNivelUbi === 'TODOS') return true;
        if (filNivelUbi === 'BLOQUEADAS') return Boolean(u.bloqueada);
        return inferirNivelUbicacion(u) === filNivelUbi;
      })
      .sort(compararUbicacionesPorNivel);
  }, [db.ubicaciones, filBodUbi, filNivelUbi]);

  const previewBodCod = bodCodigo.trim().toUpperCase() || 'B03';
  const prevE1 = Math.max(1, parseInt(bodEje1, 10) || 1);
  const prevE2 = Math.max(1, parseInt(bodEje2, 10) || 1);
  const prevAlt = Math.max(1, parseInt(bodAltura, 10) || 1);
  const prevTotal = bodTipo === 'PISO' ? prevE1 * prevE2 : prevE1 * prevE2 * prevAlt;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Configuración y Maestros del Almacén
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Administra catálogo de SKUs, ubicaciones (Nivel Bajo/Alto y bloqueo), clientes unificados, transporte y usuarios en tiempo real.
          </p>
        </div>
        <a
          href="./WMS-Cloud-Corporativo.html"
          download="WMS-Cloud-Corporativo.html"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors duration-100 hover:bg-slate-50 whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5 text-sky-700" />
          <span>Descargar HTML único</span>
        </a>
      </div>

      {/* Pestañas de Configuración */}
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 pb-px">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeSubtab(t.id)}
            className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors duration-100 whitespace-nowrap ${
              subtab === t.id
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ==================== PRODUCTOS ==================== */}
      {subtab === 'productos' && (
        <div className="space-y-6">
          <form
            onSubmit={handleGuardarProducto}
            className="space-y-5 rounded-xl border border-slate-200 bg-white p-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h2 className="font-display text-sm font-bold text-slate-900">
                {prodEditId ? `1. Editando SKU: ${prodCodigo}` : '1. Registro de Producto (SKU)'}
              </h2>
              {prodEditId && (
                <button
                  type="button"
                  onClick={limpiarFormProducto}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900"
                >
                  Cancelar edición
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Código *</label>
                <input
                  required
                  disabled={Boolean(prodEditId)}
                  value={prodCodigo}
                  onChange={(e) => setProdCodigo(e.target.value)}
                  placeholder="Ej: SKU-005"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase outline-none focus:border-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Cód. Adic.</label>
                <input
                  value={prodCodAdic}
                  onChange={(e) => setProdCodAdic(e.target.value)}
                  placeholder="Ej: AD-500"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Descripción *
                </label>
                <input
                  required
                  value={prodDesc}
                  onChange={(e) => setProdDesc(e.target.value)}
                  placeholder="Nombre del producto"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">UM Base *</label>
                <select
                  value={prodUm}
                  onChange={(e) => setProdUm(e.target.value as UnidadMedida)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900"
                >
                  <option value="UND">UND — Unidad</option>
                  <option value="CAJA">CAJA — Caja</option>
                  <option value="PAQ">PAQ — Paquete</option>
                  <option value="KG">KG — Kilogramo</option>
                  <option value="LT">LT — Litro</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Cód. de Barra
                </label>
                <input
                  value={prodBarra}
                  onChange={(e) => setProdBarra(e.target.value)}
                  placeholder="EAN-13"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Familia</label>
                <input
                  value={prodFamilia}
                  onChange={(e) => setProdFamilia(e.target.value)}
                  placeholder="Ej: Bebidas / Abarrotes"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div className="border-b border-slate-100 pt-2 pb-2.5">
              <h2 className="font-display text-sm font-bold text-slate-900">
                2. Huella Logística y Volumen (cm o ingreso directo en m³)
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Puedes ingresar Alto × Ancho × Largo (en cm) para calcular el volumen automáticamente o escribir directamente el volumen en m³ (ej: 0.1).
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                  <span>Huella Unidad</span>
                  <span className="font-mono text-sky-700">
                    {(parseFloat(huM3Input) || 0).toFixed(4)} m³
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">Alto (cm)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={huAlto}
                      onChange={(e) => {
                        setHuAlto(e.target.value);
                        recalcularHuellaUnidad(e.target.value, huAncho, huLargo);
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">Ancho (cm)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={huAncho}
                      onChange={(e) => {
                        setHuAncho(e.target.value);
                        recalcularHuellaUnidad(huAlto, e.target.value, huLargo);
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">Largo (cm)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={huLargo}
                      onChange={(e) => {
                        setHuLargo(e.target.value);
                        recalcularHuellaUnidad(huAlto, huAncho, e.target.value);
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">Peso (kg)</label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={huPeso}
                      onChange={(e) => setHuPeso(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-sky-700">Volumen (m³)</label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0"
                      value={huM3Input}
                      onChange={(e) => setHuM3Input(e.target.value)}
                      placeholder="0.1"
                      className="mt-1 w-full rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 font-mono text-xs font-semibold text-sky-900"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                  <div className="flex items-center gap-2">
                    <span>Huella Caja</span>
                    <span className="text-slate-400">·</span>
                    <label className="flex items-center gap-1.5 font-normal text-slate-600">
                      <span>Und/Caja:</span>
                      <input
                        type="number"
                        min="1"
                        value={hcUnd}
                        onChange={(e) => setHcUnd(e.target.value)}
                        className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center font-mono text-xs font-semibold"
                      />
                    </label>
                  </div>
                  <span className="font-mono text-emerald-700">
                    {(parseFloat(hcM3Input) || 0).toFixed(4)} m³
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">Alto (cm)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={hcAlto}
                      onChange={(e) => {
                        setHcAlto(e.target.value);
                        recalcularHuellaCaja(e.target.value, hcAncho, hcLargo);
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">Ancho (cm)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={hcAncho}
                      onChange={(e) => {
                        setHcAncho(e.target.value);
                        recalcularHuellaCaja(hcAlto, e.target.value, hcLargo);
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">Largo (cm)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={hcLargo}
                      onChange={(e) => {
                        setHcLargo(e.target.value);
                        recalcularHuellaCaja(hcAlto, hcAncho, e.target.value);
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-slate-500">Peso (kg)</label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={hcPeso}
                      onChange={(e) => setHcPeso(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-emerald-700">
                      Volumen (m³)
                    </label>
                    <input
                      type="number"
                      step="0.0001"
                      min="0"
                      value={hcM3Input}
                      onChange={(e) => setHcM3Input(e.target.value)}
                      placeholder="0.1"
                      className="mt-1 w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 font-mono text-xs font-semibold text-emerald-900"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white transition-colors duration-100 hover:bg-slate-800"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{prodEditId ? 'Actualizar SKU' : 'Guardar Producto'}</span>
              </button>
            </div>
          </form>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 text-xs">
              <div className="flex items-center gap-2">
                <h3 className="font-display font-bold text-slate-900">Catálogo de SKUs</h3>
                <span className="font-mono text-slate-500">({db.productos.length} registrados)</span>
              </div>
              <ExcelImportExportBar
                onExportTemplate={handleExportarPlantillaProductos}
                onImportRows={handleImportarProductosExcel}
                onError={(msg) => onNotify(msg, 'error')}
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Código</th>
                    <th className="px-4 py-3 font-semibold">Descripción</th>
                    <th className="px-4 py-3 font-semibold">UM</th>
                    <th className="px-4 py-3 font-semibold">Familia</th>
                    <th className="px-4 py-3 font-semibold">Huella Unidad</th>
                    <th className="px-4 py-3 font-semibold">Huella Caja</th>
                    <th className="px-4 py-3 text-center font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.productos.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-mono font-bold text-slate-900">{p.codigo}</div>
                        {p.cod_adic && (
                          <div className="font-mono text-[11px] text-slate-400">{p.cod_adic}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800">{p.descripcion}</td>
                      <td className="px-4 py-3 font-mono text-slate-700">{p.um}</td>
                      <td className="px-4 py-3 text-slate-600">{p.familia || '—'}</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                        {p.huella_unidad.m3.toFixed(4)} m³ · {p.huella_unidad.peso} kg
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                        {p.huella_caja.m3.toFixed(4)} m³ · {p.huella_caja.peso} kg ({p.huella_caja.und} u)
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => cargarProductoParaEditar(p)}
                            className="font-semibold text-sky-700 hover:text-sky-900"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                title: `Eliminar producto ${p.codigo}`,
                                description: `Se eliminará "${p.descripcion}" del catálogo si no posee inventario activo.`,
                                confirmLabel: 'Eliminar SKU',
                                onConfirm: () => onDeleteProducto(p.codigo),
                              })
                            }
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            aria-label={`Eliminar ${p.codigo}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ==================== UBICACIONES Y BODEGAS ==================== */}
      {subtab === 'ubicaciones' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCrearBodega}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h2 className="font-display text-sm font-bold text-slate-900">
                Generador Masivo de Bodegas y Ubicaciones
              </h2>
              <span className="font-mono text-xs text-sky-700">
                {bodTipo === 'PISO'
                  ? `${previewBodCod}-01-01 .. ${previewBodCod}-${pad2(prevE1)}-${pad2(prevE2)} (${prevTotal})`
                  : `${previewBodCod}-01-01-01 .. ${previewBodCod}-${pad2(prevE1)}-${pad2(prevE2)}-${pad2(prevAlt)} (${prevTotal})`}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Código Bodega *
                </label>
                <input
                  required
                  value={bodCodigo}
                  onChange={(e) => setBodCodigo(e.target.value)}
                  placeholder="Ej: B03"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nombre Descriptivo *
                </label>
                <input
                  required
                  value={bodNombre}
                  onChange={(e) => setBodNombre(e.target.value)}
                  placeholder="Ej: Zona Picking Refrigerado"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Formato de Almacenaje *
                </label>
                <select
                  value={bodTipo}
                  onChange={(e) => setBodTipo(e.target.value as TipoBodega)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium outline-none focus:border-slate-900"
                >
                  <option value="RACKS">RACKS (Bodega-Rack-Ubicación-Altura)</option>
                  <option value="PISO">PISO (Bodega-Pasillo-Ubicación)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {bodTipo === 'PISO' ? 'Cantidad de Pasillos *' : 'Cantidad de Racks *'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  required
                  value={bodEje1}
                  onChange={(e) => setBodEje1(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {bodTipo === 'PISO' ? 'Ubicaciones por Pasillo *' : 'Ubicaciones por Rack *'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  required
                  value={bodEje2}
                  onChange={(e) => setBodEje2(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              {bodTipo === 'RACKS' ? (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Niveles de Altura *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={15}
                      required
                      value={bodAltura}
                      onChange={(e) => setBodAltura(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Nivel Bajo hasta altura
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={prevAlt}
                      value={bodNivelesBajos}
                      onChange={(e) => setBodNivelesBajos(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                    <span className="mt-0.5 block text-[10px] text-slate-400">
                      01..{pad2(Math.max(0, parseInt(bodNivelesBajos, 10) || 0))} = BAJO, resto ALTO
                    </span>
                  </div>
                </>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Nivel Asignado *
                  </label>
                  <select
                    value={bodNivelPiso}
                    onChange={(e) => setBodNivelPiso(e.target.value as NivelUbicacion)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium outline-none focus:border-slate-900"
                  >
                    <option value="BAJO">Nivel Bajo (Picking)</option>
                    <option value="ALTO">Nivel Alto (Reserva)</option>
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Estado Inicial
                </label>
                <select
                  value={bodBloqueadasInit}
                  onChange={(e) => setBodBloqueadasInit(e.target.value as 'false' | 'true')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium outline-none focus:border-slate-900"
                >
                  <option value="false">Activas (Operativas)</option>
                  <option value="true">Bloqueadas</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white transition-colors duration-100 hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Generar Bodega y Ubicaciones</span>
              </button>
            </div>
          </form>

          {/* Tabla Bodegas */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 text-xs">
              <h3 className="font-display font-bold text-slate-900">Bodegas Configuradas</h3>
              <span className="font-mono text-slate-500">{db.ubicaciones.length} ubicaciones</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Código</th>
                    <th className="px-4 py-3 font-semibold">Nombre</th>
                    <th className="px-4 py-3 font-semibold">Tipo</th>
                    <th className="px-4 py-3 font-semibold">Estructura</th>
                    <th className="px-4 py-3 text-right font-semibold">Ubicaciones</th>
                    <th className="px-4 py-3 text-center font-semibold">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.bodegas.map((b) => {
                    const count = db.ubicaciones.filter((u) => u.bodega === b.codigo).length;
                    return (
                      <tr key={b.codigo} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono font-bold text-sky-700">{b.codigo}</td>
                        <td className="px-4 py-3 font-medium text-slate-900">{b.nombre}</td>
                        <td className="px-4 py-3 font-mono text-slate-700">{b.tipo}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {b.tipo === 'PISO'
                            ? `${b.eje1} Pasillos × ${b.eje2} Ubic.`
                            : `${b.eje1} Racks × ${b.eje2} Ubic. × ${b.altura} Niveles`}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-slate-900">
                          {count}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                title: `Eliminar bodega ${b.codigo}`,
                                description:
                                  'Se eliminará la bodega y sus ubicaciones vacías si no contiene stock activo.',
                                confirmLabel: 'Eliminar bodega',
                                onConfirm: () => onDeleteBodega(b.codigo),
                              })
                            }
                            className="text-xs font-semibold text-red-600 hover:text-red-800"
                          >
                            Eliminar
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Maestro de Ubicaciones: Importación Excel + Alta Individual + Control Nivel/Bloqueo */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Maestro de Ubicaciones ({ubisFiltradas.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Asigna Nivel Bajo/Alto, bloquea o desbloquea posiciones en un clic, o importa masivamente desde Excel.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ExcelImportExportBar
                  onExportTemplate={handleExportarPlantillaUbicaciones}
                  onImportRows={handleImportarUbicacionesExcel}
                  onError={(msg) => onNotify(msg, 'error')}
                />
                <select
                  value={filBodUbi}
                  onChange={(e) => setFilBodUbi(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="TODAS">Todas las bodegas</option>
                  {db.bodegas.map((b) => (
                    <option key={b.codigo} value={b.codigo}>
                      {b.codigo} — {b.nombre}
                    </option>
                  ))}
                </select>
                <select
                  value={filNivelUbi}
                  onChange={(e) =>
                    setFilNivelUbi(e.target.value as 'TODOS' | 'BAJO' | 'ALTO' | 'BLOQUEADAS')
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="TODOS">Todos los niveles</option>
                  <option value="BAJO">Solo Nivel Bajo</option>
                  <option value="ALTO">Solo Nivel Alto</option>
                  <option value="BLOQUEADAS">Solo Bloqueadas</option>
                </select>
              </div>
            </div>

            <form
              onSubmit={handleAgregarUbiDirecta}
              className="grid grid-cols-2 items-end gap-2.5 border-b border-slate-200 bg-slate-50/80 p-4 sm:grid-cols-8"
            >
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Bodega
                </label>
                <select
                  value={bodegaDirectaObj?.codigo ?? ''}
                  onChange={(e) => setDirBod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                >
                  {db.bodegas.map((b) => (
                    <option key={b.codigo} value={b.codigo}>
                      {b.codigo} ({b.tipo})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  {bodegaDirectaObj?.tipo === 'PISO' ? 'Pasillo *' : 'Rack *'}
                </label>
                <input
                  required
                  value={dirEje1}
                  onChange={(e) => setDirEje1(e.target.value)}
                  placeholder="01"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs uppercase"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Ubicación *
                </label>
                <input
                  required
                  value={dirEje2}
                  onChange={(e) => setDirEje2(e.target.value)}
                  placeholder="05"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs uppercase"
                />
              </div>
              {bodegaDirectaObj?.tipo === 'RACKS' && (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Altura *
                  </label>
                  <input
                    required
                    value={dirAltura}
                    onChange={(e) => {
                      const v = e.target.value;
                      setDirAltura(v);
                      const num = parseInt(v, 10);
                      if (!Number.isNaN(num)) {
                        setDirNivel(num <= 1 ? 'BAJO' : 'ALTO');
                      }
                    }}
                    placeholder="01"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs uppercase"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Nivel *
                </label>
                <select
                  value={dirNivel}
                  onChange={(e) => setDirNivel(e.target.value as NivelUbicacion)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"
                >
                  <option value="BAJO">Bajo</option>
                  <option value="ALTO">Alto</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Estado
                </label>
                <select
                  value={dirBloqueada}
                  onChange={(e) => setDirBloqueada(e.target.value as 'false' | 'true')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium"
                >
                  <option value="false">Activa</option>
                  <option value="true">Bloqueada</option>
                </select>
              </div>
              <div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors duration-100 hover:bg-emerald-700"
                >
                  Agregar
                </button>
              </div>
            </form>

            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Código</th>
                    <th className="px-4 py-2.5 font-semibold">Bodega</th>
                    <th className="px-4 py-2.5 font-semibold">Tipo</th>
                    <th className="px-4 py-2.5 font-semibold">Coordenada</th>
                    <th className="px-4 py-2.5 font-semibold">Nivel (clic para cambiar)</th>
                    <th className="px-4 py-2.5 font-semibold">Bloqueo</th>
                    <th className="px-4 py-2.5 text-center font-semibold">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ubisFiltradas.map((u) => {
                    const nivelActual = inferirNivelUbicacion(u);
                    const bloqueada = Boolean(u.bloqueada);
                    return (
                      <tr
                        key={u.id}
                        className={bloqueada ? 'bg-red-50/40' : 'hover:bg-slate-50'}
                      >
                        <td className="px-4 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {u.id}
                        </td>
                        <td className="px-4 py-2 text-slate-600">{u.bodega}</td>
                        <td className="px-4 py-2 font-mono text-slate-600">{u.tipo}</td>
                        <td className="px-4 py-2 text-slate-600">
                          {u.tipo === 'PISO'
                            ? `Pasillo ${u.eje1} · Ubi ${u.eje2}`
                            : `Rack ${u.eje1} · Ubi ${u.eje2} · Alt ${u.altura}`}
                        </td>
                        <td className="px-4 py-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateUbicacion(u.id, {
                                nivel: nivelActual === 'BAJO' ? 'ALTO' : 'BAJO',
                              })
                            }
                            className={`rounded-md border px-2.5 py-1 font-mono text-[11px] font-bold transition-colors duration-100 ${
                              nivelActual === 'BAJO'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                : 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'
                            }`}
                          >
                            {nivelActual === 'BAJO' ? 'BAJO' : 'ALTO'}
                          </button>
                        </td>
                        <td className="px-4 py-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateUbicacion(u.id, { bloqueada: !bloqueada })
                            }
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors duration-100 ${
                              bloqueada
                                ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                            }`}
                          >
                            {bloqueada ? (
                              <>
                                <Lock className="h-3 w-3" />
                                <span>Bloqueada</span>
                              </>
                            ) : (
                              <>
                                <Unlock className="h-3 w-3 text-emerald-600" />
                                <span>Activa</span>
                              </>
                            )}
                          </button>
                        </td>
                        <td className="px-4 py-2 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                title: `Eliminar ubicación ${u.id}`,
                                description:
                                  'Esta ubicación se quitará del maestro si no tiene stock.',
                                confirmLabel: 'Eliminar',
                                onConfirm: () => onDeleteUbicacion(u.id),
                              })
                            }
                            className="text-xs font-semibold text-red-600 hover:text-red-800"
                          >
                            Eliminar
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ==================== ALMACÉN (ESTADOS) ==================== */}
      {subtab === 'almacen' && (
        <div className="space-y-5">
          <form
            onSubmit={handleAddEstado}
            className="grid grid-cols-1 items-end gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4"
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Código *</label>
              <input
                required
                value={almCod}
                onChange={(e) => setAlmCod(e.target.value)}
                placeholder="Ej: BLOQ"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Nombre del Estado *
              </label>
              <input
                required
                value={almNom}
                onChange={(e) => setAlmNom(e.target.value)}
                placeholder="Ej: Bloqueado por Calidad"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                ¿Permite Despacho?
              </label>
              <select
                value={almDesp}
                onChange={(e) => setAlmDesp(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="true">Sí (Habilitado)</option>
                <option value="false">No (Restringido)</option>
              </select>
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Agregar Estado
            </button>
          </form>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Código</th>
                  <th className="px-4 py-3 font-semibold">Estado de Almacén</th>
                  <th className="px-4 py-3 font-semibold">Despacho</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {db.almacenes.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900">{a.codigo}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{a.nombre}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-semibold ${
                          a.permite_despacho ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {a.permite_despacho ? 'Permitido' : 'Restringido'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {/* ==================== CLIENTES ==================== */}
      {subtab === 'clientes' && (
        <div className="space-y-5">
          <form
            onSubmit={handleAddCliente}
            className="grid grid-cols-1 items-end gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3"
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">RUC / DNI</label>
              <input
                value={cliRuc}
                onChange={(e) => setCliRuc(e.target.value)}
                placeholder="20123456789"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Razón Social / Cliente *
              </label>
              <input
                required
                value={cliNom}
                onChange={(e) => setCliNom(e.target.value)}
                placeholder="Ej: Corporación Logística del Norte SAC"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Registrar Cliente
            </button>
          </form>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">RUC / Documento</th>
                  <th className="px-4 py-3 font-semibold">Cliente en Almacén</th>
                  <th className="px-4 py-3 text-right font-semibold">Stock Actual</th>
                  <th className="px-4 py-3 text-center font-semibold">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {db.clientes.map((c) => {
                  const stockCli = db.inventario
                    .filter((i) => i.cliente_id === c.id)
                    .reduce((acc, i) => acc + i.cantidad, 0);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-slate-600">{c.ruc || '—'}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{c.nombre}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-800">
                        {stockCli.toLocaleString('es-PE')}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmAction({
                              title: `Eliminar cliente`,
                              description: `Se eliminará "${c.nombre}" siempre que no mantenga stock activo en el almacén.`,
                              confirmLabel: 'Eliminar cliente',
                              onConfirm: () => onDeleteCliente(c.id),
                            })
                          }
                          className="text-xs font-semibold text-red-600 hover:text-red-800"
                        >
                          Eliminar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {/* ==================== TRANSPORTE ==================== */}
      {subtab === 'transportes' && (
        <div className="space-y-5">
          <form
            onSubmit={handleAddTransporte}
            className="grid grid-cols-1 items-end gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3"
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Placa *</label>
              <input
                required
                value={traPlaca}
                onChange={(e) => setTraPlaca(e.target.value)}
                placeholder="Ej: B9X-450"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tipo de Unidad *
              </label>
              <input
                required
                value={traTipo}
                onChange={(e) => setTraTipo(e.target.value)}
                placeholder="Ej: Furgón 8TN"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Agregar Unidad
            </button>
          </form>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Placa</th>
                  <th className="px-4 py-3 font-semibold">Tipo de Unidad</th>
                  <th className="px-4 py-3 text-center font-semibold">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {db.transportes.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900">{t.placa}</td>
                    <td className="px-4 py-3 text-slate-700">{t.tipo}</td>
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmAction({
                            title: `Eliminar unidad ${t.placa}`,
                            description: 'La unidad se retirará del catálogo de transporte.',
                            confirmLabel: 'Eliminar',
                            onConfirm: () => onDeleteTransporte(t.id),
                          })
                        }
                        className="text-xs font-semibold text-red-600 hover:text-red-800"
                      >
                        Eliminar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {/* ==================== USUARIOS ==================== */}
      {subtab === 'usuarios' && (
        <div className="space-y-5">
          {!esAdmin ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-900">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Solo el personal con rol Administrador puede modificar roles o desactivar cuentas de
                acceso.
              </span>
            </div>
          ) : (
            <div className="space-y-4">
              {credencialesRecientes && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-display text-sm font-bold text-emerald-950">
                        Usuario creado con acceso inmediato
                      </p>
                      <p className="mt-0.5 text-emerald-800">
                        Entrega estas credenciales a <strong>{credencialesRecientes.nombre}</strong>{' '}
                        (no necesita cuenta de Gmail):
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopiarCredenciales}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-900 hover:bg-emerald-100"
                      >
                        {copiadoCred ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-700" />
                            <span>Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            <span>Copiar credenciales</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCredencialesRecientes(null)}
                        className="font-semibold text-emerald-700 hover:text-emerald-950"
                      >
                        Ocultar
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-emerald-200 bg-white px-3.5 py-2.5 sm:grid-cols-3">
                    <div>
                      <span className="text-[10px] font-semibold uppercase text-slate-400">
                        Usuario
                      </span>
                      <p className="font-mono text-xs font-bold text-slate-900">
                        {credencialesRecientes.usuario}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold uppercase text-slate-400">
                        Contraseña
                      </span>
                      <p className="font-mono text-xs font-bold text-slate-900">
                        {credencialesRecientes.password}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold uppercase text-slate-400">
                        Rol asignado
                      </span>
                      <p className="text-xs font-bold text-sky-800">{credencialesRecientes.rol}</p>
                    </div>
                  </div>
                </div>
              )}

              <form
                onSubmit={handleGuardarUsuario}
                className={`space-y-4 rounded-xl border p-5 ${
                  usrEditId
                    ? 'border-sky-200 bg-sky-50/40'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div>
                    <h2 className="font-display text-sm font-bold text-slate-900">
                      {usrEditId
                        ? `Editando usuario: ${usrLogin}`
                        : 'Crear Nuevo Usuario y Asignar Acceso'}
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {usrEditId
                        ? 'Actualiza el nombre visible o el nivel de permisos del usuario.'
                        : 'Crea credenciales internas (usuario y contraseña) sin requerir cuentas de Gmail.'}
                    </p>
                  </div>
                  {usrEditId && (
                    <button
                      type="button"
                      onClick={() => {
                        setUsrEditId('');
                        setUsrNombre('');
                        setUsrLogin('');
                        setUsrPassword('');
                        setUsrRol('Operador');
                      }}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                    >
                      Cancelar edición
                    </button>
                  )}
                </div>

                <div
                  className={`grid grid-cols-1 gap-4 ${
                    usrEditId ? 'sm:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-4'
                  }`}
                >
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Nombre Completo *
                    </label>
                    <input
                      required
                      value={usrNombre}
                      onChange={(e) => setUsrNombre(e.target.value)}
                      placeholder="Ej. Carlos Pérez"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Usuario de Acceso *
                    </label>
                    <input
                      required
                      disabled={Boolean(usrEditId)}
                      value={usrLogin}
                      onChange={(e) => setUsrLogin(normalizarUsuarioLogin(e.target.value))}
                      placeholder="Ej. cperez"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm lowercase disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
                  {!usrEditId && (
                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700">
                          Contraseña inicial *
                        </label>
                        <button
                          type="button"
                          onClick={generarPasswordSugerida}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:text-sky-900"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Generar</span>
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={mostrarUsrPass ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={usrPassword}
                          onChange={(e) => setUsrPassword(e.target.value)}
                          placeholder="Mín. 6 caracteres"
                          className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-3 pr-9 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setMostrarUsrPass((v) => !v)}
                          aria-label={mostrarUsrPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        >
                          {mostrarUsrPass ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Rol / Nivel de Acceso *
                    </label>
                    <select
                      value={usrRol}
                      onChange={(e) => setUsrRol(e.target.value as RolUsuario)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="Operador">Operador</option>
                      <option value="Supervisor">Supervisor</option>
                      <option value="Administrador">Administrador</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <p className="text-[11px] text-slate-500">
                    {usrRol === 'Administrador' &&
                      'Administrador: control total del almacén, maestros, ajustes y creación de usuarios.'}
                    {usrRol === 'Supervisor' &&
                      'Supervisor: operaciones, catálogo de SKUs/bodegas/clientes y gestión/ajuste de inventarios.'}
                    {usrRol === 'Operador' &&
                      'Operador: recepción, pedidos, despachos, traslados y ejecución de conteos asignados.'}
                  </p>
                  <button
                    type="submit"
                    disabled={creandoUsuario}
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {usrEditId ? (
                      <>
                        <Save className="h-3.5 w-3.5" />
                        <span>Guardar Cambios</span>
                      </>
                    ) : (
                      <>
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>{creandoUsuario ? 'Creando usuario...' : 'Crear Usuario con Acceso'}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 text-xs">
              <h3 className="font-display font-bold text-slate-900">Equipo Sincronizado en Vivo</h3>
              <span className="font-mono text-slate-500">{db.usuarios.length} cuentas</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Nombre</th>
                    <th className="px-4 py-3 font-semibold">Usuario</th>
                    <th className="px-4 py-3 font-semibold">Rol</th>
                    <th className="px-4 py-3 font-semibold">Estado</th>
                    <th className="px-4 py-3 text-center font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.usuarios.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        Cargando cuentas sincronizadas...
                      </td>
                    </tr>
                  ) : (
                    db.usuarios.map((u) => {
                      const esMismoUsuario = u.id === sesion.id;
                      return (
                        <tr key={u.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-semibold text-slate-900">
                            {u.nombre}
                            {esMismoUsuario && (
                              <span className="ml-2 font-mono text-[10px] text-slate-400">(Tú)</span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono font-bold text-sky-700">{u.usuario}</td>
                          <td className="px-4 py-3 font-medium text-slate-700">{u.rol}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`font-semibold ${
                                u.activo ? 'text-emerald-700' : 'text-red-600'
                              }`}
                            >
                              {u.activo ? 'Activo' : 'Inactivo'}
                            </span>
                          </td>
                          <td className="space-x-3 px-4 py-3 text-center">
                            {esAdmin ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setUsrEditId(u.id);
                                    setUsrNombre(u.nombre);
                                    setUsrLogin(u.usuario);
                                    setUsrRol(u.rol);
                                  }}
                                  className="font-semibold text-sky-700 hover:text-sky-900"
                                >
                                  Editar rol
                                </button>
                                {!esMismoUsuario && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => onToggleUsuario(u.id)}
                                      className="font-semibold text-amber-700 hover:text-amber-900"
                                    >
                                      {u.activo ? 'Desactivar' : 'Activar'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmAction({
                                          title: `Eliminar usuario ${u.usuario}`,
                                          description: `Se revocará permanentemente el acceso para ${u.nombre}.`,
                                          confirmLabel: 'Eliminar usuario',
                                          onConfirm: () => onDeleteUsuario(u.id),
                                        })
                                      }
                                      className="font-semibold text-red-600 hover:text-red-800"
                                    >
                                      Eliminar
                                    </button>
                                  </>
                                )}
                              </>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.title ?? ''}
        description={confirmAction?.description ?? ''}
        confirmLabel={confirmAction?.confirmLabel}
        destructive
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          confirmAction?.onConfirm();
          setConfirmAction(null);
        }}
      />
    </div>
  );
}
