import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
} from 'react-native';
import { ApiConfig } from '../services/apiConfig';
import { formatDateDDMMYYYY, toApiDateYYYYMMDD } from '../utils/dateFormatter';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MobileScreenHeader } from '../components/MobileScreenHeader';

interface MonthlyTpScreenProps {
  currentUserId?: string;
  currentUserName?: string;
  currentUserHqId?: string;
  currentUserHqName?: string;
  onBack?: () => void;
}

export interface RouteBatchSuggestion {
  id: string;
  batch_code: string;
  name: string;
  route: string;
  route_stops: string[];
  distance_km: number;
  one_way_distance_km?: number;
  round_trip_distance_km?: number;
  is_round_trip?: boolean;
  reimbursement_rate?: number;
  reimbursement_amount?: number;
  hq_id?: string;
  hq_name?: string;
  mr_id?: string;
  mr_name?: string;
  territory_name?: string;
  is_exact_match?: boolean;
  status?: string;
  notes?: string;
  location_ids?: string[];
  locations?: Array<{
    id: string;
    name: string;
    clinic?: string;
    doctor_name?: string;
    category?: string;
    address?: string;
    latitude?: number;
    longitude?: number;
  }>;
}

interface WorkingTpItem {
  id: string;
  date: string;
  hq_id: string;
  hq_name: string;
  planned_area: string;
  work_type: string;
  planned_kol_drs: string;
  planned_activity: string;
  route_batch_id?: string;
  route_batch_code?: string;
  route_batch_name?: string;
  route?: string;
  route_stops?: string[];
  location_ids?: string[];
  selected_locations?: any[];
  distance_km?: number;
  one_way_distance_km?: number;
  round_trip_distance_km?: number;
  is_round_trip?: boolean;
  reimbursement_rate?: number;
  reimbursement_amount?: number;
  reimbursement_status?: string;
  calculation_basis?: string;
}

const WORK_TYPES = [
  'Doctor Visit',
  'Order Collection',
  'Stockage',
  'Follow-up',
  'Transit',
  'Induction / Camp',
  'Stockist Detailing',
  'Other',
];

const DEFAULT_HQS = [
  { id: 'hq-shahdol', name: 'Shahdol', state: 'Madhya Pradesh' },
  { id: 'hq-ambikapur', name: 'Ambikapur', state: 'Chhattisgarh' },
  { id: 'hq-bilaspur', name: 'Bilaspur', state: 'Chhattisgarh' },
  { id: 'hq-kotma', name: 'Kotma', state: 'Madhya Pradesh' },
  { id: 'hq-jaisinghnagar', name: 'Jaisinghnagar', state: 'Madhya Pradesh' },
  { id: 'hq-burhar', name: 'Burhar', state: 'Madhya Pradesh' },
];

const STATIC_PRESET_BATCHES: Array<{
  id: string;
  batch_code: string;
  name: string;
  route_stops: string[];
  distance_km: number;
  reimbursement_rate: number;
  hq_id: string;
  mr_id: string;
}> = [
  
  { id: 'rb-kot-01', batch_code: 'KOT-B01', name: 'Kotma → Marwahi → Dhanikundi', route_stops: ['Kotma', 'Marwahi', 'Dhanikundi'], distance_km: 85, reimbursement_rate: 2.25, hq_id: 'hq-kotma', mr_id: 'usr-mr-01' },
  { id: 'rb-kot-02', batch_code: 'KOT-B02', name: 'Kotma → Kelhari → Janakpur', route_stops: ['Kotma', 'Kelhari', 'Janakpur'], distance_km: 95, reimbursement_rate: 2.25, hq_id: 'hq-kotma', mr_id: 'usr-mr-01' },
  { id: 'rb-kot-03', batch_code: 'KOT-B03', name: 'Kotma → Keswahi → Girva → Khamhidol', route_stops: ['Kotma', 'Keswahi', 'Girva', 'Khamhidol'], distance_km: 110, reimbursement_rate: 2.25, hq_id: 'hq-kotma', mr_id: 'usr-mr-01' },
  { id: 'rb-kot-04', batch_code: 'KOT-B04', name: 'Kotma → Jaithari → Rajendragram', route_stops: ['Kotma', 'Jaithari', 'Rajendragram'], distance_km: 70, reimbursement_rate: 2.25, hq_id: 'hq-kotma', mr_id: 'usr-mr-01' },
  { id: 'rb-kot-05', batch_code: 'KOT-B05', name: 'Kotma → Anuppur', route_stops: ['Kotma', 'Anuppur'], distance_km: 45, reimbursement_rate: 2.25, hq_id: 'hq-kotma', mr_id: 'usr-mr-01' },
  { id: 'rb-kot-06', batch_code: 'KOT-B06', name: 'Kotma → Manendragarh', route_stops: ['Kotma', 'Manendragarh'], distance_km: 65, reimbursement_rate: 2.25, hq_id: 'hq-kotma', mr_id: 'usr-mr-01' },
  { id: 'rb-kot-07', batch_code: 'KOT-B07', name: 'Kotma → Chirmiri', route_stops: ['Kotma', 'Chirmiri'], distance_km: 80, reimbursement_rate: 2.25, hq_id: 'hq-kotma', mr_id: 'usr-mr-01' },
  { id: 'rb-kot-08', batch_code: 'KOT-B08', name: 'Kotma → Baikunthpur', route_stops: ['Kotma', 'Baikunthpur'], distance_km: 90, reimbursement_rate: 2.25, hq_id: 'hq-kotma', mr_id: 'usr-mr-01' },
  { id: 'rb-kot-09', batch_code: 'KOT-B09', name: 'Kotma → Gaurela', route_stops: ['Kotma', 'Gaurela'], distance_km: 95, reimbursement_rate: 2.25, hq_id: 'hq-kotma', mr_id: 'usr-mr-01' },

  
  { id: 'rb-sha-01', batch_code: 'SHD-B01', name: 'Shahdol → Budhar → Dhanpuri → OPM', route_stops: ['Shahdol', 'Budhar', 'Dhanpuri', 'OPM'], distance_km: 55, reimbursement_rate: 2.25, hq_id: 'hq-shahdol', mr_id: 'usr-mr-02' },
  { id: 'rb-sha-02', batch_code: 'SHD-B02', name: 'Shahdol → Pali → Navrozabad', route_stops: ['Shahdol', 'Pali', 'Navrozabad'], distance_km: 75, reimbursement_rate: 2.25, hq_id: 'hq-shahdol', mr_id: 'usr-mr-02' },
  { id: 'rb-sha-03', batch_code: 'SHD-B03', name: 'Shahdol → Gohparu → Jaisinghnagar', route_stops: ['Shahdol', 'Gohparu', 'Jaisinghnagar'], distance_km: 120, reimbursement_rate: 2.25, hq_id: 'hq-shahdol', mr_id: 'usr-mr-02' },
  { id: 'rb-sha-04', batch_code: 'SHD-B04', name: 'Shahdol → Jaitpur', route_stops: ['Shahdol', 'Jaitpur'], distance_km: 80, reimbursement_rate: 2.25, hq_id: 'hq-shahdol', mr_id: 'usr-mr-02' },
  { id: 'rb-sha-05', batch_code: 'SHD-B05', name: 'Shahdol → Manpur', route_stops: ['Shahdol', 'Manpur'], distance_km: 110, reimbursement_rate: 2.25, hq_id: 'hq-shahdol', mr_id: 'usr-mr-02' },

  
  { id: 'rb-amb-01', batch_code: 'AMB-B01', name: 'Ambikapur → Laknapur → Udaypur → Kedma', route_stops: ['Ambikapur', 'Laknapur', 'Udaypur', 'Kedma'], distance_km: 90, reimbursement_rate: 2.25, hq_id: 'hq-ambikapur', mr_id: 'usr-mr-03' },
  { id: 'rb-amb-02', batch_code: 'AMB-B02', name: 'Ambikapur → Batuli → Sitapur → Patthalgawn', route_stops: ['Ambikapur', 'Batuli', 'Sitapur', 'Patthalgawn'], distance_km: 130, reimbursement_rate: 2.25, hq_id: 'hq-ambikapur', mr_id: 'usr-mr-03' },
  { id: 'rb-amb-03', batch_code: 'AMB-B03', name: 'Ambikapur → Silpili → Vishrampur → Surajpur → Devnagar → Shreenagar', route_stops: ['Ambikapur', 'Silpili', 'Vishrampur', 'Surajpur', 'Devnagar', 'Shreenagar'], distance_km: 115, reimbursement_rate: 2.25, hq_id: 'hq-ambikapur', mr_id: 'usr-mr-03' },
  { id: 'rb-amb-04', batch_code: 'AMB-B04', name: 'Ambikapur → Pratapur → Siluta → Vadrafnagar', route_stops: ['Ambikapur', 'Pratapur', 'Siluta', 'Vadrafnagar'], distance_km: 140, reimbursement_rate: 2.25, hq_id: 'hq-ambikapur', mr_id: 'usr-mr-03' },
  { id: 'rb-amb-05', batch_code: 'AMB-B05', name: 'Ambikapur → Latori → Krwan → Datima → Batra → Bhatgawn', route_stops: ['Ambikapur', 'Latori', 'Krwan', 'Datima', 'Batra', 'Bhatgawn'], distance_km: 125, reimbursement_rate: 2.25, hq_id: 'hq-ambikapur', mr_id: 'usr-mr-03' },
];

