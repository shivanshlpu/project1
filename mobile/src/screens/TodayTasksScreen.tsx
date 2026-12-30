import React, { useState, useEffect } from 'react';
import {
  AppState,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Linking,
  TextInput,
  Modal,
  Image,
  Dimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DistanceIndicator } from '../components/DistanceIndicator';
import { LocationService } from '../services/locationService';
import type { PhotoResult } from '../services/cameraService';
import { InAppCameraModal, CapturedGeoPhoto } from '../components/InAppCameraModal';
import { ApiConfig } from '../services/apiConfig';
import { formatDateDDMMYYYY, toApiDateYYYYMMDD } from '../utils/dateFormatter';
import * as FileSystem from 'expo-file-system';

export interface MobileTaskItem {
  id: string;
  title: string;
  date: string;
  time: string;
  assigned_mr_id: string;
  assigned_mr_name: string;
  location_name: string;
  address: string;
  latitude: number;
  longitude: number;
  geofence_radius_m: number;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  status: 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'SUSPENDED' | 'ORDER_PENDING' | 'CANCELLED';
  hq_id?: string;
  hq_name?: string;
  started_at?: string;
  completed_at?: string;
  duration_seconds?: number; 
  outcome?: string;
  orders?: Array<{ product_name: string; quantity: number; unit_price: number; total_amount: number; distributor?: string }>;
  visit_photo?: string;
  suspended_at?: string;
  suspended_reason?: string;
  products?: string[];
  route_batch_id?: string;
  route_batch_name?: string;
  tp_entry_id?: string;
  sequence_order?: number;
}

const COMPANY_MEDICINES_CHIPS = [
  { name: 'AHTRI-S (200 ML)', short: 'AHTRI-S', price: 38.40 },
  { name: 'AHTRI-A2Z (200 ML)', short: 'AHTRI-A2Z', price: 36.80 },
  { name: 'AHTYME (200 ML)', short: 'AHTYME', price: 36.80 },
  { name: 'ATHRIMOX CV 625 (10*1*10)', short: 'ATHRIMOX CV 625', price: 68.00 },
  { name: 'AHTRI-P (20*10)', short: 'AHTRI-P', price: 12.00 },
  { name: 'TRIPAN DSR (10*10)', short: 'TRIPAN DSR', price: 20.80 },
  { name: 'AHTRI SP (10*10)', short: 'AHTRI SP', price: 19.80 },
  { name: 'TRIZOLE OC (30 GM)', short: 'TRIZOLE OC', price: 37.80 },
  { name: 'TRIZOLE 200 (10*10)', short: 'TRIZOLE 200', price: 64.20 },
  { name: 'AHTRI K27 (10*1*10)', short: 'AHTRI K27', price: 38.20 },
  { name: 'TRIDIC GEL (30 GM)', short: 'TRIDIC GEL', price: 55.20 },
  { name: 'AHTRI STRETCH MARK CREAM (50 GM)', short: 'STRETCH MARK', price: 357.37 },
  { name: 'AHTRI 5G SYP (200 ML)', short: 'AHTRI 5G', price: 157.00 },
  { name: 'TRIRAB DSR (10*10)', short: 'TRIRAB DSR', price: 80.46 },
  { name: 'AHTRIMOX CV SUSPENSION (30 ML)', short: 'AHTRIMOX CV SUSP', price: 42.00 },
  { name: 'MAFTRI P (60 ML)', short: 'MAFTRI P', price: 63.70 },
  { name: 'AHTRI 9G (200 ML)', short: 'AHTRI 9G', price: 147.50 },
];

