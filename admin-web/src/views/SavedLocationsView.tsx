import React, { useState, useEffect, useRef, useCallback } from 'react';
import { escapeHtml } from '../utils/htmlSanitizer';
import L from 'leaflet';
import {
  MapPin,
  List,
  Search,
  Plus,
  Building,
  Phone,
  Calendar,
  Layers,
  CheckCircle2,
  Filter,
  UserCheck,
  Compass,
  Pencil,
  Trash2,
} from 'lucide-react';
import { DoctorItem } from '../types';
import { getApiBaseUrl } from '../utils/apiHelper';
import { MapLocationPickerModal } from '../components/MapLocationPickerModal';
import { create3DMapPinHtml, PinCategory } from '../utils/mapPinGenerator';
import {
  persistSavedLocations,
  deleteSavedLocation,
  getOperatingZones,
  TerritoryZone,
  calculateDistanceKm,
} from '../utils/savedLocationsStore';
import { createOptimizedMap, createResilientTileLayer } from '../utils/mapTileEngine';
import { showCenteredNotice } from '../components/CenteredModalNotice';

interface SavedLocationsViewProps {
  onAssignTaskToLocation?: (loc: {
    name: string;
    address: string;
    latitude: number;
    longitude: number;
    geofence_radius_m: number;
  }) => void;
  targetLocationId?: string | null;
  onClearTargetLocation?: () => void;
  onLocationAcknowledge?: (id: string) => void;
}

interface BatchSummaryItem {
  id: string;
  batch_code: string;
  name: string;
  hq_id?: string;
  hq_name?: string;
  count: number;
}

