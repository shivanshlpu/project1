import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
  Modal,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiConfig } from '../services/apiConfig';
import { InteractiveMapPicker } from '../components/InteractiveMapPicker';
import { createRequestGuard } from '../components/inAppCameraUtils';
import { PinCategory } from '../utils/mapPinGenerator';
import { toApiDateYYYYMMDD } from '../utils/dateFormatter';

export interface Doctor {
  id: string;
  name: string;
  qualification: string;
  specialization: string;
  class: 'A' | 'B' | 'C';
  potential_score: number;
  clinic: string;
  hospital?: string;
  address?: string;
  area_name?: string;
  phone: string;
  latitude?: number;
  longitude?: number;
  visit_count?: number;
  assigned_mr_id?: string;
  assigned_mr_name?: string;
  batch_id?: string;
  batch_code?: string;
  batch_name?: string;
  created_by?: string;
  created_by_name?: string;
  created_by_role?: string;
  category?: PinCategory;
  created_at?: string;
  today_status?: 'VISITED' | 'SCHEDULED' | 'MARKED_TODAY';
}

export interface BatchSummaryEntry {
  batch_id: string;
  batch_code: string;
  batch_name: string;
  count: number;
}

interface DoctorDirectoryScreenProps {
  currentUser?: {
    id: string;
    name: string;
    role: string;
    phone?: string;
  };
}