const DEFAULT_HQ_AREAS_MAP: Record<string, string[]> = {
  'hq-shahdol': [
    'Jaisinghnagar',
    'Gohparu',
    'Budhar',
    'Dhanpuri',
    'OPM',
    'Pali',
    'Navrozabad',
    'Jaitpur',
    'Manpur',
    'Beohari',
    'Sohagpur',
    'Singhpur',
    'Shahdol Central',
  ],
  'hq-ambikapur': [
    'Laknapur',
    'Udaypur',
    'Kedma',
    'Batuli',
    'Sitapur',
    'Patthalgawn',
    'Silpili',
    'Vishrampur',
    'Surajpur',
    'Devnagar',
    'Shreenagar',
    'Pratapur',
    'Siluta',
    'Vadrafnagar',
    'Latori',
    'Krwan',
    'Datima',
    'Batra',
    'Bhatgawn',
    'Ambikapur Central',
  ],
  'hq-bilaspur': [
    'Kota',
    'Takhatpur',
    'Masturi',
    'Bilha',
    'Ratanpur',
    'Bodri',
    'Sakri',
    'Bilaspur City',
  ],
  'hq-kotma': [
    'Marwahi',
    'Dhanikundi',
    'Kelhari',
    'Janakpur',
    'Keswahi',
    'Girva',
    'Khamhidol',
    'Jaithari',
    'Rajendragram',
    'Anuppur',
    'Manendragarh',
    'Chirmiri',
    'Baikunthpur',
    'Gaurela',
    'Kotma Town',
    'Bijuri',
  ],
  'hq-jaisinghnagar': [
    'Jaisinghnagar Town',
    'Amdih',
    'Janakpur Road',
  ],
  'hq-burhar': [
    'Burhar Town',
    'Dhanpuri',
    'Amlai',
    'Bakaho',
  ],
};

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DAY_NAMES = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const parseSafeTpEntries = (entries: any): any[] => {
  if (Array.isArray(entries)) return entries;
  if (typeof entries === 'string') {
    try {
      const parsed = JSON.parse(entries);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return [];
};

const normalizePlanStatus = (rawStatus?: string): 'Approved' | 'Rejected' | 'Submitted' => {
  if (!rawStatus) return 'Submitted';
  const s = String(rawStatus).toUpperCase().trim();
  if (s === 'APPROVED' || s === 'APPROVE') return 'Approved';
  if (s === 'REJECTED' || s === 'REJECT') return 'Rejected';
  return 'Submitted';
};

const normalizeTourPlans = (plans: any[]): any[] => {
  if (!Array.isArray(plans)) return [];
  return plans.map((p) => {
    if (!p) return p;
    return {
      ...p,
      status: normalizePlanStatus(p.status),
      entries: parseSafeTpEntries(p.entries),
    };
  });
};

export const MonthlyTpScreen: React.FC<MonthlyTpScreenProps> = ({
  currentUserId = 'usr-mr-02',
  currentUserName = 'Aman Rathore',
  currentUserHqId,
  currentUserHqName,
  onBack,
}) => {
  
  const initialHqId = (() => {
    if (currentUserHqId) {
      const lower = currentUserHqId.toLowerCase();
      if (lower.includes('kot')) return 'hq-kotma';
      if (lower.includes('amb')) return 'hq-ambikapur';
      if (lower.includes('sha')) return 'hq-shahdol';
      return currentUserHqId;
    }
    const nameLower = (currentUserName || '').toLowerCase();
    if (nameLower.includes('amar')) return 'hq-kotma';
    if (nameLower.includes('ashish')) return 'hq-ambikapur';
    return 'hq-shahdol';
  })();

  const [hqs, setHqs] = useState<Array<{ id: string; name: string; state?: string }>>(DEFAULT_HQS);
  const [selectedHqId, setSelectedHqId] = useState<string>(initialHqId);
  const [availableAreas, setAvailableAreas] = useState<string[]>(
    DEFAULT_HQ_AREAS_MAP[initialHqId] || DEFAULT_HQ_AREAS_MAP['hq-shahdol'],
  );

  
  const [formDate, setFormDate] = useState<string>(() => {
    const d = new Date();
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${day}-${month}-${d.getFullYear()}`;
  });
  const [selectedArea, setSelectedArea] = useState<string>(
    (DEFAULT_HQ_AREAS_MAP[initialHqId] || DEFAULT_HQ_AREAS_MAP['hq-shahdol'])[0],
  );
  const [selectedWorkType, setSelectedWorkType] = useState<string>('Doctor Visit');
  const [kolDrsName, setKolDrsName] = useState<string>('');
  const [plannedActivity, setPlannedActivity] = useState<string>('');

  
  const [availableBatches, setAvailableBatches] = useState<RouteBatchSuggestion[]>([]);
  const [selectedBatch, setSelectedBatch] = useState<RouteBatchSuggestion | null>(null);
  const [allHqBatches, setAllHqBatches] = useState<RouteBatchSuggestion[]>([]);
  const [isLoadingBatches, setIsLoadingBatches] = useState<boolean>(false);
  const [batchSuggestionNotice, setBatchSuggestionNotice] = useState<string>('');
  const [isAllBatchesModalOpen, setIsAllBatchesModalOpen] = useState<boolean>(false);

  const [mrLocations, setMrLocations] = useState<any[]>([]);
  const [selectedLocationIds, setSelectedLocationIds] = useState<string[]>([]);

  // User tasks for evaluating 100% batch completion for reimbursement
  const [userTasks, setUserTasks] = useState<any[]>([]);

  // Route Change Request Modal State
  const [mrChangeRequests, setMrChangeRequests] = useState<any[]>([]);
  const [isRouteChangeModalOpen, setIsRouteChangeModalOpen] = useState<boolean>(false);
  const [rcTargetPlan, setRcTargetPlan] = useState<any | null>(null);
  const [rcTargetEntry, setRcTargetEntry] = useState<any | null>(null);
  const [rcRequestedBatch, setRcRequestedBatch] = useState<RouteBatchSuggestion | null>(null);
  const [rcRequestedArea, setRcRequestedArea] = useState<string>('');
  const [rcSelectedLocIds, setRcSelectedLocIds] = useState<string[]>([]);
  const [rcReason, setRcReason] = useState<string>('');
  const [isSubmittingRc, setIsSubmittingRc] = useState<boolean>(false);

  
  const [statusNotice, setStatusNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  
  const [isPunching, setIsPunching] = useState<boolean>(false);
  const [workingEntries, setWorkingEntries] = useState<WorkingTpItem[]>([]);
  const [isSubmittingBatch, setIsSubmittingBatch] = useState<boolean>(false);
  const [submittedPlans, setSubmittedPlans] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'CREATE' | 'VIEW_SUBMITTED'>('CREATE');
  const [submittedStatusTab, setSubmittedStatusTab] = useState<'UNAPPROVED' | 'APPROVED'>('UNAPPROVED');
  const [approvedDateFilterMode, setApprovedDateFilterMode] = useState<'ALL' | 'TODAY' | 'UPCOMING' | 'CUSTOM'>('ALL');
  const [approvedCustomDate, setApprovedCustomDate] = useState<string>('');
  const [approvedSortAsc, setApprovedSortAsc] = useState<boolean>(true);

  
  const [editSelectedBatch, setEditSelectedBatch] = useState<RouteBatchSuggestion | null>(null);
  const [editAvailableBatches, setEditAvailableBatches] = useState<RouteBatchSuggestion[]>([]);
  const [editAllBatches, setEditAllBatches] = useState<RouteBatchSuggestion[]>([]);
  const [isLoadingEditBatches, setIsLoadingEditBatches] = useState<boolean>(false);

  
  const [isCalendarOpen, setIsCalendarOpen] = useState<boolean>(false);
  const [calendarYear, setCalendarYear] = useState<number>(() => new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState<number>(() => new Date().getMonth());

  
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);
  const [editingPlan, setEditingPlan] = useState<any | null>(null);
  const [editingEntry, setEditingEntry] = useState<any | null>(null);
  const [editDate, setEditDate] = useState<string>('');
  const [editHqId, setEditHqId] = useState<string>('');
  const [editArea, setEditArea] = useState<string>('');
  const [editWorkType, setEditWorkType] = useState<string>('Doctor Visit');
  const [editDoctor, setEditDoctor] = useState<string>('');
  const [editActivity, setEditActivity] = useState<string>('');
  const [isSavingEdit, setIsSavingEdit] = useState<boolean>(false);

  
  const [pickerModal, setPickerModal] = useState<{
    visible: boolean;
    title: string;
    options: Array<{ label: string; value: string; sublabel?: string }>;
    selectedValue: string;
    onSelect: (value: string) => void;
  }>({
    visible: false,
    title: '',
    options: [],
    selectedValue: '',
    onSelect: () => {},
  });

  const [locPickerModal, setLocPickerModal] = useState<{
    visible: boolean;
    title: string;
    locations: any[];
    searchQuery: string;
    targetMode: 'CREATE' | 'EDIT_RC';
  }>({
    visible: false,
    title: '',
    locations: [],
    searchQuery: '',
    targetMode: 'CREATE',
  });

  const [viewLocTasksModal, setViewLocTasksModal] = useState<{
    visible: boolean;
    date: string;
    destination: string;
    route: string;
    locations: any[];
    isApproved: boolean;
    entry: any;
  }>({
    visible: false,
    date: '',
    destination: '',
    route: '',
    locations: [],
    isApproved: false,
    entry: null,
  });

  const openViewLocationTasksModal = (entry: any, plan: any, locsList: any[]) => {
    setViewLocTasksModal({
      visible: true,
      date: entry.date,
      destination: entry.destination || entry.planned_area || entry.route_batch_name || 'Field Territory',
      route: entry.route || (entry.route_batch_code ? `Circuit [${entry.route_batch_code}]` : 'Direct Travel'),
      locations: locsList && locsList.length > 0 ? locsList : (entry.selected_locations || []),
      isApproved: Boolean(
        ['APPROVED', 'Approved'].includes(plan?.status) ||
        ['APPROVED', 'Approved'].includes(entry.reimbursement_status)
      ),
      entry,
    });
  };

  const openLocationsPicker = (locations: any[], title?: string, mode: 'CREATE' | 'EDIT_RC' = 'CREATE') => {
    setLocPickerModal({
      visible: true,
      title: title || (selectedBatch ? `Locations in [${selectedBatch.batch_code}]` : `Marked Locations in ${selectedArea}`),
      locations,
      searchQuery: '',
      targetMode: mode,
    });
  };

  const openBatchPicker = () => {
    const batchList = availableBatches.length > 0 ? availableBatches : allHqBatches;
    const options = [
      {
        label: '🔘 No Batch (Direct Area Travel)',
        value: 'NONE',
        sublabel: `Travel directly to '${selectedArea}' without assigning a circuit batch`,
      },
      ...batchList.map((b) => ({
        label: `🛣️ ${b.batch_code} • ${b.distance_km} km ${b.is_exact_match ? '★ Recommended' : ''}`,
        value: b.id,
        sublabel: `Route: ${b.route} (🔄 ${(b.distance_km || 0) * 2} km Round-Trip)`,
      })),
    ];

    setPickerModal({
      visible: true,
      title: `Select Route Circuit for '${selectedArea}'`,
      options,
      selectedValue: selectedBatch?.id || 'NONE',
      onSelect: (val) => {
        if (val === 'NONE') {
          setSelectedBatch(null);
        } else {
          const found = allHqBatches.find((b) => b.id === val) || availableBatches.find((b) => b.id === val);
          if (found) {
            setSelectedBatch(found);
            if (!selectedArea.trim()) {
              const termStop =
                found.route_stops && found.route_stops.length > 0
                  ? found.route_stops[found.route_stops.length - 1]
                  : found.name || '';
              if (termStop) setSelectedArea(termStop);
            }
          }
        }
      },
    });
  };

  
  const getMonthKeyFromDate = (dateStr: string): string => {
    try {
      if (/^\d{2}-\d{2}-\d{4}$/.test(dateStr)) {
        const [d, m, y] = dateStr.split('-');
        return `${y}-${m}`;
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        const [y, m, d] = dateStr.split('-');
        return `${y}-${m}`;
      }
    } catch {}
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };

  
  const getStoredAreasForHq = (hqId: string): string[] => {
    try {
      if (typeof window !== 'undefined' && (window as any).localStorage) {
        const savedRaw = (window as any).localStorage.getItem('ahtri_hq_subareas');
        if (savedRaw) {
          const list = JSON.parse(savedRaw);
          if (Array.isArray(list)) {
            const matched = list
              .filter((a: any) => a.hq_id === hqId && a.status !== 'INACTIVE')
              .map((a: any) => a.name);
            if (matched.length > 0) return matched;
          }
        }
      }
    } catch {}
    return DEFAULT_HQ_AREAS_MAP[hqId] || ['Main Market', 'Station Road'];
  };

  
  const loadHqs = async () => {
    let loadedHqs = DEFAULT_HQS;
    try {
      if (typeof window !== 'undefined' && (window as any).localStorage) {
        const savedRaw = (window as any).localStorage.getItem('ahtri_inventory_hqs');
        if (savedRaw) {
          const list = JSON.parse(savedRaw);
          if (Array.isArray(list) && list.length > 0) {
            loadedHqs = list;
            setHqs(list);
          }
        }
      }
    } catch {}

    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();
      const res = await fetch(`${baseUrl}/inventory/hqs`, { headers });
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list) && list.length > 0) {
          setHqs(list);
          loadedHqs = list;
        }
      }
    } catch {}

    
    const matched = loadedHqs.find((h) =>
      (currentUserHqId && (h.id.toLowerCase() === currentUserHqId.toLowerCase() || h.name.toLowerCase() === currentUserHqId.toLowerCase())) ||
      h.id === selectedHqId
    );
    if (matched) {
      setSelectedHqId(matched.id);
    } else if (loadedHqs.length > 0) {
      setSelectedHqId(loadedHqs[0].id);
    }
  };

  useEffect(() => {
    loadHqs();
  }, []);

  
  const matchBatchesLocally = (
    destination: string,
    hqId: string,
    mrId?: string
  ): RouteBatchSuggestion[] => {
    const cleanDest = (destination || '').trim().toLowerCase();
    const cleanHq = (hqId || '').trim().toLowerCase();

    const matchedList = STATIC_PRESET_BATCHES.filter((b) => {
      const matchesHq = cleanHq.includes(b.hq_id.replace('hq-', '')) || b.hq_id === cleanHq;
      const matchesMr = mrId && b.mr_id === mrId;
      return matchesHq || matchesMr;
    });

    if (!cleanDest) return [];

    const results: { batch: (typeof STATIC_PRESET_BATCHES)[0]; score: number }[] = [];

    for (const b of matchedList) {
      const stops = b.route_stops.map((s) => s.toLowerCase());
      const name = b.name.toLowerCase();
      let score = 0;
      if (stops.includes(cleanDest)) {
        score = 100;
      } else if (stops.some((s) => s.includes(cleanDest) || cleanDest.includes(s))) {
        score = 70;
      } else if (name.includes(cleanDest)) {
        score = 50;
      }

      if (score > 0) {
        results.push({ batch: b, score });
      }
    }

    results.sort((a, b) => b.score - a.score || a.batch.distance_km - b.batch.distance_km);

    return results.map(({ batch, score }) => ({
      id: batch.id,
      batch_code: batch.batch_code,
      name: batch.name,
      route: batch.route_stops.join(' → '),
      route_stops: batch.route_stops,
      distance_km: batch.distance_km,
      one_way_distance_km: batch.distance_km,
      round_trip_distance_km: batch.distance_km * 2,
      is_round_trip: true,
      hq_id: batch.hq_id,
      mr_id: batch.mr_id,
      is_exact_match: score >= 90,
    }));
  };

  const getStaticBatchesForHq = (hqId: string, mrId?: string): RouteBatchSuggestion[] => {
    const cleanHq = (hqId || '').trim().toLowerCase();
    return STATIC_PRESET_BATCHES
      .filter((b) => {
        const matchesHq = cleanHq.includes(b.hq_id.replace('hq-', '')) || b.hq_id === cleanHq;
        const matchesMr = mrId && b.mr_id === mrId;
        return matchesHq || matchesMr;
      })
      .map((b) => ({
        id: b.id,
        batch_code: b.batch_code,
        name: b.name,
        route: b.route_stops.join(' → '),
        route_stops: b.route_stops,
        distance_km: b.distance_km,
        one_way_distance_km: b.distance_km,
        round_trip_distance_km: b.distance_km * 2,
        is_round_trip: true,
        hq_id: b.hq_id,
        mr_id: b.mr_id,
        is_exact_match: false,
      }));
  };

  
  const fetchBatchSuggestions = async (destination: string, hqId: string) => {
    if (!destination || !destination.trim()) {
      setAvailableBatches([]);
      setSelectedBatch(null);
      setBatchSuggestionNotice('');
      return;
    }

    setIsLoadingBatches(true);
    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();
      const res = await fetch(
        `${baseUrl}/territories/route-batches/suggest?destination=${encodeURIComponent(destination.trim())}&hq_id=${encodeURIComponent(hqId)}&mr_id=${encodeURIComponent(currentUserId)}`,
        { headers },
      );
      if (res.ok) {
        const data = await res.json();
        setAvailableBatches(data.batches || []);
        // Allow MR to freely choose area without forcing a batch assignment
        setSelectedBatch((current) => (current && (data.batches || []).some((b: any) => b.id === current.id) ? current : null));
        setBatchSuggestionNotice(data.message || '');
        setIsLoadingBatches(false);
        return;
      }
    } catch {}

    
    const localMatches = matchBatchesLocally(destination, hqId, currentUserId);
    setAvailableBatches(localMatches);
    // Keep batch deselected by default on area select so MR can visit area without a batch
    setSelectedBatch((current) => (current && localMatches.some((b: any) => b.id === current.id) ? current : null));
    setBatchSuggestionNotice(
      localMatches.length > 0
        ? `Found ${localMatches.length} matching batch(es) for '${destination}'`
        : `No predefined route batch found containing '${destination}'.`,
    );
    setIsLoadingBatches(false);
  };

  
  const fetchAllHqBatches = async (hqId: string) => {
    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();
      const res = await fetch(
        `${baseUrl}/territories/route-batches/with-locations?hq_id=${encodeURIComponent(hqId)}`,
        { headers },
      );
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list)) {
          const mapped = list.map((b: any) => ({
            id: b.id,
            batch_code: b.batch_code,
            name: b.name,
            route: b.route_stops && b.route_stops.length > 0 ? b.route_stops.join(' → ') : b.name,
            route_stops: b.route_stops || b.areas || [],
            distance_km: b.distance_km || 0,
            one_way_distance_km: b.distance_km || 0,
            round_trip_distance_km: (b.distance_km || 0) * 2,
            is_round_trip: true,
            hq_id: b.hq_id,
            hq_name: b.hq_name,
            location_ids: b.location_ids || [],
            locations: b.locations || [],
            reimbursement_rate: b.standard_reimbursement_rate ?? b.reimbursement_rate ?? 2.25,
            reimbursement_amount: (b.distance_km || 0) * 2 * (b.standard_reimbursement_rate ?? b.reimbursement_rate ?? 2.25),
            status: b.status,
            notes: b.notes,
          }));
          setAllHqBatches(mapped);
          return;
        }
      }
    } catch {}

    const fallback = getStaticBatchesForHq(hqId, currentUserId);
    setAllHqBatches(fallback);
  };

  
  const fetchEditBatchSuggestions = async (destination: string, hqId: string) => {
    if (!destination || !destination.trim()) {
      setEditAvailableBatches([]);
      return;
    }
    setIsLoadingEditBatches(true);
    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();
      const res = await fetch(
        `${baseUrl}/territories/route-batches/suggest?destination=${encodeURIComponent(destination.trim())}&hq_id=${encodeURIComponent(hqId)}&mr_id=${encodeURIComponent(currentUserId)}`,
        { headers },
      );
      if (res.ok) {
        const data = await res.json();
        setEditAvailableBatches(data.batches || []);
        if (data.suggested_batch && (!editSelectedBatch || editSelectedBatch.id !== data.suggested_batch.id)) {
          setEditSelectedBatch(data.suggested_batch);
        }
        setIsLoadingEditBatches(false);
        return;
      }
    } catch {}

    const localMatches = matchBatchesLocally(destination, hqId, currentUserId);
    setEditAvailableBatches(localMatches);
    if (localMatches.length > 0 && !editSelectedBatch) {
      setEditSelectedBatch(localMatches[0]);
    }
    setIsLoadingEditBatches(false);
  };

  const fetchEditAllBatches = async (hqId: string) => {
    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();
      const res = await fetch(
        `${baseUrl}/territories/route-batches?hq_id=${encodeURIComponent(hqId)}&mr_id=${encodeURIComponent(currentUserId)}`,
        { headers },
      );
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list) && list.length > 0) {
          const mapped = list.map((b: any) => ({
            id: b.id,
            batch_code: b.batch_code,
            name: b.name,
            route: b.route_stops && b.route_stops.length > 0 ? b.route_stops.join(' → ') : b.name,
            route_stops: b.route_stops || b.areas || [],
            distance_km: b.distance_km || 0,
            one_way_distance_km: b.distance_km || 0,
            round_trip_distance_km: (b.distance_km || 0) * 2,
            is_round_trip: true,
            hq_id: b.hq_id,
            hq_name: b.hq_name,
            reimbursement_rate: b.standard_reimbursement_rate ?? b.reimbursement_rate ?? 2.25,
            reimbursement_amount: (b.distance_km || 0) * 2 * (b.standard_reimbursement_rate ?? b.reimbursement_rate ?? 2.25),
          }));
          setEditAllBatches(mapped);
          return;
        }
      }
    } catch {}

    const fallback = getStaticBatchesForHq(hqId, currentUserId);
    setEditAllBatches(fallback);
  };

  const handleOpenEditBatchPicker = () => {
    const batches =
      editAllBatches.length > 0
        ? editAllBatches
        : allHqBatches.length > 0
        ? allHqBatches
        : getStaticBatchesForHq(editHqId || selectedHqId, currentUserId);

    setPickerModal({
      visible: true,
      title: 'Select / Change Route Batch',
      options: [
        {
          label: '🚫 None / Direct Distance',
          value: '__none__',
          sublabel: 'No predefined route batch (center-to-boundary direct distance applies)',
        },
        ...batches.map((b) => ({
          label: `${b.batch_code} (${b.distance_km} km one-way · ${b.distance_km * 2} km round-trip)`,
          value: b.id,
          sublabel: b.route || b.name,
        })),
      ],
      selectedValue: editSelectedBatch?.id || '__none__',
      onSelect: (val) => {
        if (val === '__none__') {
          setEditSelectedBatch(null);
        } else {
          const found = batches.find((b) => b.id === val);
          if (found) {
            setEditSelectedBatch(found);
          }
        }
      },
    });
  };

  
  useEffect(() => {
    if (selectedArea && selectedHqId) {
      fetchBatchSuggestions(selectedArea, selectedHqId);
    }
  }, [selectedArea, selectedHqId]);

  useEffect(() => {
    if (selectedHqId) {
      fetchAllHqBatches(selectedHqId);
    }
  }, [selectedHqId]);

  
  useEffect(() => {
    const activeAreas = getStoredAreasForHq(selectedHqId);
    setAvailableAreas(activeAreas);
    if (!activeAreas.includes(selectedArea)) {
      setSelectedArea(activeAreas[0] || 'Main Area');
    }

    (async () => {
      try {
        const baseUrl = await ApiConfig.getBaseUrl();
        const headers = await ApiConfig.getAuthHeaders();
        const res = await fetch(`${baseUrl}/inventory/areas?hq_id=${selectedHqId}`, { headers });
        if (res.ok) {
          const list = await res.json();
          if (Array.isArray(list) && list.length > 0) {
            const areaNames = list.map((a: any) => a.name);
            setAvailableAreas(areaNames);
            if (!areaNames.includes(selectedArea)) {
              setSelectedArea(areaNames[0]);
            }
          }
        }
      } catch {}
    })();
  }, [selectedHqId]);

  
  useEffect(() => {
    (async () => {
      try {
        const cached = await AsyncStorage.getItem(`@ahtri_tp_cache_${currentUserId}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setSubmittedPlans(normalizeTourPlans(parsed));
          }
        }
      } catch {}
    })();
  }, [currentUserId]);

  
  const fetchMyChangeRequests = async () => {
    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();
      const res = await fetch(`${baseUrl}/tour-plans/route-change-requests`, { headers });
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list)) {
          setMrChangeRequests(list);
        } else {
          setMrChangeRequests([]);
        }
      } else {
        setMrChangeRequests([]);
      }
    } catch {}
  };

  const fetchMyTourPlans = async () => {
    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();
      const res = await fetch(`${baseUrl}/tour-plans/my`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const monthMap = new Map<string, any>();
          // Server records are authoritative and primary
          data.forEach((p: any) => {
            const key = p.month || p.id;
            if (key) monthMap.set(key, p);
          });

          // CRITICAL FIX: Do NOT resurrect deleted plans from local cache!
          // When Admin deletes plans, server returns empty array and local state/cache is cleared.
          const merged = Array.from(monthMap.values());
          merged.sort(
            (a, b) =>
              new Date(b.submitted_at || b.created_at || 0).getTime() -
              new Date(a.submitted_at || a.created_at || 0).getTime(),
          );
          const normalized = normalizeTourPlans(merged);
          setSubmittedPlans(normalized);
          // Always persist authoritative normalized list (including empty array)
          await AsyncStorage.setItem(
            `@ahtri_tp_cache_${currentUserId}`,
            JSON.stringify(normalized),
          ).catch(() => {});
        }
      }

      // Fetch user's tasks to track batch completion for reimbursements
      try {
        const tasksRes = await fetch(`${baseUrl}/tasks/my`, { headers });
        if (tasksRes.ok) {
          const tData = await tasksRes.json();
          if (Array.isArray(tData)) {
            setUserTasks(tData);
          }
        }
      } catch {}
    } catch {
      try {
        const cached = await AsyncStorage.getItem(`@ahtri_tp_cache_${currentUserId}`);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setSubmittedPlans(normalizeTourPlans(parsed));
          }
        }
      } catch {}
    }
    fetchMyChangeRequests();
  };

  const fetchMrLocations = async () => {
    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();
      const res = await fetch(`${baseUrl}/locations`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setMrLocations(data);
        }
      }
    } catch {}
  };

  useEffect(() => {
    fetchMyTourPlans();
    fetchMrLocations();
  }, []);

  
  const handleHqChange = (newHqId: string) => {
    setSelectedHqId(newHqId);
    const newAreas = getStoredAreasForHq(newHqId);
    setAvailableAreas(newAreas);
    setSelectedArea(newAreas[0] || 'Main Area');
  };

  
  const handleOpenCalendar = () => {
    try {
      if (/^\d{2}-\d{2}-\d{4}$/.test(formDate)) {
        const [d, m, y] = formDate.split('-').map(Number);
        setCalendarYear(y);
        setCalendarMonth(m - 1);
      }
    } catch {}
    setIsCalendarOpen(true);
  };

  const handlePrevMonth = () => {
    if (calendarMonth === 0) {
      setCalendarMonth(11);
      setCalendarYear((y) => y - 1);
    } else {
      setCalendarMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calendarMonth === 11) {
      setCalendarMonth(0);
      setCalendarYear((y) => y + 1);
    } else {
      setCalendarMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (day: number) => {
    const dayStr = String(day).padStart(2, '0');
    const monthStr = String(calendarMonth + 1).padStart(2, '0');
    setFormDate(`${dayStr}-${monthStr}-${calendarYear}`);
    setIsCalendarOpen(false);
  };

  const handleSelectToday = () => {
    const d = new Date();
    const dayStr = String(d.getDate()).padStart(2, '0');
    const monthStr = String(d.getMonth() + 1).padStart(2, '0');
    setFormDate(`${dayStr}-${monthStr}-${d.getFullYear()}`);
    setCalendarYear(d.getFullYear());
    setCalendarMonth(d.getMonth());
    setIsCalendarOpen(false);
  };

  const advanceFormDate = () => {
    try {
      let dObj: Date | null = null;
      if (/^\d{2}-\d{2}-\d{4}$/.test(formDate)) {
        const [d, m, y] = formDate.split('-').map(Number);
        dObj = new Date(y, m - 1, d + 1);
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(formDate)) {
        const [y, m, d] = formDate.split('-').map(Number);
        dObj = new Date(y, m - 1, d + 1);
      }
      if (dObj && !isNaN(dObj.getTime())) {
        const day = String(dObj.getDate()).padStart(2, '0');
        const month = String(dObj.getMonth() + 1).padStart(2, '0');
        setFormDate(`${day}-${month}-${dObj.getFullYear()}`);
      }
    } catch {}
  };

  
  const handlePunchVisitDirectly = async () => {
    if (!formDate.trim()) {
      setStatusNotice({ type: 'error', message: 'Please enter or select a planned visit date.' });
      return;
    }

    setIsPunching(true);
    const currentHq = hqs.find((h) => h.id === selectedHqId) || hqs[0];
    const finalDoctor = kolDrsName.trim() || 'General Field Detailing';
    const finalActivity = plannedActivity.trim() || 'Routine Field Detailing & Sampling';

    const selectedLocationsList = mrLocations
      .filter((l) => selectedLocationIds.includes(l.id))
      .map((l) => ({
        id: l.id,
        name: l.name || l.clinic,
        category: l.category,
        address: l.address,
        latitude: l.latitude,
        longitude: l.longitude,
      }));

    const finalDestination =
      selectedArea.trim() ||
      selectedBatch?.name ||
      (selectedBatch?.route_stops && selectedBatch.route_stops.length > 0 ? selectedBatch.route_stops[selectedBatch.route_stops.length - 1] : '') ||
      'Field Territory';

    const punchItem = {
      date: formDate,
      hq_id: currentHq.id,
      hq_name: currentHq.name,
      planned_area: finalDestination,
      destination: finalDestination,
      work_type: selectedWorkType,
      planned_kol_drs: finalDoctor,
      planned_activity: finalActivity,
      route_batch_id: selectedBatch?.id,
      route_batch_code: selectedBatch?.batch_code,
      route_batch_name: selectedBatch?.name,
      route: selectedBatch?.route,
      route_stops: selectedBatch?.route_stops,
      location_ids: selectedLocationIds.length > 0 ? selectedLocationIds : undefined,
      selected_locations: selectedLocationsList.length > 0 ? selectedLocationsList : undefined,
      distance_km: selectedBatch?.distance_km,
      reimbursement_rate: selectedBatch?.reimbursement_rate,
      reimbursement_amount: selectedBatch?.reimbursement_amount,
    };

    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();

      const res = await fetch(`${baseUrl}/tour-plans/punch`, {
        method: 'POST',
        headers,
        body: JSON.stringify(punchItem),
      });

      if (res.ok) {
        setStatusNotice({
          type: 'success',
          message: `✓ Visit successfully Punched & Saved for ${formatDateDDMMYYYY(formDate)} (${currentHq.name} • ${selectedArea})! ${selectedBatch ? `Batch: ${selectedBatch.batch_code} (${selectedBatch.distance_km} km one-way • ${selectedBatch.distance_km * 2} km round-trip)` : ''}`,
        });

        advanceFormDate();
        setKolDrsName('');
        setPlannedActivity('');
        setSelectedLocationIds([]);
        fetchMyTourPlans();
      } else {
        const err = await res.json().catch(() => ({}));
        setStatusNotice({
          type: 'error',
          message: err.message || 'Failed to save Tour Plan. Please try again.',
        });
      }
    } catch (e: any) {
      
      try {
        const raw = await AsyncStorage.getItem(`@ahtri_punched_tour_plans_${currentUserId}`);
        const list = raw ? JSON.parse(raw) : [];
        list.push({
          id: `local-tp-${Date.now()}`,
          ...punchItem,
          submitted_at: new Date().toISOString(),
        });
        await AsyncStorage.setItem(
          `@ahtri_punched_tour_plans_${currentUserId}`,
          JSON.stringify(list),
        ).catch(() => {});
      } catch {}

      setStatusNotice({
        type: 'success',
        message: `✓ Visit Punched locally for ${formatDateDDMMYYYY(formDate)} (${currentHq.name} • ${selectedArea})! Editable for 24 hours.`,
      });
      advanceFormDate();
      setKolDrsName('');
      setPlannedActivity('');
    } finally {
      setIsPunching(false);
      setTimeout(() => setStatusNotice(null), 6000);
    }
  };

  
  const handleAddNextTp = () => {
    if (!formDate.trim()) {
      setStatusNotice({ type: 'error', message: 'Please enter or select a planned visit date.' });
      return;
    }

    const currentHq = hqs.find((h) => h.id === selectedHqId) || hqs[0];
    const finalDoctor = kolDrsName.trim() || 'General Field Detailing';
    const finalActivity = plannedActivity.trim() || 'Routine Field Detailing & Sampling';

    const selectedLocationsList = mrLocations
      .filter((l) => selectedLocationIds.includes(l.id))
      .map((l) => ({
        id: l.id,
        name: l.name || l.clinic,
        category: l.category,
        address: l.address,
        latitude: l.latitude,
        longitude: l.longitude,
      }));

    const finalDestination =
      selectedArea.trim() ||
      selectedBatch?.name ||
      (selectedBatch?.route_stops && selectedBatch.route_stops.length > 0 ? selectedBatch.route_stops[selectedBatch.route_stops.length - 1] : '') ||
      'Field Territory';

    const newItem: WorkingTpItem = {
      id: `item-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      date: formDate,
      hq_id: currentHq.id,
      hq_name: currentHq.name,
      planned_area: finalDestination,
      work_type: selectedWorkType,
      planned_kol_drs: finalDoctor,
      planned_activity: finalActivity,
      route_batch_id: selectedBatch?.id,
      route_batch_code: selectedBatch?.batch_code,
      route_batch_name: selectedBatch?.name,
      route: selectedBatch?.route,
      route_stops: selectedBatch?.route_stops,
      location_ids: selectedLocationIds.length > 0 ? selectedLocationIds : undefined,
      selected_locations: selectedLocationsList.length > 0 ? selectedLocationsList : undefined,
      distance_km: selectedBatch?.distance_km,
      reimbursement_rate: selectedBatch?.reimbursement_rate,
      reimbursement_amount: selectedBatch?.reimbursement_amount,
      reimbursement_status: 'PENDING',
    };

    setWorkingEntries((prev) => [...prev, newItem]);
    setStatusNotice({
      type: 'success',
      message: `✓ Added visit for ${formatDateDDMMYYYY(newItem.date)} to working batch below (${selectedBatch ? `${selectedBatch.batch_code} • ${selectedBatch.distance_km} km` : 'Unrouted'}).`,
    });

    setKolDrsName('');
    setPlannedActivity('');
    setSelectedLocationIds([]);
    advanceFormDate();
    setTimeout(() => setStatusNotice(null), 4000);
  };

  const handleOpenRouteChangeModal = (plan: any, entry: any) => {
    setRcTargetPlan(plan);
    setRcTargetEntry(entry);
    const existingBatch = allHqBatches.find(
      (b) => b.id === entry.route_batch_id || b.batch_code === entry.route_batch_code,
    );
    setRcRequestedBatch(existingBatch || null);
    setRcRequestedArea(entry.planned_area || entry.destination || existingBatch?.name || '');
    const initialLocIds = entry.location_ids || (entry.selected_locations || []).map((l: any) => l.id) || [];
    if (initialLocIds.length === 0 && existingBatch?.locations && existingBatch.locations.length > 0) {
      setRcSelectedLocIds(existingBatch.locations.map((l: any) => l.id));
    } else {
      setRcSelectedLocIds(initialLocIds);
    }
    setRcReason('');
    setIsRouteChangeModalOpen(true);
  };

  const handleSubmitRouteChange = async () => {
    if (!rcTargetPlan || !rcTargetEntry) return;
    if (!rcRequestedBatch && !rcRequestedArea.trim()) {
      Alert.alert('Selection Required', 'Please select a destination route batch or enter a planned visit area.');
      return;
    }
    if (!rcReason.trim()) {
      Alert.alert('Reason Required', 'Please provide a reason for requesting changes to this approved Tour Plan.');
      return;
    }

    const selectedLocs = mrLocations
      .filter((l) => rcSelectedLocIds.includes(l.id))
      .map((l) => ({
        id: l.id,
        name: l.name,
        category: l.category,
        address: l.address,
        latitude: l.latitude,
        longitude: l.longitude,
      }));

    setIsSubmittingRc(true);
    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();

      const res = await fetch(`${baseUrl}/tour-plans/route-change-request`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tour_plan_id: rcTargetPlan.id,
          tour_plan_item_id: rcTargetEntry.id || rcTargetEntry.date,
          date: rcTargetEntry.date,
          requested_batch_id: rcRequestedBatch?.id,
          requested_batch_code: rcRequestedBatch?.batch_code,
          requested_batch_name: rcRequestedBatch?.name || rcRequestedArea.trim(),
          requested_area: rcRequestedArea.trim() || rcRequestedBatch?.name,
          requested_locations: selectedLocs,
          reason: rcReason.trim(),
        }),
      });

      if (res.ok) {
        Alert.alert(
          'Change Request Submitted',
          `Your change request for ${formatDateDDMMYYYY(rcTargetEntry.date)} has been sent to Admin for authorization. Your currently approved plan remains active until the Admin approves.`,
        );
        setIsRouteChangeModalOpen(false);
        fetchMyChangeRequests();
      } else {
        const err = await res.json().catch(() => ({}));
        Alert.alert('Request Failed', err.message || 'Unable to submit route change request.');
      }
    } catch (err: any) {
      Alert.alert('Network Error', err.message);
    } finally {
      setIsSubmittingRc(false);
    }
  };

  const handleRemoveWorkingItem = (id: string) => {
    setWorkingEntries((prev) => prev.filter((i) => i.id !== id));
  };

  
  const handleSubmitMonthlyPlan = async () => {
    if (workingEntries.length === 0) {
      setStatusNotice({
        type: 'error',
        message: 'Please add at least one planned visit date to the batch before submitting.',
      });
      return;
    }

    const targetMonth = getMonthKeyFromDate(workingEntries[0].date);

    setIsSubmittingBatch(true);
    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();

      const res = await fetch(`${baseUrl}/tour-plans/monthly`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          month: targetMonth,
          entries: workingEntries,
          remarks: `Submitted by ${currentUserName}`,
        }),
      });

      if (res.ok) {
        setStatusNotice({
          type: 'success',
          message: `✓ Monthly TP submitted for ${targetMonth} (${workingEntries.length} visits)! You can edit within 24 hours.`,
        });
        setWorkingEntries([]);
        fetchMyTourPlans();
        setActiveTab('VIEW_SUBMITTED');
      } else {
        const err = await res.json().catch(() => ({}));
        setStatusNotice({
          type: 'error',
          message: err.message || 'Failed to submit monthly TP.',
        });
      }
    } catch (e: any) {
      setStatusNotice({
        type: 'error',
        message: e?.message || 'Failed to connect to server.',
      });
    } finally {
      setIsSubmittingBatch(false);
      setTimeout(() => setStatusNotice(null), 6000);
    }
  };

  
  const getPlanEditStatus = (plan: any) => {
    const isApproved = ['APPROVED', 'Approved'].includes(plan.status);
    if (isApproved) {
      return {
        canEdit: false,
        remainingHours: 0,
        badgeText: '🔒 Approved (Changes via Deviation Request)',
        badgeColor: '#15803D',
        badgeBg: '#DCFCE7',
      };
    }

    const isRejected = ['REJECTED', 'Rejected'].includes(plan.status);
    if (isRejected) {
      return {
        canEdit: false,
        remainingHours: 0,
        badgeText: '❌ Rejected by Admin',
        badgeColor: '#991B1B',
        badgeBg: '#FEE2E2',
      };
    }

    const submittedTime = new Date(plan.submitted_at || plan.created_at || Date.now()).getTime();
    const now = Date.now();
    const elapsedHours = (now - submittedTime) / (1000 * 60 * 60);
    const remainingHours = 24 - elapsedHours;

    if (remainingHours <= 0) {
      return {
        canEdit: false,
        badgeText: '🔒 Locked (24hr Window Expired)',
        badgeColor: '#64748B',
        badgeBg: '#F1F5F9',
      };
    }

    const wholeHours = Math.floor(remainingHours);
    const wholeMinutes = Math.floor((remainingHours % 1) * 60);
    return {
      canEdit: true,
      remainingHours,
      badgeText: `⏳ Editable / Deletable (${wholeHours}h ${wholeMinutes}m left)`,
      badgeColor: '#B45309',
      badgeBg: '#FEF3C7',
    };
  };

  
  const handleOpenEditModal = (plan: any, entry: any) => {
    const status = getPlanEditStatus(plan);
    if (!status.canEdit) {
      setStatusNotice({
        type: 'error',
        message: 'The 24-hour edit window has expired for this Tour Plan. It cannot be edited.',
      });
      return;
    }

    setEditingPlan(plan);
    setEditingEntry(entry);
    setEditDate(entry.date);
    setEditHqId(entry.hq_id || selectedHqId);
    setEditArea(entry.planned_area || availableAreas[0]);
    setEditWorkType(entry.work_type || 'Doctor Visit');
    setEditDoctor(entry.planned_kol_drs || '');
    setEditActivity(entry.planned_activity || '');

    if (entry.route_batch_id || entry.route) {
      setEditSelectedBatch({
        id: entry.route_batch_id || `batch-${entry.id}`,
        batch_code: entry.route_batch_code || 'Assigned Batch',
        name: entry.route_batch_name || entry.route || '',
        route: entry.route || '',
        route_stops: entry.route_stops || [],
        distance_km: entry.distance_km || 0,
        reimbursement_rate: entry.reimbursement_rate ?? 2.25,
        reimbursement_amount: entry.reimbursement_amount ?? 0,
      });
    } else {
      setEditSelectedBatch(null);
    }

    fetchEditBatchSuggestions(entry.planned_area || '', entry.hq_id || selectedHqId);
    fetchEditAllBatches(entry.hq_id || selectedHqId);
    setIsEditModalOpen(true);
  };

  
  const handleSaveEditedPlan = async () => {
    if (!editingPlan || !editingEntry) return;

    const editStatus = getPlanEditStatus(editingPlan);
    if (!editStatus.canEdit) {
      setStatusNotice({
        type: 'error',
        message: 'The 24-hour edit window has expired. Changes can no longer be saved for this plan.',
      });
      setIsEditModalOpen(false);
      return;
    }

    setIsSavingEdit(true);
    const targetHq = hqs.find((h) => h.id === editHqId) || { id: editHqId, name: editingEntry.hq_name };

    const currentEntries = parseSafeTpEntries(editingPlan.entries);
    const updatedEntries = currentEntries.map((e: any) => {
      if (e.id === editingEntry.id) {
        return {
          ...e,
          date: editDate,
          hq_id: editHqId,
          hq_name: targetHq.name,
          planned_area: editArea,
          work_type: editWorkType,
          planned_kol_drs: editDoctor.trim() || 'General Field Detailing',
          planned_activity: editActivity.trim() || 'Routine Field Detailing & Sampling',
          route_batch_id: editSelectedBatch?.id || e.route_batch_id,
          route_batch_code: editSelectedBatch?.batch_code || e.route_batch_code,
          route_batch_name: editSelectedBatch?.name || e.route_batch_name,
          route: editSelectedBatch?.route || e.route,
          route_stops: editSelectedBatch?.route_stops || e.route_stops,
          distance_km: editSelectedBatch?.distance_km ?? e.distance_km,
          reimbursement_rate: editSelectedBatch?.reimbursement_rate ?? e.reimbursement_rate,
          reimbursement_amount: editSelectedBatch?.reimbursement_amount ?? e.reimbursement_amount,
        };
      }
      return e;
    });

    try {
      const baseUrl = await ApiConfig.getBaseUrl();
      const headers = await ApiConfig.getAuthHeaders();

      const res = await fetch(`${baseUrl}/tour-plans/${editingPlan.id}/edit`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          month: editingPlan.month,
          entries: updatedEntries,
        }),
      });

      if (res.ok) {
        setStatusNotice({
          type: 'success',
          message: '✓ Tour Plan updated successfully! (Changes saved within 24h window).',
        });
        setIsEditModalOpen(false);
        fetchMyTourPlans();
      } else {
        const err = await res.json().catch(() => ({}));
        setStatusNotice({
          type: 'error',
          message: err.message || 'Failed to update tour plan.',
        });
      }
    } catch (e: any) {
      setStatusNotice({
        type: 'error',
        message: e?.message || 'Network error while updating tour plan.',
      });
    } finally {
      setIsSavingEdit(false);
      setTimeout(() => setStatusNotice(null), 5000);
    }
  };

  
  const handleDeletePunchedEntry = (plan: any, entry: any) => {
    const editStatus = getPlanEditStatus(plan);
    if (!editStatus.canEdit) {
      setStatusNotice({
        type: 'error',
        message: 'The 24-hour window has expired for this Tour Plan. It can no longer be deleted or modified.',
      });
      setTimeout(() => setStatusNotice(null), 5000);
      return;
    }

    Alert.alert(
      'Remove Tour Plan Entry',
      `Are you sure you want to remove this punched TP entry for ${entry.planned_area || entry.destination || 'Visit'} on ${formatDateDDMMYYYY(entry.date)}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove Entry',
          style: 'destructive',
          onPress: async () => {
            try {
              const baseUrl = await ApiConfig.getBaseUrl();
              const headers = await ApiConfig.getAuthHeaders();
              const entryId = entry.id || entry.date;
              const res = await fetch(`${baseUrl}/tour-plans/${plan.id}/entries/${entryId}`, {
                method: 'DELETE',
                headers,
              });

              if (res.ok) {
                setStatusNotice({
                  type: 'success',
                  message: `✓ Tour Plan entry for ${formatDateDDMMYYYY(entry.date)} removed.`,
                });
                fetchMyTourPlans();
              } else {
                const err = await res.json().catch(() => ({}));
                setStatusNotice({
                  type: 'error',
                  message: err.message || 'Failed to remove entry.',
                });
              }
            } catch (e: any) {
              setStatusNotice({
                type: 'error',
                message: e?.message || 'Network error while removing entry.',
              });
            } finally {
              setTimeout(() => setStatusNotice(null), 5000);
            }
          },
        },
      ]
    );
  };

  
  const firstDayIndex = new Date(calendarYear, calendarMonth, 1).getDay();
  const daysInCurrentMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
  const calendarDays = Array.from({ length: daysInCurrentMonth }, (_, i) => i + 1);
  const blankDays = Array.from({ length: firstDayIndex }, (_, i) => i);

  const isSelectedDay = (day: number) => {
    if (!formDate) return false;
    const dayStr = String(day).padStart(2, '0');
    const monthStr = String(calendarMonth + 1).padStart(2, '0');
    return formDate === `${dayStr}-${monthStr}-${calendarYear}`;
  };

  const isToday = (day: number) => {
    const today = new Date();
    return (
      day === today.getDate() &&
      calendarMonth === today.getMonth() &&
      calendarYear === today.getFullYear()
    );
  };

  const activeHqName = hqs.find((h) => h.id === selectedHqId)?.name || 'HQ';

  return (
    <View style={{ flex: 1, backgroundColor: '#F4F6FA' }}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={{ paddingBottom: 40 }}
        showsVerticalScrollIndicator={true}
        keyboardShouldPersistTaps="handled"
      >
        {/* Unified Sub-Screen Header */}
      <MobileScreenHeader
        title="Monthly Tour Plan (TP)"
        subtitle={`${currentUserName} • Schedule Planning`}
        onBack={onBack}
      />

      {/* Notice Banner */}
      {statusNotice && (
        <View style={[styles.statusNoticeBox, statusNotice.type === 'error' ? styles.statusNoticeBoxError : styles.statusNoticeBoxSuccess]}>
          <Text style={[styles.statusNoticeText, statusNotice.type === 'error' ? styles.statusNoticeTextError : styles.statusNoticeTextSuccess]}>
            {statusNotice.message}
          </Text>
        </View>
      )}

      {/* Segmented View Mode */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'CREATE' && styles.tabBtnActive]}
          onPress={() => setActiveTab('CREATE')}
        >
          <Text style={[styles.tabBtnText, activeTab === 'CREATE' && styles.tabBtnTextActive]}>
            📝 Punch & Schedule Visit
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'VIEW_SUBMITTED' && styles.tabBtnActive]}
          onPress={() => {
            setActiveTab('VIEW_SUBMITTED');
            fetchMyTourPlans();
          }}
        >
          <Text style={[styles.tabBtnText, activeTab === 'VIEW_SUBMITTED' && styles.tabBtnTextActive]}>
            📋 Punched Plans ({submittedPlans.length})
          </Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'CREATE' && (
        <>
          {/* New TP Entry Form Card */}
          <View style={styles.card}>
            <Text style={styles.cardHeader}>Schedule & Punch Planned Visit</Text>

            {/* Date Input with Calendar Trigger */}
            <Text style={styles.fieldLabel}>Planned Visit Date (DD-MM-YYYY):</Text>
            <View style={styles.dateInputRow}>
              <TextInput
                style={[styles.textInput, { flex: 1 }]}
                value={formDate}
                onChangeText={setFormDate}
                placeholder="DD-MM-YYYY (e.g. 04-10-2026)"
              />
              <TouchableOpacity style={styles.calendarBtn} onPress={handleOpenCalendar}>
                <Text style={styles.calendarBtnText}>📅 Pick Date</Text>
              </TouchableOpacity>
            </View>

            {/* Fixed Assigned Headquarters (HQ) - Read Only */}
            <Text style={styles.fieldLabel}>Headquarters (HQ):</Text>
            <View
              style={[
                styles.dropdownBox,
                {
                  backgroundColor: '#F1F5F9',
                  borderColor: '#CBD5E1',
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                },
              ]}
            >
              <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[styles.dropdownText, { color: '#0F172A', fontWeight: '800', flexShrink: 1 }]} numberOfLines={1}>
                  {hqs.find((h) => h.id === selectedHqId)?.name || activeHqName}
                  {hqs.find((h) => h.id === selectedHqId)?.state ? ` (${hqs.find((h) => h.id === selectedHqId)?.state})` : ''}
                </Text>
              </View>
              <View style={{ backgroundColor: '#E2E8F0', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4, flexShrink: 0 }}>
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#475569' }}>ASSIGNED HQ</Text>
              </View>
            </View>

            {/* Planned Destination / Area Input & Picker */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, marginBottom: 4 }}>
              <Text style={[styles.fieldLabel, { marginTop: 0, marginBottom: 0 }]}>
                Planned Destination / Area:
              </Text>
              <Text style={{ fontSize: 10.5, color: '#0369A1', fontWeight: '700' }}>
                Assigned {activeHqName} ({availableAreas.length})
              </Text>
            </View>

            {/* Destination Input Row: Allows typing destination directly (e.g. Jaisinghnagar) OR picking from HQ areas */}
            <View style={styles.destinationInputRow}>
              <TextInput
                style={[styles.textInput, { flex: 1 }]}
                value={selectedArea}
                onChangeText={(text) => setSelectedArea(text)}
                placeholder="Type destination (e.g. Jaisinghnagar)"
              />
              <TouchableOpacity
                style={styles.pickAreaBtn}
                activeOpacity={0.7}
                onPress={() =>
                  setPickerModal({
                    visible: true,
                    title: `Select Planned Area (${activeHqName})`,
                    options: availableAreas.map((area) => ({
                      label: area,
                      value: area,
                    })),
                    selectedValue: selectedArea,
                    onSelect: (val) => setSelectedArea(val),
                  })
                }
              >
                <Text style={styles.pickAreaBtnText}>📍 Select Area ▼</Text>
              </TouchableOpacity>
            </View>

            {/* ══════════════ PREDEFINED ROUTE BATCH & REIMBURSEMENT ══════════════ */}
            <View style={styles.routeBatchCard}>
              <View style={styles.routeBatchHeaderRow}>
                <Text style={styles.routeBatchTitle}>🛣️ Route Batch &amp; Travel Distance</Text>
                {isLoadingBatches && <ActivityIndicator size="small" color="#1A3C6E" />}
              </View>

              {/* Redesigned Compact Route Circuit Selector */}
              <View style={{ marginTop: 4, marginBottom: 8 }}>
                {selectedBatch ? (
                  <View style={[styles.batchOptionCard, styles.batchOptionCardSelected, { backgroundColor: '#F0FDF4', borderColor: '#86EFAC', padding: 12 }]}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                        <View style={[styles.radioCircle, styles.radioCircleSelected]}>
                          <View style={styles.radioInner} />
                        </View>
                        <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#166534' }}>
                          🛣️ {selectedBatch.batch_code}
                        </Text>
                        <View style={[styles.distPill, { backgroundColor: '#DCFCE7' }]}>
                          <Text style={[styles.distPillText, { color: '#15803D' }]}>{selectedBatch.distance_km} km</Text>
                        </View>
                        {selectedBatch.is_exact_match && (
                          <View style={styles.exactMatchBadge}>
                            <Text style={styles.exactMatchBadgeText}>Recommended</Text>
                          </View>
                        )}
                      </View>
                      <TouchableOpacity
                        onPress={() => setSelectedBatch(null)}
                        style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, backgroundColor: '#FEE2E2', borderWidth: 1, borderColor: '#FCA5A5' }}
                      >
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#991B1B' }}>✕ Clear Batch</Text>
                      </TouchableOpacity>
                    </View>

                    <Text style={{ fontSize: 11, color: '#334155', marginTop: 2 }}>
                      Route: <Text style={{ fontWeight: '600' }}>{selectedBatch.route}</Text>
                    </Text>

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                      <Text style={{ fontSize: 10.5, color: '#15803D', fontWeight: '700' }}>
                        🔄 Round-Trip: {selectedBatch.distance_km * 2} km
                      </Text>
                      <TouchableOpacity
                        onPress={openBatchPicker}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FFFFFF', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: '#CBD5E1' }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#2563EB' }}>
                          Change Circuit ({availableBatches.length > 0 ? availableBatches.length : allHqBatches.length}) ▼
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[styles.dropdownBox, { backgroundColor: '#FFFFFF', borderColor: '#CBD5E1', paddingVertical: 10 }]}
                    activeOpacity={0.7}
                    onPress={openBatchPicker}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#0F172A' }}>
                        🔘 No Batch (Direct Area Travel)
                      </Text>
                      <Text style={{ fontSize: 10.5, color: '#64748B', marginTop: 2 }}>
                        {availableBatches.length > 0
                          ? `Tap to choose from ${availableBatches.length} circuit match${availableBatches.length > 1 ? 'es' : ''} for '${selectedArea}'...`
                          : `Tap to choose a Route Circuit or continue with direct travel...`}
                      </Text>
                    </View>
                    <Text style={styles.dropdownChevron}>▼</Text>
                  </TouchableOpacity>
                )}

                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4 }}>
                  <TouchableOpacity
                    onPress={() => setIsAllBatchesModalOpen(true)}
                    style={{ paddingVertical: 2, paddingHorizontal: 4 }}
                  >
                    <Text style={{ fontSize: 10.5, color: '#2563EB', fontWeight: '600' }}>
                      📋 Browse All HQ Batches ({allHqBatches.length}) »
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            {/* Type of Work Dropdown */}
            <Text style={styles.fieldLabel}>Type of Work:</Text>
            <TouchableOpacity
              style={styles.dropdownBox}
              activeOpacity={0.7}
              onPress={() =>
                setPickerModal({
                  visible: true,
                  title: 'Select Type of Work',
                  options: WORK_TYPES.map((wt) => ({
                    label: wt,
                    value: wt,
                  })),
                  selectedValue: selectedWorkType,
                  onSelect: (val) => setSelectedWorkType(val),
                })
              }
            >
              <Text style={styles.dropdownText} numberOfLines={1}>
                {selectedWorkType || 'Select Work Type'}
              </Text>
              <Text style={styles.dropdownChevron}>▼</Text>
            </TouchableOpacity>

            {/* Multi-Location Selection per Date */}
            {selectedWorkType === 'Stockage' ? (
              <View style={{ marginTop: 10, marginBottom: 8, padding: 12, backgroundColor: '#FFFBEB', borderRadius: 8, borderWidth: 1, borderColor: '#FDE68A' }}>
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#92400E', marginBottom: 4 }}>
                  📦 Select HQ Stockage / Depot Location *
                </Text>
                <Text style={{ fontSize: 11, color: '#B45309', marginBottom: 8 }}>
                  Choose the authorized Stockage depot for {activeHqName}. A 50m geofence will be activated for task submission upon approval.
                </Text>
                <TouchableOpacity
                  style={[styles.dropdownBox, { backgroundColor: '#FFFFFF', borderColor: '#F59E0B' }]}
                  activeOpacity={0.7}
                  onPress={() => {
                    const stockageLocations = mrLocations.filter((l) => l.category === 'STOCKAGE');
                    const options = [
                      ...stockageLocations.map((l) => ({
                        label: `📦 ${l.name || l.clinic}`,
                        value: l.id,
                        sublabel: `${l.address || `${activeHqName} Depot`} • 50m Geofence`,
                      })),
                      {
                        label: `📦 ${activeHqName} Main Depot / Pharmacy Agency`,
                        value: `stocker-hq-${selectedHqId}`,
                        sublabel: `Official Stockage Facility for ${activeHqName}`,
                      },
                    ];

                    setPickerModal({
                      visible: true,
                      title: `Select ${activeHqName} Stockage Depot`,
                      options,
                      selectedValue: selectedLocationIds[0] || '',
                      onSelect: (val) => {
                        setSelectedLocationIds([val]);
                        const found = mrLocations.find((l) => l.id === val);
                        const chosenName = found ? (found.name || found.clinic) : `${activeHqName} Main Depot`;
                        setSelectedArea(chosenName);
                        setKolDrsName(chosenName);
                        setPlannedActivity('Stockage physical inventory verification & audit');
                      },
                    });
                  }}
                >
                  <Text style={[styles.dropdownText, { color: selectedLocationIds.length > 0 ? '#92400E' : '#64748B', fontWeight: '700' }]}>
                    {selectedLocationIds.length > 0
                      ? (mrLocations.find((l) => l.id === selectedLocationIds[0])?.name || `${activeHqName} Main Depot`)
                      : `Tap to choose ${activeHqName} Stockage Depot... ▼`}
                  </Text>
                  <Text style={styles.dropdownChevron}>▼</Text>
                </TouchableOpacity>
              </View>
            ) : (() => {
              // When a batch is selected, ONLY show locations linked to that batch!
              // Other marked locations only appear when "No Batch" is selected (§Client Requirement)
              const batchLocations = selectedBatch
                ? mrLocations.filter((loc) => {
                    const matchesId = loc.batch_id && (loc.batch_id === selectedBatch.id || loc.batch_id === selectedBatch.batch_code);
                    const matchesCode = loc.batch_code && loc.batch_code.toLowerCase() === (selectedBatch.batch_code || '').toLowerCase();
                    const isInList = selectedBatch.location_ids && selectedBatch.location_ids.includes(loc.id);
                    const inBatchLocs = selectedBatch.locations && selectedBatch.locations.some((bl: any) => bl.id === loc.id);
                    return Boolean(matchesId || matchesCode || isInList || inBatchLocs);
                  })
                : [];

              const unbatchedLocations = !selectedBatch ? mrLocations : [];
              const activeLocPool = selectedBatch ? batchLocations : unbatchedLocations;
              const selectedInPool = activeLocPool.filter((l) => selectedLocationIds.includes(l.id));

              return (
                <View style={{ marginTop: 10, marginBottom: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <Text style={[styles.fieldLabel, { marginTop: 0, marginBottom: 0 }]}>
                      {selectedBatch
                        ? `Planned Locations for [${selectedBatch.batch_code}]:`
                        : `Other Marked Locations in ${activeHqName}:`}
                    </Text>
                    <Text style={{ fontSize: 10.5, color: '#0F8B5A', fontWeight: '700' }}>
                      {selectedInPool.length} Selected
                    </Text>
                  </View>

                  {/* Dropdown Menu Trigger for Locations */}
                  <TouchableOpacity
                    style={[styles.dropdownBox, { backgroundColor: '#FFFFFF', borderColor: selectedBatch ? '#1E40AF' : '#64748B', paddingVertical: 10 }]}
                    activeOpacity={0.7}
                    onPress={() =>
                      openLocationsPicker(
                        activeLocPool,
                        selectedBatch
                          ? `Select Locations in [${selectedBatch.batch_code}]`
                          : `Select Marked Locations in ${activeHqName}`
                      )
                    }
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: selectedBatch ? '#1E40AF' : '#0F172A' }} numberOfLines={1}>
                        {selectedInPool.length > 0
                          ? `✓ ${selectedInPool.length} Doctor(s) / Clinic(s) Selected`
                          : selectedBatch
                          ? `Tap to choose from ${batchLocations.length} locations in [${selectedBatch.batch_code}]...`
                          : `Tap to choose from ${unbatchedLocations.length} marked locations...`}
                      </Text>
                      <Text style={{ fontSize: 10.5, color: '#64748B', marginTop: 2 }}>
                        {activeLocPool.length > 0
                          ? `Tap to open dropdown list (${activeLocPool.length} available)`
                          : selectedBatch
                          ? `No marked locations linked to [${selectedBatch.batch_code}] yet`
                          : 'No marked locations found for your HQ'}
                      </Text>
                    </View>
                    <Text style={styles.dropdownChevron}>▼</Text>
                  </TouchableOpacity>

                  {/* Selected Location Pills with Quick Remove */}
                  {selectedInPool.length > 0 && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8, marginBottom: 4 }}>
                      {selectedInPool.map((loc) => (
                        <View
                          key={loc.id}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            backgroundColor: '#EFF6FF',
                            borderWidth: 1,
                            borderColor: '#BFDBFE',
                            borderRadius: 14,
                            paddingHorizontal: 8,
                            paddingVertical: 3.5,
                            gap: 5,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#1E40AF' }} numberOfLines={1}>
                            🏥 {loc.name || loc.clinic}
                          </Text>
                          <TouchableOpacity
                            onPress={() => {
                              const nextIds = selectedLocationIds.filter((id) => id !== loc.id);
                              setSelectedLocationIds(nextIds);
                              const names = mrLocations.filter((l) => nextIds.includes(l.id)).map((l) => l.name || l.clinic);
                              setKolDrsName(names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3} more` : ''));
                            }}
                            style={{ padding: 2 }}
                          >
                            <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#DC2626' }}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              );
            })()}

            {/* Planned KOL DRS (Optional) */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, marginBottom: 4 }}>
              <Text style={[styles.fieldLabel, { marginTop: 0, marginBottom: 0 }]}>
                PLANNED KOL DRS (Name):
              </Text>
              <Text style={{ fontSize: 10.5, color: '#94A3B8' }}>Optional</Text>
            </View>
            <TextInput
              style={styles.textInput}
              value={kolDrsName}
              onChangeText={setKolDrsName}
              placeholder="e.g. Dr. Rajesh Sharma (Cardio Specialist) [Optional]"
            />

            {/* Planned Activity (Optional) */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, marginBottom: 4 }}>
              <Text style={[styles.fieldLabel, { marginTop: 0, marginBottom: 0 }]}>
                PLANNED ACTIVITY (Specify):
              </Text>
              <Text style={{ fontSize: 10.5, color: '#94A3B8' }}>Optional</Text>
            </View>
            <TextInput
              style={[styles.textInput, { height: 52 }]}
              value={plannedActivity}
              onChangeText={setPlannedActivity}
              placeholder="e.g. AHTRI-S scheme presentation & sample distribution [Optional]"
              multiline
            />

            {/* Dual Action Buttons: Punch Now or Add to Batch */}
            <View style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* PRIMARY ACTION: PUNCH & SAVE NOW */}
              <TouchableOpacity
                style={[styles.punchDirectBtn, isPunching && { opacity: 0.7 }]}
                onPress={handlePunchVisitDirectly}
                disabled={isPunching}
              >
                {isPunching ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.punchDirectBtnText}>
                    ✓ Punch &amp; Save Visit for {formatDateDDMMYYYY(formDate)}
                  </Text>
                )}
              </TouchableOpacity>

              {/* SECONDARY ACTION: ADD TO WORKING BATCH */}
              <TouchableOpacity
                style={styles.addBatchBtn}
                onPress={handleAddNextTp}
              >
                <Text style={styles.addBatchBtnText}>
                  + Add to Working Batch (Plan Multi-Date Month)
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Working Entries Review Table (Batch Planning) */}
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <Text style={styles.cardHeader}>Working Batch Visits ({workingEntries.length})</Text>
              {workingEntries.length > 0 && (
                <TouchableOpacity onPress={() => setWorkingEntries([])}>
                  <Text style={{ fontSize: 11, color: '#DC2626', fontWeight: '700' }}>Clear All</Text>
                </TouchableOpacity>
              )}
            </View>

            {workingEntries.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No visits in working batch yet.</Text>
                <Text style={{ fontSize: 11, color: '#94A3B8', marginTop: 4, textAlign: 'center' }}>
                  Click "✓ Punch &amp; Save Visit" above to save directly, or "+ Add to Working Batch" to prepare multiple dates before submitting together.
                </Text>
              </View>
            ) : (
              workingEntries.map((item) => (
                <View key={item.id} style={styles.entryRow}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={styles.entryDate}>{formatDateDDMMYYYY(item.date)}</Text>
                      <View style={styles.tagHq}>
                        <Text style={styles.tagHqText}>{item.hq_name} • {item.planned_area}</Text>
                      </View>
                      <View style={styles.tagWork}>
                        <Text style={styles.tagWorkText}>{item.work_type}</Text>
                      </View>
                    </View>
                    {item.route ? (
                      <View style={{ marginTop: 3 }}>
                        <Text style={{ fontSize: 10.5, color: '#0F8B5A', fontWeight: '700' }}>
                          🛣️ {item.route_batch_code ? `${item.route_batch_code}: ` : ''}{item.route}
                        </Text>
                        <Text style={{ fontSize: 10, color: '#64748B' }}>
                          🚗 Round-Trip Distance: {item.distance_km || 0} km
                        </Text>
                      </View>
                    ) : null}
                    {/* Planned Doctors & Clinics for this Batch */}
                    {item.selected_locations && item.selected_locations.length > 0 && (
                      <View style={{ marginTop: 5, backgroundColor: '#F0FDF4', padding: 6, borderRadius: 6, borderWidth: 1, borderColor: '#BBF7D0' }}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#166534' }}>
                          🏥 Planned Doctors &amp; Clinics ({item.selected_locations.length}):
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 3 }}>
                          {item.selected_locations.map((loc: any, idx: number) => (
                            <View key={loc.id || idx} style={{ backgroundColor: '#DCFCE7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                              <Text style={{ fontSize: 9.5, color: '#14532D', fontWeight: '600' }}>
                                📍 {loc.name || loc.clinic}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    )}
                    <Text style={styles.entryDoctor}>Dr: {item.planned_kol_drs}</Text>
                    <Text style={styles.entryActivity}>Task: {item.planned_activity}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <TouchableOpacity
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 5,
                        backgroundColor: '#EFF6FF',
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: '#BFDBFE',
                        marginRight: 6,
                      }}
                      onPress={() => openViewLocationTasksModal(item, null, item.selected_locations || [])}
                    >
                      <Text style={{ fontSize: 13 }}>👁️</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.deleteBtn}
                      onPress={() => handleRemoveWorkingItem(item.id)}
                    >
                      <Text style={styles.deleteBtnText}>✕</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}

            {/* Final Batch Submit Button */}
            {workingEntries.length > 0 && (
              <TouchableOpacity
                style={[styles.submitPlanBtn, isSubmittingBatch && { opacity: 0.7 }]}
                onPress={handleSubmitMonthlyPlan}
                disabled={isSubmittingBatch}
              >
                {isSubmittingBatch ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitPlanBtnText}>
                    ✓ Submit Complete Batch TP ({workingEntries.length} Dates)
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </>
      )}

      {activeTab === 'VIEW_SUBMITTED' && (() => {
        const nowD = new Date();
        const todayIso = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, '0')}-${String(nowD.getDate()).padStart(2, '0')}`;

        const resolveEntryMeta = (plan: any, e: any) => {
          const entryStatus = String(e.reimbursement_status || '').toUpperCase();
          const isPlanApproved = ['APPROVED', 'Approved'].includes(plan.status);
          const isPlanRejected = ['REJECTED', 'Rejected'].includes(plan.status);
          const isVisitApproved =
            entryStatus === 'APPROVED' ||
            (entryStatus !== 'PENDING' && entryStatus !== 'REJECTED' && isPlanApproved);
          const isVisitRejected =
            entryStatus === 'REJECTED' || (entryStatus !== 'APPROVED' && isPlanRejected);
          const isoDate = toApiDateYYYYMMDD(e.date) || String(e.date || '').slice(0, 10);
          return { isPlanApproved, isVisitApproved, isVisitRejected, isoDate };
        };

        const unapprovedPlanBuckets: Array<{ plan: any; entries: any[] }> = [];
        const approvedEntriesFlat: Array<{ plan: any; entry: any; isoDate: string }> = [];

        submittedPlans.forEach((plan) => {
          const entries = parseSafeTpEntries(plan.entries);
          const unapprovedEntries: any[] = [];
          entries.forEach((e: any) => {
            const meta = resolveEntryMeta(plan, e);
            if (meta.isVisitApproved) {
              approvedEntriesFlat.push({ plan, entry: e, isoDate: meta.isoDate });
            } else {
              unapprovedEntries.push(e);
            }
          });
          unapprovedEntries.sort((a, b) =>
            (toApiDateYYYYMMDD(a.date) || '').localeCompare(toApiDateYYYYMMDD(b.date) || ''),
          );
          if (unapprovedEntries.length > 0 || (entries.length === 0 && !['APPROVED', 'Approved'].includes(plan.status))) {
            unapprovedPlanBuckets.push({ plan, entries: unapprovedEntries });
          }
        });

        approvedEntriesFlat.sort((a, b) => {
          const cmp = a.isoDate.localeCompare(b.isoDate);
          return approvedSortAsc ? cmp : -cmp;
        });

        const unapprovedVisitsCount = unapprovedPlanBuckets.reduce(
          (sum, b) => sum + b.entries.length,
          0,
        );
        const distinctApprovedDates = Array.from(
          new Set(
            approvedEntriesFlat
              .map((item) => item.isoDate)
              .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
          ),
        ).sort((a, b) => (approvedSortAsc ? a.localeCompare(b) : b.localeCompare(a)));

        const todayApprovedCount = approvedEntriesFlat.filter((i) => i.isoDate === todayIso).length;
        const upcomingApprovedCount = approvedEntriesFlat.filter((i) => i.isoDate >= todayIso).length;

        const filteredApprovedEntries = approvedEntriesFlat.filter((item) => {
          if (approvedDateFilterMode === 'ALL') return true;
          if (approvedDateFilterMode === 'TODAY') return item.isoDate === todayIso;
          if (approvedDateFilterMode === 'UPCOMING') return item.isoDate >= todayIso;
          const cleaned = approvedCustomDate.trim();
          if (!cleaned) return true;
          const targetIso = toApiDateYYYYMMDD(cleaned);
          if (/^\d{4}-\d{2}-\d{2}$/.test(targetIso)) {
            return item.isoDate === targetIso;
          }
          return item.isoDate.includes(cleaned) || formatDateDDMMYYYY(item.entry.date).includes(cleaned);
        });

        const renderVisitCard = (plan: any, e: any, i: number, options?: { approvedSequenceIndex?: number }) => {
          const editStatus = getPlanEditStatus(plan);
          const { isPlanApproved, isVisitApproved, isVisitRejected } = resolveEntryMeta(plan, e);

          const pendingCr = mrChangeRequests.find(
            (r) =>
              r.status === 'PENDING' &&
              (r.tour_plan_id === plan.id || r.tour_plan_id === plan.month) &&
              (r.tour_plan_item_id === e.id || r.date === e.date),
          );
          const rejectedCr = mrChangeRequests.find(
            (r) =>
              r.status === 'REJECTED' &&
              (r.tour_plan_id === plan.id || r.tour_plan_id === plan.month) &&
              (r.tour_plan_item_id === e.id || r.date === e.date),
          );

          const locsList: any[] = (() => {
            if (Array.isArray(e.selected_locations) && e.selected_locations.length > 0) {
              return e.selected_locations;
            }
            if (Array.isArray(e.location_ids) && e.location_ids.length > 0) {
              const matched = mrLocations.filter((l) => e.location_ids.includes(l.id));
              if (matched.length > 0) return matched;
            }
            if (e.route_batch_id || e.route_batch_code) {
              const foundBatch = allHqBatches.find(
                (b) => b.id === e.route_batch_id || b.batch_code === e.route_batch_code,
              );
              if (foundBatch?.locations && foundBatch.locations.length > 0) {
                return foundBatch.locations;
              }
              const matchedByBatch = mrLocations.filter(
                (l) =>
                  (l.batch_id && (l.batch_id === e.route_batch_id || l.batch_id === e.route_batch_code)) ||
                  (l.batch_code && l.batch_code.toLowerCase() === (e.route_batch_code || '').toLowerCase()),
              );
              if (matchedByBatch.length > 0) return matchedByBatch;
            }
            return [];
          })();

          const destinationName =
            e.destination || e.planned_area || e.route_batch_name || 'Field Territory';

          return (
            <View key={`${plan.id}-${e.id || i}`} style={styles.visitDetailCard}>
              {/* Card Top: Date & Work Type + Approval Status */}
              <View style={styles.visitHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {options?.approvedSequenceIndex !== undefined && (
                    <View style={{ backgroundColor: '#166534', paddingHorizontal: 6, paddingVertical: 2.5, borderRadius: 5 }}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: '#FFFFFF' }}>
                        #{options.approvedSequenceIndex + 1}
                      </Text>
                    </View>
                  )}
                  <View style={styles.visitDatePill}>
                    <Text style={styles.visitDateText}>📅 {formatDateDDMMYYYY(e.date)}</Text>
                  </View>
                  <View style={styles.visitWorkTypePill}>
                    <Text style={styles.visitWorkTypeText}>{e.work_type}</Text>
                  </View>
                </View>

                <View
                  style={[
                    styles.statusBadge,
                    isVisitApproved
                      ? { backgroundColor: '#DCFCE7', borderColor: '#86EFAC', borderWidth: 1 }
                      : isVisitRejected
                      ? { backgroundColor: '#FEE2E2', borderColor: '#FCA5A5', borderWidth: 1 }
                      : { backgroundColor: '#FEF3C7', borderColor: '#FCD34D', borderWidth: 1 },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBadgeText,
                      isVisitApproved
                        ? { color: '#15803D' }
                        : isVisitRejected
                        ? { color: '#B91C1C' }
                        : { color: '#B45309' },
                    ]}
                  >
                    ● {isVisitApproved ? 'Approved' : isVisitRejected ? 'Rejected' : 'Submitted (Pending Review)'}
                  </Text>
                </View>
              </View>

              {/* Planned Destination & Eye View Button */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                <Text style={[styles.visitDestTitle, { marginTop: 0, flex: 1, marginRight: 8 }]}>
                  📍 Destination: <Text style={{ color: '#0369A1' }}>{destinationName}</Text>
                </Text>
                <TouchableOpacity
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    backgroundColor: '#EFF6FF',
                    borderWidth: 1,
                    borderColor: '#BFDBFE',
                    paddingHorizontal: 8,
                    paddingVertical: 3.5,
                    borderRadius: 6,
                  }}
                  onPress={() => openViewLocationTasksModal(e, plan, locsList)}
                >
                  <Text style={{ fontSize: 13 }}>👁️</Text>
                  <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#1D4ED8' }}>
                    View Tasks ({locsList.length})
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.visitHqSub}>
                🏛️ HQ: {e.hq_name || activeHqName} {plan.month ? `• Plan Month: ${plan.month}` : ''}
              </Text>

              {/* Route Circuit & Mileage */}
              {e.route ? (
                <View style={styles.visitRouteBox}>
                  <Text style={styles.visitRouteCode}>
                    🛣️ {e.route_batch_code ? `${e.route_batch_code}: ` : ''}{e.route}
                  </Text>
                  <View style={styles.visitDistRow}>
                    <Text style={styles.visitDistBadge}>
                      🚗 Travel Distance: {e.distance_km || 0} km (Round Trip)
                    </Text>
                    {(() => {
                      const batchCode = e.route_batch_code || e.batch_code || '';
                      const dateStr = (e.date || '').slice(0, 10);
                      const matchedTasks = userTasks.filter((t: any) => {
                        const td = (t.date || t.created_at || '').slice(0, 10);
                        const matchD = !td || td === dateStr;
                        const matchB =
                          (batchCode && (t.batch_code === batchCode || t.route_batch_code === batchCode)) ||
                          (e.route_batch_id && (t.batch_id === e.route_batch_id || t.route_batch_id === e.route_batch_id));
                        return matchD && matchB;
                      });
                      const totalTasks = matchedTasks.length;
                      const completedTasks = matchedTasks.filter((t: any) => t.status === 'COMPLETED').length;
                      const isAllDone = totalTasks > 0 && completedTasks === totalTasks;

                      if (totalTasks === 0) return null;

                      return (
                        <View style={[styles.visitAmountBadge, { backgroundColor: isAllDone ? '#DCFCE7' : '#F1F5F9', borderColor: isAllDone ? '#86EFAC' : '#CBD5E1', borderWidth: 1 }]}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: isAllDone ? '#166534' : '#475569' }}>
                            {isAllDone ? '✅ 100% Tasks Completed' : `📋 Tasks: ${completedTasks}/${totalTasks} Completed`}
                          </Text>
                        </View>
                      );
                    })()}
                  </View>
                </View>
              ) : null}

              {/* Selected Batch Locations & Clinics */}
              {locsList.length > 0 && (
                <View style={styles.visitLocsBox}>
                  <Text style={styles.visitLocsTitle}>
                    🏥 Planned Doctors &amp; Clinics ({locsList.length}):
                  </Text>
                  <View style={styles.visitLocsTags}>
                    {locsList.map((loc: any, idx: number) => (
                      <View key={loc.id || idx} style={styles.visitLocChip}>
                        <Text style={styles.visitLocChipText}>
                          📍 {loc.name || loc.clinic} {loc.category ? `• ${loc.category}` : ''}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {/* KOL Dr & Activity Details */}
              <View style={styles.visitNotesBox}>
                <Text style={styles.visitDoctorText}>
                  👤 <Text style={{ fontWeight: '700' }}>KOL Dr:</Text> {e.planned_kol_drs || 'General Field Coverage'}
                </Text>
                <Text style={styles.visitActivityText}>
                  📝 <Text style={{ fontWeight: '700' }}>Task:</Text> {e.planned_activity || 'Doctor & Chemist Detailing'}
                </Text>
              </View>

              {/* Pending Deviation Request Notice */}
              {pendingCr && (
                <View style={styles.pendingCrBox}>
                  <Text style={styles.pendingCrTitle}>
                    ⏳ Deviation Request Pending Admin Review: {pendingCr.requested_batch_name || pendingCr.requested_area || 'Route Deviation'}
                  </Text>
                  <Text style={styles.pendingCrText}>
                    Reason: "{pendingCr.reason}"
                  </Text>
                </View>
              )}

              {/* Declined Deviation Request Notice */}
              {rejectedCr && !pendingCr && (
                <View style={[styles.pendingCrBox, { backgroundColor: '#FEE2E2', borderColor: '#FCA5A5' }]}>
                  <Text style={[styles.pendingCrTitle, { color: '#B91C1C' }]}>
                    ❌ Deviation Request Declined by Admin
                  </Text>
                  {rejectedCr.admin_remarks ? (
                    <Text style={[styles.pendingCrText, { color: '#991B1B' }]}>
                      Note: "{rejectedCr.admin_remarks}"
                    </Text>
                  ) : null}
                </View>
              )}

              {/* Action Footer */}
              {editStatus.canEdit && !isPlanApproved && !isVisitApproved ? (
                <View style={styles.unapprovedActionRow}>
                  <TouchableOpacity
                    style={styles.editVisitBtnNew}
                    onPress={() => handleOpenEditModal(plan, e)}
                  >
                    <Text style={styles.editVisitBtnTextNew}>✏️ Edit Visit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.removeVisitBtnNew}
                    onPress={() => handleDeletePunchedEntry(plan, e)}
                  >
                    <Text style={styles.removeVisitBtnTextNew}>🗑️ Remove Visit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.deviationActionBtn,
                      { flex: 1, marginTop: 0, paddingVertical: 6, minHeight: 32 },
                      pendingCr ? styles.deviationActionBtnDisabled : styles.deviationActionBtnActive,
                    ]}
                    onPress={() => !pendingCr && handleOpenRouteChangeModal(plan, e)}
                    disabled={Boolean(pendingCr)}
                  >
                    <Text style={pendingCr ? styles.deviationBtnTextDisabled : styles.deviationBtnTextActive}>
                      {pendingCr ? '⏳ Pending' : '🔄 Change Batch'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={[
                    styles.deviationActionBtn,
                    pendingCr ? styles.deviationActionBtnDisabled : styles.deviationActionBtnActive,
                  ]}
                  onPress={() => !pendingCr && handleOpenRouteChangeModal(plan, e)}
                  disabled={Boolean(pendingCr)}
                >
                  <Text style={pendingCr ? styles.deviationBtnTextDisabled : styles.deviationBtnTextActive}>
                    {pendingCr
                      ? '⏳ Deviation Request Pending Admin Review'
                      : '🔄 Request Route / Batch Change'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          );
        };

        return (
          <View style={styles.card}>
            <Text style={styles.cardHeader}>My Punched Tour Plans ({submittedPlans.length})</Text>
            <Text style={{ fontSize: 11.5, color: '#64748B', marginBottom: 10 }}>
              ⏱️ 24-Hour Rule: Unapproved plans can be edited or deleted within 24 hours of submission. Approved plans follow the scheduled date sequence and can be adjusted via Deviation Requests.
            </Text>

            {/* Unapproved vs Approved Sub-Tabs */}
            <View style={styles.tpStatusToggleBar}>
              <TouchableOpacity
                style={[
                  styles.tpStatusToggleBtn,
                  submittedStatusTab === 'UNAPPROVED' && styles.tpStatusToggleBtnUnapprovedActive,
                ]}
                onPress={() => setSubmittedStatusTab('UNAPPROVED')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.tpStatusToggleText,
                    submittedStatusTab === 'UNAPPROVED' && styles.tpStatusToggleTextUnapprovedActive,
                  ]}
                >
                  ⏳ Unapproved ({unapprovedVisitsCount})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.tpStatusToggleBtn,
                  submittedStatusTab === 'APPROVED' && styles.tpStatusToggleBtnApprovedActive,
                ]}
                onPress={() => setSubmittedStatusTab('APPROVED')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.tpStatusToggleText,
                    submittedStatusTab === 'APPROVED' && styles.tpStatusToggleTextApprovedActive,
                  ]}
                >
                  ✅ Approved ({approvedEntriesFlat.length})
                </Text>
              </TouchableOpacity>
            </View>

            {submittedPlans.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No punched plans found yet.</Text>
              </View>
            ) : submittedStatusTab === 'UNAPPROVED' ? (
              unapprovedPlanBuckets.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>No unapproved tour plan visits pending.</Text>
                  {approvedEntriesFlat.length > 0 && (
                    <TouchableOpacity
                      onPress={() => setSubmittedStatusTab('APPROVED')}
                      style={{
                        marginTop: 10,
                        backgroundColor: '#0F8B5A',
                        paddingHorizontal: 14,
                        paddingVertical: 8,
                        borderRadius: 8,
                      }}
                    >
                      <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                        View Approved Schedule ({approvedEntriesFlat.length}) →
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                unapprovedPlanBuckets.map(({ plan, entries }) => {
                  const editStatus = getPlanEditStatus(plan);
                  const isApproved = ['APPROVED', 'Approved'].includes(plan.status);
                  const isRejected = ['REJECTED', 'Rejected'].includes(plan.status);
                  return (
                    <View key={plan.id} style={styles.submittedCard}>
                      {/* Plan Top Header */}
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <View>
                          <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
                            Month: {plan.month}
                          </Text>
                          <Text style={{ fontSize: 10.5, color: '#64748B', marginTop: 2 }}>
                            Submitted: {formatDateDDMMYYYY(plan.submitted_at)}
                          </Text>
                        </View>

                        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                          <View style={[styles.statusBadge, { backgroundColor: editStatus.badgeBg }]}>
                            <Text style={[styles.statusBadgeText, { color: editStatus.badgeColor }]}>
                              {editStatus.badgeText}
                            </Text>
                          </View>

                          <View
                            style={[
                              styles.statusBadge,
                              isApproved
                                ? { backgroundColor: '#DCFCE7', borderColor: '#86EFAC', borderWidth: 1 }
                                : isRejected
                                ? { backgroundColor: '#FEE2E2', borderColor: '#FCA5A5', borderWidth: 1 }
                                : { backgroundColor: '#FEF3C7', borderColor: '#FCD34D', borderWidth: 1 },
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusBadgeText,
                                isApproved
                                  ? { color: '#15803D' }
                                  : isRejected
                                  ? { color: '#B91C1C' }
                                  : { color: '#B45309' },
                              ]}
                            >
                              ● {isApproved ? 'Approved' : isRejected ? 'Rejected' : 'Unapproved / Submitted'}
                            </Text>
                          </View>
                        </View>
                      </View>

                      {plan.remarks ? (
                        <Text style={{ fontSize: 11, color: '#334155', marginTop: 6, fontStyle: 'italic' }}>
                          Remarks: "{plan.remarks}"
                        </Text>
                      ) : null}

                      <View style={{ marginTop: 10, borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingTop: 10 }}>
                        {entries.map((e: any, i: number) => renderVisitCard(plan, e, i))}
                      </View>
                    </View>
                  );
                })
              )
            ) : (
              /* APPROVED TAB: Date Filter + Sorted Date Sequence */
              <View>
                <View style={styles.approvedFilterCard}>
                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 8,
                      marginBottom: 8,
                    }}
                  >
                    <Text
                      style={{
                        flex: 1,
                        minWidth: 160,
                        fontSize: 11,
                        fontWeight: '800',
                        color: '#166534',
                        textTransform: 'uppercase',
                      }}
                    >
                      Approved Schedule • Sorted Date Sequence
                    </Text>
                    <TouchableOpacity
                      onPress={() => setApprovedSortAsc((prev) => !prev)}
                      style={{
                        flexShrink: 0,
                        backgroundColor: '#DCFCE7',
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: '#86EFAC',
                      }}
                    >
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#166534' }}>
                        {approvedSortAsc ? 'Date ↑ Earliest' : 'Date ↓ Latest'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    <TouchableOpacity
                      onPress={() => setApprovedDateFilterMode('ALL')}
                      style={[
                        styles.approvedDateChip,
                        approvedDateFilterMode === 'ALL' && styles.approvedDateChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.approvedDateChipText,
                          approvedDateFilterMode === 'ALL' && styles.approvedDateChipTextActive,
                        ]}
                      >
                        All ({approvedEntriesFlat.length})
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => setApprovedDateFilterMode('TODAY')}
                      style={[
                        styles.approvedDateChip,
                        approvedDateFilterMode === 'TODAY' && styles.approvedDateChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.approvedDateChipText,
                          approvedDateFilterMode === 'TODAY' && styles.approvedDateChipTextActive,
                        ]}
                      >
                        Today ({todayApprovedCount})
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => setApprovedDateFilterMode('UPCOMING')}
                      style={[
                        styles.approvedDateChip,
                        approvedDateFilterMode === 'UPCOMING' && styles.approvedDateChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.approvedDateChipText,
                          approvedDateFilterMode === 'UPCOMING' && styles.approvedDateChipTextActive,
                        ]}
                      >
                        Upcoming ({upcomingApprovedCount})
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => setApprovedDateFilterMode('CUSTOM')}
                      style={[
                        styles.approvedDateChip,
                        approvedDateFilterMode === 'CUSTOM' && styles.approvedDateChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.approvedDateChipText,
                          approvedDateFilterMode === 'CUSTOM' && styles.approvedDateChipTextActive,
                        ]}
                      >
                        Pick Date
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {distinctApprovedDates.length > 0 && (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={{ marginTop: 8 }}
                    >
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {distinctApprovedDates.map((dIso) => {
                          const isPicked =
                            approvedDateFilterMode === 'CUSTOM' &&
                            toApiDateYYYYMMDD(approvedCustomDate) === dIso;
                          return (
                            <TouchableOpacity
                              key={dIso}
                              onPress={() => {
                                setApprovedCustomDate(dIso);
                                setApprovedDateFilterMode('CUSTOM');
                              }}
                              style={[
                                styles.approvedDateChip,
                                isPicked && styles.approvedDateChipActive,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.approvedDateChipText,
                                  isPicked && styles.approvedDateChipTextActive,
                                ]}
                              >
                                📅 {formatDateDDMMYYYY(dIso)}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </ScrollView>
                  )}

                  {approvedDateFilterMode === 'CUSTOM' && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
                      <TextInput
                        style={[styles.textInput, { flex: 1, backgroundColor: '#FFFFFF' }]}
                        value={approvedCustomDate}
                        onChangeText={setApprovedCustomDate}
                        placeholder="YYYY-MM-DD or DD-MM-YYYY"
                        placeholderTextColor="#94A3B8"
                      />
                      <TouchableOpacity
                        onPress={() => {
                          setApprovedCustomDate('');
                          setApprovedDateFilterMode('ALL');
                        }}
                        style={{ backgroundColor: '#1E293B', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 6 }}
                      >
                        <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '700' }}>Reset</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                {filteredApprovedEntries.length === 0 ? (
                  <View style={styles.emptyBox}>
                    <Text style={styles.emptyText}>
                      {approvedEntriesFlat.length === 0
                        ? 'No approved tour plan visits yet.'
                        : 'No approved visits match the selected date filter.'}
                    </Text>
                    {approvedEntriesFlat.length > 0 && approvedDateFilterMode !== 'ALL' && (
                      <TouchableOpacity
                        onPress={() => setApprovedDateFilterMode('ALL')}
                        style={{
                          marginTop: 10,
                          backgroundColor: '#0F8B5A',
                          paddingHorizontal: 14,
                          paddingVertical: 8,
                          borderRadius: 8,
                        }}
                      >
                        <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                          Show All Approved ({approvedEntriesFlat.length})
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : (
                  filteredApprovedEntries.map((item, idx) =>
                    renderVisitCard(item.plan, item.entry, idx, { approvedSequenceIndex: idx }),
                  )
                )}
              </View>
            )}
          </View>
        );
      })()}
    </ScrollView>

      {/* Calendar Picker Modal */}
      {isCalendarOpen && (
        <Modal
          visible={isCalendarOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setIsCalendarOpen(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.calendarModalBox}>
              {/* Calendar Month & Year Navigation Header */}
              <View style={styles.calHeader}>
                <TouchableOpacity onPress={handlePrevMonth} style={styles.calNavBtn}>
                  <Text style={styles.calNavBtnText}>◀</Text>
                </TouchableOpacity>

                <Text style={styles.calMonthTitle}>
                  {MONTH_NAMES[calendarMonth]} {calendarYear}
                </Text>

                <TouchableOpacity onPress={handleNextMonth} style={styles.calNavBtn}>
                  <Text style={styles.calNavBtnText}>▶</Text>
                </TouchableOpacity>
              </View>

              {/* Day of Week Row */}
              <View style={styles.calWeekRow}>
                {DAY_NAMES.map((d) => (
                  <Text key={d} style={styles.calWeekText}>{d}</Text>
                ))}
              </View>

              {/* Day Grid */}
              <View style={styles.calGrid}>
                {blankDays.map((b) => (
                  <View key={`b-${b}`} style={styles.calBlankCell} />
                ))}

                {calendarDays.map((day) => {
                  const selected = isSelectedDay(day);
                  const currentToday = isToday(day);
                  return (
                    <TouchableOpacity
                      key={`d-${day}`}
                      onPress={() => handleSelectDay(day)}
                      style={[
                        styles.calDayCell,
                        selected && styles.calDaySelected,
                        !selected && currentToday && styles.calDayToday,
                      ]}
                    >
                      <Text
                        style={[
                          styles.calDayText,
                          selected && styles.calDayTextSelected,
                          !selected && currentToday && styles.calDayTextToday,
                        ]}
                      >
                        {day}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Calendar Footer Shortcuts */}
              <View style={styles.calFooter}>
                <TouchableOpacity style={styles.calTodayBtn} onPress={handleSelectToday}>
                  <Text style={styles.calTodayBtnText}>Select Today</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.calCloseBtn} onPress={() => setIsCalendarOpen(false)}>
                  <Text style={styles.calCloseBtnText}>Close</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* 24-HOUR EDIT TOUR PLAN MODAL */}
      {isEditModalOpen && editingPlan && (
        <Modal
          visible={isEditModalOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setIsEditModalOpen(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.calendarModalBox, { maxWidth: 380, maxHeight: '90%' }]}>
              <ScrollView showsVerticalScrollIndicator={false}>
                {/* Header */}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <View>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: '#0F172A' }}>
                      ✏️ Change / Edit Tour Plan
                    </Text>
                    <Text style={{ fontSize: 10.5, color: '#0F8B5A', fontWeight: '700', marginTop: 2 }}>
                      {getPlanEditStatus(editingPlan).badgeText}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setIsEditModalOpen(false)} style={{ padding: 4 }}>
                    <Text style={{ fontSize: 16, color: '#64748B', fontWeight: '800' }}>✕</Text>
                  </TouchableOpacity>
                </View>

                {/* Edit Date */}
                <Text style={styles.fieldLabel}>Planned Visit Date (DD-MM-YYYY):</Text>
                <TextInput
                  style={styles.textInput}
                  value={editDate}
                  onChangeText={setEditDate}
                  placeholder="DD-MM-YYYY"
                />

                {/* Fixed Assigned Headquarters (HQ) */}
                <Text style={styles.fieldLabel}>Headquarters (HQ):</Text>
                <View
                  style={[
                    styles.dropdownBox,
                    {
                      backgroundColor: '#F1F5F9',
                      borderColor: '#CBD5E1',
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    },
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[styles.dropdownText, { color: '#0F172A', fontWeight: '800', flexShrink: 1 }]} numberOfLines={1}>
                      {hqs.find((h) => h.id === editHqId)?.name || activeHqName}
                      {hqs.find((h) => h.id === editHqId)?.state ? ` (${hqs.find((h) => h.id === editHqId)?.state})` : ''}
                    </Text>
                  </View>
                  <View style={{ backgroundColor: '#E2E8F0', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4, flexShrink: 0 }}>
                    <Text style={{ fontSize: 10, fontWeight: '800', color: '#475569' }}>ASSIGNED HQ</Text>
                  </View>
                </View>

                {/* Edit Destination / Area */}
                <Text style={styles.fieldLabel}>Planned Destination / Area:</Text>
                <View style={styles.destinationInputRow}>
                  <TextInput
                    style={[styles.textInput, { flex: 1 }]}
                    value={editArea}
                    onChangeText={(text) => {
                      setEditArea(text);
                      fetchEditBatchSuggestions(text, editHqId);
                    }}
                    placeholder="Destination (e.g. Jaisinghnagar)"
                  />
                  <TouchableOpacity
                    style={styles.pickAreaBtn}
                    activeOpacity={0.7}
                    onPress={() =>
                      setPickerModal({
                        visible: true,
                        title: 'Edit Planned Area',
                        options: getStoredAreasForHq(editHqId).map((area) => ({
                          label: area,
                          value: area,
                        })),
                        selectedValue: editArea,
                        onSelect: (val) => {
                          setEditArea(val);
                          fetchEditBatchSuggestions(val, editHqId);
                        },
                      })
                    }
                  >
                    <Text style={styles.pickAreaBtnText}>📍 Select ▼</Text>
                  </TouchableOpacity>
                </View>

                {/* Edit Route Batch Suggestion Card */}
                <View style={[styles.routeBatchCard, { marginTop: 8 }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <Text style={styles.routeBatchTitle}>🛣️ Route Batch &amp; Travel Distance</Text>
                    <TouchableOpacity
                      style={styles.changeBatchBtn}
                      activeOpacity={0.7}
                      onPress={handleOpenEditBatchPicker}
                    >
                      <Text style={styles.changeBatchBtnText}>🔄 Change Batch</Text>
                    </TouchableOpacity>
                  </View>
                  {isLoadingEditBatches && <ActivityIndicator size="small" color="#1A3C6E" />}

                  {editSelectedBatch ? (
                    <View style={[styles.activeBatchSummary, { marginTop: 4 }]}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={styles.activeBatchSummaryTitle}>
                          Selected: <Text style={{ fontWeight: '800' }}>{editSelectedBatch.batch_code}</Text>
                        </Text>
                        <TouchableOpacity
                          onPress={handleOpenEditBatchPicker}
                          style={{ paddingHorizontal: 6, paddingVertical: 2, backgroundColor: '#E0F2FE', borderRadius: 4 }}
                        >
                          <Text style={{ fontSize: 10, color: '#0369A1', fontWeight: '700' }}>Edit ✏️</Text>
                        </TouchableOpacity>
                      </View>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#0369A1', marginTop: 2 }}>
                        {editSelectedBatch.distance_km} km one-way • {editSelectedBatch.distance_km * 2} km round-trip
                      </Text>
                      {editSelectedBatch.route ? (
                        <Text style={{ fontSize: 10.5, color: '#475569', marginTop: 2 }}>
                          Route: {editSelectedBatch.route}
                        </Text>
                      ) : null}
                    </View>
                  ) : (
                    <View style={{ paddingVertical: 4 }}>
                      <Text style={{ fontSize: 10.5, color: '#64748B' }}>
                        No predefined batch for '{editArea}'. Center-to-boundary direct distance applies.
                      </Text>
                      <TouchableOpacity
                        style={{ marginTop: 6, alignSelf: 'flex-start' }}
                        onPress={handleOpenEditBatchPicker}
                      >
                        <Text style={{ fontSize: 11, color: '#0284C7', fontWeight: '700' }}>+ Assign a Route Batch</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {editAvailableBatches.length > 0 && (
                    <View style={{ marginTop: 8, borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingTop: 6 }}>
                      <Text style={styles.routeBatchSub}>
                        {editAvailableBatches.length === 1
                          ? `✓ Suggested batch for '${editArea}':`
                          : `✓ ${editAvailableBatches.length} batches match '${editArea}':`}
                      </Text>
                      {editAvailableBatches.map((b) => {
                        const isSelected = editSelectedBatch?.id === b.id;
                        return (
                          <TouchableOpacity
                            key={b.id}
                            style={[styles.batchOptionCard, isSelected && styles.batchOptionCardSelected, { marginTop: 4 }]}
                            onPress={() => setEditSelectedBatch(b)}
                          >
                            <View style={styles.batchCardTop}>
                              <Text style={[styles.batchCodeText, isSelected && styles.batchCodeTextSelected]}>
                                {b.batch_code}
                              </Text>
                              <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#0369A1' }}>
                                {b.distance_km} km (One-Way) • {b.distance_km * 2} km (Round-Trip)
                              </Text>
                            </View>
                            <Text style={{ fontSize: 10.5, color: '#475569', marginTop: 2 }}>
                              {b.route}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>

                {/* Edit Work Type Dropdown */}
                <Text style={styles.fieldLabel}>Type of Work:</Text>
                <TouchableOpacity
                  style={styles.dropdownBox}
                  activeOpacity={0.7}
                  onPress={() =>
                    setPickerModal({
                      visible: true,
                      title: 'Edit Type of Work',
                      options: WORK_TYPES.map((wt) => ({
                        label: wt,
                        value: wt,
                      })),
                      selectedValue: editWorkType,
                      onSelect: (val) => setEditWorkType(val),
                    })
                  }
                >
                  <Text style={styles.dropdownText} numberOfLines={1}>
                    {editWorkType || 'Select Work Type'}
                  </Text>
                  <Text style={styles.dropdownChevron}>▼</Text>
                </TouchableOpacity>

                {/* Edit Doctor Name */}
                <Text style={styles.fieldLabel}>PLANNED KOL DRS (Name):</Text>
                <TextInput
                  style={styles.textInput}
                  value={editDoctor}
                  onChangeText={setEditDoctor}
                  placeholder="Doctor name or leave empty"
                />

                {/* Edit Planned Activity */}
                <Text style={styles.fieldLabel}>PLANNED ACTIVITY (Specify):</Text>
                <TextInput
                  style={[styles.textInput, { height: 48 }]}
                  value={editActivity}
                  onChangeText={setEditActivity}
                  placeholder="Activity details or leave empty"
                  multiline
                />

                {/* Action Buttons */}
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                  <TouchableOpacity
                    style={[styles.calCloseBtn, { flex: 1, alignItems: 'center' }]}
                    onPress={() => setIsEditModalOpen(false)}
                  >
                    <Text style={styles.calCloseBtnText}>Cancel</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.submitPlanBtn, { flex: 2, marginTop: 0, paddingVertical: 10 }]}
                    onPress={handleSaveEditedPlan}
                    disabled={isSavingEdit}
                  >
                    {isSavingEdit ? (
                      <ActivityIndicator color="#FFFFFF" />
                    ) : (
                      <Text style={styles.submitPlanBtnText}>Save Changes ✓</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}

      {/* Reusable Native Dropdown Selection Modal */}
      <Modal
        visible={pickerModal.visible}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerModal((prev) => ({ ...prev, visible: false }))}
      >
        <TouchableOpacity
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => setPickerModal((prev) => ({ ...prev, visible: false }))}
        >
          <View style={styles.pickerContainer}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>{pickerModal.title}</Text>
              <TouchableOpacity
                onPress={() => setPickerModal((prev) => ({ ...prev, visible: false }))}
                style={styles.pickerCloseBtn}
              >
                <Text style={styles.pickerCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator>
              {pickerModal.options.map((opt) => {
                const isSelected = opt.value === pickerModal.selectedValue;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[styles.pickerItem, isSelected && styles.pickerItemSelected]}
                    onPress={() => {
                      pickerModal.onSelect(opt.value);
                      setPickerModal((prev) => ({ ...prev, visible: false }));
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.pickerItemLabel,
                          isSelected && styles.pickerItemLabelSelected,
                        ]}
                      >
                        {opt.label}
                      </Text>
                      {opt.sublabel ? (
                        <Text style={styles.pickerItemSublabel}>{opt.sublabel}</Text>
                      ) : null}
                    </View>
                    {isSelected ? (
                      <Text style={styles.pickerItemCheck}>✓</Text>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Multi-Location Dropdown Picker Modal */}
      <Modal
        visible={locPickerModal.visible}
        transparent
        animationType="fade"
        onRequestClose={() => setLocPickerModal((prev) => ({ ...prev, visible: false }))}
      >
        <TouchableOpacity
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => setLocPickerModal((prev) => ({ ...prev, visible: false }))}
        >
          <View style={[styles.pickerContainer, { maxHeight: '80%' }]}>
            <View style={styles.pickerHeader}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.pickerTitle}>{locPickerModal.title}</Text>
                <Text style={{ fontSize: 10.5, color: '#64748B', marginTop: 2 }}>
                  Check/uncheck doctors &amp; clinics to add to this planned date.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setLocPickerModal((prev) => ({ ...prev, visible: false }))}
                style={styles.pickerCloseBtn}
              >
                <Text style={styles.pickerCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Quick Actions Bar */}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingHorizontal: 4 }}>
              <TouchableOpacity
                onPress={() => {
                  const allIds = locPickerModal.locations.map((l) => l.id);
                  if (locPickerModal.targetMode === 'EDIT_RC') {
                    setRcSelectedLocIds((prev) => Array.from(new Set([...prev, ...allIds])));
                  } else {
                    setSelectedLocationIds((prev) => {
                      const next = Array.from(new Set([...prev, ...allIds]));
                      const names = mrLocations.filter((l) => next.includes(l.id)).map((l) => l.name || l.clinic);
                      setKolDrsName(names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3} more` : ''));
                      return next;
                    });
                  }
                }}
                style={{ paddingHorizontal: 8, paddingVertical: 4, backgroundColor: '#EFF6FF', borderRadius: 4, borderWidth: 1, borderColor: '#BFDBFE' }}
              >
                <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#1D4ED8' }}>☑️ Select All</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  const curIds = locPickerModal.locations.map((l) => l.id);
                  if (locPickerModal.targetMode === 'EDIT_RC') {
                    setRcSelectedLocIds((prev) => prev.filter((id) => !curIds.includes(id)));
                  } else {
                    setSelectedLocationIds((prev) => {
                      const next = prev.filter((id) => !curIds.includes(id));
                      const names = mrLocations.filter((l) => next.includes(l.id)).map((l) => l.name || l.clinic);
                      setKolDrsName(names.length > 0 ? names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3} more` : '') : '');
                      return next;
                    });
                  }
                }}
                style={{ paddingHorizontal: 8, paddingVertical: 4, backgroundColor: '#FEF2F2', borderRadius: 4, borderWidth: 1, borderColor: '#FCA5A5' }}
              >
                <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#DC2626' }}>⬜ Deselect All</Text>
              </TouchableOpacity>
            </View>

            {/* Search Input for Locations */}
            {locPickerModal.locations.length > 5 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#F1F5F9', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, marginBottom: 8 }}>
                <Text style={{ fontSize: 12, marginRight: 4 }}>🔍</Text>
                <TextInput
                  style={{ flex: 1, fontSize: 12, color: '#0F172A', paddingVertical: 2 }}
                  value={locPickerModal.searchQuery}
                  onChangeText={(q) => setLocPickerModal((prev) => ({ ...prev, searchQuery: q }))}
                  placeholder="Filter locations by name or clinic..."
                  placeholderTextColor="#94A3B8"
                />
              </View>
            )}

            {/* Scrollable Locations List */}
            <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator>
              {(() => {
                const q = locPickerModal.searchQuery.toLowerCase().trim();
                const filtered = locPickerModal.locations.filter((l) => {
                  if (!q) return true;
                  const n = (l.name || l.clinic || '').toLowerCase();
                  const a = (l.address || '').toLowerCase();
                  return n.includes(q) || a.includes(q);
                });

                if (filtered.length === 0) {
                  return (
                    <View style={{ padding: 20, alignItems: 'center' }}>
                      <Text style={{ fontSize: 12, color: '#64748B' }}>
                        {locPickerModal.locations.length === 0
                          ? 'No locations available in this selection.'
                          : `No locations match "${locPickerModal.searchQuery}"`}
                      </Text>
                    </View>
                  );
                }

                return filtered.map((loc) => {
                  const isChecked =
                    locPickerModal.targetMode === 'EDIT_RC'
                      ? rcSelectedLocIds.includes(loc.id)
                      : selectedLocationIds.includes(loc.id);

                  return (
                    <TouchableOpacity
                      key={loc.id}
                      style={[styles.pickerItem, isChecked && styles.pickerItemSelected, { paddingVertical: 8 }]}
                      onPress={() => {
                        if (locPickerModal.targetMode === 'EDIT_RC') {
                          setRcSelectedLocIds((prev) =>
                            isChecked ? prev.filter((id) => id !== loc.id) : [...prev, loc.id]
                          );
                        } else {
                          let nextIds: string[];
                          if (isChecked) {
                            nextIds = selectedLocationIds.filter((id) => id !== loc.id);
                          } else {
                            nextIds = [...selectedLocationIds, loc.id];
                          }
                          setSelectedLocationIds(nextIds);
                          const names = mrLocations.filter((l) => nextIds.includes(l.id)).map((l) => l.name || l.clinic);
                          if (names.length > 0) {
                            setKolDrsName(names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3} more` : ''));
                          } else {
                            setKolDrsName('');
                          }
                        }
                      }}
                    >
                      <View style={{ marginRight: 8 }}>
                        <Text style={{ fontSize: 15 }}>{isChecked ? '☑️' : '⬜'}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.pickerItemLabel,
                            isChecked && styles.pickerItemLabelSelected,
                            { fontSize: 12.5 },
                          ]}
                        >
                          {loc.name || loc.clinic}
                        </Text>
                        <Text style={styles.pickerItemSublabel}>
                          {loc.category || 'CLINIC'} • {loc.address || 'Field Location'}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                });
              })()}
            </ScrollView>

            <TouchableOpacity
              onPress={() => setLocPickerModal((prev) => ({ ...prev, visible: false }))}
              style={{ backgroundColor: '#1E40AF', paddingVertical: 10, borderRadius: 8, alignItems: 'center', marginTop: 10 }}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 12.5 }}>
                ✓ Done ({(locPickerModal.targetMode === 'EDIT_RC' ? rcSelectedLocIds : selectedLocationIds).length} Selected)
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Eye Icon Modal: Assigned Locations & Tasks Status */}
      <Modal
        visible={viewLocTasksModal.visible}
        transparent
        animationType="fade"
        onRequestClose={() => setViewLocTasksModal((prev) => ({ ...prev, visible: false }))}
      >
        <TouchableOpacity
          style={styles.pickerOverlay}
          activeOpacity={1}
          onPress={() => setViewLocTasksModal((prev) => ({ ...prev, visible: false }))}
        >
          <View style={[styles.pickerContainer, { maxHeight: '82%' }]}>
            <View style={styles.pickerHeader}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.pickerTitle}>👁️ Assigned Locations &amp; Tasks</Text>
                <Text style={{ fontSize: 10.5, color: '#64748B', marginTop: 2 }}>
                  📅 {formatDateDDMMYYYY(viewLocTasksModal.date)} • 📍 {viewLocTasksModal.destination}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setViewLocTasksModal((prev) => ({ ...prev, visible: false }))}
                style={styles.pickerCloseBtn}
              >
                <Text style={styles.pickerCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Circuit / Route pill */}
            <View style={{ backgroundColor: '#F1F5F9', padding: 8, borderRadius: 6, marginBottom: 10 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#334155' }}>
                🛣️ Route: {viewLocTasksModal.route}
              </Text>
              <Text style={{ fontSize: 10.5, color: viewLocTasksModal.isApproved ? '#15803D' : '#B45309', fontWeight: '700', marginTop: 2 }}>
                Status: {viewLocTasksModal.isApproved ? '● Plan Approved' : '⏳ Submitted (Pending Approval)'}
              </Text>
            </View>

            <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator>
              {(() => {
                const dateClean = (viewLocTasksModal.date || '').slice(0, 10);
                const entryId = viewLocTasksModal.entry?.id;

                // Find tasks matching this date / entry
                const matchedTasks = userTasks.filter((t: any) => {
                  const matchId = entryId && (t.tp_entry_id === entryId || t.tp_entry_id === viewLocTasksModal.entry?.entry_id);
                  const td = (t.date || t.created_at || '').slice(0, 10);
                  const matchDate = td === dateClean;
                  return matchId || (matchDate && t.source === 'TourPlan');
                });

                if (viewLocTasksModal.locations.length === 0 && matchedTasks.length === 0) {
                  return (
                    <View style={{ padding: 20, alignItems: 'center' }}>
                      <Text style={{ fontSize: 12, color: '#64748B', textAlign: 'center' }}>
                        📍 Direct Area travel to {viewLocTasksModal.destination}. No individual clinics pre-assigned.
                      </Text>
                    </View>
                  );
                }

                return (
                  <View style={{ gap: 8 }}>
                    {viewLocTasksModal.locations.map((loc: any, idx: number) => {
                      const locName = loc.name || loc.clinic;
                      const task = matchedTasks.find((t: any) =>
                        t.location_id === loc.id ||
                        (t.location_name && locName && t.location_name.toLowerCase().trim() === locName.toLowerCase().trim())
                      );

                      return (
                        <View
                          key={loc.id || idx}
                          style={{
                            backgroundColor: task ? '#F0FDF4' : '#F8FAFC',
                            borderWidth: 1,
                            borderColor: task ? '#86EFAC' : '#E2E8F0',
                            borderRadius: 8,
                            padding: 10,
                          }}
                        >
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <View style={{ flex: 1, marginRight: 8 }}>
                              <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#0F172A' }}>
                                🏥 {locName}
                              </Text>
                              <Text style={{ fontSize: 10.5, color: '#64748B', marginTop: 2 }}>
                                {loc.category || 'CLINIC'} • {loc.address || 'Field Location'}
                              </Text>
                            </View>
                            {task ? (
                              <View style={{ backgroundColor: task.status === 'COMPLETED' ? '#DCFCE7' : '#DBEAFE', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                                <Text style={{ fontSize: 10, fontWeight: '800', color: task.status === 'COMPLETED' ? '#15803D' : '#1D4ED8' }}>
                                  ● {task.status}
                                </Text>
                              </View>
                            ) : (
                              <View style={{ backgroundColor: '#FEF3C7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                                <Text style={{ fontSize: 10, fontWeight: '700', color: '#92400E' }}>
                                  ⏳ Plan Pending
                                </Text>
                              </View>
                            )}
                          </View>

                          {task ? (
                            <View style={{ marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#BBF7D0' }}>
                              <Text style={{ fontSize: 11, fontWeight: '700', color: '#166534' }}>
                                ✓ Task Taken &amp; Active in Agenda
                              </Text>
                              <Text style={{ fontSize: 10, color: '#15803D', marginTop: 1 }}>
                                Task: "{task.title}" • Time: {task.time || 'Anytime'} • 50m Geofence Active
                              </Text>
                            </View>
                          ) : (
                            <Text style={{ fontSize: 10, color: '#92400E', marginTop: 4 }}>
                              Task will be automatically added to your agenda once this Tour Plan is approved by Admin.
                            </Text>
                          )}
                        </View>
                      );
                    })}

                    {/* Any matched tasks not in the locations list */}
                    {matchedTasks
                      .filter((t: any) => !viewLocTasksModal.locations.some((l: any) => l.id === t.location_id || (t.location_name && (l.name || l.clinic) && t.location_name.toLowerCase().trim() === (l.name || l.clinic).toLowerCase().trim())))
                      .map((t: any) => (
                        <View
                          key={t.id}
                          style={{
                            backgroundColor: '#F0FDF4',
                            borderWidth: 1,
                            borderColor: '#86EFAC',
                            borderRadius: 8,
                            padding: 10,
                          }}
                        >
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#0F172A' }}>
                              📍 {t.location_name || t.title}
                            </Text>
                            <View style={{ backgroundColor: t.status === 'COMPLETED' ? '#DCFCE7' : '#DBEAFE', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                              <Text style={{ fontSize: 10, fontWeight: '800', color: t.status === 'COMPLETED' ? '#15803D' : '#1D4ED8' }}>
                                ● {t.status}
                              </Text>
                            </View>
                          </View>
                          <Text style={{ fontSize: 10.5, color: '#166534', fontWeight: '700', marginTop: 4 }}>
                            ✓ Active Task: "{t.title}" • Time: {t.time || 'Anytime'}
                          </Text>
                        </View>
                      ))}
                  </View>
                );
              })()}
            </ScrollView>

            <TouchableOpacity
              onPress={() => setViewLocTasksModal((prev) => ({ ...prev, visible: false }))}
              style={{ backgroundColor: '#1E40AF', paddingVertical: 10, borderRadius: 8, alignItems: 'center', marginTop: 10 }}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 12.5 }}>
                ✕ Close
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
      {/* Browse All Assigned Batches Modal */}
      {isAllBatchesModalOpen && (
        <Modal
          visible={isAllBatchesModalOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setIsAllBatchesModalOpen(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.calendarModalBox, { maxWidth: 390, maxHeight: '85%' }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#0F172A' }}>
                  All Assigned Batches for {activeHqName} ({allHqBatches.length})
                </Text>
                <TouchableOpacity onPress={() => setIsAllBatchesModalOpen(false)}>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#64748B' }}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView showsVerticalScrollIndicator style={{ maxHeight: 380 }}>
                {allHqBatches.length === 0 ? (
                  <Text style={{ fontSize: 12, color: '#64748B', textAlign: 'center', marginVertical: 20 }}>
                    No route batches assigned for {activeHqName}.
                  </Text>
                ) : (
                  allHqBatches.map((b) => {
                    const isPending = b.status === 'PENDING_APPROVAL';
                    const isRejected = b.status === 'REJECTED';
                    const isSelected = selectedBatch?.id === b.id;
                    return (
                    <TouchableOpacity
                      key={b.id}
                      style={[
                        styles.batchOptionCard,
                        isSelected && styles.batchOptionCardSelected,
                        isPending && { backgroundColor: '#FEFCE8', borderColor: '#FACC15' },
                        isRejected && { backgroundColor: '#FEE2E2', borderColor: '#FCA5A5' },
                        { marginBottom: 8 },
                      ]}
                      onPress={() => {
                        if (isPending) {
                          Alert.alert('Pending Review', 'This proposed route batch is currently under Admin review. It will become available once approved.');
                          return;
                        }
                        if (isRejected) {
                          Alert.alert('Declined', 'This proposed route batch was declined by Admin.');
                          return;
                        }
                        setSelectedBatch(isSelected ? null : b);
                        if (!selectedArea.trim() && !isSelected) {
                          const termStop =
                            b.route_stops && b.route_stops.length > 0
                              ? b.route_stops[b.route_stops.length - 1]
                              : b.name || '';
                          if (termStop) setSelectedArea(termStop);
                        }
                        setIsAllBatchesModalOpen(false);
                      }}
                    >
                      <View style={styles.batchCardTop}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                          <Text style={styles.batchCodeText}>{b.batch_code}</Text>
                          {isPending && (
                            <View style={{ backgroundColor: '#FEF08A', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 10 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#854D0E' }}>⏳ PENDING ADMIN REVIEW</Text>
                            </View>
                          )}
                          {isRejected && (
                            <View style={{ backgroundColor: '#FEE2E2', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 10 }}>
                              <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#991B1B' }}>✕ DECLINED</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.distPillText}>{b.distance_km} km</Text>
                      </View>
                      <Text style={{ fontSize: 11, color: '#334155', marginTop: 4 }}>
                        {b.route}
                      </Text>
                      <Text style={{ fontSize: 11, color: '#0369A1', fontWeight: '700', marginTop: 4 }}>
                        🔄 Two-Way Round Trip: {b.distance_km * 2} km
                      </Text>
                    </TouchableOpacity>
                  );
                })
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
      {/* Route Change Request Modal */}
      {isRouteChangeModalOpen && rcTargetEntry && (
        <Modal
          visible={isRouteChangeModalOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setIsRouteChangeModalOpen(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.calendarModalBox, { maxWidth: 390, maxHeight: '90%' }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#0F172A' }}>
                  🔄 Request Route Change
                </Text>
                <TouchableOpacity onPress={() => setIsRouteChangeModalOpen(false)}>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#64748B' }}>✕</Text>
                </TouchableOpacity>
              </View>

              <Text style={{ fontSize: 11.5, color: '#64748B', marginBottom: 10 }}>
                Date: <Text style={{ fontWeight: 'bold' }}>{formatDateDDMMYYYY(rcTargetEntry.date)}</Text> • Current Route: <Text style={{ fontWeight: 'bold' }}>{rcTargetEntry.route_batch_name || rcTargetEntry.planned_area}</Text>
              </Text>

              <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={true}>
                <Text style={styles.fieldLabel}>Planned Area / Destination:</Text>
                <TextInput
                  style={[styles.textInput, { height: 40, marginBottom: 10 }]}
                  placeholder="e.g. Manpur / Town Market"
                  value={rcRequestedArea}
                  onChangeText={setRcRequestedArea}
                />

                <Text style={styles.fieldLabel}>Select New Route Batch (Optional):</Text>
                <TouchableOpacity
                  style={{
                    borderWidth: 1,
                    borderColor: rcRequestedBatch ? '#0284C7' : '#CBD5E1',
                    backgroundColor: rcRequestedBatch ? '#F0F9FF' : '#FFFFFF',
                    borderRadius: 8,
                    padding: 10,
                    marginBottom: 10,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                  activeOpacity={0.7}
                  onPress={() => {
                    setPickerModal({
                      visible: true,
                      title: 'Select Route Batch for Deviation',
                      options: [
                        { label: 'None / Freeform Area', value: '', sublabel: 'Clear selected batch circuit' },
                        ...allHqBatches.map((b) => ({
                          label: `[${b.batch_code}] ${b.name}`,
                          value: b.id,
                          sublabel: `${b.distance_km} km one-way (${b.distance_km * 2} km round-trip) • ${b.route}`,
                        })),
                      ],
                      selectedValue: rcRequestedBatch?.id || '',
                      onSelect: (val) => {
                        if (!val) {
                          setRcRequestedBatch(null);
                        } else {
                          const found = allHqBatches.find((b) => b.id === val);
                          if (found) {
                            setRcRequestedBatch(found);
                            if (!rcRequestedArea) setRcRequestedArea(found.name);
                            if (found.locations && found.locations.length > 0) {
                              const bLocIds = found.locations.map((l: any) => l.id);
                              setRcSelectedLocIds((prev) => Array.from(new Set([...prev, ...bLocIds])));
                            }
                          }
                        }
                      },
                    });
                  }}
                >
                  <View style={{ flex: 1 }}>
                    {rcRequestedBatch ? (
                      <>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: '#0369A1' }}>
                          [{rcRequestedBatch.batch_code}] {rcRequestedBatch.name}
                        </Text>
                        <Text style={{ fontSize: 10.5, color: '#475569', marginTop: 2 }}>
                          {rcRequestedBatch.distance_km} km one-way ({rcRequestedBatch.distance_km * 2} km round-trip) • {rcRequestedBatch.route}
                        </Text>
                      </>
                    ) : (
                      <Text style={{ fontSize: 12.5, color: '#64748B' }}>
                        Tap to choose a Route Batch from dropdown ▼
                      </Text>
                    )}
                  </View>
                  {rcRequestedBatch ? (
                    <TouchableOpacity
                      onPress={() => setRcRequestedBatch(null)}
                      style={{ paddingHorizontal: 6, paddingVertical: 2, backgroundColor: '#E2E8F0', borderRadius: 4, marginLeft: 6 }}
                    >
                      <Text style={{ fontSize: 10, color: '#475569', fontWeight: '700' }}>✕ Clear</Text>
                    </TouchableOpacity>
                  ) : (
                    <Text style={{ fontSize: 14, color: '#64748B' }}>▼</Text>
                  )}
                </TouchableOpacity>

                {mrLocations && mrLocations.length > 0 && (() => {
                  const batchLocs = rcRequestedBatch
                    ? mrLocations.filter((loc) => {
                        const matchesId = loc.batch_id && (loc.batch_id === rcRequestedBatch.id || loc.batch_id === rcRequestedBatch.batch_code);
                        const matchesCode = loc.batch_code && loc.batch_code.toLowerCase() === (rcRequestedBatch.batch_code || '').toLowerCase();
                        const isInList = rcRequestedBatch.location_ids && rcRequestedBatch.location_ids.includes(loc.id);
                        const inBatchLocs = rcRequestedBatch.locations && rcRequestedBatch.locations.some((bl: any) => bl.id === loc.id);
                        return Boolean(matchesId || matchesCode || isInList || inBatchLocs);
                      })
                    : [];

                  // Only show other locations when NO batch is selected
                  const otherLocs = !rcRequestedBatch ? mrLocations : [];

                  return (
                    <View style={{ marginBottom: 10 }}>
                      <Text style={styles.fieldLabel}>
                        Select Planned Doctors / Locations ({rcSelectedLocIds.length} selected):
                      </Text>

                      {rcRequestedBatch && batchLocs.length > 0 && (
                        <View style={{ marginBottom: 6 }}>
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#0369A1', marginBottom: 4 }}>
                            📍 Associated with [{rcRequestedBatch.batch_code}] ({batchLocs.length}):
                          </Text>
                          {batchLocs.map((loc) => {
                            const isChecked = rcSelectedLocIds.includes(loc.id);
                            return (
                              <TouchableOpacity
                                key={loc.id}
                                onPress={() => {
                                  setRcSelectedLocIds((prev) =>
                                    isChecked ? prev.filter((id) => id !== loc.id) : [...prev, loc.id],
                                  );
                                }}
                                style={[
                                  styles.batchOptionCard,
                                  isChecked && styles.batchOptionCardSelected,
                                  { marginBottom: 5, paddingVertical: 6, paddingHorizontal: 10 },
                                ]}
                              >
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                  <Text style={{ fontSize: 13 }}>{isChecked ? '☑️' : '⬜'}</Text>
                                  <Text style={[{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }, isChecked && { color: '#0F8B5A' }]}>
                                    {loc.name || loc.clinic}
                                  </Text>
                                </View>
                                <Text style={{ fontSize: 9.5, color: '#64748B', marginTop: 2 }}>
                                  {loc.category || 'CLINIC'} • {loc.address || 'Field'}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      )}

                      {otherLocs.length > 0 && (
                        <View>
                          {rcRequestedBatch && batchLocs.length > 0 && (
                            <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#64748B', marginBottom: 4 }}>
                              Other Locations ({otherLocs.length}):
                            </Text>
                          )}
                          {otherLocs.map((loc) => {
                            const isChecked = rcSelectedLocIds.includes(loc.id);
                            return (
                              <TouchableOpacity
                                key={loc.id}
                                onPress={() => {
                                  setRcSelectedLocIds((prev) =>
                                    isChecked ? prev.filter((id) => id !== loc.id) : [...prev, loc.id],
                                  );
                                }}
                                style={[
                                  styles.batchOptionCard,
                                  isChecked && styles.batchOptionCardSelected,
                                  { marginBottom: 5, paddingVertical: 6, paddingHorizontal: 10 },
                                ]}
                              >
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                  <Text style={{ fontSize: 13 }}>{isChecked ? '☑️' : '⬜'}</Text>
                                  <Text style={[{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }, isChecked && { color: '#0F8B5A' }]}>
                                    {loc.name || loc.clinic}
                                  </Text>
                                </View>
                                <Text style={{ fontSize: 9.5, color: '#64748B', marginTop: 2 }}>
                                  {loc.category || 'CLINIC'} • {loc.address || 'Field'}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      )}
                    </View>
                  );
                })()}

                <Text style={styles.fieldLabel}>Reason for Deviation *:</Text>
                <TextInput
                  style={[styles.textInput, { height: 56, marginBottom: 12 }]}
                  placeholder="e.g. Doctor unavailable / clinic closed, switching to Manpur circuit"
                  value={rcReason}
                  onChangeText={setRcReason}
                  multiline
                />
              </ScrollView>

              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
                <TouchableOpacity
                  style={[styles.deleteBtn, { paddingHorizontal: 14, paddingVertical: 8, height: 'auto', width: 'auto' }]}
                  onPress={() => setIsRouteChangeModalOpen(false)}
                >
                  <Text style={{ fontSize: 12, color: '#64748B', fontWeight: '700' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.submitPlanBtn, { marginTop: 0, paddingHorizontal: 16, paddingVertical: 8 }]}
                  onPress={handleSubmitRouteChange}
                  disabled={isSubmittingRc}
                >
                  {isSubmittingRc ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={[styles.submitPlanBtnText, { fontSize: 12 }]}>Submit Deviation Request</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6FA' },
  header: { backgroundColor: '#1A3C6E', padding: 16 },
  headerTitle: { fontSize: 17, fontWeight: '800', color: '#FFFFFF' },
  headerSub: { fontSize: 11, color: '#CBD5E1', marginTop: 2 },
  statusNoticeBox: {
    padding: 12,
    marginHorizontal: 12,
    marginTop: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  statusNoticeBoxSuccess: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
  },
  statusNoticeBoxError: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  statusNoticeText: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  statusNoticeTextSuccess: {
    color: '#15803D',
  },
  statusNoticeTextError: {
    color: '#B91C1C',
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabBtnActive: { borderBottomColor: '#0F8B5A' },
  tabBtnText: { fontSize: 12, fontWeight: '600', color: '#64748B' },
  tabBtnTextActive: { color: '#0F8B5A', fontWeight: '800' },
  card: {
    backgroundColor: '#FFFFFF',
    margin: 12,
    borderRadius: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cardHeader: { fontSize: 13, fontWeight: '800', color: '#0F172A', marginBottom: 10 },
  fieldLabel: { fontSize: 11, fontWeight: '700', color: '#334155', marginTop: 8, marginBottom: 4 },
  dateInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    color: '#0F172A',
    backgroundColor: '#FAFAFA',
  },
  calendarBtn: {
    backgroundColor: '#1A3C6E',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarBtnText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  dropdownBox: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    backgroundColor: '#FAFAFA',
    position: 'relative',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  dropdownText: {
    fontSize: 12.5,
    color: '#0F172A',
    fontWeight: '600',
    paddingRight: 20,
  },
  dropdownChevron: {
    position: 'absolute',
    right: 12,
    fontSize: 10,
    color: '#64748B',
  },
  pickerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  pickerContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    width: '100%',
    maxWidth: 400,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
  },
  pickerTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
    flex: 1,
  },
  pickerCloseBtn: {
    padding: 4,
    marginLeft: 8,
  },
  pickerCloseText: {
    fontSize: 14,
    color: '#64748B',
    fontWeight: '700',
  },
  pickerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  pickerItemSelected: {
    backgroundColor: '#EFF6FF',
  },
  pickerItemLabel: {
    fontSize: 13,
    color: '#334155',
    fontWeight: '600',
  },
  pickerItemLabelSelected: {
    color: '#1A3C6E',
    fontWeight: '800',
  },
  pickerItemSublabel: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  pickerItemCheck: {
    fontSize: 15,
    color: '#1A3C6E',
    fontWeight: '900',
    marginLeft: 12,
  },
  punchDirectBtn: {
    backgroundColor: '#0F8B5A',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0F8B5A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  punchDirectBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13.5,
  },
  addBatchBtn: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1.5,
    borderColor: '#1A3C6E',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBatchBtnText: {
    color: '#1A3C6E',
    fontWeight: '700',
    fontSize: 12,
  },
  emptyBox: { padding: 24, alignItems: 'center' },
  emptyText: { fontSize: 12, color: '#64748B', fontWeight: '600' },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  entryDate: { fontSize: 11.5, fontWeight: '800', color: '#1A3C6E' },
  tagHq: { backgroundColor: '#E0F2FE', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  tagHqText: { fontSize: 9.5, color: '#0369A1', fontWeight: '700' },
  tagWork: { backgroundColor: '#FEF3C7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  tagWorkText: { fontSize: 9.5, color: '#B45309', fontWeight: '700' },
  entryDoctor: { fontSize: 11.5, fontWeight: '700', color: '#0F172A', marginTop: 2 },
  entryActivity: { fontSize: 10.5, color: '#64748B', marginTop: 1 },
  deleteBtn: { padding: 6, marginLeft: 8 },
  deleteBtnText: { fontSize: 13, color: '#EF4444', fontWeight: '800' },
  submitPlanBtn: {
    backgroundColor: '#1A3C6E',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 14,
  },
  submitPlanBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  submittedCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 10,
  },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  statusBadgeText: { fontSize: 10, fontWeight: '800' },
  visitDetailCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  visitHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    flexWrap: 'wrap',
    gap: 6,
  },
  visitDatePill: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  visitDateText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  visitWorkTypePill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  visitWorkTypeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#475569',
  },
  visitDestTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 2,
  },
  visitHqSub: {
    fontSize: 11,
    color: '#64748B',
    marginBottom: 6,
  },
  visitRouteBox: {
    backgroundColor: '#F8FAFC',
    padding: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginBottom: 8,
  },
  visitRouteCode: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0F8B5A',
  },
  visitDistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    flexWrap: 'wrap',
  },
  visitDistBadge: {
    fontSize: 10.5,
    color: '#334155',
    fontWeight: '600',
  },
  visitAmountBadge: {
    fontSize: 10.5,
    color: '#15803D',
    fontWeight: '800',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  visitLocsBox: {
    backgroundColor: '#F0FDF4',
    padding: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    marginBottom: 8,
  },
  visitLocsTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#166534',
    marginBottom: 4,
  },
  visitLocsTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  visitLocChip: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  visitLocChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#14532D',
  },
  visitNotesBox: {
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    marginBottom: 6,
  },
  visitDoctorText: {
    fontSize: 11,
    color: '#334155',
    marginBottom: 2,
  },
  visitActivityText: {
    fontSize: 10.5,
    color: '#64748B',
  },
  pendingCrBox: {
    backgroundColor: '#FEF3C7',
    padding: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FCD34D',
    marginVertical: 6,
  },
  pendingCrTitle: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#B45309',
  },
  pendingCrText: {
    fontSize: 10,
    color: '#78350F',
    marginTop: 2,
  },
  unapprovedActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  editVisitBtnNew: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#93C5FD',
  },
  editVisitBtnTextNew: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  removeVisitBtnNew: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  removeVisitBtnTextNew: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DC2626',
  },
  deviationActionBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    borderWidth: 1,
  },
  deviationActionBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  deviationActionBtnDisabled: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FCD34D',
  },
  deviationBtnTextActive: {
    color: '#1D4ED8',
    fontWeight: '800',
    fontSize: 11.5,
  },
  deviationBtnTextDisabled: {
    color: '#B45309',
    fontWeight: '700',
    fontSize: 11,
  },
  subItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#EDF2F7',
  },
  editVisitBtn: {
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  editVisitBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#0284C7',
  },
  changeBatchBtn: {
    backgroundColor: '#E0F2FE',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  changeBatchBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#0284C7',
  },
  
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  calendarModalBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    width: '100%',
    maxWidth: 340,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10,
  },
  calHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  calNavBtn: {
    padding: 8,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
  },
  calNavBtnText: {
    fontSize: 12,
    color: '#1A3C6E',
    fontWeight: '800',
  },
  calMonthTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0F172A',
  },
  calWeekRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  calWeekText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B',
  },
  calGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calBlankCell: {
    width: '14.28%',
    height: 36,
  },
  calDayCell: {
    width: '14.28%',
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 6,
  },
  calDaySelected: {
    backgroundColor: '#1A3C6E',
  },
  calDayToday: {
    borderWidth: 1.5,
    borderColor: '#0F8B5A',
  },
  calDayText: {
    fontSize: 12,
    color: '#0F172A',
    fontWeight: '600',
  },
  calDayTextSelected: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  calDayTextToday: {
    color: '#0F8B5A',
    fontWeight: '800',
  },
  calFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  calTodayBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: '#E0F2FE',
  },
  calTodayBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0369A1',
  },
  calCloseBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
  },
  calCloseBtnText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  routeBatchCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: 10,
    marginBottom: 8,
  },
  routeBatchHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  routeBatchTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0F172A',
  },
  routeBatchSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0369A1',
    marginBottom: 8,
  },
  batchOptionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    marginBottom: 8,
  },
  batchOptionCardSelected: {
    borderColor: '#0F8B5A',
    backgroundColor: '#F0FDF4',
  },
  batchCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  radioCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleSelected: {
    borderColor: '#0F8B5A',
  },
  radioInner: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#0F8B5A',
  },
  batchCodeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E293B',
  },
  batchCodeTextSelected: {
    color: '#0F8B5A',
    fontWeight: '800',
  },
  exactMatchBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  exactMatchBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#166534',
  },
  distPill: {
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },
  distPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0369A1',
  },
  routeStopsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 6,
    gap: 4,
  },
  routeStopsLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748B',
  },
  routeStopsValue: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1E293B',
    flex: 1,
  },
  batchDistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  calcRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    marginTop: 8,
    gap: 6,
  },
  calcCol: {
    flex: 1,
    alignItems: 'center',
  },
  calcColLabel: {
    fontSize: 9,
    color: '#64748B',
    fontWeight: '600',
  },
  calcColValue: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#1E293B',
    marginTop: 1,
  },
  calcSymbol: {
    fontSize: 11,
    fontWeight: '800',
    color: '#94A3B8',
  },
  calcTotalCol: {
    backgroundColor: '#DCFCE7',
    paddingVertical: 4,
    borderRadius: 4,
  },
  calcTotalLabel: {
    fontSize: 9,
    color: '#15803D',
    fontWeight: '700',
  },
  calcTotalValue: {
    fontSize: 11,
    fontWeight: '900',
    color: '#15803D',
  },
  noBatchNotice: {
    backgroundColor: '#EFF6FF',
    borderRadius: 6,
    padding: 10,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    marginTop: 6,
  },
  noBatchNoticeTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1E40AF',
  },
  noBatchNoticeText: {
    fontSize: 10.5,
    color: '#3B82F6',
    marginTop: 2,
    lineHeight: 15,
  },
  browseAllBatchesBtn: {
    backgroundColor: '#1E40AF',
    borderRadius: 6,
    paddingVertical: 6,
    alignItems: 'center',
    marginTop: 8,
  },
  browseAllBatchesBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  activeBatchSummary: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 6,
    padding: 8,
    marginTop: 8,
  },
  activeBatchSummaryTitle: {
    fontSize: 11,
    fontWeight: '600',
    color: '#166534',
  },
  activeBatchSummaryRoute: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 2,
  },
  activeBatchSummaryMetrics: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#DCFCE7',
    paddingTop: 4,
  },
  activeBatchMetricText: {
    fontSize: 10,
    color: '#334155',
  },
  destinationInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pickAreaBtn: {
    backgroundColor: '#E0F2FE',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickAreaBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0284C7',
  },
  reimbursementStatusBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  reimbursementStatusBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  tpStatusToggleBar: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 8,
    padding: 4,
    gap: 6,
    marginBottom: 12,
  },
  tpStatusToggleBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tpStatusToggleBtnUnapprovedActive: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  tpStatusToggleBtnApprovedActive: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
  },
  tpStatusToggleText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  tpStatusToggleTextUnapprovedActive: {
    color: '#B45309',
  },
  tpStatusToggleTextApprovedActive: {
    color: '#15803D',
  },
  approvedFilterCard: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 8,
    padding: 10,
    marginBottom: 10,
  },
  approvedDateChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  approvedDateChipActive: {
    backgroundColor: '#0F8B5A',
    borderColor: '#0F8B5A',
  },
  approvedDateChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
  },
  approvedDateChipTextActive: {
    color: '#FFFFFF',
  },
});
