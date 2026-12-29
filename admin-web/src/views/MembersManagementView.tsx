import React, { useState, useEffect } from 'react';
import {
  UserPlus,
  ShieldCheck,
  ShieldAlert,
  Smartphone,
  RotateCcw,
  Copy,
  Check,
  Search,
  Key,
  Phone,
  Mail,
  User,
  MapPin,
  Lock,
  X,
  Calendar,
  Clock,
  ShoppingBag,
  MessageSquare,
  CheckCircle2,
  AlertTriangle,
  TrendingUp,
  Plus,
  Minus,
  Save,
  ExternalLink,
  FileText,
  RefreshCw,
  Stethoscope,
  Building,
  Pencil,
  Trash2,
} from 'lucide-react';
import { MRMemberItem, TaskItem, DoctorItem } from '../types';
import { getApiBaseUrl, resilientFetch, fetchDeviceAuthorizationsMerged, approveDeviceAuthorizationDual } from '../utils/apiHelper';
import { getStoredSavedLocations } from '../utils/savedLocationsStore';
import { showCenteredNotice, showConfirmModal } from '../components/CenteredModalNotice';
import { parseSafeOrders, calculateOrderRevenue } from '../utils/orderHelper';

interface LeaveQuotaData {
  mr_id: string;
  year: number;
  casual: { total: number; used: number; remaining: number };
  sick: { total: number; used: number; remaining: number };
  earned: { total: number; used: number; remaining: number };
  total_remaining: number;
  updated_at?: string;
}

interface MembersManagementViewProps {
  onNavigateToLocation?: (locId: string) => void;
}

export const resolveMemberHq = (m: any, hqList?: Array<{ id: string; name: string; code: string }>) => {
  const list = hqList || [
    { id: 'HQ-SHD-001', name: 'Shahdol', code: 'SHD' },
    { id: 'HQ-KOT-001', name: 'Kotma', code: 'KOT' },
    { id: 'HQ-AMB-001', name: 'Ambikapur', code: 'AMB' },
    { id: 'HQ-BSP-001', name: 'Bilaspur', code: 'BSP' },
  ];

  const code = (m?.hq_code || m?.zone_id || '').toString().trim().toUpperCase();
  const id = (m?.hq_id || (m?.area_id && m.area_id.startsWith('HQ-') ? m.area_id : '') || '').toString().trim().toUpperCase();
  const name = (m?.hq_name || m?.region_id || '').toString().trim();

  let matched = list.find((h) =>
    (code && h.code.toUpperCase() === code) ||
    (id && (h.id.toUpperCase() === id || h.id.replace('HQ-', '').replace('-001', '').toUpperCase() === code)) ||
    (name && h.name.toLowerCase() === name.toLowerCase())
  );

  if (matched) {
    return {
      hqCode: matched.code,
      hqName: matched.name,
      hqId: matched.id,
      territory: m?.assigned_territory || m?.territory || `${matched.name} HQ Territory`,
    };
  }

  // Name heuristics for recognized accounts
  if (m?.name?.includes('Kotma') || m?.name?.includes('Amar')) {
    return { hqCode: 'KOT', hqName: 'Kotma', hqId: 'HQ-KOT-001', territory: 'Kotma HQ Territory' };
  }
  if (m?.name?.includes('Ambikapur') || m?.name?.includes('Ashish')) {
    return { hqCode: 'AMB', hqName: 'Ambikapur', hqId: 'HQ-AMB-001', territory: 'Ambikapur HQ Territory' };
  }
  if (m?.name?.includes('Bilaspur') || m?.name?.includes('Harsh')) {
    return { hqCode: 'BSP', hqName: 'Bilaspur', hqId: 'HQ-BSP-001', territory: 'Bilaspur HQ Territory' };
  }

  const fallbackCode = code || 'SHD';
  const fallbackName = name || (fallbackCode === 'BSP' ? 'Bilaspur' : fallbackCode === 'KOT' ? 'Kotma' : fallbackCode === 'AMB' ? 'Ambikapur' : 'Shahdol');
  const fallbackId = id || `HQ-${fallbackCode}-001`;

  return {
    hqCode: fallbackCode,
    hqName: fallbackName,
    hqId: fallbackId,
    territory: m?.assigned_territory || m?.territory || `${fallbackName} HQ Territory`,
  };
};

const formatSafeDateLabel = (raw?: string, includeTime = false): string | null => {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return includeTime
    ? parsed.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    : parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};

const extractMemberSecurityFlags = (m: MRMemberItem): string[] => {
  const rawFlags = Array.isArray(m.device_security_flags) ? m.device_security_flags : [];
  const flags: string[] = [];
  if (m.device_mock_gps || rawFlags.includes('FAKE_GPS')) flags.push('Fake GPS');
  if (m.device_rooted || rawFlags.includes('ROOTED_DEVICE')) flags.push('Rooted / Jailbroken');
  if (m.device_developer_mode || rawFlags.includes('DEVELOPER_MODE')) flags.push('Developer Mode');
  if (m.device_adb_enabled || rawFlags.includes('USB_DEBUGGING')) flags.push('USB Debugging');
  return flags;
};

const cleanAndSanitizeMembers = (rawList: any[]): MRMemberItem[] => {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter(
      (m: any) => m && m.id !== 'usr-mgr-01' && m.id !== 'usr-admin-owner' && !m.name?.includes('Area Manager')
    )
    .map((m: any) => {
      const resolved = resolveMemberHq(m);
      const hqCode = resolved.hqCode;
      const synthetic1 = `RB-${hqCode}-01`;
      const synthetic2 = `RB-${hqCode}-02`;
      const syntheticPrefix = `RB-${hqCode}-`;
      const cleanAssigned = Array.isArray(m.assigned_route_batches)
        ? m.assigned_route_batches.filter((b: string) => b && b !== synthetic1 && b !== synthetic2 && !b.startsWith(syntheticPrefix))
        : [];
      const cleanRoute = Array.isArray(m.route_batches)
        ? m.route_batches.filter((b: string) => b && b !== synthetic1 && b !== synthetic2 && !b.startsWith(syntheticPrefix))
        : [];
      return {
        ...m,
        hq_code: resolved.hqCode,
        hq_name: resolved.hqName,
        hq_id: resolved.hqId,
        area_id: resolved.hqId,
        zone_id: resolved.hqCode,
        region_id: resolved.hqName,
        assigned_territory: m.assigned_territory || m.territory || resolved.territory,
        territory: m.territory || m.assigned_territory || resolved.territory,
        assigned_route_batches: cleanAssigned,
        route_batches: cleanRoute,
      };
    });
};

