import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api';
import { HealthFacility, Unget, Diresa, Ogess, Microred } from '../types';
import { Building2, Plus, Edit, Trash2, MapPin, Search, ChevronLeft, ChevronRight, Save, X, Network, Globe, Filter, FilterX, Info, Copy, Check, Hash, Phone, Mail, Activity, ShieldAlert, ShieldCheck, FileSpreadsheet, Zap, PlugZap, Settings2, Link2, Link2Off, SlidersHorizontal, AlertTriangle, Users, Columns3 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../contexts/AuthContext';
import { CustomSelect } from './ui/CustomSelect';
import { useIsDesktop } from './ui/useIsDesktop';
import { stickyBarClass, useStickyBar } from './ui/useStickyBar';
import { BottomSheet } from './ui/BottomSheet';
import { FloatingActionButton } from './ui/FloatingActionButton';
import { TablePagination, usePageSize } from './ui/TablePagination';
import { LoadMoreSentinel, useIncrementalCount } from './ui/IncrementalList';
import { FloatingTableHead, useFloatingTableHead } from './ui/FloatingTableHead';
import { ConfirmationDialog } from './ui/ConfirmationDialog';
import { SortButton, ariaSort, tableSearchBoxClass, useTableSort, type SortDir } from './ui/kit';
import { buildUngetConnectionStatus, pickOneConnectionPerUnget, type UngetConnectionState } from '../services/ungetConnections';
import { isLinkedToSheet, resolveFacilitySheet } from '../services/facilitySheetLink';
import { FACILITY_TYPES, allowedFacilityTypes, facilityTypeLabel, suggestedFacilityType } from '../services/facilityCodes';
import { findParentFacility, inheritFromParent, isPharmacyType, parentIpressCode, pharmaciesToSync } from '../services/facilityHierarchy';
import { canCreateInOrgTab, orgTabsForLevel, showsTerritory, type OrgTab } from '../services/orgTabs';
import { getUserJurisdictionScope } from '../services/jurisdictionService';
import { listUngetSheets, type UngetSheet } from '../services/ungetSheetCatalog';
import {
    DEFAULT_STOCK_COLUMN_KEYS,
    isDefaultStockColumnSet,
    STOCK_COLUMNS,
} from '../services/stockColumns';
import { INTENT_OPEN_STOCK_CONNECTIONS, navigateToModule } from '../services/appRoutes';

/**
 * Cómo se muestra el estado de conexión de una UNGET.
 *
 * Los colores siguen la convención del proyecto: verde lo que funciona bien, ámbar lo que
 * funciona pero conviene cambiar, rojo lo que está roto y gris lo que nadie ha tocado.
 */
const CONNECTION_STATE_UI: Record<UngetConnectionState, { label: string; hint: string; chip: string; dark: string; Icon: React.ElementType }> = {
    'directa': {
        label: 'Lectura directa',
        hint: 'Lee la hoja de cálculo directamente. Es el camino rápido.',
        chip: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        dark: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
        Icon: Zap
    },
    'apps-script': {
        label: 'Apps Script',
        hint: 'Lee por el Web App de Google: es lento y a veces responde 404. Conviene configurar la hoja.',
        chip: 'bg-amber-50 text-amber-700 border-amber-200',
        dark: 'bg-amber-500/10 text-amber-300 border-amber-500/20',
        Icon: Globe
    },
    'sin-hoja': {
        label: 'Sin hoja',
        hint: 'Tiene conexión creada pero sin hoja de cálculo ni Web App: no puede leer stock.',
        chip: 'bg-rose-50 text-rose-700 border-rose-200',
        dark: 'bg-rose-500/10 text-rose-300 border-rose-500/20',
        Icon: ShieldAlert
    },
    'sin-conexion': {
        label: 'Sin configurar',
        hint: 'Nadie ha configurado la conexión de esta UNGET.',
        chip: 'bg-slate-100 text-slate-500 border-slate-200',
        dark: 'bg-slate-700/40 text-slate-300 border-slate-600/40',
        Icon: PlugZap
    }
};

/** Mientras no se sepa el estado, se dice que no se sabe. */
const CONNECTION_STATE_UI_UNKNOWN: Record<'loading' | 'error', typeof CONNECTION_STATE_UI['directa']> = {
    loading: {
        label: 'Consultando…',
        hint: 'Leyendo el estado de conexión.',
        chip: 'bg-slate-50 text-slate-400 border-slate-200',
        dark: 'bg-slate-700/40 text-slate-400 border-slate-600/40',
        Icon: Activity
    },
    error: {
        label: 'No se pudo leer',
        hint: 'No se pudo consultar el estado de conexión. No significa que falte configurarla.',
        chip: 'bg-slate-50 text-slate-400 border-slate-200',
        dark: 'bg-slate-700/40 text-slate-400 border-slate-600/40',
        Icon: ShieldAlert
    }
};



/** Cómo se llama cada nivel en pantalla. «IPRESS» se muestra como «Establecimientos». */
const TAB_LABEL: Record<OrgTab, string> = { DIRESA: 'DIRESA', OGESS: 'OGESS', UNGET: 'UNGET', MICRORED: 'Microred', IPRESS: 'Establecimientos' };
const TAB_SINGULAR: Record<OrgTab, string> = { DIRESA: 'DIRESA', OGESS: 'OGESS', UNGET: 'UNGET', MICRORED: 'Microred', IPRESS: 'Establecimiento' };
const TAB_NEW: Record<OrgTab, string> = { DIRESA: 'Nueva DIRESA', OGESS: 'Nueva OGESS', UNGET: 'Nueva UNGET', MICRORED: 'Nueva microred', IPRESS: 'Nuevo establecimiento' };
const TAB_ICON: Record<OrgTab, React.ElementType> = { DIRESA: ShieldCheck, OGESS: Activity, UNGET: Building2, MICRORED: Network, IPRESS: MapPin };
/** Títulos de columna de cada tabla, para el encabezado que se queda arriba al bajar. */
const TAB_HEADS: Record<OrgTab, string[]> = {
    DIRESA: ['DIRESA', 'RUC', 'Distrito', 'Provincia', 'Departamento', 'Acciones'],
    OGESS: ['OGESS', 'Código / RUC', 'Distrito', 'Provincia', 'DIRESA', 'Acciones'],
    UNGET: ['UNGET', 'Distrito', 'Provincia', 'OGESS', 'DIRESA', 'Conexión', 'Acciones'],
    MICRORED: ['Microred', 'UNGET', 'OGESS', 'Acciones'],
    IPRESS: ['Establecimiento', 'Categoría', 'Tipo', 'Microred', 'UNGET', 'OGESS', 'Acciones'],
};
/** Clave de orden de cada columna (en el mismo orden que TAB_HEADS); null = no se ordena. */
const TAB_SORT_KEYS: Record<OrgTab, (string | null)[]> = {
    DIRESA: ['name', 'ruc', 'district', 'province', 'department', null],
    OGESS: ['name', 'code', 'district', 'province', 'diresa', null],
    UNGET: ['name', 'district', 'province', 'ogess', 'diresa', 'connection', null],
    MICRORED: ['name', 'unget', 'ogess', null],
    IPRESS: ['name', 'category', 'type', 'microred', 'unget', 'ogess', null],
};
const DEFAULT_ORG_PAGE_SIZE = 10;

export const AdminOrganizationModule: React.FC = () => {
    const { user, hasPermission, can } = useAuth();
    // Acciones que el rol puede usar (Configuración de Roles); las reglas de nivel siguen encima.
    const canFac = { create: can('ADMIN_FACILITIES', 'create'), edit: can('ADMIN_FACILITIES', 'edit'), delete: can('ADMIN_FACILITIES', 'delete') };

    // Premium spreadsheet-like column filter states
    const [activeFilterId, setActiveFilterId] = useState<string | null>(null);
    const [activeFilterTitle, setActiveFilterTitle] = useState('');
    const [activeFilterValue, setActiveFilterValue] = useState('');
    const [activeFilterOptions, setActiveFilterOptions] = useState<{ value: string; label: string }[]>([]);
    const [activeFilterOnChange, setActiveFilterOnChange] = useState<((val: string) => void) | null>(null);
    const [activeFilterTriggerRect, setActiveFilterTriggerRect] = useState<DOMRect | null>(null);
    const [headerFilterSearch, setHeaderFilterSearch] = useState('');

    // Dynamic clean close on scroll and window resize
    useEffect(() => {
        const handleCloseOnEvents = () => {
            setActiveFilterId(null);
            setActiveFilterTriggerRect(null);
        };
        window.addEventListener('resize', handleCloseOnEvents);
        document.addEventListener('scroll', handleCloseOnEvents, true);
        return () => {
            window.removeEventListener('resize', handleCloseOnEvents);
            document.removeEventListener('scroll', handleCloseOnEvents, true);
        };
    }, []);

    const [diresas, setDiresas] = useState<Diresa[]>([]);
    const [ogess, setOgess] = useState<Ogess[]>([]);
    const [ungets, setUngets] = useState<Unget[]>([]);
    const [microredes, setMicroredes] = useState<Microred[]>([]);
    const [stockConnections, setStockConnections] = useState<any[]>([]);
    const [connectionsStatus, setConnectionsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const [facilities, setFacilities] = useState<HealthFacility[]>([]);
    
    const [isLoading, setIsLoading] = useState(true);
    
    // Las pestañas salen del nivel territorial del rol, no de su nombre (un COORDINADOR con nivel
    // UNGET ve UNGET, Microredes y Establecimientos de su UNGET); ver services/orgTabs.ts.
    const jurisdictionLevel = useMemo(() => getUserJurisdictionScope(user).level, [user]);
    const availableTabs = useMemo<OrgTab[]>(() => orgTabsForLevel(jurisdictionLevel), [jurisdictionLevel]);

    const [activeTab, setActiveTab] = useState<'DIRESA' | 'OGESS' | 'UNGET' | 'MICRORED' | 'IPRESS'>(
        availableTabs.length > 0 ? (availableTabs[0] as any) : 'DIRESA'
    );

    useEffect(() => {
        if (availableTabs.length > 0 && !availableTabs.includes(activeTab)) {
            setActiveTab(availableTabs[0] as any);
        }
    }, [availableTabs, activeTab]);

    const [searchQuery, setSearchQuery] = useState('');
    const searchBar = useStickyBar<HTMLDivElement>();

    // New Advanced Filters States
    const [filterDiresaId, setFilterDiresaId] = useState('');
    const [filterOgessId, setFilterOgessId] = useState('');
    const [filterUngetId, setFilterUngetId] = useState('');
    const [filterMicroredId, setFilterMicroredId] = useState('');
    const [filterType, setFilterType] = useState('');
    const [filterCategory, setFilterCategory] = useState('');
    const [filterDepartment, setFilterDepartment] = useState('');
    const [filterProvince, setFilterProvince] = useState('');
    const [filterDistrict, setFilterDistrict] = useState('');
    const [isFilterPaneOpen, setIsFilterPaneOpen] = useState(false);

    // New Detail Explorer Modal States
    const [selectedDetailItem, setSelectedDetailItem] = useState<any | null>(null);
    const [selectedDetailType, setSelectedDetailType] = useState<'DIRESA' | 'OGESS' | 'UNGET' | 'MICRORED' | 'IPRESS' | null>(null);
    const [copiedField, setCopiedField] = useState<string | null>(null);

    // Modal States
    const [isDiresaModalOpen, setIsDiresaModalOpen] = useState(false);
    const [isOgessModalOpen, setIsOgessModalOpen] = useState(false);
    const [isUngetModalOpen, setIsUngetModalOpen] = useState(false);
    const [isMicroredModalOpen, setIsMicroredModalOpen] = useState(false);
    const [isFacilityModalOpen, setIsFacilityModalOpen] = useState(false);
    const [facilityModalStep, setFacilityModalStep] = useState(1);
    const [editingFacilityOriginalCode, setEditingFacilityOriginalCode] = useState<string | null>(null);

    // Multi-step States
    const [diresaModalStep, setDiresaModalStep] = useState(1);
    const [ogessModalStep, setOgessModalStep] = useState(1);
    const [ungetModalStep, setUngetModalStep] = useState(1);

    // Form States
    const [diresaForm, setDiresaForm] = useState<Partial<Diresa>>({});
    const [ogessForm, setOgessForm] = useState<Partial<Ogess>>({});
    const [ungetForm, setUngetForm] = useState<Partial<Unget>>({});
    const [microredForm, setMicroredForm] = useState<Partial<Microred>>({});
    const [facilityForm, setFacilityForm] = useState<Partial<HealthFacility>>({});

    // Quick Spreadsheet Linking states
    const [linkFacilityCode, setLinkFacilityCode] = useState("");
    const [linkFacilityName, setLinkFacilityName] = useState("");
    const [linkAvailableSheets, setLinkAvailableSheets] = useState<UngetSheet[]>([]);
    const [linkSheetsError, setLinkSheetsError] = useState("");
    const [linkLoadingSheets, setLinkLoadingSheets] = useState(false);
    const [linkUngetConfigs, setLinkUngetConfigs] = useState<any[]>([]);
    const [linkVisibleColumns, setLinkVisibleColumns] = useState<string[]>([]);
    /** Si este establecimiento ya tenía columnas guardadas, para no crear filas de más. */
    const [linkHadPreferences, setLinkHadPreferences] = useState(false);

    /** Conexión de la UNGET a la que pertenece el establecimiento que se está registrando. */
    const linkConnection = useMemo(() => {
        const ungetId = String(facilityForm.ungetId || "").trim();
        if (!ungetId) return null;
        return pickOneConnectionPerUnget(linkUngetConfigs).find(
            (c: any) => String(c.ungetId || "") === ungetId,
        ) || null;
    }, [facilityForm.ungetId, linkUngetConfigs]);

    /**
     * Tipo que el propio código declara: `06528F02` es un puesto comunal y `030S05` un
     * almacén. Sirve de aviso —y de valor inicial cuando todavía no se eligió ninguno—
     * para que un puesto comunal no vuelva a registrarse como «puesto de salud», que es lo
     * que obligaba a marcarlos a mano con la categoría `P.C.`.
     */
    const tipoSugeridoPorCodigo = useMemo(
        () => suggestedFacilityType(facilityForm.code),
        [facilityForm.code],
    );
    // Tipos que admite el código (con F02 en adelante: puesto comunal o farmacia del hospital).
    const tiposDelCodigo = useMemo(() => allowedFacilityTypes(facilityForm.code), [facilityForm.code]);
    // Farmacia de un hospital: solo código, nombre y tipo; el resto lo hereda de su IPRESS
    // (services/facilityHierarchy.ts). Se guarda en un solo paso.
    const esFarmacia = isPharmacyType(facilityForm.type);
    const farmaciaPadre = useMemo(
        () => (esFarmacia ? findParentFacility(facilityForm.code, facilities) : undefined),
        [esFarmacia, facilityForm.code, facilities],
    );
    // Puesto comunal (F02 en adelante): ve las columnas de su establecimiento principal.
    const esPuestoComunalDeIpress = facilityForm.type === 'PUESTO_COMUNAL' && !!parentIpressCode(facilityForm.code);

    useEffect(() => {
        // Solo cuando no hay tipo elegido: nunca se pisa lo que alguien puso a mano. Y solo
        // al cambiar lo que el código sugiere, no cada vez que se toca el tipo: si no,
        // vaciar el desplegable lo devolvería solo y no habría forma de corregirlo.
        if (!tipoSugeridoPorCodigo) return;
        setFacilityForm(form => (form.type ? form : { ...form, type: tipoSugeridoPorCodigo }));
    }, [tipoSugeridoPorCodigo]);

    /**
     * La hoja del establecimiento no se elige: se deduce de su código. Ver
     * `services/facilitySheetLink.ts`.
     */
    const linkResolved = useMemo(
        () => (facilityForm.code ? resolveFacilitySheet(facilityForm.code, linkAvailableSheets) : null),
        [facilityForm.code, linkAvailableSheets],
    );

    // Las pestañas del libro de su UNGET, que es contra lo que se compara el código.
    useEffect(() => {
        if (!isFacilityModalOpen) return;
        setLinkAvailableSheets([]);
        setLinkSheetsError("");
        if (!linkConnection) return;

        let vigente = true;
        setLinkLoadingSheets(true);
        listUngetSheets(linkConnection, { withRowCounts: false })
            .then(sheets => { if (vigente) setLinkAvailableSheets(sheets); })
            .catch((err: any) => {
                console.error("No se pudieron leer las hojas de la UNGET:", err);
                if (vigente) setLinkSheetsError(err?.message || "No se pudieron leer las hojas de esta UNGET.");
            })
            .finally(() => { if (vigente) setLinkLoadingSheets(false); });
        return () => { vigente = false; };
    }, [isFacilityModalOpen, linkConnection]);

    const handleOpenLinkModal = async (code: string | undefined, name: string | undefined) => {
        if (!code) return;
        const found = facilities.find(f => f.code === code);
        if (found) {
            setEditingFacilityOriginalCode(found.code);
            setFacilityForm({ ...found });
        } else {
            setEditingFacilityOriginalCode(null);
            setFacilityForm({ code, name });
        }
        // Una farmacia no tiene paso 4: todo lo hereda de su IPRESS.
        setFacilityModalStep(isPharmacyType(found?.type) ? 1 : 4);
        setIsFacilityModalOpen(true);
        prepareFacilityStep4(code, name);
    };

    // DIRESA step validations
    const isDiresaStep1Valid = useMemo(() => {
        return !!diresaForm.name?.trim() && 
               !!diresaForm.ruc?.trim();
    }, [diresaForm.name, diresaForm.ruc]);

    const isDiresaStep2Valid = useMemo(() => {
        return !!diresaForm.district?.trim() && 
               !!diresaForm.province?.trim() && 
               !!diresaForm.department?.trim();
    }, [diresaForm.district, diresaForm.province, diresaForm.department]);

    // OGESS step validations
    const isOgessStep1Valid = useMemo(() => {
        return !!ogessForm.name?.trim() && 
               !!ogessForm.diresaId && 
               !!ogessForm.code?.trim();
    }, [ogessForm.name, ogessForm.diresaId, ogessForm.code]);

    const isOgessStep2Valid = useMemo(() => {
        return !!ogessForm.district?.trim() && 
               !!ogessForm.province?.trim();
    }, [ogessForm.district, ogessForm.province]);

    // UNGET step validations
    const isUngetStep1Valid = useMemo(() => {
        return !!ungetForm.name?.trim() && 
               (!!ungetForm.ogessId || !!ungetForm.diresaId);
    }, [ungetForm.name, ungetForm.ogessId, ungetForm.diresaId]);

    const isUngetStep2Valid = useMemo(() => {
        return !!ungetForm.district?.trim() && 
               !!ungetForm.province?.trim();
    }, [ungetForm.district, ungetForm.province]);

    // Facility step validations
    const isFacilityStep1Valid = useMemo(() => {
        // Farmacia: código, nombre y su IPRESS registrada; lo demás lo hereda.
        if (isPharmacyType(facilityForm.type)) {
            return !!facilityForm.code?.trim() && !!facilityForm.name?.trim() && !!findParentFacility(facilityForm.code, facilities);
        }
        // Un puesto comunal no tiene categoría de IPRESS: es una farmacia de la suya, y
        // las categorías (I-1, I-2, …) califican al establecimiento entero. Exigírsela
        // obligaría a inventar una, que es justo lo que llevó a usar `P.C.` como categoría.
        const necesitaCategoria = facilityForm.type !== 'PUESTO_COMUNAL';
        return !!facilityForm.code?.trim() &&
               !!facilityForm.name?.trim() &&
               (!necesitaCategoria || !!facilityForm.category?.trim()) &&
               !!facilityForm.type;
    }, [facilityForm.code, facilityForm.name, facilityForm.category, facilityForm.type, facilities]);

    const isFacilityStep2Valid = useMemo(() => {
        return !!facilityForm.microredId || 
               !!facilityForm.ungetId || 
               !!facilityForm.ogessId || 
               !!facilityForm.diresaId;
    }, [facilityForm.microredId, facilityForm.ungetId, facilityForm.ogessId, facilityForm.diresaId]);

    const isFacilityStep3Valid = useMemo(() => {
        return !!facilityForm.district?.trim() && 
               !!facilityForm.province?.trim();
    }, [facilityForm.district, facilityForm.province]);

    // La hoja ya no se elige, así que el único requisito es que quede alguna columna visible.
    const isFacilityStep4Valid = useMemo(() => esPuestoComunalDeIpress || linkVisibleColumns.length > 0, [esPuestoComunalDeIpress, linkVisibleColumns]);

    // Hierarchy Locks for non-ADMIN users
    const isSuperAdmin = user?.role === 'ADMIN';

    const userFacilityCode = user?.personnelData?.facilityCode || user?.facilityData?.code || (user as any)?.facilityCode;

    const userUngetId = useMemo(() => {
        const uUnget = user?.personnelData?.ungetId || user?.facilityData?.ungetId || (user as any)?.ungetId;
        if (uUnget) return uUnget;
        if (userFacilityCode) {
            const fac = facilities.find(f => f.code === userFacilityCode);
            if (fac?.ungetId) return fac.ungetId;
        }
        const uMicro = user?.personnelData?.microredId || user?.facilityData?.microredId || (user as any)?.microredId;
        if (uMicro) {
            const mic = microredes.find(m => m.id === uMicro);
            if (mic?.ungetId) return mic.ungetId;
        }
        return '';
    }, [user, userFacilityCode, facilities, microredes]);

    const userOgessId = useMemo(() => {
        const uOgess = user?.personnelData?.ogessId || user?.facilityData?.ogessId || (user as any)?.ogessId;
        if (uOgess) return uOgess;
        if (userUngetId) {
            const ung = ungets.find(u => u.id === userUngetId);
            if (ung?.ogessId) return ung.ogessId;
        }
        if (userFacilityCode) {
            const fac = facilities.find(f => f.code === userFacilityCode);
            if (fac?.ogessId) return fac.ogessId;
        }
        return '';
    }, [user, userUngetId, userFacilityCode, ungets, facilities]);

    const userDiresaId = useMemo(() => {
        const uDiresa = user?.personnelData?.diresaId || user?.facilityData?.diresaId || (user as any)?.diresaId;
        if (uDiresa) return uDiresa;
        if (userOgessId) {
            const og = ogess.find(o => o.id === userOgessId);
            if (og?.diresaId) return og.diresaId;
        }
        if (userUngetId) {
            const ung = ungets.find(u => u.id === userUngetId);
            if (ung?.diresaId) return ung.diresaId;
        }
        if (userFacilityCode) {
            const fac = facilities.find(f => f.code === userFacilityCode);
            if (fac?.diresaId) return fac.diresaId;
        }
        return '';
    }, [user, userOgessId, userUngetId, userFacilityCode, ogess, ungets, facilities]);

    const userMicroredId = useMemo(() => {
        return user?.personnelData?.microredId || user?.facilityData?.microredId || (user as any)?.microredId || '';
    }, [user]);

    const canAddActiveTab = useMemo(() => canCreateInOrgTab(jurisdictionLevel, activeTab, isSuperAdmin), [activeTab, isSuperAdmin, jurisdictionLevel]);

    // Filtered lists shown in tables
    const visibleDiresas = useMemo(() => {
        if (isSuperAdmin) return diresas;
        if (userDiresaId) return diresas.filter(d => d.id === userDiresaId);
        return diresas;
    }, [diresas, isSuperAdmin, userDiresaId]);

    const visibleOgess = useMemo(() => {
        if (isSuperAdmin) return ogess;
        if (userOgessId) return ogess.filter(o => o.id === userOgessId);
        if (userDiresaId) return ogess.filter(o => o.diresaId === userDiresaId);
        return ogess;
    }, [ogess, isSuperAdmin, userOgessId, userDiresaId]);

    const visibleUngets = useMemo(() => {
        if (isSuperAdmin) return ungets;
        if (userUngetId) return ungets.filter(u => u.id === userUngetId);
        if (userOgessId) return ungets.filter(u => u.ogessId === userOgessId);
        if (userDiresaId) {
            return ungets.filter(u => {
                if (u.diresaId === userDiresaId) return true;
                if (u.ogessId) {
                    const parentOgess = ogess.find(o => o.id === u.ogessId);
                    return parentOgess?.diresaId === userDiresaId;
                }
                return false;
            });
        }
        return ungets;
    }, [ungets, ogess, isSuperAdmin, userUngetId, userOgessId, userDiresaId]);

    const visibleMicroredes = useMemo(() => {
        if (isSuperAdmin) return microredes;
        if (jurisdictionLevel === 'MICRORED' && userMicroredId) return microredes.filter(m => m.id === userMicroredId);
        if (userUngetId) return microredes.filter(m => m.ungetId === userUngetId);
        if (userOgessId) {
            return microredes.filter(m => {
                const parentUnget = ungets.find(u => u.id === m.ungetId);
                return parentUnget?.ogessId === userOgessId;
            });
        }
        if (userDiresaId) {
            return microredes.filter(m => {
                const parentUnget = ungets.find(u => u.id === m.ungetId);
                if (!parentUnget) return false;
                if (parentUnget.diresaId === userDiresaId) return true;
                if (parentUnget.ogessId) {
                    const parentOgess = ogess.find(o => o.id === parentUnget.ogessId);
                    return parentOgess?.diresaId === userDiresaId;
                }
                return false;
            });
        }
        return microredes;
    }, [microredes, ungets, ogess, isSuperAdmin, jurisdictionLevel, userMicroredId, userUngetId, userOgessId, userDiresaId]);

    const visibleFacilities = useMemo(() => {
        if (isSuperAdmin) return facilities;
        return facilities.filter(f => {
            // Un rol de microred ve solo la suya; uno de establecimiento, el suyo y sus farmacias.
            if (jurisdictionLevel === 'MICRORED' && userMicroredId && f.microredId !== userMicroredId) return false;
            if (jurisdictionLevel === 'IPRESS' && userFacilityCode && (parentIpressCode(f.code) || f.code) !== (parentIpressCode(userFacilityCode) || userFacilityCode)) return false;
            if (userUngetId && f.ungetId !== userUngetId) return false;
            if (userOgessId && f.ogessId !== userOgessId) return false;
            if (userDiresaId && f.diresaId !== userDiresaId) return false;
            return true;
        });
    }, [facilities, isSuperAdmin, jurisdictionLevel, userMicroredId, userFacilityCode, userUngetId, userOgessId, userDiresaId]);

    // Computed lists applying both Advanced Filters and Search input
    const finalFilteredDiresas = useMemo(() => {
        let list = visibleDiresas;
        if (filterDiresaId) {
            list = list.filter(d => d.id === filterDiresaId);
        }
        if (filterDepartment) {
            list = list.filter(d => d.department?.toLowerCase() === filterDepartment.toLowerCase());
        }
        if (filterProvince) {
            list = list.filter(d => d.province?.toLowerCase() === filterProvince.toLowerCase());
        }
        if (filterDistrict) {
            list = list.filter(d => d.district?.toLowerCase() === filterDistrict.toLowerCase());
        }
        if (searchQuery) {
            list = list.filter(d => 
                d.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                (d.ruc && d.ruc.includes(searchQuery))
            );
        }
        return list;
    }, [visibleDiresas, filterDiresaId, filterDepartment, filterProvince, filterDistrict, searchQuery]);

    const finalFilteredOgess = useMemo(() => {
        let list = visibleOgess;
        if (filterDiresaId) {
            list = list.filter(o => o.diresaId === filterDiresaId);
        }
        if (filterOgessId) {
            list = list.filter(o => o.id === filterOgessId);
        }
        if (filterDepartment) {
            list = list.filter(o => o.department?.toLowerCase().includes(filterDepartment.toLowerCase()));
        }
        if (filterProvince) {
            list = list.filter(o => o.province?.toLowerCase().includes(filterProvince.toLowerCase()));
        }
        if (filterDistrict) {
            list = list.filter(o => o.district?.toLowerCase().includes(filterDistrict.toLowerCase()));
        }
        if (searchQuery) {
            list = list.filter(o => 
                o.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                (o.code && o.code.toLowerCase().includes(searchQuery.toLowerCase())) ||
                (o.ruc && o.ruc.includes(searchQuery))
            );
        }
        return list;
    }, [visibleOgess, filterDiresaId, filterOgessId, filterDepartment, filterProvince, filterDistrict, searchQuery]);

    const finalFilteredUngets = useMemo(() => {
        let list = visibleUngets;
        if (filterDiresaId) {
            list = list.filter(u => {
                if (u.diresaId === filterDiresaId) return true;
                if (u.ogessId) {
                    const parent = ogess.find(o => o.id === u.ogessId);
                    return parent?.diresaId === filterDiresaId;
                }
                return false;
            });
        }
        if (filterOgessId) {
            list = list.filter(u => u.ogessId === filterOgessId);
        }
        if (filterUngetId) {
            list = list.filter(u => u.id === filterUngetId);
        }
        if (filterDepartment) {
            list = list.filter(u => u.department?.toLowerCase().includes(filterDepartment.toLowerCase()));
        }
        if (filterProvince) {
            list = list.filter(u => u.province?.toLowerCase().includes(filterProvince.toLowerCase()));
        }
        if (filterDistrict) {
            list = list.filter(u => u.district?.toLowerCase().includes(filterDistrict.toLowerCase()));
        }
        if (searchQuery) {
            list = list.filter(u => 
                u.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                (u.province && u.province.toLowerCase().includes(searchQuery.toLowerCase())) ||
                (u.district && u.district.toLowerCase().includes(searchQuery.toLowerCase()))
            );
        }
        return list;
    }, [visibleUngets, filterDiresaId, filterOgessId, filterUngetId, filterDepartment, filterProvince, filterDistrict, searchQuery, ogess]);

    const finalFilteredMicroredes = useMemo(() => {
        let list = visibleMicroredes;
        if (filterDiresaId) {
            list = list.filter(m => {
                const parentUnget = ungets.find(u => u.id === m.ungetId);
                if (!parentUnget) return false;
                if (parentUnget.diresaId === filterDiresaId) return true;
                if (parentUnget.ogessId) {
                    const parentOgess = ogess.find(o => o.id === parentUnget.ogessId);
                    return parentOgess?.diresaId === filterDiresaId;
                }
                return false;
            });
        }
        if (filterOgessId) {
            list = list.filter(m => {
                const parentUnget = ungets.find(u => u.id === m.ungetId);
                return parentUnget?.ogessId === filterOgessId;
            });
        }
        if (filterUngetId) {
            list = list.filter(m => m.ungetId === filterUngetId);
        }
        if (filterMicroredId) {
            list = list.filter(m => m.id === filterMicroredId);
        }
        if (searchQuery) {
            list = list.filter(m => m.name.toLowerCase().includes(searchQuery.toLowerCase()));
        }
        return list;
    }, [visibleMicroredes, filterDiresaId, filterOgessId, filterUngetId, filterMicroredId, searchQuery, ungets, ogess]);

    const finalFilteredFacilities = useMemo(() => {
        let list = visibleFacilities;
        if (filterDiresaId) {
            list = list.filter(f => f.diresaId === filterDiresaId);
        }
        if (filterOgessId) {
            list = list.filter(f => f.ogessId === filterOgessId);
        }
        if (filterUngetId) {
            list = list.filter(f => f.ungetId === filterUngetId);
        }
        if (filterMicroredId) {
            list = list.filter(f => f.microredId === filterMicroredId);
        }
        if (filterDepartment) {
            list = list.filter(f => f.department?.toLowerCase().includes(filterDepartment.toLowerCase()));
        }
        if (filterProvince) {
            list = list.filter(f => f.province?.toLowerCase().includes(filterProvince.toLowerCase()));
        }
        if (filterDistrict) {
            list = list.filter(f => f.district?.toLowerCase().includes(filterDistrict.toLowerCase()));
        }
        if (filterType) {
            list = list.filter(f => f.type === filterType);
        }
        if (filterCategory) {
            list = list.filter(f => f.category?.toLowerCase() === filterCategory.toLowerCase());
        }
        if (searchQuery) {
            const query = searchQuery.toLowerCase();
            list = list.filter(f => 
                f.name.toLowerCase().includes(query) || 
                f.code.toLowerCase().includes(query) ||
                (f.district && f.district.toLowerCase().includes(query)) ||
                (f.province && f.province.toLowerCase().includes(query))
            );
        }
        return list;
    }, [visibleFacilities, filterDiresaId, filterOgessId, filterUngetId, filterMicroredId, filterType, filterCategory, filterDepartment, filterProvince, filterDistrict, searchQuery]);

    const hasActiveFilters = useMemo(() => {
        return !!filterDiresaId || !!filterOgessId || !!filterUngetId || !!filterMicroredId || !!filterType || !!filterCategory || !!filterDepartment || !!filterProvince || !!filterDistrict;
    }, [filterDiresaId, filterOgessId, filterUngetId, filterMicroredId, filterType, filterCategory, filterDepartment, filterProvince, filterDistrict]);

    const filterOptions = useMemo(() => {
        let departments = new Set<string>();
        let provinces = new Set<string>();
        let districts = new Set<string>();

        const extractFrom = (list: any[]) => {
            list.forEach(item => {
                if (item.department) departments.add(item.department);
                if (item.province) provinces.add(item.province);
                if (item.district) districts.add(item.district);
            });
        };

        if (activeTab === 'DIRESA') extractFrom(visibleDiresas);
        else if (activeTab === 'OGESS') extractFrom(visibleOgess);
        else if (activeTab === 'UNGET') extractFrom(visibleUngets);
        else if (activeTab === 'MICRORED') extractFrom(visibleMicroredes);
        else if (activeTab === 'IPRESS') extractFrom(visibleFacilities);

        return {
            departments: [{ value: '', label: 'Todos los departamentos' }, ...Array.from(departments).sort().map(d => ({ value: d, label: d }))],
            provinces: [{ value: '', label: 'Todas las provincias' }, ...Array.from(provinces).sort().map(p => ({ value: p, label: p }))],
            districts: [{ value: '', label: 'Todos los distritos' }, ...Array.from(districts).sort().map(d => ({ value: d, label: d }))]
        };
    }, [activeTab, visibleDiresas, visibleOgess, visibleUngets, visibleMicroredes, visibleFacilities]);

    const clearAllFilters = () => {
        setFilterDiresaId('');
        setFilterOgessId('');
        setFilterUngetId('');
        setFilterMicroredId('');
        setFilterType('');
        setFilterCategory('');
        setFilterDepartment('');
        setFilterProvince('');
        setFilterDistrict('');
        toast.info('Se han limpiado todos los filtros activos.');
    };

    // Dynamic Select lists reactive to form state and locks
    const ogessOptions = useMemo(() => {
        let list = visibleOgess;
        if (facilityForm.diresaId) {
            list = list.filter(o => o.diresaId === facilityForm.diresaId);
        }
        return list;
    }, [visibleOgess, facilityForm.diresaId]);

    const ungetOptions = useMemo(() => {
        let list = visibleUngets;
        if (facilityForm.ogessId) {
            list = list.filter(u => u.ogessId === facilityForm.ogessId);
        } else if (facilityForm.diresaId) {
            list = list.filter(u => {
                if (u.diresaId === facilityForm.diresaId) return true;
                if (u.ogessId) {
                    const parentOgess = ogess.find(o => o.id === u.ogessId);
                    return parentOgess?.diresaId === facilityForm.diresaId;
                }
                return false;
            });
        }
        return list;
    }, [visibleUngets, facilityForm.ogessId, facilityForm.diresaId, ogess]);

    const microredOptions = useMemo(() => {
        let list = visibleMicroredes;
        if (facilityForm.ungetId) {
            list = list.filter(m => m.ungetId === facilityForm.ungetId);
        }
        return list;
    }, [visibleMicroredes, facilityForm.ungetId]);

    const fetchData = async (silent = false) => {
        if (!silent) setIsLoading(true);
        try {
            const [dir, ogs, ung, mic, facs] = await Promise.all([
                api.getDiresas(),
                api.getOgess(),
                api.getUngets(),
                api.getMicroredes(),
                api.getFacilities()
            ]);
            setDiresas(dir);
            setOgess(ogs);
            setUngets(ung);
            setMicroredes(mic);
            setFacilities(facs);
        } catch (e) {
            console.error("Error fetching organization data:", e);
        } finally {
            if (!silent) setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    // Las conexiones de stock viven en otro módulo y en otra tabla. Se leen aparte a
    // propósito: si esa lectura falla, Establecimientos sigue mostrando la organización y
    // solo se queda sin el estado de conexión.
    useEffect(() => {
        let vigente = true;
        api.getAllUngetConfigs()
            .then(configs => {
                if (!vigente) return;
                setStockConnections(configs || []);
                setConnectionsStatus('ready');
            })
            .catch(e => {
                console.warn("No se pudo leer el estado de conexión de las UNGET:", e);
                if (vigente) setConnectionsStatus('error');
            });
        return () => { vigente = false; };
    }, []);

    /** Estado de conexión por identificador de UNGET. */
    const connectionByUnget = useMemo(
        () => buildUngetConnectionStatus(ungets, stockConnections, { currentUsername: user?.username }),
        [ungets, stockConnections, user?.username]
    );

    /**
     * Cómo pintar el estado de una UNGET.
     *
     * Mientras las conexiones no hayan llegado —o si no se pudieron leer— no se dice «Sin
     * configurar»: esa etiqueta pide actuar, y afirmarla sin saberlo manda al informático a
     * rehacer una conexión que quizá ya existe.
     */
    const getConnectionUi = (ungetId?: string) => {
        if (connectionsStatus !== 'ready') return CONNECTION_STATE_UI_UNKNOWN[connectionsStatus];
        return CONNECTION_STATE_UI[connectionByUnget.get(String(ungetId || ''))?.state || 'sin-conexion'];
    };

    /** Solo se ofrece el acceso a quien puede entrar a Consulta Stock. */
    const canReachStockConnections = hasPermission('SIG_SEARCH');

    const goToStockConnections = () => {
        setSelectedDetailItem(null);
        setSelectedDetailType(null);
        navigateToModule('SIG_SEARCH', INTENT_OPEN_STOCK_CONNECTIONS);
    };

    // --- DIRESA CRUD --- //
    const handleSaveDiresa = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        const savedData = { ...diresaForm };
        const res = await api.saveDiresa(savedData);
        if (res.success) { 
            // Inmediate UI update
            setDiresas(prev => {
                if (savedData.id) {
                    return prev.map(d => d.id === savedData.id ? (savedData as Diresa) : d);
                }
                return [...prev, { ...savedData, id: savedData.id || crypto.randomUUID() } as Diresa];
            });
            toast.success('Guardado correctamente'); 
            setIsDiresaModalOpen(false); 
            await fetchData(true); 
        }
        else toast.error(res.message);
    };
    const handleDeleteDiresa = async (id: string) => {
        setDiresas(prev => prev.filter(d => d.id !== id));
        const res = await api.deleteDiresa(id);
        if (res.success) { toast.success('DIRESA eliminada'); await fetchData(true); }
        else { toast.error(res.message); await fetchData(true); }
    };

    // --- OGESS CRUD --- //
    const handleSaveOgess = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        const savedData = { ...ogessForm };
        const res = await api.saveOgess(savedData);
        if (res.success) { 
            // Inmediate UI update
            setOgess(prev => {
                if (savedData.id) {
                    return prev.map(o => o.id === savedData.id ? (savedData as Ogess) : o);
                }
                return [...prev, { ...savedData, id: savedData.id || crypto.randomUUID() } as Ogess];
            });
            toast.success('Guardado correctamente'); 
            setIsOgessModalOpen(false); 
            await fetchData(true); 
        }
        else toast.error(res.message);
    };
    const handleDeleteOgess = async (id: string) => {
        setOgess(prev => prev.filter(o => o.id !== id));
        const res = await api.deleteOgess(id);
        if (res.success) { toast.success('OGESS eliminada'); await fetchData(true); }
        else { toast.error(res.message); await fetchData(true); }
    };

    // --- UNGET CRUD --- //
    const handleSaveUnget = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        const savedData = { ...ungetForm };
        const res = await api.saveUnget(savedData);
        if (res.success) { 
            // Inmediate UI update
            setUngets(prev => {
                if (savedData.id) {
                    return prev.map(u => u.id === savedData.id ? (savedData as Unget) : u);
                }
                return [...prev, { ...savedData, id: savedData.id || crypto.randomUUID() } as Unget];
            });
            toast.success('Guardado correctamente'); 
            setIsUngetModalOpen(false); 
            await fetchData(true); 
        }
        else toast.error(res.message);
    };
    const handleDeleteUnget = async (id: string) => {
        setUngets(prev => prev.filter(u => u.id !== id));
        const res = await api.deleteUnget(id);
        if (res.success) { toast.success('UNGET eliminada'); await fetchData(true); }
        else { toast.error(res.message); await fetchData(true); }
    };

    // --- MICRORED CRUD --- //
    const handleSaveMicrored = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        const savedData = { ...microredForm };
        const res = await api.saveMicrored(savedData);
        if (res.success) { 
            // Inmediate UI update
            setMicroredes(prev => {
                if (savedData.id) {
                    return prev.map(m => m.id === savedData.id ? (savedData as Microred) : m);
                }
                return [...prev, { ...savedData, id: savedData.id || crypto.randomUUID() } as Microred];
            });
            toast.success('Guardado correctamente'); 
            setIsMicroredModalOpen(false); 
            await fetchData(true); 
        }
        else toast.error(res.message);
    };
    const handleDeleteMicrored = async (id: string) => {
        setMicroredes(prev => prev.filter(m => m.id !== id));
        const res = await api.deleteMicrored(id);
        if (res.success) { toast.success('MICRORED eliminada'); await fetchData(true); }
        else { toast.error(res.message); await fetchData(true); }
    };

    // --- IPRESS CRUD --- //
    const handleMicroredChange = (microredId: string) => {
        let updatedForm = { 
            ...facilityForm, 
            microredId,
            ungetId: '',
            ogessId: '',
            diresaId: '',
            department: ''
        };
        
        if (microredId) {
            const selectedMicrored = microredes.find(m => m.id === microredId);
            if (selectedMicrored && selectedMicrored.ungetId) {
                updatedForm.ungetId = selectedMicrored.ungetId;
                
                const selectedUnget = ungets.find(u => u.id === selectedMicrored.ungetId);
                if (selectedUnget) {
                    let diresaIdToUse = selectedUnget.diresaId;
                    if (selectedUnget.ogessId) {
                        updatedForm.ogessId = selectedUnget.ogessId;
                        
                        const selectedOgess = ogess.find(o => o.id === selectedUnget.ogessId);
                        if (selectedOgess) {
                            updatedForm.diresaId = selectedOgess.diresaId;
                            diresaIdToUse = selectedOgess.diresaId;
                        }
                    } else if (selectedUnget.diresaId) {
                        updatedForm.diresaId = selectedUnget.diresaId;
                    }
                    
                    if (diresaIdToUse) {
                        const selectedDiresa = diresas.find(d => d.id === diresaIdToUse);
                        if (selectedDiresa) {
                            updatedForm.department = selectedDiresa.department || '';
                        }
                    }
                }
            }
        }
        
        setFacilityForm(updatedForm);
    };

    const handleUngetChange = (ungetId: string) => {
        let updatedForm = { 
            ...facilityForm, 
            ungetId,
            ogessId: '',
            diresaId: '',
            department: ''
        };

        if (ungetId) {
            const selectedUnget = ungets.find(u => u.id === ungetId);
            if (selectedUnget) {
                let diresaIdToUse = selectedUnget.diresaId;
                if (selectedUnget.ogessId) {
                    updatedForm.ogessId = selectedUnget.ogessId;
                    const selectedOgess = ogess.find(o => o.id === selectedUnget.ogessId);
                    if (selectedOgess) {
                        updatedForm.diresaId = selectedOgess.diresaId;
                        diresaIdToUse = selectedOgess.diresaId;
                    }
                } else if (selectedUnget.diresaId) {
                    updatedForm.diresaId = selectedUnget.diresaId;
                }

                if (diresaIdToUse) {
                    const selectedDiresa = diresas.find(d => d.id === diresaIdToUse);
                    if (selectedDiresa) {
                        updatedForm.department = selectedDiresa.department || '';
                    }
                }
            }
        }

        setFacilityForm(updatedForm);
    };

    const handleDiresaChange = (diresaId: string) => {
        let updatedForm = { 
            ...facilityForm, 
            diresaId,
            department: ''
        };

        if (diresaId) {
            const selectedDiresa = diresas.find(d => d.id === diresaId);
            if (selectedDiresa) {
                updatedForm.department = selectedDiresa.department || '';
            }
        }
        setFacilityForm(updatedForm);
    };

    const handleOgessChange = (ogessId: string) => {
        let updatedForm = { 
            ...facilityForm, 
            ogessId,
            diresaId: '',
            department: ''
        };

        if (ogessId) {
            const selectedOgess = ogess.find(o => o.id === ogessId);
            if (selectedOgess) {
                updatedForm.diresaId = selectedOgess.diresaId;
                if (selectedOgess.diresaId) {
                    const selectedDiresa = diresas.find(d => d.id === selectedOgess.diresaId);
                    if (selectedDiresa) {
                        updatedForm.department = selectedDiresa.department || '';
                    }
                }
            }
        }
        setFacilityForm(updatedForm);
    };

    /**
     * Prepara el paso 4. Ya no precarga ninguna elección de hoja: la hoja se deduce del
     * código y las pestañas las trae el efecto de arriba en cuanto se conoce la UNGET. Aquí
     * solo se recuperan las columnas que ya tuviera guardadas el establecimiento.
     */
    const prepareFacilityStep4 = async (code: string | undefined, name: string | undefined) => {
        setLinkFacilityCode(code || "");
        setLinkFacilityName(name || "");
        setLinkAvailableSheets([]);
        setLinkSheetsError("");
        setLinkHadPreferences(false);
        setLinkVisibleColumns(DEFAULT_STOCK_COLUMN_KEYS);

        try {
            // Todas las conexiones, no solo las propias: la UNGET del establecimiento puede
            // ser de otro informático y su libro es el que hay que mirar.
            setLinkUngetConfigs(await api.getAllUngetConfigs());
        } catch (e) {
            console.error("Error loading configs:", e);
            try {
                if (user?.username) setLinkUngetConfigs(await api.getUngetConfigs(user.username));
            } catch (err) {
                console.error("Error loading own configs:", err);
            }
        }

        if (code) {
            try {
                const assignments = await api.getMyStockAssignments(code);
                if (assignments && assignments.length > 0) {
                    setLinkHadPreferences(true);
                    if (assignments[0].visibleColumns?.length) {
                        setLinkVisibleColumns(assignments[0].visibleColumns);
                    }
                }
            } catch(e) {
                console.error("Error loading existing stock assignment:", e);
            }
        }
    };

    const handleSaveFacility = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        
        // Una farmacia guarda los datos de su hospital, no los del formulario.
        const padre = isPharmacyType(facilityForm.type) ? findParentFacility(facilityForm.code, facilities) : undefined;
        if (isPharmacyType(facilityForm.type) && !padre) {
            toast.error(`Registre primero la IPRESS ${parentIpressCode(facilityForm.code)}: la farmacia hereda sus datos.`);
            return;
        }
        const form: Partial<HealthFacility> = padre ? inheritFromParent(facilityForm, padre) : facilityForm;
        const sinColumnasPropias = !!padre || (form.type === 'PUESTO_COMUNAL' && !!parentIpressCode(form.code));

        // 1. Save Health Facility First
        const res = await api.saveFacility(form as HealthFacility, editingFacilityOriginalCode || undefined);
        if (res.success) { 
            const finalCode = (form.code || editingFacilityOriginalCode || "").trim();

            // 2. Columnas visibles del stock. El vínculo con la hoja no se guarda: se deduce
            // del código en cada lectura (services/facilitySheetLink.ts).
            const sonLasPorOmision = isDefaultStockColumnSet(linkVisibleColumns);

            // Solo se escribe cuando hay algo que recordar: una elección distinta de la
            // predeterminada, o una fila que ya existía y hay que mantener al día.
            // Farmacias y puestos comunales no tienen columnas propias: usan las de su IPRESS.
            if (!sinColumnasPropias && finalCode && linkVisibleColumns.length > 0 && (linkHadPreferences || !sonLasPorOmision)) {
                const assigRes = await api.saveStockColumnPreferences({
                    adminUsername: user?.username || "",
                    facilityCode: finalCode,
                    // Informativos: quedan como referencia de la última hoja reconocida.
                    sheetName: linkResolved?.sheet?.name || "",
                    sheetUrl: linkConnection?.url || "",
                    ungetId: form.ungetId || undefined,
                    visibleColumns: linkVisibleColumns
                });

                if (!assigRes.success) {
                    toast.error(`La IPRESS se guardó, pero hubo un problema con las columnas visibles del stock: ${assigRes.message}`);
                    return;
                }
            }

            // Immediate reactive update in memory
            const updatedItem: HealthFacility = {
                code: finalCode,
                name: (form.name || '').trim(),
                category: (form.category || '').trim(),
                type: form.type || undefined,
                ungetId: form.ungetId || undefined,
                microredId: form.microredId || undefined,
                ogessId: form.ogessId || undefined,
                diresaId: form.diresaId || undefined,
                legalAddress: form.legalAddress || undefined,
                website: form.website || undefined,
                socialMedia: form.socialMedia || undefined,
                phone: form.phone || undefined,
                email: form.email || undefined,
                department: form.department || undefined,
                province: form.province || undefined,
                district: form.district || undefined
            };

            setFacilities(prev => {
                const orig = editingFacilityOriginalCode || finalCode;
                const idx = prev.findIndex(f => f.code === orig);
                if (idx >= 0) {
                    const next = [...prev];
                    next[idx] = updatedItem;
                    return next;
                }
                return [...prev, updatedItem];
            });

            // Las farmacias de este establecimiento se actualizan solas con sus datos nuevos.
            const farmacias = isPharmacyType(updatedItem.type) ? [] : pharmaciesToSync(updatedItem, facilities);
            if (farmacias.length) {
                const resultados = await Promise.all(farmacias.map(f => api.saveFacility(f, f.code)));
                const fallidas = resultados.filter(r => !r.success).length;
                if (fallidas) toast.warning(`No se pudieron actualizar ${fallidas} de sus ${farmacias.length} farmacias.`);
            }

            toast.success(editingFacilityOriginalCode ? 'IPRESS actualizada correctamente' : 'IPRESS registrada correctamente'); 
            setIsFacilityModalOpen(false); 
            setEditingFacilityOriginalCode(null);
            await fetchData(true); 
        }
        else toast.error(res.message);
    };
    const handleDeleteFacility = async (code: string) => {
        setFacilities(prev => prev.filter(f => f.code !== code));
        const res = await api.deleteFacility(code);
        if (res.success) { toast.success('Establecimiento eliminado'); await fetchData(true); }
        else { toast.error(res.message); await fetchData(true); }
    };

    const getDiresaName = (id?: string) => diresas.find(d => d.id === id)?.name || id || '-';
    const getOgessName = (id?: string) => ogess.find(o => o.id === id)?.name || id || '-';
    const getUngetName = (id?: string) => ungets.find(u => u.id === id)?.name || id || '-';
    const getMicroredName = (id?: string) => microredes.find(m => m.id === id)?.name || id || '-';

    // Premium styling and explorer helpers
    const getCategoryStyle = (cat?: string) => {
        if (!cat) return 'bg-slate-50 text-slate-600 border border-slate-200';
        const c = cat.toUpperCase();
        if (c.startsWith('I-1') || c.startsWith('I-2')) return 'bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold';
        if (c.startsWith('I-3') || c.startsWith('I-4')) return 'bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold';
        if (c.startsWith('II-')) return 'bg-amber-50 text-amber-700 border border-amber-200 font-bold';
        return 'bg-violet-50 text-violet-700 border border-violet-200 font-bold';
    };

    const getTypeStyle = (type?: string) => {
        if (!type) return 'bg-slate-50 text-slate-500 border border-slate-200';
        const t = type.toUpperCase();
        if (t === 'HOSPITAL') return 'bg-rose-50 text-rose-700 border border-rose-200 font-extrabold';
        if (t === 'CENTRO') return 'bg-blue-50 text-blue-700 border border-blue-200 font-bold';
        if (t === 'PUESTO') return 'bg-teal-50 text-teal-700 border border-teal-200 font-bold';
        // El puesto comunal no es un establecimiento del mismo orden: es una farmacia de su
        // IPRESS, así que se distingue en vez de confundirse con el puesto de salud.
        if (t === 'PUESTO_COMUNAL') return 'bg-cyan-50 text-cyan-700 border border-cyan-200 font-bold';
        // Una de las farmacias de un hospital (emergencia, consulta externa…).
        if (t === 'FARMACIA') return 'bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold';
        return 'bg-violet-50 text-violet-700 border border-violet-200 font-medium';
    };

    const handleCopyText = (text?: string, label?: string) => {
        if (!text) return;
        navigator.clipboard.writeText(text);
        setCopiedField(label || text);
        toast.success(`${label || 'Dato'} copiado al portapapeles`);
        setTimeout(() => setCopiedField(null), 1500);
    };

    const getDetailHierarchyNodes = () => {
        if (!selectedDetailItem || !selectedDetailType) return [];
        
        let diresaName = '-';
        let ogessName = '-';
        let ungetVal = '-';
        let microredVal = '-';
        let ipressVal = '-';
        
        if (selectedDetailType === 'DIRESA') {
            diresaName = selectedDetailItem.name;
        } else if (selectedDetailType === 'OGESS') {
            diresaName = getDiresaName(selectedDetailItem.diresaId);
            ogessName = selectedDetailItem.name;
        } else if (selectedDetailType === 'UNGET') {
            diresaName = getDiresaName(selectedDetailItem.diresaId);
            ogessName = getOgessName(selectedDetailItem.ogessId);
            ungetVal = selectedDetailItem.name;
        } else if (selectedDetailType === 'MICRORED') {
            const selectedUnget = ungets.find(u => u.id === selectedDetailItem.ungetId);
            if (selectedUnget) {
                diresaName = getDiresaName(selectedUnget.diresaId);
                ogessName = getOgessName(selectedUnget.ogessId);
                ungetVal = selectedUnget.name;
            }
            microredVal = selectedDetailItem.name;
        } else if (selectedDetailType === 'IPRESS') {
            diresaName = getDiresaName(selectedDetailItem.diresaId);
            ogessName = getOgessName(selectedDetailItem.ogessId);
            ungetVal = getUngetName(selectedDetailItem.ungetId);
            microredVal = getMicroredName(selectedDetailItem.microredId);
            ipressVal = selectedDetailItem.name;
        }
        
        const arr = [
            { label: 'DIRESA', name: diresaName, isCurrent: selectedDetailType === 'DIRESA', isFilled: diresaName !== '-' },
            { label: 'OGESS', name: ogessName, isCurrent: selectedDetailType === 'OGESS', isFilled: ogessName !== '-' },
            { label: 'UNGET', name: ungetVal, isCurrent: selectedDetailType === 'UNGET', isFilled: ungetVal !== '-' },
            { label: 'MICRORED', name: microredVal, isCurrent: selectedDetailType === 'MICRORED', isFilled: microredVal !== '-' },
            { label: 'IPRESS', name: ipressVal, isCurrent: selectedDetailType === 'IPRESS', isFilled: ipressVal !== '-' }
        ];

        return arr.filter(n => n.isFilled);
    };

    const getRelatedStats = () => {
        if (!selectedDetailItem || !selectedDetailType) return null;
        const id = selectedDetailItem.id;
        
        if (selectedDetailType === 'DIRESA') {
            const ogessCount = ogess.filter(o => o.diresaId === id).length;
            const ungetCount = ungets.filter(u => u.diresaId === id || ogess.find(o => o.id === u.ogessId)?.diresaId === id).length;
            const ipressCount = facilities.filter(f => f.diresaId === id).length;
            return [
                { label: 'OGESS Dependientes', value: ogessCount },
                { label: 'UNGET Dependientes', value: ungetCount },
                { label: 'IPRESS Registradas', value: ipressCount }
            ];
        }
        if (selectedDetailType === 'OGESS') {
            const ungetCount = ungets.filter(u => u.ogessId === id).length;
            const ipressCount = facilities.filter(f => f.ogessId === id).length;
            return [
                { label: 'UNGET Dependientes', value: ungetCount },
                { label: 'IPRESS Registradas', value: ipressCount }
            ];
        }
        if (selectedDetailType === 'UNGET') {
            const microredCount = microredes.filter(m => m.ungetId === id).length;
            const ipressCount = facilities.filter(f => f.ungetId === id).length;
            return [
                { label: 'Microredes Dependientes', value: microredCount },
                { label: 'IPRESS Registradas', value: ipressCount }
            ];
        }
        if (selectedDetailType === 'MICRORED') {
            const ipressCount = facilities.filter(f => f.microredId === id).length;
            return [
                { label: 'IPRESS Registradas', value: ipressCount }
            ];
        }
        return null;
    };

    const countCurrentItems = (tabName: string) => {
        if (tabName === 'DIRESA') return finalFilteredDiresas.length;
        if (tabName === 'OGESS') return finalFilteredOgess.length;
        if (tabName === 'UNGET') return finalFilteredUngets.length;
        if (tabName === 'MICRORED') return finalFilteredMicroredes.length;
        if (tabName === 'IPRESS') return finalFilteredFacilities.length;
        return 0;
    };

    const handleOpenEdit = (tab: string, item: any, e: React.MouseEvent) => {
        e.stopPropagation();
        if (tab === 'DIRESA') { setDiresaForm(item); setDiresaModalStep(1); setIsDiresaModalOpen(true); }
        else if (tab === 'OGESS') { setOgessForm(item); setOgessModalStep(1); setIsOgessModalOpen(true); }
        else if (tab === 'UNGET') { setUngetForm(item); setUngetModalStep(1); setIsUngetModalOpen(true); }
        else if (tab === 'MICRORED') { setMicroredForm(item); setIsMicroredModalOpen(true); }
        else if (tab === 'IPRESS') { 
            setEditingFacilityOriginalCode(item.code || null);
            setFacilityForm({ ...item }); 
            setFacilityModalStep(1); 
            setIsFacilityModalOpen(true); 
            prepareFacilityStep4(item.code, item.name);
        }
    };

    const handleConfirmDelete = (tab: string, item: any, e?: React.MouseEvent) => {
        e?.stopPropagation();
        setDeleteTarget({ tab: tab as OrgTab, item });
    };

    // --- ELIMINAR: confirmación con lo que depende del registro ---
    const [deleteTarget, setDeleteTarget] = useState<{ tab: OrgTab; item: any } | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const executeDelete = async () => {
        if (!deleteTarget) return;
        const { tab, item } = deleteTarget;
        setIsDeleting(true);
        try {
            if (tab === 'DIRESA') await handleDeleteDiresa(item.id);
            else if (tab === 'OGESS') await handleDeleteOgess(item.id);
            else if (tab === 'UNGET') await handleDeleteUnget(item.id);
            else if (tab === 'MICRORED') await handleDeleteMicrored(item.id);
            else if (tab === 'IPRESS') await handleDeleteFacility(item.code);
            setDeleteTarget(null);
            setSelectedDetailItem(null);
            setSelectedDetailType(null);
        } finally {
            setIsDeleting(false);
        }
    };
    const deleteDependents = (tab: OrgTab, item: any): string => {
        const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
        if (tab === 'DIRESA') {
            const o = ogess.filter(x => x.diresaId === item.id).length;
            const f = facilities.filter(x => x.diresaId === item.id).length;
            return o || f ? `Dependen de ella ${plural(o, 'OGESS', 'OGESS')} y ${plural(f, 'establecimiento', 'establecimientos')}.` : '';
        }
        if (tab === 'OGESS') {
            const u = ungets.filter(x => x.ogessId === item.id).length;
            const f = facilities.filter(x => x.ogessId === item.id).length;
            return u || f ? `Dependen de ella ${plural(u, 'UNGET', 'UNGET')} y ${plural(f, 'establecimiento', 'establecimientos')}.` : '';
        }
        if (tab === 'UNGET') {
            const m = microredes.filter(x => x.ungetId === item.id).length;
            const f = facilities.filter(x => x.ungetId === item.id).length;
            return m || f ? `Dependen de ella ${plural(m, 'microred', 'microredes')} y ${plural(f, 'establecimiento', 'establecimientos')}.` : '';
        }
        if (tab === 'MICRORED') {
            const f = facilities.filter(x => x.microredId === item.id).length;
            return f ? `${plural(f, 'establecimiento pertenece', 'establecimientos pertenecen')} a esta microred y ${f === 1 ? 'quedará' : 'quedarán'} sin microred.` : '';
        }
        return '';
    };

    const popoverStyle = useMemo(() => {
        if (!activeFilterTriggerRect) return {};
        const width = 285;
        const spacing = 8;
        const triggerBottom = activeFilterTriggerRect.bottom + window.scrollY;
        const triggerLeft = activeFilterTriggerRect.left + window.scrollX;
        
        let top = triggerBottom + spacing;
        let left = triggerLeft;
        
        if (left + width > window.innerWidth - 16) {
            left = window.innerWidth - width - 16;
        }
        if (left < 16) left = 16;
        
        return {
            position: 'absolute' as const,
            top: `${top}px`,
            left: `${left}px`,
            width: `${width}px`,
            zIndex: 9999,
        };
    }, [activeFilterTriggerRect]);

    const filteredOptionsList = useMemo(() => {
        const resetOpt = activeFilterOptions.find(opt => opt.value === '');
        const otherOpts = activeFilterOptions.filter(opt => opt.value !== '');
        
        if (!headerFilterSearch) return activeFilterOptions;
        
        const q = headerFilterSearch.toLowerCase();
        const matched = otherOpts.filter(opt => 
            opt.label.toLowerCase().includes(q)
        );
        
        return resetOpt ? [resetOpt, ...matched] : matched;
    }, [activeFilterOptions, headerFilterSearch]);

    // Abre el formulario para crear un registro del nivel abierto.
    const openCreate = () => {
            if (activeTab === 'DIRESA') { 
                setDiresaForm({}); 
                setDiresaModalStep(1);
                setIsDiresaModalOpen(true); 
            }
            if (activeTab === 'OGESS') { 
                const initialOgess: Partial<Ogess> = {};
                if (!isSuperAdmin && userDiresaId) {
                    initialOgess.diresaId = userDiresaId;
                    const sDiresa = diresas.find(d => d.id === userDiresaId);
                    if (sDiresa) initialOgess.department = sDiresa.department || '';
                }
                setOgessForm(initialOgess); 
                setOgessModalStep(1);
                setIsOgessModalOpen(true); 
            }
            if (activeTab === 'UNGET') { 
                const initialUnget: Partial<Unget> = {};
                if (!isSuperAdmin) {
                    if (userOgessId) {
                        initialUnget.ogessId = userOgessId;
                        const sOgess = ogess.find(o => o.id === userOgessId);
                        if (sOgess) {
                            initialUnget.diresaId = sOgess.diresaId;
                            const sDiresa = diresas.find(d => d.id === sOgess.diresaId);
                            if (sDiresa) initialUnget.department = sDiresa.department || '';
                        }
                    } else if (userDiresaId) {
                        initialUnget.diresaId = userDiresaId;
                        const sDiresa = diresas.find(d => d.id === userDiresaId);
                        if (sDiresa) initialUnget.department = sDiresa.department || '';
                    }
                }
                setUngetForm(initialUnget); 
                setUngetModalStep(1);
                setIsUngetModalOpen(true); 
            }
            if (activeTab === 'MICRORED') { 
                const initialMicrored: Partial<Microred> = {};
                if (!isSuperAdmin && userUngetId) {
                    initialMicrored.ungetId = userUngetId;
                }
                setMicroredForm(initialMicrored); 
                setIsMicroredModalOpen(true); 
            }
            if (activeTab === 'IPRESS') { 
                const initialFacility: Partial<HealthFacility> = {};
                if (!isSuperAdmin) {
                    if (userUngetId) {
                        initialFacility.ungetId = userUngetId;
                        const selectedUnget = ungets.find(u => u.id === userUngetId);
                        if (selectedUnget) {
                            let diresaIdToUse = selectedUnget.diresaId;
                            if (selectedUnget.ogessId) {
                                initialFacility.ogessId = selectedUnget.ogessId;
                                const selectedOgess = ogess.find(o => o.id === selectedUnget.ogessId);
                                if (selectedOgess) {
                                    initialFacility.diresaId = selectedOgess.diresaId;
                                    diresaIdToUse = selectedOgess.diresaId;
                                }
                            } else if (selectedUnget.diresaId) {
                                initialFacility.diresaId = selectedUnget.diresaId;
                            }
                            if (diresaIdToUse) {
                                const selectedDiresa = diresas.find(d => d.id === diresaIdToUse);
                                if (selectedDiresa) {
                                    initialFacility.department = selectedDiresa.department || '';
                                }
                            }
                        }
                    } else if (userOgessId) {
                        initialFacility.ogessId = userOgessId;
                        const selectedOgess = ogess.find(o => o.id === userOgessId);
                        if (selectedOgess) {
                            initialFacility.diresaId = selectedOgess.diresaId;
                            if (selectedOgess.diresaId) {
                                const selectedDiresa = diresas.find(d => d.id === selectedOgess.diresaId);
                                if (selectedDiresa) {
                                    initialFacility.department = selectedDiresa.department || '';
                                }
                            }
                        }
                    } else if (userDiresaId) {
                        initialFacility.diresaId = userDiresaId;
                        const selectedDiresa = diresas.find(d => d.id === userDiresaId);
                        if (selectedDiresa) {
                            initialFacility.department = selectedDiresa.department || '';
                        }
                    }
                }
                setEditingFacilityOriginalCode(null);
                setFacilityForm(initialFacility); 
                setFacilityModalStep(1);
                prepareFacilityStep4("", "");
                setIsFacilityModalOpen(true); 
            }
    };

    // --- Lista: tabla paginada en escritorio, tarjetas que cargan al bajar en el celular ---
    const isDesktop = useIsDesktop();
    // Orden al tocar las cabeceras: sobre las filas ya filtradas y antes de paginar.
    const diresaSort = useTableSort(finalFilteredDiresas, {
        name: (d) => d.name, ruc: (d) => d.ruc, district: (d) => d.district, province: (d) => d.province, department: (d) => d.department,
    });
    const ogessSort = useTableSort(finalFilteredOgess, {
        name: (o) => o.name, code: (o) => o.code, district: (o) => o.district, province: (o) => o.province,
        diresa: (o) => (o.diresaId ? getDiresaName(o.diresaId) : null),
    });
    const ungetSort = useTableSort(finalFilteredUngets, {
        name: (u) => u.name, district: (u) => u.district, province: (u) => u.province,
        ogess: (u) => (u.ogessId ? getOgessName(u.ogessId) : null),
        diresa: (u) => (u.diresaId ? getDiresaName(u.diresaId) : null),
        connection: (u) => getConnectionUi(u.id).label,
    });
    const microredSort = useTableSort(finalFilteredMicroredes, {
        name: (m) => m.name,
        unget: (m) => (m.ungetId ? getUngetName(m.ungetId) : null),
        ogess: (m) => { const pUnget = ungets.find(u => u.id === m.ungetId); return pUnget?.ogessId ? getOgessName(pUnget.ogessId) : null; },
    });
    const facilitySort = useTableSort(finalFilteredFacilities, {
        name: (f) => f.name, category: (f) => f.category, type: (f) => facilityTypeLabel(f.type) || null,
        microred: (f) => (f.microredId ? getMicroredName(f.microredId) : null),
        unget: (f) => (f.ungetId ? getUngetName(f.ungetId) : null),
        ogess: (f) => (f.ogessId ? getOgessName(f.ogessId) : null),
    });
    const orgSorts: Record<OrgTab, { dirOf: (key: never) => SortDir | null; toggle: (key: never) => void }> = {
        DIRESA: diresaSort, OGESS: ogessSort, UNGET: ungetSort, MICRORED: microredSort, IPRESS: facilitySort,
    };
    const orgSortDir = (index: number): SortDir | null => {
        const key = TAB_SORT_KEYS[activeTab][index];
        return key ? (orgSorts[activeTab].dirOf as (k: string) => SortDir | null)(key) : null;
    };
    /** Título de la columna `index` de la tabla activa: botón que ordena, o texto si no se ordena. */
    const orgSortHead = (index: number) => {
        const key = TAB_SORT_KEYS[activeTab][index];
        const label = TAB_HEADS[activeTab][index];
        if (!key) return label;
        return <SortButton label={label} dir={orgSortDir(index)} onClick={() => (orgSorts[activeTab].toggle as (k: string) => void)(key)} />;
    };
    const orgAriaSort = (index: number) => (TAB_SORT_KEYS[activeTab][index] ? ariaSort(orgSortDir(index)) : undefined);
    // Columnas del nivel del usuario y de arriba: no se muestran, siempre dicen lo mismo
    // (a un usuario de UNGET le sobran UNGET y OGESS). La primera columna es el nombre: siempre va.
    const COL_TERRITORY: Record<string, 'DIRESA' | 'OGESS' | 'UNGET' | 'MICRORED'> = { DIRESA: 'DIRESA', OGESS: 'OGESS', UNGET: 'UNGET', Microred: 'MICRORED' };
    const showCol = (tab: OrgTab, index: number) => {
        const territory = index > 0 ? COL_TERRITORY[TAB_HEADS[tab][index]] : undefined;
        return !territory || showsTerritory(jurisdictionLevel, territory, isSuperAdmin);
    };
    const [orgPage, setOrgPage] = useState(1);
    const [ORG_PAGE_SIZE, setOrgPageSize] = usePageSize("establecimientos-admin", DEFAULT_ORG_PAGE_SIZE);
    const orgFilterKey = [activeTab, searchQuery, filterDiresaId, filterOgessId, filterUngetId, filterMicroredId, filterType, filterCategory, filterDepartment, filterProvince, filterDistrict].join('|');
    useEffect(() => setOrgPage(1), [orgFilterKey, diresaSort.sort, ogessSort.sort, ungetSort.sort, microredSort.sort, facilitySort.sort]);
    const currentTotal = countCurrentItems(activeTab);
    useEffect(() => {
        const pages = Math.max(1, Math.ceil(currentTotal / ORG_PAGE_SIZE));
        if (orgPage > pages) setOrgPage(pages);
    }, [orgPage, currentTotal]);
    const pageItems = <T,>(list: T[]) => list.slice((orgPage - 1) * ORG_PAGE_SIZE, orgPage * ORG_PAGE_SIZE);
    const mobileOrgList = useIncrementalCount(currentTotal, orgFilterKey);
    const { tableRef: orgTableRef, floating: orgFloatingHead } = useFloatingTableHead([activeTab, orgPage, currentTotal, isDesktop]);

    // Filtros de cada nivel: en escritorio van en la barra; en el celular, en el panel inferior.
    type FilterField = { key: string; label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void };
    // Los filtros territoriales del nivel del usuario y de arriba no se muestran: siempre son el mismo.
    const TERRITORY_FILTER: Record<string, 'DIRESA' | 'OGESS' | 'UNGET' | 'MICRORED'> = { diresa: 'DIRESA', ogess: 'OGESS', unget: 'UNGET', microred: 'MICRORED' };
    const panelFilters: FilterField[] = ((): FilterField[] => {
        const diresaF: FilterField = { key: 'diresa', label: 'DIRESA', value: filterDiresaId, options: [{ value: '', label: 'Todas las DIRESA' }, ...visibleDiresas.map(d => ({ value: d.id, label: d.name }))], onChange: (v) => { setFilterDiresaId(v); setFilterOgessId(''); setFilterUngetId(''); setFilterMicroredId(''); } };
        const ogessF: FilterField = { key: 'ogess', label: 'OGESS', value: filterOgessId, options: [{ value: '', label: 'Todas las OGESS' }, ...visibleOgess.filter(o => !filterDiresaId || o.diresaId === filterDiresaId).map(o => ({ value: o.id, label: o.name }))], onChange: (v) => { setFilterOgessId(v); setFilterUngetId(''); setFilterMicroredId(''); } };
        const ungetF: FilterField = { key: 'unget', label: 'UNGET', value: filterUngetId, options: [{ value: '', label: 'Todas las UNGET' }, ...visibleUngets.filter(u => !filterOgessId || u.ogessId === filterOgessId).map(u => ({ value: u.id, label: u.name }))], onChange: (v) => { setFilterUngetId(v); setFilterMicroredId(''); } };
        const microredF: FilterField = { key: 'microred', label: 'Microred', value: filterMicroredId, options: [{ value: '', label: 'Todas las microredes' }, ...visibleMicroredes.filter(m => !filterUngetId || m.ungetId === filterUngetId).map(m => ({ value: m.id, label: m.name }))], onChange: setFilterMicroredId };
        const categoryF: FilterField = { key: 'category', label: 'Categoría', value: filterCategory, options: [{ value: '', label: 'Todas las categorías' }, ...['I-1', 'I-2', 'I-3', 'I-4', 'II-1', 'II-2', 'III-1'].map(c => ({ value: c, label: c }))], onChange: setFilterCategory };
        const typeF: FilterField = { key: 'type', label: 'Tipo', value: filterType, options: [{ value: '', label: 'Todos los tipos' }, ...FACILITY_TYPES.map(t => ({ value: t.value, label: t.label }))], onChange: setFilterType };
        const departmentF: FilterField = { key: 'department', label: 'Departamento', value: filterDepartment, options: filterOptions.departments, onChange: setFilterDepartment };
        const provinceF: FilterField = { key: 'province', label: 'Provincia', value: filterProvince, options: filterOptions.provinces, onChange: setFilterProvince };
        const districtF: FilterField = { key: 'district', label: 'Distrito', value: filterDistrict, options: filterOptions.districts, onChange: setFilterDistrict };
        if (activeTab === 'DIRESA') return [departmentF, provinceF, districtF];
        if (activeTab === 'OGESS') return [diresaF, provinceF, districtF];
        if (activeTab === 'UNGET') return [diresaF, ogessF, provinceF, districtF];
        if (activeTab === 'MICRORED') return [ogessF, ungetF];
        return [ogessF, ungetF, microredF, categoryF, typeF];
    })().filter(f => !TERRITORY_FILTER[f.key] || showsTerritory(jurisdictionLevel, TERRITORY_FILTER[f.key], isSuperAdmin));
    // Etiquetas de los filtros aplicados (de cualquier nivel: los filtros son comunes a todos).
    const activeFilterChips = [
        { key: 'diresa', label: 'DIRESA', value: filterDiresaId && getDiresaName(filterDiresaId), clear: () => { setFilterDiresaId(''); setFilterOgessId(''); setFilterUngetId(''); setFilterMicroredId(''); } },
        { key: 'ogess', label: 'OGESS', value: filterOgessId && getOgessName(filterOgessId), clear: () => { setFilterOgessId(''); setFilterUngetId(''); setFilterMicroredId(''); } },
        { key: 'unget', label: 'UNGET', value: filterUngetId && getUngetName(filterUngetId), clear: () => { setFilterUngetId(''); setFilterMicroredId(''); } },
        { key: 'microred', label: 'Microred', value: filterMicroredId && getMicroredName(filterMicroredId), clear: () => setFilterMicroredId('') },
        { key: 'category', label: 'Categoría', value: filterCategory, clear: () => setFilterCategory('') },
        { key: 'type', label: 'Tipo', value: filterType && facilityTypeLabel(filterType), clear: () => setFilterType('') },
        { key: 'department', label: 'Departamento', value: filterDepartment, clear: () => setFilterDepartment('') },
        { key: 'province', label: 'Provincia', value: filterProvince, clear: () => setFilterProvince('') },
        { key: 'district', label: 'Distrito', value: filterDistrict, clear: () => setFilterDistrict('') },
    ].filter(c => c.value);

    const openDetail = (tab: OrgTab, item: any) => { setSelectedDetailItem(item); setSelectedDetailType(tab); };

    // Tarjeta del celular: al tocarla se abre el detalle (desde ahí se edita o elimina).
    const renderMobileCards = (tab: OrgTab, list: any[]) => {
        const Icon = TAB_ICON[tab];
        return (
            <div className="space-y-2.5 md:hidden">
                {list.slice(0, mobileOrgList.count).map((item: any) => {
                    let sub = '';
                    let sub2 = '';
                    let chip: React.ReactNode = null;
                    if (tab === 'DIRESA') { sub = [item.ruc && `RUC ${item.ruc}`, item.department].filter(Boolean).join(' · '); }
                    // Las mismas columnas que la tabla: lo del nivel del usuario y de arriba no se repite.
                    if (tab === 'OGESS') { sub = [item.code, item.province].filter(Boolean).join(' · '); sub2 = showCol('OGESS', 4) ? getDiresaName(item.diresaId) : ''; }
                    if (tab === 'UNGET') {
                        sub = showCol('UNGET', 3) ? getOgessName(item.ogessId) : [item.district, item.province].filter(Boolean).join(' · ');
                        const ui = getConnectionUi(item.id);
                        chip = <span className={`mt-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${ui.chip}`}><ui.Icon className="h-3 w-3" />{ui.label}</span>;
                    }
                    if (tab === 'MICRORED') {
                        if (showCol('MICRORED', 1)) sub = getUngetName(item.ungetId);
                        else { const n = visibleFacilities.filter(f => f.microredId === item.id).length; sub = `${n} ${n === 1 ? 'establecimiento' : 'establecimientos'}`; }
                    }
                    if (tab === 'IPRESS') { sub = [item.code, item.category, facilityTypeLabel(item.type)].filter(Boolean).join(' · '); sub2 = item.microredId && showCol('IPRESS', 3) ? getMicroredName(item.microredId) : !item.microredId && showCol('IPRESS', 4) ? getUngetName(item.ungetId) : ''; }
                    return (
                        <button
                            key={item.id || item.code}
                            type="button"
                            onClick={() => openDetail(tab, item)}
                            className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-sm active:bg-slate-50"
                        >
                            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700"><Icon className="h-5 w-5" /></span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-[15px] font-bold text-slate-900">{item.name}</span>
                                {sub && <span className="block truncate text-[13px] text-slate-500">{sub}</span>}
                                {sub2 && <span className="block truncate text-[13px] text-slate-500">{sub2}</span>}
                                {chip}
                            </span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                        </button>
                    );
                })}
                <LoadMoreSentinel hasMore={mobileOrgList.hasMore} onLoadMore={mobileOrgList.loadMore} shown={mobileOrgList.count} total={list.length} itemLabel="registros" />
            </div>
        );
    };

    return (
        <div className="space-y-4 pb-24 pt-1 md:space-y-5 md:pb-6 md:pt-4 animate-in fade-in">
            {/* Niveles: pestañas con subrayado en escritorio; fila deslizable en el celular */}
            {availableTabs.length === 0 ? (
                <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-500">
                    <ShieldAlert className="h-4 w-4 text-slate-400" />
                    No tiene accesos asignados a esta sección de la jurisdicción territorial.
                </div>
            ) : (
                <div role="tablist" className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 hide-scrollbar md:mx-0 md:gap-1 md:overflow-visible md:border-b md:border-slate-200 md:px-0 md:pb-0">
                    {(availableTabs as OrgTab[]).map(tab => {
                        const isActive = activeTab === tab;
                        const count = countCurrentItems(tab);
                        const Icon = TAB_ICON[tab];
                        return (
                            <button
                                key={tab}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                onClick={() => { setActiveTab(tab); setSearchQuery(''); }}
                                className={`flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13.5px] font-bold transition-colors md:-mb-px md:h-auto md:gap-2 md:rounded-none md:border-0 md:border-b-2 md:px-4 md:py-3 ${
                                    isActive
                                        ? 'border-teal-600 bg-teal-600 text-white md:border-teal-600 md:bg-transparent md:text-teal-700'
                                        : 'border-slate-200 bg-white text-slate-600 md:border-transparent md:bg-transparent md:text-slate-500 md:hover:text-slate-800'
                                }`}
                            >
                                <Icon className="hidden h-4 w-4 md:block" />
                                {TAB_LABEL[tab]}
                                <span className={`text-[12px] md:rounded-full md:px-2 md:py-0.5 md:text-[11px] md:font-black ${isActive ? 'text-teal-100 md:bg-teal-600 md:text-white' : 'text-slate-400 md:bg-slate-200 md:text-slate-600'}`}>{count}</span>
                            </button>
                        );
                    })}
                    {canAddActiveTab && canFac.create && isDesktop && (
                        <button
                            type="button"
                            onClick={openCreate}
                            className="mb-2 ml-auto flex h-10 shrink-0 items-center gap-2 self-center rounded-xl bg-teal-600 px-4 text-sm font-bold text-white transition-colors hover:bg-teal-700"
                        >
                            <Plus className="h-4 w-4" /> {TAB_NEW[activeTab]}
                        </button>
                    )}
                </div>
            )}

            {availableTabs.length > 0 && (
                <>
                    {/* Barra: buscador, filtros y nuevo (en el celular, fija arriba al bajar) */}
                    <div ref={searchBar.ref} style={searchBar.style} className={`${stickyBarClass} flex items-center gap-2 md:static md:flex-wrap`}>
                        <div className={`${tableSearchBoxClass} md:min-w-[200px]`}>
                            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                placeholder="Buscar por nombre o código…"
                                aria-label={`Buscar ${TAB_LABEL[activeTab] === TAB_LABEL[activeTab].toUpperCase() ? TAB_LABEL[activeTab] : TAB_LABEL[activeTab].toLowerCase()}`}
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-10 text-sm text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-100 md:h-10"
                            />
                            {searchQuery && (
                                <button type="button" onClick={() => setSearchQuery('')} aria-label="Borrar búsqueda" className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                        {isDesktop ? (
                            <>
                                {panelFilters.map(f => (
                                    <div key={f.key} className="w-40 shrink-0" title={f.label}>
                                        <CustomSelect className={`h-10 text-[13px] ${f.value ? '!border-teal-300 !bg-teal-50 !text-teal-800' : ''}`} value={f.value} onChange={f.onChange} options={f.options} />
                                    </div>
                                ))}
                                {hasActiveFilters && (
                                    <button type="button" onClick={clearAllFilters} className="flex h-10 shrink-0 items-center gap-1 px-2 text-[13px] font-bold text-teal-700 hover:text-teal-900">
                                        <X className="h-3.5 w-3.5" /> Limpiar
                                    </button>
                                )}
                            </>
                        ) : panelFilters.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setIsFilterPaneOpen(true)}
                                aria-label="Filtros"
                                className={`flex h-11 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-bold transition-colors ${hasActiveFilters ? 'border-teal-200 bg-teal-50 text-teal-800' : 'border-slate-200 bg-white text-slate-700'}`}
                            >
                                <SlidersHorizontal className="h-4 w-4 text-slate-500" />
                                {activeFilterChips.length > 0 && (
                                    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-teal-600 px-1 text-[10px] font-black text-white">{activeFilterChips.length}</span>
                                )}
                            </button>
                        )}
                    </div>

                    {!isDesktop && activeFilterChips.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                            {activeFilterChips.map(c => (
                                <span key={c.key} className="flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 py-1 pl-3 pr-1 text-[12.5px] font-bold text-teal-800">
                                    {c.label}: {c.value}
                                    <button type="button" onClick={c.clear} aria-label={`Quitar filtro ${c.label}`} className="grid h-6 w-6 place-items-center rounded-full hover:bg-teal-100"><X className="h-3.5 w-3.5" /></button>
                                </span>
                            ))}
                            <button type="button" onClick={clearAllFilters} className="text-[12.5px] font-bold text-teal-700 hover:text-teal-900">Limpiar</button>
                        </div>
                    )}

                    <BottomSheet open={isFilterPaneOpen && !isDesktop} title="Filtros" onClose={() => setIsFilterPaneOpen(false)}>
                        <div className="space-y-4">
                            {panelFilters.map(f => (
                                <div key={f.key}>
                                    <span className="mb-1.5 block text-xs font-black text-slate-700">{f.label}</span>
                                    <CustomSelect className="h-11 text-sm" value={f.value} onChange={f.onChange} options={f.options} />
                                </div>
                            ))}
                            <div className="flex gap-2 pt-2">
                                <button type="button" onClick={clearAllFilters} className="h-11 flex-1 rounded-xl border border-slate-200 text-sm font-bold text-slate-700">Limpiar</button>
                                <button type="button" onClick={() => setIsFilterPaneOpen(false)} className="h-11 flex-1 rounded-xl bg-teal-600 text-sm font-bold text-white">
                                    Ver {currentTotal} {currentTotal === 1 ? 'registro' : 'registros'}
                                </button>
                            </div>
                        </div>
                    </BottomSheet>

                    {canAddActiveTab && canFac.create && !isDesktop && <FloatingActionButton icon={<Plus />} label={TAB_NEW[activeTab]} onClick={openCreate} />}

                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm max-md:border-0 max-md:bg-transparent max-md:shadow-none">
                    <FloatingTableHead state={orgFloatingHead} padding="px-4" cells={TAB_HEADS[activeTab].map((label, index) => ({ key: label + index, index, content: orgSortHead(index), align: label === 'Acciones' ? 'right' as const : 'left' as const })).filter(cell => showCol(activeTab, cell.index))} />
                    {/* Interactive Registry tables & list representations */}
                    <div className="w-full">
                        {/* Empty state conditional */}
                        {((activeTab === 'DIRESA' && finalFilteredDiresas.length === 0) ||
                          (activeTab === 'OGESS' && finalFilteredOgess.length === 0) ||
                          (activeTab === 'UNGET' && finalFilteredUngets.length === 0) ||
                          (activeTab === 'MICRORED' && finalFilteredMicroredes.length === 0) ||
                          (activeTab === 'IPRESS' && finalFilteredFacilities.length === 0)) ? (
                            <div className="text-center py-16 px-4 space-y-4">
                                <div className="h-16 w-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto text-slate-400">
                                    <Info className="h-8 w-8" />
                                </div>
                                <div className="space-y-1">
                                    <h3 className="font-extrabold text-slate-800 text-lg">No se encontraron resultados</h3>
                                    <p className="text-sm text-slate-500 max-w-sm mx-auto">Prueba modulando tus filtros o cambiando tu búsqueda de texto para encontrar el registro deseado.</p>
                                </div>
                                {hasActiveFilters && (
                                    <button 
                                        onClick={clearAllFilters}
                                        className="px-4 py-2 bg-teal-50 text-teal-700 hover:bg-teal-100 text-xs font-bold rounded-xl border border-teal-200 transition"
                                    >
                                        Restaurar filtros de búsqueda
                                    </button>
                                )}
                            </div>
                        ) : (
                            <>
                                {/* 1. DIRESA Tab views */}
                                {activeTab === 'DIRESA' && (
                                    <>
                                        {/* Desktop Premium Table */}
                                        <div className="hidden md:block overflow-x-auto">
                                            <table ref={orgTableRef} className="w-full text-left text-sm border-collapse">
                                                <thead>
                                                    <tr className="bg-slate-50/50 text-slate-500 border-b border-slate-100 text-[10px] font-black uppercase tracking-wider">
                                                        <th aria-sort={orgAriaSort(0)} className="p-4 px-6">{orgSortHead(0)}</th>
                                                        <th aria-sort={orgAriaSort(1)} className="p-4">{orgSortHead(1)}</th>
                                                        <th aria-sort={orgAriaSort(2)} className="p-4">{orgSortHead(2)}</th>
                                                        <th aria-sort={orgAriaSort(3)} className="p-4">{orgSortHead(3)}</th>
                                                        <th aria-sort={orgAriaSort(4)} className="p-4">{orgSortHead(4)}</th>
                                                        <th aria-sort={orgAriaSort(5)} className="p-4 text-right pr-6">{orgSortHead(5)}</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {pageItems(diresaSort.sorted).map(d => (
                                                        <tr 
                                                            key={d.id} 
                                                            onClick={() => { setSelectedDetailItem(d); setSelectedDetailType('DIRESA'); }}
                                                            className="hover:bg-slate-50/60 cursor-pointer transition group"
                                                        >
                                                            <td className="p-4 px-6 font-extrabold text-slate-800 group-hover:text-teal-700 transition flex items-center gap-2">
                                                                <div className="w-1.5 h-6 bg-teal-500/0 group-hover:bg-teal-500 rounded-sm -ml-2.5 transition-all duration-300" />
                                                                <ShieldCheck className="h-4 w-4 text-slate-400 group-hover:text-teal-600 transition" />
                                                                <span>{d.name}</span>
                                                            </td>
                                                            <td className="p-4 font-mono text-xs font-semibold text-slate-600">{d.ruc || '-'}</td>
                                                            <td className="p-4 text-slate-600 font-medium">{d.district || '-'}</td>
                                                            <td className="p-4 text-slate-600 font-medium">{d.province || '-'}</td>
                                                            <td className="p-4 text-slate-600 font-medium">{d.department || '-'}</td>
                                                            <td className="p-4 flex gap-2 justify-end pr-6">
                                                                {canFac.edit && (<button 
                                                                    onClick={(e) => handleOpenEdit('DIRESA', d, e)} 
                                                                    className="p-2 text-slate-400 hover:text-teal-600 hover:bg-teal-50 border border-slate-100 rounded-xl shadow-sm transition cursor-pointer"
                                                                >
                                                                    <Edit className="h-3.5 w-3.5" />
                                                                </button>)}
                                                                {isSuperAdmin && canFac.delete && (
                                                                    <button 
                                                                        onClick={(e) => handleConfirmDelete('DIRESA', d, e)} 
                                                                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-100 rounded-xl shadow-sm transition cursor-pointer"
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                    </button>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>

                                        {renderMobileCards('DIRESA', diresaSort.sorted)}
                                    </>
                                )}
                                
                                {/* 2. OGESS Tab views */}
                                {activeTab === 'OGESS' && (
                                    <>
                                        {/* Desktop Premium Table */}
                                        <div className="hidden md:block overflow-x-auto">
                                            <table ref={orgTableRef} className="w-full text-left text-sm border-collapse">
                                                <thead>
                                                    <tr className="bg-slate-50/50 text-slate-500 border-b border-slate-100 text-[10px] font-black uppercase tracking-wider">
                                                        <th aria-sort={orgAriaSort(0)} className="p-4 px-6">{orgSortHead(0)}</th>
                                                        <th aria-sort={orgAriaSort(1)} className="p-4">{orgSortHead(1)}</th>
                                                        <th aria-sort={orgAriaSort(2)} className="p-4">{orgSortHead(2)}</th>
                                                        <th aria-sort={orgAriaSort(3)} className="p-4">{orgSortHead(3)}</th>
                                                        {showCol('OGESS', 4) && <th aria-sort={orgAriaSort(4)} className="p-4">{orgSortHead(4)}</th>}
                                                        <th aria-sort={orgAriaSort(5)} className="p-4 text-right pr-6">{orgSortHead(5)}</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {pageItems(ogessSort.sorted).map(o => (
                                                        <tr 
                                                            key={o.id} 
                                                            onClick={() => { setSelectedDetailItem(o); setSelectedDetailType('OGESS'); }}
                                                            className="hover:bg-slate-50/60 cursor-pointer transition group"
                                                        >
                                                            <td className="p-4 px-6 font-extrabold text-slate-800 group-hover:text-teal-700 transition flex items-center gap-2">
                                                                <div className="w-1.5 h-6 bg-teal-500/0 group-hover:bg-teal-500 rounded-sm -ml-2.5 transition-all duration-300" />
                                                                <Activity className="h-4 w-4 text-slate-400 group-hover:text-teal-600 transition animate-pulse" />
                                                                <span>{o.name}</span>
                                                            </td>
                                                            <td className="p-4 font-mono text-xs text-slate-600 font-semibold">{o.code || '-'} / {o.ruc || '-'}</td>
                                                            <td className="p-4 text-slate-600 font-medium">{o.district || '-'}</td>
                                                            <td className="p-4 text-slate-600 font-medium">{o.province || '-'}</td>
                                                            {showCol('OGESS', 4) && (<td className="p-4">
                                                                <span className="bg-teal-50 text-teal-800 px-2 py-0.5 rounded-lg text-xs font-bold border border-teal-100">{getDiresaName(o.diresaId)}</span>
                                                            </td>)}
                                                            <td className="p-4 flex gap-2 justify-end pr-6">
                                                                {canFac.edit && (<button 
                                                                    onClick={(e) => handleOpenEdit('OGESS', o, e)} 
                                                                    className="p-2 text-slate-400 hover:text-teal-600 hover:bg-teal-50 border border-slate-100 rounded-xl shadow-sm transition cursor-pointer"
                                                                >
                                                                    <Edit className="h-3.5 w-3.5" />
                                                                </button>)}
                                                                {isSuperAdmin && canFac.delete && (
                                                                    <button 
                                                                        onClick={(e) => handleConfirmDelete('OGESS', o, e)} 
                                                                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-100 rounded-xl shadow-sm transition cursor-pointer"
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                    </button>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>

                                        {renderMobileCards('OGESS', ogessSort.sorted)}
                                    </>
                                )}

                                {/* 3. UNGET Tab views */}
                                {activeTab === 'UNGET' && (
                                    <>
                                        {/* Desktop Premium Table */}
                                        <div className="hidden md:block overflow-x-auto">
                                            <table ref={orgTableRef} className="w-full text-left text-sm border-collapse">
                                                <thead>
                                                    <tr className="bg-slate-50/50 text-slate-500 border-b border-slate-100 text-[10px] font-black uppercase tracking-wider">
                                                        <th aria-sort={orgAriaSort(0)} className="p-4 px-6">{orgSortHead(0)}</th>
                                                        <th aria-sort={orgAriaSort(1)} className="p-4">{orgSortHead(1)}</th>
                                                        <th aria-sort={orgAriaSort(2)} className="p-4">{orgSortHead(2)}</th>
                                                        {showCol('UNGET', 3) && <th aria-sort={orgAriaSort(3)} className="p-4">{orgSortHead(3)}</th>}
                                                        {showCol('UNGET', 4) && <th aria-sort={orgAriaSort(4)} className="p-4">{orgSortHead(4)}</th>}
                                                        <th aria-sort={orgAriaSort(5)} className="p-4">{orgSortHead(5)}</th>
                                                        <th aria-sort={orgAriaSort(6)} className="p-4 text-right pr-6">{orgSortHead(6)}</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {pageItems(ungetSort.sorted).map(u => (
                                                        <tr 
                                                            key={u.id} 
                                                            onClick={() => { setSelectedDetailItem(u); setSelectedDetailType('UNGET'); }}
                                                            className="hover:bg-slate-50/60 cursor-pointer transition group"
                                                        >
                                                            <td className="p-4 px-6 font-extrabold text-slate-800 group-hover:text-teal-700 transition flex items-center gap-2">
                                                                <div className="w-1.5 h-6 bg-teal-500/0 group-hover:bg-teal-500 rounded-sm -ml-2.5 transition-all duration-300" />
                                                                <Building2 className="h-4 w-4 text-slate-400 group-hover:text-teal-600 transition" />
                                                                <span>{u.name}</span>
                                                            </td>
                                                            <td className="p-4 text-slate-600 font-medium">{u.district || '-'}</td>
                                                            <td className="p-4 text-slate-600 font-medium">{u.province || '-'}</td>
                                                            {showCol('UNGET', 3) && <td className="p-4 text-slate-700 font-semibold">{getOgessName(u.ogessId)}</td>}
                                                            {showCol('UNGET', 4) && (<td className="p-4">
                                                                <span className="bg-teal-50 text-teal-800 px-2 py-0.5 rounded-lg text-xs font-bold border border-teal-100">{getDiresaName(u.diresaId)}</span>
                                                            </td>)}
                                                            <td className="p-4">
                                                                {(() => {
                                                                    const ui = getConnectionUi(u.id);
                                                                    return (
                                                                        <span
                                                                            title={ui.hint}
                                                                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-xs font-bold border whitespace-nowrap ${ui.chip}`}
                                                                        >
                                                                            <ui.Icon className="h-3 w-3 shrink-0" />
                                                                            {ui.label}
                                                                        </span>
                                                                    );
                                                                })()}
                                                            </td>
                                                            <td className="p-4 flex gap-2 justify-end pr-6">
                                                                {canFac.edit && (<button 
                                                                    onClick={(e) => handleOpenEdit('UNGET', u, e)} 
                                                                    className="p-2 text-slate-400 hover:text-teal-600 hover:bg-teal-50 border border-slate-100 rounded-xl shadow-sm transition cursor-pointer"
                                                                >
                                                                    <Edit className="h-3.5 w-3.5" />
                                                                </button>)}
                                                                {isSuperAdmin && canFac.delete && (
                                                                    <button 
                                                                        onClick={(e) => handleConfirmDelete('UNGET', u, e)} 
                                                                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-100 rounded-xl shadow-sm transition cursor-pointer"
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                    </button>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>

                                        {renderMobileCards('UNGET', ungetSort.sorted)}
                                    </>
                                )}

                                {/* 4. MICRORED Tab views */}
                                {activeTab === 'MICRORED' && (
                                    <>
                                        {/* Desktop Premium Table */}
                                        <div className="hidden md:block overflow-x-auto">
                                            <table ref={orgTableRef} className="w-full text-left text-sm border-collapse">
                                                <thead>
                                                    <tr className="bg-slate-50/50 text-slate-500 border-b border-slate-100 text-[10px] font-black uppercase tracking-wider">
                                                        <th aria-sort={orgAriaSort(0)} className="p-4 px-6">{orgSortHead(0)}</th>
                                                        {showCol('MICRORED', 1) && <th aria-sort={orgAriaSort(1)} className="p-4">{orgSortHead(1)}</th>}
                                                        {showCol('MICRORED', 2) && <th aria-sort={orgAriaSort(2)} className="p-4">{orgSortHead(2)}</th>}
                                                        <th aria-sort={orgAriaSort(3)} className="p-4 text-right pr-6">{orgSortHead(3)}</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {pageItems(microredSort.sorted).map(m => {
                                                        const pUnget = ungets.find(u => u.id === m.ungetId);
                                                        return (
                                                            <tr 
                                                                key={m.id} 
                                                                onClick={() => { setSelectedDetailItem(m); setSelectedDetailType('MICRORED'); }}
                                                                className="hover:bg-slate-50/60 cursor-pointer transition group"
                                                            >
                                                                <td className="p-4 px-6 font-extrabold text-slate-800 group-hover:text-teal-700 transition flex items-center gap-2">
                                                                    <div className="w-1.5 h-6 bg-teal-500/0 group-hover:bg-teal-500 rounded-sm -ml-2.5 transition-all duration-300" />
                                                                    <Network className="h-4 w-4 text-slate-400 group-hover:text-teal-600 transition" />
                                                                    <span>{m.name}</span>
                                                                </td>
                                                                {showCol('MICRORED', 1) && <td className="p-4 text-slate-700 font-semibold">{getUngetName(m.ungetId)}</td>}
                                                                {showCol('MICRORED', 2) && (<td className="p-4">
                                                                    <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-lg text-xs font-bold">{pUnget ? getOgessName(pUnget.ogessId) : '-'}</span>
                                                                </td>)}
                                                                <td className="p-4 flex gap-2 justify-end pr-6">
                                                                    {canFac.edit && (<button 
                                                                        onClick={(e) => handleOpenEdit('MICRORED', m, e)} 
                                                                        className="p-2 text-slate-400 hover:text-teal-600 hover:bg-teal-50 border border-slate-100 rounded-xl shadow-sm transition cursor-pointer"
                                                                    >
                                                                        <Edit className="h-3.5 w-3.5" />
                                                                    </button>)}
                                                                    {isSuperAdmin && canFac.delete && (
                                                                        <button 
                                                                            onClick={(e) => handleConfirmDelete('MICRORED', m, e)} 
                                                                            className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-100 rounded-xl shadow-sm transition cursor-pointer"
                                                                        >
                                                                            <Trash2 className="h-3.5 w-3.5" />
                                                                        </button>
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>

                                        {renderMobileCards('MICRORED', microredSort.sorted)}
                                    </>
                                )}

                                {/* 5. IPRESS Tab views */}
                                {activeTab === 'IPRESS' && (
                                    <>
                                        {/* Desktop Premium Table */}
                                        <div className="hidden md:block overflow-x-auto">
                                            <table ref={orgTableRef} className="w-full text-left text-sm border-collapse">
                                                <thead>
                                                    <tr className="bg-slate-50/50 text-slate-500 border-b border-slate-100 text-[10px] font-black uppercase tracking-wider">
                                                        <th aria-sort={orgAriaSort(0)} className="p-4 px-6">{orgSortHead(0)}</th>
                                                        <th aria-sort={orgAriaSort(1)} className="p-4">{orgSortHead(1)}</th>
                                                        <th aria-sort={orgAriaSort(2)} className="p-4">{orgSortHead(2)}</th>
                                                        {showCol('IPRESS', 3) && <th aria-sort={orgAriaSort(3)} className="p-4">{orgSortHead(3)}</th>}
                                                        {showCol('IPRESS', 4) && <th aria-sort={orgAriaSort(4)} className="p-4">{orgSortHead(4)}</th>}
                                                        {showCol('IPRESS', 5) && <th aria-sort={orgAriaSort(5)} className="p-4">{orgSortHead(5)}</th>}
                                                        <th aria-sort={orgAriaSort(6)} className="p-4 text-right pr-6">{orgSortHead(6)}</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {pageItems(facilitySort.sorted).map(f => (
                                                        <tr 
                                                            key={f.code} 
                                                            onClick={() => { setSelectedDetailItem(f); setSelectedDetailType('IPRESS'); }}
                                                            className="hover:bg-slate-50/60 cursor-pointer transition group"
                                                        >
                                                            <td className="p-4 px-6 font-extrabold text-slate-800 group-hover:text-teal-700 transition flex items-center gap-2">
                                                                <div className="w-1.5 h-6 bg-teal-500/0 group-hover:bg-teal-500 rounded-sm -ml-2.5 transition-all duration-300" />
                                                                <MapPin className="h-4 w-4 text-slate-400 group-hover:text-teal-600 transition" />
                                                                <span className="min-w-0">
                                                                    <span className="block">{f.name}</span>
                                                                    <span className="block font-mono text-xs font-semibold text-slate-500">{f.code}</span>
                                                                </span>
                                                            </td>
                                                            <td className="p-4">
                                                                <span className={`px-2.5 py-0.5 rounded-full text-[10px] uppercase font-black tracking-wide border ${getCategoryStyle(f.category)}`}>
                                                                    {f.category || '-'}
                                                                </span>
                                                            </td>
                                                            <td className="p-4">
                                                                <span className={`px-2 py-0.5 rounded-lg text-[10px] uppercase border ${getTypeStyle(f.type)}`}>
                                                                    {facilityTypeLabel(f.type) || '-'}
                                                                </span>
                                                            </td>
                                                            {showCol('IPRESS', 3) && <td className="p-4 text-slate-600 font-semibold">{getMicroredName(f.microredId)}</td>}
                                                            {showCol('IPRESS', 4) && <td className="p-4 text-slate-600 font-semibold">{getUngetName(f.ungetId)}</td>}
                                                            {showCol('IPRESS', 5) && <td className="p-4 text-slate-500 font-medium">{getOgessName(f.ogessId)}</td>}
                                                            <td className="p-4 flex gap-2 justify-end pr-6">
                                                                {canFac.edit && (<button 
                                                                    onClick={(e) => handleOpenEdit('IPRESS', f, e)} 
                                                                    className="p-2 text-slate-400 hover:text-teal-600 hover:bg-teal-50 border border-slate-100 rounded-xl shadow-sm transition cursor-pointer"
                                                                >
                                                                    <Edit className="h-3.5 w-3.5" />
                                                                </button>)}
                                                                {isSuperAdmin && canFac.delete && (
                                                                    <button 
                                                                        onClick={(e) => handleConfirmDelete('IPRESS', f, e)} 
                                                                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-100 rounded-xl shadow-sm transition cursor-pointer"
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                    </button>
                                                                )}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>

                                        {renderMobileCards('IPRESS', facilitySort.sorted)}
                                    </>
                                )}
                            </>
                        )}
                    </div>
                    {isDesktop && <TablePagination page={orgPage} pageSize={ORG_PAGE_SIZE} total={currentTotal} onPageChange={setOrgPage} onPageSizeChange={setOrgPageSize} itemLabel="registros" />}
                </div>
                </>
            )}

            {/* Detalle «premium»: en escritorio, panel oscuro con la jurisdicción a la izquierda; en el
                celular, cabecera oscura compacta y todo lo demás en bloques claros. */}
            {selectedDetailItem && selectedDetailType && (() => {
                const item = selectedDetailItem;
                const tab = selectedDetailType as OrgTab;
                const close = () => { setSelectedDetailItem(null); setSelectedDetailType(null); };
                const nodes = getDetailHierarchyNodes();
                const stats = getRelatedStats();
                const hasCode = !['DIRESA', 'UNGET', 'MICRORED'].includes(tab) && !!item.code;
                const empty = <span className="font-normal text-slate-400">No registrado</span>;
                const nodeLabel = (label: string) => label === 'IPRESS' ? 'Establecimiento' : label === 'MICRORED' ? 'Microred' : label;
                const statLabel = (label: string) => label
                    .replace('IPRESS Registradas', 'Establecimientos')
                    .replace(' Dependientes', '')
                    .replace('Microredes', 'Microredes');

                const darkPanel = (
                    <>
                        <span className="w-fit rounded-full border border-teal-400/30 bg-teal-400/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest text-teal-300">{TAB_SINGULAR[tab]}</span>
                        <h3 className="mt-3 text-[22px] font-black leading-tight text-white">{item.name}</h3>
                        {(item.code || item.category || item.type) && (
                            <div className="mt-3 flex flex-wrap gap-1.5">
                                {item.code && <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[12px] font-bold text-white">{item.code}</span>}
                                {item.category && <span className="rounded-md border border-teal-400/30 bg-teal-400/15 px-2 py-0.5 text-[12px] font-bold text-teal-200">{item.category}</span>}
                                {item.type && <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[12px] font-bold text-slate-200">{facilityTypeLabel(item.type)}</span>}
                            </div>
                        )}

                        <div className="mt-6">
                            <p className="mb-3 text-[10px] font-black uppercase tracking-widest text-slate-400">Jurisdicción</p>
                            {nodes.map((node, index) => {
                                const last = index === nodes.length - 1;
                                return (
                                    <div key={index} className="relative flex gap-3 pb-4 last:pb-0">
                                        <span className="relative flex w-3.5 shrink-0 justify-center pt-1">
                                            <span className={`z-10 h-3 w-3 rounded-full ${node.isCurrent ? 'bg-teal-400 ring-4 ring-teal-400/25' : 'border-2 border-slate-500 bg-slate-900'}`} />
                                            {!last && <span className="absolute top-4 h-full w-px bg-slate-700" />}
                                        </span>
                                        <div className="min-w-0">
                                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{nodeLabel(node.label)}</p>
                                            <p className={`break-words text-[14px] font-bold ${node.isCurrent ? 'text-teal-300' : 'text-white'}`}>{node.name}</p>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        {stats && (
                            <div className="mt-5 rounded-2xl border border-white/10 bg-white/5 p-4">
                                <p className="mb-2 text-[10px] font-black uppercase tracking-widest text-slate-400">En su jurisdicción</p>
                                <div className="divide-y divide-white/10">
                                    {stats.map((stat, i) => (
                                        <div key={i} className="flex items-center justify-between py-2 text-[13px]">
                                            <span className="text-slate-300">{statLabel(stat.label)}</span>
                                            <span className="rounded-lg bg-teal-400/15 px-2 py-0.5 text-[12px] font-black text-teal-200">{stat.value}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Conexión de stock: solo la UNGET tiene una. Sin el estado leído no se afirma nada. */}
                        {tab === 'UNGET' && (() => {
                            const estado = connectionsStatus === 'ready' ? connectionByUnget.get(String(item.id || '')) : undefined;
                            const ui = getConnectionUi(item.id);
                            return (
                                <div className="mt-5 rounded-2xl border border-white/10 bg-white/5 p-4">
                                    <p className="mb-2 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-slate-400"><FileSpreadsheet className="h-3 w-3 text-teal-400" />Conexión de stock</p>
                                    <div className="divide-y divide-white/10">
                                        <div className="flex items-center justify-between gap-2 py-2 text-[13px]">
                                            <span className="text-slate-300">Estado</span>
                                            <span className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[12px] font-bold ${ui.dark}`}><ui.Icon className="h-3 w-3 shrink-0" />{ui.label}</span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 py-2 text-[13px]">
                                            <span className="text-slate-300">La mantiene</span>
                                            <span className="font-mono text-[12px] font-bold text-slate-200">{estado?.maintainer || '—'}</span>
                                        </div>
                                    </div>
                                    <p className="pt-1 text-[12px] leading-snug text-slate-400">{ui.hint}</p>
                                    {canReachStockConnections && (
                                        <button type="button" onClick={goToStockConnections} className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-teal-400/30 bg-teal-400/10 text-[13px] font-bold text-teal-200 transition hover:bg-teal-400/20">
                                            <Settings2 className="h-4 w-4" /> Configurar conexión
                                        </button>
                                    )}
                                </div>
                            );
                        })()}
                    </>
                );

                const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
                    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                        <p className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5 text-[11px] font-black uppercase tracking-widest text-slate-500"><span className="h-3 w-1 rounded-full bg-teal-500" />{title}</p>
                        <div className="divide-y divide-slate-100">{children}</div>
                    </div>
                );
                const Row: React.FC<{ label: string; children: React.ReactNode; icon?: React.ReactNode; action?: React.ReactNode }> = ({ label, children, icon, action }) => (
                    <div className="flex items-center gap-3 px-4 py-3">
                        {icon && <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-700">{icon}</span>}
                        <div className="min-w-0 flex-1"><p className="text-xs text-slate-500">{label}</p><div className="break-words text-[15px] font-semibold text-slate-900">{children}</div></div>
                        {action}
                    </div>
                );
                const copyButton = (text: string, label: string) => (
                    <button type="button" onClick={() => handleCopyText(text, label)} aria-label={`Copiar ${label}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-50 hover:text-teal-600">
                        {copiedField === text ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                    </button>
                );

                const dataBlocks = (
                    <div className="space-y-3">
                        <Section title="Identificación">
                            <Row label={tab === 'IPRESS' ? 'Código RENIPRESS' : 'Código'} action={hasCode ? copyButton(item.code, tab === 'IPRESS' ? 'Código RENIPRESS' : 'Código') : undefined}>
                                {hasCode ? <span className="font-mono">{item.code}</span> : empty}
                            </Row>
                            {tab === 'IPRESS' && <Row label="Categoría · Tipo">{[item.category, facilityTypeLabel(item.type)].filter(Boolean).join(' · ') || empty}</Row>}
                            <Row label="RUC" action={item.ruc ? copyButton(item.ruc, 'RUC') : undefined}>{item.ruc ? <span className="font-mono">{item.ruc}</span> : empty}</Row>
                        </Section>
                        <Section title="Ubicación">
                            <Row label="Distrito · Provincia · Departamento">{[item.district, item.province, item.department || 'San Martín'].filter(Boolean).join(' · ')}</Row>
                            <Row
                                label="Dirección"
                                action={item.legalAddress ? (
                                    <a
                                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.legalAddress + ', ' + (item.district || '') + ', ' + (item.province || '') + ', Peru')}`}
                                        target="_blank"
                                        referrerPolicy="no-referrer"
                                        rel="noopener noreferrer"
                                        className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-3 text-[12px] font-bold text-teal-700 transition hover:bg-teal-50"
                                    >
                                        <Globe className="h-3.5 w-3.5" /> Mapa
                                    </a>
                                ) : undefined}
                            >
                                {item.legalAddress || empty}
                            </Row>
                        </Section>
                        <Section title="Contacto">
                            <Row label="Teléfono" icon={<Phone className="h-4 w-4" />}>{item.phone ? <a href={`tel:${item.phone}`} className="text-teal-700 hover:underline">{item.phone}</a> : empty}</Row>
                            <Row label="Correo" icon={<Mail className="h-4 w-4" />}>{item.email ? <a href={`mailto:${item.email}`} className="text-teal-700 hover:underline">{item.email}</a> : empty}</Row>
                            {item.website && <Row label="Sitio web" icon={<Globe className="h-4 w-4" />}><a href={item.website.startsWith('http') ? item.website : `https://${item.website}`} target="_blank" referrerPolicy="no-referrer" rel="noopener noreferrer" className="text-teal-700 hover:underline">{item.website}</a></Row>}
                            {item.socialMedia && <Row label="Redes sociales">{item.socialMedia}</Row>}
                        </Section>
                    </div>
                );

                // En el celular la cabecera oscura queda compacta (tipo, nombre y chips); la
                // jurisdicción, lo que depende y la conexión pasan al cuerpo como bloques claros.
                const parentNodes = nodes.filter(node => !node.isCurrent);
                const mobileHeader = (
                    <div className="shrink-0 bg-gradient-to-br from-slate-900 via-slate-900 to-teal-950 px-4 pb-4 pt-3">
                        <div className="flex items-center justify-between gap-2">
                            <span className="w-fit rounded-full border border-teal-400/30 bg-teal-400/10 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-widest text-teal-300">{TAB_SINGULAR[tab]}</span>
                            <button type="button" onClick={close} aria-label="Cerrar" className="-mr-2 grid h-10 w-10 place-items-center rounded-full text-slate-300"><X className="h-5 w-5" /></button>
                        </div>
                        <h3 className="text-[18px] font-black leading-snug text-white">{item.name}</h3>
                        {(item.code || item.category || item.type) && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                                {item.code && <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[12px] font-bold text-white">{item.code}</span>}
                                {item.category && <span className="rounded-md border border-teal-400/30 bg-teal-400/15 px-2 py-0.5 text-[12px] font-bold text-teal-200">{item.category}</span>}
                                {item.type && <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[12px] font-bold text-slate-200">{facilityTypeLabel(item.type)}</span>}
                            </div>
                        )}
                    </div>
                );
                const mobileBlocks = (
                    <div className="space-y-3">
                        {parentNodes.length > 0 && (
                            <Section title="Jurisdicción">
                                {parentNodes.map((node, index) => <Row key={index} label={nodeLabel(node.label)}>{node.name}</Row>)}
                            </Section>
                        )}
                        {stats && (
                            <Section title="En su jurisdicción">
                                {stats.map((stat, i) => (
                                    <div key={i} className="flex items-center justify-between px-4 py-3 text-[14px]">
                                        <span className="text-slate-600">{statLabel(stat.label)}</span>
                                        <span className="rounded-lg bg-teal-50 px-2 py-0.5 text-[13px] font-black text-teal-700">{stat.value}</span>
                                    </div>
                                ))}
                            </Section>
                        )}
                        {tab === 'UNGET' && (() => {
                            const estado = connectionsStatus === 'ready' ? connectionByUnget.get(String(item.id || '')) : undefined;
                            const ui = getConnectionUi(item.id);
                            return (
                                <Section title="Conexión de stock">
                                    <Row label="Estado"><span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-bold ${ui.chip}`}><ui.Icon className="h-3 w-3 shrink-0" />{ui.label}</span></Row>
                                    <Row label="La mantiene"><span className="font-mono text-[14px]">{estado?.maintainer || '—'}</span></Row>
                                    <div className="px-4 py-3">
                                        <p className="text-[13px] leading-snug text-slate-500">{ui.hint}</p>
                                        {canReachStockConnections && (
                                            <button type="button" onClick={goToStockConnections} className="mt-3 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 text-[14px] font-bold text-teal-700">
                                                <Settings2 className="h-4 w-4" /> Configurar conexión
                                            </button>
                                        )}
                                    </div>
                                </Section>
                            );
                        })()}
                        {dataBlocks}
                    </div>
                );

                const footer = (
                    <div className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6 md:pb-3">
                        {isSuperAdmin && canFac.delete && !isDesktop && (
                            <button type="button" onClick={() => handleConfirmDelete(tab, item)} aria-label="Eliminar" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-200 text-red-600"><Trash2 className="h-5 w-5" /></button>
                        )}
                        <button type="button" onClick={close} className="h-11 shrink-0 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50">Cerrar</button>
                        {isSuperAdmin && canFac.delete && isDesktop && (
                            <button type="button" onClick={() => handleConfirmDelete(tab, item)} className="h-11 shrink-0 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-red-600 transition-colors hover:bg-rose-50">Eliminar</button>
                        )}
                        {canFac.edit && <button
                            type="button"
                            onClick={(e) => { close(); handleOpenEdit(tab, item, e); }}
                            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white transition-colors hover:bg-teal-700 md:ml-auto md:flex-none"
                        >
                            <Edit className="h-4 w-4" /> Editar
                        </button>}
                    </div>
                );

                return createPortal(
                    <div
                        className="fixed inset-0 z-[110000] flex bg-white animate-in fade-in duration-200 md:items-center md:justify-center md:bg-slate-900/50 md:p-6 md:backdrop-blur-sm"
                        onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
                    >
                        <div role="dialog" aria-modal="true" aria-label={item.name} className="flex h-full w-full flex-col overflow-hidden bg-white md:h-auto md:max-h-[90vh] md:max-w-5xl md:flex-row md:rounded-2xl md:shadow-2xl">
                            {isDesktop ? (
                                <>
                                    <aside className="flex w-[330px] shrink-0 flex-col overflow-y-auto bg-gradient-to-b from-slate-900 via-slate-900 to-teal-950 p-6">{darkPanel}</aside>
                                    <div className="flex min-w-0 flex-1 flex-col">
                                        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-3.5">
                                            <p className="text-[13px] font-bold text-slate-500">Datos del registro</p>
                                            <button type="button" onClick={close} aria-label="Cerrar" className="grid h-9 w-9 place-items-center rounded-full text-slate-400 transition hover:bg-slate-100"><X className="h-5 w-5" /></button>
                                        </div>
                                        <div className="flex-1 overflow-y-auto bg-slate-50 p-6">{dataBlocks}</div>
                                        {footer}
                                    </div>
                                </>
                            ) : (
                                <>
                                    {mobileHeader}
                                    <div className="flex-1 overflow-y-auto overscroll-contain bg-slate-50 p-4">{mobileBlocks}</div>
                                    {footer}
                                </>
                            )}
                        </div>
                    </div>,
                    document.body
                );
            })()}

            {/* Eliminar: confirmación con lo que depende del registro */}
            <ConfirmationDialog
                isOpen={!!deleteTarget}
                tone="danger"
                icon={<Trash2 />}
                isConfirming={isDeleting}
                title={`¿Eliminar «${deleteTarget?.item?.name || ''}»?`}
                description={deleteTarget?.tab === 'IPRESS' || deleteTarget?.tab === 'MICRORED'
                    ? 'Se borra del registro. No se puede deshacer.'
                    : 'Se eliminará también la estructura y los establecimientos que dependen de este registro. No se puede deshacer.'}
                confirmLabel="Eliminar"
                onConfirm={executeDelete}
                onCancel={() => setDeleteTarget(null)}
            >
                {deleteTarget && deleteDependents(deleteTarget.tab, deleteTarget.item) && (
                    <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-800">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>{deleteDependents(deleteTarget.tab, deleteTarget.item)}</span>
                    </div>
                )}
            </ConfirmationDialog>

               {/* Modals for Editing */}
            {isDiresaModalOpen && createPortal(
                <div className="fixed inset-0 z-[200000] flex bg-white md:items-center md:justify-center md:bg-black/60 md:p-4 md:backdrop-blur-sm">
                    <div className="flex h-full w-full flex-col overflow-hidden bg-white animate-in fade-in duration-200 md:h-auto md:max-h-[92vh] md:max-w-4xl md:rounded-2xl md:border md:border-gray-100 md:shadow-2xl">
                        {/* Header */}
                        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:px-6 md:py-4">
                            <div>
                                <h3 className="flex items-center gap-2 text-[17px] font-black tracking-tight text-slate-900 md:text-xl">
                                    <Building2 className="h-5 w-5 text-teal-600" />
                                    Mantenimiento de DIRESA
                                </h3>
                                <p className="mt-1 hidden text-xs text-gray-500 md:block">Configure los datos de identificación, geografía y contacto de la Dirección Regional de Salud.</p>
                            </div>
                            <button 
                                type="button"
                                onClick={() => setIsDiresaModalOpen(false)}
                                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100/80 rounded-xl transition-all"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {/* Avance del asistente */}
                        <div className="shrink-0 border-b border-slate-100 bg-white px-4 pb-3 pt-2.5 md:px-6">
                            <p className="text-[12.5px] font-black text-teal-700">Paso {diresaModalStep} de 3 · {['Identificación', 'Ubicación', 'Contacto'][diresaModalStep - 1]}</p>
                            <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }} aria-hidden="true">
                                {[1, 2, 3].map(n => <span key={n} className={`h-1.5 rounded-full transition-colors ${n <= diresaModalStep ? 'bg-teal-600' : 'bg-slate-200'}`} />)}
                            </div>
                        </div>

                        {/* Form */}
                        <form 
                            onSubmit={(e) => e.preventDefault()} 
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                }
                            }}
                            className="flex-1 flex flex-col overflow-hidden"
                        >
                            <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain p-4 md:p-6">
                                {/* STEP 1: IDENTIFICACIÓN */}
                                {diresaModalStep === 1 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Identificación Institucional
                                            </h4>
                                            
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Nombre de la DIRESA *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Nombre (Ej. DIRESA SAN MARTIN)" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={diresaForm.name || ''} 
                                                        onChange={e => setDiresaForm({...diresaForm, name: e.target.value})} 
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">RUC *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="RUC de la DIRESA (11 dígitos)" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={diresaForm.ruc || ''} 
                                                        onChange={e => setDiresaForm({...diresaForm, ruc: e.target.value})} 
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* STEP 2: UBICACIÓN GEOGRÁFICA */}
                                {diresaModalStep === 2 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Ubicación Geográfica
                                            </h4>
                                            
                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Distrito / Ciudad *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Distrito o Ciudad de origen" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={diresaForm.district || ''} 
                                                        onChange={e => setDiresaForm({...diresaForm, district: e.target.value})} 
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Provincia *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Provincia" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={diresaForm.province || ''} 
                                                        onChange={e => setDiresaForm({...diresaForm, province: e.target.value})} 
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Departamento *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Departamento" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={diresaForm.department || ''} 
                                                        onChange={e => setDiresaForm({...diresaForm, department: e.target.value})} 
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* STEP 3: DATOS DE CONTACTO */}
                                {diresaModalStep === 3 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Datos de Contacto (Opcional)
                                            </h4>

                                            <div className="space-y-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Dirección Legal</label>
                                                    <input 
                                                        type="text" 
                                                        placeholder="Dirección física legal" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={diresaForm.legalAddress || ''} 
                                                        onChange={e => setDiresaForm({...diresaForm, legalAddress: e.target.value})} 
                                                    />
                                                </div>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Teléfono</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="Número de contacto institucional" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={diresaForm.phone || ''} 
                                                            onChange={e => setDiresaForm({...diresaForm, phone: e.target.value})} 
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Correo Electrónico</label>
                                                        <input 
                                                            type="email" 
                                                            placeholder="ejemplo@minsa.gob.pe" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={diresaForm.email || ''} 
                                                            onChange={e => setDiresaForm({...diresaForm, email: e.target.value})} 
                                                        />
                                                    </div>
                                                </div>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Sitio Web</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="https://..." 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={diresaForm.website || ''} 
                                                            onChange={e => setDiresaForm({...diresaForm, website: e.target.value})} 
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Redes Sociales</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="Enlaces oficiales" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={diresaForm.socialMedia || ''} 
                                                            onChange={e => setDiresaForm({...diresaForm, socialMedia: e.target.value})} 
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Footer Buttons */}
                            <div className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6 md:pb-3">
                                {diresaModalStep > 1 ? (
                                    <button 
                                        type="button" 
                                        onClick={() => setDiresaModalStep(step => step - 1)} 
                                        className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
                                    >
                                        <ChevronLeft className="h-4 w-4" /> Atrás
                                    </button>
                                ) : (
                                    <button 
                                        type="button" 
                                        onClick={() => setIsDiresaModalOpen(false)} 
                                        className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
                                    >
                                        Cancelar
                                    </button>
                                )}

                                {diresaModalStep < 3 ? (
                                    <button 
                                        type="button" 
                                        disabled={diresaModalStep === 1 ? !isDiresaStep1Valid : !isDiresaStep2Valid}
                                        onClick={() => setDiresaModalStep(step => step + 1)} 
                                        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 md:ml-auto md:flex-none"
                                    >
                                        Siguiente <ChevronRight className="h-4 w-4" />
                                    </button>
                                ) : (
                                    <button 
                                        type="button" 
                                        onClick={() => handleSaveDiresa()}
                                        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 md:ml-auto md:flex-none"
                                    >
                                        <Save className="h-4 w-4" /> Guardar DIRESA
                                    </button>
                                )}
                            </div>
                        </form>
                    </div>
                </div>,
                document.body
            )}

            {isOgessModalOpen && createPortal(
                <div className="fixed inset-0 z-[200000] flex bg-white md:items-center md:justify-center md:bg-black/60 md:p-4 md:backdrop-blur-sm">
                    <div className="flex h-full w-full flex-col overflow-hidden bg-white animate-in fade-in duration-200 md:h-auto md:max-h-[92vh] md:max-w-4xl md:rounded-2xl md:border md:border-gray-100 md:shadow-2xl">
                        {/* Header */}
                        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:px-6 md:py-4">
                            <div>
                                <h3 className="flex items-center gap-2 text-[17px] font-black tracking-tight text-slate-900 md:text-xl">
                                    <Building2 className="h-5 w-5 text-teal-600" />
                                    Mantenimiento de OGESS
                                </h3>
                                <p className="mt-1 hidden text-xs text-gray-500 md:block">Configure los datos de identificación, jurisdicción regional y contacto de la OGESS.</p>
                            </div>
                            <button 
                                type="button"
                                onClick={() => setIsOgessModalOpen(false)}
                                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100/80 rounded-xl transition-all"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {/* Avance del asistente */}
                        <div className="shrink-0 border-b border-slate-100 bg-white px-4 pb-3 pt-2.5 md:px-6">
                            <p className="text-[12.5px] font-black text-teal-700">Paso {ogessModalStep} de 3 · {['Identificación', 'Ubicación', 'Contacto'][ogessModalStep - 1]}</p>
                            <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }} aria-hidden="true">
                                {[1, 2, 3].map(n => <span key={n} className={`h-1.5 rounded-full transition-colors ${n <= ogessModalStep ? 'bg-teal-600' : 'bg-slate-200'}`} />)}
                            </div>
                        </div>

                        {/* Form */}
                        <form 
                            onSubmit={(e) => e.preventDefault()}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                }
                            }}
                            className="flex-1 flex flex-col overflow-hidden"
                        >
                            <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain p-4 md:p-6">
                                {/* STEP 1 */}
                                {ogessModalStep === 1 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Identificación Institucional
                                            </h4>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Nombre de la OGESS *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Ej. OGESS BAJO MAYO" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={ogessForm.name || ''} 
                                                        onChange={e => setOgessForm({...ogessForm, name: e.target.value})} 
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">DIRESA de Dependencia *</label>
                                                    <CustomSelect
                                                        disabled={!isSuperAdmin && !!userDiresaId}
                                                        value={ogessForm.diresaId || ''}
                                                        onChange={val => {
                                                            const dId = val;
                                                            const sDiresa = diresas.find(d => d.id === dId);
                                                            setOgessForm({
                                                                ...ogessForm,
                                                                diresaId: dId,
                                                                department: sDiresa ? sDiresa.department : ''
                                                            });
                                                        }}
                                                        placeholder="Selecciona DIRESA..."
                                                        options={[
                                                            { value: '', label: 'Selecciona DIRESA...' },
                                                            ...visibleDiresas.map(d => ({ value: d.id, label: d.name }))
                                                        ]}
                                                        className="w-full border border-gray-200 rounded-lg text-sm bg-white text-gray-800 disabled:bg-gray-100 disabled:text-gray-500"
                                                    />
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Código Único OGESS *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Ingrese el código único" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={ogessForm.code || ''} 
                                                        onChange={e => setOgessForm({...ogessForm, code: e.target.value})} 
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">RUC</label>
                                                    <input 
                                                        type="text" 
                                                        placeholder="Número de RUC (Opcional)" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={ogessForm.ruc || ''} 
                                                        onChange={e => setOgessForm({...ogessForm, ruc: e.target.value})} 
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* STEP 2 */}
                                {ogessModalStep === 2 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Ubicación Geográfica
                                            </h4>

                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Distrito / Ciudad *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Distrito o Ciudad" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={ogessForm.district || ''} 
                                                        onChange={e => setOgessForm({...ogessForm, district: e.target.value})} 
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Provincia *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Provincia" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={ogessForm.province || ''} 
                                                        onChange={e => setOgessForm({...ogessForm, province: e.target.value})} 
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Departamento (Heredado)</label>
                                                    <input 
                                                        disabled 
                                                        type="text" 
                                                        placeholder="Automático de DIRESA" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-gray-100 text-gray-650 font-medium cursor-not-allowed outline-none" 
                                                        value={ogessForm.department || ''} 
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* STEP 3 */}
                                {ogessModalStep === 3 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Datos de Contacto (Opcional)
                                            </h4>

                                            <div className="space-y-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Dirección Legal</label>
                                                    <input 
                                                        type="text" 
                                                        placeholder="Dirección legal" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={ogessForm.legalAddress || ''} 
                                                        onChange={e => setOgessForm({...ogessForm, legalAddress: e.target.value})} 
                                                    />
                                                </div>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Teléfono</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="Teléfono institucional" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={ogessForm.phone || ''} 
                                                            onChange={e => setOgessForm({...ogessForm, phone: e.target.value})} 
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Correo Electrónico</label>
                                                        <input 
                                                            type="email" 
                                                            placeholder="ejemplo@minsa.gob.pe" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={ogessForm.email || ''} 
                                                            onChange={e => setOgessForm({...ogessForm, email: e.target.value})} 
                                                        />
                                                    </div>
                                                </div>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Sitio Web</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="https://..." 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={ogessForm.website || ''} 
                                                            onChange={e => setOgessForm({...ogessForm, website: e.target.value})} 
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Redes Sociales</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="Enlaces oficiales" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={ogessForm.socialMedia || ''} 
                                                            onChange={e => setOgessForm({...ogessForm, socialMedia: e.target.value})} 
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Footer Buttons */}
                            <div className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6 md:pb-3">
                                {ogessModalStep > 1 ? (
                                    <button 
                                        type="button" 
                                        onClick={() => setOgessModalStep(step => step - 1)} 
                                        className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
                                    >
                                        <ChevronLeft className="h-4 w-4" /> Atrás
                                    </button>
                                ) : (
                                    <button 
                                        type="button" 
                                        onClick={() => setIsOgessModalOpen(false)} 
                                        className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
                                    >
                                        Cancelar
                                    </button>
                                )}

                                {ogessModalStep < 3 ? (
                                    <button 
                                        type="button" 
                                        disabled={ogessModalStep === 1 ? !isOgessStep1Valid : !isOgessStep2Valid}
                                        onClick={() => setOgessModalStep(step => step + 1)} 
                                        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 md:ml-auto md:flex-none"
                                    >
                                        Siguiente <ChevronRight className="h-4 w-4" />
                                    </button>
                                ) : (
                                    <button 
                                        type="button" 
                                        onClick={() => handleSaveOgess()}
                                        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 md:ml-auto md:flex-none"
                                    >
                                        <Save className="h-4 w-4" /> Guardar OGESS
                                    </button>
                                )}
                            </div>
                        </form>
                    </div>
                </div>,
                document.body
            )}

            {isUngetModalOpen && createPortal(
                <div className="fixed inset-0 z-[200000] flex bg-white md:items-center md:justify-center md:bg-black/60 md:p-4 md:backdrop-blur-sm">
                    <div className="flex h-full w-full flex-col overflow-hidden bg-white animate-in fade-in duration-200 md:h-auto md:max-h-[92vh] md:max-w-4xl md:rounded-2xl md:border md:border-gray-100 md:shadow-2xl">
                        {/* Header */}
                        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:px-6 md:py-4">
                            <div>
                                <h3 className="flex items-center gap-2 text-[17px] font-black tracking-tight text-slate-900 md:text-xl">
                                    <Building2 className="h-5 w-5 text-teal-600" />
                                    Mantenimiento de UNGET
                                </h3>
                                <p className="mt-1 hidden text-xs text-gray-500 md:block">Configure los datos de la Unidad de Gestión Territorial (UNGET), su OGESS y canales de contacto.</p>
                            </div>
                            <button 
                                type="button"
                                onClick={() => setIsUngetModalOpen(false)}
                                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100/80 rounded-xl transition-all"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {/* Avance del asistente */}
                        <div className="shrink-0 border-b border-slate-100 bg-white px-4 pb-3 pt-2.5 md:px-6">
                            <p className="text-[12.5px] font-black text-teal-700">Paso {ungetModalStep} de 3 · {['Identificación', 'Ubicación', 'Contacto'][ungetModalStep - 1]}</p>
                            <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }} aria-hidden="true">
                                {[1, 2, 3].map(n => <span key={n} className={`h-1.5 rounded-full transition-colors ${n <= ungetModalStep ? 'bg-teal-600' : 'bg-slate-200'}`} />)}
                            </div>
                        </div>

                        {/* Form */}
                        <form 
                            onSubmit={(e) => e.preventDefault()}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                }
                            }}
                            className="flex-1 flex flex-col overflow-hidden"
                        >
                            <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain p-4 md:p-6">
                                {/* STEP 1 */}
                                {ungetModalStep === 1 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Identificación Institucional
                                            </h4>

                                            <div className="space-y-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Nombre de la UNGET *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Nombre de la UNGET (Ej. UNGET LAMAS)" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={ungetForm.name || ''} 
                                                        onChange={e => setUngetForm({...ungetForm, name: e.target.value})} 
                                                    />
                                                </div>

                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-500 mb-1">OGESS *</label>
                                                        <CustomSelect
                                                            disabled={!isSuperAdmin && !!userOgessId}
                                                            value={ungetForm.ogessId || ''}
                                                            onChange={val => {
                                                                const oId = val;
                                                                const sOgess = ogess.find(o => o.id === oId);
                                                                let dept = ungetForm.department || '';
                                                                let dId = ungetForm.diresaId;
                                                                if (sOgess) {
                                                                    dId = sOgess.diresaId;
                                                                    const sDiresa = diresas.find(d => d.id === sOgess.diresaId);
                                                                    if (sDiresa) dept = sDiresa.department || '';
                                                                } else {
                                                                    dId = '';
                                                                    dept = '';
                                                                }
                                                                setUngetForm({
                                                                    ...ungetForm,
                                                                    ogessId: oId,
                                                                    diresaId: dId,
                                                                    department: dept
                                                                });
                                                            }}
                                                            placeholder="Seleccione OGESS..."
                                                            options={[
                                                                { value: '', label: 'Seleccione OGESS...' },
                                                                ...visibleOgess.map(o => ({ value: o.id, label: o.name }))
                                                            ]}
                                                            className="w-full border border-gray-200 rounded-lg text-sm bg-white text-gray-800 disabled:bg-gray-100 disabled:text-gray-500"
                                                        />
                                                    </div>

                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-500 mb-1">DIRESA</label>
                                                        <CustomSelect
                                                            disabled={!!ungetForm.ogessId || (!isSuperAdmin && !!userDiresaId)}
                                                            value={ungetForm.diresaId || ''}
                                                            onChange={val => {
                                                                const dId = val;
                                                                const sDiresa = diresas.find(d => d.id === dId);
                                                                setUngetForm({
                                                                    ...ungetForm,
                                                                    diresaId: dId,
                                                                    department: sDiresa ? sDiresa.department : ungetForm.department || ''
                                                                });
                                                            }}
                                                            placeholder="Selecciona DIRESA"
                                                            options={[
                                                                { value: '', label: 'Selecciona DIRESA' },
                                                                ...visibleDiresas.map(d => ({ value: d.id, label: d.name }))
                                                            ]}
                                                            className={`w-full border border-gray-200 rounded-lg text-sm bg-white text-gray-800 ${(!!ungetForm.ogessId || (!isSuperAdmin && !!userDiresaId)) ? 'bg-gray-100 text-gray-500 cursor-not-allowed' : ''}`}
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* STEP 2 */}
                                {ungetModalStep === 2 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Ubicación Geográfica
                                            </h4>

                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Distrito / Ciudad *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Distrito o Ciudad" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={ungetForm.district || ''} 
                                                        onChange={e => setUngetForm({...ungetForm, district: e.target.value})} 
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Provincia *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Provincia" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={ungetForm.province || ''} 
                                                        onChange={e => setUngetForm({...ungetForm, province: e.target.value})} 
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Departamento (Heredado)</label>
                                                    <input 
                                                        disabled 
                                                        type="text" 
                                                        placeholder="Departamento automático" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-gray-100 text-gray-650 font-medium cursor-not-allowed outline-none" 
                                                        value={ungetForm.department || ''} 
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* STEP 3 */}
                                {ungetModalStep === 3 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Datos de Contacto (Opcional)
                                            </h4>

                                            <div className="space-y-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Dirección Legal</label>
                                                    <input 
                                                        type="text" 
                                                        placeholder="Dirección legal" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={ungetForm.legalAddress || ''} 
                                                        onChange={e => setUngetForm({...ungetForm, legalAddress: e.target.value})} 
                                                    />
                                                </div>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Teléfono</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="Teléfono institucional" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={ungetForm.phone || ''} 
                                                            onChange={e => setUngetForm({...ungetForm, phone: e.target.value})} 
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Correo Electrónico</label>
                                                        <input 
                                                            type="email" 
                                                            placeholder="ejemplo@minsa.gob.pe" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={ungetForm.email || ''} 
                                                            onChange={e => setUngetForm({...ungetForm, email: e.target.value})} 
                                                        />
                                                    </div>
                                                </div>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Sitio Web</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="https://..." 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={ungetForm.website || ''} 
                                                            onChange={e => setUngetForm({...ungetForm, website: e.target.value})} 
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Redes Sociales</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="Enlaces oficiales" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={ungetForm.socialMedia || ''} 
                                                            onChange={e => setUngetForm({...ungetForm, socialMedia: e.target.value})} 
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Footer Buttons */}
                            <div className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6 md:pb-3">
                                {ungetModalStep > 1 ? (
                                    <button 
                                        type="button" 
                                        onClick={() => setUngetModalStep(step => step - 1)} 
                                        className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
                                    >
                                        <ChevronLeft className="h-4 w-4" /> Atrás
                                    </button>
                                ) : (
                                    <button 
                                        type="button" 
                                        onClick={() => setIsUngetModalOpen(false)} 
                                        className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
                                    >
                                        Cancelar
                                    </button>
                                )}

                                {ungetModalStep < 3 ? (
                                    <button 
                                        type="button" 
                                        disabled={ungetModalStep === 1 ? !isUngetStep1Valid : !isUngetStep2Valid}
                                        onClick={() => setUngetModalStep(step => step + 1)} 
                                        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 md:ml-auto md:flex-none"
                                    >
                                        Siguiente <ChevronRight className="h-4 w-4" />
                                    </button>
                                ) : (
                                    <button 
                                        type="button" 
                                        onClick={() => handleSaveUnget()}
                                        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 md:ml-auto md:flex-none"
                                    >
                                        <Save className="h-4 w-4" /> Guardar UNGET
                                    </button>
                                )}
                            </div>
                        </form>
                    </div>
                </div>,
                document.body
            )}

            {isMicroredModalOpen && createPortal(
                <div className="fixed inset-0 z-[200000] flex bg-white md:items-center md:justify-center md:bg-black/60 md:p-4 md:backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="flex h-full w-full flex-col overflow-hidden bg-white animate-in fade-in duration-200 md:h-auto md:max-h-[92vh] md:max-w-xl md:rounded-2xl md:border md:border-gray-100 md:shadow-2xl">
                        {/* Header */}
                        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:px-6 md:py-4">
                            <div>
                                <h3 className="flex items-center gap-2 text-[17px] font-black tracking-tight text-slate-900 md:text-xl">
                                    <Building2 className="h-5 w-5 text-teal-600" />
                                    Mantenimiento de MICRORED
                                </h3>
                                <p className="mt-1 hidden text-xs text-gray-500 md:block">Configure los datos de la Microred de salud.</p>
                            </div>
                            <button 
                                type="button"
                                onClick={() => setIsMicroredModalOpen(false)}
                                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100/80 rounded-xl transition-all"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {/* Form */}
                        <form onSubmit={(e) => e.preventDefault()} className="flex flex-1 flex-col overflow-hidden">
                            <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 md:p-6">
                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1">Nombre de la Microred *</label>
                                    <input 
                                        required 
                                        type="text" 
                                        placeholder="Nombre Microred (Ej. Microred Banda de Shilcayo)" 
                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                        value={microredForm.name || ''} 
                                        onChange={e => setMicroredForm({...microredForm, name: e.target.value})} 
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1">UNGET Asociada *</label>
                                    <CustomSelect
                                        disabled={!isSuperAdmin && !!userUngetId}
                                        value={microredForm.ungetId || ''}
                                        onChange={val => {
                                            setMicroredForm({
                                                ...microredForm,
                                                ungetId: val
                                            });
                                        }}
                                        placeholder="Selecciona UNGET..."
                                        options={[
                                            { value: '', label: 'Selecciona UNGET...' },
                                            ...visibleUngets.map(u => ({ value: u.id, label: u.name }))
                                        ]}
                                        className="w-full border border-gray-250 rounded-lg text-sm bg-white text-gray-805 disabled:bg-gray-100 disabled:text-gray-500"
                                    />
                                </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6 md:pb-3">
                                <button 
                                    type="button" 
                                    onClick={() => setIsMicroredModalOpen(false)} 
                                    className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
                                >
                                    Cancelar
                                </button>
                                <button 
                                    type="button" 
                                    onClick={() => handleSaveMicrored()}
                                    className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 md:ml-auto md:flex-none"
                                >
                                    Guardar Microred
                                </button>
                            </div>
                        </form>
                    </div>
                </div>,
                document.body
            )}

            {isFacilityModalOpen && createPortal(
                <div className="fixed inset-0 z-[200000] flex bg-white md:items-center md:justify-center md:bg-black/60 md:p-4 md:backdrop-blur-sm">
                    <div className="flex h-full w-full flex-col overflow-hidden bg-white animate-in fade-in duration-200 md:h-auto md:max-h-[92vh] md:max-w-4xl md:rounded-2xl md:border md:border-gray-100 md:shadow-2xl">
                        {/* Header */}
                        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:px-6 md:py-4">
                            <div>
                                <h3 className="flex items-center gap-2 text-[17px] font-black tracking-tight text-slate-900 md:text-xl">
                                    <Building2 className="h-5 w-5 text-teal-600" />
                                    {editingFacilityOriginalCode ? 'Editar Establecimiento (IPRESS)' : 'Nuevo Establecimiento (IPRESS)'}
                                </h3>
                                <p className="mt-1 hidden text-xs text-gray-500 md:block">
                                    {esFarmacia
                                        ? 'Una farmacia del hospital: solo código y nombre; lo demás lo hereda de su establecimiento.'
                                        : editingFacilityOriginalCode 
                                        ? `Actualizando datos de la IPRESS [Código Original: ${editingFacilityOriginalCode}]` 
                                        : 'Configure los datos de identificación, jurisdicción y canales de contacto de la IPRESS.'}
                                </p>
                            </div>
                            <button 
                                type="button"
                                onClick={() => setIsFacilityModalOpen(false)}
                                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100/80 rounded-xl transition-all"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {/* Avance del asistente (la farmacia se guarda en un solo paso) */}
                        {!esFarmacia && <div className="shrink-0 border-b border-slate-100 bg-white px-4 pb-3 pt-2.5 md:px-6">
                            <p className="text-[12.5px] font-black text-teal-700">Paso {facilityModalStep} de 4 · {['Identificación', 'Jurisdicción', 'Ubicación y Contacto', 'Hoja de stock'][facilityModalStep - 1]}</p>
                            <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }} aria-hidden="true">
                                {[1, 2, 3, 4].map(n => <span key={n} className={`h-1.5 rounded-full transition-colors ${n <= facilityModalStep ? 'bg-teal-600' : 'bg-slate-200'}`} />)}
                            </div>
                        </div>}

                        {/* Form */}
                        <form 
                            onSubmit={(e) => e.preventDefault()} 
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                }
                            }}
                            className="flex-1 flex flex-col overflow-hidden"
                        >
                            <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain p-4 md:p-6">
                                {/* STEP 1: IDENTIFICACIÓN Y CATEGORÍA */}
                                {facilityModalStep === 1 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Datos de Identificación
                                            </h4>
                                            
                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                                <div className="sm:col-span-1">
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">
                                                        Código (RENIPRESS) *
                                                        {editingFacilityOriginalCode && (
                                                            <span className="ml-1 text-[10px] text-teal-600 font-semibold">(Existente)</span>
                                                        )}
                                                    </label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Código RENIPRESS" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={facilityForm.code || ''} 
                                                        onChange={e => setFacilityForm({...facilityForm, code: e.target.value})} 
                                                    />
                                                </div>
                                                <div className="sm:col-span-2">
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Nombre de la IPRESS *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Nombre completo del establecimiento" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={facilityForm.name || ''} 
                                                        onChange={e => setFacilityForm({...facilityForm, name: e.target.value})} 
                                                    />
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Tipo de Establecimiento *</label>
                                                    <CustomSelect
                                                        value={facilityForm.type || ''}
                                                        onChange={val => setFacilityForm({...facilityForm, type: val})}
                                                        placeholder="Seleccione tipo..."
                                                        options={[
                                                            { value: '', label: 'Seleccione tipo...' },
                                                            ...FACILITY_TYPES.map(t => ({ value: t.value, label: t.label }))
                                                        ]}
                                                        className="h-[42px] w-full !rounded-lg border border-gray-200 bg-white !text-sm text-gray-800"
                                                    />
                                                    {tiposDelCodigo.length > 0 && (
                                                        <p className={`mt-1 text-[10px] font-bold ${tiposDelCodigo.includes(facilityForm.type || '') ? 'text-emerald-600' : 'text-amber-600'}`}>
                                                            {tiposDelCodigo.includes(facilityForm.type || '')
                                                                ? `El código ${facilityForm.code} corresponde a ${facilityTypeLabel(facilityForm.type)}.`
                                                                : `El código ${facilityForm.code} es de ${tiposDelCodigo.map(t => facilityTypeLabel(t)).join(' o ')}. Compruebe el tipo antes de guardar.`}
                                                        </p>
                                                    )}
                                                </div>
                                                {esFarmacia ? (
                                                    <div className="flex items-end pb-3 text-[12px] text-slate-400">La categoría la toma de su establecimiento.</div>
                                                ) : (
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">
                                                        Categoría {facilityForm.type === 'PUESTO_COMUNAL' ? '' : '*'}
                                                    </label>
                                                    <input
                                                        required={facilityForm.type !== 'PUESTO_COMUNAL'}
                                                        type="text"
                                                        placeholder={facilityForm.type === 'PUESTO_COMUNAL' ? 'No aplica a un puesto comunal' : 'Ej. I-3, I-4, II-1'}
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none"
                                                        value={facilityForm.category || ''}
                                                        onChange={e => setFacilityForm({...facilityForm, category: e.target.value})}
                                                    />
                                                </div>
                                                )}
                                            </div>
                                        </div>
                                        {esFarmacia && (farmaciaPadre ? (
                                            <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-3">
                                                <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                    <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Hereda de su establecimiento
                                                </h4>
                                                <div className="flex items-center gap-3 rounded-xl border border-teal-200 bg-white p-3">
                                                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-600"><Building2 className="h-5 w-5" /></span>
                                                    <div className="min-w-0">
                                                        <p className="truncate font-black text-slate-900">{farmaciaPadre.name}</p>
                                                        <p className="font-mono text-[12px] text-teal-700">{farmaciaPadre.code}{farmaciaPadre.type ? ` · ${facilityTypeLabel(farmaciaPadre.type)}` : ''}</p>
                                                    </div>
                                                </div>
                                                <div className="divide-y divide-slate-100 rounded-xl bg-white px-4 text-[13px]">
                                                    {[
                                                        ['Categoría', farmaciaPadre.category || '—'],
                                                        ['DIRESA · OGESS', `${farmaciaPadre.diresaId ? getDiresaName(farmaciaPadre.diresaId) : '—'} · ${farmaciaPadre.ogessId ? getOgessName(farmaciaPadre.ogessId) : '—'}`],
                                                        ['UNGET · Microred', `${farmaciaPadre.ungetId ? getUngetName(farmaciaPadre.ungetId) : '—'} · ${farmaciaPadre.microredId ? getMicroredName(farmaciaPadre.microredId) : '—'}`],
                                                        ['Ubicación', [farmaciaPadre.district, farmaciaPadre.province, farmaciaPadre.department].filter(Boolean).join(' · ') || '—'],
                                                        ['Hoja de stock', `La de ${farmaciaPadre.code} (su ALMCOD ${String(facilityForm.code || '').trim().toUpperCase()})`],
                                                    ].map(([k, v]) => (
                                                        <div key={k} className="flex items-baseline justify-between gap-3 py-1.5"><span className="text-slate-500">{k}</span><span className="text-right font-semibold text-slate-800">{v}</span></div>
                                                    ))}
                                                </div>
                                                <p className="flex items-start gap-2 text-[12px] text-slate-500"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />Si cambia algún dato del hospital, sus farmacias se actualizan solas.</p>
                                                <p className="flex items-start gap-2 text-[12px] text-slate-500"><Users className="mt-0.5 h-3.5 w-3.5 shrink-0" />No se le asignan usuarios: su personal entra con el usuario del hospital, que ve todas sus farmacias.</p>
                                            </div>
                                        ) : parentIpressCode(facilityForm.code) ? (
                                            <div className="flex gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-[13px] text-red-800">
                                                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                                                <div>
                                                    <p className="font-black">La IPRESS {parentIpressCode(facilityForm.code)} no está registrada</p>
                                                    <p className="mt-0.5">Una farmacia hereda los datos de su establecimiento. Registre primero la IPRESS {parentIpressCode(facilityForm.code)} y vuelva a intentarlo.</p>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-[13px] text-amber-900">
                                                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                                                <p>Una farmacia lleva el código de su IPRESS más la farmacia, por ejemplo <span className="font-mono font-bold">06502F02</span>.</p>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* STEP 2: JURISDICCIÓN / ASOCIACIONES JERÁRQUICAS */}
                                {facilityModalStep === 2 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Red y Dependencia Jerárquica
                                            </h4>

                                            <p className="text-xs text-gray-600 leading-relaxed bg-teal-50/80 p-3.5 rounded-xl border border-teal-100 font-medium">
                                                💡 <strong>Ayuda de Asignación:</strong> Al seleccionar una <strong>Microred</strong>, todo su árbol superior (UNGET, OGESS, DIRESA y Departamento) se heredará y rellenará en cascada automáticamente. También puede asignar individualmente los niveles según disponibilidad.
                                            </p>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Microred</label>
                                                    <CustomSelect
                                                        disabled={!isSuperAdmin && !!userMicroredId}
                                                        value={facilityForm.microredId || ''}
                                                        onChange={val => handleMicroredChange(val)}
                                                        placeholder="Selecciona MICRORED (Opcional)"
                                                        options={[
                                                            { value: '', label: 'Selecciona MICRORED (Opcional)' },
                                                            ...microredOptions.map(m => ({ value: m.id, label: m.name }))
                                                        ]}
                                                        className={`w-full border border-gray-200 rounded-lg text-sm bg-white text-gray-800 ${(!isSuperAdmin && !!userMicroredId) ? 'bg-gray-100 text-gray-500 cursor-not-allowed' : ''}`}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1" title={facilityForm.microredId ? "Asignado automáticamente de la Microred seleccionada" : "Selecciona la UNGET"}>UNGET *</label>
                                                    <CustomSelect
                                                        disabled={!!facilityForm.microredId || (!isSuperAdmin && !!userUngetId)}
                                                        value={facilityForm.ungetId || ''}
                                                        onChange={val => handleUngetChange(val)}
                                                        placeholder="Selecciona UNGET..."
                                                        options={[
                                                            { value: '', label: 'Selecciona UNGET...' },
                                                            ...ungetOptions.map(u => ({ value: u.id, label: u.name }))
                                                        ]}
                                                        className={`w-full border border-gray-200 rounded-lg text-sm bg-white text-gray-800 ${(facilityForm.microredId || (!isSuperAdmin && !!userUngetId)) ? 'bg-gray-100 text-gray-500 cursor-not-allowed' : ''}`}
                                                    />
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1" title={facilityForm.microredId || facilityForm.ungetId ? "Asignado automáticamente de la jerarquía seleccionada" : "Selecciona la OGESS"}>OGESS *</label>
                                                    <CustomSelect
                                                        disabled={!!facilityForm.microredId || !!facilityForm.ungetId || (!isSuperAdmin && !!userOgessId)}
                                                        value={facilityForm.ogessId || ''}
                                                        onChange={val => handleOgessChange(val)}
                                                        placeholder="Selecciona OGESS..."
                                                        options={[
                                                            { value: '', label: 'Selecciona OGESS...' },
                                                            ...ogessOptions.map(o => ({ value: o.id, label: o.name }))
                                                        ]}
                                                        className={`w-full border border-gray-200 rounded-lg text-sm bg-white text-gray-800 ${(facilityForm.microredId || facilityForm.ungetId || (!isSuperAdmin && !!userOgessId)) ? 'bg-gray-100 text-gray-500 cursor-not-allowed' : ''}`}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1" title={facilityForm.microredId || facilityForm.ungetId || facilityForm.ogessId ? "Asignado de la jerarquía seleccionada" : "Selecciona la DIRESA"}>DIRESA *</label>
                                                    <CustomSelect
                                                        disabled={!!facilityForm.microredId || !!facilityForm.ungetId || !!facilityForm.ogessId || (!isSuperAdmin && !!userDiresaId)}
                                                        value={facilityForm.diresaId || ''}
                                                        onChange={val => handleDiresaChange(val)}
                                                        placeholder="Selecciona DIRESA..."
                                                        options={[
                                                            { value: '', label: 'Selecciona DIRESA...' },
                                                            ...visibleDiresas.map(d => ({ value: d.id, label: d.name }))
                                                        ]}
                                                        className={`w-full border border-gray-200 rounded-lg text-sm bg-white text-gray-800 ${(facilityForm.microredId || facilityForm.ungetId || facilityForm.ogessId || (!isSuperAdmin && !!userDiresaId)) ? 'bg-gray-100 text-gray-500 cursor-not-allowed' : ''}`}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* STEP 3: UBICACIÓN Y CONTACTO */}
                                {facilityModalStep === 3 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        {/* Ubicación Geográfica */}
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Ubicación Geográfica
                                            </h4>
                                            
                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Distrito / Ciudad *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Distrito o Ciudad" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={facilityForm.district || ''} 
                                                        onChange={e => setFacilityForm({...facilityForm, district: e.target.value})} 
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Provincia *</label>
                                                    <input 
                                                        required 
                                                        type="text" 
                                                        placeholder="Provincia" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={facilityForm.province || ''} 
                                                        onChange={e => setFacilityForm({...facilityForm, province: e.target.value})} 
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Departamento</label>
                                                    <input 
                                                        disabled 
                                                        type="text" 
                                                        placeholder="Derivado automáticamente" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-slate-100 text-gray-500 cursor-not-allowed font-medium" 
                                                        value={facilityForm.department || ''} 
                                                        title="Heredado automáticamente de la jerarquía seleccionada" 
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        {/* Datos de Contacto */}
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Datos de Contacto (Opcional)
                                            </h4>

                                            <div className="space-y-4">
                                                <div>
                                                    <label className="block text-xs font-bold text-gray-700 mb-1">Dirección Legal</label>
                                                    <input 
                                                        type="text" 
                                                        placeholder="Dirección física legal" 
                                                        className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                        value={facilityForm.legalAddress || ''} 
                                                        onChange={e => setFacilityForm({...facilityForm, legalAddress: e.target.value})} 
                                                    />
                                                </div>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Teléfono</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="Número telefónico" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={facilityForm.phone || ''} 
                                                            onChange={e => setFacilityForm({...facilityForm, phone: e.target.value})} 
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Correo Electrónico</label>
                                                        <input 
                                                            type="email" 
                                                            placeholder="ejemplo@minsa.gob.pe" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={facilityForm.email || ''} 
                                                            onChange={e => setFacilityForm({...facilityForm, email: e.target.value})} 
                                                        />
                                                    </div>
                                                </div>
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Sitio Web</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="https://..." 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={facilityForm.website || ''} 
                                                            onChange={e => setFacilityForm({...facilityForm, website: e.target.value})} 
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-xs font-bold text-gray-700 mb-1">Redes Sociales</label>
                                                        <input 
                                                            type="text" 
                                                            placeholder="Enlaces a Facebook / Twitter" 
                                                            className="w-full border border-gray-200 p-2.5 rounded-lg text-sm bg-white text-gray-800 focus:ring-2 focus:ring-teal-500 outline-none" 
                                                            value={facilityForm.socialMedia || ''} 
                                                            onChange={e => setFacilityForm({...facilityForm, socialMedia: e.target.value})} 
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {facilityModalStep === 4 && (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-200">
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-3">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-2 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Hoja de Stock (vínculo automático)
                                            </h4>
                                            <p className="text-[11px] text-slate-500">
                                                La hoja no se elige: se reconoce sola comparando el código del establecimiento con el
                                                de las pestañas del libro de su UNGET.
                                            </p>

                                            {!facilityForm.ungetId ? (
                                                <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-3 text-[11px] font-bold text-slate-500">
                                                    Asigne una UNGET en el Paso 2 para poder reconocer su hoja.
                                                </div>
                                            ) : !linkConnection ? (
                                                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[11px] font-bold text-amber-800">
                                                    La UNGET de este establecimiento todavía no tiene una conexión configurada en Consulta Stock.
                                                </div>
                                            ) : linkLoadingSheets ? (
                                                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-[11px] font-bold text-teal-600 animate-pulse">
                                                    Leyendo las hojas del libro de su UNGET...
                                                </div>
                                            ) : linkSheetsError ? (
                                                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[11px] font-bold text-amber-800">
                                                    {linkSheetsError}
                                                </div>
                                            ) : (
                                                <div className={`rounded-xl border px-4 py-3 flex items-start gap-2.5 ${
                                                    isLinkedToSheet(linkResolved)
                                                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                                        : "border-amber-200 bg-amber-50 text-amber-800"
                                                }`}>
                                                    {isLinkedToSheet(linkResolved)
                                                        ? <Link2 className="h-4 w-4 mt-0.5 shrink-0" />
                                                        : <Link2Off className="h-4 w-4 mt-0.5 shrink-0" />}
                                                    <div>
                                                        {linkResolved?.sheet && (
                                                            <p className="text-xs font-black">{linkResolved.sheet.name}</p>
                                                        )}
                                                        <p className="text-[11px] font-bold leading-relaxed">
                                                            {linkResolved?.message || "Escriba el código del establecimiento en el Paso 1 para reconocer su hoja."}
                                                        </p>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {esPuestoComunalDeIpress ? (
                                            <div className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                                                <Columns3 className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                                                <div className="text-[13px] text-slate-700">
                                                    <p className="font-black text-slate-900">Columnas: las de su establecimiento principal</p>
                                                    <p className="mt-0.5">Ve las mismas columnas que {facilities.find(f => f.code === parentIpressCode(facilityForm.code))?.name || 'su IPRESS'} ({parentIpressCode(facilityForm.code)}). Se cambian desde ese establecimiento o en Columnas de Stock.</p>
                                                </div>
                                            </div>
                                        ) : (
                                        <div className="bg-slate-50/50 p-5 rounded-2xl border border-slate-100/80 space-y-4">
                                            <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500 mb-1 flex items-center gap-1.5">
                                                <div className="w-1.5 h-3 bg-teal-500 rounded-sm" /> Restringir Columnas Visibles para este usuario
                                            </h4>
                                            <p className="text-[11px] text-slate-500">Marque las columnas que deben visualizarse en el reporte consolidado de stock.</p>
                                            
                                            <div className="bg-white p-4 rounded-xl border border-gray-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[220px] overflow-y-auto">
                                                {STOCK_COLUMNS.map(col => (
                                                    <div 
                                                        key={col.key} 
                                                        onClick={() => {
                                                            setLinkVisibleColumns(prev => 
                                                                prev.includes(col.key) 
                                                                    ? prev.filter(k => k !== col.key) 
                                                                    : [...prev, col.key]
                                                            );
                                                        }}
                                                        className="flex items-center gap-2.5 cursor-pointer bg-slate-50 hover:bg-slate-100 p-2.5 rounded-lg border border-gray-150 transition-colors select-none"
                                                    >
                                                        <div className={`w-5 h-5 rounded flex items-center justify-center border ${linkVisibleColumns.includes(col.key) ? 'bg-teal-600 border-teal-600' : 'bg-white border-gray-300'}`}>
                                                            {linkVisibleColumns.includes(col.key) && <Check className="w-3.5 h-3.5 text-white" />}
                                                        </div>
                                                        <span className="text-[11px] font-bold text-slate-700 leading-tight">{col.label}</span>
                                                    </div>
                                                ))}
                                            </div>
                                            {linkVisibleColumns.length === 0 && (
                                                <p className="text-[10px] text-red-500 font-bold">Debe dejar al menos una columna visible.</p>
                                            )}
                                        </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Footer Buttons */}
                            <div className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6 md:pb-3">
                                {facilityModalStep > 1 ? (
                                    <button 
                                        type="button" 
                                        onClick={() => setFacilityModalStep(step => step - 1)} 
                                        className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
                                    >
                                        <ChevronLeft className="h-4 w-4" /> Atrás
                                    </button>
                                ) : (
                                    <button 
                                        type="button" 
                                        onClick={() => setIsFacilityModalOpen(false)} 
                                        className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
                                    >
                                        Cancelar
                                    </button>
                                )}

                                {esFarmacia ? (
                                    <button 
                                        type="button" 
                                        disabled={!isFacilityStep1Valid}
                                        onClick={() => handleSaveFacility()}
                                        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 md:ml-auto md:flex-none"
                                    >
                                        <Save className="h-4 w-4" /> {editingFacilityOriginalCode ? 'Actualizar farmacia' : 'Guardar farmacia'}
                                    </button>
                                ) : facilityModalStep < 4 ? (
                                    <button 
                                        type="button" 
                                        disabled={
                                            facilityModalStep === 1 ? !isFacilityStep1Valid :
                                            facilityModalStep === 2 ? !isFacilityStep2Valid :
                                            !isFacilityStep3Valid
                                        }
                                        onClick={() => setFacilityModalStep(step => step + 1)} 
                                        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 md:ml-auto md:flex-none"
                                    >
                                        Siguiente <ChevronRight className="h-4 w-4" />
                                    </button>
                                ) : (
                                    <button 
                                        type="button" 
                                        disabled={!isFacilityStep4Valid}
                                        onClick={() => handleSaveFacility()}
                                        className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 md:ml-auto md:flex-none"
                                    >
                                        <Save className="h-4 w-4" /> {editingFacilityOriginalCode ? 'Actualizar IPRESS' : 'Guardar IPRESS'}
                                    </button>
                                )}
                            </div>
                        </form>
                    </div>
                </div>,
                document.body
            )}

            {/* Spreadsheet-like Column Filter Popover */}
            {activeFilterId && activeFilterTriggerRect && createPortal(
                <>
                    {/* Click-outside backdrop shield */}
                    <div 
                        className="fixed inset-0 z-[9998] bg-transparent cursor-default" 
                        onClick={() => {
                            setActiveFilterId(null);
                            setActiveFilterTriggerRect(null);
                        }}
                    />
                    
                    {/* Floating Dropdown Card */}
                    <div 
                        style={popoverStyle}
                        className="bg-white border border-slate-200 shadow-xl shadow-slate-200/80 rounded-2xl flex flex-col z-[9999] animate-in fade-in slide-in-from-top-2 duration-150 overflow-hidden"
                    >
                        {/* Header */}
                        <div className="bg-slate-50/80 px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                            <span className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                                Filtrar {activeFilterTitle}
                            </span>
                            {activeFilterValue && (
                                <button 
                                    type="button"
                                    onClick={() => {
                                        activeFilterOnChange?.('');
                                        setActiveFilterValue('');
                                        setActiveFilterId(null);
                                        setActiveFilterTriggerRect(null);
                                        toast.success(`Filtro de ${activeFilterTitle} limpiado`);
                                    }}
                                    className="text-[10px] font-extrabold text-teal-600 hover:text-teal-700 underline cursor-pointer"
                                >
                                    Limpiar
                                </button>
                            )}
                        </div>

                        {/* Search input if options length has substantial items (> 3) */}
                        {activeFilterOptions.length > 3 && (
                            <div className="p-2 border-b border-slate-100/60 bg-white">
                                <div className="relative flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500/10 transition">
                                    <Search className="h-3.5 w-3.5 text-slate-400 shrink-0 mr-1.5" />
                                    <input 
                                        type="text"
                                        placeholder="Buscar opción..."
                                        value={headerFilterSearch}
                                        onChange={(e) => setHeaderFilterSearch(e.target.value)}
                                        className="w-full bg-transparent border-none text-xs text-slate-700 font-bold outline-none placeholder:text-slate-400 placeholder:font-normal"
                                    />
                                    {headerFilterSearch && (
                                        <button 
                                            type="button"
                                            onClick={() => setHeaderFilterSearch('')}
                                            className="p-0.5 rounded-full hover:bg-slate-200 text-slate-400 hover:text-slate-600 transition"
                                        >
                                            <X className="h-3 w-3" />
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Scrollable list of options */}
                        <div className="flex-1 overflow-y-auto max-h-[190px] py-1 select-none">
                            {filteredOptionsList.length === 0 ? (
                                <div className="py-6 text-center text-xs font-bold text-slate-400">
                                    No hay coincidencias
                                </div>
                            ) : (
                                filteredOptionsList.map((opt) => {
                                    const isSelected = activeFilterValue === opt.value;
                                    return (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => {
                                                activeFilterOnChange?.(opt.value);
                                                setActiveFilterValue(opt.value);
                                                setActiveFilterId(null);
                                                setActiveFilterTriggerRect(null);
                                            }}
                                            className={`w-full text-left px-4 py-2 border-none transition-all flex items-center justify-between text-xs cursor-pointer ${
                                                isSelected 
                                                    ? 'bg-teal-50/70 hover:bg-teal-50 text-teal-800 font-extrabold' 
                                                    : 'hover:bg-slate-50 text-slate-600 font-bold'
                                            }`}
                                        >
                                            <span className="truncate pr-4">{opt.label}</span>
                                            {isSelected && (
                                                <Check className="h-3.5 w-3.5 text-teal-600 stroke-[3px] shrink-0" />
                                            )}
                                        </button>
                                    );
                                })
                            )}
                        </div>

                        {/* Footer info stats */}
                        <div className="bg-slate-50/60 border-t border-slate-100 px-4 py-2 flex items-center justify-between select-none shrink-0">
                            <span className="text-[9px] text-slate-400 font-extrabold">
                                {filteredOptionsList.length} opciones
                            </span>
                            <button 
                                type="button"
                                onClick={() => {
                                    setActiveFilterId(null);
                                    setActiveFilterTriggerRect(null);
                                }}
                                className="px-2.5 py-1 text-[10px] font-black text-slate-600 hover:text-slate-800 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition"
                            >
                                Cerrar
                            </button>
                        </div>
                    </div>
                </>,
                document.body
            )}
        </div>
    );
};