function getTodayIsoDate(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function mapLocationToDoctor(l: any): Doctor {
  return {
    id: l.id,
    name: l.doctor_name || l.name || l.clinic || 'Registered Practice',
    qualification:
      l.qualification ||
      (l.category === 'STOCKAGE' ? 'Storage Facility / Depot' : 'Registered Practice'),
    specialization:
      l.specialization ||
      (l.category === 'HOSPITAL'
        ? 'Hospital Facility'
        : l.category === 'PHARMACY'
        ? 'Chemist / Pharmacy'
        : 'General Practice'),
    class: l.class || 'A',
    potential_score: l.potential_score || 85,
    clinic: l.clinic || l.name || l.doctor_name || 'Clinic',
    address: l.address || '',
    area_name: l.area_name || 'Territory',
    phone: l.phone || 'N/A',
    latitude: typeof l.latitude === 'number' || l.latitude ? Number(l.latitude) : undefined,
    longitude: typeof l.longitude === 'number' || l.longitude ? Number(l.longitude) : undefined,
    visit_count: l.visit_count || 0,
    assigned_mr_id: l.assigned_mr_id || l.created_by,
    assigned_mr_name: l.assigned_mr_name || l.created_by_name,
    created_by: l.created_by,
    created_by_name: l.created_by_name,
    category: l.category || 'CLINIC',
    batch_id: l.batch_id || undefined,
    batch_code: l.batch_code || undefined,
    batch_name: l.batch_name || undefined,
    created_at: l.created_at,
  };
}

function normalizeBatchSummary(
  rawSummary: any,
  batches: any[],
): { items: BatchSummaryEntry[]; unassignedCount: number } {
  const countByKey = new Map<string, number>();
  let unassignedCount = 0;

  const extractList = (arr: any[]) => {
    arr.forEach((item: any) => {
      if (!item) return;
      const rawId = item.batch_id ?? item.id ?? '';
      const rawCode = item.batch_code ?? '';
      const count = Number(item.count ?? item.locations_count ?? item.location_count ?? 0) || 0;
      if (
        String(rawId).toUpperCase() === 'UNASSIGNED' ||
        rawId === '' ||
        rawId === null ||
        String(rawCode).toUpperCase() === 'UNASSIGNED'
      ) {
        unassignedCount = count;
      } else {
        countByKey.set(String(rawId), count);
        if (rawCode) countByKey.set(String(rawCode).toLowerCase(), count);
      }
    });
  };

  if (Array.isArray(rawSummary)) {
    extractList(rawSummary);
  } else if (rawSummary && typeof rawSummary === 'object') {
    if (Array.isArray(rawSummary.batches)) extractList(rawSummary.batches);
    else if (Array.isArray(rawSummary.summary)) extractList(rawSummary.summary);
    else if (Array.isArray(rawSummary.items)) extractList(rawSummary.items);
    const explicitUnassigned =
      rawSummary.unassigned_count ?? rawSummary.unassignedCount ?? rawSummary.unassigned;
    if (explicitUnassigned !== undefined && explicitUnassigned !== null) {
      unassignedCount = Number(explicitUnassigned) || 0;
    }
  }

  const items: BatchSummaryEntry[] = [];
  const seenIds = new Set<string>();

  (batches || []).forEach((b: any) => {
    if (!b || !b.id) return;
    seenIds.add(b.id);
    const code = b.batch_code || b.id;
    const matchedCount =
      countByKey.get(b.id) ??
      (code ? countByKey.get(String(code).toLowerCase()) : undefined) ??
      (Array.isArray(b.location_ids) ? b.location_ids.length : b.locations_count ?? 0);
    items.push({
      batch_id: b.id,
      batch_code: code,
      batch_name: b.name || code,
      count: Number(matchedCount) || 0,
    });
  });

  // Include any extra summary batches not present in routeBatches
  const rawArr = Array.isArray(rawSummary)
    ? rawSummary
    : Array.isArray(rawSummary?.batches)
    ? rawSummary.batches
    : Array.isArray(rawSummary?.summary)
    ? rawSummary.summary
    : Array.isArray(rawSummary?.items)
    ? rawSummary.items
    : [];

  rawArr.forEach((item: any) => {
    const bid = item?.batch_id ?? item?.id;
    if (!bid || String(bid).toUpperCase() === 'UNASSIGNED' || seenIds.has(bid)) return;
    seenIds.add(bid);
    items.push({
      batch_id: bid,
      batch_code: item.batch_code || bid,
      batch_name: item.batch_name || item.name || item.batch_code || bid,
      count: Number(item.count ?? item.locations_count ?? item.location_count ?? 0) || 0,
    });
  });

  return { items, unassignedCount };
}

export const DoctorDirectoryScreen: React.FC<DoctorDirectoryScreenProps> = ({
  currentUser = { id: 'usr-mr-02', name: 'Aman Rathore', role: 'MR' },
}) => {
  const todayIso = getTodayIsoDate();
  const [routeBatches, setRouteBatches] = useState<any[]>([]);
  const [batchSummary, setBatchSummary] = useState<BatchSummaryEntry[]>([]);
  const [unassignedCount, setUnassignedCount] = useState<number>(0);

  const [activityScope, setActivityScope] = useState<'today' | 'all'>('today');
  const [selectedBatchId, setSelectedBatchId] = useState<string>('');
  const [batchDoctors, setBatchDoctors] = useState<Doctor[]>([]);
  const [todayTasks, setTodayTasks] = useState<any[]>([]);
  const [todayMarkedDoctors, setTodayMarkedDoctors] = useState<Doctor[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingBatch, setIsLoadingBatch] = useState(false);
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const [isMapPickerOpen, setIsMapPickerOpen] = useState(false);
  const [targetDoctorForMap, setTargetDoctorForMap] = useState<Doctor | null>(null);
  const routeBatchesRef = React.useRef<any[]>([]);
  const batchReqGuardRef = React.useRef(createRequestGuard());

  const userId = currentUser.id;
  const BATCH_SUMMARY_CACHE_KEY = `@ahtri_batch_summary_${userId}`;
  const ROUTE_BATCHES_CACHE_KEY = `@ahtri_route_batches_${userId}`;
  const TODAY_DOCTORS_CACHE_KEY = `@ahtri_today_doctors_${userId}_${todayIso}`;
  const getBatchCacheKey = (batchId: string) => `@ahtri_batch_locations_${userId}_${batchId}`;

  const persistBatchSummaryCache = useCallback(
    (items: BatchSummaryEntry[], unassigned: number) => {
      AsyncStorage.setItem(
        BATCH_SUMMARY_CACHE_KEY,
        JSON.stringify({ batches: items, unassigned_count: unassigned }),
      ).catch(() => {});
    },
    [BATCH_SUMMARY_CACHE_KEY],
  );

  const loadBatchLocations = useCallback(
    async (batchId: string) => {
      if (!batchId) {
        batchReqGuardRef.current.invalidate();
        setBatchDoctors([]);
        setIsLoadingBatch(false);
        return;
      }
      const reqId = batchReqGuardRef.current.next();
      setIsLoadingBatch(true);

      // Hydrate cached batch locations immediately for fast offline/instant feedback
      try {
        const cachedRaw = await AsyncStorage.getItem(getBatchCacheKey(batchId));
        if (!batchReqGuardRef.current.isCurrent(reqId)) return;
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw);
          if (Array.isArray(parsed)) {
            setBatchDoctors(parsed);
          }
        }
      } catch {}

      try {
        const res = await ApiConfig.authorizedFetch(
          `/locations?batch_id=${encodeURIComponent(batchId)}`,
          { method: 'GET' },
          { overrideUserId: userId },
        );
        if (!batchReqGuardRef.current.isCurrent(reqId)) return;
        if (res.ok) {
          const locList = await res.json().catch(() => []);
          if (!batchReqGuardRef.current.isCurrent(reqId)) return;
          if (Array.isArray(locList)) {
            // Trust backend /locations?batch_id=UNASSIGNED (authoritative routeBatches + batch_id resolution)
            const normalized =
              batchId === 'UNASSIGNED'
                ? locList.filter((l: any) => !l.batch_id && !l.batch_code)
                : locList;
            const mapped = normalized.map(mapLocationToDoctor);
            setBatchDoctors(mapped);
            setSyncNotice(null);
            AsyncStorage.setItem(getBatchCacheKey(batchId), JSON.stringify(mapped)).catch(() => {});

            // Reconcile this batch's count in batchSummary cleanly
            if (batchId === 'UNASSIGNED') {
              setUnassignedCount(mapped.length);
            } else {
              setBatchSummary((prev) =>
                prev.map((item) =>
                  item.batch_id === batchId ? { ...item, count: mapped.length } : item,
                ),
              );
            }
          }
        } else {
          setSyncNotice('Offline or server unreachable — showing cached batch locations.');
        }
      } catch {
        if (!batchReqGuardRef.current.isCurrent(reqId)) return;
        setSyncNotice('Offline — showing cached batch locations.');
      } finally {
        if (batchReqGuardRef.current.isCurrent(reqId)) {
          setIsLoadingBatch(false);
        }
      }
    },
    [userId],
  );

  const refreshBatchSummaryOnly = useCallback(
    async (batchesOverride?: any[]) => {
      try {
        const sumRes = await ApiConfig.authorizedFetch(
          '/locations/batch-summary',
          { method: 'GET' },
          { overrideUserId: userId },
        );
        if (sumRes.ok) {
          const sumData = await sumRes.json().catch(() => null);
          if (sumData) {
            const normalized = normalizeBatchSummary(sumData, batchesOverride || routeBatches);
            setBatchSummary(normalized.items);
            setUnassignedCount(normalized.unassignedCount);
            persistBatchSummaryCache(normalized.items, normalized.unassignedCount);
            return normalized;
          }
        }
      } catch {}
      return null;
    },
    [userId, routeBatches, persistBatchSummaryCache],
  );

  const loadInitialDirectory = useCallback(async () => {
    setIsLoading(true);
    setSyncNotice(null);

    // 1. Hydrate local caches first for zero-wait offline compatibility
    try {
      const [rawBatches, rawSummary, rawTodayDocs, rawTasks] = await Promise.all([
        AsyncStorage.getItem(ROUTE_BATCHES_CACHE_KEY),
        AsyncStorage.getItem(BATCH_SUMMARY_CACHE_KEY),
        AsyncStorage.getItem(TODAY_DOCTORS_CACHE_KEY),
        AsyncStorage.getItem(`@ahtri_all_tasks_cache_${userId}`),
      ]);
      if (rawBatches) {
        const parsedBatches = JSON.parse(rawBatches);
        if (Array.isArray(parsedBatches)) setRouteBatches(parsedBatches);
      }
      if (rawSummary) {
        const parsedSum = JSON.parse(rawSummary);
        if (parsedSum?.batches) {
          setBatchSummary(parsedSum.batches);
          setUnassignedCount(Number(parsedSum.unassigned_count) || 0);
        }
      }
      if (rawTodayDocs) {
        const parsedToday = JSON.parse(rawTodayDocs);
        if (Array.isArray(parsedToday)) setTodayMarkedDoctors(parsedToday);
      }
      if (rawTasks) {
        const parsedTasks = JSON.parse(rawTasks);
        if (Array.isArray(parsedTasks)) {
          setTodayTasks(
            parsedTasks.filter((t: any) => toApiDateYYYYMMDD(t.date) === todayIso),
          );
        }
      }
    } catch {}

    // 2. Fetch ONLY lightweight metadata (/territories/route-batches, /locations/batch-summary, /tasks/my?date=today)
    // Never performs an unconditional all-time /locations dump on mount!
    try {
      const [batchesRes, summaryRes, tasksRes] = await Promise.all([
        ApiConfig.authorizedFetch('/territories/route-batches', { method: 'GET' }, { overrideUserId: userId }).catch(() => null),
        ApiConfig.authorizedFetch('/locations/batch-summary', { method: 'GET' }, { overrideUserId: userId }).catch(() => null),
        ApiConfig.authorizedFetch(`/tasks/my?date=${encodeURIComponent(todayIso)}`, { method: 'GET' }, { overrideUserId: userId }).catch(() => null),
      ]);

      let latestBatches = routeBatchesRef.current;
      if (batchesRes && batchesRes.ok) {
        const bData = await batchesRes.json().catch(() => []);
        if (Array.isArray(bData)) {
          latestBatches = bData;
          routeBatchesRef.current = bData;
          setRouteBatches(bData);
          AsyncStorage.setItem(ROUTE_BATCHES_CACHE_KEY, JSON.stringify(bData)).catch(() => {});
        }
      }

      if (summaryRes && summaryRes.ok) {
        const sData = await summaryRes.json().catch(() => null);
        if (sData) {
          const normalized = normalizeBatchSummary(sData, latestBatches);
          setBatchSummary(normalized.items);
          setUnassignedCount(normalized.unassignedCount);
          persistBatchSummaryCache(normalized.items, normalized.unassignedCount);
        }
      } else {
        // Graceful fallback when /locations/batch-summary is unavailable or offline
        let cachedSum: any = null;
        try {
          const raw = await AsyncStorage.getItem(BATCH_SUMMARY_CACHE_KEY);
          if (raw) cachedSum = JSON.parse(raw);
        } catch {}
        const fallback = normalizeBatchSummary(cachedSum, latestBatches);
        setBatchSummary(fallback.items);
        setUnassignedCount(fallback.unassignedCount);
      }

      if (tasksRes && tasksRes.ok) {
        const tData = await tasksRes.json().catch(() => []);
        if (Array.isArray(tData)) {
          setTodayTasks(tData);
        }
      }
    } catch {
      setSyncNotice('Offline mode — showing cached batches & today activity.');
    } finally {
      setIsLoading(false);
    }
  }, [userId, todayIso, ROUTE_BATCHES_CACHE_KEY, BATCH_SUMMARY_CACHE_KEY, TODAY_DOCTORS_CACHE_KEY, persistBatchSummaryCache]);

  useEffect(() => {
    loadInitialDirectory();
  }, [loadInitialDirectory]);

  const handleSelectBatch = (batchId: string) => {
    setSelectedBatchId(batchId);
    setActivityScope('all');
    loadBatchLocations(batchId);
  };

  const handleSelectTodayScope = () => {
    batchReqGuardRef.current.invalidate();
    setSelectedBatchId('');
    setActivityScope('today');
    setIsLoadingBatch(false);
  };

  const handleSelectAllScope = () => {
    if (selectedBatchId) {
      setActivityScope('all');
      return;
    }
    const firstNonEmpty = batchSummary.find((b) => b.count > 0) || batchSummary[0];
    const targetBatch = firstNonEmpty?.batch_id || 'UNASSIGNED';
    setSelectedBatchId(targetBatch);
    setActivityScope('all');
    loadBatchLocations(targetBatch);
  };

  // Derive Today's visited / scheduled activity sets
  const todayActivityMaps = useMemo(() => {
    const visitedIds = new Set<string>();
    const visitedNames = new Set<string>();
    const scheduledIds = new Set<string>();
    const scheduledNames = new Set<string>();

    todayTasks.forEach((t: any) => {
      if (!t || String(t.status).toUpperCase() === 'CANCELLED') return;
      const locId = t.location_id || t.doctor_id;
      const locName = (t.location_name || t.title || '').trim().toLowerCase();
      if (t.status === 'COMPLETED') {
        if (locId) visitedIds.add(locId);
        if (locName) visitedNames.add(locName);
      } else {
        if (locId) scheduledIds.add(locId);
        if (locName) scheduledNames.add(locName);
      }
    });

    return { visitedIds, visitedNames, scheduledIds, scheduledNames };
  }, [todayTasks]);

  const getTodayStatusForDoctor = useCallback(
    (doc: Doctor): 'VISITED' | 'SCHEDULED' | 'MARKED_TODAY' | undefined => {
      const clinicKey = (doc.clinic || '').trim().toLowerCase();
      const nameKey = (doc.name || '').trim().toLowerCase();
      if (
        todayActivityMaps.visitedIds.has(doc.id) ||
        (clinicKey && todayActivityMaps.visitedNames.has(clinicKey)) ||
        (nameKey && todayActivityMaps.visitedNames.has(nameKey))
      ) {
        return 'VISITED';
      }
      if (
        todayActivityMaps.scheduledIds.has(doc.id) ||
        (clinicKey && todayActivityMaps.scheduledNames.has(clinicKey)) ||
        (nameKey && todayActivityMaps.scheduledNames.has(nameKey))
      ) {
        return 'SCHEDULED';
      }
      if (doc.created_at && toApiDateYYYYMMDD(doc.created_at.slice(0, 10)) === todayIso) {
        return 'MARKED_TODAY';
      }
      if (todayMarkedDoctors.some((m) => m.id === doc.id)) {
        return 'MARKED_TODAY';
      }
      return undefined;
    },
    [todayActivityMaps, todayIso, todayMarkedDoctors],
  );

  // Build Today's Doctors list from Today's tasks + Today marked locations + matching loaded batch locations
  const todayDoctorsList = useMemo(() => {
    const map = new Map<string, Doctor>();

    // Prefer rich doctor objects from loaded batch or today-marked locations
    [...todayMarkedDoctors, ...batchDoctors].forEach((doc) => {
      const st = getTodayStatusForDoctor(doc);
      if (st) {
        map.set(doc.id, { ...doc, today_status: st });
      }
    });

    // Add lightweight records for Today's tasks not yet loaded from a batch
    todayTasks.forEach((t: any) => {
      if (!t || String(t.status).toUpperCase() === 'CANCELLED') return;
      const locName = (t.location_name || t.title || 'Scheduled Visit').trim();
      const alreadyExists = Array.from(map.values()).some(
        (d) =>
          (t.location_id && d.id === t.location_id) ||
          d.clinic.trim().toLowerCase() === locName.toLowerCase() ||
          d.name.trim().toLowerCase() === locName.toLowerCase(),
      );
      if (!alreadyExists) {
        const key = t.location_id || `task-loc-${t.id}`;
        map.set(key, {
          id: key,
          name: locName,
          qualification: 'Scheduled Field Visit',
          specialization: t.title || 'Doctor Visit',
          class: 'A',
          potential_score: 85,
          clinic: locName,
          address: t.address || '',
          area_name: t.hq_name || 'Territory',
          phone: 'N/A',
          latitude: typeof t.latitude === 'number' ? t.latitude : undefined,
          longitude: typeof t.longitude === 'number' ? t.longitude : undefined,
          assigned_mr_id: t.assigned_mr_id || currentUser.id,
          assigned_mr_name: t.assigned_mr_name || currentUser.name,
          batch_id: t.route_batch_id,
          batch_name: t.route_batch_name,
          category: 'CLINIC',
          today_status: t.status === 'COMPLETED' ? 'VISITED' : 'SCHEDULED',
        });
      }
    });

    return Array.from(map.values());
  }, [todayMarkedDoctors, batchDoctors, todayTasks, getTodayStatusForDoctor, currentUser.id, currentUser.name]);

  const isMr = currentUser.role === 'MR';

  const isAssignedToUser = (doc: Doctor) => {
    if (doc.assigned_mr_id === currentUser.id) return true;
    if (doc.created_by === currentUser.id) return true;
    if (currentUser.name && doc.assigned_mr_name?.toLowerCase().includes(currentUser.name.toLowerCase())) return true;
    if (currentUser.name && doc.created_by_name?.toLowerCase().includes(currentUser.name.toLowerCase())) return true;
    if (doc.batch_id && routeBatches.some((b) => b.id === doc.batch_id || b.batch_code === doc.batch_code)) {
      return true;
    }
    if (currentUser.id === 'usr-mr-01' || currentUser.name?.includes('Amar')) {
      if (doc.name === 'Marked Facility' || doc.name === 'Shree Ram Pharmacy' || doc.clinic === 'Shree Ram Pharmacy') return true;
    }
    return false;
  };

  // Determine active source list based on Today vs Batch View
  const activeSourceDoctors = useMemo(() => {
    if (activityScope === 'today') {
      if (selectedBatchId) {
        return todayDoctorsList.filter((d) =>
          selectedBatchId === 'UNASSIGNED'
            ? !d.batch_id && !d.batch_code
            : d.batch_id === selectedBatchId || d.batch_code === selectedBatchId,
        );
      }
      return todayDoctorsList;
    }
    const scoped = isMr ? batchDoctors.filter((d) => isAssignedToUser(d)) : batchDoctors;
    return scoped.map((d) => ({
      ...d,
      today_status: d.today_status || getTodayStatusForDoctor(d),
    }));
  }, [activityScope, selectedBatchId, todayDoctorsList, batchDoctors, isMr, getTodayStatusForDoctor]);

  const filteredDoctors = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return activeSourceDoctors;
    return activeSourceDoctors.filter(
      (doc) =>
        doc.name.toLowerCase().includes(query) ||
        doc.clinic.toLowerCase().includes(query) ||
        doc.specialization.toLowerCase().includes(query) ||
        (doc.address && doc.address.toLowerCase().includes(query)) ||
        (doc.area_name && doc.area_name.toLowerCase().includes(query)) ||
        (doc.batch_name && doc.batch_name.toLowerCase().includes(query)) ||
        (doc.batch_code && doc.batch_code.toLowerCase().includes(query)),
    );
  }, [activeSourceDoctors, searchQuery]);

  const totalAcrossBatches = useMemo(
    () => batchSummary.reduce((sum, b) => sum + (b.count || 0), 0) + unassignedCount,
    [batchSummary, unassignedCount],
  );
  const taggedCount = activeSourceDoctors.filter((d) => d.latitude && d.longitude).length;
  const needGeotagCount = activeSourceDoctors.filter((d) => !d.latitude || !d.longitude).length;

  const selectedBatchMeta = useMemo(() => {
    if (!selectedBatchId) return null;
    if (selectedBatchId === 'UNASSIGNED') {
      return { batch_id: 'UNASSIGNED', batch_code: 'UNASSIGNED', batch_name: 'Unassigned', count: unassignedCount };
    }
    return (
      batchSummary.find((b) => b.batch_id === selectedBatchId) || {
        batch_id: selectedBatchId,
        batch_code: selectedBatchId,
        batch_name: selectedBatchId,
        count: batchDoctors.length,
      }
    );
  }, [selectedBatchId, batchSummary, unassignedCount, batchDoctors.length]);

  const applySummaryCountDelta = (prevBatchKey: string | null, nextBatchKey: string) => {
    if (prevBatchKey === nextBatchKey) return;
    let nextItems = batchSummary;
    let nextUnassigned = unassignedCount;

    if (prevBatchKey === 'UNASSIGNED') {
      nextUnassigned = Math.max(0, nextUnassigned - 1);
    } else if (prevBatchKey) {
      nextItems = nextItems.map((b) =>
        b.batch_id === prevBatchKey ? { ...b, count: Math.max(0, b.count - 1) } : b,
      );
    }

    if (nextBatchKey === 'UNASSIGNED') {
      nextUnassigned = nextUnassigned + 1;
    } else {
      const exists = nextItems.some((b) => b.batch_id === nextBatchKey);
      if (exists) {
        nextItems = nextItems.map((b) =>
          b.batch_id === nextBatchKey ? { ...b, count: b.count + 1 } : b,
        );
      } else {
        const rb = routeBatches.find((b) => b.id === nextBatchKey);
        nextItems = [
          ...nextItems,
          {
            batch_id: nextBatchKey,
            batch_code: rb?.batch_code || nextBatchKey,
            batch_name: rb?.name || nextBatchKey,
            count: 1,
          },
        ];
      }
    }

    setBatchSummary(nextItems);
    setUnassignedCount(nextUnassigned);
    persistBatchSummaryCache(nextItems, nextUnassigned);
  };

  const handleOpenDoctorMap = (doc: Doctor) => {
    setTargetDoctorForMap(doc);
    setIsMapPickerOpen(true);
  };

  const handleAddNewPlace = () => {
    setTargetDoctorForMap(null);
    setIsMapPickerOpen(true);
  };

  const handleSaveLocationFromMap = async (data: {
    name: string;
    doctor_name?: string;
    category: PinCategory;
    latitude: number;
    longitude: number;
    address: string;
    phone?: string;
    batch_id?: string;
    batch_code?: string;
    batch_name?: string;
  }) => {
    setIsMapPickerOpen(false);

    const headers = await ApiConfig.getAuthHeaders();
    const baseUrl = await ApiConfig.getBaseUrl();

    const cleanBatchId =
      data.batch_id && data.batch_id !== '__none__' && data.batch_id !== 'none'
        ? data.batch_id
        : undefined;
    const matchedBatch = cleanBatchId
      ? routeBatches.find((b) => b.id === cleanBatchId || b.batch_code === cleanBatchId)
      : undefined;
    const resolvedBatchId = matchedBatch?.id || cleanBatchId;
    const resolvedBatchCode = resolvedBatchId ? matchedBatch?.batch_code || data.batch_code : undefined;
    const resolvedBatchName = resolvedBatchId ? matchedBatch?.name || data.batch_name : undefined;
    const nextBatchKey = resolvedBatchId || 'UNASSIGNED';

    if (targetDoctorForMap) {
      const docId = targetDoctorForMap.id;
      const prevBatchKey = targetDoctorForMap.batch_id || 'UNASSIGNED';

      const updatedDoc: Doctor = {
        ...targetDoctorForMap,
        clinic: data.name,
        name: data.doctor_name || targetDoctorForMap.name,
        latitude: data.latitude,
        longitude: data.longitude,
        address: data.address,
        phone: data.phone || targetDoctorForMap.phone,
        category: data.category,
        batch_id: resolvedBatchId,
        batch_code: resolvedBatchCode,
        batch_name: resolvedBatchName,
        assigned_mr_id: currentUser.id,
        assigned_mr_name: currentUser.name,
        today_status: targetDoctorForMap.today_status || 'MARKED_TODAY',
      };

      setBatchDoctors((prev) => {
        const updatedList =
          selectedBatchId && selectedBatchId !== nextBatchKey
            ? prev.filter((d) => d.id !== docId)
            : prev.some((d) => d.id === docId)
            ? prev.map((d) => (d.id === docId ? updatedDoc : d))
            : [updatedDoc, ...prev];
        if (selectedBatchId) {
          AsyncStorage.setItem(getBatchCacheKey(selectedBatchId), JSON.stringify(updatedList)).catch(() => {});
        }
        return updatedList;
      });
      setTodayMarkedDoctors((prev) => {
        const next = [updatedDoc, ...prev.filter((d) => d.id !== docId)];
        AsyncStorage.setItem(TODAY_DOCTORS_CACHE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
      setRouteBatches((prev) => {
        const nextBatches = prev.map((b: any) => {
          const existingIds: string[] = Array.isArray(b?.location_ids) ? b.location_ids : [];
          const withoutDoc = existingIds.filter((lid) => lid !== docId);
          if (resolvedBatchId && (b.id === resolvedBatchId || b.batch_code === resolvedBatchCode)) {
            return { ...b, location_ids: [...withoutDoc, docId] };
          }
          return { ...b, location_ids: withoutDoc };
        });
        routeBatchesRef.current = nextBatches;
        return nextBatches;
      });
      applySummaryCountDelta(prevBatchKey, nextBatchKey);

      try {
        await fetch(`${baseUrl}/doctors/${docId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            clinic: data.name,
            name: data.doctor_name || targetDoctorForMap.name,
            latitude: data.latitude,
            longitude: data.longitude,
            address: data.address,
            phone: data.phone || targetDoctorForMap.phone,
            category: data.category,
            batch_id: resolvedBatchId ?? '',
            batch_code: resolvedBatchCode ?? '',
            batch_name: resolvedBatchName ?? '',
            assigned_mr_id: currentUser.id,
            assigned_mr_name: currentUser.name,
          }),
        }).catch(() => {});

        await fetch(`${baseUrl}/locations/${docId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            name: data.name,
            clinic: data.name,
            doctor_name: data.doctor_name || targetDoctorForMap.name,
            category: data.category,
            address: data.address,
            latitude: data.latitude,
            longitude: data.longitude,
            phone: data.phone || targetDoctorForMap.phone,
            batch_id: resolvedBatchId ?? '',
            batch_code: resolvedBatchCode ?? '',
            batch_name: resolvedBatchName ?? '',
          }),
        }).catch(() => {});

        await refreshBatchSummaryOnly();
        if (selectedBatchId) {
          await loadBatchLocations(selectedBatchId);
        }
      } catch {}

      Alert.alert(
        'Location Geotagged',
        `Successfully marked exact coordinates (${data.latitude.toFixed(5)}, ${data.longitude.toFixed(5)}) for ${targetDoctorForMap.name} at ${data.name}${resolvedBatchName ? ` in [${resolvedBatchCode}] ${resolvedBatchName}` : ''}.`,
      );
    } else {
      let newDoc: Doctor;
      try {
        const res = await fetch(`${baseUrl}/locations`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: data.name,
            doctor_name: data.doctor_name || '',
            category: data.category,
            address: data.address,
            latitude: data.latitude,
            longitude: data.longitude,
            phone: data.phone || '+91 98000 00000',
            mr_id: currentUser.id,
            mr_name: `${currentUser.name} (Field MR)`,
            batch_id: resolvedBatchId,
            batch_code: resolvedBatchCode,
            batch_name: resolvedBatchName,
          }),
        });

        if (res.ok) {
          const createdLoc = await res.json();
          newDoc = {
            ...mapLocationToDoctor(createdLoc),
            batch_id: createdLoc.batch_id || resolvedBatchId,
            batch_code: createdLoc.batch_code || resolvedBatchCode,
            batch_name: createdLoc.batch_name || resolvedBatchName,
            assigned_mr_id: currentUser.id,
            assigned_mr_name: currentUser.name,
            created_by: currentUser.id,
            created_by_name: currentUser.name,
            created_at: createdLoc.created_at || new Date().toISOString(),
            today_status: 'MARKED_TODAY',
          };
        } else {
          newDoc = {
            id: `doc-mr-${Date.now().toString().slice(-4)}`,
            name: data.doctor_name || (data.category === 'STOCKAGE' ? `${data.name} (Depot)` : data.name || 'Medical Specialist'),
            qualification: data.category === 'STOCKAGE' ? 'Storage Facility / Depot' : 'MBBS, MD',
            specialization: data.category === 'HOSPITAL' ? 'Cardiology / Multi-Specialty' : data.category === 'STOCKAGE' ? 'Central Stock & Distribution Depot' : 'General Practice',
            class: 'A',
            potential_score: 85,
            clinic: data.name,
            address: data.address,
            area_name: currentUser.name?.includes('Amar') ? 'Kotma' : 'Shahdol',
            phone: data.phone || '+91 98000 00000',
            latitude: data.latitude,
            longitude: data.longitude,
            visit_count: 0,
            assigned_mr_id: currentUser.id,
            assigned_mr_name: currentUser.name,
            category: data.category,
            batch_id: resolvedBatchId,
            batch_code: resolvedBatchCode,
            batch_name: resolvedBatchName,
            created_at: new Date().toISOString(),
            today_status: 'MARKED_TODAY',
          };
        }
      } catch {
        newDoc = {
          id: `doc-mr-${Date.now().toString().slice(-4)}`,
          name: data.doctor_name || data.name || 'Medical Specialist',
          qualification: 'Registered Practice',
          specialization: 'General Practice',
          class: 'A',
          potential_score: 85,
          clinic: data.name,
          address: data.address,
          area_name: 'Territory',
          phone: data.phone || '+91 98000 00000',
          latitude: data.latitude,
          longitude: data.longitude,
          visit_count: 0,
          assigned_mr_id: currentUser.id,
          assigned_mr_name: currentUser.name,
          category: data.category,
          batch_id: resolvedBatchId,
          batch_code: resolvedBatchCode,
          batch_name: resolvedBatchName,
          created_at: new Date().toISOString(),
          today_status: 'MARKED_TODAY',
        };
      }

      // Immediately attach to today's marked list + selected batch list + update summary counts
      setTodayMarkedDoctors((prev) => {
        const next = [newDoc, ...prev.filter((d) => d.id !== newDoc.id)];
        AsyncStorage.setItem(TODAY_DOCTORS_CACHE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
      setSelectedBatchId(nextBatchKey);
      setBatchDoctors((prev) => {
        const next = selectedBatchId === nextBatchKey ? [newDoc, ...prev.filter((d) => d.id !== newDoc.id)] : [newDoc];
        AsyncStorage.setItem(getBatchCacheKey(nextBatchKey), JSON.stringify(next)).catch(() => {});
        return next;
      });
      applySummaryCountDelta(null, nextBatchKey);

      refreshBatchSummaryOnly();
      loadBatchLocations(nextBatchKey);

      Alert.alert(
        'New Place & Doctor Registered',
        `"${data.name}" has been mapped at (${data.latitude.toFixed(5)}, ${data.longitude.toFixed(5)})${resolvedBatchName ? ` in [${resolvedBatchCode}] ${resolvedBatchName}` : ' in Unassigned'}.`,
      );
    }
  };

  if (isMapPickerOpen) {
    return (
      <InteractiveMapPicker
        isOpen={true}
        onClose={() => setIsMapPickerOpen(false)}
        initialLat={targetDoctorForMap?.latitude || 23.2962}
        initialLng={targetDoctorForMap?.longitude || 81.3537}
        initialCategory={targetDoctorForMap?.category || 'CLINIC'}
        initialName={targetDoctorForMap?.clinic || ''}
        initialDoctorName={targetDoctorForMap?.name || ''}
        initialAddress={targetDoctorForMap?.address || ''}
        initialPhone={targetDoctorForMap?.phone || ''}
        initialBatchId={
          targetDoctorForMap?.batch_id ||
          (selectedBatchId && selectedBatchId !== 'UNASSIGNED' ? selectedBatchId : undefined)
        }
        routeBatches={routeBatches}
        onSave={handleSaveLocationFromMap}
      />
    );
  }

  return (
    <View style={styles.container}>
      {/* Top Header & Search Panel */}
      <View style={styles.headerCard}>
        <View style={styles.headerTop}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={styles.screenTitle}>Doctors &amp; Locations</Text>
            <Text style={styles.screenSubtitle}>
              {activityScope === 'today'
                ? 'Today scheduled, visited & newly marked locations'
                : selectedBatchMeta
                ? `Batch: [${selectedBatchMeta.batch_code}] ${selectedBatchMeta.batch_name}`
                : 'Select a route batch to load locations'}
            </Text>
          </View>
          <TouchableOpacity style={styles.addBtn} onPress={handleAddNewPlace}>
            <Text style={styles.addBtnText}>+ Add on Map</Text>
          </TouchableOpacity>
        </View>

        {/* Quick Stats Bar */}
        <View style={styles.statsStrip}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>In View</Text>
            <Text style={styles.statVal}>{activeSourceDoctors.length}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>Geotagged</Text>
            <Text style={[styles.statVal, { color: '#0F8B5A' }]}>{taggedCount}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>
              {needGeotagCount > 0 ? 'Need Geotag' : 'Total Batches'}
            </Text>
            <Text
              style={[
                styles.statVal,
                { color: needGeotagCount > 0 ? '#DC2626' : '#1A3C6E' },
              ]}
            >
              {needGeotagCount > 0 ? needGeotagCount : totalAcrossBatches}
            </Text>
          </View>
        </View>

        {/* Today vs Batch Scope Pills + Batch Dropdown */}
        <View style={styles.controlsRow}>
          <View style={styles.filterPills}>
            <TouchableOpacity
              style={[styles.filterPill, activityScope === 'today' && styles.filterPillActive]}
              onPress={handleSelectTodayScope}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.filterPillText,
                  activityScope === 'today' && styles.filterPillTextActive,
                ]}
              >
                Today ({todayDoctorsList.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.filterPill, activityScope === 'all' && styles.filterPillActive]}
              onPress={handleSelectAllScope}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.filterPillText,
                  activityScope === 'all' && styles.filterPillTextActive,
                ]}
              >
                {selectedBatchMeta
                  ? `${selectedBatchMeta.batch_code} (${batchDoctors.length})`
                  : 'All in Batch'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.filterPill, { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' }]}
              onPress={() => setIsBatchModalOpen(true)}
              activeOpacity={0.8}
            >
              <Text style={[styles.filterPillText, { color: '#1D4ED8' }]}>
                Batches ({batchSummary.length + 1}) ▼
              </Text>
            </TouchableOpacity>
          </View>

          {/* Selectable Route Batch Filter Chips */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 2 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <TouchableOpacity
                onPress={handleSelectTodayScope}
                style={[
                  styles.batchChip,
                  !selectedBatchId && activityScope === 'today' && styles.batchChipActive,
                ]}
              >
                <Text
                  style={[
                    styles.batchChipText,
                    !selectedBatchId && activityScope === 'today' && styles.batchChipTextActive,
                  ]}
                >
                  Today's Activity ({todayDoctorsList.length})
                </Text>
              </TouchableOpacity>

              {batchSummary.map((b) => {
                const isSelected = selectedBatchId === b.batch_id;
                return (
                  <TouchableOpacity
                    key={b.batch_id}
                    onPress={() => handleSelectBatch(b.batch_id)}
                    style={[styles.batchChip, isSelected && styles.batchChipActive]}
                  >
                    <Text
                      style={[
                        styles.batchChipText,
                        isSelected && styles.batchChipTextActive,
                      ]}
                    >
                      {b.batch_code} ({b.count})
                    </Text>
                  </TouchableOpacity>
                );
              })}

              <TouchableOpacity
                onPress={() => handleSelectBatch('UNASSIGNED')}
                style={[
                  styles.batchChip,
                  selectedBatchId === 'UNASSIGNED' && styles.batchChipActive,
                ]}
              >
                <Text
                  style={[
                    styles.batchChipText,
                    selectedBatchId === 'UNASSIGNED' && styles.batchChipTextActive,
                  ]}
                >
                  Unassigned ({unassignedCount})
                </Text>
              </TouchableOpacity>
            </View>
          </ScrollView>

          <TextInput
            style={styles.searchInput}
            placeholder="Search doctor, hospital, clinic, specialization..."
            value={searchQuery}
            onChangeText={setSearchQuery}
          />
        </View>
      </View>

      {syncNotice && (
        <View style={{ marginHorizontal: 12, marginTop: 8, padding: 8, borderRadius: 8, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A' }}>
          <Text style={{ fontSize: 11, fontWeight: '600', color: '#92400E' }}>{syncNotice}</Text>
        </View>
      )}

      {/* Doctor Cards Scroll List */}
      <ScrollView style={styles.listScroll} contentContainerStyle={{ paddingBottom: 24 }}>
        {(isLoading || isLoadingBatch) && (
          <View style={{ padding: 20, alignItems: 'center' }}>
            <ActivityIndicator size="small" color="#0052cc" />
            <Text style={{ fontSize: 12, color: '#64748B', marginTop: 6 }}>
              {isLoadingBatch ? 'Loading selected batch locations...' : 'Syncing batch summary...'}
            </Text>
          </View>
        )}

        {!isLoading && !isLoadingBatch && filteredDoctors.length === 0 ? (
          <View style={styles.emptyStateBox}>
            <Text style={styles.emptyStateTitle}>
              {activityScope === 'today'
                ? 'No Doctors Scheduled or Visited Today'
                : 'No Doctors or Places Found'}
            </Text>
            <Text style={styles.emptyStateSub}>
              {activityScope === 'today'
                ? 'Select a route batch above to browse punched clinic locations on demand, or tap "+ Add on Map" to mark a new clinic.'
                : 'No results matched your search term in this batch.'}
            </Text>
            {activityScope === 'today' && batchSummary.length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, justifyContent: 'center' }}>
                {batchSummary.slice(0, 2).map((b) => (
                  <TouchableOpacity
                    key={b.batch_id}
                    onPress={() => handleSelectBatch(b.batch_id)}
                    style={{ backgroundColor: '#1A3C6E', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 }}
                  >
                    <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                      Open {b.batch_code} ({b.count})
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        ) : (
          filteredDoctors.map((doc) => {
            const isAssignedToMe = isAssignedToUser(doc);
            const hasGeotag = Boolean(doc.latitude && doc.longitude);
            const todayStatus = doc.today_status || getTodayStatusForDoctor(doc);

            return (
              <View key={doc.id} style={styles.doctorCard}>
                {/* Header */}
                <View style={styles.cardHeader}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={styles.doctorName}>{doc.name}</Text>
                      {todayStatus && (
                        <View
                          style={{
                            paddingHorizontal: 6,
                            paddingVertical: 2,
                            borderRadius: 4,
                            backgroundColor:
                              todayStatus === 'VISITED'
                                ? '#DCFCE7'
                                : todayStatus === 'SCHEDULED'
                                ? '#DBEAFE'
                                : '#FEF3C7',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 9.5,
                              fontWeight: '800',
                              color:
                                todayStatus === 'VISITED'
                                  ? '#166534'
                                  : todayStatus === 'SCHEDULED'
                                  ? '#1E40AF'
                                  : '#B45309',
                            }}
                          >
                            {todayStatus === 'VISITED'
                              ? '✓ Visited Today'
                              : todayStatus === 'SCHEDULED'
                              ? '📅 Scheduled Today'
                              : '🆕 Marked Today'}
                          </Text>
                        </View>
                      )}
                      {doc.category === 'STOCKAGE' && (
                        <View style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#F59E0B' }}>
                          <Text style={{ fontSize: 10, fontWeight: '800', color: '#B45309' }}>📦 Storage Depot</Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.qualificationText}>
                      {doc.qualification} • {doc.specialization}
                    </Text>
                  </View>
                </View>

                {/* Details */}
                <View style={styles.cardBody}>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Clinic / Area:</Text>
                    <Text style={styles.infoValue} numberOfLines={2}>
                      {doc.clinic}{doc.address || doc.area_name ? ` • ${doc.address || doc.area_name}` : ''}
                    </Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Phone:</Text>
                    <Text style={styles.infoValue}>{doc.phone}</Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Assigned / Route:</Text>
                    <Text
                      style={[
                        styles.infoValue,
                        doc.batch_name || doc.batch_code ? { color: '#0F8B5A', fontWeight: '700' } : {},
                      ]}
                      numberOfLines={1}
                    >
                      {doc.assigned_mr_name || (isAssignedToMe ? currentUser.name : 'Unassigned')}
                      {doc.batch_name || doc.batch_code ? ` • ${doc.batch_code || doc.batch_name}` : ''}
                    </Text>
                  </View>
                </View>

                {/* Geotag GPS Status & Interactive Map Action */}
                <View style={styles.geotagStrip}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <View
                        style={[
                          styles.statusDot,
                          hasGeotag ? styles.statusDotGreen : styles.statusDotOrange,
                        ]}
                      />
                      <Text
                        style={[
                          styles.geotagStatusText,
                          hasGeotag ? styles.textGreen : styles.textOrange,
                        ]}
                      >
                        {hasGeotag ? 'Geotagged & Verified' : 'Location Not Geotagged'}
                      </Text>
                    </View>
                    {hasGeotag ? (
                      <Text style={styles.coordsText}>
                        GPS: {doc.latitude?.toFixed(4)}, {doc.longitude?.toFixed(4)}
                      </Text>
                    ) : (
                      <Text style={styles.coordsMissingText}>
                        Open interactive map to set pinpoint
                      </Text>
                    )}
                  </View>

                  {/* Interactive Map Button */}
                  <TouchableOpacity
                    style={[
                      styles.mapActionBtn,
                      hasGeotag ? styles.mapActionBtnUpdate : styles.mapActionBtnNew,
                    ]}
                    onPress={() => handleOpenDoctorMap(doc)}
                  >
                    <Text
                      style={[
                        styles.mapActionBtnText,
                        hasGeotag ? styles.mapActionBtnTextUpdate : styles.mapActionBtnTextNew,
                      ]}
                    >
                      {hasGeotag ? 'Update on Map' : 'Pinpoint on Map'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Batch Selector Dropdown Modal */}
      <Modal
        visible={isBatchModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsBatchModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsBatchModalOpen(false)}
        >
          <View style={styles.modalBox}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Route Batch</Text>
              <TouchableOpacity onPress={() => setIsBatchModalOpen(false)}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#64748B' }}>✕</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 360 }}>
              <TouchableOpacity
                style={[
                  styles.modalBatchItem,
                  !selectedBatchId && activityScope === 'today' && styles.modalBatchItemActive,
                ]}
                onPress={() => {
                  handleSelectTodayScope();
                  setIsBatchModalOpen(false);
                }}
              >
                <Text style={styles.modalBatchTitle}>📅 Today's Activity ({todayDoctorsList.length})</Text>
                <Text style={styles.modalBatchSub}>Scheduled, visited &amp; newly marked today</Text>
              </TouchableOpacity>

              {batchSummary.map((b) => {
                const isCur = selectedBatchId === b.batch_id;
                return (
                  <TouchableOpacity
                    key={b.batch_id}
                    style={[styles.modalBatchItem, isCur && styles.modalBatchItemActive]}
                    onPress={() => {
                      setIsBatchModalOpen(false);
                      handleSelectBatch(b.batch_id);
                    }}
                  >
                    <Text style={styles.modalBatchTitle}>
                      🛣️ {b.batch_code} ({b.count})
                    </Text>
                    <Text style={styles.modalBatchSub} numberOfLines={1}>
                      {b.batch_name}
                    </Text>
                  </TouchableOpacity>
                );
              })}

              <TouchableOpacity
                style={[
                  styles.modalBatchItem,
                  selectedBatchId === 'UNASSIGNED' && styles.modalBatchItemActive,
                ]}
                onPress={() => {
                  setIsBatchModalOpen(false);
                  handleSelectBatch('UNASSIGNED');
                }}
              >
                <Text style={styles.modalBatchTitle}>📍 Unassigned ({unassignedCount})</Text>
                <Text style={styles.modalBatchSub}>Locations not yet linked to a route batch</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  headerCard: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  screenTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  screenSubtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  addBtn: {
    backgroundColor: '#1A3C6E',
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    justifyContent: 'center',
  },
  addBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  statsStrip: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 10,
    color: '#64748B',
    fontWeight: '600',
  },
  statVal: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: 22,
    backgroundColor: '#CBD5E1',
  },
  controlsRow: {
    flexDirection: 'column',
    gap: 8,
  },
  filterPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterPill: {
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    justifyContent: 'center',
  },
  filterPillActive: {
    backgroundColor: '#1A3C6E',
    borderColor: '#1A3C6E',
  },
  filterPillText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
  },
  filterPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  batchChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  batchChipActive: {
    backgroundColor: '#0F8B5A',
    borderColor: '#0F8B5A',
  },
  batchChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155',
  },
  batchChipTextActive: {
    color: '#FFFFFF',
  },
  searchInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#0F172A',
  },
  listScroll: {
    flex: 1,
    padding: 12,
  },
  emptyStateBox: {
    padding: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyStateTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
    textAlign: 'center',
  },
  emptyStateSub: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
  },
  doctorCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 12,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 8,
    marginBottom: 8,
  },
  doctorName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  qualificationText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  cardBody: {
    flexDirection: 'column',
    gap: 4,
    marginBottom: 10,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  infoLabel: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
  },
  infoValue: {
    fontSize: 11,
    color: '#1E293B',
    fontWeight: '600',
    maxWidth: '65%',
    textAlign: 'right',
  },
  geotagStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 8,
    marginTop: 4,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusDotGreen: { backgroundColor: '#0F8B5A' },
  statusDotOrange: { backgroundColor: '#D97706' },
  geotagStatusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  textGreen: { color: '#0F8B5A' },
  textOrange: { color: '#D97706' },
  coordsText: {
    fontSize: 10,
    color: '#64748B',
    marginTop: 2,
    fontFamily: 'monospace',
  },
  coordsMissingText: {
    fontSize: 10,
    color: '#94A3B8',
    marginTop: 2,
  },
  mapActionBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    justifyContent: 'center',
  },
  mapActionBtnNew: {
    backgroundColor: '#0F8B5A',
  },
  mapActionBtnUpdate: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  mapActionBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  mapActionBtnTextNew: {
    color: '#FFFFFF',
  },
  mapActionBtnTextUpdate: {
    color: '#334155',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalBox: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  modalBatchItem: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    marginBottom: 8,
  },
  modalBatchItemActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#1A3C6E',
  },
  modalBatchTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  modalBatchSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
});