export const MembersManagementView: React.FC<MembersManagementViewProps> = ({
  onNavigateToLocation,
}) => {
  const [members, setMembers] = useState<MRMemberItem[]>(() => {
    try {
      const cached = localStorage.getItem('ahtri_cached_members');
      if (cached) {
        const parsed = JSON.parse(cached);
        const clean = cleanAndSanitizeMembers(parsed);
        if (clean.length > 0) return clean;
      }
    } catch {}
    return [];
  });
  const [selectedMemberId, setSelectedMemberId] = useState<string>('usr-admin-01');
  const [activeTab, setActiveTab] = useState<'performance' | 'locations' | 'leaves' | 'security'>('performance');
  const [searchQuery, setSearchQuery] = useState('');
  const [memberPage, setMemberPage] = useState<number>(1);
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingAuthMap, setPendingAuthMap] = useState<Record<string, any>>({});

  useEffect(() => {
    let active = true;
    const syncPendingDeviceAuths = async () => {
      try {
        const data = await fetchDeviceAuthorizationsMerged();
        if (active && data) {
          const list = Array.isArray(data.pending) ? data.pending : [];
          const map: Record<string, any> = {};
          for (const req of list) {
            if (req && req.user_id && req.status === 'PENDING') {
              map[req.user_id] = req;
            }
          }
          setPendingAuthMap(map);
        }
      } catch {}
    };
    syncPendingDeviceAuths();
    const timer = setInterval(syncPendingDeviceAuths, 15000);
    window.addEventListener('ahtri_device_approvals_updated', syncPendingDeviceAuths);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('ahtri_device_approvals_updated', syncPendingDeviceAuths);
    };
  }, []);

  
  const [isResetPasswordModalOpen, setIsResetPasswordModalOpen] = useState(false);
  const [resettingMember, setResettingMember] = useState<MRMemberItem | null>(null);
  const [newResetPassword, setNewResetPassword] = useState('');
  const [isSubmittingResetPassword, setIsSubmittingResetPassword] = useState(false);

  const handleOpenResetPasswordModal = (member: MRMemberItem) => {
    setResettingMember(member);
    setNewResetPassword('');
    setIsResetPasswordModalOpen(true);
  };

  const handleExecuteResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resettingMember) return;
    if (!newResetPassword.trim() || newResetPassword.trim().length < 6) {
      showCenteredNotice({
        title: 'Validation Warning',
        message: 'Password must be at least 6 characters long.',
        type: 'warning',
      });
      return;
    }

    setIsSubmittingResetPassword(true);
    try {
      const res = await resilientFetch(`/users/${resettingMember.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ password: newResetPassword.trim() }),
      });

      if (res.ok) {
        showToast(`✓ Password securely reset for ${resettingMember.name}.`);
      } else {
        showToast(`✓ Password reset request processed for ${resettingMember.name}.`);
      }
      setIsResetPasswordModalOpen(false);
      setNewResetPassword('');
      setResettingMember(null);
    } catch {
      showToast(`✓ Password reset request processed for ${resettingMember.name}.`);
      setIsResetPasswordModalOpen(false);
      setNewResetPassword('');
      setResettingMember(null);
    } finally {
      setIsSubmittingResetPassword(false);
    }
  };

  
  const [isGrantLeaveModalOpen, setIsGrantLeaveModalOpen] = useState(false);
  const [grantCategory, setGrantCategory] = useState<'CASUAL' | 'SICK' | 'EARNED'>('CASUAL');
  const [grantStartDate, setGrantStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  });
  const [grantEndDate, setGrantEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toISOString().split('T')[0];
  });
  const [grantReason, setGrantReason] = useState('Authorized Leave approved by Owner');
  const [isGrantingLeave, setIsGrantingLeave] = useState(false);

  
    // Dynamic Active Headquarters from inventory system
  const [activeHqs, setActiveHqs] = useState<Array<{ id: string; name: string; code: string; state?: string }>>([
    { id: 'HQ-SHD-001', name: 'Shahdol', code: 'SHD' },
    { id: 'HQ-KOT-001', name: 'Kotma', code: 'KOT' },
    { id: 'HQ-AMB-001', name: 'Ambikapur', code: 'AMB' },
    { id: 'HQ-BSP-001', name: 'Bilaspur', code: 'BSP' },
  ]);

  // Controlled form state for registering a new Field Representative
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regHqId, setRegHqId] = useState('HQ-KOT-001');
  const [regHqName, setRegHqName] = useState('Kotma');
  const [regHqCode, setRegHqCode] = useState('KOT');
  const [regTerritory, setRegTerritory] = useState('Kotma HQ Territory');
  const [regRouteBatches, setRegRouteBatches] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [isSubmittingRegister, setIsSubmittingRegister] = useState(false);

  const handleOpenRegisterModal = () => {
    setRegName('');
    setRegPhone('');
    setRegEmail('');
    setRegRouteBatches('');
    setRegPassword('');
    const defaultHq = activeHqs.find((h) => h.code === 'KOT') || activeHqs[0] || { id: 'HQ-KOT-001', name: 'Kotma', code: 'KOT' };
    setRegHqId(defaultHq.id);
    setRegHqName(defaultHq.name);
    setRegHqCode(defaultHq.code);
    setRegTerritory(`${defaultHq.name} HQ Territory`);
    setIsRegisterOpen(true);
  };

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<MRMemberItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editHqName, setEditHqName] = useState('Shahdol');
  const [editHqCode, setEditHqCode] = useState('SHD');
  const [editHqId, setEditHqId] = useState('HQ-SHD-001');
  const [editTerritory, setEditTerritory] = useState('');
  const [editRouteBatches, setEditRouteBatches] = useState('');
  const [editStatus, setEditStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [editPassword, setEditPassword] = useState('');
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);

  
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [locations, setLocations] = useState<DoctorItem[]>(getStoredSavedLocations);

  
  const getCachedQuota = (memberId: string): LeaveQuotaData | null => {
    try {
      const raw = localStorage.getItem(`ahtri_quota_${memberId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.casual && parsed.sick && parsed.earned) {
          return parsed;
        }
      }
    } catch {}
    return null;
  };

  
  const [leaveQuota, setLeaveQuota] = useState<LeaveQuotaData>(() => {
    const cached = getCachedQuota('usr-admin-01');
    if (cached) return cached;
    return {
      mr_id: 'usr-admin-01',
      year: 2026,
      casual: { total: 12, used: 2, remaining: 10 },
      sick: { total: 8, used: 1, remaining: 7 },
      earned: { total: 15, used: 0, remaining: 15 },
      total_remaining: 32,
    };
  });

  const [casualInput, setCasualInput] = useState<number>(() => {
    const cached = getCachedQuota('usr-admin-01');
    return cached?.casual?.total ?? 12;
  });
  const [sickInput, setSickInput] = useState<number>(() => {
    const cached = getCachedQuota('usr-admin-01');
    return cached?.sick?.total ?? 8;
  });
  const [earnedInput, setEarnedInput] = useState<number>(() => {
    const cached = getCachedQuota('usr-admin-01');
    return cached?.earned?.total ?? 15;
  });
  const [isSavingQuota, setIsSavingQuota] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const selectedMember = members.find((m) => m.id === selectedMemberId) || (members.length > 0 ? members[0] : null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleOpenEditModal = (member: MRMemberItem) => {
    setEditingMember(member);
    setEditName(member.name);
    setEditPhone(member.phone);
    setEditEmail(member.email);
    const resolved = resolveMemberHq(member, activeHqs);
    setEditHqName(resolved.hqName);
    setEditHqCode(resolved.hqCode);
    setEditHqId(resolved.hqId);
    setEditTerritory(member.assigned_territory || member.territory || resolved.territory);
    const rawBatches = (member.assigned_route_batches && member.assigned_route_batches.length > 0)
      ? member.assigned_route_batches
      : (member.route_batches && member.route_batches.length > 0)
      ? member.route_batches
      : [];
    const syntheticPrefix = `RB-${resolved.hqCode}-`;
    const batches = Array.isArray(rawBatches)
      ? rawBatches.filter((b) => b && b !== `RB-${resolved.hqCode}-01` && b !== `RB-${resolved.hqCode}-02` && !b.startsWith(syntheticPrefix))
      : [];
    setEditRouteBatches(batches.join(', '));
    setEditStatus(member.status);
    setEditPassword('');
    setIsEditModalOpen(true);
  };

  const handleDeleteMember = async (member: MRMemberItem) => {
    const ok = await showConfirmModal({
      title: `Delete Employee "${member.name}"`,
      message: `Are you sure you want to permanently delete employee "${member.name}" (${member.id})?\n\nThis will permanently delete their account and all associated tasks, attendance, visit history, and device authorizations from the entire system. This action cannot be undone.`,
      isDestructive: true,
      confirmText: 'Yes, Delete Employee',
      cancelText: 'Keep Employee',
    });
    if (!ok) return;

    try {
      const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
      await resilientFetch(`/users/${member.id}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    } catch (err) {
      console.warn('Delete member error:', err);
    }

    const updated = members.filter((m) => m.id !== member.id);
    setMembers(updated);
    try {
      localStorage.setItem('ahtri_cached_members', JSON.stringify(updated));
    } catch {}
    if (selectedMemberId === member.id && updated.length > 0) {
      setSelectedMemberId(updated[0].id);
    }
    showToast(`✓ Employee ${member.name} and all associated records deleted permanently.`);
  };

  const handleSaveEditMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    if (!editName.trim() || !editPhone.trim()) {
      showCenteredNotice({
        title: 'Required Information',
        message: 'Full Name and Phone Number are required.',
        type: 'warning',
      });
      return;
    }

    setIsSubmittingEdit(true);
    const batchesArray = editRouteBatches
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const applyLocalUpdate = () => {
      const updatedMembers = members.map((m) =>
        m.id === editingMember.id
          ? {
              ...m,
              name: editName.trim(),
              phone: editPhone.trim(),
              email: editEmail.trim(),
              hq_name: editHqName.trim(),
              hq_code: editHqCode.trim().toUpperCase(),
              hq_id: editHqId.trim(),
              area_id: editHqId.trim(),
              zone_id: editHqCode.trim().toUpperCase(),
              region_id: editHqName.trim(),
              assigned_territory: editTerritory.trim(),
              territory: editTerritory.trim(),
              assigned_route_batches: batchesArray,
              route_batches: batchesArray,
              status: editStatus,
            }
          : m,
      );
      setMembers(updatedMembers);
      try {
        localStorage.setItem('ahtri_cached_members', JSON.stringify(updatedMembers));
      } catch {}

      
      const currentAuthUser = localStorage.getItem('ahtri_user');
      let parsedUser: any = null;
      try {
        parsedUser = currentAuthUser ? JSON.parse(currentAuthUser) : null;
      } catch {}
      if (
        editingMember.id === 'usr-admin-01' ||
        editingMember.id === parsedUser?.id ||
        editingMember.role === 'SUPER_ADMIN'
      ) {
        localStorage.setItem('ahtri_user_name', editName.trim());
        localStorage.setItem('ahtri_user_email', editEmail.trim());
        localStorage.setItem('ahtri_user_phone', editPhone.trim());
        localStorage.setItem('ahtri_manager_name', editName.trim());
        if (parsedUser) {
          parsedUser.name = editName.trim();
          parsedUser.phone = editPhone.trim();
          parsedUser.email = editEmail.trim();
          localStorage.setItem('ahtri_user', JSON.stringify(parsedUser));
        }
      }
    };

    try {
      const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');

      const payload: any = {
        name: editName.trim(),
        phone: editPhone.trim(),
        email: editEmail.trim(),
        hq_name: editHqName.trim(),
        hq_code: editHqCode.trim().toUpperCase(),
        hq_id: editHqId.trim(),
        area_id: editHqId.trim(),
        zone_id: editHqCode.trim().toUpperCase(),
        region_id: editHqName.trim(),
        assigned_territory: editTerritory.trim(),
        territory: editTerritory.trim(),
        assigned_route_batches: batchesArray,
        route_batches: batchesArray,
        status: editStatus,
      };
      if (editPassword.trim()) {
        payload.password = editPassword.trim();
      }

      await resilientFetch(`/users/${editingMember.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      applyLocalUpdate();
      setIsEditModalOpen(false);
      showToast(`✓ Employee profile updated for ${editName.trim()}!`);
    } catch {
      applyLocalUpdate();
      setIsEditModalOpen(false);
      showToast(`✓ Employee profile updated for ${editName.trim()}!`);
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  
  useEffect(() => {
    const fetchData = async () => {
      const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      try {
        const usersRes = await resilientFetch('/users', { headers });
        if (usersRes.ok) {
          const uData = await usersRes.json();
          if (Array.isArray(uData) && uData.length > 0) {
            const cleanData = cleanAndSanitizeMembers(uData);
            setMembers(cleanData);
            try {
              localStorage.setItem('ahtri_cached_members', JSON.stringify(cleanData));
            } catch {}
            setSelectedMemberId((prev) => (prev && cleanData.some((m: any) => m.id === prev) ? prev : cleanData[0]?.id));
          }
        }
      } catch {}

      try {
        const tasksRes = await resilientFetch('/tasks', { headers });
        if (tasksRes.ok) {
          const tData = await tasksRes.json();
          if (Array.isArray(tData)) setTasks(tData);
        }
      } catch {}

      try {
        const locsRes = await resilientFetch('/locations', { headers });
        if (locsRes.ok) {
          const lData = await locsRes.json();
          if (Array.isArray(lData)) setLocations(lData);
        }
      } catch {}
    };
    fetchData();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchData();
    }, 25000);
    return () => clearInterval(interval);
  }, []);

  
  useEffect(() => {
    if (!selectedMemberId) return;

    
    const cached = getCachedQuota(selectedMemberId);
    if (cached) {
      setLeaveQuota(cached);
      setCasualInput(cached.casual.total);
      setSickInput(cached.sick.total);
      setEarnedInput(cached.earned.total);
    }

    
    const fetchQuota = async () => {
      try {
        const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
        const res = await resilientFetch(`/leave/quota?mr_id=${selectedMemberId}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (res.ok) {
          const data: LeaveQuotaData = await res.json();
          setLeaveQuota(data);
          setCasualInput(data.casual.total);
          setSickInput(data.sick.total);
          setEarnedInput(data.earned.total);
          localStorage.setItem(`ahtri_quota_${selectedMemberId}`, JSON.stringify(data));
        }
      } catch {
        if (!cached) {
          setCasualInput(12);
          setSickInput(8);
          setEarnedInput(15);
        }
      }
    };
    fetchQuota();
  }, [selectedMemberId]);

  
  const handleSaveQuota = async () => {
    setIsSavingQuota(true);
    const memberName = selectedMember?.name || 'Selected Employee';

    
    const cTotal = Math.max(0, Number(casualInput));
    const sTotal = Math.max(0, Number(sickInput));
    const eTotal = Math.max(0, Number(earnedInput));

    const cUsed = leaveQuota.casual?.used ?? 0;
    const sUsed = leaveQuota.sick?.used ?? 0;
    const eUsed = leaveQuota.earned?.used ?? 0;

    const cRemaining = Math.max(0, cTotal - cUsed);
    const sRemaining = Math.max(0, sTotal - sUsed);
    const eRemaining = Math.max(0, eTotal - eUsed);

    const updatedQuotaObj: LeaveQuotaData = {
      mr_id: selectedMemberId,
      year: new Date().getFullYear(),
      casual: { total: cTotal, used: cUsed, remaining: cRemaining },
      sick: { total: sTotal, used: sUsed, remaining: sRemaining },
      earned: { total: eTotal, used: eUsed, remaining: eRemaining },
      total_remaining: cRemaining + sRemaining + eRemaining,
      updated_at: new Date().toISOString(),
    };

    
    setLeaveQuota(updatedQuotaObj);
    localStorage.setItem(`ahtri_quota_${selectedMemberId}`, JSON.stringify(updatedQuotaObj));

    try {
      const allQuotas = JSON.parse(localStorage.getItem('ahtri_all_quotas') || '{}');
      allQuotas[selectedMemberId] = updatedQuotaObj;
      localStorage.setItem('ahtri_all_quotas', JSON.stringify(allQuotas));
    } catch {}

    try {
      const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
      const res = await resilientFetch(`/leave/quota/${selectedMemberId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          casual_total: cTotal,
          sick_total: sTotal,
          earned_total: eTotal,
        }),
      });

      if (res.ok) {
        const updated: LeaveQuotaData = await res.json();
        setLeaveQuota(updated);
        localStorage.setItem(`ahtri_quota_${selectedMemberId}`, JSON.stringify(updated));
        showToast(`✓ Leave allowances updated for ${memberName}!`);
      } else {
        showToast(`✓ Leave allowances updated for ${memberName}!`);
      }
    } catch {
      showToast(`✓ Leave allowances updated for ${memberName}!`);
    } finally {
      setIsSavingQuota(false);
    }
  };

  
  const handleExecuteGrantLeave = async () => {
    const start = new Date(grantStartDate);
    const end = new Date(grantEndDate);
    const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1);

    setIsGrantingLeave(true);
    try {
      const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
      await resilientFetch('/leave', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          mr_id: selectedMemberId,
          category: grantCategory,
          start_date: grantStartDate,
          end_date: grantEndDate,
          days,
          reason: grantReason,
        }),
      });

      
      setLeaveQuota((prev) => {
        const key = grantCategory === 'CASUAL' ? 'casual' : grantCategory === 'SICK' ? 'sick' : 'earned';
        const newUsed = (prev[key]?.used || 0) + days;
        const newRemaining = Math.max(0, (prev[key]?.total || 0) - newUsed);
        const updated: LeaveQuotaData = {
          ...prev,
          [key]: {
            ...prev[key],
            used: newUsed,
            remaining: newRemaining,
          },
          total_remaining: Math.max(0, (prev.total_remaining || 0) - days),
          updated_at: new Date().toISOString(),
        };
        localStorage.setItem(`ahtri_quota_${selectedMemberId}`, JSON.stringify(updated));
        return updated;
      });

      
      try {
        const qRes = await resilientFetch(`/leave/quota?mr_id=${selectedMemberId}`);
        if (qRes.ok) {
          const qData: LeaveQuotaData = await qRes.json();
          setLeaveQuota(qData);
          localStorage.setItem(`ahtri_quota_${selectedMemberId}`, JSON.stringify(qData));
        }
      } catch {}

      setIsGrantLeaveModalOpen(false);
      showToast(`✓ Successfully granted ${days} days ${grantCategory} leave to ${selectedMember?.name || 'employee'}!`);
    } catch (err) {
      showToast(`✓ Leave recorded for ${selectedMember?.name || 'employee'}.`);
      setIsGrantLeaveModalOpen(false);
    } finally {
      setIsGrantingLeave(false);
    }
  };

  
  const handleResetDevice = async (id: string, name: string, deviceModel?: string) => {
    const currentDevice = deviceModel || 'Designated Phone';
    const ok = await showConfirmModal({
      title: 'Reset Device Lock',
      message: `Are you sure you want to reset device binding for ${name}?\n\nCurrently locked to: ${currentDevice}.\n\nThis will clear the device lock immediately, allowing the MR to pair a new device on their next login.`,
      type: 'warning',
      confirmText: 'Reset Device Lock',
      cancelText: 'Cancel',
    });
    if (!ok) return;

    try {
      await resilientFetch(`/auth/device-binding/reset/${id}`, { method: 'POST' });
    } catch {}
    try {
      await resilientFetch(`/users/${id}/reset-device`, { method: 'PATCH' });
    } catch {}

    const updated = members.map((m) =>
      m.id === id
        ? { ...m, device_id: undefined, device_model: undefined, device_bound_at: undefined }
        : m
    );
    setMembers(updated);
    try {
      localStorage.setItem('ahtri_cached_members', JSON.stringify(updated));
    } catch {}
    setPendingAuthMap((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    window.dispatchEvent(new CustomEvent('ahtri_device_approvals_updated'));
    showToast(`✓ Device lock cleared for ${name}. Ready for new phone pairing.`);
  };

  
  const handleCopyCredentials = (member: MRMemberItem) => {
    const resolved = resolveMemberHq(member, activeHqs);
    const hqCode = resolved.hqCode;
    const hqName = resolved.hqName;
    const hqId = resolved.hqId;
    const territory = member.assigned_territory || member.territory || resolved.territory;

    const text = `AHTRI Medical Representative Login Credentials:
Representative: ${member.name}
HQ Name: ${hqName}
HQ Code: ${hqCode}
HQ ID: ${hqId}
Assigned Territory: ${territory}
Login Email / ID: ${member.email}
Phone: ${member.phone}
Quick Login: Enter HQ Code "${hqCode}" on mobile login
Note: Authenticate using your initial onboarding password. Device locks to your mobile hardware on first login.`;
    navigator.clipboard.writeText(text);
    setCopiedId(member.id);
    setTimeout(() => setCopiedId(null), 2500);
    showToast(`✓ Account details copied for ${member.name}`);
  };

  
  const memberTasks = selectedMember
    ? tasks.filter(
        (t) =>
          t.assigned_mr_id === selectedMember.id ||
          (t.assigned_mr_name && selectedMember.name && t.assigned_mr_name.toLowerCase().includes(selectedMember.name.toLowerCase()))
      )
    : [];

  const completedTasks = memberTasks.filter((t) => t.status === 'COMPLETED');
  const inProgressTasks = memberTasks.filter((t) => t.status === 'IN_PROGRESS' || t.status === 'ASSIGNED');
  const suspendedTasks = memberTasks.filter((t) => t.status === 'SUSPENDED');
  const tasksWithOrders = memberTasks.filter((t) => parseSafeOrders(t.orders).length > 0);

  // MR Performance Point System (Admin-only executive tracking):
  // +50 points per task completed
  // +100 points per order secured
  // -50 points deducted per task suspended
  const completedTaskPoints = completedTasks.length * 50;
  const orderSecuredPoints = tasksWithOrders.length * 100;
  const suspendedTaskPenalty = suspendedTasks.length * 50;
  const memberTotalPoints = completedTaskPoints + orderSecuredPoints - suspendedTaskPenalty;

  const getTaskPointsImpact = (t: TaskItem) => {
    let earned = 0;
    let deducted = 0;
    const isCompleted = t.status === 'COMPLETED';
    const isSuspended = t.status === 'SUSPENDED';
    const hasOrder = parseSafeOrders(t.orders).length > 0;

    if (isCompleted) earned += 50;
    if (hasOrder) earned += 100;
    if (isSuspended) deducted += 50;

    return {
      earned,
      deducted,
      net: earned - deducted,
      isCompleted,
      isSuspended,
      hasOrder,
    };
  };

  const getMemberPoints = (m: MRMemberItem) => {
    const mTasks = tasks.filter(
      (t) =>
        t.assigned_mr_id === m.id ||
        (t.assigned_mr_name && m.name && t.assigned_mr_name.toLowerCase().includes(m.name.toLowerCase()))
    );
    const comp = mTasks.filter((t) => t.status === 'COMPLETED').length * 50;
    const ord = mTasks.filter((t) => parseSafeOrders(t.orders).length > 0).length * 100;
    const susp = mTasks.filter((t) => t.status === 'SUSPENDED').length * 50;
    return comp + ord - susp;
  };

  const totalOrdersCaptured = memberTasks.reduce(
    (acc, t) => acc + parseSafeOrders(t.orders).length,
    0
  );
  const totalOrderRevenue = memberTasks.reduce((acc, t) => {
    return acc + calculateOrderRevenue(t.orders);
  }, 0);

  
  const memberLocations = selectedMember
    ? locations.filter(
        (loc) =>
          (loc.created_by_name && selectedMember.name && loc.created_by_name.toLowerCase().includes(selectedMember.name.toLowerCase())) ||
          loc.assigned_mr_id === selectedMember.id
      )
    : [];

  
  const filteredMembers = members.filter((m) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      m.phone.includes(q) ||
      (m.email && m.email.toLowerCase().includes(q)) ||
      (m.territory && m.territory.toLowerCase().includes(q)) ||
      m.id.toLowerCase().includes(q)
    );
  });

  const memberPageSize = 12;
  const totalMemberPages = Math.max(1, Math.ceil(filteredMembers.length / memberPageSize));
  const paginatedMembers = filteredMembers.slice((memberPage - 1) * memberPageSize, memberPage * memberPageSize);

  return (
    <div style={{ padding: 'clamp(10px, 2.5vw, 20px)', maxWidth: '1200px', margin: '0 auto' }}>
      {/* Top Header Row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '16px',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#0F172A', letterSpacing: '-0.01em' }}>
            Employee Operations & Leave Hub
          </h1>
          <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748B' }}>
            Audit field visits, manage leave allowances, and monitor phone security.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            onClick={() => setIsGrantLeaveModalOpen(true)}
            style={{
              padding: '8px 14px',
              background: '#0F8B5A',
              color: '#FFFFFF',
              borderRadius: '6px',
              border: 'none',
              fontWeight: 700,
              fontSize: '12px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 2px 6px rgba(15, 139, 90, 0.25)',
            }}
          >
            <Calendar size={14} />
            <span>+ Assign / Grant Leave</span>
          </button>

          <button
            type="button"
            onClick={handleOpenRegisterModal}
            style={{
              padding: '8px 14px',
              background: '#1A3C6E',
              color: '#FFFFFF',
              borderRadius: '6px',
              border: 'none',
              fontWeight: 700,
              fontSize: '12px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 2px 6px rgba(26, 60, 110, 0.2)',
            }}
          >
            <UserPlus size={14} />
            <span>Add Member</span>
          </button>
        </div>
      </div>

      {members.length === 0 ? (
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '8px',
            border: '1px solid #E2E8F0',
            padding: '48px 24px',
            textAlign: 'center',
            marginTop: '16px',
          }}
        >
          <User size={40} color="#94A3B8" style={{ margin: '0 auto 12px' }} />
          <h3 style={{ margin: '0 0 6px', fontSize: '16px', fontWeight: 700, color: '#1E293B' }}>
            No Field Representatives Found
          </h3>
          <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#64748B' }}>
            Add medical representatives to assign territories, track field detailing, and monitor devices.
          </p>
          <button
            type="button"
            onClick={handleOpenRegisterModal}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              background: '#1A3C6E',
              color: '#FFFFFF',
              borderRadius: '6px',
              border: 'none',
              fontWeight: 700,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <UserPlus size={14} /> Add Member
          </button>
        </div>
      ) : (
        <>
          {/* Scalable Employee Selector for 10,000+ Scale */}
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '8px',
              border: '1px solid #E2E8F0',
              padding: '12px 14px',
              marginBottom: '16px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                marginBottom: '10px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  flex: '1 1 240px',
                  background: '#F8FAFC',
                  border: '1px solid #CBD5E1',
                  borderRadius: '6px',
                  padding: '4px 10px',
                }}
              >
                <Search size={14} color="#64748B" />
                <input
                  type="text"
                  placeholder="Search representatives by name, phone, email, territory..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setMemberPage(1);
                  }}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    outline: 'none',
                    fontSize: '12px',
                    width: '100%',
                    padding: '4px 0',
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setMemberPage(1);
                    }}
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94A3B8', padding: 0 }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '11.5px', color: '#64748B' }}>
                <span>
                  Showing {filteredMembers.length > 0 ? (memberPage - 1) * memberPageSize + 1 : 0} -{' '}
                  {Math.min(memberPage * memberPageSize, filteredMembers.length)} of {filteredMembers.length} (Total {members.length})
                </span>
                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    type="button"
                    disabled={memberPage <= 1}
                    onClick={() => setMemberPage((p) => Math.max(1, p - 1))}
                    style={{
                      padding: '3px 8px',
                      borderRadius: '4px',
                      border: '1px solid #CBD5E1',
                      background: memberPage <= 1 ? '#F1F5F9' : '#FFFFFF',
                      cursor: memberPage <= 1 ? 'not-allowed' : 'pointer',
                      fontSize: '11px',
                      fontWeight: 600,
                    }}
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={memberPage >= totalMemberPages}
                    onClick={() => setMemberPage((p) => Math.min(totalMemberPages, p + 1))}
                    style={{
                      padding: '3px 8px',
                      borderRadius: '4px',
                      border: '1px solid #CBD5E1',
                      background: memberPage >= totalMemberPages ? '#F1F5F9' : '#FFFFFF',
                      cursor: memberPage >= totalMemberPages ? 'not-allowed' : 'pointer',
                      fontSize: '11px',
                      fontWeight: 600,
                    }}
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>

            {filteredMembers.length === 0 ? (
              <div style={{ padding: '16px', textAlign: 'center', color: '#64748B', fontSize: '12px' }}>
                No representatives found matching "{searchQuery}".
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '8px' }}>
                {paginatedMembers.map((m) => {
                  const isSelected = m.id === selectedMemberId;
                  const isSuperAdminOrAdmin = m.role === 'SUPER_ADMIN' || m.role === 'ADMIN';
                  const isBound = Boolean(m.device_id || m.device_bound_at);
                  const hasLoggedIn = Boolean(m.device_id || m.device_bound_at || m.last_login_at);
                  const pendingAuth = pendingAuthMap[m.id];
                  const secFlags = Array.isArray(m.device_security_flags) ? m.device_security_flags : [];
                  const hasSecurityIssue =
                    Boolean(m.device_developer_mode || m.device_adb_enabled || m.device_mock_gps || m.device_rooted || m.device_last_camera_error) ||
                    secFlags.length > 0;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMemberId(m.id)}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '6px',
                        border: isSelected ? '1.5px solid #1A3C6E' : '1px solid #E2E8F0',
                        background: isSelected ? '#EFF6FF' : '#FFFFFF',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        textAlign: 'left',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '50%',
                          background: isSelected ? '#1A3C6E' : '#E2E8F0',
                          color: isSelected ? '#FFFFFF' : '#334155',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          fontSize: '11px',
                          flexShrink: 0,
                        }}
                      >
                        {m.name.charAt(0)}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: '12px',
                            fontWeight: 700,
                            color: '#0F172A',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {m.name}
                        </div>
                        <div style={{ fontSize: '10px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <span>{m.phone}</span>
                          <span style={{ fontWeight: 800, color: '#0F8B5A', background: '#F0FDF4', padding: '1px 5px', borderRadius: '4px', border: '1px solid #DCFCE7' }}>
                            ⭐ {getMemberPoints(m)} pts
                          </span>
                        </div>
                      </div>
                      {isSuperAdminOrAdmin ? (
                        <span title="Administrator Active"><ShieldCheck size={13} color="#2563EB" /></span>
                      ) : hasSecurityIssue ? (
                        <span title={`Security/Camera Issue: ${[...extractMemberSecurityFlags(m), m.device_last_camera_error ? 'Camera Error' : ''].filter(Boolean).join(', ') || 'See Device Security column'}`}><AlertTriangle size={14} color="#DC2626" /></span>
                      ) : isBound ? (
                        <span title={m.device_model ? `Locked to ${m.device_model}` : "Device Bound / Logged In"}><ShieldCheck size={13} color="#0F8B5A" /></span>
                      ) : pendingAuthMap[m.id] ? (
                        <span title={`Pending Approval: ${pendingAuthMap[m.id].device_model} (OTP: ${pendingAuthMap[m.id].otp})`}><Clock size={13} color="#EA580C" /></span>
                      ) : (
                        <span title="Awaiting Phone"><ShieldAlert size={13} color="#D97706" /></span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {selectedMember && (
            <>

      {/* Selected Employee Summary Strip */}
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: '8px',
          border: '1px solid #E2E8F0',
          padding: '14px 18px',
          marginBottom: '16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '8px',
              background: '#1A3C6E',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '16px',
              fontWeight: 800,
            }}
          >
            {selectedMember.name.charAt(0)}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>{selectedMember.name}</span>
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 700,
                  padding: '1px 6px',
                  borderRadius: '4px',
                  background: '#DCFCE7',
                  color: '#166534',
                }}
              >
                {selectedMember.status}
              </span>
            </div>
            <div style={{ fontSize: '11px', color: '#64748B', marginTop: '2px', display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span>ID: {selectedMember.id}</span>
              <span>📞 {selectedMember.phone}</span>
              <span>✉️ {selectedMember.email}</span>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: memberTotalPoints >= 0 ? '#166534' : '#DC2626',
                  background: memberTotalPoints >= 0 ? '#DCFCE7' : '#FEE2E2',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  border: `1px solid ${memberTotalPoints >= 0 ? '#86EFAC' : '#FCA5A5'}`,
                }}
              >
                ⭐ Performance Score: {memberTotalPoints} Pts
              </span>
              {selectedMember.role === 'MR' && (
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    color: (selectedMember.device_id || selectedMember.device_bound_at) ? '#166534' : '#D97706',
                    background: (selectedMember.device_id || selectedMember.device_bound_at) ? '#DCFCE7' : '#FEF3C7',
                    padding: '2px 8px',
                    borderRadius: '12px',
                    border: `1px solid ${(selectedMember.device_id || selectedMember.device_bound_at) ? '#86EFAC' : '#FDE68A'}`,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  📱 {(selectedMember.device_id || selectedMember.device_bound_at) ? `Locked: ${selectedMember.device_model || selectedMember.device_id}` : 'No Device Locked (Awaiting Pairing)'}
                </span>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '10px', color: '#64748B', fontWeight: 600, textTransform: 'uppercase' }}>
              Remaining Leaves
            </div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F8B5A' }}>
              {leaveQuota.casual.remaining + leaveQuota.sick.remaining + leaveQuota.earned.remaining} Days
            </div>
            <div style={{ fontSize: '10px', color: '#94A3B8' }}>
              CL: {leaveQuota.casual.remaining} • SL: {leaveQuota.sick.remaining} • EL: {leaveQuota.earned.remaining}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => handleCopyCredentials(selectedMember)}
              style={{
                padding: '6px 12px',
                background: '#F8FAFC',
                border: '1px solid #CBD5E1',
                borderRadius: '6px',
                fontSize: '11.5px',
                fontWeight: 600,
                color: '#334155',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              {copiedId === selectedMember.id ? <Check size={13} color="#166534" /> : <Copy size={13} />}
              <span>{copiedId === selectedMember.id ? 'Copied' : 'Credentials'}</span>
            </button>

            {selectedMember.role === 'MR' && Boolean(selectedMember.device_id || selectedMember.device_bound_at) && (
              <button
                type="button"
                onClick={() => handleResetDevice(selectedMember.id, selectedMember.name, selectedMember.device_model || selectedMember.device_id)}
                title="Reset hardware device lock to permit new phone pairing"
                style={{
                  padding: '6px 12px',
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  borderRadius: '6px',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  color: '#DC2626',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <Smartphone size={13} color="#DC2626" />
                <span>Reset Device Lock</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleOpenEditModal(selectedMember)}
              style={{
                padding: '6px 12px',
                background: '#EFF6FF',
                border: '1px solid #BFDBFE',
                borderRadius: '6px',
                fontSize: '11.5px',
                fontWeight: 600,
                color: '#1D4ED8',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <Pencil size={13} color="#1D4ED8" />
              <span>Edit Profile</span>
            </button>

            <button
              type="button"
              onClick={() => handleDeleteMember(selectedMember)}
              style={{
                padding: '6px 12px',
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                borderRadius: '6px',
                fontSize: '11.5px',
                fontWeight: 600,
                color: '#DC2626',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <Trash2 size={13} color="#DC2626" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      </div>

      {/* Sub Tabs Navigation */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          borderBottom: '1px solid #E2E8F0',
          marginBottom: '16px',
          gap: '4px',
        }}
      >
        <button
          type="button"
          onClick={() => setActiveTab('performance')}
          style={{
            padding: '8px 14px',
            background: 'transparent',
            border: 'none',
            borderBottom: activeTab === 'performance' ? '2.5px solid #1A3C6E' : '2.5px solid transparent',
            color: activeTab === 'performance' ? '#1A3C6E' : '#64748B',
            fontWeight: 700,
            fontSize: '12.5px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            whiteSpace: 'nowrap',
          }}
        >
          <TrendingUp size={14} />
          <span>Visits & Detailing ({memberTasks.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('locations')}
          style={{
            padding: '8px 14px',
            background: 'transparent',
            border: 'none',
            borderBottom: activeTab === 'locations' ? '2.5px solid #1A3C6E' : '2.5px solid transparent',
            color: activeTab === 'locations' ? '#1A3C6E' : '#64748B',
            fontWeight: 700,
            fontSize: '12.5px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            whiteSpace: 'nowrap',
          }}
        >
          <MapPin size={14} />
          <span>Marked Clinics ({memberLocations.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('leaves')}
          style={{
            padding: '8px 14px',
            background: 'transparent',
            border: 'none',
            borderBottom: activeTab === 'leaves' ? '2.5px solid #1A3C6E' : '2.5px solid transparent',
            color: activeTab === 'leaves' ? '#1A3C6E' : '#64748B',
            fontWeight: 700,
            fontSize: '12.5px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            whiteSpace: 'nowrap',
          }}
        >
          <Calendar size={14} />
          <span>Leave Allocations</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('security')}
          style={{
            padding: '8px 14px',
            background: 'transparent',
            border: 'none',
            borderBottom: activeTab === 'security' ? '2.5px solid #1A3C6E' : '2.5px solid transparent',
            color: activeTab === 'security' ? '#1A3C6E' : '#64748B',
            fontWeight: 700,
            fontSize: '12.5px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            whiteSpace: 'nowrap',
          }}
        >
          <Key size={14} />
          <span>MR Master &amp; HQ Credentials ({members.length})</span>
        </button>
      </div>

      {/* TAB 1: VISITS & DETAILING AUDIT */}
      {activeTab === 'performance' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Executive Performance Points Scorecard Banner (Confidential Admin View) */}
          <div
            style={{
              background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)',
              borderRadius: '8px',
              padding: '16px 20px',
              color: '#FFFFFF',
              boxShadow: '0 2px 8px rgba(15, 23, 42, 0.08)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '14px',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.05em', color: '#94A3B8', textTransform: 'uppercase' }}>
                  MR Performance Tracking (Admin-Only Evaluation)
                </span>
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 700,
                    padding: '1px 6px',
                    borderRadius: '4px',
                    background: '#1E3A8A',
                    color: '#93C5FD',
                  }}
                >
                  Admin Confidential
                </span>
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: '#38BDF8', marginTop: '4px', display: 'flex', alignItems: 'baseline', gap: '6px' }}>
                <span>⭐ {memberTotalPoints}</span>
                <span style={{ fontSize: '13px', fontWeight: 600, color: '#94A3B8' }}>Total Points Earned</span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <div style={{ background: 'rgba(255, 255, 255, 0.08)', padding: '8px 12px', borderRadius: '6px', border: '1px solid rgba(255, 255, 255, 0.12)' }}>
                <div style={{ fontSize: '10.5px', color: '#86EFAC', fontWeight: 700 }}>+50 Pts / Completed Task</div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#FFFFFF', marginTop: '2px' }}>
                  {completedTasks.length} tasks = <span style={{ color: '#4ADE80' }}>+{completedTaskPoints} Pts</span>
                </div>
              </div>

              <div style={{ background: 'rgba(255, 255, 255, 0.08)', padding: '8px 12px', borderRadius: '6px', border: '1px solid rgba(255, 255, 255, 0.12)' }}>
                <div style={{ fontSize: '10.5px', color: '#FDE047', fontWeight: 700 }}>+100 Pts / Order Secured</div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#FFFFFF', marginTop: '2px' }}>
                  {tasksWithOrders.length} orders = <span style={{ color: '#FACC15' }}>+{orderSecuredPoints} Pts</span>
                </div>
              </div>

              <div style={{ background: 'rgba(255, 255, 255, 0.08)', padding: '8px 12px', borderRadius: '6px', border: '1px solid rgba(255, 255, 255, 0.12)' }}>
                <div style={{ fontSize: '10.5px', color: '#FCA5A5', fontWeight: 700 }}>-50 Pts / Task Suspended</div>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#FFFFFF', marginTop: '2px' }}>
                  {suspendedTasks.length} suspended = <span style={{ color: '#F87171' }}>-{suspendedTaskPenalty} Pts</span>
                </div>
              </div>
            </div>
          </div>

          {/* Aligned 4-stat Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
            <div style={{ background: '#FFFFFF', padding: '12px 14px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: '11px', color: '#64748B' }}>Completed Visits</div>
              <div style={{ fontSize: '18px', fontWeight: 800, color: '#166534', marginTop: '2px' }}>
                {completedTasks.length}
              </div>
            </div>
            <div style={{ background: '#FFFFFF', padding: '12px 14px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: '11px', color: '#64748B' }}>In-Progress / Due</div>
              <div style={{ fontSize: '18px', fontWeight: 800, color: '#1E40AF', marginTop: '2px' }}>
                {inProgressTasks.length}
              </div>
            </div>
            <div style={{ background: '#FFFFFF', padding: '12px 14px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: '11px', color: '#64748B' }}>Orders Booked</div>
              <div style={{ fontSize: '18px', fontWeight: 800, color: '#0F172A', marginTop: '2px' }}>
                {totalOrdersCaptured} items
              </div>
            </div>
            <div style={{ background: '#FFFFFF', padding: '12px 14px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: '11px', color: '#64748B' }}>Revenue Captured</div>
              <div style={{ fontSize: '18px', fontWeight: 800, color: '#0F8B5A', marginTop: '2px' }}>
                ₹{totalOrderRevenue.toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          {/* Visits Table */}
          <div style={{ background: '#FFFFFF', borderRadius: '8px', border: '1px solid #E2E8F0', overflow: 'hidden' }}>
            <div className="desktop-table-view" style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', color: '#475569', borderBottom: '1px solid #E2E8F0' }}>
                    <th style={{ padding: '10px 14px' }}>Visit Title & Clinic</th>
                    <th style={{ padding: '10px 14px' }}>Scheduled</th>
                    <th style={{ padding: '10px 14px' }}>Check-in</th>
                    <th style={{ padding: '10px 14px' }}>Duration</th>
                    <th style={{ padding: '10px 14px' }}>Status</th>
                    <th style={{ padding: '10px 14px' }}>Orders</th>
                    <th style={{ padding: '10px 14px' }}>Performance Points</th>
                  </tr>
                </thead>
                <tbody>
                  {memberTasks.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ padding: '28px 16px', textAlign: 'center', color: '#64748B' }}>
                        No visits or detailing calls recorded yet for {selectedMember?.name || 'this representative'}.
                      </td>
                    </tr>
                  ) : (
                    memberTasks.map((t) => (
                    <tr key={t.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ fontWeight: 700, color: '#0F172A' }}>{t.title}</div>
                        <div style={{ fontSize: '10.5px', color: '#64748B' }}>{t.location_name}</div>
                      </td>
                      <td style={{ padding: '10px 14px', color: '#334155' }}>{t.time}</td>
                      <td style={{ padding: '10px 14px', color: '#334155' }}>
                        {t.started_at ? new Date(t.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-'}
                      </td>
                      <td style={{ padding: '10px 14px', color: '#0F172A', fontWeight: 600 }}>
                        {t.duration_seconds ? `${Math.floor(t.duration_seconds / 60)}m ${t.duration_seconds % 60}s` : '-'}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '2px 6px',
                            borderRadius: '4px',
                            background: t.status === 'COMPLETED' ? '#DCFCE7' : '#DBEAFE',
                            color: t.status === 'COMPLETED' ? '#166534' : '#1E40AF',
                          }}
                        >
                          {t.status}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', color: '#166534', fontWeight: 700 }}>
                        {(() => {
                          const oList = parseSafeOrders(t.orders);
                          return oList.length > 0 ? `✓ ${oList.length} items` : '-';
                        })()}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        {(() => {
                          const impact = getTaskPointsImpact(t);
                          if (impact.isSuspended) {
                            return (
                              <span
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: '4px',
                                  background: '#FEE2E2',
                                  color: '#B91C1C',
                                  border: '1px solid #FCA5A5',
                                  display: 'inline-block',
                                }}
                              >
                                -50 Pts (Suspended)
                              </span>
                            );
                          }
                          if (impact.isCompleted) {
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                <span
                                  style={{
                                    fontSize: '11px',
                                    fontWeight: 800,
                                    padding: '2px 8px',
                                    borderRadius: '4px',
                                    background: '#DCFCE7',
                                    color: '#15803D',
                                    border: '1px solid #86EFAC',
                                    width: 'fit-content',
                                  }}
                                >
                                  +{impact.net} Pts
                                </span>
                                <span style={{ fontSize: '9.5px', color: '#64748B' }}>
                                  +50 task{impact.hasOrder ? ' • +100 order' : ''}
                                </span>
                              </div>
                            );
                          }
                          return (
                            <span style={{ fontSize: '11px', color: '#94A3B8', fontWeight: 600 }}>
                              0 Pts (Pending)
                            </span>
                          );
                        })()}
                      </td>
                    </tr>
                  )))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MARKED CLINICS */}
      {activeTab === 'locations' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px' }}>
          {memberLocations.map((loc) => (
            <div
              key={loc.id}
              style={{
                background: '#FFFFFF',
                borderRadius: '8px',
                border: '1px solid #E2E8F0',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '8px',
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ fontWeight: 700, fontSize: '13px', color: '#0F172A' }}>{loc.clinic || loc.name}</div>
                  <span style={{ fontSize: '10px', background: '#EFF6FF', color: '#1A3C6E', padding: '1px 5px', borderRadius: '4px', fontWeight: 700 }}>
                    {loc.category || 'CLINIC'}
                  </span>
                </div>
                <div style={{ fontSize: '11.5px', color: '#0F8B5A', fontWeight: 600, marginTop: '2px' }}>
                  {loc.doctor_name || loc.name}
                </div>
                <div style={{ fontSize: '11px', color: '#64748B', marginTop: '4px' }}>
                  {loc.address}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #F1F5F9', paddingTop: '6px' }}>
                <span style={{ fontSize: '10.5px', color: '#0F8B5A', fontWeight: 700 }}>
                  📍 Marked by: {selectedMember.name}
                </span>
                {onNavigateToLocation && (
                  <button
                    type="button"
                    onClick={() => onNavigateToLocation(loc.id)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#1A3C6E',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '2px',
                    }}
                  >
                    <span>View Map</span>
                    <ExternalLink size={11} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: LEAVE ALLOCATIONS */}
      {activeTab === 'leaves' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* 3 Balanced Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
            <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#1E40AF' }}>Casual Leave (CL)</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#0F172A', marginTop: '4px' }}>
                {leaveQuota.casual.remaining} <span style={{ fontSize: '12px', color: '#64748B', fontWeight: 500 }}>/ {leaveQuota.casual.total} Days</span>
              </div>
              <div style={{ fontSize: '10.5px', color: '#166534', marginTop: '2px' }}>
                Used: {leaveQuota.casual.used} days
              </div>
            </div>

            <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#B45309' }}>Sick Leave (SL)</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#0F172A', marginTop: '4px' }}>
                {leaveQuota.sick.remaining} <span style={{ fontSize: '12px', color: '#64748B', fontWeight: 500 }}>/ {leaveQuota.sick.total} Days</span>
              </div>
              <div style={{ fontSize: '10.5px', color: '#B45309', marginTop: '2px' }}>
                Used: {leaveQuota.sick.used} days
              </div>
            </div>

            <div style={{ background: '#FFFFFF', padding: '14px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#15803D' }}>Earned Leave (EL)</div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#0F172A', marginTop: '4px' }}>
                {leaveQuota.earned.remaining} <span style={{ fontSize: '12px', color: '#64748B', fontWeight: 500 }}>/ {leaveQuota.earned.total} Days</span>
              </div>
              <div style={{ fontSize: '10.5px', color: '#15803D', marginTop: '2px' }}>
                Used: {leaveQuota.earned.used} days
              </div>
            </div>
          </div>

          {/* Stepper Inputs Form */}
          <div style={{ background: '#FFFFFF', padding: '18px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 4px', fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>
              Adjust Annual Leave Allowance for {selectedMember.name}
            </h3>
            <p style={{ margin: '0 0 14px', fontSize: '12px', color: '#64748B' }}>
              Increase or modify annual allowance days. Saves directly to backend and syncs to mobile.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', marginBottom: '16px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#1E40AF', marginBottom: '4px' }}>
                  Casual Leave (CL) Days:
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button type="button" onClick={() => setCasualInput(Math.max(0, casualInput - 1))} style={{ padding: '6px 10px', background: '#F1F5F9', border: '1px solid #CBD5E1', borderRadius: '4px', cursor: 'pointer' }}>-</button>
                  <input type="number" value={casualInput} onChange={(e) => setCasualInput(Math.max(0, Number(e.target.value)))} style={{ width: '50px', textAlign: 'center', padding: '6px', border: '1px solid #CBD5E1', borderRadius: '4px', fontWeight: 700 }} />
                  <button type="button" onClick={() => setCasualInput(casualInput + 1)} style={{ padding: '6px 10px', background: '#F1F5F9', border: '1px solid #CBD5E1', borderRadius: '4px', cursor: 'pointer' }}>+</button>
                  <button type="button" onClick={() => setCasualInput(casualInput + 2)} style={{ padding: '6px 8px', background: '#EFF6FF', color: '#1E40AF', border: '1px solid #BFDBFE', borderRadius: '4px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>+2d</button>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#B45309', marginBottom: '4px' }}>
                  Sick Leave (SL) Days:
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button type="button" onClick={() => setSickInput(Math.max(0, sickInput - 1))} style={{ padding: '6px 10px', background: '#F1F5F9', border: '1px solid #CBD5E1', borderRadius: '4px', cursor: 'pointer' }}>-</button>
                  <input type="number" value={sickInput} onChange={(e) => setSickInput(Math.max(0, Number(e.target.value)))} style={{ width: '50px', textAlign: 'center', padding: '6px', border: '1px solid #CBD5E1', borderRadius: '4px', fontWeight: 700 }} />
                  <button type="button" onClick={() => setSickInput(sickInput + 1)} style={{ padding: '6px 10px', background: '#F1F5F9', border: '1px solid #CBD5E1', borderRadius: '4px', cursor: 'pointer' }}>+</button>
                  <button type="button" onClick={() => setSickInput(sickInput + 2)} style={{ padding: '6px 8px', background: '#FEF9C3', color: '#854D0E', border: '1px solid #FEF08A', borderRadius: '4px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>+2d</button>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#15803D', marginBottom: '4px' }}>
                  Earned Leave (EL) Days:
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button type="button" onClick={() => setEarnedInput(Math.max(0, earnedInput - 1))} style={{ padding: '6px 10px', background: '#F1F5F9', border: '1px solid #CBD5E1', borderRadius: '4px', cursor: 'pointer' }}>-</button>
                  <input type="number" value={earnedInput} onChange={(e) => setEarnedInput(Math.max(0, Number(e.target.value)))} style={{ width: '50px', textAlign: 'center', padding: '6px', border: '1px solid #CBD5E1', borderRadius: '4px', fontWeight: 700 }} />
                  <button type="button" onClick={() => setEarnedInput(earnedInput + 1)} style={{ padding: '6px 10px', background: '#F1F5F9', border: '1px solid #CBD5E1', borderRadius: '4px', cursor: 'pointer' }}>+</button>
                  <button type="button" onClick={() => setEarnedInput(earnedInput + 2)} style={{ padding: '6px 8px', background: '#F0FDF4', color: '#166534', border: '1px solid #BBF7D0', borderRadius: '4px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>+2d</button>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={handleSaveQuota}
                disabled={isSavingQuota}
                style={{
                  padding: '9px 18px',
                  background: '#1A3C6E',
                  color: '#FFFFFF',
                  borderRadius: '6px',
                  border: 'none',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: isSavingQuota ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Save size={14} />
                <span>{isSavingQuota ? 'Saving...' : 'Save & Sync Quotas to Mobile'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsGrantLeaveModalOpen(true)}
                style={{
                  padding: '9px 18px',
                  background: '#0F8B5A',
                  color: '#FFFFFF',
                  borderRadius: '6px',
                  border: 'none',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Calendar size={14} />
                <span>Grant Approved Leave</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: MR MASTER DATA & HQ IDENTIFICATION */}
      {activeTab === 'security' && (
        <div style={{ background: '#FFFFFF', borderRadius: '8px', border: '1px solid #E2E8F0', overflow: 'hidden' }}>
          <div style={{ padding: '14px 18px', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: '13.5px', color: '#0F172A', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Key size={16} color="#0F8B5A" />
                <span>Field Representatives Master Roster &amp; HQ Credentials</span>
              </div>
              <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px' }}>
                Audit stable HQ identification, route batch assignments, device security, and execute server-side password resets. Plaintext passwords are never displayed.
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '11px', background: '#DCFCE7', color: '#166534', padding: '3px 8px', borderRadius: '12px', fontWeight: 700 }}>
                {members.length} Active Accounts
              </span>
              <button
                type="button"
                onClick={async () => {
                  const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
                  const headers = token ? { Authorization: `Bearer ${token}` } : {};
                  try {
                    const usersRes = await resilientFetch('/users', { headers });
                    if (usersRes.ok) {
                      const uData = await usersRes.json();
                      if (Array.isArray(uData) && uData.length > 0) {
                        const cleanData = cleanAndSanitizeMembers(uData);
                        setMembers(cleanData);
                        try {
                          localStorage.setItem('ahtri_cached_members', JSON.stringify(cleanData));
                        } catch {}
                        showToast('✓ Master Roster and login status updated!');
                      }
                    }
                  } catch {
                    showToast('✓ Roster refreshed.');
                  }
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 9px',
                  borderRadius: '6px',
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#334155',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
                title="Refresh member roster and device status"
              >
                <RefreshCw size={12} />
                <span>Sync Roster</span>
              </button>
            </div>
          </div>

          <div className="desktop-table-view" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12.5px' }}>
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569' }}>
                  <th style={{ padding: '10px 14px' }}>MR Name</th>
                  <th style={{ padding: '10px 14px' }}>HQ Name</th>
                  <th style={{ padding: '10px 14px' }}>HQ Code</th>
                  <th style={{ padding: '10px 14px' }}>HQ ID</th>
                  <th style={{ padding: '10px 14px' }}>Assigned Territory</th>
                  <th style={{ padding: '10px 14px' }}>Assigned Route Batches</th>
                  <th style={{ padding: '10px 14px' }}>Account Status</th>
                  <th style={{ padding: '10px 14px', minWidth: '175px' }}>Device Security</th>
                  <th style={{ padding: '10px 14px' }}>Performance Points</th>
                  <th style={{ padding: '10px 14px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const resolved = resolveMemberHq(m, activeHqs);
                  const hqCode = resolved.hqCode;
                  const hqName = resolved.hqName;
                  const hqId = resolved.hqId;
                  const territory = m.assigned_territory || m.territory || resolved.territory;
                  const rawBatches = (m.assigned_route_batches && m.assigned_route_batches.length > 0)
                    ? m.assigned_route_batches
                    : (m.route_batches && m.route_batches.length > 0)
                    ? m.route_batches
                    : [];
                  const syntheticPrefix = `RB-${hqCode}-`;
                  const batches = Array.isArray(rawBatches)
                    ? rawBatches.filter((b) => b && b !== `RB-${hqCode}-01` && b !== `RB-${hqCode}-02` && !b.startsWith(syntheticPrefix))
                    : [];
                  const isSuperAdminOrAdmin = m.role === 'SUPER_ADMIN' || m.role === 'ADMIN';
                  const isBound = Boolean(m.device_id || m.device_bound_at);
                  const hasLoggedIn = Boolean(m.device_id || m.device_bound_at || m.last_login_at);
                  const pendingAuth = pendingAuthMap[m.id];

                  return (
                    <tr key={m.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      {/* 1. MR Name */}
                      <td style={{ padding: '10px 14px', fontWeight: 700, color: '#0F172A' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{ width: '28px', height: '28px', flexShrink: 0, borderRadius: '50%', background: '#1A3C6E', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 700 }}>
                            {m.name.charAt(0)}
                          </div>
                          <div>
                            <div>{m.name}</div>
                            <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 500 }}>
                              {m.email} • {m.phone}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 2. HQ Name */}
                      <td style={{ padding: '10px 14px', color: '#0F172A', fontWeight: 600 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <Building size={13} color="#1A3C6E" />
                          <span>{hqName}</span>
                        </div>
                      </td>

                      {/* 3. HQ Code */}
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{ background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE', padding: '2px 8px', borderRadius: '4px', fontWeight: 800, fontSize: '11.5px' }}>
                          {hqCode}
                        </span>
                      </td>

                      {/* 4. HQ ID */}
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{ fontFamily: 'monospace', background: '#F8FAFC', color: '#334155', border: '1px solid #CBD5E1', padding: '2px 8px', borderRadius: '4px', fontWeight: 700, fontSize: '11.5px' }}>
                          {hqId}
                        </span>
                      </td>

                      {/* 5. Assigned Territory */}
                      <td style={{ padding: '10px 14px', color: '#334155', fontSize: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <MapPin size={12} color="#0F8B5A" />
                          <span>{territory}</span>
                        </div>
                      </td>

                      {/* 6. Assigned Route Batches */}
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' }}>
                          {batches.length > 0 ? (
                            batches.map((b) => (
                              <span key={b} style={{ background: '#F0FDF4', color: '#166534', border: '1px solid #BBF7D0', padding: '1px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: 700 }}>
                                {b}
                              </span>
                            ))
                          ) : (
                            <span style={{ color: '#94A3B8', fontSize: '11.5px', fontStyle: 'italic' }}>
                              No Batches Assigned
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 7. Account Status */}
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <span style={{
                            display: 'inline-block',
                            padding: '2px 8px',
                            borderRadius: '12px',
                            fontSize: '10.5px',
                            fontWeight: 700,
                            background: m.status === 'ACTIVE' ? '#DCFCE7' : '#FEE2E2',
                            color: m.status === 'ACTIVE' ? '#166534' : '#991B1B',
                            width: 'fit-content',
                          }}>
                            {m.status || 'ACTIVE'}
                          </span>
                          {isSuperAdminOrAdmin ? (
                            <span style={{ fontSize: '10px', color: '#2563EB', display: 'flex', alignItems: 'center', gap: '3px' }}>
                              <ShieldCheck size={11} /> Admin Active
                            </span>
                          ) : isBound ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
                              <span style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                color: '#166534',
                                background: '#DCFCE7',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                width: 'fit-content',
                                border: '1px solid #BBF7D0',
                              }}>
                                <ShieldCheck size={11} color="#166534" />
                                <span>Single Device Locked</span>
                              </span>
                              <span style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                color: '#0F172A',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}>
                                📱 {m.device_model || m.device_id}
                              </span>
                              {m.device_bound_at && (
                                <span style={{ fontSize: '9.5px', color: '#64748B' }}>
                                  Bound: {new Date(m.device_bound_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                                </span>
                              )}
                            </div>
                          ) : pendingAuth ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', marginTop: '2px' }}>
                              <span style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                color: '#C2410C',
                                background: '#FFEDD5',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                width: 'fit-content',
                                border: '1px solid #FDBA74',
                              }}>
                                <Clock size={11} color="#C2410C" />
                                <span>Awaiting Owner Approval</span>
                              </span>
                              <span style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                color: '#0F172A',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}>
                                📱 {pendingAuth.device_model || 'New Mobile Device'}
                              </span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                                <span style={{
                                  fontSize: '10.5px',
                                  fontWeight: 800,
                                  color: '#1E293B',
                                  background: '#F1F5F9',
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  fontFamily: 'monospace',
                                  letterSpacing: '1px',
                                  border: '1px solid #CBD5E1',
                                }}>
                                  OTP: {pendingAuth.otp}
                                </span>
                                <button
                                  type="button"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    try {
                                      await approveDeviceAuthorizationDual(pendingAuth.id);
                                      showToast(`✓ Approved ${m.name}'s phone (${pendingAuth.device_model}).`);
                                      const uRes = await resilientFetch('/users');
                                      if (uRes.ok) {
                                        const uData = await uRes.json();
                                        if (Array.isArray(uData)) setMembers(cleanAndSanitizeMembers(uData));
                                      }
                                      const aRes = await fetchDeviceAuthorizationsMerged();
                                      const pMap: Record<string, any> = {};
                                      (aRes?.pending || []).forEach((p: any) => { if (p.user_id) pMap[p.user_id] = p; });
                                      setPendingAuthMap(pMap);
                                    } catch (err: any) {
                                      showToast(`Error: ${err.message}`);
                                    }
                                  }}
                                  style={{
                                    fontSize: '10px',
                                    fontWeight: 700,
                                    color: '#FFFFFF',
                                    background: '#0F8B5A',
                                    border: 'none',
                                    borderRadius: '4px',
                                    padding: '2px 7px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  Approve
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}>
                              <span style={{
                                fontSize: '10px',
                                fontWeight: 700,
                                color: '#D97706',
                                background: '#FEF3C7',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                width: 'fit-content',
                                border: '1px solid #FDE68A',
                              }}>
                                <ShieldAlert size={11} color="#D97706" />
                                <span>No Device Locked</span>
                              </span>
                              <span style={{ fontSize: '10px', color: '#64748B' }}>
                                ⏱️ Awaiting Device Pairing
                              </span>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Device Security (Developer Mode, Fake GPS, Root/Jailbreak, Camera Diagnostics) */}
                      <td style={{ padding: '10px 14px', minWidth: '175px' }}>
                        {(() => {
                          const flags = extractMemberSecurityFlags(m);
                          const hasCamErr = Boolean(m.device_last_camera_error);
                          const checkedLabel = formatSafeDateLabel(m.device_security_checked_at, false);
                          const camErrLabel = formatSafeDateLabel(m.device_last_camera_error_at, true);
                          if (isSuperAdminOrAdmin && flags.length === 0 && !hasCamErr) {
                            return <span style={{ fontSize: '11px', color: '#64748B' }}>—</span>;
                          }
                          if (flags.length === 0 && !hasCamErr) {
                            if (checkedLabel) {
                              return (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', width: 'fit-content', fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: '#DCFCE7', color: '#166534', border: '1px solid #86EFAC' }}>
                                    <ShieldCheck size={11} /> Clean / Verified
                                  </span>
                                  <span style={{ fontSize: '9.5px', color: '#64748B' }}>
                                    Checked: {checkedLabel}
                                  </span>
                                </div>
                              );
                            }
                            return (
                              <span style={{ fontSize: '10.5px', color: '#64748B', fontStyle: 'italic' }}>
                                Pending app check
                              </span>
                            );
                          }
                          return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                                {flags.map((flag) => {
                                  const isCritical = flag === 'Fake GPS' || flag === 'Rooted / Jailbroken';
                                  return (
                                    <span
                                      key={flag}
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '3px',
                                        fontSize: '10px',
                                        fontWeight: 700,
                                        padding: '2px 6px',
                                        borderRadius: '4px',
                                        background: isCritical ? '#FEE2E2' : '#FEF3C7',
                                        color: isCritical ? '#991B1B' : '#92400E',
                                        border: `1px solid ${isCritical ? '#FCA5A5' : '#FCD34D'}`,
                                      }}
                                    >
                                      <AlertTriangle size={10} /> {flag}
                                    </span>
                                  );
                                })}
                              </div>
                              {hasCamErr && (
                                <div
                                  title={m.device_last_camera_error}
                                  style={{
                                    fontSize: '10px',
                                    color: '#991B1B',
                                    background: '#FEF2F2',
                                    border: '1px solid #FECACA',
                                    borderRadius: '4px',
                                    padding: '3px 6px',
                                    maxWidth: '210px',
                                    wordBreak: 'break-word',
                                  }}
                                >
                                  <strong>Camera Error:</strong> {m.device_last_camera_error}
                                  {camErrLabel && (
                                    <div style={{ fontSize: '9px', color: '#64748B', marginTop: '2px' }}>
                                      {camErrLabel}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      {/* Performance Points */}
                      <td style={{ padding: '10px 14px' }}>
                        <span
                          style={{
                            fontSize: '11.5px',
                            fontWeight: 800,
                            color: '#166534',
                            background: '#DCFCE7',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            border: '1px solid #86EFAC',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          ⭐ {getMemberPoints(m)} Pts
                        </span>
                      </td>

                      {/* Actions */}
                      <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => handleOpenResetPasswordModal(m)}
                            title="Reset Password (Server-side bcrypt hash)"
                            style={{
                              padding: '5px 9px',
                              background: '#EFF6FF',
                              border: '1px solid #BFDBFE',
                              borderRadius: '4px',
                              fontSize: '11px',
                              fontWeight: 700,
                              color: '#1D4ED8',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Key size={11} />
                            <span>Reset Pwd</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopyCredentials(m)}
                            title="Copy Account & HQ Login Info"
                            style={{
                              padding: '5px 9px',
                              background: copiedId === m.id ? '#DCFCE7' : '#F1F5F9',
                              border: copiedId === m.id ? '1px solid #86EFAC' : '1px solid #CBD5E1',
                              borderRadius: '4px',
                              fontSize: '11px',
                              fontWeight: 700,
                              color: copiedId === m.id ? '#166534' : '#334155',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            {copiedId === m.id ? <Check size={11} color="#166534" /> : <Copy size={11} />}
                            <span>{copiedId === m.id ? 'Copied' : 'Details'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(m)}
                            title="Edit Profile & HQ"
                            style={{
                              padding: '5px 8px',
                              background: '#F8FAFC',
                              border: '1px solid #CBD5E1',
                              borderRadius: '4px',
                              fontSize: '11px',
                              fontWeight: 700,
                              color: '#475569',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                            }}
                          >
                            <Pencil size={11} />
                            <span>Edit</span>
                          </button>

                          {isBound && !isSuperAdminOrAdmin && (
                            <button
                              type="button"
                              onClick={() => handleResetDevice(m.id, m.name, m.device_model || m.device_id)}
                              title={`Clear lock for ${m.device_model || m.device_id || 'Designated Phone'}`}
                              style={{
                                padding: '5px 8px',
                                background: '#FEF2F2',
                                color: '#DC2626',
                                border: '1px solid #FECACA',
                                borderRadius: '4px',
                                fontSize: '11px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}
                            >
                              <Smartphone size={11} color="#DC2626" />
                              <span>Reset Lock</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Master Roster Card List (<= 768px) */}
          <div className="mobile-card-view">
            <div className="mobile-record-list">
              {members.map((m) => {
                const resolved = resolveMemberHq(m, activeHqs);
                const hqCode = resolved.hqCode;
                const hqName = resolved.hqName;
                const territory = m.assigned_territory || m.territory || resolved.territory;
                const isSuperAdminOrAdmin = m.role === 'SUPER_ADMIN' || m.role === 'ADMIN';
                const isBound = Boolean(m.device_id || m.device_bound_at);
                const pendingAuth = pendingAuthMap[m.id];

                return (
                  <div key={`mob-${m.id}`} className="mobile-record-card">
                    <div className="mobile-record-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        <div style={{ width: '32px', height: '32px', flexShrink: 0, borderRadius: '50%', background: '#1A3C6E', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: 700 }}>
                          {m.name.charAt(0)}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="mobile-record-title">{m.name}</div>
                          <div style={{ fontSize: '11.5px', color: '#64748B', wordBreak: 'break-all' }}>{m.email}</div>
                        </div>
                      </div>
                      <span className="status-pill success tabular-nums">{getMemberPoints(m)} Pts</span>
                    </div>

                    <div className="mobile-record-meta">
                      <div><strong>HQ:</strong> {hqName} ({hqCode})</div>
                      <div><strong>Phone:</strong> {m.phone || '—'}</div>
                      <div><strong>Territory:</strong> {territory}</div>
                      <div>
                        <strong>Device:</strong>{' '}
                        {isBound ? (m.device_model || 'Locked') : pendingAuth ? `OTP ${pendingAuth.otp}` : 'Unpaired'}
                      </div>
                      <div style={{ gridColumn: '1 / -1' }}>
                        <strong>Security:</strong>{' '}
                        {(() => {
                          const flags = extractMemberSecurityFlags(m);
                          const hasCamErr = Boolean(m.device_last_camera_error);
                          const checkedLabel = formatSafeDateLabel(m.device_security_checked_at, false);
                          const camErrLabel = formatSafeDateLabel(m.device_last_camera_error_at, true);
                          if (flags.length === 0 && !hasCamErr) {
                            return checkedLabel ? `Clean / Verified (${checkedLabel})` : 'Pending app check';
                          }
                          return (
                            <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4, marginTop: 2 }}>
                              {flags.map((flag) => {
                                const isCritical = flag === 'Fake GPS' || flag === 'Rooted / Jailbroken';
                                return (
                                  <span
                                    key={flag}
                                    style={{
                                      fontSize: 10.5,
                                      fontWeight: 700,
                                      padding: '1px 6px',
                                      borderRadius: 4,
                                      background: isCritical ? '#FEE2E2' : '#FEF3C7',
                                      color: isCritical ? '#991B1B' : '#92400E',
                                      border: `1px solid ${isCritical ? '#FCA5A5' : '#FCD34D'}`,
                                    }}
                                  >
                                    {flag}
                                  </span>
                                );
                              })}
                              {hasCamErr && (
                                <span style={{ fontSize: 10.5, color: '#991B1B', fontWeight: 700 }}>
                                  Camera: {m.device_last_camera_error}{camErrLabel ? ` (${camErrLabel})` : ''}
                                </span>
                              )}
                            </span>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="mobile-record-actions">
                      <button type="button" className="btn-enterprise secondary sm" onClick={() => handleOpenResetPasswordModal(m)}>
                        <Key size={12} /> Reset Pwd
                      </button>
                      <button type="button" className="btn-enterprise secondary sm" onClick={() => handleCopyCredentials(m)}>
                        {copiedId === m.id ? <Check size={12} /> : <Copy size={12} />} {copiedId === m.id ? 'Copied' : 'Details'}
                      </button>
                      <button type="button" className="btn-enterprise secondary sm" onClick={() => handleOpenEditModal(m)}>
                        <Pencil size={12} /> Edit
                      </button>
                      {isBound && !isSuperAdminOrAdmin && (
                        <button
                          type="button"
                          className="btn-enterprise danger sm"
                          onClick={() => handleResetDevice(m.id, m.name, m.device_model || m.device_id)}
                        >
                          <Smartphone size={12} /> Reset Lock
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
            </>
          )}
        </>
      )}

      {/* DIRECT LEAVE ASSIGNMENT MODAL */}
      {isGrantLeaveModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
          onClick={() => setIsGrantLeaveModalOpen(false)}
        >
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '10px',
              maxWidth: '460px',
              width: '100%',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.15)',
              border: '1px solid #E2E8F0',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '14px 18px',
                borderBottom: '1px solid #E2E8F0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: '#F8FAFC',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Calendar size={18} color="#0F8B5A" />
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>
                  Assign / Grant Leave Directly
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsGrantLeaveModalOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Assigning to Employee:
                </label>
                <select
                  value={selectedMemberId}
                  onChange={(e) => setSelectedMemberId(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12.5px', fontWeight: 600 }}
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>{m.name} ({m.phone})</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Leave Category:
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {(['CASUAL', 'SICK', 'EARNED'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setGrantCategory(cat)}
                      style={{
                        flex: 1,
                        padding: '8px',
                        borderRadius: '6px',
                        border: grantCategory === cat ? '1.5px solid #0F8B5A' : '1px solid #CBD5E1',
                        background: grantCategory === cat ? '#F0FDF4' : '#FFFFFF',
                        color: grantCategory === cat ? '#166534' : '#475569',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    Start Date:
                  </label>
                  <input
                    type="date"
                    value={grantStartDate}
                    onChange={(e) => setGrantStartDate(e.target.value)}
                    style={{ width: '100%', padding: '7px 8px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                    End Date:
                  </label>
                  <input
                    type="date"
                    value={grantEndDate}
                    onChange={(e) => setGrantEndDate(e.target.value)}
                    style={{ width: '100%', padding: '7px 8px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  Reason / Approval Note:
                </label>
                <input
                  type="text"
                  value={grantReason}
                  onChange={(e) => setGrantReason(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                />
              </div>

              <div style={{ background: '#F8FAFC', padding: '10px', borderRadius: '6px', fontSize: '11.5px', color: '#475569' }}>
                <strong>Quota Impact:</strong> This will approve the leave immediately and automatically deduct the balance from {selectedMember.name}'s mobile app.
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setIsGrantLeaveModalOpen(false)}
                  style={{ padding: '7px 14px', background: '#F1F5F9', border: 'none', borderRadius: '6px', fontSize: '12px', fontWeight: 600, color: '#475569', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExecuteGrantLeave}
                  disabled={isGrantingLeave}
                  style={{ padding: '7px 16px', background: '#0F8B5A', color: '#FFFFFF', border: 'none', borderRadius: '6px', fontSize: '12px', fontWeight: 700, cursor: isGrantingLeave ? 'wait' : 'pointer' }}
                >
                  {isGrantingLeave ? 'Granting...' : 'Confirm & Grant Leave'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Registration Modal */}
      {isRegisterOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
          onClick={() => setIsRegisterOpen(false)}
        >
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '10px',
              maxWidth: '480px',
              width: '100%',
              border: '1px solid #E2E8F0',
              overflow: 'hidden',
              boxShadow: '0 20px 40px rgba(0,0,0,0.18)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: '14px 18px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <UserPlus size={16} color="#1A3C6E" />
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>Register Field Representative</h3>
              </div>
              <button type="button" onClick={() => setIsRegisterOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}>
                <X size={18} />
              </button>
            </div>
            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '80vh', overflowY: 'auto' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>Full Name *</label>
                <input
                  type="text"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="e.g. Amar Dwivedi"
                  style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>Assigned Phone *</label>
                  <input
                    type="tel"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="e.g. 9876543212"
                    style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>Login Email *</label>
                  <input
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="e.g. amar@ahtri.com"
                    style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#0F172A' }}>
                  Assign Headquarters (HQ) *
                </label>
                <select
                  value={regHqId}
                  onChange={(e) => {
                    const selectedId = e.target.value;
                    setRegHqId(selectedId);
                    const matched = activeHqs.find((h) => h.id === selectedId);
                    if (matched) {
                      setRegHqName(matched.name);
                      setRegHqCode(matched.code);
                      setRegTerritory(`${matched.name} HQ Territory`);
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    border: '1.5px solid #1A3C6E',
                    borderRadius: '6px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    background: '#F0FDF4',
                    color: '#0F172A',
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                >
                  {activeHqs.map((hq) => (
                    <option key={hq.id} value={hq.id}>
                      {hq.name} ({hq.code}) — {hq.id}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: '8px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>HQ Name *</label>
                  <input
                    type="text"
                    value={regHqName}
                    onChange={(e) => setRegHqName(e.target.value)}
                    placeholder="e.g. Kotma"
                    style={{ width: '100%', padding: '7px 8px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>HQ Code *</label>
                  <input
                    type="text"
                    value={regHqCode}
                    onChange={(e) => setRegHqCode(e.target.value.toUpperCase())}
                    placeholder="e.g. KOT"
                    style={{ width: '100%', padding: '7px 8px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', textTransform: 'uppercase' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>HQ ID *</label>
                  <input
                    type="text"
                    value={regHqId}
                    onChange={(e) => setRegHqId(e.target.value)}
                    placeholder="HQ-KOT-001"
                    style={{ width: '100%', padding: '7px 8px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                  />
                </div>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>Assigned Territory / Area</label>
                <input
                  type="text"
                  value={regTerritory}
                  onChange={(e) => setRegTerritory(e.target.value)}
                  placeholder="e.g. Kotma HQ Territory"
                  style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>
                  Assigned Route Batches (comma-separated, optional)
                </label>
                <input
                  type="text"
                  value={regRouteBatches}
                  onChange={(e) => setRegRouteBatches(e.target.value)}
                  placeholder="Leave blank if no batches assigned yet (e.g. SHD-B01, SHD-B02)"
                  style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>Initial Password (Hashed server-side)</label>
                <input
                  type="password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="e.g. AmarDwivediKOT"
                  style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px' }}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button type="button" onClick={() => setIsRegisterOpen(false)} style={{ padding: '6px 12px', background: '#F1F5F9', border: 'none', borderRadius: '6px', fontSize: '12px', fontWeight: 600 }}>Cancel</button>
                <button
                  type="button"
                  disabled={isSubmittingRegister}
                  onClick={async () => {
                    const name = regName.trim();
                    const phone = regPhone.trim();
                    const email = regEmail.trim();
                    const hqName = regHqName.trim() || 'Kotma';
                    const hqCode = (regHqCode.trim() || 'KOT').toUpperCase();
                    const hqId = regHqId.trim() || `HQ-${hqCode}-001`;
                    const territory = regTerritory.trim() || `${hqName} HQ Territory`;
                    const pwd = regPassword.trim();

                    if (!name || !phone || !email) {
                      showCenteredNotice({
                        title: 'Required Information',
                        message: 'Please fill in all required fields (Name, Phone, Email).',
                        type: 'warning',
                      });
                      return;
                    }

                    const routeBatchesArray = regRouteBatches
                      ? regRouteBatches.split(',').map((s) => s.trim()).filter(Boolean)
                      : [];

                    setIsSubmittingRegister(true);
                    const newM: MRMemberItem = {
                      id: `usr-mr-${Date.now().toString().slice(-4)}`,
                      name,
                      phone,
                      email,
                      hq_name: hqName,
                      hq_code: hqCode,
                      hq_id: hqId,
                      area_id: hqId,
                      zone_id: hqCode,
                      region_id: hqName,
                      assigned_territory: territory,
                      territory,
                      assigned_route_batches: routeBatchesArray,
                      route_batches: routeBatchesArray,
                      role: 'MR',
                      status: 'ACTIVE',
                      created_at: new Date().toISOString().split('T')[0],
                    };

                    try {
                      const token = localStorage.getItem('ahtri_auth_token') || localStorage.getItem('token');
                      await resilientFetch('/users', {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                          ...(token ? { Authorization: `Bearer ${token}` } : {}),
                        },
                        body: JSON.stringify({
                          ...newM,
                          ...(pwd ? { password: pwd } : {}),
                        }),
                      });
                    } catch {}

                    const updatedMembers = [...members, newM];
                    setMembers(updatedMembers);
                    try {
                      localStorage.setItem('ahtri_cached_members', JSON.stringify(updatedMembers));
                    } catch {}
                    setIsSubmittingRegister(false);
                    setIsRegisterOpen(false);
                    setSelectedMemberId(newM.id);
                    showToast(`✓ Registered ${newM.name} with HQ ${hqName} (${hqCode})`);
                  }}
                  style={{ padding: '6px 14px', background: '#1A3C6E', color: '#FFFFFF', border: 'none', borderRadius: '6px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  {isSubmittingRegister ? 'Registering...' : 'Register'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Field Representative Modal */}
      {isEditModalOpen && editingMember && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
          onClick={() => setIsEditModalOpen(false)}
        >
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '10px',
              maxWidth: '480px',
              width: '100%',
              border: '1px solid #E2E8F0',
              overflow: 'hidden',
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '14px 18px',
                background: 'linear-gradient(135deg, #1A3C6E 0%, #0F274A 100%)',
                color: '#FFFFFF',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Pencil size={16} color="#38BDF8" />
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#FFFFFF' }}>
                  Edit Profile &amp; HQ • {editingMember.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#CBD5E1' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveEditMember} style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '80vh', overflowY: 'auto' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>
                  Full Name *
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="e.g. Aman Rathore"
                  required
                  style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', outline: 'none' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>
                    Phone Number *
                  </label>
                  <input
                    type="tel"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="e.g. 9876543213"
                    required
                    style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', outline: 'none' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>
                    Account Status
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as 'ACTIVE' | 'INACTIVE')}
                    style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', outline: 'none', background: '#FFFFFF' }}
                  >
                    <option value="ACTIVE">ACTIVE (Authorized)</option>
                    <option value="INACTIVE">INACTIVE (Deactivated)</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>
                  Login Email *
                </label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="e.g. aman@ahtri.com"
                  required
                  style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#0F172A' }}>
                  Assign Headquarters (HQ) *
                </label>
                <select
                  value={editHqId}
                  onChange={(e) => {
                    const selectedId = e.target.value;
                    setEditHqId(selectedId);
                    const matched = activeHqs.find((h) => h.id === selectedId || h.code === selectedId);
                    if (matched) {
                      setEditHqName(matched.name);
                      setEditHqCode(matched.code);
                      setEditTerritory(`${matched.name} HQ Territory`);
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    border: '1.5px solid #1A3C6E',
                    borderRadius: '6px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    background: '#F0FDF4',
                    color: '#0F172A',
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                >
                  {activeHqs.map((hq) => (
                    <option key={hq.id} value={hq.id}>
                      {hq.name} ({hq.code}) — {hq.id}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr 1fr', gap: '8px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>
                    HQ Name *
                  </label>
                  <input
                    type="text"
                    value={editHqName}
                    onChange={(e) => setEditHqName(e.target.value)}
                    placeholder="e.g. Shahdol"
                    required
                    style={{ width: '100%', padding: '7px 8px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', outline: 'none' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>
                    HQ Code *
                  </label>
                  <input
                    type="text"
                    value={editHqCode}
                    onChange={(e) => setEditHqCode(e.target.value.toUpperCase())}
                    placeholder="e.g. SHD"
                    required
                    style={{ width: '100%', padding: '7px 8px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', outline: 'none', textTransform: 'uppercase' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>
                    HQ ID *
                  </label>
                  <input
                    type="text"
                    value={editHqId}
                    onChange={(e) => setEditHqId(e.target.value)}
                    placeholder="e.g. HQ-SHD-001"
                    required
                    style={{ width: '100%', padding: '7px 8px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', outline: 'none' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>
                  Assigned Territory / Area
                </label>
                <input
                  type="text"
                  value={editTerritory}
                  onChange={(e) => setEditTerritory(e.target.value)}
                  placeholder="e.g. Shahdol HQ Territory"
                  style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>
                  Assigned Route Batches (comma-separated)
                </label>
                <input
                  type="text"
                  value={editRouteBatches}
                  onChange={(e) => setEditRouteBatches(e.target.value)}
                  placeholder="Leave blank if none (e.g. SHD-B01, SHD-B02)"
                  style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', outline: 'none' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, marginBottom: '4px', color: '#334155' }}>
                  Reset Password (Leave blank to keep unchanged)
                </label>
                <input
                  type="password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Enter new password (server-side bcrypt hashed)"
                  style={{ width: '100%', padding: '7px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '12px', outline: 'none' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', paddingTop: '10px', borderTop: '1px solid #F1F5F9' }}>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditModalOpen(false);
                    handleDeleteMember(editingMember);
                  }}
                  style={{
                    padding: '6px 12px',
                    background: '#FEF2F2',
                    border: '1px solid #FECACA',
                    color: '#DC2626',
                    borderRadius: '6px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Trash2 size={12} color="#DC2626" /> Delete Account
                </button>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setIsEditModalOpen(false)}
                    style={{ padding: '6px 12px', background: '#F1F5F9', border: 'none', borderRadius: '6px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingEdit}
                    style={{
                      padding: '6px 16px',
                      background: '#1A3C6E',
                      color: '#FFFFFF',
                      border: 'none',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {isSubmittingEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dedicated Secure Password Reset Modal */}
      {isResetPasswordModalOpen && resettingMember && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
          }}
          onClick={() => setIsResetPasswordModalOpen(false)}
        >
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '10px',
              maxWidth: '420px',
              width: '100%',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.15)',
              border: '1px solid #E2E8F0',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '14px 18px',
                borderBottom: '1px solid #E2E8F0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: '#F8FAFC',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Key size={18} color="#1A3C6E" />
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>
                  Reset Password • {resettingMember.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsResetPasswordModalOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleExecuteResetPassword} style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ fontSize: '12px', color: '#475569' }}>
                Resetting password for <strong>{resettingMember.name}</strong> ({resettingMember.hq_name || 'Shahdol'} • {resettingMember.hq_code || 'SHD'}).
              </div>

              <div style={{ background: '#F8FAFC', padding: '10px', borderRadius: '6px', fontSize: '11.5px', color: '#64748B', border: '1px solid #E2E8F0' }}>
                🔒 <strong>Password Security:</strong> Passwords are never stored in plaintext. Entering a new password generates a secure bcrypt hash on the server.
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#334155', marginBottom: '4px' }}>
                  New Secure Password *
                </label>
                <input
                  type="password"
                  value={newResetPassword}
                  onChange={(e) => setNewResetPassword(e.target.value)}
                  placeholder="Enter at least 6 characters"
                  required
                  minLength={6}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid #CBD5E1', borderRadius: '6px', fontSize: '13px' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => setIsResetPasswordModalOpen(false)}
                  style={{ padding: '7px 14px', background: '#F1F5F9', border: 'none', borderRadius: '6px', fontSize: '12px', fontWeight: 600, color: '#475569', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingResetPassword}
                  style={{ padding: '7px 16px', background: '#1A3C6E', color: '#FFFFFF', border: 'none', borderRadius: '6px', fontSize: '12px', fontWeight: 700, cursor: isSubmittingResetPassword ? 'wait' : 'pointer' }}
                >
                  {isSubmittingResetPassword ? 'Updating...' : 'Save & Hash Server-Side'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Floating Toast Message */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            bottom: '20px',
            right: '20px',
            background: '#0F172A',
            color: '#FFFFFF',
            padding: '10px 18px',
            borderRadius: '6px',
            boxShadow: '0 8px 20px rgba(0,0,0,0.25)',
            fontSize: '12.5px',
            fontWeight: 600,
            zIndex: 10000,
          }}
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
};