export const SavedLocationsView: React.FC<SavedLocationsViewProps> = ({
  onAssignTaskToLocation,
  targetLocationId,
  onClearTargetLocation,
  onLocationAcknowledge,
}) => {
  const [readLocationIds, setReadLocationIds] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem('ahtri_read_locations');
      return stored ? new Set(JSON.parse(stored)) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  });

  const [locations, setLocations] = useState<DoctorItem[]>([]);
  const [zones, setZones] = useState<TerritoryZone[]>(getOperatingZones);
  const [selectedZoneId, setSelectedZoneId] = useState<string>('all');

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [editingLocation, setEditingLocation] = useState<DoctorItem | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<DoctorItem | null>(null);
  const [routeBatches, setRouteBatches] = useState<any[]>([]);
  const [batchSummaries, setBatchSummaries] = useState<BatchSummaryItem[]>([]);
  const [unassignedCount, setUnassignedCount] = useState<number>(0);
  const [totalLocationsCount, setTotalLocationsCount] = useState<number>(0);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [isLoadingBatches, setIsLoadingBatches] = useState<boolean>(true);
  const [isLoadingLocations, setIsLoadingLocations] = useState<boolean>(true);
  const batchSummarySupportedRef = useRef<boolean>(false);
  const locationsReqIdRef = useRef<number>(0);
  const selectedBatchIdRef = useRef<string | null>(null);

  
  const isLocationUnread = (loc: DoctorItem) => {
    if (readLocationIds.has(loc.id)) return false;
    return Boolean(loc.is_new);
  };

  
  const markLocationAsRead = (id: string) => {
    setReadLocationIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      try {
        localStorage.setItem('ahtri_read_locations', JSON.stringify(Array.from(next)));
      } catch {
        // Ignored
      }
      return next;
    });

    
    setLocations((prev) =>
      prev.map((loc) => (loc.id === id ? { ...loc, is_new: false } : loc)),
    );

    
    onLocationAcknowledge?.(id);

    const apiUrl = getApiBaseUrl();
    const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
    fetch(`${apiUrl}/locations/${id}/acknowledge`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }).catch(() => {});
  };

  
  
  const handleSelectZone = (zoneId: string) => {
    setSelectedZoneId(zoneId);
    if (zoneId === 'all') {
      fitAllMarkers();
    } else {
      const z = zones.find((item) => item.id === zoneId);
      if (z && mapInstanceRef.current) {
        mapInstanceRef.current.flyTo([z.latitude, z.longitude], 13.5, { duration: 0.8 });
      }
    }
  };

  const fitAllMarkers = () => {
    if (!mapInstanceRef.current || !markersGroupRef.current) return;
    try {
      const layers = markersGroupRef.current.getLayers();
      if (layers.length > 0) {
        const bounds = L.featureGroup(layers as L.Marker[]).getBounds();
        if (bounds.isValid()) {
          mapInstanceRef.current.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
        }
      }
    } catch {}
  };

  const handleSelectLocation = (loc: DoctorItem) => {
    setSelectedLocation(loc);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.invalidateSize();
      mapInstanceRef.current.flyTo([loc.latitude, loc.longitude], 16, { duration: 0.6 });
    }
    const m = markersMapRef.current.get(loc.id);
    if (m) {
      setTimeout(() => {
        m.openPopup();
      }, 350);
    }
    if (isLocationUnread(loc)) {
      markLocationAsRead(loc.id);
    }
  };

  
  const handleSelectBatch = useCallback((batchId: string) => {
    selectedBatchIdRef.current = batchId;
    setSelectedBatchId(batchId);
    setSelectedLocation(null);
    setSelectedZoneId('all');
    initialFitDoneRef.current = false;
  }, []);

  const loadBatchesAndSummary = useCallback(async (preserveSelection = true) => {
    const apiUrl = getApiBaseUrl();
    const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
    const headers = token ? { Authorization: `Bearer ${token}` } : {};

    try {
      const [batchesRes, summaryRes] = await Promise.all([
        fetch(`${apiUrl}/territories/route-batches`, { headers }).catch(() => null),
        fetch(`${apiUrl}/locations/batch-summary`, { headers }).catch(() => null),
      ]);

      const batchesArr: any[] = batchesRes && batchesRes.ok ? await batchesRes.json().catch(() => []) : [];
      const validBatches = Array.isArray(batchesArr) ? batchesArr : [];
      setRouteBatches(validBatches);

      const summaryCountById = new Map<string, number>();
      const summaryMetaById = new Map<string, any>();
      let nextUnassigned = 0;
      let explicitTotal: number | null = null;

      if (summaryRes && summaryRes.ok) {
        batchSummarySupportedRef.current = true;
        const summaryData = await summaryRes.json().catch(() => null);
        const list = Array.isArray(summaryData)
          ? summaryData
          : Array.isArray(summaryData?.batches)
          ? summaryData.batches
          : Array.isArray(summaryData?.summary)
          ? summaryData.summary
          : [];

        list.forEach((item: any) => {
          const itemId = item.batch_id || item.id;
          const cnt = Number(item.count ?? item.location_count ?? item.locations_count ?? 0);
          if (itemId === 'UNASSIGNED' || item.is_unassigned) {
            nextUnassigned = cnt;
          } else if (itemId) {
            summaryCountById.set(String(itemId), cnt);
            if (item.batch_code) summaryCountById.set(String(item.batch_code), cnt);
            summaryMetaById.set(String(itemId), item);
          }
        });

        if (summaryData && !Array.isArray(summaryData)) {
          if (
            summaryData.unassignedCount !== undefined ||
            summaryData.unassigned_count !== undefined ||
            summaryData.unassigned !== undefined
          ) {
            nextUnassigned = Number(
              summaryData.unassignedCount ?? summaryData.unassigned_count ?? summaryData.unassigned ?? 0,
            );
          }
          if (summaryData.total_count !== undefined || summaryData.total !== undefined) {
            explicitTotal = Number(summaryData.total_count ?? summaryData.total ?? 0);
          }
        }
      } else {
        batchSummarySupportedRef.current = false;
      }

      const mergedMap = new Map<string, BatchSummaryItem>();
      validBatches.forEach((b: any) => {
        const countFromSummary = summaryCountById.get(b.id) ?? summaryCountById.get(b.batch_code);
        const fallbackCount = Array.isArray(b.location_ids)
          ? b.location_ids.length
          : Number(b.locations_count ?? 0);
        mergedMap.set(b.id, {
          id: b.id,
          batch_code: b.batch_code || b.code || 'BATCH',
          name: b.name || b.batch_name || b.batch_code || 'Route Batch',
          hq_id: b.hq_id,
          hq_name: b.hq_name,
          count: countFromSummary !== undefined ? countFromSummary : fallbackCount,
        });
      });

      summaryMetaById.forEach((meta: any, id: string) => {
        if (!mergedMap.has(id) && !validBatches.some((b: any) => b.batch_code === id)) {
          mergedMap.set(id, {
            id,
            batch_code: meta.batch_code || 'BATCH',
            name: meta.batch_name || meta.name || meta.batch_code || id,
            hq_id: meta.hq_id,
            hq_name: meta.hq_name,
            count: Number(meta.count ?? meta.location_count ?? 0),
          });
        }
      });

      const mergedList = Array.from(mergedMap.values());
      const sumBatchCounts = mergedList.reduce((acc, b) => acc + b.count, 0);
      setBatchSummaries(mergedList);
      setUnassignedCount(nextUnassigned);
      setTotalLocationsCount(explicitTotal !== null ? explicitTotal : sumBatchCounts + nextUnassigned);

      if (!preserveSelection || !selectedBatchIdRef.current) {
        const firstWithLocations = mergedList.find((b) => b.count > 0);
        const defaultBatch = firstWithLocations
          ? firstWithLocations.id
          : nextUnassigned > 0
          ? 'UNASSIGNED'
          : mergedList[0]?.id || 'UNASSIGNED';
        selectedBatchIdRef.current = defaultBatch;
        setSelectedBatchId(defaultBatch);
      }
    } catch {
      if (!selectedBatchIdRef.current) {
        selectedBatchIdRef.current = 'UNASSIGNED';
        setSelectedBatchId('UNASSIGNED');
      }
    } finally {
      setIsLoadingBatches(false);
    }
  }, []);

  const fetchLocationsForBatch = useCallback(async (batchId: string, silent = false) => {
    const reqId = ++locationsReqIdRef.current;
    if (!silent) setIsLoadingLocations(true);
    try {
      const apiUrl = getApiBaseUrl();
      const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      let url = `${apiUrl}/locations`;
      if (batchId === 'UNASSIGNED') {
        url = batchSummarySupportedRef.current
          ? `${apiUrl}/locations?batch_id=UNASSIGNED`
          : `${apiUrl}/locations`;
      } else if (batchId !== 'ALL') {
        url = `${apiUrl}/locations?batch_id=${encodeURIComponent(batchId)}`;
      }

      const res = await fetch(url, { headers });
      if (reqId !== locationsReqIdRef.current) return;
      if (res.ok) {
        const rawData: DoctorItem[] = await res.json();
        if (reqId !== locationsReqIdRef.current) return;
        if (Array.isArray(rawData)) {
          let scopedData = rawData;
          if (batchId === 'UNASSIGNED') {
            scopedData = rawData.filter((l) => !l.batch_id && !l.batch_code);
            if (!batchSummarySupportedRef.current) {
              setUnassignedCount(scopedData.length);
              setTotalLocationsCount(rawData.length);
            }
          }

          setLocations((prev) => {
            if (prev.length === scopedData.length) {
              const isIdentical = prev.every((p, idx) => {
                const d = scopedData[idx];
                return (
                  d &&
                  p.id === d.id &&
                  p.is_new === d.is_new &&
                  p.visit_count === d.visit_count &&
                  p.name === d.name &&
                  p.address === d.address &&
                  p.batch_id === d.batch_id
                );
              });
              if (isIdentical) return prev;
            }
            return scopedData;
          });

          if (batchId === 'ALL') {
            persistSavedLocations(scopedData);
          }
        }
      }
    } catch {
      // Fallback to current state
    } finally {
      if (reqId === locationsReqIdRef.current) {
        setIsLoadingLocations(false);
      }
    }
  }, []);

  useEffect(() => {
    loadBatchesAndSummary(false);
  }, [loadBatchesAndSummary]);

  useEffect(() => {
    if (!selectedBatchId) return;
    fetchLocationsForBatch(selectedBatchId, false);
  }, [selectedBatchId, fetchLocationsForBatch]);

  useEffect(() => {
    const handleBatchOrLocationSync = () => {
      loadBatchesAndSummary(true);
      if (selectedBatchIdRef.current) {
        fetchLocationsForBatch(selectedBatchIdRef.current, true);
      }
    };
    window.addEventListener('ahtri_batch_updated', handleBatchOrLocationSync);
    const interval = setInterval(() => {
      if (!document.hidden && selectedBatchIdRef.current) {
        loadBatchesAndSummary(true);
        fetchLocationsForBatch(selectedBatchIdRef.current, true);
      }
    }, 20000);

    const handleHqSync = () => {
      setZones(getOperatingZones());
    };
    window.addEventListener('ahtri_hq_updated', handleHqSync);
    window.addEventListener('ahtri_areas_updated', handleHqSync);
    window.addEventListener('storage', handleHqSync);

    return () => {
      window.removeEventListener('ahtri_batch_updated', handleBatchOrLocationSync);
      window.removeEventListener('ahtri_hq_updated', handleHqSync);
      window.removeEventListener('ahtri_areas_updated', handleHqSync);
      window.removeEventListener('storage', handleHqSync);
      clearInterval(interval);
    };
  }, [loadBatchesAndSummary, fetchLocationsForBatch]);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersGroupRef = useRef<L.LayerGroup | null>(null);
  const markersMapRef = useRef<Map<string, L.Marker>>(new Map());
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const lastTargetIdRef = useRef<string | null>(null);
  const initialFitDoneRef = useRef<boolean>(false);
  const [mapMode, setMapMode] = useState<'street' | 'satellite'>('street');
  const [isLegendOpen, setIsLegendOpen] = useState(false);
  const [isMapInteracting, setIsMapInteracting] = useState(false);

  const toggleMapInteraction = () => {
    if (!mapInstanceRef.current) return;
    if (isMapInteracting) {
      mapInstanceRef.current.dragging.disable();
      mapInstanceRef.current.touchZoom.disable();
      mapInstanceRef.current.scrollWheelZoom.disable();
      setIsMapInteracting(false);
    } else {
      mapInstanceRef.current.dragging.enable();
      mapInstanceRef.current.touchZoom.enable();
      mapInstanceRef.current.scrollWheelZoom.enable();
      setIsMapInteracting(true);
    }
  };

  
  const getLocationsInZone = (zone: TerritoryZone) => {
    return locations.filter((loc) => {
      const dist = calculateDistanceKm(zone.latitude, zone.longitude, loc.latitude, loc.longitude);
      const inRadius = dist <= Math.max(zone.radiusKm, 25);
      const zoneKey = zone.name.toLowerCase().replace(' hq', '').trim();
      const inArea =
        (loc.area_name && loc.area_name.toLowerCase().includes(zoneKey)) ||
        (loc.address && loc.address.toLowerCase().includes(zoneKey)) ||
        (zone.subAreas && zone.subAreas.some((sa) => (loc.address && loc.address.toLowerCase().includes(sa.toLowerCase())) || (loc.area_name && loc.area_name.toLowerCase().includes(sa.toLowerCase()))));
      if (inRadius) return true;
      if (dist <= 60 && inArea) return true;
      return false;
    });
  };

  const activeZone = zones.find((z) => z.id === selectedZoneId);
  const zoneScopedLocations =
    selectedZoneId === 'all'
      ? locations
      : activeZone
      ? getLocationsInZone(activeZone)
      : locations;

  const filteredLocations = zoneScopedLocations.filter((l) => {
    const matchesSearch =
      l.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.clinic.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (l.address && l.address.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesCat = selectedCategory === 'ALL' || l.category === selectedCategory;
    return matchesSearch && matchesCat;
  });

  
  useEffect(() => {
    if (!mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
      const defaultCenter: [number, number] = zones[0] ? [zones[0].latitude, zones[0].longitude] : [23.2035, 81.9669];
      const map = createOptimizedMap(mapContainerRef.current, {
        zoomControl: false,
        dragging: true,
        touchZoom: true,
      }).setView(defaultCenter, 13);
      mapInstanceRef.current = map;
      map.dragging.enable();
      map.touchZoom.enable();

      L.control.zoom({ position: 'bottomright' }).addTo(map);

      tileLayerRef.current = createResilientTileLayer(mapMode).addTo(map);

      markersGroupRef.current = L.layerGroup().addTo(map);

      
      if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
        const ro = new ResizeObserver(() => {
          mapInstanceRef.current?.invalidateSize();
        });
        ro.observe(mapContainerRef.current);
      }
    }

    
    if (markersGroupRef.current) {
      markersGroupRef.current.clearLayers();
      markersMapRef.current.clear();

      filteredLocations.forEach((loc) => {
        const lat = Number(loc.latitude);
        const lng = Number(loc.longitude);
        if (isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0) return;

        const isSelected = selectedLocation?.id === loc.id;
        const pinCategory = (loc.category || 'CLINIC') as PinCategory;
        const isLocNew = isLocationUnread(loc);

        const pinHtml = create3DMapPinHtml({
          category: pinCategory,
          isSelected,
          isNew: isLocNew,
        });

        const customIcon = L.divIcon({
          html: pinHtml,
          className: 'saved-location-3d-marker',
          iconSize: isSelected ? [28, 37] : [24, 32],
          iconAnchor: isSelected ? [14, 37] : [12, 32],
          popupAnchor: [0, isSelected ? -35 : -30],
        });

        const marker = L.marker([lat, lng], { icon: customIcon });

        const badgeBg =
          loc.category === 'HOSPITAL'
            ? '#FEE2E2'
            : loc.category === 'PHARMACY'
            ? '#DBEAFE'
            : '#DCFCE7';

        const badgeText =
          loc.category === 'HOSPITAL'
            ? '#991B1B'
            : loc.category === 'PHARMACY'
            ? '#1E40AF'
            : '#166534';

        marker.bindPopup(`
          <div style="font-family:sans-serif;min-width:210px;padding:2px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
              <strong style="font-size:13px;color:#0F172A;line-height:1.2;">${escapeHtml(loc.name)}</strong>
              <span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:4px;background:${badgeBg};color:${badgeText};">${loc.category === 'PHARMACY' ? 'CHEMIST' : escapeHtml(loc.category || 'CLINIC')}</span>
            </div>
            <p style="margin:2px 0 4px;font-size:11px;color:#475569;">${escapeHtml(loc.clinic)}</p>
            <p style="margin:2px 0 6px;font-size:11px;color:#64748B;">${escapeHtml(loc.address || '')}</p>
            <div style="background:#F8FAFC;padding:6px 8px;border-radius:6px;border:1px solid #E2E8F0;font-size:11px;">
              <span style="color:#64748B;font-size:10px;">Attribution:</span><br/>
              <strong style="color:${loc.created_by_role === 'MR' ? '#0F8B5A' : '#1A3C6E'};">${escapeHtml(loc.created_by_name || (loc.created_by_role === 'MR' ? 'Field MR' : 'System Admin'))}</strong>
              <span style="font-size:10px;color:#94A3B8;"> • ${loc.created_by_role === 'MR' ? 'MR Discovery' : 'Owner Defined'}</span>
            </div>
            <div style="display:flex;gap:6px;margin-top:8px;padding-top:6px;border-top:1px solid #E2E8F0;">
              <button class="popup-edit-btn" data-id="${escapeHtml(loc.id)}" style="flex:1;padding:4px 8px;font-size:11px;background:#F1F5F9;color:#1E293B;border:1px solid #CBD5E1;border-radius:4px;cursor:pointer;font-weight:600;display:flex;align-items:center;justify-content:center;gap:4px;">✏️ Edit</button>
              <button class="popup-del-btn" data-id="${escapeHtml(loc.id)}" data-name="${escapeHtml(loc.clinic || loc.name)}" style="flex:1;padding:4px 8px;font-size:11px;background:#FEF2F2;color:#DC2626;border:1px solid #FECACA;border-radius:4px;cursor:pointer;font-weight:600;display:flex;align-items:center;justify-content:center;gap:4px;">🗑️ Delete</button>
            </div>
          </div>
        `);

        marker.on('click', () => {
          handleSelectLocation(loc);
        });

        markersMapRef.current.set(loc.id, marker);
        markersGroupRef.current?.addLayer(marker);
      });

      
      mapInstanceRef.current?.off('popupopen');
      mapInstanceRef.current?.on('popupopen', (e) => {
        const container = e.popup.getElement();
        if (!container) return;
        const editBtn = container.querySelector('.popup-edit-btn') as HTMLButtonElement | null;
        if (editBtn) {
          editBtn.onclick = () => {
            const id = editBtn.getAttribute('data-id');
            const found = locations.find((l) => l.id === id);
            if (found) handleEditLocation(found);
          };
        }
        const delBtn = container.querySelector('.popup-del-btn') as HTMLButtonElement | null;
        if (delBtn) {
          delBtn.onclick = () => {
            const id = delBtn.getAttribute('data-id');
            const name = delBtn.getAttribute('data-name') || 'Location';
            if (id) handleDeleteLocation(id, name);
          };
        }
      });
    }

    setTimeout(() => mapInstanceRef.current?.invalidateSize(), 80);
    setTimeout(() => {
      mapInstanceRef.current?.invalidateSize();
      if (!initialFitDoneRef.current && filteredLocations.length > 0) {
        fitAllMarkers();
        initialFitDoneRef.current = true;
      }
    }, 250);
    setTimeout(() => mapInstanceRef.current?.invalidateSize(), 600);
  }, [locations, selectedCategory, searchQuery, readLocationIds, selectedZoneId]);

  useEffect(() => {
    if (!targetLocationId || targetLocationId === lastTargetIdRef.current) return;

    const matched = locations.find((l) => l.id === targetLocationId);
    if (matched) {
      lastTargetIdRef.current = targetLocationId;
      setSelectedLocation(matched);
      mapInstanceRef.current?.flyTo([matched.latitude, matched.longitude], 16, { duration: 0.8 });
      if (isLocationUnread(matched)) {
        markLocationAsRead(matched.id);
      }
      if (onClearTargetLocation) {
        onClearTargetLocation();
      }
      return;
    }

    // If the targeted notification location belongs to a different batch, locate and switch to its batch
    let cancelled = false;
    const locateAcrossBatches = async () => {
      try {
        const apiUrl = getApiBaseUrl();
        const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
        const res = await fetch(`${apiUrl}/locations`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok || cancelled) return;
        const allLocs: DoctorItem[] = await res.json();
        const found = Array.isArray(allLocs) ? allLocs.find((l) => l.id === targetLocationId) : undefined;
        if (found && !cancelled) {
          const targetBatch = found.batch_id || 'UNASSIGNED';
          if (selectedBatchIdRef.current !== targetBatch) {
            handleSelectBatch(targetBatch);
          }
        }
      } catch {}
    };
    locateAcrossBatches();
    return () => {
      cancelled = true;
    };
  }, [targetLocationId, locations, handleSelectBatch]);

  
  useEffect(() => {
    if (!mapInstanceRef.current || !tileLayerRef.current) return;
    mapInstanceRef.current.removeLayer(tileLayerRef.current);
    tileLayerRef.current = createResilientTileLayer(mapMode).addTo(mapInstanceRef.current);
  }, [mapMode]);

  
  const handleEditLocation = (loc: DoctorItem) => {
    setEditingLocation(loc);
    setIsPickerOpen(true);
  };

  
  const handleDeleteLocation = (id: string, name: string) => {
    showCenteredNotice({
      title: 'Delete Customer Location',
      message: `Are you sure you want to delete "${name}"?\n\nThis will permanently remove it from your territory directory and also clean up any tasks scheduled at this location.`,
      type: 'confirm',
      confirmText: 'Delete Location',
      cancelText: 'Cancel',
      onConfirm: async () => {
        // 1. Immediately delete locally and update active list
        deleteSavedLocation(id);
        setLocations((prev) => prev.filter((l) => l.id !== id));
        if (selectedLocation?.id === id) {
          setSelectedLocation(null);
        }

        try {
          const apiUrl = getApiBaseUrl();
          const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
          const headers = token ? { Authorization: `Bearer ${token}` } : {};

          // 2. Perform backend delete without triggering full-app reloads
          await fetch(`${apiUrl}/locations/${id}`, { method: 'DELETE', headers });
          await loadBatchesAndSummary(true);
          if (selectedBatchIdRef.current) {
            await fetchLocationsForBatch(selectedBatchIdRef.current, true);
          }
          window.dispatchEvent(new CustomEvent('ahtri_batch_updated'));
        } catch (err) {
          console.warn('Backend delete location warning:', err);
        }

        showCenteredNotice({
          title: 'Location Deleted',
          message: `Location "${name}" has been permanently removed.`,
          type: 'success',
        });
      },
    });
  };

  
  const handleSaveLocation = async (locData: any) => {
    const apiUrl = getApiBaseUrl();
    const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');

    if (locData.id) {
      const updatedList = locations.map((l) =>
        l.id === locData.id
          ? {
              ...l,
              name: locData.name,
              clinic: locData.clinic || locData.name,
              doctor_name: locData.name,
              address: locData.address,
              category: locData.category,
              latitude: locData.latitude,
              longitude: locData.longitude,
              phone: locData.phone || l.phone,
              batch_id: locData.batch_id || undefined,
              batch_code: locData.batch_code || undefined,
              batch_name: locData.batch_name || undefined,
            }
          : l,
      );
      setLocations(updatedList);
      setSelectedLocation(updatedList.find((l) => l.id === locData.id) || null);
      setEditingLocation(null);

      try {
        const res = await fetch(`${apiUrl}/locations/${locData.id}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            name: locData.name,
            clinic: locData.clinic || locData.name,
            doctor_name: locData.name,
            category: locData.category,
            address: locData.address,
            latitude: locData.latitude,
            longitude: locData.longitude,
            phone: locData.phone,
            batch_id: locData.batch_id ?? '',
            batch_code: locData.batch_code ?? '',
            batch_name: locData.batch_name ?? '',
          }),
        });
        const savedLoc = res.ok ? await res.json().catch(() => null) : null;
        const targetBatch = savedLoc?.batch_id || locData.batch_id || 'UNASSIGNED';

        await loadBatchesAndSummary(true);
        if (selectedBatchIdRef.current && selectedBatchIdRef.current !== 'ALL' && targetBatch !== selectedBatchIdRef.current) {
          handleSelectBatch(targetBatch);
        } else if (selectedBatchIdRef.current) {
          await fetchLocationsForBatch(selectedBatchIdRef.current, true);
        }
        window.dispatchEvent(new CustomEvent('ahtri_data_updated', { detail: { type: 'LOCATION_UPDATED' } }));
        window.dispatchEvent(new CustomEvent('ahtri_batch_updated'));
        window.dispatchEvent(new CustomEvent('ahtri_tp_updated'));
      } catch {}
      return;
    }

    // New location creation
    const created: DoctorItem = {
      id: `loc-${Date.now().toString().slice(-4)}`,
      name: locData.name,
      clinic: locData.clinic,
      qualification: 'Registered Point of Care',
      specialization: locData.category,
      class: 'A',
      potential_score: 90,
      phone: locData.phone || 'N/A',
      address: locData.address,
      latitude: locData.latitude,
      longitude: locData.longitude,
      category: locData.category,
      batch_id: locData.batch_id,
      batch_code: locData.batch_code,
      batch_name: locData.batch_name,
      created_by_role: 'ADMIN',
      created_by_name: 'System Admin (Owner)',
      area_name: locData.address.includes('Kotma') ? 'Kotma District' : locData.address.includes('Ambikapur') ? 'Ambikapur District' : 'Shahdol District',
      visit_count: 0,
    };

    const nextLocations = [created, ...locations];
    setLocations(nextLocations);
    setSelectedLocation(created);
    mapInstanceRef.current?.setView([created.latitude, created.longitude], 15);

    try {
      const res = await fetch(`${apiUrl}/locations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          name: locData.clinic || locData.name,
          doctor_name: locData.name,
          category: locData.category,
          address: locData.address,
          latitude: locData.latitude,
          longitude: locData.longitude,
          phone: locData.phone,
          batch_id: locData.batch_id,
          batch_code: locData.batch_code,
          batch_name: locData.batch_name,
          mr_name: 'System Admin (Owner)',
        }),
      });
      const savedLoc = res.ok ? await res.json().catch(() => null) : null;
      const targetBatch = savedLoc?.batch_id || locData.batch_id || 'UNASSIGNED';

      await loadBatchesAndSummary(true);
      if (selectedBatchIdRef.current && selectedBatchIdRef.current !== 'ALL' && targetBatch !== selectedBatchIdRef.current) {
        handleSelectBatch(targetBatch);
      } else if (selectedBatchIdRef.current) {
        await fetchLocationsForBatch(selectedBatchIdRef.current, true);
      }
      window.dispatchEvent(new CustomEvent('ahtri_data_updated', { detail: { type: 'LOCATION_CREATED' } }));
      window.dispatchEvent(new CustomEvent('ahtri_batch_updated'));
      window.dispatchEvent(new CustomEvent('ahtri_tp_updated'));
    } catch {
      // Local state already updated
    }
  };

  return (
    <div className="saved-locations-view-root">
      {/* Top Banner Toolbar */}
      <div
        style={{
          background: '#FFFFFF',
          borderBottom: '1px solid #E2E8F0',
          padding: '14px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          flexShrink: 0,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '18px', fontWeight: '700', color: '#0F172A' }}>
            Live Map & Saved Territory Locations
          </h1>
          <p style={{ margin: 0, fontSize: '12px', color: '#64748B' }}>
            Mark and manage doctor clinics, hospitals, and pharmacies on the territory map.
          </p>
        </div>

        <button
          onClick={() => {
            setEditingLocation(null);
            setIsPickerOpen(true);
          }}
          style={{
            padding: '9px 16px',
            background: '#0F8B5A',
            color: '#FFFFFF',
            borderRadius: '6px',
            border: 'none',
            fontWeight: '600',
            fontSize: '13px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            boxShadow: '0 2px 6px rgba(15, 139, 90, 0.25)',
          }}
        >
          <Plus size={16} /> Mark New Location on Map
        </button>
      </div>

      {/* Route Batch Lazy-Load Selector Bar */}
      <div
        style={{
          background: '#FFFFFF',
          borderBottom: '1px solid #E2E8F0',
          padding: '10px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: '1 1 280px' }}>
            <label
              htmlFor="saved-locations-batch-select"
              style={{
                fontSize: '11.5px',
                fontWeight: 800,
                color: '#1A3C6E',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                whiteSpace: 'nowrap',
              }}
            >
              <Layers size={14} color="#0F8B5A" />
              Select Route Batch:
            </label>
            <select
              id="saved-locations-batch-select"
              value={selectedBatchId || ''}
              onChange={(e) => handleSelectBatch(e.target.value)}
              disabled={isLoadingBatches}
              style={{
                minWidth: '220px',
                maxWidth: '360px',
                flex: '1 1 220px',
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1.5px solid #CBD5E1',
                background: '#F8FAFC',
                fontSize: '12.5px',
                fontWeight: 700,
                color: '#0F172A',
                cursor: 'pointer',
              }}
            >
              {batchSummaries.map((b) => (
                <option key={b.id} value={b.id}>
                  [{b.batch_code}] {b.name} ({b.count})
                </option>
              ))}
              <option value="UNASSIGNED">Unassigned ({unassignedCount})</option>
              <option value="ALL">All Locations ({totalLocationsCount}) — Heavy Fallback</option>
            </select>
          </div>

          <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B', display: 'flex', alignItems: 'center', gap: '6px' }}>
            {isLoadingLocations ? (
              <span style={{ color: '#0369A1', fontWeight: 700 }}>Loading batch locations...</span>
            ) : (
              <span>
                Loaded <strong>{locations.length}</strong> location{locations.length === 1 ? '' : 's'} for{' '}
                <strong>
                  {selectedBatchId === 'ALL'
                    ? 'All Locations'
                    : selectedBatchId === 'UNASSIGNED'
                    ? 'Unassigned'
                    : batchSummaries.find((b) => b.id === selectedBatchId)?.name || 'Selected Batch'}
                </strong>
              </span>
            )}
          </div>
        </div>

        {/* Clickable Batch Pills */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflowX: 'auto', paddingBottom: '2px' }}>
          {batchSummaries.map((b) => {
            const active = selectedBatchId === b.id;
            return (
              <button
                key={`pill-${b.id}`}
                type="button"
                onClick={() => handleSelectBatch(b.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  borderRadius: '8px',
                  border: active ? '2px solid #0F8B5A' : '1px solid #CBD5E1',
                  background: active ? '#F0FDF4' : '#FFFFFF',
                  color: active ? '#065F46' : '#334155',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                <span
                  style={{
                    background: active ? '#0F8B5A' : '#E2E8F0',
                    color: active ? '#FFFFFF' : '#334155',
                    padding: '1px 6px',
                    borderRadius: '4px',
                    fontSize: '10px',
                    fontWeight: 800,
                  }}
                >
                  {b.batch_code}
                </span>
                <span>{b.name}</span>
                <span
                  style={{
                    background: active ? '#DCFCE7' : '#F1F5F9',
                    color: active ? '#15803D' : '#64748B',
                    padding: '1px 6px',
                    borderRadius: '10px',
                    fontSize: '10.5px',
                    fontWeight: 800,
                  }}
                >
                  {b.count}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => handleSelectBatch('UNASSIGNED')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 10px',
              borderRadius: '8px',
              border: selectedBatchId === 'UNASSIGNED' ? '2px solid #D97706' : '1px solid #CBD5E1',
              background: selectedBatchId === 'UNASSIGNED' ? '#FEF3C7' : '#FFFFFF',
              color: selectedBatchId === 'UNASSIGNED' ? '#92400E' : '#475569',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            <span>Unassigned</span>
            <span
              style={{
                background: selectedBatchId === 'UNASSIGNED' ? '#F59E0B' : '#F1F5F9',
                color: selectedBatchId === 'UNASSIGNED' ? '#FFFFFF' : '#64748B',
                padding: '1px 6px',
                borderRadius: '10px',
                fontSize: '10.5px',
                fontWeight: 800,
              }}
            >
              {unassignedCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectBatch('ALL')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 10px',
              borderRadius: '8px',
              border: selectedBatchId === 'ALL' ? '2px solid #1A3C6E' : '1px dashed #94A3B8',
              background: selectedBatchId === 'ALL' ? '#EFF6FF' : '#F8FAFC',
              color: selectedBatchId === 'ALL' ? '#1A3C6E' : '#64748B',
              fontSize: '11px',
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
            title="Fallback: loads all punched locations across every batch"
          >
            <span>All Locations</span>
            <span
              style={{
                background: selectedBatchId === 'ALL' ? '#1A3C6E' : '#E2E8F0',
                color: selectedBatchId === 'ALL' ? '#FFFFFF' : '#475569',
                padding: '1px 6px',
                borderRadius: '10px',
                fontSize: '10px',
                fontWeight: 800,
              }}
            >
              {totalLocationsCount}
            </span>
          </button>
        </div>
      </div>

      {/* Territory Zone Selector Chips Bar */}
      <div
        style={{
          background: '#F8FAFC',
          borderBottom: '1px solid #E2E8F0',
          padding: '8px 20px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          overflowX: 'auto',
          flexShrink: 0,
        }}
      >
        <div style={{ fontSize: '11px', fontWeight: '800', color: '#64748B', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <Compass size={14} color="#1A3C6E" /> OPERATIONAL ZONE:
        </div>

        {/* All Zones */}
        <button
          type="button"
          onClick={() => handleSelectZone('all')}
          style={{
            padding: '5px 12px',
            borderRadius: '16px',
            border: selectedZoneId === 'all' ? '2px solid #1A3C6E' : '1px solid #CBD5E1',
            background: selectedZoneId === 'all' ? '#EFF6FF' : '#FFFFFF',
            color: selectedZoneId === 'all' ? '#1A3C6E' : '#475569',
            fontSize: '11.5px',
            fontWeight: '700',
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          All Territories ({locations.length})
        </button>

        {/* Zone chips */}
        {zones.map((zone) => {
          const isSelected = selectedZoneId === zone.id;
          const count = getLocationsInZone(zone).length;

          return (
            <button
              key={zone.id}
              type="button"
              onClick={() => handleSelectZone(zone.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 12px',
                borderRadius: '16px',
                border: isSelected ? `2px solid ${zone.color}` : '1px solid #CBD5E1',
                background: isSelected ? `${zone.color}15` : '#FFFFFF',
                color: isSelected ? zone.color : '#334155',
                fontSize: '11.5px',
                fontWeight: '700',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: zone.color }} />
              <span>{zone.name}</span>
              <span
                style={{
                  background: isSelected ? zone.color : '#F1F5F9',
                  color: isSelected ? '#FFFFFF' : '#64748B',
                  padding: '1px 6px',
                  borderRadius: '10px',
                  fontSize: '10px',
                  fontWeight: '800',
                }}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Zone Details & Covered Sub-Areas Bar */}
      <div
        style={{
          background: '#F0F9FF',
          borderBottom: '1px solid #BAE6FD',
          padding: '8px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <span style={{ fontSize: '12px', fontWeight: '800', color: '#0369A1', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span>📍</span>
            <span>
              {activeZone ? `${activeZone.name} (${activeZone.radiusKm} km radius)` : `All Territory Zones (${zones.length} Zones Active)`}
            </span>
          </span>

          {activeZone?.assignedMr && (
            <span style={{ fontSize: '11px', background: '#FFFFFF', padding: '2px 8px', borderRadius: '12px', border: '1px solid #BAE6FD', color: '#0284C7', fontWeight: '600' }}>
              👤 Assigned: {activeZone.assignedMr}
            </span>
          )}

          <span style={{ fontSize: '11px', color: '#64748B', fontWeight: '600' }}>
            • {filteredLocations.length} points plotted
          </span>

          {activeZone && activeZone.subAreas && activeZone.subAreas.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px', marginLeft: '6px' }}>
              <span style={{ fontSize: '10.5px', fontWeight: '700', color: '#0369A1' }}>
                Covered Cities & Areas:
              </span>
              {activeZone.subAreas.slice(0, 8).map((area, aIdx) => (
                <span
                  key={aIdx}
                  style={{
                    fontSize: '10px',
                    background: '#FFFFFF',
                    color: '#0369A1',
                    padding: '1px 6px',
                    borderRadius: '4px',
                    fontWeight: '600',
                    border: '1px solid #BAE6FD',
                  }}
                >
                  {area}
                </span>
              ))}
              {activeZone.subAreas.length > 8 && (
                <span style={{ fontSize: '10px', color: '#64748B', fontWeight: '700' }}>
                  +{activeZone.subAreas.length - 8} more
                </span>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            const listEl = document.querySelector('.saved-locations-list-col');
            if (listEl) {
              listEl.scrollIntoView({ behavior: 'smooth' });
            }
          }}
          style={{
            background: '#1A3C6E',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: '5px',
            padding: '4px 10px',
            fontSize: '11px',
            fontWeight: '700',
            cursor: 'pointer',
            boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
          }}
        >
          View Saved Directory List
        </button>
      </div>

      {/* Main Split Layout: Filter/List on Left, Live Leaflet Map on Right */}
      <div className="saved-locations-split">
        {/* Left Side: Directory List */}
        <div className="saved-locations-list-col">
          {/* Search & Category Filter */}
          <div style={{ padding: '14px', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', flexShrink: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                background: '#FFFFFF',
                borderRadius: '6px',
                border: '1px solid #CBD5E1',
                padding: '0 10px',
                marginBottom: '10px',
              }}
            >
              <Search size={16} color="#64748B" />
              <input
                type="text"
                placeholder="Search saved clinic or doctor..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  border: 'none',
                  outline: 'none',
                  padding: '8px 10px',
                  fontSize: '12px',
                  width: '100%',
                }}
              />
            </div>

            {/* Filter Pills */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', paddingBottom: '2px' }}>
              {[
                { id: 'ALL', label: 'All' },
                { id: 'CLINIC', label: 'Clinics' },
                { id: 'HOSPITAL', label: 'Hospitals' },
                { id: 'PHARMACY', label: 'Pharmacies' },
                { id: 'STOCKAGE', label: '📦 Stockage' },
              ].map((pill) => (
                <button
                  key={pill.id}
                  onClick={() => {
                    setSelectedCategory(pill.id);
                    const matching = locations.filter(
                      (l) => pill.id === 'ALL' || l.category === pill.id
                    );
                    if (matching.length > 0 && mapInstanceRef.current) {
                      if (matching.length === 1) {
                        mapInstanceRef.current.flyTo(
                          [matching[0].latitude, matching[0].longitude],
                          16,
                          { duration: 0.8 }
                        );
                      } else {
                        const bounds = L.latLngBounds(
                          matching.map((l) => [l.latitude, l.longitude])
                        );
                        mapInstanceRef.current.fitBounds(bounds, {
                          padding: [50, 50],
                          maxZoom: 16,
                        });
                      }
                    }
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '14px',
                    border: 'none',
                    fontSize: '11px',
                    fontWeight: selectedCategory === pill.id ? '700' : '500',
                    background: selectedCategory === pill.id ? '#1A3C6E' : '#E2E8F0',
                    color: selectedCategory === pill.id ? '#FFFFFF' : '#475569',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {/* List Cards */}
          <div className="saved-locations-cards-scroll">
            {isLoadingLocations && locations.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 10px', color: '#64748B', fontSize: '13px' }}>
                Loading locations for selected batch...
              </div>
            ) : filteredLocations.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px 10px', color: '#64748B', fontSize: '13px' }}>
                {locations.length === 0
                  ? 'No locations found in this route batch.'
                  : 'No locations match your search.'}
              </div>
            ) : (
              filteredLocations.map((loc) => {
                const isSelected = selectedLocation?.id === loc.id;
                const isUnread = isLocationUnread(loc);

                return (
                  <div
                    key={loc.id}
                    onClick={() => handleSelectLocation(loc)}
                    className={isUnread ? 'location-unread-card' : ''}
                    style={{
                      padding: '12px',
                      borderRadius: '8px',
                      border: isSelected
                        ? '2px solid #0F8B5A'
                        : isUnread
                        ? '1px solid #10B981'
                        : '1px solid #E2E8F0',
                      background: isSelected ? '#F0FDF4' : isUnread ? '#F0FDF4' : '#FFFFFF',
                      marginBottom: '10px',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease',
                      boxShadow: isUnread ? '0 2px 8px rgba(16, 185, 129, 0.18)' : 'none',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: '13px',
                            fontWeight: '700',
                            color: '#0F172A',
                          }}
                        >
                          {loc.name}
                        </span>
                        {isUnread && (
                          <span className="whatsapp-new-pill">
                            <span className="whatsapp-new-dot" />
                            NEW
                          </span>
                        )}
                      </div>
                      <span
                        style={{
                          fontSize: '10px',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          fontWeight: '700',
                          background:
                            loc.category === 'HOSPITAL'
                              ? '#FEE2E2'
                              : loc.category === 'PHARMACY'
                              ? '#DBEAFE'
                              : '#DCFCE7',
                          color:
                            loc.category === 'HOSPITAL'
                              ? '#991B1B'
                              : loc.category === 'PHARMACY'
                              ? '#1E40AF'
                              : '#166534',
                        }}
                      >
                        {loc.category === 'PHARMACY' ? 'CHEMIST' : (loc.category || 'CLINIC')}
                      </span>
                    </div>

                    <div style={{ fontSize: '11px', color: '#475569', marginTop: '2px' }}>
                      {loc.clinic}
                    </div>

                    <div style={{ fontSize: '11px', color: '#64748B', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <MapPin size={12} color="#0F8B5A" />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {loc.address || `${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)}`}
                      </span>
                    </div>

                    {loc.batch_name ? (
                      <div style={{ fontSize: '10px', color: '#0D9488', marginTop: '4px', fontWeight: '600' }}>
                        🛣️ [{loc.batch_code || 'Batch'}] {loc.batch_name}
                      </div>
                    ) : null}

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', paddingTop: '6px', borderTop: '1px solid #F1F5F9' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                          <span style={{ fontSize: '11px', color: loc.created_by_role === 'MR' ? '#0F8B5A' : '#1A3C6E', fontWeight: '700' }}>
                            Marked by: {loc.created_by_name || (loc.created_by_role === 'MR' ? 'Field MR' : 'System Admin')}
                          </span>
                          <span style={{ fontSize: '10px', color: '#94A3B8' }}>
                            {loc.created_by_role === 'MR' ? 'Field MR Discovery' : 'Owner Defined'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '5px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          title="Edit Location Details"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEditLocation(loc);
                          }}
                          style={{
                            padding: '3px 7px',
                            background: '#F1F5F9',
                            color: '#1E293B',
                            borderRadius: '4px',
                            border: '1px solid #CBD5E1',
                            fontSize: '11px',
                            fontWeight: '600',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '3px',
                          }}
                        >
                          <Pencil size={11} color="#2563EB" /> Edit
                        </button>
                        <button
                          type="button"
                          title="Delete Location"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteLocation(loc.id, loc.clinic || loc.name);
                          }}
                          style={{
                            padding: '3px 7px',
                            background: '#FEF2F2',
                            color: '#DC2626',
                            borderRadius: '4px',
                            border: '1px solid #FECACA',
                            fontSize: '11px',
                            fontWeight: '600',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '3px',
                          }}
                        >
                          <Trash2 size={11} color="#DC2626" /> Delete
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Side: Leaflet Interactive Map */}
        <div className="saved-locations-map-col">
          <div ref={mapContainerRef} className="saved-locations-map-canvas" />

          {/* Top Floating Controls Bar */}
          <div
            style={{
              position: 'absolute',
              top: 10,
              left: 10,
              right: 10,
              zIndex: 400,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              pointerEvents: 'none',
            }}
          >
            {/* Left Controls: Street vs Satellite & Touch Scroll Unlock */}
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', pointerEvents: 'auto' }}>
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: '6px',
                  border: '1px solid #CBD5E1',
                  padding: '2px',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
                  display: 'flex',
                }}
              >
                <button
                  onClick={() => setMapMode('street')}
                  style={{
                    padding: '4px 8px',
                    border: 'none',
                    borderRadius: '4px',
                    fontSize: '11px',
                    fontWeight: '700',
                    cursor: 'pointer',
                    background: mapMode === 'street' ? '#1A3C6E' : 'transparent',
                    color: mapMode === 'street' ? '#FFFFFF' : '#475569',
                  }}
                >
                  Street
                </button>
                <button
                  onClick={() => setMapMode('satellite')}
                  style={{
                    padding: '4px 8px',
                    border: 'none',
                    borderRadius: '4px',
                    fontSize: '11px',
                    fontWeight: '700',
                    cursor: 'pointer',
                    background: mapMode === 'satellite' ? '#1A3C6E' : 'transparent',
                    color: mapMode === 'satellite' ? '#FFFFFF' : '#475569',
                  }}
                >
                  Satellite
                </button>
              </div>

              {/* Mobile Touch Pan Lock / Unlock Button (Prevents page freeze) */}
              <button
                type="button"
                onClick={toggleMapInteraction}
                style={{
                  background: isMapInteracting ? '#0F8B5A' : '#FFFFFF',
                  color: isMapInteracting ? '#FFFFFF' : '#334155',
                  border: '1px solid #CBD5E1',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  fontSize: '11px',
                  fontWeight: '700',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
                title="Toggle whether map dragging captures your touch or lets you scroll the page"
              >
                <span>{isMapInteracting ? '🔓 Pan On' : '🔒 Pan Map'}</span>
              </button>
            </div>

            {/* Right Controls: Collapsible Points of Care Chip & Popover */}
            <div style={{ position: 'relative', pointerEvents: 'auto' }}>
              <button
                type="button"
                onClick={() => setIsLegendOpen(!isLegendOpen)}
                style={{
                  background: '#FFFFFF',
                  borderRadius: '6px',
                  border: '1px solid #CBD5E1',
                  padding: '5px 9px',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '11px',
                  fontWeight: '700',
                  color: '#1E293B',
                  cursor: 'pointer',
                }}
              >
                <span>📍 {filteredLocations.length} Points</span>
                <span style={{ fontSize: '10px' }}>{isLegendOpen ? '▲' : '▼'}</span>
              </button>

              {/* Collapsible Dropdown Legend */}
              {isLegendOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: '32px',
                    right: 0,
                    background: '#FFFFFF',
                    borderRadius: '8px',
                    padding: '10px 14px',
                    boxShadow: '0 4px 14px rgba(0,0,0,0.2)',
                    border: '1px solid #E2E8F0',
                    fontSize: '11.5px',
                    minWidth: '200px',
                    zIndex: 500,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <span style={{ fontWeight: '800', color: '#0F172A' }}>Points of Care</span>
                    <button
                      onClick={() => setIsLegendOpen(false)}
                      style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94A3B8', fontSize: '13px' }}
                    >
                      ✕
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', color: '#475569' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#0F8B5A' }} />
                      <span>Clinics (Green)</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#DC2626' }} />
                      <span>Hospitals (Red)</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#D97706' }} />
                      <span>Pharmacies (Orange)</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Map Location Picker Modal */}
      <MapLocationPickerModal
        isOpen={isPickerOpen}
        editingLocation={editingLocation}
        initialLat={editingLocation ? Number(editingLocation.latitude) : activeZone ? activeZone.latitude : 23.2035}
        initialLng={editingLocation ? Number(editingLocation.longitude) : activeZone ? activeZone.longitude : 81.9669}
        routeBatches={routeBatches}
        onClose={() => {
          setIsPickerOpen(false);
          setEditingLocation(null);
        }}
        onSaveLocation={handleSaveLocation}
        onAssignTaskHere={(loc) => {
          handleSaveLocation(loc);
          onAssignTaskToLocation?.(loc);
        }}
      />
    </div>
  );
};