function parseSafeOrders(rawOrders: any): any[] {
  if (!rawOrders) return [];
  if (Array.isArray(rawOrders)) return rawOrders;
  if (typeof rawOrders === 'string') {
    try {
      const parsed = JSON.parse(rawOrders);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return [];
}

function formatSafeCompletedTime(completedAt?: string): string {
  if (!completedAt) return '';
  try {
    const d = new Date(completedAt);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

interface TodayTasksScreenProps {
  currentUserId?: string;
  currentUserName?: string;
  currentUserHqId?: string;
  currentUserHqName?: string;
}

const MR_SUSPENDED_VISIBILITY_DAYS = 4;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function getTodayDateString(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getTomorrowDateString(d: Date = new Date()): string {
  const next = new Date(d);
  next.setDate(next.getDate() + 1);
  return getTodayDateString(next);
}

function toLocalIsoDateFromTimestamp(ts?: string): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (!isNaN(d.getTime())) {
    return getTodayDateString(d);
  }
  return normalizeDateToIsoForAge(ts);
}

function normalizeDateToIsoForAge(dStr?: string): string {
  if (!dStr) return '';
  const trimmed = dStr.trim();
  const dateOnly =
    trimmed.includes('T') && /^\d{4}[-/]\d{1,2}[-/]\d{1,2}T/.test(trimmed)
      ? trimmed.split('T')[0]
      : trimmed;
  const parts = dateOnly.split(/[-/]/);
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    }
    if (parts[2].length === 4) {
      return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
  }
  return dateOnly.slice(0, 10);
}

function isSuspendedBeyondVisibilityWindow(
  task: Pick<MobileTaskItem, 'status' | 'suspended_at' | 'date'>,
  nowMs: number = Date.now(),
  maxDays: number = MR_SUSPENDED_VISIBILITY_DAYS,
): boolean {
  if (!task || task.status !== 'SUSPENDED') return false;
  let suspendedMs = Number.NaN;
  if (task.suspended_at) {
    suspendedMs = Date.parse(task.suspended_at);
  }
  if (!Number.isFinite(suspendedMs) && task.date) {
    const iso = normalizeDateToIsoForAge(task.date);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      suspendedMs = Date.parse(`${iso}T00:00:00.000Z`);
    }
  }
  if (!Number.isFinite(suspendedMs)) return false;
  return nowMs - suspendedMs > maxDays * MS_PER_DAY;
}

function stripInlinePhotoForBulkCache(tasks: MobileTaskItem[]): MobileTaskItem[] {
  return tasks.map((t) => {
    if (typeof t.visit_photo === 'string' && t.visit_photo.startsWith('data:')) {
      const { visit_photo, ...rest } = t;
      return rest;
    }
    return t;
  });
}

export const TodayTasksScreen: React.FC<TodayTasksScreenProps> = ({
  currentUserId = 'usr-mr-02',
  currentUserName = 'Aman Rathore',
  currentUserHqId = 'HQ-SHD-001',
  currentUserHqName = 'Shahdol',
}) => {
  
  const [allTasks, setAllTasks] = useState<MobileTaskItem[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);
  
  const [hqStockMap, setHqStockMap] = useState<Record<string, any>>({});
  const [dynamicMedicines, setDynamicMedicines] = useState<any[]>([]);
  const [availableDepots, setAvailableDepots] = useState<Array<{ id: string; name: string; sub_area?: string }>>([
    { id: 'stk-shd-01', name: 'Tara Pharmacy', sub_area: 'Shahdol Central' },
    { id: 'stk-shd-02', name: 'Parth Medical Agency', sub_area: 'Shahdol Main' },
  ]);

  
  const [deviceCoords, setDeviceCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number;
  } | null>(null);
  const [isReadingGps, setIsReadingGps] = useState<boolean>(false);
  const [liveGpsInfo, setLiveGpsInfo] = useState<string | null>(null);

  
  const [activeElapsedSeconds, setActiveElapsedSeconds] = useState<number>(0);

  
  const [completingTask, setCompletingTask] = useState<MobileTaskItem | null>(null);
  const [visitPhoto, setVisitPhoto] = useState<PhotoResult | null>(null);
  const [showVisitCameraModal, setShowVisitCameraModal] = useState<boolean>(false);
  const [visitOutcome, setVisitOutcome] = useState('');
  const [medPickerVisible, setMedPickerVisible] = useState<boolean>(false);
  const [medPickerOrderId, setMedPickerOrderId] = useState<string | null>(null);
  const [medSearchQuery, setMedSearchQuery] = useState<string>('');
  const [medFilterStock, setMedFilterStock] = useState<'ALL' | 'IN_STOCK' | 'OUT_OF_STOCK'>('ALL');
  const [depotPickerVisible, setDepotPickerVisible] = useState<boolean>(false);
  const [depotPickerOrderId, setDepotPickerOrderId] = useState<string | null>(null);
  const [customDepotInput, setCustomDepotInput] = useState<string>('');
  
  const [modalOrders, setModalOrders] = useState<
    Array<{
      id: string;
      product_name: string;
      quantity: string;
      unit_price: string;
      distributor: string;
    }>
  >([]);

  
  const [activeHqId, setActiveHqId] = useState<string>(currentUserHqId || 'HQ-SHD-001');
  const [activeHqName, setActiveHqName] = useState<string>(currentUserHqName || 'Headquarters');
  const [availableHqs, setAvailableHqs] = useState<Array<{ id: string; name: string; code?: string }>>([
    { id: 'HQ-KOT-001', name: 'Kotma', code: 'KOT' },
    { id: 'HQ-SHD-001', name: 'Shahdol', code: 'SHD' },
    { id: 'HQ-AMB-001', name: 'Ambikapur', code: 'AMB' },
    { id: 'HQ-BSP-001', name: 'Bilaspur', code: 'BSP' },
  ]);

  useEffect(() => {
    (async () => {
      try {
        const res = await ApiConfig.authorizedFetch('/inventory/hqs');
        if (res.ok) {
          const list = await res.json();
          if (Array.isArray(list) && list.length > 0) {
            setAvailableHqs(list);
          }
        }
      } catch {}
    })();
  }, []);

  const loadHqStock = async (targetHqId?: string) => {
    try {
      // An MR can ONLY see their assigned HQ stock
      const hq = currentUserHqId || targetHqId || activeHqId || 'HQ-KOT-001';
      const res = await ApiConfig.authorizedFetch(`/inventory/hq-stock?hq_id=${encodeURIComponent(hq)}`);
      if (res.ok) {
        const data = await res.json();
        const displayHqId = currentUserHqId || data.hq_id || 'HQ-KOT-001';
        const displayHqName = currentUserHqName || data.hq_name || 'Kotma';
        setActiveHqId(displayHqId);
        setActiveHqName(displayHqName);
        if (Array.isArray(data.stockers) && data.stockers.length > 0) {
          setAvailableDepots(data.stockers);
        }
        if (Array.isArray(data.hqs) && data.hqs.length > 0) {
          setAvailableHqs(data.hqs);
        }
        const map: Record<string, any> = {};
        const medList: any[] = [];
        const normKey = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

        (data.medicines || []).forEach((m: any) => {
          const fullName = `${m.medicine_name} (${m.packing || m.unit || ''})`;
          map[m.medicine_name.toLowerCase().trim()] = m;
          map[m.medicine_id] = m;
          map[fullName.toLowerCase().trim()] = m;
          map[normKey(m.medicine_name)] = m;
          map[normKey(fullName)] = m;
          const short = m.medicine_name.split(' (')[0].toLowerCase().trim();
          map[short] = m;
          map[normKey(short)] = m;

          medList.push({
            name: fullName,
            short: m.medicine_name,
            price: m.pts_rate || m.base_price || 0,
            available_stock: m.available_stock,
            is_out_of_stock: m.is_out_of_stock,
            is_low_stock: m.is_low_stock,
            stock_status: m.stock_status,
            hq_breakdown: m.hq_breakdown || [],
            internal_depots: m.internal_depots || [],
          });
        });
        setHqStockMap(map);
        if (medList.length > 0) {
          setDynamicMedicines(medList);
        }
      }
    } catch {
      // Offline fallback
    }
  };

  useEffect(() => {
    // Strictly isolate stock to the logged-in MR's assigned Headquarters
    const targetHq = currentUserHqId || completingTask?.hq_id || 'HQ-KOT-001';
    const targetHqName = currentUserHqName || completingTask?.hq_name || 'Kotma';
    setActiveHqId(targetHq);
    setActiveHqName(targetHqName);
    loadHqStock(targetHq);
  }, [currentUserHqId, currentUserHqName]);

  const handleAddModalOrder = () => {
    const nextIdx = modalOrders.length + 1;
    const defaultDist = modalOrders[0]?.distributor || availableDepots[0]?.name || 'Main Medical Store';
    setModalOrders((prev) => [
      ...prev,
      {
        id: `mord-${Date.now()}-${nextIdx}`,
        product_name: '',
        quantity: '1',
        unit_price: '0',
        distributor: defaultDist,
      },
    ]);
  };

  const handleRemoveModalOrder = (id: string) => {
    setModalOrders((prev) => prev.filter((o) => o.id !== id));
  };

  const handleUpdateModalOrder = (id: string, field: string, val: string) => {
    setModalOrders((prev) =>
      prev.map((o) => (o.id === id ? { ...o, [field]: val } : o))
    );
  };

  
  const handleSelectMedicineForOrder = (id: string, name: string, price: number, preferredDistributor?: string) => {
    setModalOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        let dist = o.distributor || preferredDistributor || '';
        if (!dist && availableDepots.length > 0) {
          const cleanName = (name || '').toLowerCase().trim();
          const shortName = cleanName.split(' (')[0];
          const stock = hqStockMap[cleanName] || hqStockMap[shortName];
          if (stock && Array.isArray(stock.internal_depots)) {
            const inStockDep = stock.internal_depots.find((d: any) => d.stock > 0);
            if (inStockDep) dist = inStockDep.stocker_name;
          }
          if (!dist) dist = availableDepots[0].name;
        }
        return {
          ...o,
          product_name: name,
          unit_price: String(price),
          distributor: dist,
          quantity: (!o.quantity || parseInt(o.quantity) <= 0) ? '1' : o.quantity,
        };
      })
    );
  };

  const openMedicinePickerForOrder = (orderId: string) => {
    setMedPickerOrderId(orderId);
    setMedSearchQuery('');
    setMedFilterStock('ALL');
    setMedPickerVisible(true);
  };

  const openStockLocationPicker = (orderId: string) => {
    setDepotPickerOrderId(orderId);
    setCustomDepotInput('');
    setDepotPickerVisible(true);
  };

  
  const [taskTab, setTaskTab] = useState<'AGENDA' | 'HISTORY'>('AGENDA');
  const [agendaFilter, setAgendaFilter] = useState<'ASSIGNED' | 'SUSPENDED'>('ASSIGNED');
  const todayIso = getTodayDateString();
  const tomorrowIso = getTomorrowDateString();
  const [suspendedDateFilter, setSuspendedDateFilter] = useState<'TODAY' | 'TOMORROW' | 'RECENT_4D' | 'CUSTOM'>('TODAY');
  const [suspendedCustomDate, setSuspendedCustomDate] = useState<string>(() => getTodayDateString());

  
  const isCancelledTask = (status?: string): boolean => {
    if (!status) return false;
    const s = String(status).trim().toUpperCase();
    return s === 'CANCELLED' || s === 'CANCELED' || s === 'CANCEL';
  };

  
  const myTasks = allTasks.filter(
    (t) =>
      t.assigned_mr_id === currentUserId &&
      !isCancelledTask(t.status) &&
      !isSuspendedBeyondVisibilityWindow(t)
  );
  const agendaTasks = myTasks
    .filter((t) => t.status !== 'COMPLETED' && !isCancelledTask(t.status))
    .sort((a, b) => {
      if (a.sequence_order !== undefined && b.sequence_order !== undefined) {
        return a.sequence_order - b.sequence_order;
      }
      if (a.sequence_order !== undefined) return -1;
      if (b.sequence_order !== undefined) return 1;
      return (a.time || '').localeCompare(b.time || '');
    });
  const assignedAgendaTasks = agendaTasks.filter((t) => t.status !== 'SUSPENDED');
  const suspendedAgendaTasks = agendaTasks.filter((t) => t.status === 'SUSPENDED');

  const matchesSuspendedFilter = (
    task: MobileTaskItem,
    mode: 'TODAY' | 'TOMORROW' | 'RECENT_4D' | 'CUSTOM',
    customInput: string,
  ): boolean => {
    if (mode === 'RECENT_4D') return true;
    const taskIso = normalizeDateToIsoForAge(task.date);
    if (mode === 'TODAY') {
      return taskIso === todayIso;
    }
    if (mode === 'TOMORROW') {
      return taskIso === tomorrowIso;
    }
    const cleaned = customInput.trim();
    if (!cleaned) return true;
    const targetIso = toApiDateYYYYMMDD(cleaned) || normalizeDateToIsoForAge(cleaned);
    if (/^\d{4}-\d{2}-\d{2}$/.test(targetIso)) {
      return taskIso === targetIso;
    }
    return taskIso.includes(cleaned) || formatDateDDMMYYYY(task.date).includes(cleaned);
  };

  const todaySuspendedCount = suspendedAgendaTasks.filter((t) =>
    matchesSuspendedFilter(t, 'TODAY', ''),
  ).length;
  const tomorrowSuspendedCount = suspendedAgendaTasks.filter((t) =>
    matchesSuspendedFilter(t, 'TOMORROW', ''),
  ).length;
  const suspendedDateCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    suspendedAgendaTasks.forEach((t) => {
      const iso = normalizeDateToIsoForAge(t.date);
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
        counts.set(iso, (counts.get(iso) || 0) + 1);
      }
    });
    return counts;
  }, [suspendedAgendaTasks]);
  const availableSuspendedDates = React.useMemo(
    () => Array.from(suspendedDateCounts.keys()).sort((a, b) => b.localeCompare(a)),
    [suspendedDateCounts],
  );
  const filteredSuspendedTasks = suspendedAgendaTasks.filter((t) =>
    matchesSuspendedFilter(t, suspendedDateFilter, suspendedCustomDate),
  );
  const visibleAgendaTasks =
    agendaFilter === 'SUSPENDED' ? filteredSuspendedTasks : assignedAgendaTasks;
  const historyTasks = myTasks.filter((t) => t.status === 'COMPLETED' && !isCancelledTask(t.status));

  
  const [historyDateFilter, setHistoryDateFilter] = React.useState<string>(() => getTodayDateString());

  
  useEffect(() => {
    (async () => {
      try {
        let cachedAll: MobileTaskItem[] = [];
        const rawAll = await AsyncStorage.getItem(`@ahtri_all_tasks_cache_${currentUserId}`);
        if (rawAll) {
          const parsed = JSON.parse(rawAll);
          if (Array.isArray(parsed)) {
            cachedAll = parsed.filter(
              (t) => !isCancelledTask(t.status) && !isSuspendedBeyondVisibilityWindow(t)
            );
          }
        }

        let cachedCompleted: MobileTaskItem[] = [];
        const rawCompleted = await AsyncStorage.getItem(`@ahtri_completed_tasks_${currentUserId}`);
        if (rawCompleted) {
          const parsed = JSON.parse(rawCompleted);
          if (Array.isArray(parsed)) cachedCompleted = parsed.filter((t) => !isCancelledTask(t.status));
        }

        const map = new Map<string, MobileTaskItem>();
        cachedAll.forEach((t) => map.set(t.id, t));
        cachedCompleted.forEach((t) => map.set(t.id, t));

        if (map.size > 0) {
          setAllTasks(Array.from(map.values()));
        }
      } catch {}
    })();
  }, [currentUserId]);

  
  const restoreCachedTasks = async () => {
    try {
      const raw = await AsyncStorage.getItem(`@ahtri_all_tasks_cache_${currentUserId}`);
      if (raw) {
        const cached = JSON.parse(raw);
        if (Array.isArray(cached) && cached.length > 0) {
          setAllTasks(
            cached.filter((t) => !isCancelledTask(t.status) && !isSuspendedBeyondVisibilityWindow(t))
          );
        }
      }
    } catch {}
  };

  const fetchTasksFromBackend = async () => {
    if (!currentUserId) return;
    try {
      const res = await ApiConfig.authorizedFetch(
        `/tasks?mr_id=${encodeURIComponent(currentUserId)}`,
        { method: 'GET' },
        { overrideUserId: currentUserId }
      );
      if (res.ok) {
        setSyncError(null);
        const data = await res.json();
        if (Array.isArray(data)) {
          
          let locallyCompleted: MobileTaskItem[] = [];
          try {
            const raw = await AsyncStorage.getItem(`@ahtri_completed_tasks_${currentUserId}`);
            if (raw) locallyCompleted = JSON.parse(raw);
          } catch {}
          const localCompMap = new Map(locallyCompleted.map((c) => [c.id, c]));

          
          const activeBackendTasks = data.filter(
            (t: any) =>
              !isCancelledTask(t.status) &&
              !t.deleted_at &&
              !isSuspendedBeyondVisibilityWindow(t)
          );

          
          const localTasksMap = new Map<string, MobileTaskItem>();
          allTasks.forEach((at) => localTasksMap.set(at.id, at));

          const backendMapped: MobileTaskItem[] = activeBackendTasks.map((t: any) => {
            const locallyComp = localCompMap.get(t.id);
            if (locallyComp) {
              return locallyComp;
            }
            const localExisting = localTasksMap.get(t.id);
            const resolvedPhoto = t.visit_photo || t.photo_url || t.verification_photo_key || t.photo_key || localExisting?.visit_photo;
            return {
              id: t.id,
              title: t.title,
              date: t.date,
              time: t.time,
              assigned_mr_id: t.assigned_mr_id,
              assigned_mr_name: t.assigned_mr_name || currentUserName,
              location_name: t.location_name || 'Designated Clinic',
              address: t.address || t.location_name || '',
              latitude: t.latitude,
              longitude: t.longitude,
              geofence_radius_m: t.geofence_radius_m || 50,
              priority: t.priority || 'MEDIUM',
              status: (t.status === 'COMPLETED' ? 'COMPLETED' : localExisting?.status === 'ORDER_PENDING' ? 'ORDER_PENDING' : t.status),
              hq_id: currentUserHqId || t.hq_id,
              hq_name: currentUserHqName || t.hq_name,
              started_at: t.started_at || localExisting?.started_at,
              completed_at: t.completed_at || localExisting?.completed_at,
              outcome: t.outcome || localExisting?.outcome,
              orders: t.orders || localExisting?.orders,
              suspended_at: t.suspended_at,
              suspended_reason: t.suspended_reason,
              products: t.products || localExisting?.products || [],
              route_batch_id: t.route_batch_id || localExisting?.route_batch_id,
              route_batch_name: t.route_batch_name || localExisting?.route_batch_name,
              tp_entry_id: t.tp_entry_id || localExisting?.tp_entry_id,
              sequence_order: t.sequence_order !== undefined ? t.sequence_order : localExisting?.sequence_order,
              visit_photo: resolvedPhoto,
            };
          });

          
          const explicitlyCancelledIds = new Set(
            data.filter((t: any) => isCancelledTask(t.status) || t.deleted_at).map((t: any) => t.id)
          );

          const backendIdSet = new Set(activeBackendTasks.map((t: any) => t.id));

          // 3. Merge: backendMapped is primary.
          // CRITICAL FIX: Only preserve locally completed tasks if their ID still exists on the server!
          // If the task was deleted from Admin Panel, it will NOT be in backendIdSet and will NOT be resurrected.
          const mergedMap = new Map<string, MobileTaskItem>();
          backendMapped.forEach((t) => mergedMap.set(t.id, t));
          locallyCompleted.forEach((lc) => {
            if (backendIdSet.has(lc.id) && !explicitlyCancelledIds.has(lc.id) && !isCancelledTask(lc.status)) {
              mergedMap.set(lc.id, lc);
            }
          });

          // 4. Final tasks: backend is authoritative, deleted tasks are permanently eliminated
          const finalTasks = Array.from(mergedMap.values());

          const finalCompleted = finalTasks.filter((t) => t.status === 'COMPLETED');
          await AsyncStorage.setItem(
            `@ahtri_completed_tasks_${currentUserId}`,
            JSON.stringify(stripInlinePhotoForBulkCache(finalCompleted))
          ).catch(() => {});
          await AsyncStorage.setItem(
            `@ahtri_all_tasks_cache_${currentUserId}`,
            JSON.stringify(stripInlinePhotoForBulkCache(finalTasks))
          ).catch(() => {});

          setAllTasks(finalTasks);
        }
      } else {
        setSyncError(
          res.status === 401 || res.status === 403
            ? 'Session expired or unauthorized. Please log out and log in again.'
            : `Unable to sync tasks from server (HTTP ${res.status}). Tap Retry.`
        );
        await restoreCachedTasks();
      }
    } catch {
      setSyncError('Network slow or server waking up. Showing cached tasks if available.');
      await restoreCachedTasks();
    }
  };

  useEffect(() => {
    fetchTasksFromBackend();
    
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') {
        fetchTasksFromBackend();
      }
    }, 25000);

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        fetchTasksFromBackend();
      }
    });

    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [currentUserId]);

  
  const availableHistoryDates = React.useMemo(() => {
    const dates = new Set<string>();
    historyTasks.forEach((t) => {
      const iso = normalizeDateToIsoForAge(t.date) || toLocalIsoDateFromTimestamp(t.completed_at);
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && iso !== todayIso) {
        dates.add(iso);
      }
    });
    return Array.from(dates).sort((a, b) => b.localeCompare(a));
  }, [historyTasks, todayIso]);

  
  const filteredHistoryTasks = React.useMemo(() => {
    if (historyDateFilter === 'ALL') return historyTasks;
    return historyTasks.filter((t) => {
      const taskIso = normalizeDateToIsoForAge(t.date);
      const completedIso = toLocalIsoDateFromTimestamp(t.completed_at);
      return taskIso === historyDateFilter || completedIso === historyDateFilter;
    });
  }, [historyTasks, historyDateFilter]);

  
  const historyMetrics = React.useMemo(() => {
    const totalCalls = filteredHistoryTasks.length;
    let totalRevenue = 0;
    let totalUnits = 0;
    let totalSecs = 0;

    filteredHistoryTasks.forEach((t) => {
      totalSecs += Number(t.duration_seconds) || 0;
      const orders = parseSafeOrders(t.orders);
      orders.forEach((o) => {
        const qty = Number(o?.quantity) || 0;
        const price = Number(o?.unit_price) || 0;
        const amt = Number(o?.total_amount) || (qty * price);
        totalRevenue += isNaN(amt) ? 0 : amt;
        totalUnits += isNaN(qty) ? 0 : qty;
      });
    });

    return { totalCalls, totalRevenue, totalUnits, totalSecs };
  }, [filteredHistoryTasks]);

  
  const handleReadLiveGPS = async (silent = false) => {
    setIsReadingGps(true);
    try {
      const coords = await LocationService.getCurrentLocation({ timeoutMs: 10000, targetAccuracy: 25 });
      if (coords) {
        const accuracy = coords.accuracy ? Math.round(coords.accuracy) : 10;
        setDeviceCoords({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy,
        });
        const grade = LocationService.getAccuracyGrade(accuracy);
        setLiveGpsInfo(
          `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)} (${grade.badgeText})`,
        );
        if (!silent) {
          Alert.alert(
            'GPS Sensor Synced',
            `Current Device GPS:\nLat: ${coords.latitude.toFixed(5)}\nLng: ${coords.longitude.toFixed(5)}\nAccuracy: ±${accuracy}m (${grade.label})`,
          );
        }
      } else if (!silent) {
        Alert.alert(
          'GPS Notice',
          'Could not obtain GPS lock. Please ensure Location Permissions and GPS are enabled.',
        );
      }
    } catch (err: any) {
      if (!silent) {
        Alert.alert('Location Error', err?.message || 'Failed to read device GPS.');
      }
    } finally {
      setIsReadingGps(false);
    }
  };

  
  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    LocationService.startWatching((coords) => {
      const accuracy = coords.accuracy ? Math.round(coords.accuracy) : 10;
      setDeviceCoords({
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy,
      });
      const grade = LocationService.getAccuracyGrade(accuracy);
      setLiveGpsInfo(
        `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)} (${grade.badgeText})`,
      );
    }).then((unsub) => {
      unsubscribe = unsub;
    });

    return () => {
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, []);

  
  useEffect(() => {
    if (!completingTask || completingTask.status !== 'IN_PROGRESS') return;
    const startMs = completingTask.started_at
      ? new Date(completingTask.started_at).getTime()
      : Date.now();
    const updateTimer = () => {
      const now = Date.now();
      setActiveElapsedSeconds(Math.max(0, Math.floor((now - startMs) / 1000)));
    };
    updateTimer();
    const timerInterval = setInterval(updateTimer, 1000);
    return () => clearInterval(timerInterval);
  }, [completingTask]);

  const formatTimer = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const formatDistance = (meters: number) => {
    if (meters >= 1000) {
      return `${(meters / 1000).toFixed(1)}km`;
    }
    return `${Math.round(meters)}m`;
  };

  
  const getTaskDistance = (task: MobileTaskItem): number | null => {
    if (!deviceCoords) return null;
    return LocationService.calculateDistanceMeters(
      deviceCoords.latitude,
      deviceCoords.longitude,
      task.latitude,
      task.longitude,
    );
  };

  
  const handleCaptureVisitPhoto = async () => {
    setShowVisitCameraModal(true);
  };

  const handleVisitPhotoCaptured = (photo: CapturedGeoPhoto) => {
    setVisitPhoto(photo);
    const photoStr = (photo.base64 && photo.base64.startsWith('data:')) ? photo.base64 : photo.uri;
    if (completingTask) {
      if (photoStr) {
        AsyncStorage.setItem(`@ahtri_task_photo_${completingTask.id}`, photoStr).catch(() => {});
      }
      setCompletingTask((prev) => (prev ? { ...prev, visit_photo: photoStr } : prev));
    }
    const isStamped = photo.stamped !== false;
    setTimeout(() => {
      Alert.alert(
        isStamped ? 'Geotagged Photo Attached ✓' : 'Photo Attached (Unstamped)',
        isStamped
          ? 'On-site clinic photo captured with live GPS and timestamp.'
          : 'Photo captured and saved with GPS coordinates, though the visual overlay stamp could not be rendered on this device.',
      );
    }, 250);
  };

  
  const handleGetDirections = (task: MobileTaskItem) => {
    const url = `https://www.google.com/maps/dir/?api=1&destination=${task.latitude},${task.longitude}`;
    Linking.openURL(url).catch(() => {
      Alert.alert('Error', 'Unable to open Google Maps');
    });
  };

  
  const handleStartTask = async (task: MobileTaskItem) => {
    if (task.status === 'SUSPENDED') {
      Alert.alert(
        'TASK SUSPENDED',
        `Scheduled date (${formatDateDDMMYYYY(task.date)}) has passed without visit completion. This task is locked by company administration.\n\nOnly Administrator can unsuspend it so you can complete this task.`,
      );
      return;
    }

    
    let currentCoords = deviceCoords;
    if (!currentCoords || (currentCoords.accuracy && currentCoords.accuracy > 40)) {
      setIsReadingGps(true);
      const fresh = await LocationService.getCurrentLocation({ timeoutMs: 8000, targetAccuracy: 25 });
      if (fresh) {
        const acc = fresh.accuracy ? Math.round(fresh.accuracy) : 10;
        currentCoords = {
          latitude: fresh.latitude,
          longitude: fresh.longitude,
          accuracy: acc,
        };
        setDeviceCoords(currentCoords);
        const grade = LocationService.getAccuracyGrade(acc);
        setLiveGpsInfo(`${fresh.latitude.toFixed(4)}, ${fresh.longitude.toFixed(4)} (${grade.badgeText})`);
      }
      setIsReadingGps(false);
    }

    if (!currentCoords) {
      Alert.alert(
        'GPS Sensor Syncing',
        'Acquiring your real-time location coordinates. Please ensure GPS is enabled...',
      );
      await handleReadLiveGPS(false);
      return;
    }

    const dist = LocationService.calculateDistanceMeters(
      currentCoords.latitude,
      currentCoords.longitude,
      task.latitude,
      task.longitude,
    );

    const accuracy = currentCoords.accuracy || 10;
    const baseRadius = Math.max(task.geofence_radius_m || 50, 100);
    const effectiveRadius = LocationService.calculateEffectiveGeofence(baseRadius, accuracy);

    const proceedWithTask = async (onSiteOverride = false) => {
      const startTime = new Date().toISOString();
      const inProgressTask: MobileTaskItem = {
        ...task,
        status: 'IN_PROGRESS',
        started_at: startTime,
      };

      setAllTasks((prev) =>
        prev.map((t) => (t.id === task.id ? inProgressTask : t)),
      );

      
      setVisitPhoto(null);
      setVisitOutcome('');
      setCompletingTask(inProgressTask);

      
      try {
        const baseUrl = await ApiConfig.getBaseUrl();
        const headers = await ApiConfig.getAuthHeaders();
        await fetch(`${baseUrl}/tasks/${task.id}/start`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            latitude: currentCoords?.latitude || task.latitude,
            longitude: currentCoords?.longitude || task.longitude,
            gps_accuracy_m: accuracy,
            on_site_override: onSiteOverride,
          }),
        });
      } catch {
        // Offline fallback
      }
    };

    if (dist > effectiveRadius) {
      
      if (dist <= 350) {
        Alert.alert(
          'Location Calibration Notice',
          `Current GPS reading is ${formatDistance(dist)} from ${task.location_name} (Accuracy: ±${accuracy}m).\n\nIf you are physically present at the doctor clinic/facility, you can verify your on-site presence now.`,
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Re-sync GPS',
              onPress: () => handleReadLiveGPS(false),
            },
            {
              text: 'Start Task (I am On-Site)',
              style: 'default',
              onPress: () => proceedWithTask(true),
            },
          ],
        );
        return;
      }

      Alert.alert(
        'Geofence Range Notice',
        `You are currently ${formatDistance(dist)} away from ${task.location_name}.\n\nAllowed range for this facility: ${Math.round(effectiveRadius)}m.\n\nIf you are already inside the clinic, tap "Refresh GPS Location" above to update your phone's sensor.`,
      );
      return;
    }

    
    proceedWithTask(false);
  };

  
  const handleOpenCompleteSheet = async (task: MobileTaskItem) => {
    if (task.status === 'SUSPENDED') {
      Alert.alert(
        'Task Suspended',
        'This task is suspended. Please contact Administrator to unsuspend.',
      );
      return;
    }
    let existingPhoto = task.visit_photo || (task as any).photo_url || (task as any).verification_photo_key;
    if (!existingPhoto || existingPhoto.length < 10) {
      try {
        const cached = await AsyncStorage.getItem(`@ahtri_task_photo_${task.id}`);
        if (cached && cached.trim().length > 10) {
          existingPhoto = cached;
        }
      } catch {}
    }
    if (existingPhoto) {
      setVisitPhoto({
        uri: existingPhoto,
        base64: existingPhoto.startsWith('data:') ? existingPhoto : undefined,
        width: 800,
        height: 600,
      });
    } else {
      setVisitPhoto(null);
    }
    setVisitOutcome(task.outcome || '');
    setCompletingTask({
      ...task,
      visit_photo: existingPhoto || task.visit_photo,
    });
  };

  
  const handleSkipOrder = async () => {
    if (!completingTask) return;

    const endTime = new Date();
    const startTime = completingTask.started_at
      ? new Date(completingTask.started_at)
      : new Date(Date.now() - 15 * 60 * 1000);
    const duration = Math.max(60, Math.round((endTime.getTime() - startTime.getTime()) / 1000));

    let photoPayload: string | undefined = undefined;
    if (visitPhoto?.base64 && visitPhoto.base64.startsWith('data:image')) {
      photoPayload = visitPhoto.base64;
    } else if (visitPhoto?.base64 && !visitPhoto.base64.startsWith('file:') && !visitPhoto.base64.startsWith('content:')) {
      const raw = visitPhoto.base64.includes(',') ? visitPhoto.base64.split(',')[1] : visitPhoto.base64;
      photoPayload = `data:image/jpeg;base64,${raw}`;
    } else if (visitPhoto?.uri && visitPhoto.uri.startsWith('data:image')) {
      photoPayload = visitPhoto.uri;
    } else {
      const targetUri = visitPhoto?.uri || (visitPhoto?.base64 && visitPhoto.base64.startsWith('file:') ? visitPhoto.base64 : null);
      if (targetUri) {
        try {
          const raw = await FileSystem.readAsStringAsync(targetUri, { encoding: FileSystem.EncodingType.Base64 });
          if (raw && raw.length > 50) {
            photoPayload = `data:image/jpeg;base64,${raw}`;
          }
        } catch (fsErr) {
          console.warn('FileSystem direct read error in handleSkipOrder:', fsErr);
        }
      }
    }

    if (!photoPayload) {
      photoPayload = completingTask.visit_photo || (completingTask as any).photo_url;
    }
    if (!photoPayload) {
      try {
        const cached = await AsyncStorage.getItem(`@ahtri_task_photo_${completingTask.id}`);
        if (cached && cached.trim().length > 10) photoPayload = cached;
      } catch {}
    }

    // Persist photo in disk cache permanently for this task
    if (photoPayload) {
      try {
        await AsyncStorage.setItem(`@ahtri_task_photo_${completingTask.id}`, photoPayload);
      } catch {}
    }

    const pendingTask: MobileTaskItem = {
      ...completingTask,
      status: 'ORDER_PENDING',
      duration_seconds: duration,
      outcome: visitOutcome || 'Detailing concluded - Order skipped for now',
      visit_photo: photoPayload,
    };

    setAllTasks((prev) => {
      const updated = prev.map((t) => (t.id === completingTask.id ? pendingTask : t));
      try {
        AsyncStorage.setItem(
          `@ahtri_all_tasks_cache_${currentUserId}`,
          JSON.stringify(stripInlinePhotoForBulkCache(updated)),
        ).catch(() => {});
      } catch {}
      return updated;
    });

    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();
      await fetch(`${baseUrl}/tasks/${completingTask.id}/skip-order`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          latitude: deviceCoords?.latitude || completingTask.latitude,
          longitude: deviceCoords?.longitude || completingTask.longitude,
          gps_accuracy_m: deviceCoords?.accuracy || 10,
          outcome: visitOutcome || 'Detailing finished; order pending',
          visit_photo: photoPayload,
          photo_key: photoPayload,
        }),
      });
      fetchTasksFromBackend();
    } catch {
      // Offline fallback
    }

    const locName = completingTask.location_name;
    setCompletingTask(null);
    setVisitPhoto(null);

    Alert.alert(
      'Order Skipped for Now ⏸️',
      `Visit recorded for ${locName}.\n\nStatus: ORDER PENDING.\nYou can return to this task from your agenda whenever you receive the doctor's order (e.g. this evening) to submit the final order and complete the task.`,
      [{ text: 'OK' }],
    );
  };

  
  const handleSubmitCompletion = async () => {
    if (!completingTask) return;

    const endTime = new Date();
    const startTime = completingTask.started_at
      ? new Date(completingTask.started_at)
      : new Date(Date.now() - 35 * 60 * 1000);
    const duration = Math.max(60, Math.round((endTime.getTime() - startTime.getTime()) / 1000));

    const validOrders = modalOrders
      .filter((o) => (parseInt(o.quantity) || 0) > 0 && o.product_name.trim().length > 0)
      .map((o) => ({
        product_name: o.product_name,
        quantity: parseInt(o.quantity) || 0,
        unit_price: parseFloat(o.unit_price) || 0,
        total_amount: (parseInt(o.quantity) || 0) * (parseFloat(o.unit_price) || 0),
        distributor: o.distributor || 'MedPlus Saket',
      }));
    const totalOrderAmount = validOrders.reduce((sum, o) => sum + o.total_amount, 0);
    const totalOrderUnits = validOrders.reduce((sum, o) => sum + o.quantity, 0);

    
    let photoPayload: string | undefined = undefined;
    if (visitPhoto?.base64 && visitPhoto.base64.startsWith('data:image')) {
      photoPayload = visitPhoto.base64;
    } else if (visitPhoto?.base64 && !visitPhoto.base64.startsWith('file:') && !visitPhoto.base64.startsWith('content:')) {
      const raw = visitPhoto.base64.includes(',') ? visitPhoto.base64.split(',')[1] : visitPhoto.base64;
      photoPayload = `data:image/jpeg;base64,${raw}`;
    } else if (visitPhoto?.uri && visitPhoto.uri.startsWith('data:image')) {
      photoPayload = visitPhoto.uri;
    } else if (completingTask.visit_photo) {
      photoPayload = completingTask.visit_photo;
    } else if ((completingTask as any).photo_url) {
      photoPayload = (completingTask as any).photo_url;
    } else {
      const targetUri = visitPhoto?.uri || (visitPhoto?.base64 && visitPhoto.base64.startsWith('file:') ? visitPhoto.base64 : null);
      if (targetUri) {
        try {
          const raw = await FileSystem.readAsStringAsync(targetUri, { encoding: FileSystem.EncodingType.Base64 });
          if (raw && raw.length > 50) {
            photoPayload = `data:image/jpeg;base64,${raw}`;
          }
        } catch (fsErr) {
          console.warn('FileSystem direct read error in handleSubmitCompletion:', fsErr);
        }
      }
    }
    if (!photoPayload && completingTask.visit_photo) {
      photoPayload = completingTask.visit_photo;
    } else if (!photoPayload && (completingTask as any).photo_url) {
      photoPayload = (completingTask as any).photo_url;
    }

    if (photoPayload && completingTask.id) {
      try {
        await AsyncStorage.setItem(`@ahtri_task_photo_${completingTask.id}`, photoPayload);
      } catch {}
    }

    const completedTask: MobileTaskItem = {
      ...completingTask,
      status: 'COMPLETED',
      completed_at: endTime.toISOString(),
      duration_seconds: duration,
      outcome: visitOutcome,
      orders: validOrders,
      visit_photo: photoPayload,
    };

    setAllTasks((prev) => {
      const updated = prev.map((t) => (t.id === completingTask.id ? completedTask : t));
      try {
        const completedList = updated.filter((t) => t.status === 'COMPLETED');
        AsyncStorage.setItem(
          `@ahtri_completed_tasks_${currentUserId}`,
          JSON.stringify(stripInlinePhotoForBulkCache(completedList)),
        ).catch(() => {});
        AsyncStorage.setItem(
          `@ahtri_all_tasks_cache_${currentUserId}`,
          JSON.stringify(stripInlinePhotoForBulkCache(updated)),
        ).catch(() => {});
      } catch {}
      return updated;
    });

    
    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();
      const endpoint = completingTask.status === 'ORDER_PENDING'
        ? `${baseUrl}/tasks/${completingTask.id}/submit-order`
        : `${baseUrl}/tasks/${completingTask.id}/complete`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          latitude: deviceCoords?.latitude || completingTask.latitude,
          longitude: deviceCoords?.longitude || completingTask.longitude,
          gps_accuracy_m: deviceCoords?.accuracy || 10,
          outcome: visitOutcome,
          orders: validOrders,
          visit_photo: photoPayload,
          photo_key: photoPayload,
        }),
      });
      if (res.ok) {
        fetchTasksFromBackend();
      }
    } catch {
      // Offline fallback
    }

    setCompletingTask(null);
    setVisitPhoto(null);

    
    const effectiveHqTitle = completingTask.hq_name || currentUserHqName || 'HQ';
    const stockShortages: string[] = [];
    validOrders.forEach((o) => {
      const clean = o.product_name.toLowerCase().trim();
      const short = clean.split(' (')[0];
      const stock = hqStockMap[clean] || hqStockMap[short];
      if (stock) {
        if (stock.is_out_of_stock) {
          stockShortages.push(`• ${o.product_name}: OUT OF STOCK (0 in ${effectiveHqTitle} stock, ${o.quantity} ordered)`);
        } else if (stock.available_stock < o.quantity) {
          stockShortages.push(`• ${o.product_name}: Insufficient Stock (${stock.available_stock} available, ${o.quantity} ordered)`);
        } else if (stock.is_low_stock) {
          stockShortages.push(`• ${o.product_name}: LOW STOCK (${stock.available_stock} left in depot)`);
        }
      }
    });

    if (stockShortages.length > 0) {
      Alert.alert(
        '⚠️ Order Placed - Stock Alert!',
        `Call concluded for ${completingTask.location_name}.\n\n• Orders: ${validOrders.length} products (${totalOrderUnits} units • ₹${totalOrderAmount.toLocaleString()})\n\n⚠️ Stock Shortage Notice at ${effectiveHqTitle}:\n${stockShortages.join('\n')}\n\nBoth you and the Admin have received an alert so this stock can be replenished.`,
        [
          { text: 'Stay on Agenda', style: 'cancel' },
          { text: 'View in History →', onPress: () => setTaskTab('HISTORY') },
        ],
      );
    } else {
      Alert.alert(
        'Visit Finalized & Logged! ✓',
        `Call concluded for ${completingTask.location_name}.\n\n• Duration: ${formatTimer(duration)}\n• Feedback: "${visitOutcome.slice(0, 50)}${visitOutcome.length > 50 ? '...' : ''}"\n• Orders: ${validOrders.length} products (${totalOrderUnits} units • ₹${totalOrderAmount.toLocaleString()})\n\nThis call has been closed and moved to 'Completed & History'.`,
        [
          { text: 'Stay on Agenda', style: 'cancel' },
          { text: 'View in History →', onPress: () => setTaskTab('HISTORY') },
        ],
      );
    }
  };

  return (
    <ScrollView style={styles.container}>
      {/* Representative Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>My Field Calls</Text>
        <Text style={styles.headerSub}>
          {currentUserName} • Today's Schedule & History
        </Text>
      </View>

      {/* Top Segmented Tab Navigation */}
      <View style={styles.segmentContainer}>
        <TouchableOpacity
          style={[styles.segmentBtn, taskTab === 'AGENDA' ? styles.segmentBtnActive : styles.segmentBtnInactive]}
          onPress={() => setTaskTab('AGENDA')}
          activeOpacity={0.75}
        >
          <Text style={[styles.segmentBtnText, taskTab === 'AGENDA' ? styles.segmentBtnTextActive : {}]}>
            Today's Agenda ({agendaTasks.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.segmentBtn, taskTab === 'HISTORY' ? styles.segmentBtnActive : styles.segmentBtnInactive]}
          onPress={() => setTaskTab('HISTORY')}
          activeOpacity={0.75}
        >
          <Text style={[styles.segmentBtnText, taskTab === 'HISTORY' ? styles.segmentBtnTextActive : {}]}>
            Completed ({historyTasks.length})
          </Text>
        </TouchableOpacity>
      </View>

      {syncError && (
        <View style={{ marginHorizontal: 14, marginTop: 10, padding: 12, borderRadius: 10, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FCA5A5', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: '#991B1B' }}>
            {syncError}
          </Text>
          <TouchableOpacity
            onPress={() => fetchTasksFromBackend()}
            style={{ backgroundColor: '#DC2626', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* === TAB 1: TODAY'S AGENDA (ACTIVE CALLS ONLY) === */}
      {taskTab === 'AGENDA' && (
        <>
          {/* Compact 1-Row GPS Status Strip */}
          <View style={styles.simBox}>
            <View style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Text style={styles.simHeader}>Phone GPS</Text>
                {deviceCoords ? (
                  (() => {
                    const grade = LocationService.getAccuracyGrade(deviceCoords.accuracy);
                    return (
                      <View style={{ backgroundColor: `${grade.color}18`, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                        <Text style={{ fontSize: 11, color: grade.color, fontWeight: '700' }}>
                          {grade.badgeText}
                        </Text>
                      </View>
                    );
                  })()
                ) : (
                  <Text style={{ fontSize: 11, color: '#B45309', fontWeight: '700' }}>
                    Searching for GPS signal...
                  </Text>
                )}
              </View>
              <Text style={{ fontSize: 11, color: '#64748B', marginTop: 2 }} numberOfLines={1}>
                {deviceCoords
                  ? `${deviceCoords.latitude.toFixed(4)}, ${deviceCoords.longitude.toFixed(4)}`
                  : 'Turn on Location to unlock clinic check-in'}
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.liveGpsBtn, isReadingGps ? { opacity: 0.7 } : {}]}
              onPress={() => handleReadLiveGPS(false)}
              disabled={isReadingGps}
              activeOpacity={0.75}
            >
              <Text style={styles.liveGpsBtnText}>
                {isReadingGps ? 'Updating...' : 'Refresh GPS'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Task Agenda Filter Bar (Assigned vs Suspended) */}
          <View style={styles.agendaFilterRow}>
            <TouchableOpacity
              style={[
                styles.agendaFilterBtn,
                agendaFilter === 'ASSIGNED' && styles.agendaFilterBtnAssignedActive,
              ]}
              onPress={() => setAgendaFilter('ASSIGNED')}
              activeOpacity={0.75}
            >
              <Text
                style={[
                  styles.agendaFilterBtnText,
                  agendaFilter === 'ASSIGNED' && styles.agendaFilterBtnTextActive,
                ]}
              >
                Assigned Tasks ({assignedAgendaTasks.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.agendaFilterBtn,
                agendaFilter === 'SUSPENDED' && styles.agendaFilterBtnSuspendedActive,
              ]}
              onPress={() => setAgendaFilter('SUSPENDED')}
              activeOpacity={0.75}
            >
              <Text
                style={[
                  styles.agendaFilterBtnText,
                  agendaFilter === 'SUSPENDED' && styles.agendaFilterBtnSuspendedTextActive,
                ]}
              >
                Suspended Tasks ({suspendedAgendaTasks.length})
              </Text>
            </TouchableOpacity>
          </View>

          {/* Suspended Tasks Date Filter Chips */}
          {agendaFilter === 'SUSPENDED' && (
            <View style={styles.suspendedDateFilterBox}>
              <Text style={styles.suspendedDateFilterTitle}>Filter Suspended Tasks by Date</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <TouchableOpacity
                  style={[
                    styles.suspendedDateChip,
                    suspendedDateFilter === 'TODAY' && styles.suspendedDateChipActive,
                  ]}
                  onPress={() => setSuspendedDateFilter('TODAY')}
                >
                  <Text
                    style={[
                      styles.suspendedDateChipText,
                      suspendedDateFilter === 'TODAY' && styles.suspendedDateChipTextActive,
                    ]}
                  >
                    Today ({todaySuspendedCount})
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.suspendedDateChip,
                    suspendedDateFilter === 'TOMORROW' && styles.suspendedDateChipActive,
                  ]}
                  onPress={() => setSuspendedDateFilter('TOMORROW')}
                >
                  <Text
                    style={[
                      styles.suspendedDateChipText,
                      suspendedDateFilter === 'TOMORROW' && styles.suspendedDateChipTextActive,
                    ]}
                  >
                    Tomorrow ({tomorrowSuspendedCount})
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.suspendedDateChip,
                    suspendedDateFilter === 'RECENT_4D' && styles.suspendedDateChipActive,
                  ]}
                  onPress={() => setSuspendedDateFilter('RECENT_4D')}
                >
                  <Text
                    style={[
                      styles.suspendedDateChipText,
                      suspendedDateFilter === 'RECENT_4D' && styles.suspendedDateChipTextActive,
                    ]}
                  >
                    All Recent ({suspendedAgendaTasks.length})
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.suspendedDateChip,
                    suspendedDateFilter === 'CUSTOM' && styles.suspendedDateChipActive,
                  ]}
                  onPress={() => setSuspendedDateFilter('CUSTOM')}
                >
                  <Text
                    style={[
                      styles.suspendedDateChipText,
                      suspendedDateFilter === 'CUSTOM' && styles.suspendedDateChipTextActive,
                    ]}
                  >
                    Pick Date
                  </Text>
                </TouchableOpacity>
              </View>

              {availableSuspendedDates.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginTop: 8 }}
                >
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {availableSuspendedDates.map((dateIso) => {
                      const isPicked =
                        suspendedDateFilter === 'CUSTOM' &&
                        (toApiDateYYYYMMDD(suspendedCustomDate) || normalizeDateToIsoForAge(suspendedCustomDate)) === dateIso;
                      const countForDate = suspendedDateCounts.get(dateIso) || 0;
                      return (
                        <TouchableOpacity
                          key={dateIso}
                          style={[
                            styles.suspendedDateChip,
                            isPicked && styles.suspendedDateChipActive,
                          ]}
                          onPress={() => {
                            setSuspendedCustomDate(dateIso);
                            setSuspendedDateFilter('CUSTOM');
                          }}
                        >
                          <Text
                            style={[
                              styles.suspendedDateChipText,
                              isPicked && styles.suspendedDateChipTextActive,
                            ]}
                          >
                            📅 {formatDateDDMMYYYY(dateIso)} ({countForDate})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </ScrollView>
              )}

              {suspendedDateFilter === 'CUSTOM' && (
                <View style={styles.suspendedCustomDateRow}>
                  <TextInput
                    style={styles.suspendedCustomDateInput}
                    value={suspendedCustomDate}
                    onChangeText={setSuspendedCustomDate}
                    placeholder="YYYY-MM-DD (e.g. 2026-12-30)"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                  />
                  <TouchableOpacity
                    style={styles.suspendedCustomResetBtn}
                    onPress={() => {
                      setSuspendedCustomDate(todayIso);
                      setSuspendedDateFilter('TODAY');
                    }}
                  >
                    <Text style={styles.suspendedCustomResetText}>Today</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {/* Active Agenda Task List */}
          {visibleAgendaTasks.length === 0 ? (
            <View style={[styles.emptyCard, { alignItems: 'center', paddingVertical: 28 }]}>
              <Text style={[styles.emptyText, { fontWeight: '800', color: '#0F172A', fontSize: 15, marginBottom: 6 }]}>
                {agendaFilter === 'SUSPENDED'
                  ? suspendedAgendaTasks.length > 0
                    ? 'No Suspended Tasks for This Date'
                    : 'No Suspended Tasks'
                  : 'No Assigned Calls Pending'}
              </Text>
              <Text style={{ fontSize: 12.5, color: '#475569', textAlign: 'center', marginBottom: 16, paddingHorizontal: 16, lineHeight: 18 }}>
                {agendaFilter === 'SUSPENDED'
                  ? suspendedAgendaTasks.length > 0
                    ? `You have ${suspendedAgendaTasks.length} suspended task(s) across the last 4 days. Tap below or pick another date above.`
                    : 'Only tasks suspended within the last 4 days appear here. Older suspended tasks are managed on the Admin Dashboard.'
                  : historyTasks.length > 0
                  ? 'You have completed all assigned calls. Open Completed above to review visits or add orders.'
                  : 'When your manager assigns a visit or approves your Monthly Tour Plan, your calls will appear here.'}
              </Text>
              {agendaFilter === 'SUSPENDED' && suspendedAgendaTasks.length > 0 && suspendedDateFilter !== 'RECENT_4D' && (
                <TouchableOpacity
                  style={{ backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FCA5A5', minHeight: 44, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 8, justifyContent: 'center' }}
                  onPress={() => setSuspendedDateFilter('RECENT_4D')}
                >
                  <Text style={{ color: '#B91C1C', fontWeight: '700', fontSize: 13 }}>
                    Show All Recent ({suspendedAgendaTasks.length})
                  </Text>
                </TouchableOpacity>
              )}
              {agendaFilter === 'ASSIGNED' && suspendedAgendaTasks.length > 0 && (
                <TouchableOpacity
                  style={{ backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FCA5A5', minHeight: 44, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 8, justifyContent: 'center', marginBottom: historyTasks.length > 0 ? 10 : 0 }}
                  onPress={() => setAgendaFilter('SUSPENDED')}
                >
                  <Text style={{ color: '#B91C1C', fontWeight: '700', fontSize: 13 }}>
                    View Suspended Tasks ({suspendedAgendaTasks.length})
                  </Text>
                </TouchableOpacity>
              )}
              {agendaFilter === 'ASSIGNED' && historyTasks.length > 0 && (
                <TouchableOpacity
                  style={{ backgroundColor: '#1A3C6E', minHeight: 44, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 8, justifyContent: 'center' }}
                  onPress={() => setTaskTab('HISTORY')}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
                    View Completed Calls ({historyTasks.length})
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            visibleAgendaTasks.map((task) => {
              if (isCancelledTask(task.status)) return null;
              const dist = getTaskDistance(task);
              const isOutOfRange = dist === null || dist > task.geofence_radius_m;

              return (
                <View key={task.id} style={styles.taskCard}>
                  {/* Header Row */}
                  <View style={styles.taskHeaderRow}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {task.sequence_order !== undefined && (
                        <View style={{ backgroundColor: '#1A3C6E', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 }}>
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#FFFFFF' }}>
                            STOP #{task.sequence_order}
                          </Text>
                        </View>
                      )}
                      {task.route_batch_name ? (
                        <View style={{ backgroundColor: '#ECFDF5', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, borderWidth: 1, borderColor: '#A7F3D0' }}>
                          <Text style={{ fontSize: 10, fontWeight: '700', color: '#047857' }} numberOfLines={1}>
                            🛣️ {task.route_batch_name}
                          </Text>
                        </View>
                      ) : null}
                      <Text style={[styles.taskTime, task.status === 'SUSPENDED' ? { color: '#DC2626' } : {}]}>
                        {formatDateDDMMYYYY(task.date)} • {task.time} • {task.priority} PRIORITY
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.statusBadge,
                        task.status === 'IN_PROGRESS'
                          ? styles.badgeInProgress
                          : task.status === 'SUSPENDED'
                          ? styles.badgeSuspended
                          : task.status === 'ORDER_PENDING'
                          ? styles.badgeOrderPending
                          : styles.badgeAssigned,
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          task.status === 'SUSPENDED'
                            ? { color: '#991B1B' }
                            : task.status === 'ORDER_PENDING'
                            ? { color: '#92400E' }
                            : {},
                        ]}
                      >
                        {task.status === 'SUSPENDED'
                          ? 'Locked (Expired)'
                          : task.status === 'ORDER_PENDING'
                          ? 'Photo Saved • Order Pending'
                          : task.status === 'IN_PROGRESS'
                          ? 'Visit Active'
                          : 'To Visit'}
                      </Text>
                    </View>
                  </View>

                  {/* Title & Location */}
                  <Text style={styles.taskTitle}>{task.title}</Text>
                  <Text style={styles.locationName}>{task.location_name}</Text>
                  <Text style={styles.addressText}>{task.address}</Text>
                  {task.products && task.products.length > 0 && (
                    <View style={{ backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: '#BFDBFE', borderRadius: 6, paddingVertical: 4, paddingHorizontal: 8, marginTop: 4, marginBottom: 4 }}>
                      <Text style={{ fontSize: 11, color: '#1E40AF', fontWeight: '700' }}>
                        🎯 Product Focus: {task.products.join(', ')}
                      </Text>
                    </View>
                  )}

                  {/* SUSPENDED LOCKOUT ALERT */}
                  {task.status === 'SUSPENDED' && (
                    <View style={styles.suspendedBanner}>
                      <Text style={styles.suspendedBannerTitle}>TASK SUSPENDED (&gt;24h Exceeded)</Text>
                      <Text style={styles.suspendedBannerText}>
                        Scheduled date ({formatDateDDMMYYYY(task.date)}) has passed without visit completion. This call is locked by company administration.
                      </Text>
                      <Text style={styles.suspendedContactText}>
                        Contact Administrator to unsuspend this call so you can complete it.
                      </Text>
                    </View>
                  )}

                  {/* Geofence Distance Indicator */}
                  {task.status !== 'SUSPENDED' && (
                    <DistanceIndicator
                      distanceMeters={dist !== null ? dist : Number.NaN}
                      maxGeofenceRadiusM={task.geofence_radius_m}
                      gpsAccuracyMeters={deviceCoords?.accuracy || 15}
                    />
                  )}

                  {/* Action Buttons Row */}
                  <View style={styles.btnRow}>
                    {/* Suspended Lockout CTA */}
                    {task.status === 'SUSPENDED' && (
                      <View style={styles.suspendedBtn}>
                        <Text style={styles.suspendedBtnText}>Locked by Owner (Task Expired)</Text>
                      </View>
                    )}

                    {/* Google Maps Directions Button */}
                    {task.status !== 'SUSPENDED' && (
                      <TouchableOpacity
                        style={styles.directionsBtn}
                        onPress={() => handleGetDirections(task)}
                      >
                        <Text style={styles.directionsBtnText}>Get Directions (Google Maps)</Text>
                      </TouchableOpacity>
                    )}

                    {/* Start Visit Button */}
                    {task.status === 'ASSIGNED' && (
                      <TouchableOpacity
                        style={[
                          styles.actionBtnPrimary,
                          isOutOfRange ? styles.btnDisabled : {},
                        ]}
                        disabled={isOutOfRange}
                        onPress={() => handleStartTask(task)}
                      >
                        <Text style={styles.actionBtnText}>
                          {dist === null
                            ? 'Acquiring GPS Fix...'
                            : !isOutOfRange
                            ? '▶ Start Visit (On-Site Verified)'
                            : `Out of Range (${formatDistance(dist)}) • Reach Clinic`}
                        </Text>
                      </TouchableOpacity>
                    )}

                    {/* Resume In-Progress Detailing Visit Button */}
                    {task.status === 'IN_PROGRESS' && (
                      <TouchableOpacity
                        style={styles.actionBtnInProgress}
                        onPress={() => handleOpenCompleteSheet(task)}
                      >
                        <Text style={styles.actionBtnText}>
                          ⏱ Detailing In Progress ({formatTimer(activeElapsedSeconds)}) • Resume &amp; Finalize
                        </Text>
                      </TouchableOpacity>
                    )}

                    {/* Pending Order Later Entry Button (§2) */}
                    {task.status === 'ORDER_PENDING' && (
                      <TouchableOpacity
                        style={styles.actionBtnOrderPending}
                        onPress={() => handleOpenCompleteSheet(task)}
                      >
                        <Text style={styles.actionBtnText}>
                          📝 Order Pending • Record &amp; Submit Order Now
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </>
      )}

      {/* === TAB 2: COMPLETED & HISTORY SECTION (WITH DATE-WISE FILTER) === */}
      {taskTab === 'HISTORY' && (
        <View style={{ marginBottom: 20 }}>
          {/* Date-Wise Filter Chips Bar */}
          <View style={styles.historyFilterBar}>
            <Text style={styles.historyFilterLabel}>Filter by Date:</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.historyDateScroll}>
              <TouchableOpacity
                style={[
                  styles.historyDateChip,
                  historyDateFilter === todayIso && styles.historyDateChipActive,
                ]}
                onPress={() => setHistoryDateFilter(todayIso)}
              >
                <Text
                  style={[
                    styles.historyDateChipText,
                    historyDateFilter === todayIso && styles.historyDateChipTextActive,
                  ]}
                >
                  Today ({formatDateDDMMYYYY(todayIso)})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.historyDateChip,
                  historyDateFilter === 'ALL' && styles.historyDateChipActive,
                ]}
                onPress={() => setHistoryDateFilter('ALL')}
              >
                <Text
                  style={[
                    styles.historyDateChipText,
                    historyDateFilter === 'ALL' && styles.historyDateChipTextActive,
                  ]}
                >
                  All Dates ({historyTasks.length})
                </Text>
              </TouchableOpacity>

              {availableHistoryDates.map((dateIso) => (
                <TouchableOpacity
                  key={dateIso}
                  style={[
                    styles.historyDateChip,
                    historyDateFilter === dateIso && styles.historyDateChipActive,
                  ]}
                  onPress={() => setHistoryDateFilter(dateIso)}
                >
                  <Text
                    style={[
                      styles.historyDateChipText,
                      historyDateFilter === dateIso && styles.historyDateChipTextActive,
                    ]}
                  >
                    📅 {formatDateDDMMYYYY(dateIso)}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* Work Completed Executive Summary Card */}
          <View style={styles.historySummaryCard}>
            <View style={styles.historySummaryHeader}>
              <Text style={styles.historySummaryTitle}>
                📊 Work Completed Summary
              </Text>
              <Text style={styles.historySummaryBadge}>
                {historyDateFilter === 'ALL'
                  ? 'All Dates Combined'
                  : historyDateFilter === todayIso
                  ? `Today • ${formatDateDDMMYYYY(todayIso)}`
                  : formatDateDDMMYYYY(historyDateFilter)}
              </Text>
            </View>

            <View style={styles.historySummaryGrid}>
              <View style={styles.historySummaryItem}>
                <Text style={styles.historySummaryValue}>{historyMetrics.totalCalls}</Text>
                <Text style={styles.historySummarySub}>Visits Concluded</Text>
              </View>

              <View style={styles.historySummaryItem}>
                <Text style={[styles.historySummaryValue, { color: '#166534' }]}>
                  ₹{historyMetrics.totalRevenue.toLocaleString()}
                </Text>
                <Text style={styles.historySummarySub}>POB Booked ({historyMetrics.totalUnits} units)</Text>
              </View>

              <View style={styles.historySummaryItem}>
                <Text style={styles.historySummaryValue}>
                  {formatTimer(historyMetrics.totalSecs)}
                </Text>
                <Text style={styles.historySummarySub}>Detailing Logged</Text>
              </View>

              <View style={styles.historySummaryItem}>
                <Text style={[styles.historySummaryValue, { color: historyMetrics.totalCalls > 0 ? '#0F8B5A' : '#94A3B8' }]}>
                  {historyMetrics.totalCalls > 0 ? '100%' : '—'}
                </Text>
                <Text style={styles.historySummarySub}>Geofence Verified</Text>
              </View>
            </View>
          </View>

          {filteredHistoryTasks.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={[styles.emptyText, { fontWeight: '700', color: '#0F172A', marginBottom: 4 }]}>
                No Completed Visits
              </Text>
              <Text style={[styles.emptyText, { textAlign: 'center' }]}>
                {historyTasks.length > 0 && historyDateFilter !== 'ALL'
                  ? `No completed visits on ${formatDateDDMMYYYY(historyDateFilter)}. Choose All Dates above to view earlier visits.`
                  : 'Complete a visit from Today\'s Agenda to see your logged calls and orders here.'}
              </Text>
              {historyTasks.length > 0 && historyDateFilter !== 'ALL' && (
                <TouchableOpacity
                  onPress={() => setHistoryDateFilter('ALL')}
                  style={{
                    marginTop: 12,
                    backgroundColor: '#1A3C6E',
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 8,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                    View All Completed ({historyTasks.length})
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            filteredHistoryTasks.map((task) => {
              if (!task || isCancelledTask(task.status)) return null;
              const safeOrders = parseSafeOrders(task.orders);
              const orderTotal = safeOrders.reduce((sum, o) => {
                const total = Number(o?.total_amount) || (Number(o?.quantity) || 0) * (Number(o?.unit_price) || 0);
                return sum + (isNaN(total) ? 0 : total);
              }, 0);
              const orderUnits = safeOrders.reduce((sum, o) => {
                const q = Number(o?.quantity) || 0;
                return sum + (isNaN(q) ? 0 : q);
              }, 0);
              const visitFormattedDate = formatDateDDMMYYYY(task.date || task.completed_at || '');
              const timeFormatted = formatSafeCompletedTime(task.completed_at);

              return (
                <View key={task.id} style={[styles.taskCard, styles.historyCard]}>
                  {/* History Header Row */}
                  <View style={styles.taskHeaderRow}>
                    <Text style={[styles.taskTime, { color: '#166534', fontWeight: '700' }]}>
                      ✓ COMPLETED {visitFormattedDate ? `• ${visitFormattedDate}` : ''} {timeFormatted ? `(${timeFormatted})` : ''}
                    </Text>
                    <View style={styles.badgeCompleted}>
                      <Text style={[styles.badgeText, { color: '#166534' }]}>
                        VERIFIED ON-SITE
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.taskTitle}>{task.title || 'Untitled Call'}</Text>
                  <Text style={styles.locationName}>{task.location_name || 'Designated Clinic'}</Text>
                  <Text style={styles.addressText}>{task.address || ''}</Text>

                  {/* Detailing Details & Duration */}
                  <View style={styles.historyMetaBox}>
                    <Text style={styles.historyMetaText}>
                      ⏱ Detailing Duration: <Text style={{ fontWeight: '700', color: '#0F172A' }}>{formatTimer(Number(task.duration_seconds) || 0)}</Text>
                    </Text>
                    {task.outcome ? (
                      <Text style={[styles.historyMetaText, { marginTop: 3 }]}>
                        📝 Remarks: <Text style={{ fontStyle: 'italic', color: '#334155' }}>"{task.outcome}"</Text>
                      </Text>
                    ) : null}
                  </View>

                  {/* POB Commercial Orders Review Box */}
                  <View style={styles.historyOrdersBox}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <Text style={styles.historyOrdersTitle}>
                        📦 Commercial Orders Placed
                      </Text>
                      {orderTotal > 0 ? (
                        <Text style={styles.historyOrdersTotalBadge}>
                          ₹{orderTotal.toLocaleString('en-IN')} ({orderUnits} units)
                        </Text>
                      ) : (
                        <Text style={{ fontSize: 10.5, color: '#64748B', fontWeight: '600' }}>
                          Sampling Only
                        </Text>
                      )}
                    </View>

                    {safeOrders.length > 0 ? (
                      safeOrders.map((ord, idx) => {
                        const unitPrice = Number(ord?.unit_price) || 0;
                        const qty = Number(ord?.quantity) || 1;
                        const totalAmt = Number(ord?.total_amount) || (qty * unitPrice);
                        return (
                          <View key={idx} style={styles.historyOrderItem}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.historyOrderProductName}>{ord?.product_name || 'Medicine'}</Text>
                              <Text style={styles.historyOrderDistributor}>
                                Distributor: {ord?.distributor || 'Central Stocker'}
                              </Text>
                            </View>
                            <View style={{ alignItems: 'flex-end' }}>
                              <Text style={styles.historyOrderAmount}>₹{totalAmt.toLocaleString('en-IN')}</Text>
                              <Text style={styles.historyOrderQty}>
                                {qty} units @ ₹{unitPrice}
                              </Text>
                            </View>
                          </View>
                        );
                      })
                    ) : (
                      <Text style={styles.noOrdersText}>
                        No commercial booking logged for this call (Doctor consultation & product sampling concluded).
                      </Text>
                    )}
                  </View>

                  {/* On-Site Visit Proof Photo Thumbnail */}
                  {typeof task.visit_photo === 'string' && task.visit_photo.trim().length > 10 && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 8, padding: 8, backgroundColor: '#F0FDF4', borderRadius: 8, borderWidth: 1, borderColor: '#BBF7D0' }}>
                      <Image source={{ uri: task.visit_photo.trim() }} style={{ width: 44, height: 44, borderRadius: 6, borderWidth: 1.5, borderColor: '#16A34A' }} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#166534' }}>✓ On-Site Proof Photo Verified</Text>
                        <Text style={{ fontSize: 9.5, color: '#15803D' }}>Geotagged &amp; Transmitted to Admin</Text>
                      </View>
                    </View>
                  )}

                  {/* Sync Status Badge */}
                  <View style={styles.historyFooter}>
                    <Text style={styles.historyFooterText}>✓ Synced with Company Administration</Text>
                  </View>
                </View>
              );
            })
          )}
        </View>
      )}

      {/* Active Visit Detailing & Order Finalization Modal */}
      {completingTask && (
        <Modal visible={!showVisitCameraModal} transparent={true} animationType="slide">
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <ScrollView showsVerticalScrollIndicator={false} style={{ width: '100%' }}>
                {/* Active Visit Top Bar */}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#10B981' }} />
                      <Text style={{ fontSize: 10, fontWeight: '800', color: '#0F8B5A', letterSpacing: 0.5 }}>
                        ACTIVE VISIT IN PROGRESS
                      </Text>
                    </View>
                    <Text style={styles.modalTitle}>{completingTask.location_name}</Text>
                    <Text style={styles.modalSubtitle}>{completingTask.title}</Text>
                  </View>
                  <View style={{ backgroundColor: '#FEF3C7', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: '#FDE68A', alignItems: 'center' }}>
                    <Text style={{ fontSize: 9, fontWeight: '700', color: '#92400E' }}>ELAPSED TIME</Text>
                    <Text style={{ fontSize: 15, fontWeight: '900', color: '#B45309' }}>
                      ⏱ {formatTimer(activeElapsedSeconds)}
                    </Text>
                  </View>
                </View>

                {/* Facility Info Card */}
                <View style={{ backgroundColor: '#F8FAFC', padding: 8, borderRadius: 6, borderWidth: 1, borderColor: '#E2E8F0', marginBottom: 10 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>
                    📍 Location: <Text style={{ fontWeight: '400', color: '#64748B' }}>{completingTask.address}</Text>
                  </Text>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155', marginTop: 2 }}>
                    🎯 Priority: <Text style={{ fontWeight: '700', color: completingTask.priority === 'HIGH' ? '#DC2626' : '#2563EB' }}>{completingTask.priority}</Text>
                  </Text>
                </View>

                {/* Visit Outcome / Doctor Remarks */}
                <Text style={styles.inputHeader}>Doctor Reaction &amp; Detailing Remarks *</Text>
                <TextInput
                  style={[styles.modalInput, { height: 60 }]}
                  value={visitOutcome}
                  onChangeText={setVisitOutcome}
                  placeholder="Record doctor feedback, product discussion, or prescription commitment..."
                  placeholderTextColor="#94A3B8"
                  multiline
                />

                {/* Preset Chips */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4, marginBottom: 12 }}>
                  {[
                    'Detailed AHTRI-S scheme',
                    'Samples handed over',
                    'Doctor agreed to prescribe',
                    'Follow-up next week',
                  ].map((preset) => (
                    <TouchableOpacity
                      key={preset}
                      style={{ backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: '#BFDBFE', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 }}
                      onPress={() => setVisitOutcome((prev) => (prev ? `${prev}. ${preset}` : preset))}
                    >
                      <Text style={{ fontSize: 10, color: '#1D4ED8', fontWeight: '600' }}>+ {preset}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* On-Site Visit Proof Camera Capture (§3) */}
                <View style={{ backgroundColor: '#F8FAFC', padding: 10, borderRadius: 8, borderWidth: 1, borderColor: '#CBD5E1', marginBottom: 12 }}>
                  <Text style={[styles.inputHeader, { marginBottom: 2 }]}>📸 On-Site Clinic / Doctor Visit Photo *</Text>
                  <Text style={{ fontSize: 10.5, color: '#64748B', marginBottom: 8 }}>
                    Direct camera capture required for visit verification.
                  </Text>
                  {(() => {
                    const effectivePhotoUri = visitPhoto?.uri || (visitPhoto?.base64?.startsWith('data:') ? visitPhoto.base64 : undefined) || completingTask.visit_photo || (completingTask as any).photo_url;
                    if (effectivePhotoUri) {
                      return (
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F0FDF4', padding: 8, borderRadius: 6, borderWidth: 1, borderColor: '#86EFAC' }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, marginRight: 8 }}>
                            <Image source={{ uri: effectivePhotoUri }} style={{ width: 44, height: 44, borderRadius: 6, borderWidth: 1, borderColor: '#166534' }} />
                            <View style={{ flex: 1 }}>
                              <Text style={{ fontSize: 11, fontWeight: '700', color: '#166534' }}>✓ Visit Verification Photo On File</Text>
                              <Text style={{ fontSize: 9.5, color: '#15803D' }}>Photo verified during on-site visit</Text>
                            </View>
                          </View>
                          <TouchableOpacity onPress={handleCaptureVisitPhoto} style={{ backgroundColor: '#FFFFFF', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, borderWidth: 1, borderColor: '#CBD5E1' }}>
                            <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#334155' }}>Retake</Text>
                          </TouchableOpacity>
                        </View>
                      );
                    }
                    return (
                      <TouchableOpacity
                        onPress={handleCaptureVisitPhoto}
                        style={{ backgroundColor: '#1A3C6E', paddingVertical: 9, borderRadius: 6, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6 }}
                      >
                        <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>📷 Capture Visit Verification Photo</Text>
                      </TouchableOpacity>
                    );
                  })()}
                </View>

                {/* Immediate Order Form */}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <Text style={styles.inputHeader}>Immediate Medicine Orders:</Text>
                  <TouchableOpacity
                    onPress={handleAddModalOrder}
                    style={{ backgroundColor: '#1E40AF', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 }}
                  >
                    <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '700' }}>+ Add Product</Text>
                  </TouchableOpacity>
                </View>

                <View style={{ maxHeight: 240 }}>
                  <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={true}>
                    {modalOrders.map((ord, idx) => {
                      const qty = parseInt(ord.quantity) || 0;
                      const price = parseFloat(ord.unit_price) || 0;
                      const sub = qty * price;
                      return (
                        <View key={ord.id} style={[styles.orderBox, { marginBottom: 8 }]}>
                          {/* Card Header: Item #, Price Subtotal, Delete button */}
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#1E40AF' }}>Item #{idx + 1}</Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                              <Text style={{ fontSize: 12, fontWeight: '800', color: '#0F172A' }}>₹{sub.toLocaleString()}</Text>
                              <TouchableOpacity onPress={() => handleRemoveModalOrder(ord.id)} style={{ paddingVertical: 2, paddingHorizontal: 6, backgroundColor: '#FEE2E2', borderRadius: 4 }}>
                                <Text style={{ fontSize: 10, color: '#DC2626', fontWeight: '700' }}>Delete</Text>
                              </TouchableOpacity>
                            </View>
                          </View>

                          {/* 1. Medicine / Product Selection */}
                          <View style={{ marginBottom: 6 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                              <Text style={styles.smallLabel}>Medicine / Product *</Text>
                              <TouchableOpacity
                                onPress={() => openMedicinePickerForOrder(ord.id)}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#EFF6FF', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5, borderWidth: 1, borderColor: '#BFDBFE' }}
                              >
                                <Text style={{ fontSize: 10, fontWeight: '700', color: '#1D4ED8' }}>
                                  🔍 All Medicines ({dynamicMedicines.length > 0 ? dynamicMedicines.length : COMPANY_MEDICINES_CHIPS.length})
                                </Text>
                              </TouchableOpacity>
                            </View>

                            {/* Product Name Input with tap-to-browse */}
                            <TouchableOpacity
                              onPress={() => openMedicinePickerForOrder(ord.id)}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                backgroundColor: '#FFFFFF',
                                borderWidth: 1,
                                borderColor: '#CBD5E1',
                                borderRadius: 6,
                                paddingHorizontal: 10,
                                paddingVertical: 7,
                              }}
                            >
                              <Text style={{ fontSize: 12.5, fontWeight: '700', color: ord.product_name ? '#0F172A' : '#94A3B8', flex: 1 }} numberOfLines={1}>
                                {ord.product_name || 'Tap to select medicine...'}
                              </Text>
                              <Text style={{ fontSize: 11, color: '#2563EB', fontWeight: '700' }}>Browse ▾</Text>
                            </TouchableOpacity>

                            {/* Quick Chips row (horizontal scroll, 1 line only, never wraps) */}
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 4 }}>
                              {(dynamicMedicines.length > 0 ? dynamicMedicines : COMPANY_MEDICINES_CHIPS).slice(0, 6).map((med, mIdx) => {
                                const isSelected = ord.product_name === med.name || ord.product_name === med.short;
                                const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                                const stock = hqStockMap[med.name.toLowerCase().trim()] || (med.short && hqStockMap[med.short.toLowerCase().trim()]) || hqStockMap[norm(med.name)];
                                const isOut = stock ? stock.is_out_of_stock : false;

                                return (
                                  <TouchableOpacity
                                    key={mIdx}
                                    onPress={() => handleSelectMedicineForOrder(ord.id, med.name, med.price)}
                                    style={{
                                      backgroundColor: isSelected ? '#1E40AF' : '#F1F5F9',
                                      paddingHorizontal: 8,
                                      paddingVertical: 3,
                                      borderRadius: 12,
                                      marginRight: 5,
                                      borderWidth: 1,
                                      borderColor: isSelected ? '#1E40AF' : '#CBD5E1',
                                    }}
                                  >
                                    <Text style={{ fontSize: 9.5, color: isSelected ? '#FFFFFF' : '#334155', fontWeight: isSelected ? '700' : '600' }}>
                                      {med.short} (₹{med.price}) {isOut ? '🔴' : '🟢'}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </ScrollView>
                          </View>

                          {/* 2. Unified Stock Location / Stockist Selector with Direct Available Units Display */}
                          {(() => {
                            const cleanName = (ord.product_name || '').toLowerCase().trim();
                            const shortName = cleanName.split(' (')[0];
                            const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                            const stock = hqStockMap[cleanName] || hqStockMap[shortName] || hqStockMap[norm(cleanName)] || hqStockMap[norm(shortName)];
                            const effectiveHq = currentUserHqName || activeHqName || 'HQ';
                            const selDist = (ord.distributor || '').trim();
                            const selDistLower = selDist.toLowerCase();

                            // Find the stock info for the selected stockist / depot
                            let selectedDepotStock = null;
                            let isSelectedDepotOut = true;

                            if (stock && Array.isArray(stock.internal_depots)) {
                              const matched = stock.internal_depots.find((d) => (d.stocker_name || '').toLowerCase().trim() === selDistLower);
                              if (matched) {
                                selectedDepotStock = matched.stock ?? 0;
                                isSelectedDepotOut = (matched.stock ?? 0) <= 0;
                              }
                            }

                            if (selectedDepotStock === null && stock) {
                              selectedDepotStock = stock.available_stock ?? 0;
                              isSelectedDepotOut = (stock.available_stock ?? 0) <= 0;
                            }

                            return (
                              <View style={{ marginBottom: 6 }}>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                                  <Text style={styles.smallLabel}>Stock Location / Distributor *</Text>
                                  <Text style={{ fontSize: 10, color: '#64748B' }}>Tap to change location</Text>
                                </View>

                                {/* Dropdown button to choose stock location */}
                                <TouchableOpacity
                                  onPress={() => openStockLocationPicker(ord.id)}
                                  style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    backgroundColor: '#F8FAFC',
                                    borderWidth: 1.2,
                                    borderColor: '#CBD5E1',
                                    borderRadius: 6,
                                    paddingHorizontal: 10,
                                    paddingVertical: 7,
                                  }}
                                >
                                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                                    <Text style={{ fontSize: 13 }}>🏢</Text>
                                    <Text style={{ fontSize: 12, fontWeight: '700', color: ord.distributor ? '#0F172A' : '#94A3B8' }} numberOfLines={1}>
                                      {ord.distributor || 'Select Stock Location (Depot / Stockist)'}
                                    </Text>
                                  </View>
                                  <Text style={{ fontSize: 10.5, color: '#2563EB', fontWeight: '800' }}>Change ▾</Text>
                                </TouchableOpacity>

                                {/* Clear, Simple Live Stock Status for this chosen location */}
                                {selDist ? (
                                  <View
                                    style={{
                                      marginTop: 4,
                                      paddingHorizontal: 9,
                                      paddingVertical: 5,
                                      borderRadius: 6,
                                      backgroundColor: isSelectedDepotOut ? '#FEF2F2' : '#F0FDF4',
                                      borderWidth: 1,
                                      borderColor: isSelectedDepotOut ? '#FCA5A5' : '#86EFAC',
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                    }}
                                  >
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                                      <Text style={{ fontSize: 11 }}>{isSelectedDepotOut ? '🔴' : '🟢'}</Text>
                                      <Text
                                        style={{
                                          fontSize: 11,
                                          fontWeight: '800',
                                          color: isSelectedDepotOut ? '#991B1B' : '#166534',
                                        }}
                                        numberOfLines={1}
                                      >
                                        {isSelectedDepotOut
                                          ? `Out of Stock: 0 units at ${selDist}`
                                          : `In Stock: ${selectedDepotStock} units available at ${selDist}`}
                                      </Text>
                                    </View>
                                    {stock && (
                                      <Text style={{ fontSize: 9.5, color: '#64748B', fontWeight: '600', marginLeft: 4 }}>
                                        ({stock.available_stock || 0} in {effectiveHq})
                                      </Text>
                                    )}
                                  </View>
                                ) : null}
                              </View>
                            );
                          })()}

                          {/* 3. Quantity & Unit Price */}
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.smallLabel}>Quantity</Text>
                              <TextInput
                                style={styles.smallInput}
                                value={ord.quantity}
                                onChangeText={(v) => handleUpdateModalOrder(ord.id, 'quantity', v)}
                                keyboardType="numeric"
                              />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.smallLabel}>Unit Price (₹)</Text>
                              <TextInput
                                style={styles.smallInput}
                                value={ord.unit_price}
                                onChangeText={(v) => handleUpdateModalOrder(ord.id, 'unit_price', v)}
                                keyboardType="numeric"
                              />
                            </View>
                          </View>
                        </View>
                      );
                    })}
                  </ScrollView>
                </View>

                <TouchableOpacity
                  style={{
                    borderWidth: 1,
                    borderColor: '#3B82F6',
                    borderStyle: 'dashed',
                    paddingVertical: 7,
                    borderRadius: 4,
                    alignItems: 'center',
                    marginTop: 4,
                    backgroundColor: '#F8FAFC',
                  }}
                  onPress={handleAddModalOrder}
                >
                  <Text style={{ color: '#1D4ED8', fontSize: 11, fontWeight: '700' }}>+ Add Another Order Item</Text>
                </TouchableOpacity>

                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, paddingHorizontal: 4 }}>
                  <Text style={{ fontSize: 11, color: '#475569', fontWeight: '600' }}>
                    Total ({modalOrders.filter((o) => (parseInt(o.quantity) || 0) > 0).length} items):
                  </Text>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: '#15803D' }}>
                    ₹{modalOrders.reduce((sum, o) => sum + ((parseInt(o.quantity) || 0) * (parseFloat(o.unit_price) || 0)), 0).toLocaleString()}
                  </Text>
                </View>

                {/* Finalize Action Buttons */}
                <View style={{ marginTop: 14, gap: 8 }}>
                  <View style={styles.modalBtnRow}>
                    <TouchableOpacity
                      style={styles.modalCancelBtn}
                      onPress={() => setCompletingTask(null)}
                    >
                      <Text style={styles.cancelBtnText}>Minimize</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.modalSubmitBtn}
                      onPress={handleSubmitCompletion}
                    >
                      <Text style={styles.submitBtnText}>
                        {completingTask.status === 'ORDER_PENDING'
                          ? '✓ Save Order & Complete Visit'
                          : '✓ Finalize & Complete Visit'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Skip Order for Now (§2) */}
                  {completingTask.status !== 'ORDER_PENDING' && (
                    <TouchableOpacity
                      style={styles.skipOrderBtn}
                      onPress={handleSkipOrder}
                    >
                      <Text style={styles.skipOrderBtnText}>⏸ Skip Order for Now (Enter Later)</Text>
                      <Text style={styles.skipOrderBtnSub}>Conclude visit now. You can record orders this evening.</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}

      {/* Searchable Medicine & Products Picker Modal */}
      <Modal
        visible={medPickerVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setMedPickerVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { height: Math.min(Dimensions.get('window').height * 0.82, 620), maxHeight: '85%', width: '92%', maxWidth: 440, paddingBottom: 16, display: 'flex' }]}>
            {/* Modal Header */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: '#E2E8F0' }}>
              <View>
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#1A3C6E' }}>💊 Select Medicine / Product</Text>
                <Text style={{ fontSize: 11, color: '#64748B' }}>
                  Tap any item to select. Search across all catalog products & check live HQ stock.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setMedPickerVisible(false)}
                style={{ padding: 6, borderRadius: 20, backgroundColor: '#F1F5F9' }}
              >
                <Text style={{ fontSize: 15, fontWeight: '800', color: '#64748B' }}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Search Input */}
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#F1F5F9', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 10, borderWidth: 1, borderColor: '#CBD5E1' }}>
              <Text style={{ fontSize: 14, marginRight: 6 }}>🔍</Text>
              <TextInput
                style={{ flex: 1, fontSize: 13, color: '#0F172A', paddingVertical: 2 }}
                value={medSearchQuery}
                onChangeText={setMedSearchQuery}
                placeholder="Search by medicine name, packing, or formula..."
                placeholderTextColor="#94A3B8"
                autoFocus
              />
              {medSearchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setMedSearchQuery('')} style={{ padding: 4 }}>
                  <Text style={{ fontSize: 12, color: '#64748B', fontWeight: '700' }}>✕</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Stock Filter Pills */}
            {(() => {
              const fullList = dynamicMedicines.length > 0 ? dynamicMedicines : COMPANY_MEDICINES_CHIPS;
              const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
              let inStockCount = 0;
              let outCount = 0;
              fullList.forEach((m) => {
                const stock = hqStockMap[m.name.toLowerCase().trim()] || (m.short && hqStockMap[m.short.toLowerCase().trim()]) || hqStockMap[norm(m.name)];
                const isOut = stock ? stock.is_out_of_stock : (m.available_stock !== undefined ? m.available_stock <= 0 : false);
                if (isOut) outCount++;
                else inStockCount++;
              });

              return (
                <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
                  {(['ALL', 'IN_STOCK', 'OUT_OF_STOCK'] as const).map((filterKey) => {
                    const isCur = medFilterStock === filterKey;
                    const label = filterKey === 'ALL'
                      ? `All (${fullList.length})`
                      : filterKey === 'IN_STOCK'
                      ? `🟢 In Stock (${inStockCount})`
                      : `🔴 Out of Stock (${outCount})`;
                    return (
                      <TouchableOpacity
                        key={filterKey}
                        onPress={() => setMedFilterStock(filterKey)}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 4.5,
                          borderRadius: 14,
                          backgroundColor: isCur ? '#1E40AF' : '#F1F5F9',
                          borderWidth: 1,
                          borderColor: isCur ? '#1E40AF' : '#CBD5E1',
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: isCur ? '#FFFFFF' : '#475569' }}>
                          {label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              );
            })()}

            {/* List of Filtered Medicines */}
            <ScrollView
              showsVerticalScrollIndicator
              style={{ flex: 1, width: '100%' }}
              contentContainerStyle={{ paddingBottom: 24, flexGrow: 1 }}
              keyboardShouldPersistTaps="handled"
            >
              {(() => {
                const list = dynamicMedicines.length > 0 ? dynamicMedicines : COMPANY_MEDICINES_CHIPS;
                const q = medSearchQuery.toLowerCase().trim();
                const filtered = list.filter((m) => {
                  const nameMatch = !q || m.name.toLowerCase().includes(q) || (m.short && m.short.toLowerCase().includes(q));
                  const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                  const stock = hqStockMap[m.name.toLowerCase().trim()] || (m.short && hqStockMap[m.short.toLowerCase().trim()]) || hqStockMap[norm(m.name)];
                  const isOut = stock ? stock.is_out_of_stock : (m.available_stock !== undefined ? m.available_stock <= 0 : false);
                  if (medFilterStock === 'IN_STOCK' && isOut) return false;
                  if (medFilterStock === 'OUT_OF_STOCK' && !isOut) return false;
                  return nameMatch;
                });

                if (filtered.length === 0) {
                  return (
                    <View style={{ padding: 24, alignItems: 'center' }}>
                      <Text style={{ fontSize: 13, color: '#64748B', fontWeight: '600' }}>
                        No medicines match "{medSearchQuery}"
                      </Text>
                      {medSearchQuery.trim().length > 0 && (
                        <TouchableOpacity
                          onPress={() => {
                            if (medPickerOrderId && medSearchQuery.trim()) {
                              handleSelectMedicineForOrder(medPickerOrderId, medSearchQuery.trim(), 0);
                              setMedPickerVisible(false);
                            }
                          }}
                          style={{ marginTop: 12, backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: '#BFDBFE', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 6 }}
                        >
                          <Text style={{ fontSize: 11.5, color: '#1D4ED8', fontWeight: '700' }}>
                            Use custom name: "{medSearchQuery}"
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                }

                return filtered.map((med, mIdx) => {
                  const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                  const stock = hqStockMap[med.name.toLowerCase().trim()] || (med.short && hqStockMap[med.short.toLowerCase().trim()]) || hqStockMap[norm(med.name)];
                  const isOut = stock ? stock.is_out_of_stock : (med.available_stock !== undefined ? med.available_stock <= 0 : false);
                  const isLow = stock ? stock.is_low_stock : false;
                  const stockQty = stock ? stock.available_stock : (med.available_stock ?? 0);

                  return (
                    <TouchableOpacity
                      key={mIdx}
                      onPress={() => {
                        if (medPickerOrderId) {
                          handleSelectMedicineForOrder(medPickerOrderId, med.name, med.price);
                        }
                        setMedPickerVisible(false);
                      }}
                      style={{
                        paddingVertical: 10,
                        paddingHorizontal: 12,
                        backgroundColor: '#FFFFFF',
                        borderRadius: 8,
                        marginBottom: 6,
                        borderWidth: 1,
                        borderColor: isOut ? '#FCA5A5' : isLow ? '#FCD34D' : '#E2E8F0',
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }}>
                          {med.name}
                        </Text>
                        <Text style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                          Unit Price: <Text style={{ fontWeight: '700', color: '#0F172A' }}>₹{med.price}</Text>
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <View
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: 12,
                            backgroundColor: isOut ? '#FEE2E2' : isLow ? '#FEF3C7' : '#DCFCE7',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 10,
                              fontWeight: '700',
                              color: isOut ? '#991B1B' : isLow ? '#92400E' : '#166534',
                            }}
                          >
                            {isOut ? '🔴 Out of Stock' : isLow ? `🟠 Low: ${stockQty}` : `🟢 In Stock (${stockQty})`}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 10, color: '#2563EB', fontWeight: '700', marginTop: 4 }}>
                          Select →
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                });
              })()}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Dedicated Searchable Stock Location (Depot/Stockist) Picker Modal */}
      <Modal
        visible={depotPickerVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setDepotPickerVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { height: Math.min(Dimensions.get('window').height * 0.75, 520), maxHeight: '80%', width: '92%', maxWidth: 440, paddingBottom: 16, display: 'flex' }]}>
            {/* Modal Header */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: '#E2E8F0' }}>
              <View>
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#1A3C6E' }}>🏢 Select Stock Location</Text>
                <Text style={{ fontSize: 11, color: '#64748B' }}>
                  Choose depot / stockist in {currentUserHqName || activeHqName || 'Headquarters'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setDepotPickerVisible(false)}
                style={{ padding: 6, borderRadius: 20, backgroundColor: '#F1F5F9' }}
              >
                <Text style={{ fontSize: 15, fontWeight: '800', color: '#64748B' }}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* List of Depots with Live Available Stock */}
            <ScrollView
              showsVerticalScrollIndicator
              style={{ flex: 1, width: '100%' }}
              contentContainerStyle={{ paddingBottom: 16, flexGrow: 1 }}
            >
              {(() => {
                const currentOrder = modalOrders.find((o) => o.id === depotPickerOrderId);
                const cleanName = (currentOrder?.product_name || '').toLowerCase().trim();
                const shortName = cleanName.split(' (')[0];
                const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                const stock = hqStockMap[cleanName] || hqStockMap[shortName] || hqStockMap[norm(cleanName)];

                const depotList = [];
                const seen = new Set();

                if (stock && Array.isArray(stock.internal_depots)) {
                  stock.internal_depots.forEach((d) => {
                    const normName = (d.stocker_name || '').toLowerCase().trim();
                    if (!seen.has(normName) && normName) {
                      seen.add(normName);
                      depotList.push({
                        id: d.stocker_id || normName,
                        name: d.stocker_name,
                        sub_area: d.sub_area,
                        stock: d.stock,
                        is_out: (d.stock ?? 0) <= 0,
                      });
                    }
                  });
                }

                availableDepots.forEach((d) => {
                  const normName = (d.name || '').toLowerCase().trim();
                  if (!seen.has(normName) && normName) {
                    seen.add(normName);
                    depotList.push({
                      id: d.id,
                      name: d.name,
                      sub_area: d.sub_area,
                      stock: 0,
                      is_out: true,
                    });
                  }
                });

                if (depotList.length === 0) {
                  depotList.push(
                    { id: 'stk-1', name: 'Tara Pharmacy', sub_area: 'Shahdol Central', is_out: true, stock: 0 },
                    { id: 'stk-2', name: 'Parth Medical Agency', sub_area: 'Shahdol Main', is_out: true, stock: 0 }
                  );
                }

                return depotList.map((dep, dIdx) => {
                  const isCur = (currentOrder?.distributor || '').toLowerCase().trim() === dep.name.toLowerCase().trim();
                  const isDepOut = (dep.stock ?? 0) <= 0;

                  return (
                    <TouchableOpacity
                      key={dep.id || dIdx}
                      onPress={() => {
                        if (depotPickerOrderId) {
                          handleUpdateModalOrder(depotPickerOrderId, 'distributor', dep.name);
                        }
                        setDepotPickerVisible(false);
                      }}
                      style={{
                        paddingVertical: 12,
                        paddingHorizontal: 12,
                        borderRadius: 8,
                        backgroundColor: isCur ? '#EFF6FF' : '#FFFFFF',
                        borderWidth: 1.5,
                        borderColor: isCur ? '#2563EB' : '#E2E8F0',
                        marginBottom: 8,
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={{ fontSize: 13.5, fontWeight: isCur ? '800' : '700', color: isCur ? '#1D4ED8' : '#0F172A' }}>
                          {isCur ? '✓ ' : ''}{dep.name}
                        </Text>
                        {dep.sub_area ? (
                          <Text style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                            📍 {dep.sub_area}
                          </Text>
                        ) : null}
                      </View>
                      <View style={{
                        paddingHorizontal: 8,
                        paddingVertical: 3.5,
                        borderRadius: 6,
                        backgroundColor: isDepOut ? '#FEF2F2' : '#F0FDF4',
                        borderWidth: 1,
                        borderColor: isDepOut ? '#FCA5A5' : '#86EFAC',
                      }}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: isDepOut ? '#DC2626' : '#166534' }}>
                          {isDepOut ? '🔴 Out of Stock (0)' : `🟢 ${dep.stock} units`}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                });
              })()}
            </ScrollView>

            {/* Custom Stockist Input */}
            <View style={{ borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingTop: 10 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569', marginBottom: 4 }}>
                Or enter another distributor / stockist:
              </Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TextInput
                  style={[styles.smallInput, { flex: 1 }]}
                  value={customDepotInput}
                  onChangeText={setCustomDepotInput}
                  placeholder="Custom stockist name..."
                />
                <TouchableOpacity
                  onPress={() => {
                    if (depotPickerOrderId && customDepotInput.trim()) {
                      handleUpdateModalOrder(depotPickerOrderId, 'distributor', customDepotInput.trim());
                      setCustomDepotInput('');
                      setDepotPickerVisible(false);
                    }
                  }}
                  style={{ backgroundColor: '#1E40AF', paddingHorizontal: 12, justifyContent: 'center', borderRadius: 6 }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>Set</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      <InAppCameraModal
        visible={showVisitCameraModal}
        onClose={() => setShowVisitCameraModal(false)}
        onCapture={handleVisitPhotoCaptured}
        initialFacing="back"
        title="Clinic Visit Photo Proof"
        subtitle={completingTask?.location_name || 'Live geotagged visit verification'}
        userId={currentUserId}
        userName={currentUserName}
        locationHint={completingTask?.location_name}
        targetWidth={540}
        requireGps={true}
      />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6FA' },
  header: { backgroundColor: '#1A3C6E', padding: 16 },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#FFFFFF' },
  headerSub: { fontSize: 11, color: '#CBD5E1', marginTop: 2 },
  simBox: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 14,
    marginTop: 10,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  simHeader: { fontSize: 12, fontWeight: '700', color: '#0F172A' },
  simButtonsRow: { flexDirection: 'row', gap: 8 },
  simBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  simBtnSelected: { backgroundColor: '#E0F2FE', borderColor: '#0284C7' },
  simBtnText: { fontSize: 11, fontWeight: '700', color: '#0F172A' },
  privacyNote: {
    marginHorizontal: 16,
    marginTop: 8,
    backgroundColor: '#EFF6FF',
    padding: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  privacyText: { fontSize: 10, color: '#1E40AF', lineHeight: 14 },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    margin: 16,
    padding: 30,
    borderRadius: 8,
    alignItems: 'center',
  },
  emptyText: { fontSize: 13, color: '#64748B' },
  taskCard: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 10,
    padding: 16,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  taskHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  taskTime: { fontSize: 11, fontWeight: '700', color: '#DC2626' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  badgeAssigned: { backgroundColor: '#FEF3C7' },
  badgeInProgress: { backgroundColor: '#DBEAFE' },
  badgeCompleted: { backgroundColor: '#DCFCE7' },
  badgeSuspended: { backgroundColor: '#FEE2E2', borderWidth: 1, borderColor: '#FCA5A5' },
  badgeOrderPending: { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#FDE68A' },
  badgeText: { fontSize: 10, fontWeight: '700', color: '#0F172A' },
  suspendedBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
    borderRadius: 8,
    padding: 10,
    marginTop: 8,
    marginBottom: 4,
  },
  suspendedBannerTitle: {
    color: '#991B1B',
    fontWeight: '800',
    fontSize: 12,
    marginBottom: 2,
  },
  suspendedBannerText: {
    color: '#7F1D1D',
    fontSize: 11,
    lineHeight: 15,
  },
  suspendedContactText: {
    color: '#DC2626',
    fontSize: 10.5,
    fontWeight: '700',
    marginTop: 4,
  },
  suspendedBtn: {
    backgroundColor: '#DC2626',
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: 'center',
    opacity: 0.85,
  },
  suspendedBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 12,
  },
  taskTitle: { fontSize: 15, fontWeight: '700', color: '#0F172A', marginTop: 4 },
  locationName: { fontSize: 13, fontWeight: '600', color: '#1A3C6E', marginTop: 2 },
  addressText: { fontSize: 11, color: '#64748B', marginTop: 2 },
  btnRow: { marginTop: 12, gap: 8 },
  directionsBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#1A3C6E',
    minHeight: 44,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  directionsBtnText: { color: '#1A3C6E', fontWeight: '700', fontSize: 13 },
  actionBtnPrimary: {
    backgroundColor: '#0F8B5A',
    minHeight: 46,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnSuccess: {
    backgroundColor: '#0F8B5A',
    minHeight: 46,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnInProgress: {
    backgroundColor: '#0F8B5A',
    minHeight: 46,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnOrderPending: {
    backgroundColor: '#B45309',
    minHeight: 46,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipOrderBtn: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipOrderBtnText: {
    color: '#B45309',
    fontWeight: '700',
    fontSize: 12.5,
  },
  skipOrderBtnSub: {
    color: '#92400E',
    fontSize: 10,
    marginTop: 2,
  },
  btnDisabled: { backgroundColor: '#94A3B8', opacity: 0.6 },
  actionBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  completedSummary: {
    backgroundColor: '#F0FDF4',
    padding: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  completedText: { color: '#166534', fontWeight: '700', fontSize: 12 },
  orderSummaryText: { color: '#15803D', fontSize: 11, marginTop: 3 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 18,
    width: '100%',
    maxWidth: 430,
    maxHeight: '90%',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 16,
    elevation: 10,
    overflow: 'hidden',
  },
  modalTitle: { fontSize: 16, fontWeight: '700', color: '#0F172A' },
  modalSubtitle: { fontSize: 11, color: '#64748B', marginBottom: 12 },
  inputHeader: { fontSize: 12, fontWeight: '600', color: '#334155', marginBottom: 4 },
  modalInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    padding: 8,
    fontSize: 12,
    textAlignVertical: 'top',
  },
  orderBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  smallLabel: { fontSize: 10, color: '#64748B', marginBottom: 2 },
  smallInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 12,
  },
  modalBtnRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 6,
  },
  cancelBtnText: { color: '#475569', fontWeight: '600', fontSize: 13 },
  modalSubmitBtn: {
    flex: 2,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: '#0F8B5A',
    borderRadius: 6,
  },
  submitBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  liveGpsBtn: {
    backgroundColor: '#1A3C6E',
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveGpsBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 12,
  },
  agendaFilterRow: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 4,
  },
  agendaFilterBtn: {
    flex: 1,
    minHeight: 42,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  agendaFilterBtnAssignedActive: {
    backgroundColor: '#1A3C6E',
    borderColor: '#1A3C6E',
  },
  agendaFilterBtnSuspendedActive: {
    backgroundColor: '#FEF2F2',
    borderColor: '#DC2626',
  },
  agendaFilterBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#475569',
  },
  agendaFilterBtnTextActive: {
    color: '#FFFFFF',
  },
  agendaFilterBtnSuspendedTextActive: {
    color: '#B91C1C',
  },
  suspendedDateFilterBox: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 14,
    marginTop: 6,
    marginBottom: 4,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  suspendedDateFilterTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#991B1B',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  suspendedDateChip: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    justifyContent: 'center',
  },
  suspendedDateChipActive: {
    backgroundColor: '#DC2626',
    borderColor: '#DC2626',
  },
  suspendedDateChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#991B1B',
  },
  suspendedDateChipTextActive: {
    color: '#FFFFFF',
  },
  suspendedCustomDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  suspendedCustomDateInput: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12.5,
    color: '#0F172A',
  },
  suspendedCustomResetBtn: {
    backgroundColor: '#1A3C6E',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  suspendedCustomResetText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  segmentContainer: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 8,
    padding: 4,
    marginHorizontal: 14,
    marginTop: 12,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 10,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: {
    backgroundColor: '#1A3C6E',
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2,
    elevation: 2,
  },
  segmentBtnInactive: {
    backgroundColor: 'transparent',
  },
  segmentBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  segmentBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  historyCard: {
    borderLeftWidth: 4,
    borderLeftColor: '#166534',
    backgroundColor: '#FFFFFF',
  },
  historyMetaBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    padding: 8,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  historyMetaText: {
    fontSize: 11,
    color: '#475569',
  },
  historyOrdersBox: {
    backgroundColor: '#F0FDF4',
    borderRadius: 6,
    padding: 10,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  historyOrdersTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#166534',
  },
  historyOrdersTotalBadge: {
    backgroundColor: '#DCFCE7',
    color: '#15803D',
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  historyOrderItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#DCFCE7',
  },
  historyOrderProductName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  historyOrderDistributor: {
    fontSize: 10,
    color: '#64748B',
    marginTop: 1,
  },
  historyOrderAmount: {
    fontSize: 12,
    fontWeight: '800',
    color: '#15803D',
  },
  historyOrderQty: {
    fontSize: 10,
    color: '#475569',
  },
  noOrdersText: {
    fontSize: 11,
    color: '#64748B',
    fontStyle: 'italic',
    paddingVertical: 4,
  },
  historyFooter: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    alignItems: 'flex-end',
  },
  historyFooterText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#059669',
  },
  historyFilterBar: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  historyFilterLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  historyDateScroll: {
    flexDirection: 'row',
  },
  historyDateChip: {
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    justifyContent: 'center',
  },
  historyDateChipActive: {
    backgroundColor: '#0F8B5A',
    borderColor: '#0F8B5A',
  },
  historyDateChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#334155',
  },
  historyDateChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  historySummaryCard: {
    backgroundColor: '#0B2545',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 3,
  },
  historySummaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.12)',
  },
  historySummaryTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  historySummaryBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    color: '#38BDF8',
    fontSize: 10.5,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  historySummaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  historySummaryItem: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    padding: 8,
    borderRadius: 8,
  },
  historySummaryValue: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  historySummarySub: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
  },
});
